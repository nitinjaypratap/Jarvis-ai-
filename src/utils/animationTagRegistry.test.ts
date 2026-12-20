import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANIMATION_TAG_REGISTRY,
  COLOR_PRESETS,
  DEFAULT_SHARED_ANIMATION_SETTINGS,
  HEADER_FIXED_GIF_TAG_ID,
  HEADER_FIXED_TAG_ENTRY,
  clampPercentage,
  clampSpeedMultiplier,
  getAnimationTagEntry,
  isValidHexColor,
  normalizeSharedAnimationSettings,
  resolveTagColors,
} from './animationTagRegistry';

const EXPECTED_TAG_IDS = [
  'gif-stencil-reveal',
  'gif-kinetic-scatter',
  'gif-liquid-metaball',
  'gif-neon-arc-reflect',
  'neon-plasma',
  'aurora-flow',
  'holographic-scramble',
  'cyber-glitch',
  'golden-typewriter',
  'liquid-chrome',
  'particle-trail',
  'pulse-wave',
];

const EXPECTED_COLOR_PRESET_IDS = [
  'neon-cyan',
  'plasma-purple',
  'aurora',
  'solar-gold',
  'hot-magenta',
  'ice-blue',
  'custom',
];

test('AnimationTagRegistry exports 4 GIF effects + 8 HUD effects plus fixed Header GIF tag', () => {
  assert.equal(ANIMATION_TAG_REGISTRY.length, 12);
  assert.deepEqual(
    ANIMATION_TAG_REGISTRY.map((entry) => entry.id),
    EXPECTED_TAG_IDS,
  );
  assert.equal(
    ANIMATION_TAG_REGISTRY.filter((entry) => entry.category === 'gif_effect').length,
    4,
  );
  assert.equal(HEADER_FIXED_GIF_TAG_ID, 'header-comet-plasma');
  assert.equal(HEADER_FIXED_TAG_ENTRY.category, 'header_fixed');
  assert.deepEqual(HEADER_FIXED_TAG_ENTRY.supportedTargets, ['header_wordmark']);
  for (const entry of ANIMATION_TAG_REGISTRY) {
    assert.ok(entry.label.length > 0);
    assert.ok(['css', 'svg', 'canvas'].includes(entry.renderer));
    assert.ok(entry.supportedTargets.includes('header_wordmark'));
    assert.ok(entry.supportedTargets.includes('operator_name'));
    assert.equal(entry.defaultColors.length, 3);
    assert.equal(entry.speedRange.min, 0.5);
    assert.equal(entry.speedRange.max, 2.0);
    assert.equal(entry.intensityRange.min, 0);
    assert.equal(entry.intensityRange.max, 100);
  }

  const fixedHeaderColors = resolveTagColors({
    ...DEFAULT_SHARED_ANIMATION_SETTINGS,
    tagId: HEADER_FIXED_GIF_TAG_ID,
    colorPresetId: 'solar-gold',
  });
  assert.equal(fixedHeaderColors.c1, '#00f0ff');
  assert.equal(fixedHeaderColors.c3, '#7c3aed');
});

test('COLOR_PRESETS includes all 7 required presets', () => {
  assert.equal(COLOR_PRESETS.length, 7);
  assert.deepEqual(
    COLOR_PRESETS.map((preset) => preset.id),
    EXPECTED_COLOR_PRESET_IDS,
  );
});

test('clamping and hex validation handle invalid inputs cleanly', () => {
  assert.equal(clampSpeedMultiplier(0.1), 0.5);
  assert.equal(clampSpeedMultiplier(5.0), 2.0);
  assert.equal(clampSpeedMultiplier(Number.NaN), 1.0);
  assert.equal(clampSpeedMultiplier(1.25), 1.3);

  assert.equal(clampPercentage(-20, 50), 0);
  assert.equal(clampPercentage(180, 50), 100);
  assert.equal(clampPercentage(Number.NaN, 70), 70);

  assert.equal(isValidHexColor('#00e5ff'), true);
  assert.equal(isValidHexColor('#A1B2C3'), true);
  assert.equal(isValidHexColor('cyan'), false);
  assert.equal(isValidHexColor('#12345'), false);
});

test('resolveTagColors returns custom gradient colors when custom preset is selected', () => {
  const colors = resolveTagColors({
    ...DEFAULT_SHARED_ANIMATION_SETTINGS,
    colorPresetId: 'custom',
    customColor1: '#ff007f',
    customColor2: '#00ffd5',
  });
  assert.equal(colors.c1, '#ff007f');
  assert.equal(colors.c2, '#00ffd5');
  assert.equal(colors.c3, '#ff007f');

  const fallback = resolveTagColors({
    ...DEFAULT_SHARED_ANIMATION_SETTINGS,
    colorPresetId: 'custom',
    customColor1: 'invalid',
    customColor2: 'nope',
  });
  assert.equal(fallback.c1, '#00f0ff');
  assert.equal(fallback.c2, '#a855f7');
});

test('normalizeSharedAnimationSettings safely falls back on corrupted input', () => {
  const normalized = normalizeSharedAnimationSettings({
    tagId: 'non-existent-tag' as never,
    colorPresetId: 'non-existent-preset' as never,
    speedMultiplier: 10,
    glowIntensity: -5,
    animationIntensity: 200,
    animateHeaderWordmark: false,
    animateOperatorName: true,
    animationsEnabled: false,
  });
  assert.equal(normalized.tagId, DEFAULT_SHARED_ANIMATION_SETTINGS.tagId);
  assert.equal(normalized.colorPresetId, DEFAULT_SHARED_ANIMATION_SETTINGS.colorPresetId);
  assert.equal(normalized.speedMultiplier, 2.0);
  assert.equal(normalized.glowIntensity, 0);
  assert.equal(normalized.animationIntensity, 100);
  assert.equal(normalized.animateHeaderWordmark, false);
  assert.equal(normalized.animateOperatorName, true);
  assert.equal(normalized.animationsEnabled, false);
});

test('registry lookup helpers return matching entries and safe defaults', () => {
  assert.equal(getAnimationTagEntry('aurora-flow').renderer, 'css');
  assert.equal(getAnimationTagEntry('particle-trail').renderer, 'canvas');
  assert.equal(getAnimationTagEntry('liquid-chrome').renderer, 'svg');
  assert.equal(COLOR_PRESETS.find((p) => p.id === 'aurora')?.colors.length, 3);
});
