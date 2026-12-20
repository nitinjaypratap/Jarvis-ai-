import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_CUSTOM_BANNER_WALLPAPER,
  clampWallpaperBlur,
  clampWallpaperOpacity,
  isValidBannerImageSource,
  normalizeBannerConfig,
} from './wallpaperEngine';

test('clampWallpaperOpacity enforces 30..100 range and handles NaN safely', () => {
  assert.equal(clampWallpaperOpacity(10), 30);
  assert.equal(clampWallpaperOpacity(30), 30);
  assert.equal(clampWallpaperOpacity(75.4), 75);
  assert.equal(clampWallpaperOpacity(140), 100);
  assert.equal(clampWallpaperOpacity(Number.NaN), DEFAULT_CUSTOM_BANNER_WALLPAPER.opacity);
});

test('clampWallpaperBlur enforces 0..12px range and handles NaN safely', () => {
  assert.equal(clampWallpaperBlur(-3), 0);
  assert.equal(clampWallpaperBlur(6.25), 6.3);
  assert.equal(clampWallpaperBlur(25), 12);
  assert.equal(clampWallpaperBlur(Number.NaN), DEFAULT_CUSTOM_BANNER_WALLPAPER.blurPx);
});

test('isValidBannerImageSource validates data URLs, blob URLs, and http/https URLs', () => {
  assert.equal(isValidBannerImageSource('https://example.com/wall.jpg'), true);
  assert.equal(isValidBannerImageSource('http://localhost:3000/img.png'), true);
  assert.equal(isValidBannerImageSource('data:image/jpeg;base64,abc123'), true);
  assert.equal(isValidBannerImageSource('blob:https://example.com/123'), true);
  assert.equal(isValidBannerImageSource('javascript:alert(1)'), false);
  assert.equal(isValidBannerImageSource('   '), false);
});

test('normalizeBannerConfig preserves valid fields and resets sourceType to default when imageUrl is empty', () => {
  assert.deepEqual(normalizeBannerConfig(undefined), DEFAULT_CUSTOM_BANNER_WALLPAPER);

  const normalized = normalizeBannerConfig({
    sourceType: 'gallery',
    imageUrl: 'data:image/png;base64,xyz',
    scope: 'fullscreen',
    opacity: 15,
    blurPx: 20,
  });
  assert.equal(normalized.sourceType, 'gallery');
  assert.equal(normalized.scope, 'fullscreen');
  assert.equal(normalized.opacity, 30);
  assert.equal(normalized.blurPx, 12);

  const emptyUrl = normalizeBannerConfig({
    sourceType: 'url',
    imageUrl: '   ',
    scope: 'header',
  });
  assert.equal(emptyUrl.sourceType, 'default');
  assert.equal(emptyUrl.scope, 'header');
});
