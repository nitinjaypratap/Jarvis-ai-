/**
 * WhatsApp Automation Core (Phase 04)
 * -----------------------------------
 * Honest, privacy-aware WhatsApp orchestration layer:
 * - Contact discovery & disambiguation (stops with NEEDS_DISAMBIGUATION when 2+ match)
 * - 3-second pending send queue (undo window before invoking native WhatsApp draft intent)
 * - Native AppActionExecutor bridge (open / draft_message ONLY — never fakes "read" or auto-send)
 * - Persistent scheduled message queue manager (CRUD + due-item honest draft trigger)
 * - Live notification normalizer respecting Phase 01 Privacy Shield (isChatExcluded)
 * - Hindi/Hinglish/English voice command parser & Privacy-Shielded Conversation Intelligence
 */

import {
  executeNativeAppAction,
  hasNativeAppActionExecutor,
  openExternalUrl,
} from '../lib/nativeBridge';
import type { JarvisContact } from '../types/jarvis';
import { isChatExcluded, type ExcludedChatsConfig } from './jarvisV2Engine';
import {
  formatTimeLabel,
  type WaNotificationItem,
  type WaThreadRecord,
} from './whatsappMode';
import { generateWaSendIdempotencyKey } from './whatsappNativeActions';

export const WA_UNDO_WINDOW_MS = 3000;
export const WA_SCHEDULED_QUEUE_KEY = 'jarvis_wa_scheduled_queue_v1';

export type WaDispatchStatus =
  | 'draft_opened'
  | 'pending_user_send'
  | 'web_fallback'
  | 'cancelled'
  | 'failed';

export interface WaRecipientCandidate {
  readonly id: string;
  readonly name: string;
  readonly phone: string;
  readonly threadId?: string;
  readonly source: 'contact' | 'thread' | 'direct_phone';
}

export type WaRecipientResolution =
  | {
      readonly status: 'RESOLVED';
      readonly query: string;
      readonly candidate: WaRecipientCandidate;
    }
  | {
      readonly status: 'NEEDS_DISAMBIGUATION';
      readonly query: string;
      readonly candidates: WaRecipientCandidate[];
    }
  | {
      readonly status: 'NOT_FOUND';
      readonly query: string;
      readonly candidates: [];
    };

export interface WaDispatchRequest {
  readonly recipientName?: string;
  readonly recipientPhone?: string;
  readonly text?: string;
  readonly caption?: string;
  readonly mediaRef?: string;
  readonly openOnly?: boolean;
  readonly autoSend?: boolean;
}

export interface WaDispatchResult {
  readonly ok: boolean;
  readonly status: WaDispatchStatus;
  readonly mode?: string;
  readonly message: string;
  readonly url?: string;
  readonly autoSent: boolean;
}

export interface WaDispatchDeps {
  readonly isNativeAvailable?: () => boolean;
  readonly executeNative?: (payloadJson: string) => string | null;
  readonly openExternal?: (url: string) => boolean;
  readonly isAccessibilityEnabled?: () => boolean;
}

export interface PendingWhatsAppItem {
  readonly queueId: string;
  readonly recipientName: string;
  readonly recipientPhone: string;
  readonly threadId?: string;
  readonly preview: string;
  readonly text: string;
  readonly caption?: string;
  readonly mediaRef?: string;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
  readonly status: 'pending' | 'cancelled' | 'dispatched';
  readonly dispatchResult?: WaDispatchResult;
}

export interface WaPendingQueueDeps {
  readonly now?: () => number;
  readonly undoWindowMs?: number;
  readonly dispatch?: (req: WaDispatchRequest) => WaDispatchResult;
  readonly setTimeoutFn?: (fn: () => void, ms: number) => unknown;
  readonly clearTimeoutFn?: (id: unknown) => void;
  readonly onUpdate?: (items: PendingWhatsAppItem[]) => void;
  readonly onFlushed?: (item: PendingWhatsAppItem, result: WaDispatchResult) => void;
}

export interface ScheduledWaQueueItem {
  readonly id: string;
  readonly recipientName: string;
  readonly recipientPhone: string;
  readonly threadId?: string;
  readonly message: string;
  readonly scheduledAtMs: number;
  readonly scheduledAtIso: string;
  readonly status: 'scheduled' | 'triggered_draft' | 'cancelled';
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
  readonly lastTriggerMessage?: string;
}

export type WaStorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface RawIncomingWaNotification {
  readonly id?: string;
  readonly packageName?: string;
  readonly app?: string;
  readonly title?: string;
  readonly sender?: string;
  readonly text?: string;
  readonly preview?: string;
  readonly conversationTitle?: string;
  readonly chatId?: string;
  readonly chatKey?: string;
  readonly notificationKey?: string;
  readonly hasQuickReply?: boolean;
  readonly phone?: string;
  readonly timestamp?: number;
  readonly isGroup?: boolean;
}

export type WaAutomationCommandIntent =
  | {
      readonly kind: 'SEND_MESSAGE';
      readonly contactQuery: string;
      readonly messageBody: string;
      readonly resolution: WaRecipientResolution;
      readonly raw: string;
    }
  | {
      readonly kind: 'OPEN_CHAT';
      readonly contactQuery: string;
      readonly resolution: WaRecipientResolution;
      readonly raw: string;
    }
  | {
      readonly kind: 'SEARCH_CHAT';
      readonly contactQuery: string;
      readonly filter: 'all' | 'group' | 'direct';
      readonly raw: string;
    }
  | {
      readonly kind: 'UNREAD_SUMMARY';
      readonly raw: string;
    }
  | {
      readonly kind: 'CONTACT_CONTEXT';
      readonly contactQuery: string;
      readonly raw: string;
    }
  | {
      readonly kind: 'OPEN_CAMERA';
      readonly mode: 'ar' | 'standard';
      readonly raw: string;
    }
  | {
      readonly kind: 'SEND_LAST_PHOTO';
      readonly contactQuery: string;
      readonly resolution: WaRecipientResolution;
      readonly raw: string;
    }
  | {
      readonly kind: 'UNKNOWN';
      readonly raw: string;
    };

export interface WaIntelligenceSummary {
  readonly ok: boolean;
  readonly mode: 'unread' | 'contact';
  readonly excludedCount: number;
  readonly summaryText: string;
  readonly items: Array<{
    readonly sender: string;
    readonly preview: string;
    readonly timeLabel: string;
    readonly source: 'thread' | 'notification';
  }>;
}

const KINSHIP_ALIASES: Record<string, readonly string[]> = {
  maa: ['mom', 'mother', 'mummy', 'ammi', 'mata'],
  mummy: ['mom', 'mother', 'maa', 'ammi'],
  mom: ['maa', 'mother', 'mummy', 'ammi'],
  ammi: ['mom', 'mother', 'maa', 'mummy'],
  papa: ['dad', 'father', 'abbu'],
  dad: ['papa', 'father', 'abbu'],
  abbu: ['dad', 'father', 'papa'],
};

function normalizeDigits(phone: string): string {
  return phone.replace(/[^\d]/g, '');
}

function expandSearchTerms(query: string): string[] {
  const clean = query.trim().toLowerCase();
  if (!clean) return [];
  const terms = new Set<string>([clean]);
  const aliases = KINSHIP_ALIASES[clean];
  if (aliases) {
    for (const alias of aliases) terms.add(alias);
  }
  return [...terms];
}

export function buildWhatsAppSafeUrl(phone: string, text: string): string {
  const digits = normalizeDigits(phone);
  const encoded = encodeURIComponent(text.trim());
  if (digits) {
    return encoded ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/${digits}`;
  }
  return encoded ? `https://wa.me/?text=${encoded}` : 'https://wa.me/';
}

/**
 * Resolves a contact name/alias/phone against saved contacts and threads.
 * If 2+ distinct recipients match, returns NEEDS_DISAMBIGUATION and stops
 * so JARVIS never blind-sends to the wrong person.
 */
export function resolveWhatsAppRecipient(
  rawQuery: string,
  contacts: readonly JarvisContact[] = [],
  threads: readonly WaThreadRecord[] = [],
): WaRecipientResolution {
  const query = rawQuery.trim();
  if (!query) {
    return { status: 'NOT_FOUND', query: '', candidates: [] };
  }

  const digitsOnly = normalizeDigits(query);
  if (digitsOnly.length >= 10 && /^[+\d\s()-]+$/.test(query)) {
    const existingThread = threads.find((t) => normalizeDigits(t.phone) === digitsOnly);
    return {
      status: 'RESOLVED',
      query,
      candidate: {
        id: existingThread?.id || `phone_${digitsOnly}`,
        name: existingThread?.contactName || query,
        phone: existingThread?.phone || query,
        threadId: existingThread?.id,
        source: 'direct_phone',
      },
    };
  }

  const terms = expandSearchTerms(query);
  const deduped = new Map<string, WaRecipientCandidate>();

  const register = (cand: WaRecipientCandidate) => {
    const rawDigits = normalizeDigits(cand.phone);
    const phoneKey = rawDigits.length >= 10 ? rawDigits.slice(-10) : rawDigits;
    // Never silently merge two phone-less contacts with the same name
    const key = phoneKey ? `p:${phoneKey}` : `n:${cand.name.trim().toLowerCase()}:${cand.threadId || cand.id}`;
    const existing = deduped.get(key);
    if (!existing) {
      deduped.set(key, cand);
    } else if (!existing.threadId && cand.threadId) {
      deduped.set(key, { ...existing, threadId: cand.threadId });
    }
  };

  for (const t of threads) {
    if (t.kind === 'group') {
      const lower = t.contactName.toLowerCase();
      if (terms.some((term) => lower === term || lower.includes(term))) {
        register({
          id: t.id,
          name: t.contactName,
          phone: t.phone,
          threadId: t.id,
          source: 'thread',
        });
      }
      continue;
    }
    const lower = t.contactName.toLowerCase();
    const first = lower.split(/\s+/)[0] || '';
    if (terms.some((term) => lower === term || first === term || lower.includes(term))) {
      register({
        id: t.contactId || t.id,
        name: t.contactName,
        phone: t.phone,
        threadId: t.id,
        source: 'thread',
      });
    }
  }

  for (const c of contacts) {
    const lower = c.name.toLowerCase();
    const first = lower.split(/\s+/)[0] || '';
    if (terms.some((term) => lower === term || first === term || lower.includes(term))) {
      const matchingThread = threads.find(
        (t) =>
          t.contactId === c.id ||
          (normalizeDigits(c.phone) && normalizeDigits(t.phone) === normalizeDigits(c.phone)),
      );
      register({
        id: c.id,
        name: c.name,
        phone: c.phone,
        threadId: matchingThread?.id,
        source: 'contact',
      });
    }
  }

  const allMatches = [...deduped.values()];
  if (allMatches.length === 0) {
    return { status: 'NOT_FOUND', query, candidates: [] };
  }
  if (allMatches.length === 1) {
    return { status: 'RESOLVED', query, candidate: allMatches[0] };
  }

  // Prefer single exact full-name match over partial matches
  const exactFull = allMatches.filter((cand) =>
    terms.some((term) => cand.name.trim().toLowerCase() === term),
  );
  if (exactFull.length === 1) {
    return { status: 'RESOLVED', query, candidate: exactFull[0] };
  }

  return {
    status: 'NEEDS_DISAMBIGUATION',
    query,
    candidates: allMatches,
  };
}

/**
 * Honest native/web WhatsApp dispatch bridge.
 * Only calls allowlisted AppActionExecutor open / draft_message intents.
 * Never fakes "read" status or silent background auto-send.
 */
export function dispatchWhatsAppDraft(
  req: WaDispatchRequest,
  deps: WaDispatchDeps = {},
): WaDispatchResult {
  const isNative = deps.isNativeAvailable ?? hasNativeAppActionExecutor;
  const execNative = deps.executeNative ?? executeNativeAppAction;
  const openUrl = deps.openExternal ?? openExternalUrl;

  const body = [req.text?.trim(), req.caption?.trim()].filter(Boolean).join('\n').trim();
  const recipientLabel = req.recipientName?.trim() || req.recipientPhone?.trim() || '';
  const fallbackUrl = buildWhatsAppSafeUrl(req.recipientPhone || '', body);

  if (isNative()) {
    const action = req.openOnly ? 'open' : 'draft_message';
    const allowAutoSend = Boolean(req.autoSend && deps.isAccessibilityEnabled?.());
    const idempotencyKey =
      !req.openOnly && allowAutoSend && body
        ? generateWaSendIdempotencyKey(recipientLabel, body)
        : undefined;
    const params: Record<string, string | boolean> = {};
    if (!req.openOnly) {
      if (body) params.message = body;
      if (recipientLabel) params.recipient = recipientLabel;
      if (req.recipientPhone?.trim()) params.phone = req.recipientPhone.trim();
      if (req.mediaRef) params.mediaRef = req.mediaRef;
      if (allowAutoSend) params.autoSend = true;
      if (idempotencyKey) params.idempotencyKey = idempotencyKey;
    }
    const payload = JSON.stringify({
      appId: 'com.whatsapp',
      action,
      safetyLevel: req.openOnly ? 'SAFE' : 'CONFIRM',
      params,
    });
    const rawResp = execNative(payload);
    if (rawResp) {
      try {
        const parsed = JSON.parse(rawResp) as {
          ok?: boolean;
          message?: string;
          status?: string;
          mode?: string;
        };
        if (parsed.ok) {
          const isLegacySent = parsed.mode === 'accessibility_sent';
          const isArmed = parsed.mode === 'accessibility_armed';
          return {
            ok: true,
            status: req.openOnly ? 'draft_opened' : 'pending_user_send',
            mode: parsed.mode || 'native_draft',
            message:
              parsed.message?.trim() ||
              (req.openOnly
                ? 'Opened WhatsApp.'
                : isArmed
                  ? `Opened WhatsApp draft for ${recipientLabel || 'recipient'} — verifying recipient & text before sending.`
                  : `Opened WhatsApp draft for ${recipientLabel || 'recipient'} — tap Send manually.`),
            url: fallbackUrl,
            autoSent: isLegacySent,
          };
        }
        return {
          ok: false,
          status: 'failed',
          mode: parsed.mode || parsed.status || 'error',
          message: parsed.message?.trim() || 'Native WhatsApp draft intent failed.',
          url: fallbackUrl,
          autoSent: false,
        };
      } catch {
        // Fall through honestly to web fallback
      }
    }
  }

  const opened = openUrl(fallbackUrl);
  if (!opened) {
    return {
      ok: false,
      status: 'failed',
      message: 'Could not open WhatsApp draft link.',
      url: fallbackUrl,
      autoSent: false,
    };
  }
  return {
    ok: true,
    status: 'web_fallback',
    message: recipientLabel
      ? `Opened WhatsApp web draft for ${recipientLabel} — tap Send manually.`
      : 'Opened WhatsApp web draft — select contact & tap Send manually.',
    url: fallbackUrl,
    autoSent: false,
  };
}

/**
 * 3-Second Pending Send Queue (Undo Send).
 * Every outbound send enters pending state first; cancelling inside 3s prevents dispatch.
 */
export function createWhatsAppPendingQueue(deps: WaPendingQueueDeps = {}) {
  const now = deps.now ?? (() => Date.now());
  const undoWindowMs = deps.undoWindowMs ?? WA_UNDO_WINDOW_MS;
  const dispatch = deps.dispatch ?? ((req) => dispatchWhatsAppDraft(req));
  const setTimeoutFn = deps.setTimeoutFn ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimeoutFn = deps.clearTimeoutFn ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));

  const items = new Map<string, PendingWhatsAppItem>();
  const timers = new Map<string, unknown>();
  let seq = 0;

  const snapshot = () => [...items.values()];

  const notify = () => {
    deps.onUpdate?.(snapshot());
  };

  const flushPending = (queueId: string): WaDispatchResult | null => {
    const item = items.get(queueId);
    if (!item || item.status !== 'pending') return null;
    const timer = timers.get(queueId);
    if (timer !== undefined) {
      clearTimeoutFn(timer);
      timers.delete(queueId);
    }
    const result = dispatch({
      recipientName: item.recipientName,
      recipientPhone: item.recipientPhone,
      text: item.text,
      caption: item.caption,
      mediaRef: item.mediaRef,
    });
    const updated: PendingWhatsAppItem = {
      ...item,
      status: 'dispatched',
      dispatchResult: result,
    };
    items.set(queueId, updated);
    notify();
    deps.onFlushed?.(updated, result);
    return result;
  };

  const enqueue = (input: {
    recipientName: string;
    recipientPhone: string;
    threadId?: string;
    text: string;
    caption?: string;
    mediaRef?: string;
  }): PendingWhatsAppItem => {
    seq += 1;
    const createdAtMs = now();
    const queueId = `waq_${createdAtMs}_${seq}`;
    const previewBase = input.text.trim() || input.caption?.trim() || (input.mediaRef ? 'Media draft' : '');
    const item: PendingWhatsAppItem = {
      queueId,
      recipientName: input.recipientName.trim() || 'WhatsApp Contact',
      recipientPhone: input.recipientPhone.trim(),
      threadId: input.threadId,
      preview: previewBase.slice(0, 80),
      text: input.text.trim(),
      caption: input.caption?.trim() || undefined,
      mediaRef: input.mediaRef?.trim() || undefined,
      createdAtMs,
      expiresAtMs: createdAtMs + undoWindowMs,
      status: 'pending',
    };
    items.set(queueId, item);
    const timer = setTimeoutFn(() => {
      flushPending(queueId);
    }, undoWindowMs);
    timers.set(queueId, timer);
    notify();
    return item;
  };

  const cancelPending = (queueId: string): boolean => {
    const item = items.get(queueId);
    if (!item || item.status !== 'pending') return false;
    const timer = timers.get(queueId);
    if (timer !== undefined) {
      clearTimeoutFn(timer);
      timers.delete(queueId);
    }
    const cancelled: PendingWhatsAppItem = {
      ...item,
      status: 'cancelled',
      dispatchResult: {
        ok: true,
        status: 'cancelled',
        message: 'Cancelled within 3-second undo window — nothing sent.',
        autoSent: false,
      },
    };
    items.set(queueId, cancelled);
    notify();
    return true;
  };

  const dispose = () => {
    for (const timer of timers.values()) {
      clearTimeoutFn(timer);
    }
    timers.clear();
  };

  return {
    enqueue,
    cancelPending,
    flushPending,
    getPending: () => snapshot().filter((i) => i.status === 'pending'),
    getItem: (queueId: string) => items.get(queueId) ?? null,
    getAll: snapshot,
    dispose,
  };
}

// ============================================================================
// Scheduled Message Queue Manager (localStorage persisted)
// ============================================================================

function getDefaultStorage(): WaStorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadScheduledWaQueue(
  storage: WaStorageLike | null = getDefaultStorage(),
): ScheduledWaQueueItem[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(WA_SCHEDULED_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as ScheduledWaQueueItem[]) : [];
  } catch {
    return [];
  }
}

export function saveScheduledWaQueue(
  items: readonly ScheduledWaQueueItem[],
  storage: WaStorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(WA_SCHEDULED_QUEUE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function listScheduledWaItems(
  items: readonly ScheduledWaQueueItem[],
  includeInactive = false,
): ScheduledWaQueueItem[] {
  return [...items]
    .filter((i) => (includeInactive ? true : i.status === 'scheduled'))
    .sort((a, b) => a.scheduledAtMs - b.scheduledAtMs);
}

export function createScheduledWaItem(
  items: readonly ScheduledWaQueueItem[],
  input: {
    recipientName: string;
    recipientPhone: string;
    threadId?: string;
    message: string;
    scheduledAtMs: number;
    nowMs?: number;
  },
): { items: ScheduledWaQueueItem[]; created: ScheduledWaQueueItem } {
  const nowMs = input.nowMs ?? Date.now();
  const isoNow = new Date(nowMs).toISOString();
  const created: ScheduledWaQueueItem = {
    id: `wasc_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
    recipientName: input.recipientName.trim() || 'WhatsApp Contact',
    recipientPhone: input.recipientPhone.trim(),
    threadId: input.threadId,
    message: input.message.trim(),
    scheduledAtMs: input.scheduledAtMs,
    scheduledAtIso: new Date(input.scheduledAtMs).toISOString(),
    status: 'scheduled',
    createdAtIso: isoNow,
    updatedAtIso: isoNow,
  };
  return { items: [created, ...items], created };
}

export function editScheduledWaItem(
  items: readonly ScheduledWaQueueItem[],
  id: string,
  patch: { message?: string; scheduledAtMs?: number; recipientName?: string; recipientPhone?: string },
  nowMs: number = Date.now(),
): ScheduledWaQueueItem[] {
  return items.map((item) => {
    if (item.id !== id) return item;
    const nextMs = patch.scheduledAtMs ?? item.scheduledAtMs;
    return {
      ...item,
      recipientName: patch.recipientName !== undefined ? patch.recipientName.trim() : item.recipientName,
      recipientPhone: patch.recipientPhone !== undefined ? patch.recipientPhone.trim() : item.recipientPhone,
      message: patch.message !== undefined ? patch.message.trim() : item.message,
      scheduledAtMs: nextMs,
      scheduledAtIso: new Date(nextMs).toISOString(),
      updatedAtIso: new Date(nowMs).toISOString(),
    };
  });
}

export function cancelScheduledWaItem(
  items: readonly ScheduledWaQueueItem[],
  id: string,
  nowMs: number = Date.now(),
): ScheduledWaQueueItem[] {
  return items.map((item) =>
    item.id === id
      ? { ...item, status: 'cancelled', updatedAtIso: new Date(nowMs).toISOString() }
      : item,
  );
}

export function getDueScheduledWaItems(
  items: readonly ScheduledWaQueueItem[],
  nowMs: number = Date.now(),
): ScheduledWaQueueItem[] {
  return items
    .filter((i) => i.status === 'scheduled' && i.scheduledAtMs <= nowMs)
    .sort((a, b) => a.scheduledAtMs - b.scheduledAtMs);
}

export function triggerDueScheduledWaItem(
  items: readonly ScheduledWaQueueItem[],
  id: string,
  deps: WaDispatchDeps = {},
  nowMs: number = Date.now(),
): { items: ScheduledWaQueueItem[]; result: WaDispatchResult | null } {
  const target = items.find((i) => i.id === id && i.status === 'scheduled');
  if (!target) return { items: [...items], result: null };
  const result = dispatchWhatsAppDraft(
    {
      recipientName: target.recipientName,
      recipientPhone: target.recipientPhone,
      text: target.message,
    },
    deps,
  );
  const next = items.map((item) =>
    item.id === id
      ? {
          ...item,
          status: 'triggered_draft' as const,
          updatedAtIso: new Date(nowMs).toISOString(),
          lastTriggerMessage: result.message,
        }
      : item,
  );
  return { items: next, result };
}

// ============================================================================
// Live Notification Normalizer & Privacy Shield Filter
// ============================================================================

export function normalizeIncomingWaNotification(
  raw: RawIncomingWaNotification,
  excludedChats: ExcludedChatsConfig,
): WaNotificationItem | null {
  const sender = (raw.sender || raw.title || raw.conversationTitle || '').trim();
  const preview = (raw.preview || raw.text || '').trim();
  if (!sender || !preview) return null;

  const pkg = (raw.packageName || '').toLowerCase();
  if (pkg && pkg !== 'com.whatsapp' && pkg !== 'com.whatsapp.w4b') {
    return null;
  }

  const chatId = raw.chatId || raw.chatKey || raw.conversationTitle || '';
  const notifKey = (raw.notificationKey || raw.chatKey || '').trim() || undefined;
  // Respect Phase 01 Privacy Shield strictly
  if (isChatExcluded({ sender, chatId }, excludedChats)) {
    return null;
  }

  const ts = typeof raw.timestamp === 'number' && Number.isFinite(raw.timestamp)
    ? raw.timestamp
    : Date.now();
  const slug = sender.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'chat';
  return {
    id: raw.id || `wn_live_${ts}_${slug}`,
    threadId: chatId ? `wa-${chatId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : `wa-${slug}`,
    sender,
    phone: raw.phone || '',
    preview,
    timeLabel: formatTimeLabel(new Date(ts)),
    unread: true,
    isGroup: Boolean(raw.isGroup || (raw.conversationTitle && raw.conversationTitle !== sender)),
    ...(notifKey ? { notificationKey: notifKey } : {}),
    ...(raw.hasQuickReply !== undefined ? { hasQuickReply: Boolean(raw.hasQuickReply) } : {}),
  };
}

export function dismissWaNotification(
  list: readonly WaNotificationItem[],
  id: string,
): WaNotificationItem[] {
  return list.filter((n) => n.id !== id);
}

export function markWaNotificationRead(
  list: readonly WaNotificationItem[],
  id: string,
): WaNotificationItem[] {
  return list.map((n) => (n.id === id ? { ...n, unread: false } : n));
}

export function clearWaNotifications(): WaNotificationItem[] {
  return [];
}

// ============================================================================
// Voice Command Parsing & Privacy-Shielded Conversation Intelligence
// ============================================================================

export function parseWhatsAppAutomationCommand(
  rawInput: string,
  contacts: readonly JarvisContact[] = [],
  threads: readonly WaThreadRecord[] = [],
): WaAutomationCommandIntent {
  const raw = rawInput.trim();
  if (!raw) return { kind: 'UNKNOWN', raw };
  const lower = raw.toLowerCase();

  // 1. AR / Standard camera shortcut (Phase 06/07 compatible)
  if (/\b(ar\s+camera|ar\s+hud|hud\s+camera|iron\s*man\s+camera)\b/i.test(lower)) {
    return { kind: 'OPEN_CAMERA', mode: 'ar', raw };
  }
  if (/\b(camera\s+kholo|open\s+camera|launch\s+camera|photo\s+lo)\b/i.test(lower)) {
    return { kind: 'OPEN_CAMERA', mode: 'standard', raw };
  }

  // 2. Last photo shortcut (Phase 06/07 compatible)
  const lastPhotoHi = raw.match(
    /(?:last|latest|recent|aakhri)\s+(?:photo|pic|image)\s+(.+?)\s+ko\s+(?:bhejo|send|bhej)/i,
  );
  if (lastPhotoHi?.[1]) {
    const q = lastPhotoHi[1].trim();
    return {
      kind: 'SEND_LAST_PHOTO',
      contactQuery: q,
      resolution: resolveWhatsAppRecipient(q, contacts, threads),
      raw,
    };
  }
  const lastPhotoEn = raw.match(
    /send\s+(?:the\s+)?(?:last|latest|recent)\s+(?:photo|pic|image)(?:\s+to\s+(.+))?$/i,
  );
  if (lastPhotoEn) {
    const q = (lastPhotoEn[1] || '').trim();
    return {
      kind: 'SEND_LAST_PHOTO',
      contactQuery: q,
      resolution: resolveWhatsAppRecipient(q, contacts, threads),
      raw,
    };
  }

  // 3. Unread summary: "mere unread messages ka summary do"
  if (
    /(unread\s+(?:messages?|chats?|notifications?)\s+(?:ka\s+)?summary|summarize\s+unread|unread\s+summary)/i.test(
      lower,
    )
  ) {
    return { kind: 'UNREAD_SUMMARY', raw };
  }

  // 4. Last message context: "Rohit ne last time kya kaha tha" / "what did Rohit say last time"
  const ctxHi = raw.match(/(.+?)\s+ne\s+(?:last\s+time\s+|pichli\s+baar\s+)?kya\s+(?:kaha|bola)\s*(?:tha)?/i);
  if (ctxHi?.[1]) {
    return { kind: 'CONTACT_CONTEXT', contactQuery: ctxHi[1].trim(), raw };
  }
  const ctxEn = raw.match(/what\s+did\s+(.+?)\s+say(?:\s+last\s+time)?\??$/i);
  if (ctxEn?.[1]) {
    return { kind: 'CONTACT_CONTEXT', contactQuery: ctxEn[1].trim(), raw };
  }

  // 5a. Smart chat search: "Search for Dev Team group." / "Find Rohit's conversation." / "Find chat for +91..."
  const searchGroupMatch = raw.match(
    /^(?:search|find|look\s+for)\s+(?:for\s+)?(?:the\s+)?(.+?)\s+group[.!?]*$/i,
  );
  if (searchGroupMatch?.[1]) {
    const q = searchGroupMatch[1].replace(/['’]s\b/gi, '').replace(/\bwhatsapp\b/gi, '').trim();
    return {
      kind: 'SEARCH_CHAT',
      contactQuery: q,
      filter: 'group',
      raw,
    };
  }
  const searchChatMatch = raw.match(
    /^(?:search|find)\s+(?:for\s+)?(?:the\s+)?(?:whatsapp\s+)?(?:(?:correct|existing|latest)\s+)?(?:chat|conversation|convo)\s+(?:for|with|using)\s+(.+?)[.!?]*$/i,
  );
  if (searchChatMatch?.[1]) {
    const q = searchChatMatch[1].replace(/^(?:phone\s+number\s+|number\s+)/i, '').trim();
    return {
      kind: 'SEARCH_CHAT',
      contactQuery: q,
      filter: /\bgroup\b/i.test(lower) ? 'group' : 'all',
      raw,
    };
  }
  const findPossessiveMatch = raw.match(
    /^(?:search|find)\s+(?:for\s+)?(.+?)['’]s\s+(?:whatsapp\s+)?(?:latest\s+|recent\s+)?(?:chat|conversation|convo)[.!?]*$/i,
  );
  if (findPossessiveMatch?.[1]) {
    const q = findPossessiveMatch[1].trim();
    return {
      kind: 'OPEN_CHAT',
      contactQuery: q,
      resolution: resolveWhatsAppRecipient(q, contacts, threads),
      raw,
    };
  }

  // 5b. Open chat: "Maa ki chat kholo" / "Open Papa's WhatsApp chat." / "Open Ananya's latest chat." / "open chat with Rohit"
  const openHi = raw.match(/(.+?)\s+(?:ki\s+|ka\s+)?chat\s+(?:kholo|open\s+karo)[.!?]*$/i);
  if (openHi?.[1]) {
    const q = openHi[1].trim();
    return {
      kind: 'OPEN_CHAT',
      contactQuery: q,
      resolution: resolveWhatsAppRecipient(q, contacts, threads),
      raw,
    };
  }
  const openEn = raw.match(/^(?:open|show)\s+(?:chat\s+with\s+)?(.+?)(?:\s+chat|\s+conversation)?[.!?]*$/i);
  if (openEn?.[1] && /\b(?:chat|conversation)\b/i.test(lower)) {
    const q = openEn[1]
      .replace(/['’]s\b/gi, '')
      .replace(/\b(?:whatsapp|latest|recent|chat|conversation)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (q) {
      return {
        kind: 'OPEN_CHAT',
        contactQuery: q,
        resolution: resolveWhatsAppRecipient(q, contacts, threads),
        raw,
      };
    }
  }

  // 6. Send Hinglish: "Rohit ko bhejo main 10 minute mein aa raha hoon"
  const sendHi = raw.match(
    /(.+?)\s+ko\s+(?:whatsapp\s+)?(?:msg|message|bhejo|bhej\s+do|send\s+karo)\s*(?:ki\s+|that\s+|saying\s+)?(.+)$/i,
  );
  if (sendHi?.[1] && sendHi?.[2]) {
    const q = sendHi[1].replace(/^(?:jarvis\s+|send\s+)/i, '').trim();
    const body = sendHi[2].trim();
    return {
      kind: 'SEND_MESSAGE',
      contactQuery: q,
      messageBody: body,
      resolution: resolveWhatsAppRecipient(q, contacts, threads),
      raw,
    };
  }

  // 7. Send English with delimiter: "send message to Rohit saying I'm ready"
  const sendEnDelim = raw.match(
    /^(?:send|message|msg|text|whatsapp)\s+(?:(?:a\s+)?(?:message|msg|text|whatsapp)\s+to\s+|to\s+)?([a-zA-Z0-9\s]+?)\s+(?:saying|that|:|-)\s+(.+)$/i,
  );
  if (sendEnDelim?.[1] && sendEnDelim?.[2]) {
    const q = sendEnDelim[1].trim();
    const body = sendEnDelim[2].trim();
    return {
      kind: 'SEND_MESSAGE',
      contactQuery: q,
      messageBody: body,
      resolution: resolveWhatsAppRecipient(q, contacts, threads),
      raw,
    };
  }

  // 8. Send English direct: "message Ananya I'm ready"
  const sendEnDirect = raw.match(
    /^(?:message|msg|text|whatsapp)\s+([a-zA-Z][a-zA-Z0-9]*)\s+(.+)$/i,
  );
  if (sendEnDirect?.[1] && sendEnDirect?.[2]) {
    const q = sendEnDirect[1].trim();
    const body = sendEnDirect[2].trim();
    return {
      kind: 'SEND_MESSAGE',
      contactQuery: q,
      messageBody: body,
      resolution: resolveWhatsAppRecipient(q, contacts, threads),
      raw,
    };
  }

  return { kind: 'UNKNOWN', raw };
}

/**
 * Privacy-Shielded Conversation Intelligence summarizer.
 * STRICTLY skips any thread or notification blocked by isChatExcluded.
 */
export function summarizeWhatsAppIntelligence(params: {
  mode: 'unread' | 'contact';
  contactQuery?: string;
  threads: readonly WaThreadRecord[];
  notifications: readonly WaNotificationItem[];
  excludedChats: ExcludedChatsConfig;
}): WaIntelligenceSummary {
  let excludedCount = 0;

  if (params.mode === 'unread') {
    const allowedItems: WaIntelligenceSummary['items'] = [];
    const seenSenders = new Set<string>();

    for (const notif of params.notifications) {
      if (!notif.unread) continue;
      if (isChatExcluded({ sender: notif.sender, chatId: notif.threadId }, params.excludedChats)) {
        excludedCount += 1;
        continue;
      }
      allowedItems.push({
        sender: notif.sender,
        preview: notif.preview,
        timeLabel: notif.timeLabel,
        source: 'notification',
      });
      seenSenders.add(notif.sender.toLowerCase());
    }

    for (const thread of params.threads) {
      if (thread.unreadCount <= 0) continue;
      if (
        isChatExcluded(
          { sender: thread.contactName, chatId: thread.id },
          params.excludedChats,
        )
      ) {
        excludedCount += 1;
        continue;
      }
      if (seenSenders.has(thread.contactName.toLowerCase())) continue;
      allowedItems.push({
        sender: thread.contactName,
        preview: thread.lastMessage,
        timeLabel: thread.timeLabel,
        source: 'thread',
      });
    }

    if (allowedItems.length === 0) {
      const shieldNote =
        excludedCount > 0 ? ` (${excludedCount} private chat(s) skipped by Privacy Shield.)` : '';
      return {
        ok: true,
        mode: 'unread',
        excludedCount,
        summaryText: `No unread WhatsApp messages to summarize.${shieldNote}`,
        items: [],
      };
    }

    const lines = allowedItems
      .slice(0, 5)
      .map((item) => `${item.sender}: "${item.preview.slice(0, 90)}"`);
    const shieldNote =
      excludedCount > 0 ? ` Skipped ${excludedCount} excluded chat(s).` : '';
    return {
      ok: true,
      mode: 'unread',
      excludedCount,
      summaryText: `${allowedItems.length} unread update(s): ${lines.join('; ')}.${shieldNote}`,
      items: allowedItems,
    };
  }

  // Contact context mode
  const q = (params.contactQuery || '').trim();
  const terms = expandSearchTerms(q);
  const matchedThreads = params.threads.filter((t) => {
    const lower = t.contactName.toLowerCase();
    return terms.some((term) => lower === term || lower.includes(term));
  });
  const allowedThreads = matchedThreads.filter((t) => {
    if (isChatExcluded({ sender: t.contactName, chatId: t.id }, params.excludedChats)) {
      excludedCount += 1;
      return false;
    }
    return true;
  });

  if (allowedThreads.length === 0) {
    const matchedNotifs = params.notifications.filter((n) => {
      const lower = n.sender.toLowerCase();
      return terms.some((term) => lower === term || lower.includes(term));
    });
    const allowedNotifs = matchedNotifs.filter((n) => {
      if (isChatExcluded({ sender: n.sender, chatId: n.threadId }, params.excludedChats)) {
        excludedCount += 1;
        return false;
      }
      return true;
    });
    if (allowedNotifs.length > 0) {
      const latest = allowedNotifs[0];
      return {
        ok: true,
        mode: 'contact',
        excludedCount,
        summaryText: `${latest.sender} last sent (${latest.timeLabel}): "${latest.preview}".`,
        items: [
          {
            sender: latest.sender,
            preview: latest.preview,
            timeLabel: latest.timeLabel,
            source: 'notification',
          },
        ],
      };
    }
    if (excludedCount > 0) {
      return {
        ok: false,
        mode: 'contact',
        excludedCount,
        summaryText: `Skipped "${q}" — blocked by Privacy Shield.`,
        items: [],
      };
    }
    return {
      ok: false,
      mode: 'contact',
      excludedCount: 0,
      summaryText: `No allowed message history found for "${q}".`,
      items: [],
    };
  }

  const target = allowedThreads[0];
  const incoming = [...target.messages].reverse().find((m) => m.sender === 'them');
  if (incoming) {
    const text =
      incoming.type === 'text'
        ? incoming.text || ''
        : incoming.caption || (incoming.type === 'voice' ? 'a voice note' : 'media');
    return {
      ok: true,
      mode: 'contact',
      excludedCount,
      summaryText: `${target.contactName} last said (${incoming.timeLabel}): "${text}".`,
      items: [
        {
          sender: target.contactName,
          preview: text,
          timeLabel: incoming.timeLabel,
          source: 'thread',
        },
      ],
    };
  }

  return {
    ok: true,
    mode: 'contact',
    excludedCount,
    summaryText: `Latest preview from ${target.contactName}: "${target.lastMessage}".`,
    items: [
      {
        sender: target.contactName,
        preview: target.lastMessage,
        timeLabel: target.timeLabel,
        source: 'thread',
      },
    ],
  };
}
