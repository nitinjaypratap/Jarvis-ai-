/**
 * Phase 14A guards: the ringtone library, the audio-settings model and the
 * "UI mute must never silence an alarm" rule.
 *
 * Tone checks run on the real DSP path (renderPresetSamples → Float32Array → WAV), so
 * a preset that would be inaudible on the phone fails here rather than in bed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_TONE_ID,
  FREQUENCY_LIMITS,
  LEGACY_TONE_IDS,
  RINGTONE_CATEGORY_LABELS,
  RINGTONE_COUNT,
  RINGTONE_PRESETS,
  TONE_SHAPES,
  buildShapePreset,
  clampHz,
  encodeBase64,
  encodeWavMono,
  getRingtone,
  peakAmplitude,
  rampGainAt,
  renderPresetSamples,
  renderRingtoneWavBase64,
  rmsDb,
} from './ringtones';
import {
  AUDIO_SETTINGS_STORAGE_KEY,
  DEFAULT_AUDIO_SETTINGS,
  VIBRATION_PATTERNS,
  channelSourceId,
  isValidStreamUrl,
  loadAudioSettings,
  sanitizeAudioSettings,
  saveAudioSettings,
} from './audioSettings';
import { CUSTOM_SOUND_LIMITS, customMediaRef, validateCustomSound } from './customSoundStore';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('library ships 25+ distinct built-in ringtones across 5 categories', () => {
  assert.ok(RINGTONE_COUNT >= 25, `expected at least 25 presets, got ${RINGTONE_COUNT}`);
  const ids = RINGTONE_PRESETS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, 'preset ids must be unique');
  const categories = new Set(RINGTONE_PRESETS.map((p) => p.category));
  assert.equal(categories.size, 5, 'loud / classic / zen / scifi / pulse');
  assert.deepEqual([...categories].sort(), ['classic', 'loud', 'pulse', 'scifi', 'zen']);
  assert.deepEqual(Object.keys(RINGTONE_CATEGORY_LABELS).sort(), ['classic', 'loud', 'pulse', 'scifi', 'zen']);
  for (const legacy of LEGACY_TONE_IDS) {
    assert.ok(getRingtone(legacy).id === legacy, `legacy tone '${legacy}' must still resolve`);
  }
  // every preset must be able to make sound at all
  for (const p of RINGTONE_PRESETS) {
    assert.ok(p.waves.length >= 2, `${p.id} needs at least two partials`);
    assert.ok(p.cadenceMs >= 250 && p.cadenceMs <= 8000, `${p.id} cadence out of range`);
  }
});

test('no preset renders silence, and loud categories are louder than zen', () => {
  const peaks = RINGTONE_PRESETS.map((p) => ({ id: p.id, peak: peakAmplitude(renderPresetSamples(p, { volume: 1 })) }));
  for (const entry of peaks) {
    assert.ok(entry.peak > 0.3, `preset ${entry.id} is too quiet (peak ${entry.peak})`);
    assert.ok(entry.peak <= 1.0001, `preset ${entry.id} clips (peak ${entry.peak})`);
  }
  const avg = (cat: string) =>
    peaks.filter((p) => getRingtone(p.id).category === cat).reduce((a, b, _i, arr) => a + b.peak / arr.length, 0);
  assert.ok(avg('loud') > avg('zen'), 'Loud Wake-Up must be louder than Soft Chimes & Zen');
  const muted = peakAmplitude(renderPresetSamples('air-raid', { volume: 0 }));
  assert.ok(muted < 0.02, 'volume 0 must actually be near-silent');
});

test('frequency slider is clamped to 250–2500 Hz for every shape', () => {
  assert.equal(clampHz(20), FREQUENCY_LIMITS.min);
  assert.equal(clampHz(9999), FREQUENCY_LIMITS.max);
  assert.equal(clampHz(870.6), 871);
  assert.equal(clampHz(Number.NaN), FREQUENCY_LIMITS.min);
  for (const shape of TONE_SHAPES) {
    for (const hz of [10, 250, 1400, 2500, 5000]) {
      const built = buildShapePreset(shape.id, clampHz(hz));
      for (const wave of built.waves) {
        assert.ok(wave.hz >= FREQUENCY_LIMITS.min, `${shape.id} partial below 250 Hz`);
        // upper limit applies to the base frequency; partials may stack octaves
        assert.ok(wave.hz <= FREQUENCY_LIMITS.max * 2.1, `${shape.id} partial absurdly high`);
      }
      assert.ok(peakAmplitude(renderPresetSamples(built, { volume: 1 })) > 0.3, `${shape.id}@${hz} rendered silent`);
    }
  }
});

test('gradual ramp starts soft and reaches full volume', () => {
  assert.equal(rampGainAt(0, 0, 1000), 1, 'ramp off means instant full volume');
  assert.equal(Math.round(rampGainAt(0, 2000, 1000) * 100) / 100, 0.45);
  assert.ok(rampGainAt(1, 2000, 1000) > rampGainAt(0, 2000, 1000));
  assert.equal(rampGainAt(40, 2000, 1000), 1);
});

test('alarm and timer audio settings stay independent and persist separately', () => {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };

  const loaded = loadAudioSettings();
  assert.notEqual(loaded.alarm.toneId, loaded.timer.toneId, 'defaults must differ per channel');
  assert.notEqual(loaded.alarm.vibration, loaded.timer.vibration);

  const changed = sanitizeAudioSettings({
    ...loaded,
    alarm: { ...loaded.alarm, toneId: 'air-raid', volume: 1, rampMs: 3000 },
  });
  assert.equal(changed.alarm.toneId, 'air-raid');
  assert.equal(changed.timer.toneId, loaded.timer.toneId, 'alarm edits must not touch the timer');
  saveAudioSettings(changed);
  assert.ok(store.has(AUDIO_SETTINGS_STORAGE_KEY));
  assert.equal(loadAudioSettings().alarm.rampMs, 3000);
  assert.equal(loadAudioSettings().timer.rampMs, loaded.timer.rampMs);
});

test('corrupt stored settings fall back to audible defaults', () => {
  const store = new Map<string, string>([[AUDIO_SETTINGS_STORAGE_KEY, '{{ not json']]);
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };
  const loaded = loadAudioSettings();
  assert.equal(loaded.silenceAlarms, false, 'a broken record must never mute alarms');
  assert.equal(loaded.alarm.volume, DEFAULT_AUDIO_SETTINGS.alarm.volume);

  const hostile = sanitizeAudioSettings({
    alarm: { toneId: 42, volume: 99, hz: 3, rampMs: -5, vibration: 'nope', cadenceMs: 'x' },
    timer: null,
    uiSfxMuted: 'yes',
    silenceAlarms: 1,
  });
  assert.equal(hostile.alarm.toneId, DEFAULT_AUDIO_SETTINGS.alarm.toneId);
  assert.ok(hostile.alarm.volume <= 1 && hostile.alarm.volume >= 0.05);
  assert.equal(hostile.alarm.hz, FREQUENCY_LIMITS.min);
  assert.ok(hostile.alarm.rampMs >= 0);
  assert.ok(VIBRATION_PATTERNS.some((v) => v.id === hostile.alarm.vibration));
  assert.ok(hostile.alarm.cadenceMs >= 200 && hostile.alarm.cadenceMs <= 8000);
  assert.equal(hostile.timer.toneId, DEFAULT_AUDIO_SETTINGS.timer.toneId);
  assert.equal(hostile.uiSfxMuted, false);
  assert.equal(hostile.silenceAlarms, false);
});

test('custom sound sources are validated honestly', () => {
  assert.equal(validateCustomSound('audio-file', { name: 'wake.mp3', mime: 'audio/mpeg', bytes: 1000 }).ok, true);
  assert.equal(validateCustomSound('audio-file', { name: 'sheet.pdf', mime: 'application/pdf' }).ok, false);
  assert.equal(
    validateCustomSound('audio-file', { name: 'big.wav', mime: 'audio/x-wav', bytes: CUSTOM_SOUND_LIMITS.maxBytes + 1 }).ok,
    false,
  );
  assert.equal(validateCustomSound('recording', { name: '', mime: 'audio/webm' }).ok, false, 'needs a name');
  assert.equal(validateCustomSound('video-file', { name: 'clip.mp4', mime: 'video/mp4' }).ok, true);
  assert.equal(validateCustomSound('video-file', { name: 'clip.txt', mime: 'text/plain' }).ok, false);
  assert.equal(
    validateCustomSound('audio-file', { name: 'a.mp3', mime: 'audio/mpeg', count: CUSTOM_SOUND_LIMITS.maxCount }).ok,
    false,
    'count cap must apply',
  );
  assert.equal(customMediaRef('x1'), 'idb://custom-sounds/x1');

  assert.equal(isValidStreamUrl('https://music.youtube.com/watch?v=1'), true);
  assert.equal(isValidStreamUrl('https://open.spotify.com/track/7c'), true);
  assert.equal(isValidStreamUrl('http://youtu.be/abc'), false, 'https only');
  assert.equal(isValidStreamUrl('https://evil.example.com/x'), false);
  assert.equal(
    validateCustomSound('stream-link', { name: 'Wake mix', url: 'https://youtube.com/watch?v=1' }).ok,
    true,
  );
  assert.equal(validateCustomSound('stream-link', { name: 'x', url: 'https://example.com' }).ok, false);
});

test('WAV output is a real 16-bit mono file that Android can play', () => {
  const samples = renderPresetSamples('air-raid', { volume: 0.9 });
  const wav = encodeWavMono(samples, 44100);
  const view = new DataView(wav.buffer);
  assert.equal(String.fromCharCode(wav[0], wav[1], wav[2], wav[3]), 'RIFF');
  assert.equal(String.fromCharCode(wav[8], wav[9], wav[10], wav[11]), 'WAVE');
  assert.equal(view.getUint16(20, true), 1, 'PCM format');
  assert.equal(view.getUint16(22, true), 1, 'mono');
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint16(34, true), 16, '16-bit');
  assert.equal(wav.length, 44 + samples.length * 2);
  assert.equal(view.getUint32(40, true), samples.length * 2);
  assert.ok(rmsDb(samples) > -25, 'rendered burst must carry real energy');

  const b64 = renderRingtoneWavBase64('jarvis-beacon', { volume: 1 });
  assert.equal(b64.slice(0, 5), 'UklGR', 'base64 of the RIFF tag');
  assert.equal(Buffer.from(b64, 'base64').subarray(8, 12).toString('ascii'), 'WAVE');
  assert.equal(encodeBase64(new Uint8Array([0, 1, 2, 253, 254, 255])), Buffer.from([0, 1, 2, 253, 254, 255]).toString('base64'));
});

test('UI FX mute can never silence an alarm', () => {
  const engine = read('src/chronos/soundEngine.ts');
  assert.match(engine, /private uiSfxMuted = false;/);
  assert.match(engine, /private alarmSilenced = false;/);
  assert.match(engine, /forAlarm \? this\.alarmSilenced : this\.uiSfxMuted/);
  assert.ok(!/setMuted\(next: boolean\)[\s\S]{0,120}stopAlarmLoop\(\)/.test(engine), 'setMuted must not stop the alarm loop');
  assert.match(engine, /public setAlarmSilenced\(next: boolean\)/);
  assert.match(engine, /navigator\.vibrate\?\.\(def\.pattern\)/, 'vibration patterns must actually fire');
});

test('ringtone controls, gear and settings sheet are rendered', () => {
  const controls = read('src/chronos/AudioControls.tsx');
  assert.match(controls, /data-testid=\{`audio-volume-\$\{scope\}`\}/);
  assert.match(controls, /data-testid=\{`audio-hz-\$\{scope\}`\}/);
  assert.match(controls, /data-testid=\{`audio-ramp-\$\{scope\}`\}/);
  assert.match(controls, /data-testid=\{`audio-test-\$\{scope\}`\}/);
  assert.match(controls, /data-testid="audio-add-file"/);
  assert.match(controls, /data-testid="audio-add-record"/);
  assert.match(controls, /data-testid="audio-add-stream"/);
  assert.match(controls, /data-testid="audio-search"/);
  assert.match(controls, /DRM streams cannot be downloaded/);

  const suite = read('src/chronos/ChronosQuantumSuite.tsx');
  assert.match(suite, /data-testid="cq-settings-btn"/);
  assert.match(suite, /data-testid="cq-settings-sheet"/);
  assert.match(suite, /data-testid="cq-silence-alarms"/);
  assert.match(suite, /AudioControls[\s\S]{0,160}scope="alarm"/);
  assert.match(suite, /AudioControls[\s\S]{0,160}scope="timer"/);
  assert.match(suite, /canScheduleNativeExactAlarms\(\)/, 'exact-alarm health row');
  assert.match(suite, /openAndroidAppInfoSettings\(\)/, 'battery settings row');
  assert.match(suite, /ringChannel\('alarm', alarm\.tone\)/, 'firing must honour the alarm channel');
  assert.match(suite, /ringChannel\('timer'\)/, 'timer completion must honour the timer channel');

  const alarmsPanel = read('src/chronos/AlarmsPanel.tsx');
  assert.match(alarmsPanel, /audioSlot\?: React\.ReactNode;/);
  const timerPanel = read('src/chronos/TimerPanel.tsx');
  assert.match(timerPanel, /audioSlot\?: React\.ReactNode;/);
  assert.match(timerPanel, /Timer Sound &amp; Vibration/);
});

test('channelSourceId maps shape mode onto the generator preset', () => {
  const asShape = { ...DEFAULT_AUDIO_SETTINGS.alarm, useShape: true, shape: 'loud-siren' as const };
  assert.equal(channelSourceId(asShape), 'shape-loud-siren');
  assert.equal(getRingtone(buildShapePreset('loud-siren', 900, channelSourceId(asShape)).id).category, 'loud');
  assert.equal(channelSourceId({ ...DEFAULT_AUDIO_SETTINGS.timer }), DEFAULT_AUDIO_SETTINGS.timer.toneId);
});
