export type AuthContext = 'signup' | 'login' | 'google';

export const AUTH_ERROR_MESSAGES: Record<string, string> = {
  'auth/configuration-not-found':
    'Authentication is not enabled for this site yet. Please contact the site administrator to enable Firebase Authentication.',
  'auth/operation-not-allowed':
    'This sign-in method is not enabled. Please contact the site administrator or try another method.',
  'auth/invalid-credential': 'Invalid email or password.',
  'auth/user-not-found': 'Invalid email or password.',
  'auth/wrong-password': 'Invalid email or password.',
  'auth/email-already-in-use': 'An account with this email already exists. Sign in instead.',
  'auth/weak-password': 'Password is too weak. Use at least 8 characters.',
  'auth/invalid-email': 'Please enter a valid email address.',
  'auth/network-request-failed': 'Network error. Check your connection and try again.',
  'auth/too-many-requests': 'Too many attempts. Please wait a few minutes and try again.',
  'auth/user-disabled': 'This account has been disabled.',
  'auth/unauthorized-domain':
    "This site's domain is not authorized for sign-in. Please contact the site administrator.",
  'auth/popup-closed-by-user': 'Google sign-in was cancelled. Please try again.',
  'auth/popup-blocked': 'Your browser blocked the sign-in popup. Allow popups and try again.',
};

const GENERIC_MESSAGES: Record<AuthContext, string> = {
  signup: 'Unable to create account. Please try again.',
  login: 'Unable to sign in. Please check your credentials.',
  google: 'Google sign-in failed. Please try again.',
};

const REST_REASON_TO_CODE: Record<string, string> = {
  CONFIGURATION_NOT_FOUND: 'auth/configuration-not-found',
  API_KEY_INVALID: 'auth/configuration-not-found',
  API_KEY_SERVICE_BLOCKED: 'auth/configuration-not-found',
  API_KEY_HTTP_REFERRER_BLOCKED: 'auth/configuration-not-found',
  PROJECT_NOT_FOUND: 'auth/configuration-not-found',
  OPERATION_NOT_ALLOWED: 'auth/operation-not-allowed',
  EMAIL_EXISTS: 'auth/email-already-in-use',
  WEAK_PASSWORD: 'auth/weak-password',
  INVALID_EMAIL: 'auth/invalid-email',
  INVALID_LOGIN_CREDENTIALS: 'auth/invalid-credential',
  INVALID_PASSWORD: 'auth/invalid-credential',
  EMAIL_NOT_FOUND: 'auth/invalid-credential',
  INVALID_ID_TOKEN: 'auth/invalid-credential',
  ID_TOKEN_EXPIRED: 'auth/invalid-credential',
  CREDENTIAL_MISMATCH: 'auth/invalid-credential',
  USER_NOT_FOUND: 'auth/invalid-credential',
  TOO_MANY_ATTEMPTS_TRY_LATER: 'auth/too-many-requests',
  USER_DISABLED: 'auth/user-disabled',
  NETWORK_REQUEST_FAILED: 'auth/network-request-failed',
  UNAUTHORIZED_DOMAIN: 'auth/unauthorized-domain',
};

const REST_REASON_PATTERN = new RegExp(
  `\\b(${Object.keys(REST_REASON_TO_CODE).join('|')})\\b`
);

/** Error thrown by Identity Toolkit REST helpers without leaking request URLs, keys or tokens. */
export class FirebaseAuthServiceError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number) {
    super(code);
    this.name = 'FirebaseAuthServiceError';
    this.code = code;
    this.status = status;
  }
}

/** Removes API keys, tokens and query-string credentials from diagnostic text. */
export function redactSecrets(value: string): string {
  return value
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_API_KEY]')
    .replace(/key=[^&\s'" ]+/gi, 'key=[REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '[REDACTED_TOKEN]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, '[REDACTED_TOKEN]');
}

function describeRaw(raw: unknown): string {
  if (raw instanceof Error) {
    return redactSecrets(`${raw.name}: ${raw.message}`).slice(0, 300);
  }
  if (typeof raw === 'string') {
    return redactSecrets(raw).slice(0, 300);
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const parts = [obj.code, obj.message, obj.reason, obj.status].filter(
      (p) => typeof p === 'string' || typeof p === 'number'
    );
    return redactSecrets(parts.join(' | ') || 'unknown auth error').slice(0, 300);
  }
  return 'unknown auth error';
}

/** Normalizes Firebase JS SDK errors and Identity Toolkit REST failures to auth/<code>. */
export function toFirebaseAuthCode(raw: unknown): string | null {
  if (!raw) return null;

  if (raw instanceof FirebaseAuthServiceError) return raw.code;

  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.code === 'string' && obj.code.startsWith('auth/')) {
      return obj.code;
    }
  }

  if (typeof raw === 'string' && raw.startsWith('auth/')) {
    return raw;
  }

  const text = describeRaw(raw);

  const sdkMatch = text.match(/\b(auth\/[a-z-]+)\b/);
  if (sdkMatch && AUTH_ERROR_MESSAGES[sdkMatch[1]]) {
    return sdkMatch[1];
  }

  const restMatch = text.match(REST_REASON_PATTERN);
  if (restMatch) {
    return REST_REASON_TO_CODE[restMatch[1]] || null;
  }

  if (/fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|AbortError|network/i.test(text)) {
    return 'auth/network-request-failed';
  }

  return null;
}

/** Returns a safe, user-facing message; never includes keys, tokens or stack traces. */
export function getAuthErrorMessage(raw: unknown, context: AuthContext): string {
  const code = toFirebaseAuthCode(raw);
  if (code && AUTH_ERROR_MESSAGES[code]) {
    return AUTH_ERROR_MESSAGES[code];
  }
  // Preserve already-localized safe messages if passed through an Error wrapper.
  const text = describeRaw(raw);
  const known = Object.values(AUTH_ERROR_MESSAGES).find((msg) => text.includes(msg));
  if (known) return known;
  // A friendly response from our own API can be passed through if it contains no secrets.
  if (typeof raw === 'string' && !raw.startsWith('auth/')) {
    const clean = redactSecrets(raw);
    if (clean === raw && clean.length <= 180 && !/at\s+\S+\s+\(/.test(clean)) {
      return clean;
    }
  }
  return GENERIC_MESSAGES[context];
}

export function getAuthErrorStatus(code: string | null, context: AuthContext): number {
  switch (code) {
    case 'auth/configuration-not-found':
    case 'auth/operation-not-allowed':
    case 'auth/network-request-failed':
    case 'auth/unauthorized-domain':
      return 503;
    case 'auth/too-many-requests':
      return 429;
    case 'auth/user-disabled':
      return 403;
    case 'auth/email-already-in-use':
      return 409;
    case 'auth/weak-password':
    case 'auth/invalid-email':
      return 400;
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 401;
    default:
      return context === 'signup' ? 400 : 401;
  }
}

/** Redacted server-side diagnostic log (never prints keys, tokens or stack traces). */
export function logAuthDiagnostic(raw: unknown, context: AuthContext): string | null {
  const code = toFirebaseAuthCode(raw);
  console.warn('[auth/' + context + '] firebase auth failure:', {
    code: code || 'unclassified',
    status: getAuthErrorStatus(code, context),
    message: describeRaw(raw),
  });
  return code;
}
