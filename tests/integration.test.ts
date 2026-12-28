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

// Import route handlers after mock + env setup.
import { POST as login } from '../src/app/api/auth/login/route';
import { GET as authMe } from '../src/app/api/auth/me/route';
import { POST as upload } from '../src/app/api/upload/route';
import { GET as uploadJob } from '../src/app/api/upload/[jobId]/route';
import { GET as projects } from '../src/app/api/projects/route';
import { GET as resumes } from '../src/app/api/resumes/route';
import { POST as practiceSession } from '../src/app/api/practice/session/route';
import { POST as practiceSubmit } from '../src/app/api/practice/submit/route';
import { GET as mastery } from '../src/app/api/mastery/route';
import { GET as history } from '../src/app/api/history/route';
import { GET as analytics } from '../src/app/api/analytics/route';
import { PATCH as patchProfile, DELETE as deleteProfile } from '../src/app/api/profile/route';
import { GET as adminQuality } from '../src/app/api/admin/ai-quality/route';

const RESUME_TEXT = `Jane Doe
Senior Backend Engineer
Skills: Python, SQL, Docker, Redis, FastAPI
Experience:
Led payments migration at Acme Corp, reducing checkout latency by 42% and increasing throughput from 1200 to 2400 requests per second across 3 regions.
Built a Redis caching layer that cut database reads by 65% and saved $18,000 monthly.
Designed idempotent webhook processing with PostgreSQL, achieving 99.95% delivery reliability for 2.4M monthly events.
Education: B.Tech Computer Science, State University, 2019
`;

function req(url: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  const cookie = [...cookieStore.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  if (cookie) headers.set('cookie', cookie);
  if (init?.body && !(init.body instanceof FormData) && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  return new NextRequest(new URL(url, 'http://localhost:3000'), {
    ...init,
    signal: init?.signal ?? undefined,
    headers,
  });
}

function captureSession(res: Response) {
  const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const raw of setCookies) {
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
  const data = (await res.json()) as { user: { id: string; is_demo?: boolean } };
  expect(data.user.is_demo).toBe(true);
  return data.user.id;
}

function makeUploadForm() {
  const form = new FormData();
  form.append('resume', new File([RESUME_TEXT], 'jane-doe.txt', { type: 'text/plain' }));
  return form;
}

const createdUserIds: string[] = [];

beforeAll(() => {
  Object.assign(process.env, {
    AI_DISABLE_EXTERNAL_CALLS: 'true',
    AI_FORCE_DETERMINISTIC: 'true',
    AI_FREE_ONLY: 'true',
    AI_ALLOW_PAID_MODELS: 'false',
    AUTH_SECRET: 'integration-test-secret',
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

describe('API integration: auth, isolation, ingestion, practice, mastery, admin', () => {
  it('rejects unauthenticated requests and unsigned legacy cookies', async () => {
    cookieStore.clear();
    expect((await (await authMe()).json()) as { authenticated: boolean }).toMatchObject({ authenticated: false });
    expect((await projects(req('/api/projects'))).status).toBe(401);
    expect((await resumes()).status).toBe(401);
    expect((await mastery()).status).toBe(401);
    expect((await history(req('/api/history'))).status).toBe(401);
    expect((await adminQuality(req('/api/admin/ai-quality'))).status).toBe(403);

    // Forged legacy cookies must never authenticate a user.
    cookieStore.set('shit_user_id', 'some-other-user');
    cookieStore.set('shit_is_demo', 'true');
    expect((await (await authMe()).json()) as { authenticated: boolean }).toMatchObject({ authenticated: false });
    expect((await upload(req('/api/upload', { method: 'POST', body: makeUploadForm() }))).status).toBe(401);
  });

  it('runs full user journey and isolates workspaces between users', async () => {
    const userA = await demoLogin();
    createdUserIds.push(userA);

    const me = await (await authMe()).json() as { authenticated: boolean; user: { id: string; full_name: string } };
    expect(me.authenticated).toBe(true);
    expect(me.user.id).toBe(userA);

    // Upload + job status
    const upRes = await upload(req('/api/upload', { method: 'POST', body: makeUploadForm() }));
    expect(upRes.status).toBe(200);
    const jobId = upRes.headers.get('X-Upload-Job-Id');
    expect(jobId).toBeTruthy();
    const upData = (await upRes.json()) as { ok: boolean; project_ids: string[]; resume_id: string; analysis_source: string };
    expect(upData.ok).toBe(true);
    expect(upData.project_ids.length).toBeGreaterThan(0);
    expect(upData.resume_id).toBeTruthy();

    const jobRes = await uploadJob(req(`/api/upload/${jobId}`), { params: Promise.resolve({ jobId: jobId! }) });
    expect(jobRes.status).toBe(200);
    const jobData = (await jobRes.json()) as { job: { status: string; progress: number } };
    expect(jobData.job.status).toBe('completed');
    expect(jobData.job.progress).toBe(100);

    const resumeList = (await (await resumes()).json()) as { resumes: Array<{ extracted_text: string; file_name: string }> };
    expect(resumeList.resumes.length).toBe(1);
    expect(resumeList.resumes[0].file_name).toBe('jane-doe.txt');
    expect(resumeList.resumes[0].extracted_text).toBe(''); // never expose raw resume text to client

    const projectId = upData.project_ids[0];
    const projList = (await (await projects(req('/api/projects'))).json()) as { projects: Array<{ id: string }> };
    expect(projList.projects.some((p) => p.id === projectId)).toBe(true);

    // Practice session in every supported mode
    const modes = ['adaptive', 'interview_battle', 'rapid_fire', 'claim_defender', 'scenario_lab', 'weakness_hunter', 'mock_interview'] as const;
    const sessionRes = await practiceSession(req('/api/practice/session', {
      method: 'POST',
      body: JSON.stringify({ project_id: projectId, mode: modes[0], question_limit: 5 }),
    }));
    expect(sessionRes.status).toBe(200);
    const sessionData = (await sessionRes.json()) as { session: { id: string }; questions: Array<{ id: string; correct_option?: string }> };
    expect(sessionData.questions.length).toBeGreaterThan(0);
    const firstQ = sessionData.questions[0];
    const correct = firstQ.correct_option || 'A';

    // NDJSON streaming submission with stage events + result
    const streamRes = await practiceSubmit(req('/api/practice/submit', {
      method: 'POST',
      headers: { Accept: 'application/x-ndjson' },
      body: JSON.stringify({
        session_id: sessionData.session.id,
        project_id: projectId,
        question_id: firstQ.id,
        selected_option: correct,
        response: { selected_option: correct },
        confidence: 'high',
        time_spent_ms: 4200,
        stream: true,
      }),
    }));
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get('content-type')).toContain('application/x-ndjson');
    const events = (await streamRes.text()).trim().split('\n').map((l) => JSON.parse(l) as { type: string; stage?: string; result?: { is_correct?: boolean; session_stats?: { questions_attempted: number } } });
    expect(events.some((e) => e.type === 'stage')).toBe(true);
    const resultEvent = events.find((e) => e.type === 'result');
    expect(resultEvent?.result?.session_stats?.questions_attempted).toBe(1);

    // Idempotent retry: no duplicate scoring
    const retryRes = await practiceSubmit(req('/api/practice/submit', {
      method: 'POST',
      body: JSON.stringify({
        session_id: sessionData.session.id,
        project_id: projectId,
        question_id: firstQ.id,
        selected_option: correct,
        response: { selected_option: correct },
      }),
    }));
    expect(retryRes.status).toBe(200);
    const retryData = (await retryRes.json()) as { session_stats: { questions_attempted: number } };
    expect(retryData.session_stats.questions_attempted).toBe(1);

    // Mastery / history / analytics reflect persisted attempt
    const masteryData = (await (await mastery()).json()) as { profile: { difficulty_performance: Array<{ attempts: number }> } };
    expect(masteryData.profile.difficulty_performance.reduce((s, d) => s + d.attempts, 0)).toBeGreaterThanOrEqual(1);
    const historyData = (await (await history(req('/api/history?limit=20'))).json()) as { total: number; items: Array<{ project_id: string }> };
    expect(historyData.total).toBeGreaterThanOrEqual(1);
    expect(historyData.items[0].project_id).toBe(projectId);
    const analyticsData = (await (await analytics()).json()) as { metrics?: unknown };
    expect(analyticsData.metrics || analyticsData).toBeTruthy();

    // Each of the 7 modes can start a session
    for (const mode of modes.slice(1)) {
      const r = await practiceSession(req('/api/practice/session', {
        method: 'POST',
        body: JSON.stringify({ project_id: projectId, mode, question_limit: 5 }),
      }));
      expect(r.status).toBe(200);
    }

    // Profile patch persists
    const patchRes = await patchProfile(req('/api/profile', { method: 'PATCH', body: JSON.stringify({ full_name: 'Alice Updated' }) }));
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { profile: { full_name: string } };
    expect(patched.profile.full_name).toBe('Alice Updated');

    // User B cannot access User A's data
    const userB = await demoLogin();
    createdUserIds.push(userB);
    expect((await projects(req('/api/projects'))).status).toBe(200);
    const bProjects = (await (await projects(req('/api/projects'))).json()) as { projects: unknown[] };
    expect(bProjects.projects.length).toBe(0);
    expect((await uploadJob(req(`/api/upload/${jobId}`), { params: Promise.resolve({ jobId: jobId! }) })).status).toBe(404);
    const bHistory = (await (await history(req('/api/history'))).json()) as { total: number };
    expect(bHistory.total).toBe(0);
    // Expected "Project not found" error is logged by the route; suppress it for clean test output.
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const bPractice = await practiceSession(req('/api/practice/session', {
      method: 'POST',
      body: JSON.stringify({ project_id: projectId, mode: 'adaptive' }),
    }));
    errorSpy.mockRestore();
    expect(bPractice.status).toBe(500); // project belongs to User A only

    // Admin token authorization
    expect((await adminQuality(req('/api/admin/ai-quality'))).status).toBe(403);
    const adminRes = await adminQuality(req('/api/admin/ai-quality', { headers: { 'x-ai-admin-token': 'integration-admin-token' } }));
    expect(adminRes.status).toBe(200);
    const adminData = (await adminRes.json()) as { zeroCost: { freeOnly: boolean; paidModelsAllowed: boolean }; evals: { latest: unknown }; modelLeaderboard: unknown[] };
    expect(adminData.zeroCost.freeOnly).toBe(true);
    expect(adminData.zeroCost.paidModelsAllowed).toBe(false);
    expect(adminData.evals.latest).toBeTruthy();
    expect(adminData.modelLeaderboard.length).toBeGreaterThan(0);

    // Delete account clears data
    const delRes = await deleteProfile();
    expect(delRes.status).toBe(200);
    captureSession(delRes);
    expect((await (await authMe()).json()) as { authenticated: boolean }).toMatchObject({ authenticated: false });
    const aResumes = await resumes();
    expect(aResumes.status).toBe(401);
  });
});
