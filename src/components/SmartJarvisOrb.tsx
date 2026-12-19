import { useEffect, useRef } from 'react';
import { Mic, MicOff } from 'lucide-react';
import type { JarvisFeelPhase, OrbState } from '../types/jarvis';
import type { OrbSizeId, OrbStyleId } from '../utils/homeStudio';

interface SmartJarvisOrbProps {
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

const ORB_VISUALS: Record<
  OrbState,
  {
    colorName: string;
    ringBorder: string;
    innerBorder: string;
    glow: string;
    core: string;
    labelColor: string;
  }
> = {
  idle: {
    colorName: 'Idle',
    ringBorder: 'border-sky-400/55',
    innerBorder: 'border-blue-300/60',
    glow: 'shadow-[0_0_48px_rgba(56,189,248,0.28)]',
    core: 'from-sky-400/35 via-blue-500/25 to-slate-950/90',
    labelColor: 'text-sky-300',
  },
  listening: {
    colorName: 'Listening',
    ringBorder: 'border-emerald-400/80',
    innerBorder: 'border-emerald-300/80',
    glow: 'shadow-[0_0_56px_rgba(16,185,129,0.45)]',
    core: 'from-emerald-400/40 via-emerald-600/25 to-slate-950/90',
    labelColor: 'text-emerald-300',
  },
  thinking: {
    colorName: 'Thinking',
    ringBorder: 'border-violet-400/80',
    innerBorder: 'border-purple-300/75',
    glow: 'shadow-[0_0_54px_rgba(167,139,250,0.42)]',
    core: 'from-violet-400/40 via-purple-600/25 to-slate-950/90',
    labelColor: 'text-violet-300',
  },
  reasoning: {
    colorName: 'Thinking',
    ringBorder: 'border-violet-400/80',
    innerBorder: 'border-purple-300/75',
    glow: 'shadow-[0_0_54px_rgba(167,139,250,0.42)]',
    core: 'from-violet-400/40 via-purple-600/25 to-slate-950/90',
    labelColor: 'text-violet-300',
  },
  responding: {
    colorName: 'Speaking',
    ringBorder: 'border-cyan-300/85',
    innerBorder: 'border-cyan-200/80',
    glow: 'shadow-[0_0_56px_rgba(34,211,238,0.45)]',
    core: 'from-cyan-300/40 via-sky-500/25 to-slate-950/90',
    labelColor: 'text-cyan-200',
  },
  processing: {
    colorName: 'Executing',
    ringBorder: 'border-amber-400/80',
    innerBorder: 'border-orange-300/75',
    glow: 'shadow-[0_0_52px_rgba(251,146,60,0.4)]',
    core: 'from-amber-400/35 via-orange-500/25 to-slate-950/90',
    labelColor: 'text-amber-300',
  },
  error: {
    colorName: 'Error',
    ringBorder: 'border-rose-500/85',
    innerBorder: 'border-red-300/80',
    glow: 'shadow-[0_0_54px_rgba(244,63,94,0.45)]',
    core: 'from-rose-400/40 via-red-600/25 to-slate-950/90',
    labelColor: 'text-rose-300',
  },
};

export function SmartJarvisOrb({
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
}: SmartJarvisOrbProps) {
  const effectiveState: OrbState = isListening
    ? 'listening'
    : isSpeaking
      ? 'responding'
      : orbState;
  const visual = ORB_VISUALS[effectiveState] ?? ORB_VISUALS.idle;

  const sizeClass =
    orbSize === 'compact'
      ? { wrap: 'w-32 h-32', core: 'w-20 h-20', icon: 'w-6 h-6' }
      : orbSize === 'large'
        ? { wrap: 'w-52 h-52 sm:w-56 sm:h-56', core: 'w-32 h-32 sm:w-36 sm:h-36', icon: 'w-9 h-9' }
        : { wrap: 'w-40 h-40 sm:w-44 sm:h-44', core: 'w-24 h-24 sm:w-28 sm:h-28', icon: 'w-7 h-7' };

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

  const handlePointerUp = () => {
    clearLongPress();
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

  const isBusy =
    effectiveState === 'listening' ||
    effectiveState === 'thinking' ||
    effectiveState === 'reasoning' ||
    effectiveState === 'responding' ||
    effectiveState === 'processing';

  return (
    <div
      data-testid="jarvis-core-orb"
      data-orb-state={effectiveState}
      data-phase={phaseLabel}
      className="flex flex-col items-center gap-3 select-none"
    >
      <div className={`relative ${sizeClass.wrap} flex items-center justify-center`}>
        {animationsEnabled && isBusy && (
          <span
            aria-hidden="true"
            className={`absolute inset-0 rounded-full border ${visual.ringBorder} animate-orb-ripple`}
          />
        )}

        {orbStyle !== 'minimal' && (
          <span
            aria-hidden="true"
            className={`absolute inset-0 rounded-full border ${
              orbStyle === 'arc' ? 'border-2 border-dashed' : 'border'
            } ${visual.ringBorder} ${
              animationsEnabled ? (isBusy ? 'animate-orb-spin-fast' : 'animate-orb-spin') : ''
            }`}
          />
        )}

        {orbStyle === 'arc' && (
          <span
            aria-hidden="true"
            className={`absolute inset-3.5 rounded-full border ${visual.innerBorder} ${
              animationsEnabled ? 'animate-orb-spin-reverse' : ''
            }`}
          />
        )}

        {orbStyle === 'pulse' && (
          <span
            aria-hidden="true"
            className={`absolute inset-4 rounded-full border ${visual.innerBorder} opacity-70 ${
              animationsEnabled ? 'animate-orb-breathe' : ''
            }`}
          />
        )}

        <button
          type="button"
          data-testid="smart-orb-trigger"
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onContextMenu={(e) => {
            e.preventDefault();
            onLongPress();
          }}
          onClick={handleClick}
          aria-label={`JARVIS Orb (${visual.colorName}). Tap to listen, double tap to stop speaking, long press for Voice Studio.`}
          className={`relative ${sizeClass.core} rounded-full border-2 ${visual.ringBorder} bg-gradient-to-br ${visual.core} ${visual.glow} flex flex-col items-center justify-center gap-1 transition-transform duration-150 hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 cursor-pointer ${
            animationsEnabled && isBusy ? 'animate-orb-breathe' : ''
          }`}
        >
          {effectiveState === 'listening' ? (
            <MicOff className={`${sizeClass.icon} ${visual.labelColor}`} aria-hidden="true" />
          ) : (
            <Mic className={`${sizeClass.icon} ${visual.labelColor}`} aria-hidden="true" />
          )}
          <span className={`text-[11px] font-medium ${visual.labelColor}`}>
            {visual.colorName}
          </span>
        </button>
      </div>

      <p className="text-xs text-slate-300/90 text-center">
        Tap to listen · Double tap to stop speaking · Hold for Voice Studio
      </p>
    </div>
  );
}
