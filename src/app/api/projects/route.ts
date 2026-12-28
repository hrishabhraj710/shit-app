import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';

export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (req.nextUrl.searchParams.get('includeSessions') === '1') {
    const { projects, sessions } = await DataRepository.getProjectsWithSessions(user.id);
    return NextResponse.json({ projects, sessions });
  }
  const projects = await DataRepository.getProjects(user.id);
  return NextResponse.json({ projects });
}
