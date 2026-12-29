import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Mic, Square, Trash2 } from 'lucide-react';
import {
  DUAL_MODE_HOLD_THRESHOLD_MS,
  classifyMicPressGesture,
  formatMicDurationMs,
} from '../../utils/dualModeMic';
import { insertTranscriptAtCursor } from '../../utils/voicePersona';
import { formatDuration } from '../../utils/whatsappMode';

interface SpeechRecLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: { resultIndex?: number; results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface DualModeMicButtonProps {
  value: string;
  onChangeValue: (next: string) => void;
  onVoiceNoteReady?: (durationSec: number, waveform: number[]) => void;
  inputRef?: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  label: string;
  size?: 'xs' | 'sm' | 'round';
  variant?: 'whatsapp' | 'subtle' | 'cyan';
  lang?: string;
  disabled?: boolean;
  testId?: string;
}

const HOLD_THRESHOLD_MS = DUAL_MODE_HOLD_THRESHOLD_MS;
const CANCEL_SLIDE_PX = -56;

/**
 * Dual-mode WhatsApp microphone button:
 * - Short tap: Speech-to-text dictation into the editable input field.
 * - Press & hold: Records a WhatsApp voice note with live timer, animated waveform, and slide-left to cancel.
 */
export function DualModeMicButton({
  value,
  onChangeValue,
  onVoiceNoteReady,
  inputRef,
  label,
  size = 'sm',
  variant = 'subtle',
  lang = 'en-IN',
  disabled = false,
  testId,
}: DualModeMicButtonProps) {
  const [dictating, setDictating] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [slideCancelReady, setSlideCancelReady] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [waveBars, setWaveBars] = useState<number[]>(() =>
    Array.from({ length: 14 }, (_, i) => 0.25 + ((i * 19) % 7) * 0.1),
  );

  const recRef = useRef<SpeechRecLike | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);
  const recordStartMsRef = useRef<number>(0);
  const pointerDownMsRef = useRef<number>(0);
  const isHoldActiveRef = useRef(false);
  const cancelArmedRef = useRef(false);
  const capturedBarsRef = useRef<number[]>([]);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChangeValue);
  onChangeRef.current = onChangeValue;
  const onVoiceNoteRef = useRef(onVoiceNoteReady);
  onVoiceNoteRef.current = onVoiceNoteReady;

  const stopDictation = () => {
    try {
      recRef.current?.stop();
    } catch {
      // Ignore stop error
    }
    recRef.current = null;
    setDictating(false);
  };

  const cleanupMediaStream = () => {
    try {
      if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
        mediaRecRef.current.stop();
      }
    } catch {
      // Ignore
    }
    mediaRecRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  };

  const clearTimers = () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (tickTimerRef.current) {
      clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearTimers();
      stopDictation();
      cleanupMediaStream();
    };
  }, []);

  const flashNotice = (msg: string) => {
    setStatusNotice(msg);
    setTimeout(() => {
      setStatusNotice((curr) => (curr === msg ? null : curr));
    }, 2400);
  };

  const toggleDictation = () => {
    if (dictating) {
      stopDictation();
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      flashNotice('Type or hold for voice note');
      return;
    }
    const rec = new SpeechCtor();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = lang;
    rec.onresult = (ev) => {
      let finalChunk = '';
      const startIdx = typeof ev.resultIndex === 'number' ? ev.resultIndex : 0;
      for (let i = startIdx; i < ev.results.length; i += 1) {
        const res = ev.results[i];
        if (res?.isFinal && res[0]?.transcript) {
          finalChunk += `${res[0].transcript} `;
        }
      }
      if (finalChunk.trim()) {
        const el = inputRef?.current ?? null;
        const nextVal = insertTranscriptAtCursor(
          valueRef.current,
          finalChunk.trim(),
          el?.selectionStart,
          el?.selectionEnd,
        );
        onChangeRef.current(nextVal);
      }
    };
    rec.onerror = (ev) => {
      if (ev.error !== 'aborted') {
        flashNotice(ev.error === 'not-allowed' ? 'Mic permission denied' : 'No speech detected');
      }
      stopDictation();
    };
    rec.onend = () => {
      recRef.current = null;
      setDictating(false);
    };
    recRef.current = rec;
    setDictating(true);
    try {
      rec.start();
    } catch {
      recRef.current = null;
      setDictating(false);
      flashNotice('Mic unavailable');
    }
  };

  const beginVoiceNoteRecording = () => {
    stopDictation();
    isHoldActiveRef.current = true;
    cancelArmedRef.current = false;
    setSlideCancelReady(false);
    setRecording(true);
    setRecordSec(0);
    recordStartMsRef.current = Date.now();
    capturedBarsRef.current = [];

    // Try real MediaRecorder silently; continue with simulated waveform preview if browser has no mic
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then((stream) => {
          if (!isHoldActiveRef.current) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          mediaStreamRef.current = stream;
          if (typeof MediaRecorder !== 'undefined') {
            const mr = new MediaRecorder(stream);
            mediaRecRef.current = mr;
            mr.start();
          }
        })
        .catch(() => {
          // Graceful fallback: keep timer + waveform running for preview
        });
    }

    tickTimerRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - recordStartMsRef.current) / 1000);
      setRecordSec(elapsed);
      setWaveBars((prev) => {
        const nextLevel = Math.round((0.22 + Math.random() * 0.74) * 100) / 100;
        capturedBarsRef.current = [...capturedBarsRef.current.slice(-23), nextLevel];
        return [...prev.slice(1), nextLevel];
      });
    }, 180);
  };

  const finishVoiceNoteRecording = (cancelled: boolean) => {
    clearTimers();
    const durationSec = Math.max(1, Math.round((Date.now() - recordStartMsRef.current) / 1000));
    const bars =
      capturedBarsRef.current.length >= 12
        ? [...capturedBarsRef.current]
        : Array.from({ length: 24 }, (_, i) =>
            Math.round((0.25 + 0.65 * Math.abs(Math.sin(i * 0.7))) * 100) / 100,
          );
    isHoldActiveRef.current = false;
    cancelArmedRef.current = false;
    setRecording(false);
    setSlideCancelReady(false);
    setRecordSec(0);
    cleanupMediaStream();

    if (cancelled) {
      flashNotice('Voice note cancelled');
      return;
    }
    if (onVoiceNoteRef.current) {
      onVoiceNoteRef.current(durationSec, bars);
    } else {
      flashNotice(`Voice note captured (${formatDuration(durationSec)})`);
    }
  };

  const handlePointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    startPointRef.current = { x: e.clientX, y: e.clientY };
    pointerDownMsRef.current = Date.now();
    cancelArmedRef.current = false;
    if (onVoiceNoteReady) {
      holdTimerRef.current = setTimeout(() => {
        beginVoiceNoteRecording();
      }, HOLD_THRESHOLD_MS);
    }
  };

  const handlePointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (!isHoldActiveRef.current || !startPointRef.current) return;
    const dx = e.clientX - startPointRef.current.x;
    const shouldCancel = dx <= CANCEL_SLIDE_PX;
    if (shouldCancel !== cancelArmedRef.current) {
      cancelArmedRef.current = shouldCancel;
      setSlideCancelReady(shouldCancel);
    }
  };

  const handlePointerUp = () => {
    const pressMs = pointerDownMsRef.current ? Date.now() - pointerDownMsRef.current : 0;
    startPointRef.current = null;
    pointerDownMsRef.current = 0;
    if (isHoldActiveRef.current) {
      finishVoiceNoteRecording(cancelArmedRef.current);
      return;
    }
    clearTimers();
    if (classifyMicPressGesture(pressMs, HOLD_THRESHOLD_MS) === 'dictation' || !onVoiceNoteReady) {
      toggleDictation();
    }
  };

  const handlePointerCancel = () => {
    startPointRef.current = null;
    if (isHoldActiveRef.current) {
      finishVoiceNoteRecording(true);
    } else {
      clearTimers();
    }
  };

  const sizeClass =
    size === 'round'
      ? 'w-11 h-11 rounded-full'
      : size === 'xs'
        ? 'w-8 h-8 rounded-lg'
        : 'w-9 h-9 rounded-full';

  const variantClass = dictating
    ? 'bg-rose-500 text-white border border-rose-400'
    : recording
      ? slideCancelReady
        ? 'bg-rose-600 text-white border border-rose-400 scale-110'
        : 'bg-[#25d366] text-[#0b141a] border border-[#25d366] scale-110'
      : variant === 'whatsapp'
        ? 'bg-[#00a884] hover:bg-[#25d366] text-[#0b141a] border border-transparent'
        : variant === 'cyan'
          ? 'bg-[#202c33] hover:bg-[#2a3942] text-[#22d3ee] border border-[#22d3ee]/40'
          : 'bg-[#202c33] hover:bg-[#2a3942] text-[#00a884] border border-[#2a3942]';

  return (
    <span className="relative inline-flex items-center shrink-0">
      {/* Live voice-note recording bar floating neatly inline */}
      {recording && (
        <span
          role="status"
          aria-live="polite"
          data-testid="wa-recording-indicator"
          className={`absolute right-full mr-2 z-30 flex items-center gap-2 px-3 py-1.5 rounded-full border shadow-lg whitespace-nowrap ${
            slideCancelReady
              ? 'bg-rose-950/95 border-rose-400/60 text-rose-200'
              : 'bg-[#202c33] border-[#00a884]/60 text-[#e9edef]'
          }`}
        >
          {slideCancelReady ? (
            <>
              <Trash2 className="w-3.5 h-3.5 text-rose-300" aria-hidden="true" />
              <span className="text-xs font-medium">Release to cancel</span>
            </>
          ) : (
            <>
              <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" aria-hidden="true" />
              <span className="text-xs font-mono tabular-nums">{formatMicDurationMs(recordSec * 1000)}</span>
              <span className="flex items-center gap-0.5 h-4" aria-hidden="true">
                {waveBars.slice(-10).map((lvl, idx) => (
                  <span
                    key={idx}
                    className="w-0.5 rounded-full bg-[#25d366]"
                    style={{ height: `${Math.max(4, Math.round(lvl * 15))}px` }}
                  />
                ))}
              </span>
              <span className="text-[10px] text-[#8696a0] hidden sm:inline">← slide to cancel</span>
            </>
          )}
        </span>
      )}

      {!recording && statusNotice && (
        <span
          role="status"
          className="absolute bottom-full right-0 mb-1.5 z-30 px-2.5 py-1 rounded-md bg-[#202c33] border border-[#2a3942] text-[10px] text-[#e9edef] whitespace-nowrap shadow-lg"
        >
          {statusNotice}
        </span>
      )}

      <button
        type="button"
        data-testid={testId}
        disabled={disabled}
        aria-label={
          recording
            ? slideCancelReady
              ? 'Release to cancel voice note'
              : 'Recording voice note'
            : dictating
              ? 'Stop voice dictation'
              : label
        }
        aria-pressed={dictating || recording}
        title={
          onVoiceNoteReady
            ? 'Tap to dictate · Hold to record voice note'
            : 'Tap to dictate voice-to-text'
        }
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onContextMenu={(e) => e.preventDefault()}
        className={`${sizeClass} inline-flex items-center justify-center shrink-0 transition-transform duration-150 cursor-pointer touch-none select-none disabled:opacity-45 ${variantClass}`}
      >
        {dictating ? (
          <Square className="w-3.5 h-3.5" aria-hidden="true" />
        ) : (
          <Mic className={size === 'round' ? 'w-5 h-5' : 'w-4 h-4'} aria-hidden="true" />
        )}
      </button>
    </span>
  );
}
