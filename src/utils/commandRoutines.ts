import { parseAlarmTime, parseTimerDurationSeconds } from './jarvisCommands';

export type ExecutableStepActionType =
  | 'summarize_notes'
  | 'clipboard_copy'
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
  | 'note'
  | 'start_screen_coach'
  | 'summarize_screen_speak';

export type ExecutableStepStatus = 'pending' | 'running' | 'done' | 'skipped' | 'error';

export type PipelineStage = 'reason_fetch' | 'buffer_stage' | 'execute_native';

export type OrchestratorAgentName =
  | 'Brain Agent'
  | 'Device Agent'
  | 'Communication Agent'
  | 'Coordinator';

export interface ExecutableCommandStep {
  id: string;
  action: ExecutableStepActionType;
  label: string;
  param: string;
  status: ExecutableStepStatus;
  stage?: PipelineStage;
  agent?: OrchestratorAgentName;
  resultNote?: string;
}

export interface SavedCommandRoutine {
  id: string;
  title: string;
  goal: string;
  steps: ExecutableCommandStep[];
  createdAt: string;
}

export interface ActivePipelineDraft {
  routineId: string | null;
  title: string;
  goal: string;
  steps: ExecutableCommandStep[];
  updatedAt: string;
}

export const COMMAND_ROUTINES_STORAGE_KEY = 'jarvis_command_routines_v1';
export const ACTIVE_PIPELINE_STORAGE_KEY = 'jarvis_active_pipeline_v1';

export const PIPELINE_STAGES: Array<{ id: PipelineStage; label: string; stepNum: number }> = [
  { id: 'reason_fetch', label: '1. Reason & Fetch', stepNum: 1 },
  { id: 'buffer_stage', label: '2. Buffer & Stage', stepNum: 2 },
  { id: 'execute_native', label: '3. Execute Native Action', stepNum: 3 },
];

export const STEP_ACTION_OPTIONS: Array<{ value: ExecutableStepActionType; label: string; placeholder: string }> = [
  { value: 'summarize_notes', label: 'Brain: Summarize / Generate', placeholder: 'chapter notes summary' },
  { value: 'clipboard_copy', label: 'Device: Copy to Clipboard', placeholder: '{{last_output}} or custom text' },
  { value: 'open_app', label: 'Open App', placeholder: 'YouTube, WhatsApp, Chrome…' },
  { value: 'youtube_search', label: 'YouTube Auto-Play', placeholder: 'lofi focus music' },
  { value: 'search', label: 'Web Search', placeholder: 'latest AI news' },
  { value: 'call', label: 'Phone Call (confirm)', placeholder: 'Mom or +919876543210' },
  { value: 'whatsapp', label: 'WhatsApp Msg (confirm)', placeholder: 'Rahul: {{last_output}}' },
  { value: 'alarm', label: 'Set Alarm', placeholder: '6:30 PM' },
  { value: 'timer', label: 'Set Timer', placeholder: '10 minutes' },
  { value: 'brightness', label: 'Brightness', placeholder: '70%' },
  { value: 'volume', label: 'Volume', placeholder: '40%' },
  { value: 'wifi', label: 'WiFi Panel', placeholder: 'on / off / status' },
  { value: 'note', label: 'Create Note', placeholder: 'Meeting summary' },
  { value: 'start_screen_coach', label: 'Start Screen Coach', placeholder: 'chess or screen' },
  { value: 'summarize_screen_speak', label: 'Summarize Screen & Speak', placeholder: 'Explain screen' },
];

export function inferStageForAction(action: ExecutableStepActionType): PipelineStage {
  if (action === 'summarize_notes' || action === 'summarize_screen_speak' || action === 'search') {
    return 'reason_fetch';
  }
  if (action === 'clipboard_copy' || action === 'note') return 'buffer_stage';
  return 'execute_native';
}

export function inferAgentForAction(action: ExecutableStepActionType): OrchestratorAgentName {
  if (action === 'summarize_notes' || action === 'summarize_screen_speak' || action === 'search') {
    return 'Brain Agent';
  }
  if (action === 'whatsapp' || action === 'call') return 'Communication Agent';
  if (
    action === 'clipboard_copy' ||
    action === 'open_app' ||
    action === 'youtube_search' ||
    action === 'brightness' ||
    action === 'volume' ||
    action === 'wifi' ||
    action === 'alarm' ||
    action === 'timer' ||
    action === 'start_screen_coach'
  ) {
    return 'Device Agent';
  }
  return 'Coordinator';
}

export function buildYouTubeAutoPlayUrls(query: string): {
  query: string;
  searchUrl: string;
  embedAutoPlayUrl: string;
} {
  const clean = query.trim();
  const encoded = encodeURIComponent(clean);
  return {
    query: clean,
    searchUrl: `https://www.youtube.com/results?search_query=${encoded}`,
    embedAutoPlayUrl: `https://www.youtube.com/embed?listType=search&list=${encoded}&autoplay=1`,
  };
}

export function extractYouTubeQuery(rawText: string): string {
  return rawText
    .replace(
      /\b(open|on|in|youtube|yt|search|karke|kar\s+ke|play|karo|chalao|bajao|kholo|for|par|pe|please|video|song|gaana)\b/gi,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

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

  // Multi-intent chaining: "Generate summary of chapter notes and send it to Rahul on WhatsApp"
  const compositeWaMatch = goal.match(
    /(?:generate|create|make|write)\s+(?:a\s+)?(?:summary|notes|brief|draft)\s+(?:of|for|about)\s+(.+?)\s+(?:and|then|aur|phir)\s+(?:send|share|forward)\s+(?:it\s+)?(?:to\s+)?([a-zA-Z0-9 +]{2,40}?)(?:\s+on\s+whatsapp|\s+whatsapp)?$/i,
  );
  if (compositeWaMatch) {
    const topic = compositeWaMatch[1].trim();
    const recipient = compositeWaMatch[2].replace(/\s+on\s+whatsapp$/i, '').trim();
    return {
      title: `Summarize & Send → ${recipient}`,
      goal,
      steps: [
        {
          id: makeStepId(0),
          action: 'summarize_notes',
          label: `Brain Agent: Summarize "${topic}"`,
          param: topic,
          stage: 'reason_fetch',
          agent: 'Brain Agent',
          status: 'pending',
        },
        {
          id: makeStepId(1),
          action: 'clipboard_copy',
          label: 'Device Agent: Copy summary to clipboard',
          param: '{{last_output}}',
          stage: 'buffer_stage',
          agent: 'Device Agent',
          status: 'pending',
        },
        {
          id: makeStepId(2),
          action: 'whatsapp',
          label: `Communication Agent: Send to ${recipient} on WhatsApp`,
          param: `${recipient}: {{last_output}}`,
          stage: 'execute_native',
          agent: 'Communication Agent',
          status: 'pending',
        },
      ],
    };
  }

  const clauses = goal
    .split(/\s*(?:\bthen\b|\band then\b|\baur\b|\bfir\b|\bphir\b|[,;])\s*/i)
    .map((c) => c.trim())
    .filter(Boolean);

  const steps: ExecutableCommandStep[] = [];

  for (const clause of clauses) {
    const lower = clause.toLowerCase();

    if (/youtube/i.test(lower)) {
      const q = extractYouTubeQuery(clause);
      steps.push(
        q
          ? {
              id: makeStepId(steps.length),
              action: 'youtube_search',
              label: `YouTube Auto-Play: "${q}"`,
              param: q,
              stage: 'execute_native',
              agent: 'Device Agent',
              status: 'pending',
            }
          : {
              id: makeStepId(steps.length),
              action: 'open_app',
              label: 'Open YouTube',
              param: 'YouTube',
              stage: 'execute_native',
              agent: 'Device Agent',
              status: 'pending',
            },
      );
      continue;
    }

    if (/(summarize|summary of|generate summary)/i.test(lower)) {
      const topic = clause.replace(/(generate|make|create|summarize|summary|of|the)/gi, ' ').replace(/\s+/g, ' ').trim() || clause;
      steps.push({
        id: makeStepId(steps.length),
        action: 'summarize_notes',
        label: `Summarize: "${topic.slice(0, 40)}"`,
        param: topic,
        stage: 'reason_fetch',
        agent: 'Brain Agent',
        status: 'pending',
      });
      continue;
    }

    if (/clipboard|copy/i.test(lower)) {
      steps.push({
        id: makeStepId(steps.length),
        action: 'clipboard_copy',
        label: 'Copy result to clipboard',
        param: '{{last_output}}',
        stage: 'buffer_stage',
        agent: 'Device Agent',
        status: 'pending',
      });
      continue;
    }

    if (/whatsapp|msg|message/i.test(lower)) {
      steps.push({
        id: makeStepId(steps.length),
        action: 'whatsapp',
        label: `WhatsApp: ${clause}`,
        param: clause,
        stage: 'execute_native',
        agent: 'Communication Agent',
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
        stage: 'execute_native',
        agent: 'Communication Agent',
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
        stage: 'execute_native',
        agent: 'Device Agent',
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
        stage: 'execute_native',
        agent: 'Device Agent',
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
        stage: 'execute_native',
        agent: 'Device Agent',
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
        stage: 'execute_native',
        agent: 'Device Agent',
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
        stage: 'execute_native',
        agent: 'Device Agent',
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
        stage: 'buffer_stage',
        agent: 'Coordinator',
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
        stage: 'reason_fetch',
        agent: 'Brain Agent',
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
        stage: 'execute_native',
        agent: 'Device Agent',
        status: 'pending',
      });
      continue;
    }
  }

  if (steps.length === 0) {
    steps.push(
      {
        id: makeStepId(0),
        action: 'summarize_notes',
        label: `Brain Agent: Analyze "${goal.slice(0, 36)}"`,
        param: goal,
        stage: 'reason_fetch',
        agent: 'Brain Agent',
        status: 'pending',
      },
      {
        id: makeStepId(1),
        action: 'clipboard_copy',
        label: 'Device Agent: Stage output to clipboard',
        param: '{{last_output}}',
        stage: 'buffer_stage',
        agent: 'Device Agent',
        status: 'pending',
      },
      {
        id: makeStepId(2),
        action: 'search',
        label: `Search Web: "${goal.slice(0, 40)}"`,
        param: goal,
        stage: 'execute_native',
        agent: 'Coordinator',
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

export function getDefaultLabelForAction(action: ExecutableStepActionType): string {
  const opt = STEP_ACTION_OPTIONS.find((o) => o.value === action);
  return opt ? opt.label : action;
}

export function getDefaultParamForAction(action: ExecutableStepActionType): string {
  if (action === 'youtube_search') return 'lofi focus music';
  if (action === 'open_app') return 'YouTube';
  if (action === 'clipboard_copy') return '{{last_output}}';
  if (action === 'wifi') return 'on';
  if (action === 'brightness') return '70%';
  if (action === 'volume') return '40%';
  if (action === 'timer') return '10 minutes';
  if (action === 'alarm') return '6:30 AM';
  return '';
}

export function createStepForAction(
  action: ExecutableStepActionType,
  paramOverride?: string,
  labelOverride?: string,
): ExecutableCommandStep {
  const param = paramOverride !== undefined ? paramOverride : getDefaultParamForAction(action);
  const label = labelOverride !== undefined ? labelOverride : getDefaultLabelForAction(action);
  return {
    id: makeStepId(0),
    action,
    label,
    param,
    stage: inferStageForAction(action),
    agent: inferAgentForAction(action),
    status: 'pending',
  };
}

/**
 * Replaces a step's action and automatically updates stale labels (such as
 * "Summarize Screen & Speak" or previous default labels) so old actions do
 * not stay stuck visually or in execution state.
 */
export function applyStepActionUpdate(
  step: ExecutableCommandStep,
  nextAction: ExecutableStepActionType,
): ExecutableCommandStep {
  const prevDefaultLabel = getDefaultLabelForAction(step.action);
  const trimmedLabel = step.label.trim();
  const isStaleLabel =
    !trimmedLabel ||
    trimmedLabel.toLowerCase() === prevDefaultLabel.toLowerCase() ||
    /summarize\s+(?:active\s+)?screen|capture\s*\/\s*summarize/i.test(trimmedLabel) ||
    trimmedLabel.toLowerCase().startsWith(`${prevDefaultLabel.toLowerCase()}:`);
  const nextLabel = isStaleLabel ? getDefaultLabelForAction(nextAction) : step.label;
  const isOldScreenParam =
    step.action === 'summarize_screen_speak' && nextAction !== 'summarize_screen_speak';
  const nextParam =
    isOldScreenParam || !step.param.trim()
      ? getDefaultParamForAction(nextAction)
      : step.param;

  return {
    ...step,
    action: nextAction,
    label: nextLabel,
    param: nextParam,
    stage: inferStageForAction(nextAction),
    agent: inferAgentForAction(nextAction),
    status: 'pending',
    resultNote: undefined,
  };
}

export function loadActivePipeline(): ActivePipelineDraft | null {
  try {
    const raw = localStorage.getItem(ACTIVE_PIPELINE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActivePipelineDraft>;
    if (!Array.isArray(parsed.steps)) return null;
    return {
      routineId: typeof parsed.routineId === 'string' ? parsed.routineId : null,
      title: typeof parsed.title === 'string' ? parsed.title : '',
      goal: typeof parsed.goal === 'string' ? parsed.goal : '',
      steps: parsed.steps as ExecutableCommandStep[],
      updatedAt:
        typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveActivePipeline(draft: ActivePipelineDraft): void {
  try {
    localStorage.setItem(ACTIVE_PIPELINE_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage errors
  }
}

export function upsertSavedRoutine(
  routines: SavedCommandRoutine[],
  routine: SavedCommandRoutine,
): SavedCommandRoutine[] {
  const existingIdx = routines.findIndex((r) => r.id === routine.id);
  if (existingIdx >= 0) {
    const updated = [...routines];
    updated[existingIdx] = routine;
    return updated;
  }
  return [routine, ...routines];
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
