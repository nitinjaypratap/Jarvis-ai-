/**
 * Phase 09 — Multi-App Intelligence Workflow Planner, Preset Store & Sequential Orchestrator
 * -----------------------------------------------------------------------------------------
 * Chains steps across YouTube (Phase 02), WhatsApp (Phase 04), Camera/AR HUD (Phase 07),
 * and Android Settings (Phase 08) by reusing existing resolvers cleanly.
 *
 * Safety & Honesty Rules:
 * - Never duplicates native bridge calls; delegates to executeYouTubeCommand,
 *   executeSettingsCommand, resolveWhatsAppRecipient, and createWhatsAppPendingQueue.
 * - Pauses cleanly on NEEDS_DISAMBIGUATION, NEEDS_CONFIRMATION, or 3s PENDING_QUEUE (Undo).
 * - Non-fatal fallbacks (e.g. search_fallback, panel_opened, web_fallback) record their
 *   honest status and continue remaining safe steps.
 */

import type { JarvisContact } from '../types/jarvis';
import {
  executeSettingsCommand,
  parseSettingsIntent,
  type SettingsParsedIntent,
  type SettingsResolverDeps,
} from './settingsAutomation';
import {
  createWhatsAppPendingQueue,
  dispatchWhatsAppDraft,
  parseWhatsAppAutomationCommand,
  resolveWhatsAppRecipient,
  type PendingWhatsAppItem,
  type WaAutomationCommandIntent,
  type WaDispatchDeps,
  type WaRecipientCandidate,
  type WaRecipientResolution,
  type WaStorageLike,
} from './whatsappAutomation';
import type { ExcludedChatsConfig } from './jarvisV2Engine';
import type { WaThreadRecord } from './whatsappMode';
import { searchWhatsAppConversations } from './whatsappDiscovery';
import {
  cleanYouTubeSearchQuery,
  executeYouTubeCommand,
  parseYouTubeVoiceIntent,
  type YouTubeCommandAction,
  type YouTubeParsedIntent,
  type YouTubeResolverDeps,
} from './youtubeAutomation';

export const MULTI_APP_PRESETS_STORAGE_KEY = 'jarvis_multi_app_presets_v1';

export type MultiAppDomain = 'youtube' | 'whatsapp' | 'camera' | 'settings';

export type MultiAppStatusLabel =
  | 'Applied'
  | 'Panel Opened'
  | 'Playing'
  | 'Fallback to Search'
  | 'Queued'
  | 'Needs Disambiguation'
  | 'Needs Confirmation'
  | 'Permission Required'
  | 'Opened'
  | 'Controlled'
  | 'Web Fallback'
  | 'Failed';

export interface MultiAppPresetStepSpec {
  readonly domain: MultiAppDomain;
  readonly commandText: string;
  readonly label: string;
}

export interface MultiAppWorkflowPreset {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly triggerPhrases: string[];
  readonly isBuiltIn: boolean;
  readonly stepsSpec: MultiAppPresetStepSpec[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type MultiAppStep =
  | {
      readonly id: string;
      readonly domain: 'youtube';
      readonly action: YouTubeCommandAction;
      readonly rawClause: string;
      readonly label: string;
      readonly intent: YouTubeParsedIntent;
    }
  | {
      readonly id: string;
      readonly domain: 'settings';
      readonly action: `settings.${string}`;
      readonly rawClause: string;
      readonly label: string;
      readonly intent: SettingsParsedIntent;
    }
  | {
      readonly id: string;
      readonly domain: 'camera';
      readonly action: 'camera.open_ar_hud' | 'camera.open_standard';
      readonly mode: 'ar' | 'standard';
      readonly openPreviewAfter?: boolean;
      readonly rawClause: string;
      readonly label: string;
    }
  | {
      readonly id: string;
      readonly domain: 'whatsapp';
      readonly action:
        | 'whatsapp.send_message'
        | 'whatsapp.open_chat'
        | 'whatsapp.search_chat'
        | 'whatsapp.send_last_photo'
        | 'whatsapp.unread_summary'
        | 'whatsapp.prepare_send_preview';
      readonly rawClause: string;
      readonly label: string;
      readonly intent: WaAutomationCommandIntent;
      readonly contactQuery?: string;
      readonly messageBody?: string;
      readonly searchFilter?: 'all' | 'group' | 'direct';
      readonly resolution?: WaRecipientResolution;
    };

export interface MultiAppWorkflowPlan {
  readonly rawCommand: string;
  readonly title: string;
  readonly presetId?: string;
  readonly steps: MultiAppStep[];
}

export interface MultiAppStepSummary {
  readonly stepIndex: number;
  readonly stepId: string;
  readonly domain: MultiAppDomain;
  readonly action: string;
  readonly label: string;
  readonly ok: boolean;
  readonly statusLabel: MultiAppStatusLabel;
  readonly message: string;
  readonly embedUrl?: string;
  readonly url?: string;
  readonly valuePercent?: number;
  readonly pendingQueueItem?: PendingWhatsAppItem;
  readonly disambiguationCandidates?: WaRecipientCandidate[];
}

export type MultiAppGate =
  | {
      readonly type: 'NEEDS_DISAMBIGUATION';
      readonly stepIndex: number;
      readonly step: MultiAppStep;
      readonly query: string;
      readonly messageBody?: string;
      readonly candidates: WaRecipientCandidate[];
    }
  | {
      readonly type: 'NEEDS_CONFIRMATION';
      readonly stepIndex: number;
      readonly step: MultiAppStep;
      readonly contactName: string;
      readonly contactPhone: string;
      readonly messageBody?: string;
    }
  | {
      readonly type: 'PENDING_QUEUE';
      readonly stepIndex: number;
      readonly step: MultiAppStep;
      readonly queueItem: PendingWhatsAppItem;
    };

export interface MultiAppExecutionResult {
  readonly ok: boolean;
  readonly completed: boolean;
  readonly paused: boolean;
  readonly gate?: MultiAppGate;
  readonly remainingStepIndices: number[];
  readonly stepSummaries: MultiAppStepSummary[];
  readonly summaryText: string;
}

export interface MultiAppExecutionDeps {
  readonly youtubeDeps?: YouTubeResolverDeps;
  readonly settingsDeps?: SettingsResolverDeps;
  readonly whatsappQueue?: ReturnType<typeof createWhatsAppPendingQueue>;
  readonly whatsappDispatchDeps?: WaDispatchDeps;
  readonly requireSendConfirmation?: boolean;
  readonly contacts?: readonly JarvisContact[];
  readonly threads?: readonly WaThreadRecord[];
  readonly excludedChats?: ExcludedChatsConfig;
  readonly startFromIndex?: number;
  readonly priorSummaries?: readonly MultiAppStepSummary[];
  readonly confirmedStepIndex?: number;
  readonly disambiguationChoice?: {
    readonly stepIndex: number;
    readonly candidate: WaRecipientCandidate;
  };
  readonly onEnqueueWhatsApp?: (input: {
    recipientName: string;
    recipientPhone: string;
    threadId?: string;
    text: string;
  }) => PendingWhatsAppItem;
  readonly onOpenCamera?: (options: {
    mode: 'ar' | 'standard';
    openPreviewAfter?: boolean;
  }) => { ok: boolean; message?: string; statusLabel?: MultiAppStatusLabel } | boolean;
  readonly onOpenWhatsAppThread?: (
    candidate: WaRecipientCandidate,
  ) => { ok: boolean; message?: string } | boolean;
  readonly onUnreadSummary?: () => { ok: boolean; summaryText: string } | null;
}

const DEFAULT_BUILT_IN_CREATED_AT = '2026-01-01T00:00:00.000Z';

export const BUILTIN_MULTI_APP_PRESETS: MultiAppWorkflowPreset[] = [
  {
    id: 'preset-focus-mode',
    title: 'Focus Mode',
    description: 'Turns on Do Not Disturb (or opens policy access), sets low volume (25%), and auto-plays lo-fi focus music on YouTube.',
    triggerPhrases: ['focus mode lagao', 'focus mode on karo', 'focus mode', 'start focus mode'],
    isBuiltIn: true,
    stepsSpec: [
      { domain: 'settings', commandText: 'DND on karo', label: 'Enable Do Not Disturb' },
      { domain: 'settings', commandText: 'volume 25%', label: 'Set Volume to 25%' },
      { domain: 'youtube', commandText: 'YouTube pe lofi focus music chalao', label: 'Play YouTube Lo-Fi Focus' },
    ],
    createdAt: DEFAULT_BUILT_IN_CREATED_AT,
    updatedAt: DEFAULT_BUILT_IN_CREATED_AT,
  },
  {
    id: 'preset-drive-travel-mode',
    title: 'Drive / Travel Mode',
    description: 'Opens Bluetooth Settings panel to connect car/headset audio and sets media volume to 70%.',
    triggerPhrases: [
      'drive mode lagao',
      'travel mode lagao',
      'drive mode',
      'travel mode',
      'start drive mode',
    ],
    isBuiltIn: true,
    stepsSpec: [
      { domain: 'settings', commandText: 'Bluetooth settings kholo', label: 'Open Bluetooth Settings' },
      { domain: 'settings', commandText: 'volume 70%', label: 'Set Volume to 70%' },
    ],
    createdAt: DEFAULT_BUILT_IN_CREATED_AT,
    updatedAt: DEFAULT_BUILT_IN_CREATED_AT,
  },
  {
    id: 'preset-quick-ar-share',
    title: 'Quick AR Share',
    description: 'Launches Iron Man AR HUD Camera and stages the WhatsApp Send Preview workflow.',
    triggerPhrases: [
      'quick ar share',
      'ar share',
      'ar share kholo',
      'ar camera share',
    ],
    isBuiltIn: true,
    stepsSpec: [
      { domain: 'camera', commandText: 'AR camera kholo', label: 'Open AR HUD Camera' },
      { domain: 'whatsapp', commandText: 'WhatsApp send preview ready', label: 'Stage WhatsApp Send Preview' },
    ],
    createdAt: DEFAULT_BUILT_IN_CREATED_AT,
    updatedAt: DEFAULT_BUILT_IN_CREATED_AT,
  },
];

function getDefaultStorage(): WaStorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadMultiAppPresets(
  storage: WaStorageLike | null = getDefaultStorage(),
): MultiAppWorkflowPreset[] {
  if (!storage) return BUILTIN_MULTI_APP_PRESETS.map((p) => ({ ...p, stepsSpec: [...p.stepsSpec], triggerPhrases: [...p.triggerPhrases] }));
  try {
    const raw = storage.getItem(MULTI_APP_PRESETS_STORAGE_KEY);
    if (raw === null) {
      return BUILTIN_MULTI_APP_PRESETS.map((p) => ({ ...p, stepsSpec: [...p.stepsSpec], triggerPhrases: [...p.triggerPhrases] }));
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return BUILTIN_MULTI_APP_PRESETS.map((p) => ({ ...p, stepsSpec: [...p.stepsSpec], triggerPhrases: [...p.triggerPhrases] }));
    }
    return parsed.filter(
      (p): p is MultiAppWorkflowPreset =>
        Boolean(p) &&
        typeof p === 'object' &&
        typeof (p as MultiAppWorkflowPreset).id === 'string' &&
        typeof (p as MultiAppWorkflowPreset).title === 'string' &&
        Array.isArray((p as MultiAppWorkflowPreset).stepsSpec),
    );
  } catch {
    return BUILTIN_MULTI_APP_PRESETS.map((p) => ({ ...p, stepsSpec: [...p.stepsSpec], triggerPhrases: [...p.triggerPhrases] }));
  }
}

export function saveMultiAppPresets(
  presets: readonly MultiAppWorkflowPreset[],
  storage: WaStorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(MULTI_APP_PRESETS_STORAGE_KEY, JSON.stringify(presets.slice(0, 40)));
  } catch {
    // Ignore storage quota errors
  }
}

export function createMultiAppPreset(
  presets: readonly MultiAppWorkflowPreset[],
  input: {
    title: string;
    description?: string;
    triggerPhrases?: string[];
    stepsSpec: MultiAppPresetStepSpec[];
    nowIso?: string;
  },
  storage: WaStorageLike | null = getDefaultStorage(),
): { presets: MultiAppWorkflowPreset[]; created: MultiAppWorkflowPreset } {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const title = input.title.trim() || 'Custom Multi-App Workflow';
  const triggers =
    input.triggerPhrases && input.triggerPhrases.length > 0
      ? input.triggerPhrases.map((t) => t.trim().toLowerCase()).filter(Boolean)
      : [title.toLowerCase()];
  const created: MultiAppWorkflowPreset = {
    id: `mapp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    description: input.description?.trim() || `${input.stepsSpec.length}-step multi-app automation`,
    triggerPhrases: triggers,
    isBuiltIn: false,
    stepsSpec: input.stepsSpec.map((s) => ({ ...s })),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const next = [created, ...presets];
  saveMultiAppPresets(next, storage);
  return { presets: next, created };
}

export function updateMultiAppPreset(
  presets: readonly MultiAppWorkflowPreset[],
  id: string,
  patch: {
    title?: string;
    description?: string;
    triggerPhrases?: string[];
    stepsSpec?: MultiAppPresetStepSpec[];
    nowIso?: string;
  },
  storage: WaStorageLike | null = getDefaultStorage(),
): MultiAppWorkflowPreset[] {
  const nowIso = patch.nowIso ?? new Date().toISOString();
  const next = presets.map((p) => {
    if (p.id !== id) return p;
    return {
      ...p,
      title: patch.title !== undefined ? patch.title.trim() || p.title : p.title,
      description: patch.description !== undefined ? patch.description.trim() : p.description,
      triggerPhrases:
        patch.triggerPhrases !== undefined
          ? patch.triggerPhrases.map((t) => t.trim().toLowerCase()).filter(Boolean)
          : p.triggerPhrases,
      stepsSpec:
        patch.stepsSpec !== undefined
          ? patch.stepsSpec.map((s) => ({ ...s }))
          : p.stepsSpec,
      updatedAt: nowIso,
    };
  });
  saveMultiAppPresets(next, storage);
  return next;
}

export function deleteMultiAppPreset(
  presets: readonly MultiAppWorkflowPreset[],
  id: string,
  storage: WaStorageLike | null = getDefaultStorage(),
): MultiAppWorkflowPreset[] {
  const next = presets.filter((p) => p.id !== id);
  saveMultiAppPresets(next, storage);
  return next;
}

export function resetBuiltInMultiAppPresets(
  storage: WaStorageLike | null = getDefaultStorage(),
): MultiAppWorkflowPreset[] {
  const existing = loadMultiAppPresets(storage);
  const customOnly = existing.filter((p) => !p.isBuiltIn);
  const next = [
    ...BUILTIN_MULTI_APP_PRESETS.map((p) => ({
      ...p,
      stepsSpec: [...p.stepsSpec],
      triggerPhrases: [...p.triggerPhrases],
    })),
    ...customOnly,
  ];
  saveMultiAppPresets(next, storage);
  return next;
}

export function matchMultiAppPreset(
  rawInput: string,
  presets: readonly MultiAppWorkflowPreset[],
): MultiAppWorkflowPreset | null {
  const clean = rawInput
    .trim()
    .replace(/^(?:hey\s+|ok\s+)?(?:jarvis[,:\s]+)?/i, '')
    .replace(/[.,!?]+$/g, '')
    .toLowerCase();
  if (!clean) return null;

  for (const preset of presets) {
    const titleLower = preset.title.trim().toLowerCase();
    if (clean === titleLower) return preset;
    for (const phrase of preset.triggerPhrases) {
      const pLower = phrase.trim().toLowerCase();
      if (!pLower) continue;
      if (
        clean === pLower ||
        clean === `${pLower} on` ||
        clean === `${pLower} lagao` ||
        clean === `${pLower} chalu karo` ||
        clean === `start ${pLower}` ||
        clean === `run ${pLower}` ||
        clean.includes(pLower)
      ) {
        return preset;
      }
    }
  }
  return null;
}

export function splitCompoundClauses(rawInput: string): string[] {
  const cleaned = rawInput
    .trim()
    .replace(/^(?:hey\s+|ok\s+)?(?:jarvis[,:\s]+)?/i, '')
    .trim();
  if (!cleaned) return [];
  return cleaned
    .split(/\s*(?:,\s*|;\s*|\s+(?:and\s+then|uske\s+baad|ke\s+baad|then|phir|fir|aur|and)\s+)\s*/i)
    .map((c) => c.trim())
    .filter(Boolean);
}

function makeWorkflowStepId(index: number): string {
  return `ma_step_${index + 1}_${Math.random().toString(36).slice(2, 6)}`;
}

function parseSingleClause(
  clause: string,
  contacts: readonly JarvisContact[],
  threads: readonly WaThreadRecord[],
  options: { allowImplicitMediaPlay: boolean; stepIndex: number },
): MultiAppStep | null {
  const trimmed = clause.trim();
  if (!trimmed) return null;
  const id = makeWorkflowStepId(options.stepIndex);

  // 1. WhatsApp explicit Send Preview (Quick AR Share step 2 or photo bhejo without contact)
  if (
    /\b(whatsapp\s+send\s+preview|send\s+preview|ready\s+for\s+whatsapp|stage\s+whatsapp)\b/i.test(
      trimmed,
    )
  ) {
    return {
      id,
      domain: 'whatsapp',
      action: 'whatsapp.prepare_send_preview',
      rawClause: trimmed,
      label: 'Stage WhatsApp Send Preview',
      intent: { kind: 'UNKNOWN', raw: trimmed },
    };
  }

  // 2. Camera / AR HUD
  if (/\b(ar\s+camera|ar\s+hud|hud\s+camera|iron\s*man\s+camera)\b/i.test(trimmed)) {
    return {
      id,
      domain: 'camera',
      action: 'camera.open_ar_hud',
      mode: 'ar',
      openPreviewAfter: /whatsapp|preview|share|bhejo/i.test(trimmed),
      rawClause: trimmed,
      label: 'Open AR HUD Camera',
    };
  }
  if (/\b(camera\s+kholo|open\s+camera|launch\s+camera|photo\s+lo)\b/i.test(trimmed)) {
    return {
      id,
      domain: 'camera',
      action: 'camera.open_standard',
      mode: 'standard',
      openPreviewAfter: /whatsapp|preview|share|bhejo/i.test(trimmed),
      rawClause: trimmed,
      label: 'Open Camera',
    };
  }

  // 3. Settings (Wi-Fi, Bluetooth, Brightness, Volume, DND, Battery, Hotspot, Airplane, Settings)
  const settingsIntent = parseSettingsIntent(trimmed);
  if (settingsIntent) {
    return {
      id,
      domain: 'settings',
      action: `settings.${settingsIntent.target}`,
      rawClause: trimmed,
      label: settingsIntent.requestedLabel,
      intent: settingsIntent,
    };
  }

  // 4. YouTube explicit OR implicit media play inside compound commands ("phir Arijit Singh chalao")
  const ytIntent = parseYouTubeVoiceIntent(trimmed);
  if (ytIntent) {
    return {
      id,
      domain: 'youtube',
      action: ytIntent.action,
      rawClause: trimmed,
      label: ytIntent.query ? `YouTube: ${ytIntent.query}` : ytIntent.action,
      intent: ytIntent,
    };
  }

  if (
    options.allowImplicitMediaPlay &&
    !/\b(whatsapp|msg|message|bhejo|camera|wifi|bluetooth|dnd|battery|hotspot|airplane|settings|mode)\b/i.test(
      trimmed,
    ) &&
    /\b(chalao|bajao|sunao|lagao|play)\b/i.test(trimmed)
  ) {
    const q = cleanYouTubeSearchQuery(trimmed);
    if (q) {
      return {
        id,
        domain: 'youtube',
        action: 'youtube.autoplay',
        rawClause: trimmed,
        label: `YouTube Auto-Play: ${q}`,
        intent: { action: 'youtube.autoplay', query: q },
      };
    }
  }

  // 5. WhatsApp automation commands
  const waIntent = parseWhatsAppAutomationCommand(trimmed, contacts, threads);
  if (waIntent.kind !== 'UNKNOWN') {
    if (waIntent.kind === 'SEND_MESSAGE') {
      return {
        id,
        domain: 'whatsapp',
        action: 'whatsapp.send_message',
        rawClause: trimmed,
        label: `WhatsApp → ${waIntent.contactQuery}`,
        intent: waIntent,
        contactQuery: waIntent.contactQuery,
        messageBody: waIntent.messageBody,
        resolution: waIntent.resolution,
      };
    }
    if (waIntent.kind === 'OPEN_CHAT') {
      return {
        id,
        domain: 'whatsapp',
        action: 'whatsapp.open_chat',
        rawClause: trimmed,
        label: `Open Chat: ${waIntent.contactQuery}`,
        intent: waIntent,
        contactQuery: waIntent.contactQuery,
        resolution: waIntent.resolution,
      };
    }
    if (waIntent.kind === 'SEARCH_CHAT') {
      return {
        id,
        domain: 'whatsapp',
        action: 'whatsapp.search_chat',
        rawClause: trimmed,
        label: `Search ${waIntent.filter === 'group' ? 'Group' : 'Chat'}: ${waIntent.contactQuery}`,
        intent: waIntent,
        contactQuery: waIntent.contactQuery,
        searchFilter: waIntent.filter,
      };
    }
    if (waIntent.kind === 'SEND_LAST_PHOTO') {
      return {
        id,
        domain: 'whatsapp',
        action: 'whatsapp.send_last_photo',
        rawClause: trimmed,
        label: waIntent.contactQuery
          ? `Send Last Photo → ${waIntent.contactQuery}`
          : 'Send Last Photo on WhatsApp',
        intent: waIntent,
        contactQuery: waIntent.contactQuery,
        resolution: waIntent.resolution,
      };
    }
    if (waIntent.kind === 'UNREAD_SUMMARY') {
      return {
        id,
        domain: 'whatsapp',
        action: 'whatsapp.unread_summary',
        rawClause: trimmed,
        label: 'WhatsApp Unread Summary',
        intent: waIntent,
      };
    }
  }

  // Compound camera + photo bhejo shorthand ("AR camera kholo aur photo bhejo")
  if (options.allowImplicitMediaPlay && /\b(photo|pic|image)\s+(bhejo|send|share)\b/i.test(trimmed)) {
    return {
      id,
      domain: 'whatsapp',
      action: 'whatsapp.prepare_send_preview',
      rawClause: trimmed,
      label: 'Stage Photo Send Preview',
      intent: { kind: 'UNKNOWN', raw: trimmed },
    };
  }

  return null;
}

/**
 * Parses compound Hindi/Hinglish/English voice/text commands OR saved multi-app presets.
 * Returns null for single-app commands so they continue using their existing Phase 02/04/07/08 fast paths.
 */
export function parseMultiAppWorkflow(
  rawInput: string,
  contacts: readonly JarvisContact[] = [],
  threads: readonly WaThreadRecord[] = [],
  presets: readonly MultiAppWorkflowPreset[] = BUILTIN_MULTI_APP_PRESETS,
): MultiAppWorkflowPlan | null {
  const raw = rawInput.trim();
  if (!raw) return null;

  // 1. Preset match (built-in or custom saved multi-app preset)
  const matchedPreset = matchMultiAppPreset(raw, presets);
  if (matchedPreset && matchedPreset.stepsSpec.length > 0) {
    const steps: MultiAppStep[] = [];
    for (let i = 0; i < matchedPreset.stepsSpec.length; i += 1) {
      const spec = matchedPreset.stepsSpec[i];
      const parsed = parseSingleClause(spec.commandText, contacts, threads, {
        allowImplicitMediaPlay: true,
        stepIndex: i,
      });
      if (parsed) {
        steps.push({ ...parsed, label: spec.label || parsed.label });
      }
    }
    if (steps.length > 0) {
      return {
        rawCommand: raw,
        title: matchedPreset.title,
        presetId: matchedPreset.id,
        steps,
      };
    }
  }

  // 2. Compound clause splitting
  const clauses = splitCompoundClauses(raw);
  if (clauses.length < 2) return null;

  const steps: MultiAppStep[] = [];
  for (let i = 0; i < clauses.length; i += 1) {
    const clause = clauses[i];
    const parsed = parseSingleClause(clause, contacts, threads, {
      allowImplicitMediaPlay: true,
      stepIndex: steps.length,
    });

    if (parsed) {
      // If AR Camera is paired with a WhatsApp preview step later, hint preview handoff
      steps.push(parsed);
      continue;
    }

    // Preserve natural language conjunctions inside a preceding WhatsApp message body
    const prev = steps[steps.length - 1];
    if (prev && prev.domain === 'whatsapp' && prev.action === 'whatsapp.send_message') {
      const mergedBody = `${prev.messageBody || ''} ${clause}`.trim();
      const mergedClause = `${prev.rawClause} and ${clause}`;
      steps[steps.length - 1] = {
        ...prev,
        rawClause: mergedClause,
        messageBody: mergedBody,
        intent:
          prev.intent.kind === 'SEND_MESSAGE'
            ? { ...prev.intent, messageBody: mergedBody, raw: mergedClause }
            : prev.intent,
      };
    }
  }

  if (steps.length < 2) return null;

  // Wire AR Camera -> Preview handoff flag when Quick AR Share steps appear together
  const hasPreviewAfter = steps.some(
    (s) => s.domain === 'whatsapp' && s.action === 'whatsapp.prepare_send_preview',
  );
  const normalizedSteps = steps.map((s) =>
    s.domain === 'camera' && hasPreviewAfter ? { ...s, openPreviewAfter: true } : s,
  );

  return {
    rawCommand: raw,
    title: normalizedSteps.map((s) => s.label).join(' → '),
    steps: normalizedSteps,
  };
}

export function formatMultiAppSummaryText(
  plan: MultiAppWorkflowPlan,
  summaries: readonly MultiAppStepSummary[],
  pausedGate?: MultiAppGate,
): string {
  const header = pausedGate
    ? `Workflow "${plan.title}" paused at Step ${pausedGate.stepIndex + 1}:`
    : `Workflow "${plan.title}" execution summary:`;
  const lines = summaries.map(
    (s) => `${s.stepIndex + 1}. [${s.domain.toUpperCase()} · ${s.action}] ${s.statusLabel} — ${s.message}`,
  );
  return [header, ...lines].join('\n');
}

function getCameraOpenReport(
  step: Extract<MultiAppStep, { domain: 'camera' }>,
  deps: MultiAppExecutionDeps,
): { ok: boolean; statusLabel: MultiAppStatusLabel; message: string } {
  if (!deps.onOpenCamera) {
    return {
      ok: false,
      statusLabel: 'Failed',
      message: 'Camera HUD controller is unavailable in this runtime.',
    };
  }
  const res = deps.onOpenCamera({
    mode: step.mode,
    openPreviewAfter: step.openPreviewAfter,
  });
  if (typeof res === 'boolean') {
    return res
      ? {
          ok: true,
          statusLabel: 'Opened',
          message:
            step.mode === 'ar'
              ? 'Opened Dual-Mode Camera in AR HUD mode.'
              : 'Opened Dual-Mode Camera in Standard mode.',
        }
      : {
          ok: false,
          statusLabel: 'Failed',
          message: 'Unable to open camera modal.',
        };
  }
  return {
    ok: res.ok,
    statusLabel: res.statusLabel ?? (res.ok ? 'Opened' : 'Failed'),
    message:
      res.message ||
      (res.ok
        ? step.mode === 'ar'
          ? 'Opened Dual-Mode Camera in AR HUD mode.'
          : 'Opened Dual-Mode Camera.'
        : 'Unable to open camera modal.'),
  };
}

/**
 * Executes a MultiAppWorkflowPlan sequentially using existing Phase 02/04/07/08 executors.
 * Pauses cleanly on NEEDS_DISAMBIGUATION, NEEDS_CONFIRMATION, or 3-second PENDING_QUEUE.
 */
export function executeMultiAppWorkflow(
  plan: MultiAppWorkflowPlan,
  deps: MultiAppExecutionDeps = {},
): MultiAppExecutionResult {
  const startIdx = Math.max(0, deps.startFromIndex ?? 0);
  const summaries: MultiAppStepSummary[] = [...(deps.priorSummaries ?? [])];

  const remainingFrom = (idxExclusive: number): number[] => {
    const out: number[] = [];
    for (let k = idxExclusive + 1; k < plan.steps.length; k += 1) out.push(k);
    return out;
  };

  for (let i = startIdx; i < plan.steps.length; i += 1) {
    const step = plan.steps[i];

    if (step.domain === 'settings') {
      const report = executeSettingsCommand(step.intent, deps.settingsDeps);
      summaries.push({
        stepIndex: i,
        stepId: step.id,
        domain: 'settings',
        action: step.action,
        label: step.label,
        ok: report.ok,
        statusLabel: report.statusLabel,
        message: report.message,
        valuePercent: report.valuePercent,
      });
      // Non-fatal fallbacks (panel_opened, web_fallback, permission_required) continue safe steps
      continue;
    }

    if (step.domain === 'youtube') {
      const report = executeYouTubeCommand(step.intent, deps.youtubeDeps);
      summaries.push({
        stepIndex: i,
        stepId: step.id,
        domain: 'youtube',
        action: step.action,
        label: step.label,
        ok: report.ok,
        statusLabel: report.statusLabel,
        message: report.message,
        embedUrl: report.embedUrl,
        url: report.url,
        valuePercent: report.volumePercent,
      });
      continue;
    }

    if (step.domain === 'camera') {
      const camRes = getCameraOpenReport(step, deps);
      summaries.push({
        stepIndex: i,
        stepId: step.id,
        domain: 'camera',
        action: step.action,
        label: step.label,
        ok: camRes.ok,
        statusLabel: camRes.statusLabel,
        message: camRes.message,
      });
      continue;
    }

    // WhatsApp steps enforce disambiguation, confirmation, and 3-second Undo queue gates
    if (step.action === 'whatsapp.prepare_send_preview') {
      const hasCamEarlier = summaries.some(
        (s) => s.domain === 'camera' && s.ok,
      );
      summaries.push({
        stepIndex: i,
        stepId: step.id,
        domain: 'whatsapp',
        action: step.action,
        label: step.label,
        ok: true,
        statusLabel: hasCamEarlier ? 'Queued' : 'Opened',
        message: hasCamEarlier
          ? 'Camera AR HUD capture will advance directly into WhatsApp Send Preview.'
          : 'WhatsApp Send Preview ready once media is captured or selected.',
      });
      continue;
    }

    if (step.action === 'whatsapp.unread_summary') {
      const summaryRes = deps.onUnreadSummary?.();
      summaries.push({
        stepIndex: i,
        stepId: step.id,
        domain: 'whatsapp',
        action: step.action,
        label: step.label,
        ok: summaryRes ? summaryRes.ok : false,
        statusLabel: summaryRes?.ok ? 'Applied' : 'Failed',
        message:
          summaryRes?.summaryText ||
          'WhatsApp unread intelligence unavailable outside WhatsApp workspace.',
      });
      continue;
    }

    if (step.action === 'whatsapp.search_chat') {
      const searchRes = searchWhatsAppConversations(step.contactQuery || '', deps.threads ?? [], {
        filter: step.searchFilter ?? 'all',
        excludedChats: deps.excludedChats,
      });
      summaries.push({
        stepIndex: i,
        stepId: step.id,
        domain: 'whatsapp',
        action: step.action,
        label: step.label,
        ok: searchRes.status === 'ok',
        statusLabel: searchRes.status === 'ok' ? 'Applied' : 'Failed',
        message: searchRes.message,
      });
      continue;
    }

    // Resolve recipient dynamically (with optional disambiguation override when resuming)
    let resolvedCandidate: WaRecipientCandidate | null = null;
    let currentResolution: WaRecipientResolution =
      step.resolution ??
      resolveWhatsAppRecipient(step.contactQuery || '', deps.contacts ?? [], deps.threads ?? []);

    if (deps.disambiguationChoice && deps.disambiguationChoice.stepIndex === i) {
      resolvedCandidate = deps.disambiguationChoice.candidate;
      currentResolution = {
        status: 'RESOLVED',
        query: step.contactQuery || resolvedCandidate.name,
        candidate: resolvedCandidate,
      };
    } else if (
      (deps.contacts && deps.contacts.length > 0) ||
      (deps.threads && deps.threads.length > 0)
    ) {
      currentResolution = resolveWhatsAppRecipient(
        step.contactQuery || '',
        deps.contacts ?? [],
        deps.threads ?? [],
      );
    }

    if (currentResolution.status === 'NEEDS_DISAMBIGUATION') {
      const names = currentResolution.candidates.map((c) => c.name).join(', ');
      const message = `Multiple contacts matched "${currentResolution.query}" (${names}). Select the exact recipient before continuing.`;
      summaries.push({
        stepIndex: i,
        stepId: step.id,
        domain: 'whatsapp',
        action: step.action,
        label: step.label,
        ok: false,
        statusLabel: 'Needs Disambiguation',
        message,
        disambiguationCandidates: currentResolution.candidates,
      });
      const gate: MultiAppGate = {
        type: 'NEEDS_DISAMBIGUATION',
        stepIndex: i,
        step,
        query: currentResolution.query,
        messageBody: step.messageBody,
        candidates: currentResolution.candidates,
      };
      return {
        ok: false,
        completed: false,
        paused: true,
        gate,
        remainingStepIndices: remainingFrom(i),
        stepSummaries: summaries,
        summaryText: formatMultiAppSummaryText(plan, summaries, gate),
      };
    }

    if (currentResolution.status === 'NOT_FOUND') {
      const message = `No contact matched "${step.contactQuery || 'recipient'}". Workflow paused to avoid sending to the wrong person.`;
      summaries.push({
        stepIndex: i,
        stepId: step.id,
        domain: 'whatsapp',
        action: step.action,
        label: step.label,
        ok: false,
        statusLabel: 'Failed',
        message,
      });
      return {
        ok: false,
        completed: false,
        paused: true,
        remainingStepIndices: remainingFrom(i),
        stepSummaries: summaries,
        summaryText: formatMultiAppSummaryText(plan, summaries),
      };
    }

    resolvedCandidate = currentResolution.candidate;

    if (step.action === 'whatsapp.open_chat') {
      const openThreadRes = deps.onOpenWhatsAppThread?.(resolvedCandidate);
      if (openThreadRes !== undefined) {
        const ok = typeof openThreadRes === 'boolean' ? openThreadRes : openThreadRes.ok;
        const msg =
          typeof openThreadRes === 'object' && openThreadRes.message
            ? openThreadRes.message
            : ok
              ? `Opened WhatsApp chat with ${resolvedCandidate.name}.`
              : `Could not open chat with ${resolvedCandidate.name}.`;
        summaries.push({
          stepIndex: i,
          stepId: step.id,
          domain: 'whatsapp',
          action: step.action,
          label: step.label,
          ok,
          statusLabel: ok ? 'Opened' : 'Failed',
          message: msg,
        });
      } else {
        const draftRes = dispatchWhatsAppDraft(
          {
            recipientName: resolvedCandidate.name,
            recipientPhone: resolvedCandidate.phone,
            openOnly: true,
          },
          deps.whatsappDispatchDeps,
        );
        summaries.push({
          stepIndex: i,
          stepId: step.id,
          domain: 'whatsapp',
          action: step.action,
          label: step.label,
          ok: draftRes.ok,
          statusLabel: draftRes.ok ? 'Opened' : 'Failed',
          message: draftRes.message,
          url: draftRes.url,
        });
      }
      continue;
    }

    // SEND_MESSAGE / SEND_LAST_PHOTO gate checks
    if (deps.requireSendConfirmation && deps.confirmedStepIndex !== i) {
      const msg = `Ready to queue WhatsApp message to ${resolvedCandidate.name}: "${step.messageBody || 'Last photo'}". Confirm to start 3-second send queue.`;
      summaries.push({
        stepIndex: i,
        stepId: step.id,
        domain: 'whatsapp',
        action: step.action,
        label: step.label,
        ok: true,
        statusLabel: 'Needs Confirmation',
        message: msg,
      });
      const gate: MultiAppGate = {
        type: 'NEEDS_CONFIRMATION',
        stepIndex: i,
        step,
        contactName: resolvedCandidate.name,
        contactPhone: resolvedCandidate.phone,
        messageBody: step.messageBody,
      };
      return {
        ok: true,
        completed: false,
        paused: true,
        gate,
        remainingStepIndices: remainingFrom(i),
        stepSummaries: summaries,
        summaryText: formatMultiAppSummaryText(plan, summaries, gate),
      };
    }

    const messageText = step.messageBody?.trim() || 'Shared via JARVIS';
    const queueItem = deps.onEnqueueWhatsApp
      ? deps.onEnqueueWhatsApp({
          recipientName: resolvedCandidate.name,
          recipientPhone: resolvedCandidate.phone,
          threadId: resolvedCandidate.threadId,
          text: messageText,
        })
      : deps.whatsappQueue
        ? deps.whatsappQueue.enqueue({
            recipientName: resolvedCandidate.name,
            recipientPhone: resolvedCandidate.phone,
            threadId: resolvedCandidate.threadId,
            text: messageText,
          })
        : null;

    if (queueItem) {
      const msg = `Queued WhatsApp draft for ${resolvedCandidate.name} ("${messageText}") — 3s Undo window active.`;
      summaries.push({
        stepIndex: i,
        stepId: step.id,
        domain: 'whatsapp',
        action: step.action,
        label: step.label,
        ok: true,
        statusLabel: 'Queued',
        message: msg,
        pendingQueueItem: queueItem,
      });
      const gate: MultiAppGate = {
        type: 'PENDING_QUEUE',
        stepIndex: i,
        step,
        queueItem,
      };
      return {
        ok: true,
        completed: false,
        paused: true,
        gate,
        remainingStepIndices: remainingFrom(i),
        stepSummaries: summaries,
        summaryText: formatMultiAppSummaryText(plan, summaries, gate),
      };
    }

    // Direct draft fallback when no queue handler was injected
    const draftRes = dispatchWhatsAppDraft(
      {
        recipientName: resolvedCandidate.name,
        recipientPhone: resolvedCandidate.phone,
        text: messageText,
      },
      deps.whatsappDispatchDeps,
    );
    summaries.push({
      stepIndex: i,
      stepId: step.id,
      domain: 'whatsapp',
      action: step.action,
      label: step.label,
      ok: draftRes.ok,
      statusLabel: draftRes.ok
        ? draftRes.status === 'web_fallback'
          ? 'Web Fallback'
          : 'Queued'
        : 'Failed',
      message: draftRes.message,
      url: draftRes.url,
    });
  }

  return {
    ok: summaries.every((s) => s.ok),
    completed: true,
    paused: false,
    remainingStepIndices: [],
    stepSummaries: summaries,
    summaryText: formatMultiAppSummaryText(plan, summaries),
  };
}
