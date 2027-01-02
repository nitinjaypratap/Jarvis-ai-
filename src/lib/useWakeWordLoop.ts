import { useCallback, useEffect, useRef, useState } from 'react';
import {
  computeRestartDelayMs,
  detectWakeWord,
  getWakeLoopStatusLabel,
  isWithinCaptureWindow,
  nextWakeLoopState,
  shouldPauseForEchoGuard,
  loadAlwaysWakeEnabled,
  saveAlwaysWakeEnabled,
  type WakeWordLoopState,
} from '../utils/wakeWordEngine';

export interface WakeWordLoopOptions {
  /** Recognition language, e.g. 'en-IN' | 'hi-IN'. */
  lang: string;
  /** Fired the moment the wake word is heard with no command attached. */
  onWakeWord?: () => void;
  /** Fired with the stripped spoken command whenever one is captured. */
  onCommand?: (command: string) => void;
  /** While true, transcripts are ignored so JARVIS cannot wake itself (echo guard). */
  isTtsSpeaking?: boolean;
  /** While true, new captures are deferred (a command is already executing). */
  isProcessing?: boolean;
}

export interface WakeWordLoopApi {
  enabled: boolean;
  state: WakeWordLoopState;
  statusLabel: string;
  supported: boolean;
  notice: string | null;
  setEnabled: (next: boolean) => void;
  toggle: () => void;
  /**
   * Hand the microphone to a user-initiated capture. Browsers allow only one live
   * SpeechRecognition session per document, so the loop must release its own
   * session while push-to-talk is running or the tap silently fails.
   */
  pause: () => void;
  /** Give the microphone back to the wake-word loop. */
  resume: () => void;
  /** Feed an externally-produced transcript (native Android SpeechRecognizer). */
  ingestTranscript: (text: string, isFinal?: boolean) => void;
}

interface RecognitionInstanceLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type RecognitionCtor = new () => RecognitionInstanceLike;

function getRecognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

/**
 * Hands-free "Jarvis" wake-word loop.
 *
 * Drives the pure state machine in src/utils/wakeWordEngine.ts with a continuous
 * Web Speech recognition session: restarts the session under the Always-Wake
 * throttle, suppresses self-wake while TTS speaks, and honours a bounded
 * post-wake command window. Also accepts externally produced transcripts via
 * ingestTranscript() so the native Android SpeechRecognizer path can share it.
 */
export function useWakeWordLoop(options: WakeWordLoopOptions): WakeWordLoopApi {
  const { lang, onWakeWord, onCommand } = options;
  const [enabled, setEnabledState] = useState<boolean>(() => loadAlwaysWakeEnabled());
  const [state, setState] = useState<WakeWordLoopState>('OFF');
  const [notice, setNotice] = useState<string | null>(null);

  const supported = Boolean(getRecognitionCtor());
  const recRef = useRef<RecognitionInstanceLike | null>(null);
  const stateRef = useRef<WakeWordLoopState>('OFF');
  const wakeAtRef = useRef(0);
  const lastRestartRef = useRef(0);
  const ttsRef = useRef(Boolean(options.isTtsSpeaking));
  const processingRef = useRef(Boolean(options.isProcessing));
  const wakeCbRef = useRef(onWakeWord);
  const cmdCbRef = useRef(onCommand);
  const restartTimerRef = useRef<number | null>(null);
  const pausedRef = useRef(false);
  const [resumeTick, setResumeTick] = useState(0);

  ttsRef.current = Boolean(options.isTtsSpeaking);
  processingRef.current = Boolean(options.isProcessing);
  wakeCbRef.current = onWakeWord;
  cmdCbRef.current = onCommand;

  const applyState = useCallback((event: Parameters<typeof nextWakeLoopState>[1]) => {
    stateRef.current = nextWakeLoopState(stateRef.current, event);
    setState(stateRef.current);
    return stateRef.current;
  }, []);

  const handleTranscript = useCallback(
    (raw: string) => {
      const text = String(raw ?? '').trim();
      if (!text) return;
      // Echo guard: never react to our own speech.
      if (shouldPauseForEchoGuard(ttsRef.current)) return;
      // A command is already running — do not stack another one.
      if (processingRef.current) return;

      const now = Date.now();
      const inWindow =
        stateRef.current === 'COMMAND_LISTENING' && isWithinCaptureWindow(now, wakeAtRef.current);

      if (inWindow) {
        // Already addressed by "Jarvis" — this utterance IS the command.
        const { command } = detectWakeWord(text);
        const finalText = command || text;
        wakeAtRef.current = 0;
        applyState('COMMAND_CAPTURED');
        applyState('EXECUTION_DONE');
        cmdCbRef.current?.(finalText);
        return;
      }

      const detection = detectWakeWord(text);
      if (!detection.hasWakeWord) return; // idle chatter — ignore
      if (detection.command) {
        applyState('WAKE_DETECTED');
        applyState('COMMAND_CAPTURED');
        applyState('EXECUTION_DONE');
        wakeAtRef.current = 0;
        cmdCbRef.current?.(detection.command);
        return;
      }
      // Bare wake word: acknowledge and open the capture window.
      wakeAtRef.current = now;
      applyState('WAKE_DETECTED');
      applyState('PROMPT_READY');
      wakeCbRef.current?.();
    },
    [applyState],
  );

  const ingestTranscript = useCallback(
    (text: string, isFinal = true) => {
      if (!enabled) return;
      if (!isFinal) return; // act on final transcripts only
      handleTranscript(text);
    },
    [enabled, handleTranscript],
  );

  const teardown = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    const rec = recRef.current;
    recRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // Already stopped.
      }
    }
  }, []);

  useEffect(() => {
    if (!enabled || pausedRef.current) {
      teardown();
      stateRef.current = nextWakeLoopState(stateRef.current, 'STOP');
      setState(stateRef.current);
      return;
    }

    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      setState('OFF');
      setNotice('Hands-free wake word needs browser speech recognition.');
      return;
    }

    setNotice(null);
    let cancelled = false;

    const openSession = () => {
      if (cancelled || pausedRef.current) return;
      const gap = computeRestartDelayMs(lastRestartRef.current, Date.now(), true);
      if (!gap.allowed) {
        restartTimerRef.current = window.setTimeout(openSession, gap.delayMs);
        return;
      }
      lastRestartRef.current = Date.now();

      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = lang;
      rec.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          if (!result?.isFinal) continue;
          handleTranscript(result[0]?.transcript ?? '');
        }
      };
      rec.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setNotice('Microphone permission blocked — wake word off.');
        }
      };
      rec.onend = () => {
        if (cancelled || pausedRef.current) return;
        recRef.current = null;
        restartTimerRef.current = window.setTimeout(openSession, 250);
      };
      recRef.current = rec;
      try {
        rec.start();
        stateRef.current = nextWakeLoopState(stateRef.current, 'START');
        setState(stateRef.current);
      } catch {
        // start() throws when a session is already live; the retry timer recovers.
      }
    };

    openSession();

    return () => {
      cancelled = true;
      teardown();
      stateRef.current = 'OFF';
      setState('OFF');
      wakeAtRef.current = 0;
    };
  }, [enabled, lang, handleTranscript, teardown, resumeTick]);

  // Expire the post-wake capture window if the user says nothing.
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => {
      if (
        stateRef.current === 'COMMAND_LISTENING' &&
        !isWithinCaptureWindow(Date.now(), wakeAtRef.current)
      ) {
        wakeAtRef.current = 0;
        stateRef.current = nextWakeLoopState(stateRef.current, 'EXECUTION_DONE');
        setState(stateRef.current);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [enabled]);

  const setEnabled = useCallback((next: boolean) => {
    saveAlwaysWakeEnabled(next);
    setEnabledState(next);
    window.dispatchEvent(new CustomEvent('jarvis-wake-word-changed', { detail: { enabled: next } }));
  }, []);

  const toggle = useCallback(() => setEnabled(!enabled), [enabled, setEnabled]);

  /** Release the mic so a push-to-talk session can own the only live recognition slot. */
  const pause = useCallback(() => {
    if (pausedRef.current) return;
    pausedRef.current = true;
    // Tear down synchronously: browsers allow only one live SpeechRecognition session per
    // document, and callers like handleOrbTap() call rec.start() in the very same turn
    // without waiting for React to flush a state-triggered effect cleanup.
    teardown();
    stateRef.current = nextWakeLoopState(stateRef.current, 'STOP');
    setState(stateRef.current);
    setResumeTick((tick) => tick + 1);
  }, [teardown]);

  /** Re-arm the hands-free loop once the user-initiated capture is finished. */
  const resume = useCallback(() => {
    if (!pausedRef.current) return;
    pausedRef.current = false;
    lastRestartRef.current = 0;
    setResumeTick((tick) => tick + 1);
  }, []);

  return {
    enabled,
    state,
    statusLabel: getWakeLoopStatusLabel(state),
    supported,
    notice,
    setEnabled,
    toggle,
    pause,
    resume,
    ingestTranscript,
  };
}
