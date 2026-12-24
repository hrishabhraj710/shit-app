import { NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await ctx.params;
  const summary = await DataRepository.getSessionSummary(user.id, id);
  if (!summary) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  let report = summary.report;
  if (!report && summary.mode === 'mock_interview' && summary.status === 'completed') {
    report = await DataRepository.completeSessionReport(user.id, id);
  }
  return NextResponse.json({ session: summary, report });
}