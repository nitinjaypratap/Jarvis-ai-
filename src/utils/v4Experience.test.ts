import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BESTIE_PRESETS,
  GIRLFRIEND_PRESETS,
  QUOTE_TYPO_STYLES,
  V4_OFFLINE_QUOTES,
  VOICE_ENGINES_COMPAT,
  buildSubPresetDirective,
  pickFreshQuote,
  pickNextQuoteTypoStyle,
  shouldPauseAnimations,
  toggleLikedQuoteId,
} from './v4Experience';

test('V4 offline quotes contain no author fields and pickFreshQuote avoids immediate repeat', () => {
  assert.ok(V4_OFFLINE_QUOTES.length >= 12);
  for (const q of V4_OFFLINE_QUOTES) {
    assert.ok(q.id && q.en && q.hi);
    assert.equal('author' in q, false);
  }
  const first = V4_OFFLINE_QUOTES[0];
  const next = pickFreshQuote(V4_OFFLINE_QUOTES, first.id, () => 0);
  assert.notEqual(next.id, first.id);
});

test('pickNextQuoteTypoStyle rotates through bundled styles without immediate repeat', () => {
  assert.ok(QUOTE_TYPO_STYLES.length >= 5);
  const first = QUOTE_TYPO_STYLES[0];
  const next = pickNextQuoteTypoStyle(first.id, () => 0);
  assert.notEqual(next.id, first.id);
});

test('toggleLikedQuoteId likes and unlikes cleanly', () => {
  const step1 = toggleLikedQuoteId([], 'v4_q01');
  assert.equal(step1.liked, true);
  assert.deepEqual(step1.next, ['v4_q01']);

  const step2 = toggleLikedQuoteId(step1.next, 'v4_q01');
  assert.equal(step2.liked, false);
  assert.deepEqual(step2.next, []);
});

test('Girlfriend and Bestie presets each have 5 profiles with honest directives', () => {
  assert.equal(GIRLFRIEND_PRESETS.length, 5);
  assert.equal(BESTIE_PRESETS.length, 5);
  const gfDirective = buildSubPresetDirective(GIRLFRIEND_PRESETS[0]);
  assert.match(gfDirective, /AI companion/i);
  assert.match(gfDirective, /Sweet & Gentle/);
  const bsDirective = buildSubPresetDirective(BESTIE_PRESETS[0]);
  assert.match(bsDirective, /Friendly Bro/);
});

test('VOICE_ENGINES_COMPAT documents ₹0 options honestly', () => {
  assert.ok(VOICE_ENGINES_COMPAT.length >= 4);
  for (const e of VOICE_ENGINES_COMPAT) {
    assert.match(e.cost, /₹0/);
  }
  const xtts = VOICE_ENGINES_COMPAT.find((e) => e.id === 'xtts_v2');
  assert.equal(xtts?.requiresLocalServer, true);
  assert.equal(xtts?.runsInBrowser, false);
});

test('shouldPauseAnimations pauses when hidden or reduced motion is enabled', () => {
  assert.equal(shouldPauseAnimations(true, false), true);
  assert.equal(shouldPauseAnimations(false, true), true);
  assert.equal(shouldPauseAnimations(false, false), false);
});
