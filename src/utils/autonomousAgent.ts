import type { JarvisContact } from '../types/jarvis';
import {
  containsSensitiveMemoryContent,
  isChatExcluded,
  loadExcludedChats,
  type ExcludedChatsConfig,
} from './jarvisV2Engine';
import {
  executeMultiAppWorkflow,
  parseMultiAppWorkflow,
  type MultiAppDomain,
  type MultiAppExecutionDeps,
} from './multiAppWorkflow';
import {
  executeUniversalAppAction,
  isSensitiveAutomationTarget,
  parseUniversalAppCommand,
  type UniversalAutomationDeps,
} from './universalAutomation';
import type { WaStorageLike } from './whatsappAutomation';
import type { WaThreadRecord } from './whatsappMode';

export const AUTONOMOUS_ROUTINES_STORAGE_KEY = 'jarvis_autonomous_routines_v1';
export const AUTONOMOUS_HISTORY_STORAGE_KEY = 'jarvis_autonomous_history_v1';
export const DEFAULT_MAX_STEPS = 8;
export const DEFAULT_MAX_RETRIES = 1;
export const MAX_RETRIES_LIMIT = 2;
export const HISTORY_RING_BUFFER_MAX = 100;

export type AutonomousRunStatus =
  | 'COMPLETED'
  | 'CANCELLED'
  | 'NEEDS_USER_ACTION'
  | 'FAILED';

export type AutonomousStepStatus =
  | 'SUCCESS'
  | 'FALLBACK'
  | 'RETRY_EXHAUSTED'
  | 'NEEDS_USER_ACTION'
  | 'BLOCKED'
  | 'CANCELLED'
  | 'FAILED';

export type AutonomousTrigger =
  | { readonly type: 'manual' }
  | { readonly type: 'time_of_day'; readonly time24: string }
  | { readonly type: 'context_tag'; readonly tag: string };

export interface AutonomousStepSpec {
  readonly id: string;
  readonly appDomain: MultiAppDomain | 'universal';
  readonly commandText: string;
  readonly label: string;
  readonly fallbackCommandText?: string;
  readonly contactQuery?: string;
}

export interface AutonomousRoutine {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly enabled: boolean;
  readonly trigger: AutonomousTrigger;
  readonly isBuiltIn: boolean;
  readonly steps: AutonomousStepSpec[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AutonomousStepRecord {
  readonly stepIndex: number;
  readonly stepId: string;
  readonly app: string;
  readonly label: string;
  readonly status: AutonomousStepStatus;
  readonly attempts: number;
  readonly recoveryUsed: boolean;
  readonly message: string;
}

export interface AutonomousHistoryEntry {
  readonly runId: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly source: 'manual' | 'time_of_day' | 'context_tag' | 'voice' | 'workflow';
  readonly routineId?: string;
  readonly routineTitle: string;
  readonly trigger: AutonomousTrigger;
  readonly steps: AutonomousStepRecord[];
  readonly finalStatus: AutonomousRunStatus;
  readonly recoveryAttempts: number;
  readonly aborted: boolean;
  readonly truncatedByMaxSteps?: boolean;
  readonly note?: string;
}

export interface AutonomousStepOutcome {
  readonly ok: boolean;
  readonly transientError?: boolean;
  readonly needsUserAction?: boolean;
  readonly blocked?: boolean;
  readonly app?: string;
  readonly message: string;
}

export interface AutonomousRunOptions {
  readonly maxSteps?: number;
  readonly maxRetries?: number;
  readonly source?: AutonomousHistoryEntry['source'];
  readonly routineId?: string;
  readonly routineTitle?: string;
  readonly trigger?: AutonomousTrigger;
  readonly signal?: AbortSignal;
  readonly storage?: WaStorageLike;
  readonly excludedChats?: ExcludedChatsConfig;
  readonly contacts?: readonly JarvisContact[];
  readonly threads?: readonly WaThreadRecord[];
  readonly multiAppDeps?: MultiAppExecutionDeps;
  readonly universalDeps?: UniversalAutomationDeps;
  readonly stepExecutor?: (
    step: AutonomousStepSpec,
    context: { attempt: number; isFallback: boolean; signal: AbortSignal },
  ) => Promise<AutonomousStepOutcome> | AutonomousStepOutcome;
  readonly onProgress?: (entry: {
    stepIndex: number;
    totalSteps: number;
    record?: AutonomousStepRecord;
  }) => void;
}

export interface AutonomousRunResult {
  readonly entry: AutonomousHistoryEntry;
  readonly pausedReason?: string;
}

const DEFAULT_CREATED_AT = '2026-01-01T00:00:00.000Z';

export const BUILTIN_AUTONOMOUS_ROUTINES: AutonomousRoutine[] = [
  {
    id: 'routine-morning-setup',
    title: 'Morning Setup',
    description:
      'Turns off Do Not Disturb, sets media volume to 65%, and checks unread WhatsApp summary safely.',
    enabled: true,
    trigger: { type: 'time_of_day', time24: '08:00' },
    isBuiltIn: true,
    steps: [
      {
        id: 'morning-1',
        appDomain: 'settings',
        commandText: 'DND off karo',
        label: 'Disable Do Not Disturb',
      },
      {
        id: 'morning-2',
        appDomain: 'settings',
        commandText: 'volume 65%',
        label: 'Set Volume to 65%',
      },
      {
        id: 'morning-3',
        appDomain: 'whatsapp',
        commandText: 'unread messages summarize karo',
        label: 'Summarize WhatsApp Unread Messages',
      },
    ],
    createdAt: DEFAULT_CREATED_AT,
    updatedAt: DEFAULT_CREATED_AT,
  },
  {
    id: 'routine-study-focus',
    title: 'Study Focus',
    description:
      'Enables Do Not Disturb, lowers volume to 25%, and starts lo-fi instrumental focus playback on YouTube.',
    enabled: true,
    trigger: { type: 'context_tag', tag: 'study' },
    isBuiltIn: true,
    steps: [
      {
        id: 'study-1',
        appDomain: 'settings',
        commandText: 'DND on karo',
        label: 'Enable Do Not Disturb',
      },
      {
        id: 'study-2',
        appDomain: 'settings',
        commandText: 'volume 25%',
        label: 'Set Volume to 25%',
      },
      {
        id: 'study-3',
        appDomain: 'youtube',
        commandText: 'YouTube pe lofi focus music chalao',
        label: 'Play Lo-Fi Focus Music',
        fallbackCommandText: 'YouTube search lofi focus music',
      },
    ],
    createdAt: DEFAULT_CREATED_AT,
    updatedAt: DEFAULT_CREATED_AT,
  },
  {
    id: 'routine-night-winddown',
    title: 'Night Wind-Down',
    description:
      'Enables Do Not Disturb, dims brightness to 20%, and opens Clock to check alarms.',
    enabled: true,
    trigger: { type: 'context_tag', tag: 'night' },
    isBuiltIn: true,
    steps: [
      {
        id: 'night-1',
        appDomain: 'settings',
        commandText: 'DND on karo',
        label: 'Enable Do Not Disturb',
      },
      {
        id: 'night-2',
        appDomain: 'settings',
        commandText: 'brightness 20% karo',
        label: 'Set Brightness to 20%',
      },
      {
        id: 'night-3',
        appDomain: 'universal',
        commandText: 'Clock kholo',
        label: 'Open Clock & Alarms',
      },
    ],
    createdAt: DEFAULT_CREATED_AT,
    updatedAt: DEFAULT_CREATED_AT,
  },
];

function getStorage(storage?: WaStorageLike): WaStorageLike | null {
  if (storage) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

const REDACTION_PATTERNS: RegExp[] = [
  /\b(?:otp|one[\s_-]?time[\s_-]?password|verification[\s_-]?code)\s*(?:is|:|=)?\s*[0-9]{4,8}\b/gi,
  /\b(?:password|passwd|passcode|mpin|m-pin|upi[\s_-]?pin|cvv|cvc|atm[\s_-]?pin)\s*(?:is|:|=)?\s*[^\s,;]{2,24}/gi,
  /\b(?:AIza[0-9A-Za-z\-_]{20,}|sk-[0-9A-Za-z\-_]{16,}|ghp_[0-9A-Za-z]{20,})\b/g,
  /\b(?:\d[ -]*?){13,19}\b/g,
];

export function redactSensitiveHistoryText(
  text: string,
  excludedChats?: ExcludedChatsConfig,
): string {
  if (!text) return '';
  let output = text;

  for (const rx of REDACTION_PATTERNS) {
    output = output.replace(rx, '[REDACTED_BY_PRIVACY_SHIELD]');
  }

  const sensitivity = containsSensitiveMemoryContent('history', output);
  if (sensitivity.sensitive) {
    output = output.replace(
      /\b(password|passwd|passcode|otp|mpin|upi[\s_-]?pin|cvv|pin)\b/gi,
      '[REDACTED]',
    );
  }

  const activeExcluded = excludedChats ?? loadExcludedChats();
  const terms = [
    ...(activeExcluded.excludedChatSenders ?? []),
    ...(activeExcluded.excludedChatIds ?? []),
  ];
  for (const chat of terms) {
    const clean = chat.trim();
    if (!clean) continue;
    const esc = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    output = output.replace(new RegExp(esc, 'gi'), '[EXCLUDED_CHAT]');
  }
  return output;
}

function isStepTargetingExcludedChat(
  step: AutonomousStepSpec,
  excludedChats: ExcludedChatsConfig,
): boolean {
  const candidates = [step.contactQuery, step.commandText, step.label].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0,
  );
  const terms = [
    ...(excludedChats.excludedChatSenders ?? []),
    ...(excludedChats.excludedChatIds ?? []),
  ];
  for (const candidate of candidates) {
    if (isChatExcluded({ sender: candidate, chatId: candidate, chatKey: candidate }, excludedChats)) {
      return true;
    }
    for (const chat of terms) {
      if (chat.trim() && candidate.toLowerCase().includes(chat.trim().toLowerCase())) {
        return true;
      }
    }
  }
  return /\b(otp|bank|netbanking|upi\s*pin|cvv|mpin|password)\b/i.test(step.commandText);
}

function defaultExecuteStep(
  step: AutonomousStepSpec,
  commandText: string,
  options: AutonomousRunOptions,
): AutonomousStepOutcome {
  // Phase 10 / 01 Security guard first
  if (isSensitiveAutomationTarget({ rawCommand: commandText, targetField: commandText })) {
    return {
      ok: false,
      blocked: true,
      app: step.appDomain,
      message:
        'Security Shield blocked automation targeting password, OTP, MPIN, UPI PIN, CVV, or banking confirmation.',
    };
  }

  // Try Phase 10 Universal Automation when explicitly 'universal' or matched by universal registry
  if (step.appDomain === 'universal') {
    const uReq = parseUniversalAppCommand(commandText);
    if (!uReq) {
      return {
        ok: false,
        needsUserAction: true,
        app: 'universal',
        message: `No universal adapter matched "${commandText}".`,
      };
    }
    const uRes = executeUniversalAppAction(uReq, options.universalDeps);
    if (uRes.tier === 'security_blocked') {
      return {
        ok: false,
        blocked: true,
        app: uRes.appName,
        message: uRes.message,
      };
    }
    if (uRes.tier === 'needs_confirmation' || uRes.tier === 'permission_required') {
      return {
        ok: false,
        needsUserAction: true,
        app: uRes.appName,
        message: uRes.message,
      };
    }
    return {
      ok: uRes.ok,
      transientError: !uRes.ok,
      app: uRes.appName,
      message: uRes.message,
    };
  }

  // Delegate Phase 02 / 04 / 07 / 08 domains cleanly via Phase 09 Multi-App single-step plan
  const plan = parseMultiAppWorkflow(
    commandText,
    options.contacts ?? [],
    options.threads ?? [],
    [],
  );
  if (plan && plan.steps.length > 0) {
    const res = executeMultiAppWorkflow(plan, {
      ...options.multiAppDeps,
      contacts: options.contacts ?? options.multiAppDeps?.contacts,
      threads: options.threads ?? options.multiAppDeps?.threads,
    });
    const firstSummary = res.stepSummaries[0];
    if (res.paused && res.gate) {
      return {
        ok: false,
        needsUserAction: true,
        app: firstSummary?.domain ?? step.appDomain,
        message: res.summaryText,
      };
    }
    return {
      ok: res.ok,
      transientError: !res.ok,
      app: firstSummary?.domain ?? step.appDomain,
      message: firstSummary?.message ?? res.summaryText,
    };
  }

  // Fallback check via Universal adapter if a multi-app domain clause wasn't recognized
  const fallbackUniversal = parseUniversalAppCommand(commandText);
  if (fallbackUniversal) {
    const uRes = executeUniversalAppAction(fallbackUniversal, options.universalDeps);
    return {
      ok: uRes.ok,
      blocked: uRes.tier === 'security_blocked',
      needsUserAction:
        uRes.tier === 'needs_confirmation' || uRes.tier === 'permission_required',
      transientError:
        !uRes.ok &&
        uRes.tier !== 'security_blocked' &&
        uRes.tier !== 'needs_confirmation' &&
        uRes.tier !== 'permission_required',
      app: uRes.appName,
      message: uRes.message,
    };
  }

  return {
    ok: false,
    needsUserAction: true,
    app: step.appDomain,
    message: `Step "${step.label}" could not be parsed safely into a native or universal action.`,
  };
}

/**
 * Executes a multi-step autonomous workflow with:
 * - configurable maxSteps cap (default 8)
 * - instant AbortSignal / stopRun() emergency abort
 * - bounded retry + safe fallback self-recovery (never fakes completion)
 * - Privacy-Shielded execution history persistence
 */
export async function runAutonomousWorkflow(
  steps: readonly AutonomousStepSpec[],
  options: AutonomousRunOptions = {},
): Promise<AutonomousRunResult> {
  const maxSteps = Math.max(1, options.maxSteps ?? DEFAULT_MAX_STEPS);
  const maxRetries = Math.min(
    MAX_RETRIES_LIMIT,
    Math.max(0, options.maxRetries ?? DEFAULT_MAX_RETRIES),
  );
  const startedAt = new Date().toISOString();
  const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const excludedChats = options.excludedChats ?? loadExcludedChats();
  const controller = new AbortController();
  const activeSignal = options.signal ?? controller.signal;

  const truncatedByMaxSteps = steps.length > maxSteps;
  const boundedSteps = steps.slice(0, maxSteps);
  const recordedSteps: AutonomousStepRecord[] = [];
  let recoveryAttempts = 0;
  let finalStatus: AutonomousRunStatus = 'COMPLETED';
  let aborted = false;
  let pausedReason: string | undefined;

  for (let i = 0; i < boundedSteps.length; i += 1) {
    const step = boundedSteps[i];

    if (activeSignal.aborted) {
      aborted = true;
      finalStatus = 'CANCELLED';
      recordedSteps.push({
        stepIndex: i,
        stepId: step.id,
        app: step.appDomain,
        label: step.label,
        status: 'CANCELLED',
        attempts: 0,
        recoveryUsed: false,
        message: 'Emergency Stop activated: step halted before execution.',
      });
      break;
    }

    // Privacy Shield & Sensitive Input Check
    if (
      isSensitiveAutomationTarget({ rawCommand: step.commandText }) ||
      isStepTargetingExcludedChat(step, excludedChats)
    ) {
      const blockedRecord: AutonomousStepRecord = {
        stepIndex: i,
        stepId: step.id,
        app: step.appDomain,
        label: step.label,
        status: 'BLOCKED',
        attempts: 0,
        recoveryUsed: false,
        message:
          'Blocked by Privacy Shield / Security Guardrail (excluded chat, OTP, bank, password, UPI PIN, or CVV).',
      };
      recordedSteps.push(blockedRecord);
      options.onProgress?.({
        stepIndex: i,
        totalSteps: boundedSteps.length,
        record: blockedRecord,
      });
      finalStatus = 'NEEDS_USER_ACTION';
      pausedReason = blockedRecord.message;
      break;
    }

    let attempts = 0;
    let settledRecord: AutonomousStepRecord | null = null;

    while (attempts <= maxRetries) {
      if (activeSignal.aborted) {
        aborted = true;
        finalStatus = 'CANCELLED';
        settledRecord = {
          stepIndex: i,
          stepId: step.id,
          app: step.appDomain,
          label: step.label,
          status: 'CANCELLED',
          attempts,
          recoveryUsed: attempts > 1,
          message: 'Emergency Stop activated during step execution.',
        };
        break;
      }

      attempts += 1;
      if (attempts > 1) {
        recoveryAttempts += 1;
      }

      const outcome = options.stepExecutor
        ? await options.stepExecutor(step, {
            attempt: attempts,
            isFallback: false,
            signal: activeSignal,
          })
        : defaultExecuteStep(step, step.commandText, options);

      if (activeSignal.aborted) {
        aborted = true;
        finalStatus = 'CANCELLED';
        settledRecord = {
          stepIndex: i,
          stepId: step.id,
          app: step.appDomain,
          label: step.label,
          status: 'CANCELLED',
          attempts,
          recoveryUsed: attempts > 1,
          message: 'Emergency Stop activated immediately after step dispatch.',
        };
        break;
      }

      if (outcome.ok) {
        settledRecord = {
          stepIndex: i,
          stepId: step.id,
          app: outcome.app || step.appDomain,
          label: step.label,
          status: 'SUCCESS',
          attempts,
          recoveryUsed: attempts > 1,
          message: redactSensitiveHistoryText(outcome.message, excludedChats),
        };
        break;
      }

      if (outcome.blocked) {
        settledRecord = {
          stepIndex: i,
          stepId: step.id,
          app: outcome.app || step.appDomain,
          label: step.label,
          status: 'BLOCKED',
          attempts,
          recoveryUsed: false,
          message: redactSensitiveHistoryText(outcome.message, excludedChats),
        };
        finalStatus = 'NEEDS_USER_ACTION';
        pausedReason = settledRecord.message;
        break;
      }

      if (outcome.needsUserAction) {
        settledRecord = {
          stepIndex: i,
          stepId: step.id,
          app: outcome.app || step.appDomain,
          label: step.label,
          status: 'NEEDS_USER_ACTION',
          attempts,
          recoveryUsed: false,
          message: redactSensitiveHistoryText(outcome.message, excludedChats),
        };
        finalStatus = 'NEEDS_USER_ACTION';
        pausedReason = settledRecord.message;
        break;
      }

      // Transient failure: continue retrying if within maxRetries
      if (attempts > maxRetries) {
        // Bounded retries exhausted -> try safe fallback if configured
        if (step.fallbackCommandText && !activeSignal.aborted) {
          recoveryAttempts += 1;
          const fbOutcome = options.stepExecutor
            ? await options.stepExecutor(
                { ...step, commandText: step.fallbackCommandText },
                { attempt: attempts + 1, isFallback: true, signal: activeSignal },
              )
            : defaultExecuteStep(step, step.fallbackCommandText, options);

          if (fbOutcome.ok) {
            settledRecord = {
              stepIndex: i,
              stepId: step.id,
              app: fbOutcome.app || step.appDomain,
              label: step.label,
              status: 'FALLBACK',
              attempts: attempts + 1,
              recoveryUsed: true,
              message: redactSensitiveHistoryText(
                `Recovered via safe fallback: ${fbOutcome.message}`,
                excludedChats,
              ),
            };
            break;
          }
        }

        settledRecord = {
          stepIndex: i,
          stepId: step.id,
          app: outcome.app || step.appDomain,
          label: step.label,
          status: 'NEEDS_USER_ACTION',
          attempts,
          recoveryUsed: true,
          message: redactSensitiveHistoryText(
            `Paused honestly after ${attempts} attempts: ${outcome.message}`,
            excludedChats,
          ),
        };
        finalStatus = 'NEEDS_USER_ACTION';
        pausedReason = settledRecord.message;
        break;
      }
    }

    if (settledRecord) {
      recordedSteps.push(settledRecord);
      options.onProgress?.({
        stepIndex: i,
        totalSteps: boundedSteps.length,
        record: settledRecord,
      });
    }

    if (aborted || (finalStatus as AutonomousRunStatus) !== 'COMPLETED') {
      break;
    }
  }

  const finishedAt = new Date().toISOString();
  const noteParts: string[] = [];
  if (truncatedByMaxSteps) {
    noteParts.push(
      `Enforced maxSteps cap (${maxSteps}); stopped before executing ${steps.length - maxSteps} extra step(s).`,
    );
  }
  if (pausedReason) {
    noteParts.push(pausedReason);
  }
  if (aborted) {
    noteParts.push('Aborted cleanly via Emergency Stop.');
  }

  const entry: AutonomousHistoryEntry = {
    runId,
    startedAt,
    finishedAt,
    source: options.source ?? 'manual',
    routineId: options.routineId,
    routineTitle: redactSensitiveHistoryText(
      options.routineTitle || 'Autonomous Workflow',
      excludedChats,
    ),
    trigger: options.trigger ?? { type: 'manual' },
    steps: recordedSteps,
    finalStatus,
    recoveryAttempts,
    aborted,
    truncatedByMaxSteps,
    note: noteParts.length > 0 ? redactSensitiveHistoryText(noteParts.join(' '), excludedChats) : undefined,
  };

  appendExecutionHistory(entry, options.storage, excludedChats);
  return { entry, pausedReason };
}

/**
 * Stateful Emergency-Stop controller wrapping a live autonomous workflow run so UI
 * (or voice "stop agent") can abort immediately with stopRun().
 */
export class AutonomousAgentController {
  private activeAbortController: AbortController | null = null;
  private running = false;

  public isRunning(): boolean {
    return this.running;
  }

  public stopRun(): boolean {
    if (!this.activeAbortController) return false;
    this.activeAbortController.abort();
    return true;
  }

  public async startRun(
    steps: readonly AutonomousStepSpec[],
    options: Omit<AutonomousRunOptions, 'signal'> = {},
  ): Promise<AutonomousRunResult> {
    if (this.running && this.activeAbortController) {
      this.activeAbortController.abort();
    }
    const controller = new AbortController();
    this.activeAbortController = controller;
    this.running = true;
    try {
      return await runAutonomousWorkflow(steps, {
        ...options,
        signal: controller.signal,
      });
    } finally {
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
        this.running = false;
      }
    }
  }
}

/* -------------------------------------------------------------------------- */
/* User-Defined Routines CRUD & Trigger Matching                               */
/* -------------------------------------------------------------------------- */

export function loadAutonomousRoutines(storage?: WaStorageLike): AutonomousRoutine[] {
  const store = getStorage(storage);
  if (!store) return BUILTIN_AUTONOMOUS_ROUTINES.map((r) => ({ ...r }));
  try {
    const raw = store.getItem(AUTONOMOUS_ROUTINES_STORAGE_KEY);
    if (!raw) return BUILTIN_AUTONOMOUS_ROUTINES.map((r) => ({ ...r }));
    const parsed = JSON.parse(raw) as AutonomousRoutine[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return BUILTIN_AUTONOMOUS_ROUTINES.map((r) => ({ ...r }));
    }
    return parsed;
  } catch {
    return BUILTIN_AUTONOMOUS_ROUTINES.map((r) => ({ ...r }));
  }
}

export function saveAutonomousRoutines(
  routines: readonly AutonomousRoutine[],
  storage?: WaStorageLike,
): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.setItem(AUTONOMOUS_ROUTINES_STORAGE_KEY, JSON.stringify(routines));
  } catch {
    // Ignore storage quota errors
  }
}

export function createAutonomousRoutine(
  existing: readonly AutonomousRoutine[],
  input: {
    title: string;
    description?: string;
    enabled?: boolean;
    trigger: AutonomousTrigger;
    steps: AutonomousStepSpec[];
  },
  storage?: WaStorageLike,
): { routines: AutonomousRoutine[]; created: AutonomousRoutine } {
  const now = new Date().toISOString();
  const created: AutonomousRoutine = {
    id: `routine_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: input.title.trim() || 'Custom Routine',
    description:
      input.description?.trim() ||
      `Runs ${input.steps.length} autonomous step${input.steps.length === 1 ? '' : 's'}.`,
    enabled: input.enabled ?? true,
    trigger: input.trigger,
    isBuiltIn: false,
    steps: input.steps,
    createdAt: now,
    updatedAt: now,
  };
  const routines = [created, ...existing];
  saveAutonomousRoutines(routines, storage);
  return { routines, created };
}

export function updateAutonomousRoutine(
  existing: readonly AutonomousRoutine[],
  routineId: string,
  patch: Partial<
    Pick<AutonomousRoutine, 'title' | 'description' | 'enabled' | 'trigger' | 'steps'>
  >,
  storage?: WaStorageLike,
): AutonomousRoutine[] {
  const now = new Date().toISOString();
  const next = existing.map((r) =>
    r.id === routineId
      ? {
          ...r,
          ...patch,
          title: patch.title !== undefined ? patch.title.trim() : r.title,
          updatedAt: now,
        }
      : r,
  );
  saveAutonomousRoutines(next, storage);
  return next;
}

export function toggleAutonomousRoutineEnabled(
  existing: readonly AutonomousRoutine[],
  routineId: string,
  enabled?: boolean,
  storage?: WaStorageLike,
): AutonomousRoutine[] {
  const target = existing.find((r) => r.id === routineId);
  if (!target) return [...existing];
  return updateAutonomousRoutine(
    existing,
    routineId,
    { enabled: enabled ?? !target.enabled },
    storage,
  );
}

export function deleteAutonomousRoutine(
  existing: readonly AutonomousRoutine[],
  routineId: string,
  storage?: WaStorageLike,
): AutonomousRoutine[] {
  const next = existing.filter((r) => r.id !== routineId);
  saveAutonomousRoutines(next, storage);
  return next;
}

export function matchRoutinesByTrigger(
  routines: readonly AutonomousRoutine[],
  context: { time24?: string; contextTag?: string },
): AutonomousRoutine[] {
  const targetTime = context.time24?.trim();
  const targetTag = context.contextTag?.trim().toLowerCase();

  return routines.filter((routine) => {
    if (!routine.enabled) return false;
    if (routine.trigger.type === 'time_of_day' && targetTime) {
      return routine.trigger.time24.trim() === targetTime;
    }
    if (routine.trigger.type === 'context_tag' && targetTag) {
      return routine.trigger.tag.trim().toLowerCase() === targetTag;
    }
    return false;
  });
}

/* -------------------------------------------------------------------------- */
/* Persistent Execution History Ring Buffer                                   */
/* -------------------------------------------------------------------------- */

export function loadExecutionHistory(storage?: WaStorageLike): AutonomousHistoryEntry[] {
  const store = getStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(AUTONOMOUS_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AutonomousHistoryEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendExecutionHistory(
  entry: AutonomousHistoryEntry,
  storage?: WaStorageLike,
  excludedChats?: ExcludedChatsConfig,
): AutonomousHistoryEntry[] {
  const store = getStorage(storage);
  const existing = loadExecutionHistory(storage);
  const sanitizedEntry: AutonomousHistoryEntry = {
    ...entry,
    routineTitle: redactSensitiveHistoryText(entry.routineTitle, excludedChats),
    note: entry.note ? redactSensitiveHistoryText(entry.note, excludedChats) : undefined,
    steps: entry.steps.map((s) => ({
      ...s,
      label: redactSensitiveHistoryText(s.label, excludedChats),
      message: redactSensitiveHistoryText(s.message, excludedChats),
    })),
  };

  const next = [sanitizedEntry, ...existing].slice(0, HISTORY_RING_BUFFER_MAX);
  if (store) {
    try {
      store.setItem(AUTONOMOUS_HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export function clearExecutionHistory(storage?: WaStorageLike): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.removeItem(AUTONOMOUS_HISTORY_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function filterExecutionHistory(
  entries: readonly AutonomousHistoryEntry[],
  filters: {
    status?: AutonomousRunStatus | 'ALL';
    app?: string;
    searchText?: string;
  } = {},
): AutonomousHistoryEntry[] {
  const statusFilter = filters.status ?? 'ALL';
  const appFilter = filters.app?.trim().toLowerCase() || '';
  const search = filters.searchText?.trim().toLowerCase() || '';

  return entries.filter((entry) => {
    if (statusFilter !== 'ALL' && entry.finalStatus !== statusFilter) {
      return false;
    }
    if (
      appFilter &&
      !entry.steps.some((s) => s.app.toLowerCase().includes(appFilter))
    ) {
      return false;
    }
    if (search) {
      const hay = [
        entry.routineTitle,
        entry.finalStatus,
        entry.note || '',
        ...entry.steps.map((s) => `${s.app} ${s.label} ${s.message}`),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(search)) {
        return false;
      }
    }
    return true;
  });
}
