export type VideoPlaybackMode = 'banner_bg' | 'name_texture';
export type VideoObjectFit = 'cover' | 'contain';
export type VideoSourceType = 'none' | 'upload' | 'web_url';

export interface OperatorVideoSettings {
  enabled: boolean;
  sourceType: VideoSourceType;
  webVideoUrl: string;
  mode: VideoPlaybackMode;
  fit: VideoObjectFit;
  opacity: number; // 20 to 100
  blurPx: number; // 0 to 16
  darkOverlayOpacity: number; // 10 to 90
  hasStoredVideo: boolean;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  updatedAtIso: string;
}

export interface StoredOperatorVideoRecord {
  blob: Blob;
  fileName: string;
  mimeType: string;
  updatedAtIso: string;
}

export const OPERATOR_VIDEO_CFG_KEY = 'jarvis_operator_video_cfg_v1';

const IDB_DB_NAME = 'jarvis_media_db';
const IDB_DB_VERSION = 2;
const WALLPAPER_STORE = 'wallpapers';
const VIDEO_STORE = 'videos';
const VIDEO_RECORD_KEY = 'jarvis_operator_banner_video_blob';

export const DEFAULT_OPERATOR_VIDEO_SETTINGS: OperatorVideoSettings = {
  enabled: true,
  sourceType: 'none',
  webVideoUrl: '',
  mode: 'banner_bg',
  fit: 'cover',
  opacity: 85,
  blurPx: 0,
  darkOverlayOpacity: 50,
  hasStoredVideo: false,
  fileName: '',
  mimeType: '',
  fileSizeBytes: 0,
  updatedAtIso: '',
};

export function clampVideoOpacity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_OPERATOR_VIDEO_SETTINGS.opacity;
  return Math.max(20, Math.min(100, Math.round(value)));
}

export function clampVideoBlur(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_OPERATOR_VIDEO_SETTINGS.blurPx;
  return Math.max(0, Math.min(16, Math.round(value * 10) / 10));
}

export function clampVideoOverlayOpacity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_OPERATOR_VIDEO_SETTINGS.darkOverlayOpacity;
  return Math.max(10, Math.min(90, Math.round(value)));
}

export function isSupportedVideoFile(file: Pick<File, 'type' | 'name'>): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime === 'video/mp4' || mime === 'video/webm') return true;
  const lowerName = (file.name || '').toLowerCase();
  return lowerName.endsWith('.mp4') || lowerName.endsWith('.webm');
}

export function isValidWebVideoUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function supportsNameVideoTexture(): boolean {
  if (typeof document === 'undefined' || typeof HTMLVideoElement === 'undefined') {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    return Boolean(ctx && typeof ctx.fillText === 'function' && 'globalCompositeOperation' in ctx);
  } catch {
    return false;
  }
}

export function normalizeOperatorVideoSettings(
  raw: Partial<OperatorVideoSettings> | null | undefined,
): OperatorVideoSettings {
  if (!raw) return { ...DEFAULT_OPERATOR_VIDEO_SETTINGS };

  const rawWebUrl =
    typeof raw.webVideoUrl === 'string' && isValidWebVideoUrl(raw.webVideoUrl)
      ? raw.webVideoUrl.trim()
      : '';

  let sourceType: VideoSourceType = 'none';
  if (raw.sourceType === 'web_url' && rawWebUrl) {
    sourceType = 'web_url';
  } else if (raw.sourceType === 'upload' || raw.hasStoredVideo) {
    sourceType = raw.hasStoredVideo ? 'upload' : 'none';
  }

  const hasStoredVideo = sourceType === 'web_url' || (sourceType === 'upload' && Boolean(raw.hasStoredVideo));

  return {
    enabled: raw.enabled !== false,
    sourceType,
    webVideoUrl: sourceType === 'web_url' ? rawWebUrl : '',
    mode: raw.mode === 'name_texture' ? 'name_texture' : 'banner_bg',
    fit: raw.fit === 'contain' ? 'contain' : 'cover',
    opacity: clampVideoOpacity(typeof raw.opacity === 'number' ? raw.opacity : 85),
    blurPx: clampVideoBlur(typeof raw.blurPx === 'number' ? raw.blurPx : 0),
    darkOverlayOpacity: clampVideoOverlayOpacity(
      typeof raw.darkOverlayOpacity === 'number' ? raw.darkOverlayOpacity : 50,
    ),
    hasStoredVideo,
    fileName: typeof raw.fileName === 'string' ? raw.fileName : '',
    mimeType: typeof raw.mimeType === 'string' ? raw.mimeType : '',
    fileSizeBytes:
      typeof raw.fileSizeBytes === 'number' && Number.isFinite(raw.fileSizeBytes)
        ? Math.max(0, raw.fileSizeBytes)
        : 0,
    updatedAtIso: typeof raw.updatedAtIso === 'string' ? raw.updatedAtIso : '',
  };
}

export function loadOperatorVideoSettings(): OperatorVideoSettings {
  try {
    const raw = localStorage.getItem(OPERATOR_VIDEO_CFG_KEY);
    if (!raw) return { ...DEFAULT_OPERATOR_VIDEO_SETTINGS };
    return normalizeOperatorVideoSettings(
      JSON.parse(raw) as Partial<OperatorVideoSettings>,
    );
  } catch {
    return { ...DEFAULT_OPERATOR_VIDEO_SETTINGS };
  }
}

export function saveOperatorVideoSettings(
  next: OperatorVideoSettings,
): OperatorVideoSettings {
  const normalized = normalizeOperatorVideoSettings(next);
  try {
    localStorage.setItem(OPERATOR_VIDEO_CFG_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota error for lightweight config JSON
  }
  dispatchVideoEvent(normalized);
  return normalized;
}

export function saveOperatorWebVideoUrl(
  rawUrl: string,
  currentSettings: OperatorVideoSettings,
): { ok: true; settings: OperatorVideoSettings; url: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!isValidWebVideoUrl(trimmed)) {
    return {
      ok: false,
      error: 'Enter a valid http:// or https:// MP4/WebM video URL.',
    };
  }
  let displayName = 'Web Video';
  try {
    const parsed = new URL(trimmed);
    const segment = parsed.pathname.split('/').filter(Boolean).pop();
    displayName = segment || parsed.hostname;
  } catch {
    // keep default
  }

  const nextSettings = saveOperatorVideoSettings({
    ...currentSettings,
    enabled: true,
    sourceType: 'web_url',
    webVideoUrl: trimmed,
    hasStoredVideo: true,
    fileName: displayName,
    mimeType: trimmed.toLowerCase().includes('.webm') ? 'video/webm' : 'video/mp4',
    fileSizeBytes: 0,
    updatedAtIso: new Date().toISOString(),
  });

  return { ok: true, settings: nextSettings, url: trimmed };
}

function dispatchVideoEvent(settings: OperatorVideoSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent('jarvis-operator-video-changed', { detail: settings }),
    );
  } catch {
    // Ignore dispatch errors
  }
}

function openMediaDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_DB_NAME, IDB_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(WALLPAPER_STORE)) {
          db.createObjectStore(WALLPAPER_STORE);
        }
        if (!db.objectStoreNames.contains(VIDEO_STORE)) {
          db.createObjectStore(VIDEO_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveOperatorVideoBlob(
  file: File,
  currentSettings: OperatorVideoSettings,
): Promise<{ ok: true; settings: OperatorVideoSettings; blob: Blob } | { ok: false; error: string }> {
  if (!isSupportedVideoFile(file)) {
    return { ok: false, error: 'Unsupported format. Please select an MP4 or WebM video.' };
  }
  if (file.size <= 0) {
    return { ok: false, error: 'Selected video file is empty.' };
  }

  const db = await openMediaDb();
  if (!db) {
    return { ok: false, error: 'IndexedDB video storage is unavailable in this browser.' };
  }

  const record: StoredOperatorVideoRecord = {
    blob: file,
    fileName: file.name,
    mimeType: file.type || (file.name.toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4'),
    updatedAtIso: new Date().toISOString(),
  };

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(VIDEO_STORE, 'readwrite');
      tx.objectStore(VIDEO_STORE).put(record, VIDEO_RECORD_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        const err = tx.error;
        db.close();
        reject(err ?? new Error('Failed to store video in IndexedDB.'));
      };
      tx.onabort = () => {
        const err = tx.error;
        db.close();
        reject(err ?? new Error('Storage transaction aborted.'));
      };
    });
  } catch (err: unknown) {
    const msg =
      err instanceof Error && /quota/i.test(err.name + err.message)
        ? 'Browser storage quota exceeded. Choose a smaller MP4/WebM clip.'
        : 'Could not save video to IndexedDB storage.';
    return { ok: false, error: msg };
  }

  const nextSettings = saveOperatorVideoSettings({
    ...currentSettings,
    enabled: true,
    sourceType: 'upload',
    webVideoUrl: '',
    hasStoredVideo: true,
    fileName: record.fileName,
    mimeType: record.mimeType,
    fileSizeBytes: file.size,
    updatedAtIso: record.updatedAtIso,
  });

  return { ok: true, settings: nextSettings, blob: file };
}

export async function loadOperatorVideoBlob(): Promise<StoredOperatorVideoRecord | null> {
  const db = await openMediaDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(VIDEO_STORE, 'readonly');
      const req = tx.objectStore(VIDEO_STORE).get(VIDEO_RECORD_KEY);
      req.onsuccess = () => {
        const val = req.result as StoredOperatorVideoRecord | undefined;
        db.close();
        if (val && val.blob instanceof Blob) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function removeOperatorVideoBlob(
  currentSettings: OperatorVideoSettings,
): Promise<OperatorVideoSettings> {
  const db = await openMediaDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(VIDEO_STORE, 'readwrite');
        tx.objectStore(VIDEO_STORE).delete(VIDEO_RECORD_KEY);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
      } catch {
        db.close();
        resolve();
      }
    });
  }

  return saveOperatorVideoSettings({
    ...currentSettings,
    sourceType: 'none',
    webVideoUrl: '',
    hasStoredVideo: false,
    fileName: '',
    mimeType: '',
    fileSizeBytes: 0,
    updatedAtIso: '',
  });
}
