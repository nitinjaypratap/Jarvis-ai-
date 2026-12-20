import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_OPERATOR_VIDEO_SETTINGS,
  clampVideoBlur,
  clampVideoOpacity,
  clampVideoOverlayOpacity,
  isSupportedVideoFile,
  isValidWebVideoUrl,
  normalizeOperatorVideoSettings,
} from './videoBannerEngine';

test('isSupportedVideoFile accepts MP4 and WebM and rejects unsupported formats', () => {
  assert.equal(isSupportedVideoFile({ name: 'intro.mp4', type: 'video/mp4' }), true);
  assert.equal(isSupportedVideoFile({ name: 'loop.webm', type: 'video/webm' }), true);
  assert.equal(isSupportedVideoFile({ name: 'clip.MP4', type: '' }), true);
  assert.equal(isSupportedVideoFile({ name: 'clip.WEBM', type: 'application/octet-stream' }), true);

  assert.equal(isSupportedVideoFile({ name: 'photo.jpg', type: 'image/jpeg' }), false);
  assert.equal(isSupportedVideoFile({ name: 'anim.gif', type: 'image/gif' }), false);
  assert.equal(isSupportedVideoFile({ name: 'payload.exe', type: 'application/x-msdownload' }), false);
});

test('isValidWebVideoUrl validates http/https video links and rejects unsafe or invalid URLs', () => {
  assert.equal(isValidWebVideoUrl('https://cdn.example.com/jarvis-bg.mp4'), true);
  assert.equal(isValidWebVideoUrl('http://127.0.0.1:4173/clip.webm'), true);
  assert.equal(isValidWebVideoUrl('javascript:alert(1)'), false);
  assert.equal(isValidWebVideoUrl('not a url'), false);
  assert.equal(isValidWebVideoUrl(''), false);
});

test('video numeric sliders clamp cleanly within supported ranges', () => {
  assert.equal(clampVideoOpacity(5), 20);
  assert.equal(clampVideoOpacity(150), 100);
  assert.equal(clampVideoOpacity(Number.NaN), DEFAULT_OPERATOR_VIDEO_SETTINGS.opacity);

  assert.equal(clampVideoBlur(-3), 0);
  assert.equal(clampVideoBlur(24), 16);
  assert.equal(clampVideoBlur(6), 6);

  assert.equal(clampVideoOverlayOpacity(0), 10);
  assert.equal(clampVideoOverlayOpacity(99), 90);
  assert.equal(clampVideoOverlayOpacity(52), 52);
});

test('normalizeOperatorVideoSettings enforces valid modes, fits, sourceType, and boolean defaults', () => {
  const normalized = normalizeOperatorVideoSettings({
    enabled: false,
    mode: 'invalid_mode' as never,
    fit: 'stretch' as never,
    opacity: 10,
    blurPx: 40,
    darkOverlayOpacity: 5,
    hasStoredVideo: true,
    fileName: 'hero-loop.mp4',
  });

  assert.equal(normalized.enabled, false);
  assert.equal(normalized.mode, 'banner_bg');
  assert.equal(normalized.fit, 'cover');
  assert.equal(normalized.opacity, 20);
  assert.equal(normalized.blurPx, 16);
  assert.equal(normalized.darkOverlayOpacity, 10);
  assert.equal(normalized.hasStoredVideo, true);
  assert.equal(normalized.sourceType, 'upload');
  assert.equal(normalized.fileName, 'hero-loop.mp4');

  const webUrlNormalized = normalizeOperatorVideoSettings({
    sourceType: 'web_url',
    webVideoUrl: '  https://cdn.example.com/loop.mp4  ',
    mode: 'name_texture',
    fit: 'contain',
  });
  assert.equal(webUrlNormalized.sourceType, 'web_url');
  assert.equal(webUrlNormalized.webVideoUrl, 'https://cdn.example.com/loop.mp4');
  assert.equal(webUrlNormalized.hasStoredVideo, true);
  assert.equal(webUrlNormalized.mode, 'name_texture');
  assert.equal(webUrlNormalized.fit, 'contain');

  const badWebUrl = normalizeOperatorVideoSettings({
    sourceType: 'web_url',
    webVideoUrl: 'javascript:alert(1)',
  });
  assert.equal(badWebUrl.sourceType, 'none');
  assert.equal(badWebUrl.webVideoUrl, '');
  assert.equal(badWebUrl.hasStoredVideo, false);
});
