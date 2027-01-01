import { afterEach, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { DataRepository as db } from '@/lib/db';
import { transition, type Command } from '@/lib/quiz/engine';
import { GET } from '@/app/api/admin/product/route';
import { sampleAction } from '@/lib/quiz/samples';

const store = vi.hoisted(() => new Map<string, { body: string; etag: string }>());
vi.mock('@vercel/blob', () => {
  class BlobPreconditionFailedError extends Error {}
  return {
    BlobPreconditionFailedError,
    get: async (path: string, opts: { access: string; useCache: boolean }) => {
      expect(opts).toMatchObject({ access: 'private', useCache: false });
      const item = store.get(path);
      if (!item) return null;
      return { statusCode: 200, stream: new Response(item.body).body, blob: { etag: `W/${item.etag}` } };
    },
    put: async (
      path: string,
      body: string,
      opts: { ifMatch?: string; allowOverwrite?: boolean; access: string },
    ) => {
      expect(opts.access).toBe('private');
      const current = store.get(path);
      if (!opts.ifMatch) expect(opts.allowOverwrite).toBe(false);
      if (current?.etag !== opts.ifMatch) throw new BlobPreconditionFailedError();
      store.set(path, { body, etag: `"${crypto.randomUUID()}"` });
    },
    list: async ({ prefix }: { prefix: string }) => ({
      hasMore: false,
      blobs: [...store.keys()]
        .filter((k) => k.startsWith(prefix))
        .map((pathname) => ({ pathname, size: 1000 })),
    }),
  };
});
afterEach(() => {
  vi.unstubAllEnvs();
  store.clear();
});
const start = { op: 'start', previous: null, revision: '', practice: false, topic: 'SQL' } as const;
it('handles competing ETags across workspace writers, samples and aggregate metrics', async () => {
  vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'mock-only');
  vi.stubEnv('AI_DASHBOARD_TOKEN', 'test-only');
  const owner = randomUUID();
  const send = (c: Command) =>
    db.quickQuiz(
      owner,
      c.op === 'resume',
      (book) => transition(book, c),
      () => {},
    );
  await db.upsertUserProfile(owner, { email: 'example@example.invalid' });
  const result = await send(start);
  if (!('quiz' in result) || !result.quiz || !('question' in result.quiz)) throw Error('Missing question');
  const q = result.quiz.question;
  const cmd = {
    op: 'answer',
    attempt: result.quiz.attempt,
    version: 0,
    question: q.id,
    option: q.choices[0].id,
    submission: randomUUID(),
  } as const;
  const both = await Promise.all([
    send(cmd),
    send(cmd),
    db.upsertUserProfile(owner, { full_name: 'Changed' }),
  ]);
  expect(both[0]).toEqual(both[1]);
  expect(await db.getUserProfile(owner)).toMatchObject({ full_name: 'Changed' });
  await expect(send({ ...cmd, submission: randomUUID() })).rejects.toThrow();
  expect(await send({ op: 'resume', attempt: cmd.attempt })).toMatchObject({ quiz: { version: 1 } });
  await sampleAction(start, randomUUID(), 'direct');
  const url = 'http://localhost/api/admin/product';
  expect((await GET(new Request(url))).status).toBe(403);
  const metrics = await (
    await GET(new Request(url, { headers: { authorization: 'Bearer test-only' } }))
  ).json();
  expect(metrics).toMatchObject({ registeredUsers: 1, started: 1, anonymousSampleUsers: 1, partial: false });
  expect(JSON.stringify(metrics)).not.toContain(owner);
  await db.deleteUserData(owner);
  await expect(send(cmd)).rejects.toThrow();
});
