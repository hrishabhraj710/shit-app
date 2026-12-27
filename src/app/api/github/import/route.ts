import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';

export const runtime = 'nodejs';

const schema = z.object({ snapshot_id: z.string().min(1) });

export async function POST(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = schema.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  const result = await DataRepository.importGitHubSnapshotAsProject(user.id, body.data.snapshot_id);
  if (!result) return NextResponse.json({ error: 'Snapshot not found' }, { status: 404 });
  return NextResponse.json({ ok: true, ...result });
}
