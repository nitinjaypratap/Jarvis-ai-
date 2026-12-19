import assert from 'node:assert/strict';
import test from 'node:test';
import {
  VOICE_MOOD_PRESETS,
  classifyAudioInputDevice,
  getVoiceMoodPreset,
  recordVoiceCommandHabit,
  resolveHabitShortcut,
  type VoiceHabitStore,
} from './voicePersona';

test('VOICE_MOOD_PRESETS covers all 5 required moods with distinct speech settings', () => {
  const ids = VOICE_MOOD_PRESETS.map((m) => m.id);
  assert.deepEqual(ids, [
    'simple_assistant',
    'deep_understanding',
    'empathetic',
    'romantic',
    'cybernetic_hud',
  ]);
  const cyber = getVoiceMoodPreset('cybernetic_hud');
  const romantic = getVoiceMoodPreset('romantic');
  assert.ok(cyber.rate > romantic.rate);
  assert.ok(cyber.pitch < romantic.pitch);
});

test('classifyAudioInputDevice categorizes phone, bluetooth, earphone, and external mics', () => {
  assert.equal(classifyAudioInputDevice('AirPods Pro Hands-Free Bluetooth'), 'bluetooth');
  assert.equal(classifyAudioInputDevice('Wired 3.5mm Earphone Mic'), 'earphone');
  assert.equal(classifyAudioInputDevice('Internal Microphone'), 'phone_mic');
  assert.equal(classifyAudioInputDevice('Blue Yeti USB Studio Mic'), 'external');
});

test('recordVoiceCommandHabit tracks frequency and resolveHabitShortcut matches abbreviations', () => {
  let store: VoiceHabitStore = {
    commands: [],
    abbreviations: [
      { id: '1', shortcut: 'gm', expandedCommand: 'Open YouTube morning music', autoRun: true },
    ],
    smartGatingEnabled: true,
  };
  store = recordVoiceCommandHabit(store, 'open youtube', '2026-12-19T00:00:00.000Z');
  store = recordVoiceCommandHabit(store, 'Open YouTube', '2026-12-19T00:01:00.000Z');
  assert.equal(store.commands.length, 1);
  assert.equal(store.commands[0].count, 2);

  const match = resolveHabitShortcut(store, 'Jarvis gm');
  assert.equal(match.matched, true);
  assert.equal(match.expandedCommand, 'Open YouTube morning music');
  assert.equal(match.autoRun, true);

  const disabled = resolveHabitShortcut({ ...store, smartGatingEnabled: false }, 'gm');
  assert.equal(disabled.matched, false);
});
