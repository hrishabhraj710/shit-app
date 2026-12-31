import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';
import { publicSubmission } from '../public-question';
import { checkRateLimit, getClientKey, rateLimitResponse } from '@/lib/rate-limit';
import type { SubmitAnswerResponse } from '@/types';

const bodySchema = z.object({
  session_id: z.string().min(1),
  project_id: z.string().min(1),
  question_id: z.string().min(1),
  selected_option: z.enum(['A', 'B', 'C', 'D']).optional(),
  response: z
    .object({
      selected_option: z.enum(['A', 'B', 'C', 'D']).optional(),
      text: z.string().max(8000).optional(),
      numeric_value: z.number().finite().optional(),
      unit: z.string().max(40).optional(),
    })
    .optional(),
  confidence: z.enum(['low', 'medium', 'high']).nullable().optional(),
  time_spent_ms: z.number().int().min(0).max(30 * 60 * 1000).optional(),
  stream: z.boolean().optional(),
});

function ndjsonStream(handler: (emit: (event: Record<string, unknown>) => void) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: Record<string, unknown>) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // client disconnected; the underlying work still completes idempotently
        }
      };
      // Heartbeat prevents proxy idle resets during long free-tier model evaluations; clients ignore `ping` events.
      const heartbeat = setInterval(() => emit({ type: 'ping' }), 5000);
      try {
        await handler(emit);
      } catch (err: unknown) {
        emit({ type: 'error', error: err instanceof Error ? err.message : 'Failed to submit answer' });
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
  const rl = checkRateLimit(getClientKey(req, 'practice:submit'), 120, 10 * 60 * 1000);
  if (!rl.ok) return rateLimitResponse(rl);
  try {
    const user = await getAuthUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const json = await req.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });

    const body = parsed.data;
    const response = body.response || (body.selected_option ? { selected_option: body.selected_option } : undefined);
    if (!response || (!response.selected_option && !response.text && typeof response.numeric_value !== 'number')) {
      return NextResponse.json({ error: 'An answer is required.' }, { status: 400 });
    }

    const wantsStream = body.stream === true || req.headers.get('accept')?.includes('application/x-ndjson');
    const payload = {
      session_id: body.session_id,
      project_id: body.project_id,
      question_id: body.question_id,
      response,
      selected_option: response.selected_option,
      confidence: body.confidence ?? null,
      time_spent_ms: body.time_spent_ms,
    };

    if (wantsStream) {
      return ndjsonStream(async (emit) => {
        emit({ type: 'stage', stage: 'validating', message: 'Validating answer…' });
        const result: SubmitAnswerResponse = await DataRepository.submitAnswer(user.id, payload, {
          onEvaluating: () => emit({ type: 'stage', stage: 'evaluating', message: 'Evaluating technical correctness…' }),
          onPersisting: () => emit({ type: 'stage', stage: 'persisting', message: 'Updating mastery and session history…' }),
        });
        if (result.session_stats.is_session_complete) {
          const summary = await DataRepository.getSessionSummary(user.id, body.session_id);
          const shouldReport = summary?.mode === 'mock_interview' || summary?.mode === 'project_technical';
          if (shouldReport && summary && !summary.report) {
            result.report = await DataRepository.completeSessionReport(user.id, body.session_id);
          } else if (summary?.report) {
            result.report = summary.report;
          }
        }
        emit({ type: 'result', result: publicSubmission(result) });
      });
    }

    const result = await DataRepository.submitAnswer(user.id, payload);
    if (result.session_stats.is_session_complete) {
      const summary = await DataRepository.getSessionSummary(user.id, body.session_id);
      const shouldReport = summary?.mode === 'mock_interview' || summary?.mode === 'project_technical';
      if (shouldReport && summary && !summary.report) {
        result.report = await DataRepository.completeSessionReport(user.id, body.session_id);
      } else if (summary?.report) {
        result.report = summary.report;
      }
    }
    return NextResponse.json(publicSubmission(result));
  } catch (err) {
    console.error('[practice/submit] error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to submit answer' }, { status: 500 });
  }
}
