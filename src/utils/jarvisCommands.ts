import type {
  ContactMatch,
  ContactProfile,
  JarvisActionPlan,
  JarvisAlarm,
  JarvisNote,
  JarvisNotification,
  JarvisPreference,
  JarvisTask,
  JarvisTimer,
  JarvisWorkflow,
} from '../types/jarvis';
import { containsSensitiveMemoryContent, inferMemoryCategory } from './jarvisV2Engine';

export const WAKE_WORD = 'jarvis';

export const WEBSITES: Record<string, { label: string; url: string; category: string; description: string }> = {
  google: {
    label: 'Google Search',
    url: 'https://www.google.com',
    category: 'Information',
    description: 'Web search and live lookup',
  },
  youtube: {
    label: 'YouTube',
    url: 'https://www.youtube.com',
    category: 'Media',
    description: 'Video playback and workout playlists',
  },
  gmail: {
    label: 'Gmail',
    url: 'https://mail.google.com',
    category: 'Communication',
    description: 'Inbox and email drafting',
  },
  whatsapp: {
    label: 'WhatsApp Web',
    url: 'https://web.whatsapp.com',
    category: 'Communication',
    description: 'Direct messaging and voice notes',
  },
  telegram: {
    label: 'Telegram Web',
    url: 'https://web.telegram.org',
    category: 'Communication',
    description: 'Encrypted chats and channels',
  },
  outlook: {
    label: 'Outlook',
    url: 'https://outlook.live.com',
    category: 'Communication',
    description: 'Calendar and enterprise mail',
  },
  teams: {
    label: 'Microsoft Teams',
    url: 'https://teams.microsoft.com',
    category: 'Communication',
    description: 'Work meetings and team chat',
  },
  github: {
    label: 'GitHub',
    url: 'https://github.com',
    category: 'Productivity',
    description: 'Repositories and engineering tasks',
  },
};

export function stripWakeWord(rawInput: string): { hadWakeWord: boolean; cleaned: string } {
  const trimmed = rawInput.trim();
  const lower = trimmed.toLowerCase();
  if (lower === WAKE_WORD || lower === 'hey jarvis' || lower === 'ok jarvis' || lower === 'hi jarvis') {
    return { hadWakeWord: true, cleaned: '' };
  }
  const wakeRegex = /^(?:hey\s+|ok\s+|hi\s+)?jarvis[\s,:\-!]*/i;
  if (wakeRegex.test(trimmed)) {
    const stripped = trimmed.replace(wakeRegex, '').trim();
    return { hadWakeWord: true, cleaned: stripped };
  }
  return { hadWakeWord: false, cleaned: trimmed };
}

export function parseAlarmTime(command: string): { hour: number; minute: number } | null {
  const match = command.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!match) return null;

  let hour = Number.parseInt(match[1], 10);
  const minute = Number.parseInt(match[2] ?? '0', 10);
  let period = match[3]?.toLowerCase();

  if (!period) {
    if (/\b(?:shaam|sham|evening|raat|night|dopahar|afternoon)\b/i.test(command)) {
      period = hour === 12 ? 'pm' : 'pm';
    } else if (/\b(?:subah|morning|savere)\b/i.test(command)) {
      period = 'am';
    }
  }

  if (Number.isNaN(hour) || Number.isNaN(minute) || minute < 0 || minute > 59) {
    return null;
  }

  if (period) {
    if (hour < 1 || hour > 12) return null;
    if (period === 'pm' && hour !== 12) hour += 12;
    if (period === 'am' && hour === 12) hour = 0;
  } else if (hour < 0 || hour > 23) {
    return null;
  }

  return { hour, minute };
}

export function parseTimerDurationSeconds(command: string): number | null {
  const match = command.match(/(\d+)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)\b/i);
  if (!match) return null;
  const amount = Number.parseInt(match[1], 10);
  if (Number.isNaN(amount) || amount <= 0) return null;
  const unit = match[2].toLowerCase();
  if (unit.startsWith('h')) return amount * 3600;
  if (unit.startsWith('m')) return amount * 60;
  return amount;
}

export function formatTimerCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const ALARM_MIN_DURATION_MS = 60_000;
export const ALARM_RING_INTERVAL_MS = 1_500;

export function formatAlarmTime(hour: number, minute: number): string {
  const period = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  const paddedMinute = String(minute).padStart(2, '0');
  return `${displayHour}:${paddedMinute} ${period}`;
}

export function formatDigitalTimeInput(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

export function convert12HourTo24Hour(
  hour12: number,
  minute: number,
  period: 'AM' | 'PM',
): { hour: number; minute: number } | null {
  if (
    Number.isNaN(hour12) ||
    Number.isNaN(minute) ||
    hour12 < 1 ||
    hour12 > 12 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  let hour24 = hour12;
  if (period === 'PM' && hour12 !== 12) {
    hour24 = hour12 + 12; // 1–11 PM -> 13–23
  } else if (period === 'PM' && hour12 === 12) {
    hour24 = 12; // 12:00–12:59 PM stays 12:xx
  } else if (period === 'AM' && hour12 === 12) {
    hour24 = 0; // 12:00–12:59 AM -> 00:xx
  }
  return { hour: hour24, minute };
}

export function parseDigitalTimeInput(value: string): { hour: number; minute: number } | null {
  const trimmed = value.trim();
  const ampmMatch = trimmed.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i);
  if (ampmMatch) {
    const h12 = Number.parseInt(ampmMatch[1], 10);
    const min = Number.parseInt(ampmMatch[2] ?? '0', 10);
    const period = ampmMatch[3].toUpperCase() as 'AM' | 'PM';
    return convert12HourTo24Hour(h12, min, period);
  }

  const normalized = trimmed.replace('-', ':');
  const match = normalized.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) {
    const rawDigits = normalized.replace(/[^\d]/g, '');
    if (rawDigits.length === 4) {
      const hour = Number.parseInt(rawDigits.slice(0, 2), 10);
      const minute = Number.parseInt(rawDigits.slice(2, 4), 10);
      if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
        return { hour, minute };
      }
    }
    return null;
  }
  const hour = Number.parseInt(match[1], 10);
  const minute = Number.parseInt(match[2], 10);
  if (Number.isNaN(hour) || Number.isNaN(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }
  return { hour, minute };
}

export function getNextAlarmDate(
  hour: number,
  minute: number,
  daysLabel = 'Daily',
  now: Date = new Date(),
): Date {
  const candidate = new Date(now.getTime());
  candidate.setHours(hour, minute, 0, 0);
  // Schedule for tomorrow if the time already passed today (exact 24h comparison)
  if (candidate.getTime() <= now.getTime()) {
    candidate.setDate(candidate.getDate() + 1);
  }
  const repeat = daysLabel.trim().toLowerCase();
  if (repeat === 'tomorrow') {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, hour, minute, 0, 0);
    return tomorrow;
  }
  if (repeat === 'weekdays') {
    while (candidate.getDay() === 0 || candidate.getDay() === 6) {
      candidate.setDate(candidate.getDate() + 1);
    }
  } else if (repeat === 'weekends') {
    while (candidate.getDay() !== 0 && candidate.getDay() !== 6) {
      candidate.setDate(candidate.getDate() + 1);
    }
  }
  return candidate;
}

export function formatRelativeAlarmCountdown(
  hour: number,
  minute: number,
  daysLabel = 'Daily',
  now: Date = new Date(),
): string {
  const next = getNextAlarmDate(hour, minute, daysLabel, now);
  const diffMs = Math.max(0, next.getTime() - now.getTime());
  const totalMinutes = Math.ceil(diffMs / 60_000);
  if (totalMinutes <= 1) {
    return 'Next alarm in <1m';
  }
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) {
    return `Next alarm in ${days}d ${hours}h ${minutes}m`;
  }
  return `Next alarm in ${hours}h ${minutes}m`;
}

function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getOneYearDateBounds(now: Date = new Date()): { minIso: string; maxIso: string } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate());
  return {
    minIso: toLocalIsoDate(start),
    maxIso: toLocalIsoDate(end),
  };
}

export function formatEventDateLabel(dateIso: string, now: Date = new Date()): string {
  const match = dateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateIso || 'Today';
  const todayIso = toLocalIsoDate(now);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const tomorrowIso = toLocalIsoDate(tomorrow);
  if (dateIso === todayIso) return 'Today';
  if (dateIso === tomorrowIso) return 'Tomorrow';
  const parsed = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return parsed.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatStopwatchTime(elapsedMs: number): string {
  const safeMs = Math.max(0, Math.floor(elapsedMs));
  const totalSeconds = Math.floor(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const centiseconds = Math.floor((safeMs % 1000) / 10);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centiseconds).padStart(2, '0')}`;
}

export function findMatchingAlarm(
  alarms: JarvisAlarm[],
  now: Date,
  lastTriggeredMinuteKey: string,
): { alarm: JarvisAlarm; minuteKey: string } | null {
  const currentHour24 = now.getHours();
  const currentMinute = now.getMinutes();
  const minuteKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${currentHour24}:${currentMinute}`;
  if (lastTriggeredMinuteKey === minuteKey) {
    return null;
  }
  const day = now.getDay();
  const match = alarms.find((a) => {
    if (!a.enabled) return false;
    const repeat = a.daysLabel.trim().toLowerCase();
    if (repeat === 'weekdays' && (day === 0 || day === 6)) {
      return false;
    }
    if (repeat === 'weekends' && day !== 0 && day !== 6) {
      return false;
    }
    return Number(a.hour) === currentHour24 && Number(a.minute) === currentMinute;
  });
  return match ? { alarm: match, minuteKey } : null;
}

export const QUICK_DRAFT_CHIPS = [
  'Confirm deployment window',
  'On my way',
  'Call me',
  'Will check and update',
  'Running 10 mins late',
] as const;

export function normalizeInternationalPhone(rawPhone: string, defaultCountryCode = '+91'): string {
  const trimmed = rawPhone.trim();
  if (!trimmed) return '';

  const hasLeadingPlus = trimmed.startsWith('+');
  let digits = trimmed.replace(/[^\d]/g, '');
  if (!digits) return '';

  if (hasLeadingPlus) {
    return `+${digits}`;
  }

  if (digits.startsWith('00') && digits.length > 4) {
    return `+${digits.slice(2)}`;
  }

  const countryDigits = defaultCountryCode.replace(/[^\d]/g, '') || '91';
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  if (digits.length === 10) {
    return `+${countryDigits}${digits}`;
  }

  if (digits.length === 12 && digits.startsWith(countryDigits)) {
    return `+${digits}`;
  }

  return `+${digits}`;
}

export function extractSpokenPhoneNumber(spokenText: string, defaultCountryCode = '+91'): string | null {
  const wordDigits: Record<string, string> = {
    zero: '0',
    oh: '0',
    one: '1',
    two: '2',
    three: '3',
    four: '4',
    five: '5',
    six: '6',
    seven: '7',
    eight: '8',
    nine: '9',
  };

  let normalizedWords = spokenText.toLowerCase().trim();
  for (const [word, digit] of Object.entries(wordDigits)) {
    normalizedWords = normalizedWords.replace(new RegExp(`\\b${word}\\b`, 'g'), digit);
  }
  const hasPlus = /\bplus\b|\+/i.test(normalizedWords);
  const digitsOnly = normalizedWords.replace(/[^\d]/g, '');
  if (digitsOnly.length < 10) {
    return null;
  }
  return normalizeInternationalPhone(hasPlus ? `+${digitsOnly}` : digitsOnly, defaultCountryCode);
}

export function detectVoiceSendCommand(spokenText: string): {
  isSendCommand: boolean;
  messageBeforeCommand: string;
} {
  const trimmed = spokenText.trim();
  if (!trimmed) {
    return { isSendCommand: false, messageBeforeCommand: '' };
  }
  const sendPattern = /^(.*?)(?:[\s,.!?]+)?(?:please\s+)?(?:send\s+message|send\s+it|send\s+now|send\s+karo|message\s+send\s+karo|bhejo|send)[.!?\s]*$/i;
  const match = trimmed.match(sendPattern);
  if (!match) {
    return { isSendCommand: false, messageBeforeCommand: trimmed };
  }
  return {
    isSendCommand: true,
    messageBeforeCommand: (match[1] ?? '').trim(),
  };
}

export function parseVoiceConfirmationCommand(rawInput: string): 'confirm' | 'cancel' | null {
  const { cleaned } = stripWakeWord(rawInput);
  const normalized = cleaned
    .toLowerCase()
    .replace(/[.!?,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return null;

  if (
    /^(yes|yeah|yup|ok|okay|sure|confirm|confirm it|call|call now|call karo|send|send message|send it|send now|open whatsapp|ha|haan|karo|place call|go ahead)$/i.test(
      normalized,
    )
  ) {
    return 'confirm';
  }

  if (/^(no|nope|cancel|stop|abort|decline|reject|don't|dont|nahi|mat karo)$/i.test(normalized)) {
    return 'cancel';
  }

  return null;
}

/**
 * Anti-misdelivery guard for locally parsed recipients. A spoken body connector
 * ("… Rahul ko bolo ki …") can otherwise be swallowed into the recipient slot and
 * the message delivered to the wrong chat, so anything that looks like a phrase
 * rather than a name is refused and delegated to the cloud model instead.
 */
const RECIPIENT_STOPWORDS = new Set([
  'to',
  'the',
  'a',
  'an',
  'this',
  'that',
  'my',
  'your',
  'his',
  'her',
  'now',
  'please',
  'message',
  'messages',
  'msg',
  'text',
  'whatsapp',
  'telegram',
  'email',
  'sms',
  'and',
  'with',
  'for',
  'about',
  'from',
  'again',
  'later',
  'today',
  'tomorrow',
  'ko',
  'ki',
  'ka',
  'ke',
  'se',
  'me',
  'mein',
  'paro',
  'bolo',
  'bol',
  'bhejo',
  'bhej',
  'bhejna',
  'karo',
  'kar',
  'do',
  'de',
  'dijiye',
  'main',
  'tum',
  'aap',
  'ye',
  'wo',
  'woh',
  'sab',
  'kuch',
  'baat',
  'reply',
  'say',
  'saying',
  'that',
]);

export function isPlausibleRecipient(raw: string): boolean {
  const clean = String(raw ?? '').trim();
  if (clean.length < 2 || clean.length > 40) return false;
  const tokens = clean
    .toLowerCase()
    .replace(/[^a-z0-9+\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0 || tokens.length > 3) return false;
  return !tokens.some((token) => RECIPIENT_STOPWORDS.has(token));
}

export function getContactInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return '?';
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
  }
  const first = words[0];
  if (first.startsWith('+')) {
    return '#';
  }
  return first.slice(0, 2).toUpperCase();
}

export function toContactProfile(match: ContactMatch): ContactProfile {
  const primaryPhone = match.phone ? normalizeInternationalPhone(match.phone) || match.phone : '';
  const phones =
    Array.isArray(match.phones) && match.phones.length > 0
      ? match.phones.map((p) => ({
          number: normalizeInternationalPhone(p.number) || p.number,
          label: p.label,
        }))
      : primaryPhone
        ? [{ number: primaryPhone, label: match.label }]
        : [];

  return {
    name: match.name || primaryPhone || 'Contact',
    label: match.label || phones[0]?.label,
    phones,
    email: match.email,
    photoUri: match.photoUri,
  };
}

export function mergeIncomingNotifications(
  existing: JarvisNotification[],
  incoming: JarvisNotification[],
): JarvisNotification[] {
  const seen = new Set<string>();
  const merged: JarvisNotification[] = [];

  for (const item of [...incoming, ...existing]) {
    const dedupeKey = `${item.id}|${item.app}|${item.sender}|${item.preview}|${item.timeLabel}`;
    const contentKey = `${item.app}|${item.sender}|${item.preview}|${item.timeLabel}`;
    if (seen.has(dedupeKey) || seen.has(contentKey)) continue;
    seen.add(dedupeKey);
    seen.add(contentKey);
    merged.push(item);
  }
  return merged;
}

export function filterInternalNotifications(notifications: JarvisNotification[]): JarvisNotification[] {
  return notifications;
}

export function formatJarvisResponse(plan: Pick<JarvisActionPlan, 'acknowledgement' | 'intendedAction' | 'resultText'>): string {
  const parts = [plan.acknowledgement, plan.intendedAction, plan.resultText]
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.join(' ');
}

export interface LocalContextSnapshot {
  tasks: JarvisTask[];
  notes: JarvisNote[];
  alarms: JarvisAlarm[];
  timers?: JarvisTimer[];
  preferences?: JarvisPreference[];
  notifications: JarvisNotification[];
  now?: Date;
}

export function parseLocalCommand(
  rawCommand: string,
  ctx: LocalContextSnapshot,
): JarvisActionPlan | null {
  const { cleaned } = stripWakeWord(rawCommand);
  const command = cleaned.trim();
  const lower = command.toLowerCase();

  if (!command) {
    return {
      acknowledgement: 'Yes.',
      intendedAction: 'Awaiting your instruction.',
      resultText: 'All systems are ready. How may I assist you?',
      actionType: 'SPEAK_ONLY',
      requiresConfirmation: false,
    };
  }

  if (/^(hello|hi|hey|good morning|good evening|how are you|kya haal hai|kaise ho|namaste)[!.\s]*$/i.test(lower)) {
    const pendingCount = ctx.tasks.filter((t) => !t.completed).length;
    return {
      acknowledgement: 'At your service.',
      intendedAction: 'Checking your active workspace status.',
      resultText: `All systems are online with ${pendingCount} pending ${pendingCount === 1 ? 'task' : 'tasks'} today. What would you like to tackle first?`,
      actionType: 'SPEAK_ONLY',
      requiresConfirmation: false,
    };
  }

  if (/(tum kya kar sakte ho|kya kar sakte ho|aap kya kar sakte)/i.test(lower)) {
    return {
      acknowledgement: '',
      intendedAction: '',
      resultText:
        'Main aapka personal AI assistant hoon. Main coding, research, daily tasks, notes aur device commands mein aapki madad kar sakta hoon.',
      actionType: 'SPEAK_ONLY',
      requiresConfirmation: false,
    };
  }

  if (/(what can you do|commands|features)/i.test(lower) || /^(?:help)[!.\s]*$/i.test(lower)) {
    return {
      acknowledgement: 'Certainly.',
      intendedAction: 'Listing active JARVIS capabilities.',
      resultText:
        'I can help you write and debug code, analyze images, control device features (flashlight, volume, WiFi, Bluetooth), manage tasks, notes, alarms, timers, and personal memory, and run routines like Study Mode or Work Mode.',
      actionType: 'SPEAK_ONLY',
      requiresConfirmation: false,
    };
  }

  // Time & Date
  if (/\b(what time|current time|tell.*time|time is it|kya time|time kya)\b/i.test(lower) || lower === 'time') {
    const now = ctx.now ?? new Date();
    const formatted = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return {
      acknowledgement: 'Certainly.',
      intendedAction: 'Checking the system clock.',
      resultText: `The current time is ${formatted}.`,
      actionType: 'TELL_TIME',
      requiresConfirmation: false,
    };
  }

  if (/\b(what date|today'?s date|what day|current date|aaj ki date|date kya)\b/i.test(lower) || lower === 'date') {
    const now = ctx.now ?? new Date();
    const formatted = now.toLocaleDateString('en-US', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    return {
      acknowledgement: 'Certainly.',
      intendedAction: 'Checking the calendar date.',
      resultText: `Today is ${formatted}.`,
      actionType: 'TELL_DATE',
      requiresConfirmation: false,
    };
  }

  // Safety Rules — Destructive / Financial / Power Actions ALWAYS require explicit confirmation
  if (/(shutdown computer|shut down computer|turn off computer|power off|restart device|reboot device)/i.test(lower)) {
    return {
      acknowledgement: 'Hold on.',
      intendedAction: 'Power control requires explicit confirmation.',
      resultText: 'Please confirm or cancel this power action.',
      actionType: 'CONFIRM_SHUTDOWN',
      requiresConfirmation: true,
      confirmationPrompt: 'Powering down or restarting will end the active session. Confirm to proceed or cancel.',
    };
  }

  if (/(clear all tasks|delete all tasks|remove all tasks)/i.test(lower)) {
    return {
      acknowledgement: 'Understood.',
      intendedAction: 'Clearing your task list is a destructive action.',
      resultText: 'Please confirm before I remove your tasks.',
      actionType: 'CONFIRM_CLEAR_TASKS',
      requiresConfirmation: true,
      confirmationPrompt: 'This will permanently delete all tasks in your list. Confirm to continue.',
    };
  }

  if (/(clear all notes|delete all notes)/i.test(lower)) {
    return {
      acknowledgement: 'Understood.',
      intendedAction: 'Deleting all notes requires confirmation.',
      resultText: 'Please confirm before I erase your saved notes.',
      actionType: 'CONFIRM_CLEAR_NOTES',
      requiresConfirmation: true,
      confirmationPrompt: 'This will permanently delete all saved notes. Confirm to continue.',
    };
  }

  if (/(delete files?|remove files?|format storage|factory reset|remove contacts?|delete contacts?|transfer money|send money|purchase )/i.test(lower)) {
    return {
      acknowledgement: 'Safety check.',
      intendedAction: 'This operation is protected by JARVIS safety rules.',
      resultText: 'Explicit confirmation is required before modifying files, contacts, storage, or financial transactions.',
      actionType: 'CONFIRM_DANGEROUS_ACTION',
      requiresConfirmation: true,
      confirmationPrompt: `Confirmation required for "${command}". Confirm to review restrictions or cancel safely.`,
    };
  }

  // Automation Engine: "start coding mode" / "start work mode"
  if (/(start coding mode|activate coding mode|enable coding mode|coding mode on|coding mode)/i.test(lower)) {
    return {
      acknowledgement: 'Certainly.',
      intendedAction: 'Initiating Coding Mode across VS Code, Chrome, GitHub, Focus Mode, Coding Playlist, Brightness 75%, and Volume 35%.',
      resultText: 'Coding Mode activated.',
      actionType: 'START_CODING_MODE',
      requiresConfirmation: false,
      payload: {
        workflowGoal: 'Coding Mode Sequence',
        workflowSteps: [
          { title: 'Open VS Code', detail: 'Launch primary code editor workspace', agent: 'automation' },
          { title: 'Open Chrome', detail: 'Open developer docs & localhost preview', agent: 'device' },
          { title: 'Open GitHub', detail: 'Sync repository issues and pull requests', agent: 'productivity' },
          { title: 'Enable Focus Mode', detail: 'Silence non-essential alerts during sprint', agent: 'device' },
          { title: 'Play Coding Playlist', detail: 'Queue instrumental focus audio stream', agent: 'automation' },
          { title: 'Set Brightness (75%)', detail: 'Calibrate display luminance for code legibility', agent: 'device' },
          { title: 'Set Volume (35%)', detail: 'Set non-intrusive background audio level', agent: 'device' },
        ],
      },
    };
  }

  // Automation Engine: "start study mode"
  if (/(start study mode|activate study mode|enable study mode|study mode on)/i.test(lower)) {
    return {
      acknowledgement: 'Certainly.',
      intendedAction: 'Initiating Study Mode: opening study tools, checking today’s tasks, and setting focus volume.',
      resultText: 'Study Mode activated.',
      actionType: 'START_STUDY_MODE',
      requiresConfirmation: false,
      payload: {
        workflowGoal: 'Study Mode Sequence',
        workflowSteps: [
          { title: 'Open study apps', detail: 'Open saved notes and browser study workspace', agent: 'productivity' },
          { title: 'Set volume to 25%', detail: 'Lower device volume for distraction-free study', agent: 'device' },
          { title: "Show today's tasks", detail: 'Surface pending study assignments and deadlines', agent: 'productivity' },
          { title: 'Open saved study materials', detail: 'Open your pinned notes and study references', agent: 'memory' },
        ],
      },
    };
  }

  // Automation Engine: "start work mode"
  if (/(start work mode|activate work mode|enable work mode|work mode on)/i.test(lower)) {
    return {
      acknowledgement: 'Certainly.',
      intendedAction: 'Initiating Work Mode automation sequence (Outlook, Teams, Chrome, Mute Notifications, Volume 20%).',
      resultText: 'Work Mode sequence triggered.',
      actionType: 'START_WORK_MODE',
      requiresConfirmation: false,
      payload: {
        workflowGoal: 'Work Mode Sequence',
        workflowSteps: [
          { title: 'Open Outlook', detail: 'Launch Outlook mail and calendar workspace', agent: 'communication' },
          { title: 'Open Microsoft Teams', detail: 'Launch Teams communication hub', agent: 'communication' },
          { title: 'Open Chrome / Google', detail: 'Open primary browser workspace', agent: 'device' },
          { title: 'Disable notifications', detail: 'Silence distracting incoming alerts', agent: 'device' },
          { title: 'Set volume to 20%', detail: 'Lower media audio volume for focused work', agent: 'device' },
        ],
      },
    };
  }

  // Memory: Remember / Yaad Rakhna / Forget
  const rememberThisMatch = command.match(
    /^(?:remember(?:\s+this|\s+that)?|save preference|yaad\s+rakh(?:na|o)(?:\s+ki)?)[\s:,-]*(.*)$/i,
  );
  if (rememberThisMatch && !lower.startsWith('remember that note')) {
    const prefText = rememberThisMatch[1].trim();
    if (!prefText) {
      return {
        acknowledgement: 'Ready.',
        intendedAction: 'Waiting for memory entry.',
        resultText: 'Tell me what you want me to remember in your personal memory.',
        actionType: 'SPEAK_ONLY',
        requiresConfirmation: false,
      };
    }

    let key = 'Saved Memory';
    let value = prefText;
    const hinglishPrefMatch = prefText.match(
      /^(?:mera|meri|mere|my)\s+(favorite\s+\w+|favourite\s+\w+|\w+(?:\s+\w+)?)\s+(.+?)\s+(?:hai|h)$/i,
    );
    const colonSplit = prefText.indexOf(':');
    const isSplit = prefText.toLowerCase().indexOf(' is ');

    if (hinglishPrefMatch) {
      key = hinglishPrefMatch[1].replace(/\s+/g, ' ').trim();
      key = key.charAt(0).toUpperCase() + key.slice(1);
      value = hinglishPrefMatch[2].trim();
    } else if (isSplit > 0) {
      key = prefText.slice(0, isSplit).trim();
      value = prefText.slice(isSplit + 4).trim();
    } else if (colonSplit > 0) {
      key = prefText.slice(0, colonSplit).trim();
      value = prefText.slice(colonSplit + 1).trim();
    }

    const sensitivity = containsSensitiveMemoryContent(key, value);
    if (sensitivity.sensitive) {
      return {
        acknowledgement: 'Safety check.',
        intendedAction: 'Sensitive information cannot be stored automatically without explicit permission.',
        resultText: sensitivity.reason || 'Sensitive information requires explicit confirmation.',
        actionType: 'SAVE_PREFERENCE',
        requiresConfirmation: true,
        confirmationPrompt: `Allow JARVIS to store "${key}"? ${sensitivity.reason || ''}`.trim(),
        payload: {
          preferenceKey: key,
          preferenceValue: value,
          memoryCategory: 'important_info',
        },
      };
    }

    return {
      acknowledgement: 'Certainly.',
      intendedAction: '',
      resultText: "I've saved your preference.",
      actionType: 'SAVE_PREFERENCE',
      requiresConfirmation: false,
      payload: {
        preferenceKey: key,
        preferenceValue: value,
        memoryCategory: inferMemoryCategory(key, value),
      },
    };
  }

  // Natural statements of fact are stored without needing "remember that …":
  //   "my birthday is 5 august"  /  "mera birthday 5 august hai"
  // Action verbs and question words are rejected so this can never hijack a
  // task/alarm/device command.
  const MEMORY_GUARD =
    /\b(add|karo|kar|karna|banao|set|call|dial|message|msg|bhejo|bhej|send|open|kholo|chalao|close|delete|remove|cancel|show|read|list|suno|sunao|dikhao|play|timer|alarm|task|kaam|reminder|note|battery|wifi|hotspot|bluetooth|torch|flashlight)\b|^(?:.*\b)?(kya|kab|kaise|kitna|kitne|kaun|kyun|why|what|when|where|who|how|many|much)\b/i;
  const implicitPrefMatch =
    command.match(/^(?:my|mera|meri|mere)\s+([a-zA-Zऀ-ॿ]{3,20})\s+(?:is\s+(.+)|(.+?)\s+hai)$/i);
  if (implicitPrefMatch && !MEMORY_GUARD.test(lower)) {
    const prefKey = implicitPrefMatch[1].trim();
    const prefValue = (implicitPrefMatch[2] ?? implicitPrefMatch[3] ?? '').trim();
    if (prefKey && prefValue) {
      const key = prefKey.charAt(0).toUpperCase() + prefKey.slice(1);
      const sensitivity = containsSensitiveMemoryContent(key, prefValue);
      return {
        acknowledgement: 'Noted.',
        intendedAction: `Storing "${key}" in long-term memory.`,
        resultText: `Saved ${key}: ${prefValue}.`,
        actionType: 'SAVE_PREFERENCE',
        requiresConfirmation: sensitivity.sensitive,
        confirmationPrompt: sensitivity.sensitive
          ? `Store sensitive information "${key}"? ${sensitivity.reason || ''}`.trim()
          : undefined,
        payload: {
          preferenceKey: key,
          preferenceValue: prefValue,
          memoryCategory: inferMemoryCategory(key, prefValue),
        },
      };
    }
  }

  const forgetMatch = command.match(/^forget(?:\s+this|\s+that|\s+preference|\s+memory)?[\s:,-]*(.*)$/i);
  if (forgetMatch && !lower.startsWith('forget network')) {
    const target = (forgetMatch[1] ?? '').trim();
    return {
      acknowledgement: 'Understood.',
      intendedAction: target
        ? `Removing "${target}" from JARVIS memory.`
        : 'Removing the most recent saved memory entry.',
      resultText: 'Memory cleanup initiated safely.',
      actionType: 'FORGET_MEMORY',
      requiresConfirmation: false,
      payload: { forgetTarget: target || undefined },
    };
  }

  // Active Call Control
  if (/(answer\s+(?:the\s+)?call|pick\s+up\s+(?:the\s+)?call|accept\s+(?:the\s+)?call|receive\s+(?:the\s+)?call|call\s+uthao)/i.test(lower)) {
    return {
      acknowledgement: 'Right away.',
      intendedAction: 'Attempting to answer the incoming call.',
      resultText: 'Answer call command dispatched.',
      actionType: 'CALL_CONTROL',
      requiresConfirmation: false,
      payload: { callControlAction: 'answer' },
    };
  }
  if (
    /^(?:mute|silence)$/i.test(lower) ||
    /\b(?:mute|silence)\s+(?:the\s+|my\s+)?(?:call|mic|microphone|phone)\b/i.test(lower) ||
    /\b(?:call|mic)\s+(?:mute|muted|silent)\b/i.test(lower) ||
    /\bcall\s+chup\s+(?:karo|kar)\b/i.test(lower)
  ) {
    return {
      acknowledgement: 'Right away.',
      intendedAction: 'Muting call microphone.',
      resultText: 'Microphone muted.',
      actionType: 'CALL_CONTROL',
      requiresConfirmation: false,
      payload: { callControlAction: 'mute' },
    };
  }
  if (
    /^(?:unmute)$/i.test(lower) ||
    /\bunmute\s+(?:the\s+|my\s+)?(?:call|mic|microphone|phone)\b/i.test(lower) ||
    /\b(?:call|mic)\s+unmute\b/i.test(lower) ||
    /\bcancel\s+mute\b/i.test(lower)
  ) {
    return {
      acknowledgement: 'Right away.',
      intendedAction: 'Unmuting call microphone.',
      resultText: 'Microphone unmuted.',
      actionType: 'CALL_CONTROL',
      requiresConfirmation: false,
      payload: { callControlAction: 'unmute' },
    };
  }
  if (/(put call on hold|hold call)/i.test(lower)) {
    return {
      acknowledgement: 'Certainly.',
      intendedAction: 'Placing active call on hold.',
      resultText: 'Call placed on hold.',
      actionType: 'CALL_CONTROL',
      requiresConfirmation: false,
      payload: { callControlAction: 'hold' },
    };
  }
  if (/(resume call|take call off hold)/i.test(lower)) {
    return {
      acknowledgement: 'Certainly.',
      intendedAction: 'Resuming held call.',
      resultText: 'Call resumed.',
      actionType: 'CALL_CONTROL',
      requiresConfirmation: false,
      payload: { callControlAction: 'resume' },
    };
  }
  if (/(enable speaker|speaker on|turn speaker on|speakerphone on)/i.test(lower)) {
    return {
      acknowledgement: 'Certainly.',
      intendedAction: 'Enabling speakerphone audio.',
      resultText: 'Speakerphone enabled.',
      actionType: 'CALL_CONTROL',
      requiresConfirmation: false,
      payload: { callControlAction: 'speaker_on' },
    };
  }
  if (/(disable speaker|speaker off|turn speaker off|speakerphone off)/i.test(lower)) {
    return {
      acknowledgement: 'Certainly.',
      intendedAction: 'Disabling speakerphone audio.',
      resultText: 'Speakerphone disabled.',
      actionType: 'CALL_CONTROL',
      requiresConfirmation: false,
      payload: { callControlAction: 'speaker_off' },
    };
  }
  if (/(end\s+(?:the\s+)?call|hang\s+up|disconnect\s+(?:the\s+)?call|cut\s+(?:the\s+)?call|call\s+kato)/i.test(lower)) {
    return {
      acknowledgement: 'Understood.',
      intendedAction: 'Ending active call session.',
      resultText: 'Call session closed.',
      actionType: 'CALL_CONTROL',
      requiresConfirmation: false,
      payload: { callControlAction: 'end' },
    };
  }

  // WhatsApp Calls & Video Calls (Hinglish + English) — ALWAYS require confirmation
  const waHinglishCallMatch = command.match(/whatsapp\s+(?:pe|par|on)\s+(.+?)\s+ko\s+(video\s+)?call(?:\s+karo)?$/i);
  const waCallMatch = command.match(/^(?:(video)\s+)?call\s+(.+?)\s+on\s+whatsapp$/i);
  const waDirectCallMatch = command.match(/^whatsapp\s+(video\s+)?call\s+(.+)$/i);
  if (waHinglishCallMatch || waCallMatch || waDirectCallMatch) {
    const isVideo = Boolean(
      (waHinglishCallMatch && waHinglishCallMatch[2]) ||
      (waCallMatch && waCallMatch[1]) ||
      (waDirectCallMatch && waDirectCallMatch[1]),
    );
    const contactName = (
      waHinglishCallMatch?.[1] ||
      waCallMatch?.[2] ||
      waDirectCallMatch?.[2] ||
      ''
    ).trim();
    const spokenPhone = extractSpokenPhoneNumber(contactName);
    return {
      acknowledgement: 'Certainly.',
      intendedAction: spokenPhone
        ? `Preparing WhatsApp ${isVideo ? 'video ' : ''}call confirmation for ${spokenPhone}.`
        : `Searching contacts for "${contactName}" to confirm WhatsApp ${isVideo ? 'video ' : ''}call.`,
      resultText: 'Please review the contact profile and say Confirm or Cancel.',
      actionType: isVideo ? 'WHATSAPP_VIDEO_CALL' : 'WHATSAPP_CALL',
      requiresConfirmation: true,
      confirmationPrompt: `Confirm WhatsApp ${isVideo ? 'video ' : ''}call to ${spokenPhone || contactName}?`,
      payload: {
        contactQuery: spokenPhone ? undefined : contactName,
        phoneNumber: spokenPhone ?? undefined,
        platform: 'whatsapp',
      },
    };
  }

  // Phone System Call — ALWAYS require confirmation
  const callMatch = command.match(/^(?:please\s+)?call\s+(.+?)(?:\s+karo)?$/i);
  if (callMatch) {
    const target = callMatch[1].trim();
    const spokenPhone = extractSpokenPhoneNumber(target);
    return {
      acknowledgement: 'Certainly.',
      intendedAction: spokenPhone
        ? `Preparing call confirmation for ${spokenPhone}.`
        : `Searching contacts for "${target}".`,
      resultText: 'Please review the contact profile and say Yes, Call, or Confirm.',
      actionType: 'CALL_CONTACT',
      requiresConfirmation: true,
      confirmationPrompt: `Confirm call to ${spokenPhone || target}?`,
      payload: {
        contactQuery: spokenPhone ? undefined : target,
        phoneNumber: spokenPhone ?? undefined,
      },
    };
  }

  // Messaging (WhatsApp / SMS / Telegram / Email) — ALWAYS require confirmation
  const sendBodyMatch =
    command.match(
      /^(?:whatsapp(?:\s+message)?(?:\s+to)?|message|send(?:\s+whatsapp)?(?:\s+message)?(?:\s+to)?)\s+([a-zA-Z0-9 +]+?)\s*[:,-]\s*(.+)$/i,
    ) ??
    // Natural phrasing: "send a message to Rahul saying I am late".
    command.match(
      /^send\s+(?:a\s+|the\s+)?(?:whatsapp\s+|text\s+)?(?:message|msg|text)?\s+to\s+([a-zA-Z0-9 ]+?)\s+(?:saying(?:\s+that)?|that)\s+(.+)$/i,
    ) ??
    // Hinglish with connector: "message Rahul ki main late hoon".
    command.match(
      /^message\s+([a-zA-Z0-9 ]+?)\s+(?:bolo\s+ki|bol\s+ki|ki)\s+(.+)$/i,
    ) ??
    // Hinglish verb-final: "Rahul ko whatsapp bhejo meeting 5 minute me".
    command.match(
      /^(.+?)\s+ko\s+(?:whatsapp\s+|msg\s+|message\s+|sms\s+)?(?:bhejo|bhej\s+(?:do|de)|bhej)\s+(.+)$/i,
    );
  const resolvedSend = sendBodyMatch
    ? {
        recipient: sendBodyMatch[1].replace(/^whatsapp\s+(?:pe|par|on)\s+/i, '').trim(),
        body: sendBodyMatch[2].trim(),
      }
    : null;
  if (resolvedSend && isPlausibleRecipient(resolvedSend.recipient)) {
    const recipient = resolvedSend.recipient;
    const body = resolvedSend.body;
    return {
      acknowledgement: 'Certainly.',
      intendedAction: `Preparing WhatsApp message to ${recipient}.`,
      resultText: 'Please review the contact profile and say Send, Yes, or Confirm.',
      actionType: 'DRAFT_MESSAGE',
      requiresConfirmation: true,
      confirmationPrompt: `Send "${body}" to ${recipient}?`,
      payload: {
        recipient,
        contactQuery: extractSpokenPhoneNumber(recipient) ? undefined : recipient,
        phoneNumber: extractSpokenPhoneNumber(recipient) ?? undefined,
        platform: 'whatsapp',
        messageBody: body,
      },
    };
  }

  const sendWithoutBodyMatch = command.match(
    /^(?:whatsapp\s+(?:message\s+)?(?:to\s+)?|send\s+whatsapp\s+(?:to\s+)?|message\s+)([a-zA-Z0-9 +]{2,40})$/i,
  );
  if (
    sendWithoutBodyMatch &&
    !/^(?:whatsapp|web|status)$/i.test(sendWithoutBodyMatch[1].trim()) &&
    !/\b(?:kholo|open\s+karo|chalao)\b/i.test(sendWithoutBodyMatch[1].trim())
  ) {
    const recipient = sendWithoutBodyMatch[1].trim();
    return {
      acknowledgement: 'Certainly.',
      intendedAction: `Loading contact profile for ${recipient}.`,
      resultText: 'Review the contact profile and say Send or Confirm to open WhatsApp.',
      actionType: 'DRAFT_MESSAGE',
      requiresConfirmation: true,
      confirmationPrompt: `Open WhatsApp chat with ${recipient}?`,
      payload: {
        recipient,
        contactQuery: extractSpokenPhoneNumber(recipient) ? undefined : recipient,
        phoneNumber: extractSpokenPhoneNumber(recipient) ?? undefined,
        platform: 'whatsapp',
        messageBody: '',
      },
    };
  }

  // Device Control: Flashlight
  if (/(flashlight|torch)/i.test(lower)) {
    const turnOn = /\b(on|enable|start|open|jalao)\b/i.test(lower) && !/\b(off|disable|stop|band)\b/i.test(lower);
    const turnOff = /\b(off|disable|stop|band)\b/i.test(lower);
    if (turnOn || turnOff) {
      return {
        acknowledgement: 'Certainly.',
        intendedAction: `${turnOn ? 'Turning on' : 'Turning off'} the flashlight.`,
        resultText: `Flashlight ${turnOn ? 'enabled' : 'disabled'}.`,
        actionType: 'DEVICE_CONTROL',
        requiresConfirmation: false,
        payload: {
          deviceControlTarget: 'flashlight',
          deviceControlAction: turnOn ? 'on' : 'off',
        },
      };
    }
  }

  // Device Control: Volume
  if (/\bvolume\b/i.test(lower)) {
    const pctMatch = lower.match(/(\d{1,3})\s*%?/);
    if (/mute/i.test(lower) && !/unmute/i.test(lower)) {
      return {
        acknowledgement: 'Right away.',
        intendedAction: 'Muting device media volume.',
        resultText: 'Volume muted.',
        actionType: 'DEVICE_CONTROL',
        requiresConfirmation: false,
        payload: { deviceControlTarget: 'volume', deviceControlAction: 'mute', deviceControlValue: '0' },
      };
    }
    if (/unmute/i.test(lower)) {
      return {
        acknowledgement: 'Right away.',
        intendedAction: 'Unmuting device media volume.',
        resultText: 'Volume restored.',
        actionType: 'DEVICE_CONTROL',
        requiresConfirmation: false,
        payload: { deviceControlTarget: 'volume', deviceControlAction: 'unmute' },
      };
    }
    if (/(increase|up|raise|badhao|tez)/i.test(lower)) {
      return {
        acknowledgement: 'Right away.',
        intendedAction: 'Increasing device volume.',
        resultText: 'Volume raised.',
        actionType: 'DEVICE_CONTROL',
        requiresConfirmation: false,
        payload: { deviceControlTarget: 'volume', deviceControlAction: 'up' },
      };
    }
    if (/(decrease|down|lower|reduce|kam)/i.test(lower)) {
      return {
        acknowledgement: 'Right away.',
        intendedAction: 'Decreasing device volume.',
        resultText: 'Volume lowered.',
        actionType: 'DEVICE_CONTROL',
        requiresConfirmation: false,
        payload: { deviceControlTarget: 'volume', deviceControlAction: 'down' },
      };
    }
    if (pctMatch) {
      const val = Math.max(0, Math.min(100, Number.parseInt(pctMatch[1], 10)));
      return {
        acknowledgement: 'Certainly.',
        intendedAction: `Setting device volume to ${val}%.`,
        resultText: `Volume target set to ${val}%.`,
        actionType: 'DEVICE_CONTROL',
        requiresConfirmation: false,
        payload: { deviceControlTarget: 'volume', deviceControlAction: 'set', deviceControlValue: String(val) },
      };
    }
  }

  // Device Control: Notifications / Do Not Disturb
  if (
    /(disable notifications|mute notifications|notifications off|dnd on|dnd mode|do not disturb|enable dnd|turn on dnd|start dnd|silence notifications|pause notifications|stop notifications)/i.test(
      lower,
    ) &&
    !/(?:dnd|disturb)\s+(?:off|disable|band|stop|cancel)/i.test(lower)
  ) {
    return {
      acknowledgement: 'Certainly.',
      intendedAction: 'Silencing non-critical notifications.',
      resultText: 'Notifications paused in JARVIS workspace.',
      actionType: 'DEVICE_CONTROL',
      requiresConfirmation: false,
      payload: { deviceControlTarget: 'notifications', deviceControlAction: 'off' },
    };
  }
  if (
    /(enable notifications|unmute notifications|notifications on|dnd off|do not disturb off|disable dnd|turn off dnd|turn off do not disturb|allow notifications|resume notifications)/i.test(
      lower,
    )
  ) {
    return {
      acknowledgement: 'Certainly.',
      intendedAction: 'Re-enabling incoming notifications.',
      resultText: 'Notifications resumed.',
      actionType: 'DEVICE_CONTROL',
      requiresConfirmation: false,
      payload: { deviceControlTarget: 'notifications', deviceControlAction: 'on' },
    };
  }

  // Hotspot Management
  if (/hotspot/i.test(lower) || /(how many devices are connected|show connected devices|disconnect unknown devices)/i.test(lower)) {
    if (/(how many|status|connected devices|show connected)/i.test(lower)) {
      return {
        acknowledgement: 'Checking.',
        intendedAction: 'Inspecting active hotspot status and connected network interfaces.',
        resultText: 'Gathering hotspot diagnostics.',
        actionType: 'HARDWARE_STATUS',
        requiresConfirmation: false,
        payload: { hardwareTopic: 'hotspot' },
      };
    }
    const turnOn = /\b(on|enable|start|chalu)\b/i.test(lower);
    const turnOff = /\b(off|disable|stop|band)\b/i.test(lower);
    const disconnectUnknown = /disconnect unknown/i.test(lower);
    return {
      acknowledgement: 'Understood.',
      intendedAction: disconnectUnknown
        ? 'Opening Hotspot Settings to review and disconnect unknown devices.'
        : `${turnOn ? 'Enabling' : turnOff ? 'Disabling' : 'Managing'} device hotspot.`,
      resultText: 'Opening Hotspot management.',
      actionType: 'DEVICE_CONTROL',
      requiresConfirmation: false,
      payload: {
        deviceControlTarget: 'hotspot',
        deviceControlAction: disconnectUnknown ? 'open' : turnOn ? 'on' : turnOff ? 'off' : 'status',
      },
    };
  }

  // WiFi Management
  if (/\bwifi\b|\bwi-fi\b|forget network/i.test(lower)) {
    if (/(scan|saved|profiles|signal strength)/i.test(lower)) {
      return {
        acknowledgement: 'Scanning.',
        intendedAction: 'Checking WiFi connection status and opening WiFi controls.',
        resultText: 'Inspecting WiFi network state.',
        actionType: 'HARDWARE_STATUS',
        requiresConfirmation: false,
        payload: { hardwareTopic: 'wifi' },
      };
    }
    const connectMatch = command.match(/(?:connect(?:\s+to)?(?:\s+wifi)?|wifi\s+connect)\s+([a-zA-Z0-9_.\- ]+)/i);
    const forgetNetMatch = command.match(/forget\s+network\s+([a-zA-Z0-9_.\- ]+)/i);
    if (forgetNetMatch) {
      const ssid = forgetNetMatch[1].trim();
      return {
        acknowledgement: 'Understood.',
        intendedAction: `Opening WiFi settings to forget saved network "${ssid}".`,
        resultText: 'Android and OS security require confirming saved WiFi removal in system WiFi settings.',
        actionType: 'DEVICE_CONTROL',
        requiresConfirmation: false,
        payload: { deviceControlTarget: 'wifi', deviceControlAction: 'forget', deviceControlValue: ssid },
      };
    }
    const ssid = connectMatch && !/^karo$/i.test(connectMatch[1].trim()) ? connectMatch[1].trim() : undefined;
    const turnOff = /\b(off|disconnect|disable)\b/i.test(lower);
    return {
      acknowledgement: 'Certainly.',
      intendedAction: ssid
        ? `Preparing WiFi connection to "${ssid}".`
        : turnOff
          ? 'Disconnecting / opening WiFi control panel.'
          : 'Opening WiFi connection panel.',
      resultText: 'Launching WiFi management.',
      actionType: 'DEVICE_CONTROL',
      requiresConfirmation: false,
      payload: {
        deviceControlTarget: 'wifi',
        deviceControlAction: turnOff ? 'disconnect' : 'connect',
        deviceControlValue: ssid,
      },
    };
  }

  // Bluetooth & Brightness & Mobile Data
  if (/bluetooth/i.test(lower)) {
    if (/(how many|connected|devices|list)/i.test(lower)) {
      return {
        acknowledgement: 'Checking.',
        intendedAction: 'Querying paired and connected Bluetooth devices.',
        resultText: 'Reading Bluetooth adapter status.',
        actionType: 'HARDWARE_STATUS',
        requiresConfirmation: false,
        payload: { hardwareTopic: 'bluetooth' },
      };
    }
    const turnOff = /\b(off|disable|band)\b/i.test(lower);
    return {
      acknowledgement: 'Certainly.',
      intendedAction: `${turnOff ? 'Disabling' : 'Opening'} Bluetooth settings.`,
      resultText: 'Launching Bluetooth control.',
      actionType: 'DEVICE_CONTROL',
      requiresConfirmation: false,
      payload: { deviceControlTarget: 'bluetooth', deviceControlAction: turnOff ? 'off' : 'on' },
    };
  }

  if (/brightness/i.test(lower)) {
    const turnDown = /\b(decrease|down|lower|dim|kam)\b/i.test(lower);
    return {
      acknowledgement: 'Certainly.',
      intendedAction: 'Opening display brightness controls.',
      resultText: 'Display brightness panel ready.',
      actionType: 'DEVICE_CONTROL',
      requiresConfirmation: false,
      payload: { deviceControlTarget: 'brightness', deviceControlAction: turnDown ? 'down' : 'up' },
    };
  }

  if (/mobile data/i.test(lower)) {
    const turnOff = /\b(off|disable|band)\b/i.test(lower);
    return {
      acknowledgement: 'Certainly.',
      intendedAction: 'Opening mobile data controls.',
      resultText: 'Mobile data settings opened.',
      actionType: 'DEVICE_CONTROL',
      requiresConfirmation: false,
      payload: { deviceControlTarget: 'mobile_data', deviceControlAction: turnOff ? 'off' : 'on' },
    };
  }

  // Hardware Control & Diagnostics
  if (/(how much battery|battery left|battery status|battery temp)/i.test(lower)) {
    return {
      acknowledgement: 'Checking.',
      intendedAction: 'Reading live battery telemetry.',
      resultText: 'Fetching battery status.',
      actionType: 'HARDWARE_STATUS',
      requiresConfirmation: false,
      payload: { hardwareTopic: 'battery' },
    };
  }

  if (/(cpu temperature|cpu usage|ram usage|memory usage|storage|gpu|usb devices|system status|computer status|device status|hardware)/i.test(lower)) {
    const topic = /usb/i.test(lower)
      ? 'usb'
      : /storage/i.test(lower)
        ? 'storage'
        : /ram|memory/i.test(lower)
          ? 'ram'
          : /gpu/i.test(lower)
            ? 'gpu'
            : /cpu/i.test(lower)
              ? 'cpu'
              : 'all';
    return {
      acknowledgement: 'Running diagnostics.',
      intendedAction: 'Inspecting live device hardware and network telemetry.',
      resultText: 'Hardware diagnostic report ready.',
      actionType: 'HARDWARE_STATUS',
      requiresConfirmation: false,
      payload: { hardwareTopic: topic },
    };
  }

  // Close Application
  if (lower.startsWith('close ')) {
    const appName = command.slice(6).trim();
    return {
      acknowledgement: 'Understood.',
      intendedAction: `Checking if "${appName}" can be closed.`,
      resultText:
        'Mobile Android and browser sandboxes prevent third-party apps from force-closing other apps directly; use Recent Apps on phone or the Desktop Python Companion on PC.',
      actionType: 'CLOSE_APP',
      requiresConfirmation: false,
      payload: { appName },
    };
  }

  // Open JARVIS OS v2 Internal Centers
  const centerNavMatch = lower.match(
    /^(?:open|show|go to)\s+(ai brain|brain center|voice center|contacts|whatsapp center|app centre|app center|commands|hotspot dashboard|hotspot center|wifi center|hardware center|activity center|memory center|memory system|settings center|settings)$/,
  );
  if (centerNavMatch) {
    const label = centerNavMatch[1];
    const targetTab =
      label.includes('brain')
        ? 'brain'
        : label.includes('voice')
          ? 'voice'
          : label.includes('contact')
            ? 'contacts'
            : label.includes('whatsapp') || label.includes('app cent')
              ? 'whatsapp'
              : label === 'commands'
                ? 'commands'
                : label.includes('hotspot') || label.includes('wifi')
                  ? 'connectivity'
                  : label.includes('hardware')
                    ? 'hardware'
                    : label.includes('activity')
                      ? 'activity'
                      : label.includes('memory')
                        ? 'memory'
                        : 'settings';
    return {
      acknowledgement: 'Certainly.',
      intendedAction: `Switching JARVIS viewport to ${label}.`,
      resultText: `Opened ${label}.`,
      actionType: 'NAVIGATE_TAB',
      requiresConfirmation: false,
      payload: { targetTab },
    };
  }

  // Open Website / Installed Phone App (English + Hinglish "<app> kholo/chalao")
  const hinglishOpenMatch = lower.match(/^(.+?)\s+(?:kholo|open karo|chalao)$/);
  if (lower.startsWith('open ') || hinglishOpenMatch) {
    const targetRaw = hinglishOpenMatch ? hinglishOpenMatch[1].trim() : command.slice(5).trim();
    const targetKey = targetRaw.toLowerCase();
    const matchedSite = Object.entries(WEBSITES).find(
      ([key, site]) => key === targetKey || site.label.toLowerCase() === targetKey || targetKey.includes(key),
    );
    if (matchedSite) {
      const [key, site] = matchedSite;
      return {
        acknowledgement: 'Right away.',
        intendedAction: `Opening ${site.label}.`,
        resultText: `Launching ${site.label} now.`,
        actionType: 'OPEN_APP',
        requiresConfirmation: false,
        payload: { appName: key, url: site.url },
      };
    }
    return {
      acknowledgement: 'Right away.',
      intendedAction: `Launching ${targetRaw}.`,
      resultText: `Opening ${targetRaw} now.`,
      actionType: 'OPEN_APP',
      requiresConfirmation: false,
      payload: { appName: targetRaw },
    };
  }

  // Web Search
  for (const prefix of ['search for ', 'google ', 'search ']) {
    if (lower.startsWith(prefix)) {
      const query = command.slice(prefix.length).trim();
      if (!query) {
        return {
          acknowledgement: 'Ready.',
          intendedAction: 'Waiting for search terms.',
          resultText: 'Please tell me what you would like me to search for.',
          actionType: 'SPEAK_ONLY',
          requiresConfirmation: false,
        };
      }
      const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
      return {
        acknowledgement: 'Certainly.',
        intendedAction: `Searching Google for "${query}".`,
        resultText: 'Opening search results now.',
        actionType: 'SEARCH_WEB',
        requiresConfirmation: false,
        payload: { searchQuery: query, url },
      };
    }
  }

  // Notes (English + Hinglish "note likho")
  if (/^note\s+likh(?:o|na)?$/i.test(lower)) {
    return {
      acknowledgement: 'Ready.',
      intendedAction: 'Waiting for note content.',
      resultText: 'Bataiye kya note likhna hai?',
      actionType: 'SPEAK_ONLY',
      requiresConfirmation: false,
    };
  }
  for (const prefix of ['make a note ', 'create a note ', 'note down ', 'add note ', 'note likho ', 'note likhna ', 'note ']) {
    if (lower.startsWith(prefix)) {
      const noteText = command.slice(prefix.length).trim();
      if (!noteText) {
        return {
          acknowledgement: 'Ready.',
          intendedAction: 'Waiting for note content.',
          resultText: 'The note cannot be empty. Tell me what to write down.',
          actionType: 'SPEAK_ONLY',
          requiresConfirmation: false,
        };
      }
      return {
        acknowledgement: 'Got it.',
        intendedAction: 'Saving your note.',
        resultText: `Recorded: "${noteText}".`,
        actionType: 'ADD_NOTE',
        requiresConfirmation: false,
        payload: { noteTitle: noteText.slice(0, 42), noteText },
      };
    }
  }

  if (/(read my notes|show my notes|what are my notes|mere notes)/i.test(lower)) {
    if (ctx.notes.length === 0) {
      return {
        acknowledgement: 'Checked.',
        intendedAction: 'Reading saved notes.',
        resultText: 'You do not have any saved notes yet.',
        actionType: 'READ_NOTES',
        requiresConfirmation: false,
      };
    }
    const recent = ctx.notes.slice(0, 3).map((n, i) => `${i + 1}. ${n.text}`).join(' ');
    return {
      acknowledgement: 'Certainly.',
      intendedAction: `Retrieving your ${ctx.notes.length} saved notes.`,
      resultText: recent,
      actionType: 'READ_NOTES',
      requiresConfirmation: false,
    };
  }

  // Tasks & Reminders & Agenda
  for (const prefix of ['add task ', 'add a task ', 'create task ', 'todo ', 'remind me to ', 'create reminder ']) {
    if (lower.startsWith(prefix)) {
      const taskText = command.slice(prefix.length).trim();
      if (!taskText) {
        return {
          acknowledgement: 'Ready.',
          intendedAction: 'Waiting for task details.',
          resultText: 'Please provide a task description.',
          actionType: 'SPEAK_ONLY',
          requiresConfirmation: false,
        };
      }
      return {
        acknowledgement: 'Certainly.',
        intendedAction: `Adding "${taskText}" to your productivity list.`,
        resultText: 'Task saved and prioritized.',
        actionType: 'ADD_TASK',
        requiresConfirmation: false,
        payload: { taskText },
      };
    }
  }

  // Hinglish task phrasing: "mera ek task add karo office jaana hai",
  // "office jaana ka reminder de do", "mujhe paani peena yaad dilao".
  const hinglishTaskMatch =
    command.match(
      /^(?:mera|meri|mere|mujhe)?\s*(?:ek|ak)?\s*(?:task|kaam|kam|reminder|yaadni)\s+(?:add|daal|dalo|daalo|banao|dale)\s+(?:karo|do|de|dijiye)\s+(.+)$/i,
    ) ??
    command.match(
      /^(.+?)\s+(?:ka|ki|ke)\s+(?:task|kaam|reminder)\s+(?:add\s+)?(?:karo|do|banao)$/i,
    ) ??
    command.match(/^mujhe\s+(.+?)\s+yaad\s+(?:dilao|dila\s*do|karao|karva\s*do)$/i);
  if (hinglishTaskMatch && hinglishTaskMatch[1].trim()) {
    const taskText = hinglishTaskMatch[1].trim();
    return {
      acknowledgement: 'Certainly.',
      intendedAction: `Adding "${taskText}" to your productivity list.`,
      resultText: 'Task saved and prioritized.',
      actionType: 'ADD_TASK',
      requiresConfirmation: false,
      payload: { taskText },
    };
  }

  if (
    /(read my tasks|show my tasks|tasks for today|what are my tasks|mere tasks|aaj ke tasks|today'?s agenda|show agenda|task list|list (?:of )?tasks|mere task kya)/i.test(
      lower,
    )
  ) {
    const pending = ctx.tasks.filter((t) => !t.completed);
    if (pending.length === 0) {
      return {
        acknowledgement: 'All clear.',
        intendedAction: 'Reviewing today’s schedule.',
        resultText: 'You have no pending tasks remaining.',
        actionType: 'READ_TASKS',
        requiresConfirmation: false,
      };
    }
    const summary = pending.slice(0, 5).map((t, i) => `${i + 1}. ${t.text}`).join(' ');
    return {
      acknowledgement: 'Here is your briefing.',
      intendedAction: `You have ${pending.length} pending ${pending.length === 1 ? 'task' : 'tasks'} for today.`,
      resultText: summary,
      actionType: 'READ_TASKS',
      requiresConfirmation: false,
    };
  }

  const completeMatch = lower.match(/(?:complete|finish|done)\s+task\s+(\d+)/);
  if (completeMatch) {
    const taskNumber = Number.parseInt(completeMatch[1], 10);
    const pending = ctx.tasks.filter((t) => !t.completed);
    if (taskNumber < 1 || taskNumber > pending.length) {
      return {
        acknowledgement: 'Let me check.',
        intendedAction: `Looking up task #${taskNumber}.`,
        resultText: `Task #${taskNumber} is not valid. You currently have ${pending.length} pending tasks.`,
        actionType: 'SPEAK_ONLY',
        requiresConfirmation: false,
      };
    }
    return {
      acknowledgement: 'Well done.',
      intendedAction: `Marking task #${taskNumber} ("${pending[taskNumber - 1].text}") as completed.`,
      resultText: `${pending.length - 1} pending tasks remaining.`,
      actionType: 'COMPLETE_TASK',
      requiresConfirmation: false,
      payload: { taskNumber },
    };
  }

  // Timer
  if (/\btimer\b/i.test(lower)) {
    const seconds = parseTimerDurationSeconds(command);
    if (!seconds) {
      return {
        acknowledgement: 'Ready.',
        intendedAction: 'Need a valid timer duration.',
        resultText: 'Please specify a duration, for example "Set a timer for 5 minutes".',
        actionType: 'SPEAK_ONLY',
        requiresConfirmation: false,
      };
    }
    return {
      acknowledgement: 'Certainly.',
      intendedAction: `Starting a ${formatTimerCountdown(seconds)} timer.`,
      resultText: 'Countdown timer is now running.',
      actionType: 'SET_TIMER',
      requiresConfirmation: false,
      payload: {
        timerSeconds: seconds,
        timerLabel: `Timer · ${formatTimerCountdown(seconds)}`,
      },
    };
  }

  // Alarm (English + Hinglish "alarm laga do", "kal subah 7 baje alarm laga do")
  if (lower.includes('alarm')) {
    // List alarms: "show my alarms", "what alarms do I have", "alarm list dekho".
    if (
      /(show|list|read|what are|which|dekh|batao|check|mere|my)\s*(my)?\s*(active)?\s*alarms?/i.test(
        lower,
      ) &&
      !/(delete|remove|cancel|turn off|off|band|silence|snooze)/i.test(lower)
    ) {
      const active = ctx.alarms.filter((a) => a.enabled);
      const summary = active.length
        ? active
            .slice(0, 5)
            .map((a, i) => `${i + 1}. ${a.label} at ${formatAlarmTime(a.hour, a.minute)}`)
            .join(' ')
        : 'No active alarms are scheduled.';
      return {
        acknowledgement: 'Here is your briefing.',
        intendedAction: 'Reading scheduled alarms.',
        resultText:
          active.length === 0
            ? 'No active alarms are scheduled.'
            : `You have ${active.length} active ${active.length === 1 ? 'alarm' : 'alarms'}. ${summary}`,
        actionType: 'READ_ALARMS',
        requiresConfirmation: false,
      };
    }

    // Delete/cancel: "delete the gym alarm", "cancel my 6 am alarm", "alarm band karo".
    if (/(delete|remove|cancel|turn off|disable|band|hatao|delete\s+kar)/i.test(lower)) {
      const parsedTarget = parseAlarmTime(command);
      const labelGuess = command
        .replace(/(delete|remove|cancel|turn off|disable|band|hatao|alarm|kar(?:o|do)?|meri|mera|the|my|please)/gi, '')
        .replace(/[^a-zA-Z0-9 ]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return {
        acknowledgement: 'Right away.',
        intendedAction: 'Removing the requested alarm.',
        resultText: 'Alarm cancelled.',
        actionType: 'REMOVE_ALARM',
        requiresConfirmation: false,
        payload: {
          alarmLabelQuery: labelGuess || undefined,
          alarmHour: parsedTarget?.hour,
          alarmMinute: parsedTarget?.minute,
        },
      };
    }

    const parsed = parseAlarmTime(command);
    if (!parsed) {
      return {
        acknowledgement: 'Ready to schedule.',
        intendedAction: 'Need a valid alarm time.',
        resultText: 'Please specify a time, for example "Set an alarm for 7:00 AM" or "kal subah 7 baje alarm laga do".',
        actionType: 'SPEAK_ONLY',
        requiresConfirmation: false,
      };
    }
    const label = formatAlarmTime(parsed.hour, parsed.minute);
    const shortDisplay =
      parsed.minute === 0
        ? `${parsed.hour % 12 === 0 ? 12 : parsed.hour % 12} ${parsed.hour >= 12 ? 'PM' : 'AM'}`
        : label;
    const isTomorrow = /\b(kal|tomorrow)\b/i.test(lower);
    return {
      acknowledgement: '',
      intendedAction: '',
      resultText: isTomorrow ? `Alarm set for tomorrow at ${shortDisplay}.` : `Alarm set for ${label}.`,
      actionType: 'SET_ALARM',
      requiresConfirmation: false,
      payload: {
        alarmHour: parsed.hour,
        alarmMinute: parsed.minute,
        alarmLabel: `Alarm · ${label}`,
        alarmDaysLabel: isTomorrow ? 'Tomorrow' : 'Daily',
      },
    };
  }

  // Workout / Music (English + Hinglish "song play karo", "gaana bajao")
  if (
    (lower.includes('play') || /\b(chalao|bajao|karo)\b/i.test(lower)) &&
    (lower.includes('music') || lower.includes('playlist') || lower.includes('workout') || lower.includes('song') || lower.includes('gaana'))
  ) {
    const query = lower.includes('workout') ? 'workout music playlist' : 'focus instrumental music';
    return {
      acknowledgement: 'Certainly.',
      intendedAction: 'Opening your media player and starting the playlist.',
      resultText: 'Launching YouTube music playback now.',
      actionType: 'PLAY_MUSIC',
      requiresConfirmation: false,
      payload: {
        searchQuery: query,
        url: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      },
    };
  }

  // Notifications
  if (
    /(read notifications|any notifications|check notifications|show notifications|read my notifications|read unread notifications|read latest messages|notifications|any new messages|new messages|unread messages|latest messages|check (?:my )?messages|whatsapp messages|koi naya message|naye messages)/i.test(
      lower,
    )
  ) {
    const unread = ctx.notifications.filter((n) => n.unread);
    if (unread.length === 0) {
      return {
        acknowledgement: 'Checked.',
        intendedAction: 'Scanning notifications.',
        resultText: 'You have no unread notifications.',
        actionType: 'READ_NOTIFICATIONS',
        requiresConfirmation: false,
      };
    }
    const summary = unread.map((n) => `${n.app} from ${n.sender}: "${n.preview}"`).join(' ');
    return {
      acknowledgement: 'Certainly.',
      intendedAction: `Reading your ${unread.length} unread notifications.`,
      resultText: summary,
      actionType: 'READ_NOTIFICATIONS',
      requiresConfirmation: false,
    };
  }

  return null;
}

export function buildOfflineFallbackPlan(rawCommand: string, ctx: LocalContextSnapshot): JarvisActionPlan {
  const { cleaned } = stripWakeWord(rawCommand);
  const query = cleaned.trim() || rawCommand.trim();
  const pendingCount = ctx.tasks.filter((t) => !t.completed).length;

  return {
    acknowledgement: '',
    intendedAction: '',
    resultText: `Cloud Gemini is currently unreachable. Saved "${query}" (${pendingCount} pending tasks, ${ctx.alarms.filter((a) => a.enabled).length} active alarms). Check your Gemini API key in Settings → AI Brain or your internet connection.`,
    actionType: 'SPEAK_ONLY',
    requiresConfirmation: false,
  };
}

export function advanceWorkflowStep(workflow: JarvisWorkflow): JarvisWorkflow {
  const nextIndex = workflow.steps.findIndex((s) => s.status !== 'completed');
  if (nextIndex === -1) {
    return { ...workflow, status: 'completed' };
  }
  const updatedSteps = workflow.steps.map((step, idx) => {
    if (idx === nextIndex) {
      return { ...step, status: 'completed' as const };
    }
    if (idx === nextIndex + 1 && step.status === 'pending') {
      return { ...step, status: 'running' as const };
    }
    return step;
  });
  const allDone = updatedSteps.every((s) => s.status === 'completed');
  return {
    ...workflow,
    steps: updatedSteps,
    status: allDone ? 'completed' : 'running',
  };
}
