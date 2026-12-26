import { describe, expect, it } from 'vitest';
import {
  FirebaseAuthServiceError,
  getAuthErrorMessage,
  getAuthErrorStatus,
  redactSecrets,
  toFirebaseAuthCode,
} from '../src/lib/firebase/auth-errors';

const API_KEY = 'AIzaSy' + 'A'.repeat(33);
const ID_TOKEN = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.signaturepart1234567890';

describe('Firebase Auth error normalization', () => {
  const sdkCases: Array<[string, RegExp]> = [
    ['auth/configuration-not-found', /Authentication is not enabled/i],
    ['auth/operation-not-allowed', /sign-in method is not enabled/i],
    ['auth/invalid-credential', /Invalid email or password/i],
    ['auth/email-already-in-use', /already exists/i],
    ['auth/weak-password', /at least 8 characters/i],
    ['auth/invalid-email', /valid email address/i],
    ['auth/network-request-failed', /Network error/i],
    ['auth/too-many-requests', /Too many attempts/i],
  ];

  it.each(sdkCases)('maps Firebase JS SDK %s to a safe user message', (code, expected) => {
    const raw = Object.assign(new Error(`Firebase: Error (${code}).`), { code });
    expect(toFirebaseAuthCode(raw)).toBe(code);
    expect(getAuthErrorMessage(raw, 'signup')).toMatch(expected);
    expect(getAuthErrorMessage(raw, 'login')).toMatch(expected);
    expect(getAuthErrorMessage(raw, 'google')).not.toContain(code);
  });

  const restCases: Array<[string, string, number]> = [
    ['CONFIGURATION_NOT_FOUND', 'auth/configuration-not-found', 503],
    ['OPERATION_NOT_ALLOWED', 'auth/operation-not-allowed', 503],
    ['INVALID_LOGIN_CREDENTIALS', 'auth/invalid-credential', 401],
    ['EMAIL_EXISTS', 'auth/email-already-in-use', 409],
    ['WEAK_PASSWORD', 'auth/weak-password', 400],
    ['INVALID_EMAIL', 'auth/invalid-email', 400],
    ['TOO_MANY_ATTEMPTS_TRY_LATER', 'auth/too-many-requests', 429],
  ];

  it.each(restCases)('maps Identity Toolkit %s to %s (%i)', (reason, code, status) => {
    expect(toFirebaseAuthCode(`Firebase sign-up failed: ${reason}`)).toBe(code);
    expect(new FirebaseAuthServiceError(code, status).code).toBe(code);
    expect(getAuthErrorStatus(code, 'signup')).toBe(status);
    expect(getAuthErrorMessage(new FirebaseAuthServiceError(code, status), 'signup')).toBeTruthy();
  });

  it('maps network failures to auth/network-request-failed', () => {
    expect(toFirebaseAuthCode(new TypeError('fetch failed'))).toBe('auth/network-request-failed');
    expect(getAuthErrorMessage(new TypeError('fetch failed'), 'login')).toMatch(/Network error/i);
  });

  it('redacts API keys, key query params, JWTs and opaque tokens', () => {
    const input = `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${API_KEY} failed with ${ID_TOKEN} and Bearer ${ID_TOKEN}`;
    const redacted = redactSecrets(input);
    expect(redacted).not.toContain(API_KEY);
    expect(redacted).not.toContain(ID_TOKEN);
    expect(redacted).toContain('key=[REDACTED]');
    expect(redacted).toContain('[REDACTED_TOKEN]');
    expect(redactSecrets(`error with ${API_KEY}`)).toContain('[REDACTED_API_KEY]');
  });

  it('preserves safe localized messages when wrapped in an Error', () => {
    const friendly = getAuthErrorMessage({ code: 'auth/configuration-not-found' }, 'login');
    expect(getAuthErrorMessage(new Error(friendly), 'login')).toBe(friendly);
  });

  it('never leaks secrets, raw codes or stack traces in user-facing messages', () => {
    const raw = new Error(`Request to https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${API_KEY} failed with ${ID_TOKEN}\n    at internalFunction (server.ts:42:11)`);
    const msg = getAuthErrorMessage(raw, 'signup');
    expect(msg).not.toContain(API_KEY);
    expect(msg).not.toContain(ID_TOKEN);
    expect(msg).not.toContain('at internalFunction');
    expect(msg).toBe('Unable to create account. Please try again.');
  });
});
