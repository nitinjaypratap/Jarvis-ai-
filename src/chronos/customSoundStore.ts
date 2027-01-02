/**
 * Custom wake-up sounds (user audio files + mic recordings) live in IndexedDB, not
 * localStorage: a 20 s mono recording is ~350 KB of WAV and localStorage's ~5 MB quota
 * is shared with tasks, alarms and history. Records elsewhere only ever store a
 * `idb://custom-sounds/<id>` pointer.
 *
 * In the browser these blobs ring while the app is open; for the phone they are handed
 * to `JarvisAlarmService` as a file Uri once the native write bridge lands (Phase 14B).
 */

const DB_NAME = 'jarvis-chronos-sound';
const STORE = 'custom-sounds';
const VERSION = 1;

export interface StoredCustomSound {
  id: string;
  name: string;
  source: 'audio-file' | 'recording' | 'video-file' | 'system-ringtone';
  mime: string;
  bytes: number;
  createdAtIso: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;
const urlCache = new Map<string, string>();
const memoryFallback = new Map<string, { meta: StoredCustomSound; blob: Blob }>();

export function customMediaRef(id: string): string {
  return `idb://${STORE}/${id}`;
}

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB unavailable'));
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) {
          req.result.createObjectStore(STORE, { keyPath: 'meta.id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    });
  }
  return dbPromise;
}

async function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const request = run(transaction.objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

export async function putCustomSound(meta: StoredCustomSound, blob: Blob): Promise<void> {
  try {
    await tx('readwrite', (store) => store.put({ meta, blob }) as IDBRequest);
  } catch {
    memoryFallback.set(meta.id, { meta, blob });
  }
  urlCache.delete(meta.id);
}

export async function listCustomSounds(): Promise<StoredCustomSound[]> {
  try {
    const rows = (await tx('readonly', (store) => store.getAll() as IDBRequest<Array<{ meta: StoredCustomSound }>>)) ?? [];
    const ids = new Set(rows.map((r) => r.meta.id));
    for (const [id, rec] of memoryFallback) if (!ids.has(id)) rows.push(rec);
    return rows.map((r) => r.meta).sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
  } catch {
    return Array.from(memoryFallback.values()).map((v) => v.meta);
  }
}

export async function getCustomSoundUrl(id: string): Promise<string | null> {
  const cached = urlCache.get(id);
  if (cached) return cached;
  try {
    const row = (await tx('readonly', (store) => store.get(id) as IDBRequest<{ blob: Blob } | undefined>)) ?? null;
    if (!row?.blob) return null;
    const url = URL.createObjectURL(row.blob);
    urlCache.set(id, url);
    return url;
  } catch {
    const rec = memoryFallback.get(id);
    if (!rec) return null;
    const url = URL.createObjectURL(rec.blob);
    urlCache.set(id, url);
    return url;
  }
}

export async function deleteCustomSound(id: string): Promise<void> {
  try {
    await tx('readwrite', (store) => store.delete(id) as IDBRequest);
  } catch {
    // already gone from the fallback map
  }
  memoryFallback.delete(id);
  const url = urlCache.get(id);
  if (url) {
    URL.revokeObjectURL(url);
    urlCache.delete(id);
  }
}

/** Hard limits keep the phone's storage sane; both are surfaced in the picker UI. */
export const CUSTOM_SOUND_LIMITS = { maxBytes: 8 * 1024 * 1024, maxCount: 40, maxRecordMs: 30_000 };

export type CustomSourceKind = StoredCustomSound['source'] | 'stream-link';

export function validateCustomSound(
  kind: CustomSourceKind,
  input: { name?: string; mime?: string; bytes?: number; url?: string; count?: number },
): { ok: boolean; reason?: string } {
  const name = (input.name ?? '').trim();
  if (!name) return { ok: false, reason: 'Give the sound a name.' };
  if (name.length > 48) return { ok: false, reason: 'Name must be 48 characters or fewer.' };
  if ((input.count ?? 0) >= CUSTOM_SOUND_LIMITS.maxCount) {
    return { ok: false, reason: `Keep at most ${CUSTOM_SOUND_LIMITS.maxCount} custom sounds.` };
  }
  if (kind === 'stream-link') {
    const url = (input.url ?? '').trim();
    if (!/^https:\/\//i.test(url)) return { ok: false, reason: 'Streaming links must start with https://' };
    let host = '';
    try {
      host = new URL(url).hostname;
    } catch {
      return { ok: false, reason: 'That is not a valid URL.' };
    }
    if (!/(youtube\.com|youtu\.be|spotify\.com)$/i.test(host)) {
      return { ok: false, reason: 'Only YouTube, YouTube Music or Spotify links are supported.' };
    }
    return { ok: true };
  }
  if (typeof input.bytes === 'number' && input.bytes > CUSTOM_SOUND_LIMITS.maxBytes) {
    return { ok: false, reason: `File is larger than ${Math.round(CUSTOM_SOUND_LIMITS.maxBytes / 1024 / 1024)} MB.` };
  }
  const mime = (input.mime ?? '').toLowerCase();
  if (kind === 'audio-file' && !/audio\/|audio-x|mpeg|mp4$/.test(mime) && !/\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(name)) {
    return { ok: false, reason: 'Choose an audio file (.mp3, .wav, .m4a, .ogg).' };
  }
  if (kind === 'video-file' && !mime.startsWith('video/') && !/\.(mp4|m4v|webm|mov)$/i.test(name)) {
    return { ok: false, reason: 'Choose a video file (.mp4, .m4v).' };
  }
  return { ok: true };
}
