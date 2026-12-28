/**
 * Phase 01 — Hybrid Automation Boundary Contracts
 *
 * Clean interfaces separating UI, per-app persistence, dynamic skill cards,
 * command routing, and existing screen casting / Accessibility control.
 *
 * Phase 02+ implementations (Settings/YouTube/WhatsApp actions, skill docs,
 * LLM planning, visual fallback) plug in strictly behind these interfaces.
 */

export type InputSource = 'TEXT' | 'VOICE';

export type MessageRole = 'USER' | 'ASSISTANT' | 'SYSTEM';

export type RouteDecision =
  | 'FAST_INTENT'
  | 'SKILL_DOC'
  | 'VISUAL_FALLBACK'
  | 'NEEDS_CONFIRMATION'
  | 'BLOCKED'
  | 'UNROUTED';

export type SkillSourceFormat = 'JSON' | 'MARKDOWN' | 'PDF_CONVERTED';

export type PendingActionStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED';

export type ExecutionMode = 'DRY_RUN' | 'LIVE';

export type StepExecutionStatus =
  | 'OK'
  | 'FAILED'
  | 'SKIPPED_DRY_RUN'
  | 'HANDOFF_VISUAL';

export interface ExecutedStepResult {
  readonly stepIndex: number;
  readonly stepType: string;
  readonly target: string;
  readonly status: StepExecutionStatus;
  readonly message: string;
  readonly nativeStatus?: string;
}

export interface PendingConfirmationAction {
  readonly id: string;
  readonly appId: string;
  readonly appLabel: string;
  readonly packageName: string | null;
  readonly skillId: string;
  readonly actionId: string;
  readonly actionName: string;
  readonly riskReason: string;
  readonly stepsPreview: readonly string[];
  readonly originalInputText?: string;
  readonly status: PendingActionStatus;
  readonly resolvedAt?: number;
}

export interface SkillCardRef {
  readonly appId: string;
  readonly packageName: string | null;
  readonly version: string;
  readonly sourceFormat: SkillSourceFormat;
}

export interface AppContextEntry {
  readonly appId: string;
  readonly label: string;
  readonly packageName: string | null;
  readonly isAutoDetected?: boolean;
}

export interface ChatMessage {
  readonly id: string;
  readonly appId: string;
  readonly role: MessageRole;
  readonly text: string;
  readonly source: InputSource;
  readonly timestamp: number;
  readonly routeHint?: RouteDecision;
  readonly skillCardRef?: SkillCardRef;
  readonly matchedSkillId?: string;
  readonly matchedActionId?: string;
  readonly confidence?: number;
  readonly stepsPreview?: readonly string[];
  readonly pendingAction?: PendingConfirmationAction;
  readonly executionMode?: ExecutionMode;
  readonly executionResults?: readonly ExecutedStepResult[];
  readonly fallbackNeeded?: boolean;
}

export interface CommandRequest {
  readonly appId: string;
  readonly packageName: string | null;
  readonly inputText: string;
  readonly source: InputSource;
  readonly history: readonly ChatMessage[];
}

export interface CommandRouteResult {
  readonly replyText: string;
  readonly routeDecision: RouteDecision;
  readonly skillCardRef?: SkillCardRef;
  readonly loggedAt: number;
  readonly matchedSkillId?: string;
  readonly matchedActionId?: string;
  readonly confidence?: number;
  readonly stepsPreview?: readonly string[];
  readonly pendingAction?: PendingConfirmationAction;
}

export interface ScreenControlStatus {
  readonly connected: boolean;
  readonly status: 'off' | 'active' | 'paused';
  readonly hasProjection: boolean;
  readonly privacyPaused: boolean;
  readonly accessibilityConnected: boolean;
  readonly activePackageName: string | null;
  readonly lastError: string;
}

/**
 * Clean adapter boundary wrapping existing ScreenCoach / MediaProjection /
 * Accessibility / overlay services WITHOUT modifying their internals.
 */
export interface ScreenControlAdapter {
  getStatus(): ScreenControlStatus;
  getActivePackageName(): string | null;
  start(): ScreenControlStatus;
  stop(): ScreenControlStatus;
  setPrivacyPaused(paused: boolean): ScreenControlStatus;
  subscribe(listener: (status: ScreenControlStatus) => void): () => void;
}

export interface CommandRouter {
  route(request: CommandRequest): CommandRouteResult;
}

/**
 * Clean boundary reserved for future cloud or on-device LLM clients.
 * Phase 01 does NOT make live cloud LLM calls.
 */
export interface LlmClientStub {
  readonly providerId: string;
  isConfigured(): boolean;
}
