/**
 * JARVIS — Phase 03.6
 * Real Android Gallery + Ask JARVIS AI Engine
 * ---------------------------------------------------------------------------
 * Modular pure logic + native Android bridge wrappers (reusing Phase 03.3,
 * 03.4, and 03.5 engines without duplication):
 *  - Android MediaStore + ContentResolver browsing (via GalleryBridgeHelper.java)
 *  - Android Photo Picker (single / multi-select)
 *  - Honest Web/Browser device file picker fallback (never simulates phone gallery)
 *  - Populated-only album derivation (never invents empty albums)
 *  - Bounded LRU + in-flight deduplicated thumbnail loader
 *  - Strictly scoped per-image Ask JARVIS conversation sessions
 *  - Hindi/Hinglish/English natural-language gallery commands (reuses Phase 03.4)
 *  - Clean conversion to WaMediaItem for mandatory MediaSendPreviewModal sharing
 */

import { isNativeAndroid } from '../lib/nativeBridge';
import { parseSmartMediaQuery } from './whatsappMediaIntelligence';
import type { WaMediaFolder, WaMediaItem } from './whatsappMode';
import {
  getCachedVisionAnalysis,
  type VisionAnalysisCache,
  type VisionFollowUpTurn,
} from './whatsappVision';

export type GalleryPermissionState =
  | 'full'
  | 'partial'
  | 'images_only'
  | 'videos_only'
  | 'denied'
  | 'web_only';

export type GallerySourceMode =
  | 'android_mediastore'
  | 'android_photo_picker'
  | 'browser_file_picker';

export type GalleryAlbumId =
  | 'all_photos'
  | 'recent'
  | 'favorites'
  | 'camera'
  | 'screenshots'
  | 'downloads'
  | 'documents'
  | 'videos'
  | 'ar_captures'
  | `bucket:${string}`;

export type GallerySortOrder = 'newest' | 'oldest';
export type GalleryMediaTypeFilter = 'all' | 'photo' | 'video' | 'document';
export type GalleryDateRangeFilter =
  | 'all'
  | 'today'
  | 'yesterday'
  | 'last_7_days'
  | 'this_month';

export interface GalleryMonthGroup {
  readonly key: string; // YYYY-MM
  readonly year: number;
  readonly month: number; // 0-11
  readonly label: string; // e.g. "December 2026"
  readonly items: readonly GalleryMediaItem[];
}

export const GALLERY_FAVORITES_STORAGE_KEY = 'jarvis_gallery_favorites_v1';

export interface GalleryMediaItem {
  readonly id: string;
  /** Real Android content:// URI on device, or browser blob:/data: URI for picked files. */
  readonly uri: string;
  readonly displayName: string;
  readonly title: string;
  readonly mimeType: string;
  readonly kind: 'photo' | 'video';
  readonly bucketName: string;
  readonly relativePath: string;
  readonly sizeBytes: number;
  readonly width: number;
  readonly height: number;
  readonly durationMs: number;
  readonly dateModifiedMs: number;
  readonly dateTakenMs: number;
  readonly source: GallerySourceMode;
  readonly isArCapture?: boolean;
  readonly uriAccessible: boolean;
  readonly uriIssue?: string;
}

export interface GalleryAlbum {
  readonly id: GalleryAlbumId;
  readonly label: string;
  readonly count: number;
  readonly kind: 'system' | 'device_bucket';
  readonly coverItemId: string;
}

export interface GalleryPermissionInfo {
  readonly ok: boolean;
  readonly state: GalleryPermissionState;
  readonly hasImages: boolean;
  readonly hasVideos: boolean;
  readonly hasPartialAccess: boolean;
  readonly sdkInt: number | null;
  readonly photoPickerAvailable: boolean;
  readonly message: string;
}

export interface GalleryQueryResponse {
  readonly ok: boolean;
  readonly code?: 'permission_denied' | 'query_error' | 'unavailable' | 'timeout';
  readonly permissionState: GalleryPermissionState;
  readonly source: GallerySourceMode;
  readonly totalCount: number;
  readonly hasMore: boolean;
  readonly items: readonly GalleryMediaItem[];
  readonly message?: string;
}

export interface GalleryAskMessage {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly timestampMs: number;
  readonly processingMode?: 'on_device' | 'cloud' | 'metadata_only';
  readonly model?: string;
  readonly objects?: readonly string[];
  readonly dominantColors?: readonly string[];
  readonly extractedText?: string;
  readonly detectedLanguages?: readonly string[];
  readonly isDocument?: boolean;
  readonly documentType?: string;
  readonly error?: boolean;
}

export interface GalleryAskSession {
  readonly mediaId: string;
  readonly messages: readonly GalleryAskMessage[];
}

export interface GalleryVoiceCommandResult {
  readonly matched: boolean;
  readonly action:
    | 'open_gallery'
    | 'filter_album'
    | 'open_latest'
    | 'analyze_latest'
    | 'analyze_group'
    | 'prepare_share'
    | 'search'
    | 'none';
  readonly albumId?: GalleryAlbumId;
  readonly mediaType?: GalleryMediaTypeFilter;
  readonly sortOrder?: GallerySortOrder;
  readonly year?: number;
  readonly month?: number;
  readonly dateFilter?: 'today' | 'yesterday' | 'recent' | 'this_month';
  readonly searchText?: string;
  readonly recipientQuery?: string;
  readonly needsSelection?: boolean;
  readonly summary: string;
}

export const GALLERY_DEFAULT_PAGE_SIZE = 120;
export const GALLERY_THUMB_CACHE_MAX = 180;
export const GALLERY_DEFAULT_TIMEOUT_MS = 12_000;

export const GALLERY_QUICK_QUESTIONS: readonly string[] = [
  'Is photo mein kya hai?',
  'Ismein kitne objects hain?',
  'Is photo mein car ka colour kya hai?',
  'Background mein kya dikh raha hai?',
  'Is image mein kya likha hai?',
  'Iska detailed description do.',
  'Kya ye document hai?',
  'Is photo ka short summary do.',
];

// ---------------------------------------------------------------------------
// 1. Native Android Capability & Permission Helpers
// ---------------------------------------------------------------------------

export function hasNativeGalleryBridge(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    isNativeAndroid() &&
      window.JarvisNative &&
      (typeof window.JarvisNative.queryDeviceGallery === 'function' ||
        typeof window.JarvisNative.openNativePhotoPicker === 'function'),
  );
}

export function getGalleryPermissionInfo(): GalleryPermissionInfo {
  if (typeof window === 'undefined' || !window.JarvisNative?.getGalleryPermissionStatus) {
    return {
      ok: true,
      state: 'web_only',
      hasImages: false,
      hasVideos: false,
      hasPartialAccess: false,
      sdkInt: null,
      photoPickerAvailable: false,
      message:
        'Running in web browser. Use Pick Device Photos & Videos to inspect real files from your device, or install the Android APK for full MediaStore browsing.',
    };
  }
  try {
    const raw = window.JarvisNative.getGalleryPermissionStatus();
    const parsed = JSON.parse(raw) as Partial<{
      ok: boolean;
      state: GalleryPermissionState;
      hasImages: boolean;
      hasVideos: boolean;
      hasPartialAccess: boolean;
      sdkInt: number;
      photoPickerAvailable: boolean;
    }>;
    const state = parsed.state ?? 'denied';
    const message =
      state === 'full'
        ? 'Full Android media access granted (MediaStore).'
        : state === 'partial'
          ? 'Partial access granted (Android 14+ selected photos/videos only).'
          : state === 'images_only'
            ? 'Photos permission granted (video access not granted).'
            : state === 'videos_only'
              ? 'Videos permission granted (photo access not granted).'
              : 'Media permission denied. Grant access or use Photo Picker for selected items.';
    return {
      ok: Boolean(parsed.ok ?? true),
      state,
      hasImages: Boolean(parsed.hasImages),
      hasVideos: Boolean(parsed.hasVideos),
      hasPartialAccess: Boolean(parsed.hasPartialAccess),
      sdkInt: typeof parsed.sdkInt === 'number' ? parsed.sdkInt : null,
      photoPickerAvailable: Boolean(parsed.photoPickerAvailable ?? true),
      message,
    };
  } catch {
    return {
      ok: false,
      state: 'denied',
      hasImages: false,
      hasVideos: false,
      hasPartialAccess: false,
      sdkInt: null,
      photoPickerAvailable: true,
      message: 'Unable to read Android media permission state.',
    };
  }
}

export function requestNativeGalleryPermissions(): Promise<GalleryPermissionInfo> {
  if (typeof window === 'undefined' || !window.JarvisNative?.requestGalleryPermissions) {
    return Promise.resolve(getGalleryPermissionInfo());
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.removeEventListener('jarvis-gallery-permission', onEvent);
      clearTimeout(timer);
      resolve(getGalleryPermissionInfo());
    };
    const onEvent = () => finish();
    const timer = setTimeout(finish, 30_000);
    window.addEventListener('jarvis-gallery-permission', onEvent);
    try {
      window.JarvisNative?.requestGalleryPermissions?.();
    } catch {
      finish();
    }
  });
}

function normalizeNativeGalleryItem(raw: unknown): GalleryMediaItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const uri = typeof o.contentUri === 'string' ? o.contentUri.trim() : '';
  if (!uri || !isSafeGalleryUri(uri)) return null;
  const mime = typeof o.mimeType === 'string' && o.mimeType.trim() ? o.mimeType.trim() : 'image/jpeg';
  const kind: 'photo' | 'video' =
    o.kind === 'video' || mime.startsWith('video/') ? 'video' : 'photo';
  const displayName =
    typeof o.displayName === 'string' && o.displayName.trim() ? o.displayName.trim() : 'Media';
  const title =
    typeof o.title === 'string' && o.title.trim() ? o.title.trim() : stripFileExt(displayName);
  const bucketName = typeof o.bucketName === 'string' ? o.bucketName.trim() : '';
  const relativePath = typeof o.relativePath === 'string' ? o.relativePath.trim() : '';
  const now = Date.now();
  const dateModifiedMs =
    typeof o.dateModifiedMs === 'number' && Number.isFinite(o.dateModifiedMs) && o.dateModifiedMs > 0
      ? o.dateModifiedMs
      : now;
  const dateTakenMs =
    typeof o.dateTakenMs === 'number' && Number.isFinite(o.dateTakenMs) && o.dateTakenMs > 0
      ? o.dateTakenMs
      : dateModifiedMs;
  const isArCapture =
    /ar\s*capture|jarvis_ar/i.test(`${displayName} ${bucketName} ${relativePath}`);

  return {
    id:
      typeof o.id === 'string' && o.id.trim()
        ? o.id.trim()
        : `gal-${Math.abs(simpleHash(uri))}`,
    uri,
    displayName,
    title,
    mimeType: mime,
    kind,
    bucketName,
    relativePath,
    sizeBytes:
      typeof o.sizeBytes === 'number' && Number.isFinite(o.sizeBytes) ? Math.max(0, o.sizeBytes) : 0,
    width: typeof o.width === 'number' && Number.isFinite(o.width) ? Math.max(0, o.width) : 0,
    height: typeof o.height === 'number' && Number.isFinite(o.height) ? Math.max(0, o.height) : 0,
    durationMs:
      typeof o.durationMs === 'number' && Number.isFinite(o.durationMs)
        ? Math.max(0, o.durationMs)
        : 0,
    dateModifiedMs,
    dateTakenMs,
    source:
      o.source === 'android_photo_picker' ? 'android_photo_picker' : 'android_mediastore',
    isArCapture,
    uriAccessible: true,
  };
}

export function queryNativeDeviceGallery(options?: {
  kind?: 'all' | 'photo' | 'video';
  bucket?: string;
  limit?: number;
  offset?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<GalleryQueryResponse> {
  if (typeof window === 'undefined' || !window.JarvisNative?.queryDeviceGallery) {
    return Promise.resolve({
      ok: false,
      code: 'unavailable',
      permissionState: 'web_only',
      source: 'browser_file_picker',
      totalCount: 0,
      hasMore: false,
      items: [],
      message: 'Android MediaStore is unavailable in a standard web browser.',
    });
  }
  if (options?.signal?.aborted) {
    return Promise.resolve({
      ok: false,
      code: 'timeout',
      permissionState: getGalleryPermissionInfo().state,
      source: 'android_mediastore',
      totalCount: 0,
      hasMore: false,
      items: [],
      message: 'Gallery query cancelled.',
    });
  }

  const requestId = `galq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const timeoutMs = Math.max(2000, options?.timeoutMs ?? GALLERY_DEFAULT_TIMEOUT_MS);

  return new Promise((resolve) => {
    let settled = false;
    const cleanup = () => {
      window.removeEventListener('jarvis-gallery-query-result', onEvent as EventListener);
      options?.signal?.removeEventListener('abort', onAbort);
      clearTimeout(timer);
    };
    const finish = (resp: GalleryQueryResponse) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(resp);
    };
    const onAbort = () =>
      finish({
        ok: false,
        code: 'timeout',
        permissionState: getGalleryPermissionInfo().state,
        source: 'android_mediastore',
        totalCount: 0,
        hasMore: false,
        items: [],
        message: 'Gallery query cancelled.',
      });
    const onEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<Record<string, unknown>>).detail;
      if (!detail || detail.requestId !== requestId) return;
      const rawItems = Array.isArray(detail.items) ? detail.items : [];
      const items = rawItems
        .map((r) => normalizeNativeGalleryItem(r))
        .filter((x): x is GalleryMediaItem => Boolean(x));
      finish({
        ok: Boolean(detail.ok),
        code:
          detail.code === 'permission_denied' || detail.code === 'query_error'
            ? detail.code
            : undefined,
        permissionState:
          typeof detail.permissionState === 'string'
            ? (detail.permissionState as GalleryPermissionState)
            : getGalleryPermissionInfo().state,
        source: 'android_mediastore',
        totalCount: typeof detail.totalCount === 'number' ? detail.totalCount : items.length,
        hasMore: Boolean(detail.hasMore),
        items,
        message: typeof detail.message === 'string' ? detail.message : undefined,
      });
    };
    const timer = setTimeout(
      () =>
        finish({
          ok: false,
          code: 'timeout',
          permissionState: getGalleryPermissionInfo().state,
          source: 'android_mediastore',
          totalCount: 0,
          hasMore: false,
          items: [],
          message: 'Timed out reading Android gallery.',
        }),
      timeoutMs,
    );
    window.addEventListener('jarvis-gallery-query-result', onEvent as EventListener);
    options?.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      window.JarvisNative?.queryDeviceGallery?.(
        requestId,
        JSON.stringify({
          kind: options?.kind ?? 'all',
          bucket: options?.bucket ?? '',
          limit: options?.limit ?? GALLERY_DEFAULT_PAGE_SIZE,
          offset: options?.offset ?? 0,
        }),
      );
    } catch {
      finish({
        ok: false,
        code: 'query_error',
        permissionState: getGalleryPermissionInfo().state,
        source: 'android_mediastore',
        totalCount: 0,
        hasMore: false,
        items: [],
        message: 'Failed to call native MediaStore query.',
      });
    }
  });
}

export function openNativeAndroidPhotoPicker(options?: {
  maxItems?: number;
  mediaFilter?: 'all' | 'photos' | 'videos';
}): Promise<{ ok: boolean; cancelled: boolean; items: GalleryMediaItem[]; error?: string }> {
  if (typeof window === 'undefined' || !window.JarvisNative?.openNativePhotoPicker) {
    return Promise.resolve({
      ok: false,
      cancelled: false,
      items: [],
      error: 'Native Android Photo Picker is unavailable in this browser.',
    });
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: { ok: boolean; cancelled: boolean; items: GalleryMediaItem[]; error?: string }) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('jarvis-gallery-picked', onEvent as EventListener);
      clearTimeout(timer);
      resolve(res);
    };
    const onEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<Record<string, unknown>>).detail;
      const rawItems = Array.isArray(detail?.items) ? detail.items : [];
      const items = rawItems
        .map((r) => normalizeNativeGalleryItem(r))
        .filter((x): x is GalleryMediaItem => Boolean(x));
      finish({
        ok: Boolean(detail?.ok && items.length > 0),
        cancelled: Boolean(detail?.cancelled),
        items,
        error: typeof detail?.error === 'string' ? detail.error : undefined,
      });
    };
    const timer = setTimeout(
      () => finish({ ok: false, cancelled: true, items: [] }),
      120_000,
    );
    window.addEventListener('jarvis-gallery-picked', onEvent as EventListener);
    try {
      window.JarvisNative?.openNativePhotoPicker?.(
        options?.maxItems ?? 20,
        options?.mediaFilter ?? 'all',
      );
    } catch {
      finish({ ok: false, cancelled: false, items: [], error: 'Failed to launch Photo Picker.' });
    }
  });
}

// ---------------------------------------------------------------------------
// 2. Bounded Thumbnail & Real Image Byte Resolution
// ---------------------------------------------------------------------------

const thumbnailDataCache = new Map<string, string>();
const inFlightThumbnails = new Map<string, Promise<string | null>>();

export function clearGalleryThumbnailCache(): void {
  thumbnailDataCache.clear();
  inFlightThumbnails.clear();
}

export function loadNativeGalleryThumbnail(
  contentUri: string,
  sizePx = 320,
): Promise<string | null> {
  if (!contentUri.startsWith('content://')) {
    return Promise.resolve(isSafeGalleryUri(contentUri) ? contentUri : null);
  }
  const key = `${contentUri}::${sizePx}`;
  const cached = thumbnailDataCache.get(key);
  if (cached) return Promise.resolve(cached);

  const pending = inFlightThumbnails.get(key);
  if (pending) return pending;

  if (typeof window === 'undefined' || !window.JarvisNative?.loadGalleryThumbnail) {
    return Promise.resolve(null);
  }

  const requestId = `galth_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const promise = new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (val: string | null) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('jarvis-gallery-thumbnail', onEvent as EventListener);
      clearTimeout(timer);
      inFlightThumbnails.delete(key);
      if (val) {
        if (thumbnailDataCache.size >= GALLERY_THUMB_CACHE_MAX) {
          const oldestKey = thumbnailDataCache.keys().next().value;
          if (oldestKey) thumbnailDataCache.delete(oldestKey);
        }
        thumbnailDataCache.set(key, val);
      }
      resolve(val);
    };
    const onEvent = (ev: Event) => {
      const d = (ev as CustomEvent<Record<string, unknown>>).detail;
      if (!d || d.requestId !== requestId) return;
      finish(d.ok && typeof d.dataUrl === 'string' ? d.dataUrl : null);
    };
    const timer = setTimeout(() => finish(null), 8_000);
    window.addEventListener('jarvis-gallery-thumbnail', onEvent as EventListener);
    try {
      window.JarvisNative?.loadGalleryThumbnail?.(requestId, contentUri, sizePx);
    } catch {
      finish(null);
    }
  });

  inFlightThumbnails.set(key, promise);
  return promise;
}

export function readNativeGalleryImageDataUrl(
  contentUri: string,
  maxEdgePx = 1024,
  signal?: AbortSignal,
): Promise<{ ok: true; dataUrl: string } | { ok: false; code: 'expired_uri' | 'invalid_uri' | 'cancelled' | 'error'; message: string }> {
  if (signal?.aborted) {
    return Promise.resolve({ ok: false, code: 'cancelled', message: 'Image read cancelled.' });
  }
  if (!contentUri.startsWith('content://')) {
    return Promise.resolve({
      ok: false,
      code: 'invalid_uri',
      message: 'Expected a secure Android content:// URI.',
    });
  }
  if (typeof window === 'undefined' || !window.JarvisNative?.readGalleryImageDataUrl) {
    return Promise.resolve({
      ok: false,
      code: 'error',
      message: 'Native Android image reader unavailable.',
    });
  }

  const requestId = `galimg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (
      res:
        | { ok: true; dataUrl: string }
        | { ok: false; code: 'expired_uri' | 'invalid_uri' | 'cancelled' | 'error'; message: string },
    ) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('jarvis-gallery-image-data', onEvent as EventListener);
      signal?.removeEventListener('abort', onAbort);
      clearTimeout(timer);
      resolve(res);
    };
    const onAbort = () =>
      finish({ ok: false, code: 'cancelled', message: 'Image read cancelled.' });
    const onEvent = (ev: Event) => {
      const d = (ev as CustomEvent<Record<string, unknown>>).detail;
      if (!d || d.requestId !== requestId) return;
      if (d.ok && typeof d.dataUrl === 'string' && d.dataUrl.startsWith('data:image/')) {
        finish({ ok: true, dataUrl: d.dataUrl });
      } else {
        const code =
          d.code === 'expired_uri'
            ? 'expired_uri'
            : d.code === 'invalid_uri'
              ? 'invalid_uri'
              : 'error';
        finish({
          ok: false,
          code,
          message:
            typeof d.message === 'string' && d.message
              ? d.message
              : 'Unable to read image bytes from Android storage.',
        });
      }
    };
    const timer = setTimeout(
      () =>
        finish({
          ok: false,
          code: 'error',
          message: 'Timed out reading image from device storage.',
        }),
      15_000,
    );
    window.addEventListener('jarvis-gallery-image-data', onEvent as EventListener);
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      window.JarvisNative?.readGalleryImageDataUrl?.(requestId, contentUri, maxEdgePx);
    } catch {
      finish({ ok: false, code: 'error', message: 'Failed to invoke native image reader.' });
    }
  });
}

// ---------------------------------------------------------------------------
// 3. Browser Real File Picker Converter (Honest Local Device Files)
// ---------------------------------------------------------------------------

export function galleryItemsFromBrowserFiles(files: readonly File[], nowMs = Date.now()): GalleryMediaItem[] {
  const out: GalleryMediaItem[] = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (!file || (!file.type.startsWith('image/') && !file.type.startsWith('video/'))) {
      continue;
    }
    const isVideo = file.type.startsWith('video/');
    const url = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(file)
      : '';
    if (!url) continue;
    const modMs =
      typeof file.lastModified === 'number' && file.lastModified > 0 ? file.lastModified : nowMs;
    const lowerName = file.name.toLowerCase();
    const bucketName = /screenshot|screen_shot|screen\s*shot/.test(lowerName)
      ? 'Screenshots'
      : /download/.test(lowerName)
        ? 'Downloads'
        : isVideo
          ? 'Videos'
          : 'Selected';
    out.push({
      id: `web-${nowMs}-${i}-${Math.abs(simpleHash(`${file.name}:${file.size}:${modMs}`))}`,
      uri: url,
      displayName: file.name,
      title: stripFileExt(file.name),
      mimeType: file.type || (isVideo ? 'video/mp4' : 'image/jpeg'),
      kind: isVideo ? 'video' : 'photo',
      bucketName,
      relativePath: '',
      sizeBytes: Math.max(0, file.size || 0),
      width: 0,
      height: 0,
      durationMs: 0,
      dateModifiedMs: modMs,
      dateTakenMs: modMs,
      source: 'browser_file_picker',
      isArCapture: /ar\s*capture|jarvis_ar/i.test(file.name),
      uriAccessible: true,
    });
  }
  return out.sort((a, b) => b.dateModifiedMs - a.dateModifiedMs);
}

// ---------------------------------------------------------------------------
// 3b. Favorites Persistence (Works Across Restarts)
// ---------------------------------------------------------------------------

export interface GalleryStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

function getDefaultStorage(): GalleryStorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Ignore storage access restriction
  }
  return null;
}

/**
 * Computes a stable persistence key so favorites survive restarts on Android MediaStore
 * (via content:// URI) AND across re-selected identical local files (name+size+mtime).
 */
export function getGalleryFavoriteKey(item: Pick<GalleryMediaItem, 'id' | 'uri' | 'displayName' | 'sizeBytes' | 'dateModifiedMs'>): string {
  if (item.uri && item.uri.startsWith('content://')) {
    return item.uri;
  }
  if (item.displayName && (item.sizeBytes > 0 || item.dateModifiedMs > 0)) {
    return `fp:${item.displayName.toLowerCase()}::${item.sizeBytes}::${item.dateModifiedMs}`;
  }
  return item.id;
}

export function loadGalleryFavorites(storage?: GalleryStorageLike | null): Set<string> {
  const store = storage ?? getDefaultStorage();
  if (!store) return new Set<string>();
  try {
    const raw = store.getItem(GALLERY_FAVORITES_STORAGE_KEY);
    if (!raw) return new Set<string>();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set<string>();
    return new Set(
      parsed.filter((k): k is string => typeof k === 'string' && k.trim().length > 0),
    );
  } catch {
    return new Set<string>();
  }
}

export function saveGalleryFavorites(
  favorites: ReadonlySet<string>,
  storage?: GalleryStorageLike | null,
): Set<string> {
  const clean = new Set(Array.from(favorites).filter((k) => k.trim().length > 0));
  const store = storage ?? getDefaultStorage();
  if (store) {
    try {
      store.setItem(GALLERY_FAVORITES_STORAGE_KEY, JSON.stringify(Array.from(clean)));
    } catch {
      // Ignore quota errors
    }
  }
  return clean;
}

export function isGalleryFavorite(
  item: Pick<GalleryMediaItem, 'id' | 'uri' | 'displayName' | 'sizeBytes' | 'dateModifiedMs'>,
  favorites: ReadonlySet<string>,
): boolean {
  const key = getGalleryFavoriteKey(item);
  return favorites.has(key) || favorites.has(item.uri) || favorites.has(item.id);
}

export function toggleGalleryFavorite(
  favorites: ReadonlySet<string>,
  item: Pick<GalleryMediaItem, 'id' | 'uri' | 'displayName' | 'sizeBytes' | 'dateModifiedMs'>,
  storage?: GalleryStorageLike | null,
): Set<string> {
  const next = new Set(favorites);
  const key = getGalleryFavoriteKey(item);
  if (isGalleryFavorite(item, next)) {
    next.delete(key);
    next.delete(item.uri);
    next.delete(item.id);
  } else {
    next.add(key);
  }
  return saveGalleryFavorites(next, storage);
}

export function batchSetGalleryFavorites(
  favorites: ReadonlySet<string>,
  items: readonly Pick<GalleryMediaItem, 'id' | 'uri' | 'displayName' | 'sizeBytes' | 'dateModifiedMs'>[],
  favorite: boolean,
  storage?: GalleryStorageLike | null,
): Set<string> {
  const next = new Set(favorites);
  for (const item of items) {
    const key = getGalleryFavoriteKey(item);
    if (favorite) {
      next.add(key);
    } else {
      next.delete(key);
      next.delete(item.uri);
      next.delete(item.id);
    }
  }
  return saveGalleryFavorites(next, storage);
}

// ---------------------------------------------------------------------------
// 4. Honest Album Derivation, Month/Year Grouping & Filtering
// ---------------------------------------------------------------------------

const DOCUMENT_ITEM_HINT_RE =
  /(?:^|[\s/_-])(doc|docs|document|documents|scan|scanned|invoice|receipt|bill|id[\s_-]?card|aadhaar|pan|passport|license|form|letter|ticket|certificate|syllabus|notes|marksheet|pdf)(?:$|[\s._-])/i;

export function isGalleryDocumentItem(
  item: GalleryMediaItem,
  visionDocIds?: ReadonlySet<string>,
): boolean {
  if (visionDocIds?.has(item.id)) return true;
  if (item.mimeType === 'application/pdf' || item.mimeType.startsWith('application/')) {
    return true;
  }
  const bucketLower = `${item.bucketName} ${item.relativePath}`.toLowerCase();
  if (bucketLower.includes('document')) return true;
  return item.kind === 'photo' && DOCUMENT_ITEM_HINT_RE.test(`${item.displayName} ${item.title}`);
}

export function matchesAlbum(
  item: GalleryMediaItem,
  albumId: GalleryAlbumId,
  nowMs = Date.now(),
  context?: {
    favoriteKeys?: ReadonlySet<string>;
    visionDocIds?: ReadonlySet<string>;
  },
): boolean {
  const bucketLower = `${item.bucketName} ${item.relativePath} ${item.displayName}`.toLowerCase();
  if (albumId === 'all_photos') return item.kind === 'photo';
  if (albumId === 'videos') return item.kind === 'video';
  if (albumId === 'recent') return nowMs - item.dateModifiedMs <= 7 * 86_400_000;
  if (albumId === 'favorites') {
    return context?.favoriteKeys ? isGalleryFavorite(item, context.favoriteKeys) : false;
  }
  if (albumId === 'documents') {
    return isGalleryDocumentItem(item, context?.visionDocIds);
  }
  if (albumId === 'camera') {
    return item.bucketName.toLowerCase() === 'camera' || bucketLower.includes('dcim/camera');
  }
  if (albumId === 'screenshots') {
    return (
      item.bucketName.toLowerCase().includes('screenshot') ||
      bucketLower.includes('screenshot')
    );
  }
  if (albumId === 'downloads') {
    return (
      item.bucketName.toLowerCase() === 'download' ||
      item.bucketName.toLowerCase() === 'downloads' ||
      bucketLower.includes('/download')
    );
  }
  if (albumId === 'ar_captures') {
    return Boolean(item.isArCapture) || /ar\s*capture|jarvis_ar/i.test(bucketLower);
  }
  if (albumId.startsWith('bucket:')) {
    const target = albumId.slice('bucket:'.length).toLowerCase();
    return item.bucketName.toLowerCase() === target;
  }
  return true;
}

/**
 * Computes ONLY populated albums from real accessible media items.
 * Never fabricates empty categories.
 */
export function computeGalleryAlbums(
  items: readonly GalleryMediaItem[],
  nowMs = Date.now(),
  context?: {
    favoriteKeys?: ReadonlySet<string>;
    visionDocIds?: ReadonlySet<string>;
  },
): GalleryAlbum[] {
  if (items.length === 0) return [];
  const sorted = [...items].sort((a, b) => b.dateModifiedMs - a.dateModifiedMs);
  const albums: GalleryAlbum[] = [];

  const systemCandidates: readonly { id: GalleryAlbumId; label: string }[] = [
    { id: 'all_photos', label: 'All Photos' },
    { id: 'favorites', label: 'Favorites' },
    { id: 'recent', label: 'Recent' },
    { id: 'camera', label: 'Camera' },
    { id: 'screenshots', label: 'Screenshots' },
    { id: 'downloads', label: 'Downloads' },
    { id: 'documents', label: 'Documents' },
    { id: 'videos', label: 'Videos' },
    { id: 'ar_captures', label: 'AR Captures' },
  ];

  const coveredBuckets = new Set([
    'camera',
    'screenshots',
    'screenshot',
    'download',
    'downloads',
    'documents',
    'document',
    'selected',
    'videos',
    'ar captures',
  ]);

  for (const cand of systemCandidates) {
    const matched = sorted.filter((it) => matchesAlbum(it, cand.id, nowMs, context));
    if (matched.length > 0) {
      albums.push({
        id: cand.id,
        label: cand.label,
        count: matched.length,
        kind: 'system',
        coverItemId: matched[0].id,
      });
    }
  }

  // Real additional Android device buckets (e.g., WhatsApp Images, Instagram, etc.)
  const bucketCounts = new Map<string, { label: string; count: number; coverItemId: string }>();
  for (const item of sorted) {
    const cleanBucket = item.bucketName.trim();
    if (!cleanBucket) continue;
    const key = cleanBucket.toLowerCase();
    if (coveredBuckets.has(key)) continue;
    const existing = bucketCounts.get(key);
    if (existing) existing.count += 1;
    else bucketCounts.set(key, { label: cleanBucket, count: 1, coverItemId: item.id });
  }

  for (const [key, info] of bucketCounts.entries()) {
    albums.push({
      id: `bucket:${key}`,
      label: info.label,
      count: info.count,
      kind: 'device_bucket',
      coverItemId: info.coverItemId,
    });
  }

  return albums;
}

export function extractAvailableYearsAndMonths(items: readonly GalleryMediaItem[]): {
  years: number[];
  months: { value: number; label: string }[];
} {
  const yearsSet = new Set<number>();
  const monthsSet = new Set<number>();
  for (const it of items) {
    const ts = it.dateModifiedMs || it.dateTakenMs;
    if (!ts || ts <= 0) continue;
    const d = new Date(ts);
    yearsSet.add(d.getFullYear());
    monthsSet.add(d.getMonth());
  }
  const years = Array.from(yearsSet).sort((a, b) => b - a);
  const months = Array.from(monthsSet)
    .sort((a, b) => a - b)
    .map((m) => ({
      value: m,
      label: new Date(2026, m, 1).toLocaleDateString('en-US', { month: 'long' }),
    }));
  return { years, months };
}

export function groupGalleryItemsByMonth(
  items: readonly GalleryMediaItem[],
): GalleryMonthGroup[] {
  if (items.length === 0) return [];
  const groups = new Map<
    string,
    { year: number; month: number; label: string; items: GalleryMediaItem[] }
  >();
  for (const item of items) {
    const ts = item.dateModifiedMs || item.dateTakenMs;
    const d = new Date(ts > 0 ? ts : Date.now());
    const year = d.getFullYear();
    const month = d.getMonth();
    const key = `${year}-${String(month + 1).padStart(2, '0')}`;
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(item);
    } else {
      const label = d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      groups.set(key, { year, month, label, items: [item] });
    }
  }
  return Array.from(groups.entries()).map(([key, g]) => ({
    key,
    year: g.year,
    month: g.month,
    label: g.label,
    items: g.items,
  }));
}

export function filterGalleryItems(
  items: readonly GalleryMediaItem[],
  options: {
    albumId: GalleryAlbumId | 'all';
    query?: string;
    mediaType?: GalleryMediaTypeFilter;
    dateFilter?: 'today' | 'yesterday' | 'recent' | 'this_month';
    dateRange?: GalleryDateRangeFilter;
    year?: number | null;
    month?: number | null;
    sortOrder?: GallerySortOrder;
    favoriteKeys?: ReadonlySet<string>;
    visionCache?: VisionAnalysisCache | null;
    nowMs?: number;
  },
): GalleryMediaItem[] {
  const nowMs = options.nowMs ?? Date.now();
  const nowDate = new Date(nowMs);
  const sortOrder: GallerySortOrder = options.sortOrder ?? 'newest';
  const q = (options.query || '').trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter((t) => t.length >= 2) : [];

  const visionDocIds = new Set<string>();
  if (options.visionCache?.entries) {
    for (const entry of Object.values(options.visionCache.entries)) {
      if (entry?.isDocument && entry.mediaId) visionDocIds.add(entry.mediaId);
    }
  }

  const effectiveRange: GalleryDateRangeFilter =
    options.dateRange && options.dateRange !== 'all'
      ? options.dateRange
      : options.dateFilter === 'today'
        ? 'today'
        : options.dateFilter === 'yesterday'
          ? 'yesterday'
          : options.dateFilter === 'recent'
            ? 'last_7_days'
            : options.dateFilter === 'this_month'
              ? 'this_month'
              : 'all';

  return [...items]
    .sort((a, b) =>
      sortOrder === 'oldest'
        ? (a.dateModifiedMs || a.dateTakenMs) - (b.dateModifiedMs || b.dateTakenMs)
        : (b.dateModifiedMs || b.dateTakenMs) - (a.dateModifiedMs || a.dateTakenMs),
    )
    .filter((item) => {
      if (
        options.albumId !== 'all' &&
        !matchesAlbum(item, options.albumId, nowMs, {
          favoriteKeys: options.favoriteKeys,
          visionDocIds,
        })
      ) {
        return false;
      }

      if (options.mediaType && options.mediaType !== 'all') {
        if (options.mediaType === 'photo' && item.kind !== 'photo') return false;
        if (options.mediaType === 'video' && item.kind !== 'video') return false;
        if (
          options.mediaType === 'document' &&
          !isGalleryDocumentItem(item, visionDocIds)
        ) {
          return false;
        }
      }

      const itemTs = item.dateModifiedMs || item.dateTakenMs;
      const itemDate = new Date(itemTs);

      if (effectiveRange === 'today') {
        if (!isSameLocalDay(itemTs, nowMs)) return false;
      } else if (effectiveRange === 'yesterday') {
        if (!isSameLocalDay(itemTs, nowMs - 86_400_000)) return false;
      } else if (effectiveRange === 'last_7_days') {
        if (nowMs - itemTs > 7 * 86_400_000) return false;
      } else if (effectiveRange === 'this_month') {
        if (
          itemDate.getFullYear() !== nowDate.getFullYear() ||
          itemDate.getMonth() !== nowDate.getMonth()
        ) {
          return false;
        }
      }

      if (typeof options.year === 'number' && Number.isFinite(options.year)) {
        if (itemDate.getFullYear() !== options.year) return false;
      }
      if (typeof options.month === 'number' && Number.isFinite(options.month)) {
        if (itemDate.getMonth() !== options.month) return false;
      }

      if (tokens.length > 0) {
        const dateMonthLabel = itemTs > 0
          ? itemDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
          : '';
        const cachedVision = options.visionCache
          ? getCachedVisionAnalysis(options.visionCache, item.id)
          : null;
        const visionHay = cachedVision
          ? `${cachedVision.description} ${cachedVision.extractedText} ${cachedVision.objects.join(' ')} ${cachedVision.documentType}`
          : '';
        const hay =
          `${item.title} ${item.displayName} ${item.bucketName} ${item.relativePath} ${item.kind} ${item.mimeType} ${dateMonthLabel} ${visionHay}`.toLowerCase();
        return tokens.every((tok) => hay.includes(tok));
      }
      return true;
    });
}

// ---------------------------------------------------------------------------
// 5. Natural-Language Gallery Commands (Reuses Phase 03.4 Parser)
// ---------------------------------------------------------------------------

const MONTH_NAME_MAP: Readonly<Record<string, number>> = {
  january: 0,
  jan: 0,
  february: 1,
  feb: 1,
  march: 2,
  mar: 2,
  april: 3,
  apr: 3,
  may: 4,
  june: 5,
  jun: 5,
  july: 6,
  jul: 6,
  august: 7,
  aug: 7,
  september: 8,
  sept: 8,
  sep: 8,
  october: 9,
  oct: 9,
  november: 10,
  nov: 10,
  december: 11,
  dec: 11,
};

export function parseGalleryVoiceCommand(rawText: string): GalleryVoiceCommandResult {
  const clean = (rawText || '').trim().replace(/[.!?।]+$/g, '').trim();
  const lower = clean.toLowerCase();
  if (!clean) {
    return { matched: false, action: 'none', summary: 'Empty command.' };
  }

  // Open gallery command
  if (/^(?:jarvis[,\s]+)?(?:gallery|photos?)\s*(?:kholo|open|dikhao)?$/i.test(clean)) {
    return {
      matched: true,
      action: 'open_gallery',
      summary: 'Showing JARVIS Gallery.',
    };
  }

  // Group analysis command
  if (
    /(?:selected|in|these|sabhi|group)\s+(?:photos?|images?|pics?)\s+(?:ko\s+)?(?:analyse|analyze|explain|compare|describe|check)/i.test(
      lower,
    )
  ) {
    return {
      matched: true,
      action: 'analyze_group',
      summary: 'Opening selected photos in Ask JARVIS.',
    };
  }

  // Analyze / explain latest or selected photo
  if (
    /(?:last|latest|is|this|yeh|ye)\s+(?:photo|image|pic|screenshot)\s+(?:ko\s+)?(?:analyse|analyze|check|ke\s+baare\s+mein\s+batao|explain|describe)/i.test(
      lower,
    ) ||
    /(?:is|this)\s+(?:photo|image)\s+mein\s+kya\s+hai/i.test(lower)
  ) {
    const isLatest = /\b(?:last|latest|aakhiri|naya)\b/i.test(lower);
    return {
      matched: true,
      action: 'analyze_latest',
      needsSelection: !isLatest,
      summary: isLatest
        ? 'Opening latest photo in Ask JARVIS.'
        : 'Select a photo to analyze in Ask JARVIS.',
    };
  }

  // Latest photo open
  if (/\b(?:latest|last|naya|aakhiri)\s+(?:photo|image|pic)\s+(?:kholo|open|dikhao)\b/i.test(lower)) {
    return {
      matched: true,
      action: 'open_latest',
      albumId: 'all_photos',
      summary: 'Opening latest photo.',
    };
  }

  // Favorites album command
  if (/\b(?:favou?rites?|pasandida|starred)\b/i.test(lower) && !/\badd\b|\bmark\b/i.test(lower)) {
    return {
      matched: true,
      action: 'filter_album',
      albumId: 'favorites',
      summary: 'Showing Favorites.',
    };
  }

  // Oldest / newest sort commands
  const detectedSort: GallerySortOrder | undefined =
    /\b(?:oldest|purani|purane|sabse\s+puran[ia])\b/i.test(lower)
      ? 'oldest'
      : /\b(?:newest|naya|naye|sabse\s+nay[ae])\b/i.test(lower)
        ? 'newest'
        : undefined;

  // Month + Year extraction (e.g., "December 2026 ki photos", "2025 ki videos dikhao")
  const yearMatch = lower.match(/\b(20\d{2})\b/);
  const parsedYear = yearMatch ? Number(yearMatch[1]) : undefined;
  let parsedMonth: number | undefined;
  for (const [token, mIdx] of Object.entries(MONTH_NAME_MAP)) {
    if (new RegExp(`\\b${token}\\b`, 'i').test(lower)) {
      parsedMonth = mIdx;
      break;
    }
  }
  if (parsedYear !== undefined || parsedMonth !== undefined) {
    const mediaType: GalleryMediaTypeFilter = /\bvideos?\b/i.test(lower)
      ? 'video'
      : /\bdocuments?|docs?|receipts?|invoices?\b/i.test(lower)
        ? 'document'
        : 'photo';
    return {
      matched: true,
      action: 'filter_album',
      albumId: mediaType === 'video' ? 'videos' : mediaType === 'document' ? 'documents' : 'all_photos',
      mediaType,
      year: parsedYear,
      month: parsedMonth,
      sortOrder: detectedSort,
      summary: `Filtering gallery by ${
        parsedMonth !== undefined
          ? `${new Date(2026, parsedMonth, 1).toLocaleDateString('en-US', { month: 'long' })} `
          : ''
      }${parsedYear ?? ''}.`.trim(),
    };
  }

  // Reuse Phase 03.4 Hindi/Hinglish/English query parser
  const parsed = parseSmartMediaQuery(clean);

  if (parsed.kind === 'SEARCH_AND_PREPARE_SHARE') {
    const cat = parsed.searchCriteria.category;
    const isLatest =
      parsed.searchCriteria.sortOrder === 'newest' &&
      (parsed.searchCriteria.limit === 1 || /\b(?:last|latest|naya|aakhiri)\b/i.test(lower));
    return {
      matched: true,
      action: 'prepare_share',
      recipientQuery: parsed.recipientQuery,
      albumId:
        cat === 'screenshots'
          ? 'screenshots'
          : cat === 'videos'
            ? 'videos'
            : cat === 'ar'
              ? 'ar_captures'
              : 'all_photos',
      needsSelection: !isLatest,
      summary: parsed.recipientQuery
        ? `Preparing media for ${parsed.recipientQuery} (confirmation required).`
        : 'Select media to prepare for WhatsApp sharing.',
    };
  }

  if (parsed.kind === 'DESCRIBE_IMAGE' || parsed.kind === 'EXTRACT_TEXT' || parsed.kind === 'CHECK_DOCUMENT') {
    const isLatest = /\b(?:last|latest|aakhiri|naya)\b/i.test(lower);
    return {
      matched: true,
      action: 'analyze_latest',
      needsSelection: !isLatest,
      summary: isLatest
        ? 'Opening latest photo in Ask JARVIS.'
        : 'Select a photo to analyze in Ask JARVIS.',
    };
  }

  if (/\b(?:aaj|today)\b/i.test(lower) && /\b(?:photo|photos|image|images|pic|media)\b/i.test(lower)) {
    return {
      matched: true,
      action: 'filter_album',
      albumId: 'all_photos',
      dateFilter: 'today',
      sortOrder: detectedSort,
      summary: "Filtering today's photos.",
    };
  }

  if (/\b(?:this\s+month|is\s+mahine)\b/i.test(lower)) {
    return {
      matched: true,
      action: 'filter_album',
      albumId: 'all_photos',
      dateFilter: 'this_month',
      sortOrder: detectedSort,
      summary: "Filtering this month's media.",
    };
  }

  const parsedCategory = parsed.kind === 'SEARCH_MEDIA' ? parsed.category : 'all';

  if (parsedCategory === 'screenshots' || /\bscreenshots?\b/i.test(lower)) {
    return {
      matched: true,
      action: 'filter_album',
      albumId: 'screenshots',
      sortOrder: detectedSort,
      summary: 'Showing Screenshots.',
    };
  }

  if (parsedCategory === 'videos' || /\bvideos?\b/i.test(lower)) {
    return {
      matched: true,
      action: 'filter_album',
      albumId: 'videos',
      sortOrder: detectedSort,
      summary: 'Showing Videos.',
    };
  }

  if (/\bdownloads?\b/i.test(lower)) {
    return {
      matched: true,
      action: 'filter_album',
      albumId: 'downloads',
      sortOrder: detectedSort,
      summary: 'Showing Downloads.',
    };
  }

  if (parsedCategory === 'documents' || /\b(?:documents?|docs?|receipts?|invoices?)\b/i.test(lower)) {
    return {
      matched: true,
      action: 'filter_album',
      albumId: 'documents',
      sortOrder: detectedSort,
      summary: 'Showing Documents.',
    };
  }

  if (parsedCategory === 'camera' || /\bcamera\b/i.test(lower)) {
    return {
      matched: true,
      action: 'filter_album',
      albumId: 'camera',
      sortOrder: detectedSort,
      summary: 'Showing Camera folder.',
    };
  }

  if (parsedCategory === 'ar' || /\bar\s+captures?\b/i.test(lower)) {
    return {
      matched: true,
      action: 'filter_album',
      albumId: 'ar_captures',
      sortOrder: detectedSort,
      summary: 'Showing AR Captures.',
    };
  }

  if (detectedSort) {
    return {
      matched: true,
      action: 'filter_album',
      albumId: 'all_photos',
      sortOrder: detectedSort,
      summary: detectedSort === 'oldest' ? 'Sorting oldest first.' : 'Sorting newest first.',
    };
  }

  const parsedDateKind = parsed.kind === 'SEARCH_MEDIA' ? parsed.dateFilter?.kind : undefined;
  const searchTerms =
    parsed.kind === 'SEARCH_MEDIA' && parsed.keywords.length > 0
      ? parsed.keywords.join(' ')
      : clean;

  return {
    matched: true,
    action: 'search',
    searchText: searchTerms,
    dateFilter:
      parsedDateKind === 'today'
        ? 'today'
        : parsedDateKind === 'yesterday'
          ? 'yesterday'
          : parsedDateKind === 'this_week'
            ? 'recent'
            : undefined,
    summary: `Searching gallery for "${searchTerms}".`,
  };
}

// ---------------------------------------------------------------------------
// 6. Strictly Scoped Per-Image / Selected-Group Ask JARVIS Session Helpers
// ---------------------------------------------------------------------------

export function makeGalleryAskScopeKey(items: readonly Pick<GalleryMediaItem, 'id'>[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0].id;
  const ids = items.map((i) => i.id).sort();
  return `group:${ids.join('|')}`;
}

export function createGalleryAskSession(mediaId: string): GalleryAskSession {
  return { mediaId, messages: [] };
}

export function clearGalleryAskSession(mediaId: string): GalleryAskSession {
  return { mediaId, messages: [] };
}

/**
 * Appends a turn ONLY if the target mediaId matches the active session,
 * guaranteeing zero cross-image context leakage.
 */
export function appendGalleryAskMessage(
  session: GalleryAskSession,
  targetMediaId: string,
  msg: GalleryAskMessage,
): GalleryAskSession {
  if (session.mediaId !== targetMediaId) {
    return { mediaId: targetMediaId, messages: [msg] };
  }
  return {
    mediaId: session.mediaId,
    messages: [...session.messages.slice(-29), msg],
  };
}

export function toVisionFollowUpHistory(
  session: GalleryAskSession,
  expectedMediaId: string,
): VisionFollowUpTurn[] {
  if (session.mediaId !== expectedMediaId) return [];
  return session.messages
    .filter((m) => !m.error && m.text.trim().length > 0)
    .slice(-8)
    .map((m) => ({
      role: m.role,
      text: m.text.slice(0, 500),
    }));
}

// ---------------------------------------------------------------------------
// 7. Conversion to WaMediaItem (Phase 03.3 Share Pipeline) & Formatting
// ---------------------------------------------------------------------------

export function galleryItemToWaMediaItem(item: GalleryMediaItem): WaMediaItem {
  const folderLower = item.bucketName.toLowerCase();
  const waFolder: Exclude<WaMediaFolder, 'All'> = item.isArCapture
    ? 'AR Captures'
    : folderLower.includes('screenshot')
      ? 'Screenshots'
      : 'Camera';
  return {
    id: item.id,
    title: item.title,
    url: item.uri,
    folder: waFolder,
    kind: item.kind,
    isArCapture: item.isArCapture,
    durationSec: item.durationMs > 0 ? Math.max(1, Math.round(item.durationMs / 1000)) : undefined,
    createdAtMs: item.dateModifiedMs,
    timeLabel: formatGalleryDateLabel(item.dateModifiedMs),
  };
}

export function isSafeGalleryUri(raw: string): boolean {
  const s = (raw || '').trim();
  if (!s || s.includes('\0') || s.includes('..')) return false;
  return (
    s.startsWith('content://') ||
    s.startsWith('blob:') ||
    s.startsWith('data:image/') ||
    s.startsWith('data:video/') ||
    s.startsWith('https://')
  );
}

export function isExpiredUriMessage(msg: string): boolean {
  return /expired|revoked|permission.*(?:denied|lost)|could not be opened/i.test(msg || '');
}

export function formatGalleryDuration(durationMs: number): string {
  const totalSec = Math.max(0, Math.floor((durationMs || 0) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatGalleryFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return 'Unknown size';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatGalleryDateLabel(timestampMs: number, nowMs = Date.now()): string {
  if (!timestampMs || timestampMs <= 0) return 'Unknown date';
  if (isSameLocalDay(timestampMs, nowMs)) return 'Today';
  if (isSameLocalDay(timestampMs, nowMs - 86_400_000)) return 'Yesterday';
  try {
    return new Date(timestampMs).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: new Date(timestampMs).getFullYear() === new Date(nowMs).getFullYear() ? undefined : 'numeric',
    });
  } catch {
    return 'Recent';
  }
}

function isSameLocalDay(aMs: number, bMs: number): boolean {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function stripFileExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx > 0 ? name.slice(0, idx) : name;
}

function simpleHash(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return h;
}
