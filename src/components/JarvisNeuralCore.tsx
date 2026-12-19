import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Brain, Check, Mic, MicOff, Sparkles, Volume2 } from 'lucide-react';
import type { JarvisFeelPhase, OrbState } from '../types/jarvis';
import type { OrbSizeId, OrbStyleId } from '../utils/homeStudio';

export type NeuralCoreState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'executing'
  | 'completed'
  | 'error';

interface JarvisNeuralCoreProps {
  coreState?: NeuralCoreState;
  orbState: OrbState;
  phaseLabel: JarvisFeelPhase;
  isListening?: boolean;
  isSpeaking?: boolean;
  orbStyle?: OrbStyleId;
  orbSize?: OrbSizeId;
  animationsEnabled?: boolean;
  onTap: () => void;
  onDoubleTap: () => void;
  onLongPress: () => void;
}

const STATE_VISUALS: Record<
  NeuralCoreState,
  {
    label: string;
    primary: string;
    secondary: string;
    glow: string;
    ringStroke: string;
    coreGradient: string;
    textColor: string;
    waveGradient: string;
  }
> = {
  idle: {
    label: 'Idle',
    primary: '#22d3ee',
    secondary: '#8b5cf6',
    glow: '0 0 54px rgba(34, 211, 238, 0.36), inset 0 0 28px rgba(56, 189, 248, 0.32)',
    ringStroke: '#38bdf8',
    coreGradient: 'radial-gradient(circle at 38% 32%, rgba(125,211,252,0.52), rgba(14,116,244,0.42) 48%, rgba(4,12,34,0.96) 100%)',
    textColor: 'text-cyan-200',
    waveGradient: 'linear-gradient(180deg, #22d3ee 0%, #3b82f6 52%, #a855f7 100%)',
  },
  listening: {
    label: 'Listening...',
    primary: '#2dd4bf',
    secondary: '#22d3ee',
    glow: '0 0 68px rgba(45, 212, 191, 0.56), inset 0 0 32px rgba(16, 185, 129, 0.38)',
    ringStroke: '#2dd4bf',
    coreGradient: 'radial-gradient(circle at 38% 32%, rgba(153,246,228,0.58), rgba(16,185,129,0.4) 48%, rgba(4,20,32,0.96) 100%)',
    textColor: 'text-emerald-200',
    waveGradient: 'linear-gradient(180deg, #34d399 0%, #22d3ee 55%, #38bdf8 100%)',
  },
  thinking: {
    label: 'Thinking...',
    primary: '#a78bfa',
    secondary: '#38bdf8',
    glow: '0 0 66px rgba(139, 92, 246, 0.56), inset 0 0 32px rgba(96, 165, 250, 0.36)',
    ringStroke: '#a78bfa',
    coreGradient: 'radial-gradient(circle at 38% 32%, rgba(196,181,253,0.58), rgba(109,40,217,0.44) 50%, rgba(12,8,34,0.96) 100%)',
    textColor: 'text-violet-200',
    waveGradient: 'linear-gradient(180deg, #c084fc 0%, #6366f1 55%, #38bdf8 100%)',
  },
  speaking: {
    label: 'Responding...',
    primary: '#22d3ee',
    secondary: '#a855f7',
    glow: '0 0 68px rgba(34, 211, 238, 0.58), inset 0 0 34px rgba(125, 211, 252, 0.42)',
    ringStroke: '#22d3ee',
    coreGradient: 'radial-gradient(circle at 38% 32%, rgba(165,243,252,0.62), rgba(59,130,246,0.42) 50%, rgba(6,14,36,0.96) 100%)',
    textColor: 'text-cyan-100',
    waveGradient: 'linear-gradient(180deg, #67e8f9 0%, #38bdf8 50%, #a855f7 100%)',
  },
  executing: {
    label: 'Executing...',
    primary: '#fb923c',
    secondary: '#38bdf8',
    glow: '0 0 64px rgba(251, 146, 60, 0.48), inset 0 0 28px rgba(56, 189, 248, 0.32)',
    ringStroke: '#fb923c',
    coreGradient: 'radial-gradient(circle at 38% 32%, rgba(254,215,170,0.55), rgba(234,88,12,0.4) 48%, rgba(20,12,24,0.96) 100%)',
    textColor: 'text-amber-200',
    waveGradient: 'linear-gradient(180deg, #fdba74 0%, #fb923c 48%, #38bdf8 100%)',
  },
  completed: {
    label: 'Done',
    primary: '#34d399',
    secondary: '#8b5cf6',
    glow: '0 0 68px rgba(52, 211, 153, 0.58), inset 0 0 32px rgba(139, 92, 246, 0.35)',
    ringStroke: '#34d399',
    coreGradient: 'radial-gradient(circle at 38% 32%, rgba(167,243,208,0.62), rgba(16,185,129,0.42) 48%, rgba(10,16,38,0.96) 100%)',
    textColor: 'text-emerald-200',
    waveGradient: 'linear-gradient(180deg, #6ee7b7 0%, #22d3ee 55%, #a855f7 100%)',
  },
  error: {
    label: 'Warning',
    primary: '#fb7185',
    secondary: '#ef4444',
    glow: '0 0 60px rgba(244, 63, 94, 0.48), inset 0 0 28px rgba(220, 38, 38, 0.32)',
    ringStroke: '#fb7185',
    coreGradient: 'radial-gradient(circle at 38% 32%, rgba(254,205,211,0.52), rgba(225,29,72,0.42) 50%, rgba(24,8,16,0.96) 100%)',
    textColor: 'text-rose-200',
    waveGradient: 'linear-gradient(180deg, #fda4af 0%, #f43f5e 60%, #9f1239 100%)',
  },
};

const SIDE_BARS = [0.28, 0.45, 0.72, 0.94, 0.62, 0.85, 0.54, 0.38, 0.68, 0.46, 0.28];

function mapOrbStateToNeural(
  orbState: OrbState,
  isListening?: boolean,
  isSpeaking?: boolean,
): NeuralCoreState {
  if (isListening) return 'listening';
  if (isSpeaking) return 'speaking';
  switch (orbState) {
    case 'listening':
      return 'listening';
    case 'thinking':
    case 'reasoning':
      return 'thinking';
    case 'responding':
      return 'speaking';
    case 'processing':
      return 'executing';
    case 'error':
      return 'error';
    default:
      return 'idle';
  }
}

export function JarvisNeuralCore({
  coreState,
  orbState,
  phaseLabel,
  isListening = false,
  isSpeaking = false,
  orbStyle = 'arc',
  orbSize = 'standard',
  animationsEnabled = true,
  onTap,
  onDoubleTap,
  onLongPress,
}: JarvisNeuralCoreProps) {
  const effectiveState: NeuralCoreState =
    coreState ?? mapOrbStateToNeural(orbState, isListening, isSpeaking);
  const visual = STATE_VISUALS[effectiveState];

  // Live Web Audio API microphone level bars (only active while listening if permitted)
  const [liveBars, setLiveBars] = useState<number[] | null>(null);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (effectiveState !== 'listening' || !animationsEnabled) {
      setLiveBars(null);
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        streamRef.current = stream;
        const ctx = new AudioCtx();
        ctxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (cancelled) return;
          analyser.getByteFrequencyData(buf);
          const mapped = SIDE_BARS.map((_, i) => {
            const val = (buf[i % buf.length] ?? 0) / 255;
            return Math.max(0.22, Math.min(1, val * 1.15));
          });
          setLiveBars(mapped);
          rafRef.current = window.requestAnimationFrame(tick);
        };
        rafRef.current = window.requestAnimationFrame(tick);
      })
      .catch(() => {
        // Fallback gracefully to CSS animated waves when mic stream isn't granted
        setLiveBars(null);
      });

    return () => {
      cancelled = true;
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (ctxRef.current) {
        void ctxRef.current.close().catch(() => undefined);
        ctxRef.current = null;
      }
    };
  }, [effectiveState, animationsEnabled]);

  // Conflict-free gesture handlers (Tap, Double Tap, Long Press)
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const singleTapTimerRef = useRef<number | null>(null);
  const lastTapMsRef = useRef(0);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
      if (singleTapTimerRef.current !== null) window.clearTimeout(singleTapTimerRef.current);
    };
  }, []);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handlePointerDown = () => {
    longPressTriggeredRef.current = false;
    clearLongPress();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      onLongPress();
    }, 550);
  };

  const handleClick = () => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    const now = Date.now();
    if (now - lastTapMsRef.current < 280) {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapMsRef.current = 0;
      onDoubleTap();
      return;
    }
    lastTapMsRef.current = now;
    if (singleTapTimerRef.current !== null) {
      window.clearTimeout(singleTapTimerRef.current);
    }
    singleTapTimerRef.current = window.setTimeout(() => {
      singleTapTimerRef.current = null;
      onTap();
    }, 260);
  };

  const sizeMap =
    orbSize === 'compact'
      ? { wrap: 'w-36 h-36', core: 'w-20 h-20', icon: 'w-6 h-6', waveH: 38 }
      : orbSize === 'large'
        ? { wrap: 'w-52 h-52 sm:w-56 sm:h-56', core: 'w-32 h-32 sm:w-36 sm:h-36', icon: 'w-9 h-9', waveH: 58 }
        : { wrap: 'w-44 h-44 sm:w-48 sm:h-48', core: 'w-28 h-28 sm:w-30 sm:h-30', icon: 'w-8 h-8', waveH: 50 };

  const isBusy =
    effectiveState === 'listening' ||
    effectiveState === 'thinking' ||
    effectiveState === 'speaking' ||
    effectiveState === 'executing';

  const waveActive = animationsEnabled && (effectiveState === 'listening' || effectiveState === 'speaking' || effectiveState === 'thinking');

  const bars = useMemo(() => liveBars ?? SIDE_BARS, [liveBars]);

  const renderCoreIcon = () => {
    if (effectiveState === 'listening') {
      return <MicOff className={`${sizeMap.icon} ${visual.textColor}`} aria-hidden="true" />;
    }
    if (effectiveState === 'thinking') {
      return <Brain className={`${sizeMap.icon} ${visual.textColor}`} aria-hidden="true" />;
    }
    if (effectiveState === 'speaking') {
      return <Volume2 className={`${sizeMap.icon} ${visual.textColor}`} aria-hidden="true" />;
    }
    if (effectiveState === 'executing') {
      return <Sparkles className={`${sizeMap.icon} ${visual.textColor}`} aria-hidden="true" />;
    }
    if (effectiveState === 'completed') {
      return <Check className={`${sizeMap.icon} ${visual.textColor}`} strokeWidth={2.75} aria-hidden="true" />;
    }
    if (effectiveState === 'error') {
      return <AlertTriangle className={`${sizeMap.icon} ${visual.textColor}`} aria-hidden="true" />;
    }
    return <Mic className={`${sizeMap.icon} ${visual.textColor}`} aria-hidden="true" />;
  };

  const renderSideWaveform = (side: 'left' | 'right') => {
    const ordered = side === 'left' ? bars : [...bars].reverse();
    return (
      <div
        aria-hidden="true"
        className="hidden sm:flex items-center gap-[5px] flex-1 max-w-[170px]"
        style={{
          justifyContent: side === 'left' ? 'flex-end' : 'flex-start',
          height: `${sizeMap.waveH}px`,
        }}
      >
        {ordered.map((amp, i) => {
          const isReactive = liveBars !== null;
          const baseHeight = Math.max(8, Math.round(amp * sizeMap.waveH));
          return (
            <span
              key={`${side}-${i}`}
              className={`w-[3.5px] rounded-full transition-all duration-150 ${
                waveActive && !isReactive ? 'animate-wave-bar' : ''
              }`}
              style={{
                height: `${baseHeight}px`,
                background: visual.waveGradient,
                opacity: isBusy ? 0.92 : 0.42,
                boxShadow: isBusy ? `0 0 10px ${visual.primary}80` : 'none',
                animationDelay: `${(i % 6) * 0.14}s`,
                animationDuration: effectiveState === 'speaking' ? '0.78s' : '1.2s',
              }}
            />
          );
        })}
      </div>
    );
  };

  return (
    <div
      data-testid="jarvis-neural-core"
      data-orb-state={effectiveState}
      data-phase={phaseLabel}
      className="w-full flex flex-col items-center gap-3 select-none"
    >
      {/* Core + Left/Right Symmetric Waveforms */}
      <div className="w-full flex items-center justify-center gap-4 sm:gap-7">
        {renderSideWaveform('left')}

        <div className={`relative ${sizeMap.wrap} flex items-center justify-center shrink-0`}>
          {/* Soft ambient halo behind sphere */}
          <div
            aria-hidden="true"
            className="absolute inset-2 rounded-full blur-2xl opacity-45 pointer-events-none"
            style={{
              background: `radial-gradient(circle, ${visual.primary}55 0%, ${visual.secondary}28 55%, transparent 78%)`,
            }}
          />

          {/* Ripple ring during active states */}
          {animationsEnabled && isBusy && (
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full border-2 animate-orb-ripple pointer-events-none"
              style={{ borderColor: `${visual.primary}88` }}
            />
          )}

          {/* Concentric Segmented SVG HUD Rings */}
          {orbStyle !== 'minimal' && (
            <svg
              aria-hidden="true"
              viewBox="0 0 200 200"
              className={`absolute inset-0 w-full h-full pointer-events-none ${
                animationsEnabled ? (isBusy ? 'animate-orb-spin-fast' : 'animate-orb-spin') : ''
              }`}
            >
              <defs>
                <linearGradient id={`coreRingGrad-${effectiveState}`} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor={visual.primary} stopOpacity="0.95" />
                  <stop offset="55%" stopColor="#3b82f6" stopOpacity="0.55" />
                  <stop offset="100%" stopColor={visual.secondary} stopOpacity="0.9" />
                </linearGradient>
              </defs>
              {/* Outer segmented arc ring */}
              <circle
                cx="100"
                cy="100"
                r="92"
                fill="none"
                stroke={`url(#coreRingGrad-${effectiveState})`}
                strokeWidth="3.5"
                strokeDasharray="68 20 26 14 52 18"
                strokeLinecap="round"
                opacity="0.9"
              />
              {/* Thin precision outer tick track */}
              <circle
                cx="100"
                cy="100"
                r="82"
                fill="none"
                stroke={visual.primary}
                strokeWidth="1.2"
                strokeDasharray="3 7"
                opacity="0.55"
              />
            </svg>
          )}

          {/* Counter-rotating inner orbital ring */}
          {orbStyle === 'arc' && (
            <svg
              aria-hidden="true"
              viewBox="0 0 200 200"
              className={`absolute inset-2.5 w-[calc(100%-1.25rem)] h-[calc(100%-1.25rem)] pointer-events-none ${
                animationsEnabled ? 'animate-orb-spin-reverse' : ''
              }`}
            >
              <circle
                cx="100"
                cy="100"
                r="76"
                fill="none"
                stroke={visual.secondary}
                strokeWidth="2"
                strokeDasharray="44 36 18 28"
                strokeLinecap="round"
                opacity="0.72"
              />
            </svg>
          )}

          {/* Central Glowing Interactive Sphere */}
          <button
            type="button"
            data-testid="smart-orb-trigger"
            onPointerDown={handlePointerDown}
            onPointerUp={clearLongPress}
            onPointerCancel={clearLongPress}
            onPointerLeave={clearLongPress}
            onContextMenu={(e) => {
              e.preventDefault();
              onLongPress();
            }}
            onClick={handleClick}
            aria-label={`JARVIS Neural Core (${visual.label}). Tap to listen, double tap to stop speaking, long press for Voice Studio.`}
            className={`relative ${sizeMap.core} rounded-full border-2 flex flex-col items-center justify-center gap-1 transition-transform duration-200 hover:scale-[1.04] active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 cursor-pointer ${
              animationsEnabled ? 'animate-orb-breathe' : ''
            }`}
            style={{
              background: visual.coreGradient,
              borderColor: `${visual.primary}cc`,
              boxShadow: visual.glow,
            }}
          >
            {renderCoreIcon()}
            <span className={`text-[11px] font-semibold tracking-wide ${visual.textColor}`}>
              {visual.label}
            </span>
          </button>

          {/* Subtle glowing holographic pedestal ring beneath core */}
          <div
            aria-hidden="true"
            className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-28 sm:w-36 h-3 rounded-[100%] blur-[1px] pointer-events-none opacity-75"
            style={{
              background: `radial-gradient(ellipse at center, ${visual.primary}aa 0%, ${visual.secondary}44 48%, transparent 76%)`,
            }}
          />
        </div>

        {renderSideWaveform('right')}
      </div>

      {/* Compact mobile waveform row */}
      <div
        aria-hidden="true"
        className="flex sm:hidden items-center justify-center gap-1 h-7 mt-1"
      >
        {bars.map((amp, i) => {
          const isReactive = liveBars !== null;
          const h = Math.max(6, Math.round(amp * 24));
          return (
            <span
              key={`m-${i}`}
              className={`w-[3px] rounded-full ${waveActive && !isReactive ? 'animate-wave-bar' : ''}`}
              style={{
                height: `${h}px`,
                background: visual.waveGradient,
                opacity: isBusy ? 0.9 : 0.45,
                animationDelay: `${(i % 5) * 0.12}s`,
              }}
            />
          );
        })}
      </div>

      <p className="text-[11px] sm:text-xs text-slate-300/90 text-center">
        Tap to listen · Double tap to stop speaking · Hold for Voice Studio
      </p>
    </div>
  );
}
