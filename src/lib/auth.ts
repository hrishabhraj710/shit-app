import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  createSessionToken,
  LEGACY_COOKIES,
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  verifySessionToken,
} from './auth-session';

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  avatar_url?: string;
  is_demo?: boolean;
}

/**
 * Reads and cryptographically verifies the signed session cookie.
 * Unsigned legacy cookies (shit_user_id etc.) are no longer trusted.
 */
export async function getAuthUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  const session = verifySessionToken(token);
  if (!session) return null;

  return {
    id: session.uid,
    email: session.email,
    full_name: session.name,
    avatar_url: session.avatar_url,
    is_demo: session.is_demo,
  };
}

export async function requireAuthUser(): Promise<AuthUser> {
  const user = await getAuthUser();
  if (!user) {
    throw new AuthError('Unauthorized');
  }
  return user;
}

export class AuthError extends Error {
  status = 401;
  constructor(message = 'Unauthorized') {
    super(message);
    this.name = 'AuthError';
  }
}

export function attachSessionCookie(response: NextResponse, user: AuthUser): void {
  const token = createSessionToken({
    uid: user.id,
    email: user.email,
    name: user.full_name,
    avatar_url: user.avatar_url,
    is_demo: Boolean(user.is_demo),
  });
  const isProduction = process.env.NODE_ENV === 'production';
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction,
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  clearLegacyCookies(response);
}

export function clearSessionCookies(response: NextResponse): void {
  response.cookies.delete(SESSION_COOKIE);
  clearLegacyCookies(response);
}

function clearLegacyCookies(response: NextResponse): void {
  for (const name of LEGACY_COOKIES) {
    response.cookies.set(name, '', { path: '/', maxAge: 0 });
  }
}

