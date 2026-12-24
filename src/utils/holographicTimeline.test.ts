import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARC_REACTOR_IMAGE_URL,
  BOOT_INTRO_VIDEO_URL,
  INTRO_POSTER_URL,
  INTRO_SESSION_PLAYED_KEY,
  SEARCH_SHATTER_VIDEO_URL,
  formatSearchResultItems,
  getSearchVfxMeta,
  hasIntroPlayedThisSession,
  markIntroPlayedThisSession,
  resolveSearchVfxPhase,
} from './holographicTimeline';

test('video and photorealistic image asset constants point to bundled public assets', () => {
  assert.equal(
    BOOT_INTRO_VIDEO_URL,
    '/assets/aistudio/Arc_Reactor_igniting_plasma_core_307c9b53_4ca8ea6b.mp4',
  );
  assert.equal(
    SEARCH_SHATTER_VIDEO_URL,
    '/assets/aistudio/Arc_reactor_powers_circuit_bar_7ed09872_c9bfb69e.mp4',
  );
  assert.equal(INTRO_POSTER_URL, '/assets/jarvis/intro-poster.jpg');
  assert.equal(ARC_REACTOR_IMAGE_URL, '/assets/jarvis/arc-reactor.png');
});

test('hasIntroPlayedThisSession and markIntroPlayedThisSession persist per session', () => {
  const store = new Map<string, string>();
  const original = (globalThis as { sessionStorage?: Storage }).sessionStorage;
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: () => null,
    length: 0,
  } as Storage;

  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: mockStorage,
  });

  try {
    assert.equal(hasIntroPlayedThisSession(), false);
    markIntroPlayedThisSession();
    assert.equal(store.get(INTRO_SESSION_PLAYED_KEY), 'true');
    assert.equal(hasIntroPlayedThisSession(), true);
  } finally {
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: original,
    });
  }
});

test('resolveSearchVfxPhase maps exact Video 2 timeline boundaries (0-2.5, 2.5-4.0, 4.0-6.5, 6.5-10.0)', () => {
  assert.equal(resolveSearchVfxPhase(0, false), 'idle');
  assert.equal(resolveSearchVfxPhase(3.2, false), 'idle');

  assert.equal(resolveSearchVfxPhase(-1, true), 'charging');
  assert.equal(resolveSearchVfxPhase(0.0, true), 'charging');
  assert.equal(resolveSearchVfxPhase(2.49, true), 'charging');

  assert.equal(resolveSearchVfxPhase(2.5, true), 'shattering');
  assert.equal(resolveSearchVfxPhase(3.99, true), 'shattering');

  assert.equal(resolveSearchVfxPhase(4.0, true), 'result_docked');
  assert.equal(resolveSearchVfxPhase(6.49, true), 'result_docked');

  assert.equal(resolveSearchVfxPhase(6.5, true), 'reassembling');
  assert.equal(resolveSearchVfxPhase(9.99, true), 'reassembling');

  assert.equal(resolveSearchVfxPhase(10.0, true), 'idle');
  assert.equal(resolveSearchVfxPhase(12.5, true), 'idle');
});

test('getSearchVfxMeta drives bar visibility, shatter flash, result panel, and docked mini reactor', () => {
  const charging = getSearchVfxMeta('charging');
  assert.equal(charging.label, 'TRANSMITTING...');
  assert.equal(charging.showBar, true);
  assert.equal(charging.showResultPanel, false);
  assert.equal(charging.showMiniReactor, false);

  const shattering = getSearchVfxMeta('shattering');
  assert.equal(shattering.showBar, false);
  assert.equal(shattering.showShatterFlash, true);
  assert.equal(shattering.showResultPanel, false);

  const docked = getSearchVfxMeta('result_docked');
  assert.equal(docked.showBar, false);
  assert.equal(docked.showResultPanel, true);
  assert.equal(docked.showMiniReactor, true);

  const reassembling = getSearchVfxMeta('reassembling');
  assert.equal(reassembling.showBar, true);
  assert.equal(reassembling.showResultPanel, true);
  assert.equal(reassembling.showMiniReactor, true);
  assert.ok(reassembling.videoOpacity < docked.videoOpacity);
});

test('formatSearchResultItems parses multi-line replies cleanly with cyan/gold alternating accents', () => {
  const parsed = formatSearchResultItems(
    'Study workspace loaded\n- Physics: 12 numericals ready\n- Math: Venn proofs verified\n- Chemistry: Notes prepared',
  );
  assert.equal(parsed.headline, 'Study workspace loaded');
  assert.equal(parsed.items.length, 3);
  assert.equal(parsed.items[0].title, 'Physics');
  assert.equal(parsed.items[0].accent, 'cyan');
  assert.equal(parsed.items[1].title, 'Math');
  assert.equal(parsed.items[1].accent, 'gold');
  assert.equal(parsed.items[2].title, 'Chemistry');
  assert.equal(parsed.insight, null);
});
