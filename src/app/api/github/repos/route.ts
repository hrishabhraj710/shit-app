import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';
import { getDecryptedGitHubToken } from '@/lib/github/server';
import { listViewerRepos } from '@/lib/github/api';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const token = await getDecryptedGitHubToken(user.id);
  if (!token) return NextResponse.json({ error: 'GitHub not connected' }, { status: 400 });
  const page = Number(req.nextUrl.searchParams.get('page') || '1');
  try {
    const repos = await listViewerRepos(token, Number.isFinite(page) ? page : 1, 50);
    return NextResponse.json({
      repos: repos.map((r) => ({
        id: r.id,
        owner: r.owner?.login,
        name: r.name,
        full_name: r.full_name,
        private: r.private,
        default_branch: r.default_branch,
        html_url: r.html_url,
        description: r.description ?? null,
        updated_at: r.updated_at ?? null,
        pushed_at: r.pushed_at ?? null,
      })),
    });
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 401 || status === 403) {
      await DataRepository.setGitHubConnection(user.id, {
        ...(await DataRepository.getGitHubConnection(user.id))!,
        connected: false,
        revoked_at: new Date().toISOString(),
        last_error: 'GitHub token expired or revoked. Reconnect required.',
        updated_at: new Date().toISOString(),
      }).catch(() => undefined);
      return NextResponse.json({ error: 'GitHub authorization expired/revoked. Please reconnect.' }, { status: 401 });
    }
    return NextResponse.json({ error: 'Failed to list repositories' }, { status: 500 });
  }
}
