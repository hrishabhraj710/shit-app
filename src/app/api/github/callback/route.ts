import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';
import { exchangeCodeForToken, fetchGitHubViewer } from '@/lib/github/api';
import { encryptSecret } from '@/lib/github/crypto';
import { clearOAuthStateCookies, githubRedirectUri, readAndClearOAuthState, sanitizeReturnTo } from '@/lib/github/oauth';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  const fail = (message: string, to = '/dashboard') => {
    const safeTo = to === '/login' ? '/login' : sanitizeReturnTo(to, '/dashboard');
    const url = new URL(safeTo, req.nextUrl.origin);
    url.searchParams.set('github_error', message.slice(0, 120));
    const res = NextResponse.redirect(url);
    clearOAuthStateCookies(res);
    return res;
  };

  if (!user) return fail('unauthorized', '/login');

  const err = req.nextUrl.searchParams.get('error');
  if (err) return fail(err);
  const code = req.nextUrl.searchParams.get('code');
  if (!code) return fail('missing_code');

  const stateCheck = await readAndClearOAuthState(req);
  if (!stateCheck.ok) return fail(stateCheck.error || 'invalid_state', stateCheck.returnTo);

  const tokenRes = await exchangeCodeForToken({
    clientId: process.env.GITHUB_CLIENT_ID || '',
    clientSecret: process.env.GITHUB_CLIENT_SECRET || '',
    code,
    redirectUri: githubRedirectUri(req),
  });
  if (!tokenRes.access_token) {
    const msg = tokenRes.error_description || tokenRes.error || 'token_exchange_failed';
    return fail(msg, stateCheck.returnTo);
  }

  const viewer = await fetchGitHubViewer(tokenRes.access_token);
  if (!viewer) return fail('viewer_fetch_failed', stateCheck.returnTo);

  const enc = encryptSecret(tokenRes.access_token);
  await DataRepository.setGitHubConnection(user.id, {
    provider: 'github',
    connected: true,
    username: viewer.login,
    avatar_url: viewer.avatar_url,
    scopes: (tokenRes.scope || '').split(/[,\s]+/).map((s) => s.trim()).filter(Boolean),
    token_ciphertext: enc.ciphertext,
    token_iv: enc.iv,
    token_tag: enc.tag,
    token_expires_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    revoked_at: null,
    last_error: null,
  });

  const ok = new URL(sanitizeReturnTo(stateCheck.returnTo, '/dashboard'), req.nextUrl.origin);
  ok.searchParams.set('github', 'connected');
  const res = NextResponse.redirect(ok);
  clearOAuthStateCookies(res);
  return res;
}
