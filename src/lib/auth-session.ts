import { createHmac, timingSafeEqual } from 'node:crypto';

export interface SessionPayload {
  uid: string;
  email: string;
  name: string;
  avatar_url?: string;
  is_demo: boolean;
  iat: number;
  exp: number;
}

export const SESSION_COOKIE = 'shit_session';
export const LEGACY_COOKIES = [
  'shit_firebase_token',
  'shit_user_id',
  'shit_user_name',
  'shit_user_email',
  'shit_is_demo',
];
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

function getSessionSecret(): string {
  if (process.env.VERCEL && !process.env.AUTH_SECRET) throw new Error('Authentication unavailable');
  return (
    process.env.AUTH_SECRET ||
    process.env.OPENROUTER_API_KEY ||
    'shit-local-development-session-secret'
  );
}

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = padded.length % 4 === 0 ? '' : '='.repeat(4 - (padded.length % 4));
  return Buffer.from(padded + pad, 'base64').toString('utf8');
}

function sign(data: string): string {
  return base64UrlEncode(createHmac('sha256', getSessionSecret()).update(data).digest());
}

export function createSessionToken(
  user: Omit<SessionPayload, 'iat' | 'exp'>,
  nowMs: number = Date.now()
): string {
  const iat = Math.floor(nowMs / 1000);
  const payload: SessionPayload = {
    ...user,
    iat,
    exp: iat + SESSION_MAX_AGE_SECONDS,
  };
  const body = base64UrlEncode(JSON.stringify(payload));
  return `${body}.${sign(body)}`;
}

export function verifySessionToken(
  token: string | undefined | null,
  nowMs: number = Date.now()
): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  if (!body || !signature) return null;

  const expected = sign(body);
  const a = Buffer.from(signature, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(body)) as Partial<SessionPayload>;
    if (
      !parsed ||
      typeof parsed.uid !== 'string' ||
      !parsed.uid ||
      typeof parsed.exp !== 'number' ||
      typeof parsed.iat !== 'number'
    ) {
      return null;
    }
    if (parsed.exp * 1000 <= nowMs) {
      return null;
    }
    if (typeof parsed.email !== 'string' || typeof parsed.name !== 'string') {
      return null;
    }
    return {
      uid: parsed.uid,
      email: parsed.email,
      name: parsed.name,
      avatar_url: typeof parsed.avatar_url === 'string' ? parsed.avatar_url : undefined,
      is_demo: Boolean(parsed.is_demo),
      iat: parsed.iat,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}
