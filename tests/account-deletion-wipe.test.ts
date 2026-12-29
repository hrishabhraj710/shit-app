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

import { SESSION_COOKIE, createSessionToken } from '../src/lib/auth-session';
import { DataRepository } from '../src/lib/db';
import { POST as upload } from '../src/app/api/upload/route';
import { POST as practiceSession } from '../src/app/api/practice/session/route';
import { POST as practiceSubmit } from '../src/app/api/practice/submit/route';
import { GET as dashboardOverview } from '../src/app/api/dashboard/route';
import { GET as githubStatus } from '../src/app/api/github/status/route';
import { GET as authMe } from '../src/app/api/auth/me/route';
import { DELETE as deleteProfile } from '../src/app/api/profile/route';
import type { GitHubConnection, GitHubRepoSnapshot } from '../src/types';

const RESUME_TEXT = `Jordan Lee
Senior Backend Engineer
Project: Orbit Queue. Built a Go and Kafka event pipeline handling 4800 messages per second at p99 latency of 30 ms.
Designed idempotent consumers, PostgreSQL snapshots, and Redis caching reducing database reads by 65%.
Skills: Go, Kafka, PostgreSQL, Redis, Docker.
`;

const createdUserIds: string[] = [];

beforeAll(() => {
  Object.assign(process.env, {
    AI_DISABLE_EXTERNAL_CALLS: 'true',
    AI_FORCE_DETERMINISTIC: 'true',
    AI_FREE_ONLY: 'true',
    AI_ALLOW_PAID_MODELS: 'false',
    AUTH_SECRET: 'account-deletion-test-secret',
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

function signInAs(userId: string, email: string, fullName: string) {
  const token = createSessionToken({ uid: userId, email, name: fullName, is_demo: false });
  cookieStore.clear();
  cookieStore.set(SESSION_COOKIE, token);
  return token;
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

describe('Account deletion workspace wipe (Delete Account / DELETE /api/profile)', () => {
  it('wipes XP, gameplay mastery, concept maps, and GitHub state, verified with the pre-delete cookie and a cold store read', async () => {
    const userId = `user-wipe-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const email = 'jordan.wipe@example.com';
    const fullName = 'Jordan Lee';
    createdUserIds.push(userId);
    const originalToken = signInAs(userId, email, fullName);

    const form = new FormData();
    form.append('resume', new File([RESUME_TEXT], 'jordan-wipe.txt', { type: 'text/plain' }));
    const upRes = await upload(req('/api/upload', { method: 'POST', body: form }));
    expect(upRes.status).toBe(200);
    const upBody = (await upRes.json()) as { project_ids: string[] };
    const projectId = upBody.project_ids[0];

    const sessRes = await practiceSession(req('/api/practice/session', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: JSON.stringify({ project_id: projectId, mode: 'adaptive', question_limit: 5 }),
    }));
    expect(sessRes.status).toBe(200);
    const sessBody = (await sessRes.json()) as { session: { id: string } };
    const serverQuestions = await DataRepository.getSessionQuestionsForUser(userId, sessBody.session.id);
    const mcqQuestions = serverQuestions.filter((q) => q.response_format === 'multiple_choice' && q.correct_option).slice(0, 2);
    expect(mcqQuestions.length).toBe(2);

    for (const q of mcqQuestions) {
      const sub = await practiceSubmit(req('/api/practice/submit', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: JSON.stringify({
          session_id: sessBody.session.id,
          project_id: projectId,
          question_id: q.id,
          selected_option: q.correct_option,
          response: { selected_option: q.correct_option },
          confidence: 'high',
          time_spent_ms: 4000,
        }),
      }));
      expect(sub.status).toBe(200);
    }

    await DataRepository.setGitHubConnection(userId, {
      connected: true,
      username: 'jordan-gh',
      token_ciphertext: 'encrypted-token-must-not-survive',
      connected_at: new Date().toISOString(),
    } as unknown as GitHubConnection);
    await DataRepository.saveGitHubSnapshot(userId, {
      id: 'snap-wipe-1',
      user_id: userId,
      repo: { full_name: 'jordan-gh/orbit-queue' },
      branch: 'main',
      commit_sha: 'abc1234',
      analyzed_at: new Date().toISOString(),
      concepts: [],
      evidence: [],
      summary: { languages: ['Go'] },
    } as unknown as GitHubRepoSnapshot);
    await DataRepository.createGitHubIngestionJob(userId, 'jordan-gh/orbit-queue');

    // Preconditions: real non-zero XP, concept progress, concept maps, attempts, and connected GitHub state exist.
    const profileBeforeDelete = await DataRepository.getUserProfile(userId);
    const before = await DataRepository.getDashboardOverview(userId);
    expect(before.summary.level_progress.xp_total).toBeGreaterThan(0);
    expect(before.metrics.total_questions_answered).toBe(2);
    expect(before.projects.length).toBeGreaterThan(0);
    expect(before.resumes.length).toBe(1);
    expect(Object.keys(before.mastery.concept_maps || {}).length).toBeGreaterThan(0);
    expect(before.summary.github_status.connected).toBe(true);
    expect(before.summary.github_status.snapshot_count).toBe(1);
    expect((await DataRepository.getGitHubState(userId)).jobs.length).toBe(1);

    // Delete Account via real route handler.
    const delRes = await deleteProfile();
    expect(delRes.status).toBe(200);
    captureSession(delRes);
    const afterAnonymous = (await (await authMe()).json()) as { authenticated: boolean };
    expect(afterAnonymous.authenticated).toBe(false);

    // Force a cold read from the durable store (bypass in-memory workspace cache) to prove persisted state was wiped.
    const memMap = (globalThis as unknown as { __shit_workspaces?: Map<string, unknown> }).__shit_workspaces;
    memMap?.delete(userId);

    // Re-send the ORIGINAL still-cryptographically-valid signed cookie (as a stale tab or replayed cookie would).
    cookieStore.clear();
    cookieStore.set(SESSION_COOKIE, originalToken);
    const dashRes = await dashboardOverview();
    expect(dashRes.status).toBe(200);
    const dash = (await dashRes.json()) as Awaited<ReturnType<typeof DataRepository.getDashboardOverview>>;
    expect(dash.projects).toHaveLength(0);
    expect(dash.resumes).toHaveLength(0);
    expect(dash.sessions).toHaveLength(0);
    expect(dash.recentAttempts).toHaveLength(0);
    expect(dash.metrics.total_questions_answered).toBe(0);
    expect(dash.summary.level_progress.xp_total).toBe(0);
    expect(dash.summary.level_progress.level).toBe(1);
    expect(dash.summary.total_base_xp).toBe(0);
    expect(dash.summary.total_speed_bonus_xp).toBe(0);
    expect(dash.summary.concept_mastery).toMatchObject({ mastered: 0, proficient: 0, developing: 0, learning: 0, total: 0 });
    expect(dash.mastery.gameplay).toMatchObject({ xp_total: 0, xp_by_project: {}, achievements: [], concepts: {} });
    expect(dash.mastery.concept_maps).toEqual({});
    expect(dash.summary.github_status).toMatchObject({ connected: false, username: null, snapshot_count: 0 });

    // GitHub OAuth token / snapshots / ingestion jobs must all be gone.
    expect(await DataRepository.getGitHubConnection(userId)).toBeNull();
    cookieStore.clear();
    cookieStore.set(SESSION_COOKIE, originalToken);
    const ghRes = await githubStatus();
    expect(ghRes.status).toBe(200);
    const gh = (await ghRes.json()) as { connection: { connected: boolean }; snapshots: unknown[]; jobs: unknown[] };
    expect(gh.connection.connected).toBe(false);
    expect(gh.snapshots).toEqual([]);
    expect(gh.jobs).toEqual([]);

    // Profile name/email preserved per existing behavior; projects/sessions/masteries cleared.
    const profile = await DataRepository.getUserProfile(userId);
    expect(profile.full_name).toBe(profileBeforeDelete.full_name);
    expect(profile.email).toBe(profileBeforeDelete.email);
    expect(await DataRepository.getProjects(userId)).toEqual([]);
  }, 30000);
});
