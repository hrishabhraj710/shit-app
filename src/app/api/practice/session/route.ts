import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';
import { publicQuestion } from '../public-question';
import { checkRateLimit, getClientKey, rateLimitResponse } from '@/lib/rate-limit';

export const maxDuration = 60;

const bodySchema = z.object({
  project_id: z.string().min(1),
  project_ai: z.boolean().optional(),
  mode: z.enum(['adaptive', 'interview_battle', 'rapid_fire', 'claim_defender', 'scenario_lab', 'weakness_hunter', 'mock_interview', 'project_technical']).optional(),
  manual_level: z.number().int().min(1).max(5).nullable().optional(),
  topic: z.string().max(120).nullable().optional(),
  question_limit: z.number().int().min(5).max(15).optional(),
  stream: z.boolean().optional(),
});

/**
 * NDJSON stream with immediate stage events + periodic heartbeats.
 * Non-streaming session generation can otherwise write zero response bytes for tens of
 * seconds, which triggers proxy idle-connection resets on serverless hosts.
 */
function sessionNdjsonStream(handler: (emit: (event: Record<string, unknown>) => void) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: Record<string, unknown>) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // client disconnected; keep session creation idempotent
        }
      };
      const heartbeat = setInterval(() => emit({ type: 'ping' }), 5000);
      try {
        await handler(emit);
      } catch (err: unknown) {
        emit({ type: 'error', error: err instanceof Error && (!process.env.VERCEL || err.message.startsWith('No usable project evidence.')) ? err.message : 'Failed to create session' });
      } finally {
        clearInterval(heartbeat);
        try { controller.close(); } catch { /* already closed */ }
      }
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(getClientKey(req, 'practice:session'), 30, 10 * 60 * 1000);
  if (!rl.ok) return rateLimitResponse(rl);
  try {
    const user = await getAuthUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const json = await req.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });

    const body = parsed.data;
    const options = {
      projectAI: body.project_ai === true,
      mode: body.mode,
      manualLevel: body.manual_level ?? null,
      topic: body.topic ?? null,
      questionLimit: body.question_limit,
    };
    const wantsStream = body.stream === true || req.headers.get('accept')?.includes('application/x-ndjson');

    if (wantsStream) {
      return sessionNdjsonStream(async (emit) => {
        try {
          emit({ type: 'stage', stage: 'blueprint', message: 'Building your adaptive question blueprint…' });
          const result = await DataRepository.getOrCreatePracticeSession(user.id, body.project_id, options, {
            deadlineMs: Date.now() + 35_000,
            onProgress: (completed, total) => {
              emit({ type: 'stage', stage: 'generating', message: `Prepared ${completed} of ${total} grounded questions…` });
            },
          });
          emit({ type: 'result', result: {...result, questions: result.questions.map(publicQuestion)} });
        } catch (err: unknown) {
          await DataRepository.generationFailed(user.id,body.project_id).catch(()=>undefined);
          throw err;
        }
      });
    }

    // Non-streaming callers receive no heartbeat bytes until the final JSON response. Keep the
    // generation budget at 20s (plus <2s persistence overhead) so responses arrive well before
    // ~30s proxy idle-connection resets. Streaming NDJSON (35s budget + 5s heartbeats) is preferred.
    const { session, questions, resumed } = await DataRepository.getOrCreatePracticeSession(
      user.id,
      body.project_id,
      options,
      { deadlineMs: Date.now() + 20_000 }
    ).catch(async e=>{
      await DataRepository.generationFailed(user.id,body.project_id).catch(()=>undefined);
      throw e;
    });
    return NextResponse.json({ session, questions:questions.map(publicQuestion), resumed });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error && (!process.env.VERCEL || err.message.startsWith('No usable project evidence.')) ? err.message : 'Failed to create session' }, { status: 500 });
  }
}
