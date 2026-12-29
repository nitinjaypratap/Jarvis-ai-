import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildYouTubePlaybackUrls,
  clampVolumePercent,
  cleanYouTubeSearchQuery,
  executeYouTubeCommand,
  parseYouTubeVoiceIntent,
  YOUTUBE_HOME_URL,
} from './youtubeAutomation';

test('clampVolumePercent enforces 0..100 integer bounds and handles non-finite input', () => {
  assert.equal(clampVolumePercent(-10), 0);
  assert.equal(clampVolumePercent(0), 0);
  assert.equal(clampVolumePercent(42.6), 43);
  assert.equal(clampVolumePercent(100), 100);
  assert.equal(clampVolumePercent(150), 100);
  assert.equal(clampVolumePercent(Number.NaN), 50);
  assert.equal(clampVolumePercent(Number.POSITIVE_INFINITY), 50);
});

test('cleanYouTubeSearchQuery strips English, Hindi, and Hinglish scaffolding cleanly', () => {
  assert.equal(cleanYouTubeSearchQuery('YouTube pe Arijit Singh chalao'), 'Arijit Singh');
  assert.equal(cleanYouTubeSearchQuery('play lo-fi on YouTube'), 'lo-fi');
  assert.equal(
    cleanYouTubeSearchQuery('YouTube par lofi study beats search karke play karo'),
    'lofi study beats',
  );
  assert.equal(cleanYouTubeSearchQuery('Hey Jarvis, YouTube pe Coldplay song bajao!'), 'Coldplay');
  assert.equal(cleanYouTubeSearchQuery('open YouTube'), '');
});

test('buildYouTubePlaybackUrls handles queries and empty fallback URL', () => {
  const withQuery = buildYouTubePlaybackUrls('Arijit Singh');
  assert.equal(
    withQuery.searchUrl,
    'https://www.youtube.com/results?search_query=Arijit%20Singh',
  );
  assert.equal(
    withQuery.embedAutoPlayUrl,
    'https://www.youtube.com/embed?listType=search&list=Arijit%20Singh&autoplay=1',
  );

  const empty = buildYouTubePlaybackUrls('   ');
  assert.equal(empty.searchUrl, YOUTUBE_HOME_URL);
  assert.equal(empty.embedAutoPlayUrl, YOUTUBE_HOME_URL);
});

test('parseYouTubeVoiceIntent parses English/Hindi/Hinglish autoplay, search, open, and playback controls', () => {
  assert.deepEqual(parseYouTubeVoiceIntent('YouTube pe Arijit Singh chalao'), {
    action: 'youtube.autoplay',
    query: 'Arijit Singh',
  });
  assert.deepEqual(parseYouTubeVoiceIntent('play lo-fi on YouTube'), {
    action: 'youtube.autoplay',
    query: 'lo-fi',
  });
  assert.deepEqual(parseYouTubeVoiceIntent('YouTube par lofi study beats search karke play karo'), {
    action: 'youtube.autoplay',
    query: 'lofi study beats',
  });
  assert.deepEqual(parseYouTubeVoiceIntent('YouTube search physics lecture'), {
    action: 'youtube.search',
    query: 'physics lecture',
  });
  assert.deepEqual(parseYouTubeVoiceIntent('open YouTube'), { action: 'youtube.open' });
  assert.deepEqual(parseYouTubeVoiceIntent('YouTube kholo'), { action: 'youtube.open' });
  assert.deepEqual(parseYouTubeVoiceIntent('YouTube pause karo'), { action: 'youtube.pause' });
  assert.deepEqual(parseYouTubeVoiceIntent('YouTube resume karo'), { action: 'youtube.resume' });
  assert.deepEqual(parseYouTubeVoiceIntent('YouTube play pause'), { action: 'youtube.play_pause' });
  assert.deepEqual(parseYouTubeVoiceIntent('YouTube mute karo'), { action: 'youtube.mute' });
  assert.equal(parseYouTubeVoiceIntent('set an alarm for 7 am'), null);
  assert.equal(parseYouTubeVoiceIntent('send whatsapp message to Rahul'), null);
});

test('parseYouTubeVoiceIntent parses volume directions and clamps percentages', () => {
  assert.deepEqual(parseYouTubeVoiceIntent('volume kam karo'), {
    action: 'youtube.volume',
    volumeDirection: 'down',
  });
  assert.deepEqual(parseYouTubeVoiceIntent('volume badhao'), {
    action: 'youtube.volume',
    volumeDirection: 'up',
  });
  assert.deepEqual(parseYouTubeVoiceIntent('awaaz band karo'), {
    action: 'youtube.volume',
    volumeDirection: 'mute',
    volumePercent: 0,
  });
  assert.deepEqual(parseYouTubeVoiceIntent('set volume 45%'), {
    action: 'youtube.volume',
    volumeDirection: 'set',
    volumePercent: 45,
  });
  assert.deepEqual(parseYouTubeVoiceIntent('set volume 180%'), {
    action: 'youtube.volume',
    volumeDirection: 'set',
    volumePercent: 100,
  });
  assert.deepEqual(parseYouTubeVoiceIntent('set volume -20%'), {
    action: 'youtube.volume',
    volumeDirection: 'set',
    volumePercent: 0,
  });
});

test('executeYouTubeCommand reports Playing only when native autoplay succeeds', () => {
  let capturedPayload = '';
  const report = executeYouTubeCommand(
    { action: 'youtube.autoplay', query: 'Arijit Singh' },
    {
      isNativeAvailable: () => true,
      executeNative: (payloadJson) => {
        capturedPayload = payloadJson;
        return JSON.stringify({
          ok: true,
          status: 'ok',
          action: 'autoplay',
          mode: 'native_autoplay',
          message: 'Launched direct YouTube playback for "Arijit Singh".',
          fallbackNeeded: false,
        });
      },
      openExternal: () => {
        throw new Error('Should not fall back to browser when native autoplay succeeds');
      },
    },
  );
  const parsed = JSON.parse(capturedPayload);
  assert.equal(parsed.appId, 'com.google.android.youtube');
  assert.equal(parsed.action, 'autoplay');
  assert.equal(parsed.params.query, 'Arijit Singh');
  assert.equal(report.ok, true);
  assert.equal(report.mode, 'native_autoplay');
  assert.equal(report.statusLabel, 'Playing');
});

test('executeYouTubeCommand reports Fallback to Search honestly on native search_fallback', () => {
  const report = executeYouTubeCommand(
    { action: 'youtube.autoplay', query: 'lo-fi' },
    {
      isNativeAvailable: () => true,
      executeNative: () =>
        JSON.stringify({
          ok: true,
          status: 'fallback',
          action: 'autoplay',
          mode: 'search_fallback',
          message: 'Direct autoplay unresolved — opened YouTube search results.',
          fallbackNeeded: true,
        }),
    },
  );
  assert.equal(report.ok, true);
  assert.equal(report.mode, 'search_fallback');
  assert.equal(report.statusLabel, 'Fallback to Search');
  assert.notEqual(report.statusLabel, 'Playing');
  assert.match(report.embedUrl || '', /autoplay=1/);
});

test('executeYouTubeCommand never fakes Playing on web fallback or malformed native JSON', () => {
  let openedUrl = '';
  const webReport = executeYouTubeCommand(
    { action: 'youtube.autoplay', query: 'lofi study beats' },
    {
      isNativeAvailable: () => false,
      openExternal: (url) => {
        openedUrl = url;
        return true;
      },
    },
  );
  assert.equal(openedUrl, 'https://www.youtube.com/results?search_query=lofi%20study%20beats');
  assert.equal(webReport.ok, true);
  assert.equal(webReport.mode, 'search_fallback');
  assert.equal(webReport.statusLabel, 'Fallback to Search');
  assert.match(webReport.embedUrl || '', /autoplay=1/);

  const malformedReport = executeYouTubeCommand(
    { action: 'youtube.autoplay', query: 'ambient rain' },
    {
      isNativeAvailable: () => true,
      executeNative: () => '{broken-json',
      openExternal: () => true,
    },
  );
  assert.equal(malformedReport.ok, true);
  assert.equal(malformedReport.mode, 'search_fallback');
  assert.equal(malformedReport.statusLabel, 'Fallback to Search');

  const failedOpenReport = executeYouTubeCommand(
    { action: 'youtube.autoplay', query: 'blocked popup' },
    {
      isNativeAvailable: () => false,
      openExternal: () => false,
    },
  );
  assert.equal(failedOpenReport.ok, false);
  assert.equal(failedOpenReport.mode, 'failed');
  assert.equal(failedOpenReport.statusLabel, 'Failed');
});

test('executeYouTubeCommand handles native playback controls, clamped volume, and DND failures', () => {
  const pauseReport = executeYouTubeCommand(
    { action: 'youtube.pause' },
    {
      isNativeAvailable: () => true,
      executeNative: () =>
        JSON.stringify({
          ok: true,
          status: 'ok',
          action: 'pause',
          mode: 'native_control',
          message: 'Sent pause command to YouTube.',
        }),
    },
  );
  assert.equal(pauseReport.ok, true);
  assert.equal(pauseReport.mode, 'native_control');
  assert.equal(pauseReport.statusLabel, 'Controlled');

  const volumeReport = executeYouTubeCommand(
    { action: 'youtube.volume', volumeDirection: 'set', volumePercent: 180 },
    {
      isNativeAvailable: () => true,
      executeNative: (payloadJson) => {
        const payload = JSON.parse(payloadJson);
        assert.equal(payload.params.percent, 100);
        return JSON.stringify({
          ok: true,
          status: 'ok',
          action: 'volume',
          mode: 'native_control',
          message: 'Media volume set to 100%.',
          volumePercent: 140,
        });
      },
    },
  );
  assert.equal(volumeReport.ok, true);
  assert.equal(volumeReport.volumePercent, 100);

  const dndErrorReport = executeYouTubeCommand(
    { action: 'youtube.mute' },
    {
      isNativeAvailable: () => true,
      executeNative: () =>
        JSON.stringify({
          ok: false,
          status: 'error',
          action: 'mute',
          mode: 'failed',
          message: 'Do Not Disturb policy blocked volume change.',
          fallbackNeeded: false,
        }),
    },
  );
  assert.equal(dndErrorReport.ok, false);
  assert.equal(dndErrorReport.mode, 'failed');
  assert.equal(dndErrorReport.statusLabel, 'Failed');
  assert.match(dndErrorReport.message, /Do Not Disturb/i);
});
