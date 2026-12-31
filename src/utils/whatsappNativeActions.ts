/**
 * Phase 13 — Real Native WhatsApp Execution Helpers
 * ---------------------------------------------------------------------------
 * Replaces simulated calling modals and local-only stubs with real Android
 * WhatsApp intents and honest fallbacks while enforcing Phase 01 Privacy Shield:
 *  - Voice & Video calls via ContactsContract.Data WhatsApp MIME rows
 *  - Inline Notification RemoteInput replies (falling back to real chat draft)
 *  - Media sharing via FileProvider + ACTION_SEND / ACTION_SEND_MULTIPLE
 *  - Device Phone ContactsContract sync (handling READ_CONTACTS permission)
 */

import {
  executeNativeAppAction,
  hasNativeAppActionExecutor,
  isNativeAndroid,
  openExternalUrl,
  replyToNativeWhatsAppNotification,
  syncNativeWhatsAppContacts,
} from '../lib/nativeBridge';
import type { JarvisContact } from '../types/jarvis';
import { isChatExcluded, type ExcludedChatsConfig } from './jarvisV2Engine';
import {
  buildWhatsAppDirectUrl,
  normalizeIndianPhone,
  type WaMediaItem,
} from './whatsappMode';

export const WA_VOICE_CALL_MIME = 'vnd.android.cursor.item/vnd.com.whatsapp.voip.call';
export const WA_VIDEO_CALL_MIME = 'vnd.android.cursor.item/vnd.com.whatsapp.video.call';

export type WhatsAppNativeActionMode =
  | 'native_call'
  | 'native_remote_input_reply'
  | 'native_draft'
  | 'native_media_share'
  | 'accessibility_sent'
  | 'accessibility_armed'
  | 'duplicate_blocked'
  | 'permission_required'
  | 'chat_fallback'
  | 'native_sync'
  | 'error';

export interface WhatsAppNativeActionResult {
  readonly ok: boolean;
  readonly action: string;
  readonly mode: WhatsAppNativeActionMode;
  readonly message: string;
  readonly fallbackUrl?: string;
  readonly autoSent?: boolean;
}

export interface WhatsAppCallRequest {
  readonly contactName: string;
  readonly phone?: string;
  readonly callType: 'voice' | 'video';
}

export interface WhatsAppCallDeps {
  readonly isNativeAvailable?: () => boolean;
  readonly executeNative?: (payloadJson: string) => string | null;
  readonly openExternal?: (url: string) => boolean;
}

export interface WhatsAppCallIntentSpec {
  readonly action: 'voice_call' | 'video_call';
  readonly mimeType: typeof WA_VOICE_CALL_MIME | typeof WA_VIDEO_CALL_MIME;
  readonly normalizedPhone: string;
  readonly digits: string;
  readonly recipientName: string;
  readonly packages: readonly ['com.whatsapp', 'com.whatsapp.w4b'];
}

export function buildWhatsAppCallContactIntentSpec(
  req: WhatsAppCallRequest,
): WhatsAppCallIntentSpec {
  const phoneInfo = normalizeIndianPhone(req.phone || '');
  return {
    action: req.callType === 'video' ? 'video_call' : 'voice_call',
    mimeType: req.callType === 'video' ? WA_VIDEO_CALL_MIME : WA_VOICE_CALL_MIME,
    normalizedPhone: phoneInfo.isPhone ? phoneInfo.e164 : (req.phone || '').trim(),
    digits: phoneInfo.isPhone ? phoneInfo.digits : (req.phone || '').replace(/[^\d]/g, ''),
    recipientName: req.contactName.trim(),
    packages: ['com.whatsapp', 'com.whatsapp.w4b'],
  };
}

function normalizeNativeMode(rawMode: unknown): WhatsAppNativeActionMode {
  switch (rawMode) {
    case 'native_call':
    case 'native_remote_input_reply':
    case 'native_draft':
    case 'native_media_share':
    case 'accessibility_sent':
    case 'accessibility_armed':
    case 'duplicate_blocked':
    case 'permission_required':
    case 'chat_fallback':
    case 'native_sync':
    case 'error':
      return rawMode;
    default:
      return 'error';
  }
}

/**
 * Executes a real WhatsApp voice or video call on Android via ContactsContract.Data.
 * Falls back honestly to opening the real WhatsApp chat ("Opened chat — tap Call inside WhatsApp")
 * or reporting permission_required/error—NEVER claims a live call connected in web preview.
 */
export function executeWhatsAppNativeCall(
  req: WhatsAppCallRequest,
  deps: WhatsAppCallDeps = {},
): WhatsAppNativeActionResult {
  const spec = buildWhatsAppCallContactIntentSpec(req);
  const isNative = deps.isNativeAvailable ?? hasNativeAppActionExecutor;
  const execNative = deps.executeNative ?? executeNativeAppAction;
  const openUrl = deps.openExternal ?? openExternalUrl;

  const chatUrl = spec.digits
    ? buildWhatsAppDirectUrl(spec.digits)
    : 'https://api.whatsapp.com/send';

  if (isNative()) {
    const payload = JSON.stringify({
      appId: 'com.whatsapp',
      action: spec.action,
      safetyLevel: 'CONFIRM',
      params: {
        recipient: spec.recipientName,
        phone: spec.normalizedPhone,
      },
    });
    const rawResp = execNative(payload);
    if (rawResp) {
      try {
        const parsed = JSON.parse(rawResp) as {
          ok?: boolean;
          mode?: string;
          message?: string;
          status?: string;
        };
        const mode = parsed.mode
          ? normalizeNativeMode(parsed.mode)
          : parsed.status === 'PERMISSION_REQUIRED'
            ? 'permission_required'
            : parsed.ok
              ? 'native_call'
              : 'error';
        return {
          ok: Boolean(parsed.ok),
          action: spec.action,
          mode,
          message:
            parsed.message?.trim() ||
            (mode === 'native_call'
              ? `Started WhatsApp ${req.callType} call with ${spec.recipientName || 'contact'}.`
              : mode === 'chat_fallback'
                ? 'Opened chat — tap Call inside WhatsApp.'
                : 'Unable to launch WhatsApp call.'),
          fallbackUrl: chatUrl,
        };
      } catch {
        // Fall through to honest chat link fallback
      }
    }
  }

  if (spec.digits.length >= 8) {
    const opened = openUrl(chatUrl);
    if (opened) {
      return {
        ok: true,
        action: spec.action,
        mode: 'chat_fallback',
        message: `Opened WhatsApp chat for ${spec.recipientName || spec.normalizedPhone} — tap Call inside WhatsApp (direct call intent requires Android APK).`,
        fallbackUrl: chatUrl,
      };
    }
  }

  return {
    ok: false,
    action: spec.action,
    mode: 'chat_fallback',
    message: spec.digits.length >= 8
      ? `Pop-up blocked or web preview: open ${chatUrl} on your device to tap Call inside WhatsApp.`
      : `Add a phone number for ${spec.recipientName || 'this contact'} or use the Android APK to place WhatsApp calls directly.`,
    fallbackUrl: chatUrl,
  };
}

export interface WhatsAppRemoteInputReplyRequest {
  readonly notificationKey?: string;
  readonly sender: string;
  readonly threadId?: string;
  readonly phone?: string;
  readonly replyText: string;
}

export interface WhatsAppRemoteInputReplyDeps {
  readonly excludedChats: ExcludedChatsConfig;
  readonly replyNative?: (notificationKey: string, replyText: string) => string | null;
  readonly openDraftFallback?: (phone: string, text: string) => boolean;
}

/**
 * Executes inline notification RemoteInput reply when an active Android WhatsApp
 * notification handle is present, strictly obeying Phase 01 Privacy Shield.
 * Falls back honestly to opening the WhatsApp chat draft if unavailable/expired.
 */
export function executeWhatsAppRemoteInputReply(
  req: WhatsAppRemoteInputReplyRequest,
  deps: WhatsAppRemoteInputReplyDeps,
): WhatsAppNativeActionResult {
  const cleanText = req.replyText.trim();
  if (!cleanText) {
    return {
      ok: false,
      action: 'remote_input_reply',
      mode: 'error',
      message: 'Reply message cannot be empty.',
    };
  }

  if (
    isChatExcluded(
      {
        sender: req.sender,
        chatId: req.notificationKey || req.threadId || '',
      },
      deps.excludedChats,
    )
  ) {
    return {
      ok: false,
      action: 'remote_input_reply',
      mode: 'error',
      message: `Blocked by Privacy Shield for "${req.sender}".`,
    };
  }

  const replyNative = deps.replyNative ?? replyToNativeWhatsAppNotification;
  const openDraft =
    deps.openDraftFallback ??
    ((phone: string, text: string) => openExternalUrl(buildWhatsAppDirectUrl(phone, text)));

  if (req.notificationKey?.trim()) {
    const raw = replyNative(req.notificationKey.trim(), cleanText);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as {
          ok?: boolean;
          mode?: string;
          message?: string;
        };
        const mode = normalizeNativeMode(parsed.mode);
        if (parsed.ok && mode === 'native_remote_input_reply') {
          return {
            ok: true,
            action: 'remote_input_reply',
            mode: 'native_remote_input_reply',
            message:
              parsed.message?.trim() ||
              `Replied directly to ${req.sender} via WhatsApp notification.`,
            autoSent: true,
          };
        }
        if (mode === 'permission_required') {
          const opened = openDraft(req.phone || '', cleanText);
          return {
            ok: opened,
            action: 'remote_input_reply',
            mode: 'permission_required',
            message:
              parsed.message?.trim() ||
              'Notification access missing — queued WhatsApp chat draft fallback.',
            fallbackUrl: buildWhatsAppDirectUrl(req.phone || '', cleanText),
            autoSent: false,
          };
        }
      } catch {
        // Fall through to honest chat draft fallback
      }
    }
  }

  const fallbackUrl = buildWhatsAppDirectUrl(req.phone || '', cleanText);
  const opened = openDraft(req.phone || '', cleanText);
  return {
    ok: opened,
    action: 'remote_input_reply',
    mode: 'chat_fallback',
    message: opened
      ? `Notification quick-reply unavailable — opened WhatsApp draft for ${req.sender}.`
      : `Notification quick-reply requires Android Notification Access — queued chat draft for ${req.sender}.`,
    fallbackUrl,
    autoSent: false,
  };
}

export interface WhatsAppMediaSharePayloadItem {
  readonly url: string;
  readonly title: string;
  readonly kind: 'photo' | 'video';
}

export function validateAndBuildMediaSharePayload(
  items: readonly Pick<WaMediaItem, 'url' | 'title' | 'kind'>[],
  caption: string,
  recipientName?: string,
): {
  valid: boolean;
  shareableItems: WhatsAppMediaSharePayloadItem[];
  caption: string;
  recipientName: string;
  reason?: string;
} {
  const cleanCaption = caption.trim();
  const cleanRecipient = (recipientName || '').trim();
  const shareableItems: WhatsAppMediaSharePayloadItem[] = [];

  for (const item of items.slice(0, 10)) {
    const url = (item.url || '').trim();
    if (!url) continue;
    const isNativeSharable =
      url.startsWith('data:') ||
      url.startsWith('file://') ||
      url.startsWith('content://') ||
      url.startsWith('/_capacitor_file_/') ||
      url.startsWith('_capacitor_file_/') ||
      (url.startsWith('/') && !url.startsWith('/wa-media/'));
    if (isNativeSharable) {
      shareableItems.push({
        url,
        title: item.title || 'Media',
        kind: item.kind === 'video' ? 'video' : 'photo',
      });
    }
  }

  if (shareableItems.length === 0) {
    return {
      valid: false,
      shareableItems: [],
      caption: cleanCaption,
      recipientName: cleanRecipient,
      reason:
        'Selected media is a preview asset rather than a local device file/capture. Take a photo or pick a device file to share natively via Android FileProvider.',
    };
  }

  return {
    valid: true,
    shareableItems,
    caption: cleanCaption,
    recipientName: cleanRecipient,
  };
}

export interface WhatsAppMediaShareRequest {
  readonly items: readonly Pick<WaMediaItem, 'url' | 'title' | 'kind'>[];
  readonly caption: string;
  readonly recipientName?: string;
  readonly recipientPhone?: string;
}

export interface WhatsAppMediaShareDeps {
  readonly isNativeAvailable?: () => boolean;
  readonly executeNative?: (payloadJson: string) => string | null;
  readonly openExternal?: (url: string) => boolean;
}

export function executeWhatsAppMediaShare(
  req: WhatsAppMediaShareRequest,
  deps: WhatsAppMediaShareDeps = {},
): WhatsAppNativeActionResult {
  const isNative = deps.isNativeAvailable ?? hasNativeAppActionExecutor;
  const execNative = deps.executeNative ?? executeNativeAppAction;
  const openUrl = deps.openExternal ?? openExternalUrl;

  const built = validateAndBuildMediaSharePayload(req.items, req.caption, req.recipientName);
  const chatUrl = buildWhatsAppDirectUrl(req.recipientPhone || '', req.caption);

  if (isNative() && built.valid) {
    const payload = JSON.stringify({
      appId: 'com.whatsapp',
      action: 'share_media',
      safetyLevel: 'CONFIRM',
      params: {
        recipient: built.recipientName,
        phone: req.recipientPhone || '',
        caption: built.caption,
        mediaItems: built.shareableItems,
      },
    });
    const rawResp = execNative(payload);
    if (rawResp) {
      try {
        const parsed = JSON.parse(rawResp) as {
          ok?: boolean;
          mode?: string;
          message?: string;
        };
        return {
          ok: Boolean(parsed.ok),
          action: 'share_media',
          mode: normalizeNativeMode(parsed.mode || (parsed.ok ? 'native_media_share' : 'error')),
          message:
            parsed.message?.trim() ||
            (parsed.ok
              ? `Shared ${built.shareableItems.length} item(s) to WhatsApp.`
              : 'Unable to share media to WhatsApp.'),
          fallbackUrl: chatUrl,
          autoSent: false,
        };
      } catch {
        // Fall through to honest fallback
      }
    }
  }

  if (req.caption.trim() || req.recipientPhone?.trim()) {
    const opened = openUrl(chatUrl);
    return {
      ok: opened,
      action: 'share_media',
      mode: 'chat_fallback',
      message: built.valid
        ? 'Web preview cannot attach local Android FileProvider URIs — opened WhatsApp chat fallback instead.'
        : built.reason || 'Opened WhatsApp chat fallback (attach device photo/video manually).',
      fallbackUrl: chatUrl,
      autoSent: false,
    };
  }

  return {
    ok: false,
    action: 'share_media',
    mode: 'error',
    message: built.reason || 'Native Android media sharing requires the APK runtime.',
    fallbackUrl: chatUrl,
    autoSent: false,
  };
}

export interface SyncContactsOutcome {
  readonly ok: boolean;
  readonly mode: 'native_sync' | 'permission_required' | 'unavailable' | 'error';
  readonly message: string;
  readonly contacts: JarvisContact[];
  readonly discoveredCount?: number;
  readonly syncedCount?: number;
  readonly whatsappUnavailableCount?: number;
  readonly whatsappUnknownCount?: number;
}

export function normalizeSyncedPhoneContacts(rawContacts: unknown): JarvisContact[] {
  if (!Array.isArray(rawContacts)) return [];
  const grouped = new Map<string, JarvisContact>();

  for (const item of rawContacts) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawPhone = typeof rec.phone === 'string' ? rec.phone.trim() : '';
    const rawName = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (!rawPhone || !rawName) continue;

    const norm = normalizeIndianPhone(rawPhone);
    const digits = norm.isPhone ? norm.digits : rawPhone.replace(/[^\d]/g, '');
    if (digits.length < 8) continue;
    const platformContactId =
      typeof rec.platformContactId === 'string' ? rec.platformContactId.trim() : '';
    const key = platformContactId || `phone-${digits}`;
    const phone = norm.isPhone ? norm.e164 : rawPhone;
    const label =
      typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim() : 'Mobile';
    const existing = grouped.get(key);
    if (existing) {
      if (!existing.phones?.some((entry) => entry.number.replace(/[^\d]/g, '') === digits)) {
        existing.phones = [...(existing.phones ?? []), { number: phone, label }];
      }
      continue;
    }

    const id = platformContactId
      ? `device-contact-${platformContactId}`
      : (typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `device-${digits}`);
    const availability = rec.whatsappAvailability;
    grouped.set(key, {
      id,
      ...(platformContactId ? { platformContactId } : {}),
      name: rawName,
      phone,
      phones: [{ number: phone, label }],
      label,
      ...(typeof rec.photoUri === 'string' && rec.photoUri.trim()
        ? { photoUri: rec.photoUri.trim() }
        : {}),
      whatsappAvailable: Boolean(rec.whatsappAvailable),
      ...(availability === 'available' ||
      availability === 'unavailable' ||
      availability === 'unknown'
        ? { whatsappAvailability: availability }
        : {}),
      favorite: false,
      createdAt: new Date().toISOString(),
    });
  }

  return [...grouped.values()];
}

export function executeNativeWhatsAppContactSync(deps: {
  isAndroid?: () => boolean;
  syncNative?: () => string | null;
} = {}): SyncContactsOutcome {
  const androidRuntime = deps.isAndroid ?? isNativeAndroid;
  const syncFn = deps.syncNative ?? syncNativeWhatsAppContacts;

  const raw = syncFn();
  if (!raw) {
    return {
      ok: false,
      mode: androidRuntime() ? 'error' : 'unavailable',
      message: androidRuntime()
        ? 'Native phone contact sync bridge is unavailable in this build.'
        : 'Device contact sync requires the Android APK (READ_CONTACTS permission). Use "+ Add Contact" in web preview.',
      contacts: [],
    };
  }

  try {
    const parsed = JSON.parse(raw) as {
      ok?: boolean;
      mode?: string;
      message?: string;
      contacts?: unknown;
      discoveredCount?: number;
      syncedCount?: number;
      whatsappUnavailableCount?: number;
      whatsappUnknownCount?: number;
    };
    const contacts = normalizeSyncedPhoneContacts(parsed.contacts);
    if (parsed.mode === 'permission_required') {
      return {
        ok: false,
        mode: 'permission_required',
        message:
          parsed.message?.trim() ||
          'Contacts permission requested. Allow Contacts access and tap Sync again.',
        contacts: [],
      };
    }
    if (!parsed.ok) {
      return {
        ok: false,
        mode: 'error',
        message: parsed.message?.trim() || 'Could not sync device phone contacts.',
        contacts: [],
      };
    }
    return {
      ok: true,
      mode: 'native_sync',
      message: parsed.message?.trim() || `Synced ${contacts.length} contact(s) from phone.`,
      contacts,
      discoveredCount: parsed.discoveredCount,
      syncedCount: parsed.syncedCount,
      whatsappUnavailableCount: parsed.whatsappUnavailableCount,
      whatsappUnknownCount: parsed.whatsappUnknownCount,
    };
  } catch {
    return {
      ok: false,
      mode: 'error',
      message: 'Malformed native contacts sync response.',
      contacts: [],
    };
  }
}

// ---------------------------------------------------------------------------
// WhatsApp Reliable Send Engine — Shared JS/TS Contract & Honest Status Map
// ---------------------------------------------------------------------------

export const WA_RELIABLE_SEND_STATUSES = [
  'sent_verified',
  'click_attempted_unverified',
  'recipient_mismatch',
  'text_mismatch',
  'button_not_found',
  'duplicate_blocked',
  'timeout',
  'accessibility_disabled',
  'not_armed',
  'aborted',
] as const;

export type WaReliableSendStatus = (typeof WA_RELIABLE_SEND_STATUSES)[number];

export interface WaReliableSendEvent {
  readonly ok: boolean;
  readonly status: WaReliableSendStatus;
  readonly message: string;
  readonly idempotencyKey?: string;
  readonly recipient?: string;
  readonly timestampMs?: number;
}

export interface DualSendToggleReadiness {
  readonly ready: boolean;
  readonly status: 'ready' | 'accessibility_disabled' | 'accessibility_disconnected' | 'not_armed';
  readonly label: string;
  readonly reason: string;
}

export function normalizeWaMessageText(raw: string): string {
  return (raw || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

export function normalizeWaRecipientText(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f\s+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Deterministic short-lived idempotency key (hash of recipient + message + armed timestamp).
 * Uses a fast 32-bit FNV-1a mix so it works identically in browser WebView and Node tests.
 */
export function generateWaSendIdempotencyKey(
  recipient: string,
  message: string,
  armedAtMs: number = Date.now(),
): string {
  const input = `${normalizeWaRecipientText(recipient)}|${normalizeWaMessageText(message)}|${Math.floor(armedAtMs)}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  const timePart = Math.floor(armedAtMs).toString(36);
  return `wa-${timePart}-${hex}`;
}

/**
 * Returns honest user-facing copy for every Reliable Send Engine outcome.
 * Never claims a message was sent/verified unless status === 'sent_verified'.
 */
export function formatReliableSendStatusMessage(
  status: WaReliableSendStatus,
  rawMessage?: string,
  recipient?: string,
): string {
  const cleanRecipient = (recipient || '').trim();
  const target = cleanRecipient ? ` for ${cleanRecipient}` : '';
  const serverNote = (rawMessage || '').trim();

  switch (status) {
    case 'sent_verified':
      return serverNote || `Sent & verified${target} — WhatsApp composer cleared.`;
    case 'click_attempted_unverified':
      return (
        serverNote ||
        `Clicked Send${target}, but could not verify composer cleared — please check WhatsApp.`
      );
    case 'recipient_mismatch':
      return serverNote || 'Recipient mismatch — stopped safely before sending.';
    case 'text_mismatch':
      return serverNote || 'Composer text mismatch — stopped safely before sending.';
    case 'button_not_found':
      return serverNote || 'Send button not found — tap Send inside WhatsApp.';
    case 'duplicate_blocked':
      return serverNote || 'Duplicate send blocked safely — message was already dispatched.';
    case 'timeout':
      return serverNote || 'Timed out waiting for WhatsApp composer (5s) — tap Send manually.';
    case 'accessibility_disabled':
      return serverNote || 'System Accessibility Service is OFF — tap Send manually in WhatsApp.';
    case 'not_armed':
      return serverNote || `In-app Auto-Send is OFF — opened draft${target}. Tap Send in WhatsApp.`;
    case 'aborted':
      return serverNote || 'Auto-send stopped safely — check WhatsApp before retrying.';
  }
}

export function isValidReliableSendStatus(raw: unknown): raw is WaReliableSendStatus {
  return (
    typeof raw === 'string' &&
    (WA_RELIABLE_SEND_STATUSES as readonly string[]).includes(raw)
  );
}

/**
 * Safely parses native `jarvis-whatsapp-send-result` event payloads.
 * Never turns malformed or unknown statuses into fake `sent_verified` success.
 */
export function parseReliableSendEventDetail(rawDetail: unknown): WaReliableSendEvent | null {
  if (!rawDetail || typeof rawDetail !== 'object') return null;
  const obj = rawDetail as Record<string, unknown>;
  const rawStatus = obj.status;
  if (!isValidReliableSendStatus(rawStatus)) {
    return null;
  }
  const recipient = typeof obj.recipient === 'string' ? obj.recipient.trim() : undefined;
  const rawMessage = typeof obj.message === 'string' ? obj.message.trim() : undefined;
  const ok = rawStatus === 'sent_verified' ? Boolean(obj.ok) : false;

  return {
    ok,
    status: rawStatus,
    message: formatReliableSendStatusMessage(rawStatus, rawMessage, recipient),
    idempotencyKey:
      typeof obj.idempotencyKey === 'string' && obj.idempotencyKey.trim()
        ? obj.idempotencyKey.trim()
        : undefined,
    recipient: recipient || undefined,
    timestampMs:
      typeof obj.timestampMs === 'number' && Number.isFinite(obj.timestampMs)
        ? obj.timestampMs
        : undefined,
  };
}

/**
 * Checks BOTH independent toggles required for Path B (New Outgoing Message) auto-send:
 * 1) System Accessibility Service enabled (and connected)
 * 2) In-App Auto-Send Armed opt-in toggle
 */
export function evaluateDualSendToggleReadiness(input: {
  systemAccessibilityEnabled: boolean;
  systemAccessibilityConnected?: boolean;
  inAppAutoSendArmed: boolean;
}): DualSendToggleReadiness {
  const connected = input.systemAccessibilityConnected ?? input.systemAccessibilityEnabled;

  if (!input.systemAccessibilityEnabled) {
    return {
      ready: false,
      status: 'accessibility_disabled',
      label: 'Draft Only (Accessibility OFF)',
      reason: 'Enable JARVIS in Android Accessibility Settings to allow verified auto-send.',
    };
  }

  if (!connected) {
    return {
      ready: false,
      status: 'accessibility_disconnected',
      label: 'Draft Only (Service Reconnecting)',
      reason: 'Accessibility is enabled in Settings but not yet connected — toggle it off and on if needed.',
    };
  }

  if (!input.inAppAutoSendArmed) {
    return {
      ready: false,
      status: 'not_armed',
      label: 'Draft Only (Not Armed)',
      reason: 'Turn ON "In-App Auto-Send Armed" below to verify and click Send for outgoing drafts.',
    };
  }

  return {
    ready: true,
    status: 'ready',
    label: 'Reliable Auto-Send Ready',
    reason: 'Both toggles are ON. Outgoing drafts verify recipient, text, and cleared composer (5s cap, blocked on OTP/PIN/UPI).',
  };
}
