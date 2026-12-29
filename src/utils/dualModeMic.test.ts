import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DUAL_MODE_HOLD_THRESHOLD_MS,
  classifyMicPressGesture,
  computeWaveformLevels,
  createDualModeMicController,
  formatMicDurationMs,
  resolveDictationStrategy,
  type DictationResult,
  type DualModeMicSnapshot,
  type MediaRecorderLike,
  type MediaStreamLike,
  type VoiceNoteResult,
} from './dualModeMic';
import {
  cloneVoiceOnLocalServer,
  getLocalVoiceStartCommand,
  isLocalVoiceHealthEqual,
  probeLocalVoiceCapabilities,
  speakViaLocalXtts,
  transcribeViaLocalWhisper,
} from '../lib/localVoiceServer';
import {
  computeXttsTemperatureFromPreset,
  resolveActiveVoiceSourceBadge,
} from '../lib/nativeBridge';

function createFakeMediaHarness() {
  let trackStopped = 0;
  let analyserDetached = 0;
  let recorderStopped = 0;
  let recorderInstance: MediaRecorderLike | null = null;
  let fakeClock = 1000;
  let nextTimerId = 1;
  const timeouts = new Map<number, () => void>();
  const intervals = new Map<number, () => void>();

  const stream: MediaStreamLike = {
    getTracks: () => [
      {
        stop: () => {
          trackStopped += 1;
        },
      },
    ],
  };

  const createRecorder = (): MediaRecorderLike => {
    const rec: MediaRecorderLike = {
      state: 'inactive',
      mimeType: 'audio/webm',
      ondataavailable: null,
      onstop: null,
      onerror: null,
      start() {
        rec.state = 'recording';
      },
      stop() {
        if (rec.state === 'inactive') return;
        recorderStopped += 1;
        rec.state = 'inactive';
        rec.ondataavailable?.({ data: new Blob(['audio-bytes'], { type: 'audio/webm' }) });
        rec.onstop?.();
      },
    };
    recorderInstance = rec;
    return rec;
  };

  return {
    stream,
    createRecorder,
    getTrackStopped: () => trackStopped,
    getAnalyserDetached: () => analyserDetached,
    getRecorderStopped: () => recorderStopped,
    getRecorder: () => recorderInstance,
    getActiveTimersCount: () => timeouts.size + intervals.size,
    advanceClock: (ms: number) => {
      fakeClock += ms;
    },
    fireAllIntervals: () => {
      for (const fn of [...intervals.values()]) fn();
    },
    fireAllTimeouts: () => {
      const fns = [...timeouts.values()];
      timeouts.clear();
      for (const fn of fns) fn();
    },
    deps: {
      now: () => fakeClock,
      requestAudioStream: async () => stream,
      createRecorder,
      attachWaveformAnalyser: (
        _stream: MediaStreamLike,
        barCount: number,
        onLevels: (levels: number[]) => void,
      ) => {
        onLevels(computeWaveformLevels([128, 255, 64], barCount));
        return () => {
          analyserDetached += 1;
        };
      },
      setTimeoutFn: (fn: () => void) => {
        const id = nextTimerId++;
        timeouts.set(id, fn);
        return id;
      },
      clearTimeoutFn: (id: unknown) => {
        timeouts.delete(id as number);
      },
      setIntervalFn: (fn: () => void) => {
        const id = nextTimerId++;
        intervals.set(id, fn);
        return id;
      },
      clearIntervalFn: (id: unknown) => {
        intervals.delete(id as number);
      },
    },
  };
}

test('classifyMicPressGesture enforces strict 350ms tap vs hold threshold', () => {
  assert.equal(DUAL_MODE_HOLD_THRESHOLD_MS, 350);
  assert.equal(classifyMicPressGesture(0), 'dictation');
  assert.equal(classifyMicPressGesture(180), 'dictation');
  assert.equal(classifyMicPressGesture(349), 'dictation');
  assert.equal(classifyMicPressGesture(350), 'voice_note');
  assert.equal(classifyMicPressGesture(1200), 'voice_note');
});

test('resolveDictationStrategy prefers local Whisper, falls back to Web Speech, then unavailable', () => {
  assert.equal(
    resolveDictationStrategy({ localWhisperReady: true, webSpeechAvailable: true }),
    'local_whisper',
  );
  assert.equal(
    resolveDictationStrategy({ localWhisperReady: false, webSpeechAvailable: true }),
    'web_speech',
  );
  assert.equal(
    resolveDictationStrategy({ localWhisperReady: false, webSpeechAvailable: false }),
    'unavailable',
  );
});

test('formatMicDurationMs and computeWaveformLevels produce deterministic output', () => {
  assert.equal(formatMicDurationMs(0), '0:00');
  assert.equal(formatMicDurationMs(4999), '0:04');
  assert.equal(formatMicDurationMs(65_000), '1:05');
  assert.equal(formatMicDurationMs(-500), '0:00');
  const bars = computeWaveformLevels([0, 128, 255], 6);
  assert.equal(bars.length, 6);
  assert.ok(bars[0] >= 0.12 && bars[2] === 1);
});

test('short tap (<350ms) triggers dictation and falls back honestly when offline', async () => {
  const harness = createFakeMediaHarness();
  const dictationResults: DictationResult[] = [];

  const ctrl = createDualModeMicController(
    { onDictationResult: (r) => dictationResults.push(r) },
    {
      ...harness.deps,
      isLocalWhisperReady: () => false,
      isWebSpeechAvailable: () => false,
    },
  );

  ctrl.pointerDown();
  harness.advanceClock(150);
  await ctrl.pointerUp();

  assert.equal(dictationResults.length, 1);
  assert.equal(dictationResults[0].ok, false);
  assert.equal(dictationResults[0].source, 'unavailable');
  assert.match(dictationResults[0].error || '', /offline/i);
  assert.equal(harness.getActiveTimersCount(), 0);
});

test('short tap prefers local Whisper when ready and cleans up mic tracks', async () => {
  const harness = createFakeMediaHarness();
  const dictationResults: DictationResult[] = [];

  const ctrl = createDualModeMicController(
    { onDictationResult: (r) => dictationResults.push(r) },
    {
      ...harness.deps,
      isLocalWhisperReady: () => true,
      transcribeWithWhisper: async (blob) => {
        assert.ok(blob.size > 0);
        return { ok: true, text: 'Jarvis YouTube pe lo-fi chalao' };
      },
    },
  );

  ctrl.pointerDown();
  harness.advanceClock(120);
  await ctrl.pointerUp();
  assert.equal(ctrl.getSnapshot().phase, 'dictating');

  ctrl.stop();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(dictationResults.length, 1);
  assert.equal(dictationResults[0].ok, true);
  assert.equal(dictationResults[0].source, 'local_whisper');
  assert.equal(dictationResults[0].text, 'Jarvis YouTube pe lo-fi chalao');
  assert.equal(harness.getTrackStopped(), 1);
  assert.equal(harness.getAnalyserDetached(), 1);
  assert.equal(harness.getActiveTimersCount(), 0);
});

test('press and hold (>=350ms) records voice note with duration timer, waveform, and clean stop', async () => {
  const harness = createFakeMediaHarness();
  const notes: VoiceNoteResult[] = [];
  const snapshots: DualModeMicSnapshot[] = [];

  const ctrl = createDualModeMicController(
    {
      onSnapshot: (s) => snapshots.push(s),
      onVoiceNoteComplete: (n) => notes.push(n),
    },
    harness.deps,
  );

  ctrl.pointerDown();
  harness.advanceClock(400);
  harness.fireAllTimeouts();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(ctrl.getSnapshot().phase, 'recording');
  harness.advanceClock(2300);
  harness.fireAllIntervals();
  assert.equal(ctrl.getSnapshot().durationMs, 2300);
  assert.ok(snapshots.some((s) => s.waveformLevels.some((lvl) => lvl > 0.5)));

  await ctrl.pointerUp();

  assert.equal(notes.length, 1);
  assert.equal(notes[0].durationMs, 2300);
  assert.ok(notes[0].blob.size > 0);
  assert.equal(harness.getTrackStopped(), 1);
  assert.equal(harness.getAnalyserDetached(), 1);
  assert.equal(harness.getActiveTimersCount(), 0);
  assert.equal(ctrl.getSnapshot().phase, 'idle');
});

test('cancel stops tracks, clears timers, and never emits a completed voice note', async () => {
  const harness = createFakeMediaHarness();
  let completed = 0;
  let cancelled = 0;

  const ctrl = createDualModeMicController(
    {
      onVoiceNoteComplete: () => {
        completed += 1;
      },
      onVoiceNoteCancelled: () => {
        cancelled += 1;
      },
    },
    harness.deps,
  );

  await ctrl.startVoiceNote();
  assert.equal(ctrl.getSnapshot().phase, 'recording');

  ctrl.cancel();

  assert.equal(completed, 0);
  assert.equal(cancelled, 1);
  assert.equal(harness.getTrackStopped(), 1);
  assert.equal(harness.getAnalyserDetached(), 1);
  assert.equal(harness.getActiveTimersCount(), 0);
  assert.equal(ctrl.getSnapshot().phase, 'idle');
});

test('probeLocalVoiceCapabilities reports connected, offline, HTTP error, timeout, and Android loopback accurately', async () => {
  const connected = await probeLocalVoiceCapabilities({
    baseUrl: 'http://192.168.1.40:8000',
    isNativeAndroid: true,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ status: 'ok', xtts: true, whisper: false, voices_count: 2 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
  });
  assert.equal(connected.connected, true);
  assert.equal(connected.xttsReady, true);
  assert.equal(connected.whisperReady, false);
  assert.equal(connected.isLoopbackOnAndroid, false);
  assert.equal(connected.voicesCount, 2);

  const loopback = await probeLocalVoiceCapabilities({
    baseUrl: 'http://127.0.0.1:8000',
    isNativeAndroid: true,
    fetchImpl: async () => {
      throw new TypeError('Failed to fetch');
    },
  });
  assert.equal(loopback.connected, false);
  assert.equal(loopback.isLoopbackOnAndroid, true);
  assert.match(loopback.message, /192\.168\.x\.x:8000/);

  const timeoutErr = new Error('aborted');
  timeoutErr.name = 'AbortError';
  const timedOut = await probeLocalVoiceCapabilities({
    baseUrl: 'http://192.168.1.40:8000',
    isNativeAndroid: true,
    fetchImpl: async () => {
      throw timeoutErr;
    },
  });
  assert.equal(timedOut.connected, false);
  assert.match(timedOut.message, /timed out/i);

  const http503 = await probeLocalVoiceCapabilities({
    baseUrl: 'http://192.168.1.40:8000',
    fetchImpl: async () => new Response('Unavailable', { status: 503 }),
  });
  assert.equal(http503.connected, false);
  assert.match(http503.message, /503/);
});

test('local voice endpoints never fake clone/speak/transcribe success when disconnected or HTTP 503', async () => {
  const sampleBlob = new Blob(['fake-wav'], { type: 'audio/wav' });
  const emptyBlob = new Blob([], { type: 'audio/wav' });

  const cloneEmpty = await cloneVoiceOnLocalServer({
    blob: emptyBlob,
    filename: 'empty.wav',
    displayName: 'Test',
    baseUrl: 'http://192.168.1.50:8000',
  });
  assert.equal(cloneEmpty.ok, false);

  const cloneOffline = await cloneVoiceOnLocalServer({
    blob: sampleBlob,
    filename: 'ref.wav',
    displayName: 'Test',
    baseUrl: 'http://192.168.1.50:8000',
    fetchImpl: async () => {
      throw new TypeError('Network error');
    },
  });
  assert.equal(cloneOffline.ok, false);
  assert.equal(cloneOffline.voiceId, undefined);

  const speak503 = await speakViaLocalXtts({
    text: 'Hello JARVIS',
    voiceId: 'v_abc123',
    baseUrl: 'http://192.168.1.50:8000',
    fetchImpl: async () =>
      new Response(JSON.stringify({ detail: 'XTTSv2 unavailable' }), { status: 503 }),
  });
  assert.equal(speak503.ok, false);
  assert.match(speak503.error || '', /XTTSv2 unavailable/);

  const whisperOffline = await transcribeViaLocalWhisper({
    blob: sampleBlob,
    baseUrl: 'http://192.168.1.50:8000',
    fetchImpl: async () => {
      throw new TypeError('Network error');
    },
  });
  assert.equal(whisperOffline.ok, false);
  assert.equal(whisperOffline.text, '');
});

test('start command helper, health equality check, voice source badge, and XTTS temperature work accurately', () => {
  assert.match(getLocalVoiceStartCommand({ lan: false }), /--host 127\.0\.0\.1 --port 8000/);
  assert.match(getLocalVoiceStartCommand({ lan: true }), /--host 0\.0\.0\.0 --port 8000/);

  const hA = { connected: false, url: 'http://127.0.0.1:8000', xtts: false, whisper: false, voicesCount: 0, error: 'Offline' };
  const hB = { ...hA };
  const hC = { ...hA, connected: true, error: undefined };
  assert.equal(isLocalVoiceHealthEqual(hA, hB), true);
  assert.equal(isLocalVoiceHealthEqual(hA, hC), false);

  assert.equal(
    resolveActiveVoiceSourceBadge({
      localXttsConnected: true,
      hasActiveClonedVoice: true,
      hasNativeAndroidTts: true,
    }),
    'Local XTTSv2 Cloned',
  );
  assert.equal(
    resolveActiveVoiceSourceBadge({
      localXttsConnected: false,
      hasActiveClonedVoice: true,
      hasNativeAndroidTts: true,
    }),
    'Android TTS (Preset Applied)',
  );
  assert.equal(
    resolveActiveVoiceSourceBadge({
      localXttsConnected: false,
      hasActiveClonedVoice: false,
      hasNativeAndroidTts: false,
    }),
    'Browser Speech',
  );

  const lowTemp = computeXttsTemperatureFromPreset({ warmth: 0.1, expressiveness: 0.2 });
  const highTemp = computeXttsTemperatureFromPreset({ warmth: 0.95, expressiveness: 0.95 });
  assert.ok(highTemp > lowTemp);
  assert.ok(lowTemp >= 0.15 && highTemp <= 1.15);
});
