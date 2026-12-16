import test from 'node:test';
import assert from 'node:assert/strict';
import type { ArenaProviderSummary } from '../types/arena';
import {
  buildVideoStoryboardInstructionPrompt,
  evaluateVideoGenerationCapability,
  extractStoryboardShots,
  formatStoryboardMarkdown,
} from './arenaVideo';

function makeProvider(
  id: ArenaProviderSummary['id'],
  configured: boolean,
  videoGeneration: boolean,
): ArenaProviderSummary {
  return {
    id,
    label: id.toUpperCase(),
    isLocal: false,
    configured,
    statusLabel: configured ? 'Connected' : 'Not Connected',
    envHint: 'ENV',
    defaultModel: 'default',
    models: ['default'],
    capabilities: {
      text: true,
      vision: true,
      code: true,
      imageGeneration: false,
      videoGeneration,
      embeddings: false,
      toolCalling: false,
      streaming: true,
      citations: false,
      local: false,
    },
  };
}

test('evaluateVideoGenerationCapability explains declined Gemini paid key and respects local_only', () => {
  const localCap = evaluateVideoGenerationCapability(
    [makeProvider('gemini', true, false)],
    true,
  );
  assert.equal(localCap.canSynthesizeDirectly, false);
  assert.equal(localCap.recommendedAction, 'storyboard');
  assert.ok(localCap.headline.includes('Local-Only'));

  const standardCap = evaluateVideoGenerationCapability(
    [makeProvider('gemini', true, false), makeProvider('grok', true, false)],
    false,
  );
  assert.equal(standardCap.canSynthesizeDirectly, false);
  assert.equal(standardCap.recommendedAction, 'storyboard');
  assert.ok(standardCap.reason.includes('paid Gemini API key'));
});

test('buildVideoStoryboardInstructionPrompt formats format, camera preset, and audio cues', () => {
  const built = buildVideoStoryboardInstructionPrompt({
    prompt: 'Autonomous car drifts under neon overpass',
    aspectRatio: '21:9',
    duration: '12s',
    resolution: '4K',
    fps: '60fps',
    cameraPreset: 'fpv_drone',
    audioDirection: 'Turbine whine + rain',
    referenceImageTitle: 'cyber-car-frame',
  });

  assert.ok(built.includes('21:9'));
  assert.ok(built.includes('12s'));
  assert.ok(built.includes('FPV Drone Flythrough'));
  assert.ok(built.includes('Turbine whine + rain'));
  assert.ok(built.includes('cyber-car-frame'));
});

test('extractStoryboardShots parses numbered director shots and formatStoryboardMarkdown computes timeline', () => {
  const md = [
    '1. **Opening Glide** (3s): Low sweep over wet street. | Camera: FPV | Audio: Distant rain',
    '2. **HUD Lock** (5s): Cyan rings spin up around dashboard. | Camera: Macro | Audio: Synth pulse',
  ].join('\n');

  const shots = extractStoryboardShots(md, 'orbital_track');
  assert.equal(shots.length, 2);
  assert.equal(shots[0].title, 'Opening Glide');
  assert.equal(shots[0].durationSec, 3);
  assert.equal(shots[0].audioCue, 'Distant rain');
  assert.equal(shots[1].durationSec, 5);

  const sheet = formatStoryboardMarkdown(shots, {
    aspectRatio: '16:9',
    duration: '8s',
    resolution: '1080p',
    fps: '24fps',
    audioDirection: 'Ambient cyber synth',
  });
  assert.ok(sheet.includes('0s–3s'));
  assert.ok(sheet.includes('3s–8s'));
  assert.ok(sheet.includes('Planned Runtime: 8s'));
});
