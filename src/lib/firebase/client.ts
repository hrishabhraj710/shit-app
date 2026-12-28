import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseAuthSignOut,
  Auth,
  User,
} from 'firebase/auth';
import { getFirestore, Firestore } from 'firebase/firestore';

function readPublicFirebaseConfig() {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim();
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  const authDomain = (process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() || (projectId ? `${projectId}.firebaseapp.com` : undefined));
  const storageBucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() || (projectId ? `${projectId}.appspot.com` : undefined);
  const messagingSenderId = process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim();
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim();
  return { apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId };
}

export function getFirebaseConfigDiagnostics() {
  const cfg = readPublicFirebaseConfig();
  return {
    hasApiKey: Boolean(cfg.apiKey),
    hasProjectId: Boolean(cfg.projectId && !cfg.projectId.includes('your-firebase-project')),
    hasAuthDomain: Boolean(cfg.authDomain),
    hasAppId: Boolean(cfg.appId),
    projectId: cfg.projectId || null,
    authDomain: cfg.authDomain || null,
  };
}

const firebaseConfig = readPublicFirebaseConfig();

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    !firebaseConfig.projectId.includes('your-firebase-project') &&
    firebaseConfig.authDomain
  );
}

export function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured()) {
    return null;
  }
  if (!getApps().length) {
    return initializeApp({
      apiKey: firebaseConfig.apiKey,
      authDomain: firebaseConfig.authDomain,
      projectId: firebaseConfig.projectId,
      storageBucket: firebaseConfig.storageBucket,
      messagingSenderId: firebaseConfig.messagingSenderId,
      appId: firebaseConfig.appId,
    });
  }
  return getApp();
}

export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseApp();
  if (!app) return null;
  return getAuth(app);
}

export function getFirebaseFirestore(): Firestore | null {
  const app = getFirebaseApp();
  if (!app) return null;
  return getFirestore(app);
}

export async function signInWithGoogle(): Promise<{
  user: User;
  idToken: string;
} | null> {
  const auth = getFirebaseAuth();
  if (!auth) {
    const diag = getFirebaseConfigDiagnostics();
    throw new Error(`Firebase Auth is not configured (apiKey=${diag.hasApiKey}, projectId=${diag.hasProjectId}, authDomain=${diag.hasAuthDomain}, appId=${diag.hasAppId}).`);
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  const credential = await signInWithPopup(auth, provider);
  const idToken = await credential.user.getIdToken();

  return {
    user: credential.user,
    idToken,
  };
}

export async function signOutFirebase(): Promise<void> {
  const auth = getFirebaseAuth();
  if (auth) {
    await firebaseAuthSignOut(auth);
  }
}
