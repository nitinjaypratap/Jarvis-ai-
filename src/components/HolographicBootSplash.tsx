import { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  BOOT_CROSSFADE_MS,
  BOOT_INTRO_VIDEO_URL,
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
 * Video 1 — Full-screen 9:16 Iron Man holographic boot splash ("1000236563.mp4").
 * Plays muted by default with an unmute button and sleek top-right SKIP INTRO button.
 * Ends with a smooth 600ms cyan flash crossfade directly into the live Front Page.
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
  const reducedMotion = prefersReducedMotion() || !animationsEnabled;

  const triggerExit = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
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

    if (reducedMotion || videoFailed) {
      const quickTimer = window.setTimeout(triggerExit, 550);
      return () => window.clearTimeout(quickTimer);
    }

    const el = videoRef.current;
    if (el) {
      el.currentTime = 0;
      el.muted = muted;
      void el.play().catch(() => {
        // Autoplay restricted — fall back to muted play attempt, else graceful exit
        el.muted = true;
        void el.play().catch(() => {
          setVideoFailed(true);
        });
      });
    }

    // Hard safety cap so splash can never hang if video stalls on slow mobile networks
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

  // Keep muted state synced when user taps sound toggle mid-playback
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
      className={`fixed inset-0 z-[100] bg-[#020612] flex items-center justify-center overflow-hidden ${
        isCrossfading ? 'jarvis-boot-fade-out' : 'opacity-100'
      }`}
    >
      {/* Video 1 Full-Screen Layer */}
      {!reducedMotion && !videoFailed ? (
        <video
          ref={videoRef}
          src={BOOT_INTRO_VIDEO_URL}
          preload="auto"
          playsInline
          autoPlay
          muted={muted}
          onEnded={triggerExit}
          onError={() => setVideoFailed(true)}
          className="absolute inset-0 w-full h-full object-cover bg-[#020612]"
        />
      ) : (
        /* Lightweight CSS/SVG Fallback if video fails or Reduced Motion / FX OFF */
        <div
          data-testid="boot-splash-fallback"
          className="relative flex flex-col items-center justify-center gap-4 px-6 text-center"
        >
          <ArcReactorCoreVisual size="full" state="charging" showPcbBackground animationsEnabled={animationsEnabled} />
          <p className="font-mono text-xs uppercase tracking-[0.28em] text-[#00f0ff]">
            Initializing JARVIS HUD…
          </p>
        </div>
      )}

      {/* Subtle Vignette for Crisp Overlay Button Readability */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#020612]/55 via-transparent to-[#020612]/65"
      />

      {/* Top Controls: Unmute/Sound Toggle + Sleek SKIP INTRO Cyber Tag */}
      <div className="fixed top-[max(1rem,env(safe-area-inset-top))] right-4 left-4 z-20 flex items-center justify-between gap-3">
        <button
          type="button"
          data-testid="boot-mute-toggle"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute intro audio' : 'Mute intro audio'}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-[11px] font-mono uppercase tracking-[0.16em] text-cyan-100 bg-[#050f24]/75 hover:bg-[#081a38]/90 border border-[#00f0ff]/45 backdrop-blur-md jarvis-chamfer-sm cursor-pointer transition-all shadow-[0_0_16px_rgba(0,240,255,0.2)]"
        >
          {muted ? (
            <VolumeX className="w-4 h-4 text-slate-300" aria-hidden="true" />
          ) : (
            <Volume2 className="w-4 h-4 text-[#00f0ff]" aria-hidden="true" />
          )}
          <span>{muted ? 'Sound Off' : 'Sound On'}</span>
        </button>

        <button
          type="button"
          data-testid="boot-skip-intro-btn"
          onClick={triggerExit}
          className="inline-flex items-center gap-2 px-4 py-2 text-[11px] font-mono font-semibold uppercase tracking-[0.2em] text-[#e0fbff] bg-[#04142b]/80 hover:bg-[#00f0ff]/20 border border-[#00f0ff]/75 backdrop-blur-md jarvis-chamfer-sm cursor-pointer transition-all shadow-[0_0_20px_rgba(0,240,255,0.34)]"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#ffd700] shadow-[0_0_8px_#ffd700]" aria-hidden="true" />
          <span>Skip Intro</span>
        </button>
      </div>

      {/* 600ms Cyan Flash Crossfade Overlay */}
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
