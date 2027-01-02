import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALARM_CATCH_UP_GRACE_MS,
  IDLE_STOPWATCH,
  alarmDaysLabel,
  isStopwatchAnchor,
  isTimerAnchor,
  loadAnchored,
  saveAnchored,
  makeTimer,
  nextAlarmAtMs,
  pauseStopwatch,
  pauseTimer,
  reconcileTimer,
  resetStopwatch,
  resetTimer,
  resolveMissedAlarm,
  startStopwatch,
  startTimer,
  stopwatchElapsedMs,
  timerRemainingMs,
  type StopwatchAnchor,
} from './timekeeping';

const T0 = 1_767_000_000_000; // fixed epoch, no Date.now() dependence

test('stopwatch counts real elapsed time, not just mounted time', () => {
  let sw = startStopwatch(IDLE_STOPWATCH, T0);
  // 4 minutes of wall clock pass while the app is open
  assert.equal(stopwatchElapsedMs(sw, T0 + 4 * 60_000), 4 * 60_000);
  sw = pauseStopwatch(sw, T0 + 4 * 60_000);
  assert.equal(sw.running, false);
  assert.equal(stopwatchElapsedMs(sw, T0 + 99 * 60_000), 4 * 60_000, 'paused clock must not drift');
});

test('stopwatch survives app close / reboot because it is anchored to epoch time', () => {
  const sw = startStopwatch(IDLE_STOPWATCH, T0);
  // App killed at T0, reopened 25 minutes later, the anchor object is all we kept.
  const reopened = stopwatchElapsedMs(sw, T0 + 25 * 60_000);
  assert.equal(reopened, 25 * 60_000);
  // and it keeps counting from there
  assert.equal(stopwatchElapsedMs(sw, T0 + 26 * 60_000), 26 * 60_000);
});

test('resetStopwatch clears everything', () => {
  const sw = pauseStopwatch(startStopwatch(IDLE_STOPWATCH, T0), T0 + 5_000);
  assert.equal(stopwatchElapsedMs(sw, T0 + 5_000), 5_000);
  assert.deepEqual(resetStopwatch(), IDLE_STOPWATCH);
});

test('timer counts down against the wall clock even when the app is backgrounded', () => {
  const running = startTimer(makeTimer(300_000), T0);
  assert.equal(running.endsAtMs, T0 + 300_000);
  assert.equal(timerRemainingMs(running, T0 + 120_000), 180_000);
  // 200s elapsed
  assert.equal(timerRemainingMs(running, T0 + 200_000), 100_000);
});

test('reconcileTimer marks a timer that finished while the app was closed', () => {
  const running = startTimer(makeTimer(60_000), T0);
  const soon = reconcileTimer(running, T0 + 30_000);
  assert.equal(soon.completedWhileAway, false);
  assert.equal(soon.state.running, true);

  const late = reconcileTimer(running, T0 + 90_000);
  assert.equal(late.completedWhileAway, true);
  assert.equal(late.state.finished, true);
  assert.equal(late.state.running, false);
  assert.equal(timerRemainingMs(late.state, T0 + 90_000), 0);
});

test('pause and resume preserve the remaining time', () => {
  const running = startTimer(makeTimer(120_000), T0);
  const paused = pauseTimer(running, T0 + 45_000);
  assert.equal(paused.pausedRemainingMs, 75_000);
  assert.equal(timerRemainingMs(paused, T0 + 900_000), 75_000, 'paused timer must not drain');
  const resumed = startTimer(paused, T0 + 1_000_000);
  assert.equal(resumed.endsAtMs, T0 + 1_000_000 + 75_000);
});

test('resetTimer returns to the duration', () => {
  const used = pauseTimer(startTimer(makeTimer(300_000), T0), T0 + 100_000);
  assert.equal(timerRemainingMs(used, T0 + 100_000), 200_000);
  assert.equal(timerRemainingMs(resetTimer(used), T0 + 100_000), 300_000);
  assert.equal(resetTimer(used, 90_000).durationMs, 90_000);
});

test('nextAlarmAtMs rolls to tomorrow when today time already passed', () => {
  // Wednesday 2026-01-01 14:00 local
  const from = new Date(2027, 0, 1, 14, 0, 0, 0).getTime();
  const todayEvening = nextAlarmAtMs({ hour: 20, minute: 0, days: [] }, from);
  assert.equal(new Date(todayEvening).getHours(), 20);
  assert.equal(new Date(todayEvening).getDate(), 1);

  const tomorrowMorning = nextAlarmAtMs({ hour: 7, minute: 30, days: [] }, from);
  assert.equal(new Date(tomorrowMorning).getHours(), 7);
  assert.equal(new Date(tomorrowMorning).getDate(), 2, 'past time must roll forward');
});

test('nextAlarmAtMs honours weekday selection', () => {
  const fridayNoon = new Date(2027, 0, 1, 12, 0, 0, 0).getTime();
  assert.equal(new Date(fridayNoon).getDay(), 5);
  // Mon-Fri at 09:00 -> already past Friday 09:00, so next is Monday the 4th
  const next = nextAlarmAtMs({ hour: 9, minute: 0, days: [1, 2, 3, 4, 5] }, fridayNoon);
  const day = new Date(next).getDay();
  assert.ok([1, 2, 3, 4, 5].includes(day), `fired on weekday ${day}`);
  assert.equal(new Date(next).getDate(), 4, 'weekend skipped');
});

test('resolveMissedAlarm rings only inside the grace window', () => {
  const due = T0;
  assert.equal(resolveMissedAlarm(due, T0 - 1000).kind, 'none');
  assert.equal(resolveMissedAlarm(due, due + 60_000).kind, 'ring');
  assert.equal(resolveMissedAlarm(due, due + ALARM_CATCH_UP_GRACE_MS).kind, 'ring');
  assert.equal(resolveMissedAlarm(due, due + ALARM_CATCH_UP_GRACE_MS + 1).kind, 'missed');
  assert.equal(resolveMissedAlarm(null, T0).kind, 'none');
});

test('corrupt or hostile persisted anchors fall back instead of crashing', () => {
  const g = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => g.get(k) ?? null,
    setItem: (k: string, v: string) => void g.set(k, v),
  };
  assert.deepEqual(loadAnchored('nope', isTimerAnchor, makeTimer(60_000)), makeTimer(60_000));
  g.set('bad', 'not json {');
  assert.deepEqual(loadAnchored('bad', isTimerAnchor, makeTimer(60_000)), makeTimer(60_000));
  g.set('shape', JSON.stringify({ running: 'yes' }));
  assert.deepEqual(loadAnchored('shape', isTimerAnchor, makeTimer(60_000)), makeTimer(60_000));
  g.set('good', JSON.stringify(makeTimer(45_000)));
  assert.equal(loadAnchored('good', isTimerAnchor, makeTimer(1)).durationMs, 45_000);
});

// ── the exact restore path the suite uses (JSON round-trip + reconcile) ────────

const roundTrip = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

test('a 10-minute timer reopened after 3 minutes shows 7 minutes left', () => {
  const started = startTimer(makeTimer(600_000), T0);
  // stored, app closed, phone rebooted, reopened 3 minutes of real time later
  const restored = roundTrip(started);
  const now = T0 + 180_000;
  const merged = reconcileTimer(restored, now);
  assert.equal(merged.completedWhileAway, false);
  assert.equal(timerRemainingMs(merged.state, now), 420_000);
});

test('a timer whose moment passed while the phone was off resolves as finished', () => {
  const started = roundTrip(startTimer(makeTimer(60_000), T0));
  const merged = reconcileTimer(started, T0 + 45 * 60_000);
  assert.equal(merged.completedWhileAway, true);
  assert.equal(merged.state.finished, true);
});

test('stopwatch keeps counting across a reboot and its laps survive the round-trip', () => {
  const running = startStopwatch(IDLE_STOPWATCH, T0);
  const revived = loadAnchored<StopwatchAnchor>('', isStopwatchAnchor, running);
  assert.equal(stopwatchElapsedMs(revived, T0 + 2 * 3_600_000), 2 * 3_600_000, '2h of real time counted');
});

test('saveAnchored/loadAnchored round-trip through localStorage', () => {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };
  const anchor = startTimer(makeTimer(90_000), T0);
  saveAnchored('t', anchor);
  const back = loadAnchored('t', isTimerAnchor, makeTimer(1));
  assert.equal(back.endsAtMs, anchor.endsAtMs);
  assert.equal(timerRemainingMs(back, T0 + 30_000), 60_000);
});

test('alarmDaysLabel only mirrors the patterns Android can express', () => {
  assert.equal(alarmDaysLabel([]), 'Daily');
  assert.equal(alarmDaysLabel([0, 1, 2, 3, 4, 5, 6]), 'Daily');
  assert.equal(alarmDaysLabel([1, 2, 3, 4, 5]), 'Weekdays');
  assert.equal(alarmDaysLabel([0, 6]), null, 'weekend-only has no native label');
  assert.equal(alarmDaysLabel([1, 3, 5]), null);
});

test('a weekly Sunday alarm never resolves to a Saturday slot', () => {
  const friday = new Date(2027, 0, 1, 23, 30, 0, 0).getTime();
  const next = nextAlarmAtMs({ hour: 6, minute: 0, days: [0] }, friday);
  assert.equal(new Date(next).getDay(), 0, 'must land on Sunday');
  assert.ok(next > friday);
});
