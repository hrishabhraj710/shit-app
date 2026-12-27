import { NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';

export const runtime = 'nodejs';

export async function GET() {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const state = await DataRepository.getGitHubState(user.id);
  return NextResponse.json(state);
}
