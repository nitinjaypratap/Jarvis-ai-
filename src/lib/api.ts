import { isNativeAndroid } from './nativeBridge';

/**
 * Returns the explicitly configured backend API base URL (via VITE_API_BASE_URL),
 * or empty string when no remote backend is configured.
 *
 * The previously hardcoded Cloud Run preview URL has been permanently removed so
 * the Android APK never stalls or hits HTTP 404 against an expired server.
 */
export function getConfiguredApiBase(): string {
  const configuredBase =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_API_BASE_URL || '').trim()
      : '';
  return configuredBase ? configuredBase.replace(/\/+$/, '') : '';
}

export function isCapacitorOfflineOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    isNativeAndroid() ||
    window.location.protocol === 'capacitor:' ||
    (window.location.hostname === 'localhost' && window.location.port === '')
  );
}

/**
 * True when the app is running inside a standalone APK/Capacitor bundle with no
 * external backend URL configured — AI requests must use direct Gemini REST or
 * on-device MediaPipe CPU inference instead of /api/* proxy endpoints.
 */
export function isDirectClientMode(): boolean {
  return isCapacitorOfflineOrigin() && !getConfiguredApiBase();
}

export function resolveApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const configuredBase = getConfiguredApiBase();
  if (configuredBase) {
    return `${configuredBase}${normalizedPath}`;
  }
  return normalizedPath;
}
