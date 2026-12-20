export type AnimationTagId =
  | 'header-comet-plasma'
  | 'gif-stencil-reveal'
  | 'gif-kinetic-scatter'
  | 'gif-liquid-metaball'
  | 'gif-neon-arc-reflect'
  | 'neon-plasma'
  | 'aurora-flow'
  | 'holographic-scramble'
  | 'cyber-glitch'
  | 'golden-typewriter'
  | 'liquid-chrome'
  | 'particle-trail'
  | 'pulse-wave';

export type AnimationRendererType = 'css' | 'svg' | 'canvas';
export type AnimationTargetId = 'header_wordmark' | 'operator_name';
export type AnimationTagCategory = 'header_fixed' | 'gif_effect' | 'hud_effect';

export type ColorPresetId =
  | 'neon-cyan'
  | 'plasma-purple'
  | 'aurora'
  | 'solar-gold'
  | 'hot-magenta'
  | 'ice-blue'
  | 'custom';

export interface AnimationTagEntry {
  id: AnimationTagId;
  label: string;
  renderer: AnimationRendererType;
  category: AnimationTagCategory;
  supportedTargets: AnimationTargetId[];
  defaultColors: [string, string, string];
  speedRange: { min: number; max: number; default: number };
  intensityRange: { min: number; max: number; default: number };
  description: string;
}

export interface ColorPresetDefinition {
  id: ColorPresetId;
  label: string;
  colors: [string, string, string];
  glowColor: string;
}

export interface SharedAnimationSettings {
  tagId: AnimationTagId;
  animateHeaderWordmark: boolean;
  animateOperatorName: boolean;
  animationsEnabled: boolean;
  colorPresetId: ColorPresetId;
  customColor1: string;
  customColor2: string;
  speedMultiplier: number; // 0.5 to 2.0
  glowIntensity: number; // 0 to 100
  animationIntensity: number; // 0 to 100
}

export const ANIMATION_TAG_CFG_STORAGE_KEY = 'jarvis_animation_tag_cfg_v1';

/**
 * Fixed header animation matching the Top Header reference GIF
 * (sparkling cyan comet flare + electric cyan-to-violet plasma streak on "JARVIS").
 */
export const HEADER_FIXED_GIF_TAG_ID: AnimationTagId = 'header-comet-plasma';

export const HEADER_FIXED_TAG_ENTRY: AnimationTagEntry = {
  id: 'header-comet-plasma',
  label: 'Header Comet Plasma (Fixed)',
  renderer: 'canvas',
  category: 'header_fixed',
  supportedTargets: ['header_wordmark'],
  defaultColors: ['#00f0ff', '#38bdf8', '#7c3aed'],
  speedRange: { min: 0.5, max: 2, default: 1 },
  intensityRange: { min: 0, max: 100, default: 82 },
  description:
    'Fixed JARVIS header effect: cyan star-flare burst with sweeping electric plasma arc.',
};

/**
 * Extensible, data-driven registry of animation tags for the greeting banner operator name
 * (including the 4 GIF-matched kinetic/fluid/arc presets + 8 classic HUD presets).
 */
export const ANIMATION_TAG_REGISTRY: AnimationTagEntry[] = [
  {
    id: 'gif-stencil-reveal',
    label: 'Geometric Stencil Assemble',
    renderer: 'canvas',
    category: 'gif_effect',
    supportedTargets: ['operator_name', 'header_wordmark'],
    defaultColors: ['#22c55e', '#00f0ff', '#e0f2fe'],
    speedRange: { min: 0.5, max: 2, default: 1 },
    intensityRange: { min: 0, max: 100, default: 82 },
    description: 'GIF Effect: Angular stencil cuts slide & snap into letters with spark glints and underline sweep.',
  },
  {
    id: 'gif-kinetic-scatter',
    label: 'Kinetic Bounce & Spin',
    renderer: 'canvas',
    category: 'gif_effect',
    supportedTargets: ['operator_name', 'header_wordmark'],
    defaultColors: ['#ffffff', '#38bdf8', '#00f0ff'],
    speedRange: { min: 0.5, max: 2, default: 1 },
    intensityRange: { min: 0, max: 100, default: 84 },
    description: 'GIF Effect: Letters drop, spin, and spring-bounce into place with signature tilted glyph settle.',
  },
  {
    id: 'gif-liquid-metaball',
    label: '3D Liquid Metaball Morph',
    renderer: 'canvas',
    category: 'gif_effect',
    supportedTargets: ['operator_name', 'header_wordmark'],
    defaultColors: ['#bae6fd', '#38bdf8', '#22c55e'],
    speedRange: { min: 0.5, max: 2, default: 1 },
    intensityRange: { min: 0, max: 100, default: 85 },
    description: 'GIF Effect: Glossy 3D liquid spheres collide into a pillow blob and morph into sculpted letters.',
  },
  {
    id: 'gif-neon-arc-reflect',
    label: 'Neon Arc & Water Reflection',
    renderer: 'canvas',
    category: 'gif_effect',
    supportedTargets: ['operator_name', 'header_wordmark'],
    defaultColors: ['#c084fc', '#e879f9', '#38bdf8'],
    speedRange: { min: 0.5, max: 2, default: 1 },
    intensityRange: { min: 0, max: 100, default: 86 },
    description: 'GIF Effect: Electric laser traces letters beneath a glowing comet arc with rippled water reflection.',
  },
  {
    id: 'neon-plasma',
    label: 'Neon Plasma',
    renderer: 'css',
    category: 'hud_effect',
    supportedTargets: ['operator_name', 'header_wordmark'],
    defaultColors: ['#00f0ff', '#0070f3', '#a855f7'],
    speedRange: { min: 0.5, max: 2, default: 1 },
    intensityRange: { min: 0, max: 100, default: 75 },
    description: 'Flowing high-energy plasma gradient with rhythmic neon aura.',
  },
  {
    id: 'aurora-flow',
    label: 'Aurora Flow',
    renderer: 'css',
    category: 'hud_effect',
    supportedTargets: ['operator_name', 'header_wordmark'],
    defaultColors: ['#22c55e', '#00f0ff', '#2563eb'],
    speedRange: { min: 0.5, max: 2, default: 1 },
    intensityRange: { min: 0, max: 100, default: 70 },
    description: 'Silky northern-lights ribbon sweep across every character.',
  },
  {
    id: 'holographic-scramble',
    label: 'Holographic Scramble',
    renderer: 'canvas',
    category: 'hud_effect',
    supportedTargets: ['operator_name', 'header_wordmark'],
    defaultColors: ['#ffd700', '#00f0ff', '#38bdf8'],
    speedRange: { min: 0.5, max: 2, default: 1 },
    intensityRange: { min: 0, max: 100, default: 80 },
    description: 'Matrix symbols (#%&@*?!XZ9) decode letter-by-letter into view.',
  },
  {
    id: 'cyber-glitch',
    label: 'Cyber Glitch',
    renderer: 'css',
    category: 'hud_effect',
    supportedTargets: ['operator_name', 'header_wordmark'],
    defaultColors: ['#00f0ff', '#ec4899', '#a855f7'],
    speedRange: { min: 0.5, max: 2, default: 1.1 },
    intensityRange: { min: 0, max: 100, default: 75 },
    description: 'Tactical horizontal glitch bursts with chromatic RGB edge split.',
  },
  {
    id: 'golden-typewriter',
    label: 'Golden Typewriter',
    renderer: 'canvas',
    category: 'hud_effect',
    supportedTargets: ['operator_name', 'header_wordmark'],
    defaultColors: ['#ffd700', '#fff3a1', '#f59e0b'],
    speedRange: { min: 0.5, max: 2, default: 1 },
    intensityRange: { min: 0, max: 100, default: 80 },
    description: 'Precision letter-by-letter typing with glowing laser cursor.',
  },
  {
    id: 'liquid-chrome',
    label: 'Liquid Chrome',
    renderer: 'svg',
    category: 'hud_effect',
    supportedTargets: ['operator_name', 'header_wordmark'],
    defaultColors: ['#e0f2fe', '#38bdf8', '#818cf8'],
    speedRange: { min: 0.5, max: 2, default: 1 },
    intensityRange: { min: 0, max: 100, default: 75 },
    description: 'Specular metallic sheen and fluid chrome wave using SVG filters.',
  },
  {
    id: 'particle-trail',
    label: 'Particle Trail',
    renderer: 'canvas',
    category: 'hud_effect',
    supportedTargets: ['operator_name', 'header_wordmark'],
    defaultColors: ['#00f0ff', '#a855f7', '#ffd700'],
    speedRange: { min: 0.5, max: 2, default: 1 },
    intensityRange: { min: 0, max: 100, default: 75 },
    description: 'Lightweight luminous micro-particles drifting across animated glyphs.',
  },
  {
    id: 'pulse-wave',
    label: 'Pulse Wave',
    renderer: 'css',
    category: 'hud_effect',
    supportedTargets: ['operator_name', 'header_wordmark'],
    defaultColors: ['#00f0ff', '#38bdf8', '#0070f3'],
    speedRange: { min: 0.5, max: 2, default: 1 },
    intensityRange: { min: 0, max: 100, default: 72 },
    description: 'Smooth staggered luminance & elevation wave rippling across letters.',
  },
];

export const COLOR_PRESETS: ColorPresetDefinition[] = [
  {
    id: 'neon-cyan',
    label: 'Neon Cyan',
    colors: ['#00f0ff', '#38bdf8', '#0070f3'],
    glowColor: '#00f0ff',
  },
  {
    id: 'plasma-purple',
    label: 'Plasma Purple',
    colors: ['#a855f7', '#6366f1', '#ec4899'],
    glowColor: '#a855f7',
  },
  {
    id: 'aurora',
    label: 'Aurora',
    colors: ['#22c55e', '#00f0ff', '#2563eb'],
    glowColor: '#22d3ee',
  },
  {
    id: 'solar-gold',
    label: 'Solar Gold',
    colors: ['#ffd700', '#f59e0b', '#fff3a1'],
    glowColor: '#ffd700',
  },
  {
    id: 'hot-magenta',
    label: 'Hot Magenta',
    colors: ['#ec4899', '#f43f5e', '#a855f7'],
    glowColor: '#ec4899',
  },
  {
    id: 'ice-blue',
    label: 'Ice Blue',
    colors: ['#e0f2fe', '#7dd3fc', '#3b82f6'],
    glowColor: '#7dd3fc',
  },
  {
    id: 'custom',
    label: 'Custom Gradient',
    colors: ['#00f0ff', '#a855f7', '#00f0ff'],
    glowColor: '#00f0ff',
  },
];

export const DEFAULT_SHARED_ANIMATION_SETTINGS: SharedAnimationSettings = {
  tagId: 'gif-neon-arc-reflect',
  animateHeaderWordmark: true,
  animateOperatorName: true,
  animationsEnabled: true,
  colorPresetId: 'plasma-purple',
  customColor1: '#00f0ff',
  customColor2: '#a855f7',
  speedMultiplier: 1,
  glowIntensity: 82,
  animationIntensity: 82,
};

export function getAnimationTagEntry(id: AnimationTagId): AnimationTagEntry {
  if (id === HEADER_FIXED_GIF_TAG_ID) return HEADER_FIXED_TAG_ENTRY;
  return ANIMATION_TAG_REGISTRY.find((t) => t.id === id) ?? ANIMATION_TAG_REGISTRY[0];
}

export function isValidHexColor(raw: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(raw.trim());
}

export function clampSpeedMultiplier(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(0.5, Math.min(2, Math.round(value * 10) / 10));
}

export function clampPercentage(value: number, fallback = 75): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function resolveTagColors(settings: SharedAnimationSettings): {
  c1: string;
  c2: string;
  c3: string;
  glow: string;
} {
  if (settings.tagId === HEADER_FIXED_GIF_TAG_ID) {
    return {
      c1: HEADER_FIXED_TAG_ENTRY.defaultColors[0],
      c2: HEADER_FIXED_TAG_ENTRY.defaultColors[1],
      c3: HEADER_FIXED_TAG_ENTRY.defaultColors[2],
      glow: HEADER_FIXED_TAG_ENTRY.defaultColors[0],
    };
  }
  if (settings.colorPresetId === 'custom') {
    const c1 = isValidHexColor(settings.customColor1) ? settings.customColor1 : '#00f0ff';
    const c2 = isValidHexColor(settings.customColor2) ? settings.customColor2 : '#a855f7';
    return { c1, c2, c3: c1, glow: c1 };
  }
  const preset = COLOR_PRESETS.find((p) => p.id === settings.colorPresetId);
  if (preset) {
    return {
      c1: preset.colors[0],
      c2: preset.colors[1],
      c3: preset.colors[2],
      glow: preset.glowColor,
    };
  }
  const tag = getAnimationTagEntry(settings.tagId);
  return {
    c1: tag.defaultColors[0],
    c2: tag.defaultColors[1],
    c3: tag.defaultColors[2],
    glow: tag.defaultColors[0],
  };
}

export function normalizeSharedAnimationSettings(
  raw: Partial<SharedAnimationSettings> | null | undefined,
): SharedAnimationSettings {
  if (!raw) return { ...DEFAULT_SHARED_ANIMATION_SETTINGS };
  const validTag = ANIMATION_TAG_REGISTRY.some((t) => t.id === raw.tagId)
    ? (raw.tagId as AnimationTagId)
    : DEFAULT_SHARED_ANIMATION_SETTINGS.tagId;
  const validPreset = COLOR_PRESETS.some((p) => p.id === raw.colorPresetId)
    ? (raw.colorPresetId as ColorPresetId)
    : DEFAULT_SHARED_ANIMATION_SETTINGS.colorPresetId;

  return {
    tagId: validTag,
    animateHeaderWordmark: raw.animateHeaderWordmark !== false,
    animateOperatorName: raw.animateOperatorName !== false,
    animationsEnabled: raw.animationsEnabled !== false,
    colorPresetId: validPreset,
    customColor1:
      typeof raw.customColor1 === 'string' && isValidHexColor(raw.customColor1)
        ? raw.customColor1
        : DEFAULT_SHARED_ANIMATION_SETTINGS.customColor1,
    customColor2:
      typeof raw.customColor2 === 'string' && isValidHexColor(raw.customColor2)
        ? raw.customColor2
        : DEFAULT_SHARED_ANIMATION_SETTINGS.customColor2,
    speedMultiplier: clampSpeedMultiplier(
      typeof raw.speedMultiplier === 'number'
        ? raw.speedMultiplier
        : DEFAULT_SHARED_ANIMATION_SETTINGS.speedMultiplier,
    ),
    glowIntensity: clampPercentage(
      typeof raw.glowIntensity === 'number'
        ? raw.glowIntensity
        : DEFAULT_SHARED_ANIMATION_SETTINGS.glowIntensity,
    ),
    animationIntensity: clampPercentage(
      typeof raw.animationIntensity === 'number'
        ? raw.animationIntensity
        : DEFAULT_SHARED_ANIMATION_SETTINGS.animationIntensity,
    ),
  };
}

export function loadSharedAnimationSettings(): SharedAnimationSettings {
  try {
    const raw = localStorage.getItem(ANIMATION_TAG_CFG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SHARED_ANIMATION_SETTINGS };
    return normalizeSharedAnimationSettings(
      JSON.parse(raw) as Partial<SharedAnimationSettings>,
    );
  } catch {
    return { ...DEFAULT_SHARED_ANIMATION_SETTINGS };
  }
}

export function saveSharedAnimationSettings(
  next: SharedAnimationSettings,
): SharedAnimationSettings {
  const normalized = normalizeSharedAnimationSettings(next);
  try {
    localStorage.setItem(ANIMATION_TAG_CFG_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('jarvis-animation-tag-changed', { detail: normalized }),
      );
    } catch {
      // Ignore dispatch errors
    }
  }
  return normalized;
}
