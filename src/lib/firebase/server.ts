import {
  FirebaseAuthServiceError,
  redactSecrets,
  toFirebaseAuthCode,
} from './auth-errors';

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
        console.warn('[Firebase Admin] initialization failed:', redactSecrets(String(err)));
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
    console.warn('[Firebase Admin] verifyIdToken failed:', redactSecrets(String(err)));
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
    console.warn('[Firebase Auth REST] verify failed:', redactSecrets(String(err)));
    return null;
  }
}

export async function verifyFirebaseIdToken(token: string): Promise<FirebaseIdentity | null> {
  const adminResult = await verifyViaAdmin(token);
  if (adminResult) return adminResult;
  return verifyViaIdentityToolkit(token);
}

async function throwIdentityToolkitError(res: Response): Promise<never> {
  const body = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; errors?: Array<{ message?: string }> };
  };
  const reason =
    body.error?.message ||
    body.error?.errors?.map((e) => e.message).filter(Boolean).join(' ') ||
    `HTTP ${res.status}`;
  const code = toFirebaseAuthCode(reason) || 'auth/unknown';
  console.warn('[Firebase Auth REST] rejected:', {
    code,
    status: res.status,
    message: redactSecrets(reason).slice(0, 300),
  });
  throw new FirebaseAuthServiceError(code, res.status);
}

async function identityToolkitRequest(endpoint: string, body: Record<string, unknown>, timeoutMs = 10000): Promise<Response> {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) throw new FirebaseAuthServiceError('auth/configuration-not-found', 503);
  try {
    return await fetch(
      `https://identitytoolkit.googleapis.com/v1/${endpoint}?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      }
    );
  } catch (err) {
    const code = toFirebaseAuthCode(err) || 'auth/network-request-failed';
    console.warn('[Firebase Auth REST] network failure:', {
      code,
      message: redactSecrets(String(err)).slice(0, 300),
    });
    throw new FirebaseAuthServiceError(code, 503);
  }
}

export async function signInWithEmailPassword(params: {
  email: string;
  password: string;
}): Promise<{ idToken: string; refreshToken: string; localId: string; email: string; displayName?: string } | null> {
  const res = await identityToolkitRequest('accounts:signInWithPassword', {
    email: params.email,
    password: params.password,
    returnSecureToken: true,
  });
  if (!res.ok) await throwIdentityToolkitError(res);
  return (await res.json()) as { idToken: string; refreshToken: string; localId: string; email: string; displayName?: string };
}

export async function signUpWithEmailPassword(params: {
  email: string;
  password: string;
  displayName?: string;
}): Promise<{ idToken: string; refreshToken: string; localId: string; email: string; displayName?: string } | null> {
  const res = await identityToolkitRequest('accounts:signUp', {
    email: params.email,
    password: params.password,
    returnSecureToken: true,
  });
  if (!res.ok) await throwIdentityToolkitError(res);
  const data = (await res.json()) as { idToken?: string; refreshToken?: string; localId?: string; email?: string; displayName?: string };
  if (params.displayName && data.idToken) {
    try {
      await identityToolkitRequest('accounts:update', {
        idToken: data.idToken,
        displayName: params.displayName,
        returnSecureToken: false,
      }, 8000);
      data.displayName = params.displayName;
    } catch {
      // non-fatal
    }
  }
  return { idToken: data.idToken || '', refreshToken: data.refreshToken || '', localId: data.localId || '', email: data.email || params.email, displayName: data.displayName };
}
