import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { createOAuthState, getGitHubOAuthScopes, githubRedirectUri, isGitHubOAuthConfigured, setOAuthStateCookiesOnResponse, getGitHubAppInstallUrl, sanitizeReturnTo } from '@/lib/github/oauth';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    const login = new URL('/login', req.nextUrl.origin);
    login.searchParams.set('next', '/dashboard?github=connect');
    return NextResponse.redirect(login);
  }

  if (!isGitHubOAuthConfigured()) {
    const url = new URL('/dashboard', req.nextUrl.origin);
    url.searchParams.set('github_error', 'not_configured');
    return NextResponse.redirect(url);
  }

  const returnTo = sanitizeReturnTo(req.nextUrl.searchParams.get('returnTo'), '/dashboard');
  const state = await createOAuthState(returnTo);

  const auth = new URL('https://github.com/login/oauth/authorize');
  auth.searchParams.set('client_id', process.env.GITHUB_CLIENT_ID!);
  auth.searchParams.set('redirect_uri', githubRedirectUri(req));
  auth.searchParams.set('state', state);
  // Least-privilege default. public_repo is avoided because classic OAuth public_repo grants public-repo write scope.
  // read:user allows identity; public repo contents are readable. Private repo contents require GitHub App installation
  // (Contents:Read, Metadata:Read). Only override via GITHUB_OAUTH_SCOPES with explicit approval.
  auth.searchParams.set('scope', getGitHubOAuthScopes());
  auth.searchParams.set('allow_signup', 'false');

  // If an app install URL is configured, we still use OAuth for user identity+token.
  // The install URL is surfaced in UI for org/repo installation flows.
  void getGitHubAppInstallUrl();
  const res = NextResponse.redirect(auth.toString());
  setOAuthStateCookiesOnResponse(res, state, returnTo);
  return res;
}
