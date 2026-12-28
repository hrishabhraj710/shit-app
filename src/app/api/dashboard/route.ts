import { NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const overview = await DataRepository.getDashboardOverview(user.id);
    return NextResponse.json(overview, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/dashboard] failed:', err);
    return NextResponse.json({ error: 'Could not load your dashboard. Please retry.' }, { status: 500 });
  }
}
