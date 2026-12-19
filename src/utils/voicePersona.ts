export type VoiceMoodId =
  | 'simple_assistant'
  | 'deep_understanding'
  | 'empathetic'
  | 'romantic'
  | 'cybernetic_hud';

export interface VoiceMoodPreset {
  id: VoiceMoodId;
  label: string;
  tagline: string;
  iconKey: 'shield' | 'brain' | 'heart' | 'feather' | 'zap';
  pitch: number;
  rate: number;
  volume: number;
}

export const VOICE_MOOD_PRESETS: VoiceMoodPreset[] = [
  {
    id: 'simple_assistant',
    label: 'Tactical HUD',
    tagline: 'Crisp, balanced command clarity.',
    iconKey: 'shield',
    pitch: 0.96,
    rate: 1.0,
    volume: 1.0,
  },
  {
    id: 'deep_understanding',
    label: 'Analytical Genius',
    tagline: 'Measured, precise, deliberate pace.',
    iconKey: 'brain',
    pitch: 0.88,
    rate: 0.9,
    volume: 1.0,
  },
  {
    id: 'empathetic',
    label: 'Empathetic Warm',
    tagline: 'Natural, warm, reassuring tone.',
    iconKey: 'heart',
    pitch: 1.06,
    rate: 0.94,
    volume: 0.95,
  },
  {
    id: 'romantic',
    label: 'Romantic Soft',
    tagline: 'Gentle, low-speed, calm cadence.',
    iconKey: 'feather',
    pitch: 0.92,
    rate: 0.82,
    volume: 0.85,
  },
  {
    id: 'cybernetic_hud',
    label: 'Ultra Speed',
    tagline: 'Rapid, sharp telemetry dispatch.',
    iconKey: 'zap',
    pitch: 0.86,
    rate: 1.25,
    volume: 1.0,
  },
];

export const VOICE_MOOD_STORAGE_KEY = 'jarvis_voice_mood_v1';
export const VOICE_TTS_CONFIG_KEY = 'jarvis_voice_tts_config_v1';
export const VOICE_HABITS_STORAGE_KEY = 'jarvis_voice_habits_v1';
export const VOICE_SAMPLES_STORAGE_KEY = 'jarvis_voice_samples_v1';
export const OWNER_VOICE_AUTH_KEY = 'jarvis_owner_voice_auth_v1';

export interface VoiceTtsConfig {
  personaId: VoiceMoodId;
  voiceName: string;
  pitch: number;
  rate: number;
  volume: number;
}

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

export interface SavedVoiceSample {
  id: string;
  name: string;
  source: 'recorded' | 'uploaded' | 'youtube_reference';
  dataUrl?: string;
  referenceUrl?: string;
  mimeType?: string;
  durationSec?: number;
  createdAtIso: string;
}

export interface OwnerVoiceAuthConfig {
  enabled: boolean;
  passphrase: string;
  pin: string;
  requireForSensitive: boolean;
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

export function loadVoiceTtsConfig(): VoiceTtsConfig {
  const fallbackMood = getVoiceMoodPreset(loadActiveVoiceMood());
  const defaults: VoiceTtsConfig = {
    personaId: fallbackMood.id,
    voiceName: '',
    pitch: fallbackMood.pitch,
    rate: fallbackMood.rate,
    volume: fallbackMood.volume,
  };
  try {
    const raw = localStorage.getItem(VOICE_TTS_CONFIG_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<VoiceTtsConfig>;
    const validPersona = VOICE_MOOD_PRESETS.some((m) => m.id === parsed.personaId)
      ? (parsed.personaId as VoiceMoodId)
      : defaults.personaId;
    return {
      personaId: validPersona,
      voiceName: typeof parsed.voiceName === 'string' ? parsed.voiceName : '',
      pitch:
        typeof parsed.pitch === 'number' && Number.isFinite(parsed.pitch)
          ? Math.max(0.5, Math.min(2, parsed.pitch))
          : defaults.pitch,
      rate:
        typeof parsed.rate === 'number' && Number.isFinite(parsed.rate)
          ? Math.max(0.5, Math.min(2, parsed.rate))
          : defaults.rate,
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(1, parsed.volume))
          : defaults.volume,
    };
  } catch {
    return defaults;
  }
}

export function saveVoiceTtsConfig(config: VoiceTtsConfig): void {
  saveActiveVoiceMood(config.personaId);
  try {
    localStorage.setItem(VOICE_TTS_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors
  }
}

export function classifyAudioInputDevice(
  label: string,
): 'bluetooth' | 'earphone' | 'phone_mic' | 'external' {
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

export function insertTranscriptAtCursor(
  currentValue: string,
  transcript: string,
  selectionStart?: number | null,
  selectionEnd?: number | null,
): string {
  const clean = transcript.trim();
  if (!clean) return currentValue;
  if (
    typeof selectionStart === 'number' &&
    typeof selectionEnd === 'number' &&
    selectionStart >= 0 &&
    selectionEnd >= selectionStart &&
    selectionEnd <= currentValue.length
  ) {
    const before = currentValue.slice(0, selectionStart);
    const after = currentValue.slice(selectionEnd);
    const needLeadingSpace = before.length > 0 && !/\s$/.test(before);
    const needTrailingSpace = after.length > 0 && !/^\s/.test(after);
    return `${before}${needLeadingSpace ? ' ' : ''}${clean}${needTrailingSpace ? ' ' : ''}${after}`;
  }
  if (!currentValue) return clean;
  const needSpace = !/\s$/.test(currentValue);
  return `${currentValue}${needSpace ? ' ' : ''}${clean}`;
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

export function loadSavedVoiceSamples(): SavedVoiceSample[] {
  try {
    const raw = localStorage.getItem(VOICE_SAMPLES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SavedVoiceSample[]) : [];
  } catch {
    return [];
  }
}

export function saveVoiceSamples(samples: SavedVoiceSample[]): boolean {
  try {
    localStorage.setItem(VOICE_SAMPLES_STORAGE_KEY, JSON.stringify(samples.slice(0, 12)));
    return true;
  } catch {
    // Likely quota exceeded — save metadata without oversized dataUrls
    try {
      const compact = samples.slice(0, 12).map((s) => ({
        ...s,
        dataUrl: s.dataUrl && s.dataUrl.length > 150_000 ? undefined : s.dataUrl,
      }));
      localStorage.setItem(VOICE_SAMPLES_STORAGE_KEY, JSON.stringify(compact));
      return false;
    } catch {
      return false;
    }
  }
}

export function loadOwnerAuthConfig(): OwnerVoiceAuthConfig {
  try {
    const raw = localStorage.getItem(OWNER_VOICE_AUTH_KEY);
    if (!raw) {
      return {
        enabled: false,
        passphrase: '',
        pin: '',
        requireForSensitive: true,
      };
    }
    const parsed = JSON.parse(raw) as Partial<OwnerVoiceAuthConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      passphrase: typeof parsed.passphrase === 'string' ? parsed.passphrase : '',
      pin: typeof parsed.pin === 'string' ? parsed.pin : '',
      requireForSensitive: parsed.requireForSensitive !== false,
    };
  } catch {
    return { enabled: false, passphrase: '', pin: '', requireForSensitive: true };
  }
}

export function saveOwnerAuthConfig(config: OwnerVoiceAuthConfig): void {
  try {
    localStorage.setItem(OWNER_VOICE_AUTH_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors
  }
}

export function verifyOwnerAuthorization(
  attempt: string,
  config: OwnerVoiceAuthConfig,
): { ok: boolean; method?: 'passphrase' | 'pin' } {
  if (!config.enabled || (!config.passphrase.trim() && !config.pin.trim())) {
    return { ok: true };
  }
  const clean = attempt.trim().toLowerCase().replace(/[.,!?;:]+$/g, '');
  if (!clean) return { ok: false };
  const targetPass = config.passphrase.trim().toLowerCase().replace(/[.,!?;:]+$/g, '');
  if (targetPass && clean === targetPass) {
    return { ok: true, method: 'passphrase' };
  }
  const targetPin = config.pin.trim();
  if (targetPin && attempt.trim() === targetPin) {
    return { ok: true, method: 'pin' };
  }
  return { ok: false };
}
