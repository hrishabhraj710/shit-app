import { createHash, randomUUID } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';
import { checkRateLimit, getClientKey, rateLimitResponse } from '@/lib/rate-limit';
import { analyze, command, Conflict, parser, replaceSource, transition } from '@/lib/quiz/engine';
import { sampleAction } from '@/lib/quiz/samples';
import { sharedStore } from '@/lib/db/private-store';

export const runtime = 'nodejs';
export const maxDuration = 10;
const limit = 1024 * 1024;

// Fixed worker program. Input bytes are data only; terminate CPU-heavy PDFs on expiry.
async function pdfText(bytes: Buffer, signal: AbortSignal) {
  const worker = new Worker(
    `
    const {parentPort,workerData}=require('node:worker_threads');
    import('unpdf').then(({extractText})=>extractText(workerData,{mergePages:true}))
      .then(({text})=>parentPort.postMessage(text.slice(0,50000)))
      .catch(()=>parentPort.postMessage(''));
  `,
    {
      eval: true,
      workerData: new Uint8Array(bytes),
      resourceLimits: { maxOldGenerationSizeMb: 128 },
      stdout: true,
      stderr: true,
    },
  );
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(4000)]);
  try {
    return await new Promise<string>((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
      timeout.addEventListener('abort', () => resolve(''), { once: true });
    });
  } finally {
    await worker.terminate();
  }
}

export async function POST(req: Request) {
  const spans: string[] = [];
  const incoming = req.headers.get('x-quiz-trace') ?? '';
  const trace = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(incoming) ? incoming : randomUUID();
  let start = performance.now();
  const mark = (name: string) => {
    const end = performance.now();
    spans.push(`${name};dur=${(end - start).toFixed(2)}`);
    start = end;
  };
  const respond = (data: unknown, status = 200) =>
    Response.json(data, {
      status,
      headers: {
        'Cache-Control': 'private, no-store',
        'Server-Timing': spans.join(', '),
        'X-Quiz-Trace': trace,
      },
    });
  const bad = () => respond({ error: 'Invalid quiz request.' }, 400);
  if (req.headers.get('x-quiz') !== '1' || req.headers.get('sec-fetch-site') === 'cross-site') return bad();
    const sample = new URL(req.url).searchParams.has('sample');
  const upload = req.headers.get('content-type')?.startsWith('multipart/form-data');
  const size = Number(req.headers.get('content-length'));
  if (!size || size > (upload ? limit + 4096 : 2048)) return bad();
  const global = checkRateLimit('quiz:all', 1200, 60000);
  if (!global.ok) return rateLimitResponse(global);
  const rl = checkRateLimit(
    getClientKey(req, upload ? 'quiz:file' : sample ? 'quiz:sample' : 'quiz'),
    upload ? 20 : 300,
    60000,
  );
  if (!rl.ok) return rateLimitResponse(rl);
  try {
    if ((process.env.VERCEL && !sharedStore()) || process.env.QUIZ_DISABLED === 'true')
      return respond({ error: 'Quick quizzes are unavailable on this host.' }, 503);
    const visitor = req.headers.get('x-sample-visitor') ?? '';
    const source = (req.headers.get('x-acquisition') ?? '')
      .split(':')
      .slice(0, 3)
      .map((s) =>
        /^(direct|google|linkedin|instagram|reddit|github|referral|organic|social|email|beta|launch|campus|newsletter|other)$/.test(
          s,
        )
          ? s
          : 'other',
      )
      .join(':');
    const user = sample ? null : await getAuthUser();
    mark('auth');
    if (!sample && !user) return respond({ error: 'Sign in before using a private résumé.' }, 401);
    if (user && !checkRateLimit(`quiz:${user.id}`, 240, 60000).ok)
      return respond({ error: 'Please pause before retrying.' }, 429);
    if (upload) {
      if (!user || process.env.QUIZ_PERSONALIZATION === 'off') return bad();
      const form = await req.formData();
      const file = form.get('resume');
      if (!(file instanceof File) || !file.size || file.size > limit || !/\.(txt|pdf)$/i.test(file.name))
        return bad();
      const bytes = Buffer.from(await file.arrayBuffer());
      const revision = createHash('sha256').update(bytes).digest('hex');
      mark('body');
      const previous = String(form.get('previous') || '') || null;
      const expected = String(form.get('revision') || '');
      const practice = form.get('practice') === 'true';
      const { cached, epoch } = await DataRepository.quickQuiz(
        user.id,
        true,
        (b, _, epoch) => ({
          epoch,
          cached: b.source?.parser === parser && b.source.revision === revision ? b.source : null,
        }),
        mark,
      );
      const text = cached
        ? ''
        : /\.pdf$/i.test(file.name)
          ? await pdfText(bytes, req.signal)
          : new TextDecoder('utf-8', { fatal: true }).decode(bytes).slice(0, 50000);
      mark('parse');
      if (!cached && !text.trim())
        return respond({ error: 'No readable text. Try a text PDF, TXT or a sample.' }, 422);
      const analysis = cached ?? analyze(text, revision);
      mark('match');
      const result = await DataRepository.quickQuiz(
        user.id,
        false,
        (book, resume, currentEpoch) => {
          if (
            req.signal.aborted ||
            currentEpoch !== epoch ||
            (book.source?.revision ?? resume?.id ?? '') !== expected
          )
            throw new Conflict();
          book.acquisition ??= source;
          return replaceSource(book, analysis, previous, practice);
        },
        mark,
      );
      return respond(result);
    }
    const parsed = command.safeParse(await req.json());
    if (!parsed.success) return bad();
    const c = parsed.data;
    if (sample) {
      return respond(await sampleAction(c, /^[a-f0-9-]{36}$/.test(visitor) ? visitor : '', source));
    }
    if (!user) return bad();
    const result = await DataRepository.quickQuiz(
      user.id,
      c.op === 'status' || c.op === 'resume',
      (book, resume) => {
        if (!book.source && resume) book.source = analyze(resume.extracted_text ?? '', resume.id);
        if (c.op === 'start') book.acquisition ??= source;
        if (req.signal.aborted) throw new Conflict();
        if (c.op === 'start' && process.env.QUIZ_PERSONALIZATION === 'off') throw new Conflict();
        return transition(book, c);
      },
      mark,
    );
    return respond(result);
  } catch (e) {
    return e instanceof Conflict
      ? respond({ error: 'Quiz changed or expired. Reload to check saved progress.' }, 409)
      : respond({ error: 'Unable to confirm this request. Retry or try a sample.' }, 503);
  }
}
