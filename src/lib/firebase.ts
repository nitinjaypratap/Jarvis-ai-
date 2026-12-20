import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { isNativeAndroid } from './nativeBridge';
import {
  detectAuthEnvironment,
  formatGoogleAuthErrorMessage,
  isWebViewBlockedAuthError,
  resolveSignInOutcome,
  shouldFallbackFromWorkspaceError,
  shouldFallbackToRedirect,
} from '../utils/authHelpers';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

const configuredDbId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-38e0482a-70c2-4b3a-8fe7-73945275a61c';

export const db = getFirestore(app, configuredDbId);
export const auth = getAuth(app);

// Explicitly persist sessions in localStorage when available.
void setPersistence(auth, browserLocalPersistence).catch(() => {
  // Ignore when browser blocks persistent storage; Firebase falls back automatically.
});

export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/tasks',
] as const;

// Standard sign-in provider (profile + email only) so unverified Workspace scopes never block login.
export const basicGoogleProvider = new GoogleAuthProvider();
basicGoogleProvider.setCustomParameters({
  prompt: 'select_account',
});

// Optional Workspace sync provider requesting Calendar & Tasks scopes.
export const googleProvider = new GoogleAuthProvider();
for (const scope of GOOGLE_WORKSPACE_SCOPES) {
  googleProvider.addScope(scope);
}
googleProvider.setCustomParameters({
  prompt: 'consent select_account',
});

// In-memory only OAuth access token cache (cleared on sign-out / auth changes)
let cachedAccessToken: string | null = null;

export interface GoogleAuthResult {
  user: User | null;
  accessToken: string | null;
  redirected?: boolean;
  workspaceNotice?: string | null;
}

export function getAuthEnvironment() {
  return detectAuthEnvironment({ isNativeAndroid: isNativeAndroid() });
}

export function getExternalWebLoginUrl(): string | null {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host && host !== 'localhost' && host !== '127.0.0.1' && window.location.protocol.startsWith('http')) {
      return window.location.href;
    }
  }
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_PUBLIC_APP_URL || '').trim()
      : '';
  return configured && configured.startsWith('https://') ? configured : null;
}

export { isWebViewBlockedAuthError };

export function getGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearGoogleAccessToken(): void {
  cachedAccessToken = null;
}

export function subscribeGoogleAuth(
  onSignedIn: (user: User, accessToken: string | null) => void,
  onSignedOut: () => void,
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      onSignedIn(user, cachedAccessToken);
    } else {
      cachedAccessToken = null;
      onSignedOut();
    }
  });
}

let redirectChecked = false;

export async function completeGoogleRedirectSignIn(): Promise<GoogleAuthResult | null> {
  if (redirectChecked) return null;
  redirectChecked = true;

  const env = getAuthEnvironment();
  if (env.isAndroidWebView) return null;

  try {
    const result = await getRedirectResult(auth);
    if (!result) return null;
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedAccessToken = credential.accessToken;
    }
    return {
      user: result.user,
      accessToken: credential?.accessToken ?? null,
      workspaceNotice: null,
    };
  } catch (error) {
    throw error;
  }
}

export function formatGoogleAuthError(error: unknown): string {
  const env = getAuthEnvironment();
  return formatGoogleAuthErrorMessage(error, {
    hostname: env.hostname,
    isAndroidWebView: env.isAndroidWebView,
    isIframe: env.isIframe,
  });
}

function createWebViewBlockedError(): Error & { code: string } {
  const err = new Error(
    'Google blocks sign-in inside embedded Android WebView apps (Error 403: disallowed_useragent). Tap "Open in Chrome" to sign in using your browser.',
  ) as Error & { code: string };
  err.code = 'auth/disallowed-useragent';
  return err;
}

async function runGoogleSignInFlow(
  provider: GoogleAuthProvider,
  requestedWorkspaceScopes: boolean,
): Promise<GoogleAuthResult> {
  const env = getAuthEnvironment();
  if (env.isAndroidWebView) {
    throw createWebViewBlockedError();
  }

  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const outcome = resolveSignInOutcome(result.user, credential?.accessToken ?? null, {
      requestedWorkspaceScopes,
    });
    if (outcome.accessToken) {
      cachedAccessToken = outcome.accessToken;
    }
    return {
      user: outcome.user,
      accessToken: outcome.accessToken,
      workspaceNotice: outcome.workspaceNotice,
    };
  } catch (error) {
    if (requestedWorkspaceScopes && shouldFallbackFromWorkspaceError(error)) {
      const basicResult = await signInWithPopup(auth, basicGoogleProvider);
      const outcome = resolveSignInOutcome(basicResult.user, null, {
        requestedWorkspaceScopes: true,
        usedFallbackBasic: true,
      });
      return {
        user: outcome.user,
        accessToken: null,
        workspaceNotice: outcome.workspaceNotice,
      };
    }

    if (shouldFallbackToRedirect(error, env)) {
      await signInWithRedirect(auth, provider);
      return {
        user: null,
        accessToken: null,
        redirected: true,
        workspaceNotice: null,
      };
    }

    throw error;
  }
}

/**
 * Standard Google Sign-In for JARVIS account & Firestore sync.
 * Never requests sensitive Workspace scopes so login cannot be blocked by OAuth scope consent.
 */
export const signInWithGoogle = async (): Promise<GoogleAuthResult> => {
  return runGoogleSignInFlow(basicGoogleProvider, false);
};

/**
 * Optional Google Workspace authorization for Calendar & Tasks API sync.
 * Gracefully degrades to basic sign-in if Workspace scopes are restricted or declined.
 */
export const connectGoogleWorkspace = async (): Promise<GoogleAuthResult> => {
  return runGoogleSignInFlow(googleProvider, true);
};

export const logOut = async (): Promise<void> => {
  cachedAccessToken = null;
  await signOut(auth);
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;

export async function testConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration. Firestore client is offline.');
    }
  }
}

void testConnection();
