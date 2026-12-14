import type {
  JarvisActionPlan,
  JarvisAlarm,
  JarvisNote,
  JarvisNotification,
  JarvisTask,
  JarvisWorkflow,
} from '../types/jarvis';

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
  if (lower === WAKE_WORD) {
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
  const period = match[3]?.toLowerCase();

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

export const ALARM_MIN_DURATION_MS = 60_000;
export const ALARM_RING_INTERVAL_MS = 1_500;

export function formatAlarmTime(hour: number, minute: number): string {
  const period = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  const paddedMinute = String(minute).padStart(2, '0');
  return `${displayHour}:${paddedMinute} ${period}`;
}

export function findMatchingAlarm(
  alarms: JarvisAlarm[],
  now: Date,
  lastTriggeredMinuteKey: string,
): { alarm: JarvisAlarm; minuteKey: string } | null {
  const minuteKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}:${now.getMinutes()}`;
  if (lastTriggeredMinuteKey === minuteKey) {
    return null;
  }
  const match = alarms.find(
    (a) => a.enabled && a.hour === now.getHours() && a.minute === now.getMinutes(),
  );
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
  notifications: JarvisNotification[];
  now?: Date;
}

/**
 * Deterministic fast-path intent parser matching the core Python JARVIS command set.
 * Returns null when a request needs full Gemini reasoning (open Q&A, drafting, summarizing, multi-step goals).
 */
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
      resultText: 'How may I assist you?',
      actionType: 'SPEAK_ONLY',
      requiresConfirmation: false,
    };
  }

  if (/^(hello|hi|hey|good morning|good evening|how are you|kya haal hai|kaise ho|namaste)[!.\s]*$/i.test(lower)) {
    const pendingCount = ctx.tasks.filter((t) => !t.completed).length;
    return {
      acknowledgement: 'At your service.',
      intendedAction: 'All core systems are online.',
      resultText: `You have ${pendingCount} pending ${pendingCount === 1 ? 'task' : 'tasks'} today. What would you like to tackle first?`,
      actionType: 'SPEAK_ONLY',
      requiresConfirmation: false,
    };
  }

  if (/(what can you do|help|commands|features|kya kar sakte ho)/i.test(lower)) {
    return {
      acknowledgement: 'Certainly.',
      intendedAction: 'Listing active JARVIS capabilities.',
      resultText:
        'I can manage your tasks, notes, alarms, and reminders; open WhatsApp, YouTube, Gmail, Telegram, or Google; search the web; read notifications; remember preferences; and break large goals into workflows.',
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
      intendedAction: 'Checking system clock.',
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
      intendedAction: 'Checking calendar date.',
      resultText: `Today is ${formatted}.`,
      actionType: 'TELL_DATE',
      requiresConfirmation: false,
    };
  }

  // System Status
  if (/(system status|battery status|computer status|cpu usage|device status)/i.test(lower)) {
    const activeAlarms = ctx.alarms.filter((a) => a.enabled).length;
    return {
      acknowledgement: 'Running diagnostics.',
      intendedAction: 'Inspecting device and workspace telemetry.',
      resultText: `Workspace is operational with ${activeAlarms} active ${activeAlarms === 1 ? 'alarm' : 'alarms'} and ${ctx.tasks.filter((t) => !t.completed).length} pending tasks.`,
      actionType: 'SYSTEM_STATUS',
      requiresConfirmation: false,
    };
  }

  // Destructive actions requiring confirmation
  if (/(shutdown computer|shut down computer|turn off computer|power off)/i.test(lower)) {
    return {
      acknowledgement: 'Hold on.',
      intendedAction: 'System shutdown requires your explicit confirmation.',
      resultText: 'Please confirm or cancel this destructive action.',
      actionType: 'CONFIRM_SHUTDOWN',
      requiresConfirmation: true,
      confirmationPrompt: 'Shutting down will end the active session. Confirm to proceed or cancel to abort.',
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

  // Remember preference
  const prefMatch = command.match(/^(?:remember(?:\s+that)?|save preference)\s+(.+)$/i);
  if (prefMatch && !lower.startsWith('remember that note')) {
    const prefText = prefMatch[1].trim();
    const splitIdx = prefText.indexOf(' is ');
    const key = splitIdx > 0 ? prefText.slice(0, splitIdx).trim() : 'User Preference';
    const value = splitIdx > 0 ? prefText.slice(splitIdx + 4).trim() : prefText;
    return {
      acknowledgement: 'Noted.',
      intendedAction: `Storing preference "${key}".`,
      resultText: `I will remember that ${key} is ${value}.`,
      actionType: 'SAVE_PREFERENCE',
      requiresConfirmation: false,
      payload: { preferenceKey: key, preferenceValue: value },
    };
  }

  // Notes
  for (const prefix of ['make a note ', 'create a note ', 'note down ', 'add note ', 'note ']) {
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

  // Tasks
  for (const prefix of ['add task ', 'add a task ', 'create task ', 'todo ', 'remind me to ']) {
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
        intendedAction: `Adding "${taskText}" to your task list.`,
        resultText: 'Task saved and prioritized for today.',
        actionType: 'ADD_TASK',
        requiresConfirmation: false,
        payload: { taskText },
      };
    }
  }

  if (/(read my tasks|show my tasks|tasks for today|what are my tasks|mere tasks|aaj ke tasks)/i.test(lower)) {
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

  // Alarm
  if (lower.includes('alarm')) {
    const parsed = parseAlarmTime(command);
    if (!parsed) {
      return {
        acknowledgement: 'Ready to schedule.',
        intendedAction: 'Need a valid alarm time.',
        resultText: 'Please specify a time, for example "Set an alarm for 6:00 AM".',
        actionType: 'SPEAK_ONLY',
        requiresConfirmation: false,
      };
    }
    const label = formatAlarmTime(parsed.hour, parsed.minute);
    return {
      acknowledgement: 'Certainly.',
      intendedAction: `Setting an alarm for ${label}.`,
      resultText: 'Alarm is now active.',
      actionType: 'SET_ALARM',
      requiresConfirmation: false,
      payload: {
        alarmHour: parsed.hour,
        alarmMinute: parsed.minute,
        alarmLabel: `Alarm · ${label}`,
      },
    };
  }

  // Workout / Music
  if (lower.includes('play') && (lower.includes('music') || lower.includes('playlist') || lower.includes('workout') || lower.includes('song'))) {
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

  // Notifications (includes real incoming WhatsApp + JARVIS alerts)
  if (/(read notifications|any notifications|check notifications|show notifications|read my notifications|notifications)/i.test(lower)) {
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
    acknowledgement: 'Understood.',
    intendedAction: 'Operating in local device mode while cloud AI is unreachable.',
    resultText: `I heard "${query}". You currently have ${pendingCount} pending tasks and ${ctx.alarms.filter((a) => a.enabled).length} active alarms. You can ask me to set alarms, add tasks or notes, open apps (WhatsApp, YouTube, Gmail), search Google, or check notifications offline.`,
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
