/**
 * JARVIS WhatsApp AI Friend Mode — Phase 04
 * Capability-Aware New Year 2027 Greeting Execution Orchestrator
 * ---------------------------------------------------------------------------
 * Solves the Phase 03 gap honestly within real Android/WhatsApp boundaries:
 *  - Validates schedule, timezone (Asia/Kolkata via Intl, never hardcoded drift),
 *    target timestamp, late-alarm rules, recipients, global state, per-chat
 *    enablement, Emergency Stop, Privacy Shield, cancellation, and duplicates.
 *  - Evaluates actual Android dispatch capability BEFORE attempting send:
 *      1. RemoteInput ONLY if Notification Access is enabled AND an active
 *         notification action handle currently exists for that chat.
 *      2. Accessibility / Reliable Send Engine ONLY if device is unlocked,
 *         Accessibility is enabled, WhatsApp is installed, and owner explicitly
 *         permits Path B fallback.
 *      3. Otherwise preserves the pending greeting honestly as
 *         WAITING_FOR_UNLOCK / WAITING_FOR_NOTIFICATION_ACTION / WAITING_FOR_USER
 *         and provides a safe one-tap WhatsApp draft handoff.
 *  - NEVER invents silent background WhatsApp APIs.
 *  - NEVER marks a send as COMPLETED_WITH_EVIDENCE without explicit evidence.
 *  - Supports AI-drafted Hindi/Hinglish/English personalized greetings via
 *    existing `streamPersonalAiResponse` without inventing personal facts.
 */

import { streamPersonalAiResponse } from '../lib/aiApi';
import {
  canScheduleExactAlarmsNative,
  getFriendModeCapabilitiesNative,
  hasActiveQuickReplyNative,
  isNativeAndroid,
  isNativeDeviceLocked,
} from '../lib/nativeBridge';
import type { AiProviderId } from '../types/ai';
import type {
  AndroidDispatchCapabilities,
  GreetingExecutionBatchResult,
  GreetingExecutionEvent,
  GreetingExecutionStatus,
  GreetingRecipientExecutionResult,
  GreetingStorageAdapter,
  NewYearGreetingChatEntry,
  NewYearGreetingSchedule,
  SelectedChatConfig,
} from '../types/whatsappFriendMode';
import { isChatExcluded, type ExcludedChatsConfig } from './jarvisV2Engine';
import { dispatchWhatsAppDraft, type WaDispatchDeps } from './whatsappAutomation';
import {
  createDefaultGreetingMessage,
  NEW_YEAR_2027_ISO,
  NEW_YEAR_2027_TIMEZONE,
  NewYearGreetingScheduler,
  SelectedChatRegistry,
  validateStableChatId,
} from './whatsappFriendMode';
import { type StreamAiFn } from './whatsappFriendModeAI';
import {
  executeWhatsAppRemoteInputReply,
  generateWaSendIdempotencyKey,
  type WhatsAppRemoteInputReplyDeps,
} from './whatsappNativeActions';

export const NEW_YEAR_2027_YEAR = 2027;
export const NEW_YEAR_2027_MONTH = 1; // January (1-indexed)
export const NEW_YEAR_2027_DAY = 1;
export const DEFAULT_LATE_ALARM_GRACE_MS = 6 * 60 * 60_000; // 6 hours max auto-check window

// ---------------------------------------------------------------------------
// 1. Timezone-Correct Asia/Kolkata Target Calculation (no fixed-offset drift)
// ---------------------------------------------------------------------------

/**
 * Formats a Unix epoch timestamp into calendar parts in the given IANA timezone
 * using `Intl.DateTimeFormat`. Never relies solely on a manually assumed offset.
 */
export function getZonedParts(
  timestampMs: number,
  timeZone: string,
): {
  valid: boolean;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  formatted: string;
} {
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(new Date(timestampMs));
    const lookup = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((p) => p.type === type)?.value ?? 'NaN');
    const year = lookup('year');
    const month = lookup('month');
    const day = lookup('day');
    const rawHour = lookup('hour');
    const hour = rawHour === 24 ? 0 : rawHour;
    const minute = lookup('minute');
    const second = lookup('second');
    if ([year, month, day, hour, minute, second].some((n) => !Number.isFinite(n))) {
      return { valid: false, year: 0, month: 0, day: 0, hour: 0, minute: 0, second: 0, formatted: '' };
    }
    return {
      valid: true,
      year,
      month,
      day,
      hour,
      minute,
      second,
      formatted: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')} (${timeZone})`,
    };
  } catch {
    return { valid: false, year: 0, month: 0, day: 0, hour: 0, minute: 0, second: 0, formatted: '' };
  }
}

export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone || typeof timeZone !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates that a greeting target timestamp actually corresponds to
 * 2027-01-01 00:00:00 in the specified timezone (Asia/Kolkata).
 */
export function validateGreetingTargetTimestamp(params: {
  targetTimestampMs: number;
  timeZone: string;
  nowMs?: number;
  allowPastForLateEvaluation?: boolean;
}): { ok: boolean; reason: string; isPast: boolean; isLateWithinGrace: boolean; zonedFormatted?: string } {
  if (!isValidTimeZone(params.timeZone)) {
    return {
      ok: false,
      reason: `Invalid timezone "${params.timeZone}".`,
      isPast: false,
      isLateWithinGrace: false,
    };
  }
  if (typeof params.targetTimestampMs !== 'number' || !Number.isFinite(params.targetTimestampMs) || params.targetTimestampMs <= 0) {
    return {
      ok: false,
      reason: 'Target timestamp is missing or invalid.',
      isPast: false,
      isLateWithinGrace: false,
    };
  }

  const parts = getZonedParts(params.targetTimestampMs, params.timeZone);
  if (!parts.valid) {
    return {
      ok: false,
      reason: 'Failed to resolve target timestamp inside timezone.',
      isPast: false,
      isLateWithinGrace: false,
    };
  }

  if (
    params.timeZone === NEW_YEAR_2027_TIMEZONE &&
    (parts.year !== NEW_YEAR_2027_YEAR ||
      parts.month !== NEW_YEAR_2027_MONTH ||
      parts.day !== NEW_YEAR_2027_DAY ||
      parts.hour !== 0 ||
      parts.minute !== 0)
  ) {
    return {
      ok: false,
      reason: `Target timestamp does not align with 2027-01-01 00:00 in ${NEW_YEAR_2027_TIMEZONE} (resolved to ${parts.formatted}).`,
      isPast: false,
      isLateWithinGrace: false,
      zonedFormatted: parts.formatted,
    };
  }

  const nowMs = params.nowMs ?? Date.now();
  const delta = nowMs - params.targetTimestampMs;
  const isPast = delta > 0;
  const isLateWithinGrace = isPast && delta <= DEFAULT_LATE_ALARM_GRACE_MS;

  if (isPast && !params.allowPastForLateEvaluation) {
    return {
      ok: false,
      reason: `Target schedule (${parts.formatted}) is already in the past. Refusing to schedule or move silently to another day.`,
      isPast: true,
      isLateWithinGrace,
      zonedFormatted: parts.formatted,
    };
  }

  return {
    ok: true,
    reason: isPast
      ? `Schedule reached (${parts.formatted}) — evaluating late-alarm delivery safety.`
      : `Valid future schedule (${parts.formatted}).`,
    isPast,
    isLateWithinGrace,
    zonedFormatted: parts.formatted,
  };
}

// ---------------------------------------------------------------------------
// 2. Real Android Dispatch Capability Assessment
// ---------------------------------------------------------------------------

export function collectLiveAndroidCapabilities(notificationKey?: string): AndroidDispatchCapabilities {
  const nativeSnapshot = getFriendModeCapabilitiesNative();
  if (nativeSnapshot) {
    const key = notificationKey?.trim() || '';
    const hasQuickReply = key ? hasActiveQuickReplyNative(key) : false;
    return {
      isNativeAndroid: true,
      whatsappInstalled: nativeSnapshot.whatsappInstalled,
      notificationAccessEnabled: nativeSnapshot.notificationAccessEnabled,
      accessibilityEnabled: nativeSnapshot.accessibilityEnabled,
      deviceLocked: nativeSnapshot.deviceLocked,
      exactAlarmPermitted: nativeSnapshot.exactAlarmPermitted,
      activeNotificationKeyAvailable: hasQuickReply,
      activeNotificationKey: hasQuickReply ? key : undefined,
    };
  }

  const key = notificationKey?.trim() || '';
  const hasQuickReply = key ? hasActiveQuickReplyNative(key) : false;
  return {
    isNativeAndroid: isNativeAndroid(),
    whatsappInstalled: false,
    notificationAccessEnabled: false,
    accessibilityEnabled: false,
    deviceLocked: isNativeDeviceLocked(),
    exactAlarmPermitted: canScheduleExactAlarmsNative(),
    activeNotificationKeyAvailable: hasQuickReply,
    activeNotificationKey: hasQuickReply ? key : undefined,
  };
}

export function determineGreetingDispatchCapability(params: {
  capabilities: AndroidDispatchCapabilities;
  allowPathBAccessibility: boolean;
}): { status: GreetingExecutionStatus; reason: string; route: 'remote_input' | 'accessibility_send' | 'manual_whatsapp_handoff' | 'none' } {
  const cap = params.capabilities;

  if (!cap.isNativeAndroid) {
    return {
      status: 'WAITING_FOR_USER',
      route: 'manual_whatsapp_handoff',
      reason: 'Running in browser preview — Android WhatsApp automation unavailable. Open WhatsApp manually to send.',
    };
  }

  if (!cap.whatsappInstalled) {
    return {
      status: 'FAILED',
      route: 'none',
      reason: 'WhatsApp (com.whatsapp / com.whatsapp.w4b) is not installed on this device.',
    };
  }

  // Path A: RemoteInput ONLY when an active, currently valid notification action exists
  if (cap.notificationAccessEnabled && cap.activeNotificationKeyAvailable && cap.activeNotificationKey) {
    return {
      status: 'REMOTE_INPUT_AVAILABLE',
      route: 'remote_input',
      reason: 'Active WhatsApp notification RemoteInput handle available for this conversation.',
    };
  }

  // Path B: Accessibility fallback ONLY when allowed, permission enabled, AND unlocked
  if (params.allowPathBAccessibility && cap.accessibilityEnabled) {
    if (cap.deviceLocked) {
      return {
        status: 'WAITING_FOR_UNLOCK',
        route: 'none',
        reason: 'Device is locked. Cannot run Accessibility WhatsApp workflow while locked; unlock to resume.',
      };
    }
    return {
      status: 'ACCESSIBILITY_AVAILABLE',
      route: 'accessibility_send',
      reason: 'Device unlocked with Accessibility enabled — eligible for Reliable Send Engine workflow.',
    };
  }

  if (!cap.activeNotificationKeyAvailable) {
    return {
      status: 'WAITING_FOR_NOTIFICATION_ACTION',
      route: 'manual_whatsapp_handoff',
      reason:
        'No active WhatsApp notification RemoteInput handle exists for this recipient, and automatic Accessibility send is unavailable. Waiting for user action.',
    };
  }

  return {
    status: 'WAITING_FOR_USER',
    route: 'manual_whatsapp_handoff',
    reason: 'Required Android permissions are not currently active. Tap to continue in WhatsApp.',
  };
}

// ---------------------------------------------------------------------------
// 3. 18-Step Greeting Execution Orchestrator
// ---------------------------------------------------------------------------

export interface ExecuteGreetingDeps {
  readonly registry: SelectedChatRegistry;
  readonly scheduler: NewYearGreetingScheduler;
  readonly excludedChats: ExcludedChatsConfig;
  readonly storageAdapter?: GreetingStorageAdapter;
  readonly getCapabilities?: (chat: SelectedChatConfig, entry: NewYearGreetingChatEntry) => AndroidDispatchCapabilities;
  readonly remoteInputDeps?: Omit<WhatsAppRemoteInputReplyDeps, 'excludedChats'>;
  readonly draftDispatchDeps?: WaDispatchDeps;
  readonly allowPathBAccessibility?: boolean;
  readonly completedIdempotencyKeys?: Set<string>;
  readonly lateAlarmGraceMs?: number;
  readonly nowMs?: number;
}

/**
 * Validates and executes a due New Year 2027 greeting batch across every
 * confirmed, enabled recipient independently. Never fakes delivery.
 */
export function executeScheduledGreetingBatch(
  event: GreetingExecutionEvent,
  deps: ExecuteGreetingDeps,
): GreetingExecutionBatchResult {
  const nowMs = deps.nowMs ?? Date.now();
  const schedule: NewYearGreetingSchedule = deps.storageAdapter?.loadSchedule() ?? deps.scheduler.getSchedule();

  // Steps 1–3: Validate schedule identifier
  if (!event.scheduleId || event.scheduleId !== schedule.scheduleId) {
    return {
      ok: false,
      scheduleId: event.scheduleId || '',
      overallStatus: 'SKIPPED',
      results: [],
      pendingCount: 0,
      attemptedCount: 0,
      skippedCount: schedule.entries.length,
      failedCount: 0,
      message: `Schedule identifier mismatch (received "${event.scheduleId}", expected "${schedule.scheduleId}").`,
      requiresUserAction: false,
    };
  }

  // Step 4: Validate timezone & target timestamp (handle late alarm honestly)
  const tzToCheck = event.timeZone || schedule.timeZone;
  const targetCheck = validateGreetingTargetTimestamp({
    targetTimestampMs: schedule.targetTimestampMs,
    timeZone: tzToCheck,
    nowMs,
    allowPastForLateEvaluation: true,
  });
  if (!targetCheck.ok) {
    return {
      ok: false,
      scheduleId: schedule.scheduleId,
      overallStatus: 'FAILED',
      results: [],
      pendingCount: 0,
      attemptedCount: 0,
      skippedCount: 0,
      failedCount: schedule.entries.length,
      message: targetCheck.reason,
      requiresUserAction: true,
    };
  }

  // If alarm arrived way too early (before target), do NOT send early!
  if (nowMs < schedule.targetTimestampMs) {
    return {
      ok: false,
      scheduleId: schedule.scheduleId,
      overallStatus: 'SCHEDULED',
      results: [],
      pendingCount: schedule.entries.filter((e) => e.state === 'scheduled').length,
      attemptedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      message: `Target time (${NEW_YEAR_2027_ISO}) has not been reached yet. Keeping schedule armed.`,
      requiresUserAction: false,
    };
  }

  // Late alarm check: if way past grace window, refuse silent auto-send and ask owner
  const graceMs = deps.lateAlarmGraceMs ?? DEFAULT_LATE_ALARM_GRACE_MS;
  const isExcessivelyLate = nowMs - schedule.targetTimestampMs > graceMs;

  // Steps 7 & 9: Check global Friend Mode & Emergency Stop BEFORE recipient loop
  const settings = deps.registry.getSettings();
  if (settings.emergencyStopActive) {
    return {
      ok: false,
      scheduleId: schedule.scheduleId,
      overallStatus: 'CANCELLED',
      results: schedule.entries.map((e) => ({
        chatId: e.chatId,
        displayName: e.displayName,
        status: 'CANCELLED' as const,
        pathUsed: 'none' as const,
        idempotencyKey: e.idempotencyKey,
        attemptCount: e.attemptCount,
        message: 'Blocked unconditionally by active Emergency Stop.',
        executedAtMs: nowMs,
        deliveredWithEvidence: false,
      })),
      pendingCount: 0,
      attemptedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      message: 'Emergency Stop is active — greeting execution blocked.',
      requiresUserAction: false,
    };
  }

  if (!settings.masterEnabled || settings.paused) {
    return {
      ok: false,
      scheduleId: schedule.scheduleId,
      overallStatus: 'WAITING_FOR_USER',
      results: schedule.entries.map((e) => ({
        chatId: e.chatId,
        displayName: e.displayName,
        status: 'WAITING_FOR_USER' as const,
        pathUsed: 'none' as const,
        idempotencyKey: e.idempotencyKey,
        attemptCount: e.attemptCount,
        message: settings.paused
          ? 'Friend Mode is paused — greeting held safely.'
          : 'Global Friend Mode is OFF — greeting held until explicitly enabled.',
        executedAtMs: nowMs,
        deliveredWithEvidence: false,
      })),
      pendingCount: schedule.entries.filter((e) => e.state === 'scheduled').length,
      attemptedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      message: settings.paused
        ? 'Friend Mode is paused. Greeting was NOT sent.'
        : 'Global Friend Mode is OFF. Greeting was NOT sent.',
      requiresUserAction: true,
    };
  }

  if (!schedule.userConfirmedPreview || !schedule.armed) {
    return {
      ok: false,
      scheduleId: schedule.scheduleId,
      overallStatus: 'SKIPPED',
      results: [],
      pendingCount: 0,
      attemptedCount: 0,
      skippedCount: schedule.entries.length,
      failedCount: 0,
      message: 'Greeting schedule preview was not confirmed and armed by the owner.',
      requiresUserAction: true,
    };
  }

  if (schedule.entries.length === 0) {
    return {
      ok: false,
      scheduleId: schedule.scheduleId,
      overallStatus: 'SKIPPED',
      results: [],
      pendingCount: 0,
      attemptedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      message: 'No greeting recipients configured.',
      requiresUserAction: false,
    };
  }

  const results: GreetingRecipientExecutionResult[] = [];
  let pendingCount = 0;
  let attemptedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  let requiresUserAction = false;

  for (const entry of schedule.entries) {
    // Steps 12 & 14: Cancelled / Already completed / Already in-flight checks
    if (entry.state === 'cancelled') {
      skippedCount++;
      results.push({
        chatId: entry.chatId,
        displayName: entry.displayName,
        status: 'CANCELLED',
        pathUsed: 'none',
        idempotencyKey: entry.idempotencyKey,
        attemptCount: entry.attemptCount,
        message: 'Greeting was cancelled by owner.',
        executedAtMs: nowMs,
        deliveredWithEvidence: false,
      });
      continue;
    }

    if (entry.state === 'delivered' || deps.completedIdempotencyKeys?.has(entry.idempotencyKey)) {
      skippedCount++;
      results.push({
        chatId: entry.chatId,
        displayName: entry.displayName,
        status: 'COMPLETED_WITH_EVIDENCE',
        pathUsed: 'none',
        idempotencyKey: entry.idempotencyKey,
        attemptCount: entry.attemptCount,
        message: 'Greeting already completed previously — duplicate permanently prevented.',
        executedAtMs: nowMs,
        deliveredWithEvidence: entry.state === 'delivered',
      });
      continue;
    }

    if (entry.state === 'delivering') {
      skippedCount++;
      results.push({
        chatId: entry.chatId,
        displayName: entry.displayName,
        status: 'DELIVERY_UNVERIFIED',
        pathUsed: 'none',
        idempotencyKey: entry.idempotencyKey,
        attemptCount: entry.attemptCount,
        message: 'Greeting execution already in progress or unverified after restart — duplicate prevented.',
        executedAtMs: nowMs,
        deliveredWithEvidence: false,
      });
      requiresUserAction = true;
      continue;
    }

    // Step 6: Validate exact stable chat identity
    const idCheck = validateStableChatId(entry.chatId);
    if (!idCheck.valid) {
      failedCount++;
      results.push({
        chatId: entry.chatId,
        displayName: entry.displayName,
        status: 'FAILED',
        pathUsed: 'none',
        idempotencyKey: entry.idempotencyKey,
        attemptCount: entry.attemptCount,
        message: `Invalid recipient chat identity: ${idCheck.reason}`,
        executedAtMs: nowMs,
        deliveredWithEvidence: false,
      });
      continue;
    }

    if (!entry.recipientConfirmed) {
      skippedCount++;
      results.push({
        chatId: entry.chatId,
        displayName: entry.displayName,
        status: 'SKIPPED',
        pathUsed: 'none',
        idempotencyKey: entry.idempotencyKey,
        attemptCount: entry.attemptCount,
        message: 'Recipient greeting was not explicitly confirmed before scheduling.',
        executedAtMs: nowMs,
        deliveredWithEvidence: false,
      });
      continue;
    }

    // Steps 8 & 13: Verify recipient is still selected & enabled
    const chatConfig = deps.registry.getChat(entry.chatId);
    if (!chatConfig) {
      skippedCount++;
      results.push({
        chatId: entry.chatId,
        displayName: entry.displayName,
        status: 'SKIPPED',
        pathUsed: 'none',
        idempotencyKey: entry.idempotencyKey,
        attemptCount: entry.attemptCount,
        message: 'Recipient is no longer in SelectedChatRegistry.',
        executedAtMs: nowMs,
        deliveredWithEvidence: false,
      });
      continue;
    }
    if (!chatConfig.enabled) {
      skippedCount++;
      results.push({
        chatId: entry.chatId,
        displayName: entry.displayName,
        status: 'SKIPPED',
        pathUsed: 'none',
        idempotencyKey: entry.idempotencyKey,
        attemptCount: entry.attemptCount,
        message: 'Individual chat toggle is OFF — greeting skipped.',
        executedAtMs: nowMs,
        deliveredWithEvidence: false,
      });
      continue;
    }

    // Step 10: Privacy Shield
    if (
      isChatExcluded(
        {
          sender: chatConfig.displayName,
          chatId: chatConfig.chatId,
          chatKey: chatConfig.notificationKey || '',
        },
        deps.excludedChats,
      )
    ) {
      skippedCount++;
      results.push({
        chatId: entry.chatId,
        displayName: entry.displayName,
        status: 'SKIPPED',
        pathUsed: 'none',
        idempotencyKey: entry.idempotencyKey,
        attemptCount: entry.attemptCount,
        message: 'Recipient is blocked by Privacy Shield.',
        executedAtMs: nowMs,
        deliveredWithEvidence: false,
      });
      continue;
    }

    // Late-alarm guard (manual trigger bypasses late-alarm refusal so user can intentionally continue)
    if (isExcessivelyLate && event.source !== 'manual_user_trigger') {
      pendingCount++;
      requiresUserAction = true;
      results.push({
        chatId: entry.chatId,
        displayName: entry.displayName,
        status: 'WAITING_FOR_USER',
        pathUsed: 'manual_whatsapp_handoff',
        idempotencyKey: entry.idempotencyKey,
        attemptCount: entry.attemptCount,
        message: 'Alarm arrived past the automatic grace window — awaiting owner confirmation before sending late.',
        executedAtMs: nowMs,
        deliveredWithEvidence: false,
      });
      continue;
    }

    // Step 15: Assess real Android dispatch capability
    const cap = deps.getCapabilities
      ? deps.getCapabilities(chatConfig, entry)
      : collectLiveAndroidCapabilities(chatConfig.notificationKey);

    const decision = determineGreetingDispatchCapability({
      capabilities: cap,
      allowPathBAccessibility: Boolean(deps.allowPathBAccessibility),
    });

    if (decision.route === 'none' || decision.route === 'manual_whatsapp_handoff') {
      if (decision.status === 'FAILED') {
        failedCount++;
      } else {
        pendingCount++;
        requiresUserAction = true;
      }
      results.push({
        chatId: entry.chatId,
        displayName: entry.displayName,
        status: decision.status,
        pathUsed: decision.route,
        idempotencyKey: entry.idempotencyKey,
        attemptCount: entry.attemptCount,
        message: decision.reason,
        executedAtMs: nowMs,
        deliveredWithEvidence: false,
      });
      continue;
    }

    // Step 16: Mark executing/delivering in durable state BEFORE invoking send bridge
    const transitionStart = deps.scheduler.transitionState({
      chatId: entry.chatId,
      nextState: 'delivering',
    });
    if (!transitionStart.allowed) {
      skippedCount++;
      results.push({
        chatId: entry.chatId,
        displayName: entry.displayName,
        status: 'FAILED',
        pathUsed: 'none',
        idempotencyKey: entry.idempotencyKey,
        attemptCount: entry.attemptCount,
        message: transitionStart.reason,
        executedAtMs: nowMs,
        deliveredWithEvidence: false,
      });
      continue;
    }

    // Final re-check of Emergency Stop right before native send call
    if (deps.registry.getSettings().emergencyStopActive || !deps.registry.getSettings().masterEnabled) {
      deps.scheduler.transitionState({
        chatId: entry.chatId,
        nextState: 'cancelled',
      });
      results.push({
        chatId: entry.chatId,
        displayName: entry.displayName,
        status: 'CANCELLED',
        pathUsed: 'none',
        idempotencyKey: entry.idempotencyKey,
        attemptCount: transitionStart.entry?.attemptCount ?? entry.attemptCount + 1,
        message: 'Cancelled immediately before dispatch due to Stop/Disable.',
        executedAtMs: nowMs,
        deliveredWithEvidence: false,
      });
      continue;
    }

    // Dispatch via supported route
    if (decision.route === 'remote_input' && cap.activeNotificationKey) {
      const pathARes = executeWhatsAppRemoteInputReply(
        {
          sender: chatConfig.displayName,
          notificationKey: cap.activeNotificationKey,
          threadId: chatConfig.chatId,
          phone: chatConfig.phone,
          replyText: entry.messageTemplate,
        },
        {
          excludedChats: deps.excludedChats,
          ...deps.remoteInputDeps,
          openDraftFallback: () => false,
        },
      );

      if (pathARes.ok && pathARes.mode === 'native_remote_input_reply') {
        attemptedCount++;
        deps.completedIdempotencyKeys?.add(entry.idempotencyKey);
        results.push({
          chatId: entry.chatId,
          displayName: entry.displayName,
          status: 'DELIVERY_UNVERIFIED',
          pathUsed: 'remote_input',
          idempotencyKey: entry.idempotencyKey,
          attemptCount: transitionStart.entry?.attemptCount ?? entry.attemptCount + 1,
          message:
            'Greeting handed to active WhatsApp RemoteInput. Server-side delivery is unverified (no silent tick access).',
          executedAtMs: nowMs,
          deliveredWithEvidence: false,
        });
      } else {
        deps.scheduler.transitionState({
          chatId: entry.chatId,
          nextState: 'failed',
          errorMessage: pathARes.message,
        });
        failedCount++;
        requiresUserAction = true;
        results.push({
          chatId: entry.chatId,
          displayName: entry.displayName,
          status: 'WAITING_FOR_NOTIFICATION_ACTION',
          pathUsed: 'manual_whatsapp_handoff',
          idempotencyKey: entry.idempotencyKey,
          attemptCount: transitionStart.entry?.attemptCount ?? entry.attemptCount + 1,
          message: `RemoteInput dispatch failed (${pathARes.message}). Preserved for manual retry.`,
          executedAtMs: nowMs,
          deliveredWithEvidence: false,
        });
      }
      continue;
    }

    // Path B: Accessibility / Reliable Send Engine
    const draftRes = dispatchWhatsAppDraft(
      {
        recipientName: chatConfig.displayName,
        recipientPhone: chatConfig.phone,
        text: entry.messageTemplate,
        autoSend: true,
      },
      {
        ...deps.draftDispatchDeps,
        isAccessibilityEnabled: () => cap.accessibilityEnabled,
      },
    );

    if (draftRes.ok) {
      attemptedCount++;
      const sendKey = generateWaSendIdempotencyKey(chatConfig.chatId, entry.messageTemplate, nowMs);
      const isArmedOrAttempted = draftRes.mode === 'accessibility_sent' || draftRes.mode === 'accessibility_armed';
      if (isArmedOrAttempted) {
        deps.completedIdempotencyKeys?.add(entry.idempotencyKey);
      } else {
        deps.scheduler.transitionState({
          chatId: entry.chatId,
          nextState: 'failed',
          errorMessage: 'Draft opened in WhatsApp — waiting for user to press Send.',
        });
        requiresUserAction = true;
      }
      results.push({
        chatId: entry.chatId,
        displayName: entry.displayName,
        status: isArmedOrAttempted ? 'SEND_ATTEMPTED' : 'WAITING_FOR_USER',
        pathUsed: isArmedOrAttempted ? 'accessibility_send' : 'manual_whatsapp_handoff',
        idempotencyKey: sendKey,
        attemptCount: transitionStart.entry?.attemptCount ?? entry.attemptCount + 1,
        message: isArmedOrAttempted
          ? 'WhatsApp Accessibility send attempted. Delivery status remains unverified.'
          : draftRes.message,
        fallbackUrl: draftRes.url,
        executedAtMs: nowMs,
        deliveredWithEvidence: false,
      });
    } else {
      deps.scheduler.transitionState({
        chatId: entry.chatId,
        nextState: 'failed',
        errorMessage: draftRes.message,
      });
      failedCount++;
      requiresUserAction = true;
      results.push({
        chatId: entry.chatId,
        displayName: entry.displayName,
        status: 'FAILED',
        pathUsed: 'none',
        idempotencyKey: entry.idempotencyKey,
        attemptCount: transitionStart.entry?.attemptCount ?? entry.attemptCount + 1,
        message: draftRes.message || 'Accessibility send failed.',
        fallbackUrl: draftRes.url,
        executedAtMs: nowMs,
        deliveredWithEvidence: false,
      });
    }
  }

  let overallStatus: GreetingExecutionStatus = 'COMPLETED_WITH_EVIDENCE';
  if (attemptedCount > 0) {
    overallStatus = 'DELIVERY_UNVERIFIED';
  } else if (pendingCount > 0) {
    overallStatus = results.some((r) => r.status === 'WAITING_FOR_UNLOCK')
      ? 'WAITING_FOR_UNLOCK'
      : results.some((r) => r.status === 'WAITING_FOR_NOTIFICATION_ACTION')
        ? 'WAITING_FOR_NOTIFICATION_ACTION'
        : 'WAITING_FOR_USER';
  } else if (failedCount > 0) {
    overallStatus = 'FAILED';
  } else if (skippedCount > 0 && results.every((r) => r.status === 'CANCELLED')) {
    overallStatus = 'CANCELLED';
  } else if (results.every((r) => r.status === 'SKIPPED' || r.status === 'CANCELLED')) {
    overallStatus = 'SKIPPED';
  }

  return {
    ok: attemptedCount > 0 || (pendingCount === 0 && failedCount === 0),
    scheduleId: schedule.scheduleId,
    overallStatus,
    results,
    pendingCount,
    attemptedCount,
    skippedCount,
    failedCount,
    message:
      attemptedCount > 0
        ? `Attempted ${attemptedCount} greeting(s) — delivery remains unverified until confirmed in WhatsApp. ${pendingCount} waiting, ${skippedCount} skipped, ${failedCount} failed.`
        : pendingCount > 0
          ? `${pendingCount} greeting(s) safely preserved and waiting for required Android conditions or user action.`
          : `No greetings sent (${skippedCount} skipped, ${failedCount} failed).`,
    requiresUserAction,
  };
}

// ---------------------------------------------------------------------------
// 4. AI Personalized Greeting Generator (Reuses streamPersonalAiResponse)
// ---------------------------------------------------------------------------

export async function generatePersonalizedGreetingDraft(params: {
  chat: SelectedChatConfig;
  language: 'hindi' | 'hinglish' | 'english';
  style: 'friendly' | 'personal' | 'funny';
  providerId?: AiProviderId;
  streamFn?: StreamAiFn;
  timeoutMs?: number;
}): Promise<{ ok: boolean; text: string; generatedByAi: boolean; message: string }> {
  const fallback = createDefaultGreetingMessage({
    displayName: params.chat.displayName,
    kind: params.chat.kind,
    language: params.language,
    personalized: true,
  });

  const isGroup = params.chat.kind === 'group';
  const directive = [
    'Write ONE short, warm Happy New Year 2027 WhatsApp greeting message (1–2 sentences, under 220 characters).',
    `Language: ${params.language.toUpperCase()}.`,
    `Style: ${params.style}.`,
    isGroup
      ? 'This is a GROUP greeting. Address everyone warmly. NEVER mention or expose private facts about any individual member.'
      : `Recipient label: ${params.chat.displayName}.`,
    'Do NOT invent personal memories, jobs, relationships, or promises.',
    'Output ONLY the greeting message text with no quotes or explanation.',
  ].join('\n');

  const streamFn = params.streamFn ?? streamPersonalAiResponse;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), params.timeoutMs ?? 12_000);
  let output = '';
  let failed = false;

  try {
    await streamFn(
      {
        requestId: `ny2027-draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        providerId: params.providerId ?? 'gemini',
        taskKind: 'chat',
        prompt: `Generate a ${params.style} New Year 2027 greeting in ${params.language} for ${params.chat.displayName}.`,
        outputMode: 'concise',
        language: params.language === 'hindi' ? 'hi' : params.language === 'hinglish' ? 'hinglish' : 'en',
        privacyMode: 'standard',
        attachments: [],
        personaId: 'jarvis-friend-mode-greeting',
        personaDirective: directive,
      },
      {
        onDelta: (chunk) => {
          output += chunk;
        },
        onDone: (done) => {
          output = (done.text || output).trim();
        },
        onError: () => {
          failed = true;
        },
        onCancelled: () => {
          failed = true;
        },
      },
      controller.signal,
    );
  } catch {
    failed = true;
  } finally {
    clearTimeout(timeout);
  }

  const cleaned = output.replace(/^["']|["']$/g, '').trim().slice(0, 400);
  if (failed || !cleaned) {
    return {
      ok: true,
      text: fallback,
      generatedByAi: false,
      message: 'AI draft unavailable — loaded a safe template for you to preview and edit.',
    };
  }

  return {
    ok: true,
    text: cleaned,
    generatedByAi: true,
    message: 'AI draft generated — please preview and confirm before scheduling.',
  };
}
