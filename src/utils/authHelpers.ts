export interface AuthEnvironment {
  isAndroidWebView: boolean;
  isIframe: boolean;
  recommendedFlow: 'popup' | 'redirect' | 'external_browser';
  hostname: string;
}

export interface AuthEnvInput {
  userAgent?: string;
  isNativeAndroid?: boolean;
  isIframe?: boolean;
  protocol?: string;
  hostname?: string;
  port?: string;
}

export const JARVIS_WEB_APP_URL =
  'https://ais-pre-szgw2pzmcfbgurtdzg7si4-897009698086.asia-southeast1.run.app';

export function extractAuthErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return String((error as { code?: unknown }).code || '').trim();
  }
  return '';
}

export function extractAuthErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || '';
  if (typeof error === 'string') return error;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String((error as { message?: unknown }).message || '');
  }
  return String(error ?? '');
}

export function detectAuthEnvironment(input?: AuthEnvInput): AuthEnvironment {
  const hasWindow = typeof window !== 'undefined';
  const ua =
    input?.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const protocol = input?.protocol ?? (hasWindow ? window.location.protocol : '');
  const hostname = input?.hostname ?? (hasWindow ? window.location.hostname : '');
  const port = input?.port ?? (hasWindow ? window.location.port : '');

  let isIframe = false;
  if (typeof input?.isIframe === 'boolean') {
    isIframe = input.isIframe;
  } else if (hasWindow) {
    try {
      isIframe = window.self !== window.top;
    } catch {
      isIframe = true;
    }
  }

  const uaLower = ua.toLowerCase();
  const isUaAndroidWebView =
    uaLower.includes('android') && (uaLower.includes('; wv)') || uaLower.includes('version/'));
  const isCapacitorHost =
    protocol === 'capacitor:' || (uaLower.includes('android') && hostname === 'localhost' && port === '');

  const isAndroidWebView = Boolean(
    input?.isNativeAndroid || isUaAndroidWebView || isCapacitorHost,
  );

  const recommendedFlow: AuthEnvironment['recommendedFlow'] = isAndroidWebView
    ? 'external_browser'
    : 'popup';

  return {
    isAndroidWebView,
    isIframe,
    recommendedFlow,
    hostname: hostname || 'this domain',
  };
}

export function shouldFallbackToRedirect(error: unknown, env: AuthEnvironment): boolean {
  if (env.isAndroidWebView || env.isIframe) {
    return false;
  }
  const code = extractAuthErrorCode(error);
  const msg = extractAuthErrorMessage(error).toLowerCase();

  return (
    code === 'auth/popup-blocked' ||
    code === 'auth/operation-not-supported-in-this-environment' ||
    msg.includes('popup-blocked') ||
    msg.includes('operation-not-supported')
  );
}

export function shouldFallbackFromWorkspaceError(error: unknown): boolean {
  const code = extractAuthErrorCode(error).toLowerCase();
  const msg = extractAuthErrorMessage(error).toLowerCase();
  return (
    code === 'auth/access-denied' ||
    msg.includes('access_denied') ||
    msg.includes('invalid_scope') ||
    msg.includes('unverified') ||
    msg.includes('insufficient authentication scopes')
  );
}

export function isWebViewBlockedAuthError(error: unknown): boolean {
  const code = extractAuthErrorCode(error).toLowerCase();
  const msg = extractAuthErrorMessage(error).toLowerCase();
  return (
    code === 'auth/disallowed-useragent' ||
    code === 'auth/operation-not-supported-in-this-environment' ||
    msg.includes('disallowed_useragent') ||
    msg.includes('embedded webview') ||
    msg.includes('use secure browsers')
  );
}

export function formatGoogleAuthErrorMessage(
  error: unknown,
  context?: { hostname?: string; isAndroidWebView?: boolean; isIframe?: boolean },
): string {
  const code = extractAuthErrorCode(error);
  const msg = extractAuthErrorMessage(error);
  const lower = msg.toLowerCase();

  if (
    context?.isAndroidWebView ||
    code === 'auth/disallowed-useragent' ||
    lower.includes('disallowed_useragent')
  ) {
    return 'Google blocks sign-in inside embedded Android WebView apps (Error 403: disallowed_useragent). Tap "Open in Chrome" to sign in using your browser.';
  }

  if (code === 'auth/popup-blocked' || lower.includes('popup-blocked')) {
    return 'Google sign-in popup was blocked by your browser. Allow pop-ups for this site and tap Sign In again.';
  }

  if (code === 'auth/popup-closed-by-user' || lower.includes('popup-closed-by-user')) {
    return 'Google sign-in window was closed before finishing. Tap Sign In to try again.';
  }

  if (code === 'auth/cancelled-popup-request') {
    return 'Another sign-in window is already open. Complete it or tap Sign In again.';
  }

  if (code === 'auth/unauthorized-domain') {
    const host = context?.hostname || 'this domain';
    return `Domain "${host}" is not authorized in Firebase Auth. Add it in Firebase Console → Authentication → Settings → Authorized domains.`;
  }

  if (
    code === 'auth/access-denied' ||
    lower.includes('access_denied') ||
    lower.includes('invalid_scope')
  ) {
    return 'Google blocked the extra Calendar/Tasks permission prompt. You can still sign in to JARVIS without Calendar/Tasks access, or add your email as a Test User in Google Cloud OAuth consent screen.';
  }

  if (
    code === 'auth/operation-not-supported-in-this-environment' ||
    lower.includes('operation-not-supported')
  ) {
    return 'Google sign-in popup is not supported in this browser view. Open JARVIS in Chrome or Safari to sign in.';
  }

  if (code === 'auth/web-storage-unsupported' || lower.includes('missing initial state')) {
    return 'Browser storage is blocked or cleared during sign-in. Allow cookies/site data for this site (disable strict tracking protection for this tab) and try again.';
  }

  if (code === 'auth/network-request-failed' || lower.includes('network-request-failed')) {
    return 'Network error while contacting Google Sign-In. Check your internet connection and try again.';
  }

  if (code === 'auth/internal-error' || lower.includes('auth/internal-error')) {
    return 'Google Sign-In hit a temporary internal error. Check that third-party cookies/pop-ups are allowed and retry.';
  }

  if (code === 'auth/invalid-credential' || code === 'auth/account-exists-with-different-credential') {
    return 'Sign-in credential could not be verified. Please retry with your Google account.';
  }

  if (lower.includes('missing or insufficient permissions')) {
    return 'Signed in, but cloud sync permissions are temporarily unavailable. Your local workspace still works normally.';
  }

  if (lower.includes('not_found') || lower.includes('client is offline')) {
    return 'Signed in, but cloud database is currently unreachable. Your local workspace still works normally.';
  }

  return msg || 'Google Sign-In failed. Please try again.';
}

export function resolveSignInOutcome<TUser>(
  user: TUser,
  accessToken: string | null | undefined,
  options: { requestedWorkspaceScopes: boolean; usedFallbackBasic?: boolean },
): {
  user: TUser;
  accessToken: string | null;
  workspaceNotice: string | null;
} {
  const token = accessToken && accessToken.trim() ? accessToken : null;
  if (options.requestedWorkspaceScopes && !token) {
    return {
      user,
      accessToken: null,
      workspaceNotice: options.usedFallbackBasic
        ? 'Signed in to JARVIS. Optional Calendar/Tasks sync was skipped because Google denied or restricted those extra permissions.'
        : 'Signed in to JARVIS. Calendar & Tasks permission was not granted — you can grant it anytime from Productivity → Sync Calendar & Tasks.',
    };
  }
  return {
    user,
    accessToken: token,
    workspaceNotice: null,
  };
}
