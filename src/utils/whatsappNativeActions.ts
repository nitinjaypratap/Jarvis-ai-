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
}

export function normalizeSyncedPhoneContacts(rawContacts: unknown): JarvisContact[] {
  if (!Array.isArray(rawContacts)) return [];
  const seenDigits = new Set<string>();
  const out: JarvisContact[] = [];

  for (const item of rawContacts) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawPhone = typeof rec.phone === 'string' ? rec.phone.trim() : '';
    const rawName = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (!rawPhone || !rawName) continue;

    const norm = normalizeIndianPhone(rawPhone);
    const digits = norm.isPhone ? norm.digits : rawPhone.replace(/[^\d]/g, '');
    if (digits.length < 8 || seenDigits.has(digits)) continue;
    seenDigits.add(digits);

    out.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `device-${digits}`,
      name: rawName,
      phone: norm.isPhone ? norm.e164 : rawPhone,
      label: typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim() : 'Mobile',
      whatsappAvailable:
        rec.whatsappAvailable === undefined ? true : Boolean(rec.whatsappAvailable),
      favorite: false,
      createdAt: new Date().toISOString(),
    });
  }

  return out;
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
