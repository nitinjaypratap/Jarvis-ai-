export type VoiceMoodId =
  | 'simple_assistant'
  | 'deep_understanding'
  | 'empathetic'
  | 'romantic'
  | 'cybernetic_hud';

export interface VoiceMoodPreset {
  id: VoiceMoodId;
  label: string;
  description: string;
  pitch: number;
  rate: number;
  volume: number;
  filterType: BiquadFilterType;
  filterFreqHz: number;
  filterQ: number;
}

export const VOICE_MOOD_PRESETS: VoiceMoodPreset[] = [
  {
    id: 'simple_assistant',
    label: 'Simple Assistant',
    description: 'Neutral, crisp, everyday clarity.',
    pitch: 0.96,
    rate: 1.0,
    volume: 1.0,
    filterType: 'allpass',
    filterFreqHz: 1200,
    filterQ: 0.7,
  },
  {
    id: 'deep_understanding',
    label: 'Deep Understanding',
    description: 'Detailed, measured, analytical cadence.',
    pitch: 0.88,
    rate: 0.9,
    volume: 1.0,
    filterType: 'lowshelf',
    filterFreqHz: 320,
    filterQ: 0.8,
  },
  {
    id: 'empathetic',
    label: 'Empathetic / Feeling',
    description: 'Warm, natural pitch and reassuring flow.',
    pitch: 1.06,
    rate: 0.94,
    volume: 0.95,
    filterType: 'peaking',
    filterFreqHz: 680,
    filterQ: 1.1,
  },
  {
    id: 'romantic',
    label: 'Romantic / Soft',
    description: 'Gentle, low-speed, calm cadence.',
    pitch: 0.92,
    rate: 0.82,
    volume: 0.85,
    filterType: 'lowpass',
    filterFreqHz: 2600,
    filterQ: 0.6,
  },
  {
    id: 'cybernetic_hud',
    label: 'Cybernetic HUD',
    description: 'Fast, robotic, deep tactical HUD pitch.',
    pitch: 0.72,
    rate: 1.18,
    volume: 1.0,
    filterType: 'bandpass',
    filterFreqHz: 1450,
    filterQ: 1.4,
  },
];

export const VOICE_MOOD_STORAGE_KEY = 'jarvis_voice_mood_v1';
export const VOICE_HABITS_STORAGE_KEY = 'jarvis_voice_habits_v1';
export const VOICE_CLONE_PROFILES_KEY = 'jarvis_voice_clone_profiles_v1';

export interface VoiceAbbreviation {
  id: string;
  shortcut: string;
  expandedCommand: string;
  autoRun: boolean;
}

export interface VoiceCommandHabit {
  command: string;
  count: number;
  lastUsedIso: string;
}

export interface VoiceHabitStore {
  commands: VoiceCommandHabit[];
  abbreviations: VoiceAbbreviation[];
  smartGatingEnabled: boolean;
}

export interface VoiceCloneProfile {
  id: string;
  name: string;
  source: 'recorded_sample' | 'youtube_link' | 'elevenlabs_id';
  reference: string;
  elevenLabsVoiceId?: string;
  durationSec?: number;
  formantShiftHz: number;
  createdAtIso: string;
}

export function getVoiceMoodPreset(id?: string | null): VoiceMoodPreset {
  return VOICE_MOOD_PRESETS.find((m) => m.id === id) || VOICE_MOOD_PRESETS[0];
}

export function loadActiveVoiceMood(): VoiceMoodId {
  try {
    const saved = localStorage.getItem(VOICE_MOOD_STORAGE_KEY);
    if (VOICE_MOOD_PRESETS.some((m) => m.id === saved)) {
      return saved as VoiceMoodId;
    }
  } catch {
    // Ignore storage errors
  }
  return 'simple_assistant';
}

export function saveActiveVoiceMood(id: VoiceMoodId): void {
  try {
    localStorage.setItem(VOICE_MOOD_STORAGE_KEY, id);
  } catch {
    // Ignore storage errors
  }
}

export function classifyAudioInputDevice(label: string): 'bluetooth' | 'earphone' | 'phone_mic' | 'external' {
  const lower = (label || '').toLowerCase();
  if (/bluetooth|airpods|buds|headset|wh-|wf-|neckband|wireless|hands-free|bt\b/.test(lower)) {
    return 'bluetooth';
  }
  if (/earphone|headphone|wired|3\.5|aux|usb-c audio|lightning/.test(lower)) {
    return 'earphone';
  }
  if (/internal|built-in|phone|speakerphone|communications|default/.test(lower) || !lower.trim()) {
    return 'phone_mic';
  }
  return 'external';
}

export function loadVoiceHabitStore(): VoiceHabitStore {
  try {
    const raw = localStorage.getItem(VOICE_HABITS_STORAGE_KEY);
    if (!raw) {
      return {
        commands: [],
        abbreviations: [
          {
            id: 'abbr_default_1',
            shortcut: 'gm',
            expandedCommand: 'Set brightness 75%, turn on WiFi, open YouTube morning music',
            autoRun: true,
          },
          {
            id: 'abbr_default_2',
            shortcut: 'study',
            expandedCommand: 'Set volume 35%, set timer 25 minutes, search YouTube lofi focus',
            autoRun: true,
          },
        ],
        smartGatingEnabled: true,
      };
    }
    const parsed = JSON.parse(raw) as Partial<VoiceHabitStore>;
    return {
      commands: Array.isArray(parsed.commands) ? parsed.commands : [],
      abbreviations: Array.isArray(parsed.abbreviations) ? parsed.abbreviations : [],
      smartGatingEnabled: parsed.smartGatingEnabled !== false,
    };
  } catch {
    return { commands: [], abbreviations: [], smartGatingEnabled: true };
  }
}

export function saveVoiceHabitStore(store: VoiceHabitStore): void {
  try {
    localStorage.setItem(VOICE_HABITS_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage errors
  }
}

export function recordVoiceCommandHabit(
  store: VoiceHabitStore,
  command: string,
  nowIso: string = new Date().toISOString(),
): VoiceHabitStore {
  const clean = command.trim();
  if (!clean) return store;
  const lower = clean.toLowerCase();
  const idx = store.commands.findIndex((c) => c.command.toLowerCase() === lower);
  const nextCommands = [...store.commands];
  if (idx >= 0) {
    nextCommands[idx] = {
      ...nextCommands[idx],
      count: nextCommands[idx].count + 1,
      lastUsedIso: nowIso,
    };
  } else {
    nextCommands.unshift({ command: clean, count: 1, lastUsedIso: nowIso });
  }
  nextCommands.sort((a, b) => b.count - a.count);
  return { ...store, commands: nextCommands.slice(0, 30) };
}

export function resolveHabitShortcut(
  store: VoiceHabitStore,
  rawCommand: string,
): { matched: boolean; expandedCommand: string; autoRun: boolean; shortcut?: string } {
  if (!store.smartGatingEnabled) {
    return { matched: false, expandedCommand: rawCommand, autoRun: false };
  }
  const normalized = rawCommand
    .toLowerCase()
    .replace(/^(?:hey\s+)?jarvis[\s,.:;!?-]*/i, '')
    .trim();
  const match = store.abbreviations.find(
    (a) => a.shortcut.trim().toLowerCase() === normalized,
  );
  if (!match) {
    return { matched: false, expandedCommand: rawCommand, autoRun: false };
  }
  return {
    matched: true,
    expandedCommand: match.expandedCommand,
    autoRun: match.autoRun,
    shortcut: match.shortcut,
  };
}

export function loadVoiceCloneProfiles(): VoiceCloneProfile[] {
  try {
    const raw = localStorage.getItem(VOICE_CLONE_PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as VoiceCloneProfile[]) : [];
  } catch {
    return [];
  }
}

export function saveVoiceCloneProfiles(profiles: VoiceCloneProfile[]): void {
  try {
    localStorage.setItem(VOICE_CLONE_PROFILES_KEY, JSON.stringify(profiles.slice(0, 20)));
  } catch {
    // Ignore storage errors
  }
}
