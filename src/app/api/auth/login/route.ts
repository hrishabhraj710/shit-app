import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { DataRepository } from '@/lib/db';
import { attachSessionCookie, AuthUser } from '@/lib/auth';
import { verifyFirebaseIdToken, signInWithEmailPassword } from '@/lib/firebase/server';
import { checkRateLimit, getClientKey, rateLimitResponse } from '@/lib/rate-limit';

const bodySchema = z
  .object({
    mode: z.enum(['google', 'credentials', 'demo']).optional(),
    idToken: z.string().optional(),
    email: z.string().email().optional(),
    password: z.string().min(1).max(200).optional(),
  })
  .strict();

function isFirebaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY &&
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID &&
      !process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.includes('your-firebase-project')
  );
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(getClientKey(req, 'auth:login'), 20, 10 * 60 * 1000);
  if (!rl.ok) return rateLimitResponse(rl);

  try {
    const json = await req.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }
    const body = parsed.data;

    // Demo / guest session (explicit).
    if (body.mode === 'demo') {
      const demoId = `demo-${crypto.randomUUID().slice(0, 8)}`;
      const user: AuthUser = {
        id: demoId,
        email: 'demo@shit.local',
        full_name: 'Demo Candidate',
        is_demo: true,
      };
      await DataRepository.upsertUserProfile(user.id, {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        avatar_url: '',
      });
      const response = NextResponse.json({ ok: true, user, demo: true });
      attachSessionCookie(response, user);
      return response;
    }

    // Google / Firebase ID token sign-in.
    if (body.idToken) {
      const identity = await verifyFirebaseIdToken(body.idToken);
      if (!identity?.uid) {
        return NextResponse.json({ error: 'Invalid or expired sign-in token' }, { status: 401 });
      }
      const user: AuthUser = {
        id: identity.uid,
        email: identity.email || `${identity.uid}@users.local`,
        full_name: identity.name || identity.email?.split('@')[0] || 'Candidate',
        avatar_url: identity.picture,
        is_demo: false,
      };
      await DataRepository.upsertUserProfile(user.id, {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        avatar_url: user.avatar_url || '',
      });
      const response = NextResponse.json({ ok: true, user });
      attachSessionCookie(response, user);
      return response;
    }

    // Email/password sign-in via Firebase Identity Toolkit (real verification).
    if (body.email && body.password) {
      if (!isFirebaseConfigured()) {
        return NextResponse.json(
          { error: 'Email/password sign-in is unavailable because Firebase is not configured. Use demo mode.' },
          { status: 503 }
        );
      }
      let authData;
      try {
        authData = await signInWithEmailPassword({ email: body.email, password: body.password });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Authentication failed';
        const safe =
          /INVALID_PASSWORD|INVALID_LOGIN_CREDENTIALS|EMAIL_NOT_FOUND/.test(message)
            ? 'Invalid email or password.'
            : /TOO_MANY_ATTEMPTS_TRY_LATER/.test(message)
              ? 'Too many attempts. Please try again later.'
              : /USER_DISABLED/.test(message)
                ? 'This account is disabled.'
                : 'Unable to sign in. Please check your credentials.';
        return NextResponse.json({ error: safe }, { status: 401 });
      }
      if (!authData?.idToken || !authData.localId) {
        return NextResponse.json({ error: 'Authentication failed' }, { status: 401 });
      }
      // Verify the token server-side before trusting it.
      const identity = await verifyFirebaseIdToken(authData.idToken);
      if (!identity?.uid) {
        return NextResponse.json({ error: 'Unable to verify sign-in token' }, { status: 401 });
      }
      const user: AuthUser = {
        id: identity.uid,
        email: identity.email || authData.email,
        full_name: identity.name || authData.displayName || body.email.split('@')[0],
        avatar_url: identity.picture,
        is_demo: false,
      };
      await DataRepository.upsertUserProfile(user.id, {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        avatar_url: user.avatar_url || '',
      });
      const response = NextResponse.json({ ok: true, user });
      attachSessionCookie(response, user);
      return response;
    }

    // Legacy fallback: if Firebase isn't configured at all, allow an explicit local demo session only.
    // This avoids silently creating fake "authenticated" accounts.
    if (!isFirebaseConfigured()) {
      return NextResponse.json(
        { error: 'No sign-in method provided. Firebase is not configured; use demo mode.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ error: 'Missing credentials' }, { status: 400 });
  } catch (err) {
    console.error('[auth/login] error:', err);
    return NextResponse.json({ error: 'Authentication failed' }, { status: 500 });
  }
}
