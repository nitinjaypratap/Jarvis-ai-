import { parseAlarmTime, parseTimerDurationSeconds } from './jarvisCommands';

export type ExecutableStepActionType =
  | 'open_app'
  | 'search'
  | 'youtube_search'
  | 'call'
  | 'whatsapp'
  | 'alarm'
  | 'timer'
  | 'brightness'
  | 'volume'
  | 'wifi'
  | 'note';

export type ExecutableStepStatus = 'pending' | 'running' | 'done' | 'error';

export interface ExecutableCommandStep {
  id: string;
  action: ExecutableStepActionType;
  label: string;
  param: string;
  status: ExecutableStepStatus;
  resultNote?: string;
}

export interface SavedCommandRoutine {
  id: string;
  title: string;
  goal: string;
  steps: ExecutableCommandStep[];
  createdAt: string;
}

export const COMMAND_ROUTINES_STORAGE_KEY = 'jarvis_command_routines_v1';

export const STEP_ACTION_OPTIONS: Array<{ value: ExecutableStepActionType; label: string; placeholder: string }> = [
  { value: 'open_app', label: 'Open App', placeholder: 'YouTube, WhatsApp, Chrome…' },
  { value: 'youtube_search', label: 'YouTube Search', placeholder: 'lofi focus music' },
  { value: 'search', label: 'Web Search', placeholder: 'latest AI news' },
  { value: 'call', label: 'Phone Call (confirm)', placeholder: 'Mom or +919876543210' },
  { value: 'whatsapp', label: 'WhatsApp Msg (confirm)', placeholder: 'Rahul: On my way' },
  { value: 'alarm', label: 'Set Alarm', placeholder: '6:30 PM' },
  { value: 'timer', label: 'Set Timer', placeholder: '10 minutes' },
  { value: 'brightness', label: 'Brightness', placeholder: '70%' },
  { value: 'volume', label: 'Volume', placeholder: '40%' },
  { value: 'wifi', label: 'WiFi Panel', placeholder: 'on / off / status' },
  { value: 'note', label: 'Create Note', placeholder: 'Meeting summary' },
];

export function requiresStepConfirmation(action: ExecutableStepActionType): boolean {
  return action === 'call' || action === 'whatsapp';
}

export function moveStep(
  steps: ExecutableCommandStep[],
  fromIndex: number,
  toIndex: number,
): ExecutableCommandStep[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= steps.length ||
    toIndex >= steps.length ||
    fromIndex === toIndex
  ) {
    return steps;
  }
  const next = [...steps];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

function makeStepId(idx: number): string {
  return `step_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
}

export function decomposeGoalLocally(rawGoal: string): {
  title: string;
  goal: string;
  steps: ExecutableCommandStep[];
} {
  const goal = rawGoal.trim();
  const clauses = goal
    .split(/\s*(?:\bthen\b|\band then\b|\baur\b|\bfir\b|\bphir\b|[,;])\s*/i)
    .map((c) => c.trim())
    .filter(Boolean);

  const steps: ExecutableCommandStep[] = [];

  for (const clause of clauses) {
    const lower = clause.toLowerCase();

    if (/youtube/i.test(lower)) {
      const q = clause
        .replace(/\b(open|on|in|youtube|yt|search|play|for|par|pe|chalao|bajao|kholo)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      steps.push(
        q
          ? {
              id: makeStepId(steps.length),
              action: 'youtube_search',
              label: `Search YouTube: "${q}"`,
              param: q,
              status: 'pending',
            }
          : {
              id: makeStepId(steps.length),
              action: 'open_app',
              label: 'Open YouTube',
              param: 'YouTube',
              status: 'pending',
            },
      );
      continue;
    }

    if (/whatsapp|msg|message/i.test(lower)) {
      steps.push({
        id: makeStepId(steps.length),
        action: 'whatsapp',
        label: `WhatsApp: ${clause}`,
        param: clause,
        status: 'pending',
      });
      continue;
    }

    if (/\bcall\b/i.test(lower)) {
      const target = clause.replace(/\b(call|phone|karo|please)\b/gi, '').trim() || clause;
      steps.push({
        id: makeStepId(steps.length),
        action: 'call',
        label: `Call ${target}`,
        param: target,
        status: 'pending',
      });
      continue;
    }

    if (/alarm/i.test(lower)) {
      const parsed = parseAlarmTime(clause);
      const param = parsed
        ? `${String(parsed.hour).padStart(2, '0')}:${String(parsed.minute).padStart(2, '0')}`
        : clause;
      steps.push({
        id: makeStepId(steps.length),
        action: 'alarm',
        label: `Set Alarm (${param})`,
        param,
        status: 'pending',
      });
      continue;
    }

    if (/timer/i.test(lower)) {
      const secs = parseTimerDurationSeconds(clause);
      const param = secs ? `${Math.max(1, Math.round(secs / 60))} minutes` : clause;
      steps.push({
        id: makeStepId(steps.length),
        action: 'timer',
        label: `Set Timer (${param})`,
        param,
        status: 'pending',
      });
      continue;
    }

    if (/brightness/i.test(lower)) {
      const pct = lower.match(/(\d{1,3})\s*%?/)?.[1];
      const param = pct ? `${Math.max(0, Math.min(100, Number(pct)))}%` : /low|dim|kam/i.test(lower) ? 'down' : 'up';
      steps.push({
        id: makeStepId(steps.length),
        action: 'brightness',
        label: `Adjust Brightness (${param})`,
        param,
        status: 'pending',
      });
      continue;
    }

    if (/volume/i.test(lower)) {
      const pct = lower.match(/(\d{1,3})\s*%?/)?.[1];
      const param = /mute/i.test(lower)
        ? '0%'
        : pct
          ? `${Math.max(0, Math.min(100, Number(pct)))}%`
          : /low|down|kam/i.test(lower)
            ? '30%'
            : '75%';
      steps.push({
        id: makeStepId(steps.length),
        action: 'volume',
        label: `Set Volume (${param})`,
        param,
        status: 'pending',
      });
      continue;
    }

    if (/wifi|wi-fi/i.test(lower)) {
      const param = /off|band|disconnect/i.test(lower) ? 'off' : 'on';
      steps.push({
        id: makeStepId(steps.length),
        action: 'wifi',
        label: `WiFi (${param})`,
        param,
        status: 'pending',
      });
      continue;
    }

    if (/note|likho|write down/i.test(lower)) {
      const noteText = clause.replace(/\b(create|add|make|write|down|a|note|likho)\b/gi, ' ').replace(/\s+/g, ' ').trim() || clause;
      steps.push({
        id: makeStepId(steps.length),
        action: 'note',
        label: `Create Note: "${noteText.slice(0, 40)}"`,
        param: noteText,
        status: 'pending',
      });
      continue;
    }

    if (/search|google/i.test(lower)) {
      const q = clause.replace(/\b(search|for|google|on|web)\b/gi, ' ').replace(/\s+/g, ' ').trim() || clause;
      steps.push({
        id: makeStepId(steps.length),
        action: 'search',
        label: `Search Web: "${q}"`,
        param: q,
        status: 'pending',
      });
      continue;
    }

    if (/\bopen\b|kholo/i.test(lower)) {
      const appName = clause.replace(/\b(open|kholo|app|launch)\b/gi, ' ').replace(/\s+/g, ' ').trim() || clause;
      steps.push({
        id: makeStepId(steps.length),
        action: 'open_app',
        label: `Open ${appName}`,
        param: appName,
        status: 'pending',
      });
      continue;
    }
  }

  if (steps.length === 0) {
    steps.push(
      {
        id: makeStepId(0),
        action: 'note',
        label: `Save Goal Note: "${goal.slice(0, 40)}"`,
        param: goal,
        status: 'pending',
      },
      {
        id: makeStepId(1),
        action: 'search',
        label: `Search Web: "${goal.slice(0, 40)}"`,
        param: goal,
        status: 'pending',
      },
    );
  }

  return {
    title: goal.slice(0, 48),
    goal,
    steps,
  };
}

export function loadCommandRoutines(): SavedCommandRoutine[] {
  try {
    const raw = localStorage.getItem(COMMAND_ROUTINES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SavedCommandRoutine[]) : [];
  } catch {
    return [];
  }
}

export function saveCommandRoutines(routines: SavedCommandRoutine[]): void {
  try {
    localStorage.setItem(COMMAND_ROUTINES_STORAGE_KEY, JSON.stringify(routines.slice(0, 40)));
  } catch {
    // Ignore storage errors
  }
}
