/**
 * JARVIS WhatsApp AI Friend Mode — Phase 02 Core Type Definitions
 * ---------------------------------------------------------------------------
 * Strict, self-contained TypeScript contracts for:
 *  - Global settings, master kill-switch, and Emergency Stop state
 *  - Explicit opt-in Selected Chat Registry (contacts & groups)
 *  - Important / serious message detection (Hindi, Hinglish, English)
 *  - Cascading profanity permission matrix with non-negotiable safety rules
 *  - Thread-isolated conversation context memory
 *  - Rate limiting, duplicate prevention, and execution generation tokens
 *  - New Year 2027 (Asia/Kolkata) greeting scheduler & native adapter contracts
 *
 * NOTE: Phase 02 is CORE LOGIC ONLY. These types do NOT enable auto-replies.
 */

export type ChatPermissionOverride = 'on' | 'off' | 'inherit';

export type FriendModeChatKind = 'contact' | 'group';

export type FriendModeLanguage = 'english' | 'hindi' | 'hinglish' | 'mixed';

export type FriendModePersonality = 'friendly' | 'funny' | 'playful' | 'calm' | 'balanced';

export type FriendModeLanguagePreference = 'auto' | 'hindi' | 'hinglish' | 'english';

export type FriendModeReplyBehavior = 'auto_ordinary' | 'always_owner_approval';

export type FriendModeRuntimeStatus =
  | 'off'
  | 'active'
  | 'paused'
  | 'emergency_stopped'
  | 'waiting_for_approval';

export type FriendModeDeliveryState =
  | 'queued'
  | 'generating'
  | 'awaiting_approval'
  | 'ready_to_dispatch'
  | 'dispatched'
  | 'delivered_or_verified'
  | 'failed'
  | 'cancelled'
  | 'delivery_unverified';

export type DispatchReportStatus =
  | 'not_dispatched'
  | 'dispatch_cancelled'
  | 'already_dispatched'
  | 'delivery_unverified';

export interface FriendModeRateLimitConfig {
  /** Maximum automatic replies allowed per stable chat ID within windowMs. Default: 5. */
  readonly maxRepliesPerWindow: number;
  /** Rolling rate-limit window duration in milliseconds. Default: 3,600,000 (1 hour). */
  readonly windowMs: number;
  /** Minimum delay between two automatic replies to the same chat. Default: 15,000 (15s). */
  readonly minIntervalMs: number;
  /** Window within which an identical incoming notification is treated as duplicate. Default: 120,000 (2m). */
  readonly duplicateWindowMs: number;
  /** Maximum consecutive rapid replies before AI-to-AI loop guard pauses the chat. Default: 4. */
  readonly loopGuardMaxRapidTurns: number;
  /** Window for loop guard rapid exchange detection. Default: 60,000 (1m). */
  readonly loopGuardWindowMs: number;
}

export interface FriendModeGlobalSettings {
  /** Global master switch. Defaults strictly to false (OFF). */
  readonly masterEnabled: boolean;
  /** Global Emergency Stop flag. When true, all Friend Mode work is blocked & invalidated. */
  readonly emergencyStopActive: boolean;
  /** Optional human-readable reason captured when Emergency Stop was activated. */
  readonly emergencyStopReason?: string;
  /** Timestamp (ms) when Emergency Stop was activated. */
  readonly emergencyStopActivatedAtMs?: number;
  /** Global profanity/casual slang permission. Defaults strictly to false (OFF). */
  readonly vulgarLanguageAllowed: boolean;
  /** Maximum conversation turns retained per isolated chat context. Default: 6. */
  readonly maxContextTurnsPerChat: number;
  /** Monotonic generation counter incremented on Disable or Emergency Stop to invalidate stale work. */
  readonly executionGeneration: number;
  /** Configurable Friend Mode rate limits (independent from existing AutoPilot). */
  readonly rateLimits: FriendModeRateLimitConfig;
  /** Optional default personality for chats without an explicit override. Default: 'funny' (friendly + funny + natural). */
  readonly defaultPersonality?: FriendModePersonality;
  /** Optional default response language preference. Default: 'auto'. */
  readonly defaultLanguage?: FriendModeLanguagePreference;
  /** Optional soft pause switch (stops automatic processing without bumping Emergency Stop lock). */
  readonly paused?: boolean;
  /** Last settings mutation timestamp (ISO 8601). */
  readonly updatedAtIso: string;
}

export interface SelectedChatConfig {
  /** Stable unique chat identifier (e.g., WhatsApp JID, normalized phone ID, thread ID). Never display name alone. */
  readonly chatId: string;
  /** Explicit classification of contact vs group. */
  readonly kind: FriendModeChatKind;
  /** Human-friendly display name (used only for UI/logging, NOT as primary identity). */
  readonly displayName: string;
  /** Optional canonical phone digits for direct contacts. */
  readonly phone?: string;
  /** Optional WhatsApp notification key associated with this chat. */
  readonly notificationKey?: string;
  /** Individual chat automation toggle. Defaults strictly to false (OFF). */
  readonly enabled: boolean;
  /** Optional, explicit opt-in for low-frequency fun participation in a group. Defaults OFF. */
  readonly funModeEnabled?: boolean;
  /** Per-chat profanity permission override. Defaults to 'inherit'. */
  readonly profanityOverride: ChatPermissionOverride;
  /** Optional custom nickname/tone hint for Phase 03 AI prompting. */
  readonly relationshipLabel?: string;
  /** Optional per-chat AI personality override. */
  readonly personality?: FriendModePersonality;
  /** Optional per-chat response language preference. */
  readonly languagePreference?: FriendModeLanguagePreference;
  /** Optional per-chat reply behavior ('auto_ordinary' or 'always_owner_approval'). */
  readonly replyBehavior?: FriendModeReplyBehavior;
  /** Optional per-chat/group hourly reply limit override (1..20). */
  readonly customRateLimitPerHour?: number;
  /** Registration timestamp (ISO 8601). */
  readonly addedAtIso: string;
  /** Last update timestamp (ISO 8601). */
  readonly updatedAtIso: string;
}

export interface SelectedChatRegistryState {
  /** Schema version for safe future migrations. */
  readonly schemaVersion: number;
  /** Global Friend Mode settings. */
  readonly settings: FriendModeGlobalSettings;
  /** Map-like array of explicitly selected chats keyed logically by stable chatId (no duplicates). */
  readonly selectedChats: readonly SelectedChatConfig[];
  /** Bounded activity log (never stores message text for Privacy Shield blocked chats). */
  readonly activityLog: readonly FriendModeActivityLog[];
}

export type ImportantMessageCategory =
  | 'medical_emergency'
  | 'bereavement'
  | 'financial_request'
  | 'legal_or_police'
  | 'emotional_distress'
  | 'personal_commitment'
  | 'ordinary_conversation'
  | 'ambiguous';

export type RecommendedResponseMode =
  | 'defer_owner_approval'
  | 'serious_supportive'
  | 'friendly_casual'
  | 'clean_clarification';

export interface SeriousMessageEvaluation {
  readonly category: ImportantMessageCategory;
  /** Deterministic confidence score between 0 and 1. */
  readonly confidence: number;
  /** Matched signal identifiers/keywords for auditability. */
  readonly matchedSignals: readonly string[];
  /** True when message must wait for explicit owner approval before replying. */
  readonly requiresOwnerApproval: boolean;
  /** True when jokes, teasing, and casual banter must be strictly suppressed. */
  readonly suppressHumor: boolean;
  /** Recommended handling mode for downstream Phase 03 AI generation. */
  readonly recommendedResponseMode: RecommendedResponseMode;
  /** Honest concise reason explaining the classification. */
  readonly reason: string;
}

export type ProfanityPolicyViolation =
  | 'hate_speech'
  | 'discriminatory_slur'
  | 'violence_or_threat'
  | 'sexual_harassment'
  | 'targeted_abuse'
  | 'coercion_or_intimidation';

export type ProfanityPolicySource =
  | 'chat_override_on'
  | 'chat_override_off'
  | 'global_setting_on'
  | 'global_setting_off'
  | 'safe_default_off';

export interface ProfanityPolicyResult {
  /** Final resolved permission for casual friendly slang/profanity in this chat. */
  readonly casualProfanityAllowed: boolean;
  /** Indicates which layer produced the decision. */
  readonly resolvedFrom: ProfanityPolicySource;
  /** True when the evaluated candidate text contains forbidden abusive/harmful content. */
  readonly hardSafetyBlocked: boolean;
  /** Specific non-negotiable safety categories triggered (always empty when safe). */
  readonly violations: readonly ProfanityPolicyViolation[];
  /** True when clean text had to be substituted because casual profanity is disallowed. */
  readonly cleanLanguageRequired: boolean;
  /** True when candidate text was blocked by non-negotiable rules or disallowed profanity. */
  readonly candidateRejected: boolean;
  /** Never auto-escalates vulgarity solely because the sender swore. */
  readonly mirroredSenderVulgarity: false;
  /** Explanation suitable for UI audit logs. */
  readonly reason: string;
}

export interface ConversationTurn {
  readonly turnId: string;
  readonly role: 'incoming' | 'outgoing_ai' | 'outgoing_owner';
  readonly senderName: string;
  /** Bounded text snippet stored in memory only (avoid persisting sensitive content). */
  readonly text: string;
  readonly timestampMs: number;
  /** True if text was redacted or skipped due to sensitivity. */
  readonly redacted?: boolean;
}

export interface ConversationContext {
  /** Stable chat identifier isolating this context from all other chats/groups. */
  readonly chatId: string;
  readonly kind: FriendModeChatKind;
  readonly turns: readonly ConversationTurn[];
  readonly maxTurns: number;
  readonly updatedAtMs: number;
}

export type GreetingDeliveryState =
  | 'idle'
  | 'scheduled'
  | 'delivering'
  | 'delivered'
  | 'failed'
  | 'cancelled';

export interface NewYearGreetingChatEntry {
  readonly chatId: string;
  readonly kind: FriendModeChatKind;
  readonly displayName: string;
  readonly messageTemplate: string;
  readonly state: GreetingDeliveryState;
  /** Explicit user confirmation flag per recipient. Must be true before scheduling. */
  readonly recipientConfirmed: boolean;
  /** Deterministic idempotency key preventing duplicate dispatches. */
  readonly idempotencyKey: string;
  readonly attemptCount: number;
  readonly maxAttempts: number;
  readonly lastAttemptAtMs?: number;
  readonly deliveredAtMs?: number;
  readonly cancelledAtMs?: number;
  readonly lastError?: string;
  readonly dispatchStatus: DispatchReportStatus;
  readonly updatedAtIso: string;
}

export interface NewYearGreetingSchedule {
  readonly scheduleId: string;
  /** Target ISO string with explicit Asia/Kolkata offset: 2027-01-01T00:00:00+05:30. */
  readonly targetIso: '2027-01-01T00:00:00+05:30';
  /** Fixed timezone identifier. */
  readonly timeZone: 'Asia/Kolkata';
  /** Exact Unix epoch timestamp in milliseconds: 1798741800000. */
  readonly targetTimestampMs: 1798741800000;
  /** User must preview recipients and confirm the entire batch before arming. */
  readonly userConfirmedPreview: boolean;
  readonly confirmedAtIso?: string;
  readonly armed: boolean;
  /** Note indicating real Android alarm scheduling is NOT active in Phase 02. */
  readonly nativeAlarmScheduled: boolean;
  readonly entries: readonly NewYearGreetingChatEntry[];
  readonly updatedAtIso: string;
}

export interface GreetingDispatchOutcome {
  readonly allowed: boolean;
  readonly reason: string;
  readonly entry?: NewYearGreetingChatEntry;
  readonly dispatchStatus: DispatchReportStatus;
}

export type FriendModeActivityAction =
  | 'global_enabled'
  | 'global_disabled'
  | 'global_paused'
  | 'global_resumed'
  | 'emergency_stop_activated'
  | 'emergency_stop_resumed'
  | 'pending_operations_invalidated'
  | 'chat_added'
  | 'chat_updated'
  | 'chat_removed'
  | 'evaluation_blocked'
  | 'evaluation_requires_approval'
  | 'evaluation_eligible'
  | 'ai_reply_generated'
  | 'ai_reply_failed'
  | 'ai_reply_blocked_validation'
  | 'reply_dispatched'
  | 'reply_delivery_verified'
  | 'reply_dispatch_failed'
  | 'approval_approved'
  | 'approval_dismissed'
  | 'greeting_state_changed'
  | 'greeting_alarm_updated'
  | 'storage_recovered';

export interface FriendModeActivityLog {
  readonly id: string;
  readonly timestampMs: number;
  readonly action: FriendModeActivityAction;
  readonly chatId?: string;
  readonly displayName?: string;
  readonly outcome?: FriendModeEvaluationOutcome;
  readonly dispatchStatus?: DispatchReportStatus;
  readonly executionGeneration?: number;
  /** Safe concise summary. NEVER includes raw message content from Privacy Shield blocked chats. */
  readonly detail: string;
}

export type FriendModeEvaluationOutcome =
  | 'blocked_global_off'
  | 'blocked_emergency_stop'
  | 'blocked_unselected_chat'
  | 'blocked_chat_disabled'
  | 'blocked_fun_mode_filter'
  | 'blocked_privacy_shield'
  | 'blocked_duplicate'
  | 'requires_owner_approval'
  | 'blocked_rate_limit'
  | 'eligible_for_ai_response';

export interface ExecutionGenerationToken {
  readonly generation: number;
  readonly issuedAtMs: number;
  readonly chatId: string;
}

export interface PendingOperationCancellationResult {
  readonly previousGeneration: number;
  readonly newGeneration: number;
  readonly cancelledCount: number;
  readonly dispatchStatus: DispatchReportStatus;
  readonly note: string;
}

export interface FriendModeRateLimitRecord {
  readonly chatId: string;
  readonly timestampMs: number;
  readonly direction: 'incoming' | 'outgoing_ai';
}

export interface FriendModeDuplicateRecord {
  readonly chatId: string;
  readonly fingerprint: string;
  readonly timestampMs: number;
}

export interface IncomingFriendModeEvent {
  /** Stable chat identifier (JID, normalized phone ID, or persistent thread ID). */
  readonly chatId: string;
  readonly kind: FriendModeChatKind;
  readonly senderName: string;
  readonly messageText: string;
  /** Optional notification key from Android NotificationListenerService. */
  readonly notificationKey?: string;
  /** Optional platform message ID for stronger duplicate detection. */
  readonly messageId?: string;
  /** Optional sender phone number for Privacy Shield compatibility checks. */
  readonly phone?: string;
  /** True if the notification represents an outgoing message sent by the owner/AI itself. */
  readonly fromMe?: boolean;
  /** Optional timestamp (ms) when the message was received. */
  readonly timestampMs?: number;
}

export interface FriendModeEvaluationResult {
  readonly outcome: FriendModeEvaluationOutcome;
  readonly eligible: boolean;
  readonly reason: string;
  readonly chatId: string;
  readonly chatConfig?: SelectedChatConfig;
  /** Token issued at evaluation start; must still match registry generation before any Phase 03 send. */
  readonly executionToken?: ExecutionGenerationToken;
  readonly messageEvaluation?: SeriousMessageEvaluation;
  readonly profanityPolicy?: ProfanityPolicyResult;
  readonly rateLimit?: {
    readonly allowed: boolean;
    readonly countInWindow: number;
    readonly maxInWindow: number;
    readonly retryAfterMs?: number;
    readonly loopGuardTriggered?: boolean;
    readonly reason?: string;
  };
  readonly duplicateDetected?: boolean;
  /** Always 'not_dispatched' in Phase 02 because this pipeline NEVER sends WhatsApp messages. */
  readonly dispatchStatus: DispatchReportStatus;
  readonly evaluatedAtMs: number;
  readonly logEntry?: FriendModeActivityLog;
}

/**
 * Storage adapter contract so core logic is decoupled from browser localStorage
 * and can later be backed by Android SharedPreferences / encrypted storage.
 */
export interface FriendModeStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Durable greeting scheduler storage adapter contract (Phase 03 will provide
 * a native Android SharedPreferences / Room / SQLite implementation).
 */
export interface GreetingStorageAdapter {
  loadSchedule(): NewYearGreetingSchedule | null;
  saveSchedule(schedule: NewYearGreetingSchedule): void;
  clearSchedule(): void;
}

/**
 * Contract bridging NewYearGreetingScheduler to Android JarvisAlarmScheduler.
 * In Phase 02, no native alarm is scheduled by this module.
 */
export interface AndroidAlarmSchedulerAdapter {
  isExactAlarmPermitted(): boolean;
  scheduleExactAlarm(params: {
    alarmId: string;
    label: string;
    triggerAtMs: number;
    timeZone: string;
    payloadJson: string;
  }): { ok: boolean; scheduled: boolean; reason: string };
  cancelAlarm(alarmId: string): { ok: boolean; reason: string };
}

/**
 * Clean integration contract for existing hardware Back/Volume emergency-stop
 * events from JarvisAccessibilityService.java (without modifying Java in Phase 02).
 */
export interface EmergencyStopBridgeAdapter {
  subscribe(onEmergencyStop: (reason: string, timestampMs: number) => void): () => void;
  getLastStopReason?(): string | undefined;
}

// ---------------------------------------------------------------------------
// Phase 03 — End-to-End Runtime, AI Generation, Owner Approval & Dispatch
// ---------------------------------------------------------------------------

export interface OwnerApprovalItem {
  readonly id: string;
  readonly chatId: string;
  readonly kind: FriendModeChatKind;
  readonly senderName: string;
  readonly notificationKey?: string;
  readonly phone?: string;
  readonly category: ImportantMessageCategory;
  readonly reason: string;
  /** Short safe summary of why approval is needed (no excessive raw private content). */
  readonly incomingSnippet: string;
  readonly suggestedReply: string;
  readonly executionToken: ExecutionGenerationToken;
  readonly createdAtMs: number;
  readonly status: 'pending' | 'approved' | 'dismissed';
  readonly resolutionNote?: string;
  readonly deliveryState?: FriendModeDeliveryState;
}

export type FriendModeAiErrorCode =
  | 'timeout'
  | 'provider_unavailable'
  | 'empty_response'
  | 'invalid_output'
  | 'rate_limited'
  | 'cancelled'
  | 'emergency_stop'
  | 'global_off'
  | 'chat_disabled'
  | 'network_error';

export interface FriendModeAiGenerationResult {
  readonly ok: boolean;
  readonly text?: string;
  readonly detectedLanguage: FriendModeLanguagePreference;
  readonly providerId?: string;
  readonly modelUsed?: string;
  readonly latencyMs?: number;
  readonly errorCode?: FriendModeAiErrorCode;
  readonly errorMessage?: string;
}

export interface FriendModeValidationResult {
  readonly ok: boolean;
  readonly failedStep?:
    | 'execution_token'
    | 'global_settings'
    | 'chat_permission'
    | 'privacy_shield'
    | 'serious_message_safety'
    | 'profanity_policy'
    | 'non_negotiable_safety'
    | 'message_length'
    | 'duplicate_response';
  readonly reason: string;
  readonly profanityPolicy?: ProfanityPolicyResult;
}

export interface FriendModeDispatchResult {
  readonly ok: boolean;
  readonly pathUsed: 'remote_input' | 'accessibility_send' | 'draft_fallback' | 'none';
  readonly deliveryState: FriendModeDeliveryState;
  readonly dispatchStatus: DispatchReportStatus;
  readonly idempotencyKey: string;
  readonly message: string;
  readonly fallbackUrl?: string;
}

export interface FriendModeRuntimePipelineResult {
  readonly deliveryState: FriendModeDeliveryState;
  readonly evaluation: FriendModeEvaluationResult;
  readonly generation?: FriendModeAiGenerationResult;
  readonly validation?: FriendModeValidationResult;
  readonly dispatch?: FriendModeDispatchResult;
  readonly approvalItem?: OwnerApprovalItem;
  readonly message: string;
}

// ---------------------------------------------------------------------------
// Phase 04 — Capability-Aware Greeting Execution, Recovery & Readiness
// ---------------------------------------------------------------------------

export type GreetingExecutionStatus =
  | 'READY'
  | 'REMOTE_INPUT_AVAILABLE'
  | 'ACCESSIBILITY_AVAILABLE'
  | 'WAITING_FOR_UNLOCK'
  | 'WAITING_FOR_NOTIFICATION_ACTION'
  | 'WAITING_FOR_USER'
  | 'SCHEDULED'
  | 'EXECUTING'
  | 'SEND_ATTEMPTED'
  | 'DELIVERY_UNVERIFIED'
  | 'FAILED'
  | 'CANCELLED'
  | 'SKIPPED'
  | 'COMPLETED_WITH_EVIDENCE';

export interface AndroidDispatchCapabilities {
  readonly isNativeAndroid: boolean;
  readonly whatsappInstalled: boolean;
  readonly notificationAccessEnabled: boolean;
  readonly accessibilityEnabled: boolean;
  readonly deviceLocked: boolean;
  readonly exactAlarmPermitted: boolean;
  readonly activeNotificationKeyAvailable: boolean;
  readonly activeNotificationKey?: string;
}

export interface GreetingExecutionEvent {
  readonly scheduleId: string;
  readonly alarmId: string;
  readonly targetTimestampMs: number;
  readonly timeZone: string;
  readonly triggeredAtMs: number;
  readonly source: 'android_alarm' | 'process_recovery' | 'manual_user_trigger';
}

export interface GreetingRecipientExecutionResult {
  readonly chatId: string;
  readonly displayName: string;
  readonly status: GreetingExecutionStatus;
  readonly pathUsed: 'remote_input' | 'accessibility_send' | 'manual_whatsapp_handoff' | 'none';
  readonly idempotencyKey: string;
  readonly attemptCount: number;
  readonly message: string;
  readonly fallbackUrl?: string;
  readonly executedAtMs: number;
  readonly deliveredWithEvidence: boolean;
}

export interface GreetingExecutionBatchResult {
  readonly ok: boolean;
  readonly scheduleId: string;
  readonly overallStatus: GreetingExecutionStatus;
  readonly results: readonly GreetingRecipientExecutionResult[];
  readonly pendingCount: number;
  readonly attemptedCount: number;
  readonly skippedCount: number;
  readonly failedCount: number;
  readonly message: string;
  readonly requiresUserAction: boolean;
}

export interface PendingBackgroundNotificationEvent {
  readonly eventId: string;
  readonly packageName: string;
  readonly sender: string;
  readonly preview: string;
  readonly notificationKey?: string;
  readonly chatKey?: string;
  readonly timestampMs: number;
  readonly hasQuickReply: boolean;
  readonly status: 'persisted' | 'processed' | 'ignored' | 'cancelled' | 'failed';
  readonly statusReason?: string;
}

export interface PendingGreetingExecutionRequest {
  readonly requestId: string;
  readonly scheduleId: string;
  readonly alarmId: string;
  readonly triggerAtMs: number;
  readonly firedAtMs: number;
  readonly timeZone: string;
  readonly status: 'pending' | 'processing' | 'done' | 'cancelled';
}

export type FriendModeResponseCategory = 'IMPORTANT' | 'NORMAL' | 'FUN' | 'UNKNOWN';

export type ProfanityPrecedenceLayer =
  | 'emergency_stop'
  | 'global_friend_mode_off'
  | 'chat_disabled'
  | 'privacy_shield'
  | 'safety_restriction'
  | 'individual_override_on'
  | 'individual_override_off'
  | 'group_override_on'
  | 'group_override_off'
  | 'global_profanity_on'
  | 'global_profanity_off';

export interface ProfanityPrecedenceResult {
  readonly casualProfanityAllowed: boolean;
  readonly decidedBy: ProfanityPrecedenceLayer;
  readonly hardSafetyBlocked: boolean;
  readonly violations: readonly string[];
  readonly reason: string;
}

export interface DurableFriendModeSnapshot {
  readonly rateLimitRecords: readonly FriendModeRateLimitRecord[];
  readonly duplicateRecords: readonly FriendModeDuplicateRecord[];
  readonly completedGreetingKeys: readonly string[];
}


