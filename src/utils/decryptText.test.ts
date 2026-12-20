import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_NAME_ANIMATION_CONFIG,
  computeDecryptFrame,
  computeNameAnimationFrame,
  getSpeedStepMs,
  normalizeNameAnimationConfig,
} from './decryptText';
import { formatOperatorFullLabel } from './homeStudio';

test('computeDecryptFrame scrambles at progress 0, preserves spaces, and resolves cleanly at progress 1', () => {
  const target = 'Boss Nitinjay Pratap';
  const start = computeDecryptFrame(target, 0, 1);
  assert.equal(start.done, false);
  assert.equal(start.resolvedCount, 0);
  assert.equal(start.text.length, target.length);
  assert.equal(start.text[4], ' ');
  assert.equal(start.text[13], ' ');
  assert.notEqual(start.text, target);

  const mid = computeDecryptFrame(target, 0.5, 3);
  assert.equal(mid.done, false);
  assert.ok(mid.text.startsWith('Boss Nitin'));

  const end = computeDecryptFrame(target, 1, 5);
  assert.equal(end.done, true);
  assert.equal(end.resolvedCount, target.length);
  assert.equal(end.text, target);
});

test('computeNameAnimationFrame supports all 4 studio animation styles cleanly', () => {
  const target = 'Commander Arya';

  // 1. Hacker Scramble Decrypt
  const scrambleMid = computeNameAnimationFrame(target, 'hacker_scramble', 0.5, 2);
  assert.equal(scrambleMid.done, false);
  assert.equal(scrambleMid.glitchOffsetPx, 0);
  assert.ok(scrambleMid.text.startsWith('Command'));

  // 2. Cyberpunk Neon Glitch
  const glitchMid = computeNameAnimationFrame(target, 'cyberpunk_glitch', 0.4, 2);
  assert.equal(glitchMid.done, false);
  assert.notEqual(glitchMid.glitchOffsetPx, 0);
  const glitchDone = computeNameAnimationFrame(target, 'cyberpunk_glitch', 1, 2);
  assert.equal(glitchDone.done, true);
  assert.equal(glitchDone.glitchOffsetPx, 0);
  assert.equal(glitchDone.text, target);

  // 3. Golden Shimmer Typewriter
  const typeMid = computeNameAnimationFrame(target, 'golden_typewriter', 0.5, 1);
  assert.equal(typeMid.done, false);
  assert.equal(typeMid.text, target.slice(0, 7));
  const typeDone = computeNameAnimationFrame(target, 'golden_typewriter', 1, 1);
  assert.equal(typeDone.done, true);
  assert.equal(typeDone.text, target);

  // 4. Holographic Fade & Pulse
  const pulseMid = computeNameAnimationFrame(target, 'holographic_pulse', 0.5, 1);
  assert.equal(pulseMid.text, target);
  assert.equal(pulseMid.done, false);
  assert.equal(pulseMid.resolvedCount, 7);
});

test('getSpeedStepMs and normalizeNameAnimationConfig enforce exact bounds', () => {
  assert.equal(getSpeedStepMs('ultra_fast'), 30);
  assert.equal(getSpeedStepMs('tactical'), 70);
  assert.equal(getSpeedStepMs('cinematic_slow'), 120);

  assert.deepEqual(normalizeNameAnimationConfig(null), DEFAULT_NAME_ANIMATION_CONFIG);
  assert.deepEqual(
    normalizeNameAnimationConfig({
      style: 'golden_typewriter',
      speed: 'ultra_fast',
      crownStyle: 'neon_purple',
    }),
    {
      style: 'golden_typewriter',
      speed: 'ultra_fast',
      crownStyle: 'neon_purple',
    },
  );
  assert.deepEqual(
    normalizeNameAnimationConfig({
      style: 'invalid' as unknown as 'hacker_scramble',
      speed: 'slow' as unknown as 'tactical',
      crownStyle: 'none',
    }),
    {
      style: 'hacker_scramble',
      speed: 'tactical',
      crownStyle: 'none',
    },
  );
});

test('formatOperatorFullLabel joins title and name cleanly', () => {
  assert.equal(formatOperatorFullLabel('Boss', 'Nitinjay Pratap'), 'Boss Nitinjay Pratap');
  assert.equal(formatOperatorFullLabel('  Commander  ', '  Aria  '), 'Commander Aria');
  assert.equal(formatOperatorFullLabel('', 'Nitinjay Pratap'), 'Nitinjay Pratap');
  assert.equal(formatOperatorFullLabel('Boss', ''), 'Boss Nitinjay Pratap');
});
