import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthUser, clearSessionCookies } from '@/lib/auth';
import { DataRepository } from '@/lib/db';

const patchSchema = z.object({ full_name: z.string().min(1).max(80).optional() });

export async function GET() {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const profile = await DataRepository.getUserProfile(user.id);
  const metrics = await DataRepository.getDashboardMetrics(user.id);
  return NextResponse.json({ user, profile, metrics });
}

export async function PATCH(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = patchSchema.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  const profile = await DataRepository.upsertUserProfile(user.id, { full_name: body.data.full_name });
  return NextResponse.json({ profile });
}

export async function DELETE() {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  await DataRepository.deleteUserData(user.id);
  const response = NextResponse.json({ ok: true });
  clearSessionCookies(response);
  return response;
}
