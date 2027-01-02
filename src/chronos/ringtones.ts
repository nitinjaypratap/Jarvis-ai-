/**
 * CHRONOS ringtone library — 27 built-in tones in 5 categories, plus a pure-DSP
 * renderer that turns any preset into real PCM samples and a 16-bit mono WAV.
 *
 * Why this file is written as pure functions instead of calling Web Audio:
 * an alarm must ring when the WebView is dead, so the tone has to exist as *bytes*
 * that Android's MediaPlayer can play. Rendering the waveform in plain JS means the
 * exact same definition drives (a) the in-app preview, (b) the WAV handed to
 * `JarvisAlarmService`, and (c) the unit tests that prove no preset is silent.
 */

export type RingtoneCategory = 'loud' | 'classic' | 'zen' | 'scifi' | 'pulse';

export type ToneWaveType = 'sine' | 'square' | 'triangle' | 'sawtooth';

export interface ToneWave {
  /** carrier frequency in Hz, clamped to 250–2500 */
  hz: number;
  type: ToneWaveType;
  /** length of this partial in ms */
  durMs: number;
  /** relative amplitude 0..1 inside the burst */
  gain: number;
  /** offset from the start of the burst in ms */
  startMs: number;
  /** optional glide target */
  endHz?: number;
}

export interface RingtonePreset {
  id: string;
  name: string;
  category: RingtoneCategory;
  desc: string;
  waves: ToneWave[];
  /** repeat period of the burst in ms (cadence is what makes an alarm feel loud) */
  cadenceMs: number;
  /** audible portion of one burst in ms */
  dutyMs: number;
  /** ms to fade from `rampStart` to full level across repeats */
  rampMs: number;
  /** headroom 0..1 for this preset (sirens want more than zen bowls) */
  loudness: number;
}

export const RINGTONE_CATEGORY_LABELS: Record<RingtoneCategory, string> = {
  loud: 'Loud Wake-Up',
  classic: 'Classic Bells',
  zen: 'Soft Chimes & Zen',
  scifi: 'Electronic & Sci-Fi HUD',
  pulse: 'Rhythmic Pulses',
};

export const FREQUENCY_LIMITS = { min: 250, max: 2500 } as const;

export function clampHz(hz: number): number {
  if (!Number.isFinite(hz)) return FREQUENCY_LIMITS.min;
  return Math.min(FREQUENCY_LIMITS.max, Math.max(FREQUENCY_LIMITS.min, Math.round(hz)));
}

export function clampUnit(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

const W = (
  hz: number,
  type: ToneWaveType,
  durMs: number,
  gain: number,
  startMs = 0,
  endHz?: number,
): ToneWave => ({ hz: clampHz(hz), type, durMs, gain, startMs, endHz });

type Builder = (id: string, name: string, desc: string, waves: ToneWave[], tuning?: Partial<RingtonePreset>) => RingtonePreset;

const preset: Builder = (id, name, desc, waves, tuning = {}) => ({
  id,
  name,
  desc,
  category: tuning.category ?? 'scifi',
  waves,
  cadenceMs: tuning.cadenceMs ?? 1400,
  dutyMs: tuning.dutyMs ?? Math.max(300, waves.reduce((m, w) => Math.max(m, w.startMs + w.durMs), 0)),
  rampMs: tuning.rampMs ?? 900,
  loudness: tuning.loudness ?? 0.8,
});

// ── 1. Loud Wake-Up ──────────────────────────────────────────────────────────
const LOUD: RingtonePreset[] = [
  preset('air-raid', 'Air Raid Siren', 'Two-tone rising klaxon', [
    W(420, 'sawtooth', 700, 0.9, 0, 980),
    W(980, 'sawtooth', 700, 0.85, 700, 430),
  ], { category: 'loud', cadenceMs: 1900, dutyMs: 1450, rampMs: 500, loudness: 1 }),
  preset('thunder-clap', 'Thunder Clap', 'Low impact + bright crash', [
    W(260, 'square', 180, 0.95, 0, 320),
    W(1250, 'sawtooth', 420, 0.6, 40, 500),
    W(760, 'triangle', 620, 0.45, 220, 300),
  ], { category: 'loud', cadenceMs: 2200, dutyMs: 900, rampMs: 400, loudness: 1 }),
  preset('march-beeps', 'Marching Beeps', 'Six urgent square beeps', [0, 1, 2, 3, 4, 5].map((i) =>
    W(880, 'square', 110, 0.75, i * 180),
  ), { category: 'loud', cadenceMs: 1600, dutyMs: 1180, rampMs: 1100, loudness: 0.95 }),
  preset('rising-klwang', 'Rising Klawang', 'Metallic rising strike', [
    W(523, 'triangle', 520, 0.8, 0, 1300),
    W(1046, 'square', 380, 0.35, 60, 1580),
  ], { category: 'loud', cadenceMs: 1500, dutyMs: 620, loudness: 0.95 }),
  preset('blast-horn', 'Blast Horn', 'Short truck-horn stab', [
    W(330, 'sawtooth', 620, 0.9, 0, 348),
    W(660, 'square', 600, 0.4, 0, 690),
  ], { category: 'loud', cadenceMs: 2000, dutyMs: 700, rampMs: 300, loudness: 1 }),
  preset('staccato-shout', 'Staccato Shout', 'Alternating high-low bark', [
    W(1200, 'square', 90, 0.8, 0),
    W(700, 'square', 90, 0.8, 140),
    W(1200, 'square', 90, 0.8, 280),
    W(700, 'square', 90, 0.8, 420),
  ], { category: 'loud', cadenceMs: 1300, dutyMs: 560, loudness: 0.95 }),
];

// ── 2. Classic Bells ─────────────────────────────────────────────────────────
const bell = (id: string, name: string, desc: string, base: number, partials: number[], decay: number, cadence: number): RingtonePreset =>
  preset(id, name, desc, partials.map((mult, i) =>
    W(base * (i === 0 ? 1 : mult), i === 0 ? 'sine' : 'triangle', decay, i === 0 ? 0.85 : 0.34 / (i + 1), i * 20),
  ), { category: 'classic', cadenceMs: cadence, dutyMs: decay + 80, rampMs: 1200, loudness: 0.85 });

const CLASSIC: RingtonePreset[] = [
  bell('grand-bell', 'Grand Bell', 'Deep hall bell with shimmer', 392, [1, 2.01, 3.03, 4.2], 1400, 2400),
  bell('school-bell', 'School Bell', 'Bright ringing school bell', 880, [1, 2.76, 5.4], 700, 900),
  bell('clock-tower', 'Clock Tower', 'Slow hour strike', 262, [1, 2, 3.9], 1800, 2600),
  bell('pocket-chime', 'Pocket Watch Chime', 'Tiny twin chime', 1046, [1, 1.5, 2], 620, 1100),
  bell('temple-bell', 'Temple Bell', 'Bronze bowl strike', 330, [1, 2.4, 3.8], 1600, 2200),
];

// ── 3. Soft Chimes & Zen ─────────────────────────────────────────────────────
const ZEN: RingtonePreset[] = [
  bell('zen-bowl', 'Zen Bowl', 'Sustained singing bowl', 432, [1, 2.71, 4.16], 2000, 3000),
  preset('morning-dew', 'Morning Dew', 'Three soft drops', [
    W(1568, 'sine', 260, 0.6, 0, 1320),
    W(1976, 'sine', 240, 0.5, 320, 1568),
    W(2350, 'sine', 220, 0.4, 640, 1760),
  ], { category: 'zen', cadenceMs: 2600, dutyMs: 900, rampMs: 1500, loudness: 0.7 }),
  preset('four-note-ascend', 'Four Note Ascend', 'Rising gentle arpeggio', [523, 659, 784, 1047].map((hz, i) =>
    W(hz, 'sine', 420, 0.55, i * 200),
  ), { category: 'zen', cadenceMs: 2200, dutyMs: 1020, rampMs: 1400, loudness: 0.75 }),
  preset('bamboo-drop', 'Bamboo Drop', 'Hollow wood knock', [
    W(740, 'triangle', 160, 0.7, 0, 420),
    W(1480, 'sine', 120, 0.25, 20, 900),
    W(700, 'triangle', 160, 0.6, 620, 400),
  ], { category: 'zen', cadenceMs: 1800, dutyMs: 820, loudness: 0.7 }),
  preset('lunar-pad', 'Lunar Pad', 'Warm breathing pad', [
    W(262, 'sine', 1600, 0.5, 0, 294),
    W(392, 'triangle', 1500, 0.28, 120, 440),
  ], { category: 'zen', cadenceMs: 3200, dutyMs: 1700, rampMs: 1600, loudness: 0.65 }),
];

// ── 4. Electronic & Sci-Fi (JARVIS HUD) ─────────────────────────────────────
// 'pulse' | 'chime' | 'radar' keep their original ids so alarms saved before this
// upgrade continue to work untouched.
const SCIFI: RingtonePreset[] = [
  preset('pulse', 'Pulse Beacon', 'Rhythmic synth beacon', [
    W(660, 'square', 130, 0.55, 0, 880),
    W(660, 'square', 130, 0.55, 180, 880),
    W(880, 'sine', 200, 0.8, 360, 660),
  ], { category: 'scifi', cadenceMs: 1250, dutyMs: 620, loudness: 0.85 }),
  preset('chime', 'Orbital Chime', 'Harmonic orbital bell', [
    W(523, 'sine', 340, 0.7, 0),
    W(659, 'sine', 340, 0.62, 160),
    W(784, 'triangle', 480, 0.58, 320),
  ], { category: 'scifi', cadenceMs: 1250, dutyMs: 860, loudness: 0.85 }),
  preset('radar', 'Sonar Radar', 'Crisp sweeping sonar', [
    W(1120, 'sine', 240, 0.7, 0, 1480),
    W(1480, 'sine', 120, 0.5, 280, 980),
  ], { category: 'scifi', cadenceMs: 1250, dutyMs: 460, loudness: 0.9 }),
  preset('jarvis-beacon', 'JARVIS Beacon', 'Twin-tone reactor hail', [
    W(880, 'triangle', 220, 0.75, 0, 1320),
    W(1320, 'sine', 260, 0.6, 240, 880),
    W(660, 'square', 180, 0.3, 520, 990),
  ], { category: 'scifi', cadenceMs: 1500, dutyMs: 760, loudness: 0.92 }),
  preset('orbital-sweep', 'Orbital Sweep', 'Wide descending sweep', [
    W(2200, 'sine', 900, 0.6, 0, 420),
    W(1100, 'triangle', 900, 0.3, 100, 260),
  ], { category: 'scifi', cadenceMs: 2000, dutyMs: 1000, loudness: 0.88 }),
  preset('reactor-pulse', 'Reactor Pulse', 'Deep thrum with edge', [
    W(280, 'sawtooth', 300, 0.7, 0, 340),
    W(560, 'square', 260, 0.35, 60, 620),
    W(280, 'sawtooth', 300, 0.6, 420, 340),
  ], { category: 'scifi', cadenceMs: 1400, dutyMs: 780, loudness: 0.92 }),
  preset('cyber-siren', 'Cyber Siren', 'Fast two-step siren', [
    W(700, 'square', 260, 0.7, 0, 1600),
    W(1600, 'square', 260, 0.62, 280, 720),
  ], { category: 'scifi', cadenceMs: 1100, dutyMs: 580, loudness: 0.95 }),
  preset('hud-uplink', 'HUD Uplink', 'Ascending data chirps', [600, 900, 1300, 1800, 2300].map((hz, i) =>
    W(hz, 'square', 90, 0.55, i * 120),
  ), { category: 'scifi', cadenceMs: 1600, dutyMs: 640, loudness: 0.9 }),
];

// ── 5. Rhythmic Pulses ───────────────────────────────────────────────────────
const PULSE: RingtonePreset[] = [
  preset('heartbeat', 'Heartbeat', 'Lub-dub low thump', [
    W(300, 'sine', 140, 0.85, 0, 220),
    W(260, 'sine', 180, 0.7, 260, 190),
  ], { category: 'pulse', cadenceMs: 1000, dutyMs: 520, loudness: 0.8 }),
  preset('gallop', 'Gallop', 'Driving triple beat', [
    W(520, 'triangle', 100, 0.7, 0),
    W(520, 'triangle', 100, 0.7, 160),
    W(780, 'triangle', 160, 0.75, 320),
  ], { category: 'pulse', cadenceMs: 1100, dutyMs: 500, loudness: 0.85 }),
  preset('double-tap', 'Double Tap', 'Two crisp clicks, pause', [
    W(1400, 'square', 70, 0.7, 0),
    W(1400, 'square', 70, 0.7, 120),
  ], { category: 'pulse', cadenceMs: 900, dutyMs: 220, loudness: 0.82 }),
  preset('polybeat', 'Polybeat', 'Syncopated five-hit pattern', [0, 180, 300, 520, 700].map((startMs, i) =>
    W(i % 2 ? 1046 : 698, 'square', 90, i === 4 ? 0.85 : 0.6, startMs),
  ), { category: 'pulse', cadenceMs: 1500, dutyMs: 800, loudness: 0.88 }),
  preset('slow-throb', 'Slow Throb', 'Long fading swell', [
    W(250, 'sine', 1200, 0.8, 0, 268),
    W(500, 'triangle', 1100, 0.3, 100, 536),
  ], { category: 'pulse', cadenceMs: 2400, dutyMs: 1300, rampMs: 1400, loudness: 0.78 }),
];

export const RINGTONE_PRESETS: readonly RingtonePreset[] = [
  ...LOUD,
  ...CLASSIC,
  ...ZEN,
  ...SCIFI,
  ...PULSE,
];

export const RINGTONE_COUNT = RINGTONE_PRESETS.length;

const BY_ID = new Map<string, RingtonePreset>(RINGTONE_PRESETS.map((p) => [p.id, p]));

export const DEFAULT_TONE_ID = 'jarvis-beacon';
export const LEGACY_TONE_IDS: readonly string[] = ['pulse', 'chime', 'radar'];

/**
 * Never throws. `shape-<id>` resolves to the generator preset (880 Hz base — callers
 * that know the slider value pass their own hz to renderPresetSamples), and an
 * unknown/legacy id degrades to the default preset instead of going silent.
 */
export function getRingtone(id: string | null | undefined): RingtonePreset {
  const key = id ?? '';
  const direct = BY_ID.get(key);
  if (direct) return direct;
  if (key.startsWith('shape-')) {
    const shape = key.slice('shape-'.length);
    return buildShapePreset((TONE_SHAPE_IDS.includes(shape) ? shape : 'chime') as ToneShapeId, 880, key);
  }
  return BY_ID.get(DEFAULT_TONE_ID) ?? RINGTONE_PRESETS[0];
}

export function isKnownRingtone(id: string | null | undefined): boolean {
  return typeof id === 'string' && BY_ID.has(id);
}

export function ringtonesByCategory(): Array<{ category: RingtoneCategory; label: string; presets: RingtonePreset[] }> {
  return (Object.keys(RINGTONE_CATEGORY_LABELS) as RingtoneCategory[]).map((category) => ({
    category,
    label: RINGTONE_CATEGORY_LABELS[category],
    presets: RINGTONE_PRESETS.filter((p) => p.category === category),
  }));
}

// ── Tone shapes for the frequency slider ────────────────────────────────────

export type ToneShapeId = 'chime' | 'soft-pulse' | 'classic-beep' | 'loud-siren';

export const TONE_SHAPES: readonly { id: ToneShapeId; label: string; desc: string }[] = [
  { id: 'chime', label: 'Chime', desc: 'Bell partials, soft attack' },
  { id: 'soft-pulse', label: 'Soft Pulse', desc: 'Gentle sine pair, slow cadence' },
  { id: 'classic-beep', label: 'Classic Beep', desc: 'Even square beeps' },
  { id: 'loud-siren', label: 'Loud Siren', desc: 'Saw sweep, maximum headroom' },
];

/**
 * Build a preset from a single frequency + shape, so the Hz slider and shape chips
 * produce a genuinely different sound instead of a bare sine.
 */
const TONE_SHAPE_IDS: string[] = TONE_SHAPES.map((s) => s.id);

export function buildShapePreset(shape: ToneShapeId, hz: number, id = `shape-${shape}`): RingtonePreset {
  const base = clampHz(hz);
  switch (shape) {
    case 'chime':
      return preset(id, `Chime ${base} Hz`, 'Bell partials at the chosen pitch', [
        W(base, 'sine', 620, 0.85, 0),
        W(base * 2.01, 'triangle', 520, 0.32, 20),
        W(base * 3.03, 'sine', 420, 0.18, 40),
      ], { category: 'classic', cadenceMs: 1600, dutyMs: 700, loudness: 0.85 });
    case 'classic-beep':
      return preset(id, `Beep ${base} Hz`, 'Four even beeps', [0, 1, 2, 3].map((i) =>
        W(base, 'square', 120, 0.7, i * 200),
      ), { category: 'loud', cadenceMs: 1400, dutyMs: 800, loudness: 0.92 });
    case 'loud-siren':
      return preset(id, `Siren ${base} Hz`, 'Two-step siren on the chosen pitch', [
        W(base, 'sawtooth', 420, 0.9, 0, base * 2),
        W(base * 2, 'sawtooth', 420, 0.85, 460, base),
      ], { category: 'loud', cadenceMs: 1300, dutyMs: 940, rampMs: 400, loudness: 1 });
    case 'soft-pulse':
    default:
      return preset(id, `Pulse ${base} Hz`, 'Two soft pulses with a tail', [
        W(base, 'sine', 180, 0.7, 0),
        W(base * 1.5, 'sine', 200, 0.6, 220),
        W(base, 'triangle', 320, 0.4, 460),
      ], { category: 'pulse', cadenceMs: 1200, dutyMs: 800, rampMs: 1200, loudness: 0.75 });
  }
}

// ── Pure DSP ────────────────────────────────────────────────────────────────

function oscSample(type: ToneWaveType, phase: number): number {
  const p = phase - Math.floor(phase);
  switch (type) {
    case 'square':
      return p < 0.5 ? 1 : -1;
    case 'triangle':
      return 1 - 4 * Math.abs(p - 0.5);
    case 'sawtooth':
      return 2 * p - 1;
    case 'sine':
    default:
      return Math.sin(2 * Math.PI * p);
  }
}

/** Repeat gain for the gradual ramp: starts soft, reaches full by `rampMs`. */
export function rampGainAt(burstIndex: number, rampMs: number, cadenceMs: number): number {
  const index = Math.max(0, Math.trunc(burstIndex));
  if (rampMs <= 0) return 1;
  const burstsToFull = Math.max(1, Math.round(rampMs / Math.max(120, cadenceMs)));
  // first burst starts soft (0.45) so a 3 a.m. alarm fades up instead of blasting
  return Math.min(1, 0.45 + 0.55 * (index / burstsToFull));
}

export interface RenderOptions {
  sampleRate?: number;
  /** user volume 0..1 */
  volume?: number;
  /** extra gain applied to this burst (see rampGainAt) */
  burstGain?: number;
  /** total render length; defaults to dutyMs + 120 ms tail */
  lengthMs?: number;
}

/**
 * Render one burst to mono float samples in −1..1, soft-clipped with tanh so the
 * sum of several partials never wraps into crackle.
 */
export function renderPresetSamples(
  source: RingtonePreset | string,
  opts: RenderOptions = {},
): Float32Array {
  const p = typeof source === 'string' ? getRingtone(source) : source;
  const sampleRate = opts.sampleRate ?? 44100;
  const lengthMs = opts.lengthMs ?? Math.max(120, p.dutyMs) + 120;
  const total = Math.max(1, Math.round((lengthMs / 1000) * sampleRate));
  const out = new Float32Array(total);
  const volume = clampUnit(opts.volume ?? 0.8, 0.8);
  const burstGain = clampUnit(opts.burstGain ?? 1, 1);
  const scale = p.loudness * volume * burstGain;
  const attackSamples = Math.max(1, Math.round(0.006 * sampleRate));

  for (const wave of p.waves) {
    const startSample = Math.round((wave.startMs / 1000) * sampleRate);
    const count = Math.round((wave.durMs / 1000) * sampleRate);
    const f0 = clampHz(wave.hz);
    const f1 = wave.endHz === undefined ? f0 : clampHz(wave.endHz);
    let phase = 0;
    for (let i = 0; i < count; i += 1) {
      const idx = startSample + i;
      if (idx >= total) break;
      if (idx < 0) continue;
      const t = i / Math.max(1, count - 1);
      // exponential glide keeps the sweep musical instead of linear-chirpy
      const freq = f0 * Math.pow(f1 / f0, t);
      phase += freq / sampleRate;
      const attack = Math.min(1, i / attackSamples);
      const decay = Math.exp(-3.2 * t);
      const env = attack * decay;
      out[idx] += oscSample(wave.type, phase) * wave.gain * env * scale;
    }
  }

  for (let i = 0; i < total; i += 1) {
    out[i] = Math.tanh(out[i]);  // stays inside ±1.0, near-linear below ~0.4
  }
  return out;
}

export function peakAmplitude(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = Math.abs(samples[i]);
    if (v > peak) peak = v;
  }
  return peak;
}

/** RMS in dB, clamped; used by tests and the picker's loudness meter. */
export function rmsDb(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
  const rms = Math.sqrt(sum / Math.max(1, samples.length));
  return Math.max(-60, Math.round(20 * Math.log10(Math.max(1e-6, rms)) * 10) / 10);
}

const WAV_HEADER_BYTES = 44;

/** 16-bit little-endian PCM mono WAV — exactly what Android MediaPlayer expects. */
export function encodeWavMono(samples: Float32Array, sampleRate = 44100): Uint8Array {
  const bytes = new Uint8Array(WAV_HEADER_BYTES + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const writeTag = (offset: number, tag: string) => {
    for (let i = 0; i < tag.length; i += 1) view.setUint8(offset + i, tag.charCodeAt(i));
  };
  const dataBytes = samples.length * 2;
  writeTag(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeTag(8, 'WAVE');
  writeTag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeTag(36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(WAV_HEADER_BYTES + i * 2, Math.round(clamped * 32767), true);
  }
  return bytes;
}

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** base64 for the JS→Android bridge (kept dependency-free so node tests can check it). */
export function encodeBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += B64_ALPHABET[(n >> 18) & 63] + B64_ALPHABET[(n >> 12) & 63];
    out += i + 1 < bytes.length ? B64_ALPHABET[(n >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64_ALPHABET[n & 63] : '=';
  }
  return out;
}

/** Full pipeline: preset id + settings → WAV bytes (for storage/native) as base64. */
export function renderRingtoneWavBase64(id: string, opts: RenderOptions = {}): string {
  const p = getRingtone(id);
  return encodeBase64(encodeWavMono(renderPresetSamples(p, opts), opts.sampleRate ?? 44100));
}

/** Short, deterministic summary for tests and the picker UI ("0:01 · 3 partials"). */
export function describeRingtone(id: string): { partials: number; burstMs: number; cadenceMs: number; peak: number } {
  const p = getRingtone(id);
  return {
    partials: p.waves.length,
    burstMs: p.dutyMs,
    cadenceMs: p.cadenceMs,
    peak: Math.round(peakAmplitude(renderPresetSamples(p, { volume: 1 }) as Float32Array) * 100) / 100,
  };
}
