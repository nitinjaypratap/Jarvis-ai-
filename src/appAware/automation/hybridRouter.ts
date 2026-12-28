import { getAppById } from './appRegistry';
import { defaultScreenControlAdapter } from './screenControlAdapter';
import type {
  CommandRequest,
  CommandRouteResult,
  CommandRouter,
  PendingConfirmationAction,
  RouteDecision,
  ScreenControlAdapter,
} from './types';
import {
  formatSkillStepPreview,
  toSkillCardRef,
  type SkillAction,
  type SkillCard,
} from '../skills/skillSchema';
import { defaultSkillLibraryStore, type SkillLibraryStore } from '../skills/skillStore';

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'to',
  'in',
  'on',
  'for',
  'of',
  'and',
  'or',
  'me',
  'my',
  'please',
  'can',
  'you',
  'jarvis',
  'now',
  'this',
  'that',
  'is',
]);

interface ScoredActionMatch {
  readonly card: SkillCard;
  readonly action: SkillAction;
  readonly score: number;
  readonly confidence: number;
  readonly matchedTrigger: string;
}

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(raw: string): string[] {
  return normalizeText(raw)
    .split(' ')
    .map((t) => t.trim())
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

function createPendingActionId(): string {
  return `confirm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Computes a deterministic match score between user input and a skill action's triggers.
 * Exact phrase hit > substring phrase hit > token overlap.
 */
function scoreActionMatch(
  normalizedInput: string,
  inputTokens: string[],
  card: SkillCard,
  action: SkillAction,
): ScoredActionMatch | null {
  let bestScore = 0;
  let bestConfidence = 0;
  let bestTrigger = '';

  const inputTokenSet = new Set(inputTokens);

  for (const rawTrigger of action.triggers) {
    const triggerNorm = normalizeText(rawTrigger);
    if (!triggerNorm) continue;

    let score = 0;
    let confidence = 0;

    if (normalizedInput === triggerNorm) {
      score = 100 + triggerNorm.length;
      confidence = 0.99;
    } else if (
      normalizedInput.includes(` ${triggerNorm} `) ||
      normalizedInput.startsWith(`${triggerNorm} `) ||
      normalizedInput.endsWith(` ${triggerNorm}`)
    ) {
      score = 78 + triggerNorm.length * 0.6;
      confidence = Math.min(0.95, 0.8 + triggerNorm.length * 0.008);
    } else if (triggerNorm.length >= 4 && normalizedInput.includes(triggerNorm)) {
      score = 62 + triggerNorm.length * 0.5;
      confidence = Math.min(0.88, 0.7 + triggerNorm.length * 0.006);
    } else {
      const triggerTokens = tokenize(triggerNorm);
      if (triggerTokens.length > 0 && inputTokenSet.size > 0) {
        let overlap = 0;
        for (const tok of triggerTokens) {
          if (inputTokenSet.has(tok)) overlap += 1;
        }
        const ratio = overlap / triggerTokens.length;
        const meetsOverlapThreshold =
          triggerTokens.length === 1
            ? overlap === 1
            : triggerTokens.length === 2
              ? overlap === 2
              : overlap >= 2 && ratio >= 0.65;
        if (meetsOverlapThreshold) {
          score = 35 + ratio * 25 + overlap * 4;
          confidence = Math.min(0.78, 0.44 + ratio * 0.32);
        }
      }
    }

    if (score > bestScore || (score === bestScore && triggerNorm.length > bestTrigger.length)) {
      bestScore = score;
      bestConfidence = confidence;
      bestTrigger = rawTrigger;
    }
  }

  if (bestScore <= 0) return null;

  return {
    card,
    action,
    score: bestScore,
    confidence: Math.round(bestConfidence * 100) / 100,
    matchedTrigger: bestTrigger,
  };
}

function findBestMatchForTier(
  normalizedInput: string,
  inputTokens: string[],
  skills: readonly SkillCard[],
  routeHint: 'FAST_INTENT' | 'SKILL_DOC' | 'VISUAL_FALLBACK',
): ScoredActionMatch | null {
  let best: ScoredActionMatch | null = null;
  for (const card of skills) {
    for (const action of card.actions) {
      if (action.routeHint !== routeHint) continue;
      const match = scoreActionMatch(normalizedInput, inputTokens, card, action);
      if (!match) continue;
      if (
        !best ||
        match.score > best.score ||
        (match.score === best.score && match.matchedTrigger.length > best.matchedTrigger.length)
      ) {
        best = match;
      }
    }
  }
  return best;
}

export interface HybridCommandRouterOptions {
  skillStore?: SkillLibraryStore;
  screenControl?: ScreenControlAdapter;
  logger?: (message: string, context: Record<string, unknown>) => void;
}

/**
 * Phase 02 — 3-Tier Hybrid Command Router with Safety Gate.
 *
 * Priority order:
 * 1. FAST_INTENT  (enabled skill actions marked FAST_INTENT)
 * 2. SKILL_DOC    (enabled skill actions marked SKILL_DOC, then custom VISUAL_FALLBACK actions)
 * 3. VISUAL_FALLBACK (references ScreenControlAdapter live status)
 *
 * Safety Gate:
 * - BLOCKED -> explicit refusal, no executable step preview
 * - CONFIRM -> NEEDS_CONFIRMATION + pendingAction card payload
 * - SAFE    -> dry-run plan preview (Phase 03 will execute live Android actions)
 */
export class HybridCommandRouter implements CommandRouter {
  private readonly skillStore: SkillLibraryStore;
  private readonly screenControl: ScreenControlAdapter;
  private readonly logger: (message: string, context: Record<string, unknown>) => void;

  constructor(options: HybridCommandRouterOptions = {}) {
    this.skillStore = options.skillStore ?? defaultSkillLibraryStore;
    this.screenControl = options.screenControl ?? defaultScreenControlAdapter;
    this.logger =
      options.logger ??
      ((message, context) => {
        if (typeof console !== 'undefined' && typeof console.info === 'function') {
          console.info(message, context);
        }
      });
  }

  public route(request: CommandRequest): CommandRouteResult {
    const loggedAt = Date.now();
    const app = getAppById(request.appId);
    const normalizedInput = normalizeText(request.inputText);
    const inputTokens = tokenize(request.inputText);
    const enabledSkills = this.skillStore.getEnabledSkillsForApp(
      request.appId,
      request.packageName,
    );

    // Tier 1: FAST_INTENT beats SKILL_DOC beats VISUAL_FALLBACK
    const fastMatch = findBestMatchForTier(
      normalizedInput,
      inputTokens,
      enabledSkills,
      'FAST_INTENT',
    );
    const skillMatch = fastMatch
      ? null
      : findBestMatchForTier(normalizedInput, inputTokens, enabledSkills, 'SKILL_DOC');
    const customVisualMatch =
      fastMatch || skillMatch
        ? null
        : findBestMatchForTier(normalizedInput, inputTokens, enabledSkills, 'VISUAL_FALLBACK');

    const winner = fastMatch ?? skillMatch ?? customVisualMatch;

    if (winner) {
      return this.buildMatchedResult(request, app.label, winner, loggedAt);
    }

    // Tier 3: VISUAL_FALLBACK referencing existing ScreenControlAdapter status only
    const status = this.screenControl.getStatus();
    const statusLine = status.privacyPaused
      ? 'Screen Casting is currently paused — resume it to inspect the live screen.'
      : status.connected
        ? `Screen Casting is connected${status.accessibilityConnected ? ' (Accessibility ready)' : ''}. Ready for visual grounding in Phase 03.`
        : 'Tip: Start Screen Casting using the top-bar status pill to enable visual screen fallback.';

    const stepsPreview = [
      status.connected
        ? 'SCREEN_CHECK: Inspect active foreground layout via ScreenControlAdapter'
        : 'OPEN_INTENT: Request Screen Casting session via top-bar toggle',
    ];

    const replyText = [
      `No enabled FAST_INTENT or SKILL_DOC action matched "${request.inputText.trim()}" for ${app.label}.`,
      `Routed to VISUAL_FALLBACK.`,
      statusLine,
      `(Phase 02 dry-run only — no live screen action executed.)`,
    ].join('\n');

    this.logger('[JARVIS Phase02 HybridRouter] Visual fallback', {
      appId: request.appId,
      source: request.source,
      castingConnected: status.connected,
      accessibilityConnected: status.accessibilityConnected,
    });

    return {
      replyText,
      routeDecision: 'VISUAL_FALLBACK',
      loggedAt,
      confidence: 0,
      stepsPreview,
    };
  }

  private buildMatchedResult(
    request: CommandRequest,
    appLabel: string,
    match: ScoredActionMatch,
    loggedAt: number,
  ): CommandRouteResult {
    const { card, action, confidence, matchedTrigger } = match;
    const skillCardRef = toSkillCardRef(card);
    const stepsPreview = action.steps.map(formatSkillStepPreview);

    this.logger('[JARVIS Phase02 HybridRouter] Matched skill action', {
      appId: request.appId,
      skillId: card.id,
      actionId: action.id,
      tier: action.routeHint,
      safetyLevel: action.safetyLevel,
      confidence,
      matchedTrigger,
    });

    // Safety Gate — BLOCKED
    if (action.safetyLevel === 'BLOCKED') {
      const replyText = [
        `Blocked for safety: "${action.name}" in ${appLabel}.`,
        `Reason: ${action.description || 'This action is marked BLOCKED by the Skill Card safety policy.'}`,
        `Matched skill: ${card.displayName} (v${card.version}) · Trigger: "${matchedTrigger}".`,
        `No steps were queued or executed.`,
      ].join('\n');

      return {
        replyText,
        routeDecision: 'BLOCKED',
        skillCardRef,
        matchedSkillId: card.id,
        matchedActionId: action.id,
        confidence,
        loggedAt,
      };
    }

    // Safety Gate — CONFIRM
    if (action.safetyLevel === 'CONFIRM') {
      const riskReason =
        action.description ||
        `Action "${action.name}" can send external data or modify state in ${appLabel}.`;

      const pendingAction: PendingConfirmationAction = {
        id: createPendingActionId(),
        appId: request.appId,
        appLabel,
        packageName: request.packageName,
        skillId: card.id,
        actionId: action.id,
        actionName: action.name,
        riskReason,
        stepsPreview,
        originalInputText: request.inputText.trim(),
        status: 'PENDING',
      };

      const replyText = [
        `Confirmation required before running "${action.name}" in ${appLabel}.`,
        `Matched skill: ${card.displayName} (v${card.version}) · Trigger: "${matchedTrigger}" · Confidence: ${Math.round(confidence * 100)}%.`,
        `Review the step preview below and choose Confirm (Dry-Run) or Cancel.`,
      ].join('\n');

      return {
        replyText,
        routeDecision: 'NEEDS_CONFIRMATION',
        skillCardRef,
        matchedSkillId: card.id,
        matchedActionId: action.id,
        confidence,
        stepsPreview,
        pendingAction,
        loggedAt,
      };
    }

    // Safe Dry-Run Plan
    const decision: RouteDecision = action.routeHint;
    const replyText = [
      `[${decision}] Matched "${action.name}" in ${appLabel} (dry-run plan ready).`,
      `Skill: ${card.displayName} (v${card.version}) · Trigger: "${matchedTrigger}" · Confidence: ${Math.round(confidence * 100)}%.`,
      `Source: ${request.source} · Safety: SAFE · No live Android action executed in Phase 02.`,
    ].join('\n');

    return {
      replyText,
      routeDecision: decision,
      skillCardRef,
      matchedSkillId: card.id,
      matchedActionId: action.id,
      confidence,
      stepsPreview,
      loggedAt,
    };
  }
}

export const defaultHybridCommandRouter: CommandRouter = new HybridCommandRouter();
