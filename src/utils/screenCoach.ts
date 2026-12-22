import {
  isNativeAndroid,
  openAndroidAppInfoSettings,
} from '../lib/nativeBridge';

export type ScreenCoachRunStatus = 'off' | 'active' | 'paused';
export type ScreenCoachOverlayDurationSec = 0 | 3 | 5 | 8;
export type ScreenCoachControlMode = 'guide' | 'auto';

export interface ScreenCoachPermissions {
  overlay: boolean;
  notifications: boolean;
  mic: boolean;
  projection: boolean;
  accessibility: boolean;
}

export interface ScreenCoachSnapshot {
  status: ScreenCoachRunStatus;
  privacyPaused: boolean;
  overlayDurationSec: ScreenCoachOverlayDurationSec;
  hasProjection: boolean;
  overlayVisible: boolean;
  lastReply: string;
  lastError: string;
  lastModelUsed: string;
  controlMode: ScreenCoachControlMode;
  agentActive: boolean;
  agentPaused: boolean;
  agentGoal: string;
  agentStep: number;
  agentMaxSteps: number;
  agentStatusText: string;
  pendingApprovalReason: string;
  agentPhase?: string;
  agentOutcome?: string;
  agentPlanSummary?: string;
  agentProgressPercent?: number;
  routeLevel?: number;
  routingLatencyMs?: number;
  aiLatencyMs?: number;
  screenAnalysisLatencyMs?: number;
  actionLatencyMs?: number;
  apiCallCount?: number;
  failedActionCount?: number;
  taskDurationMs?: number;
  accessibilityEnabledInSettings?: boolean;
  permissions: ScreenCoachPermissions;
}

export type ScreenCoachHighlightType = 'ring' | 'box' | 'arrow' | 'step';

export interface ScreenCoachHighlight {
  type: ScreenCoachHighlightType;
  x: number;
  y: number;
  width: number;
  height: number;
  toX: number;
  toY: number;
  step: number;
  label: string;
}

export interface ScreenCoachParsedResponse {
  spokenReply: string;
  highlights: ScreenCoachHighlight[];
  structuredJson: boolean;
}

export const SCREEN_COACH_STORAGE_KEY = 'jarvis_screen_coach_prefs_v1';
export const SCREEN_COACH_EVENT = 'jarvis-screen-coach-sync';
export const SCREEN_COACH_DURATION_OPTIONS: Array<{
  value: ScreenCoachOverlayDurationSec;
  label: string;
}> = [
  { value: 3, label: '3s' },
  { value: 5, label: '5s (Default)' },
  { value: 8, label: '8s' },
  { value: 0, label: 'Manual' },
];

export const DEFAULT_SCREEN_COACH_SNAPSHOT: ScreenCoachSnapshot = {
  status: 'off',
  privacyPaused: false,
  overlayDurationSec: 5,
  hasProjection: false,
  overlayVisible: false,
  lastReply: '',
  lastError: '',
  lastModelUsed: '',
  controlMode: 'guide',
  agentActive: false,
  agentPaused: false,
  agentGoal: '',
  agentStep: 0,
  agentMaxSteps: 10,
  agentStatusText: '',
  pendingApprovalReason: '',
  agentPhase: 'IDLE',
  agentOutcome: '',
  agentPlanSummary: '',
  agentProgressPercent: 0,
  routeLevel: 0,
  routingLatencyMs: 0,
  aiLatencyMs: 0,
  screenAnalysisLatencyMs: 0,
  actionLatencyMs: 0,
  apiCallCount: 0,
  failedActionCount: 0,
  taskDurationMs: 0,
  accessibilityEnabledInSettings: false,
  permissions: {
    overlay: false,
    notifications: false,
    mic: false,
    projection: false,
    accessibility: false,
  },
};

export function normalizeOverlayDurationSec(raw: unknown): ScreenCoachOverlayDurationSec {
  const num = Number(raw);
  if (num === 0 || num === 3 || num === 5 || num === 8) return num;
  return 5;
}

export function normalizeControlMode(raw: unknown): ScreenCoachControlMode {
  return String(raw || '').trim().toLowerCase() === 'auto' ? 'auto' : 'guide';
}

function clampNorm(raw: unknown, fallback = 500): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1000, Math.round(n)));
}

function clampSize(raw: unknown, fallback = 120): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(24, Math.min(900, Math.round(n)));
}

/**
 * Mirror of Android's defensive JSON parser (ScreenCoachModels.java) for
 * structured Gemini Vision guidance responses and pure unit testing.
 */
export function parseScreenCoachResponse(rawText: string): ScreenCoachParsedResponse {
  const safe = String(rawText || '').trim();
  if (!safe) {
    return {
      spokenReply: 'I could not read that screen clearly. Please try again.',
      highlights: [],
      structuredJson: false,
    };
  }

  let candidate = safe;
  if (candidate.startsWith('```')) {
    const nl = candidate.indexOf('\n');
    if (nl >= 0) candidate = candidate.slice(nl + 1);
    const endFence = candidate.lastIndexOf('```');
    if (endFence >= 0) candidate = candidate.slice(0, endFence);
    candidate = candidate.trim();
  }

  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const root = JSON.parse(candidate.slice(start, end + 1)) as {
        spokenReply?: unknown;
        highlights?: Array<Record<string, unknown>>;
      };
      const reply = typeof root.spokenReply === 'string' ? root.spokenReply.trim() : '';
      const rawHighlights = Array.isArray(root.highlights) ? root.highlights.slice(0, 8) : [];
      const highlights: ScreenCoachHighlight[] = rawHighlights.map((item, idx) => {
        const rawType = String(item?.type || 'ring').trim().toLowerCase();
        const type: ScreenCoachHighlightType =
          rawType === 'box' || rawType === 'arrow' || rawType === 'step' ? rawType : 'ring';
        const x = clampNorm(item?.x, 500);
        const y = clampNorm(item?.y, 500);
        const rawLabel = typeof item?.label === 'string' ? item.label.trim() : '';
        return {
          type,
          x,
          y,
          width: clampSize(item?.width, type === 'box' ? 180 : 120),
          height: clampSize(item?.height, type === 'box' ? 120 : 120),
          toX: clampNorm(item?.toX, x),
          toY: clampNorm(item?.toY, y),
          step: Math.max(1, Math.round(Number(item?.step) || idx + 1)),
          label: rawLabel.length > 48 ? `${rawLabel.slice(0, 45).trimEnd()}...` : rawLabel,
        };
      });

      if (reply || highlights.length > 0) {
        return {
          spokenReply: reply || 'Look at the highlighted area on your screen.',
          highlights,
          structuredJson: true,
        };
      }
    } catch {
      // Fall through to plain-text fallback
    }
  }

  const cleaned = safe
    .replace(/```(?:json)?/gi, '')
    .replace(/```/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    spokenReply: cleaned.length > 360 ? `${cleaned.slice(0, 357).trimEnd()}...` : cleaned,
    highlights: [],
    structuredJson: false,
  };
}

function readLocalPrefs(): Partial<ScreenCoachSnapshot> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SCREEN_COACH_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<ScreenCoachSnapshot>;
  } catch {
    return {};
  }
}

function writeLocalPrefs(patch: Partial<ScreenCoachSnapshot>): ScreenCoachSnapshot {
  const current = loadScreenCoachSnapshot();
  const next: ScreenCoachSnapshot = {
    ...current,
    ...patch,
    overlayDurationSec: normalizeOverlayDurationSec(
      patch.overlayDurationSec ?? current.overlayDurationSec,
    ),
    controlMode: normalizeControlMode(patch.controlMode ?? current.controlMode),
    permissions: {
      ...current.permissions,
      ...(patch.permissions || {}),
    },
  };
  if (next.hasProjection) {
    next.status = next.privacyPaused ? 'paused' : 'active';
  } else if (patch.status) {
    next.status = patch.status;
  } else if (next.status !== 'off' && next.privacyPaused) {
    next.status = 'paused';
  }

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SCREEN_COACH_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(SCREEN_COACH_EVENT, { detail: next }));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export function loadScreenCoachSnapshot(): ScreenCoachSnapshot {
  if (
    typeof window !== 'undefined' &&
    isNativeAndroid() &&
    typeof window.JarvisNative?.getScreenCoachState === 'function'
  ) {
    try {
      const parsed = JSON.parse(window.JarvisNative.getScreenCoachState()) as Partial<ScreenCoachSnapshot>;
      const status: ScreenCoachRunStatus =
        parsed.status === 'active' || parsed.status === 'paused' ? parsed.status : 'off';
      return {
        ...DEFAULT_SCREEN_COACH_SNAPSHOT,
        ...parsed,
        status,
        overlayDurationSec: normalizeOverlayDurationSec(parsed.overlayDurationSec),
        controlMode: normalizeControlMode(parsed.controlMode),
        permissions: {
          ...DEFAULT_SCREEN_COACH_SNAPSHOT.permissions,
          ...(parsed.permissions || {}),
        },
      };
    } catch {
      // Fall back to local storage mirror
    }
  }

  const local = readLocalPrefs();
  const status: ScreenCoachRunStatus =
    local.status === 'active' || local.status === 'paused' ? local.status : 'off';
  return {
    ...DEFAULT_SCREEN_COACH_SNAPSHOT,
    ...local,
    status,
    overlayDurationSec: normalizeOverlayDurationSec(local.overlayDurationSec),
    controlMode: normalizeControlMode(local.controlMode),
    permissions: {
      ...DEFAULT_SCREEN_COACH_SNAPSHOT.permissions,
      ...(local.permissions || {}),
    },
  };
}

export function startScreenCoachControl(): ScreenCoachSnapshot {
  if (
    typeof window !== 'undefined' &&
    isNativeAndroid() &&
    typeof window.JarvisNative?.startScreenCoach === 'function'
  ) {
    window.JarvisNative.startScreenCoach();
    return loadScreenCoachSnapshot();
  }
  const current = loadScreenCoachSnapshot();
  return writeLocalPrefs({
    status: current.privacyPaused ? 'paused' : 'active',
    hasProjection: true,
    lastError: '',
    permissions: {
      ...current.permissions,
      projection: true,
    },
  });
}

export function stopScreenCoachControl(): ScreenCoachSnapshot {
  if (
    typeof window !== 'undefined' &&
    isNativeAndroid() &&
    typeof window.JarvisNative?.stopScreenCoach === 'function'
  ) {
    window.JarvisNative.stopScreenCoach();
    return loadScreenCoachSnapshot();
  }
  return writeLocalPrefs({
    status: 'off',
    hasProjection: false,
    overlayVisible: false,
    agentActive: false,
    agentPaused: false,
  });
}

export function setScreenCoachPrivacyPausedControl(paused: boolean): ScreenCoachSnapshot {
  if (
    typeof window !== 'undefined' &&
    isNativeAndroid() &&
    typeof window.JarvisNative?.setScreenCoachPrivacyPaused === 'function'
  ) {
    window.JarvisNative.setScreenCoachPrivacyPaused(paused);
    return loadScreenCoachSnapshot();
  }
  const current = loadScreenCoachSnapshot();
  return writeLocalPrefs({
    privacyPaused: paused,
    status: paused ? 'paused' : (current.hasProjection ? 'active' : 'off'),
    overlayVisible: paused ? false : current.overlayVisible,
    agentActive: paused ? false : current.agentActive,
    agentPaused: paused ? true : false,
    agentPhase: paused ? 'PAUSED' : 'IDLE',
    agentStatusText: paused ? 'Screen access paused.' : '',
  });
}

export function setScreenCoachOverlayDurationControl(
  seconds: ScreenCoachOverlayDurationSec,
): ScreenCoachSnapshot {
  const normalized = normalizeOverlayDurationSec(seconds);
  if (
    typeof window !== 'undefined' &&
    isNativeAndroid() &&
    typeof window.JarvisNative?.setScreenCoachOverlayDuration === 'function'
  ) {
    window.JarvisNative.setScreenCoachOverlayDuration(normalized);
    return loadScreenCoachSnapshot();
  }
  return writeLocalPrefs({ overlayDurationSec: normalized });
}

export function setScreenCoachControlModeControl(
  mode: ScreenCoachControlMode,
): ScreenCoachSnapshot {
  const normalized = normalizeControlMode(mode);
  if (
    typeof window !== 'undefined' &&
    isNativeAndroid() &&
    typeof window.JarvisNative?.setScreenCoachControlMode === 'function'
  ) {
    window.JarvisNative.setScreenCoachControlMode(normalized);
    return loadScreenCoachSnapshot();
  }
  return writeLocalPrefs({ controlMode: normalized });
}

export function startActionAgentControl(goal: string): boolean {
  const clean = String(goal || '').trim();
  if (!clean) return false;
  if (
    typeof window !== 'undefined' &&
    isNativeAndroid() &&
    typeof window.JarvisNative?.startActionAgent === 'function'
  ) {
    return Boolean(window.JarvisNative.startActionAgent(clean));
  }
  writeLocalPrefs({
    controlMode: 'auto',
    agentActive: true,
    agentPaused: false,
    agentGoal: clean,
    agentStep: 1,
    agentMaxSteps: 10,
    agentStatusText: `Previewing agent goal: "${clean}"`,
  });
  return true;
}

export function stopActionAgentControl(): ScreenCoachSnapshot {
  if (
    typeof window !== 'undefined' &&
    isNativeAndroid() &&
    typeof window.JarvisNative?.stopActionAgent === 'function'
  ) {
    window.JarvisNative.stopActionAgent();
    return loadScreenCoachSnapshot();
  }
  return writeLocalPrefs({
    agentActive: false,
    agentPaused: false,
    agentStatusText: 'Action Agent stopped.',
  });
}

export function openAndroidAppInfoControl(): boolean {
  return openAndroidAppInfoSettings();
}

export function triggerScreenCoachPermission(
  permission: keyof ScreenCoachPermissions,
): ScreenCoachSnapshot {
  if (typeof window !== 'undefined' && isNativeAndroid() && window.JarvisNative) {
    if (permission === 'overlay') window.JarvisNative.openOverlayPermissionSettings?.();
    if (permission === 'notifications') window.JarvisNative.requestScreenCoachNotifications?.();
    if (permission === 'mic') window.JarvisNative.requestScreenCoachMic?.();
    if (permission === 'projection') window.JarvisNative.startScreenCoach?.();
    if (permission === 'accessibility') window.JarvisNative.openAccessibilitySettings?.();
    return loadScreenCoachSnapshot();
  }
  const current = loadScreenCoachSnapshot();
  return writeLocalPrefs({
    permissions: {
      ...current.permissions,
      [permission]: true,
    },
  });
}
