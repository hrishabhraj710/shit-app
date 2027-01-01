import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest';
import { NextRequest } from 'next/server';
import fs from 'node:fs/promises';
import path from 'node:path';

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
import { POST as practiceSession } from '../src/app/api/practice/session/route';
import { POST as practiceSubmit } from '../src/app/api/practice/submit/route';
import { GET as analytics } from '../src/app/api/analytics/route';
import { GET as mastery } from '../src/app/api/mastery/route';
import { GET as projects } from '../src/app/api/projects/route';

const RESUME_TEXT = `Alex Rivera
Staff Backend Engineer
Skills: Python, PostgreSQL, Redis, FastAPI, Airflow
Experience:
Built an idempotent payment ledger processing 420 requests per second at p95 latency of 85 ms across 3 regions.
Used Redis idempotency keys and PostgreSQL transactions to eliminate duplicate charges during retries.
Reduced stockouts by 32% across 12 warehouses with safety stock calculation and daily Airflow replenishment runs.
Stored SKU-level demand history and reorder points in PostgreSQL.
`;

function req(url: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  const cookie = [...cookieStore.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  if (cookie) headers.set('cookie', cookie);
  if (init?.body && !(init.body instanceof FormData) && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  return new NextRequest(new URL(url, 'http://localhost:3000'), { ...init, headers } as ConstructorParameters<typeof NextRequest>[1]);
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

async function demoLogin() {
  cookieStore.clear();
  const res = await login(req('/api/auth/login', { method: 'POST', body: JSON.stringify({ mode: 'demo' }) }));
  expect(res.status).toBe(200);
  captureSession(res);
  const data = (await res.json()) as { user: { id: string } };
  return data.user.id;
}

const createdUserIds: string[] = [];

beforeAll(() => {
  Object.assign(process.env, {
    AI_DISABLE_EXTERNAL_CALLS: 'true',
    AI_FORCE_DETERMINISTIC: 'true',
    AI_FREE_ONLY: 'true',
    AI_ALLOW_PAID_MODELS: 'false',
    AUTH_SECRET: 'shit2-integration-secret',
    AI_DASHBOARD_TOKEN: 'integration-admin-token',
  });
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_STORE_ID;
  delete process.env.VERCEL;
  delete process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  delete process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
});

afterAll(async () => {
  const root = path.join(process.cwd(), '.data', 'workspaces');
  for (const uid of createdUserIds) {
    const safe = uid.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
    await fs.rm(path.join(root, `${safe}.json`), { force: true }).catch(() => undefined);
  }
});

async function submitAnswer(body: Record<string, unknown>) {
  const res = await practiceSubmit(req('/api/practice/submit', {
    method: 'POST',
    body: JSON.stringify(body),
  }));
  expect(res.status).toBe(200);
  return (await res.json()) as {
    is_correct: boolean;
    explanation: string;
    next_question?: { id: string; is_remediation?: boolean; follow_up_depth?: number; parent_question_id?: string; response_format?: string; difficulty: number; options?: string[]; correct_option?: string } | null;
    follow_up?: { id: string; is_remediation?: boolean } | null;
    gameplay?: { xp_gained: number; xp_total: number; level: number; correct_answer_streak: number; best_correct_answer_streak: number; mastery_state: string; remediation_needed: boolean; direction: string } | null;
    concepts_improved?: string[];
    concepts_mastered?: string[];
    recommended_next_challenge?: string | null;
    session_stats: { questions_attempted: number; is_session_complete: boolean };
  };
}

describe('SH!T 2.0 end-to-end adaptive learning journey', () => {
  it('builds blueprint, 85%+ MCQ, single remediation, XP/mastery and cached concept maps', async () => {
    const userId = await demoLogin();
    createdUserIds.push(userId);

    const form = new FormData();
    form.append('resume', new File([RESUME_TEXT], 'alex-rivera.txt', { type: 'text/plain' }));
    const up = await upload(req('/api/upload', { method: 'POST', body: form }));
    expect(up.status).toBe(200);
    const upData = (await up.json()) as { project_ids: string[] };
    const projectId = upData.project_ids[0];
    expect(projectId).toBeTruthy();

    const start = await practiceSession(req('/api/practice/session', {
      method: 'POST',
      body: JSON.stringify({ project_id: projectId, mode: 'adaptive', question_limit: 10 }),
    }));
    expect(start.status).toBe(200);
    const sData = (await start.json()) as {
      session: { id: string; blueprint: { mcq_ratio_target: number; items: Array<{ difficulty: number; response_format: string; concept_id: string; learning_objective: string }> } };
      questions: Array<{ id: string; options?: string[]; correct_option?: string; response_format?: string; difficulty: number; question_text: string; concept_id?: string; is_remediation?: boolean; rubric?: { numeric?: { value?: number } } }>;
    };
    expect(sData.questions).toHaveLength(10);
    expect(sData.session.blueprint.items).toHaveLength(10);
    expect(sData.session.blueprint.mcq_ratio_target).toBeGreaterThanOrEqual(0.85);
    const mcqCount = sData.questions.filter((q) => q.response_format === 'multiple_choice').length;
    expect(mcqCount / 10).toBeGreaterThanOrEqual(0.85);
    expect(sData.questions.filter((q) => q.response_format === 'multiple_choice').every((q) => q.options?.length === 4 && !q.correct_option)).toBe(true);
    const readKeys=async()=>JSON.parse(await fs.readFile(path.join('.data','workspaces',`${userId}.json`),'utf8')).questions;
    const keys=await readKeys();
    expect(new Set(sData.questions.map((q) => q.question_text)).size).toBe(10);
    expect(sData.questions[0].difficulty).toBe(1);
    expect(sData.questions.every((q) => !/â€|âˆ|â‰/.test(q.question_text))).toBe(true);

    // Deliberately answer Q1 incorrectly -> exactly one easier MCQ remediation.
    const q1 = sData.questions[0];
    const wrongOption = (['A', 'B', 'C', 'D'] as const).find((o) => o !== keys[q1.id].correct_option)!;
    const bad = await submitAnswer({
      session_id: sData.session.id, project_id: projectId, question_id: q1.id,
      selected_option: wrongOption, response: { selected_option: wrongOption }, confidence: 'high',
    });
    expect(bad.is_correct).toBe(false);
    expect(bad.gameplay?.xp_gained).toBe(5);
    expect(bad.gameplay?.remediation_needed).toBe(true);
    expect(bad.follow_up).toBeTruthy();
    const rem = bad.next_question!;
    expect(rem.is_remediation).toBe(true);
    expect(rem.follow_up_depth).toBe(1);
    expect(rem.parent_question_id).toBe(q1.id);
    expect(rem.response_format).toBe('multiple_choice');
    expect(rem.difficulty).toBeLessThanOrEqual(q1.difficulty);

    // Only the server-side fixture contains the remediation key.
    const remDetail = rem;
    expect(remDetail.options?.length).toBe(4);
    expect(remDetail.correct_option).toBeUndefined();
    const repairKey=(await readKeys())[rem.id].correct_option;
    const remWrong = (['A', 'B', 'C', 'D'] as const).find((o) => o !== repairKey)!;
    const badRem = await submitAnswer({
      session_id: sData.session.id, project_id: projectId, question_id: rem.id,
      selected_option: remWrong, response: { selected_option: remWrong }, confidence: 'low',
    });
    // No follow-up chain: the next question is the original question #2.
    expect(badRem.follow_up).toBeNull();
    expect(badRem.next_question?.id).toBe(sData.questions[1].id);
    expect(badRem.gameplay?.xp_gained).toBe(0);

    // Answer the remaining 8 questions correctly (with remediation inserted, 10 attempts completes batch).
    let latest = badRem;
    const ordered = [sData.questions[1], ...sData.questions.slice(2)];
    for (let i = 0; i < ordered.length && !latest.session_stats.is_session_complete; i++) {
      const q = ordered[i];
      const answerOption = keys[q.id].correct_option;
      latest = await submitAnswer({
        session_id: sData.session.id, project_id: projectId, question_id: q.id,
        selected_option: answerOption, response: { selected_option: answerOption }, confidence: 'high',
      });
      expect(latest.follow_up).toBeNull();
    }

    expect(latest.session_stats.is_session_complete).toBe(true);
    expect(latest.gameplay!.xp_total).toBeGreaterThan(100);
    expect(latest.gameplay!.level).toBeGreaterThanOrEqual(1);
    expect(latest.gameplay!.best_correct_answer_streak).toBeGreaterThanOrEqual(5);
    expect(latest.recommended_next_challenge).toBeTruthy();

    const analyticsData = (await (await analytics()).json()) as { gameplay?: { xp_total: number; concepts: Record<string, unknown>; achievements: string[] } };
    expect(analyticsData.gameplay?.xp_total).toBeGreaterThan(100);
    expect(Object.keys(analyticsData.gameplay?.concepts || {}).length).toBeGreaterThanOrEqual(2);

    const masteryData = (await (await mastery()).json()) as { profile: { gameplay?: { xp_total: number }; concept_maps?: Record<string, { fingerprint: string; concepts: unknown[] }> } };
    expect(masteryData.profile.gameplay?.xp_total).toBeGreaterThan(100);
    expect(masteryData.profile.concept_maps?.[projectId]?.concepts.length).toBeGreaterThan(3);
    const fingerprint = masteryData.profile.concept_maps![projectId].fingerprint;

    // Second session reuses the cached concept map and honors blueprint progression.
    const second = await practiceSession(req('/api/practice/session', {
      method: 'POST', body: JSON.stringify({ project_id: projectId, mode: 'adaptive', question_limit: 8 }),
    }));
    expect(second.status).toBe(200);
    const secondData = (await second.json()) as { questions: Array<{ response_format?: string }> };
    expect(secondData.questions).toHaveLength(8);
    expect(secondData.questions.filter((q) => q.response_format === 'multiple_choice').length / 8).toBeGreaterThanOrEqual(0.85);
    const masteryAgain = (await (await mastery()).json()) as { profile: { concept_maps?: Record<string, { fingerprint: string }> } };
    expect(masteryAgain.profile.concept_maps?.[projectId]?.fingerprint).toBe(fingerprint);
  }, 30_000);

  it('loads a legacy workspace without SH!T 2.0 fields without data loss', async () => {
    const userId = await demoLogin();
    createdUserIds.push(userId);
    // A pre-2.0 workspace file has neither gameplay nor conceptMaps.
    const legacy = {
      version: 1,
      profile: { id: userId, full_name: 'Legacy User' },
      projects: [], resumes: [], files: [], sessions: [], questions: {},
      attempts: [], topicMasteries: [], uploadJobs: [], daily_stats: {},
    };
    const safe = userId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
    const file = path.join(process.cwd(), '.data', 'workspaces', `${safe}.json`);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(legacy), 'utf8');

    expect((await projects(req('/api/projects'))).status).toBe(200);
    const analyticsRes = await analytics();
    expect(analyticsRes.status).toBe(200);
    const data = (await analyticsRes.json()) as { gameplay?: { xp_total: number; achievements: string[] } };
    expect(data.gameplay?.xp_total).toBe(0);
    expect(data.gameplay?.achievements).toEqual([]);
    const masteryRes = await mastery();
    expect(masteryRes.status).toBe(200);
    const mData = (await masteryRes.json()) as { profile: { concept_maps?: Record<string, unknown> } };
    expect(mData.profile.concept_maps).toEqual({});
  });
});
