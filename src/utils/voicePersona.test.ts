import assert from 'node:assert/strict';
import test from 'node:test';
import {
  VOICE_MOOD_PRESETS,
  classifyAudioInputDevice,
  getVoiceMoodPreset,
  insertTranscriptAtCursor,
  recordVoiceCommandHabit,
  resolveHabitShortcut,
  verifyOwnerAuthorization,
  type VoiceHabitStore,
} from './voicePersona';

test('VOICE_MOOD_PRESETS covers all 5 redesigned personas with distinct speeds', () => {
  const labels = VOICE_MOOD_PRESETS.map((m) => m.label);
  assert.deepEqual(labels, [
    'Tactical HUD',
    'Analytical Genius',
    'Empathetic Warm',
    'Romantic Soft',
    'Ultra Speed',
  ]);
  const speed = getVoiceMoodPreset('cybernetic_hud');
  const soft = getVoiceMoodPreset('romantic');
  assert.ok(speed.rate > soft.rate);
});

test('insertTranscriptAtCursor appends with spacing and replaces cursor selection cleanly', () => {
  assert.equal(insertTranscriptAtCursor('', 'hello world'), 'hello world');
  assert.equal(insertTranscriptAtCursor('Call', 'Mom'), 'Call Mom');
  assert.equal(insertTranscriptAtCursor('Call ', 'Mom'), 'Call Mom');
  assert.equal(insertTranscriptAtCursor('Say hello now', 'warm', 4, 9), 'Say warm now');
  assert.equal(insertTranscriptAtCursor('ab', 'X', 1, 1), 'a X b');
});

test('verifyOwnerAuthorization checks local passphrase or PIN fallback honestly', () => {
  const cfg = {
    enabled: true,
    passphrase: 'Open Command Deck',
    pin: '4826',
    requireForSensitive: true,
  };
  assert.deepEqual(verifyOwnerAuthorization('open command deck.', cfg), {
    ok: true,
    method: 'passphrase',
  });
  assert.deepEqual(verifyOwnerAuthorization('4826', cfg), {
    ok: true,
    method: 'pin',
  });
  assert.deepEqual(verifyOwnerAuthorization('wrong phrase', cfg), { ok: false });
  assert.deepEqual(verifyOwnerAuthorization('anything', { ...cfg, enabled: false }), {
    ok: true,
  });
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
});
