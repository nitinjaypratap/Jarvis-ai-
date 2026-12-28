import {
  executeNativeAppAction,
  hasNativeAppActionExecutor,
} from '../../lib/nativeBridge';
import type { SkillAction, SkillStep } from '../skills/skillSchema';
import { defaultScreenControlAdapter } from './screenControlAdapter';
import type {
  ExecutedStepResult,
  ExecutionMode,
  ScreenControlAdapter,
} from './types';

export type NativeActionStatus =
  | 'OK'
  | 'APP_NOT_INSTALLED'
  | 'UNSUPPORTED_ACTION'
  | 'SECURITY_ERROR'
  | 'EXECUTION_ERROR';

export interface NativeActionResult {
  readonly ok: boolean;
  readonly status: NativeActionStatus;
  readonly message: string;
  readonly fallbackNeeded: boolean;
}

export interface NativeActionBridgeLike {
  isAvailable(): boolean;
  execute(payloadJson: string): string | null;
}

export const defaultNativeActionBridge: NativeActionBridgeLike = {
  isAvailable: () => hasNativeAppActionExecutor(),
  execute: (payloadJson) => executeNativeAppAction(payloadJson),
};

export interface ExtractedActionParams {
  readonly query?: string;
  readonly recipient?: string;
  readonly message?: string;
  readonly settingsTarget?:
    | 'wifi'
    | 'bluetooth'
    | 'display'
    | 'brightness'
    | 'sound'
    | 'volume'
    | 'battery'
    | 'settings';
}

export interface NativeActionPayload {
  readonly appId: string;
  readonly action: string;
  readonly safetyLevel: 'SAFE' | 'CONFIRM' | 'BLOCKED';
  readonly params: Record<string, string>;
}

export interface ExecutionRequest {
  readonly appId: string;
  readonly action: SkillAction;
  readonly inputText: string;
  readonly mode: ExecutionMode;
  readonly confirmedByUser: boolean;
}

export interface ExecutionSummary {
  readonly ok: boolean;
  readonly mode: ExecutionMode;
  readonly usedFallbackMode: boolean;
  readonly fallbackNeeded: boolean;
  readonly summaryText: string;
  readonly steps: readonly ExecutedStepResult[];
  readonly params: ExtractedActionParams;
}

const SETTINGS_ALLOWLIST = new Set([
  'wifi',
  'bluetooth',
  'display',
  'brightness',
  'sound',
  'volume',
  'battery',
  'settings',
  'app_settings',
]);

const YOUTUBE_ALLOWLIST = new Set(['open', 'search', 'play_pause', 'mute']);
const WHATSAPP_ALLOWLIST = new Set(['open', 'draft_message']);

const UI_ONLY_STEP_TYPES = new Set(['TAP_TEXT', 'TYPE_TEXT', 'SCROLL', 'WAIT']);

/**
 * Safely encodes a query parameter string for allowlisted YouTube / WhatsApp URIs.
 */
export function buildAllowlistedYouTubeSearchUri(query: string): string {
  const clean = query.trim();
  return clean
    ? `https://www.youtube.com/results?search_query=${encodeURIComponent(clean)}`
    : 'https://www.youtube.com/';
}

export function buildAllowlistedWhatsAppDraftUri(message: string): string {
  const clean = message.trim();
  return clean
    ? `https://api.whatsapp.com/send?text=${encodeURIComponent(clean)}`
    : 'https://api.whatsapp.com/send';
}

/**
 * Deterministic parameter extractor for YouTube search queries,
 * WhatsApp recipient/message drafts, and Settings panel targets.
 */
export function extractActionParams(
  inputText: string,
  appId: string,
  actionId: string,
): ExtractedActionParams {
  const raw = inputText.trim();
  const lower = raw.toLowerCase();

  // Settings targets
  if (appId === 'com.android.settings' || actionId.startsWith('settings_')) {
    if (/\b(wi-?fi|wireless)\b/i.test(lower) || actionId.includes('wifi')) {
      return { settingsTarget: 'wifi' };
    }
    if (/\bbluetooth\b/i.test(lower) || actionId.includes('bluetooth')) {
      return { settingsTarget: 'bluetooth' };
    }
    if (/\bbrightness\b/i.test(lower)) {
      return { settingsTarget: 'brightness' };
    }
    if (/\b(display|dark mode|screen)\b/i.test(lower) || actionId.includes('display')) {
      return { settingsTarget: 'display' };
    }
    if (/\b(sound|volume|audio|ringer)\b/i.test(lower) || actionId.includes('sound')) {
      return { settingsTarget: 'sound' };
    }
    if (/\bbattery\b/i.test(lower) || actionId.includes('battery')) {
      return { settingsTarget: 'battery' };
    }
    return { settingsTarget: 'settings' };
  }

  // YouTube search queries
  if (appId === 'com.google.android.youtube' || actionId.startsWith('youtube_')) {
    const cleaned = raw
      .replace(/^(?:please\s+)?(?:jarvis\s+)?/i, '')
      .replace(
        /^(?:search\s+(?:for\s+)?(?:video|youtube)?|look\s+up\s+(?:video)?|find\s+(?:a\s+)?video|open\s+youtube\s+and\s+(?:search|play)|play(?:\s+video)?)\s*(?:for|about|of)?\s*/i,
        '',
      )
      .replace(/\s+on\s+youtube\s*$/i, '')
      .replace(/[.!?]+$/g, '')
      .trim();

    if (cleaned) {
      return { query: cleaned };
    }
    return {};
  }

  // WhatsApp draft recipient & message
  if (
    appId === 'com.whatsapp' ||
    appId === 'com.whatsapp.w4b' ||
    actionId.startsWith('whatsapp_')
  ) {
    // Pattern 1: "send (whatsapp) (message) to <Recipient> saying <Message>"
    const sayingMatch = raw.match(
      /(?:send(?:\s+(?:a|an))?(?:\s+whatsapp)?(?:\s+message)?\s+to|message(?:\s+to)?|text|reply\s+to)\s+([^:,]+?)\s+(?:saying|that|with\s+text|message)\s+(.+)$/i,
    );
    if (sayingMatch) {
      return {
        recipient: sayingMatch[1].trim(),
        message: sayingMatch[2].trim(),
      };
    }

    // Pattern 2: "send <Message> to <Recipient> (on whatsapp)"
    const sendToMatch = raw.match(
      /^send\s+(?:whatsapp\s+)?(.+?)\s+to\s+([a-z0-9._\s-]{2,32}?)(?:\s+on\s+whatsapp)?$/i,
    );
    if (
      sendToMatch &&
      !/^(?:a\s+)?(?:whatsapp\s+)?message$/i.test(sendToMatch[1].trim())
    ) {
      return {
        message: sendToMatch[1].trim(),
        recipient: sendToMatch[2].trim(),
      };
    }

    // Pattern 3: "whatsapp <Recipient> : <Message>" or "whatsapp <Recipient> <Message>"
    const waColonMatch = raw.match(/^(?:open\s+)?whatsapp\s+([^:]+?)\s*:\s*(.+)$/i);
    if (waColonMatch) {
      return {
        recipient: waColonMatch[1].trim(),
        message: waColonMatch[2].trim(),
      };
    }

    const waInlineMatch = raw.match(/^whatsapp\s+([a-zA-Z][a-zA-Z0-9._-]*)\s+(.+)$/i);
    if (waInlineMatch) {
      return {
        recipient: waInlineMatch[1].trim(),
        message: waInlineMatch[2].trim(),
      };
    }

    // Pattern 4: "send message to <Recipient>" (no body yet)
    const recipientOnlyMatch = raw.match(
      /(?:send(?:\s+(?:a|an))?(?:\s+whatsapp)?(?:\s+message)?\s+to|open\s+chat\s+(?:with|for)?|show\s+chat\s+(?:with|for)?|reply\s+to)\s+(.+)$/i,
    );
    if (recipientOnlyMatch) {
      const cleanRecipient = recipientOnlyMatch[1]
        .replace(/\s+on\s+whatsapp$/i, '')
        .trim();
      if (cleanRecipient) {
        return { recipient: cleanRecipient };
      }
    }
  }

  return {};
}

/**
 * Strictly maps a SkillAction step + extracted params to an allowlisted
 * native AppActionExecutor payload. Returns null for UI-only or un-allowlisted steps.
 */
export function resolveAllowlistedNativePayload(
  appId: string,
  action: SkillAction,
  step: SkillStep,
  params: ExtractedActionParams,
): NativeActionPayload | null {
  if (action.safetyLevel === 'BLOCKED') {
    return null;
  }

  // Settings allowlist
  if (appId === 'com.android.settings') {
    let target = params.settingsTarget || 'settings';
    const upperTarget = step.target.toUpperCase();
    if (upperTarget.includes('WIFI')) target = 'wifi';
    else if (upperTarget.includes('BLUETOOTH')) target = 'bluetooth';
    else if (upperTarget.includes('DISPLAY')) target = 'display';
    else if (upperTarget.includes('SOUND')) target = 'sound';
    else if (upperTarget.includes('BATTERY')) target = 'battery';

    if (!SETTINGS_ALLOWLIST.has(target)) return null;
    return {
      appId: 'com.android.settings',
      action: target,
      safetyLevel: action.safetyLevel,
      params: {},
    };
  }

  // YouTube allowlist
  if (appId === 'com.google.android.youtube') {
    const idLower = action.id.toLowerCase();
    const targetUpper = step.target.toUpperCase();

    let ytAction = '';
    if (targetUpper.includes('PLAY_PAUSE') || idLower.includes('pause')) {
      ytAction = 'play_pause';
    } else if (targetUpper.includes('MUTE') || idLower.includes('mute')) {
      ytAction = 'mute';
    } else if (step.type === 'DEEP_LINK' || idLower.includes('search')) {
      ytAction = 'search';
    } else if (step.type === 'OPEN_INTENT') {
      ytAction = 'open';
    }

    if (!YOUTUBE_ALLOWLIST.has(ytAction)) return null;
    const outParams: Record<string, string> = {};
    if (ytAction === 'search' && params.query) {
      outParams.query = params.query;
    }
    return {
      appId: 'com.google.android.youtube',
      action: ytAction,
      safetyLevel: action.safetyLevel,
      params: outParams,
    };
  }

  // WhatsApp allowlist (STRICTLY open & draft_message only — NO delete, NO auto-send)
  if (appId === 'com.whatsapp' || appId === 'com.whatsapp.w4b') {
    const idLower = action.id.toLowerCase();
    let waAction = '';
    if (idLower.includes('send') || idLower.includes('draft')) {
      waAction = 'draft_message';
    } else if (idLower.includes('open')) {
      waAction = 'open';
    }
    if (!WHATSAPP_ALLOWLIST.has(waAction)) return null;
    const outParams: Record<string, string> = {};
    if (waAction === 'draft_message') {
      if (params.recipient) outParams.recipient = params.recipient;
      if (params.message) outParams.message = params.message;
    }
    return {
      appId: 'com.whatsapp',
      action: waAction,
      safetyLevel: action.safetyLevel,
      params: outParams,
    };
  }

  return null;
}

function parseNativeResult(raw: string | null): NativeActionResult {
  if (!raw) {
    return {
      ok: false,
      status: 'EXECUTION_ERROR',
      message: 'Native executor bridge returned no response.',
      fallbackNeeded: true,
    };
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const ok = Boolean(parsed.ok);
    const statusRaw = typeof parsed.status === 'string' ? parsed.status : 'EXECUTION_ERROR';
    const validStatuses: readonly NativeActionStatus[] = [
      'OK',
      'APP_NOT_INSTALLED',
      'UNSUPPORTED_ACTION',
      'SECURITY_ERROR',
      'EXECUTION_ERROR',
    ];
    const status = (validStatuses as readonly string[]).includes(statusRaw)
      ? (statusRaw as NativeActionStatus)
      : 'EXECUTION_ERROR';
    const message =
      typeof parsed.message === 'string' && parsed.message.trim()
        ? parsed.message.trim()
        : ok
          ? 'Action executed.'
          : 'Action failed.';
    const fallbackNeeded =
      typeof parsed.fallbackNeeded === 'boolean' ? parsed.fallbackNeeded : !ok;
    return { ok, status, message, fallbackNeeded };
  } catch {
    return {
      ok: false,
      status: 'EXECUTION_ERROR',
      message: 'Malformed response from native executor.',
      fallbackNeeded: true,
    };
  }
}

export interface ActionExecutorOptions {
  nativeBridge?: NativeActionBridgeLike;
  screenControl?: ScreenControlAdapter;
}

/**
 * Phase 03 — Allowlisted Execution Layer supporting explicit DRY_RUN and LIVE modes.
 *
 * Safety invariants:
 * - BLOCKED actions NEVER execute (even if confirmedByUser is true).
 * - CONFIRM actions NEVER execute unless confirmedByUser is explicitly true.
 * - DRY_RUN mode NEVER invokes the native Android bridge.
 * - WhatsApp draft_message ALWAYS opens a pre-filled composer (never auto-sends).
 * - UI-only steps or failed native intents return fallbackNeeded=true pointing to Visual Fallback.
 */
export class ActionExecutor {
  private readonly nativeBridge: NativeActionBridgeLike;
  private readonly screenControl: ScreenControlAdapter;

  constructor(options: ActionExecutorOptions = {}) {
    this.nativeBridge = options.nativeBridge ?? defaultNativeActionBridge;
    this.screenControl = options.screenControl ?? defaultScreenControlAdapter;
  }

  public isLiveBridgeAvailable(): boolean {
    return this.nativeBridge.isAvailable();
  }

  public execute(request: ExecutionRequest): ExecutionSummary {
    const params = extractActionParams(
      request.inputText,
      request.appId,
      request.action.id,
    );

    // Hard safety guard 1: BLOCKED actions never run
    if (request.action.safetyLevel === 'BLOCKED') {
      return {
        ok: false,
        mode: request.mode,
        usedFallbackMode: false,
        fallbackNeeded: false,
        summaryText: `Blocked by safety policy: "${request.action.name}" cannot be executed.`,
        steps: [],
        params,
      };
    }

    // Hard safety guard 2: CONFIRM actions require explicit user approval
    if (request.action.safetyLevel === 'CONFIRM' && !request.confirmedByUser) {
      return {
        ok: false,
        mode: request.mode,
        usedFallbackMode: false,
        fallbackNeeded: false,
        summaryText: `Waiting for user confirmation before running "${request.action.name}".`,
        steps: [],
        params,
      };
    }

    const liveRequested = request.mode === 'LIVE';
    const bridgeAvailable = this.nativeBridge.isAvailable();
    const usedFallbackMode = liveRequested && !bridgeAvailable;
    const effectiveMode: ExecutionMode = liveRequested && bridgeAvailable ? 'LIVE' : 'DRY_RUN';

    // DRY_RUN simulation (never touches native bridge)
    if (effectiveMode === 'DRY_RUN') {
      const steps: ExecutedStepResult[] = request.action.steps.map((step, idx) => ({
        stepIndex: idx + 1,
        stepType: step.type,
        target: step.target,
        status: 'SKIPPED_DRY_RUN',
        message: usedFallbackMode
          ? 'Android native bridge unavailable — simulated in DRY_RUN.'
          : 'Simulated step (DRY_RUN mode).',
      }));

      const paramNote = this.formatParamNote(params);
      const summaryText = usedFallbackMode
        ? `[DRY_RUN fallback] Android bridge unavailable in browser — simulated "${request.action.name}"${paramNote}.`
        : `[DRY_RUN] Simulated "${request.action.name}" (${steps.length} step${steps.length === 1 ? '' : 's'})${paramNote}.`;

      return {
        ok: true,
        mode: 'DRY_RUN',
        usedFallbackMode,
        fallbackNeeded: false,
        summaryText,
        steps,
        params,
      };
    }

    // LIVE mode execution via allowlisted native bridge
    const stepResults: ExecutedStepResult[] = [];
    let dispatchedNativeIntent = false;
    let anyFailed = false;
    let fallbackNeeded = false;

    for (let idx = 0; idx < request.action.steps.length; idx += 1) {
      const step = request.action.steps[idx];

      // Allowlisted WhatsApp draft_message shortcut: launch pre-filled composer once on first step
      if (
        (request.appId === 'com.whatsapp' || request.appId === 'com.whatsapp.w4b') &&
        request.action.id.toLowerCase().includes('send')
      ) {
        if (!dispatchedNativeIntent) {
          dispatchedNativeIntent = true;
          const payload = resolveAllowlistedNativePayload(
            request.appId,
            request.action,
            step,
            params,
          );
          if (!payload) {
            anyFailed = true;
            fallbackNeeded = true;
            stepResults.push({
              stepIndex: idx + 1,
              stepType: step.type,
              target: step.target,
              status: 'FAILED',
              nativeStatus: 'UNSUPPORTED_ACTION',
              message: 'WhatsApp action payload rejected by allowlist.',
            });
            break;
          }
          const nativeRes = parseNativeResult(
            this.nativeBridge.execute(JSON.stringify(payload)),
          );
          if (!nativeRes.ok) {
            anyFailed = true;
            if (nativeRes.fallbackNeeded) fallbackNeeded = true;
            stepResults.push({
              stepIndex: idx + 1,
              stepType: step.type,
              target: step.target,
              status: 'FAILED',
              nativeStatus: nativeRes.status,
              message: nativeRes.message,
            });
            break;
          }
          stepResults.push({
            stepIndex: idx + 1,
            stepType: 'DEEP_LINK',
            target: 'com.whatsapp (draft composer)',
            status: 'OK',
            nativeStatus: nativeRes.status,
            message: nativeRes.message,
          });
          // Remaining UI steps intentionally handed off so user taps Send manually
          if (idx + 1 < request.action.steps.length) {
            stepResults.push({
              stepIndex: idx + 2,
              stepType: 'SCREEN_CHECK',
              target: 'Manual Send confirmation',
              status: 'HANDOFF_VISUAL',
              message: 'Composer opened pre-filled. Please select contact & tap Send manually.',
            });
          }
          break;
        }
      }

      if (step.type === 'OPEN_INTENT' || step.type === 'DEEP_LINK') {
        const payload = resolveAllowlistedNativePayload(
          request.appId,
          request.action,
          step,
          params,
        );
        if (!payload) {
          anyFailed = true;
          fallbackNeeded = true;
          stepResults.push({
            stepIndex: idx + 1,
            stepType: step.type,
            target: step.target,
            status: 'FAILED',
            nativeStatus: 'UNSUPPORTED_ACTION',
            message: `Step "${step.target}" is not in the Phase 03 native allowlist.`,
          });
          continue;
        }

        dispatchedNativeIntent = true;
        const nativeRes = parseNativeResult(
          this.nativeBridge.execute(JSON.stringify(payload)),
        );
        if (nativeRes.ok) {
          stepResults.push({
            stepIndex: idx + 1,
            stepType: step.type,
            target: step.target,
            status: 'OK',
            nativeStatus: nativeRes.status,
            message: nativeRes.message,
          });
        } else {
          anyFailed = true;
          if (nativeRes.fallbackNeeded) fallbackNeeded = true;
          stepResults.push({
            stepIndex: idx + 1,
            stepType: step.type,
            target: step.target,
            status: 'FAILED',
            nativeStatus: nativeRes.status,
            message: nativeRes.message,
          });
        }
        continue;
      }

      if (UI_ONLY_STEP_TYPES.has(step.type)) {
        // For WhatsApp open_chat, launch the WhatsApp app once before handing off UI steps
        if (
          !dispatchedNativeIntent &&
          (request.appId === 'com.whatsapp' || request.appId === 'com.whatsapp.w4b') &&
          request.action.id.toLowerCase().includes('open')
        ) {
          dispatchedNativeIntent = true;
          const payload = resolveAllowlistedNativePayload(
            request.appId,
            request.action,
            step,
            params,
          );
          if (payload) {
            const nativeRes = parseNativeResult(
              this.nativeBridge.execute(JSON.stringify(payload)),
            );
            stepResults.push({
              stepIndex: idx + 1,
              stepType: 'OPEN_INTENT',
              target: 'com.whatsapp',
              status: nativeRes.ok ? 'OK' : 'FAILED',
              nativeStatus: nativeRes.status,
              message: nativeRes.message,
            });
            if (!nativeRes.ok) {
              anyFailed = true;
              fallbackNeeded = true;
              break;
            }
          }
        }
        fallbackNeeded = true;
        stepResults.push({
          stepIndex: idx + 1,
          stepType: step.type,
          target: step.target,
          status: 'HANDOFF_VISUAL',
          message: 'UI interaction step handed off to Visual Fallback (ScreenControlAdapter).',
        });
        continue;
      }

      // SCREEN_CHECK after a successful native intent
      stepResults.push({
        stepIndex: idx + 1,
        stepType: step.type,
        target: step.target,
        status: dispatchedNativeIntent ? 'OK' : 'HANDOFF_VISUAL',
        message: dispatchedNativeIntent
          ? 'Verify result on screen.'
          : 'Enable Screen Casting for visual verification.',
      });
    }

    const castStatus = this.screenControl.getStatus();
    const visualTip = fallbackNeeded
      ? castStatus.connected
        ? ' Visual Fallback is ready (Screen Casting connected).'
        : ' Start Screen Casting via the top-bar toggle for Visual Fallback.'
      : '';

    const ok = !anyFailed && dispatchedNativeIntent;
    const summaryText = anyFailed
      ? `[LIVE] "${request.action.name}" hit a native error or missing app.${visualTip}`
      : fallbackNeeded
        ? `[LIVE] Partial execution for "${request.action.name}" — UI step(s) need Visual Fallback.${visualTip}`
        : `[LIVE] Executed "${request.action.name}" successfully via Android native intent.`;

    return {
      ok,
      mode: 'LIVE',
      usedFallbackMode: false,
      fallbackNeeded,
      summaryText,
      steps: stepResults,
      params,
    };
  }

  private formatParamNote(params: ExtractedActionParams): string {
    const parts: string[] = [];
    if (params.settingsTarget) parts.push(`target=${params.settingsTarget}`);
    if (params.query) parts.push(`query="${params.query}"`);
    if (params.recipient) parts.push(`recipient="${params.recipient}"`);
    if (params.message) parts.push(`message="${params.message}"`);
    return parts.length > 0 ? ` [${parts.join(', ')}]` : '';
  }
}

export const defaultActionExecutor = new ActionExecutor();
