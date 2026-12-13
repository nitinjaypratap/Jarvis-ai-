import { isNativeAndroid } from './nativeBridge';

const DEFAULT_CLOUD_API_BASE =
  'https://ais-pre-szgw2pzmcfbgurtdzg7si4-897009698086.asia-southeast1.run.app';

export function resolveApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const configuredBase = import.meta.env.VITE_API_BASE_URL?.trim();
  if (configuredBase) {
    return `${configuredBase.replace(/\/+$/, '')}${normalizedPath}`;
  }

  if (typeof window !== 'undefined') {
    const isCapacitorOrigin =
      isNativeAndroid() ||
      window.location.protocol === 'capacitor:' ||
      (window.location.hostname === 'localhost' && window.location.port === '');
    if (isCapacitorOrigin) {
      return `${DEFAULT_CLOUD_API_BASE}${normalizedPath}`;
    }
  }

  return normalizedPath;
}
