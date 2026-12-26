import { describe, expect, it, beforeAll, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { cookieStore, mockVerify, mockSignUp, mockSignIn } = vi.hoisted(() => ({
  cookieStore: new Map<string, string>(),
  mockVerify: vi.fn(),
  mockSignUp: vi.fn(),
  mockSignIn: vi.fn(),
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieStore.has(name) ? { name, value: cookieStore.get(name)! } : undefined),
    set: () => undefined,
    delete: () => undefined,
  }),
}));

vi.mock('@/lib/db', () => ({
  DataRepository: { upsertUserProfile: vi.fn(async () => undefined) },
}));

vi.mock('@/lib/firebase/server', () => ({
  verifyFirebaseIdToken: mockVerify,
  signUpWithEmailPassword: mockSignUp,
  signInWithEmailPassword: mockSignIn,
}));

import { POST as signup } from '../src/app/api/auth/signup/route';
import { POST as login } from '../src/app/api/auth/login/route';
import { FirebaseAuthServiceError } from '../src/lib/firebase/auth-errors';

function req(path: string, body: unknown) {
  return new NextRequest(new URL(path, 'http://localhost:3000'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeAll(() => {
  Object.assign(process.env, {
    NEXT_PUBLIC_FIREBASE_API_KEY: 'AIzaSy' + 'A'.repeat(33),
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'test-project',
    AUTH_SECRET: 'auth-error-test-secret',
  });
});

describe('Auth API safe error handling', () => {
  it('accepts the Google OAuth login payload (mode + idToken) and creates a session', async () => {
    mockVerify.mockResolvedValueOnce({
      uid: 'google-uid-1',
      email: 'google-user@example.com',
      emailVerified: true,
      name: 'Google User',
      picture: 'https://example.com/avatar.png',
      provider: 'google.com',
    });
    const res = await login(req('/api/auth/login', { mode: 'google', idToken: 'valid-id-token' }));
    const data = (await res.json()) as { ok: boolean; user: { id: string; email: string } };
    expect(res.status).toBe(200);
    expect(data.ok).toBe(true);
    expect(data.user).toMatchObject({ id: 'google-uid-1', email: 'google-user@example.com' });
    expect(res.headers.get('set-cookie')).toContain('shit_session=');
  });

  it('returns an actionable 503 for CONFIGURATION_NOT_FOUND on signup', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockSignUp.mockRejectedValueOnce(new FirebaseAuthServiceError('auth/configuration-not-found', 400));
    const res = await signup(req('/api/auth/signup', {
      mode: 'credentials',
      email: 'new@example.com',
      password: 'StrongPassword123!',
      name: 'New User',
    }));
    const data = (await res.json()) as { error: string; code: string };
    expect(res.status).toBe(503);
    expect(data.code).toBe('auth/configuration-not-found');
    expect(data.error).toMatch(/Authentication is not enabled/i);
    expect(data.error).not.toMatch(/AIza/);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('AIza');
    warn.mockRestore();
  });

  it('returns an actionable 503 for configuration-not-found on login', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockSignIn.mockRejectedValueOnce(new FirebaseAuthServiceError('auth/configuration-not-found', 400));
    const res = await login(req('/api/auth/login', {
      mode: 'credentials',
      email: 'new@example.com',
      password: 'StrongPassword123!',
    }));
    const data = (await res.json()) as { error: string; code: string };
    expect(res.status).toBe(503);
    expect(data.code).toBe('auth/configuration-not-found');
    expect(data.error).toMatch(/Authentication is not enabled/i);
    warn.mockRestore();
  });

  const cases: Array<[string, string, number, RegExp]> = [
    ['auth/operation-not-allowed', 'auth/operation-not-allowed', 503, /sign-in method is not enabled/i],
    ['auth/invalid-credential', 'auth/invalid-credential', 401, /Invalid email or password/i],
    ['auth/email-already-in-use', 'auth/email-already-in-use', 409, /already exists/i],
    ['auth/weak-password', 'auth/weak-password', 400, /at least 8 characters/i],
    ['auth/invalid-email', 'auth/invalid-email', 400, /valid email address/i],
    ['auth/network-request-failed', 'auth/network-request-failed', 503, /Network error/i],
    ['auth/too-many-requests', 'auth/too-many-requests', 429, /Too many attempts/i],
  ];

  it.each(cases)('maps %s on signup to %i with a safe message', async (code, expectedCode, status, message) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockSignUp.mockRejectedValueOnce(new FirebaseAuthServiceError(code, 400));
    const res = await signup(req('/api/auth/signup', {
      mode: 'credentials',
      email: 'new@example.com',
      password: 'StrongPassword123!',
    }));
    const data = (await res.json()) as { error: string; code: string };
    expect(res.status).toBe(status);
    expect(data.code).toBe(expectedCode);
    expect(data.error).toMatch(message);
    warn.mockRestore();
  });

  it('returns a generic 401 for an unclassified login failure without leaking internals', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockSignIn.mockRejectedValueOnce(new Error('internal stack details at secret.ts:10'));
    const res = await login(req('/api/auth/login', {
      mode: 'credentials',
      email: 'new@example.com',
      password: 'StrongPassword123!',
    }));
    const data = (await res.json()) as { error: string };
    expect(res.status).toBe(401);
    expect(data.error).toBe('Unable to sign in. Please check your credentials.');
    warn.mockRestore();
  });
});
