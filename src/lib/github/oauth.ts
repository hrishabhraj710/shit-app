import { NextRequest, NextResponse } from 'next/server';
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';

const STATE_COOKIE = 'shit_github_oauth_state';
const STATE_MAX_AGE = 10 * 60;
const RETURN_COOKIE = 'shit_github_return_to';

function secret(): string {
  return process.env.GITHUB_OAUTH_STATE_SECRET || process.env.AUTH_SECRET || process.env.OPENROUTER_API_KEY || 'shit-github-state-secret';
}

function b64u(input: string | Buffer): string {
  const b = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  return b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64uDec(input: string): string {
  const p = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = p.length % 4 === 0 ? '' : '='.repeat(4 - (p.length % 4));
  return Buffer.from(p + pad, 'base64').toString('utf8');
}
function sign(data: string): string {
  return b64u(createHmac('sha256', secret()).update(data).digest());
}

export function getGitHubOAuthScopes(): string {
  // Least-privilege default. Avoid public_repo (classic scope includes public repo write access).
  // Public repo metadata/contents can be read after user identity; private repos require GitHub App installation.
  return process.env.GITHUB_OAUTH_SCOPES || 'read:user';
}

export function isGitHubOAuthConfigured(): boolean {
  return Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
}

export function getGitHubAppInstallUrl(): string | null {
  const slug = process.env.GITHUB_APP_SLUG;
  if (!slug) return null;
  return `https://github.com/apps/${encodeURIComponent(slug)}/installations/new`;
}

export function githubRedirectUri(req: NextRequest): string {
  const configured = process.env.GITHUB_REDIRECT_URI;
  if (configured) return configured;
  const origin = req.nextUrl.origin;
  return `${origin}/api/github/callback`;
}

/** Only allow same-origin relative paths; block protocol-relative (`//host`), backslash, and external URLs. */
export function sanitizeReturnTo(raw: string | null | undefined, fallback = '/dashboard'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const v = raw.trim();
  if (!v.startsWith('/') || v.startsWith('//') || v.includes('\\') || /[\r\n]/.test(v)) return fallback;
  return v;
}

export async function createOAuthState(returnTo: string): Promise<string> {
  const payload = { nonce: randomBytes(16).toString('hex'), returnTo: sanitizeReturnTo(returnTo), iat: Date.now() };
  const body = b64u(JSON.stringify(payload));
  return `${body}.${sign(body)}`;
}

/** Set OAuth state + return-to cookies explicitly on the redirect NextResponse so Set-Cookie is emitted on redirects. */
export function setOAuthStateCookiesOnResponse(res: NextResponse, state: string, returnTo: string): void {
  const opts = { httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: '/', maxAge: STATE_MAX_AGE };
  res.cookies.set(STATE_COOKIE, state, opts);
  res.cookies.set(RETURN_COOKIE, sanitizeReturnTo(returnTo), opts);
}

export async function readAndClearOAuthState(req: NextRequest): Promise<{ ok: boolean; returnTo: string; error?: string }> {
  const state = req.nextUrl.searchParams.get('state') || '';
  const cookieState = req.cookies.get(STATE_COOKIE)?.value || '';
  const returnTo = sanitizeReturnTo(req.cookies.get(RETURN_COOKIE)?.value, '/dashboard');
  // Response cookie clearing is handled by the callback route via clearOAuthStateCookies.
  if (!state || !cookieState || state !== cookieState) return { ok: false, returnTo, error: 'Invalid OAuth state.' };
  const [body, sig] = state.split('.');
  if (!body || !sig) return { ok: false, returnTo, error: 'Invalid OAuth state.' };
  const expected = sign(body);
  const a = Buffer.from(sig); const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, returnTo, error: 'Invalid OAuth state signature.' };
  try {
    const payload = JSON.parse(b64uDec(body)) as { iat?: number; returnTo?: string };
    if (!payload.iat || Date.now() - payload.iat > STATE_MAX_AGE * 1000) return { ok: false, returnTo, error: 'OAuth state expired.' };
    return { ok: true, returnTo: sanitizeReturnTo(payload.returnTo, returnTo) };
  } catch {
    return { ok: false, returnTo, error: 'Invalid OAuth state payload.' };
  }
}

export function clearOAuthStateCookies(res: NextResponse): void {
  res.cookies.set(STATE_COOKIE, '', { path: '/', maxAge: 0 });
  res.cookies.set(RETURN_COOKIE, '', { path: '/', maxAge: 0 });
}
