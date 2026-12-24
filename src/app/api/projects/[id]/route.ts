import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';

export async function GET(_req: NextRequest, ctx: RouteContext<'/api/projects/[id]'>) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await ctx.params;
  const project = await DataRepository.getProjectById(user.id, id);
  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const masteries = await DataRepository.getTopicMasteryForProject(user.id, id);
  const sessions = await DataRepository.getProjectSessionHistory(user.id, id);
  return NextResponse.json({ project, masteries, sessions });
}