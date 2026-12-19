import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { insertTranscriptAtCursor } from '../utils/voicePersona';

interface SpeechRecognitionAlt {
  transcript: string;
}

interface SpeechRecognitionRes {
  0: SpeechRecognitionAlt;
  isFinal: boolean;
}

interface SpeechRecognitionEvt {
  resultIndex?: number;
  results: ArrayLike<SpeechRecognitionRes>;
}

interface DictationRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEvt) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface VoiceDictationButtonProps {
  /** Current text value so transcript can be inserted/appended cleanly. */
  value: string;
  /** Called with updated text after final transcript. Never auto-sends. */
  onChangeValue: (nextValue: string) => void;
  /** Optional ref to the target input/textarea for cursor-aware insertion. */
  inputRef?: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  lang?: string;
  size?: 'xs' | 'sm';
  label?: string;
  className?: string;
  disabled?: boolean;
}

function formatRecognitionError(code: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Mic permission denied.';
    case 'no-speech':
      return 'No speech detected.';
    case 'audio-capture':
      return 'No microphone found.';
    case 'network':
      return 'Speech service network error.';
    default:
      return `Voice input stopped (${code}).`;
  }
}

export function VoiceDictationButton({
  value,
  onChangeValue,
  inputRef,
  lang = 'en-IN',
  size = 'sm',
  label = 'Dictate voice input',
  className = '',
  disabled = false,
}: VoiceDictationButtonProps) {
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const recRef = useRef<DictationRecognition | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChangeValue);
  onChangeRef.current = onChangeValue;
  const mountedRef = useRef(true);

  const stopDictation = () => {
    try {
      recRef.current?.stop();
    } catch {
      // Ignore stop error
    }
    recRef.current = null;
    if (mountedRef.current) {
      setListening(false);
      setInterimText('');
    }
  };

  // Stop on unmount/navigation & stop when JARVIS TTS speaks (echo prevention)
  useEffect(() => {
    mountedRef.current = true;
    const onTtsState = (e: Event) => {
      const speaking = Boolean((e as CustomEvent<{ speaking?: boolean }>).detail?.speaking);
      if (speaking && recRef.current) {
        stopDictation();
      }
    };
    window.addEventListener('jarvis-tts-state', onTtsState);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('jarvis-tts-state', onTtsState);
      stopDictation();
    };
  }, []);

  const handleToggle = () => {
    setErrorMsg(null);
    if (listening) {
      stopDictation();
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => DictationRecognition;
      webkitSpeechRecognition?: new () => DictationRecognition;
    };
    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setErrorMsg('Voice input unsupported in this browser.');
      return;
    }

    const rec = new SpeechCtor();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = lang;

    rec.onresult = (ev) => {
      let interim = '';
      let finalChunk = '';
      const startIdx = typeof ev.resultIndex === 'number' ? ev.resultIndex : 0;
      for (let i = startIdx; i < ev.results.length; i += 1) {
        const res = ev.results[i];
        const txt = res?.[0]?.transcript ?? '';
        if (res?.isFinal) finalChunk += `${txt} `;
        else interim += txt;
      }

      if (mountedRef.current) {
        setInterimText(interim.trim());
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
        if (mountedRef.current) {
          setInterimText('');
        }
      }
    };

    rec.onerror = (ev) => {
      if (ev.error !== 'aborted' && mountedRef.current) {
        setErrorMsg(formatRecognitionError(ev.error));
      }
      stopDictation();
    };

    rec.onend = () => {
      recRef.current = null;
      if (mountedRef.current) {
        setListening(false);
        setInterimText('');
      }
    };

    recRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      recRef.current = null;
      setListening(false);
      setErrorMsg('Could not start microphone.');
    }
  };

  const btnSize = size === 'xs' ? 'p-1.5 rounded-md' : 'p-2 rounded-lg';
  const iconSize = size === 'xs' ? 'w-3.5 h-3.5' : 'w-4 h-4';

  return (
    <span className={`relative inline-flex items-center gap-1 shrink-0 ${className}`}>
      <button
        type="button"
        onClick={handleToggle}
        disabled={disabled}
        aria-pressed={listening}
        aria-label={listening ? 'Stop voice dictation' : label}
        title={listening ? 'Stop Listening' : label}
        data-testid="voice-dictation-btn"
        className={`${btnSize} border transition-colors cursor-pointer disabled:opacity-40 shrink-0 ${
          listening
            ? 'bg-rose-500/90 text-white border-rose-400 animate-pulse'
            : 'bg-slate-900/90 text-sky-300 border-slate-700 hover:border-sky-400/60 hover:text-white'
        }`}
      >
        {listening ? (
          <Square className={iconSize} aria-hidden="true" />
        ) : (
          <Mic className={iconSize} aria-hidden="true" />
        )}
      </button>

      {listening && (
        <span
          role="status"
          className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium text-emerald-200 bg-emerald-500/15 border border-emerald-400/40 rounded-md whitespace-nowrap"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
          {interimText ? `"${interimText.slice(0, 32)}"` : 'Listening…'}
        </span>
      )}

      {!listening && errorMsg && (
        <span
          role="alert"
          className="text-[11px] text-amber-300 whitespace-nowrap"
        >
          {errorMsg}
        </span>
      )}
    </span>
  );
}
