/**
 * Shared Dual-Mode Microphone Controller
 * -------------------------------------
 * Enforces one consistent voice input gesture rule across JARVIS:
 * - Short tap (< 350ms): Speech-to-Text dictation (prefers local Whisper
 *   /voice/transcribe when connected, cleanly falls back to browser Web
 *   SpeechRecognition or an honest offline message when unavailable).
 * - Press & hold (>= 350ms): Voice-note recording via MediaRecorder with a
 *   live duration timer, waveform amplitude levels, and cancel support.
 *
 * Guarantees strict cleanup of MediaStream tracks, MediaRecorder instances,
 * AudioContext nodes, intervals, and animation frames on stop/cancel/dispose.
 */

export const DUAL_MODE_HOLD_THRESHOLD_MS = 350;
export const DEFAULT_MAX_VOICE_NOTE_MS = 60_000;
export const DEFAULT_WAVEFORM_BARS = 20;

export type MicGestureMode = 'dictation' | 'voice_note';
export type MicControllerPhase =
  | 'idle'
  | 'pressing'
  | 'dictating'
  | 'recording'
  | 'transcribing'
  | 'error';
export type DictationStrategy = 'local_whisper' | 'web_speech' | 'unavailable';

export interface VoiceNoteResult {
  readonly blob: Blob;
  readonly durationMs: number;
  readonly mimeType: string;
}

export interface DictationResult {
  readonly ok: boolean;
  readonly source: DictationStrategy;
  readonly text: string;
  readonly error?: string;
}

export interface DualModeMicSnapshot {
  readonly phase: MicControllerPhase;
  readonly mode: MicGestureMode | null;
  readonly durationMs: number;
  readonly waveformLevels: number[];
  readonly activeSource: DictationStrategy | 'media_recorder' | null;
  readonly error: string | null;
}

export interface DualModeMicCallbacks {
  readonly onSnapshot?: (snapshot: DualModeMicSnapshot) => void;
  readonly onDictationResult?: (result: DictationResult) => void;
  readonly onVoiceNoteComplete?: (note: VoiceNoteResult) => void;
  readonly onVoiceNoteCancelled?: () => void;
}

export interface MediaTrackLike {
  stop: () => void;
}

export interface MediaStreamLike {
  getTracks: () => MediaTrackLike[];
}

export interface MediaRecorderLike {
  state: string;
  mimeType: string;
  ondataavailable: ((ev: { data: Blob }) => void) | null;
  onstop: (() => void) | null;
  onerror: ((ev: unknown) => void) | null;
  start: () => void;
  stop: () => void;
}

export interface DualModeMicDeps {
  readonly now?: () => number;
  readonly holdThresholdMs?: number;
  readonly maxDurationMs?: number;
  readonly waveformBars?: number;
  readonly isLocalWhisperReady?: () => boolean;
  readonly transcribeWithWhisper?: (blob: Blob) => Promise<{
    ok: boolean;
    text: string;
    error?: string;
  }>;
  readonly isWebSpeechAvailable?: () => boolean;
  readonly startWebSpeech?: (handlers: {
    onTranscript: (text: string) => void;
    onError: (message: string) => void;
    onEnd: () => void;
  }) => { stop: () => void; abort?: () => void } | null;
  readonly requestAudioStream?: () => Promise<MediaStreamLike>;
  readonly createRecorder?: (stream: MediaStreamLike) => MediaRecorderLike;
  readonly attachWaveformAnalyser?: (
    stream: MediaStreamLike,
    barCount: number,
    onLevels: (levels: number[]) => void,
  ) => () => void;
  readonly setIntervalFn?: (fn: () => void, ms: number) => unknown;
  readonly clearIntervalFn?: (id: unknown) => void;
  readonly setTimeoutFn?: (fn: () => void, ms: number) => unknown;
  readonly clearTimeoutFn?: (id: unknown) => void;
}

export function classifyMicPressGesture(
  pressDurationMs: number,
  thresholdMs = DUAL_MODE_HOLD_THRESHOLD_MS,
): MicGestureMode {
  return pressDurationMs >= thresholdMs ? 'voice_note' : 'dictation';
}

export function resolveDictationStrategy(params: {
  localWhisperReady: boolean;
  webSpeechAvailable: boolean;
}): DictationStrategy {
  if (params.localWhisperReady) return 'local_whisper';
  if (params.webSpeechAvailable) return 'web_speech';
  return 'unavailable';
}

export function formatMicDurationMs(durationMs: number): string {
  const safeMs = Math.max(0, Math.floor(Number.isFinite(durationMs) ? durationMs : 0));
  const totalSec = Math.floor(safeMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function computeWaveformLevels(
  bins: ArrayLike<number>,
  barCount = DEFAULT_WAVEFORM_BARS,
): number[] {
  const safeBars = Math.max(1, barCount);
  if (!bins || bins.length === 0) {
    return Array.from({ length: safeBars }, () => 0.12);
  }
  return Array.from({ length: safeBars }, (_, idx) => {
    const raw = bins[idx % bins.length] ?? 0;
    const norm = Math.max(0, Math.min(1, raw / 255));
    return Number(Math.max(0.12, norm).toFixed(3));
  });
}

function defaultIdleWaveform(barCount: number): number[] {
  return Array.from({ length: barCount }, () => 0.12);
}

function defaultWebSpeechAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
}

function defaultStartWebSpeech(
  lang: string,
  handlers: {
    onTranscript: (text: string) => void;
    onError: (message: string) => void;
    onEnd: () => void;
  },
): { stop: () => void; abort?: () => void } | null {
  if (typeof window === 'undefined') return null;
  type Rec = {
    continuous: boolean;
    interimResults: boolean;
    lang: string;
    onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
    onerror: ((ev: { error?: string }) => void) | null;
    onend: (() => void) | null;
    start: () => void;
    stop: () => void;
    abort?: () => void;
  };
  const win = window as unknown as {
    SpeechRecognition?: new () => Rec;
    webkitSpeechRecognition?: new () => Rec;
  };
  const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
  if (!Ctor) return null;

  const rec = new Ctor();
  rec.continuous = false;
  rec.interimResults = false;
  rec.lang = lang;
  rec.onresult = (ev) => {
    const idx = ev.results.length - 1;
    const txt = idx >= 0 ? ev.results[idx]?.[0]?.transcript?.trim() ?? '' : '';
    if (txt) handlers.onTranscript(txt);
  };
  rec.onerror = (ev) => {
    if (ev?.error && ev.error !== 'aborted') {
      handlers.onError(`Speech recognition error (${ev.error}).`);
    }
  };
  rec.onend = () => handlers.onEnd();
  try {
    rec.start();
    return rec;
  } catch {
    handlers.onError('Could not start browser speech recognition.');
    return null;
  }
}

function defaultAttachWaveformAnalyser(
  stream: MediaStreamLike,
  barCount: number,
  onLevels: (levels: number[]) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx || !(stream instanceof MediaStream)) return () => undefined;

  let rafId: number | null = null;
  let closed = false;
  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioCtx();
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 64;
    src.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (closed) return;
      analyser.getByteFrequencyData(data);
      onLevels(computeWaveformLevels(data, barCount));
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
  } catch {
    if (ctx) void ctx.close().catch(() => undefined);
    return () => undefined;
  }

  return () => {
    closed = true;
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (ctx) {
      void ctx.close().catch(() => undefined);
      ctx = null;
    }
  };
}

export interface DualModeMicController {
  getSnapshot: () => DualModeMicSnapshot;
  pointerDown: () => void;
  pointerUp: () => Promise<void>;
  startDictation: () => Promise<void>;
  startVoiceNote: () => Promise<boolean>;
  stop: () => void;
  cancel: () => void;
  dispose: () => void;
}

export function createDualModeMicController(
  callbacks: DualModeMicCallbacks = {},
  deps: DualModeMicDeps = {},
  options: { lang?: string } = {},
): DualModeMicController {
  const now = deps.now ?? (() => Date.now());
  const holdThresholdMs = deps.holdThresholdMs ?? DUAL_MODE_HOLD_THRESHOLD_MS;
  const maxDurationMs = deps.maxDurationMs ?? DEFAULT_MAX_VOICE_NOTE_MS;
  const barCount = deps.waveformBars ?? DEFAULT_WAVEFORM_BARS;
  const lang = options.lang ?? 'en-IN';
  const setIntervalFn = deps.setIntervalFn ?? ((fn, ms) => setInterval(fn, ms));
  const clearIntervalFn = deps.clearIntervalFn ?? ((id) => clearInterval(id as ReturnType<typeof setInterval>));
  const setTimeoutFn = deps.setTimeoutFn ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimeoutFn = deps.clearTimeoutFn ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));

  let disposed = false;
  let pressStartedAt: number | null = null;
  let holdTimerId: unknown = null;
  let durationIntervalId: unknown = null;
  let recordingStartedAt = 0;
  let cancelledCurrent = false;

  let activeStream: MediaStreamLike | null = null;
  let activeRecorder: MediaRecorderLike | null = null;
  let activeChunks: Blob[] = [];
  let activeSpeechHandle: { stop: () => void; abort?: () => void } | null = null;
  let detachWaveform: (() => void) | null = null;

  let snapshot: DualModeMicSnapshot = {
    phase: 'idle',
    mode: null,
    durationMs: 0,
    waveformLevels: defaultIdleWaveform(barCount),
    activeSource: null,
    error: null,
  };

  const emit = (patch: Partial<DualModeMicSnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    if (!disposed) {
      callbacks.onSnapshot?.(snapshot);
    }
  };

  const cleanupHardware = () => {
    if (holdTimerId !== null) {
      clearTimeoutFn(holdTimerId);
      holdTimerId = null;
    }
    if (durationIntervalId !== null) {
      clearIntervalFn(durationIntervalId);
      durationIntervalId = null;
    }
    if (detachWaveform) {
      try {
        detachWaveform();
      } catch {
        // Ignore analyser teardown errors
      }
      detachWaveform = null;
    }
    if (activeSpeechHandle) {
      try {
        activeSpeechHandle.abort?.();
        activeSpeechHandle.stop();
      } catch {
        // Ignore speech cleanup errors
      }
      activeSpeechHandle = null;
    }
    if (activeStream) {
      try {
        activeStream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // Ignore individual track stop error
          }
        });
      } catch {
        // Ignore track enumeration error
      }
      activeStream = null;
    }
  };

  const finishToIdle = (error: string | null = null) => {
    cleanupHardware();
    activeRecorder = null;
    activeChunks = [];
    pressStartedAt = null;
    emit({
      phase: error ? 'error' : 'idle',
      mode: null,
      durationMs: 0,
      waveformLevels: defaultIdleWaveform(barCount),
      activeSource: null,
      error,
    });
  };

  const requestStream = async (): Promise<MediaStreamLike> => {
    if (deps.requestAudioStream) {
      return deps.requestAudioStream();
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone recording is unavailable in this environment.');
    }
    return navigator.mediaDevices.getUserMedia({ audio: true });
  };

  const createRec = (stream: MediaStreamLike): MediaRecorderLike => {
    if (deps.createRecorder) {
      return deps.createRecorder(stream);
    }
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('MediaRecorder is unavailable in this browser.');
    }
    return new MediaRecorder(stream as MediaStream) as unknown as MediaRecorderLike;
  };

  const beginMediaRecording = async (purpose: 'voice_note' | 'whisper_dictation'): Promise<boolean> => {
    cancelledCurrent = false;
    activeChunks = [];
    try {
      const stream = await requestStream();
      if (disposed || cancelledCurrent) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
      activeStream = stream;
      const recorder = createRec(stream);
      activeRecorder = recorder;
      recordingStartedAt = now();

      emit({
        phase: purpose === 'voice_note' ? 'recording' : 'dictating',
        mode: purpose === 'voice_note' ? 'voice_note' : 'dictation',
        durationMs: 0,
        activeSource: purpose === 'voice_note' ? 'media_recorder' : 'local_whisper',
        error: null,
      });

      const waveformFn = deps.attachWaveformAnalyser ?? defaultAttachWaveformAnalyser;
      detachWaveform = waveformFn(stream, barCount, (levels) => {
        if (!disposed && (snapshot.phase === 'recording' || snapshot.phase === 'dictating')) {
          emit({ waveformLevels: levels });
        }
      });

      recorder.ondataavailable = (ev) => {
        if (ev?.data && ev.data.size > 0) {
          activeChunks.push(ev.data);
        }
      };

      recorder.onerror = () => {
        finishToIdle('Microphone recording failed.');
      };

      recorder.onstop = () => {
        const wasCancelled = cancelledCurrent;
        const durationMs = Math.max(0, now() - recordingStartedAt);
        const mimeType = recorder.mimeType || 'audio/webm';
        const chunksCopy = [...activeChunks];
        cleanupHardware();
        activeRecorder = null;
        activeChunks = [];

        if (wasCancelled || disposed) {
          emit({
            phase: 'idle',
            mode: null,
            durationMs: 0,
            waveformLevels: defaultIdleWaveform(barCount),
            activeSource: null,
            error: null,
          });
          callbacks.onVoiceNoteCancelled?.();
          return;
        }

        const blob = new Blob(chunksCopy, { type: mimeType });
        if (purpose === 'voice_note') {
          emit({
            phase: 'idle',
            mode: null,
            durationMs: 0,
            waveformLevels: defaultIdleWaveform(barCount),
            activeSource: null,
            error: null,
          });
          callbacks.onVoiceNoteComplete?.({ blob, durationMs, mimeType });
          return;
        }

        // Whisper dictation flow
        emit({
          phase: 'transcribing',
          mode: 'dictation',
          durationMs,
          waveformLevels: defaultIdleWaveform(barCount),
          activeSource: 'local_whisper',
          error: null,
        });
        if (!deps.transcribeWithWhisper) {
          const msg = 'Local Whisper transcription is not configured.';
          finishToIdle(msg);
          callbacks.onDictationResult?.({ ok: false, source: 'unavailable', text: '', error: msg });
          return;
        }
        void deps.transcribeWithWhisper(blob).then((res) => {
          if (disposed || cancelledCurrent) return;
          if (!res.ok) {
            const msg = res.error || 'Local Whisper transcription failed.';
            finishToIdle(msg);
            callbacks.onDictationResult?.({ ok: false, source: 'local_whisper', text: '', error: msg });
            return;
          }
          finishToIdle(null);
          callbacks.onDictationResult?.({
            ok: true,
            source: 'local_whisper',
            text: res.text.trim(),
          });
        });
      };

      recorder.start();
      durationIntervalId = setIntervalFn(() => {
        const elapsed = Math.max(0, now() - recordingStartedAt);
        emit({ durationMs: elapsed });
        if (elapsed >= maxDurationMs && activeRecorder && activeRecorder.state !== 'inactive') {
          activeRecorder.stop();
        }
      }, 100);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Microphone permission denied.';
      finishToIdle(msg);
      if (purpose === 'whisper_dictation') {
        callbacks.onDictationResult?.({ ok: false, source: 'local_whisper', text: '', error: msg });
      }
      return false;
    }
  };

  const startDictation = async (): Promise<void> => {
    if (disposed) return;
    if (snapshot.phase === 'dictating' || snapshot.phase === 'recording') {
      stop();
      return;
    }
    const strategy = resolveDictationStrategy({
      localWhisperReady: Boolean(deps.isLocalWhisperReady?.()),
      webSpeechAvailable: deps.isWebSpeechAvailable
        ? deps.isWebSpeechAvailable()
        : defaultWebSpeechAvailable(),
    });

    if (strategy === 'local_whisper') {
      await beginMediaRecording('whisper_dictation');
      return;
    }

    if (strategy === 'web_speech') {
      cancelledCurrent = false;
      emit({
        phase: 'dictating',
        mode: 'dictation',
        durationMs: 0,
        activeSource: 'web_speech',
        error: null,
      });
      const starter = deps.startWebSpeech ?? ((h) => defaultStartWebSpeech(lang, h));
      let delivered = false;
      const handle = starter({
        onTranscript: (text) => {
          delivered = true;
          callbacks.onDictationResult?.({
            ok: true,
            source: 'web_speech',
            text: text.trim(),
          });
        },
        onError: (message) => {
          finishToIdle(message);
          callbacks.onDictationResult?.({
            ok: false,
            source: 'web_speech',
            text: '',
            error: message,
          });
        },
        onEnd: () => {
          if (snapshot.phase === 'dictating') {
            finishToIdle(null);
            if (!delivered && !cancelledCurrent) {
              callbacks.onDictationResult?.({
                ok: true,
                source: 'web_speech',
                text: '',
              });
            }
          }
        },
      });
      if (!handle) {
        const msg = 'Could not start browser speech recognition.';
        finishToIdle(msg);
        callbacks.onDictationResult?.({ ok: false, source: 'web_speech', text: '', error: msg });
        return;
      }
      activeSpeechHandle = handle;
      return;
    }

    const msg =
      'Speech-to-Text unavailable offline — start local_voice_server/server.py for Whisper STT or use a browser with Web Speech support.';
    finishToIdle(msg);
    callbacks.onDictationResult?.({ ok: false, source: 'unavailable', text: '', error: msg });
  };

  const startVoiceNote = async (): Promise<boolean> => {
    if (disposed) return false;
    return beginMediaRecording('voice_note');
  };

  const pointerDown = () => {
    if (disposed) return;
    if (snapshot.phase === 'recording' || snapshot.phase === 'dictating') {
      return;
    }
    cancelledCurrent = false;
    pressStartedAt = now();
    emit({ phase: 'pressing', mode: null, error: null });
    if (holdTimerId !== null) clearTimeoutFn(holdTimerId);
    holdTimerId = setTimeoutFn(() => {
      holdTimerId = null;
      if (pressStartedAt !== null && !cancelledCurrent && !disposed) {
        void startVoiceNote();
      }
    }, holdThresholdMs);
  };

  const pointerUp = async (): Promise<void> => {
    if (disposed) return;
    if (holdTimerId !== null) {
      clearTimeoutFn(holdTimerId);
      holdTimerId = null;
    }
    if (snapshot.phase === 'recording') {
      stop();
      pressStartedAt = null;
      return;
    }
    if (pressStartedAt === null) return;
    const heldMs = Math.max(0, now() - pressStartedAt);
    pressStartedAt = null;
    const mode = classifyMicPressGesture(heldMs, holdThresholdMs);
    if (mode === 'voice_note') {
      await startVoiceNote();
    } else {
      await startDictation();
    }
  };

  const stop = () => {
    if (holdTimerId !== null) {
      clearTimeoutFn(holdTimerId);
      holdTimerId = null;
    }
    if (activeRecorder && activeRecorder.state !== 'inactive') {
      try {
        activeRecorder.stop();
        return;
      } catch {
        // Fall through to full cleanup
      }
    }
    if (activeSpeechHandle) {
      try {
        activeSpeechHandle.stop();
      } catch {
        // Ignore stop error
      }
      activeSpeechHandle = null;
    }
    finishToIdle(null);
  };

  const cancel = () => {
    cancelledCurrent = true;
    pressStartedAt = null;
    if (holdTimerId !== null) {
      clearTimeoutFn(holdTimerId);
      holdTimerId = null;
    }
    if (activeRecorder && activeRecorder.state !== 'inactive') {
      try {
        activeRecorder.stop();
        return;
      } catch {
        // Fall through to immediate cleanup
      }
    }
    finishToIdle(null);
    callbacks.onVoiceNoteCancelled?.();
  };

  const dispose = () => {
    disposed = true;
    cancelledCurrent = true;
    cleanupHardware();
    if (activeRecorder && activeRecorder.state !== 'inactive') {
      try {
        activeRecorder.stop();
      } catch {
        // Ignore stop error
      }
    }
    activeRecorder = null;
    activeChunks = [];
  };

  return {
    getSnapshot: () => snapshot,
    pointerDown,
    pointerUp,
    startDictation,
    startVoiceNote,
    stop,
    cancel,
    dispose,
  };
}
