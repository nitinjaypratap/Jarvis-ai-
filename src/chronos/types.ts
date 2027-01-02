import { RINGTONE_PRESETS } from './ringtones';
export type SuiteThemeId = 'cyan' | 'amber' | 'violet' | 'emerald';
export type SuiteModuleId = 'chronos' | 'quantum';
export type ChronosTabId = 'clock' | 'world' | 'stopwatch' | 'timer' | 'alarms' | 'schedule';
export type ClockFaceStyle = 'orbital' | 'flip';

/**
 * A ringtone id from the CHRONOS library (27+ presets, see ringtones.ts). Kept as a
 * plain string so custom/shape ids round-trip; legacy values 'pulse' | 'chime' |
 * 'radar' are still valid preset ids, so alarms saved before the upgrade work.
 */
export type AlarmToneId = string;
export type CalcModeId = 'standard' | 'scientific' | 'converter' | 'ar';
export type ArToolId = 'distance' | 'speed' | 'ocr';
export type DistanceUnitId = 'cm' | 'm' | 'in' | 'ft';
export type SpeedUnitId = 'kmh' | 'ms' | 'mph';
export type AngleMode = 'DEG' | 'RAD';
export type UnitCategoryId = 'length' | 'weight' | 'temperature' | 'speed' | 'storage' | 'area' | 'volume';

export interface MathOcrResult {
  expression: string;
  result: string;
  steps: string[];
  latex?: string;
  summary: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface SuiteThemeDef {
  id: SuiteThemeId;
  label: string;
  hex: string;
  rgb: string;
  secondaryHex: string;
}

export const SUITE_THEMES: readonly SuiteThemeDef[] = [
  { id: 'cyan', label: 'Cyber Cyan', hex: '#00f0ff', rgb: '0, 240, 255', secondaryHex: '#0ea5e9' },
  { id: 'amber', label: 'Solar Amber', hex: '#ffb703', rgb: '255, 183, 3', secondaryHex: '#fb923c' },
  { id: 'violet', label: 'Quantum Violet', hex: '#e040fb', rgb: '224, 64, 251', secondaryHex: '#a855f7' },
  { id: 'emerald', label: 'Emerald Matrix', hex: '#00f59b', rgb: '0, 245, 155', secondaryHex: '#10b981' },
] as const;

export function getSuiteTheme(id: SuiteThemeId): SuiteThemeDef {
  return SUITE_THEMES.find((t) => t.id === id) ?? SUITE_THEMES[0];
}

export interface WorldClockCity {
  id: string;
  city: string;
  region: string;
  timeZone: string;
}

export const WORLD_CITY_DIRECTORY: readonly WorldClockCity[] = [
  { id: 'new-york', city: 'New York', region: 'United States', timeZone: 'America/New_York' },
  { id: 'los-angeles', city: 'Los Angeles', region: 'United States', timeZone: 'America/Los_Angeles' },
  { id: 'chicago', city: 'Chicago', region: 'United States', timeZone: 'America/Chicago' },
  { id: 'toronto', city: 'Toronto', region: 'Canada', timeZone: 'America/Toronto' },
  { id: 'sao-paulo', city: 'São Paulo', region: 'Brazil', timeZone: 'America/Sao_Paulo' },
  { id: 'london', city: 'London', region: 'United Kingdom', timeZone: 'Europe/London' },
  { id: 'paris', city: 'Paris', region: 'France', timeZone: 'Europe/Paris' },
  { id: 'berlin', city: 'Berlin', region: 'Germany', timeZone: 'Europe/Berlin' },
  { id: 'zurich', city: 'Zurich', region: 'Switzerland', timeZone: 'Europe/Zurich' },
  { id: 'moscow', city: 'Moscow', region: 'Russia', timeZone: 'Europe/Moscow' },
  { id: 'cairo', city: 'Cairo', region: 'Egypt', timeZone: 'Africa/Cairo' },
  { id: 'dubai', city: 'Dubai', region: 'UAE', timeZone: 'Asia/Dubai' },
  { id: 'mumbai', city: 'Mumbai', region: 'India', timeZone: 'Asia/Kolkata' },
  { id: 'delhi', city: 'New Delhi', region: 'India', timeZone: 'Asia/Kolkata' },
  { id: 'bangkok', city: 'Bangkok', region: 'Thailand', timeZone: 'Asia/Bangkok' },
  { id: 'singapore', city: 'Singapore', region: 'Singapore', timeZone: 'Asia/Singapore' },
  { id: 'hong-kong', city: 'Hong Kong', region: 'China', timeZone: 'Asia/Hong_Kong' },
  { id: 'shanghai', city: 'Shanghai', region: 'China', timeZone: 'Asia/Shanghai' },
  { id: 'seoul', city: 'Seoul', region: 'South Korea', timeZone: 'Asia/Seoul' },
  { id: 'tokyo', city: 'Tokyo', region: 'Japan', timeZone: 'Asia/Tokyo' },
  { id: 'sydney', city: 'Sydney', region: 'Australia', timeZone: 'Australia/Sydney' },
  { id: 'auckland', city: 'Auckland', region: 'New Zealand', timeZone: 'Pacific/Auckland' },
  { id: 'honolulu', city: 'Honolulu', region: 'United States', timeZone: 'Pacific/Honolulu' },
  { id: 'utc', city: 'UTC', region: 'Coordinated Universal Time', timeZone: 'UTC' },
] as const;

export const DEFAULT_WORLD_CITIES: WorldClockCity[] = [
  WORLD_CITY_DIRECTORY.find((c) => c.id === 'new-york')!,
  WORLD_CITY_DIRECTORY.find((c) => c.id === 'london')!,
  WORLD_CITY_DIRECTORY.find((c) => c.id === 'mumbai')!,
  WORLD_CITY_DIRECTORY.find((c) => c.id === 'tokyo')!,
];

export interface ChronosAlarm {
  id: string;
  hour: number;
  minute: number;
  label: string;
  days: number[]; // 0=Sun .. 6=Sat
  tone: AlarmToneId;
  enabled: boolean;
  snoozedUntilMs?: number | null;
}

export interface CalcHistoryEntry {
  id: string;
  expression: string;
  result: string;
  timestamp: string;
  angleMode: AngleMode;
}

export interface StopwatchLap {
  id: string;
  index: number;
  splitMs: number;
  totalMs: number;
}

export interface SuitePreferences {
  theme: SuiteThemeId;
  fxEnabled: boolean;
  soundMuted: boolean;
  activeModule: SuiteModuleId;
  chronosTab: ChronosTabId;
  clockFace: ClockFaceStyle;
  use24Hour: boolean;
  showMilliseconds: boolean;
  calcMode: CalcModeId;
  angleMode: AngleMode;
}

export const DEFAULT_SUITE_PREFS: SuitePreferences = {
  theme: 'cyan',
  fxEnabled: true,
  soundMuted: false,
  activeModule: 'chronos',
  chronosTab: 'clock',
  clockFace: 'orbital',
  use24Hour: false,
  showMilliseconds: false,
  calcMode: 'standard',
  angleMode: 'DEG',
};

export const CQ_STORAGE_KEYS = {
  prefs: 'jarvis_cq_prefs_v1',
  worldCities: 'jarvis_cq_world_cities_v1',
  alarms: 'jarvis_cq_alarms_v1',
  calcHistory: 'jarvis_cq_calc_history_v1',
  calcMemory: 'jarvis_cq_calc_memory_v1',
} as const;

export const DAY_LABELS: readonly { dayIndex: number; short: string }[] = [
  { dayIndex: 1, short: 'Mon' },
  { dayIndex: 2, short: 'Tue' },
  { dayIndex: 3, short: 'Wed' },
  { dayIndex: 4, short: 'Thu' },
  { dayIndex: 5, short: 'Fri' },
  { dayIndex: 6, short: 'Sat' },
  { dayIndex: 0, short: 'Sun' },
] as const;

/** Registry-backed list: the picker gets every built-in for free. */
export const ALARM_TONES: readonly { id: AlarmToneId; label: string; desc: string }[] = RINGTONE_PRESETS.map(
  (p) => ({ id: p.id, label: p.name, desc: p.desc }),
);
