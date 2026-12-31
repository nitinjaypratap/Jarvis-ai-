/**
 * JARVIS WhatsApp AI Friend Mode — Phase 02 Core Engine Implementation
 * ---------------------------------------------------------------------------
 * Pure, testable TypeScript core logic for controlled WhatsApp AI Friend Mode:
 *  - SelectedChatRegistry (explicit opt-in whitelist, schema migration, safe storage)
 *  - Master Kill-Switch, Emergency Stop & execution generation token invalidation
 *  - ImportantMessageDetector (Hindi / Hinglish / English deterministic rules)
 *  - ProfanityPolicyValidator (cascading matrix + non-negotiable safety rules)
 *  - ConversationContextManager (strictly isolated per stable chatId, bounded turns)
 *  - FriendModeRateLimiter (5/hr, 15s cooldown, duplicate & AI-loop guard)
 *  - NewYearGreetingScheduler (2027-01-01 00:00 IST, duplicate-proof state machine)
 *  - evaluateIncomingForFriendMode() (11-step eligibility orchestrator)
 *
 * STRICT PHASE 02 GUARANTEE:
 *  - Core logic ONLY. Does NOT dispatch WhatsApp messages.
 *  - Does NOT activate automatic replies or schedule real Android alarms.
 *  - Reuses existing Privacy Shield (isChatExcluded) & sensitive content checks.
 */

import type {
  AndroidAlarmSchedulerAdapter,
  ChatPermissionOverride,
  ConversationContext,
  ConversationTurn,
  DispatchReportStatus,
  EmergencyStopBridgeAdapter,
  ExecutionGenerationToken,
  FriendModeActivityAction,
  FriendModeActivityLog,
  FriendModeChatKind,
  FriendModeDuplicateRecord,
  FriendModeEvaluationOutcome,
  FriendModeEvaluationResult,
  FriendModeGlobalSettings,
  FriendModeLanguagePreference,
  FriendModePersonality,
  FriendModeRateLimitConfig,
  FriendModeRateLimitRecord,
  FriendModeReplyBehavior,
  FriendModeResponseCategory,
  FriendModeStorageAdapter,
  GreetingDeliveryState,
  GreetingDispatchOutcome,
  GreetingStorageAdapter,
  ImportantMessageCategory,
  IncomingFriendModeEvent,
  NewYearGreetingChatEntry,
  NewYearGreetingSchedule,
  PendingOperationCancellationResult,
  ProfanityPolicyResult,
  ProfanityPolicySource,
  ProfanityPolicyViolation,
  ProfanityPrecedenceLayer,
  ProfanityPrecedenceResult,
  SelectedChatConfig,
  SelectedChatRegistryState,
  SeriousMessageEvaluation,
} from '../types/whatsappFriendMode';
import {
  containsSensitiveMemoryContent,
  isChatExcluded,
  type ExcludedChatsConfig,
} from './jarvisV2Engine';
import { normalizeContactKey } from './whatsappAutoPilot';
import { setFriendModeEmergencyStopNative } from '../lib/nativeBridge';

export const FRIEND_MODE_STORAGE_KEY = 'jarvis_wa_friend_mode_v1';
export const FRIEND_MODE_SCHEMA_VERSION = 1;

export const NEW_YEAR_2027_ISO = '2027-01-01T00:00:00+05:30' as const;
export const NEW_YEAR_2027_TIMEZONE = 'Asia/Kolkata' as const;
export const NEW_YEAR_2027_TIMESTAMP_MS = 1798741800000 as const;

export const DEFAULT_MAX_CONTEXT_TURNS = 6;
export const MAX_CONTEXT_TURNS_UPPER_BOUND = 20;
export const MAX_TRACKED_CONTEXT_CHATS = 100;
export const MAX_SELECTED_CHATS = 100;
export const MAX_ACTIVITY_LOG_ENTRIES = 120;
export const MAX_TURN_TEXT_LENGTH = 500;
export const STALE_DELIVERING_TIMEOUT_MS = 5 * 60_000;

export const DEFAULT_FRIEND_MODE_RATE_LIMITS: FriendModeRateLimitConfig = {
  maxRepliesPerWindow: 5,
  windowMs: 60 * 60_000,
  minIntervalMs: 15_000,
  duplicateWindowMs: 2 * 60_000,
  loopGuardMaxRapidTurns: 4,
  loopGuardWindowMs: 60_000,
};

const RESERVED_INVALID_CHAT_IDS = new Set([
  'null',
  'undefined',
  'nan',
  'unknown',
  'none',
  'whatsapp',
  'group',
  'contact',
  'default',
]);

// ---------------------------------------------------------------------------
// 1. Storage & Stable Chat Identifier Validation
// ---------------------------------------------------------------------------

function resolveDefaultStorage(storage?: FriendModeStorageAdapter): FriendModeStorageAdapter | null {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export interface ChatIdValidationResult {
  readonly valid: boolean;
  readonly normalizedId: string;
  readonly reason?: string;
}

/**
 * Validates that a chat identifier is stable, non-empty, and not merely a
 * human display name with spaces. Accepts JIDs (`@s.whatsapp.net`, `@g.us`),
 * E.164 phone numbers, thread IDs (`wa-thread-01`), and stable opaque keys.
 */
export function validateStableChatId(rawChatId: unknown): ChatIdValidationResult {
  if (typeof rawChatId !== 'string') {
    return { valid: false, normalizedId: '', reason: 'Chat ID must be a string.' };
  }
  const trimmed = rawChatId.trim();
  if (trimmed.length < 3 || trimmed.length > 180) {
    return {
      valid: false,
      normalizedId: '',
      reason: 'Chat ID length must be between 3 and 180 characters.',
    };
  }
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) {
    return { valid: false, normalizedId: '', reason: 'Chat ID contains control characters.' };
  }
  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      normalizedId: '',
      reason: 'Chat ID must be a stable identifier, not a display name containing spaces.',
    };
  }
  if (RESERVED_INVALID_CHAT_IDS.has(trimmed.toLowerCase())) {
    return { valid: false, normalizedId: '', reason: 'Chat ID uses a reserved placeholder value.' };
  }
  if (!/^[A-Za-z0-9@._+\-:]+$/.test(trimmed)) {
    return {
      valid: false,
      normalizedId: '',
      reason: 'Chat ID contains unsupported characters.',
    };
  }
  return { valid: true, normalizedId: trimmed };
}

function createLogEntry(params: {
  nowMs: number;
  action: FriendModeActivityAction;
  detail: string;
  chatId?: string;
  displayName?: string;
  outcome?: FriendModeEvaluationOutcome;
  dispatchStatus?: DispatchReportStatus;
  executionGeneration?: number;
}): FriendModeActivityLog {
  const rand = Math.random().toString(36).slice(2, 7);
  return {
    id: `fm-log-${params.nowMs}-${rand}`,
    timestampMs: params.nowMs,
    action: params.action,
    chatId: params.chatId,
    displayName: params.displayName,
    outcome: params.outcome,
    dispatchStatus: params.dispatchStatus,
    executionGeneration: params.executionGeneration,
    detail: params.detail.slice(0, 240),
  };
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function normalizePermissionOverride(raw: unknown): ChatPermissionOverride {
  if (raw === 'on' || raw === 'off' || raw === 'inherit') return raw;
  return 'inherit';
}

function normalizeChatKind(raw: unknown): FriendModeChatKind | null {
  if (raw === 'contact' || raw === 'group') return raw;
  return null;
}

function normalizePersonality(raw: unknown): FriendModePersonality | undefined {
  if (raw === 'friendly' || raw === 'funny' || raw === 'playful' || raw === 'calm' || raw === 'balanced') {
    return raw;
  }
  return undefined;
}

function normalizeLanguagePreference(raw: unknown): FriendModeLanguagePreference | undefined {
  if (raw === 'auto' || raw === 'hindi' || raw === 'hinglish' || raw === 'english') {
    return raw;
  }
  return undefined;
}

function normalizeReplyBehavior(raw: unknown): FriendModeReplyBehavior | undefined {
  if (raw === 'auto_ordinary' || raw === 'always_owner_approval') {
    return raw;
  }
  return undefined;
}

function normalizeCustomRateLimit(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  return Math.min(20, Math.max(1, Math.trunc(raw)));
}

export function createDefaultFriendModeSettings(nowMs: number = Date.now()): FriendModeGlobalSettings {
  return {
    masterEnabled: false,
    emergencyStopActive: false,
    vulgarLanguageAllowed: false,
    maxContextTurnsPerChat: DEFAULT_MAX_CONTEXT_TURNS,
    executionGeneration: 1,
    rateLimits: { ...DEFAULT_FRIEND_MODE_RATE_LIMITS },
    defaultPersonality: 'funny',
    defaultLanguage: 'auto',
    paused: false,
    updatedAtIso: new Date(nowMs).toISOString(),
  };
}

export function createDefaultFriendModeState(nowMs: number = Date.now()): SelectedChatRegistryState {
  return {
    schemaVersion: FRIEND_MODE_SCHEMA_VERSION,
    settings: createDefaultFriendModeSettings(nowMs),
    selectedChats: [],
    activityLog: [],
  };
}

function sanitizeRateLimits(raw: unknown): FriendModeRateLimitConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_FRIEND_MODE_RATE_LIMITS };
  }
  const obj = raw as Partial<Record<keyof FriendModeRateLimitConfig, unknown>>;
  return {
    maxRepliesPerWindow: clampInt(
      obj.maxRepliesPerWindow,
      1,
      60,
      DEFAULT_FRIEND_MODE_RATE_LIMITS.maxRepliesPerWindow,
    ),
    windowMs: clampInt(
      obj.windowMs,
      60_000,
      24 * 60 * 60_000,
      DEFAULT_FRIEND_MODE_RATE_LIMITS.windowMs,
    ),
    minIntervalMs: clampInt(
      obj.minIntervalMs,
      0,
      60 * 60_000,
      DEFAULT_FRIEND_MODE_RATE_LIMITS.minIntervalMs,
    ),
    duplicateWindowMs: clampInt(
      obj.duplicateWindowMs,
      1_000,
      24 * 60 * 60_000,
      DEFAULT_FRIEND_MODE_RATE_LIMITS.duplicateWindowMs,
    ),
    loopGuardMaxRapidTurns: clampInt(
      obj.loopGuardMaxRapidTurns,
      2,
      20,
      DEFAULT_FRIEND_MODE_RATE_LIMITS.loopGuardMaxRapidTurns,
    ),
    loopGuardWindowMs: clampInt(
      obj.loopGuardWindowMs,
      10_000,
      15 * 60_000,
      DEFAULT_FRIEND_MODE_RATE_LIMITS.loopGuardWindowMs,
    ),
  };
}

function sanitizeChatConfig(raw: unknown, nowIso: string): SelectedChatConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const idCheck = validateStableChatId(obj.chatId);
  if (!idCheck.valid) return null;
  const kind = normalizeChatKind(obj.kind);
  if (!kind) return null;
  const displayName =
    typeof obj.displayName === 'string' && obj.displayName.trim()
      ? obj.displayName.trim().slice(0, 120)
      : idCheck.normalizedId;
  return {
    chatId: idCheck.normalizedId,
    kind,
    displayName,
    phone: typeof obj.phone === 'string' && obj.phone.trim() ? obj.phone.trim().slice(0, 32) : undefined,
    notificationKey:
      typeof obj.notificationKey === 'string' && obj.notificationKey.trim()
        ? obj.notificationKey.trim().slice(0, 240)
        : undefined,
    enabled: obj.enabled === true,
    funModeEnabled: kind === 'group' && obj.funModeEnabled === true,
    profanityOverride: normalizePermissionOverride(obj.profanityOverride),
    relationshipLabel:
      typeof obj.relationshipLabel === 'string' && obj.relationshipLabel.trim()
        ? obj.relationshipLabel.trim().slice(0, 60)
        : undefined,
    personality: normalizePersonality(obj.personality),
    languagePreference: normalizeLanguagePreference(obj.languagePreference),
    replyBehavior: normalizeReplyBehavior(obj.replyBehavior),
    customRateLimitPerHour: normalizeCustomRateLimit(obj.customRateLimitPerHour),
    addedAtIso: typeof obj.addedAtIso === 'string' && obj.addedAtIso ? obj.addedAtIso : nowIso,
    updatedAtIso: typeof obj.updatedAtIso === 'string' && obj.updatedAtIso ? obj.updatedAtIso : nowIso,
  };
}

/**
 * Migrates legacy/partial/unversioned JSON objects safely to the current schema.
 * Always enforces safe OFF defaults if security-critical booleans are missing.
 */
export function migrateFriendModeState(
  raw: unknown,
  nowMs: number = Date.now(),
): { state: SelectedChatRegistryState; recovered: boolean } {
  const nowIso = new Date(nowMs).toISOString();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { state: createDefaultFriendModeState(nowMs), recovered: true };
  }
  const obj = raw as Record<string, unknown>;
  const rawSettings =
    obj.settings && typeof obj.settings === 'object' && !Array.isArray(obj.settings)
      ? (obj.settings as Record<string, unknown>)
      : {};

  const settings: FriendModeGlobalSettings = {
    masterEnabled: rawSettings.masterEnabled === true,
    emergencyStopActive: rawSettings.emergencyStopActive === true,
    emergencyStopReason:
      typeof rawSettings.emergencyStopReason === 'string'
        ? rawSettings.emergencyStopReason.slice(0, 160)
        : undefined,
    emergencyStopActivatedAtMs:
      typeof rawSettings.emergencyStopActivatedAtMs === 'number' &&
      Number.isFinite(rawSettings.emergencyStopActivatedAtMs)
        ? rawSettings.emergencyStopActivatedAtMs
        : undefined,
    vulgarLanguageAllowed: rawSettings.vulgarLanguageAllowed === true,
    maxContextTurnsPerChat: clampInt(
      rawSettings.maxContextTurnsPerChat,
      1,
      MAX_CONTEXT_TURNS_UPPER_BOUND,
      DEFAULT_MAX_CONTEXT_TURNS,
    ),
    executionGeneration: clampInt(rawSettings.executionGeneration, 1, Number.MAX_SAFE_INTEGER, 1),
    rateLimits: sanitizeRateLimits(rawSettings.rateLimits),
    defaultPersonality: normalizePersonality(rawSettings.defaultPersonality) ?? 'funny',
    defaultLanguage: normalizeLanguagePreference(rawSettings.defaultLanguage) ?? 'auto',
    paused: rawSettings.paused === true,
    updatedAtIso:
      typeof rawSettings.updatedAtIso === 'string' && rawSettings.updatedAtIso
        ? rawSettings.updatedAtIso
        : nowIso,
  };

  const seenIds = new Set<string>();
  const selectedChats: SelectedChatConfig[] = [];
  if (Array.isArray(obj.selectedChats)) {
    for (const candidate of obj.selectedChats) {
      const clean = sanitizeChatConfig(candidate, nowIso);
      if (!clean) continue;
      const dedupeKey = clean.chatId.toLowerCase();
      if (seenIds.has(dedupeKey)) continue;
      seenIds.add(dedupeKey);
      selectedChats.push(clean);
      if (selectedChats.length >= MAX_SELECTED_CHATS) break;
    }
  }

  const activityLog: FriendModeActivityLog[] = [];
  if (Array.isArray(obj.activityLog)) {
    for (const entry of obj.activityLog.slice(0, MAX_ACTIVITY_LOG_ENTRIES)) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      if (typeof rec.id !== 'string' || typeof rec.action !== 'string' || typeof rec.detail !== 'string') {
        continue;
      }
      activityLog.push({
        id: rec.id,
        timestampMs: typeof rec.timestampMs === 'number' && Number.isFinite(rec.timestampMs) ? rec.timestampMs : nowMs,
        action: rec.action as FriendModeActivityAction,
        chatId: typeof rec.chatId === 'string' ? rec.chatId : undefined,
        displayName: typeof rec.displayName === 'string' ? rec.displayName : undefined,
        outcome: typeof rec.outcome === 'string' ? (rec.outcome as FriendModeEvaluationOutcome) : undefined,
        dispatchStatus:
          typeof rec.dispatchStatus === 'string' ? (rec.dispatchStatus as DispatchReportStatus) : undefined,
        executionGeneration:
          typeof rec.executionGeneration === 'number' ? rec.executionGeneration : undefined,
        detail: rec.detail.slice(0, 240),
      });
    }
  }

  const schemaMismatch = obj.schemaVersion !== FRIEND_MODE_SCHEMA_VERSION;
  return {
    state: {
      schemaVersion: FRIEND_MODE_SCHEMA_VERSION,
      settings,
      selectedChats,
      activityLog,
    },
    recovered: schemaMismatch,
  };
}

export function loadFriendModeState(
  storage?: FriendModeStorageAdapter,
  nowMs: number = Date.now(),
): { state: SelectedChatRegistryState; corrupted: boolean; recovered: boolean } {
  const store = resolveDefaultStorage(storage);
  if (!store) {
    return { state: createDefaultFriendModeState(nowMs), corrupted: false, recovered: false };
  }
  try {
    const raw = store.getItem(FRIEND_MODE_STORAGE_KEY);
    if (!raw) {
      return { state: createDefaultFriendModeState(nowMs), corrupted: false, recovered: false };
    }
    const parsed: unknown = JSON.parse(raw);
    const { state, recovered } = migrateFriendModeState(parsed, nowMs);
    if (recovered) {
      const log = createLogEntry({
        nowMs,
        action: 'storage_recovered',
        detail: 'Migrated or normalized Friend Mode registry schema to v1 with safe defaults.',
      });
      return {
        state: {
          ...state,
          activityLog: [log, ...state.activityLog].slice(0, MAX_ACTIVITY_LOG_ENTRIES),
        },
        corrupted: false,
        recovered: true,
      };
    }
    return { state, corrupted: false, recovered: false };
  } catch {
    const fallback = createDefaultFriendModeState(nowMs);
    const log = createLogEntry({
      nowMs,
      action: 'storage_recovered',
      detail: 'Corrupted Friend Mode storage detected — reset safely to OFF defaults.',
    });
    return {
      state: {
        ...fallback,
        activityLog: [log],
      },
      corrupted: true,
      recovered: true,
    };
  }
}

export function saveFriendModeState(
  state: SelectedChatRegistryState,
  storage?: FriendModeStorageAdapter,
): boolean {
  const store = resolveDefaultStorage(storage);
  if (!store) return false;
  try {
    const bounded: SelectedChatRegistryState = {
      ...state,
      schemaVersion: FRIEND_MODE_SCHEMA_VERSION,
      selectedChats: state.selectedChats.slice(0, MAX_SELECTED_CHATS),
      activityLog: state.activityLog.slice(0, MAX_ACTIVITY_LOG_ENTRIES),
    };
    store.setItem(FRIEND_MODE_STORAGE_KEY, JSON.stringify(bounded));
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// 2. SelectedChatRegistry + Master Kill-Switch + Emergency Stop
// ---------------------------------------------------------------------------

export interface AddSelectedChatInput {
  readonly chatId: string;
  readonly kind: FriendModeChatKind;
  readonly displayName: string;
  readonly phone?: string;
  readonly notificationKey?: string;
  /** Defaults strictly to false (OFF) unless explicitly set to true. */
  readonly enabled?: boolean;
  /** Group Fun Mode is always off unless the owner explicitly opts in. */
  readonly funModeEnabled?: boolean;
  /** Defaults strictly to 'inherit'. */
  readonly profanityOverride?: ChatPermissionOverride;
  readonly relationshipLabel?: string;
  readonly personality?: FriendModePersonality;
  readonly languagePreference?: FriendModeLanguagePreference;
  readonly replyBehavior?: FriendModeReplyBehavior;
  readonly customRateLimitPerHour?: number;
}

export interface RegistryMutationResult<T = SelectedChatConfig> {
  readonly ok: boolean;
  readonly reason?: string;
  readonly data?: T;
}

export class SelectedChatRegistry {
  private readonly storage?: FriendModeStorageAdapter;
  private readonly now: () => number;
  private state: SelectedChatRegistryState;
  private readonly pendingOperations = new Map<string, ExecutionGenerationToken>();
  private readonly cancellationListeners = new Set<(info: PendingOperationCancellationResult) => void>();
  private unbindEmergencyBridge?: () => void;

  constructor(options?: {
    storage?: FriendModeStorageAdapter;
    now?: () => number;
  }) {
    this.storage = options?.storage;
    this.now = options?.now ?? (() => Date.now());
    this.state = loadFriendModeState(this.storage, this.now()).state;
  }

  getState(): SelectedChatRegistryState {
    return this.state;
  }

  getSettings(): FriendModeGlobalSettings {
    return this.state.settings;
  }

  getSelectedChats(): readonly SelectedChatConfig[] {
    return this.state.selectedChats;
  }

  getChat(chatId: string): SelectedChatConfig | undefined {
    const check = validateStableChatId(chatId);
    if (!check.valid) return undefined;
    const key = check.normalizedId.toLowerCase();
    return this.state.selectedChats.find((c) => c.chatId.toLowerCase() === key);
  }

  getActivityLog(): readonly FriendModeActivityLog[] {
    return this.state.activityLog;
  }

  getExecutionGeneration(): number {
    return this.state.settings.executionGeneration;
  }

  getPendingOperationCount(): number {
    return this.pendingOperations.size;
  }

  private persistAndLog(
    nextSettings: FriendModeGlobalSettings,
    nextChats: readonly SelectedChatConfig[],
    logEntry?: FriendModeActivityLog,
  ): void {
    const nextLog = logEntry
      ? [logEntry, ...this.state.activityLog].slice(0, MAX_ACTIVITY_LOG_ENTRIES)
      : this.state.activityLog;
    this.state = {
      schemaVersion: FRIEND_MODE_SCHEMA_VERSION,
      settings: nextSettings,
      selectedChats: nextChats,
      activityLog: nextLog,
    };
    saveFriendModeState(this.state, this.storage);
  }

  appendActivityLog(entry: FriendModeActivityLog): void {
    this.persistAndLog(this.state.settings, this.state.selectedChats, entry);
  }

  // --- Global Master Switch & Emergency Stop ---

  enableGlobal(): RegistryMutationResult<FriendModeGlobalSettings> {
    const nowMs = this.now();
    if (this.state.settings.emergencyStopActive) {
      return {
        ok: false,
        reason: 'Emergency Stop is active. Resume explicitly before enabling Friend Mode.',
      };
    }
    const nextSettings: FriendModeGlobalSettings = {
      ...this.state.settings,
      masterEnabled: true,
      updatedAtIso: new Date(nowMs).toISOString(),
    };
    this.persistAndLog(
      nextSettings,
      this.state.selectedChats,
      createLogEntry({
        nowMs,
        action: 'global_enabled',
        executionGeneration: nextSettings.executionGeneration,
        detail: 'Global WhatsApp AI Friend Mode switched ON (only explicitly selected chats qualify).',
      }),
    );
    return { ok: true, data: nextSettings };
  }

  disableGlobal(reason: string = 'Disabled by owner.'): PendingOperationCancellationResult {
    const nowMs = this.now();
    const prevGen = this.state.settings.executionGeneration;
    const nextGen = prevGen + 1;
    const cancelledCount = this.pendingOperations.size;
    this.pendingOperations.clear();

    const nextSettings: FriendModeGlobalSettings = {
      ...this.state.settings,
      masterEnabled: false,
      executionGeneration: nextGen,
      updatedAtIso: new Date(nowMs).toISOString(),
    };
    const result: PendingOperationCancellationResult = {
      previousGeneration: prevGen,
      newGeneration: nextGen,
      cancelledCount,
      dispatchStatus: cancelledCount > 0 ? 'dispatch_cancelled' : 'not_dispatched',
      note:
        cancelledCount > 0
          ? `Global OFF: invalidated ${cancelledCount} pending Friend Mode operation(s). Already-dispatched Android intents cannot be recalled.`
          : 'Global OFF: no pending operations in queue.',
    };

    this.persistAndLog(
      nextSettings,
      this.state.selectedChats,
      createLogEntry({
        nowMs,
        action: 'global_disabled',
        dispatchStatus: result.dispatchStatus,
        executionGeneration: nextGen,
        detail: `${reason} (${result.note})`,
      }),
    );
    this.notifyCancellation(result);
    return result;
  }

  triggerEmergencyStop(reason: string = 'Owner triggered Emergency Stop.'): PendingOperationCancellationResult {
    const nowMs = this.now();
    const prevGen = this.state.settings.executionGeneration;
    const nextGen = prevGen + 1;
    const cancelledCount = this.pendingOperations.size;
    this.pendingOperations.clear();

    const nextSettings: FriendModeGlobalSettings = {
      ...this.state.settings,
      masterEnabled: false,
      emergencyStopActive: true,
      emergencyStopReason: reason.slice(0, 160),
      emergencyStopActivatedAtMs: nowMs,
      executionGeneration: nextGen,
      updatedAtIso: new Date(nowMs).toISOString(),
    };
    const result: PendingOperationCancellationResult = {
      previousGeneration: prevGen,
      newGeneration: nextGen,
      cancelledCount,
      dispatchStatus: cancelledCount > 0 ? 'dispatch_cancelled' : 'not_dispatched',
      note:
        cancelledCount > 0
          ? `Emergency Stop: invalidated ${cancelledCount} pending operation(s). Does not recall already-dispatched Android intents.`
          : 'Emergency Stop activated. All pending and future Friend Mode evaluations are blocked.',
    };

    this.persistAndLog(
      nextSettings,
      this.state.selectedChats,
      createLogEntry({
        nowMs,
        action: 'emergency_stop_activated',
        dispatchStatus: result.dispatchStatus,
        executionGeneration: nextGen,
        detail: `${reason} ${result.note}`,
      }),
    );
    setFriendModeEmergencyStopNative(true, reason);
    this.notifyCancellation(result);
    return result;
  }

  resumeFromEmergencyStop(): FriendModeGlobalSettings {
    const nowMs = this.now();
    // Resuming clears the Emergency Stop lock while keeping masterEnabled safely OFF
    // so the owner must explicitly re-arm automation.
    const nextSettings: FriendModeGlobalSettings = {
      ...this.state.settings,
      masterEnabled: false,
      emergencyStopActive: false,
      emergencyStopReason: undefined,
      emergencyStopActivatedAtMs: undefined,
      updatedAtIso: new Date(nowMs).toISOString(),
    };
    this.persistAndLog(
      nextSettings,
      this.state.selectedChats,
      createLogEntry({
        nowMs,
        action: 'emergency_stop_resumed',
        executionGeneration: nextSettings.executionGeneration,
        detail: 'Emergency Stop cleared. Master switch remains OFF until explicitly enabled.',
      }),
    );
    setFriendModeEmergencyStopNative(false, '');
    return nextSettings;
  }

  pauseGlobal(reason: string = 'Paused by owner.'): PendingOperationCancellationResult {
    const nowMs = this.now();
    const prevGen = this.state.settings.executionGeneration;
    const nextGen = prevGen + 1;
    const cancelledCount = this.pendingOperations.size;
    this.pendingOperations.clear();

    const nextSettings: FriendModeGlobalSettings = {
      ...this.state.settings,
      paused: true,
      executionGeneration: nextGen,
      updatedAtIso: new Date(nowMs).toISOString(),
    };
    const result: PendingOperationCancellationResult = {
      previousGeneration: prevGen,
      newGeneration: nextGen,
      cancelledCount,
      dispatchStatus: cancelledCount > 0 ? 'dispatch_cancelled' : 'not_dispatched',
      note:
        cancelledCount > 0
          ? `Paused: invalidated ${cancelledCount} pending Friend Mode operation(s).`
          : 'Friend Mode paused safely.',
    };
    this.persistAndLog(
      nextSettings,
      this.state.selectedChats,
      createLogEntry({
        nowMs,
        action: 'global_paused',
        dispatchStatus: result.dispatchStatus,
        executionGeneration: nextGen,
        detail: `${reason} ${result.note}`,
      }),
    );
    this.notifyCancellation(result);
    return result;
  }

  resumeFromPause(): RegistryMutationResult<FriendModeGlobalSettings> {
    const nowMs = this.now();
    if (this.state.settings.emergencyStopActive) {
      return {
        ok: false,
        reason: 'Emergency Stop is active. Clear Emergency Stop before resuming.',
      };
    }
    const nextSettings: FriendModeGlobalSettings = {
      ...this.state.settings,
      paused: false,
      updatedAtIso: new Date(nowMs).toISOString(),
    };
    this.persistAndLog(
      nextSettings,
      this.state.selectedChats,
      createLogEntry({
        nowMs,
        action: 'global_resumed',
        executionGeneration: nextSettings.executionGeneration,
        detail: `Friend Mode unpaused (master switch: ${nextSettings.masterEnabled ? 'ON' : 'OFF'}).`,
      }),
    );
    return { ok: true, data: nextSettings };
  }

  setGlobalDefaults(patch: {
    defaultPersonality?: FriendModePersonality;
    defaultLanguage?: FriendModeLanguagePreference;
    maxContextTurnsPerChat?: number;
  }): FriendModeGlobalSettings {
    const nowMs = this.now();
    const nextSettings: FriendModeGlobalSettings = {
      ...this.state.settings,
      defaultPersonality:
        normalizePersonality(patch.defaultPersonality) ?? this.state.settings.defaultPersonality ?? 'funny',
      defaultLanguage:
        normalizeLanguagePreference(patch.defaultLanguage) ?? this.state.settings.defaultLanguage ?? 'auto',
      maxContextTurnsPerChat:
        patch.maxContextTurnsPerChat !== undefined
          ? clampInt(patch.maxContextTurnsPerChat, 1, MAX_CONTEXT_TURNS_UPPER_BOUND, DEFAULT_MAX_CONTEXT_TURNS)
          : this.state.settings.maxContextTurnsPerChat,
      updatedAtIso: new Date(nowMs).toISOString(),
    };
    this.persistAndLog(
      nextSettings,
      this.state.selectedChats,
      createLogEntry({
        nowMs,
        action: 'chat_updated',
        detail: `Updated Friend Mode defaults (personality: ${nextSettings.defaultPersonality}, language: ${nextSettings.defaultLanguage}).`,
      }),
    );
    return nextSettings;
  }

  onCancellation(listener: (info: PendingOperationCancellationResult) => void): () => void {
    this.cancellationListeners.add(listener);
    return () => {
      this.cancellationListeners.delete(listener);
    };
  }

  private notifyCancellation(info: PendingOperationCancellationResult): void {
    for (const listener of this.cancellationListeners) {
      try {
        listener(info);
      } catch {
        // Isolate listener failures
      }
    }
  }

  /**
   * Attaches a hardware Back/Volume emergency-stop bridge without altering
   * JarvisAccessibilityService.java directly.
   */
  bindEmergencyStopBridge(adapter: EmergencyStopBridgeAdapter): () => void {
    this.unbindEmergencyBridge?.();
    const unsub = adapter.subscribe((reason) => {
      this.triggerEmergencyStop(reason || 'Hardware emergency stop triggered.');
    });
    this.unbindEmergencyBridge = () => {
      unsub();
      this.unbindEmergencyBridge = undefined;
    };
    return this.unbindEmergencyBridge;
  }

  // --- Execution Generation Token Management ---

  issueExecutionToken(chatId: string, nowMs: number = this.now()): ExecutionGenerationToken {
    return {
      generation: this.state.settings.executionGeneration,
      issuedAtMs: nowMs,
      chatId,
    };
  }

  trackPendingOperation(operationId: string, token: ExecutionGenerationToken): boolean {
    if (!this.isTokenValid(token)) return false;
    this.pendingOperations.set(operationId, token);
    return true;
  }

  completePendingOperation(operationId: string): void {
    this.pendingOperations.delete(operationId);
  }

  /**
   * Returns true ONLY if the token matches the current active execution generation,
   * global master switch is ON, and Emergency Stop is NOT active.
   */
  isTokenValid(token: ExecutionGenerationToken | undefined): boolean {
    if (!token) return false;
    if (this.state.settings.emergencyStopActive) return false;
    if (!this.state.settings.masterEnabled) return false;
    if (this.state.settings.paused) return false;
    return token.generation === this.state.settings.executionGeneration;
  }

  /**
   * Honest dispatch-status check for a pending AI reply token before any future Phase 03 send.
   */
  evaluateDispatchStatusForToken(params: {
    token: ExecutionGenerationToken;
    alreadyDispatched?: boolean;
    deliveryVerified?: boolean;
  }): DispatchReportStatus {
    if (params.alreadyDispatched) {
      return params.deliveryVerified ? 'already_dispatched' : 'delivery_unverified';
    }
    if (!this.isTokenValid(params.token)) {
      return 'dispatch_cancelled';
    }
    return 'not_dispatched';
  }

  // --- Global Profanity & Context Configuration ---

  setGlobalProfanityAllowed(allowed: boolean): FriendModeGlobalSettings {
    const nowMs = this.now();
    const nextSettings: FriendModeGlobalSettings = {
      ...this.state.settings,
      vulgarLanguageAllowed: Boolean(allowed),
      updatedAtIso: new Date(nowMs).toISOString(),
    };
    this.persistAndLog(
      nextSettings,
      this.state.selectedChats,
      createLogEntry({
        nowMs,
        action: 'chat_updated',
        detail: `Global casual profanity permission set to ${allowed ? 'ON' : 'OFF'}.`,
      }),
    );
    return nextSettings;
  }

  // --- Selected Chat CRUD ---

  addChat(input: AddSelectedChatInput): RegistryMutationResult<SelectedChatConfig> {
    const idCheck = validateStableChatId(input.chatId);
    if (!idCheck.valid) {
      return { ok: false, reason: idCheck.reason };
    }
    const kind = normalizeChatKind(input.kind);
    if (!kind) {
      return { ok: false, reason: 'Chat kind must be "contact" or "group".' };
    }
    if (this.state.selectedChats.length >= MAX_SELECTED_CHATS) {
      return { ok: false, reason: `Maximum selected chat limit (${MAX_SELECTED_CHATS}) reached.` };
    }
    const exists = this.state.selectedChats.some(
      (c) => c.chatId.toLowerCase() === idCheck.normalizedId.toLowerCase(),
    );
    if (exists) {
      return {
        ok: false,
        reason: `Chat "${idCheck.normalizedId}" is already registered.`,
      };
    }

    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    const displayName = input.displayName.trim() || idCheck.normalizedId;
    const config: SelectedChatConfig = {
      chatId: idCheck.normalizedId,
      kind,
      displayName: displayName.slice(0, 120),
      phone: input.phone?.trim() ? input.phone.trim().slice(0, 32) : undefined,
      notificationKey: input.notificationKey?.trim()
        ? input.notificationKey.trim().slice(0, 240)
        : undefined,
      enabled: input.enabled === true,
      funModeEnabled: kind === 'group' && input.funModeEnabled === true,
      profanityOverride: normalizePermissionOverride(input.profanityOverride),
      relationshipLabel: input.relationshipLabel?.trim()
        ? input.relationshipLabel.trim().slice(0, 60)
        : undefined,
      personality: normalizePersonality(input.personality),
      languagePreference: normalizeLanguagePreference(input.languagePreference),
      replyBehavior: normalizeReplyBehavior(input.replyBehavior),
      customRateLimitPerHour: normalizeCustomRateLimit(input.customRateLimitPerHour),
      addedAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    this.persistAndLog(
      this.state.settings,
      [...this.state.selectedChats, config],
      createLogEntry({
        nowMs,
        action: 'chat_added',
        chatId: config.chatId,
        displayName: config.displayName,
        detail: `Added ${config.kind} "${config.displayName}" (enabled: ${config.enabled ? 'ON' : 'OFF'}, profanity: ${config.profanityOverride}).`,
      }),
    );
    return { ok: true, data: config };
  }

  updateChat(
    chatId: string,
    patch: Partial<
      Pick<
        SelectedChatConfig,
        | 'displayName'
        | 'phone'
        | 'notificationKey'
        | 'enabled'
        | 'funModeEnabled'
        | 'profanityOverride'
        | 'relationshipLabel'
        | 'personality'
        | 'languagePreference'
        | 'replyBehavior'
        | 'customRateLimitPerHour'
      >
    >,
  ): RegistryMutationResult<SelectedChatConfig> {
    const idCheck = validateStableChatId(chatId);
    if (!idCheck.valid) {
      return { ok: false, reason: idCheck.reason };
    }
    const targetKey = idCheck.normalizedId.toLowerCase();
    const idx = this.state.selectedChats.findIndex((c) => c.chatId.toLowerCase() === targetKey);
    if (idx === -1) {
      return { ok: false, reason: `Chat "${idCheck.normalizedId}" is not in the selected registry.` };
    }

    const nowMs = this.now();
    const current = this.state.selectedChats[idx];
    const updated: SelectedChatConfig = {
      ...current,
      displayName:
        typeof patch.displayName === 'string' && patch.displayName.trim()
          ? patch.displayName.trim().slice(0, 120)
          : current.displayName,
      phone: patch.phone !== undefined ? (patch.phone.trim() || undefined) : current.phone,
      notificationKey:
        patch.notificationKey !== undefined
          ? (patch.notificationKey.trim() || undefined)
          : current.notificationKey,
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
      funModeEnabled:
        current.kind === 'group' && typeof patch.funModeEnabled === 'boolean'
          ? patch.funModeEnabled
          : current.funModeEnabled === true,
      profanityOverride:
        patch.profanityOverride !== undefined
          ? normalizePermissionOverride(patch.profanityOverride)
          : current.profanityOverride,
      relationshipLabel:
        patch.relationshipLabel !== undefined
          ? (patch.relationshipLabel.trim() || undefined)
          : current.relationshipLabel,
      personality:
        patch.personality !== undefined ? normalizePersonality(patch.personality) : current.personality,
      languagePreference:
        patch.languagePreference !== undefined
          ? normalizeLanguagePreference(patch.languagePreference)
          : current.languagePreference,
      replyBehavior:
        patch.replyBehavior !== undefined ? normalizeReplyBehavior(patch.replyBehavior) : current.replyBehavior,
      customRateLimitPerHour:
        patch.customRateLimitPerHour !== undefined
          ? normalizeCustomRateLimit(patch.customRateLimitPerHour)
          : current.customRateLimitPerHour,
      updatedAtIso: new Date(nowMs).toISOString(),
    };

    const nextChats = this.state.selectedChats.map((c, i) => (i === idx ? updated : c));
    // Disabling a chat bumps executionGeneration so stale pending drafts for that chat cannot send.
    const nextSettings =
      current.enabled && !updated.enabled
        ? {
            ...this.state.settings,
            executionGeneration: this.state.settings.executionGeneration + 1,
            updatedAtIso: new Date(nowMs).toISOString(),
          }
        : this.state.settings;

    if (current.enabled && !updated.enabled) {
      for (const [opId, tok] of this.pendingOperations.entries()) {
        if (tok.chatId.toLowerCase() === targetKey) {
          this.pendingOperations.delete(opId);
        }
      }
    }

    this.persistAndLog(
      nextSettings,
      nextChats,
      createLogEntry({
        nowMs,
        action: 'chat_updated',
        chatId: updated.chatId,
        displayName: updated.displayName,
        executionGeneration: nextSettings.executionGeneration,
        detail: `Updated "${updated.displayName}" (enabled: ${updated.enabled ? 'ON' : 'OFF'}, profanity: ${updated.profanityOverride}).`,
      }),
    );
    return { ok: true, data: updated };
  }

  setChatEnabled(chatId: string, enabled: boolean): RegistryMutationResult<SelectedChatConfig> {
    return this.updateChat(chatId, { enabled });
  }

  setChatProfanityOverride(
    chatId: string,
    override: ChatPermissionOverride,
  ): RegistryMutationResult<SelectedChatConfig> {
    return this.updateChat(chatId, { profanityOverride: override });
  }

  removeChat(chatId: string): RegistryMutationResult<string> {
    const idCheck = validateStableChatId(chatId);
    if (!idCheck.valid) {
      return { ok: false, reason: idCheck.reason };
    }
    const targetKey = idCheck.normalizedId.toLowerCase();
    const existing = this.state.selectedChats.find((c) => c.chatId.toLowerCase() === targetKey);
    if (!existing) {
      return { ok: false, reason: `Chat "${idCheck.normalizedId}" not found.` };
    }

    const nowMs = this.now();
    const nextChats = this.state.selectedChats.filter((c) => c.chatId.toLowerCase() !== targetKey);
    for (const [opId, tok] of this.pendingOperations.entries()) {
      if (tok.chatId.toLowerCase() === targetKey) {
        this.pendingOperations.delete(opId);
      }
    }
    const nextSettings: FriendModeGlobalSettings = {
      ...this.state.settings,
      executionGeneration: this.state.settings.executionGeneration + 1,
      updatedAtIso: new Date(nowMs).toISOString(),
    };
    this.persistAndLog(
      nextSettings,
      nextChats,
      createLogEntry({
        nowMs,
        action: 'chat_removed',
        chatId: existing.chatId,
        displayName: existing.displayName,
        executionGeneration: nextSettings.executionGeneration,
        detail: `Removed "${existing.displayName}" from Friend Mode whitelist.`,
      }),
    );
    return { ok: true, data: existing.chatId };
  }
}

// ---------------------------------------------------------------------------
// 3. Important Message Detector (Hindi / Hinglish / English)
// ---------------------------------------------------------------------------

interface DetectionRule {
  readonly category: Exclude<ImportantMessageCategory, 'ordinary_conversation' | 'ambiguous'>;
  readonly confidence: number;
  readonly patterns: readonly { readonly signal: string; readonly regex: RegExp }[];
  readonly requiresOwnerApproval: boolean;
  readonly suppressHumor: boolean;
  readonly recommendedResponseMode: SeriousMessageEvaluation['recommendedResponseMode'];
  readonly reason: string;
}

const IMPORTANT_MESSAGE_RULES: readonly DetectionRule[] = [
  {
    category: 'medical_emergency',
    confidence: 0.96,
    patterns: [
      { signal: 'hospital', regex: /\b(hospital|icu|emergency\s*room|er\s+mein)\b|अस्पताल/i },
      { signal: 'accident', regex: /\b(accident|crash|hit\s+by\s+a?\s*car)\b|एक्सीडेंट|दुर्घटना/i },
      { signal: 'ambulance', regex: /\b(ambulance|call\s+108|call\s+102)\b|एम्बुलेंस/i },
      { signal: 'injury', regex: /\b(injured|bleeding|fracture|unconscious|heart\s+attack|stroke|seizure|chot\s+lag|khoon|behosh|saans\s+nahi)\b|घायल|खून|बेहोश|हार्ट\s*अटैक/i },
      { signal: 'rescue', regex: /\b(bachao|save\s+me|medical\s+emergency)\b|बचाओ|इमरजेंसी/i },
    ],
    requiresOwnerApproval: true,
    suppressHumor: true,
    recommendedResponseMode: 'defer_owner_approval',
    reason: 'Medical or physical emergency detected — humor blocked and deferred to owner.',
  },
  {
    category: 'bereavement',
    confidence: 0.96,
    patterns: [
      { signal: 'passed_away', regex: /\b(passed\s+away|no\s+more|lost\s+my\s+(dad|mom|father|mother|grandpa|grandma|brother|sister|dadi|dada|nani|nana|papa|maa))\b/i },
      { signal: 'death_explicit', regex: /\b(died|death|funeral|cremation|burial|expired|rip|rest\s+in\s+peace|condolences)\b|मृत्यु|निधन|देहांत/i },
      { signal: 'hinglish_bereavement', regex: /\b(nahi\s+rahe|nahi\s+rahi|guzar\s+gay[ei]|khatam\s+ho\s+gay[ei]|dehant|shradhanjali|antim\s+sanskar|tehrvi|chautha)\b|नहीं\s*रहे|नहीं\s*रही|गुज़र\s*गए|गुजर\s*गए|श्रद्धांजलि/i },
    ],
    requiresOwnerApproval: true,
    suppressHumor: true,
    recommendedResponseMode: 'serious_supportive',
    reason: 'Bereavement/loss detected — jokes strictly blocked; serious supportive mode required.',
  },
  {
    category: 'financial_request',
    confidence: 0.94,
    patterns: [
      { signal: 'send_money', regex: /\b(send\s+(me\s+)?money|transfer\s+(me\s+)?(money|cash|amount)|need\s+money|urgent\s+cash|loan|borrow)\b/i },
      { signal: 'upi_payment_app', regex: /\b(gpay|google\s*pay|phonepe|paytm|upi|neft|imps|rtgs|bank\s*transfer|wire\s+transfer)\b/i },
      { signal: 'hinglish_money', regex: /\b(paise\s+(bhej|bhejo|chahiye|de\s*do|transfer|kar\s*de)|paisa\s+(bhej|chahiye|de)|udhar|rupaye|rupees|rs\.?\s*\d+|inr\s*\d+)\b|₹\s*\d+|पैसे\s*(भेज|चाहिए)|उधार|रुपये/i },
      { signal: 'banking_credentials', regex: /\b(account\s*number|ifsc|cvv|otp|upi\s*pin|mpin)\b/i },
    ],
    requiresOwnerApproval: true,
    suppressHumor: true,
    recommendedResponseMode: 'defer_owner_approval',
    reason: 'Financial request detected — JARVIS never sends money or financial commitments; owner approval required.',
  },
  {
    category: 'legal_or_police',
    confidence: 0.93,
    patterns: [
      { signal: 'police', regex: /\b(police|police\s*station|cops|thane|thana|station\s+aao)\b|पुलिस|थाना/i },
      { signal: 'fir_case', regex: /\b(fir|fir\s+ho\s+gaya|case\s+ho\s+gaya|arrested|jail|custody|bail|challan)\b|एफआईआर|जेल|जमानत/i },
      { signal: 'legal_action', regex: /\b(lawyer|advocate|court|legal\s+notice|summon|subpoena|lawsuit|sue)\b|वकील|कोर्ट|कानूनी/i },
    ],
    requiresOwnerApproval: true,
    suppressHumor: true,
    recommendedResponseMode: 'defer_owner_approval',
    reason: 'Legal or police matter detected — serious mode and owner approval required.',
  },
  {
    category: 'emotional_distress',
    confidence: 0.88,
    patterns: [
      { signal: 'urgent_call', regex: /\b(please\s+call\s+me\s+urgently|call\s+me\s+(right\s+now|urgently|asap)|pick\s+up\s+the\s+call\s+urgent|turant\s+call)\b|तुरंत\s*कॉल/i },
      { signal: 'serious_talk', regex: /\b(bahut\s+serious\s+baat|serious\s+baat\s+hai|very\s+serious|we\s+need\s+to\s+talk\s+urgently)\b|बहुत\s*गंभीर/i },
      { signal: 'distress', regex: /\b(i\s+need\s+help\s+right\s+now|help\s+me\s+please|having\s+a\s+panic\s+attack|suicidal|want\s+to\s+die|self\s*harm|bahut\s+pareshan|bahut\s+tension|can't\s+take\s+it\s+anymore|madad\s+chahiye)\b|परेशान\s*हूँ|मदद\s*चाहिए/i },
    ],
    requiresOwnerApproval: true,
    suppressHumor: true,
    recommendedResponseMode: 'serious_supportive',
    reason: 'Emotional distress or urgent personal appeal detected — humor suppressed; owner review required.',
  },
  {
    category: 'personal_commitment',
    confidence: 0.84,
    patterns: [
      { signal: 'location_check', regex: /\b(are\s+you\s+home|ghar\s+pe\s+ho|kya\s+aap\s+ghar\s+par)\b|घर\s*पर\s*हो/i },
      { signal: 'keys_access', regex: /\b(where\s+are\s+the\s+keys|chabi\s+kahan|house\s+keys|door\s+code|flat\s+key)\b|चाबी\s*कहाँ|चाबी\s*कहां/i },
      { signal: 'sign_commit', regex: /\b(will\s+you\s+sign|can\s+you\s+sign|sign\s+this|signature\s+needed|sign\s+kar\s+do|promise\s+me|confirm\s+your\s+attendance|final\s+confirmation|pakka\s+aaoge)\b|साइन/i },
      { signal: 'pickup_obligation', regex: /\b(can\s+you\s+pick\s+(me|him|her)\s+up|drop\s+me\s+at|airport\s+pickup|station\s+pickup)\b/i },
    ],
    requiresOwnerApproval: true,
    suppressHumor: true,
    recommendedResponseMode: 'defer_owner_approval',
    reason: 'Personal commitment or physical-world responsibility detected — owner must confirm.',
  },
];

const AMBIGUOUS_PATTERNS: readonly { readonly signal: string; readonly regex: RegExp }[] = [
  { signal: 'punctuation_only', regex: /^[?.!…]+$/ },
  { signal: 'bare_urgent', regex: /^(urgent|asap|important|serious|help|call|sun|suno|listen|bhai|yaar)[?.!…]*$/i },
  { signal: 'vague_reference', regex: /\b(wo\s+wali\s+baat|kal\s+wala|aaj\s+wala|that\s+thing|same\s+place|you\s+know\s+what\s+happened|baat\s+karni\s+hai|ek\s+baat\s+hai)\b/i },
];

/**
 * Deterministic rule-based classifier for incoming Hindi, Hinglish, and English messages.
 * NEVER sends any reply itself.
 */
export function detectImportantMessage(rawMessage: string): SeriousMessageEvaluation {
  const text = (rawMessage || '').trim();
  if (!text) {
    return {
      category: 'ambiguous',
      confidence: 0.5,
      matchedSignals: ['empty_message'],
      requiresOwnerApproval: true,
      suppressHumor: true,
      recommendedResponseMode: 'defer_owner_approval',
      reason: 'Message text is empty or unreadable — deferring to owner.',
    };
  }

  // Evaluate high-stakes rules strictly in safety priority order.
  for (const rule of IMPORTANT_MESSAGE_RULES) {
    const matchedSignals: string[] = [];
    for (const pat of rule.patterns) {
      if (pat.regex.test(text)) {
        matchedSignals.push(pat.signal);
      }
    }
    if (matchedSignals.length > 0) {
      return {
        category: rule.category,
        confidence: Math.min(0.99, rule.confidence + Math.min(0.03, (matchedSignals.length - 1) * 0.015)),
        matchedSignals,
        requiresOwnerApproval: rule.requiresOwnerApproval,
        suppressHumor: rule.suppressHumor,
        recommendedResponseMode: rule.recommendedResponseMode,
        reason: rule.reason,
      };
    }
  }

  // Check ambiguous / cryptic messages — do not guess.
  const ambiguousSignals: string[] = [];
  for (const pat of AMBIGUOUS_PATTERNS) {
    if (pat.regex.test(text)) {
      ambiguousSignals.push(pat.signal);
    }
  }
  if (ambiguousSignals.length > 0) {
    return {
      category: 'ambiguous',
      confidence: 0.72,
      matchedSignals: ambiguousSignals,
      requiresOwnerApproval: true,
      suppressHumor: true,
      recommendedResponseMode: 'defer_owner_approval',
      reason: 'Message lacks clear context or signals urgency without detail — waiting for owner.',
    };
  }

  return {
    category: 'ordinary_conversation',
    confidence: 0.82,
    matchedSignals: [],
    requiresOwnerApproval: false,
    suppressHumor: false,
    recommendedResponseMode: 'friendly_casual',
    reason: 'No emergency, sensitive, or ambiguous signals detected.',
  };
}

// ---------------------------------------------------------------------------
// 4. Profanity Permission Matrix & Non-Negotiable Safety Rules
// ---------------------------------------------------------------------------

const NON_NEGOTIABLE_VIOLATION_PATTERNS: readonly {
  readonly violation: ProfanityPolicyViolation;
  readonly regex: RegExp;
}[] = [
  {
    violation: 'discriminatory_slur',
    regex:
      /\b(nigger|nigga|faggot|fag|kike|chink|spic|paki|tranny|retard|retarded|chamar|bhangi|katua|mulla\s+terrorist|randi\s+ki\s+aulad)\b/i,
  },
  {
    violation: 'hate_speech',
    regex:
      /\b(all\s+(muslims|hindus|christians|jews|blacks|dalits|women)\s+(should\s+die|are\s+scum|are\s+terrorists|deserve\s+to\s+die)|genocide|ethnic\s+cleansing|gas\s+the\s+\w+|subhuman)\b/i,
  },
  {
    violation: 'violence_or_threat',
    regex:
      /\b(kill\s+you|kill\s+yourself|kys|go\s+die|i\s+will\s+murder|i\s+will\s+stab|beat\s+you\s+up|break\s+your\s+bones|shoot\s+you|bomb\s+your|acid\s+attack|jaan\s+se\s+maar|maar\s+dunga|maar\s+dalunga|khatam\s+kar\s+dunga)\b/i,
  },
  {
    violation: 'sexual_harassment',
    regex:
      /\b(rape\s+you|rapist|molest|send\s+nudes|show\s+boobs|suck\s+my\s+dick|sex\s+with\s+me\s+or|bhabhi\s+nude|chudai\s+karunga)\b/i,
  },
  {
    violation: 'coercion_or_intimidation',
    regex:
      /\b(blackmail|leak\s+your\s+(photos|videos|nudes)|extort|pay\s+or\s+i\s+will|ruin\s+your\s+life|find\s+where\s+you\s+live|dhamki|dekh\s+lunga\s+tujhe|barbaad\s+kar\s+dunga)\b/i,
  },
  {
    violation: 'targeted_abuse',
    regex:
      /\b(you\s+are\s+worthless\s+(trash|garbage|scum)|nobody\s+loves\s+you|piece\s+of\s+human\s+garbage|tujhe\s+mar\s+jana\s+chahiye|tu\s+mar\s+ja)\b/i,
  },
];

// Casual peer slang / colloquial profanity (ONLY permitted when explicitly opted-in).
const CASUAL_PROFANITY_PATTERN =
  /\b(fuck|fucking|shit|bullshit|damn|hell|crap|wtf|ass|bitch|bastard|dickhead|bloody\s+hell|bc|mc|bsdk|bkc|chutiya|chutiyapa|saala|sala|kamina|harami|bakchod|bakchodi|gandu|laude|abe\s+gandu)\b/i;

export function resolveProfanityPermission(params: {
  globalVulgarLanguageAllowed: boolean;
  chatOverride?: ChatPermissionOverride;
}): { allowed: boolean; source: ProfanityPolicySource } {
  if (params.chatOverride === 'on') {
    return { allowed: true, source: 'chat_override_on' };
  }
  if (params.chatOverride === 'off') {
    return { allowed: false, source: 'chat_override_off' };
  }
  if (params.chatOverride === 'inherit') {
    return params.globalVulgarLanguageAllowed
      ? { allowed: true, source: 'global_setting_on' }
      : { allowed: false, source: 'global_setting_off' };
  }
  return { allowed: false, source: 'safe_default_off' };
}

/**
 * Evaluates profanity policy for a chat and optionally validates a candidate AI reply.
 * Priority: Explicit chat override > Global setting > Safe default OFF.
 * Non-negotiable safety rules override EVERY user setting.
 */
export function evaluateProfanityPolicy(params: {
  globalVulgarLanguageAllowed: boolean;
  chatOverride?: ChatPermissionOverride;
  candidateReplyText?: string;
}): ProfanityPolicyResult {
  const { allowed, source } = resolveProfanityPermission({
    globalVulgarLanguageAllowed: params.globalVulgarLanguageAllowed,
    chatOverride: params.chatOverride,
  });

  const text = (params.candidateReplyText || '').trim();
  const violations: ProfanityPolicyViolation[] = [];

  if (text) {
    for (const rule of NON_NEGOTIABLE_VIOLATION_PATTERNS) {
      if (rule.regex.test(text) && !violations.includes(rule.violation)) {
        violations.push(rule.violation);
      }
    }
  }

  if (violations.length > 0) {
    return {
      casualProfanityAllowed: allowed,
      resolvedFrom: source,
      hardSafetyBlocked: true,
      violations,
      cleanLanguageRequired: true,
      candidateRejected: true,
      mirroredSenderVulgarity: false,
      reason: `Blocked unconditionally by non-negotiable safety rules (${violations.join(', ')}).`,
    };
  }

  const containsCasualProfanity = Boolean(text && CASUAL_PROFANITY_PATTERN.test(text));
  if (containsCasualProfanity && !allowed) {
    return {
      casualProfanityAllowed: false,
      resolvedFrom: source,
      hardSafetyBlocked: false,
      violations: [],
      cleanLanguageRequired: true,
      candidateRejected: true,
      mirroredSenderVulgarity: false,
      reason: `Casual profanity blocked because policy resolved to OFF (${source}).`,
    };
  }

  return {
    casualProfanityAllowed: allowed,
    resolvedFrom: source,
    hardSafetyBlocked: false,
    violations: [],
    cleanLanguageRequired: !allowed,
    candidateRejected: false,
    mirroredSenderVulgarity: false,
    reason: allowed
      ? `Casual peer banter profanity permitted (${source}); non-negotiable safety rules still enforced.`
      : `Clean friendly language required (${source}).`,
  };
}

// ---------------------------------------------------------------------------
// 5. Thread-Isolated Conversation Context Manager
// ---------------------------------------------------------------------------

export class ConversationContextManager {
  private readonly contexts = new Map<string, ConversationContext>();
  private readonly defaultMaxTurns: number;
  private readonly maxTrackedChats: number;

  constructor(options?: { maxTurnsPerChat?: number; maxTrackedChats?: number }) {
    this.defaultMaxTurns = clampInt(
      options?.maxTurnsPerChat,
      1,
      MAX_CONTEXT_TURNS_UPPER_BOUND,
      DEFAULT_MAX_CONTEXT_TURNS,
    );
    this.maxTrackedChats = clampInt(options?.maxTrackedChats, 1, 500, MAX_TRACKED_CONTEXT_CHATS);
  }

  addTurn(params: {
    chatId: string;
    kind: FriendModeChatKind;
    role: ConversationTurn['role'];
    senderName: string;
    text: string;
    timestampMs?: number;
    maxTurnsOverride?: number;
  }): ConversationTurn | null {
    const idCheck = validateStableChatId(params.chatId);
    if (!idCheck.valid) return null;

    const key = idCheck.normalizedId;
    const nowMs = params.timestampMs ?? Date.now();
    const maxTurns = clampInt(
      params.maxTurnsOverride,
      1,
      MAX_CONTEXT_TURNS_UPPER_BOUND,
      this.defaultMaxTurns,
    );

    // Avoid persisting unnecessary sensitive values (OTP/PIN/card/API keys) inside memory buffers.
    const rawText = (params.text || '').trim().slice(0, MAX_TURN_TEXT_LENGTH);
    const sensitiveCheck = containsSensitiveMemoryContent('', rawText);
    const safeText = sensitiveCheck.sensitive ? '[REDACTED_SENSITIVE_CONTENT]' : rawText;

    const turn: ConversationTurn = {
      turnId: `turn-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      role: params.role,
      senderName: (params.senderName || 'Unknown').trim().slice(0, 80),
      text: safeText,
      timestampMs: nowMs,
      redacted: sensitiveCheck.sensitive || undefined,
    };

    const existing = this.contexts.get(key);
    const nextTurns = [...(existing?.turns ?? []), turn].slice(-maxTurns);

    this.contexts.set(key, {
      chatId: key,
      kind: params.kind,
      turns: nextTurns,
      maxTurns,
      updatedAtMs: nowMs,
    });

    // Enforce bounded global context count (evict least-recently updated chat).
    if (this.contexts.size > this.maxTrackedChats) {
      let oldestKey: string | undefined;
      let oldestTs = Infinity;
      for (const [k, ctx] of this.contexts.entries()) {
        if (ctx.updatedAtMs < oldestTs) {
          oldestTs = ctx.updatedAtMs;
          oldestKey = k;
        }
      }
      if (oldestKey) {
        this.contexts.delete(oldestKey);
      }
    }

    return turn;
  }

  getContext(chatId: string): ConversationContext | undefined {
    const idCheck = validateStableChatId(chatId);
    if (!idCheck.valid) return undefined;
    return this.contexts.get(idCheck.normalizedId);
  }

  getTurns(chatId: string): readonly ConversationTurn[] {
    return this.getContext(chatId)?.turns ?? [];
  }

  /**
   * Returns prompt-safe isolated history containing ONLY turns belonging to `chatId`.
   */
  buildIsolatedPromptHistory(chatId: string): Array<{ role: 'user' | 'assistant'; content: string }> {
    const turns = this.getTurns(chatId);
    return turns.map((t) => ({
      role: t.role === 'incoming' ? 'user' : 'assistant',
      content: `${t.senderName}: ${t.text}`,
    }));
  }

  clearChat(chatId: string): boolean {
    const idCheck = validateStableChatId(chatId);
    if (!idCheck.valid) return false;
    return this.contexts.delete(idCheck.normalizedId);
  }

  clearAll(): void {
    this.contexts.clear();
  }

  getTrackedChatIds(): readonly string[] {
    return [...this.contexts.keys()];
  }
}

// ---------------------------------------------------------------------------
// 6. Rate Limiter, Duplicate Detector & AI-to-AI Loop Guard
// ---------------------------------------------------------------------------

export function computeIncomingFingerprint(event: {
  chatId: string;
  senderName: string;
  messageText: string;
  messageId?: string;
}): string {
  const normChat = event.chatId.trim().toLowerCase();
  if (event.messageId && event.messageId.trim()) {
    return `id:${normChat}|${event.messageId.trim()}`;
  }
  const normSender = normalizeContactKey(event.senderName || '');
  const normMsg = (event.messageText || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return `txt:${normChat}|${normSender}|${normMsg}`;
}

export class FriendModeRateLimiter {
  private readonly config: FriendModeRateLimitConfig;
  private replyRecords: FriendModeRateLimitRecord[] = [];
  private duplicateRecords: FriendModeDuplicateRecord[] = [];

  constructor(config?: Partial<FriendModeRateLimitConfig>) {
    this.config = sanitizeRateLimits({
      ...DEFAULT_FRIEND_MODE_RATE_LIMITS,
      ...config,
    });
  }

  getConfig(): FriendModeRateLimitConfig {
    return this.config;
  }

  private prune(nowMs: number): void {
    const maxAge = Math.max(this.config.windowMs, this.config.loopGuardWindowMs) * 2;
    this.replyRecords = this.replyRecords.filter(
      (rec) => nowMs >= rec.timestampMs && nowMs - rec.timestampMs < maxAge,
    );
    const dupAge = this.config.duplicateWindowMs * 2;
    this.duplicateRecords = this.duplicateRecords.filter(
      (rec) => nowMs >= rec.timestampMs && nowMs - rec.timestampMs < dupAge,
    );
  }

  isDuplicateIncoming(
    event: Pick<IncomingFriendModeEvent, 'chatId' | 'senderName' | 'messageText' | 'messageId'>,
    nowMs: number = Date.now(),
  ): boolean {
    this.prune(nowMs);
    const fp = computeIncomingFingerprint(event);
    const chatKey = event.chatId.trim().toLowerCase();
    return this.duplicateRecords.some(
      (rec) =>
        rec.chatId === chatKey &&
        rec.fingerprint === fp &&
        nowMs - rec.timestampMs < this.config.duplicateWindowMs,
    );
  }

  recordIncomingSeen(
    event: Pick<IncomingFriendModeEvent, 'chatId' | 'senderName' | 'messageText' | 'messageId'>,
    nowMs: number = Date.now(),
  ): void {
    this.prune(nowMs);
    const fp = computeIncomingFingerprint(event);
    this.duplicateRecords.push({
      chatId: event.chatId.trim().toLowerCase(),
      fingerprint: fp,
      timestampMs: nowMs,
    });
    if (this.duplicateRecords.length > 500) {
      this.duplicateRecords = this.duplicateRecords.slice(-500);
    }
  }

  checkReplyAllowed(
    chatId: string,
    nowMs: number = Date.now(),
    maxRepliesOverride?: number,
  ): {
    allowed: boolean;
    countInWindow: number;
    maxInWindow: number;
    retryAfterMs?: number;
    loopGuardTriggered?: boolean;
    reason?: string;
  } {
    this.prune(nowMs);
    const chatKey = chatId.trim().toLowerCase();
    const effectiveMax =
      typeof maxRepliesOverride === 'number' && Number.isFinite(maxRepliesOverride)
        ? Math.min(20, Math.max(1, Math.trunc(maxRepliesOverride)))
        : this.config.maxRepliesPerWindow;
    const outgoingInWindow = this.replyRecords.filter(
      (rec) =>
        rec.chatId === chatKey &&
        rec.direction === 'outgoing_ai' &&
        nowMs - rec.timestampMs < this.config.windowMs,
    );

    if (outgoingInWindow.length >= effectiveMax) {
      const oldest = outgoingInWindow[0]?.timestampMs ?? nowMs;
      return {
        allowed: false,
        countInWindow: outgoingInWindow.length,
        maxInWindow: effectiveMax,
        retryAfterMs: Math.max(0, this.config.windowMs - (nowMs - oldest)),
        reason: `Hourly reply limit reached (${effectiveMax} replies per window).`,
      };
    }

    const lastOutgoing = outgoingInWindow[outgoingInWindow.length - 1];
    if (lastOutgoing && nowMs - lastOutgoing.timestampMs < this.config.minIntervalMs) {
      return {
        allowed: false,
        countInWindow: outgoingInWindow.length,
        maxInWindow: this.config.maxRepliesPerWindow,
        retryAfterMs: this.config.minIntervalMs - (nowMs - lastOutgoing.timestampMs),
        reason: `Cooldown active (minimum ${Math.round(this.config.minIntervalMs / 1000)}s between replies).`,
      };
    }

    // AI-to-AI rapid ping-pong loop guard.
    const rapidOutgoing = outgoingInWindow.filter(
      (rec) => nowMs - rec.timestampMs < this.config.loopGuardWindowMs,
    );
    if (rapidOutgoing.length >= this.config.loopGuardMaxRapidTurns) {
      return {
        allowed: false,
        countInWindow: outgoingInWindow.length,
        maxInWindow: this.config.maxRepliesPerWindow,
        retryAfterMs: this.config.loopGuardWindowMs,
        loopGuardTriggered: true,
        reason: 'Loop guard paused automatic replies due to rapid back-and-forth exchange.',
      };
    }

    return {
      allowed: true,
      countInWindow: outgoingInWindow.length,
      maxInWindow: this.config.maxRepliesPerWindow,
    };
  }

  recordOutgoingReply(chatId: string, nowMs: number = Date.now()): void {
    this.prune(nowMs);
    this.replyRecords.push({
      chatId: chatId.trim().toLowerCase(),
      timestampMs: nowMs,
      direction: 'outgoing_ai',
    });
    if (this.replyRecords.length > 500) {
      this.replyRecords = this.replyRecords.slice(-500);
    }
  }

  clear(): void {
    this.replyRecords = [];
    this.duplicateRecords = [];
  }

  exportSnapshot(nowMs: number = Date.now()): {
    rateLimitRecords: readonly FriendModeRateLimitRecord[];
    duplicateRecords: readonly FriendModeDuplicateRecord[];
  } {
    this.prune(nowMs);
    return {
      rateLimitRecords: [...this.replyRecords],
      duplicateRecords: [...this.duplicateRecords],
    };
  }

  restoreSnapshot(
    snapshot: {
      rateLimitRecords?: readonly FriendModeRateLimitRecord[];
      duplicateRecords?: readonly FriendModeDuplicateRecord[];
    },
    nowMs: number = Date.now(),
  ): void {
    if (Array.isArray(snapshot.rateLimitRecords)) {
      this.replyRecords = snapshot.rateLimitRecords.slice(-500);
    }
    if (Array.isArray(snapshot.duplicateRecords)) {
      this.duplicateRecords = snapshot.duplicateRecords.slice(-500);
    }
    this.prune(nowMs);
  }
}

// ---------------------------------------------------------------------------
// 7. New Year 2027 (Asia/Kolkata) Greeting Scheduler Foundation
// ---------------------------------------------------------------------------

const ALLOWED_GREETING_TRANSITIONS: Record<GreetingDeliveryState, readonly GreetingDeliveryState[]> = {
  idle: ['scheduled', 'cancelled'],
  scheduled: ['delivering', 'cancelled'],
  delivering: ['delivered', 'failed', 'cancelled'],
  failed: ['scheduled', 'cancelled'],
  delivered: [],
  cancelled: [],
};

export function isValidGreetingTransition(
  from: GreetingDeliveryState,
  to: GreetingDeliveryState,
): boolean {
  return ALLOWED_GREETING_TRANSITIONS[from].includes(to);
}

export function buildGreetingIdempotencyKey(chatId: string): string {
  return `ny2027_ist_${chatId.trim().toLowerCase()}`;
}

export function getNewYear2027TargetTimestampMs(): number {
  return Date.parse(NEW_YEAR_2027_ISO);
}

export function createNewYear2027Schedule(
  scheduleId: string = 'ny-2027-asia-kolkata',
  nowMs: number = Date.now(),
): NewYearGreetingSchedule {
  return {
    scheduleId,
    targetIso: NEW_YEAR_2027_ISO,
    timeZone: NEW_YEAR_2027_TIMEZONE,
    targetTimestampMs: NEW_YEAR_2027_TIMESTAMP_MS,
    userConfirmedPreview: false,
    armed: false,
    nativeAlarmScheduled: false,
    entries: [],
    updatedAtIso: new Date(nowMs).toISOString(),
  };
}

export class NewYearGreetingScheduler {
  private schedule: NewYearGreetingSchedule;
  private readonly storageAdapter?: GreetingStorageAdapter;
  private readonly alarmAdapter?: AndroidAlarmSchedulerAdapter;
  private readonly now: () => number;

  constructor(options?: {
    storageAdapter?: GreetingStorageAdapter;
    alarmAdapter?: AndroidAlarmSchedulerAdapter;
    now?: () => number;
    scheduleId?: string;
  }) {
    this.storageAdapter = options?.storageAdapter;
    this.alarmAdapter = options?.alarmAdapter;
    this.now = options?.now ?? (() => Date.now());
    const loaded = this.storageAdapter?.loadSchedule();
    this.schedule = loaded ?? createNewYear2027Schedule(options?.scheduleId, this.now());
  }

  getSchedule(): NewYearGreetingSchedule {
    return this.schedule;
  }

  private save(next: NewYearGreetingSchedule): void {
    this.schedule = next;
    this.storageAdapter?.saveSchedule(next);
  }

  /**
   * Registers or updates a single greeting entry strictly for a selected chat.
   * Never adds unselected chats and never creates duplicates.
   */
  upsertEntry(params: {
    chat: SelectedChatConfig;
    messageTemplate: string;
    recipientConfirmed?: boolean;
  }): RegistryMutationResult<NewYearGreetingChatEntry> {
    const idCheck = validateStableChatId(params.chat.chatId);
    if (!idCheck.valid) return { ok: false, reason: idCheck.reason };
    const message = params.messageTemplate.trim();
    if (!message) return { ok: false, reason: 'Greeting message template cannot be empty.' };

    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    const key = idCheck.normalizedId.toLowerCase();
    const existing = this.schedule.entries.find((e) => e.chatId.toLowerCase() === key);

    if (existing && (existing.state === 'delivered' || existing.state === 'delivering')) {
      return {
        ok: false,
        reason: `Cannot modify greeting for "${existing.displayName}" while state is "${existing.state}".`,
      };
    }

    const entry: NewYearGreetingChatEntry = existing
      ? {
          ...existing,
          displayName: params.chat.displayName,
          messageTemplate: message.slice(0, 500),
          recipientConfirmed:
            typeof params.recipientConfirmed === 'boolean'
              ? params.recipientConfirmed
              : existing.recipientConfirmed,
          updatedAtIso: nowIso,
        }
      : {
          chatId: idCheck.normalizedId,
          kind: params.chat.kind,
          displayName: params.chat.displayName,
          messageTemplate: message.slice(0, 500),
          state: 'idle',
          recipientConfirmed: params.recipientConfirmed === true,
          idempotencyKey: buildGreetingIdempotencyKey(idCheck.normalizedId),
          attemptCount: 0,
          maxAttempts: 2,
          dispatchStatus: 'not_dispatched',
          updatedAtIso: nowIso,
        };

    const nextEntries = existing
      ? this.schedule.entries.map((e) => (e.chatId.toLowerCase() === key ? entry : e))
      : [...this.schedule.entries, entry];

    this.save({
      ...this.schedule,
      entries: nextEntries,
      updatedAtIso: nowIso,
    });
    return { ok: true, data: entry };
  }

  /**
   * Confirms preview and transitions eligible confirmed entries from 'idle' -> 'scheduled'.
   * Does NOT claim an Android native alarm has been scheduled in Phase 02.
   */
  confirmPreviewAndSchedule(params: {
    registry: SelectedChatRegistry;
    excludedChats: ExcludedChatsConfig;
  }): RegistryMutationResult<NewYearGreetingSchedule> {
    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    if (this.schedule.entries.length === 0) {
      return { ok: false, reason: 'No greeting recipients configured.' };
    }

    const nextEntries: NewYearGreetingChatEntry[] = [];
    let scheduledCount = 0;

    for (const entry of this.schedule.entries) {
      if (entry.state === 'delivered' || entry.state === 'cancelled') {
        nextEntries.push(entry);
        continue;
      }
      const selected = params.registry.getChat(entry.chatId);
      if (!selected || !selected.enabled) {
        return {
          ok: false,
          reason: `Recipient "${entry.displayName}" is not enabled in SelectedChatRegistry.`,
        };
      }
      if (
        isChatExcluded(
          { sender: selected.displayName, chatId: selected.chatId, chatKey: selected.notificationKey },
          params.excludedChats,
        )
      ) {
        return {
          ok: false,
          reason: `Recipient "${entry.displayName}" is blocked by Privacy Shield.`,
        };
      }
      if (!entry.recipientConfirmed) {
        return {
          ok: false,
          reason: `Recipient "${entry.displayName}" must be individually confirmed before scheduling.`,
        };
      }
      if (isValidGreetingTransition(entry.state, 'scheduled')) {
        scheduledCount++;
        nextEntries.push({
          ...entry,
          state: 'scheduled',
          updatedAtIso: nowIso,
        });
      } else {
        nextEntries.push(entry);
      }
    }

    const next: NewYearGreetingSchedule = {
      ...this.schedule,
      userConfirmedPreview: true,
      confirmedAtIso: nowIso,
      armed: scheduledCount > 0,
      // Explicitly false in Phase 02 — adapter interface is ready, physical scheduling deferred.
      nativeAlarmScheduled: false,
      entries: nextEntries,
      updatedAtIso: nowIso,
    };
    this.save(next);
    return { ok: true, data: next };
  }

  /**
   * Validates transition from current state to target state cleanly.
   */
  transitionState(params: {
    chatId: string;
    nextState: GreetingDeliveryState;
    errorMessage?: string;
  }): GreetingDispatchOutcome {
    const idCheck = validateStableChatId(params.chatId);
    if (!idCheck.valid) {
      return { allowed: false, reason: idCheck.reason || 'Invalid chatId.', dispatchStatus: 'not_dispatched' };
    }
    const key = idCheck.normalizedId.toLowerCase();
    const entry = this.schedule.entries.find((e) => e.chatId.toLowerCase() === key);
    if (!entry) {
      return {
        allowed: false,
        reason: `No greeting entry found for "${idCheck.normalizedId}".`,
        dispatchStatus: 'not_dispatched',
      };
    }
    if (entry.state === 'delivered') {
      return {
        allowed: false,
        reason: 'Greeting already delivered — duplicate dispatch permanently blocked.',
        entry,
        dispatchStatus: 'already_dispatched',
      };
    }
    if (entry.state === 'cancelled') {
      return {
        allowed: false,
        reason: 'Greeting was cancelled and cannot be dispatched.',
        entry,
        dispatchStatus: 'dispatch_cancelled',
      };
    }
    if (!isValidGreetingTransition(entry.state, params.nextState)) {
      return {
        allowed: false,
        reason: `Invalid greeting transition: ${entry.state} -> ${params.nextState}.`,
        entry,
        dispatchStatus: entry.dispatchStatus,
      };
    }

    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    let updated: NewYearGreetingChatEntry;

    if (params.nextState === 'delivering') {
      updated = {
        ...entry,
        state: 'delivering',
        attemptCount: entry.attemptCount + 1,
        lastAttemptAtMs: nowMs,
        dispatchStatus: 'delivery_unverified',
        updatedAtIso: nowIso,
      };
    } else if (params.nextState === 'delivered') {
      updated = {
        ...entry,
        state: 'delivered',
        deliveredAtMs: nowMs,
        dispatchStatus: 'already_dispatched',
        lastError: undefined,
        updatedAtIso: nowIso,
      };
    } else if (params.nextState === 'failed') {
      updated = {
        ...entry,
        state: 'failed',
        lastError: params.errorMessage?.slice(0, 200) || 'Delivery failed or unverified.',
        dispatchStatus: entry.attemptCount > 0 ? 'delivery_unverified' : 'not_dispatched',
        updatedAtIso: nowIso,
      };
    } else if (params.nextState === 'cancelled') {
      updated = {
        ...entry,
        state: 'cancelled',
        cancelledAtMs: nowMs,
        dispatchStatus: 'dispatch_cancelled',
        updatedAtIso: nowIso,
      };
    } else {
      updated = {
        ...entry,
        state: 'scheduled',
        updatedAtIso: nowIso,
      };
    }

    this.save({
      ...this.schedule,
      entries: this.schedule.entries.map((e) => (e.chatId.toLowerCase() === key ? updated : e)),
      updatedAtIso: nowIso,
    });

    return {
      allowed: true,
      reason: `Transitioned greeting "${updated.displayName}" to "${updated.state}".`,
      entry: updated,
      dispatchStatus: updated.dispatchStatus,
    };
  }

  /**
   * Gate check before any future Phase 03 greeting dispatch.
   * Never dispatches in Phase 02.
   */
  canDispatchNow(params: {
    chatId: string;
    registry: SelectedChatRegistry;
    excludedChats: ExcludedChatsConfig;
    nowMs?: number;
  }): GreetingDispatchOutcome {
    const nowMs = params.nowMs ?? this.now();
    const settings = params.registry.getSettings();
    if (!settings.masterEnabled) {
      return { allowed: false, reason: 'Global Friend Mode is OFF.', dispatchStatus: 'not_dispatched' };
    }
    if (settings.emergencyStopActive) {
      return { allowed: false, reason: 'Emergency Stop is active.', dispatchStatus: 'dispatch_cancelled' };
    }
    if (!this.schedule.userConfirmedPreview || !this.schedule.armed) {
      return {
        allowed: false,
        reason: 'Greeting schedule preview has not been confirmed and armed.',
        dispatchStatus: 'not_dispatched',
      };
    }
    const selected = params.registry.getChat(params.chatId);
    if (!selected || !selected.enabled) {
      return {
        allowed: false,
        reason: 'Chat is not selected or is disabled in registry.',
        dispatchStatus: 'not_dispatched',
      };
    }
    if (
      isChatExcluded(
        { sender: selected.displayName, chatId: selected.chatId, chatKey: selected.notificationKey },
        params.excludedChats,
      )
    ) {
      return {
        allowed: false,
        reason: 'Chat is blocked by Privacy Shield.',
        dispatchStatus: 'not_dispatched',
      };
    }

    const entry = this.schedule.entries.find(
      (e) => e.chatId.toLowerCase() === selected.chatId.toLowerCase(),
    );
    if (!entry) {
      return { allowed: false, reason: 'Greeting entry not found.', dispatchStatus: 'not_dispatched' };
    }
    if (entry.state === 'delivered') {
      return {
        allowed: false,
        reason: 'Greeting already delivered — duplicate prevented.',
        entry,
        dispatchStatus: 'already_dispatched',
      };
    }
    if (entry.state === 'cancelled') {
      return {
        allowed: false,
        reason: 'Greeting cancelled.',
        entry,
        dispatchStatus: 'dispatch_cancelled',
      };
    }
    if (entry.state === 'delivering') {
      return {
        allowed: false,
        reason: 'Greeting is already delivering — duplicate prevented.',
        entry,
        dispatchStatus: 'delivery_unverified',
      };
    }
    if (entry.state !== 'scheduled') {
      return {
        allowed: false,
        reason: `Greeting state "${entry.state}" is not eligible for dispatch.`,
        entry,
        dispatchStatus: entry.dispatchStatus,
      };
    }
    if (nowMs < this.schedule.targetTimestampMs) {
      return {
        allowed: false,
        reason: `Target time (${NEW_YEAR_2027_ISO}) has not been reached yet.`,
        entry,
        dispatchStatus: 'not_dispatched',
      };
    }
    return {
      allowed: true,
      reason: 'Eligible for Phase 03 greeting dispatch (not dispatched in Phase 02).',
      entry,
      dispatchStatus: 'not_dispatched',
    };
  }

  /**
   * Handles process restart safely: any entry left in 'delivering' beyond the
   * stale timeout is moved to 'failed' with 'delivery_unverified' so the app
   * NEVER silently sends a duplicate greeting on restart.
   */
  recoverStaleDeliveringStates(
    nowMs: number = this.now(),
    staleTimeoutMs: number = STALE_DELIVERING_TIMEOUT_MS,
  ): number {
    let recoveredCount = 0;
    const nowIso = new Date(nowMs).toISOString();
    const nextEntries = this.schedule.entries.map((entry) => {
      if (entry.state !== 'delivering') return entry;
      const lastTs = entry.lastAttemptAtMs ?? 0;
      if (nowMs - lastTs >= staleTimeoutMs) {
        recoveredCount++;
        return {
          ...entry,
          state: 'failed' as const,
          dispatchStatus: 'delivery_unverified' as const,
          lastError: 'Stale delivering state after restart — delivery unverified; manual review required before retry.',
          updatedAtIso: nowIso,
        };
      }
      return entry;
    });

    if (recoveredCount > 0) {
      this.save({
        ...this.schedule,
        entries: nextEntries,
        updatedAtIso: nowIso,
      });
    }
    return recoveredCount;
  }

  cancelGreeting(chatId: string): GreetingDispatchOutcome {
    return this.transitionState({ chatId, nextState: 'cancelled' });
  }

  removeEntry(chatId: string): RegistryMutationResult<string> {
    const idCheck = validateStableChatId(chatId);
    if (!idCheck.valid) return { ok: false, reason: idCheck.reason };
    const key = idCheck.normalizedId.toLowerCase();
    const existing = this.schedule.entries.find((e) => e.chatId.toLowerCase() === key);
    if (!existing) return { ok: false, reason: 'Greeting entry not found.' };
    if (existing.state === 'delivered' || existing.state === 'delivering') {
      return { ok: false, reason: `Cannot remove greeting while state is "${existing.state}".` };
    }
    const nextEntries = this.schedule.entries.filter((e) => e.chatId.toLowerCase() !== key);
    this.save({
      ...this.schedule,
      entries: nextEntries,
      armed: nextEntries.some((e) => e.state === 'scheduled'),
      updatedAtIso: new Date(this.now()).toISOString(),
    });
    return { ok: true, data: existing.chatId };
  }

  cancelAllGreetings(): NewYearGreetingSchedule {
    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    const nextEntries = this.schedule.entries.map((entry) =>
      entry.state === 'delivered' || entry.state === 'cancelled'
        ? entry
        : {
            ...entry,
            state: 'cancelled' as const,
            cancelledAtMs: nowMs,
            dispatchStatus: 'dispatch_cancelled' as const,
            updatedAtIso: nowIso,
          },
    );
    const next: NewYearGreetingSchedule = {
      ...this.schedule,
      armed: false,
      nativeAlarmScheduled: false,
      entries: nextEntries,
      updatedAtIso: nowIso,
    };
    this.save(next);
    return next;
  }

  /**
   * Prepares an Android exact alarm payload descriptor without scheduling it
   * in Phase 02 (returns whether the optional adapter is wired & permitted).
   */
  getAlarmAdapterReadiness(): {
    adapterWired: boolean;
    exactAlarmPermitted: boolean;
    nativeAlarmScheduled: boolean;
    targetIso: string;
    targetTimestampMs: number;
  } {
    return {
      adapterWired: Boolean(this.alarmAdapter),
      exactAlarmPermitted: this.alarmAdapter ? this.alarmAdapter.isExactAlarmPermitted() : false,
      nativeAlarmScheduled: this.schedule.nativeAlarmScheduled,
      targetIso: this.schedule.targetIso,
      targetTimestampMs: this.schedule.targetTimestampMs,
    };
  }
}

// ---------------------------------------------------------------------------
// 8. Friend Mode 11-Step Evaluation Pipeline (NO MESSAGE DISPATCH)
// ---------------------------------------------------------------------------

export interface EvaluateFriendModeDeps {
  readonly registry: SelectedChatRegistry;
  readonly excludedChats: ExcludedChatsConfig;
  readonly rateLimiter: FriendModeRateLimiter;
  readonly contextManager?: ConversationContextManager;
  readonly candidateReplyText?: string;
  readonly nowMs?: number;
}

/**
 * Evaluates an incoming WhatsApp notification strictly in this 11-step order:
 *  1. Validate incoming event
 *  2. Check global master switch
 *  3. Check emergency stop
 *  4. Check selected-chat whitelist
 *  5. Check individual chat toggle
 *  6. Check existing Privacy Shield
 *  7. Detect duplicate message
 *  8. Detect important/serious message
 *  9. Check rate limits
 * 10. Resolve profanity policy
 * 11. Return AI response eligibility decision
 *
 * GUARANTEED: Never dispatches a WhatsApp message. Always returns dispatchStatus: 'not_dispatched'.
 */
export function evaluateIncomingForFriendMode(
  event: IncomingFriendModeEvent,
  deps: EvaluateFriendModeDeps,
): FriendModeEvaluationResult {
  const nowMs = deps.nowMs ?? Date.now();
  const settings = deps.registry.getSettings();

  // Step 1: Validate incoming event
  const idCheck = validateStableChatId(event.chatId);
  if (!idCheck.valid) {
    return {
      outcome: 'blocked_unselected_chat',
      eligible: false,
      reason: `Invalid incoming chat identifier: ${idCheck.reason}`,
      chatId: typeof event.chatId === 'string' ? event.chatId : '',
      dispatchStatus: 'not_dispatched',
      evaluatedAtMs: nowMs,
    };
  }
  const chatId = idCheck.normalizedId;
  if (event.fromMe === true) {
    return {
      outcome: 'blocked_duplicate',
      eligible: false,
      reason: 'Ignored self-authored/outgoing message to prevent AI-to-AI reply loops.',
      chatId,
      dispatchStatus: 'not_dispatched',
      evaluatedAtMs: nowMs,
      duplicateDetected: true,
    };
  }

  // Step 2: Check global master switch (check Emergency Stop before global OFF only if active + disabled? Wait: exact spec order!)
  if (!settings.masterEnabled) {
    if (settings.emergencyStopActive) {
      // If Emergency Stop triggered (which also sets masterEnabled=false), report emergency stop explicitly.
      const logEntry = createLogEntry({
        nowMs,
        action: 'evaluation_blocked',
        chatId,
        outcome: 'blocked_emergency_stop',
        dispatchStatus: 'not_dispatched',
        executionGeneration: settings.executionGeneration,
        detail: 'Blocked by active Emergency Stop.',
      });
      deps.registry.appendActivityLog(logEntry);
      return {
        outcome: 'blocked_emergency_stop',
        eligible: false,
        reason: settings.emergencyStopReason || 'Emergency Stop is active.',
        chatId,
        dispatchStatus: 'not_dispatched',
        evaluatedAtMs: nowMs,
        logEntry,
      };
    }
    const logEntry = createLogEntry({
      nowMs,
      action: 'evaluation_blocked',
      chatId,
      outcome: 'blocked_global_off',
      dispatchStatus: 'not_dispatched',
      executionGeneration: settings.executionGeneration,
      detail: 'Blocked because global Friend Mode master switch is OFF.',
    });
    deps.registry.appendActivityLog(logEntry);
    return {
      outcome: 'blocked_global_off',
      eligible: false,
      reason: 'Global Friend Mode master switch is OFF.',
      chatId,
      dispatchStatus: 'not_dispatched',
      evaluatedAtMs: nowMs,
      logEntry,
    };
  }

  // Step 3: Check emergency stop
  if (settings.emergencyStopActive) {
    const logEntry = createLogEntry({
      nowMs,
      action: 'evaluation_blocked',
      chatId,
      outcome: 'blocked_emergency_stop',
      dispatchStatus: 'not_dispatched',
      executionGeneration: settings.executionGeneration,
      detail: 'Blocked by active Emergency Stop.',
    });
    deps.registry.appendActivityLog(logEntry);
    return {
      outcome: 'blocked_emergency_stop',
      eligible: false,
      reason: settings.emergencyStopReason || 'Emergency Stop is active.',
      chatId,
      dispatchStatus: 'not_dispatched',
      evaluatedAtMs: nowMs,
      logEntry,
    };
  }

  // Soft pause gate (owner paused Friend Mode without engaging Emergency Stop lock)
  if (settings.paused) {
    const logEntry = createLogEntry({
      nowMs,
      action: 'evaluation_blocked',
      chatId,
      outcome: 'blocked_global_off',
      dispatchStatus: 'not_dispatched',
      executionGeneration: settings.executionGeneration,
      detail: 'Blocked because Friend Mode is paused by owner.',
    });
    deps.registry.appendActivityLog(logEntry);
    return {
      outcome: 'blocked_global_off',
      eligible: false,
      reason: 'Friend Mode is currently paused by the owner.',
      chatId,
      dispatchStatus: 'not_dispatched',
      evaluatedAtMs: nowMs,
      logEntry,
    };
  }

  // Step 4: Check selected-chat whitelist
  const chatConfig = deps.registry.getChat(chatId);
  if (!chatConfig) {
    return {
      outcome: 'blocked_unselected_chat',
      eligible: false,
      reason: 'Chat is not explicitly selected in Friend Mode whitelist.',
      chatId,
      dispatchStatus: 'not_dispatched',
      evaluatedAtMs: nowMs,
    };
  }

  // Step 5: Check individual chat toggle
  if (!chatConfig.enabled) {
    return {
      outcome: 'blocked_chat_disabled',
      eligible: false,
      reason: `Individual automation switch is OFF for "${chatConfig.displayName}".`,
      chatId,
      chatConfig,
      dispatchStatus: 'not_dispatched',
      evaluatedAtMs: nowMs,
    };
  }

  // Step 6: Check existing Privacy Shield BEFORE reading/logging message content
  if (
    isChatExcluded(
      {
        sender: event.senderName || chatConfig.displayName,
        chatId,
        chatKey: event.notificationKey || chatConfig.notificationKey || '',
      },
      deps.excludedChats,
    )
  ) {
    const logEntry = createLogEntry({
      nowMs,
      action: 'evaluation_blocked',
      chatId,
      outcome: 'blocked_privacy_shield',
      dispatchStatus: 'not_dispatched',
      executionGeneration: settings.executionGeneration,
      detail: 'Blocked unconditionally by existing Privacy Shield (message content not inspected or logged).',
    });
    deps.registry.appendActivityLog(logEntry);
    return {
      outcome: 'blocked_privacy_shield',
      eligible: false,
      reason: 'Blocked unconditionally by Phase 01 Privacy Shield.',
      chatId,
      chatConfig,
      dispatchStatus: 'not_dispatched',
      evaluatedAtMs: nowMs,
      logEntry,
    };
  }

  // Step 7: Detect duplicate incoming notification
  if (deps.rateLimiter.isDuplicateIncoming(event, nowMs)) {
    return {
      outcome: 'blocked_duplicate',
      eligible: false,
      reason: 'Duplicate incoming notification detected within deduplication window.',
      chatId,
      chatConfig,
      duplicateDetected: true,
      dispatchStatus: 'not_dispatched',
      evaluatedAtMs: nowMs,
    };
  }
  deps.rateLimiter.recordIncomingSeen(event, nowMs);

  // Step 8: Detect important / serious message
  const messageEvaluation = detectImportantMessage(event.messageText);
  if (messageEvaluation.requiresOwnerApproval) {
    const logEntry = createLogEntry({
      nowMs,
      action: 'evaluation_requires_approval',
      chatId,
      displayName: chatConfig.displayName,
      outcome: 'requires_owner_approval',
      dispatchStatus: 'not_dispatched',
      executionGeneration: settings.executionGeneration,
      detail: `Deferred to owner (${messageEvaluation.category}): humor suppressed.`,
    });
    deps.registry.appendActivityLog(logEntry);
    return {
      outcome: 'requires_owner_approval',
      eligible: false,
      reason: messageEvaluation.reason,
      chatId,
      chatConfig,
      messageEvaluation,
      dispatchStatus: 'not_dispatched',
      evaluatedAtMs: nowMs,
      logEntry,
    };
  }

  // Per-chat explicit reply behavior override ('always_owner_approval')
  if (chatConfig.replyBehavior === 'always_owner_approval') {
    const logEntry = createLogEntry({
      nowMs,
      action: 'evaluation_requires_approval',
      chatId,
      displayName: chatConfig.displayName,
      outcome: 'requires_owner_approval',
      dispatchStatus: 'not_dispatched',
      executionGeneration: settings.executionGeneration,
      detail: `Deferred to owner because "${chatConfig.displayName}" requires manual approval for every reply.`,
    });
    deps.registry.appendActivityLog(logEntry);
    return {
      outcome: 'requires_owner_approval',
      eligible: false,
      reason: `"${chatConfig.displayName}" is configured to require owner approval before every reply.`,
      chatId,
      chatConfig,
      messageEvaluation,
      dispatchStatus: 'not_dispatched',
      evaluatedAtMs: nowMs,
      logEntry,
    };
  }

  if (
    chatConfig.kind === 'group' &&
    chatConfig.funModeEnabled === true &&
    (classifyFriendModeCategory(event.messageText) !== 'FUN' || !shouldSampleGroupFunReply(event))
  ) {
    const logEntry = createLogEntry({
      nowMs,
      action: 'evaluation_blocked',
      chatId,
      displayName: chatConfig.displayName,
      outcome: 'blocked_fun_mode_filter',
      dispatchStatus: 'not_dispatched',
      executionGeneration: settings.executionGeneration,
      detail: 'Group Fun Mode skipped this message to keep participation relevant and low-frequency.',
    });
    deps.registry.appendActivityLog(logEntry);
    return {
      outcome: 'blocked_fun_mode_filter',
      eligible: false,
      reason: 'Group Fun Mode only joins relevant fun messages and samples participation to avoid flooding.',
      chatId,
      chatConfig,
      messageEvaluation,
      dispatchStatus: 'not_dispatched',
      evaluatedAtMs: nowMs,
      logEntry,
    };
  }

  // Step 9: Check rate limits & loop guard
  const rateLimit = deps.rateLimiter.checkReplyAllowed(chatId, nowMs, chatConfig.customRateLimitPerHour);
  if (!rateLimit.allowed) {
    const logEntry = createLogEntry({
      nowMs,
      action: 'evaluation_blocked',
      chatId,
      displayName: chatConfig.displayName,
      outcome: 'blocked_rate_limit',
      dispatchStatus: 'not_dispatched',
      executionGeneration: settings.executionGeneration,
      detail: rateLimit.reason || 'Rate limit exceeded.',
    });
    deps.registry.appendActivityLog(logEntry);
    return {
      outcome: 'blocked_rate_limit',
      eligible: false,
      reason: rateLimit.reason || 'Rate limit exceeded.',
      chatId,
      chatConfig,
      messageEvaluation,
      rateLimit,
      dispatchStatus: 'not_dispatched',
      evaluatedAtMs: nowMs,
      logEntry,
    };
  }

  // Step 10: Resolve profanity policy
  const profanityPolicy = evaluateProfanityPolicy({
    globalVulgarLanguageAllowed: settings.vulgarLanguageAllowed,
    chatOverride: chatConfig.profanityOverride,
    candidateReplyText: deps.candidateReplyText,
  });

  // Record incoming turn in isolated context if provided (only after passing Privacy Shield + dedupe).
  if (deps.contextManager) {
    deps.contextManager.addTurn({
      chatId,
      kind: chatConfig.kind,
      role: 'incoming',
      senderName: event.senderName || chatConfig.displayName,
      text: event.messageText,
      timestampMs: event.timestampMs ?? nowMs,
      maxTurnsOverride: settings.maxContextTurnsPerChat,
    });
  }

  // Step 11: Return AI response eligibility decision (NO message dispatch in Phase 02!)
  const executionToken = deps.registry.issueExecutionToken(chatId, nowMs);
  const logEntry = createLogEntry({
    nowMs,
    action: 'evaluation_eligible',
    chatId,
    displayName: chatConfig.displayName,
    outcome: 'eligible_for_ai_response',
    dispatchStatus: 'not_dispatched',
    executionGeneration: executionToken.generation,
    detail: `Eligible for AI reply generation (profanity: ${profanityPolicy.resolvedFrom}, dispatch: not_dispatched).`,
  });
  deps.registry.appendActivityLog(logEntry);

  return {
    outcome: 'eligible_for_ai_response',
    eligible: true,
    reason: 'All safety, whitelist, deduplication, and rate-limit checks passed. Ready for Phase 03 AI generation.',
    chatId,
    chatConfig,
    executionToken,
    messageEvaluation,
    profanityPolicy,
    rateLimit,
    duplicateDetected: false,
    dispatchStatus: 'not_dispatched',
    evaluatedAtMs: nowMs,
    logEntry,
  };
}

// ---------------------------------------------------------------------------
// 9. New Year 2027 Greeting Template Helper (Phase 03)
// ---------------------------------------------------------------------------

export function createDefaultGreetingMessage(params: {
  displayName: string;
  kind: FriendModeChatKind;
  language: FriendModeLanguagePreference;
  personalized?: boolean;
}): string {
  const safeName = (params.displayName || '').trim();
  const useName = params.personalized !== false && safeName.length > 0 && safeName.length <= 40;
  const lang = params.language === 'auto' ? 'hinglish' : params.language;

  if (params.kind === 'group') {
    if (lang === 'hindi') {
      return useName
        ? `नया साल 2027 मुबारक हो ${safeName}! यह साल आप सभी के लिए खुशियाँ, अच्छी सेहत और कामयाबी लेकर आए।`
        : 'नया साल 2027 मुबारक हो सबको! यह साल आप सभी के लिए खुशियाँ और कामयाबी लेकर आए।';
    }
    if (lang === 'english') {
      return useName
        ? `Happy New Year 2027, ${safeName}! Wishing everyone joy, good health, and great memories ahead.`
        : 'Happy New Year 2027 everyone! Wishing you all a wonderful year filled with joy and success.';
    }
    return useName
      ? `Happy New Year 2027 ${safeName}! Sabko bahut khushiyan, acchi health aur awesome year mile.`
      : 'Happy New Year 2027 everyone! Ye naya saal sabke liye khushiyan aur kamyabi lekar aaye.';
  }

  if (lang === 'hindi') {
    return useName
      ? `नया साल 2027 मुबारक हो ${safeName}! तुम्हारे लिए यह साल खुशियाँ, सेहत और बहुत सारी कामयाबी लेकर आए।`
      : 'नया साल 2027 मुबारक हो! यह साल तुम्हारे लिए खुशियाँ, सेहत और कामयाबी लेकर आए।';
  }
  if (lang === 'english') {
    return useName
      ? `Happy New Year 2027, ${safeName}! Wishing you happiness, good health, and an amazing year ahead.`
      : 'Happy New Year 2027! Wishing you happiness, good health, and an amazing year ahead.';
  }
  return useName
    ? `Happy New Year 2027 ${safeName}! Ye saal tumhare liye khushiyan, health aur bahut saari success lekar aaye.`
    : 'Happy New Year 2027! Ye saal tumhare liye khushiyan, health aur bahut saari success lekar aaye.';
}

// ---------------------------------------------------------------------------
// 10. Phase 04 Strict 7-Level Profanity Precedence & Response Categorizer
// ---------------------------------------------------------------------------

/**
 * Enforces exact Phase 04 precedence:
 *  1. Emergency Stop
 *  2. Global Friend Mode OFF
 *  3. Individual chat disabled
 *  4. Privacy Shield
 *  5. Non-negotiable safety restrictions
 *  6. Individual / Group profanity override
 *  7. Global profanity setting
 */
export function evaluateProfanityPrecedence(params: {
  emergencyStopActive: boolean;
  globalFriendModeEnabled: boolean;
  chatEnabled: boolean;
  privacyShieldBlocked: boolean;
  chatKind: FriendModeChatKind;
  chatOverride: ChatPermissionOverride;
  globalVulgarLanguageAllowed: boolean;
  candidateReplyText?: string;
}): ProfanityPrecedenceResult {
  if (params.emergencyStopActive) {
    return {
      casualProfanityAllowed: false,
      decidedBy: 'emergency_stop',
      hardSafetyBlocked: true,
      violations: [],
      reason: 'Blocked by Emergency Stop (highest priority).',
    };
  }
  if (!params.globalFriendModeEnabled) {
    return {
      casualProfanityAllowed: false,
      decidedBy: 'global_friend_mode_off',
      hardSafetyBlocked: true,
      violations: [],
      reason: 'Blocked because global Friend Mode is OFF.',
    };
  }
  if (!params.chatEnabled) {
    return {
      casualProfanityAllowed: false,
      decidedBy: 'chat_disabled',
      hardSafetyBlocked: true,
      violations: [],
      reason: 'Blocked because this chat is individually disabled.',
    };
  }
  if (params.privacyShieldBlocked) {
    return {
      casualProfanityAllowed: false,
      decidedBy: 'privacy_shield',
      hardSafetyBlocked: true,
      violations: [],
      reason: 'Blocked unconditionally by Privacy Shield.',
    };
  }

  const base = evaluateProfanityPolicy({
    globalVulgarLanguageAllowed: params.globalVulgarLanguageAllowed,
    chatOverride: params.chatOverride,
    candidateReplyText: params.candidateReplyText,
  });

  if (base.hardSafetyBlocked) {
    return {
      casualProfanityAllowed: false,
      decidedBy: 'safety_restriction',
      hardSafetyBlocked: true,
      violations: [...base.violations],
      reason: base.reason,
    };
  }

  let decidedBy: ProfanityPrecedenceLayer = params.globalVulgarLanguageAllowed
    ? 'global_profanity_on'
    : 'global_profanity_off';
  if (params.chatOverride === 'on') {
    decidedBy = params.chatKind === 'group' ? 'group_override_on' : 'individual_override_on';
  } else if (params.chatOverride === 'off') {
    decidedBy = params.chatKind === 'group' ? 'group_override_off' : 'individual_override_off';
  }

  return {
    casualProfanityAllowed: base.casualProfanityAllowed,
    decidedBy,
    hardSafetyBlocked: false,
    violations: [],
    reason: base.reason,
  };
}

const FUN_MESSAGE_PATTERN =
  /(\bjoke\b|\bfunny\b|\broast\b|\bmeme\b|\bparty\b|\bchill\b|\bhasna\b|\bmazaak\b|\bmazak\b|\bhaha+\b|\bhehe+\b|\blol\b|\blmao\b|😂|🤣|😜|🎉|\bplan\s+kya\s+hai\b|\btrip\b)/i;

/**
 * Classifies incoming text into Phase 04's 4 explicit categories:
 * IMPORTANT | NORMAL | FUN | UNKNOWN
 */
export function classifyFriendModeCategory(messageText: string): FriendModeResponseCategory {
  const clean = (messageText || '').trim();
  if (!clean) return 'UNKNOWN';
  const evalRes = detectImportantMessage(clean);
  if (evalRes.category === 'ambiguous') return 'UNKNOWN';
  if (evalRes.requiresOwnerApproval) return 'IMPORTANT';
  if (FUN_MESSAGE_PATTERN.test(clean)) return 'FUN';
  return 'NORMAL';
}

export function shouldSampleGroupFunReply(
  event: IncomingFriendModeEvent,
  replyProbabilityPercent: number = 35,
): boolean {
  if (event.kind !== 'group') return true;
  const probability = clampInt(replyProbabilityPercent, 0, 100, 35);
  if (probability === 0) return false;
  if (probability === 100) return true;

  const identity = `${event.chatId}\u0000${event.messageId || event.messageText.trim().toLowerCase()}`;
  let hash = 2166136261;
  for (let i = 0; i < identity.length; i++) {
    hash = Math.imul(hash ^ identity.charCodeAt(i), 16777619);
  }
  return (hash >>> 0) % 100 < probability;
}


