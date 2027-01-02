/**
 * Real mount test (jsdom) for the CHRONOS wall-clock behaviour.
 *
 * These cases reproduce the user-reported bug: seed localStorage with an anchor that
 * was created *before* the component existed — the equivalent of closing the app or
 * rebooting the phone mid-count — then mount the shipped suite and assert the UI shows
 * the true elapsed/remaining time instead of a fresh default.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { CHRONOS_TIME_KEYS } from '../utils/timekeeping';

// ── environment must exist before react-dom and the suite are imported ──
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'https://localhost/',
  pretendToBeVisual: true,
});
const g = globalThis as unknown as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
Object.defineProperty(g, 'navigator', {
  value: dom.window.navigator,
  configurable: true,
  writable: true,
});
g.localStorage = dom.window.localStorage;
g.requestAnimationFrame = (cb: FrameRequestCallback) => dom.window.setTimeout(() => cb(Date.now()), 16);
g.cancelAnimationFrame = (id: number) => dom.window.clearTimeout(id);
g.IS_REACT_ACT_ENVIRONMENT = true;

let mounted: Root | null = null;

// jsdom's visual mode keeps its own frame loop; close it so the runner can exit.
after(() => {
  dom.window.close();
});

async function mountSuite(props: Record<string, unknown>): Promise<string> {
  const { ChronosQuantumSuite } = await import('./ChronosQuantumSuite');
  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);
  await act(async () => {
    mounted = createRoot(container);
    mounted.render(createElement(ChronosQuantumSuite, props));
  });
  return container.textContent ?? '';
}

async function unmount(): Promise<void> {
  const root = mounted;
  mounted = null;
  if (root) {
    await act(async () => {
      root.unmount();
    });
  }
  for (const node of Array.from(dom.window.document.body.children)) node.remove();
  dom.window.localStorage.clear();
}

test('timer restored after an app close shows real remaining time, not a fresh 5:00', async () => {
  const now = Date.now();
  // started earlier, 300s duration, 100s of that already spent while the app was closed
  dom.window.localStorage.setItem(
    CHRONOS_TIME_KEYS.timer,
    JSON.stringify({
      running: true,
      endsAtMs: now + 200_000,
      pausedRemainingMs: 300_000,
      durationMs: 300_000,
      finished: false,
    }),
  );

  const text = await mountSuite({ initialModule: 'chronos', initialChronosTab: 'timer' });
  assert.match(text ?? '', /03:(19|20)/, `expected ~3:20 remaining, header was: ${text.slice(0, 400)}`);
  assert.ok(
    dom.window.document.querySelector('[data-testid="audio-row-timer"]'),
    'the Timer tab must expose its own independent ringtone controls',
  );
  assert.ok(dom.window.document.querySelector('[data-testid="audio-volume-timer"]'));
  assert.doesNotMatch(text ?? '', /05:00/, 'a restored timer must not reset to the default duration');
  await unmount();
});

test('a timer whose moment passed while the phone was off lands as finished', async () => {
  const now = Date.now();
  dom.window.localStorage.setItem(
    CHRONOS_TIME_KEYS.timer,
    JSON.stringify({
      running: true,
      endsAtMs: now - 45_000, // expired 45s ago
      pausedRemainingMs: 60_000,
      durationMs: 60_000,
      finished: false,
    }),
  );

  const text = await mountSuite({ initialModule: 'chronos', initialChronosTab: 'timer' });
  assert.match(text ?? '', /00:00/, 'expired countdown must show zero');
  assert.match(text ?? '', /Completed|Dismiss|Time'?s up|Alarm/i, 'the finished alert must be presented');
  await unmount();
});

test('stopwatch resumed after a reboot keeps counting the hours that really passed', async () => {
  const now = Date.now();
  dom.window.localStorage.setItem(
    CHRONOS_TIME_KEYS.stopwatch,
    JSON.stringify({ running: true, startedAtMs: now - 3_600_000, accumulatedMs: 0 }),
  );
  dom.window.localStorage.setItem(
    CHRONOS_TIME_KEYS.stopwatchLaps,
    JSON.stringify([{ id: 'lap_1', index: 1, splitMs: 5_000, totalMs: 5_000 }]),
  );

  const text = await mountSuite({ initialModule: 'chronos', initialChronosTab: 'stopwatch' });
  assert.match(text ?? '', /01:00:00/, `expected 1h of real elapsed time, got: ${(text ?? '').slice(0, 400)}`);
  assert.match(text ?? '', /#01/, 'persisted laps must still be listed');
  await unmount();
});

test('launching QUANTUM gives a calculator-only app with no CHRONOS clock tabs', async () => {
  const text = await mountSuite({ initialModule: 'quantum' });
  assert.doesNotMatch(text ?? '', /World Clock/, 'clock tabs must not leak into QUANTUM');
  assert.doesNotMatch(text ?? '', /Stopwatch/);
  assert.match(text ?? '', /QUANTUM/, 'the app labels itself as QUANTUM');
  await unmount();
});

test('launching CHRONOS keeps the clock tabs and labels itself as the clock app', async () => {
  const text = await mountSuite({ initialModule: 'chronos', initialChronosTab: 'clock' });
  assert.match(text ?? '', /World Clock/);
  assert.match(text ?? '', /Alarms/);
  assert.match(text ?? '', /CHRONOS/);
  await unmount();
});

test('an alarm whose time passed while the phone was off rings on reopen', async () => {
  const now = Date.now();
  // one alarm, enabled, and the app-recorded firing instant is 3 minutes in the past
  dom.window.localStorage.setItem(
    'jarvis_cq_alarms_v1',
    JSON.stringify([
      {
        id: 'alarm_test_catchup',
        hour: new Date(now).getHours(),
        minute: new Date(now).getMinutes(),
        label: 'Wake up',
        days: [],
        tone: 'pulse',
        enabled: true,
      },
    ]),
  );
  dom.window.localStorage.setItem(
    CHRONOS_TIME_KEYS.alarmFire,
    JSON.stringify({ alarm_test_catchup: now - 3 * 60_000 }),
  );

  const text = await mountSuite({ initialModule: 'chronos', initialChronosTab: 'alarms' });
  assert.match(text ?? '', /Wake up/, 'the catch-up alarm must be surfaced to the user');
  const overlay = dom.window.document.querySelector('[data-testid="cq-alarm-overlay"]');
  assert.ok(overlay, 'the ringing overlay must be mounted, not just a toast');
  await unmount();
});

test('the gear opens the Chronos settings sheet with the new audio controls', async () => {
  const text = await mountSuite({ initialModule: 'chronos', initialChronosTab: 'clock' });
  assert.match(text ?? '', /⚙|Settings/, 'a settings affordance must be in the header');
  const btn = dom.window.document.querySelector('[data-testid="cq-settings-btn"]');
  assert.ok(btn, 'gear button must exist next to FX');
  await act(async () => {
    (btn as unknown as { click(): void }).click();
  });
  const sheet = dom.window.document.querySelector('[data-testid="cq-settings-sheet"]');
  assert.ok(sheet, 'settings sheet must open');
  assert.ok(dom.window.document.querySelector('[data-testid="audio-row-alarm"]'), 'alarm ringtone row inside the sheet');
  assert.ok(dom.window.document.querySelector('[data-testid="audio-row-timer"]'), 'timer ringtone row inside the sheet');
  assert.ok(dom.window.document.querySelector('[data-testid="cq-silence-alarms"]'), 'explicit silence-alarms switch');
  await unmount();
});

test('FX mute no longer silences a firing alarm', async () => {
  // legacy pref: the old 🔇 gate muted everything, alarms included
  dom.window.localStorage.setItem('jarvis_cq_prefs_v1', JSON.stringify({ soundMuted: true }));
  const now = Date.now();
  dom.window.localStorage.setItem(
    'jarvis_cq_alarms_v1',
    JSON.stringify([
      { id: 'alarm_mute_check', hour: new Date(now).getHours(), minute: new Date(now).getMinutes(), label: 'Fajr', days: [], tone: 'chime', enabled: true },
    ]),
  );
  dom.window.localStorage.setItem(CHRONOS_TIME_KEYS.alarmFire, JSON.stringify({ alarm_mute_check: now - 90_000 }));

  const { soundEngine } = await import('./soundEngine');
  const text = await mountSuite({ initialModule: 'chronos', initialChronosTab: 'alarms' });
  assert.equal(soundEngine.isAlarmSilenced(), false, 'UI FX mute must not silence alarms');
  assert.match(text ?? '', /Fajr/, 'the alarm must still fire with FX muted');
  assert.ok(dom.window.document.querySelector('[data-testid="cq-alarm-overlay"]'));
  await unmount();
});
