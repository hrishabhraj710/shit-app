import { NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';
import { getDecryptedGitHubToken } from '@/lib/github/server';
import { revokeGitHubToken } from '@/lib/github/api';

export const runtime = 'nodejs';

export async function POST() {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const token = await getDecryptedGitHubToken(user.id);
  if (token) await revokeGitHubToken(token);
  await DataRepository.setGitHubConnection(user.id, {
    provider: 'github',
    connected: false,
    username: undefined,
    avatar_url: undefined,
    scopes: [],
    token_ciphertext: undefined,
    token_iv: undefined,
    token_tag: undefined,
    token_expires_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    revoked_at: new Date().toISOString(),
    last_error: null,
  });
  return NextResponse.json({ ok: true });
}
