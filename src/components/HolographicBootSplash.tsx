import { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  BOOT_CROSSFADE_MS,
  BOOT_INTRO_VIDEO_URL,
  INTRO_POSTER_URL,
  prefersReducedMotion,
} from '../utils/holographicTimeline';
import { ArcReactorCoreVisual } from './ArcReactorCoreVisual';

interface HolographicBootSplashProps {
  visible: boolean;
  muted: boolean;
  animationsEnabled?: boolean;
  onToggleMute: () => void;
  onComplete: () => void;
}

/**
 * Video 1 — Full-screen 9:16 Iron Man Arc Reactor boot intro ("1000236563.mp4").
 * Plays muted by default with poster frame (never blank), progress line, sound toggle,
 * and top-right SKIP INTRO button. Transitions via a 600ms cyan energy flash crossfade
 * straight into the live pre-rendered JARVIS Home Dashboard.
 */
export function HolographicBootSplash({
  visible,
  muted,
  animationsEnabled = true,
  onToggleMute,
  onComplete,
}: HolographicBootSplashProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const finishedRef = useRef(false);
  const crossfadeTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const [isCrossfading, setIsCrossfading] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const reducedMotion = prefersReducedMotion() || !animationsEnabled;

  const triggerExit = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setProgressPct(100);
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    try {
      videoRef.current?.pause();
    } catch {
      // Ignore pause errors
    }
    setIsCrossfading(true);
    crossfadeTimerRef.current = window.setTimeout(() => {
      crossfadeTimerRef.current = null;
      setIsCrossfading(false);
      onComplete();
    }, BOOT_CROSSFADE_MS);
  }, [onComplete]);

  useEffect(() => {
    if (!visible) {
      finishedRef.current = false;
      setIsCrossfading(false);
      setVideoFailed(false);
      setProgressPct(0);
      if (crossfadeTimerRef.current !== null) {
        window.clearTimeout(crossfadeTimerRef.current);
        crossfadeTimerRef.current = null;
      }
      if (safetyTimerRef.current !== null) {
        window.clearTimeout(safetyTimerRef.current);
        safetyTimerRef.current = null;
      }
      return;
    }

    finishedRef.current = false;
    setIsCrossfading(false);
    setProgressPct(0);

    if (reducedMotion || videoFailed) {
      const quickTimer = window.setTimeout(triggerExit, 550);
      return () => window.clearTimeout(quickTimer);
    }

    const el = videoRef.current;
    if (el) {
      el.currentTime = 0;
      el.muted = muted;
      void el.play().catch(() => {
        el.muted = true;
        void el.play().catch(() => {
          setVideoFailed(true);
        });
      });
    }

    safetyTimerRef.current = window.setTimeout(() => {
      triggerExit();
    }, 11_500);

    return () => {
      if (crossfadeTimerRef.current !== null) {
        window.clearTimeout(crossfadeTimerRef.current);
        crossfadeTimerRef.current = null;
      }
      if (safetyTimerRef.current !== null) {
        window.clearTimeout(safetyTimerRef.current);
        safetyTimerRef.current = null;
      }
    };
  }, [visible, reducedMotion, videoFailed, triggerExit]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = muted;
    if (!muted && el.paused && visible && !finishedRef.current) {
      void el.play().catch(() => undefined);
    }
  }, [muted, visible]);

  if (!visible) return null;

  return (
    <div
      data-testid="holographic-boot-splash"
      role="dialog"
      aria-modal="true"
      aria-label="JARVIS Holographic Boot Sequence"
      className={`fixed inset-0 z-[100] bg-[#02070d] flex items-center justify-center overflow-hidden ${
        isCrossfading ? 'jarvis-boot-fade-out' : 'opacity-100'
      }`}
    >
      {/* Video 1 Full-Screen Layer with Instant Poster Frame (Zero Blank Screen) */}
      {!reducedMotion && !videoFailed ? (
        <video
          ref={videoRef}
          src={BOOT_INTRO_VIDEO_URL}
          poster={INTRO_POSTER_URL}
          preload="auto"
          playsInline
          autoPlay
          muted={muted}
          onTimeUpdate={(e) => {
            const vid = e.currentTarget;
            if (vid.duration && Number.isFinite(vid.duration)) {
              setProgressPct(Math.min(100, (vid.currentTime / vid.duration) * 100));
            }
          }}
          onEnded={triggerExit}
          onError={() => setVideoFailed(true)}
          className="absolute inset-0 w-full h-full object-cover bg-[#02070d]"
        />
      ) : (
        <div
          data-testid="boot-splash-fallback"
          className="relative flex flex-col items-center justify-center gap-5 px-6 text-center"
        >
          <div className="w-48 h-48">
            <ArcReactorCoreVisual size="full" state="charging" showPcbBackground animationsEnabled={animationsEnabled} />
          </div>
          <p className="font-mono text-xs uppercase tracking-[0.28em] text-[#00f0ff]">
            Initializing JARVIS HUD…
          </p>
        </div>
      )}

      {/* Subtle Vignette for Crisp Overlay Contrast */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#01080e]/70 via-transparent to-[#01080e]/72"
      />

      {/* Top Controls: Brand Wordmark + Sound Toggle + Sleek SKIP INTRO */}
      <div className="fixed top-[max(1rem,env(safe-area-inset-top))] right-4 left-4 z-20 flex items-center justify-between gap-2">
        <div className="font-display text-lg sm:text-xl font-black tracking-[0.08em] text-[#42e6ff] drop-shadow-[0_0_16px_rgba(66,230,255,0.85)] select-none">
          <span className="mr-1 text-[#00f0ff]">›</span>JARVIS
          <span className="ml-1 text-white">✦</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="boot-mute-toggle"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute intro audio' : 'Mute intro audio'}
            className="inline-flex items-center justify-center w-9 h-9 text-cyan-100 bg-[#03131e]/75 hover:bg-[#081f38]/90 border border-[#00f0ff]/60 backdrop-blur-md jarvis-chamfer-sm cursor-pointer transition-all shadow-[0_0_16px_rgba(0,240,255,0.2)]"
          >
            {muted ? (
              <VolumeX className="w-4 h-4 text-slate-300" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4 text-[#00f0ff]" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            data-testid="boot-skip-intro-btn"
            onClick={triggerExit}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[11px] font-mono font-bold uppercase tracking-[0.16em] text-[#e0fbff] bg-[#03131e]/82 hover:bg-[#00f0ff]/20 border border-[#00f0ff]/75 backdrop-blur-md jarvis-chamfer-sm cursor-pointer transition-all shadow-[0_0_20px_rgba(0,240,255,0.34)]"
          >
            <span>Skip Intro</span>
            <span className="text-[#00f0ff] text-sm leading-none" aria-hidden="true">›</span>
          </button>
        </div>
      </div>

      {/* Bottom Boot Caption + Smooth Progress Bar */}
      <div className="pointer-events-none fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-5 z-20 flex items-center gap-2.5 text-[10px] sm:text-[11px] font-mono uppercase tracking-[0.22em] text-[#c7f7ff]">
        <span className="w-2 h-2 rounded-full bg-[#00f0ff] shadow-[0_0_10px_#00f0ff] animate-pulse" aria-hidden="true" />
        <span>System Boot Sequence</span>
      </div>
      <div className="pointer-events-none fixed bottom-0 left-0 right-0 h-[3px] bg-white/10 z-20">
        <div
          className="h-full bg-gradient-to-r from-[#00f0ff] via-[#38bdf8] to-[#ffd700] shadow-[0_0_12px_#00f0ff] transition-[width] duration-150 ease-linear"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* 600ms Cyan Energy Flash Crossfade Overlay */}
      {isCrossfading && (
        <div
          aria-hidden="true"
          data-testid="boot-cyan-flash"
          className="pointer-events-none absolute inset-0 z-30 jarvis-cyan-flash"
        />
      )}
    </div>
  );
}
