import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';

export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const limit = Number(searchParams.get('limit') || '20');
  const cursor = searchParams.get('cursor');
  const projectId = searchParams.get('projectId');
  const page = await DataRepository.getHistory(user.id, { limit, cursor, projectId });
  return NextResponse.json(page);
}
