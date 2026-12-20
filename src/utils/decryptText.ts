export const SCRAMBLE_GLYPHS = '#%&@*?!XZ9$01/+=<>';
export const NAME_ANIMATION_CFG_KEY = 'jarvis_name_animation_cfg';

export type NameAnimationStyleId =
  | 'hacker_scramble'
  | 'cyberpunk_glitch'
  | 'golden_typewriter'
  | 'holographic_pulse';

export type NameAnimationSpeedId = 'ultra_fast' | 'tactical' | 'cinematic_slow';

export type CrownStyleId = 'royal_gold' | 'cyber_cyan' | 'neon_purple' | 'none';

export interface NameAnimationConfig {
  style: NameAnimationStyleId;
  speed: NameAnimationSpeedId;
  crownStyle: CrownStyleId;
}

export const DEFAULT_NAME_ANIMATION_CONFIG: NameAnimationConfig = {
  style: 'hacker_scramble',
  speed: 'tactical',
  crownStyle: 'royal_gold',
};

export const NAME_ANIMATION_STYLES: Array<{
  id: NameAnimationStyleId;
  label: string;
  description: string;
}> = [
  {
    id: 'hacker_scramble',
    label: 'Hacker Scramble Decrypt',
    description: 'Matrix symbols (#%&@*?!XZ9) resolve letter-by-letter into your name.',
  },
  {
    id: 'cyberpunk_glitch',
    label: 'Cyberpunk Neon Glitch',
    description: 'High-tech horizontal glitch bursts with chromatic RGB split.',
  },
  {
    id: 'golden_typewriter',
    label: 'Golden Shimmer Typewriter',
    description: 'Smooth letter-by-letter typing with a trailing gold laser cursor.',
  },
  {
    id: 'holographic_pulse',
    label: 'Holographic Fade & Pulse',
    description: 'Smooth neon glow wave wiping softly across every letter.',
  },
];

export const NAME_ANIMATION_SPEEDS: Array<{
  id: NameAnimationSpeedId;
  label: string;
  ms: number;
}> = [
  { id: 'ultra_fast', label: 'Ultra Fast (30ms)', ms: 30 },
  { id: 'tactical', label: 'Tactical (70ms)', ms: 70 },
  { id: 'cinematic_slow', label: 'Cinematic Slow (120ms)', ms: 120 },
];

export const CROWN_STYLE_OPTIONS: Array<{
  id: CrownStyleId;
  label: string;
}> = [
  { id: 'royal_gold', label: 'Royal Gold' },
  { id: 'cyber_cyan', label: 'Cyber Cyan' },
  { id: 'neon_purple', label: 'Neon Purple' },
  { id: 'none', label: 'Hidden / None' },
];

export function getSpeedStepMs(speed: NameAnimationSpeedId): number {
  if (speed === 'ultra_fast') return 30;
  if (speed === 'cinematic_slow') return 120;
  return 70;
}

export function normalizeNameAnimationConfig(
  raw: Partial<NameAnimationConfig> | null | undefined,
): NameAnimationConfig {
  if (!raw) return { ...DEFAULT_NAME_ANIMATION_CONFIG };
  const style: NameAnimationStyleId =
    raw.style === 'cyberpunk_glitch' ||
    raw.style === 'golden_typewriter' ||
    raw.style === 'holographic_pulse'
      ? raw.style
      : 'hacker_scramble';
  const speed: NameAnimationSpeedId =
    raw.speed === 'ultra_fast' || raw.speed === 'cinematic_slow'
      ? raw.speed
      : 'tactical';
  const crownStyle: CrownStyleId =
    raw.crownStyle === 'cyber_cyan' ||
    raw.crownStyle === 'neon_purple' ||
    raw.crownStyle === 'none'
      ? raw.crownStyle
      : 'royal_gold';
  return { style, speed, crownStyle };
}

export function loadNameAnimationConfig(): NameAnimationConfig {
  try {
    const raw = localStorage.getItem(NAME_ANIMATION_CFG_KEY);
    if (!raw) return { ...DEFAULT_NAME_ANIMATION_CONFIG };
    return normalizeNameAnimationConfig(JSON.parse(raw) as Partial<NameAnimationConfig>);
  } catch {
    return { ...DEFAULT_NAME_ANIMATION_CONFIG };
  }
}

export function saveNameAnimationConfig(config: NameAnimationConfig): NameAnimationConfig {
  const normalized = normalizeNameAnimationConfig(config);
  try {
    localStorage.setItem(NAME_ANIMATION_CFG_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage error
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('jarvis-name-animation-changed', { detail: normalized }),
      );
    } catch {
      // Ignore dispatch error
    }
  }
  return normalized;
}

/**
 * Computes a single frame of the hacker scramble / decrypt animation.
 * Preserves spaces verbatim so the final silhouette reads cleanly as letters lock in.
 */
export function computeDecryptFrame(
  target: string,
  progress: number,
  seed = 0,
): { text: string; resolvedCount: number; done: boolean } {
  const clamped = Math.max(0, Math.min(1, progress));
  if (!target) return { text: '', resolvedCount: 0, done: true };
  if (clamped >= 1) return { text: target, resolvedCount: target.length, done: true };

  const resolvedCount = Math.floor(clamped * target.length);
  let out = '';
  for (let i = 0; i < target.length; i += 1) {
    const ch = target[i];
    if (ch === ' ' || i < resolvedCount) {
      out += ch;
    } else {
      const idx = Math.abs(Math.floor(seed * 7 + i * 13)) % SCRAMBLE_GLYPHS.length;
      out += SCRAMBLE_GLYPHS[idx];
    }
  }
  return { text: out, resolvedCount, done: false };
}

/**
 * Computes a single frame across all 4 interactive Name Animation Studio styles.
 */
export function computeNameAnimationFrame(
  target: string,
  style: NameAnimationStyleId,
  progress: number,
  seed = 0,
): { text: string; resolvedCount: number; done: boolean; glitchOffsetPx: number } {
  const clamped = Math.max(0, Math.min(1, progress));
  if (!target) return { text: '', resolvedCount: 0, done: true, glitchOffsetPx: 0 };
  if (clamped >= 1) {
    return { text: target, resolvedCount: target.length, done: true, glitchOffsetPx: 0 };
  }

  if (style === 'golden_typewriter') {
    const count = Math.max(1, Math.floor(clamped * target.length));
    return {
      text: target.slice(0, count),
      resolvedCount: count,
      done: count >= target.length,
      glitchOffsetPx: 0,
    };
  }

  if (style === 'cyberpunk_glitch') {
    const resolvedCount = Math.floor(clamped * target.length);
    const frame = computeDecryptFrame(target, clamped, seed * 2 + 1);
    const glitchWindow = clamped > 0.08 && clamped < 0.88 && seed % 3 !== 0;
    const glitchOffsetPx = glitchWindow ? ((seed % 2 === 0 ? 1 : -1) * (2 + (seed % 3))) : 0;
    return {
      text: frame.text,
      resolvedCount,
      done: false,
      glitchOffsetPx,
    };
  }

  if (style === 'holographic_pulse') {
    const resolvedCount = Math.max(1, Math.ceil(clamped * target.length));
    return {
      text: target,
      resolvedCount,
      done: clamped >= 1,
      glitchOffsetPx: 0,
    };
  }

  // Default: 'hacker_scramble'
  const base = computeDecryptFrame(target, clamped, seed);
  return { ...base, glitchOffsetPx: 0 };
}
