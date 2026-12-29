import { describe, expect, it, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { NextRequest } from 'next/server';
import fs from 'node:fs/promises';
import path from 'node:path';

const { cookieStore } = vi.hoisted(() => ({ cookieStore: new Map<string, string>() }));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieStore.has(name) ? { name, value: cookieStore.get(name)! } : undefined),
    set: (a: unknown, b?: unknown) => {
      if (typeof a === 'object' && a !== null) {
        const o = a as { name: string; value: string };
        if (o.value) cookieStore.set(o.name, o.value); else cookieStore.delete(o.name);
      } else {
        const n = String(a);
        const v = String(b ?? '');
        if (v) cookieStore.set(n, v); else cookieStore.delete(n);
      }
    },
    delete: (name: string) => { cookieStore.delete(name); },
  }),
}));

import { SESSION_COOKIE, createSessionToken } from '../src/lib/auth-session';
import {
  createOAuthState,
  getGitHubOAuthScopes,
  githubRedirectUri,
  readAndClearOAuthState,
  sanitizeReturnTo,
} from '../src/lib/github/oauth';
import { decryptSecret, encryptSecret } from '../src/lib/github/crypto';
import { DataRepository } from '../src/lib/db';
import { getDecryptedGitHubToken } from '../src/lib/github/server';
import { GET as connectRoute } from '../src/app/api/github/connect/route';
import { GET as callbackRoute } from '../src/app/api/github/callback/route';
import { GET as statusRoute } from '../src/app/api/github/status/route';
import { GET as reposRoute } from '../src/app/api/github/repos/route';
import { POST as disconnectRoute } from '../src/app/api/github/disconnect/route';
import { POST as ingestRoute } from '../src/app/api/github/ingest/route';

const TEST_CLIENT_ID = 'Iv1.testclientid1234';
const TEST_CLIENT_SECRET = 'test_client_secret_do_not_leak_987654321';
const TEST_ENC_KEY = 'test-github-encryption-key-0123456789abcdef0123456789abcdef';
const TEST_REDIRECT = 'https://shit-app-seven.vercel.app/api/github/callback';
const FAKE_OAUTH_TOKEN = 'gho_fake_test_token_abcdef1234567890';

const createdUserIds: string[] = [];
let uidCounter = 0;

function signIn(): { userId: string; token: string } {
  uidCounter += 1;
  const userId = `gh-oauth-test-user-${Date.now()}-${uidCounter}`;
  createdUserIds.push(userId);
  const token = createSessionToken({ uid: userId, email: `${userId}@example.com`, name: 'GH Test', is_demo: true });
  cookieStore.clear();
  cookieStore.set(SESSION_COOKIE, token);
  return { userId, token };
}

function cookieHeader(): string {
  return Array.from(cookieStore.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

function makeReq(url: string, init?: RequestInit): NextRequest {
  const headers = new Headers(init?.headers || {});
  const ch = cookieHeader();
  if (ch) headers.set('cookie', ch);
  return new NextRequest(url, { method: init?.method || 'GET', headers, body: init?.body ?? undefined });
}

function applySetCookies(res: Response) {
  const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const raw of list) {
    const pair = raw.split(';')[0];
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const name = pair.slice(0, idx).trim();
    const value = pair.slice(idx + 1).trim();
    const attrs = raw.toLowerCase();
    if (attrs.includes('max-age=0') || value === '') cookieStore.delete(name);
    else cookieStore.set(name, value);
  }
}

beforeEach(() => {
  Object.assign(process.env, {
    AI_DISABLE_EXTERNAL_CALLS: 'true',
    AI_FORCE_DETERMINISTIC: 'true',
    AI_FREE_ONLY: 'true',
    AI_ALLOW_PAID_MODELS: 'false',
    AUTH_SECRET: 'github-oauth-test-auth-secret',
    GITHUB_CLIENT_ID: TEST_CLIENT_ID,
    GITHUB_CLIENT_SECRET: TEST_CLIENT_SECRET,
    GITHUB_TOKEN_ENCRYPTION_KEY: TEST_ENC_KEY,
    GITHUB_REDIRECT_URI: TEST_REDIRECT,
  });
  delete process.env.GITHUB_OAUTH_SCOPES;
  delete process.env.GITHUB_APP_SLUG;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_STORE_ID;
  delete process.env.VERCEL;
  delete process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  delete process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  cookieStore.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

afterAll(async () => {
  const root = path.join(process.cwd(), '.data', 'workspaces');
  for (const uid of createdUserIds) {
    const safe = uid.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
    await fs.rm(path.join(root, `${safe}.json`), { force: true }).catch(() => undefined);
  }
});

describe('GitHub OAuth scopes and return URL validation', () => {
  it('defaults to read:user only (no repo or public_repo write scopes)', () => {
    const scope = getGitHubOAuthScopes();
    expect(scope).toBe('read:user');
    expect(scope).not.toContain('repo');
    expect(scope).not.toContain('public_repo');
  });

  it('sanitizes returnTo against open redirects', () => {
    expect(sanitizeReturnTo('/dashboard')).toBe('/dashboard');
    expect(sanitizeReturnTo('/#upload')).toBe('/#upload');
    expect(sanitizeReturnTo('//evil.example')).toBe('/dashboard');
    expect(sanitizeReturnTo('https://evil.example')).toBe('/dashboard');
    expect(sanitizeReturnTo('/\\evil.example')).toBe('/dashboard');
    expect(sanitizeReturnTo('javascript:alert(1)')).toBe('/dashboard');
    expect(sanitizeReturnTo('', '/dashboard')).toBe('/dashboard');
  });

  it('builds redirect_uri from GITHUB_REDIRECT_URI regardless of Host header spoofing', () => {
    const req = makeReq('https://evil-host.example/api/github/connect');
    expect(githubRedirectUri(req)).toBe(TEST_REDIRECT);
    delete process.env.GITHUB_REDIRECT_URI;
    const req2 = makeReq('https://shit-app-seven.vercel.app/api/github/connect');
    expect(githubRedirectUri(req2)).toBe('https://shit-app-seven.vercel.app/api/github/callback');
  });
});

describe('GitHub OAuth state CSRF + signature + expiry', () => {
  it('accepts a matching signed unexpired state cookie and rejects mismatches', async () => {
    const state = await createOAuthState('/#upload');
    cookieStore.set('shit_github_oauth_state', state);
    cookieStore.set('shit_github_return_to', '/#upload');
    const good = await readAndClearOAuthState(makeReq(`https://shit-app-seven.vercel.app/api/github/callback?state=${encodeURIComponent(state)}&code=x`));
    expect(good).toMatchObject({ ok: true, returnTo: '/#upload' });

    cookieStore.set('shit_github_oauth_state', 'different-cookie-state');
    const mismatch = await readAndClearOAuthState(makeReq(`https://shit-app-seven.vercel.app/api/github/callback?state=${encodeURIComponent(state)}&code=x`));
    expect(mismatch.ok).toBe(false);
  });

  it('rejects tampered signatures and expired states', async () => {
    const state = await createOAuthState('/dashboard');
    const [body] = state.split('.');
    const tampered = `${body}.${'A'.repeat(43)}`;
    cookieStore.set('shit_github_oauth_state', tampered);
    const badSig = await readAndClearOAuthState(makeReq(`https://shit-app-seven.vercel.app/api/github/callback?state=${encodeURIComponent(tampered)}`));
    expect(badSig.ok).toBe(false);

    cookieStore.clear();
    const realState = await createOAuthState('/dashboard');
    cookieStore.set('shit_github_oauth_state', realState);
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 11 * 60 * 1000);
    const expired = await readAndClearOAuthState(makeReq(`https://shit-app-seven.vercel.app/api/github/callback?state=${encodeURIComponent(realState)}`));
    expect(expired.ok).toBe(false);
    expect(expired.error).toContain('expired');
    nowSpy.mockRestore();
  });

  it('sanitizes protocol-relative returnTo embedded in signed state', async () => {
    const state = await createOAuthState('//evil.example/phish');
    cookieStore.set('shit_github_oauth_state', state);
    const res = await readAndClearOAuthState(makeReq(`https://shit-app-seven.vercel.app/api/github/callback?state=${encodeURIComponent(state)}`));
    expect(res.ok).toBe(true);
    expect(res.returnTo).toBe('/dashboard');
  });
});

describe('GitHub OAuth routes: connect -> callback -> status/repos -> disconnect', () => {
  it('redirects unauthenticated connect to /login and blocks unconfigured connect', async () => {
    const unauth = await connectRoute(makeReq('https://shit-app-seven.vercel.app/api/github/connect'));
    expect(unauth.status).toBe(307);
    expect(unauth.headers.get('location')).toContain('/login?next=');

    signIn();
    delete process.env.GITHUB_CLIENT_ID;
    const unconfigured = await connectRoute(makeReq('https://shit-app-seven.vercel.app/api/github/connect'));
    expect(unconfigured.status).toBe(307);
    const uncLoc = new URL(unconfigured.headers.get('location')!);
    expect(uncLoc.origin).toBe('https://shit-app-seven.vercel.app');
    expect(uncLoc.hash).toBe('#upload');
    expect(uncLoc.searchParams.get('github_error')).toBe('not_configured');
  });

  it('initiates OAuth with read:user scope, state cookie, and configured redirect_uri; rejects bad state in callback without token exchange', async () => {
    signIn();
    const startRes = await connectRoute(makeReq('https://shit-app-seven.vercel.app/api/github/connect?returnTo=' + encodeURIComponent('/#upload')));
    expect(startRes.status).toBe(307);
    const loc = new URL(startRes.headers.get('location')!);
    expect(loc.origin + loc.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(loc.searchParams.get('client_id')).toBe(TEST_CLIENT_ID);
    expect(loc.searchParams.get('redirect_uri')).toBe(TEST_REDIRECT);
    expect(loc.searchParams.get('scope')).toBe('read:user');
    const state = loc.searchParams.get('state')!;
    expect(state).toBeTruthy();
    const setCookieHeader = startRes.headers.getSetCookie().join('; ');
    expect(setCookieHeader).toContain('shit_github_oauth_state=');
    expect(setCookieHeader).toContain('HttpOnly');
    expect(setCookieHeader.toLowerCase()).toContain('samesite=lax');
    applySetCookies(startRes);
    expect(cookieStore.get('shit_github_oauth_state')).toBe(state);

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const badCallback = await callbackRoute(makeReq('https://shit-app-seven.vercel.app/api/github/callback?code=abc&state=wrong-state'));
    expect(badCallback.status).toBe(307);
    expect(badCallback.headers.get('location')).toContain('github_error=');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('completes server-side token exchange, encrypts token at rest, never exposes token via status, isolates users, and disconnects with revocation', async () => {
    const { userId } = signIn();
    const startRes = await connectRoute(makeReq('https://shit-app-seven.vercel.app/api/github/connect?returnTo=' + encodeURIComponent('/#upload')));
    applySetCookies(startRes);
    const authUrl = new URL(startRes.headers.get('location')!);
    const state = authUrl.searchParams.get('state')!;

    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === 'https://github.com/login/oauth/access_token') {
        expect(init?.method).toBe('POST');
        const body = JSON.parse(String(init?.body)) as Record<string, string>;
        expect(body.client_id).toBe(TEST_CLIENT_ID);
        expect(body.client_secret).toBe(TEST_CLIENT_SECRET);
        expect(body.redirect_uri).toBe(TEST_REDIRECT);
        expect(body.code).toBe('oauth_code_123');
        return new Response(JSON.stringify({ access_token: FAKE_OAUTH_TOKEN, token_type: 'bearer', scope: 'read:user' }), { status: 200 });
      }
      if (url === 'https://api.github.com/user') {
        expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${FAKE_OAUTH_TOKEN}`);
        return new Response(JSON.stringify({ login: 'synthetic-gh-user', avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' }), { status: 200 });
      }
      if (url.startsWith('https://api.github.com/user/repos')) {
        expect(url).toContain('visibility=public');
        expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${FAKE_OAUTH_TOKEN}`);
        return new Response(JSON.stringify([
          { id: 11, name: 'pub-repo', full_name: 'synthetic-gh-user/pub-repo', owner: { login: 'synthetic-gh-user' }, private: false, default_branch: 'main' },
        ]), { status: 200 });
      }
      if (url.startsWith('https://api.github.com/applications/') && init?.method === 'DELETE') {
        const authHeader = (init?.headers as Record<string, string>).Authorization || '';
        expect(authHeader.startsWith('Basic ')).toBe(true);
        expect(JSON.parse(String(init?.body))).toEqual({ access_token: FAKE_OAUTH_TOKEN });
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected fetch in test: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const cbRes = await callbackRoute(makeReq(`https://shit-app-seven.vercel.app/api/github/callback?code=oauth_code_123&state=${encodeURIComponent(state)}`));
    expect(cbRes.status).toBe(307);
    expect(cbRes.headers.get('location')).toBe('https://shit-app-seven.vercel.app/?github=connected#upload');
    applySetCookies(cbRes);
    // State cookies cleared after callback.
    expect(cookieStore.get('shit_github_oauth_state')).toBeUndefined();
    expect(cbRes.headers.getSetCookie().join(';')).toContain('Max-Age=0');

    const stored = await DataRepository.getGitHubConnection(userId);
    expect(stored?.connected).toBe(true);
    expect(stored?.token_ciphertext).toBeTruthy();
    expect(JSON.stringify(stored)).not.toContain(FAKE_OAUTH_TOKEN);
    expect(decryptSecret({ ciphertext: stored!.token_ciphertext!, iv: stored!.token_iv!, tag: stored!.token_tag! })).toBe(FAKE_OAUTH_TOKEN);
    expect(await getDecryptedGitHubToken(userId)).toBe(FAKE_OAUTH_TOKEN);

    const statusRes = await statusRoute();
    const statusText = await statusRes.text();
    expect(statusText).not.toContain(FAKE_OAUTH_TOKEN);
    expect(statusText).not.toContain('token_ciphertext');
    expect(statusText).not.toContain('token_iv');
    expect(statusText).not.toContain('token_tag');
    const statusBody = JSON.parse(statusText);
    expect(statusBody).toMatchObject({ configured: true, connection: { connected: true, username: 'synthetic-gh-user', scopes: ['read:user'], hasToken: true } });

    // User isolation: another user cannot see or use this user's token/repos.
    signIn();
    const otherStatus = await (await statusRoute()).json();
    expect(otherStatus.connection.connected).toBe(false);
    const otherRepos = await reposRoute(makeReq('https://shit-app-seven.vercel.app/api/github/repos'));
    expect(otherRepos.status).toBe(400);

    // Back to original user for repos listing + disconnect.
    cookieStore.clear();
    cookieStore.set(SESSION_COOKIE, createSessionToken({ uid: userId, email: 'u@example.com', name: 'GH Test', is_demo: true }));
    const reposRes = await reposRoute(makeReq('https://shit-app-seven.vercel.app/api/github/repos'));
    expect(reposRes.status).toBe(200);
    const reposBody = await reposRes.json();
    expect(reposBody.repos).toHaveLength(1);
    expect(reposBody.repos[0]).toMatchObject({ full_name: 'synthetic-gh-user/pub-repo', private: false });
    expect(JSON.stringify(reposBody)).not.toContain(FAKE_OAUTH_TOKEN);

    const discRes = await disconnectRoute();
    expect(discRes.status).toBe(200);
    expect(await discRes.json()).toEqual({ ok: true });
    const afterDisc = await (await statusRoute()).json();
    expect(afterDisc.connection.connected).toBe(false);
    expect(afterDisc.connection.hasToken).toBe(false);
    expect(await getDecryptedGitHubToken(userId)).toBeNull();
    // Confirm revocation call reached GitHub.
    expect(fetchMock.mock.calls.some(([u, init]) => String(u).startsWith('https://api.github.com/applications/') && (init as RequestInit | undefined)?.method === 'DELETE')).toBe(true);
  });

  it('rejects private repository ingestion on classic OAuth without fetching file trees', async () => {
    const { userId } = signIn();
    const enc = encryptSecret(FAKE_OAUTH_TOKEN);
    await DataRepository.setGitHubConnection(userId, {
      provider: 'github', connected: true, username: 'synthetic-gh-user', scopes: ['read:user'],
      token_ciphertext: enc.ciphertext, token_iv: enc.iv, token_tag: enc.tag,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    } as never);

    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === 'https://api.github.com/repos/synthetic-gh-user/private-repo') {
        return new Response(JSON.stringify({ id: 5, name: 'private-repo', full_name: 'synthetic-gh-user/private-repo', private: true, default_branch: 'main', owner: { login: 'synthetic-gh-user' } }), { status: 200 });
      }
      throw new Error(`Unexpected fetch (private tree must not be fetched): ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await ingestRoute(makeReq('https://shit-app-seven.vercel.app/api/github/ingest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repo_full_name: 'synthetic-gh-user/private-repo' }),
    }));
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toContain('Private repositories');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
