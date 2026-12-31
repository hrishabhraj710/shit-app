import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';

const schema = z.object({
  claim_id: z.string().min(1),
  clarification: z.string().trim().min(1).max(1000),
});

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await ctx.params;
  const body = schema.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  const record = await DataRepository.saveClaimClarification(user.id, id, body.data.claim_id, body.data.clarification);
  if (!record) return NextResponse.json({ error: 'Claim not found' }, { status: 404 });
  return NextResponse.json({ ok: true, record });
}
