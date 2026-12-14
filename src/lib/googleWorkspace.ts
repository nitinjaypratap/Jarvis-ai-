import type {
  JarvisAlarm,
  JarvisCalendarEvent,
  JarvisTask,
} from '../types/jarvis';
import {
  formatAlarmTime,
  formatEventDateLabel,
  getNextAlarmDate,
  parseAlarmTime,
} from '../utils/jarvisCommands';

const CALENDAR_EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const TASKS_DEFAULT_LIST_URL = 'https://tasks.googleapis.com/tasks/v1/users/@me/lists';
const TASKS_ITEMS_URL = 'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks';

interface GoogleApiErrorBody {
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

async function parseGoogleError(res: Response, serviceName: string): Promise<{ message: string; needsReauth: boolean }> {
  let detail = '';
  try {
    const json = (await res.json()) as GoogleApiErrorBody;
    detail = json?.error?.message || '';
  } catch {
    // Ignore non-JSON body
  }

  if (res.status === 401) {
    return {
      message: `${serviceName} authorization expired (401). Click Sync with Google to reconnect.`,
      needsReauth: true,
    };
  }
  if (res.status === 403) {
    return {
      message:
        detail ||
        `${serviceName} permission missing (403). Reconnect Google Sync and allow ${serviceName} access.`,
      needsReauth: true,
    };
  }
  return {
    message: detail || `${serviceName} request failed (HTTP ${res.status}).`,
    needsReauth: false,
  };
}

export interface GoogleWorkspaceSyncResult {
  ok: boolean;
  calendarEvents: JarvisCalendarEvent[];
  googleTasks: JarvisTask[];
  calendarPermission: 'granted' | 'denied';
  tasksPermission: 'granted' | 'denied';
  needsReauth: boolean;
  error: string | null;
}

export async function syncGoogleCalendarAndTasks(
  accessToken: string,
): Promise<GoogleWorkspaceSyncResult> {
  const now = new Date();
  const oneYearLater = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate(), 23, 59, 59);

  const calUrl = `${CALENDAR_EVENTS_URL}?timeMin=${encodeURIComponent(now.toISOString())}&timeMax=${encodeURIComponent(oneYearLater.toISOString())}&singleEvents=true&orderBy=startTime&maxResults=100`;

  const [calRes, listsRes, tasksRes] = await Promise.all([
    fetch(calUrl, { headers: { Authorization: `Bearer ${accessToken}` } }),
    fetch(TASKS_DEFAULT_LIST_URL, { headers: { Authorization: `Bearer ${accessToken}` } }),
    fetch(`${TASKS_ITEMS_URL}?showCompleted=true&maxResults=100`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
  ]);

  let calendarPermission: 'granted' | 'denied' = 'denied';
  let tasksPermission: 'granted' | 'denied' = 'denied';
  let needsReauth = false;
  const errors: string[] = [];
  const calendarEvents: JarvisCalendarEvent[] = [];
  const googleTasks: JarvisTask[] = [];

  if (calRes.ok) {
    calendarPermission = 'granted';
    const calData = (await calRes.json()) as {
      items?: Array<{
        id?: string;
        summary?: string;
        location?: string;
        description?: string;
        start?: { dateTime?: string; date?: string };
        end?: { dateTime?: string; date?: string };
      }>;
    };
    for (const item of calData.items ?? []) {
      const startIso = item.start?.dateTime || item.start?.date || '';
      const dateIso = startIso.slice(0, 10);
      let timeRange = 'All Day';
      if (item.start?.dateTime && item.end?.dateTime) {
        const s = new Date(item.start.dateTime);
        const e = new Date(item.end.dateTime);
        const sStr = s.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
        const eStr = e.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
        timeRange = `${sStr} – ${eStr}`;
      }
      calendarEvents.push({
        id: `gcal_${item.id || Date.now()}`,
        googleEventId: item.id,
        title: item.summary || 'Google Calendar Event',
        timeRange,
        dateIso: /^\d{4}-\d{2}-\d{2}$/.test(dateIso) ? dateIso : undefined,
        dateLabel: /^\d{4}-\d{2}-\d{2}$/.test(dateIso)
          ? formatEventDateLabel(dateIso)
          : 'Upcoming',
        location: item.location || 'Google Calendar',
        notes: item.description || '',
      });
    }
  } else {
    const parsed = await parseGoogleError(calRes, 'Google Calendar API');
    errors.push(parsed.message);
    needsReauth = needsReauth || parsed.needsReauth;
  }

  if (listsRes.ok && tasksRes.ok) {
    tasksPermission = 'granted';
    const taskData = (await tasksRes.json()) as {
      items?: Array<{
        id?: string;
        title?: string;
        status?: string;
        due?: string;
        updated?: string;
      }>;
    };
    for (const t of taskData.items ?? []) {
      if (!t.title?.trim()) continue;
      const dueDate = t.due ? formatEventDateLabel(t.due.slice(0, 10)) : 'Google Tasks';
      googleTasks.push({
        id: `gtask_${t.id || Date.now()}`,
        text: t.title.trim(),
        completed: t.status === 'completed',
        priority: 'medium',
        dueLabel: dueDate,
        createdAt: t.updated || new Date().toISOString(),
      });
    }
  } else {
    const badRes = !listsRes.ok ? listsRes : tasksRes;
    const parsed = await parseGoogleError(badRes, 'Google Tasks API');
    errors.push(parsed.message);
    needsReauth = needsReauth || parsed.needsReauth;
  }

  return {
    ok: errors.length === 0,
    calendarEvents,
    googleTasks,
    calendarPermission,
    tasksPermission,
    needsReauth,
    error: errors.length > 0 ? errors.join(' ') : null,
  };
}

function buildIsoStartEnd(dateIso: string, timeRange: string): { startIso: string; endIso: string } {
  const baseDate = /^\d{4}-\d{2}-\d{2}$/.test(dateIso)
    ? dateIso
    : new Date().toISOString().slice(0, 10);
  const [y, m, d] = baseDate.split('-').map((n) => Number.parseInt(n, 10));

  const parts = timeRange.split(/[-–]/).map((s) => s.trim());
  const startParsed = parseAlarmTime(parts[0] || '') ?? { hour: 9, minute: 0 };
  const endParsed = parts[1] ? parseAlarmTime(parts[1]) : null;

  const start = new Date(y, m - 1, d, startParsed.hour, startParsed.minute, 0, 0);
  const end = endParsed
    ? new Date(y, m - 1, d, endParsed.hour, endParsed.minute, 0, 0)
    : new Date(start.getTime() + 45 * 60_000);
  if (end.getTime() <= start.getTime()) {
    end.setTime(start.getTime() + 30 * 60_000);
  }
  return {
    startIso: start.toISOString(),
    endIso: end.toISOString(),
  };
}

export async function pushEventToGoogleCalendar(
  accessToken: string,
  event: Pick<JarvisCalendarEvent, 'title' | 'dateIso' | 'timeRange' | 'location' | 'notes'>,
): Promise<{ googleEventId: string }> {
  const { startIso, endIso } = buildIsoStartEnd(
    event.dateIso || new Date().toISOString().slice(0, 10),
    event.timeRange,
  );

  const res = await fetch(CALENDAR_EVENTS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      summary: event.title,
      location: event.location || undefined,
      description: event.notes || 'Synced from JARVIS Productivity Suite',
      start: { dateTime: startIso },
      end: { dateTime: endIso },
    }),
  });

  if (!res.ok) {
    const parsed = await parseGoogleError(res, 'Google Calendar API');
    throw new Error(parsed.message);
  }
  const data = (await res.json()) as { id?: string };
  return { googleEventId: data.id || `gcal_${Date.now()}` };
}

export async function pushAlarmToGoogleCalendar(
  accessToken: string,
  alarm: Pick<JarvisAlarm, 'label' | 'hour' | 'minute' | 'daysLabel'>,
): Promise<{ googleEventId: string }> {
  const start = getNextAlarmDate(alarm.hour, alarm.minute, alarm.daysLabel);
  const end = new Date(start.getTime() + 15 * 60_000);
  const res = await fetch(CALENDAR_EVENTS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      summary: `JARVIS Alarm: ${alarm.label} (${formatAlarmTime(alarm.hour, alarm.minute)})`,
      description: `Alarm repeat: ${alarm.daysLabel}. Synced optionally from JARVIS Clock.`,
      start: { dateTime: start.toISOString() },
      end: { dateTime: end.toISOString() },
      reminders: {
        useDefault: false,
        overrides: [{ method: 'popup', minutes: 0 }],
      },
    }),
  });

  if (!res.ok) {
    const parsed = await parseGoogleError(res, 'Google Calendar API');
    throw new Error(parsed.message);
  }
  const data = (await res.json()) as { id?: string };
  return { googleEventId: data.id || `gcal_alarm_${Date.now()}` };
}

export async function pushTaskToGoogleTasks(
  accessToken: string,
  title: string,
): Promise<{ googleTaskId: string }> {
  const res = await fetch(TASKS_ITEMS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title,
      notes: 'Created from JARVIS To-Do List',
    }),
  });
  if (!res.ok) {
    const parsed = await parseGoogleError(res, 'Google Tasks API');
    throw new Error(parsed.message);
  }
  const data = (await res.json()) as { id?: string };
  return { googleTaskId: data.id || `gtask_${Date.now()}` };
}
