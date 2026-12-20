import type { ChronosAlarm, StopwatchLap } from './types';

export interface ClockTelemetry {
  dayProgressPct: number;
  weekNumber: number;
  dayOfYear: number;
  daysInYear: number;
  utcOffsetLabel: string;
  timeZone: string;
}

export function getDayProgressPercent(date: Date): number {
  const secondsToday =
    date.getHours() * 3600 +
    date.getMinutes() * 60 +
    date.getSeconds() +
    date.getMilliseconds() / 1000;
  return Math.min(100, Math.max(0, (secondsToday / 86400) * 100));
}

export function getIsoWeekNumber(date: Date): number {
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.ceil(((target.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

export function getDayOfYear(date: Date): { dayOfYear: number; daysInYear: number } {
  const start = new Date(date.getFullYear(), 0, 0);
  const diff =
    date.getTime() - start.getTime() + (start.getTimezoneOffset() - date.getTimezoneOffset()) * 60000;
  const dayOfYear = Math.floor(diff / 86400000);
  const year = date.getFullYear();
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return { dayOfYear, daysInYear: isLeap ? 366 : 365 };
}

export function getUtcOffsetLabel(date: Date): string {
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `UTC${sign}${hh}:${mm}`;
}

export function getClockTelemetry(date: Date): ClockTelemetry {
  const { dayOfYear, daysInYear } = getDayOfYear(date);
  let timeZone = 'Local';
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
  } catch {
    timeZone = 'Local';
  }
  return {
    dayProgressPct: getDayProgressPercent(date),
    weekNumber: getIsoWeekNumber(date),
    dayOfYear,
    daysInYear,
    utcOffsetLabel: getUtcOffsetLabel(date),
    timeZone,
  };
}

export function getWorldCitySnapshot(date: Date, timeZone: string): {
  time: string;
  dateLabel: string;
  period: string;
  hour24: number;
  isDaytime: boolean;
  offsetShort: string;
} {
  try {
    const timeParts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const hourRaw = Number(timeParts.find((p) => p.type === 'hour')?.value ?? '0');
    const hour24 = hourRaw === 24 ? 0 : hourRaw;
    const isDaytime = hour24 >= 6 && hour24 < 18;

    const formatted12 = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
    const [timePart, periodPart] = formatted12.split(/\s+/);

    const dateLabel = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).format(date);

    let offsetShort = '';
    try {
      const tzParts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        timeZoneName: 'shortOffset',
      }).formatToParts(date);
      offsetShort = tzParts.find((p) => p.type === 'timeZoneName')?.value ?? '';
    } catch {
      offsetShort = timeZone;
    }

    return {
      time: timePart || formatted12,
      dateLabel,
      period: periodPart || '',
      hour24,
      isDaytime,
      offsetShort,
    };
  } catch {
    return {
      time: '--:--',
      dateLabel: 'Invalid Zone',
      period: '',
      hour24: 0,
      isDaytime: true,
      offsetShort: timeZone,
    };
  }
}

export function formatStopwatchMs(ms: number): {
  hours: string;
  minutes: string;
  seconds: string;
  centiseconds: string;
  full: string;
} {
  const safe = Math.max(0, Math.floor(ms));
  const totalSeconds = Math.floor(safe / 1000);
  const cs = Math.floor((safe % 1000) / 10);
  const s = totalSeconds % 60;
  const m = Math.floor(totalSeconds / 60) % 60;
  const h = Math.floor(totalSeconds / 3600);
  const hours = String(h).padStart(2, '0');
  const minutes = String(m).padStart(2, '0');
  const seconds = String(s).padStart(2, '0');
  const centiseconds = String(cs).padStart(2, '0');
  return {
    hours,
    minutes,
    seconds,
    centiseconds,
    full: h > 0 ? `${hours}:${minutes}:${seconds}.${centiseconds}` : `${minutes}:${seconds}.${centiseconds}`,
  };
}

export function formatCountdownSec(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const hh = String(h).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function analyzeLapExtremes(laps: StopwatchLap[]): {
  fastestId: string | null;
  slowestId: string | null;
} {
  if (laps.length < 2) return { fastestId: null, slowestId: null };
  let fastest = laps[0];
  let slowest = laps[0];
  for (const lap of laps) {
    if (lap.splitMs < fastest.splitMs) fastest = lap;
    if (lap.splitMs > slowest.splitMs) slowest = lap;
  }
  if (fastest.id === slowest.id) return { fastestId: null, slowestId: null };
  return { fastestId: fastest.id, slowestId: slowest.id };
}

export function formatAlarmClockLabel(hour: number, minute: number, use24Hour: boolean): {
  time: string;
  suffix: string;
} {
  const mm = String(minute).padStart(2, '0');
  if (use24Hour) {
    return { time: `${String(hour).padStart(2, '0')}:${mm}`, suffix: '' };
  }
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return { time: `${String(h12).padStart(2, '0')}:${mm}`, suffix };
}

export function shouldAlarmTrigger(alarm: ChronosAlarm, now: Date): boolean {
  if (!alarm.enabled) return false;
  if (alarm.snoozedUntilMs && now.getTime() >= alarm.snoozedUntilMs) {
    return true;
  }
  if (alarm.hour !== now.getHours() || alarm.minute !== now.getMinutes()) {
    return false;
  }
  if (alarm.days.length === 0) return true;
  return alarm.days.includes(now.getDay());
}
