import { describe, expect, it, beforeEach, afterEach, beforeAll, afterAll, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { getRouteForTask } from '../src/lib/ai/model-config';
import { resetProviderHealth } from '../src/lib/ai/health';
import { runLLMTask } from '../src/lib/ai/router';
import { generateQuestionBatch, type GenerateQuestionContext } from '../src/lib/ai/question-generator';
import { getOrBuildConceptMap } from '../src/lib/ai/resume-intelligence';
import { buildQuestionBlueprint } from '../src/lib/ai/question-blueprint';
import type { Project, QuestionBlueprint } from '../src/types';

const { cookieStore } = vi.hoisted(() => ({ cookieStore: new Map<string, string>() }));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieStore.has(name) ? { name, value: cookieStore.get(name)! } : undefined),
    set: (name: string, value: string) => { cookieStore.set(name, value); },
    delete: (name: string) => { cookieStore.delete(name); },
  }),
}));

import { POST as login } from '../src/app/api/auth/login/route';
import { POST as upload } from '../src/app/api/upload/route';
import { POST as practiceSession, maxDuration } from '../src/app/api/practice/session/route';
import { POST as submitAnswer } from '../src/app/api/practice/submit/route';
import { GET as sessionReport } from '../src/app/api/sessions/[id]/report/route';

const RESUME_TEXT = `Nadia Chen
Senior Backend Engineer
Project: Orbit Ledger. Built a Go and Kafka event processing pipeline handling 8500 events per second at p99 latency of 24 ms.
Designed idempotent consumers, partition rebalancing, and PostgreSQL write-ahead snapshots. Reduced consumer lag by 57% across 30 million daily events.
Project: Pulse Cache. Implemented a Redis and Rust distributed cache with consistent hashing and TTL eviction for 1.2 million keys.
Skills: Go, Rust, Kafka, Redis, PostgreSQL, gRPC, Prometheus, Docker, Kubernetes.`;

const KEYS: Record<string, string> = {
  GEMINI_API_KEY: 'test-gemini-key-1234567890abcdef',
  GROQ_API_KEY: 'gsk_testgroqkey1234567890abcdef',
  OPENROUTER_API_KEY: 'sk-or-testkey1234567890abcdef1234567890',
};

function hangingFetch(_url: string, init?: RequestInit): Promise<Response> {
  return new Promise((resolve, reject) => {
    const signal = init?.signal;
    const onAbort = () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      reject(err);
    };
    if (signal?.aborted) { onAbort(); return; }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

describe('practice generation budgets and cancellation', () => {
  const savedEnv = { ...process.env };
  let realFetch: typeof fetch;

  beforeEach(() => {
    process.env = {
      ...savedEnv,
      ...KEYS,
      AI_FREE_ONLY: 'true',
      AI_ALLOW_PAID_MODELS: 'false',
      AI_DISABLE_EXTERNAL_CALLS: 'false',
      AI_FORCE_DETERMINISTIC: 'false',
      AI_BACKOFF_BASE_MS: '20',
    };
    delete process.env.AI_PROVIDER_ORDER;
    delete process.env.AI_MODEL_FALLBACKS;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.BLOB_STORE_ID;
    delete process.env.VERCEL;
    resetProviderHealth();
    realFetch = global.fetch;
  });

  afterEach(() => {
    global.fetch = realFetch;
    process.env = { ...savedEnv };
    resetProviderHealth();
    vi.restoreAllMocks();
  });

  it('runLLMTask stops iterating fallback candidates once deadlineMs is exhausted', async () => {
    const policy = getRouteForTask('question_generation_mcq');
    const candidateCount = 1 + policy.fallbacks.length;
    expect(candidateCount).toBeGreaterThan(3);

    let calls = 0;
    global.fetch = vi.fn((url: string, init?: RequestInit) => {
      calls++;
      return hangingFetch(url, init);
    }) as unknown as typeof fetch;

    const started = Date.now();
    await expect(
      runLLMTask([{ role: 'user', content: 'Return JSON' }], {
        task: 'question_generation_mcq',
        timeoutMs: 10_000,
        deadlineMs: started + 900,
        retries: 0,
      })
    ).rejects.toThrow(/timeout/i);
    const elapsed = Date.now() - started;

    expect(elapsed).toBeLessThan(3000);
    expect(calls).toBeLessThanOrEqual(2);
  }, 10_000);

  it('runLLMTask still fails over to a healthy candidate inside deadlineMs', async () => {
    global.fetch = vi.fn(async (url: string, init?: RequestInit) => {
      const ref = String(url);
      if (ref.includes('generativelanguage.googleapis.com')) {
        return new Response(JSON.stringify({ error: { message: 'quota' } }), {
          status: 429,
          headers: { 'content-type': 'application/json', 'retry-after': '0' },
        });
      }
      void init;
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const res = await runLLMTask([{ role: 'user', content: 'Return JSON' }], {
      task: 'generic',
      timeoutMs: 2000,
      deadlineMs: Date.now() + 4000,
      retries: 0,
      jsonMode: true,
    });
    expect(JSON.parse(res.text)).toEqual({ ok: true });
    expect(res.fallbackUsed).toBe(true);
  }, 10_000);

  function buildContexts(count: number): GenerateQuestionContext[] {
    const project = {
      id: 'proj_budget_test',
      user_id: 'user_budget_test',
      title: 'Orbit Ledger',
      description: 'Kafka event ledger with idempotent consumers and PostgreSQL snapshots',
      raw_text: RESUME_TEXT,
      current_difficulty: 1,
      extracted_content: {
        skills: ['Go', 'Kafka', 'PostgreSQL', 'Redis'],
        technologies: ['Go', 'Kafka', 'PostgreSQL', 'Redis'],
        concepts: ['idempotent consumers', 'partition rebalancing', 'consistent hashing'],
        quantitative_claims: ['handling 8500 events per second at p99 latency of 24 ms'],
        projects: [],
      },
      project_metadata: { claim_assessments: [] },
    } as unknown as Project;
    const { map } = getOrBuildConceptMap({ cached: undefined, project, masteries: [], gameplay: undefined });
    const blueprint: QuestionBlueprint = buildQuestionBlueprint({
      project_id: project.id,
      session_id: 'sess_budget_test',
      map,
      masteries: [],
      gameplay: undefined,
      questionLimit: count,
      mode: 'adaptive',
      manualLevel: null,
      selectedTopic: null,
    });
    return blueprint.items.map((item, i) => ({
      project,
      mode: 'adaptive',
      questionIndex: i,
      totalQuestions: count,
      targetTopic: item.topic,
      targetDifficulty: item.difficulty,
      blueprint: item,
      conceptMap: map,
      history: [],
      seed: `sess_budget_test:${item.order_index}:${item.concept_id || item.topic}`,
    }));
  }

  it('generateQuestionBatch fills expired-deadline slots instantly with full grounded non-duplicate MCQ batch', async () => {
    // External AI flags are ON in this suite: expired deadline must never call any provider.
    let fetchCalls = 0;
    global.fetch = vi.fn(() => {
      fetchCalls++;
      return Promise.resolve(new Response('{}', { status: 200 }));
    }) as unknown as typeof fetch;

    const contexts = buildContexts(10);
    const started = Date.now();
    const drafts = await generateQuestionBatch(contexts, { concurrency: 4, deadlineMs: Date.now() - 1 });
    const elapsed = Date.now() - started;

    expect(fetchCalls).toBe(0);
    expect(elapsed).toBeLessThan(3000);
    expect(drafts).toHaveLength(10);
    expect(new Set(drafts.map((d) => d.question_text)).size).toBe(10);
    expect(drafts[0].difficulty).toBe(contexts[0].blueprint!.difficulty);
    for (let i = 0; i < drafts.length; i++) {
      expect(drafts[i].response_format).toBe(contexts[i].blueprint!.response_format);
      if (drafts[i].response_format === 'multiple_choice') {
        expect(drafts[i].options).toHaveLength(4);
        expect(drafts[i].correct_option).toBeTruthy();
      }
    }
    const mcqRatio = drafts.filter((d) => d.response_format === 'multiple_choice').length / drafts.length;
    expect(mcqRatio).toBeGreaterThanOrEqual(0.85);
  }, 15_000);

  it('generateQuestionBatch honors pre-aborted signal and reports progress', async () => {
    global.fetch = vi.fn(hangingFetch) as unknown as typeof fetch;
    const controller = new AbortController();
    controller.abort();
    const progress: Array<[number, number]> = [];
    const contexts = buildContexts(8);
    const drafts = await generateQuestionBatch(contexts, {
      concurrency: 4,
      signal: controller.signal,
      deadlineMs: Date.now() + 30_000,
      onProgress: (done, total) => progress.push([done, total]),
    });
    expect(drafts).toHaveLength(8);
    expect(progress.length).toBeGreaterThan(0);
    expect(progress[progress.length - 1]).toEqual([8, 8]);
  }, 15_000);
});

describe('POST /api/practice/session streaming contract and bounded route config', () => {
  const createdUserIds: string[] = [];
  const savedEnv = { ...process.env };

  function req(url: string, init?: RequestInit) {
    const headers = new Headers(init?.headers);
    if (init?.body && !(init.body instanceof FormData) && !headers.has('content-type')) {
      headers.set('content-type', 'application/json');
    }
    return new NextRequest(new URL(url, 'http://localhost:3000'), { ...init, signal: init?.signal ?? undefined, headers });
  }

  function captureSession(res: Response) {
    for (const raw of res.headers.getSetCookie ? res.headers.getSetCookie() : []) {
      const pair = raw.split(';')[0];
      const idx = pair.indexOf('=');
      if (idx > 0) {
        const name = pair.slice(0, idx).trim();
        const value = pair.slice(idx + 1).trim();
        if (value) cookieStore.set(name, value);
        else cookieStore.delete(name);
      }
    }
  }

  beforeAll(() => {
    Object.assign(process.env, {
      AI_DISABLE_EXTERNAL_CALLS: 'true',
      AI_FORCE_DETERMINISTIC: 'true',
      AI_FREE_ONLY: 'true',
      AI_ALLOW_PAID_MODELS: 'false',
      AUTH_SECRET: 'practice-budget-secret',
    });
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.BLOB_STORE_ID;
    delete process.env.VERCEL;
    delete process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    delete process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  });

  afterAll(async () => {
    process.env = { ...savedEnv };
    const root = path.join(process.cwd(), '.data', 'workspaces');
    for (const uid of createdUserIds) {
      const safe = uid.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
      await fs.rm(path.join(root, `${safe}.json`), { force: true }).catch(() => undefined);
    }
  });

  it('exports bounded maxDuration and streams NDJSON stage/result events while keeping JSON mode', async () => {
    expect(maxDuration).toBe(60);
    cookieStore.clear();
    const loginRes = await login(req('/api/auth/login', { method: 'POST', body: JSON.stringify({ mode: 'demo' }) }));
    expect(loginRes.status).toBe(200);
    captureSession(loginRes);
    const userId = ((await loginRes.json()) as { user: { id: string } }).user.id;
    createdUserIds.push(userId);

    const form = new FormData();
    form.append('resume', new File([RESUME_TEXT], 'nadia-chen.txt', { type: 'text/plain' }));
    const up = await upload(req('/api/upload', { method: 'POST', body: form }));
    expect(up.status).toBe(200);
    const projectId = ((await up.json()) as { project_ids: string[] }).project_ids[0];

    const streamRes = await practiceSession(req('/api/practice/session', {
      method: 'POST',
      headers: { Accept: 'application/x-ndjson' },
      body: JSON.stringify({ project_id: projectId, mode: 'adaptive', stream: true, question_limit: 10 }),
    }));
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get('content-type')).toContain('application/x-ndjson');
    const raw = await streamRes.text();
    const events = raw.trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(events.some((e) => e.type === 'stage')).toBe(true);
    expect(events.every((e) => e.type !== 'error')).toBe(true);
    const resultEvent = events.find((e) => e.type === 'result') as { result: { session: { id: string }; questions: Array<{ response_format?: string; question_text: string }>; resumed: boolean } } | undefined;
    expect(resultEvent).toBeTruthy();
    expect(resultEvent!.result.resumed).toBe(false);
    expect(resultEvent!.result.questions).toHaveLength(10);
    expect(new Set(resultEvent!.result.questions.map((q) => q.question_text)).size).toBe(10);
    expect(resultEvent!.result.questions.filter((q) => q.response_format === 'multiple_choice').length / 10).toBeGreaterThanOrEqual(0.85);

    // Retry with stream after disconnect resumes the same session instead of generating duplicates.
    const retryRes = await practiceSession(req('/api/practice/session', {
      method: 'POST',
      body: JSON.stringify({ project_id: projectId, mode: 'adaptive', stream: true, question_limit: 10 }),
    }));
    const retryRaw = await retryRes.text();
    const retryResult = retryRaw.trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>).find((e) => e.type === 'result') as { result: { session: { id: string }; resumed: boolean } };
    expect(retryResult.result.resumed).toBe(true);
    expect(retryResult.result.session.id).toBe(resultEvent!.result.session.id);

    // Non-stream callers (existing tests/integrations) still receive plain JSON.
    const jsonRes = await practiceSession(req('/api/practice/session', {
      method: 'POST',
      body: JSON.stringify({ project_id: projectId, mode: 'adaptive', question_limit: 10 }),
    }));
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers.get('content-type')).toContain('application/json');
    const jsonData = (await jsonRes.json()) as { session: { id: string }; questions: unknown[]; resumed: boolean };
    expect(jsonData.resumed).toBe(true);
    expect(jsonData.session.id).toBe(resultEvent!.result.session.id);
    expect(jsonData.questions).toHaveLength(10);

    // Stream errors are surfaced as structured `error` events rather than dropped connections.
    const missingRes = await practiceSession(req('/api/practice/session', {
      method: 'POST',
      body: JSON.stringify({ project_id: 'proj_does_not_exist', mode: 'adaptive', stream: true }),
    }));
    expect(missingRes.status).toBe(200);
    const missingEvents = (await missingRes.text()).trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(missingEvents.some((e) => e.type === 'error' && /not found/i.test(String(e.error)))).toBe(true);
  }, 30_000);

  it('non-streaming JSON mode returns a full 10-question plain JSON batch under the 30s proxy idle-reset window when LLMs hang', async () => {
    cookieStore.clear();
    process.env.OPENROUTER_API_KEY = 'sk-or-testkey1234567890abcdef1234567890';
    resetProviderHealth();

    const loginRes = await login(req('/api/auth/login', { method: 'POST', body: JSON.stringify({ mode: 'demo' }) }));
    expect(loginRes.status).toBe(200);
    captureSession(loginRes);
    const userId = ((await loginRes.json()) as { user: { id: string } }).user.id;
    createdUserIds.push(userId);

    const form = new FormData();
    form.append('resume', new File([RESUME_TEXT], 'nadia-hang.txt', { type: 'text/plain' }));
    const up = await upload(req('/api/upload', { method: 'POST', body: form }));
    expect(up.status).toBe(200);
    const projectId = ((await up.json()) as { project_ids: string[] }).project_ids[0];

    // Now make all outbound LLM HTTP calls hang until their AbortSignal fires.
    const realFetch = global.fetch;
    global.fetch = vi.fn(hangingFetch) as unknown as typeof fetch;
    try {
      process.env.AI_DISABLE_EXTERNAL_CALLS = 'false';
      process.env.AI_FORCE_DETERMINISTIC = 'false';
      const started = Date.now();
      const jsonRes = await practiceSession(req('/api/practice/session', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: JSON.stringify({ project_id: projectId, mode: 'adaptive', question_limit: 10 }),
      }));
      const elapsed = Date.now() - started;
      expect(jsonRes.status).toBe(200);
      expect(jsonRes.headers.get('content-type')).toContain('application/json');
      expect(elapsed).toBeLessThan(26_000);
      const data = (await jsonRes.json()) as { session: { id: string }; questions: Array<{ question_text: string; response_format?: string; options?: string[]; correct_option?: string }>; resumed: boolean };
      expect(data.session.id).toBeTruthy();
      expect(data.questions).toHaveLength(10);
      expect(new Set(data.questions.map((q) => q.question_text)).size).toBe(10);
      const mcqRatio = data.questions.filter((q) => q.response_format === 'multiple_choice').length / data.questions.length;
      expect(mcqRatio).toBeGreaterThanOrEqual(0.85);
      for (const q of data.questions) {
        if (q.response_format === 'multiple_choice') {
          expect(q.options).toHaveLength(4);
          expect(q.correct_option).toBeUndefined();
        }
      }
    } finally {
      process.env.AI_DISABLE_EXTERNAL_CALLS = 'true';
      process.env.AI_FORCE_DETERMINISTIC = 'true';
      global.fetch = realFetch;
      resetProviderHealth();
    }
  }, 40_000);

  it('serves reports for completed non-mock sessions via GET /api/sessions/[id]/report without completing active sessions', async () => {
    cookieStore.clear();
    const loginRes = await login(req('/api/auth/login', { method: 'POST', body: JSON.stringify({ mode: 'demo' }) }));
    expect(loginRes.status).toBe(200);
    captureSession(loginRes);
    const userId = ((await loginRes.json()) as { user: { id: string } }).user.id;
    createdUserIds.push(userId);

    const form = new FormData();
    form.append('resume', new File([RESUME_TEXT], 'nadia-report.txt', { type: 'text/plain' }));
    const up = await upload(req('/api/upload', { method: 'POST', body: form }));
    expect(up.status).toBe(200);
    const projectId = ((await up.json()) as { project_ids: string[] }).project_ids[0];

    const sessRes = await practiceSession(req('/api/practice/session', {
      method: 'POST',
      body: JSON.stringify({ project_id: projectId, mode: 'adaptive', question_limit: 5 }),
    }));
    expect(sessRes.status).toBe(200);
    const sessData = (await sessRes.json()) as { session: { id: string }; questions: Array<{ id: string; response_format: string }> };
    const sessionId = sessData.session.id;

    const reportUrl = `http://localhost:3000/api/sessions/${sessionId}/report`;
    const activeReportRes = await sessionReport(new Request(reportUrl), { params: Promise.resolve({ id: sessionId }) });
    expect(activeReportRes.status).toBe(200);
    const activeBody = (await activeReportRes.json()) as { session: { status: string }; report: unknown };
    expect(activeBody.report).toBeNull();
    expect(activeBody.session.status).toBe('active');

    const queue = [...sessData.questions];
    const answered = new Set<string>();
    let complete = false;
    for (let guard = 0; guard < 20 && queue.length > 0; guard++) {
      const q = queue.shift()!;
      if (answered.has(q.id)) continue;
      answered.add(q.id);
      const answerPayload = q.response_format === 'multiple_choice'
        ? { selected_option: 'A', response: { selected_option: 'A' } }
        : q.response_format === 'numerical'
          ? { response: { numeric_value: 42 } }
          : { response: { text: 'Idempotent consumers and PostgreSQL write-ahead snapshots preserve consistency and throughput.' } };
      const subRes = await submitAnswer(req('/api/practice/submit', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: JSON.stringify({
          session_id: sessionId,
          project_id: projectId,
          question_id: q.id,
          ...answerPayload,
          time_spent_ms: 12_000,
        }),
      }));
      expect(subRes.status).toBe(200);
      const sub = (await subRes.json()) as { session_stats: { is_session_complete: boolean }; next_question?: { id: string; response_format: string } | null };
      if (sub.next_question && !answered.has(sub.next_question.id)) queue.push(sub.next_question);
      if (sub.session_stats.is_session_complete) { complete = true; break; }
    }
    expect(complete).toBe(true);

    const doneReportRes = await sessionReport(new Request(reportUrl), { params: Promise.resolve({ id: sessionId }) });
    expect(doneReportRes.status).toBe(200);
    const doneBody = (await doneReportRes.json()) as {
      session: { status: string };
      report: { readiness: string; overall_score: number; summary: string } | null;
    };
    expect(doneBody.session.status).toBe('completed');
    expect(doneBody.report).toBeTruthy();
    expect(typeof doneBody.report!.readiness).toBe('string');
    expect(typeof doneBody.report!.overall_score).toBe('number');
    expect(typeof doneBody.report!.summary).toBe('string');

    const cachedRes = await sessionReport(new Request(reportUrl), { params: Promise.resolve({ id: sessionId }) });
    const cachedBody = (await cachedRes.json()) as { report: { summary: string; overall_score: number } | null };
    expect(cachedBody.report?.summary).toBe(doneBody.report!.summary);
    expect(cachedBody.report?.overall_score).toBe(doneBody.report!.overall_score);
  }, 30_000);
});
