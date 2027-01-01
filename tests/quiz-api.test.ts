import { afterEach, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { POST } from '@/app/api/quiz/route';
import { DataRepository } from '@/lib/db';

const auth = vi.hoisted(() => ({ id: '' }));
vi.mock('@/lib/auth', () => ({ getAuthUser: async () => (auth.id ? { id: auth.id } : null) }));
const ids: string[] = [];
function account() {
  auth.id = `demo-${randomUUID()}`;
  ids.push(auth.id);
  return auth.id;
}
async function request(data: unknown, sample = false) {
  const body = JSON.stringify(data);
  return POST(
    new Request(`http://localhost/api/quiz${sample ? '?sample' : ''}`, {
      method: 'POST',
      headers: { 'x-quiz': '1', 'content-length': String(Buffer.byteLength(body)) },
      body,
    }),
  );
}
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  for (const id of ids.splice(0)) await rm(`.data/workspaces/${id}.json`, { force: true });
});
const start = { op: 'start', topic: 'SQL', practice: false, previous: null, revision: '' };

it('isolates authenticated attempts, survives disabling personalization and invalidates deleted work', async () => {
  const denied = vi.fn(async () => new Response(null, { status: 429 }));
  vi.stubGlobal('fetch', denied);
  const owner = account();
  const result = await request(start);
  expect(result.headers.get('cache-control')).toContain('no-store');
  const { quiz } = await result.json();
  const resume = { op: 'resume', attempt: quiz.attempt };
  account();
  expect((await request(resume)).status).toBe(409);
  auth.id = '';
  expect((await request(resume)).status).toBe(401);
  auth.id = owner;
  vi.stubEnv('QUIZ_PERSONALIZATION', 'off');
  const payload = {
    op: 'answer',
    attempt: quiz.attempt,
    submission: randomUUID(),
    version: 0,
    question: quiz.question.id,
    option: quiz.question.choices[0].id,
  };
  const results = await Promise.all([
    request(payload),
    request(payload),
    request({ ...payload, submission: randomUUID() }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 200, 409]);
  expect(await (await request(resume)).json()).toMatchObject({ quiz: { version: 1 } });
  await DataRepository.deleteUserData(owner);
  expect((await request(resume)).status).toBe(409);
  expect(denied).not.toHaveBeenCalled();
});

it('expires the isolated sample and never accepts it as a private quiz', async () => {
  account();
  vi.useFakeTimers({ toFake: ['Date'] });
  const { quiz } = await (await request(start, true)).json();
  const resume = { op: 'resume', attempt: quiz.attempt };
  expect((await request(resume)).status).toBe(409);
  expect((await request(resume, true)).status).toBe(200);
  vi.setSystemTime(Date.now() + 3600001);
  expect((await request(resume, true)).status).toBe(409);
});
