import { useEffect, useRef, useState } from 'react';
import { Mic, Send, Sparkles, Square, Trash2 } from 'lucide-react';
import type { VoiceMoodPayload } from '../../types/ai';
import {
  buildSyntheticWaveform,
  detectMoodLocallyFromTranscript,
  detectVoiceMoodWithGemini,
  downsampleWaveform,
  formatVoiceDuration,
  getVoiceMoodEffect,
  VOICE_MOOD_EFFECTS,
  type VoiceMoodEffectId,
} from '../../utils/voiceMoodMessages';

interface BrowserSpeechHandle {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface VoiceMoodRecorderBarProps {
  voiceLanguage: 'en-IN' | 'hi-IN';
  onSendVoiceMood: (payload: VoiceMoodPayload) => void;
  onClose: () => void;
}

export function VoiceMoodRecorderBar({
  voiceLanguage,
  onSendVoiceMood,
  onClose,
}: VoiceMoodRecorderBarProps) {
  const [phase, setPhase] = useState<'ready' | 'recording' | 'review'>('ready');
  const [selectedMood, setSelectedMood] = useState<VoiceMoodEffectId>('focused');
  const [autoDetected, setAutoDetected] = useState(false);
  const [detectingMood, setDetectingMood] = useState(false);
  const [durationMs, setDurationMs] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [waveform, setWaveform] = useState<number[]>(() => buildSyntheticWaveform(28));
  const [audioUrl, setAudioUrl] = useState<string | undefined>(undefined);
  const [micError, setMicError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const samplesRef = useRef<number[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const recognitionRef = useRef<BrowserSpeechHandle | null>(null);
  const activeUrlRef = useRef<string | undefined>(undefined);

  const stopTracksAndTimers = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  };

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore cleanup errors
        }
      }
      stopTracksAndTimers();
      if (activeUrlRef.current?.startsWith('blob:')) {
        URL.revokeObjectURL(activeUrlRef.current);
      }
    };
  }, []);

  const startRecording = async () => {
    setMicError(null);
    if (activeUrlRef.current?.startsWith('blob:')) {
      URL.revokeObjectURL(activeUrlRef.current);
      activeUrlRef.current = undefined;
    }
    setAudioUrl(undefined);
    samplesRef.current = [];
    chunksRef.current = [];
    setTranscript('');
    setAutoDetected(false);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicError('Microphone capture is unavailable in this browser. You can still type a transcript and pick a mood.');
      setPhase('review');
      setDurationMs(3000);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const RecorderCtor = window.MediaRecorder;
      if (!RecorderCtor) {
        stopTracksAndTimers();
        setMicError('MediaRecorder is unavailable. Type a voice note caption and choose a mood below.');
        setPhase('review');
        setDurationMs(3000);
        return;
      }

      const recorder = new RecorderCtor(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        if (blob.size > 0) {
          const nextUrl = URL.createObjectURL(blob);
          activeUrlRef.current = nextUrl;
          setAudioUrl(nextUrl);
        }
        const finalSamples =
          samplesRef.current.length > 0
            ? downsampleWaveform(samplesRef.current, 28)
            : buildSyntheticWaveform(28, transcript);
        setWaveform(finalSamples);
        stopTracksAndTimers();
        setPhase('review');
      };

      // Non-destructive analyser for live waveform visualization only (audio stream stays untouched)
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        try {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          analyserRef.current = analyser;
          const bins = new Uint8Array(analyser.frequencyBinCount);
          const sampleTick = () => {
            if (!analyserRef.current) return;
            analyserRef.current.getByteTimeDomainData(bins);
            let peak = 0;
            for (let i = 0; i < bins.length; i += 1) {
              const amp = Math.abs((bins[i] - 128) / 128);
              if (amp > peak) peak = amp;
            }
            samplesRef.current.push(Math.max(0.2, Math.min(1, peak * 2.2)));
            setWaveform(downsampleWaveform(samplesRef.current.slice(-28), 28));
            rafRef.current = window.requestAnimationFrame(sampleTick);
          };
          rafRef.current = window.requestAnimationFrame(sampleTick);
        } catch {
          // Visual analyser optional
        }
      }

      // Optional live transcript via Web SpeechRecognition for Gemini Auto-Detect Mood
      const winSpeech = window as unknown as {
        SpeechRecognition?: new () => BrowserSpeechHandle;
        webkitSpeechRecognition?: new () => BrowserSpeechHandle;
      };
      const SpeechCtor = winSpeech.SpeechRecognition || winSpeech.webkitSpeechRecognition;
      if (SpeechCtor) {
        try {
          const rec = new SpeechCtor();
          rec.continuous = true;
          rec.interimResults = true;
          rec.lang = voiceLanguage || 'en-IN';
          rec.onresult = (ev) => {
            const parts: string[] = [];
            for (let i = 0; i < ev.results.length; i += 1) {
              parts.push(ev.results[i][0]?.transcript || '');
            }
            setTranscript(parts.join(' ').trim());
          };
          rec.onerror = () => undefined;
          rec.start();
          recognitionRef.current = rec;
        } catch {
          // Transcript stays manual/optional
        }
      }

      startedAtRef.current = Date.now();
      setDurationMs(0);
      setPhase('recording');
      recorder.start(250);

      timerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - startedAtRef.current;
        setDurationMs(elapsed);
        if (elapsed >= 60_000) {
          stopRecording();
        }
      }, 200);
    } catch {
      stopTracksAndTimers();
      setMicError('Microphone permission denied. Allow mic access or enter text below.');
      setPhase('review');
    }
  };

  const stopRecording = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
        return;
      } catch {
        // Fall through
      }
    }
    stopTracksAndTimers();
    setPhase('review');
  };

  const handleAutoDetectMood = async () => {
    setDetectingMood(true);
    try {
      const result = await detectVoiceMoodWithGemini(transcript);
      setSelectedMood(result.moodId);
      setAutoDetected(true);
    } finally {
      setDetectingMood(false);
    }
  };

  const handleSend = () => {
    const finalMood = autoDetected
      ? selectedMood
      : selectedMood || detectMoodLocallyFromTranscript(transcript);
    const payload: VoiceMoodPayload = {
      moodId: finalMood,
      durationMs: Math.max(1000, durationMs),
      waveform,
      transcript: transcript.trim() || undefined,
      autoDetected,
      audioUrl,
    };
    // Ownership of blob URL passes to the chat message bubble
    activeUrlRef.current = undefined;
    onSendVoiceMood(payload);
  };

  const activeMoodMeta = getVoiceMoodEffect(selectedMood);

  return (
    <div
      data-testid="voice-mood-recorder"
      className={`glass-panel rounded-2xl p-3 space-y-2.5 border ${activeMoodMeta.borderClass} bg-gradient-to-br ${activeMoodMeta.gradientClass}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className={`text-lg ${activeMoodMeta.animClass}`}>
            {activeMoodMeta.emoji}
          </span>
          <div>
            <p className="text-xs font-semibold text-slate-100">
              Live Mood Voice Message · {activeMoodMeta.label}
            </p>
            <p className="text-[11px] text-slate-300 font-mono tabular-nums">
              {phase === 'recording'
                ? `Recording ${formatVoiceDuration(durationMs)} · Unaltered Voice`
                : phase === 'review'
                  ? `Recorded ${formatVoiceDuration(durationMs)} · Choose mood or Auto-Detect`
                  : 'Pick a mood and tap Record'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {phase === 'ready' && (
            <button
              type="button"
              data-testid="voice-mood-start-btn"
              onClick={() => void startRecording()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5" aria-hidden="true" />
              Record
            </button>
          )}
          {phase === 'recording' && (
            <button
              type="button"
              data-testid="voice-mood-stop-btn"
              onClick={stopRecording}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-lg cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" aria-hidden="true" />
              Stop
            </button>
          )}
          {phase === 'review' && (
            <button
              type="button"
              data-testid="voice-mood-autodetect-btn"
              onClick={() => void handleAutoDetectMood()}
              disabled={detectingMood}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-cyan-100 bg-slate-950/75 hover:bg-slate-900 border border-cyan-400/40 rounded-lg disabled:opacity-60 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
              {detectingMood ? 'Detecting...' : 'Auto-Detect Mood'}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              stopTracksAndTimers();
              onClose();
            }}
            aria-label="Discard voice mood"
            className="p-1.5 text-slate-300 hover:text-rose-300 bg-slate-950/60 rounded-lg cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 9 Selectable Animated Mood Chips */}
      <div
        className="flex flex-wrap gap-1.5"
        role="radiogroup"
        aria-label="Select voice mood effect"
      >
        {VOICE_MOOD_EFFECTS.map((m) => {
          const isSelected = selectedMood === m.id;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              data-testid={`voice-mood-chip-${m.id}`}
              onClick={() => {
                setSelectedMood(m.id);
                setAutoDetected(false);
              }}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                isSelected
                  ? `${m.badgeClass} ring-1 ring-white/40`
                  : 'bg-slate-950/65 border-slate-800 text-slate-300 hover:border-slate-600'
              }`}
            >
              <span aria-hidden="true">{m.emoji}</span>
              <span>{m.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {micError && (
        <p className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-400/30 rounded-lg px-2.5 py-1.5">
          {micError}
        </p>
      )}

      {phase === 'review' && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            type="text"
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="Optional voice transcript / note for Auto-Detect Mood..."
            aria-label="Voice mood transcript"
            className="flex-1 min-w-0 px-3 py-1.5 text-xs text-slate-100 bg-slate-950/80 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-400"
          />
          <button
            type="button"
            data-testid="voice-mood-send-btn"
            onClick={handleSend}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-gradient-to-r from-sky-400 to-cyan-400 hover:from-sky-300 hover:to-cyan-300 rounded-lg cursor-pointer shrink-0"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Send Voice Mood</span>
          </button>
        </div>
      )}
    </div>
  );
}
