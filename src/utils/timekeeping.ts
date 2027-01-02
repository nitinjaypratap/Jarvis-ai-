/**
 * Wall-clock anchored timekeeping for Chronos (stopwatch / timer) and alarms.
 *
 * The previous implementation kept countdowns in component state and advanced them
 * with a `setInterval` / `performance.now()` delta, so a timer only counted down
 * while the suite was mounted: background the app, lock the phone, or reload and
 * the remaining time froze or vanished. Everything here is derived from absolute
 * epoch milliseconds, which makes a session survive reload, backgrounding and reboot.
 *
 * All functions are pure so they can be unit-tested without a DOM.
 */

// ── Stopwatch ────────────────────────────────────────────────────────────────

export interface StopwatchAnchor {
  /** true while counting */
  running: boolean;
  /** epoch ms when the current running leg started, null when paused */
  startedAtMs: number | null;
  /** total ms accumulated by finished legs */
  accumulatedMs: number;
}

export const IDLE_STOPWATCH: StopwatchAnchor = {
  running: false,
  startedAtMs: null,
  accumulatedMs: 0,
};

/** Elapsed ms at `nowMs`. Never negative, and correct even after a reboot. */
export function stopwatchElapsedMs(state: StopwatchAnchor, nowMs: number): number {
  const runningLeg = state.running && state.startedAtMs !== null ? Math.max(0, nowMs - state.startedAtMs) : 0;
  return Math.max(0, state.accumulatedMs + runningLeg);
}

export function startStopwatch(state: StopwatchAnchor, nowMs: number): StopwatchAnchor {
  if (state.running) return state;
  return { running: true, startedAtMs: nowMs, accumulatedMs: state.accumulatedMs };
}

export function pauseStopwatch(state: StopwatchAnchor, nowMs: number): StopwatchAnchor {
  if (!state.running) return state;
  return {
    running: false,
    startedAtMs: null,
    accumulatedMs: stopwatchElapsedMs(state, nowMs),
  };
}

export function resetStopwatch(): StopwatchAnchor {
  return { ...IDLE_STOPWATCH };
}

// ── Countdown timer ──────────────────────────────────────────────────────────

export interface TimerAnchor {
  running: boolean;
  /** absolute epoch ms the timer fires at, null while paused/finished */
  endsAtMs: number | null;
  /** remaining ms captured at the moment of pausing */
  pausedRemainingMs: number;
  /** the originally requested duration, used for the reset/progress ring */
  durationMs: number;
  /** true once the countdown reached zero and has been acknowledged */
  finished: boolean;
}

export function makeTimer(durationMs: number): TimerAnchor {
  return {
    running: false,
    endsAtMs: null,
    pausedRemainingMs: Math.max(0, durationMs),
    durationMs: Math.max(0, durationMs),
    finished: false,
  };
}

/** Remaining ms at `nowMs`; anchored to `endsAtMs` so background time still counts. */
export function timerRemainingMs(state: TimerAnchor, nowMs: number): number {
  if (state.running && state.endsAtMs !== null) return Math.max(0, state.endsAtMs - nowMs);
  return Math.max(0, state.pausedRemainingMs);
}

export function isTimerDue(state: TimerAnchor, nowMs: number): boolean {
  return state.running && state.endsAtMs !== null && nowMs >= state.endsAtMs;
}

/** Start (or resume). Falls back to the paused remainder, then to the duration. */
export function startTimer(state: TimerAnchor, nowMs: number): TimerAnchor {
  if (state.running) return state;
  const seed = state.pausedRemainingMs > 0 ? state.pausedRemainingMs : state.durationMs;
  if (seed <= 0) return { ...state, finished: true, running: false, endsAtMs: null, pausedRemainingMs: 0 };
  return {
    ...state,
    running: true,
    finished: false,
    endsAtMs: nowMs + seed,
    pausedRemainingMs: seed,
  };
}

export function pauseTimer(state: TimerAnchor, nowMs: number): TimerAnchor {
  if (!state.running) return state;
  return {
    ...state,
    running: false,
    endsAtMs: null,
    pausedRemainingMs: timerRemainingMs(state, nowMs),
  };
}

export function resetTimer(state: TimerAnchor, durationMs?: number): TimerAnchor {
  const nextDuration = durationMs !== undefined ? Math.max(0, durationMs) : state.durationMs;
  return makeTimer(nextDuration);
}

/**
 * A timer that was running when the app died must resolve on restore: either it is
 * still counting down, or it completed while we were away.
 */
export function reconcileTimer(state: TimerAnchor, nowMs: number): { state: TimerAnchor; completedWhileAway: boolean } {
  if (!state.running || state.endsAtMs === null) return { state, completedWhileAway: false };
  if (nowMs < state.endsAtMs) return { state, completedWhileAway: false };
  return {
    state: { ...state, running: false, endsAtMs: null, pausedRemainingMs: 0, finished: true },
    completedWhileAway: true,
  };
}

// ── Alarms ───────────────────────────────────────────────────────────────────

/**
 * Grace window for an alarm whose moment passed while the app was closed.
 * Ringing a 07:00 alarm at 14:30 is noise, not a service — outside this window the
 * alarm is reported as missed instead of firing.
 */
export const ALARM_CATCH_UP_GRACE_MS = 10 * 60 * 1000;

/** The next epoch ms at which an alarm should fire, after `fromMs`. */
export function nextAlarmAtMs(
  alarm: { hour: number; minute: number; days: number[] },
  fromMs: number = Date.now(),
): number {
  const base = new Date(fromMs);
  const candidate = new Date(base.getFullYear(), base.getMonth(), base.getDate(), alarm.hour, alarm.minute, 0, 0);
  if (candidate.getTime() > fromMs && (alarm.days.length === 0 || alarm.days.includes(candidate.getDay()))) {
    return candidate.getTime();
  }
  for (let offset = 1; offset <= 8; offset += 1) {
    const day = new Date(candidate.getTime() + offset * 24 * 60 * 60 * 1000);
    if (alarm.days.length === 0 || alarm.days.includes(day.getDay())) return day.getTime();
  }
  return candidate.getTime() + 24 * 60 * 60 * 1000;
}

export type AlarmCatchUp =
  | { kind: 'ring'; dueAtMs: number }
  | { kind: 'missed'; dueAtMs: number }
  | { kind: 'none' };

/**
 * Decide what to do with an alarm at restore time, given the last moment the app
 * was known to be alive.
 */
export function resolveMissedAlarm(
  dueAtMs: number | null | undefined,
  nowMs: number,
  graceMs: number = ALARM_CATCH_UP_GRACE_MS,
): AlarmCatchUp {
  if (!dueAtMs || nowMs < dueAtMs) return { kind: 'none' };
  return nowMs - dueAtMs <= graceMs ? { kind: 'ring', dueAtMs } : { kind: 'missed', dueAtMs };
}

// ── Android AlarmManager bridge ──────────────────────────────────────────────

/**
 * The native scheduler understands only these two day patterns, so a custom weekday
 * selection stays in-app. Returning null means "do not mirror to AlarmManager".
 */
export function alarmDaysLabel(days: number[]): 'Daily' | 'Weekdays' | null {
  if (days.length === 0 || days.length >= 7) return 'Daily';
  const weekdays = [1, 2, 3, 4, 5];
  if (days.length === 5 && weekdays.every((d) => days.includes(d))) return 'Weekdays';
  return null;
}

// ── Persistence ──────────────────────────────────────────────────────────────

export const CHRONOS_TIME_KEYS = {
  stopwatch: 'jarvis_chronos_stopwatch_v2',
  /** lap list, kept beside the anchor so laps survive a reload */
  stopwatchLaps: 'jarvis_chronos_sw_laps_v2',
  timer: 'jarvis_chronos_timer_v2',
  /** per-alarm epoch ms of the next scheduled firing, for catch-up after a close */
  alarmFire: 'jarvis_chronos_alarm_fire_v2',
} as const;

/** Safe JSON load with a shape guard, so a corrupt/partial row cannot crash the suite. */
export function loadAnchored<T>(key: string, validate: (raw: unknown) => boolean, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return validate(parsed) ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

export function saveAnchored(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked — the in-memory anchor still ticks correctly.
  }
}

export function isStopwatchAnchor(raw: unknown): raw is StopwatchAnchor {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Partial<StopwatchAnchor>;
  return typeof s.running === 'boolean' && typeof s.accumulatedMs === 'number';
}

export function isTimerAnchor(raw: unknown): raw is TimerAnchor {
  if (!raw || typeof raw !== 'object') return false;
  const t = raw as Partial<TimerAnchor>;
  return typeof t.running === 'boolean' && typeof t.durationMs === 'number' && typeof t.pausedRemainingMs === 'number';
}
