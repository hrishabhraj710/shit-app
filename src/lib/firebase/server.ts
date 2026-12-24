type FirebaseAdminApp = import('firebase-admin/app').App;
type FirebaseAdminAuth = import('firebase-admin/auth').Auth;
type FirebaseAdminFirestore = import('firebase-admin/firestore').Firestore;

let adminAppPromise: Promise<FirebaseAdminApp | null> | null = null;

export function isFirebaseAdminConfigured(): boolean {
  return Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
}

/**
 * Load Firebase Admin SDK lazily and only when service-account credentials are configured.
 * Importing firebase-admin statically breaks serverless runtimes (jwks-rsa -> jose ESM),
 * while Identity Toolkit REST handles verification for the default Spark-tier setup.
 */
async function getAdminApp(): Promise<FirebaseAdminApp | null> {
  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!serviceAccountJson) return null;
  if (!adminAppPromise) {
    adminAppPromise = (async () => {
      try {
        const [{ initializeApp, getApps, cert }] = await Promise.all([
          import('firebase-admin/app'),
        ]);
        const existingApps = getApps();
        if (existingApps.length > 0) return existingApps[0];
        const parsed = JSON.parse(serviceAccountJson);
        return initializeApp({
          credential: cert(parsed),
          projectId: parsed.project_id || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
        });
      } catch (err) {
        console.warn('[Firebase Admin] initialization failed:', err);
        return null;
      }
    })();
  }
  return adminAppPromise;
}

export async function getAdminAuth(): Promise<FirebaseAdminAuth | null> {
  if (!isFirebaseAdminConfigured()) return null;
  const app = await getAdminApp();
  if (!app) return null;
  try {
    const { getAuth } = await import('firebase-admin/auth');
    return getAuth(app);
  } catch {
    return null;
  }
}

export async function getAdminFirestore(): Promise<FirebaseAdminFirestore | null> {
  if (!isFirebaseAdminConfigured()) return null;
  const app = await getAdminApp();
  if (!app) return null;
  try {
    const { getFirestore } = await import('firebase-admin/firestore');
    return getFirestore(app);
  } catch {
    return null;
  }
}

export interface FirebaseIdentity {
  uid: string;
  email?: string;
  emailVerified?: boolean;
  name?: string;
  picture?: string;
  provider?: string;
}

async function verifyViaAdmin(token: string): Promise<FirebaseIdentity | null> {
  if (!isFirebaseAdminConfigured()) return null;
  const auth = await getAdminAuth();
  if (!auth) return null;
  try {
    const decoded = await auth.verifyIdToken(token, true);
    return {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: decoded.email_verified,
      name: decoded.name,
      picture: decoded.picture,
      provider: decoded.firebase?.sign_in_provider,
    };
  } catch (err) {
    console.warn('[Firebase Admin] verifyIdToken failed:', err);
    return null;
  }
}

async function verifyViaIdentityToolkit(token: string): Promise<FirebaseIdentity | null> {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) return null;
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { users?: Array<Record<string, unknown>> };
    const user = data.users?.[0];
    if (!user || typeof user.localId !== 'string') return null;
    return {
      uid: user.localId,
      email: typeof user.email === 'string' ? user.email : undefined,
      emailVerified: Boolean(user.emailVerified),
      name: typeof user.displayName === 'string' ? user.displayName : undefined,
      picture: typeof user.photoUrl === 'string' ? user.photoUrl : undefined,
      provider: 'firebase',
    };
  } catch (err) {
    console.warn('[Firebase Auth REST] verify failed:', err);
    return null;
  }
}

export async function verifyFirebaseIdToken(token: string): Promise<FirebaseIdentity | null> {
  const adminResult = await verifyViaAdmin(token);
  if (adminResult) return adminResult;
  return verifyViaIdentityToolkit(token);
}

export async function signInWithEmailPassword(params: {
  email: string;
  password: string;
}): Promise<{ idToken: string; refreshToken: string; localId: string; email: string; displayName?: string } | null> {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) return null;
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: params.email, password: params.password, returnSecureToken: true }),
      signal: AbortSignal.timeout(10000),
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const message = (err as { error?: { message?: string } })?.error?.message || `Firebase sign-in failed (${res.status})`;
    throw new Error(message);
  }
  return (await res.json()) as { idToken: string; refreshToken: string; localId: string; email: string; displayName?: string };
}

export async function signUpWithEmailPassword(params: {
  email: string;
  password: string;
  displayName?: string;
}): Promise<{ idToken: string; refreshToken: string; localId: string; email: string; displayName?: string } | null> {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) return null;
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: params.email, password: params.password, returnSecureToken: true }),
      signal: AbortSignal.timeout(10000),
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const message = (err as { error?: { message?: string } })?.error?.message || `Firebase sign-up failed (${res.status})`;
    throw new Error(message);
  }
  const data = (await res.json()) as { idToken?: string; refreshToken?: string; localId?: string; email?: string; displayName?: string };
  if (params.displayName && data.idToken) {
    try {
      await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:update?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: data.idToken, displayName: params.displayName, returnSecureToken: false }),
        signal: AbortSignal.timeout(8000),
      });
      data.displayName = params.displayName;
    } catch {
      // non-fatal
    }
  }
  return { idToken: data.idToken || '', refreshToken: data.refreshToken || '', localId: data.localId || '', email: data.email || params.email, displayName: data.displayName };
}
