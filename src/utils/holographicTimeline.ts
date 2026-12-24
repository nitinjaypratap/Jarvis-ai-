export const BOOT_INTRO_VIDEO_URL =
  '/assets/aistudio/Arc_Reactor_igniting_plasma_core_307c9b53_4ca8ea6b.mp4';

export const SEARCH_SHATTER_VIDEO_URL =
  '/assets/aistudio/Arc_reactor_powers_circuit_bar_7ed09872_c9bfb69e.mp4';

export const INTRO_POSTER_URL = '/assets/jarvis/intro-poster.jpg';
export const ARC_REACTOR_IMAGE_URL = '/assets/jarvis/arc-reactor.png';

export const BOOT_CROSSFADE_MS = 600;
export const SEARCH_VFX_DURATION_SEC = 10.0;

export const VFX_SFX_MUTED_STORAGE_KEY = 'jarvis_vfx_sfx_muted_v1';
export const INTRO_SESSION_PLAYED_KEY = 'jarvis_intro_played_session_v1';

export function hasIntroPlayedThisSession(): boolean {
  if (typeof sessionStorage === 'undefined') return false;
  try {
    return sessionStorage.getItem(INTRO_SESSION_PLAYED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function markIntroPlayedThisSession(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(INTRO_SESSION_PLAYED_KEY, 'true');
  } catch {
    // Ignore storage errors
  }
}

export type SearchVfxPhase =
  | 'idle'
  | 'charging'
  | 'shattering'
  | 'result_docked'
  | 'reassembling';

export interface SearchVfxTimelineMeta {
  phase: SearchVfxPhase;
  label: string;
  showBar: boolean;
  showResultPanel: boolean;
  showMiniReactor: boolean;
  showShatterFlash: boolean;
  videoOpacity: number;
}

/**
 * Resolves the exact synchronized VFX phase for Video 2 ("1000236564.mp4"):
 * - 0.0s – 2.5s: Arc Reactor charges & lightning conduits ignite ("TRANSMITTING...")
 * - 2.5s – 4.0s: Plasma beam hits microchip PCB & shatters into glass shards
 * - 4.0s – 6.5s: Shards float & settle -> reveal AI Search Result Panel + dock Mini Arc Reactor
 * - 6.5s – 10.0s: Shards reassemble -> fade video overlay & reassemble electric PCB command bar
 */
export function resolveSearchVfxPhase(
  currentTimeSec: number,
  active: boolean,
): SearchVfxPhase {
  if (!active) return 'idle';
  const t = Number.isFinite(currentTimeSec) ? Math.max(0, currentTimeSec) : 0;
  if (t < 2.5) return 'charging';
  if (t < 4.0) return 'shattering';
  if (t < 6.5) return 'result_docked';
  if (t < SEARCH_VFX_DURATION_SEC) return 'reassembling';
  return 'idle';
}

export function getSearchVfxMeta(phase: SearchVfxPhase): SearchVfxTimelineMeta {
  switch (phase) {
    case 'charging':
      return {
        phase,
        label: 'TRANSMITTING...',
        showBar: true,
        showResultPanel: false,
        showMiniReactor: false,
        showShatterFlash: false,
        videoOpacity: 0.96,
      };
    case 'shattering':
      return {
        phase,
        label: 'SHATTERING INTERFACE...',
        showBar: false,
        showResultPanel: false,
        showMiniReactor: false,
        showShatterFlash: true,
        videoOpacity: 1,
      };
    case 'result_docked':
      return {
        phase,
        label: 'RESULT READY',
        showBar: false,
        showResultPanel: true,
        showMiniReactor: true,
        showShatterFlash: false,
        videoOpacity: 0.72,
      };
    case 'reassembling':
      return {
        phase,
        label: 'RESULT READY',
        showBar: true,
        showResultPanel: true,
        showMiniReactor: true,
        showShatterFlash: false,
        videoOpacity: 0.28,
      };
    case 'idle':
    default:
      return {
        phase: 'idle',
        label: 'ONLINE / READY',
        showBar: true,
        showResultPanel: false,
        showMiniReactor: false,
        showShatterFlash: false,
        videoOpacity: 0,
      };
  }
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function loadVfxSfxMuted(): boolean {
  if (typeof localStorage === 'undefined') return true;
  try {
    const raw = localStorage.getItem(VFX_SFX_MUTED_STORAGE_KEY);
    if (raw === null) return true; // Muted by default to respect autoplay policies
    return raw === 'true';
  } catch {
    return true;
  }
}

export function saveVfxSfxMuted(muted: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(VFX_SFX_MUTED_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Splits a multi-line JARVIS reply into compact holographic result rows for the
 * glassmorphic AI Search Result Panel without inventing or fabricating data.
 */
export interface ParsedResultItem {
  id: string;
  title: string;
  detail: string;
  accent: 'cyan' | 'gold';
}

export function formatSearchResultItems(replyText: string): {
  headline: string;
  items: ParsedResultItem[];
  insight: string | null;
} {
  const clean = replyText.trim();
  if (!clean) {
    return {
      headline: 'Awaiting neural synthesis…',
      items: [],
      insight: null,
    };
  }

  const rawLines = clean
    .split(/\r?\n+/)
    .map((line) => line.replace(/^[-*•\d.)]+\s*/, '').trim())
    .filter(Boolean);

  if (rawLines.length <= 1) {
    const sentences = clean
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const headline = sentences[0] || clean;
    const body = sentences.slice(1);
    const items = body.slice(0, 3).map((sentence, idx) => ({
      id: `res-${idx}`,
      title: `Point 0${idx + 1}`,
      detail: sentence,
      accent: idx % 2 === 1 ? ('gold' as const) : ('cyan' as const),
    }));
    const insight = body.length > 3 ? body.slice(3).join(' ') : null;
    return { headline, items, insight };
  }

  const headline = rawLines[0];
  const rest = rawLines.slice(1);
  const items = rest.slice(0, 4).map((line, idx) => {
    const colonIdx = line.indexOf(':');
    if (colonIdx > 1 && colonIdx < 36) {
      return {
        id: `res-${idx}`,
        title: line.slice(0, colonIdx).trim(),
        detail: line.slice(colonIdx + 1).trim(),
        accent: idx % 2 === 1 ? ('gold' as const) : ('cyan' as const),
      };
    }
    return {
      id: `res-${idx}`,
      title: `Intel 0${idx + 1}`,
      detail: line,
      accent: idx % 2 === 1 ? ('gold' as const) : ('cyan' as const),
    };
  });
  const insight = rest.length > 4 ? rest.slice(4).join(' ') : null;
  return { headline, items, insight };
}
