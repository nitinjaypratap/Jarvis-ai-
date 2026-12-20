export type WallpaperDisplayScope = 'header' | 'fullscreen';
export type WallpaperSourceType = 'default' | 'gallery' | 'url';

export interface CustomBannerWallpaperConfig {
  sourceType: WallpaperSourceType;
  imageUrl: string;
  scope: WallpaperDisplayScope;
  opacity: number; // 30 to 100
  blurPx: number; // 0 to 12
  updatedAtIso: string;
}

export const CUSTOM_BANNER_BG_KEY = 'jarvis_custom_banner_bg';
export const WALLPAPER_HUD_VIGNETTE =
  'linear-gradient(to bottom, rgba(3,7,18,0.35), rgba(3,7,18,0.85))';

const IDB_DB_NAME = 'jarvis_media_db';
const IDB_DB_VERSION = 2;
const IDB_STORE_NAME = 'wallpapers';
const IDB_VIDEO_STORE_NAME = 'videos';
const IDB_KEY = 'jarvis_custom_banner_bg';
const IDB_MARKER_PREFIX = 'idb://jarvis_custom_banner_bg';

export const DEFAULT_CUSTOM_BANNER_WALLPAPER: CustomBannerWallpaperConfig = {
  sourceType: 'default',
  imageUrl: '',
  scope: 'header',
  opacity: 85,
  blurPx: 0,
  updatedAtIso: '',
};

export function clampWallpaperOpacity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CUSTOM_BANNER_WALLPAPER.opacity;
  return Math.max(30, Math.min(100, Math.round(value)));
}

export function clampWallpaperBlur(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CUSTOM_BANNER_WALLPAPER.blurPx;
  return Math.max(0, Math.min(12, Math.round(value * 10) / 10));
}

export function isValidBannerImageSource(raw: string): boolean {
  const clean = raw.trim();
  if (!clean) return false;
  if (clean.startsWith('data:image/')) return true;
  if (clean.startsWith('blob:')) return true;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeBannerConfig(
  raw: Partial<CustomBannerWallpaperConfig> | null | undefined,
): CustomBannerWallpaperConfig {
  if (!raw) return { ...DEFAULT_CUSTOM_BANNER_WALLPAPER };
  const scope: WallpaperDisplayScope = raw.scope === 'fullscreen' ? 'fullscreen' : 'header';
  const sourceType: WallpaperSourceType =
    raw.sourceType === 'gallery' || raw.sourceType === 'url' ? raw.sourceType : 'default';
  const imageUrl = typeof raw.imageUrl === 'string' ? raw.imageUrl.trim() : '';

  return {
    sourceType: imageUrl ? sourceType : 'default',
    imageUrl,
    scope,
    opacity: clampWallpaperOpacity(typeof raw.opacity === 'number' ? raw.opacity : 85),
    blurPx: clampWallpaperBlur(typeof raw.blurPx === 'number' ? raw.blurPx : 0),
    updatedAtIso: typeof raw.updatedAtIso === 'string' ? raw.updatedAtIso : '',
  };
}

function openWallpaperDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_DB_NAME, IDB_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          db.createObjectStore(IDB_STORE_NAME);
        }
        if (!db.objectStoreNames.contains(IDB_VIDEO_STORE_NAME)) {
          db.createObjectStore(IDB_VIDEO_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveToIndexedDb(cfg: CustomBannerWallpaperConfig): Promise<void> {
  const db = await openWallpaperDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      tx.objectStore(IDB_STORE_NAME).put(cfg, IDB_KEY);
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

async function loadFromIndexedDb(): Promise<CustomBannerWallpaperConfig | null> {
  const db = await openWallpaperDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const req = tx.objectStore(IDB_STORE_NAME).get(IDB_KEY);
      req.onsuccess = () => {
        const val = req.result as Partial<CustomBannerWallpaperConfig> | undefined;
        db.close();
        resolve(val ? normalizeBannerConfig(val) : null);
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

async function deleteFromIndexedDb(): Promise<void> {
  const db = await openWallpaperDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      tx.objectStore(IDB_STORE_NAME).delete(IDB_KEY);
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

export function loadCustomBannerWallpaperSync(): CustomBannerWallpaperConfig {
  try {
    const raw = localStorage.getItem(CUSTOM_BANNER_BG_KEY);
    if (!raw) return { ...DEFAULT_CUSTOM_BANNER_WALLPAPER };
    const parsed = JSON.parse(raw) as Partial<CustomBannerWallpaperConfig>;
    const normalized = normalizeBannerConfig(parsed);
    if (normalized.imageUrl.startsWith(IDB_MARKER_PREFIX)) {
      // Actual bytes live in IndexedDB; return metadata until async hydrate completes
      return { ...normalized, imageUrl: '' };
    }
    return normalized;
  } catch {
    return { ...DEFAULT_CUSTOM_BANNER_WALLPAPER };
  }
}

export async function hydrateCustomBannerWallpaper(): Promise<CustomBannerWallpaperConfig> {
  const idbCfg = await loadFromIndexedDb();
  if (idbCfg && idbCfg.imageUrl) {
    return idbCfg;
  }
  return loadCustomBannerWallpaperSync();
}

export async function saveCustomBannerWallpaper(
  next: CustomBannerWallpaperConfig,
): Promise<CustomBannerWallpaperConfig> {
  const normalized = normalizeBannerConfig({
    ...next,
    updatedAtIso: new Date().toISOString(),
  });

  if (normalized.sourceType === 'default' || !normalized.imageUrl) {
    const resetVal = { ...DEFAULT_CUSTOM_BANNER_WALLPAPER, scope: normalized.scope };
    try {
      localStorage.setItem(CUSTOM_BANNER_BG_KEY, JSON.stringify(resetVal));
    } catch {
      // Ignore storage error
    }
    await deleteFromIndexedDb();
    dispatchWallpaperEvent(resetVal);
    return resetVal;
  }

  await saveToIndexedDb(normalized);

  try {
    localStorage.setItem(CUSTOM_BANNER_BG_KEY, JSON.stringify(normalized));
  } catch {
    // If image dataURL exceeds localStorage quota, store pointer marker in localStorage while image stays in IndexedDB
    try {
      localStorage.setItem(
        CUSTOM_BANNER_BG_KEY,
        JSON.stringify({ ...normalized, imageUrl: IDB_MARKER_PREFIX }),
      );
    } catch {
      // Ignore storage error
    }
  }

  dispatchWallpaperEvent(normalized);
  return normalized;
}

export async function resetCustomBannerWallpaper(): Promise<CustomBannerWallpaperConfig> {
  const resetVal = { ...DEFAULT_CUSTOM_BANNER_WALLPAPER };
  try {
    localStorage.setItem(CUSTOM_BANNER_BG_KEY, JSON.stringify(resetVal));
  } catch {
    // Ignore storage error
  }
  await deleteFromIndexedDb();
  dispatchWallpaperEvent(resetVal);
  return resetVal;
}

function dispatchWallpaperEvent(config: CustomBannerWallpaperConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('jarvis-wallpaper-changed', { detail: config }));
  } catch {
    // Ignore dispatch error
  }
}

/**
 * Reads an image file with FileReader and auto-compresses via HTML5 Canvas
 * to maintain crisp HUD backdrop quality while keeping memory/storage lean.
 */
export async function compressImageFileToDataUrl(
  file: File,
  maxDimension = 1600,
  quality = 0.82,
): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read selected image file.'));
    reader.readAsDataURL(file);
  });

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return rawDataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const longest = Math.max(img.width, img.height);
      const scale = longest > maxDimension ? maxDimension / longest : 1;
      const targetW = Math.max(1, Math.round(img.width * scale));
      const targetH = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);
      try {
        const compressed = canvas.toDataURL('image/jpeg', quality);
        resolve(compressed.length > 0 && compressed.length < rawDataUrl.length ? compressed : rawDataUrl);
      } catch {
        resolve(rawDataUrl);
      }
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}
