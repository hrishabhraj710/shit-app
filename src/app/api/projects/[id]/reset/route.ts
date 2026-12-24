import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';

const bodySchema = z.object({ reset_type: z.enum(['difficulty_only', 'full_practice']) });

export async function POST(req: NextRequest, ctx: RouteContext<'/api/projects/[id]/reset'>) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await ctx.params;
  const body = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  const ok = await DataRepository.resetProject(user.id, id, body.data.reset_type);
  if (!ok) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ ok: true });
}