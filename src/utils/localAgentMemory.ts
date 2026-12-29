import type { ExecutableCommandStep } from './commandRoutines';

export const LOCAL_AGENT_MEMORY_STORAGE_KEY = 'jarvis_local_agent_context_v1';

export interface AgentHabitRecord {
  skillId: string;
  title: string;
  count: number;
  lastRunAt: string;
}

export interface LocalAgentContextMemory {
  enabled: boolean;
  preferences: string[];
  recentHabits: AgentHabitRecord[];
}

export interface LocalAgentSkillPreset {
  id: string;
  title: string;
  description: string;
  voicePhrase: string;
  steps: ExecutableCommandStep[];
}

export interface AgentApprovalEvaluation {
  requiresApproval: boolean;
  reason: string;
  risks: string[];
}

export const DEFAULT_LOCAL_AGENT_CONTEXT: LocalAgentContextMemory = {
  enabled: true,
  preferences: [
    'Prefer zero-budget local/direct Gemini routing',
    'Confirm before external app launches or multi-step chains',
  ],
  recentHabits: [],
};

export const PRESET_LOCAL_AGENT_SKILLS: LocalAgentSkillPreset[] = [
  {
    id: 'skill-morning-brief',
    title: 'Morning Brief',
    description: 'Summarizes active notes & priorities locally and speaks a crisp brief.',
    voicePhrase: 'Morning Brief',
    steps: [
      {
        id: 'preset_mb_1',
        action: 'summarize_notes',
        label: 'Brain Agent: Summarize active notes & agenda',
        param: 'morning brief daily agenda priorities',
        stage: 'reason_fetch',
        agent: 'Brain Agent',
        status: 'pending',
      },
      {
        id: 'preset_mb_2',
        action: 'clipboard_copy',
        label: 'Stage brief to clipboard buffer',
        param: '{{last_output}}',
        stage: 'buffer_stage',
        agent: 'Device Agent',
        status: 'pending',
      },
    ],
  },
  {
    id: 'skill-chess-coach',
    title: 'Open Chess & Start Screen Coach',
    description: 'Launches Chess and arms the floating JARVIS Screen Coach orb.',
    voicePhrase: 'Open Chess & Start Screen Coach',
    steps: [
      {
        id: 'preset_cc_1',
        action: 'open_app',
        label: 'Open Chess',
        param: 'Chess',
        stage: 'execute_native',
        agent: 'Device Agent',
        status: 'pending',
      },
      {
        id: 'preset_cc_2',
        action: 'start_screen_coach',
        label: 'Start Live Screen Coach Orb',
        param: 'chess',
        stage: 'execute_native',
        agent: 'Coordinator',
        status: 'pending',
      },
    ],
  },
  {
    id: 'skill-summarize-screen',
    title: 'Summarize Screen & Speak',
    description: 'Triggers on-demand screen reading or Vision summary and speaks result aloud.',
    voicePhrase: 'Summarize Screen & Speak',
    steps: [
      {
        id: 'preset_ss_1',
        action: 'summarize_screen_speak',
        label: 'Capture / Summarize active screen & speak',
        param: 'Explain the key content on my screen concisely.',
        stage: 'reason_fetch',
        agent: 'Brain Agent',
        status: 'pending',
      },
    ],
  },
];

export function evaluateSkillApproval(input: {
  title: string;
  steps?: ExecutableCommandStep[];
  kind?: 'routine' | 'clear_memory' | 'delete_skill';
}): AgentApprovalEvaluation {
  if (input.kind === 'clear_memory') {
    return {
      requiresApproval: true,
      reason: 'Clearing Persistent Context Memory removes saved habits and preferences.',
      risks: ['Deletes learned skill habits', 'Resets local preferences list'],
    };
  }
  if (input.kind === 'delete_skill') {
    return {
      requiresApproval: true,
      reason: `Deleting skill "${input.title}" cannot be undone.`,
      risks: ['Removes saved skill steps'],
    };
  }

  const steps = input.steps ?? [];
  const risks: string[] = [];

  if (steps.some((s) => s.action === 'open_app')) {
    risks.push('Launches external app');
  }
  if (steps.some((s) => s.action === 'call' || s.action === 'whatsapp')) {
    risks.push('Prepares external call / message');
  }
  if (steps.some((s) => s.action === 'start_screen_coach')) {
    risks.push('Activates floating Screen Coach overlay');
  }
  if (steps.length >= 2) {
    risks.push(`Executes ${steps.length}-step automation chain`);
  }

  return {
    requiresApproval: risks.length > 0,
    reason:
      risks.length > 0
        ? `Approve local agent execution for "${input.title}"?`
        : '',
    risks,
  };
}

export function matchPresetSkillByVoice(
  transcript: string,
  options?: { allowScreenSummary?: boolean },
): LocalAgentSkillPreset | null {
  const lower = transcript.trim().toLowerCase();
  if (!lower) return null;
  if (/morning\s*brief|daily\s*brief/.test(lower)) {
    return PRESET_LOCAL_AGENT_SKILLS[0];
  }
  if (/chess.*coach|screen\s*coach.*chess|open\s*chess/.test(lower)) {
    return PRESET_LOCAL_AGENT_SKILLS[1];
  }
  if (
    options?.allowScreenSummary &&
    /summarize\s*screen|explain\s*screen|screen\s*summary/.test(lower)
  ) {
    return PRESET_LOCAL_AGENT_SKILLS[2];
  }
  return null;
}

export function loadLocalAgentContext(): LocalAgentContextMemory {
  if (typeof window === 'undefined') return { ...DEFAULT_LOCAL_AGENT_CONTEXT };
  let enabled = DEFAULT_LOCAL_AGENT_CONTEXT.enabled;
  let nativeRaw = '';
  try {
    if (typeof window.JarvisNative?.isLocalAgentMemoryEnabled === 'function') {
      enabled = Boolean(window.JarvisNative.isLocalAgentMemoryEnabled());
    }
    if (typeof window.JarvisNative?.getLocalAgentMemory === 'function') {
      nativeRaw = window.JarvisNative.getLocalAgentMemory() || '';
    }
  } catch {
    // Fallback to localStorage below
  }

  try {
    const raw = nativeRaw.trim() || window.localStorage.getItem(LOCAL_AGENT_MEMORY_STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_LOCAL_AGENT_CONTEXT,
        enabled,
      };
    }
    const parsed = JSON.parse(raw) as Partial<LocalAgentContextMemory>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : enabled,
      preferences: Array.isArray(parsed.preferences)
        ? parsed.preferences.filter((p): p is string => typeof p === 'string').slice(0, 12)
        : [...DEFAULT_LOCAL_AGENT_CONTEXT.preferences],
      recentHabits: Array.isArray(parsed.recentHabits)
        ? parsed.recentHabits
            .filter(
              (h): h is AgentHabitRecord =>
                Boolean(h && typeof h.skillId === 'string' && typeof h.title === 'string'),
            )
            .slice(0, 12)
        : [],
    };
  } catch {
    return { ...DEFAULT_LOCAL_AGENT_CONTEXT, enabled };
  }
}

export function saveLocalAgentContext(memory: LocalAgentContextMemory): LocalAgentContextMemory {
  const normalized: LocalAgentContextMemory = {
    enabled: Boolean(memory.enabled),
    preferences: memory.preferences.slice(0, 12),
    recentHabits: memory.recentHabits.slice(0, 12),
  };
  if (typeof window !== 'undefined') {
    const json = JSON.stringify(normalized);
    try {
      window.localStorage.setItem(LOCAL_AGENT_MEMORY_STORAGE_KEY, json);
    } catch {
      // Ignore quota errors
    }
    try {
      window.JarvisNative?.setLocalAgentMemoryEnabled?.(normalized.enabled);
      window.JarvisNative?.saveLocalAgentMemory?.(json);
    } catch {
      // Ignore native sync error
    }
  }
  return normalized;
}

export function recordAgentSkillExecution(
  current: LocalAgentContextMemory,
  skillId: string,
  title: string,
  nowIso = new Date().toISOString(),
): LocalAgentContextMemory {
  if (!current.enabled) return current;
  const existing = current.recentHabits.find((h) => h.skillId === skillId);
  const updatedHabit: AgentHabitRecord = existing
    ? { ...existing, title, count: existing.count + 1, lastRunAt: nowIso }
    : { skillId, title, count: 1, lastRunAt: nowIso };
  const others = current.recentHabits.filter((h) => h.skillId !== skillId);
  return saveLocalAgentContext({
    ...current,
    recentHabits: [updatedHabit, ...others].slice(0, 12),
  });
}

export function setLocalAgentMemoryActive(
  current: LocalAgentContextMemory,
  enabled: boolean,
): LocalAgentContextMemory {
  return saveLocalAgentContext({ ...current, enabled });
}

export function addAgentPreference(
  current: LocalAgentContextMemory,
  pref: string,
): LocalAgentContextMemory {
  const clean = pref.trim();
  if (!clean || current.preferences.includes(clean)) return current;
  return saveLocalAgentContext({
    ...current,
    preferences: [clean, ...current.preferences].slice(0, 12),
  });
}

export function clearAgentContextMemory(
  current?: LocalAgentContextMemory,
): LocalAgentContextMemory {
  const cleared: LocalAgentContextMemory = {
    enabled: current?.enabled ?? true,
    preferences: [],
    recentHabits: [],
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCAL_AGENT_MEMORY_STORAGE_KEY, JSON.stringify(cleared));
      window.JarvisNative?.clearLocalAgentMemory?.();
    } catch {
      // Ignore storage error
    }
  }
  return cleared;
}
