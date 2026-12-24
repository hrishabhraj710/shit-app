import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';
import { checkRateLimit, getClientKey, rateLimitResponse } from '@/lib/rate-limit';

const bodySchema = z.object({
  project_id: z.string().min(1),
  mode: z.enum(['adaptive', 'interview_battle', 'rapid_fire', 'claim_defender', 'scenario_lab', 'weakness_hunter', 'mock_interview']).optional(),
  manual_level: z.number().int().min(1).max(5).nullable().optional(),
  topic: z.string().max(120).nullable().optional(),
  question_limit: z.number().int().min(5).max(15).optional(),
});

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(getClientKey(req, 'practice:session'), 30, 10 * 60 * 1000);
  if (!rl.ok) return rateLimitResponse(rl);
  try {
    const user = await getAuthUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const json = await req.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });

    const { session, questions, resumed } = await DataRepository.getOrCreatePracticeSession(user.id, parsed.data.project_id, {
      mode: parsed.data.mode,
      manualLevel: parsed.data.manual_level ?? null,
      topic: parsed.data.topic ?? null,
      questionLimit: parsed.data.question_limit,
    });

    return NextResponse.json({ session, questions, resumed });
  } catch (err) {
    console.error('[practice/session] error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to create session' }, { status: 500 });
  }
}
