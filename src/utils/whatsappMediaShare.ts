/**
 * JARVIS Quantum — Phase 03.3
 * WhatsApp Media Sharing & Attachments Engine
 * ---------------------------------------------------------------------------
 * Strictly builds on top of existing Phase 01–13.6, Phase 03.1 Reliable Send
 * Engine, and Phase 03.2 Contact Discovery:
 *  - Reuses discoverWhatsAppContacts & verifySelectedRecipient (Phase 03.2)
 *  - Reuses Privacy Shield (isChatExcluded) from jarvisV2Engine.ts
 *  - Reuses native executeNativeAppAction / hasNativeAppActionExecutor
 *  - NEVER sends media without explicit user confirmation (preview gate)
 *  - NEVER exposes raw filesystem paths directly to WhatsApp
 *  - NEVER claims HD, View Once, or delivery is confirmed unless real flow confirms it
 *  - Blocks duplicate media sends after uncertain outcomes via idempotency cache
 */

import {
  executeNativeAppAction,
  hasNativeAppActionExecutor,
} from '../lib/nativeBridge';
import type { JarvisContact } from '../types/jarvis';
import { isChatExcluded, type ExcludedChatsConfig } from './jarvisV2Engine';
import type { WaMediaItem, WaThreadRecord } from './whatsappMode';
import {
  discoverWhatsAppContacts,
  verifySelectedRecipient,
  type WaDiscoveredContact,
  type WaDiscoveryResult,
} from './whatsappDiscovery';
import { normalizeWaRecipientText } from './whatsappNativeActions';

export const WA_MEDIA_MAX_ITEMS = 10;
export const WA_MEDIA_SHARE_TIMEOUT_MS = 8_000;
export const WA_MEDIA_IDEMPOTENCY_TTL_MS = 120_000;
export const WA_MEDIA_MAX_IDEMPOTENCY_ENTRIES = 32;

export type WaSupportedPackage = 'com.whatsapp' | 'com.whatsapp.w4b';

export type WaMediaShareStatus =
  | 'preview_required'
  | 'media_intent_opened'
  | 'hand_off_verified'
  | 'hand_off_unverified'
  | 'duplicate_blocked'
  | 'invalid_uri'
  | 'expired_uri'
  | 'permission_denied'
  | 'picker_cancelled'
  | 'recipient_ambiguous'
  | 'recipient_mismatch'
  | 'whatsapp_unavailable'
  | 'privacy_blocked'
  | 'cancelled'
  | 'timeout'
  | 'error';

export interface WaMediaFunctionSpec {
  readonly name: string;
  readonly description: string;
  readonly parameters: readonly string[];
  readonly riskTier: 'SAFE' | 'CONFIRM';
}

/**
 * Phase 03.3 Function Registry descriptors extending Phase 03.2 conventions.
 */
export const WHATSAPP_MEDIA_FUNCTIONS: readonly WaMediaFunctionSpec[] = [
  {
    name: 'whatsapp.open_camera',
    description: 'Open the camera capture flow (standard or AR HUD) for WhatsApp media sharing.',
    parameters: ['mode'],
    riskTier: 'SAFE',
  },
  {
    name: 'whatsapp.capture_photo',
    description: 'Capture a photo and route it into the WhatsApp Media Send Preview.',
    parameters: ['mode'],
    riskTier: 'SAFE',
  },
  {
    name: 'whatsapp.record_video',
    description: 'Record a video clip and route it into the WhatsApp Media Send Preview.',
    parameters: ['maxDurationSec'],
    riskTier: 'SAFE',
  },
  {
    name: 'whatsapp.open_album',
    description: 'Open the native photo picker or in-app Smart Album sheet without broad storage permissions.',
    parameters: ['folder'],
    riskTier: 'SAFE',
  },
  {
    name: 'whatsapp.select_media',
    description: 'Select one or multiple photos/videos while preserving selection order and MIME validation.',
    parameters: ['items', 'maxItems'],
    riskTier: 'SAFE',
  },
  {
    name: 'whatsapp.prepare_media_share',
    description: 'Discover & verify recipient, validate media URIs/MIME types, and stage the preview gate.',
    parameters: ['recipientQuery', 'items', 'caption', 'isHd', 'viewOnce'],
    riskTier: 'SAFE',
  },
  {
    name: 'whatsapp.share_media',
    description: 'Dispatch confirmed media attachments via secure content:// URI / FileProvider intent to WhatsApp or WhatsApp Business.',
    parameters: ['recipient', 'items', 'caption', 'targetPackage', 'idempotencyKey', 'userConfirmed'],
    riskTier: 'CONFIRM',
  },
  {
    name: 'whatsapp.verify_media_share',
    description: 'Parse and report honest WhatsApp media handoff verification without faking server delivery.',
    parameters: ['eventDetail'],
    riskTier: 'SAFE',
  },
];

export type WaMediaCommandIntent =
  | {
      readonly kind: 'OPEN_CAMERA';
      readonly mode: 'ar' | 'standard';
      readonly mediaKind: 'photo' | 'video';
      readonly raw: string;
    }
  | {
      readonly kind: 'OPEN_ALBUM';
      readonly raw: string;
    }
  | {
      readonly kind: 'SHARE_MEDIA';
      readonly mediaRef: 'selected' | 'last_photo' | 'current_video';
      readonly recipientQuery: string;
      readonly caption?: string;
      readonly isGroupHint: boolean;
      readonly raw: string;
    }
  | {
      readonly kind: 'ATTACH_CAPTION';
      readonly caption: string;
      readonly raw: string;
    }
  | {
      readonly kind: 'UNKNOWN';
      readonly raw: string;
    };

export interface WaValidatedMediaItem {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly kind: 'photo' | 'video';
  readonly mimeType: string;
  readonly uriScheme: 'content' | 'data' | 'file' | 'capacitor' | 'blob' | 'preview';
  readonly isNativeShareable: boolean;
  readonly isArCapture?: boolean;
  readonly durationSec?: number;
}

export interface WaMediaCapabilities {
  readonly hdToggleSupportedInNativeShare: boolean;
  readonly viewOnceSupportedInNativeShare: boolean;
  readonly note: string;
}

export interface WaMediaShareEvent {
  readonly ok: boolean;
  readonly status: WaMediaShareStatus;
  readonly message: string;
  readonly itemCount?: number;
  readonly targetPackage?: WaSupportedPackage;
  readonly idempotencyKey?: string;
  readonly recipient?: string;
  readonly timestampMs?: number;
}

export interface WaMediaPipelineInput {
  readonly rawCommand: string;
  readonly recipientQuery: string;
  readonly items: readonly Pick<WaMediaItem, 'id' | 'title' | 'url' | 'kind' | 'isArCapture' | 'durationSec'>[];
  readonly caption?: string;
  readonly isHd?: boolean;
  readonly viewOnce?: boolean;
  readonly targetPackage?: WaSupportedPackage;
  readonly contacts: readonly JarvisContact[];
  readonly threads: readonly WaThreadRecord[];
  readonly selectedCandidateId?: string;
  readonly userConfirmed: boolean;
  readonly pickerCancelled?: boolean;
  readonly permissionDenied?: boolean;
  readonly signal?: AbortSignal;
  readonly idempotencyKey?: string;
}

export interface WaMediaPipelineResult {
  readonly ok: boolean;
  readonly status: WaMediaShareStatus;
  readonly message: string;
  readonly discovery?: WaDiscoveryResult;
  readonly verifiedRecipient?: WaDiscoveredContact;
  readonly validatedItems: readonly WaValidatedMediaItem[];
  readonly batchMimeType: string;
  readonly targetPackage?: WaSupportedPackage;
  readonly idempotencyKey?: string;
  readonly capabilities: WaMediaCapabilities;
  readonly requiresUserConfirmation: boolean;
  readonly nativeShareMode?: 'native_media_share' | 'chat_fallback' | 'error';
  readonly hdConfirmedByWhatsApp: false;
  readonly viewOnceConfirmedByWhatsApp: false;
  readonly deliveredConfirmed: false;
}

export interface WaMediaPipelineDeps {
  readonly hasContactsPermission?: () => boolean;
  readonly searchDeviceContacts?: (query: string) => import('../types/jarvis').ContactMatch[];
  readonly isNativeAvailable?: () => boolean;
  readonly executeNative?: (payloadJson: string) => string | null;
  readonly isWhatsAppInstalled?: () => boolean;
  readonly installedPackages?: readonly WaSupportedPackage[];
  readonly excludedChats?: ExcludedChatsConfig;
  readonly idempotencyCache?: Map<string, number>;
  readonly now?: () => number;
  readonly timeoutMs?: number;
}

// ---------------------------------------------------------------------------
// 1. Capabilities & Honest Semantics
// ---------------------------------------------------------------------------

/**
 * Android ACTION_SEND / ACTION_SEND_MULTIPLE intents do NOT expose public extras
 * to force HD quality or View Once inside WhatsApp. Always stay 100% honest.
 */
export function getMediaShareCapabilities(): WaMediaCapabilities {
  return {
    hdToggleSupportedInNativeShare: false,
    viewOnceSupportedInNativeShare: false,
    note: 'HD and View Once apply to the local preview only — confirm the final toggle inside WhatsApp before sending.',
  };
}

// ---------------------------------------------------------------------------
// 2. MIME Detection & Secure URI Validation
// ---------------------------------------------------------------------------

const EXTENSION_MIME_MAP: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  '3gp': 'video/3gpp',
  mkv: 'video/x-matroska',
};

export function detectMediaMimeType(
  rawUrl: string,
  kind: 'photo' | 'video' = 'photo',
): string {
  const url = (rawUrl || '').trim();
  const dataMatch = url.match(/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)(?:;|,)/i);
  if (dataMatch?.[1]) {
    return dataMatch[1].toLowerCase();
  }
  const cleanPath = url.split('?')[0].split('#')[0];
  const extMatch = cleanPath.match(/\.([a-z0-9]{2,5})$/i);
  if (extMatch?.[1]) {
    const mapped = EXTENSION_MIME_MAP[extMatch[1].toLowerCase()];
    if (mapped) return mapped;
  }
  return kind === 'video' ? 'video/mp4' : 'image/jpeg';
}

export function resolveBatchMimeType(items: readonly Pick<WaValidatedMediaItem, 'mimeType' | 'kind'>[]): string {
  if (items.length === 0) return 'application/octet-stream';
  if (items.length === 1) return items[0].mimeType;
  const hasVideo = items.some((i) => i.kind === 'video' || i.mimeType.startsWith('video/'));
  const hasImage = items.some((i) => i.kind === 'photo' || i.mimeType.startsWith('image/'));
  if (hasVideo && hasImage) return '*/*';
  if (hasVideo) {
    const unique = new Set(items.map((i) => i.mimeType));
    return unique.size === 1 ? items[0].mimeType : 'video/*';
  }
  const unique = new Set(items.map((i) => i.mimeType));
  return unique.size === 1 ? items[0].mimeType : 'image/*';
}

export function validateMediaShareUri(
  rawUrl: string,
): {
  valid: boolean;
  scheme: WaValidatedMediaItem['uriScheme'];
  isNativeShareable: boolean;
  reason?: string;
} {
  const url = (rawUrl || '').trim();
  if (!url) {
    return { valid: false, scheme: 'preview', isNativeShareable: false, reason: 'Empty media URI.' };
  }
  if (url.includes('..') || url.includes('\0')) {
    return {
      valid: false,
      scheme: 'preview',
      isNativeShareable: false,
      reason: 'Rejected unsafe media path.',
    };
  }
  if (url.startsWith('content://')) {
    const valid = url.length > 'content://'.length + 3 && !/\s/.test(url);
    return {
      valid,
      scheme: 'content',
      isNativeShareable: valid,
      reason: valid ? undefined : 'Malformed or expired content:// URI.',
    };
  }
  if (url.startsWith('data:')) {
    const isMediaData = /^data:(image|video)\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+$/i.test(url);
    return {
      valid: isMediaData,
      scheme: 'data',
      isNativeShareable: isMediaData,
      reason: isMediaData ? undefined : 'Unsupported or corrupted base64 media payload.',
    };
  }
  if (url.startsWith('file://')) {
    const valid = url.length > 'file:///'.length;
    return {
      valid,
      scheme: 'file',
      isNativeShareable: valid,
      reason: valid ? undefined : 'Invalid file:// media URI.',
    };
  }
  if (url.startsWith('/_capacitor_file_/') || url.startsWith('_capacitor_file_/')) {
    return { valid: true, scheme: 'capacitor', isNativeShareable: true };
  }
  if (url.startsWith('blob:')) {
    return {
      valid: true,
      scheme: 'blob',
      isNativeShareable: false,
      reason: 'Browser blob URL works in local preview only — pick a device file on Android APK.',
    };
  }
  if (url.startsWith('/wa-media/') || url.startsWith('http://') || url.startsWith('https://')) {
    return {
      valid: true,
      scheme: 'preview',
      isNativeShareable: false,
      reason: 'Preview asset only — capture a photo or pick a real device file to share natively via FileProvider.',
    };
  }
  return {
    valid: false,
    scheme: 'preview',
    isNativeShareable: false,
    reason: 'Unsupported media URI scheme.',
  };
}

export function validateAndPrepareMediaBatch(
  items: readonly Pick<WaMediaItem, 'id' | 'title' | 'url' | 'kind' | 'isArCapture' | 'durationSec'>[],
): {
  ok: boolean;
  items: WaValidatedMediaItem[];
  batchMimeType: string;
  allNativeShareable: boolean;
  error?: string;
} {
  if (!Array.isArray(items) || items.length === 0) {
    return {
      ok: false,
      items: [],
      batchMimeType: 'application/octet-stream',
      allNativeShareable: false,
      error: 'No media selected to share.',
    };
  }

  const out: WaValidatedMediaItem[] = [];
  for (const item of items.slice(0, WA_MEDIA_MAX_ITEMS)) {
    const check = validateMediaShareUri(item.url);
    if (!check.valid) {
      return {
        ok: false,
        items: [],
        batchMimeType: 'application/octet-stream',
        allNativeShareable: false,
        error: check.reason || `Invalid URI for "${item.title || 'media'}".`,
      };
    }
    const kind: 'photo' | 'video' = item.kind === 'video' ? 'video' : 'photo';
    out.push({
      id: item.id,
      title: item.title || (kind === 'video' ? 'Video' : 'Photo'),
      url: item.url.trim(),
      kind,
      mimeType: detectMediaMimeType(item.url, kind),
      uriScheme: check.scheme,
      isNativeShareable: check.isNativeShareable,
      isArCapture: Boolean(item.isArCapture),
      durationSec: item.durationSec,
    });
  }

  return {
    ok: true,
    items: out,
    batchMimeType: resolveBatchMimeType(out),
    allNativeShareable: out.every((i) => i.isNativeShareable),
  };
}

// ---------------------------------------------------------------------------
// 3. Idempotency Guard (Duplicate Media Send Prevention)
// ---------------------------------------------------------------------------

const defaultMediaIdempotencyCache = new Map<string, number>();

export function generateMediaShareIdempotencyKey(
  recipient: string,
  itemIds: readonly string[],
  caption: string,
  bucketMs = Math.floor(Date.now() / 15_000),
): string {
  const input = `${normalizeWaRecipientText(recipient)}|${itemIds.join(',')}|${caption.trim()}|${bucketMs}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  return `wamedia-${bucketMs.toString(36)}-${hex}`;
}

function isDuplicateMediaShare(
  key: string,
  nowMs: number,
  cache: Map<string, number>,
): boolean {
  const seen = cache.get(key);
  if (seen === undefined) return false;
  if (nowMs - seen <= WA_MEDIA_IDEMPOTENCY_TTL_MS) return true;
  cache.delete(key);
  return false;
}

function recordMediaShareKey(
  key: string,
  nowMs: number,
  cache: Map<string, number>,
): void {
  if (cache.size >= WA_MEDIA_MAX_IDEMPOTENCY_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, nowMs);
}

// ---------------------------------------------------------------------------
// 4. Natural-Language Media Command Parser (Hindi / Hinglish / English)
// ---------------------------------------------------------------------------

export function parseWhatsAppMediaCommand(rawInput: string): WaMediaCommandIntent {
  const raw = (rawInput || '').trim();
  if (!raw) return { kind: 'UNKNOWN', raw };
  const clean = raw.replace(/[.!?]+$/g, '').trim();
  const lower = clean.toLowerCase();

  // 1. Camera commands
  if (/\b(ar\s+camera|ar\s+hud|hud\s+camera|iron\s*man\s+camera)\b/i.test(lower)) {
    return { kind: 'OPEN_CAMERA', mode: 'ar', mediaKind: 'photo', raw };
  }
  if (/\b(whatsapp\s+)?(video\s+record|record\s+(a\s+)?video|video\s+banao)\b/i.test(lower)) {
    return { kind: 'OPEN_CAMERA', mode: 'standard', mediaKind: 'video', raw };
  }
  if (
    /^(?:open\s+)?(?:whatsapp\s+)?camera(?:\s+kholo|\s+open\s+karo)?$/i.test(clean) ||
    /\bwhatsapp\s+camera\s+kholo\b/i.test(lower)
  ) {
    return { kind: 'OPEN_CAMERA', mode: 'standard', mediaKind: 'photo', raw };
  }

  // 2. Gallery / Album commands
  if (
    /^(?:open\s+)?(?:whatsapp\s+)?(?:gallery|album|photos?)(?:\s+kholo|\s+open\s+karo)?$/i.test(clean) ||
    /\b(?:gallery|album)\s+(?:open\s+karo|kholo)\b/i.test(lower)
  ) {
    return { kind: 'OPEN_ALBUM', raw };
  }

  // 3. Caption attachment command: "Is photo ke saath ye caption bhejo: Sunset"
  const capHi = clean.match(
    /(?:is|ye|this)\s+(?:photo|pic|image|video)\s+ke\s+saath\s+(?:ye\s+)?caption\s+(?:bhejo|lagao|rakho|likho)?\s*[:=-]?\s*(.+)$/i,
  );
  if (capHi?.[1]) {
    const caption = capHi[1].replace(/^['"“”]|['"“”]$/g, '').trim();
    if (caption) {
      return { kind: 'ATTACH_CAPTION', caption, raw };
    }
  }

  // 4. Last photo Hinglish: "Last photo Papa ko bhejo"
  const lastPhotoHi = clean.match(
    /(?:last|latest|recent|aakhri)\s+(?:photo|pic|image)\s+(.+?)\s+(?:ko|mein)\s+(?:bhejo|bhej\s+do|share\s+karo|send\s+karo)/i,
  );
  if (lastPhotoHi?.[1]) {
    const recipientQuery = lastPhotoHi[1].trim();
    return {
      kind: 'SHARE_MEDIA',
      mediaRef: 'last_photo',
      recipientQuery,
      isGroupHint: /\bgroup\b/i.test(recipientQuery),
      raw,
    };
  }

  // 5. Current photo/video Hinglish: "Rohit ko ye photo bhejo" / "Ye video Dev Team group mein share karo"
  const targetFirstHi = clean.match(
    /^(.+?)\s+(?:ko|mein)\s+(?:ye|yeh|is|this)?\s*(photo|pic|image|video)\s+(?:bhejo|bhej\s+do|share\s+karo|send\s+karo)(?:\s+(?:with\s+caption|caption)\s*[:=-]?\s*(.+))?$/i,
  );
  if (targetFirstHi?.[1] && targetFirstHi?.[2]) {
    const recipientQuery = targetFirstHi[1].trim();
    const isVideo = targetFirstHi[2].toLowerCase() === 'video';
    return {
      kind: 'SHARE_MEDIA',
      mediaRef: isVideo ? 'current_video' : 'selected',
      recipientQuery,
      caption: targetFirstHi[3]?.trim() || undefined,
      isGroupHint: /\bgroup\b/i.test(recipientQuery),
      raw,
    };
  }

  const mediaFirstHi = clean.match(
    /^(?:ye|yeh|is|this)\s+(photo|pic|image|video)\s+(.+?)\s+(?:ko|mein)\s+(?:bhejo|bhej\s+do|share\s+karo|send\s+karo)(?:\s+(?:with\s+caption|caption)\s*[:=-]?\s*(.+))?$/i,
  );
  if (mediaFirstHi?.[1] && mediaFirstHi?.[2]) {
    const isVideo = mediaFirstHi[1].toLowerCase() === 'video';
    const recipientQuery = mediaFirstHi[2].trim();
    return {
      kind: 'SHARE_MEDIA',
      mediaRef: isVideo ? 'current_video' : 'selected',
      recipientQuery,
      caption: mediaFirstHi[3]?.trim() || undefined,
      isGroupHint: /\bgroup\b/i.test(recipientQuery),
      raw,
    };
  }

  // 6. English share: "Send this photo to Rohit" / "Share this video to Dev Team group"
  const shareEn = clean.match(
    /^(?:send|share)\s+(?:the\s+|this\s+)?(last\s+photo|photo|pic|image|video)\s+(?:to|in)\s+(.+?)(?:\s+with\s+caption\s*[:=-]?\s*(.+))?$/i,
  );
  if (shareEn?.[1] && shareEn?.[2]) {
    const refLower = shareEn[1].toLowerCase();
    const recipientQuery = shareEn[2].trim();
    return {
      kind: 'SHARE_MEDIA',
      mediaRef: refLower.includes('last')
        ? 'last_photo'
        : refLower === 'video'
          ? 'current_video'
          : 'selected',
      recipientQuery,
      caption: shareEn[3]?.trim() || undefined,
      isGroupHint: /\bgroup\b/i.test(recipientQuery),
      raw,
    };
  }

  return { kind: 'UNKNOWN', raw };
}

// ---------------------------------------------------------------------------
// 5. Native Event Parser (jarvis-whatsapp-media-result)
// ---------------------------------------------------------------------------

const VALID_MEDIA_STATUSES: ReadonlySet<string> = new Set([
  'preview_required',
  'media_intent_opened',
  'hand_off_verified',
  'hand_off_unverified',
  'duplicate_blocked',
  'invalid_uri',
  'expired_uri',
  'permission_denied',
  'picker_cancelled',
  'recipient_ambiguous',
  'recipient_mismatch',
  'whatsapp_unavailable',
  'privacy_blocked',
  'cancelled',
  'timeout',
  'error',
]);

export function parseMediaShareEventDetail(rawDetail: unknown): WaMediaShareEvent | null {
  if (!rawDetail || typeof rawDetail !== 'object') return null;
  const obj = rawDetail as Record<string, unknown>;
  const rawStatus = obj.status;
  if (typeof rawStatus !== 'string' || !VALID_MEDIA_STATUSES.has(rawStatus)) {
    return null;
  }
  const status = rawStatus as WaMediaShareStatus;
  const ok =
    status === 'media_intent_opened' || status === 'hand_off_verified'
      ? Boolean(obj.ok)
      : false;
  const pkg =
    obj.targetPackage === 'com.whatsapp' || obj.targetPackage === 'com.whatsapp.w4b'
      ? obj.targetPackage
      : undefined;

  return {
    ok,
    status,
    message:
      typeof obj.message === 'string' && obj.message.trim()
        ? obj.message.trim()
        : `WhatsApp media share status: ${status.replace(/_/g, ' ')}.`,
    itemCount:
      typeof obj.itemCount === 'number' && Number.isFinite(obj.itemCount)
        ? obj.itemCount
        : undefined,
    targetPackage: pkg,
    idempotencyKey:
      typeof obj.idempotencyKey === 'string' && obj.idempotencyKey.trim()
        ? obj.idempotencyKey.trim()
        : undefined,
    recipient:
      typeof obj.recipient === 'string' && obj.recipient.trim()
        ? obj.recipient.trim()
        : undefined,
    timestampMs:
      typeof obj.timestampMs === 'number' && Number.isFinite(obj.timestampMs)
        ? obj.timestampMs
        : undefined,
  };
}

// ---------------------------------------------------------------------------
// 6. Verified End-to-End Media Share Pipeline
//    Command -> Discovery -> Media Validation -> Verification -> Preview Gate
//            -> User Confirmation -> Share Intent -> Honest Verification
// ---------------------------------------------------------------------------

export function resolvePreferredWhatsAppPackage(
  preferred: WaSupportedPackage | undefined,
  installed?: readonly WaSupportedPackage[],
): WaSupportedPackage | null {
  if (!installed) {
    return preferred ?? 'com.whatsapp';
  }
  if (installed.length === 0) return null;
  if (preferred && installed.includes(preferred)) return preferred;
  if (installed.includes('com.whatsapp')) return 'com.whatsapp';
  return installed[0];
}

export async function runWhatsAppMediaSharePipeline(
  input: WaMediaPipelineInput,
  deps: WaMediaPipelineDeps = {},
): Promise<WaMediaPipelineResult> {
  const now = deps.now ?? (() => Date.now());
  const timeoutMs = Math.max(500, deps.timeoutMs ?? WA_MEDIA_SHARE_TIMEOUT_MS);
  const startedAt = now();
  const capabilities = getMediaShareCapabilities();
  const cache = deps.idempotencyCache ?? defaultMediaIdempotencyCache;

  const baseFail = (
    status: WaMediaShareStatus,
    message: string,
    extra: Partial<WaMediaPipelineResult> = {},
  ): WaMediaPipelineResult => ({
    ok: false,
    status,
    message,
    validatedItems: extra.validatedItems ?? [],
    batchMimeType: extra.batchMimeType ?? 'application/octet-stream',
    capabilities,
    requiresUserConfirmation: extra.requiresUserConfirmation ?? false,
    hdConfirmedByWhatsApp: false,
    viewOnceConfirmedByWhatsApp: false,
    deliveredConfirmed: false,
    ...extra,
  });

  if (input.signal?.aborted) {
    return baseFail('cancelled', 'Media share cancelled before dispatch.');
  }
  if (input.pickerCancelled) {
    return baseFail('picker_cancelled', 'Media selection cancelled — nothing shared.');
  }
  if (input.permissionDenied) {
    return baseFail(
      'permission_denied',
      'Camera or media permission denied — allow access in Settings to continue.',
    );
  }
  if (deps.isWhatsAppInstalled && !deps.isWhatsAppInstalled()) {
    return baseFail(
      'whatsapp_unavailable',
      'WhatsApp (or WhatsApp Business) is not installed on this device.',
    );
  }
  const targetPackage = resolvePreferredWhatsAppPackage(
    input.targetPackage,
    deps.installedPackages,
  );
  if (!targetPackage) {
    return baseFail(
      'whatsapp_unavailable',
      'Neither WhatsApp nor WhatsApp Business is available on this device.',
    );
  }

  // Step 1: Validate selected media URIs & MIME types
  const mediaCheck = validateAndPrepareMediaBatch(input.items);
  if (!mediaCheck.ok) {
    const isExpired = Boolean(mediaCheck.error && /expired/i.test(mediaCheck.error));
    return baseFail(
      isExpired ? 'expired_uri' : 'invalid_uri',
      mediaCheck.error || 'Selected media could not be validated for sharing.',
    );
  }

  if (now() - startedAt > timeoutMs) {
    return baseFail('timeout', 'Media preparation timed out — please retry.', {
      validatedItems: mediaCheck.items,
      batchMimeType: mediaCheck.batchMimeType,
    });
  }

  // Step 2: Phase 03.2 Contact Discovery & Recipient Verification
  const discovery = discoverWhatsAppContacts(
    input.recipientQuery,
    input.contacts,
    input.threads,
    {
      hasContactsPermission: deps.hasContactsPermission,
      searchDeviceContacts: deps.searchDeviceContacts,
      excludedChats: deps.excludedChats,
    },
  );

  if (discovery.status === 'permission_denied') {
    return baseFail('permission_denied', discovery.message, {
      discovery,
      validatedItems: mediaCheck.items,
      batchMimeType: mediaCheck.batchMimeType,
    });
  }

  const verification = verifySelectedRecipient(discovery, input.selectedCandidateId);
  if (!verification.ok || !verification.recipient) {
    if (
      deps.excludedChats &&
      discovery.status === 'not_found' &&
      isChatExcluded({ sender: input.recipientQuery }, deps.excludedChats)
    ) {
      return baseFail(
        'privacy_blocked',
        `Blocked by Privacy Shield for "${input.recipientQuery}" — media not shared.`,
        {
          discovery,
          validatedItems: mediaCheck.items,
          batchMimeType: mediaCheck.batchMimeType,
        },
      );
    }
    const isAmbiguous =
      discovery.status === 'duplicate_names' || discovery.status === 'multiple_matches';
    const isMismatch =
      Boolean(input.selectedCandidateId) || discovery.status === 'not_found';
    return baseFail(
      isMismatch
        ? 'recipient_mismatch'
        : isAmbiguous
          ? 'recipient_ambiguous'
          : 'recipient_ambiguous',
      verification.reason,
      {
        discovery,
        validatedItems: mediaCheck.items,
        batchMimeType: mediaCheck.batchMimeType,
      },
    );
  }

  const verified = verification.recipient;

  // Step 3: Privacy Shield unconditional block
  if (
    deps.excludedChats &&
    isChatExcluded(
      { sender: verified.name, chatId: verified.threadId || verified.id },
      deps.excludedChats,
    )
  ) {
    return baseFail(
      'privacy_blocked',
      `Blocked by Privacy Shield for "${verified.name}" — media not shared.`,
      {
        discovery,
        verifiedRecipient: verified,
        validatedItems: mediaCheck.items,
        batchMimeType: mediaCheck.batchMimeType,
      },
    );
  }

  const idempotencyKey =
    input.idempotencyKey ||
    generateMediaShareIdempotencyKey(
      verified.name,
      mediaCheck.items.map((i) => i.id),
      input.caption || '',
      Math.floor(now() / 15_000),
    );

  // Step 4: Mandatory Media Preview / User Confirmation Gate (NEVER auto-send!)
  if (!input.userConfirmed) {
    return {
      ok: true,
      status: 'preview_required',
      message: `Ready to preview ${mediaCheck.items.length} media item(s) for ${verified.name}. Confirm Send to share.`,
      discovery,
      verifiedRecipient: verified,
      validatedItems: mediaCheck.items,
      batchMimeType: mediaCheck.batchMimeType,
      targetPackage,
      idempotencyKey,
      capabilities,
      requiresUserConfirmation: true,
      hdConfirmedByWhatsApp: false,
      viewOnceConfirmedByWhatsApp: false,
      deliveredConfirmed: false,
    };
  }

  if (input.signal?.aborted) {
    return baseFail('cancelled', 'Media share cancelled by user.', {
      discovery,
      verifiedRecipient: verified,
      validatedItems: mediaCheck.items,
      batchMimeType: mediaCheck.batchMimeType,
    });
  }

  // Step 5: Duplicate-send protection
  if (isDuplicateMediaShare(idempotencyKey, now(), cache)) {
    return baseFail(
      'duplicate_blocked',
      'Duplicate media share blocked safely — confirm WhatsApp before retrying.',
      {
        discovery,
        verifiedRecipient: verified,
        validatedItems: mediaCheck.items,
        batchMimeType: mediaCheck.batchMimeType,
        targetPackage,
        idempotencyKey,
      },
    );
  }

  // Step 6: Native Android share_media handoff (reuses AppActionExecutor.java)
  const isNative = deps.isNativeAvailable ?? hasNativeAppActionExecutor;
  const execNative = deps.executeNative ?? executeNativeAppAction;

  if (isNative()) {
    const shareable = mediaCheck.items.filter((i) => i.isNativeShareable);
    if (shareable.length === 0) {
      return baseFail(
        'invalid_uri',
        'Selected media is a preview asset — capture a photo or choose a device file to share natively via Android FileProvider.',
        {
          discovery,
          verifiedRecipient: verified,
          validatedItems: mediaCheck.items,
          batchMimeType: mediaCheck.batchMimeType,
          targetPackage,
          idempotencyKey,
          nativeShareMode: 'error',
        },
      );
    }

    const payload = JSON.stringify({
      appId: 'com.whatsapp',
      action: 'share_media',
      safetyLevel: 'CONFIRM',
      params: {
        recipient: verified.name,
        phone: verified.phone,
        caption: (input.caption || '').trim(),
        targetPackage,
        idempotencyKey,
        mimeType: mediaCheck.batchMimeType,
        mediaItems: shareable.map((i) => ({
          url: i.url,
          title: i.title,
          kind: i.kind,
          mimeType: i.mimeType,
        })),
      },
    });

    const rawResp = execNative(payload);
    if (now() - startedAt > timeoutMs) {
      return baseFail('timeout', 'Timed out waiting for WhatsApp share handoff.', {
        discovery,
        verifiedRecipient: verified,
        validatedItems: mediaCheck.items,
        batchMimeType: mediaCheck.batchMimeType,
        targetPackage,
        idempotencyKey,
      });
    }

    if (rawResp) {
      try {
        const parsed = JSON.parse(rawResp) as {
          ok?: boolean;
          status?: string;
          mode?: string;
          message?: string;
        };
        if (parsed.status === 'APP_NOT_INSTALLED') {
          return baseFail(
            'whatsapp_unavailable',
            parsed.message || 'WhatsApp is not installed.',
            { discovery, verifiedRecipient: verified, validatedItems: mediaCheck.items, batchMimeType: mediaCheck.batchMimeType, nativeShareMode: 'error' },
          );
        }
        if (parsed.mode === 'duplicate_blocked' || parsed.status === 'duplicate_blocked') {
          return baseFail(
            'duplicate_blocked',
            parsed.message || 'Duplicate media share blocked safely.',
            { discovery, verifiedRecipient: verified, validatedItems: mediaCheck.items, batchMimeType: mediaCheck.batchMimeType, targetPackage, idempotencyKey, nativeShareMode: 'error' },
          );
        }
        if (parsed.ok) {
          recordMediaShareKey(idempotencyKey, now(), cache);
          return {
            ok: true,
            status: 'media_intent_opened',
            message:
              parsed.message?.trim() ||
              `Opened WhatsApp share sheet for ${verified.name} (${shareable.length} item(s)) — confirm final Send inside WhatsApp.`,
            discovery,
            verifiedRecipient: verified,
            validatedItems: mediaCheck.items,
            batchMimeType: mediaCheck.batchMimeType,
            targetPackage,
            idempotencyKey,
            capabilities,
            requiresUserConfirmation: false,
            nativeShareMode: 'native_media_share',
            hdConfirmedByWhatsApp: false,
            viewOnceConfirmedByWhatsApp: false,
            deliveredConfirmed: false,
          };
        }
        return baseFail(
          parsed.status === 'EXPIRED_URI' ? 'expired_uri' : 'error',
          parsed.message || 'WhatsApp could not open the media share intent.',
          {
            discovery,
            verifiedRecipient: verified,
            validatedItems: mediaCheck.items,
            batchMimeType: mediaCheck.batchMimeType,
            targetPackage,
            idempotencyKey,
            nativeShareMode: 'error',
          },
        );
      } catch {
        return baseFail('hand_off_unverified', 'Received malformed response from WhatsApp share bridge.', {
          discovery,
          verifiedRecipient: verified,
          validatedItems: mediaCheck.items,
          batchMimeType: mediaCheck.batchMimeType,
          targetPackage,
          idempotencyKey,
          nativeShareMode: 'error',
        });
      }
    }
  }

  // Honest web/fallback staging: records key to prevent accidental double-queue
  recordMediaShareKey(idempotencyKey, now(), cache);
  return {
    ok: true,
    status: 'hand_off_unverified',
    message: `Prepared ${mediaCheck.items.length} media item(s) for ${verified.name} in local WhatsApp Hub preview (native FileProvider sharing requires the Android APK).`,
    discovery,
    verifiedRecipient: verified,
    validatedItems: mediaCheck.items,
    batchMimeType: mediaCheck.batchMimeType,
    targetPackage,
    idempotencyKey,
    capabilities,
    requiresUserConfirmation: false,
    nativeShareMode: 'chat_fallback',
    hdConfirmedByWhatsApp: false,
    viewOnceConfirmedByWhatsApp: false,
    deliveredConfirmed: false,
  };
}
