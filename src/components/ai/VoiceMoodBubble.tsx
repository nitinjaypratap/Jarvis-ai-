import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Sparkles } from 'lucide-react';
import type { VoiceMoodPayload } from '../../types/ai';
import { formatVoiceDuration, getVoiceMoodEffect } from '../../utils/voiceMoodMessages';

interface VoiceMoodBubbleProps {
  voiceMood: VoiceMoodPayload;
  onAskAi?: () => void;
}

export function VoiceMoodBubble({ voiceMood, onAskAi }: VoiceMoodBubbleProps) {
  const mood = getVoiceMoodEffect(voiceMood.moodId);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentMs, setCurrentMs] = useState(0);

  useEffect(() => {
    setPlaying(false);
    setProgress(0);
    setCurrentMs(0);
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, [voiceMood.audioUrl]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !voiceMood.audioUrl) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      void audio.play().then(
        () => setPlaying(true),
        () => setPlaying(false),
      );
    }
  };

  const handleSeekBar = (barIndex: number, totalBars: number) => {
    const audio = audioRef.current;
    const ratio = (barIndex + 0.5) / Math.max(1, totalBars);
    setProgress(ratio);
    setCurrentMs(Math.round(voiceMood.durationMs * ratio));
    if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
      audio.currentTime = audio.duration * ratio;
    }
  };

  const bars = voiceMood.waveform.length > 0 ? voiceMood.waveform : [0.35, 0.55, 0.8, 0.6, 0.9, 0.45, 0.7, 0.4];

  return (
    <div
      data-testid={`voice-mood-bubble-${mood.id}`}
      className={`rounded-xl border ${mood.borderClass} bg-gradient-to-br ${mood.gradientClass} p-3 space-y-2.5 w-full min-w-0 max-w-full sm:min-w-[260px]`}
    >
      {voiceMood.audioUrl && (
        <audio
          ref={audioRef}
          src={voiceMood.audioUrl}
          preload="metadata"
          onTimeUpdate={() => {
            const audio = audioRef.current;
            if (!audio) return;
            const durSec =
              Number.isFinite(audio.duration) && audio.duration > 0
                ? audio.duration
                : Math.max(1, voiceMood.durationMs / 1000);
            setProgress(Math.max(0, Math.min(1, audio.currentTime / durSec)));
            setCurrentMs(Math.round(audio.currentTime * 1000));
          }}
          onEnded={() => {
            setPlaying(false);
            setProgress(0);
            setCurrentMs(0);
          }}
          onPause={() => setPlaying(false)}
          className="hidden"
        />
      )}

      {/* Animated Mood Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`text-xl leading-none inline-block ${mood.animClass}`}
          >
            {mood.emoji}
          </span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${mood.badgeClass}`}
          >
            {mood.label}
          </span>
          {voiceMood.autoDetected && (
            <span className="text-[10px] font-mono text-cyan-200/80">Auto</span>
          )}
        </div>
        <span aria-hidden="true" className={`text-sm ${mood.animClass}`}>
          {mood.secondaryEmoji}
        </span>
      </div>

      {/* Play Control & Interactive Waveform Scrubber */}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={togglePlay}
          disabled={!voiceMood.audioUrl}
          aria-label={playing ? 'Pause voice message' : 'Play voice message'}
          className="w-8 h-8 rounded-full bg-slate-950/80 border border-white/20 text-white flex items-center justify-center shrink-0 disabled:opacity-45 cursor-pointer hover:bg-slate-900"
        >
          {playing ? (
            <Pause className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Play className="w-3.5 h-3.5 ml-0.5" aria-hidden="true" />
          )}
        </button>

        <div
          className="flex-1 flex items-center gap-[3px] h-8 cursor-pointer"
          role="slider"
          aria-label="Voice message progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
        >
          {bars.map((amp, idx) => {
            const threshold = (idx + 0.5) / bars.length;
            const passed = threshold <= progress;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => handleSeekBar(idx, bars.length)}
                aria-label={`Seek to ${Math.round(threshold * 100)}%`}
                className="flex-1 h-full flex items-center justify-center cursor-pointer bg-transparent p-0"
              >
                <span
                  style={{ height: `${Math.max(22, Math.round(amp * 100))}%` }}
                  className={`w-full rounded-full transition-colors ${
                    passed ? mood.waveActiveClass : 'bg-white/25 hover:bg-white/45'
                  }`}
                />
              </button>
            );
          })}
        </div>

        <span className="text-[11px] font-mono text-slate-200 tabular-nums shrink-0">
          {playing ? formatVoiceDuration(currentMs) : formatVoiceDuration(voiceMood.durationMs)}
        </span>
      </div>

      {!voiceMood.audioUrl && (
        <p className="text-[10px] text-slate-300/80">
          Transcript mood note · Audio unavailable
        </p>
      )}

      {voiceMood.transcript && (
        <p className="text-xs text-slate-100/90 bg-slate-950/45 border border-white/10 rounded-lg px-2.5 py-1.5 leading-relaxed">
          “{voiceMood.transcript}”
        </p>
      )}

      {onAskAi && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onAskAi}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-slate-950/70 hover:bg-slate-900 border border-cyan-400/35 text-cyan-200 cursor-pointer"
          >
            <Sparkles className="w-3 h-3" aria-hidden="true" />
            <span>Ask AI</span>
          </button>
        </div>
      )}
    </div>
  );
}
