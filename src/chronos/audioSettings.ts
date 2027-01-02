/**
 * Independent audio/haptics settings for ALARM and TIMER.
 *
 * They are deliberately separate objects that happen to share one storage key: an
 * alarm wants a loud siren with a long ramp, a cooking timer wants a soft chime.
 * Everything is validated on load because the persisted shape can be from any older
 * version of the app (or hand-edited), and a bad value must never silence an alarm.
 */
import { DEFAULT_TONE_ID, TONE_SHAPES, clampHz, getRingtone, isKnownRingtone, type ToneShapeId } from './ringtones';

export type VibrationPatternId = 'off' | 'gentle' | 'heartbeat' | 'strong' | 'only';

export const VIBRATION_PATTERNS: readonly { id: VibrationPatternId; label: string; pattern: number[] }[] = [
  { id: 'off', label: 'Off', pattern: [] },
  { id: 'gentle', label: 'Gentle', pattern: [0, 120, 240, 120] },
  { id: 'heartbeat', label: 'Heartbeat', pattern: [0, 90, 140, 220, 420] },
  { id: 'strong', label: 'Strong Pulse', pattern: [0, 260, 120, 260] },
  /** alarm never sounds, only vibrates — still needs a pattern for the scheduler */
  { id: 'only', label: 'Vibrate Only', pattern: [0, 300, 200, 300] },
] as const;

export const AUDIO_SETTINGS_STORAGE_KEY = 'jarvis_chronos_audio_settings_v1';

export interface ChannelAudioSettings {
  toneId: string;
  /** 0..1 user volume for this channel */
  volume: number;
  /** base frequency for shape-generated tones */
  hz: number;
  shape: ToneShapeId;
  /** true = use the shape/hz generator instead of a library preset */
  useShape: boolean;
  /** burst repeat period in ms (overrides the preset cadence when > 0) */
  cadenceMs: number;
  /** gradual ramp across repeats in ms; 0 = instant full volume */
  rampMs: number;
  vibration: VibrationPatternId;
  /** explicit "no sound, only haptics" */
  vibrateOnly: boolean;
  /**
   * Streaming wake-up link (YouTube / YT Music / Spotify). It can never be the alarm
   * source — it is opened after the loud fallback rings. See the note in the picker.
   */
  streamUrl?: string | null;
  /** custom sounds: recorded / file / system ringtone, addressed by mediaRef */
  customTones?: CustomTone[];
}

export interface CustomTone {
  id: string;
  name: string;
  /** 'idb://…' blob pointer — never inline bytes in the settings record */
  mediaRef: string;
  /** so the UI can label the source honestly */
  source: 'audio-file' | 'recording' | 'video-file' | 'system-ringtone' | 'stream-link';
  /** ms of silence to skip when a source cannot actually be played as an alarm */
  fallbackToneId: string;
  createdAtIso: string;
}

export interface ChronosAudioSettings {
  alarm: ChannelAudioSettings;
  timer: ChannelAudioSettings;
  /** UI sound effects (clicks/toggles) — never affects alarm audibility */
  uiSfxMuted: boolean;
  /** the only switch allowed to silence an alarm, and it is explicit + visible */
  silenceAlarms: boolean;
  version: 1;
}

const SHAPE_IDS = TONE_SHAPES.map((s) => s.id);
const VIB_IDS = VIBRATION_PATTERNS.map((v) => v.id);

function makeChannel(toneId: string, over: Partial<ChannelAudioSettings> = {}): ChannelAudioSettings {
  const p = getRingtone(toneId);
  return {
    toneId,
    volume: 0.85,
    hz: p.waves[0]?.hz ?? 880,
    shape: 'loud-siren',
    useShape: false,
    cadenceMs: p.cadenceMs,
    rampMs: p.rampMs,
    vibration: 'strong',
    vibrateOnly: false,
    streamUrl: null,
    customTones: [],
    ...over,
  };
}

export const DEFAULT_AUDIO_SETTINGS: ChronosAudioSettings = {
  alarm: makeChannel(DEFAULT_TONE_ID, { volume: 0.95, rampMs: 1200, vibration: 'heartbeat' }),
  timer: makeChannel('chime', { volume: 0.8, rampMs: 0, vibration: 'gentle', shape: 'chime' }),
  uiSfxMuted: false,
  silenceAlarms: false,
  version: 1,
};

const num = (value: unknown, fallback: number, min: number, max: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

const bool = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function sanitizeChannel(raw: unknown, fallback: ChannelAudioSettings): ChannelAudioSettings {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const r = raw as Partial<ChannelAudioSettings>;
  const toneId =
    typeof r.toneId === 'string' && (isKnownRingtone(r.toneId) || r.toneId.startsWith('custom:') || r.toneId.startsWith('shape-'))
      ? r.toneId
      : fallback.toneId;
  const cadence = num(r.cadenceMs, fallback.cadenceMs, 200, 8000);
  const streamUrl =
    typeof r.streamUrl === 'string' && /^https:\/\//i.test(r.streamUrl) ? r.streamUrl : null;
  return {
    toneId,
    volume: num(r.volume, fallback.volume, 0.05, 1),
    hz: clampHz(typeof r.hz === 'number' ? r.hz : fallback.hz),
    shape: oneOf(r.shape, SHAPE_IDS, fallback.shape),
    useShape: bool(r.useShape, false),
    cadenceMs: cadence,
    rampMs: num(r.rampMs, fallback.rampMs, 0, 8000),
    vibration: oneOf(r.vibration, VIB_IDS, fallback.vibration),
    vibrateOnly: bool(r.vibrateOnly, false),
    streamUrl,
    customTones: Array.isArray(r.customTones)
      ? r.customTones
          .filter((t): t is CustomTone => Boolean(t) && typeof t === 'object' && typeof (t as CustomTone).mediaRef === 'string')
          .slice(0, 40)
      : [],
  };
}

export function sanitizeAudioSettings(raw: unknown): ChronosAudioSettings {
  if (!raw || typeof raw !== 'object') return structuredCloneSafe(DEFAULT_AUDIO_SETTINGS);
  const r = raw as Partial<ChronosAudioSettings>;
  return {
    alarm: sanitizeChannel(r.alarm, DEFAULT_AUDIO_SETTINGS.alarm),
    timer: sanitizeChannel(r.timer, DEFAULT_AUDIO_SETTINGS.timer),
    uiSfxMuted: bool(r.uiSfxMuted, false),
    // default to audible: a corrupt record must never silently disable alarms
    silenceAlarms: bool(r.silenceAlarms, false),
    version: 1,
  };
}

function structuredCloneSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function loadAudioSettings(): ChronosAudioSettings {
  try {
    const raw = localStorage.getItem(AUDIO_SETTINGS_STORAGE_KEY);
    if (!raw) return structuredCloneSafe(DEFAULT_AUDIO_SETTINGS);
    const parsed: unknown = JSON.parse(raw);
    const settings = sanitizeAudioSettings(parsed);
    // One-time migration: the old FX mute toggle used to gate alarms too. Carry it
    // across as a UI-only preference and leave alarms sounding.
    const legacy = parsed && typeof parsed === 'object' && 'soundMuted' in (parsed as Record<string, unknown>);
    if (legacy) settings.uiSfxMuted = Boolean((parsed as { soundMuted?: unknown }).soundMuted);
    return settings;
  } catch {
    return structuredCloneSafe(DEFAULT_AUDIO_SETTINGS);
  }
}

export function saveAudioSettings(settings: ChronosAudioSettings): void {
  try {
    localStorage.setItem(AUDIO_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // quota/blocked storage must not break the alarm UI
  }
}

/** Which preset/shape a channel actually sounds like right now. */
export function channelSourceId(settings: ChannelAudioSettings): string {
  return settings.useShape ? `shape-${settings.shape}` : settings.toneId;
}

export function isValidStreamUrl(url: string): boolean {
  if (!/^https:\/\//i.test(url.trim())) return false;
  return /(^|\.)((youtube\.com|youtu\.be|music\.youtube\.com|open\.spotify\.com))\//i.test(new URL(url.trim()).hostname) ||
    /(^|\.)((youtube\.com|youtu\.be|spotify\.com))$/i.test(new URL(url.trim()).hostname);
}
