import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_DIRECT_GEMINI_MODEL,
  DEFAULT_DIRECT_GEMINI_VISION_MODEL,
  DEFAULT_FAST_VOICE_GEMINI_MODEL,
  SMART_GEMINI_TIERS,
  buildDirectGeminiEndpoint,
  formatGeminiModelLabel,
  normalizeDirectGeminiModel,
  resolveAutoSmartGeminiModel,
} from '../lib/directGemini';

test('SMART_GEMINI_TIERS exposes all four required smart tiers', () => {
  const ids = SMART_GEMINI_TIERS.map((tier) => tier.id);
  assert.deepEqual(ids, [
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
    'gemini-4-hydrogen',
    'gemini-helium',
  ]);
});

test('resolveAutoSmartGeminiModel routes voice/mood to ultra-fast and vision/reasoning to Hydrogen/Helium', () => {
  assert.equal(
    resolveAutoSmartGeminiModel('voice_reply', 'gemini-3.8-flash', 'gemini-helium', true),
    DEFAULT_FAST_VOICE_GEMINI_MODEL,
  );
  assert.equal(
    resolveAutoSmartGeminiModel('mood_detect', 'gemini-4-hydrogen', 'gemini-helium', true),
    DEFAULT_FAST_VOICE_GEMINI_MODEL,
  );
  assert.equal(
    resolveAutoSmartGeminiModel('screen_vision', 'gemini-3.8-flash', 'gemini-4-hydrogen', true),
    'gemini-4-hydrogen',
  );
  assert.equal(
    resolveAutoSmartGeminiModel('screen_vision', 'gemini-3.8-flash', 'gemini-2.5-flash', true),
    DEFAULT_DIRECT_GEMINI_VISION_MODEL,
  );
  assert.equal(
    resolveAutoSmartGeminiModel('reasoning', 'gemini-3.8-flash', 'gemini-helium', true),
    'gemini-helium',
  );
  assert.equal(
    resolveAutoSmartGeminiModel('routine', 'gemini-3.8-flash', 'gemini-helium', true),
    DEFAULT_DIRECT_GEMINI_MODEL,
  );
  assert.equal(
    resolveAutoSmartGeminiModel('chat', 'gemini-3.8-flash', 'gemini-helium', true),
    'gemini-3.8-flash',
  );
});

test('resolveAutoSmartGeminiModel respects autoSmartRouting=false by sticking to selected chat/vision model', () => {
  assert.equal(
    resolveAutoSmartGeminiModel('voice_reply', 'gemini-3.8-flash', 'gemini-helium', false),
    'gemini-3.8-flash',
  );
  assert.equal(
    resolveAutoSmartGeminiModel('screen_vision', 'gemini-3.8-flash', 'gemini-4-hydrogen', false),
    'gemini-4-hydrogen',
  );
});

test('normalizeDirectGeminiModel and buildDirectGeminiEndpoint strip redundant models/ prefixes', () => {
  assert.equal(normalizeDirectGeminiModel('models/gemini-4-hydrogen'), 'gemini-4-hydrogen');
  assert.equal(
    buildDirectGeminiEndpoint('models/models/gemini-helium', 'abc 123'),
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-helium:generateContent?key=abc%20123',
  );
  assert.match(formatGeminiModelLabel('gemini-3.5-flash-lite'), /Ultra-Fast/i);
});
