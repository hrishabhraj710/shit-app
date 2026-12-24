import { initializeApp, getApps, cert, App } from 'firebase-admin/app';
import { getAuth, Auth } from 'firebase-admin/auth';
import { getFirestore, Firestore } from 'firebase-admin/firestore';

let adminApp: App | null = null;

export function isFirebaseAdminConfigured(): boolean {
  return Boolean(
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY ||
    (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID &&
      !process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID.includes('your-firebase-project'))
  );
}

export function getAdminApp(): App | null {
  const existingApps = getApps();
  if (existingApps.length > 0) {
    return existingApps[0];
  }

  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;

  if (serviceAccountJson) {
    try {
      const parsed = JSON.parse(serviceAccountJson);
      adminApp = initializeApp({
        credential: cert(parsed),
        projectId: parsed.project_id || projectId,
      });
      return adminApp;
    } catch (err) {
      console.warn('[Firebase Admin] Error parsing FIREBASE_SERVICE_ACCOUNT_KEY:', err);
    }
  }

  if (projectId && !projectId.includes('your-firebase-project')) {
    try {
      adminApp = initializeApp({
        projectId,
      });
      return adminApp;
    } catch (err) {
      console.warn('[Firebase Admin] Initialized without credentials for project:', projectId, err);
    }
  }

  return null;
}

export function getAdminAuth(): Auth | null {
  const app = getAdminApp();
  if (!app) return null;
  try {
    return getAuth(app);
  } catch {
    return null;
  }
}

export function getAdminFirestore(): Firestore | null {
  // Firestore Admin SDK requires service-account credentials; initializing with
  // projectId only produces unhandled "Could not load default credentials" errors
  // on background reads. Identity Toolkit handles auth verification without it.
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY) return null;
  const app = getAdminApp();
  if (!app) return null;
  try {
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
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY) return null;
  const auth = getAdminAuth();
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
