import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CAMERA_PHOTO_MAX_DIM,
  CAMERA_PHOTO_QUALITY,
  SCREEN_CLIP_MAX_SEC,
  VIDEO_NOTE_MAX_SEC,
  VIDEO_NOTE_PRESET_SECONDS,
  clampClipDurationSec,
  computeScaledDimensions,
} from './mediaCapture';

test('mediaCapture constants enforce 6 GB RAM safety bounds', () => {
  assert.equal(SCREEN_CLIP_MAX_SEC, 60);
  assert.equal(VIDEO_NOTE_MAX_SEC, 60);
  assert.deepEqual([...VIDEO_NOTE_PRESET_SECONDS], [15, 30, 60]);
  assert.equal(CAMERA_PHOTO_MAX_DIM, 1080);
  assert.equal(CAMERA_PHOTO_QUALITY, 0.78);
});

test('clampClipDurationSec bounds duration between 5s and 60s', () => {
  assert.equal(clampClipDurationSec(0), 15);
  assert.equal(clampClipDurationSec(-10), 15);
  assert.equal(clampClipDurationSec(2), 5);
  assert.equal(clampClipDurationSec(30), 30);
  assert.equal(clampClipDurationSec(120), 60);
});

test('computeScaledDimensions preserves aspect ratio while capping longest side at 1080px', () => {
  assert.deepEqual(computeScaledDimensions(800, 600), { width: 800, height: 600 });
  assert.deepEqual(computeScaledDimensions(2160, 1080), { width: 1080, height: 540 });
  assert.deepEqual(computeScaledDimensions(1080, 2160), { width: 540, height: 1080 });
  assert.deepEqual(computeScaledDimensions(0, 0), { width: 1080, height: 810 });
});
