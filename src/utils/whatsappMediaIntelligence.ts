/**
 * JARVIS — Phase 03.4
 * WhatsApp Media Intelligence & Smart Media Search Engine
 * ---------------------------------------------------------------------------
 * Strictly builds on top of existing JARVIS modules without duplication:
 *  - Reuses detectMediaMimeType & validateMediaShareUri (Phase 03.3)
 *  - Reuses runWhatsAppMediaSharePipeline (Phase 03.3)
 *  - Reuses discoverWhatsAppContacts & verifySelectedRecipient (Phase 03.2)
 *  - Reuses Privacy Shield (isChatExcluded) from jarvisV2Engine.ts
 *  - Metadata-only lightweight index (never copies original media bytes)
 *  - Never uploads private images to cloud AI without explicit user consent
 *  - Never claims face/person recognition, OCR, or visual understanding when unavailable
 *  - Finding media and sharing media are strictly separate operations
 */

import type { ContactMatch, JarvisContact } from '../types/jarvis';
import { isChatExcluded, type ExcludedChatsConfig } from './jarvisV2Engine';
import {
  discoverWhatsAppContacts,
  verifySelectedRecipient,
  type WaDiscoveredContact,
  type WaDiscoveryResult,
} from './whatsappDiscovery';
import {
  detectMediaMimeType,
  getMediaShareCapabilities,
  runWhatsAppMediaSharePipeline,
  validateMediaShareUri,
  type WaMediaPipelineResult,
  type WaMediaShareStatus,
  type WaSupportedPackage,
} from './whatsappMediaShare';
import type { WaMediaFolder, WaMediaItem, WaThreadRecord } from './whatsappMode';

export const MEDIA_INDEX_STORAGE_KEY = 'jarvis_media_intelligence_index_v1';
export const MEDIA_INDEX_MAX_ENTRIES = 200;
export const MEDIA_SEARCH_DEFAULT_TIMEOUT_MS = 4_000;
export const MEDIA_RECENT_WINDOW_MS = 24 * 60 * 60 * 1000;

export type MediaSmartCategory =
  | 'all'
  | 'photos'
  | 'videos'
  | 'screenshots'
  | 'documents'
  | 'camera'
  | 'ar'
  | 'recent';

export interface MediaFunctionSpec {
  readonly name: string;
  readonly description: string;
  readonly parameters: readonly string[];
  readonly riskTier: 'SAFE' | 'CONFIRM';
}

/**
 * Phase 03.4 Function Registry descriptors (aligned with Phase 03.2 / 03.3 naming).
 */
export const MEDIA_INTELLIGENCE_FUNCTIONS: readonly MediaFunctionSpec[] = [
  {
    name: 'media.search',
    description: 'Search indexed/accessible media using metadata and natural-language Hindi, Hinglish, or English queries.',
    parameters: ['query', 'category', 'kind', 'dateFilter', 'limit'],
    riskTier: 'SAFE',
  },
  {
    name: 'media.search_by_date',
    description: 'Filter accessible media by date window (today, yesterday, last week, or specific ISO date).',
    parameters: ['dateFilter', 'kind'],
    riskTier: 'SAFE',
  },
  {
    name: 'media.search_by_visual_content',
    description: 'Search media by indexed tags, descriptions, colors, or an explicitly supported on-device/consented vision adapter.',
    parameters: ['query', 'keywords', 'colors', 'cloudConsentGranted'],
    riskTier: 'SAFE',
  },
  {
    name: 'media.get_recent',
    description: 'Return the most recently added photos, videos, screenshots, or documents within the accessible index.',
    parameters: ['limit', 'kind', 'category'],
    riskTier: 'SAFE',
  },
  {
    name: 'media.get_metadata',
    description: 'Retrieve lightweight metadata, smart categories, MIME type, and URI status for a media item.',
    parameters: ['mediaId'],
    riskTier: 'SAFE',
  },
  {
    name: 'media.describe_image',
    description: 'Describe a selected image using an authorized vision provider or honest metadata-only fallback.',
    parameters: ['mediaId', 'question', 'cloudConsentGranted'],
    riskTier: 'SAFE',
  },
  {
    name: 'media.extract_text',
    description: 'Run OCR on a selected image only when an OCR provider is supported and available.',
    parameters: ['mediaId', 'cloudConsentGranted'],
    riskTier: 'SAFE',
  },
  {
    name: 'media.categorize',
    description: 'Classify accessible media into Photos, Videos, Screenshots, Documents, Camera, AR Captures, and Recent without moving files.',
    parameters: ['items'],
    riskTier: 'SAFE',
  },
  {
    name: 'media.refresh_index',
    description: 'Refresh the lightweight metadata-only media index, validate URI accessibility, and prune stale items.',
    parameters: ['items'],
    riskTier: 'SAFE',
  },
  {
    name: 'media.clear_index',
    description: 'Clear the generated local media metadata index and cached descriptions.',
    parameters: [],
    riskTier: 'SAFE',
  },
];

export interface MediaIntelligenceCapabilities {
  readonly metadataSearchSupported: true;
  readonly onDeviceVisionSupported: boolean;
  readonly cloudVisionRequiresConsent: true;
  readonly ocrSupported: boolean;
  readonly faceRecognitionSupported: false;
  readonly broadGalleryAccessSupported: boolean;
  readonly honestyNote: string;
}

export interface MediaIndexEntry {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly mimeType: string;
  readonly kind: 'photo' | 'video';
  readonly folder: Exclude<WaMediaFolder, 'All'>;
  readonly primaryCategory: Exclude<MediaSmartCategory, 'all' | 'recent'>;
  readonly categories: readonly MediaSmartCategory[];
  readonly isArCapture: boolean;
  readonly durationSec?: number;
  readonly createdAtMs: number;
  readonly timeLabel: string;
  readonly uriScheme: 'content' | 'data' | 'file' | 'capacitor' | 'blob' | 'preview';
  readonly uriAccessible: boolean;
  readonly uriIssue?: string;
  readonly indexedAtMs: number;
  readonly description?: string;
  readonly extractedText?: string;
  readonly tags: readonly string[];
  readonly colors: readonly string[];
  readonly relatedContactHint?: string;
}

export interface MediaIndexStore {
  readonly version: 1;
  readonly updatedAtMs: number;
  readonly entries: readonly MediaIndexEntry[];
}

export type MediaDateFilter =
  | { readonly kind: 'today' }
  | { readonly kind: 'yesterday' }
  | { readonly kind: 'this_week' }
  | { readonly kind: 'last_week' }
  | { readonly kind: 'exact_date'; readonly isoDate: string };

export type SmartMediaQueryIntent =
  | {
      readonly kind: 'SEARCH_MEDIA';
      readonly raw: string;
      readonly category: MediaSmartCategory;
      readonly mediaKind?: 'photo' | 'video';
      readonly dateFilter?: MediaDateFilter;
      readonly sortOrder: 'newest' | 'oldest';
      readonly limit?: number;
      readonly keywords: readonly string[];
      readonly colors: readonly string[];
      readonly contactHint?: string;
      readonly isVisualQuery: boolean;
      readonly isDocumentQuery: boolean;
    }
  | {
      readonly kind: 'DESCRIBE_IMAGE' | 'CHECK_DOCUMENT' | 'EXTRACT_TEXT';
      readonly raw: string;
      readonly question: string;
    }
  | {
      readonly kind: 'SEARCH_AND_PREPARE_SHARE';
      readonly raw: string;
      readonly recipientQuery: string;
      readonly caption?: string;
      readonly isGroupHint: boolean;
      readonly searchCriteria: Extract<SmartMediaQueryIntent, { kind: 'SEARCH_MEDIA' }>;
    }
  | {
      readonly kind: 'UNKNOWN';
      readonly raw: string;
    };

export type MediaSearchStatus =
  | 'matched'
  | 'ambiguous_matches'
  | 'empty'
  | 'permission_denied'
  | 'capability_unavailable'
  | 'cancelled'
  | 'timeout';

export interface MediaSearchOptions {
  readonly category?: MediaSmartCategory;
  readonly kind?: 'photo' | 'video';
  readonly dateFilter?: MediaDateFilter;
  readonly sortOrder?: 'newest' | 'oldest';
  readonly limit?: number;
  readonly keywords?: readonly string[];
  readonly colors?: readonly string[];
  readonly contactHint?: string;
  readonly isVisualQuery?: boolean;
  readonly isDocumentQuery?: boolean;
  readonly permissionDenied?: boolean;
  readonly excludedChats?: ExcludedChatsConfig;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly now?: () => number;
  readonly visionSearchAdapter?: (query: string, entries: readonly MediaIndexEntry[]) => readonly string[];
  readonly onDeviceVisionSupported?: boolean;
  readonly broadGalleryAccessSupported?: boolean;
}

export interface MediaSearchResult {
  readonly ok: boolean;
  readonly status: MediaSearchStatus;
  readonly query: string;
  readonly items: readonly WaMediaItem[];
  readonly entries: readonly MediaIndexEntry[];
  readonly skippedRevokedCount: number;
  readonly privacyFilteredCount: number;
  readonly message: string;
  readonly visualCapabilityNote?: string;
  readonly faceIdDisclaimer?: string;
  readonly capabilities: MediaIntelligenceCapabilities;
}

export interface MediaVisionProvider {
  readonly name: string;
  readonly isCloud: boolean;
  describe: (entry: MediaIndexEntry, question: string) => Promise<{ description: string; tags?: string[]; colors?: string[] }>;
}

export interface MediaOcrProvider {
  readonly name: string;
  readonly isCloud: boolean;
  extractText: (entry: MediaIndexEntry) => Promise<string>;
}

export interface MediaIntelligenceResponse {
  readonly ok: boolean;
  readonly status: 'ready' | 'metadata_only' | 'consent_required' | 'capability_unavailable' | 'revoked_uri' | 'error';
  readonly source: 'vision_provider' | 'ocr_provider' | 'metadata_only' | 'none';
  readonly answer: string;
  readonly isDocument?: boolean;
  readonly extractedText?: string;
  readonly providerName?: string;
}

export interface MediaSharePrepareInput {
  readonly rawCommand: string;
  readonly items: readonly WaMediaItem[];
  readonly contacts: readonly JarvisContact[];
  readonly threads: readonly WaThreadRecord[];
  readonly selectedMediaId?: string;
  readonly selectedCandidateId?: string;
  readonly targetPackage?: WaSupportedPackage;
  readonly userConfirmed?: boolean;
  readonly permissionDenied?: boolean;
  readonly signal?: AbortSignal;
}

export interface MediaSharePrepareResult {
  readonly ok: boolean;
  readonly status: WaMediaShareStatus | 'ambiguous_media' | 'empty';
  readonly message: string;
  readonly mediaCandidates: readonly WaMediaItem[];
  readonly selectedMedia?: WaMediaItem;
  readonly discovery?: WaDiscoveryResult;
  readonly verifiedRecipient?: WaDiscoveredContact;
  readonly caption?: string;
  readonly requiresUserConfirmation: boolean;
  readonly shareResult?: WaMediaPipelineResult;
  readonly hdConfirmedByWhatsApp: false;
  readonly viewOnceConfirmedByWhatsApp: false;
  readonly deliveredConfirmed: false;
}

// ---------------------------------------------------------------------------
// 1. Capabilities & Honest Semantics
// ---------------------------------------------------------------------------

export function getMediaIntelligenceCapabilities(options?: {
  onDeviceVisionSupported?: boolean;
  ocrSupported?: boolean;
  broadGalleryAccessSupported?: boolean;
}): MediaIntelligenceCapabilities {
  const onDeviceVisionSupported = Boolean(options?.onDeviceVisionSupported);
  const ocrSupported = Boolean(options?.ocrSupported);
  const broadGalleryAccessSupported = Boolean(options?.broadGalleryAccessSupported);

  return {
    metadataSearchSupported: true,
    onDeviceVisionSupported,
    cloudVisionRequiresConsent: true,
    ocrSupported,
    faceRecognitionSupported: false,
    broadGalleryAccessSupported,
    honestyNote:
      'Searches accessible metadata and user-selected media locally. Face/person identification is disabled, and private images are never uploaded to cloud AI without explicit consent.',
  };
}

// ---------------------------------------------------------------------------
// 2. Categorization Helpers (Never Moves or Modifies Original Media)
// ---------------------------------------------------------------------------

const DOCUMENT_HINT_RE =
  /\b(doc|document|pdf|invoice|receipt|bill|ticket|note|notes|scan|form|resume|cv|contract|certificate|id\s*card|aadhaar|pan|passport|marksheet|report)\b/i;

const SCREENSHOT_HINT_RE = /\b(screenshot|screen\s*shot|screen\s*cap|snap|route\s*map\s*shot|shot)\b/i;

const COLOR_WORDS = [
  'red',
  'blue',
  'green',
  'yellow',
  'black',
  'white',
  'orange',
  'pink',
  'purple',
  'cyan',
  'gold',
  'silver',
  'laal',
  'neela',
  'hara',
  'peela',
  'kala',
  'safed',
] as const;

const HINDI_COLOR_MAP: Record<string, string> = {
  laal: 'red',
  neela: 'blue',
  hara: 'green',
  peela: 'yellow',
  kala: 'black',
  safed: 'white',
};

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'my', 'me', 'meri', 'mera',
  'mere', 'show', 'find', 'search', 'open', 'get', 'dikhao', 'kholo', 'dhundo', 'khojo',
  'karo', 'ki', 'ka', 'ke', 'wali', 'wala', 'wale', 'ye', 'yeh', 'is', 'this', 'that',
  'photo', 'photos', 'pic', 'pics', 'image', 'images', 'video', 'videos', 'clip', 'clips',
  'screenshot', 'screenshots', 'document', 'documents', 'doc', 'docs', 'media', 'file',
  'gallery', 'mein', 'se', 'jo', 'maine', 'save', 'kiya', 'tha', 'thi', 'the', 'last',
  'latest', 'recent', 'aakhri', 'oldest', 'purani', 'today', 'aaj', 'yesterday', 'kal',
  'week', 'hafte', 'pichle', 'saath', 'bhejo', 'send', 'share', 'prepare', 'karni', 'hai',
  'ko', 'liye', 'kya', 'use', 'aur', 'and', 'or', 'please',
]);

export function categorizeMediaItem(
  item: Pick<WaMediaItem, 'title' | 'url' | 'folder' | 'kind' | 'isArCapture' | 'createdAtMs'>,
  extra?: { mimeType?: string; tags?: readonly string[]; description?: string; nowMs?: number },
): {
  primaryCategory: Exclude<MediaSmartCategory, 'all' | 'recent'>;
  categories: MediaSmartCategory[];
  isDocument: boolean;
} {
  const mime = extra?.mimeType ?? detectMediaMimeType(item.url, item.kind);
  const textBlob = [item.title, item.folder, extra?.description || '', ...(extra?.tags || [])].join(' ');
  const isDoc =
    mime === 'application/pdf' ||
    mime.startsWith('text/') ||
    DOCUMENT_HINT_RE.test(textBlob);
  const isScreenshot = item.folder === 'Screenshots' || SCREENSHOT_HINT_RE.test(item.title);
  const isAr = Boolean(item.isArCapture) || item.folder === 'AR Captures';
  const isVideo = item.kind === 'video' || mime.startsWith('video/');
  const nowMs = extra?.nowMs ?? Date.now();
  const isRecent = nowMs - item.createdAtMs <= MEDIA_RECENT_WINDOW_MS && item.createdAtMs <= nowMs + 60_000;

  const categories = new Set<MediaSmartCategory>(['all']);
  if (isVideo) {
    categories.add('videos');
  } else {
    categories.add('photos');
  }
  if (isScreenshot) categories.add('screenshots');
  if (isDoc) categories.add('documents');
  if (isAr) categories.add('ar');
  if (item.folder === 'Camera') categories.add('camera');
  if (isRecent) categories.add('recent');

  let primaryCategory: Exclude<MediaSmartCategory, 'all' | 'recent'> = isVideo ? 'videos' : 'photos';
  if (isDoc) primaryCategory = 'documents';
  else if (isScreenshot) primaryCategory = 'screenshots';
  else if (isAr) primaryCategory = 'ar';
  else if (item.folder === 'Camera' && !isVideo) primaryCategory = 'camera';

  return {
    primaryCategory,
    categories: Array.from(categories),
    isDocument: isDoc,
  };
}

// ---------------------------------------------------------------------------
// 3. Lightweight Privacy-Aware Media Index
// ---------------------------------------------------------------------------

function sanitizeTags(raw?: readonly string[]): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const t of raw) {
    const clean = (t || '').trim().toLowerCase().slice(0, 40);
    if (clean) out.add(clean);
    if (out.size >= 24) break;
  }
  return Array.from(out);
}

function sanitizeColors(raw?: readonly string[]): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const c of raw) {
    const lower = (c || '').trim().toLowerCase();
    const mapped = HINDI_COLOR_MAP[lower] || lower;
    if (mapped) out.add(mapped);
  }
  return Array.from(out);
}

export function createEmptyMediaIndex(nowMs = Date.now()): MediaIndexStore {
  return { version: 1, updatedAtMs: nowMs, entries: [] };
}

export function loadMediaIndex(): MediaIndexStore {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createEmptyMediaIndex();
  }
  try {
    const raw = window.localStorage.getItem(MEDIA_INDEX_STORAGE_KEY);
    if (!raw) return createEmptyMediaIndex();
    const parsed = JSON.parse(raw) as Partial<MediaIndexStore>;
    if (parsed?.version !== 1 || !Array.isArray(parsed.entries)) {
      return createEmptyMediaIndex();
    }
    return {
      version: 1,
      updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : Date.now(),
      entries: parsed.entries.slice(0, MEDIA_INDEX_MAX_ENTRIES),
    };
  } catch {
    return createEmptyMediaIndex();
  }
}

export function saveMediaIndex(store: MediaIndexStore): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const safeStore: MediaIndexStore = {
      version: 1,
      updatedAtMs: store.updatedAtMs,
      entries: store.entries.slice(0, MEDIA_INDEX_MAX_ENTRIES),
    };
    window.localStorage.setItem(MEDIA_INDEX_STORAGE_KEY, JSON.stringify(safeStore));
  } catch {
    // Ignore storage quota errors safely; index is disposable metadata cache.
  }
}

export function clearMediaIndex(): MediaIndexStore {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(MEDIA_INDEX_STORAGE_KEY);
    } catch {
      // Ignore removal errors
    }
  }
  return createEmptyMediaIndex();
}

export function refreshMediaIndex(
  items: readonly WaMediaItem[],
  options?: {
    previousIndex?: MediaIndexStore;
    excludedChats?: ExcludedChatsConfig;
    uriAccessibilityProbe?: (item: WaMediaItem) => boolean;
    nowMs?: number;
  },
): {
  store: MediaIndexStore;
  addedCount: number;
  removedCount: number;
  revokedCount: number;
} {
  const nowMs = options?.nowMs ?? Date.now();
  const prevById = new Map<string, MediaIndexEntry>();
  for (const entry of options?.previousIndex?.entries || []) {
    prevById.set(entry.id, entry);
  }

  const seenIds = new Set<string>();
  const entries: MediaIndexEntry[] = [];
  let addedCount = 0;
  let revokedCount = 0;

  for (const item of items.slice(0, MEDIA_INDEX_MAX_ENTRIES)) {
    if (!item?.id || seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    const existing = prevById.get(item.id);
    if (!existing) addedCount += 1;

    const uriCheck = validateMediaShareUri(item.url);
    const probeOk = options?.uriAccessibilityProbe ? options.uriAccessibilityProbe(item) : true;
    const uriAccessible = uriCheck.valid && probeOk;
    if (!uriAccessible) revokedCount += 1;

    const mimeType = detectMediaMimeType(item.url, item.kind);
    const derivedTags = existing?.tags ? [...existing.tags] : [];
    const titleWords = item.title
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
    const mergedTags = sanitizeTags([...derivedTags, ...titleWords, item.folder.toLowerCase()]);

    const cat = categorizeMediaItem(item, {
      mimeType,
      tags: mergedTags,
      description: existing?.description,
      nowMs,
    });

    let relatedContactHint = existing?.relatedContactHint;
    if (
      relatedContactHint &&
      options?.excludedChats &&
      isChatExcluded({ sender: relatedContactHint }, options.excludedChats)
    ) {
      relatedContactHint = undefined;
    }

    entries.push({
      id: item.id,
      title: item.title,
      url: item.url,
      mimeType,
      kind: item.kind,
      folder: item.folder,
      primaryCategory: cat.primaryCategory,
      categories: cat.categories,
      isArCapture: Boolean(item.isArCapture),
      durationSec: item.durationSec,
      createdAtMs: item.createdAtMs,
      timeLabel: item.timeLabel,
      uriScheme: uriCheck.scheme,
      uriAccessible,
      uriIssue: !uriCheck.valid
        ? uriCheck.reason || 'Invalid media URI.'
        : !probeOk
          ? 'Media URI permission revoked or expired.'
          : undefined,
      indexedAtMs: nowMs,
      description: existing?.description,
      extractedText: existing?.extractedText,
      tags: mergedTags,
      colors: sanitizeColors(existing?.colors),
      relatedContactHint,
    });
  }

  let removedCount = 0;
  for (const oldId of prevById.keys()) {
    if (!seenIds.has(oldId)) removedCount += 1;
  }

  return {
    store: { version: 1, updatedAtMs: nowMs, entries },
    addedCount,
    removedCount,
    revokedCount,
  };
}

export function attachMetadataToIndexEntry(
  store: MediaIndexStore,
  mediaId: string,
  patch: {
    description?: string;
    extractedText?: string;
    tags?: readonly string[];
    colors?: readonly string[];
    relatedContactHint?: string;
  },
  nowMs = Date.now(),
): MediaIndexStore {
  const entries = store.entries.map((entry) => {
    if (entry.id !== mediaId) return entry;
    const nextTags = sanitizeTags([...entry.tags, ...(patch.tags || [])]);
    const nextColors = sanitizeColors([...entry.colors, ...(patch.colors || [])]);
    const nextDesc = patch.description !== undefined ? patch.description.trim() : entry.description;
    const cat = categorizeMediaItem(
      {
        title: entry.title,
        url: entry.url,
        folder: entry.folder,
        kind: entry.kind,
        isArCapture: entry.isArCapture,
        createdAtMs: entry.createdAtMs,
      },
      { mimeType: entry.mimeType, tags: nextTags, description: nextDesc, nowMs },
    );
    return {
      ...entry,
      description: nextDesc,
      extractedText:
        patch.extractedText !== undefined ? patch.extractedText.trim() : entry.extractedText,
      tags: nextTags,
      colors: nextColors,
      relatedContactHint:
        patch.relatedContactHint !== undefined
          ? patch.relatedContactHint.trim() || undefined
          : entry.relatedContactHint,
      primaryCategory: cat.primaryCategory,
      categories: cat.categories,
      indexedAtMs: nowMs,
    };
  });
  return { version: 1, updatedAtMs: nowMs, entries };
}

// ---------------------------------------------------------------------------
// 4. Natural-Language Smart Media Query Parser (Hindi / Hinglish / English)
// ---------------------------------------------------------------------------

function extractDateFilter(lower: string): MediaDateFilter | undefined {
  const iso = lower.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso?.[1]) return { kind: 'exact_date', isoDate: iso[1] };
  if (/\b(today|aaj|aaj\s+ki|aaj\s+ka|aaj\s+ke)\b/i.test(lower)) return { kind: 'today' };
  if (/\b(yesterday|kal|kal\s+ki|kal\s+ka|kal\s+wali|kal\s+wala)\b/i.test(lower)) {
    return { kind: 'yesterday' };
  }
  if (/\b(last\s+week|pichle\s+hafte|pichhle\s+hafte)\b/i.test(lower)) {
    return { kind: 'last_week' };
  }
  if (/\b(this\s+week|is\s+hafte|iss\s+hafte)\b/i.test(lower)) {
    return { kind: 'this_week' };
  }
  return undefined;
}

function extractSearchCriteria(
  clean: string,
): Extract<SmartMediaQueryIntent, { kind: 'SEARCH_MEDIA' }> {
  const lower = clean.toLowerCase();
  const dateFilter = extractDateFilter(lower);
  const sortOrder: 'newest' | 'oldest' = /\b(oldest|purani|purana|first|sabse\s+purani)\b/i.test(lower)
    ? 'oldest'
    : 'newest';
  const wantsSingleLatest = /\b(last|latest|aakhri|sabse\s+nayi|sabse\s+naya)\b/i.test(lower);

  let category: MediaSmartCategory = 'all';
  let mediaKind: 'photo' | 'video' | undefined;
  let isDocumentQuery = false;

  if (/\b(screenshot|screenshots|screen\s*shot)\b/i.test(lower)) {
    category = 'screenshots';
    mediaKind = 'photo';
  } else if (DOCUMENT_HINT_RE.test(lower)) {
    category = 'documents';
    isDocumentQuery = true;
  } else if (/\b(ar\s+capture|ar\s+photo|ar\s+hud|ar\s+shot)\b/i.test(lower)) {
    category = 'ar';
    mediaKind = 'photo';
  } else if (/\b(video|videos|clip|clips)\b/i.test(lower)) {
    category = 'videos';
    mediaKind = 'video';
  } else if (/\b(photo|photos|pic|pics|image|images)\b/i.test(lower)) {
    category = 'photos';
    mediaKind = 'photo';
  } else if (/\b(camera)\b/i.test(lower)) {
    category = 'camera';
  }

  // Contact hint extraction: "Rohit ke saath wali photo"
  let contactHint: string | undefined;
  const contactHi = clean.match(
    /(?:kal|aaj|last|latest)?\s*([a-zA-Z\u0900-\u097F][a-zA-Z0-9\u0900-\u097F\s]{1,24}?)\s+ke\s+saath\s+(?:wali|wala|wale)?/i,
  );
  if (contactHi?.[1]) {
    const candidate = contactHi[1].replace(/^(?:kal|aaj|last|latest|meri|mera|the|find|show|search)\s+/i, '').trim();
    if (candidate && !STOP_WORDS.has(candidate.toLowerCase())) {
      contactHint = candidate;
    }
  }

  const colors: string[] = [];
  for (const c of COLOR_WORDS) {
    if (new RegExp(`\\b${c}\\b`, 'i').test(lower)) {
      const normalized = HINDI_COLOR_MAP[c] || c;
      if (!colors.includes(normalized)) colors.push(normalized);
    }
  }

  const rawTokens = lower
    .replace(/\b20\d{2}-\d{2}-\d{2}\b/g, ' ')
    .replace(/[^a-z0-9\u0900-\u097F\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  const contactWords = new Set(
    (contactHint || '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean),
  );
  const colorSet = new Set(colors);
  const keywords = rawTokens.filter(
    (t) =>
      !contactWords.has(t) &&
      !colorSet.has(HINDI_COLOR_MAP[t] || t) &&
      !DOCUMENT_HINT_RE.test(t),
  );

  const isVisualQuery = colors.length > 0 || keywords.length > 0 || Boolean(contactHint);

  return {
    kind: 'SEARCH_MEDIA',
    raw: clean,
    category,
    mediaKind,
    dateFilter,
    sortOrder,
    limit: wantsSingleLatest ? 1 : undefined,
    keywords,
    colors,
    contactHint,
    isVisualQuery,
    isDocumentQuery,
  };
}

export function parseSmartMediaQuery(rawInput: string): SmartMediaQueryIntent {
  const raw = (rawInput || '').trim();
  if (!raw) return { kind: 'UNKNOWN', raw };
  const clean = raw.replace(/[.!?]+$/g, '').trim();
  const lower = clean.toLowerCase();

  // 1. Ask JARVIS / Media Intelligence questions
  if (
    /\b(kya\s+ye\s+document\s+hai|is\s+this\s+a\s+document|is\s+it\s+a\s+document|document\s+check)\b/i.test(lower)
  ) {
    return { kind: 'CHECK_DOCUMENT', raw, question: clean };
  }
  if (
    /\b(likha\s+kya\s+hai|kya\s+likha\s+hai|extract\s+text|read\s+text|ocr|text\s+nikalo|text\s+padho)\b/i.test(lower)
  ) {
    return { kind: 'EXTRACT_TEXT', raw, question: clean };
  }
  if (
    /\b(is\s+photo\s+mein\s+kya\s+hai|ismein\s+kya\s+hai|what'?s?\s+in\s+this(\s+photo|\s+image)?|describe\s+this(\s+photo|\s+image)?|description\s+do)\b/i.test(lower)
  ) {
    return { kind: 'DESCRIBE_IMAGE', raw, question: clean };
  }

  // 2. Combined Search + Prepare WhatsApp Share (never bypasses preview confirmation!)
  const prepareMatch = clean.match(
    /^(.+?\b(?:photo|pic|image|video|clip|screenshot|document|doc|pdf|receipt|bill|file)s?)\s+([a-zA-Z\u0900-\u097F][a-zA-Z0-9\u0900-\u097F\s]{1,28}?)\s+ko\s+(?:bhejne\s+ke\s+liye\s+prepare\s+karo|share\s+karni\s+hai|send\s+karni\s+hai|bhejo|bhej\s+do|send\s+karo|share\s+karo)(?:\s+(?:with\s+caption|caption)\s*[:=-]?\s*(.+))?$/i,
  );
  if (prepareMatch?.[1] && prepareMatch?.[2]) {
    const mediaPart = prepareMatch[1].trim();
    const recipientQuery = prepareMatch[2].trim();
    if (mediaPart && recipientQuery) {
      return {
        kind: 'SEARCH_AND_PREPARE_SHARE',
        raw,
        recipientQuery,
        caption: prepareMatch[3]?.trim() || undefined,
        isGroupHint: /\bgroup\b/i.test(recipientQuery),
        searchCriteria: extractSearchCriteria(mediaPart),
      };
    }
  }

  // 3. Standalone search / filter / find queries
  const looksLikeMediaQuery =
    /\b(photo|photos|pic|pics|image|images|video|videos|clip|clips|screenshot|screenshots|document|documents|doc|pdf|receipt|bill|ar\s+capture)\b/i.test(
      lower,
    );
  const looksLikeSearchVerb =
    /\b(dhundo|khojo|dikhao|find|search|show|kholo|last|latest|recent|oldest|aaj|kal|last\s+week|pichle\s+hafte)\b/i.test(
      lower,
    );

  if (looksLikeMediaQuery && looksLikeSearchVerb) {
    return extractSearchCriteria(clean);
  }

  return { kind: 'UNKNOWN', raw };
}

// ---------------------------------------------------------------------------
// 5. Date Matching & Smart Media Search Engine
// ---------------------------------------------------------------------------

function startOfDayMs(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function matchesDateFilter(createdAtMs: number, filter: MediaDateFilter, nowMs: number): boolean {
  const todayStart = startOfDayMs(nowMs);
  const tomorrowStart = todayStart + 86_400_000;
  const yesterdayStart = todayStart - 86_400_000;

  switch (filter.kind) {
    case 'today':
      return createdAtMs >= todayStart && createdAtMs < tomorrowStart;
    case 'yesterday':
      return createdAtMs >= yesterdayStart && createdAtMs < todayStart;
    case 'this_week':
      return createdAtMs >= todayStart - 6 * 86_400_000 && createdAtMs < tomorrowStart;
    case 'last_week':
      return (
        createdAtMs >= todayStart - 13 * 86_400_000 &&
        createdAtMs < todayStart - 6 * 86_400_000
      );
    case 'exact_date': {
      const target = new Date(`${filter.isoDate}T00:00:00`);
      if (Number.isNaN(target.getTime())) return false;
      const start = target.getTime();
      return createdAtMs >= start && createdAtMs < start + 86_400_000;
    }
  }
}

export async function searchSmartMedia(
  query: string,
  items: readonly WaMediaItem[],
  indexStore: MediaIndexStore,
  options: MediaSearchOptions = {},
): Promise<MediaSearchResult> {
  const now = options.now ?? (() => Date.now());
  const startedAt = now();
  const timeoutMs = Math.max(250, options.timeoutMs ?? MEDIA_SEARCH_DEFAULT_TIMEOUT_MS);
  const capabilities = getMediaIntelligenceCapabilities({
    onDeviceVisionSupported: options.onDeviceVisionSupported,
    broadGalleryAccessSupported: options.broadGalleryAccessSupported,
  });

  const makeResult = (
    ok: boolean,
    status: MediaSearchStatus,
    message: string,
    extra: Partial<MediaSearchResult> = {},
  ): MediaSearchResult => ({
    ok,
    status,
    query,
    items: extra.items ?? [],
    entries: extra.entries ?? [],
    skippedRevokedCount: extra.skippedRevokedCount ?? 0,
    privacyFilteredCount: extra.privacyFilteredCount ?? 0,
    message,
    visualCapabilityNote: extra.visualCapabilityNote,
    faceIdDisclaimer: extra.faceIdDisclaimer,
    capabilities,
  });

  if (options.signal?.aborted) {
    return makeResult(false, 'cancelled', 'Media search cancelled.');
  }
  if (options.permissionDenied) {
    return makeResult(
      false,
      'permission_denied',
      'Media access permission denied — allow Photo Picker or gallery access to search your media.',
    );
  }

  const parsed = parseSmartMediaQuery(query);
  const criteria =
    parsed.kind === 'SEARCH_MEDIA'
      ? parsed
      : parsed.kind === 'SEARCH_AND_PREPARE_SHARE'
        ? parsed.searchCriteria
        : extractSearchCriteria(query);

  const category = options.category ?? criteria.category;
  const kindFilter = options.kind ?? criteria.mediaKind;
  const dateFilter = options.dateFilter ?? criteria.dateFilter;
  const sortOrder = options.sortOrder ?? criteria.sortOrder;
  const limit = options.limit ?? criteria.limit;
  const keywords = options.keywords ?? criteria.keywords;
  const colors = options.colors ?? criteria.colors;
  const contactHint = options.contactHint ?? criteria.contactHint;
  const isVisualQuery = options.isVisualQuery ?? (colors.length > 0 || keywords.length > 0 || Boolean(contactHint));

  // Ensure index stays synchronized with provided items without mutating originals
  const itemMap = new Map<string, WaMediaItem>();
  for (const it of items) itemMap.set(it.id, it);

  const entryMap = new Map<string, MediaIndexEntry>();
  for (const e of indexStore.entries) {
    if (itemMap.has(e.id)) entryMap.set(e.id, e);
  }
  if (entryMap.size === 0 && items.length > 0) {
    const fresh = refreshMediaIndex(items, {
      excludedChats: options.excludedChats,
      nowMs: startedAt,
    });
    for (const e of fresh.store.entries) entryMap.set(e.id, e);
  }

  let skippedRevokedCount = 0;
  let privacyFilteredCount = 0;
  const accessible: MediaIndexEntry[] = [];

  for (const entry of entryMap.values()) {
    if (options.signal?.aborted) {
      return makeResult(false, 'cancelled', 'Media search cancelled.');
    }
    if (now() - startedAt > timeoutMs) {
      return makeResult(false, 'timeout', 'Media search timed out — try a narrower filter.');
    }
    if (!entry.uriAccessible) {
      skippedRevokedCount += 1;
      continue;
    }
    if (
      options.excludedChats &&
      entry.relatedContactHint &&
      isChatExcluded({ sender: entry.relatedContactHint }, options.excludedChats)
    ) {
      privacyFilteredCount += 1;
      continue;
    }
    accessible.push(entry);
  }

  // Stage 1: Metadata filters (category, kind, date)
  let candidates = accessible.filter((e) => {
    if (category !== 'all' && !e.categories.includes(category)) return false;
    if (kindFilter && e.kind !== kindFilter) return false;
    if (dateFilter && !matchesDateFilter(e.createdAtMs, dateFilter, startedAt)) return false;
    return true;
  });

  // Optional external on-device / consented vision adapter match IDs
  const visionMatchedIds = new Set<string>();
  if (options.visionSearchAdapter && isVisualQuery && candidates.length > 0) {
    try {
      for (const id of options.visionSearchAdapter(query, candidates)) {
        visionMatchedIds.add(id);
      }
    } catch {
      // Ignore adapter errors safely and fall back to metadata search
    }
  }

  // Stage 2: Keyword / color / contactHint matching against safe metadata & indexed descriptions
  let visualCapabilityNote: string | undefined;
  let faceIdDisclaimer: string | undefined;

  if (contactHint) {
    faceIdDisclaimer =
      'Face/person recognition is not enabled — matching only saved titles, tags, or metadata hints.';
  }

  if (keywords.length > 0 || colors.length > 0 || contactHint) {
    candidates = candidates.filter((e) => {
      if (visionMatchedIds.has(e.id)) return true;
      const haystack = [
        e.title,
        e.folder,
        e.description || '',
        e.extractedText || '',
        e.relatedContactHint || '',
        ...e.tags,
        ...e.colors,
      ]
        .join(' ')
        .toLowerCase();

      const kwOk =
        keywords.length === 0 || keywords.some((kw) => haystack.includes(kw.toLowerCase()));
      const colorOk =
        colors.length === 0 ||
        colors.some((c) => e.colors.includes(c) || haystack.includes(c.toLowerCase()));
      const contactOk =
        !contactHint || haystack.includes(contactHint.toLowerCase());

      return kwOk && colorOk && contactOk;
    });

    if (candidates.length === 0 && !capabilities.onDeviceVisionSupported && !options.visionSearchAdapter) {
      visualCapabilityNote =
        'On-device visual content recognition is not available in this browser/device — searched titles, folders, and indexed metadata only.';
      return makeResult(
        false,
        'capability_unavailable',
        visualCapabilityNote,
        {
          skippedRevokedCount,
          privacyFilteredCount,
          visualCapabilityNote,
          faceIdDisclaimer,
        },
      );
    }
  }

  candidates.sort((a, b) =>
    sortOrder === 'oldest' ? a.createdAtMs - b.createdAtMs : b.createdAtMs - a.createdAtMs,
  );

  const limited = typeof limit === 'number' && limit > 0 ? candidates.slice(0, limit) : candidates;
  const matchedItems = limited
    .map((e) => itemMap.get(e.id))
    .filter((i): i is WaMediaItem => Boolean(i));

  if (matchedItems.length === 0) {
    const msg =
      skippedRevokedCount > 0
        ? `No accessible media matched (${skippedRevokedCount} item(s) had revoked or expired URIs).`
        : `No media found matching "${query.trim() || category}".`;
    return makeResult(false, 'empty', msg, {
      skippedRevokedCount,
      privacyFilteredCount,
      faceIdDisclaimer,
    });
  }

  const status: MediaSearchStatus = matchedItems.length > 1 ? 'ambiguous_matches' : 'matched';
  const summaryParts = [`Found ${matchedItems.length} media item(s)`];
  if (skippedRevokedCount > 0) summaryParts.push(`${skippedRevokedCount} revoked skipped`);
  if (faceIdDisclaimer) summaryParts.push('(metadata match only, no face ID)');

  return makeResult(true, status, `${summaryParts.join(' · ')}.`, {
    items: matchedItems,
    entries: limited,
    skippedRevokedCount,
    privacyFilteredCount,
    visualCapabilityNote,
    faceIdDisclaimer,
  });
}

// ---------------------------------------------------------------------------
// 6. Media Intelligence: Describe Image, Document Check & OCR
// ---------------------------------------------------------------------------

export async function describeMediaItem(
  entry: MediaIndexEntry,
  question: string,
  options?: {
    visionProvider?: MediaVisionProvider;
    cloudConsentGranted?: boolean;
  },
): Promise<MediaIntelligenceResponse> {
  if (!entry.uriAccessible) {
    return {
      ok: false,
      status: 'revoked_uri',
      source: 'none',
      answer: entry.uriIssue || 'This media URI is revoked or expired — please re-select the file.',
    };
  }

  const provider = options?.visionProvider;
  if (provider) {
    if (provider.isCloud && !options?.cloudConsentGranted) {
      return {
        ok: false,
        status: 'consent_required',
        source: 'none',
        providerName: provider.name,
        answer:
          'Cloud AI vision requires your explicit permission before uploading any image. Local metadata summary is available instead.',
      };
    }
    try {
      const res = await provider.describe(entry, question);
      return {
        ok: true,
        status: 'ready',
        source: 'vision_provider',
        providerName: provider.name,
        isDocument: entry.categories.includes('documents'),
        answer: res.description,
      };
    } catch {
      return {
        ok: false,
        status: 'error',
        source: 'none',
        providerName: provider.name,
        answer: 'Unable to analyze this image right now — please try again.',
      };
    }
  }

  // Honest metadata-only fallback (never pretends to have inspected raw pixels)
  const isDoc = entry.categories.includes('documents');
  const label = entry.kind === 'video' ? 'video' : 'photo';
  const extras: string[] = [];
  if (entry.isArCapture) extras.push('AR capture');
  if (entry.primaryCategory === 'screenshots') extras.push('screenshot');
  if (isDoc) extras.push('possible document (by filename/MIME)');
  if (entry.durationSec) extras.push(`${entry.durationSec}s`);

  const detail = entry.description
    ? `Indexed description: ${entry.description}.`
    : `Metadata only: "${entry.title}" (${label}, ${entry.folder}, ${entry.timeLabel}${extras.length ? `, ${extras.join(', ')}` : ''}). On-device AI pixel vision is not available here, so I cannot confirm unseen objects or faces.`;

  return {
    ok: true,
    status: 'metadata_only',
    source: 'metadata_only',
    isDocument: isDoc,
    answer: detail,
  };
}

export async function extractTextFromMediaItem(
  entry: MediaIndexEntry,
  options?: {
    ocrProvider?: MediaOcrProvider;
    cloudConsentGranted?: boolean;
  },
): Promise<MediaIntelligenceResponse> {
  if (!entry.uriAccessible) {
    return {
      ok: false,
      status: 'revoked_uri',
      source: 'none',
      answer: entry.uriIssue || 'This media URI is revoked or expired — please re-select the file.',
    };
  }

  if (entry.extractedText) {
    return {
      ok: true,
      status: 'ready',
      source: 'metadata_only',
      extractedText: entry.extractedText,
      answer: entry.extractedText,
    };
  }

  const provider = options?.ocrProvider;
  if (!provider) {
    return {
      ok: false,
      status: 'capability_unavailable',
      source: 'none',
      answer:
        'OCR text extraction is not available on this device/browser yet. Connect an authorized on-device OCR plugin in the Android APK to read text from images.',
    };
  }

  if (provider.isCloud && !options?.cloudConsentGranted) {
    return {
      ok: false,
      status: 'consent_required',
      source: 'none',
      providerName: provider.name,
      answer: 'Cloud OCR requires explicit consent before sending private image contents.',
    };
  }

  try {
    const text = (await provider.extractText(entry)).trim();
    return {
      ok: true,
      status: 'ready',
      source: 'ocr_provider',
      providerName: provider.name,
      extractedText: text,
      answer: text || 'No readable text detected in this image.',
    };
  } catch {
    return {
      ok: false,
      status: 'error',
      source: 'none',
      providerName: provider.name,
      answer: 'OCR extraction failed — please retry.',
    };
  }
}

// ---------------------------------------------------------------------------
// 7. WhatsApp Integration Pipeline (Strictly Routes Through Phase 03.2 + 03.3)
// ---------------------------------------------------------------------------

export async function prepareMediaSearchForWhatsAppShare(
  input: MediaSharePrepareInput,
  indexStore: MediaIndexStore,
  deps?: {
    hasContactsPermission?: () => boolean;
    searchDeviceContacts?: (query: string) => ContactMatch[];
    excludedChats?: ExcludedChatsConfig;
    isNativeAvailable?: () => boolean;
    executeNative?: (payloadJson: string) => string | null;
    isWhatsAppInstalled?: () => boolean;
    installedPackages?: readonly WaSupportedPackage[];
    idempotencyCache?: Map<string, number>;
    now?: () => number;
    timeoutMs?: number;
  },
): Promise<MediaSharePrepareResult> {
  const baseFail = (
    status: MediaSharePrepareResult['status'],
    message: string,
    extra: Partial<MediaSharePrepareResult> = {},
  ): MediaSharePrepareResult => ({
    ok: false,
    status,
    message,
    mediaCandidates: extra.mediaCandidates ?? [],
    selectedMedia: extra.selectedMedia,
    discovery: extra.discovery,
    verifiedRecipient: extra.verifiedRecipient,
    caption: extra.caption,
    requiresUserConfirmation: extra.requiresUserConfirmation ?? false,
    shareResult: extra.shareResult,
    hdConfirmedByWhatsApp: false,
    viewOnceConfirmedByWhatsApp: false,
    deliveredConfirmed: false,
  });

  if (input.signal?.aborted) {
    return baseFail('cancelled', 'Media search & share preparation cancelled.');
  }

  const parsed = parseSmartMediaQuery(input.rawCommand);
  const recipientQuery =
    parsed.kind === 'SEARCH_AND_PREPARE_SHARE' ? parsed.recipientQuery : '';
  const caption = parsed.kind === 'SEARCH_AND_PREPARE_SHARE' ? parsed.caption : undefined;
  const searchQuery =
    parsed.kind === 'SEARCH_AND_PREPARE_SHARE' ? parsed.searchCriteria.raw : input.rawCommand;

  // Step 1: Find candidate media (never auto-select among multiple ambiguous matches!)
  const searchRes = await searchSmartMedia(searchQuery, input.items, indexStore, {
    permissionDenied: input.permissionDenied,
    excludedChats: deps?.excludedChats,
    signal: input.signal,
    timeoutMs: deps?.timeoutMs,
    now: deps?.now,
  });

  if (searchRes.status === 'cancelled') return baseFail('cancelled', searchRes.message);
  if (searchRes.status === 'timeout') return baseFail('timeout', searchRes.message);
  if (searchRes.status === 'permission_denied') {
    return baseFail('permission_denied', searchRes.message);
  }
  if (searchRes.items.length === 0) {
    return baseFail('empty', searchRes.message);
  }

  let selectedMedia: WaMediaItem | undefined;
  if (input.selectedMediaId) {
    selectedMedia = searchRes.items.find((i) => i.id === input.selectedMediaId);
    if (!selectedMedia) {
      return baseFail(
        'ambiguous_media',
        'Selected media is not in the current search results — please pick one item.',
        { mediaCandidates: searchRes.items, caption },
      );
    }
  } else if (searchRes.items.length > 1) {
    return baseFail(
      'ambiguous_media',
      `Found ${searchRes.items.length} matching media items — please select which one to share.`,
      { mediaCandidates: searchRes.items, caption },
    );
  } else {
    selectedMedia = searchRes.items[0];
  }

  // Step 2: Phase 03.2 Contact Discovery & Privacy Shield
  const cleanRecipient = recipientQuery.trim();
  if (!cleanRecipient) {
    return {
      ok: true,
      status: 'preview_required',
      message: `Selected "${selectedMedia.title}" — choose a recipient in preview before sending.`,
      mediaCandidates: searchRes.items,
      selectedMedia,
      caption,
      requiresUserConfirmation: true,
      hdConfirmedByWhatsApp: false,
      viewOnceConfirmedByWhatsApp: false,
      deliveredConfirmed: false,
    };
  }

  let discovery = discoverWhatsAppContacts(cleanRecipient, input.contacts, input.threads, {
    hasContactsPermission: deps?.hasContactsPermission,
    searchDeviceContacts: deps?.searchDeviceContacts,
    excludedChats: deps?.excludedChats,
  });
  if (
    discovery.status === 'not_found' &&
    parsed.kind === 'SEARCH_AND_PREPARE_SHARE' &&
    parsed.isGroupHint
  ) {
    const stripped = cleanRecipient.replace(/\s+group$/i, '').trim();
    if (stripped) {
      discovery = discoverWhatsAppContacts(stripped, input.contacts, input.threads, {
        hasContactsPermission: deps?.hasContactsPermission,
        searchDeviceContacts: deps?.searchDeviceContacts,
        excludedChats: deps?.excludedChats,
      });
    }
  }

  if (discovery.status === 'permission_denied') {
    return baseFail('permission_denied', discovery.message, {
      mediaCandidates: searchRes.items,
      selectedMedia,
      discovery,
      caption,
    });
  }

  if (
    deps?.excludedChats &&
    discovery.status === 'not_found' &&
    isChatExcluded({ sender: cleanRecipient }, deps.excludedChats)
  ) {
    return baseFail(
      'privacy_blocked',
      `Blocked by Privacy Shield for "${cleanRecipient}" — media not prepared.`,
      {
        mediaCandidates: searchRes.items,
        selectedMedia,
        discovery,
        caption,
      },
    );
  }

  const verification = verifySelectedRecipient(discovery, input.selectedCandidateId);
  if (!verification.ok || !verification.recipient) {
    const isMismatch =
      Boolean(input.selectedCandidateId) || discovery.status === 'not_found';
    return baseFail(isMismatch ? 'recipient_mismatch' : 'recipient_ambiguous', verification.reason, {
      mediaCandidates: searchRes.items,
      selectedMedia,
      discovery,
      caption,
    });
  }

  const verified = verification.recipient;
  if (
    deps?.excludedChats &&
    isChatExcluded(
      { sender: verified.name, chatId: verified.threadId || verified.id },
      deps.excludedChats,
    )
  ) {
    return baseFail(
      'privacy_blocked',
      `Blocked by Privacy Shield for "${verified.name}" — media not prepared.`,
      {
        mediaCandidates: searchRes.items,
        selectedMedia,
        discovery,
        verifiedRecipient: verified,
        caption,
      },
    );
  }

  // Step 3: Delegate strictly to Phase 03.3 runWhatsAppMediaSharePipeline
  // Always enforces userConfirmed preview gate & idempotency cache!
  const shareRes = await runWhatsAppMediaSharePipeline(
    {
      rawCommand: input.rawCommand,
      recipientQuery: verified.name,
      items: [selectedMedia],
      caption,
      targetPackage: input.targetPackage,
      contacts: input.contacts,
      threads: input.threads,
      selectedCandidateId: verified.id,
      userConfirmed: Boolean(input.userConfirmed),
      signal: input.signal,
    },
    deps,
  );

  return {
    ok: shareRes.ok,
    status: shareRes.status,
    message:
      shareRes.status === 'preview_required'
        ? `${shareRes.message} ${getMediaShareCapabilities().note}`
        : shareRes.message,
    mediaCandidates: searchRes.items,
    selectedMedia,
    discovery: shareRes.discovery ?? discovery,
    verifiedRecipient: shareRes.verifiedRecipient ?? verified,
    caption,
    requiresUserConfirmation: shareRes.requiresUserConfirmation,
    shareResult: shareRes,
    hdConfirmedByWhatsApp: false,
    viewOnceConfirmedByWhatsApp: false,
    deliveredConfirmed: false,
  };
}
