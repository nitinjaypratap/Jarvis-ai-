/**
 * Phase 13.5 — Zero-Asset Web Audio SFX Engine
 * ---------------------------------------------------------------------------
 * Lightweight Web Audio API synthesizer with zero external MP3 dependencies.
 * Gracefully no-ops when AudioContext is unsupported, blocked, or muted.
 */

export const WA_SFX_MUTED_KEY = 'jarvis_wa_sfx_muted_v1';

export type WaSfxKind = 'send_tick' | 'reaction_pop' | 'undo_chime' | 'alert_ping';

export interface WaSfxStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface WaSfxPlayResult {
  readonly played: boolean;
  readonly reason: 'played' | 'muted' | 'unsupported' | 'blocked';
}

function getDefaultStorage(storage?: WaSfxStorageLike | null): WaSfxStorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isWaSfxMuted(storage?: WaSfxStorageLike | null): boolean {
  const store = getDefaultStorage(storage);
  if (!store) return false;
  try {
    return store.getItem(WA_SFX_MUTED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setWaSfxMuted(
  muted: boolean,
  storage?: WaSfxStorageLike | null,
): boolean {
  const store = getDefaultStorage(storage);
  if (store) {
    try {
      store.setItem(WA_SFX_MUTED_KEY, muted ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
  }
  return muted;
}

let cachedAudioCtx: AudioContext | null = null;

function resolveAudioContext(customFactory?: () => AudioContext | null): AudioContext | null {
  if (customFactory) {
    try {
      return customFactory();
    } catch {
      return null;
    }
  }
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = win.AudioContext || win.webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!cachedAudioCtx || cachedAudioCtx.state === 'closed') {
      cachedAudioCtx = new Ctor();
    }
    if (cachedAudioCtx.state === 'suspended' && typeof cachedAudioCtx.resume === 'function') {
      void cachedAudioCtx.resume().catch(() => {});
    }
    return cachedAudioCtx;
  } catch {
    return null;
  }
}

export function triggerWaSfx(
  kind: WaSfxKind,
  deps: {
    storage?: WaSfxStorageLike | null;
    mutedOverride?: boolean;
    createContext?: () => AudioContext | null;
  } = {},
): WaSfxPlayResult {
  const muted = deps.mutedOverride ?? isWaSfxMuted(deps.storage);
  if (muted) {
    return { played: false, reason: 'muted' };
  }

  const ctx = resolveAudioContext(deps.createContext);
  if (!ctx || typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
    return { played: false, reason: 'unsupported' };
  }

  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (kind === 'send_tick') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(760, now);
      osc.frequency.exponentialRampToValueAtTime(1140, now + 0.045);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.045, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.06);
      return { played: true, reason: 'played' };
    }

    if (kind === 'reaction_pop') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(480, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.05);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.05, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.07);
      return { played: true, reason: 'played' };
    }

    if (kind === 'undo_chime') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(523.25, now + 0.065);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.04, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.17);
      return { played: true, reason: 'played' };
    }

    // alert_ping
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.setValueAtTime(698.46, now + 0.05);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.038, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
    return { played: true, reason: 'played' };
  } catch {
    return { played: false, reason: 'blocked' };
  }
}
