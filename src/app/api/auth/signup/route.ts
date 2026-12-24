import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { DataRepository } from '@/lib/db';
import { attachSessionCookie, AuthUser } from '@/lib/auth';
import { verifyFirebaseIdToken, signUpWithEmailPassword } from '@/lib/firebase/server';
import { checkRateLimit, getClientKey, rateLimitResponse } from '@/lib/rate-limit';

const bodySchema = z
  .object({
    mode: z.enum(['google', 'credentials', 'demo']).optional(),
    idToken: z.string().optional(),
    email: z.string().email().optional(),
    password: z.string().min(8).max(200).optional(),
    name: z.string().min(1).max(80).optional(),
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
  const rl = checkRateLimit(getClientKey(req, 'auth:signup'), 10, 10 * 60 * 1000);
  if (!rl.ok) return rateLimitResponse(rl);

  try {
    const json = await req.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }
    const body = parsed.data;

    if (body.mode === 'demo') {
      const demoId = `demo-${crypto.randomUUID().slice(0, 8)}`;
      const user: AuthUser = {
        id: demoId,
        email: 'demo@shit.local',
        full_name: body.name?.trim() || 'Demo Candidate',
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

    // Google / Firebase ID token.
    if (body.idToken) {
      const identity = await verifyFirebaseIdToken(body.idToken);
      if (!identity?.uid) {
        return NextResponse.json({ error: 'Invalid or expired sign-in token' }, { status: 401 });
      }
      const user: AuthUser = {
        id: identity.uid,
        email: identity.email || `${identity.uid}@users.local`,
        full_name: body.name?.trim() || identity.name || identity.email?.split('@')[0] || 'Candidate',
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

    // Email/password sign-up via Firebase.
    if (body.email && body.password) {
      if (!isFirebaseConfigured()) {
        return NextResponse.json(
          { error: 'Email/password sign-up is unavailable because Firebase is not configured. Use demo mode.' },
          { status: 503 }
        );
      }
      let authData;
      try {
        authData = await signUpWithEmailPassword({
          email: body.email,
          password: body.password,
          displayName: body.name?.trim(),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Sign-up failed';
        const safe =
          /EMAIL_EXISTS/.test(message)
            ? 'An account with this email already exists. Sign in instead.'
            : /WEAK_PASSWORD/.test(message)
              ? 'Password should be at least 8 characters.'
              : /INVALID_EMAIL/.test(message)
                ? 'Please enter a valid email address.'
                : 'Unable to create account. Please try again.';
        return NextResponse.json({ error: safe }, { status: 400 });
      }

      if (!authData?.idToken || !authData.localId) {
        return NextResponse.json({ error: 'Account creation failed' }, { status: 400 });
      }
      const identity = await verifyFirebaseIdToken(authData.idToken);
      if (!identity?.uid) {
        return NextResponse.json({ error: 'Unable to verify new account token' }, { status: 401 });
      }

      const user: AuthUser = {
        id: identity.uid,
        email: identity.email || body.email,
        full_name: body.name?.trim() || identity.name || body.email.split('@')[0],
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

    if (!isFirebaseConfigured()) {
      return NextResponse.json(
        { error: 'No sign-up method provided. Firebase is not configured; use demo mode.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
  } catch (err) {
    console.error('[auth/signup] error:', err);
    return NextResponse.json({ error: 'Sign-up failed' }, { status: 500 });
  }
}
