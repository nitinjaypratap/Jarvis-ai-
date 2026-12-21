import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SCREEN_COACH_SNAPSHOT,
  normalizeControlMode,
  normalizeOverlayDurationSec,
  parseScreenCoachResponse,
} from './screenCoach';

test('parseScreenCoachResponse parses valid JSON highlights and clamps normalized 0-1000 coords', () => {
  const raw = JSON.stringify({
    spokenReply: 'Play Nf3 to develop your knight and control e5.',
    highlights: [
      { type: 'arrow', x: 710, y: 890, toX: 640, toY: 660, step: 1, label: 'Nf3' },
      { type: 'ring', x: 1400, y: -50, width: 10, height: 1200, label: 'Clamped' },
    ],
  });

  const parsed = parseScreenCoachResponse(raw);
  assert.equal(parsed.structuredJson, true);
  assert.equal(parsed.spokenReply, 'Play Nf3 to develop your knight and control e5.');
  assert.equal(parsed.highlights.length, 2);
  assert.equal(parsed.highlights[0].type, 'arrow');
  assert.equal(parsed.highlights[0].toX, 640);
  assert.equal(parsed.highlights[0].label, 'Nf3');
  assert.equal(parsed.highlights[1].x, 1000);
  assert.equal(parsed.highlights[1].y, 0);
  assert.equal(parsed.highlights[1].width, 24);
  assert.equal(parsed.highlights[1].height, 900);
});

test('parseScreenCoachResponse handles fenced JSON blocks', () => {
  const fenced = '```json\n{"spokenReply":"Tap Save.","highlights":[{"type":"ring","x":820,"y":90}]}\n```';
  const parsed = parseScreenCoachResponse(fenced);
  assert.equal(parsed.structuredJson, true);
  assert.equal(parsed.spokenReply, 'Tap Save.');
  assert.equal(parsed.highlights[0].x, 820);
  assert.equal(parsed.highlights[0].y, 90);
});

test('parseScreenCoachResponse falls back safely to plain text on malformed JSON', () => {
  const broken = 'Tap the blue Continue button at the bottom right.';
  const parsed = parseScreenCoachResponse(broken);
  assert.equal(parsed.structuredJson, false);
  assert.equal(parsed.highlights.length, 0);
  assert.equal(parsed.spokenReply, broken);
});

test('normalizeOverlayDurationSec only allows 3, 5, 8, or 0 (manual)', () => {
  assert.equal(normalizeOverlayDurationSec(3), 3);
  assert.equal(normalizeOverlayDurationSec(5), 5);
  assert.equal(normalizeOverlayDurationSec(8), 8);
  assert.equal(normalizeOverlayDurationSec(0), 0);
  assert.equal(normalizeOverlayDurationSec(12), 5);
  assert.equal(normalizeOverlayDurationSec('invalid'), 5);
});

test('normalizeControlMode and default snapshot support guide vs auto and accessibility permission', () => {
  assert.equal(normalizeControlMode('auto'), 'auto');
  assert.equal(normalizeControlMode('AUTO'), 'auto');
  assert.equal(normalizeControlMode('guide'), 'guide');
  assert.equal(normalizeControlMode('unknown'), 'guide');
  assert.equal(DEFAULT_SCREEN_COACH_SNAPSHOT.controlMode, 'guide');
  assert.equal(DEFAULT_SCREEN_COACH_SNAPSHOT.agentMaxSteps, 10);
  assert.equal(DEFAULT_SCREEN_COACH_SNAPSHOT.permissions.accessibility, false);
});
