import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyStepActionUpdate,
  createStepForAction,
  upsertSavedRoutine,
  type ExecutableCommandStep,
  type SavedCommandRoutine,
} from './commandRoutines';
import {
  buildAiContextMemoryDigest,
  clearMemoriesForLayer,
  isMemoryLayerEnabled,
} from './jarvisV2Engine';
import {
  BESTIE_PRESETS,
  GIRLFRIEND_PRESETS,
} from './v4Experience';
import {
  computeEffectiveVoiceAudioParams,
  selectBestVoiceForPersona,
} from './voicePersona';
import {
  ANDROID_LAN_SERVER_HINT,
  checkLocalVoiceHealth,
  isLoopbackVoiceServerUrl,
  normalizeLocalVoiceServerUrl,
} from '../lib/localVoiceServer';
import type { MemoryEntry } from '../types/jarvis';

test('applyStepActionUpdate replaces Summarize Screen with YouTube Auto-Play cleanly', () => {
  const stale: ExecutableCommandStep = {
    id: 'step_1',
    action: 'summarize_screen_speak',
    label: 'Summarize Screen & Speak',
    param: 'Explain active screen',
    status: 'done',
    stage: 'reason_fetch',
    agent: 'Brain Agent',
    resultNote: 'Old summary',
  };

  const updated = applyStepActionUpdate(stale, 'youtube_search');
  assert.equal(updated.action, 'youtube_search');
  assert.equal(updated.label, 'YouTube Auto-Play');
  assert.equal(updated.param, 'lofi focus music');
  assert.equal(updated.status, 'pending');
  assert.equal(updated.resultNote, undefined);
  assert.equal(updated.agent, 'Device Agent');
  assert.equal(updated.stage, 'execute_native');
});

test('upsertSavedRoutine updates active routine in place without duplicating stale Summarize Screen routines', () => {
  const initial: SavedCommandRoutine = {
    id: 'r_1',
    title: 'Summarize Screen & Speak',
    goal: 'Summarize screen',
    steps: [createStepForAction('summarize_screen_speak')],
    createdAt: '2026-12-01T00:00:00Z',
  };
  const updated: SavedCommandRoutine = {
    ...initial,
    title: 'YouTube Auto-Play',
    steps: [createStepForAction('youtube_search', 'lofi beats')],
  };

  const list = upsertSavedRoutine([initial], updated);
  assert.equal(list.length, 1);
  assert.equal(list[0].steps[0].action, 'youtube_search');
  assert.equal(list[0].title, 'YouTube Auto-Play');
});

test('Three-Layer Memory settings filter digest injection and clear single layer cleanly', () => {
  const memories: MemoryEntry[] = [
    {
      id: 'm1',
      layer: 'short_term',
      category: 'frequent_command',
      key: 'Last Command',
      value: 'Play lofi',
      usageCount: 3,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'm2',
      layer: 'long_term',
      category: 'preference',
      key: 'Theme',
      value: 'Dark',
      usageCount: 5,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'm3',
      layer: 'ai_context',
      category: 'conversation_summaries',
      key: 'Recap',
      value: 'Building voice lab',
      usageCount: 2,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  assert.equal(
    isMemoryLayerEnabled('short_term', { shortTermEnabled: false, longTermEnabled: true, aiContextEnabled: true }),
    false,
  );
  assert.match(
    buildAiContextMemoryDigest(memories, 8, { shortTermEnabled: true, longTermEnabled: true, aiContextEnabled: false }),
    /paused/i,
  );
  const withoutShort = buildAiContextMemoryDigest(memories, 8, {
    shortTermEnabled: false,
    longTermEnabled: true,
    aiContextEnabled: true,
  });
  assert.ok(!withoutShort.includes('Play lofi'));
  assert.ok(withoutShort.includes('Dark'));

  const clearedShort = clearMemoriesForLayer(memories, 'short_term');
  assert.equal(clearedShort.length, 2);
  assert.ok(clearedShort.every((m) => m.layer !== 'short_term'));
});

test('Voice presets have distinct pitch/rate/warmth values and computeEffectiveVoiceAudioParams applies warmth curve', () => {
  const sweet = GIRLFRIEND_PRESETS.find((p) => p.id === 'gf_sweet_gentle')!;
  const calm = GIRLFRIEND_PRESETS.find((p) => p.id === 'gf_calm_comforting')!;
  const bro = BESTIE_PRESETS.find((p) => p.id === 'bs_friendly_bro')!;

  assert.ok(sweet.pitch > calm.pitch + 0.15);
  assert.ok(sweet.pitch > bro.pitch + 0.25);
  assert.ok(sweet.warmth > bro.warmth);

  const warm = computeEffectiveVoiceAudioParams({
    pitch: 1.24,
    rate: 0.9,
    volume: 1,
    warmth: 0.95,
    expressiveness: 0.85,
  });
  const crisp = computeEffectiveVoiceAudioParams({
    pitch: 0.88,
    rate: 1.06,
    volume: 1,
    warmth: 0.2,
    expressiveness: 0.4,
  });
  assert.ok(warm.pitch > crisp.pitch + 0.3);
  assert.ok(warm.rate < crisp.rate);
});

test('selectBestVoiceForPersona prioritizes female natural voices for girlfriend and male for bestie', () => {
  const voices = [
    { name: 'Microsoft David Desktop', lang: 'en-US' },
    { name: 'Microsoft Neerja Online (Natural)', lang: 'en-IN' },
    { name: 'Microsoft Prabhat Online (Natural)', lang: 'en-IN' },
  ];
  assert.equal(
    selectBestVoiceForPersona(voices, 'female', '', 'en-IN')?.name,
    'Microsoft Neerja Online (Natural)',
  );
  assert.equal(
    selectBestVoiceForPersona(voices, 'male', '', 'en-IN')?.name,
    'Microsoft Prabhat Online (Natural)',
  );
});

test('localVoiceServer URL validator blocks unsafe protocols and offline health fails honestly', async () => {
  assert.equal(normalizeLocalVoiceServerUrl('http://127.0.0.1:8000/'), 'http://127.0.0.1:8000');
  assert.equal(normalizeLocalVoiceServerUrl('javascript:alert(1)'), null);
  assert.equal(normalizeLocalVoiceServerUrl('ftp://localhost:8000'), null);
  assert.equal(normalizeLocalVoiceServerUrl('not-a-url'), null);

  const badUrlHealth = await checkLocalVoiceHealth('javascript:alert(1)');
  assert.equal(badUrlHealth.connected, false);
  assert.match(badUrlHealth.error || '', /valid http/i);

  assert.equal(isLoopbackVoiceServerUrl('http://127.0.0.1:8000'), true);
  assert.equal(isLoopbackVoiceServerUrl('http://localhost:8000'), true);
  assert.equal(isLoopbackVoiceServerUrl('http://192.168.1.42:8000'), false);
  assert.match(ANDROID_LAN_SERVER_HINT, /192\.168\.x\.x:8000/);
});
