import { getAppById, GENERAL_APP_ID } from './appRegistry';
import type {
  CommandRequest,
  CommandRouteResult,
  CommandRouter,
  RouteDecision,
  SkillCardRef,
} from './types';

const CONFIRMATION_PATTERN =
  /\b(send|delete|remove|uninstall|pay|transfer|purchase|buy|call|block|reset|factory reset|wipe)\b/i;

const SETTINGS_FAST_INTENT_PATTERN =
  /\b(wifi|wi-fi|bluetooth|hotspot|brightness|volume|mute|unmute|airplane|flight mode|dark mode|battery|hotspot|flashlight|torch|sound|display|settings|dnd|do not disturb)\b/i;

const VISUAL_FALLBACK_PATTERN =
  /\b(screen|tap|click|press|scroll|swipe|look at|what is on|find button|highlight|read screen|see my screen)\b/i;

function buildSkillCardStub(appId: string, packageName: string | null): SkillCardRef | undefined {
  if (appId === GENERAL_APP_ID && !packageName) {
    return undefined;
  }
  return {
    appId,
    packageName,
    version: '0.1.0-stub',
    sourceFormat: 'MARKDOWN',
  };
}

export function classifyFutureHybridRoute(request: CommandRequest): {
  decision: RouteDecision;
  reason: string;
  skillCardRef?: SkillCardRef;
} {
  const text = request.inputText.trim();
  const lower = text.toLowerCase();
  const isSettingsApp = request.appId === 'com.android.settings';
  const hasKnownTargetApp =
    request.appId === 'com.google.android.youtube' ||
    request.appId === 'com.whatsapp' ||
    Boolean(request.packageName);

  if (CONFIRMATION_PATTERN.test(lower)) {
    return {
      decision: 'NEEDS_CONFIRMATION',
      reason: 'Sensitive action detected (confirmation gate before executing).',
      skillCardRef: buildSkillCardStub(request.appId, request.packageName),
    };
  }

  if (isSettingsApp || SETTINGS_FAST_INTENT_PATTERN.test(lower)) {
    return {
      decision: 'FAST_INTENT',
      reason: 'System/Settings intent candidate for direct Android fast path.',
    };
  }

  if (VISUAL_FALLBACK_PATTERN.test(lower)) {
    return {
      decision: 'VISUAL_FALLBACK',
      reason: 'On-screen visual action candidate via existing ScreenControlAdapter.',
      skillCardRef: buildSkillCardStub(request.appId, request.packageName),
    };
  }

  if (hasKnownTargetApp) {
    return {
      decision: 'SKILL_DOC',
      reason: 'App-specific command queued for dynamic Phase 02 SkillCard workflow.',
      skillCardRef: buildSkillCardStub(request.appId, request.packageName),
    };
  }

  return {
    decision: 'UNROUTED',
    reason: 'General query with no app-specific skill or visual cue yet.',
  };
}

/**
 * Phase 01 Echo Router Stub.
 *
 * Logs every incoming command + active app context and replies deterministically
 * WITHOUT executing real app automation or invoking any live cloud LLM.
 */
export class Phase1EchoRouter implements CommandRouter {
  private readonly logger: (message: string, context: Record<string, unknown>) => void;

  constructor(logger?: (message: string, context: Record<string, unknown>) => void) {
    this.logger =
      logger ??
      ((message, context) => {
        if (typeof console !== 'undefined' && typeof console.info === 'function') {
          console.info(message, context);
        }
      });
  }

  public route(request: CommandRequest): CommandRouteResult {
    const app = getAppById(request.appId);
    const classification = classifyFutureHybridRoute(request);
    const loggedAt = Date.now();
    const messageCount = request.history.length;

    this.logger('[JARVIS Phase01 EchoRouter] Incoming command', {
      appId: request.appId,
      appLabel: app.label,
      packageName: request.packageName,
      source: request.source,
      historyCount: messageCount,
      routeDecision: classification.decision,
      skillCardRef: classification.skillCardRef ?? null,
    });

    const pkgLine = request.packageName ? ` (${request.packageName})` : '';
    const skillNote = classification.skillCardRef
      ? ` · SkillCard stub: v${classification.skillCardRef.version} (${classification.skillCardRef.sourceFormat})`
      : '';

    const replyText = [
      `[Phase 01 Echo] Logged for ${app.label}${pkgLine}.`,
      `Input: "${request.inputText.trim()}"`,
      `Source: ${request.source} · History in ${app.label}: ${messageCount} message${messageCount === 1 ? '' : 's'}.`,
      `Future Hybrid Path: ${classification.decision} — ${classification.reason}${skillNote}`,
      `No automation action was executed in Phase 01.`,
    ].join('\n');

    return {
      replyText,
      routeDecision: classification.decision,
      skillCardRef: classification.skillCardRef,
      loggedAt,
    };
  }
}

export const phase1EchoRouter: CommandRouter = new Phase1EchoRouter();
