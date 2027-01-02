import assert from 'node:assert/strict';
import test from 'node:test';
import {
  VOICE_MOOD_PRESETS,
  buildOfflineMonitoringFallback,
  buildPersonaMonitoringGreeting,
  buildTaskSyncReply,
  classifyAudioInputDevice,
  deriveVoiceDnaFromMetrics,
  extractTasksHeuristicFromSpeech,
  getTimeGreetingWindow,
  getVoiceMoodPreset,
  insertTranscriptAtCursor,
  normalizePersonaId,
  recordVoiceCommandHabit,
  resolveHabitShortcut,
  selectBestVoiceForPersona,
  verifyOwnerAuthorization,
  type VoiceHabitStore,
} from './voicePersona';

test('VOICE_MOOD_PRESETS covers all 6 expanded personas with gender & pitch/rate targets', () => {
  const ids = VOICE_MOOD_PRESETS.map((m) => m.id);
  assert.deepEqual(ids, [
    'girlfriend',
    'bestie',
    'grok',
    'siri_alexa',
    'gemini_prime',
    'neural_dna',
  ]);
  const gf = getVoiceMoodPreset('girlfriend');
  const bestie = getVoiceMoodPreset('bestie');
  const grok = getVoiceMoodPreset('grok');
  assert.equal(gf.gender, 'female');
  assert.equal(gf.pitch, 1.15);
  assert.equal(gf.rate, 0.92);
  assert.equal(bestie.gender, 'male');
  assert.equal(bestie.pitch, 0.95);
  assert.equal(bestie.rate, 1.08);
  assert.equal(grok.gender, 'male');
  assert.equal(grok.pitch, 0.88);
  assert.equal(grok.rate, 1.12);
  assert.equal(normalizePersonaId('romantic'), 'girlfriend');
  assert.equal(normalizePersonaId('cybernetic_hud'), 'grok');
});

test('selectBestVoiceForPersona matches female and male browser voices accurately', () => {
  const mockVoices = [
    { name: 'Microsoft David - English (United States)', lang: 'en-US' },
    { name: 'Microsoft Zira - English (United States)', lang: 'en-US' },
    { name: 'Google UK English Male', lang: 'en-GB' },
    { name: 'Google हिन्दी', lang: 'hi-IN' },
  ];
  assert.equal(
    selectBestVoiceForPersona(mockVoices, 'female', '', 'en-US')?.name,
    'Microsoft Zira - English (United States)',
  );
  assert.equal(
    selectBestVoiceForPersona(mockVoices, 'male', '', 'en-US')?.name,
    'Microsoft David - English (United States)',
  );
  assert.equal(
    selectBestVoiceForPersona(mockVoices, 'female', 'Google UK English Male', 'en-US')?.name,
    'Google UK English Male',
  );
});

test('selectBestVoiceForPersona ranks an exact-locale voice above a mismatched-locale "natural" voice', () => {
  // Regression: "Google UK English Male" used to beat the en-US voice for an
  // en-US request because the name-based natural-quality bonus outweighed the
  // locale match.
  const voices = [
    { name: 'Microsoft David - English (United States)', lang: 'en-US' },
    { name: 'Google UK English Male', lang: 'en-GB' },
  ];
  assert.equal(
    selectBestVoiceForPersona(voices, 'male', '', 'en-US')?.name,
    'Microsoft David - English (United States)',
  );
  // The same list asked for en-GB must flip to the en-GB voice.
  assert.equal(
    selectBestVoiceForPersona(voices, 'male', '', 'en-GB')?.name,
    'Google UK English Male',
  );
  // An explicit user preference still overrides scoring entirely.
  assert.equal(
    selectBestVoiceForPersona(voices, 'male', 'Google UK English Male', 'en-US')?.name,
    'Google UK English Male',
  );
  // No voices at all must stay undefined rather than guessing.
  assert.equal(selectBestVoiceForPersona([], 'male', '', 'en-US'), undefined);
});

test('getTimeGreetingWindow and buildPersonaMonitoringGreeting cover all 4 time slots', () => {
  assert.equal(getTimeGreetingWindow(new Date('2026-12-19T08:00:00')), 'morning');
  assert.equal(getTimeGreetingWindow(new Date('2026-12-19T14:00:00')), 'afternoon');
  assert.equal(getTimeGreetingWindow(new Date('2026-12-19T19:00:00')), 'evening');
  assert.equal(getTimeGreetingWindow(new Date('2026-12-19T23:30:00')), 'late_night');
  assert.equal(getTimeGreetingWindow(new Date('2026-12-19T02:15:00')), 'late_night');

  assert.match(
    buildPersonaMonitoringGreeting('girlfriend', new Date('2026-12-19T08:30:00')),
    /Good morning Commander/i,
  );
  assert.match(
    buildPersonaMonitoringGreeting('bestie', new Date('2026-12-19T08:30:00')),
    /good morning bhai/i,
  );
});

test('extractTasksHeuristicFromSpeech, buildOfflineMonitoringFallback, and buildTaskSyncReply extract & announce tasks', () => {
  const tasks = extractTasksHeuristicFromSpeech(
    'I am feeling tired but remind me to submit report at 5pm and go to gym',
  );
  assert.ok(tasks.length >= 1);
  assert.ok(tasks.some((t) => /submit report/i.test(t.title)));

  const offline = buildOfflineMonitoringFallback('Remind me to call client at 4pm', 'bestie');
  assert.equal(offline.fallback, true);
  assert.ok(offline.detected_tasks.length >= 1);

  const spoken = buildTaskSyncReply(
    'Sorted bhai!',
    [{ title: 'Submit report', time: '5pm', category: 'Work' }],
    'bestie',
  );
  assert.match(spoken, /By the way, maine 'Submit report' aapki task list me add kar diya hai/i);
});

test('deriveVoiceDnaFromMetrics produces bounded pitch, rate, and volume hints', () => {
  const profile = deriveVoiceDnaFromMetrics({
    sourceName: 'my-voice.wav',
    durationSec: 4.5,
    avgRms: 0.18,
    zeroCrossingRate: 0.12,
  });
  assert.equal(profile.sourceName, 'my-voice.wav');
  assert.ok(profile.suggestedPitch >= 0.82 && profile.suggestedPitch <= 1.26);
  assert.ok(profile.suggestedRate >= 0.88 && profile.suggestedRate <= 1.18);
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
