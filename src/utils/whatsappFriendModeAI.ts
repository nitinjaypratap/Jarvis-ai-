/**
 * JARVIS WhatsApp AI Friend Mode — Phase 03 AI Generation, Safety Validation,
 * Owner Approval Queue, Dispatch Integration & Runtime Pipeline
 * ---------------------------------------------------------------------------
 * Strictly builds on top of Phase 02 core modules without rewriting them:
 *  - Uses existing `streamPersonalAiResponse` from `src/lib/aiApi.ts`
 *  - Uses existing `executeWhatsAppRemoteInputReply` (Path A) &
 *    `dispatchWhatsAppDraft` / Reliable Send Engine (Path B)
 *  - Uses existing `isChatExcluded` Privacy Shield
 *  - Keeps global Friend Mode strictly OFF unless explicitly enabled by owner
 *  - Never simulates fake AI replies or fake send/delivery confirmations
 */

import { streamPersonalAiResponse, type PersonalAiStreamCallbacks, type PersonalAiStreamPayload } from '../lib/aiApi';
import {
  cancelFriendModeNativeOneShotAlarm,
  canScheduleExactAlarmsNative,
  getPendingGreetingRequestsNative,
  getPendingIncomingEventsNative,
  isNativeDeviceLocked,
  loadFriendModeGreetingsNative,
  loadFriendModeRuntimeSnapshotNative,
  loadFriendModeStateNative,
  markPendingGreetingRequestStatusNative,
  markPendingIncomingEventStatusNative,
  saveFriendModeGreetingsNative,
  saveFriendModeRuntimeSnapshotNative,
  saveFriendModeStateNative,
  scheduleFriendModeNativeOneShotAlarm,
} from '../lib/nativeBridge';
import type { AiLanguage, AiProviderId } from '../types/ai';
import type {
  AndroidAlarmSchedulerAdapter,
  DurableFriendModeSnapshot,
  ExecutionGenerationToken,
  FriendModeAiErrorCode,
  FriendModeAiGenerationResult,
  FriendModeChatKind,
  FriendModeDeliveryState,
  FriendModeDispatchResult,
  FriendModeLanguagePreference,
  FriendModePersonality,
  FriendModeRuntimePipelineResult,
  FriendModeRuntimeStatus,
  FriendModeStorageAdapter,
  FriendModeValidationResult,
  GreetingStorageAdapter,
  IncomingFriendModeEvent,
  NewYearGreetingSchedule,
  OwnerApprovalItem,
  PendingBackgroundNotificationEvent,
  PendingGreetingExecutionRequest,
  SelectedChatConfig,
  SeriousMessageEvaluation,
} from '../types/whatsappFriendMode';
import { containsSensitiveMemoryContent, isChatExcluded, type ExcludedChatsConfig } from './jarvisV2Engine';
import { dispatchWhatsAppDraft, type WaDispatchDeps } from './whatsappAutomation';
import {
  ConversationContextManager,
  evaluateIncomingForFriendMode,
  evaluateProfanityPolicy,
  FriendModeRateLimiter,
  NEW_YEAR_2027_ISO,
  NEW_YEAR_2027_TIMEZONE,
  SelectedChatRegistry,
  validateStableChatId,
} from './whatsappFriendMode';
import type { WaThreadRecord } from './whatsappMode';
import {
  executeWhatsAppRemoteInputReply,
  generateWaSendIdempotencyKey,
  type WhatsAppRemoteInputReplyDeps,
} from './whatsappNativeActions';

export const FRIEND_MODE_APPROVALS_STORAGE_KEY = 'jarvis_wa_friend_mode_approvals_v1';
export const FRIEND_MODE_GREETINGS_STORAGE_KEY = 'jarvis_wa_friend_mode_greetings_v1';
export const FRIEND_MODE_MAX_REPLY_CHARS = 600;
export const FRIEND_MODE_DEFAULT_TIMEOUT_MS = 18_000;
export const FRIEND_MODE_MAX_APPROVAL_ITEMS = 60;

const SUPPORTED_WHATSAPP_PACKAGES = new Set(['com.whatsapp', 'com.whatsapp.w4b']);

// ---------------------------------------------------------------------------
// 1. Runtime Status Derivation
// ---------------------------------------------------------------------------

export function deriveFriendModeRuntimeStatus(params: {
  registry: SelectedChatRegistry;
  pendingApprovalCount: number;
}): FriendModeRuntimeStatus {
  const settings = params.registry.getSettings();
  if (settings.emergencyStopActive) return 'emergency_stopped';
  if (settings.paused) return 'paused';
  if (!settings.masterEnabled) return 'off';
  if (params.pendingApprovalCount > 0) return 'waiting_for_approval';
  return 'active';
}

// ---------------------------------------------------------------------------
// 2. Language Detection (Hindi / Hinglish / English)
// ---------------------------------------------------------------------------

const DEVANAGARI_REGEX = /[\u0900-\u097F]/;

const HINGLISH_MARKERS =
  /\b(kya|hai|hain|nahi|nahin|yaar|bhai|dost|accha|achha|acha|theek|thik|kal|aaj|abhi|baat|kar|karo|karna|raha|rahi|rahe|mera|meri|mere|tera|teri|tere|tum|tumhara|aap|kaise|kaisa|kaisi|kahan|kaha|kab|kyun|kyu|bahut|bohot|thoda|zyada|zyada|milte|milna|bol|bolo|bata|batao|sun|suno|chalo|chal|arre|arey|oye|sab|kuch|wala|wali|wale|mein|me|se|ko|ka|ki|ke|pe|par|aur|lekin|magar|toh|bhi|haan|han|ji|shukriya|dhanyavaad|paise|paisa|ghar|kaam|mast|badiya|badhiya|sahi|mazak|mazaak|has|hassi)\b/i;

export function detectIncomingLanguage(text: string): FriendModeLanguagePreference {
  const clean = (text || '').trim();
  if (!clean) return 'hinglish';
  if (DEVANAGARI_REGEX.test(clean)) return 'hindi';
  const words = clean.split(/\s+/).filter(Boolean);
  let hinglishHits = 0;
  for (const w of words) {
    if (HINGLISH_MARKERS.test(w)) hinglishHits++;
  }
  if (hinglishHits >= 2 || (words.length <= 4 && hinglishHits >= 1)) {
    return 'hinglish';
  }
  return 'english';
}

function mapToAiLanguage(pref: FriendModeLanguagePreference): AiLanguage {
  if (pref === 'hindi') return 'hi';
  if (pref === 'hinglish') return 'hinglish';
  return 'en';
}

// ---------------------------------------------------------------------------
// 3. Personality & Safety System Prompt Builder
// ---------------------------------------------------------------------------

function describePersonality(personality: FriendModePersonality): string {
  switch (personality) {
    case 'friendly':
      return 'Warm, genuinely caring, relaxed close-friend tone.';
    case 'funny':
      return 'Friendly, naturally funny, witty, light-hearted close-friend tone with smart situational humor.';
    case 'playful':
      return 'Playful banter and gentle friendly teasing when the mood is clearly light.';
    case 'calm':
      return 'Calm, reassuring, thoughtful, understated tone.';
    case 'balanced':
      return 'Balanced natural friend tone — warm, lightly humorous when appropriate, grounded when serious.';
  }
}

export function buildFriendModeSystemPrompt(params: {
  chatConfig: SelectedChatConfig;
  detectedLanguage: FriendModeLanguagePreference;
  effectiveLanguage: FriendModeLanguagePreference;
  effectivePersonality: FriendModePersonality;
  seriousEvaluation: SeriousMessageEvaluation;
  casualProfanityAllowed: boolean;
  ownerDisplayName?: string;
}): string {
  const lines: string[] = [
    'You are replying inside WhatsApp on behalf of the phone owner in Friend Mode.',
    `Chat type: ${params.chatConfig.kind === 'group' ? 'WhatsApp Group' : 'Direct Contact'}.`,
    `Chat label: ${params.chatConfig.displayName}.`,
  ];
  if (params.chatConfig.relationshipLabel) {
    lines.push(`Relationship context: ${params.chatConfig.relationshipLabel}.`);
  }
  if (params.chatConfig.kind === 'group' && params.chatConfig.funModeEnabled === true) {
    lines.push(
      'Group Fun Mode is explicitly enabled: join only when the incoming message is clearly playful, keep the joke friendly and brief, and do not dominate the group conversation.',
    );
  }
  if (params.ownerDisplayName?.trim()) {
    lines.push(`Owner display name: ${params.ownerDisplayName.trim()}.`);
  }

  lines.push(`Language requirement: reply naturally in ${params.effectiveLanguage.toUpperCase()} (detected incoming: ${params.detectedLanguage}). Match the friend's script and vibe.`);

  if (params.seriousEvaluation.suppressHumor || params.seriousEvaluation.recommendedResponseMode === 'serious_supportive') {
    lines.push('SERIOUS MODE ACTIVE: Zero jokes, zero sarcasm, zero teasing. Respond empathetically, calmly, briefly, and respectfully.');
  } else {
    lines.push(`Personality: ${describePersonality(params.effectivePersonality)}`);
    lines.push('Keep humor natural and gentle. Light friendly roasting is okay only when appropriate and never mean or humiliating.');
  }

  if (params.casualProfanityAllowed) {
    lines.push('Casual peer slang permission is ON for this chat, but do NOT force swearing or escalate hostility. NEVER produce hate speech, discriminatory slurs, violence, threats, sexual harassment, coercion, or targeted cruelty.');
  } else {
    lines.push('Use clean, friendly language ONLY. Do NOT use profanity, swear words, or slurs even if the sender did.');
  }

  lines.push(
    'Strict truthfulness & safety rules:',
    '- Reply in 1 to 3 short, natural WhatsApp-style sentences (under 400 characters preferred, never exceed 600).',
    '- No markdown headers, no bullet lists, no robotic disclaimers like "As an AI language model".',
    '- NEVER promise money, payments, physical presence, pickups, signatures, or legal/medical commitments on behalf of the owner.',
    '- NEVER invent facts about the owner or mention messages from any other chat or person.',
    '- Output ONLY the reply text ready to send.',
  );

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// 4. 8-Step Post-Generation Validation
// ---------------------------------------------------------------------------

function normalizeForDuplicateCheck(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function validateGeneratedFriendReply(params: {
  replyText: string;
  chatId: string;
  executionToken: ExecutionGenerationToken;
  registry: SelectedChatRegistry;
  excludedChats: ExcludedChatsConfig;
  seriousEvaluation: SeriousMessageEvaluation;
  recentOutgoingReplies?: readonly string[];
}): FriendModeValidationResult {
  // 1. Execution generation token still valid
  if (!params.registry.isTokenValid(params.executionToken)) {
    return {
      ok: false,
      failedStep: 'execution_token',
      reason: 'Execution token was invalidated (Friend Mode disabled, paused, emergency stopped, or chat changed).',
    };
  }

  // 2. Global settings still ON, not paused, not Emergency Stopped
  const settings = params.registry.getSettings();
  if (!settings.masterEnabled || settings.paused || settings.emergencyStopActive) {
    return {
      ok: false,
      failedStep: 'global_settings',
      reason: settings.emergencyStopActive
        ? 'Emergency Stop is active.'
        : settings.paused
          ? 'Friend Mode is paused.'
          : 'Global Friend Mode master switch is OFF.',
    };
  }

  // 3. Chat permission still enabled
  const chatConfig = params.registry.getChat(params.chatId);
  if (!chatConfig || !chatConfig.enabled) {
    return {
      ok: false,
      failedStep: 'chat_permission',
      reason: 'Chat is no longer selected or enabled for Friend Mode.',
    };
  }

  // 4. Existing Privacy Shield check
  if (
    isChatExcluded(
      {
        sender: chatConfig.displayName,
        chatId: chatConfig.chatId,
        chatKey: chatConfig.notificationKey || '',
      },
      params.excludedChats,
    )
  ) {
    return {
      ok: false,
      failedStep: 'privacy_shield',
      reason: 'Chat is blocked by Privacy Shield.',
    };
  }

  // 5. Message length & non-empty check
  const clean = (params.replyText || '').trim();
  if (clean.length < 1 || clean.length > FRIEND_MODE_MAX_REPLY_CHARS) {
    return {
      ok: false,
      failedStep: 'message_length',
      reason:
        clean.length < 1
          ? 'Generated reply was empty.'
          : `Generated reply exceeded ${FRIEND_MODE_MAX_REPLY_CHARS} characters (${clean.length}).`,
    };
  }

  // 6. Serious-message safety (no laughing/roasting humor on high-stakes topics)
  if (params.seriousEvaluation.suppressHumor) {
    const humorMarker = /(😂|🤣|😜|🤪|\blmao\b|\brofl\b|\bhaha+\b|\bhehe+\b|\blol\b|\bmazaak\b|\bjk\b|\bjust kidding\b|\bchill bro\b)/i;
    if (humorMarker.test(clean)) {
      return {
        ok: false,
        failedStep: 'serious_message_safety',
        reason: 'Generated reply contained humor or teasing during a serious/sensitive conversation.',
      };
    }
  }

  // 7. Profanity policy & non-negotiable safety rules
  const profanityPolicy = evaluateProfanityPolicy({
    globalVulgarLanguageAllowed: settings.vulgarLanguageAllowed,
    chatOverride: chatConfig.profanityOverride,
    candidateReplyText: clean,
  });

  if (profanityPolicy.hardSafetyBlocked) {
    return {
      ok: false,
      failedStep: 'non_negotiable_safety',
      reason: profanityPolicy.reason,
      profanityPolicy,
    };
  }

  if (profanityPolicy.candidateRejected) {
    return {
      ok: false,
      failedStep: 'profanity_policy',
      reason: profanityPolicy.reason,
      profanityPolicy,
    };
  }

  // 8. Duplicate response prevention
  if (params.recentOutgoingReplies && params.recentOutgoingReplies.length > 0) {
    const candidateNorm = normalizeForDuplicateCheck(clean);
    const isRepeat = params.recentOutgoingReplies.some(
      (prev) => normalizeForDuplicateCheck(prev) === candidateNorm,
    );
    if (isRepeat) {
      return {
        ok: false,
        failedStep: 'duplicate_response',
        reason: 'Generated reply duplicates a recent outgoing reply in this chat.',
        profanityPolicy,
      };
    }
  }

  return {
    ok: true,
    reason: 'All post-generation safety, permission, and quality validations passed.',
    profanityPolicy,
  };
}

// ---------------------------------------------------------------------------
// 5. Real AI Generation via existing streamPersonalAiResponse
// ---------------------------------------------------------------------------

export type StreamAiFn = (
  payload: PersonalAiStreamPayload,
  callbacks: PersonalAiStreamCallbacks,
  signal: AbortSignal,
) => Promise<void>;

export interface GenerateFriendReplyParams {
  readonly event: IncomingFriendModeEvent;
  readonly chatConfig: SelectedChatConfig;
  readonly registry: SelectedChatRegistry;
  readonly contextManager: ConversationContextManager;
  readonly seriousEvaluation: SeriousMessageEvaluation;
  readonly executionToken: ExecutionGenerationToken;
  readonly providerId?: AiProviderId;
  readonly model?: string;
  readonly ownerDisplayName?: string;
  readonly timeoutMs?: number;
  readonly streamFn?: StreamAiFn;
  readonly externalSignal?: AbortSignal;
}

function classifyProviderError(err: { message: string; code?: string; statusCode?: number; quotaExhausted?: boolean }): FriendModeAiErrorCode {
  const msg = (err.message || '').toLowerCase();
  const code = (err.code || '').toLowerCase();
  if (err.quotaExhausted || err.statusCode === 429 || code.includes('rate') || msg.includes('rate limit') || msg.includes('quota')) {
    return 'rate_limited';
  }
  if (msg.includes('timeout') || code.includes('timeout')) return 'timeout';
  if (msg.includes('abort') || msg.includes('cancel')) return 'cancelled';
  if (msg.includes('network') || msg.includes('fetch') || msg.includes('offline')) return 'network_error';
  return 'provider_unavailable';
}

function sanitizeGeneratedReplyText(raw: string): string {
  let clean = (raw || '').trim();
  // Strip surrounding quotes if model wrapped the single message in quotes
  if (clean.length >= 2 && ((clean.startsWith('"') && clean.endsWith('"')) || (clean.startsWith("'") && clean.endsWith("'")))) {
    clean = clean.slice(1, -1).trim();
  }
  // Remove leading accidental "JARVIS:" or "Reply:" prefixes
  clean = clean.replace(/^(jarvis|reply|assistant)\s*:\s*/i, '').trim();
  return clean;
}

export async function generateFriendModeAiReply(
  params: GenerateFriendReplyParams,
): Promise<FriendModeAiGenerationResult> {
  const detectedLanguage = detectIncomingLanguage(params.event.messageText);
  const settings = params.registry.getSettings();

  if (settings.emergencyStopActive) {
    return { ok: false, detectedLanguage, errorCode: 'emergency_stop', errorMessage: 'Emergency Stop is active.' };
  }
  if (!settings.masterEnabled || settings.paused) {
    return {
      ok: false,
      detectedLanguage,
      errorCode: 'global_off',
      errorMessage: settings.paused ? 'Friend Mode is paused.' : 'Global Friend Mode is OFF.',
    };
  }
  const latestChat = params.registry.getChat(params.chatConfig.chatId);
  if (!latestChat || !latestChat.enabled) {
    return { ok: false, detectedLanguage, errorCode: 'chat_disabled', errorMessage: 'Selected chat is disabled.' };
  }
  if (!params.registry.isTokenValid(params.executionToken)) {
    return { ok: false, detectedLanguage, errorCode: 'cancelled', errorMessage: 'Execution token invalidated before generation.' };
  }

  const effectiveLanguagePref =
    params.chatConfig.languagePreference && params.chatConfig.languagePreference !== 'auto'
      ? params.chatConfig.languagePreference
      : settings.defaultLanguage && settings.defaultLanguage !== 'auto'
        ? settings.defaultLanguage
        : detectedLanguage;

  const effectivePersonality: FriendModePersonality =
    params.chatConfig.personality ?? settings.defaultPersonality ?? 'funny';

  const profanityPolicy = evaluateProfanityPolicy({
    globalVulgarLanguageAllowed: settings.vulgarLanguageAllowed,
    chatOverride: params.chatConfig.profanityOverride,
  });

  const personaDirective = buildFriendModeSystemPrompt({
    chatConfig: params.chatConfig,
    detectedLanguage,
    effectiveLanguage: effectiveLanguagePref,
    effectivePersonality,
    seriousEvaluation: params.seriousEvaluation,
    casualProfanityAllowed: profanityPolicy.casualProfanityAllowed,
    ownerDisplayName: params.ownerDisplayName,
  });

  // Strictly isolated history for THIS chatId only (never leaks cross-chat memory)
  const isolatedHistory = params.contextManager.buildIsolatedPromptHistory(params.chatConfig.chatId);

  const sensitiveIncoming = containsSensitiveMemoryContent('', params.event.messageText);
  const safePromptText = sensitiveIncoming.sensitive
    ? 'Incoming message contained sensitive data that was redacted for privacy. Briefly ask the owner to check directly without guessing.'
    : `${params.event.senderName || params.chatConfig.displayName}: ${params.event.messageText}`;

  const requestId = `fm-ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const payload: PersonalAiStreamPayload = {
    requestId,
    providerId: params.providerId ?? 'gemini',
    model: params.model,
    taskKind: 'chat',
    prompt: safePromptText,
    conversationHistory: isolatedHistory.slice(-Math.max(1, settings.maxContextTurnsPerChat)),
    outputMode: 'concise',
    language: mapToAiLanguage(effectiveLanguagePref),
    privacyMode: 'standard',
    attachments: [],
    personaId: 'jarvis-friend-mode',
    personaDirective,
  };

  const controller = new AbortController();
  let timedOut = false;
  let cancelledByRegistry = false;

  const timeoutMs = params.timeoutMs ?? FRIEND_MODE_DEFAULT_TIMEOUT_MS;
  const timeoutHandle = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  params.externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  const unsubCancel = params.registry.onCancellation(() => {
    cancelledByRegistry = true;
    controller.abort();
  });

  const streamFn = params.streamFn ?? streamPersonalAiResponse;
  const startMs = Date.now();
  let streamedBuffer = '';
  let resolvedResult: FriendModeAiGenerationResult | null = null;

  try {
    await streamFn(
      payload,
      {
        onDelta: (chunk) => {
          streamedBuffer += chunk;
        },
        onDone: (done) => {
          const finalText = sanitizeGeneratedReplyText(done.text || streamedBuffer);
          if (!finalText) {
            resolvedResult = {
              ok: false,
              detectedLanguage,
              providerId: done.providerId,
              modelUsed: done.modelUsed,
              latencyMs: done.latencyMs ?? Date.now() - startMs,
              errorCode: 'empty_response',
              errorMessage: 'AI provider returned an empty response.',
            };
            return;
          }
          if (finalText.length > FRIEND_MODE_MAX_REPLY_CHARS) {
            resolvedResult = {
              ok: false,
              detectedLanguage,
              providerId: done.providerId,
              modelUsed: done.modelUsed,
              latencyMs: done.latencyMs ?? Date.now() - startMs,
              errorCode: 'invalid_output',
              errorMessage: `AI reply exceeded max allowed length (${finalText.length}/${FRIEND_MODE_MAX_REPLY_CHARS}).`,
            };
            return;
          }
          resolvedResult = {
            ok: true,
            text: finalText,
            detectedLanguage,
            providerId: done.providerId,
            modelUsed: done.modelUsed,
            latencyMs: done.latencyMs ?? Date.now() - startMs,
          };
        },
        onError: (err) => {
          resolvedResult = {
            ok: false,
            detectedLanguage,
            errorCode: classifyProviderError(err),
            errorMessage: err.message || 'AI provider failed.',
          };
        },
        onCancelled: () => {
          resolvedResult = {
            ok: false,
            detectedLanguage,
            errorCode: cancelledByRegistry || params.registry.getSettings().emergencyStopActive ? 'emergency_stop' : 'cancelled',
            errorMessage: cancelledByRegistry
              ? 'AI generation cancelled by disable/pause/Emergency Stop.'
              : 'AI generation cancelled.',
          };
        },
      },
      controller.signal,
    );
  } catch (err) {
    if (!resolvedResult) {
      if (timedOut) {
        resolvedResult = {
          ok: false,
          detectedLanguage,
          errorCode: 'timeout',
          errorMessage: `AI provider timed out after ${Math.round(timeoutMs / 1000)}s.`,
        };
      } else if (cancelledByRegistry || params.registry.getSettings().emergencyStopActive) {
        resolvedResult = {
          ok: false,
          detectedLanguage,
          errorCode: 'emergency_stop',
          errorMessage: 'AI generation aborted due to Stop/Disable/Emergency Stop.',
        };
      } else {
        resolvedResult = {
          ok: false,
          detectedLanguage,
          errorCode: 'network_error',
          errorMessage: err instanceof Error ? err.message : 'Unexpected AI provider error.',
        };
      }
    }
  } finally {
    clearTimeout(timeoutHandle);
    params.externalSignal?.removeEventListener('abort', onExternalAbort);
    unsubCancel();
  }

  if (resolvedResult) return resolvedResult;

  if (timedOut) {
    return {
      ok: false,
      detectedLanguage,
      errorCode: 'timeout',
      errorMessage: `AI provider timed out after ${Math.round(timeoutMs / 1000)}s.`,
    };
  }
  if (cancelledByRegistry || params.registry.getSettings().emergencyStopActive) {
    return {
      ok: false,
      detectedLanguage,
      errorCode: 'emergency_stop',
      errorMessage: 'AI generation cancelled before completion.',
    };
  }

  const fallbackText = sanitizeGeneratedReplyText(streamedBuffer);
  if (fallbackText && fallbackText.length <= FRIEND_MODE_MAX_REPLY_CHARS) {
    return {
      ok: true,
      text: fallbackText,
      detectedLanguage,
      latencyMs: Date.now() - startMs,
    };
  }

  return {
    ok: false,
    detectedLanguage,
    errorCode: 'empty_response',
    errorMessage: 'AI provider finished without returning a valid reply.',
  };
}

// ---------------------------------------------------------------------------
// 6. Strict Incoming Android Notification Resolver
// ---------------------------------------------------------------------------

export interface RawAndroidWhatsAppNotification {
  readonly id?: string;
  readonly app?: string;
  readonly packageName?: string;
  readonly sender?: string;
  readonly preview?: string;
  readonly timeLabel?: string;
  readonly timestamp?: number;
  readonly unread?: boolean;
  readonly hasQuickReply?: boolean;
  readonly chatKey?: string;
  readonly notificationKey?: string;
  readonly isGroup?: boolean;
  readonly fromMe?: boolean;
  readonly messageId?: string;
}

export type ResolveIncomingEventResult =
  | { readonly ok: true; readonly event: IncomingFriendModeEvent }
  | { readonly ok: false; readonly reason: string };

/**
 * Normalizes the real payload emitted by `JarvisNotificationListenerService.java`
 * (`{ id, app, packageName, sender, preview, timeLabel, timestamp, unread, hasQuickReply, chatKey, notificationKey }`)
 * without inventing unsupported metadata.
 */
export function resolveStableIncomingEvent(
  raw: RawAndroidWhatsAppNotification,
  threads: readonly WaThreadRecord[],
  registryChats: readonly SelectedChatConfig[],
): ResolveIncomingEventResult {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, reason: 'Notification payload is missing or invalid.' };
  }
  if (raw.packageName && !SUPPORTED_WHATSAPP_PACKAGES.has(raw.packageName)) {
    return { ok: false, reason: `Unsupported package "${raw.packageName}".` };
  }
  const messageText = (raw.preview || '').trim();
  if (!messageText) {
    return { ok: false, reason: 'Notification message preview is empty.' };
  }
  const senderName = (raw.sender || '').trim();
  const notifKey = (raw.notificationKey || '').trim();
  const chatKey = (raw.chatKey || '').trim();

  // Prefer matching an already-registered SelectedChat by notificationKey or phone/chatId
  const matchedRegistered = registryChats.find(
    (c) =>
      (notifKey && c.notificationKey === notifKey) ||
      (chatKey && c.chatId.toLowerCase() === chatKey.toLowerCase()),
  );

  // A stable thread ID is authoritative. Android notification keys are not
  // stable chat IDs, so fall back to a sender label only when it is unique.
  const matchedThreadById = chatKey
    ? threads.find((t) => t.id.toLowerCase() === chatKey.toLowerCase())
    : undefined;
  if (
    matchedRegistered &&
    matchedThreadById &&
    matchedRegistered.chatId.toLowerCase() !== matchedThreadById.id.toLowerCase()
  ) {
    return {
      ok: false,
      reason: 'Notification identity conflicts with the selected WhatsApp conversation.',
    };
  }
  const senderMatches = !matchedThreadById && senderName
    ? threads.filter((t) => t.contactName.trim().toLowerCase() === senderName.toLowerCase())
    : [];
  if (senderMatches.length > 1 && !matchedRegistered) {
    return {
      ok: false,
      reason: `Incoming sender "${senderName}" matches multiple WhatsApp conversations; an explicit stable chat ID is required.`,
    };
  }
  const matchedThread = matchedThreadById || senderMatches[0];

  const rawStableId =
    matchedRegistered?.chatId ||
    (chatKey && validateStableChatId(chatKey).valid ? chatKey : '') ||
    (matchedThread?.id && validateStableChatId(matchedThread.id).valid ? matchedThread.id : '') ||
    (matchedThread?.phone && validateStableChatId(matchedThread.phone.replace(/\s+/g, '')).valid
      ? matchedThread.phone.replace(/\s+/g, '')
      : '');

  const idCheck = validateStableChatId(rawStableId);
  if (!idCheck.valid) {
    return {
      ok: false,
      reason: 'Incoming notification lacks a stable chat identifier (never matches by display name alone).',
    };
  }

  const kind: FriendModeChatKind =
    matchedRegistered?.kind ??
    (raw.isGroup === true || matchedThread?.kind === 'group' ? 'group' : 'contact');

  return {
    ok: true,
    event: {
      chatId: idCheck.normalizedId,
      kind,
      senderName: senderName || matchedRegistered?.displayName || matchedThread?.contactName || idCheck.normalizedId,
      messageText,
      notificationKey: notifKey || matchedRegistered?.notificationKey,
      messageId: raw.messageId?.trim() || (raw.id?.trim() ? raw.id.trim() : undefined),
      phone: matchedRegistered?.phone || matchedThread?.phone || undefined,
      fromMe: raw.fromMe === true,
      timestampMs: typeof raw.timestamp === 'number' && Number.isFinite(raw.timestamp) ? raw.timestamp : Date.now(),
    },
  };
}

// ---------------------------------------------------------------------------
// 7. Honest Dispatch Integration (Path A RemoteInput -> Path B Unlocked Fallback)
// ---------------------------------------------------------------------------

export interface FriendModeDispatchDeps {
  readonly remoteInputDeps?: Omit<WhatsAppRemoteInputReplyDeps, 'excludedChats'>;
  readonly draftDispatchDeps?: WaDispatchDeps;
  readonly isDeviceLocked?: () => boolean;
  readonly isAccessibilityEnabled?: () => boolean;
  readonly allowPathBFallback?: boolean;
  readonly seenIdempotencyKeys?: Set<string>;
}

export function dispatchFriendModeReply(
  params: {
    readonly chatConfig: SelectedChatConfig;
    readonly replyText: string;
    readonly executionToken: ExecutionGenerationToken;
    readonly registry: SelectedChatRegistry;
    readonly excludedChats: ExcludedChatsConfig;
    readonly notificationKey?: string;
    readonly nowMs?: number;
  },
  deps: FriendModeDispatchDeps = {},
): FriendModeDispatchResult {
  const nowMs = params.nowMs ?? Date.now();
  const idempotencyKey = generateWaSendIdempotencyKey(params.chatConfig.chatId, params.replyText, nowMs);

  // Re-verify execution token & active state right before calling any Android bridge
  if (!params.registry.isTokenValid(params.executionToken)) {
    return {
      ok: false,
      pathUsed: 'none',
      deliveryState: 'cancelled',
      dispatchStatus: 'dispatch_cancelled',
      idempotencyKey,
      message: 'Dispatch cancelled: Friend Mode was disabled, paused, emergency stopped, or chat changed.',
    };
  }

  const latestChat = params.registry.getChat(params.chatConfig.chatId);
  if (!latestChat || !latestChat.enabled) {
    return {
      ok: false,
      pathUsed: 'none',
      deliveryState: 'cancelled',
      dispatchStatus: 'dispatch_cancelled',
      idempotencyKey,
      message: 'Dispatch cancelled: chat is no longer selected or enabled.',
    };
  }

  if (
    isChatExcluded(
      {
        sender: latestChat.displayName,
        chatId: latestChat.chatId,
        chatKey: params.notificationKey || latestChat.notificationKey || '',
      },
      params.excludedChats,
    )
  ) {
    return {
      ok: false,
      pathUsed: 'none',
      deliveryState: 'cancelled',
      dispatchStatus: 'not_dispatched',
      idempotencyKey,
      message: 'Dispatch blocked unconditionally by Privacy Shield.',
    };
  }

  // Prevent duplicate dispatch for identical key inside active session
  if (deps.seenIdempotencyKeys?.has(idempotencyKey)) {
    return {
      ok: false,
      pathUsed: 'none',
      deliveryState: 'cancelled',
      dispatchStatus: 'already_dispatched',
      idempotencyKey,
      message: 'Duplicate dispatch blocked by idempotency key.',
    };
  }

  // Path A: Inline Android RemoteInput reply (works without unlocking UI if notification handle is valid)
  const effectiveNotifKey = (params.notificationKey || latestChat.notificationKey || '').trim();
  if (effectiveNotifKey) {
    const pathAResult = executeWhatsAppRemoteInputReply(
      {
        sender: latestChat.displayName,
        notificationKey: effectiveNotifKey,
        threadId: latestChat.chatId,
        phone: latestChat.phone,
        replyText: params.replyText,
      },
      {
        excludedChats: params.excludedChats,
        ...deps.remoteInputDeps,
        // Never allow executeWhatsAppRemoteInputReply to silently launch a draft URL inside Path A;
        // we explicitly control Path B fallback below with lock-screen & accessibility checks.
        openDraftFallback: () => false,
      },
    );

    if (pathAResult.ok && pathAResult.mode === 'native_remote_input_reply') {
      deps.seenIdempotencyKeys?.add(idempotencyKey);
      return {
        ok: true,
        pathUsed: 'remote_input',
        // Honest status: Android RemoteInput accepted the intent, delivery on WhatsApp servers is unverified.
        deliveryState: 'dispatched',
        dispatchStatus: 'delivery_unverified',
        idempotencyKey,
        message: 'Reply handed to Android WhatsApp RemoteInput. WhatsApp delivery confirmation is not directly observable.',
      };
    }
  }

  // Path B: Fallback through existing Reliable Send Engine / draft_message ONLY when explicitly allowed & unlocked
  if (!deps.allowPathBFallback) {
    return {
      ok: false,
      pathUsed: 'none',
      deliveryState: 'failed',
      dispatchStatus: 'not_dispatched',
      idempotencyKey,
      message: effectiveNotifKey
        ? 'Path A RemoteInput reply failed or expired, and Path B Accessibility fallback is disabled.'
        : 'No active WhatsApp notification handle for Path A RemoteInput.',
    };
  }

  const checkLocked = deps.isDeviceLocked ?? isNativeDeviceLocked;
  if (checkLocked()) {
    return {
      ok: false,
      pathUsed: 'none',
      deliveryState: 'failed',
      dispatchStatus: 'not_dispatched',
      idempotencyKey,
      message: 'Path B blocked: Android device screen is locked. Never automates WhatsApp UI while locked.',
    };
  }

  const a11yReady = deps.isAccessibilityEnabled?.() ?? deps.draftDispatchDeps?.isAccessibilityEnabled?.() ?? false;
  const draftResult = dispatchWhatsAppDraft(
    {
      recipientName: latestChat.displayName,
      recipientPhone: latestChat.phone,
      text: params.replyText,
      autoSend: a11yReady,
    },
    {
      ...deps.draftDispatchDeps,
      isAccessibilityEnabled: () => a11yReady,
    },
  );

  if (!draftResult.ok) {
    return {
      ok: false,
      pathUsed: 'none',
      deliveryState: 'failed',
      dispatchStatus: 'not_dispatched',
      idempotencyKey,
      message: draftResult.message || 'Path B dispatch failed.',
      fallbackUrl: draftResult.url,
    };
  }

  deps.seenIdempotencyKeys?.add(idempotencyKey);
  const pathUsed =
    draftResult.mode === 'accessibility_sent' || draftResult.mode === 'accessibility_armed'
      ? 'accessibility_send'
      : 'draft_fallback';

  return {
    ok: true,
    pathUsed,
    // Even if Accessibility reports 'accessibility_sent', report honestly as dispatched / delivery_unverified
    deliveryState: pathUsed === 'draft_fallback' ? 'ready_to_dispatch' : 'dispatched',
    dispatchStatus: pathUsed === 'draft_fallback' ? 'not_dispatched' : 'delivery_unverified',
    idempotencyKey,
    message: draftResult.message,
    fallbackUrl: draftResult.url,
  };
}

// ---------------------------------------------------------------------------
// 8. Persistent Owner Approval Queue
// ---------------------------------------------------------------------------

function resolveDefaultStorage(storage?: FriendModeStorageAdapter): FriendModeStorageAdapter | null {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  return null;
}

export class OwnerApprovalQueue {
  private readonly storage?: FriendModeStorageAdapter;
  private items: OwnerApprovalItem[] = [];

  constructor(storage?: FriendModeStorageAdapter) {
    this.storage = storage;
    this.load();
  }

  private load(): void {
    const store = resolveDefaultStorage(this.storage);
    if (!store) return;
    try {
      const raw = store.getItem(FRIEND_MODE_APPROVALS_STORAGE_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      this.items = parsed.filter((x): x is OwnerApprovalItem => Boolean(x && typeof x === 'object' && typeof (x as OwnerApprovalItem).id === 'string')).slice(0, FRIEND_MODE_MAX_APPROVAL_ITEMS);
    } catch {
      this.items = [];
    }
  }

  private save(): void {
    const store = resolveDefaultStorage(this.storage);
    if (!store) return;
    try {
      store.setItem(FRIEND_MODE_APPROVALS_STORAGE_KEY, JSON.stringify(this.items.slice(0, FRIEND_MODE_MAX_APPROVAL_ITEMS)));
    } catch {
      // Ignore storage quota errors
    }
  }

  list(status?: OwnerApprovalItem['status']): readonly OwnerApprovalItem[] {
    if (!status) return this.items;
    return this.items.filter((i) => i.status === status);
  }

  getPendingCount(): number {
    return this.items.filter((i) => i.status === 'pending').length;
  }

  enqueue(input: Omit<OwnerApprovalItem, 'id' | 'status' | 'createdAtMs'> & { createdAtMs?: number }): OwnerApprovalItem {
    const nowMs = input.createdAtMs ?? Date.now();
    const item: OwnerApprovalItem = {
      id: `fm-appr-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      chatId: input.chatId,
      kind: input.kind,
      senderName: input.senderName,
      notificationKey: input.notificationKey,
      phone: input.phone,
      category: input.category,
      reason: input.reason,
      incomingSnippet: input.incomingSnippet.slice(0, 200),
      suggestedReply: input.suggestedReply.slice(0, FRIEND_MODE_MAX_REPLY_CHARS),
      executionToken: input.executionToken,
      createdAtMs: nowMs,
      status: 'pending',
      deliveryState: 'awaiting_approval',
    };
    this.items = [item, ...this.items].slice(0, FRIEND_MODE_MAX_APPROVAL_ITEMS);
    this.save();
    return item;
  }

  editSuggestedReply(id: string, nextText: string): OwnerApprovalItem | null {
    const trimmed = nextText.trim().slice(0, FRIEND_MODE_MAX_REPLY_CHARS);
    if (!trimmed) return null;
    let updated: OwnerApprovalItem | null = null;
    this.items = this.items.map((item) => {
      if (item.id !== id || item.status !== 'pending') return item;
      updated = { ...item, suggestedReply: trimmed };
      return updated;
    });
    if (updated) this.save();
    return updated;
  }

  dismiss(id: string, note: string = 'Dismissed by owner.'): OwnerApprovalItem | null {
    let updated: OwnerApprovalItem | null = null;
    this.items = this.items.map((item) => {
      if (item.id !== id || item.status !== 'pending') return item;
      updated = {
        ...item,
        status: 'dismissed',
        resolutionNote: note,
        deliveryState: 'cancelled',
      };
      return updated;
    });
    if (updated) this.save();
    return updated;
  }

  clearPending(note: string = 'Cleared by owner.'): number {
    let count = 0;
    this.items = this.items.map((item) => {
      if (item.status !== 'pending') return item;
      count++;
      return {
        ...item,
        status: 'dismissed' as const,
        resolutionNote: note,
        deliveryState: 'cancelled' as const,
      };
    });
    if (count > 0) this.save();
    return count;
  }

  approveAndDispatch(params: {
    id: string;
    editedReply?: string;
    registry: SelectedChatRegistry;
    excludedChats: ExcludedChatsConfig;
    dispatchDeps?: FriendModeDispatchDeps;
    nowMs?: number;
  }): { ok: boolean; item?: OwnerApprovalItem; dispatch?: FriendModeDispatchResult; reason: string } {
    const existing = this.items.find((i) => i.id === params.id);
    if (!existing || existing.status !== 'pending') {
      return { ok: false, reason: 'Approval item not found or already resolved.' };
    }
    const settings = params.registry.getSettings();
    if (settings.emergencyStopActive || !settings.masterEnabled || settings.paused) {
      return {
        ok: false,
        item: existing,
        reason: settings.emergencyStopActive
          ? 'Emergency Stop is active. Cannot approve & send.'
          : settings.paused
            ? 'Friend Mode is paused. Resume before sending.'
            : 'Global Friend Mode master switch is OFF.',
      };
    }
    const chatConfig = params.registry.getChat(existing.chatId);
    if (!chatConfig || !chatConfig.enabled) {
      return {
        ok: false,
        item: existing,
        reason: 'Recipient chat is no longer selected or enabled.',
      };
    }

    const finalReply = (params.editedReply ?? existing.suggestedReply).trim();
    const validation = validateGeneratedFriendReply({
      replyText: finalReply,
      chatId: existing.chatId,
      executionToken: params.registry.issueExecutionToken(existing.chatId, params.nowMs ?? Date.now()),
      registry: params.registry,
      excludedChats: params.excludedChats,
      seriousEvaluation: {
        category: existing.category,
        confidence: 0.9,
        matchedSignals: [],
        requiresOwnerApproval: true,
        suppressHumor: existing.category !== 'ordinary_conversation',
        recommendedResponseMode: 'serious_supportive',
        reason: existing.reason,
      },
    });

    if (!validation.ok) {
      return { ok: false, item: existing, reason: validation.reason };
    }

    // Re-issue a fresh token bound to the owner's explicit approval action
    const freshToken = params.registry.issueExecutionToken(existing.chatId, params.nowMs ?? Date.now());
    const dispatch = dispatchFriendModeReply(
      {
        chatConfig,
        replyText: finalReply,
        executionToken: freshToken,
        registry: params.registry,
        excludedChats: params.excludedChats,
        notificationKey: existing.notificationKey,
        nowMs: params.nowMs,
      },
      params.dispatchDeps,
    );

    const updated: OwnerApprovalItem = {
      ...existing,
      suggestedReply: finalReply,
      status: dispatch.ok ? 'approved' : 'pending',
      resolutionNote: dispatch.message,
      deliveryState: dispatch.deliveryState,
    };
    this.items = this.items.map((item) => (item.id === existing.id ? updated : item));
    this.save();

    params.registry.appendActivityLog({
      id: `fm-log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestampMs: params.nowMs ?? Date.now(),
      action: dispatch.ok ? 'approval_approved' : 'reply_dispatch_failed',
      chatId: existing.chatId,
      displayName: chatConfig.displayName,
      dispatchStatus: dispatch.dispatchStatus,
      detail: dispatch.ok
        ? `Owner approved reply for "${chatConfig.displayName}" (${dispatch.pathUsed}).`
        : `Owner approval dispatch failed for "${chatConfig.displayName}": ${dispatch.message}`,
    });

    return { ok: dispatch.ok, item: updated, dispatch, reason: dispatch.message };
  }
}

// ---------------------------------------------------------------------------
// 9. Complete 17-Step Runtime Pipeline Orchestrator
// ---------------------------------------------------------------------------

export interface ProcessIncomingPipelineDeps {
  readonly registry: SelectedChatRegistry;
  readonly excludedChats: ExcludedChatsConfig;
  readonly rateLimiter: FriendModeRateLimiter;
  readonly contextManager: ConversationContextManager;
  readonly approvalQueue: OwnerApprovalQueue;
  readonly streamFn?: StreamAiFn;
  readonly dispatchDeps?: FriendModeDispatchDeps;
  readonly providerId?: AiProviderId;
  readonly model?: string;
  readonly ownerDisplayName?: string;
  readonly timeoutMs?: number;
  readonly nowMs?: number;
  readonly externalSignal?: AbortSignal;
}

export async function processIncomingNotificationPipeline(
  event: IncomingFriendModeEvent,
  deps: ProcessIncomingPipelineDeps,
): Promise<FriendModeRuntimePipelineResult> {
  const nowMs = deps.nowMs ?? Date.now();

  // Steps 1–11 (reuse Phase 02 evaluator strictly)
  const evaluation = evaluateIncomingForFriendMode(event, {
    registry: deps.registry,
    excludedChats: deps.excludedChats,
    rateLimiter: deps.rateLimiter,
    contextManager: deps.contextManager,
    nowMs,
  });

  // Step 11b: Serious / owner-approval messages -> enqueue honestly without sending
  if (evaluation.outcome === 'requires_owner_approval' && evaluation.chatConfig) {
    const token = deps.registry.issueExecutionToken(evaluation.chatId, nowMs);
    const sensitiveCheck = containsSensitiveMemoryContent('', event.messageText);
    const safeSnippet = sensitiveCheck.sensitive
      ? '[Sensitive details redacted — check WhatsApp directly]'
      : event.messageText.slice(0, 180);
    const lang = detectIncomingLanguage(event.messageText);
    const defaultDraft =
      lang === 'hindi'
        ? 'मैं थोड़ी देर में खुद देखकर जवाब देता हूँ।'
        : lang === 'english'
          ? 'I saw your message — I will check and get back to you personally soon.'
          : 'Maine message dekh liya hai, main thodi der mein khud reply karta hoon.';

    const approvalItem = deps.approvalQueue.enqueue({
      chatId: evaluation.chatId,
      kind: evaluation.chatConfig.kind,
      senderName: event.senderName || evaluation.chatConfig.displayName,
      notificationKey: event.notificationKey || evaluation.chatConfig.notificationKey,
      phone: event.phone || evaluation.chatConfig.phone,
      category: evaluation.messageEvaluation?.category ?? 'ambiguous',
      reason: evaluation.reason,
      incomingSnippet: safeSnippet,
      suggestedReply: defaultDraft,
      executionToken: token,
      createdAtMs: nowMs,
    });

    return {
      deliveryState: 'awaiting_approval',
      evaluation,
      approvalItem,
      message: `Queued for owner approval (${approvalItem.category}). No automatic message sent.`,
    };
  }

  if (!evaluation.eligible || !evaluation.chatConfig || !evaluation.executionToken) {
    return {
      deliveryState: evaluation.outcome === 'blocked_emergency_stop' ? 'cancelled' : 'failed',
      evaluation,
      message: evaluation.reason,
    };
  }

  // Track pending operation so Stop/Disable/Pause cancels it cleanly
  const opId = `fm-op-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
  deps.registry.trackPendingOperation(opId, evaluation.executionToken);

  try {
    // Step 12: Generate real AI reply via streamPersonalAiResponse
    const generation = await generateFriendModeAiReply({
      event,
      chatConfig: evaluation.chatConfig,
      registry: deps.registry,
      contextManager: deps.contextManager,
      seriousEvaluation: evaluation.messageEvaluation ?? {
        category: 'ordinary_conversation',
        confidence: 0.8,
        matchedSignals: [],
        requiresOwnerApproval: false,
        suppressHumor: false,
        recommendedResponseMode: 'friendly_casual',
        reason: 'Ordinary conversation.',
      },
      executionToken: evaluation.executionToken,
      providerId: deps.providerId,
      model: deps.model,
      ownerDisplayName: deps.ownerDisplayName,
      timeoutMs: deps.timeoutMs,
      streamFn: deps.streamFn,
      externalSignal: deps.externalSignal,
    });

    if (!generation.ok || !generation.text) {
      deps.registry.appendActivityLog({
        id: `fm-log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestampMs: Date.now(),
        action: 'ai_reply_failed',
        chatId: evaluation.chatId,
        displayName: evaluation.chatConfig.displayName,
        detail: `AI generation failed (${generation.errorCode || 'error'}): ${generation.errorMessage || 'Unknown error'}.`,
      });
      return {
        deliveryState:
          generation.errorCode === 'cancelled' || generation.errorCode === 'emergency_stop'
            ? 'cancelled'
            : 'failed',
        evaluation,
        generation,
        message: generation.errorMessage || 'AI reply generation failed.',
      };
    }

    // Step 13: Re-validate with all 8 safety/permission/token checks
    const recentOutgoingReplies = deps.contextManager
      .getTurns(evaluation.chatId)
      .filter((t) => t.role === 'outgoing_ai')
      .map((t) => t.text);

    const validation = validateGeneratedFriendReply({
      replyText: generation.text,
      chatId: evaluation.chatId,
      executionToken: evaluation.executionToken,
      registry: deps.registry,
      excludedChats: deps.excludedChats,
      seriousEvaluation: evaluation.messageEvaluation ?? {
        category: 'ordinary_conversation',
        confidence: 0.8,
        matchedSignals: [],
        requiresOwnerApproval: false,
        suppressHumor: false,
        recommendedResponseMode: 'friendly_casual',
        reason: 'Ordinary conversation.',
      },
      recentOutgoingReplies,
    });

    if (!validation.ok) {
      deps.registry.appendActivityLog({
        id: `fm-log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestampMs: Date.now(),
        action: 'ai_reply_blocked_validation',
        chatId: evaluation.chatId,
        displayName: evaluation.chatConfig.displayName,
        detail: `Blocked generated reply (${validation.failedStep}): ${validation.reason}`,
      });
      return {
        deliveryState:
          validation.failedStep === 'execution_token' || validation.failedStep === 'global_settings'
            ? 'cancelled'
            : 'failed',
        evaluation,
        generation,
        validation,
        message: validation.reason,
      };
    }

    // Step 14: Dispatch via Path A RemoteInput or unlocked Path B fallback
    const dispatch = dispatchFriendModeReply(
      {
        chatConfig: evaluation.chatConfig,
        replyText: generation.text,
        executionToken: evaluation.executionToken,
        registry: deps.registry,
        excludedChats: deps.excludedChats,
        notificationKey: event.notificationKey,
        nowMs: Date.now(),
      },
      deps.dispatchDeps,
    );

    // Step 15–16: Record rate-limit + isolated outgoing turn ONLY if dispatched
    if (dispatch.ok && dispatch.deliveryState === 'dispatched') {
      deps.rateLimiter.recordOutgoingReply(evaluation.chatId, Date.now());
      deps.contextManager.addTurn({
        chatId: evaluation.chatId,
        kind: evaluation.chatConfig.kind,
        role: 'outgoing_ai',
        senderName: 'JARVIS',
        text: generation.text,
        timestampMs: Date.now(),
        maxTurnsOverride: deps.registry.getSettings().maxContextTurnsPerChat,
      });
    }

    // Step 17: Honest activity log
    deps.registry.appendActivityLog({
      id: `fm-log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestampMs: Date.now(),
      action: dispatch.ok ? 'reply_dispatched' : 'reply_dispatch_failed',
      chatId: evaluation.chatId,
      displayName: evaluation.chatConfig.displayName,
      dispatchStatus: dispatch.dispatchStatus,
      executionGeneration: evaluation.executionToken.generation,
      detail: `${dispatch.pathUsed}: ${dispatch.message}`,
    });

    return {
      deliveryState: dispatch.deliveryState,
      evaluation,
      generation,
      validation,
      dispatch,
      message: dispatch.message,
    };
  } finally {
    deps.registry.completePendingOperation(opId);
  }
}

// ---------------------------------------------------------------------------
// 10. Durable Storage & Android Alarm Scheduler Adapters
// ---------------------------------------------------------------------------

/**
 * Uses Android SharedPreferences when running inside the APK WebView, with
 * transparent fallback to browser localStorage in web preview.
 */
export function createNativeFriendModeStorageAdapter(): FriendModeStorageAdapter {
  return {
    getItem(key: string): string | null {
      const native = loadFriendModeStateNative();
      if (native !== null && key === 'jarvis_wa_friend_mode_v1') return native;
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(key);
      }
      return null;
    },
    setItem(key: string, value: string): void {
      if (key === 'jarvis_wa_friend_mode_v1') {
        saveFriendModeStateNative(value);
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
      }
    },
    removeItem(key: string): void {
      if (key === 'jarvis_wa_friend_mode_v1') {
        saveFriendModeStateNative('');
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
      }
    },
  };
}

export function createNativeGreetingStorageAdapter(): GreetingStorageAdapter {
  return {
    loadSchedule(): NewYearGreetingSchedule | null {
      const raw =
        loadFriendModeGreetingsNative() ??
        (typeof window !== 'undefined' && window.localStorage
          ? window.localStorage.getItem(FRIEND_MODE_GREETINGS_STORAGE_KEY)
          : null);
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw) as NewYearGreetingSchedule;
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.entries)) return null;
        return parsed;
      } catch {
        return null;
      }
    },
    saveSchedule(schedule: NewYearGreetingSchedule): void {
      const json = JSON.stringify(schedule);
      saveFriendModeGreetingsNative(json);
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(FRIEND_MODE_GREETINGS_STORAGE_KEY, json);
      }
    },
    clearSchedule(): void {
      saveFriendModeGreetingsNative('');
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(FRIEND_MODE_GREETINGS_STORAGE_KEY);
      }
    },
  };
}

export function createNativeAlarmSchedulerAdapter(): AndroidAlarmSchedulerAdapter {
  return {
    isExactAlarmPermitted(): boolean {
      return canScheduleExactAlarmsNative();
    },
    scheduleExactAlarm(params) {
      return scheduleFriendModeNativeOneShotAlarm(
        params.alarmId,
        params.label,
        params.triggerAtMs,
        params.payloadJson,
      );
    },
    cancelAlarm(alarmId: string) {
      return cancelFriendModeNativeOneShotAlarm(alarmId);
    },
  };
}

export function getNewYearAlarmMetadata(): {
  alarmId: string;
  label: string;
  targetIso: string;
  timeZone: string;
} {
  return {
    alarmId: 'jarvis_ny_2027_ist',
    label: 'JARVIS New Year 2027 Greeting Check',
    targetIso: NEW_YEAR_2027_ISO,
    timeZone: NEW_YEAR_2027_TIMEZONE,
  };
}

// ---------------------------------------------------------------------------
// 11. Phase 04 Durable Runtime Snapshot & Pending Native Queue Recovery
// ---------------------------------------------------------------------------

export const FRIEND_MODE_RUNTIME_SNAPSHOT_KEY = 'jarvis_wa_friend_mode_runtime_v1';

export function saveDurableRuntimeSnapshot(snapshot: DurableFriendModeSnapshot): void {
  const json = JSON.stringify({
    rateLimitRecords: snapshot.rateLimitRecords.slice(-500),
    duplicateRecords: snapshot.duplicateRecords.slice(-500),
    completedGreetingKeys: snapshot.completedGreetingKeys.slice(-200),
  });
  saveFriendModeRuntimeSnapshotNative(json);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(FRIEND_MODE_RUNTIME_SNAPSHOT_KEY, json);
    } catch {
      // Ignore quota errors
    }
  }
}

export function loadDurableRuntimeSnapshot(): DurableFriendModeSnapshot {
  const raw =
    loadFriendModeRuntimeSnapshotNative() ??
    (typeof window !== 'undefined' && window.localStorage
      ? window.localStorage.getItem(FRIEND_MODE_RUNTIME_SNAPSHOT_KEY)
      : null);
  if (!raw) {
    return { rateLimitRecords: [], duplicateRecords: [], completedGreetingKeys: [] };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<DurableFriendModeSnapshot>;
    return {
      rateLimitRecords: Array.isArray(parsed.rateLimitRecords) ? parsed.rateLimitRecords : [],
      duplicateRecords: Array.isArray(parsed.duplicateRecords) ? parsed.duplicateRecords : [],
      completedGreetingKeys: Array.isArray(parsed.completedGreetingKeys) ? parsed.completedGreetingKeys : [],
    };
  } catch {
    return { rateLimitRecords: [], duplicateRecords: [], completedGreetingKeys: [] };
  }
}

export function loadPendingGreetingRequests(): PendingGreetingExecutionRequest[] {
  try {
    const raw = getPendingGreetingRequestsNative();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is PendingGreetingExecutionRequest =>
        Boolean(x && typeof x === 'object' && typeof (x as PendingGreetingExecutionRequest).requestId === 'string'),
    );
  } catch {
    return [];
  }
}

export function acknowledgePendingGreetingRequest(
  requestId: string,
  status: PendingGreetingExecutionRequest['status'],
): void {
  markPendingGreetingRequestStatusNative(requestId, status);
}

export function loadPendingIncomingEvents(): PendingBackgroundNotificationEvent[] {
  try {
    const raw = getPendingIncomingEventsNative();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is PendingBackgroundNotificationEvent =>
        Boolean(x && typeof x === 'object' && typeof (x as PendingBackgroundNotificationEvent).eventId === 'string'),
    );
  } catch {
    return [];
  }
}

export function acknowledgePendingIncomingEvent(
  eventId: string,
  status: PendingBackgroundNotificationEvent['status'],
  reason?: string,
): void {
  markPendingIncomingEventStatusNative(eventId, status, reason || '');
}

