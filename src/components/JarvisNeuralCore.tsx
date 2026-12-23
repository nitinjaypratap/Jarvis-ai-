import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Mic, Sparkles } from 'lucide-react';
import type { JarvisFeelPhase, OrbState } from '../types/jarvis';
import type { OrbSizeId, OrbStyleId } from '../utils/homeStudio';
import { isNativeAndroid } from '../lib/nativeBridge';
import type { SearchVfxPhase } from '../utils/holographicTimeline';
import { ArcReactorCoreVisual } from './ArcReactorCoreVisual';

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
  vfxPhase?: SearchVfxPhase;
  pendingTaskCount?: number;
  onTap: () => void;
  onDoubleTap: () => void;
  onLongPress: () => void;
}

const STATE_VISUALS: Record<
  NeuralCoreState,
  {
    badge: string;
    prompt: string;
    primary: string;
    secondary: string;
    accent: string;
    glow: string;
    coreGradient: string;
    textColor: string;
    waveGradient: string;
  }
> = {
  idle: {
    badge: 'READY',
    prompt: 'ONLINE / READY',
    primary: '#00f0ff',
    secondary: '#0070f3',
    accent: '#a855f7',
    glow: '0 0 58px rgba(0, 240, 255, 0.34), inset 0 0 32px rgba(0, 112, 243, 0.42)',
    coreGradient: 'radial-gradient(circle at 36% 30%, rgba(0,240,255,0.44), rgba(0,112,243,0.46) 48%, rgba(3,7,18,0.96) 100%)',
    textColor: 'text-cyan-100',
    waveGradient: 'linear-gradient(180deg, #00f0ff 0%, #0070f3 52%, #a855f7 100%)',
  },
  listening: {
    badge: 'LISTENING',
    prompt: 'LISTENING...',
    primary: '#00f0ff',
    secondary: '#0070f3',
    accent: '#38bdf8',
    glow: '0 0 74px rgba(0, 240, 255, 0.68), inset 0 0 34px rgba(0, 240, 255, 0.45)',
    coreGradient: 'radial-gradient(circle at 38% 30%, rgba(165,243,252,0.68), rgba(0,112,243,0.52) 48%, rgba(3,10,24,0.96) 100%)',
    textColor: 'text-[#e0fbff]',
    waveGradient: 'linear-gradient(180deg, #67e8f9 0%, #00f0ff 50%, #0070f3 100%)',
  },
  thinking: {
    badge: 'THINKING',
    prompt: 'THINKING...',
    primary: '#a855f7',
    secondary: '#00f0ff',
    accent: '#0070f3',
    glow: '0 0 72px rgba(168, 85, 247, 0.56), inset 0 0 36px rgba(0, 112, 243, 0.42)',
    coreGradient: 'radial-gradient(circle at 40% 34%, rgba(196,181,253,0.48), rgba(88,28,135,0.42) 50%, rgba(5,9,24,0.97) 100%)',
    textColor: 'text-violet-100',
    waveGradient: 'linear-gradient(180deg, #a855f7 0%, #6366f1 52%, #00f0ff 100%)',
  },
  speaking: {
    badge: 'SPEAKING',
    prompt: 'SPEAKING...',
    primary: '#00f0ff',
    secondary: '#a855f7',
    accent: '#ec4899',
    glow: '0 0 78px rgba(0, 240, 255, 0.62), inset 0 0 36px rgba(168, 85, 247, 0.42)',
    coreGradient: 'radial-gradient(circle at 38% 30%, rgba(0,240,255,0.52), rgba(0,112,243,0.42) 50%, rgba(10,12,30,0.96) 100%)',
    textColor: 'text-cyan-100',
    waveGradient: 'linear-gradient(180deg, #00f0ff 0%, #0070f3 42%, #a855f7 76%, #ec4899 100%)',
  },
  executing: {
    badge: 'ACTIVE',
    prompt: 'EXECUTING...',
    primary: '#ffd700',
    secondary: '#00f0ff',
    accent: '#a855f7',
    glow: '0 0 68px rgba(255, 215, 0, 0.45), inset 0 0 32px rgba(0, 240, 255, 0.35)',
    coreGradient: 'radial-gradient(circle at 36% 30%, rgba(255,215,0,0.42), rgba(0,112,243,0.44) 50%, rgba(8,12,24,0.96) 100%)',
    textColor: 'text-amber-100',
    waveGradient: 'linear-gradient(180deg, #ffd700 0%, #00f0ff 55%, #0070f3 100%)',
  },
  completed: {
    badge: 'DONE',
    prompt: 'COMPLETE',
    primary: '#00f0ff',
    secondary: '#a855f7',
    accent: '#22d3ee',
    glow: '0 0 78px rgba(0, 240, 255, 0.65), inset 0 0 36px rgba(0, 240, 255, 0.35)',
    coreGradient: 'radial-gradient(circle at 40% 34%, rgba(0,240,255,0.44), rgba(0,112,243,0.44) 48%, rgba(6,12,30,0.96) 100%)',
    textColor: 'text-[#e0fbff]',
    waveGradient: 'linear-gradient(180deg, #00f0ff 0%, #0070f3 55%, #a855f7 100%)',
  },
  error: {
    badge: 'OFFLINE',
    prompt: 'CONNECTION ERROR',
    primary: '#fb7185',
    secondary: '#a855f7',
    accent: '#ef4444',
    glow: '0 0 64px rgba(244, 63, 94, 0.52), inset 0 0 30px rgba(225, 29, 72, 0.38)',
    coreGradient: 'radial-gradient(circle at 38% 32%, rgba(254,205,211,0.52), rgba(225,29,72,0.42) 50%, rgba(20,6,14,0.96) 100%)',
    textColor: 'text-rose-100',
    waveGradient: 'linear-gradient(180deg, #fda4af 0%, #f43f5e 60%, #9f1239 100%)',
  },
};

const SIDE_BARS = [0.24, 0.42, 0.68, 0.92, 0.56, 0.84, 0.48, 0.36, 0.72, 0.44, 0.24];
const CENTER_EQ_BARS = [
  0.2, 0.32, 0.48, 0.62, 0.44, 0.78, 0.92, 0.64, 1, 0.82, 0.96, 0.72, 0.88, 0.64, 0.94, 0.76, 0.52,
  0.66, 0.42, 0.3, 0.2,
];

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

/** 3D-styled Glowing Holographic AI Brain SVG with pulsating cyan/purple synapses + orbital rings */
function HolographicBrainCore({ active }: { active: boolean }) {
  return (
    <div className="relative w-full h-full flex items-center justify-center">
      {/* Tilted 3D Orbital Particle Rings */}
      <svg
        aria-hidden="true"
        viewBox="0 0 180 180"
        className="absolute inset-[-12%] w-[124%] h-[124%] pointer-events-none"
      >
        <defs>
          <linearGradient id="brainOrbitCyan" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#00f0ff" stopOpacity="0.95" />
            <stop offset="50%" stopColor="#0070f3" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#a855f7" stopOpacity="0.95" />
          </linearGradient>
        </defs>
        <g transform="rotate(-22 90 90)">
          <ellipse
            cx="90"
            cy="90"
            rx="78"
            ry="24"
            fill="none"
            stroke="url(#brainOrbitCyan)"
            strokeWidth="2.2"
            strokeDasharray="110 24 44 18"
          />
          <circle cx="164" cy="86" r="3.4" fill="#00f0ff" />
          <circle cx="16" cy="94" r="2.8" fill="#a855f7" />
        </g>
        <g transform="rotate(24 90 90)">
          <ellipse
            cx="90"
            cy="90"
            rx="74"
            ry="20"
            fill="none"
            stroke="url(#brainOrbitCyan)"
            strokeWidth="1.6"
            strokeDasharray="68 28 30 22"
            opacity="0.85"
          />
          <circle cx="148" cy="76" r="2.6" fill="#ffd700" />
        </g>
      </svg>

      {/* Holographic Dual-Hemisphere Brain SVG */}
      <svg
        aria-hidden="true"
        viewBox="0 0 120 120"
        className={`w-[72%] h-[72%] drop-shadow-[0_0_16px_rgba(0,240,255,0.75)] ${
          active ? 'animate-glow-pulse' : ''
        }`}
      >
        <defs>
          <linearGradient id="brainShell" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#00f0ff" />
            <stop offset="48%" stopColor="#0070f3" />
            <stop offset="100%" stopColor="#a855f7" />
          </linearGradient>
        </defs>
        {/* Left Hemisphere */}
        <path
          d="M58 26 C40 22, 26 32, 24 47 C18 53, 19 67, 27 73 C27 86, 40 96, 56 92 C58 91, 58 26, 58 26 Z"
          fill="url(#brainShell)"
          fillOpacity="0.22"
          stroke="url(#brainShell)"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        {/* Right Hemisphere */}
        <path
          d="M62 26 C80 22, 94 32, 96 47 C102 53, 101 67, 93 73 C93 86, 80 96, 64 92 C62 91, 62 26, 62 26 Z"
          fill="url(#brainShell)"
          fillOpacity="0.22"
          stroke="url(#brainShell)"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        {/* Cortical Folds */}
        <path d="M55 40 C43 38, 36 46, 39 54" fill="none" stroke="#00f0ff" strokeWidth="1.6" strokeLinecap="round" opacity="0.88" />
        <path d="M32 62 C41 60, 46 66, 42 74" fill="none" stroke="#00f0ff" strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />
        <path d="M40 80 C47 78, 52 82, 55 76" fill="none" stroke="#a855f7" strokeWidth="1.5" strokeLinecap="round" opacity="0.85" />
        <path d="M65 40 C77 38, 84 46, 81 54" fill="none" stroke="#a855f7" strokeWidth="1.6" strokeLinecap="round" opacity="0.88" />
        <path d="M88 62 C79 60, 74 66, 78 74" fill="none" stroke="#00f0ff" strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />
        <path d="M80 80 C73 78, 68 82, 65 76" fill="none" stroke="#a855f7" strokeWidth="1.5" strokeLinecap="round" opacity="0.85" />
        {/* Pulsating Synapse Nodes */}
        {[
          { cx: 43, cy: 42, c: '#00f0ff', d: '0s' },
          { cx: 36, cy: 61, c: '#a855f7', d: '0.28s' },
          { cx: 49, cy: 76, c: '#00f0ff', d: '0.52s' },
          { cx: 77, cy: 42, c: '#a855f7', d: '0.18s' },
          { cx: 84, cy: 61, c: '#00f0ff', d: '0.44s' },
          { cx: 71, cy: 76, c: '#ffd700', d: '0.68s' },
        ].map((node, i) => (
          <circle
            key={i}
            cx={node.cx}
            cy={node.cy}
            r="3"
            fill={node.c}
            className={active ? 'animate-synapse' : ''}
            style={{ animationDelay: node.d }}
          />
        ))}
      </svg>
    </div>
  );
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
  vfxPhase = 'idle',
  pendingTaskCount = 0,
  onTap,
  onDoubleTap,
  onLongPress,
}: JarvisNeuralCoreProps) {
  const effectiveState: NeuralCoreState =
    coreState ?? mapOrbStateToNeural(orbState, isListening, isSpeaking);
  const visual = STATE_VISUALS[effectiveState];
  const isChargingVfx = vfxPhase === 'charging';

  // Live Web Audio API mic level bars + core pulse intensity
  const [liveBars, setLiveBars] = useState<number[] | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [speakFrame, setSpeakFrame] = useState<number[]>(CENTER_EQ_BARS);
  const rafRef = useRef<number | null>(null);
  const speakRafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);

  // Release helper shared by unmount and native MicrophoneStateManager handoff
  const releaseWebMicResources = () => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (ctxRef.current) {
      void ctxRef.current.close().catch(() => undefined);
      ctxRef.current = null;
    }
  };

  useEffect(() => {
    const onNativeRelease = () => {
      releaseWebMicResources();
      setLiveBars(null);
      setMicLevel(0);
    };
    window.addEventListener('jarvis-release-web-mic', onNativeRelease);
    return () => window.removeEventListener('jarvis-release-web-mic', onNativeRelease);
  }, []);

  // Microphone AnalyserNode reactivity during STATE 2 (LISTENING)
  // On native Android APK, do NOT call getUserMedia while Android SpeechRecognizer owns the mic HAL —
  // animate reactive bars smoothly without opening a competing AudioRecord stream.
  useEffect(() => {
    if (effectiveState !== 'listening' || !animationsEnabled) {
      releaseWebMicResources();
      setLiveBars(null);
      setMicLevel(0);
      return;
    }

    if (isNativeAndroid()) {
      const start = performance.now();
      const simTick = (now: number) => {
        const t = (now - start) * 0.008;
        const mapped = SIDE_BARS.map((_, i) => {
          const wave = 0.48 + 0.36 * Math.abs(Math.sin(t + i * 0.72));
          return Math.max(0.24, Math.min(0.95, wave));
        });
        setLiveBars(mapped);
        setMicLevel(0.45 + 0.25 * Math.abs(Math.sin(t * 0.9)));
        rafRef.current = window.requestAnimationFrame(simTick);
      };
      rafRef.current = window.requestAnimationFrame(simTick);
      return () => {
        releaseWebMicResources();
      };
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
        if (!AudioCtx) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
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
          let sum = 0;
          const mapped = SIDE_BARS.map((_, i) => {
            const val = (buf[i % buf.length] ?? 0) / 255;
            sum += val;
            return Math.max(0.24, Math.min(1, val * 1.25));
          });
          setLiveBars(mapped);
          setMicLevel(Math.min(1, (sum / SIDE_BARS.length) * 2.2));
          rafRef.current = window.requestAnimationFrame(tick);
        };
        rafRef.current = window.requestAnimationFrame(tick);
      })
      .catch(() => {
        setLiveBars(null);
        setMicLevel(0);
      });

    return () => {
      cancelled = true;
      releaseWebMicResources();
    };
  }, [effectiveState, animationsEnabled]);

  // Smooth 60fps dynamic Soundwave Equalizer envelope during STATE 4 (RESPONDING / SPEAKING)
  useEffect(() => {
    if (effectiveState !== 'speaking' || !animationsEnabled) {
      setSpeakFrame(CENTER_EQ_BARS);
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = (now - start) * 0.0065;
      const next = CENTER_EQ_BARS.map((base, idx) => {
        const waveA = Math.sin(t * 2.2 + idx * 0.58);
        const waveB = Math.cos(t * 3.1 - idx * 0.42);
        const factor = 0.52 + 0.48 * Math.abs(waveA * 0.65 + waveB * 0.35);
        return Math.max(0.16, Math.min(1, base * factor * 1.18));
      });
      setSpeakFrame(next);
      speakRafRef.current = window.requestAnimationFrame(tick);
    };
    speakRafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (speakRafRef.current !== null) window.cancelAnimationFrame(speakRafRef.current);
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
      ? { wrap: 'w-32 h-32 sm:w-36 sm:h-36', core: 'w-28 h-28 sm:w-32 sm:h-32', icon: 'w-6 h-6', waveH: 26 }
      : orbSize === 'large'
        ? { wrap: 'w-44 h-44 sm:w-52 sm:h-52', core: 'w-36 h-36 sm:w-44 sm:h-44', icon: 'w-8 h-8', waveH: 40 }
        : { wrap: 'w-36 h-36 sm:w-44 sm:h-44', core: 'w-32 h-32 sm:w-36 sm:h-36', icon: 'w-7 h-7', waveH: 34 };

  const isBusy =
    effectiveState === 'listening' ||
    effectiveState === 'thinking' ||
    effectiveState === 'speaking' ||
    effectiveState === 'executing';

  const bars = useMemo(() => liveBars ?? SIDE_BARS, [liveBars]);
  const reactiveScale = effectiveState === 'listening' ? 1 + micLevel * 0.12 : 1;

  const renderSideWaveform = (side: 'left' | 'right') => {
    const ordered = side === 'left' ? bars : [...bars].reverse();
    return (
      <div
        aria-hidden="true"
        className="hidden sm:flex items-center gap-[5px] flex-1 max-w-[185px]"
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
              className={`w-[3.5px] rounded-full transition-all duration-100 ${
                animationsEnabled && !isReactive ? 'animate-wave-bar' : ''
              }`}
              style={{
                height: `${baseHeight}px`,
                background: visual.waveGradient,
                opacity: isBusy ? 0.96 : 0.48,
                boxShadow: isBusy ? `0 0 12px ${visual.primary}88` : `0 0 6px ${visual.secondary}44`,
                animationDelay: `${(i % 6) * 0.14}s`,
                animationDuration:
                  effectiveState === 'speaking'
                    ? '0.68s'
                    : effectiveState === 'listening'
                      ? '0.88s'
                      : '2.1s',
              }}
            />
          );
        })}
      </div>
    );
  };

  const renderCoreCenter = () => {
    // STATE 3: THINKING -> Glowing 3D-styled Holographic AI Brain
    if (effectiveState === 'thinking') {
      return <HolographicBrainCore active={animationsEnabled} />;
    }

    // STATE 4: RESPONDING / SPEAKING -> Expanded Dynamic Soundwave Equalizer
    if (effectiveState === 'speaking') {
      return (
        <div
          aria-hidden="true"
          className="flex items-center justify-center gap-[3px] w-full h-12 sm:h-14 px-2"
        >
          {speakFrame.map((amp, idx) => (
            <span
              key={idx}
              className="w-[3.5px] sm:w-[4px] rounded-full transition-transform duration-75"
              style={{
                height: `${Math.max(8, Math.round(amp * 46))}px`,
                background: 'linear-gradient(180deg, #00f0ff 0%, #0070f3 42%, #a855f7 76%, #ec4899 100%)',
                boxShadow: '0 0 8px rgba(0, 240, 255, 0.72)',
              }}
            />
          ))}
        </div>
      );
    }

    // STATE 5: DONE -> Glowing Cyan Checkmark (holds 1.2s)
    if (effectiveState === 'completed') {
      return (
        <div className="flex flex-col items-center justify-center gap-1">
          <svg
            aria-hidden="true"
            viewBox="0 0 48 48"
            className="w-12 h-12 sm:w-14 sm:h-14 drop-shadow-[0_0_18px_rgba(0,240,255,0.9)]"
          >
            <path
              d="M11 25 L20 34 L38 14"
              fill="none"
              stroke="#00f0ff"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="animate-check-draw"
            />
          </svg>
          <span className="text-[11px] font-semibold tracking-wider uppercase text-[#e0fbff]">
            Done
          </span>
        </div>
      );
    }

    if (effectiveState === 'executing') {
      return (
        <div className="flex flex-col items-center gap-1">
          <Sparkles className={`${sizeMap.icon} ${visual.textColor}`} aria-hidden="true" />
          <span className={`text-[11px] font-semibold tracking-wide ${visual.textColor}`}>
            {visual.badge}
          </span>
        </div>
      );
    }

    if (effectiveState === 'error') {
      return (
        <div className="flex flex-col items-center gap-1">
          <AlertTriangle className={`${sizeMap.icon} ${visual.textColor}`} aria-hidden="true" />
          <span className={`text-[11px] font-semibold tracking-wide ${visual.textColor}`}>
            {visual.badge}
          </span>
        </div>
      );
    }

    // Metallic & Copper Arc Reactor Core (default in 'arc' style, including charging/idle/listening)
    if (orbStyle === 'arc') {
      return (
        <div className="relative w-full h-full flex items-center justify-center">
          <ArcReactorCoreVisual
            size="full"
            state={isChargingVfx ? 'charging' : effectiveState}
            showPcbBackground
            animationsEnabled={animationsEnabled}
          />
        </div>
      );
    }

    // Minimal / Pulse fallback modes
    return (
      <div className="flex flex-col items-center gap-1">
        <Mic
          className={`${sizeMap.icon} ${visual.textColor} ${
            effectiveState === 'listening' ? 'drop-shadow-[0_0_14px_rgba(0,240,255,0.95)]' : ''
          }`}
          aria-hidden="true"
        />
        <span className={`text-[11px] font-semibold tracking-wide ${visual.textColor}`}>
          {visual.badge}
        </span>
      </div>
    );
  };

  return (
    <div
      data-testid="jarvis-neural-core"
      data-orb-state={effectiveState}
      data-phase={phaseLabel}
      className="w-full flex flex-col items-center gap-1.5 sm:gap-2 select-none"
    >
      {/* Core + Left/Right Symmetric Waveforms */}
      <div className="w-full flex items-center justify-center gap-3 sm:gap-6">
        {effectiveState !== 'speaking' && renderSideWaveform('left')}

        <div
          className={`relative ${
            effectiveState === 'speaking' ? 'w-full max-w-[260px] h-20 sm:h-24' : sizeMap.wrap
          } flex items-center justify-center shrink-0 transition-all duration-300`}
        >
          {/* Ambient radial aura behind reactor */}
          <div
            aria-hidden="true"
            className="absolute inset-1 rounded-full blur-2xl opacity-50 pointer-events-none"
            style={{
              background: `radial-gradient(circle, ${visual.primary}5c 0%, ${visual.secondary}2e 54%, transparent 78%)`,
            }}
          />

          {/* STATE 2 (LISTENING): 3 Concentric Neon-Cyan Expanding Ripple Waves */}
          {animationsEnabled && effectiveState === 'listening' && (
            <>
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full border-2 border-[#00f0ff]/85 animate-orb-ripple pointer-events-none"
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full border border-[#00f0ff]/60 animate-orb-ripple pointer-events-none"
                style={{ animationDelay: '0.62s' }}
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full border border-[#0070f3]/65 animate-orb-ripple pointer-events-none"
                style={{ animationDelay: '1.24s' }}
              />
            </>
          )}

          {/* Subtle ripple on busy non-listening states */}
          {animationsEnabled && isBusy && effectiveState !== 'listening' && effectiveState !== 'speaking' && (
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full border-2 animate-orb-ripple pointer-events-none"
              style={{ borderColor: `${visual.primary}75` }}
            />
          )}

          {/* Outer Segmented Dashed HUD Rings (Hidden only while full-width equalizer is expanded) */}
          {orbStyle !== 'minimal' && effectiveState !== 'speaking' && (
            <>
              <svg
                aria-hidden="true"
                viewBox="0 0 200 200"
                className={`absolute inset-0 w-full h-full pointer-events-none ${
                  animationsEnabled ? (isBusy ? 'animate-orb-spin-fast' : 'animate-orb-spin') : ''
                }`}
              >
                <defs>
                  <linearGradient id={`coreRingGrad-${effectiveState}`} x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor={visual.primary} stopOpacity="0.98" />
                    <stop offset="52%" stopColor={visual.secondary} stopOpacity="0.65" />
                    <stop offset="100%" stopColor={visual.accent} stopOpacity="0.95" />
                  </linearGradient>
                </defs>
                {/* Segmented Arc Track */}
                <circle
                  cx="100"
                  cy="100"
                  r="92"
                  fill="none"
                  stroke={`url(#coreRingGrad-${effectiveState})`}
                  strokeWidth="3.6"
                  strokeDasharray="66 18 28 14 54 18"
                  strokeLinecap="round"
                />
                {/* Fine Dashed Tick Ring */}
                <circle
                  cx="100"
                  cy="100"
                  r="82"
                  fill="none"
                  stroke={visual.primary}
                  strokeWidth="1.25"
                  strokeDasharray="3 6.5"
                  opacity="0.65"
                />
              </svg>

              {/* Opposite-Direction Counter-Rotating Inner HUD Ring */}
              {orbStyle === 'arc' && (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 200 200"
                  className={`absolute inset-2.5 w-[calc(100%-1.25rem)] h-[calc(100%-1.25rem)] pointer-events-none ${
                    animationsEnabled
                      ? isBusy
                        ? 'animate-orb-spin-reverse-fast'
                        : 'animate-orb-spin-reverse'
                      : ''
                  }`}
                >
                  <circle
                    cx="100"
                    cy="100"
                    r="76"
                    fill="none"
                    stroke={visual.accent}
                    strokeWidth="2.2"
                    strokeDasharray="46 34 20 26"
                    strokeLinecap="round"
                    opacity="0.82"
                  />
                  <circle
                    cx="100"
                    cy="100"
                    r="66"
                    fill="none"
                    stroke={visual.primary}
                    strokeWidth="1.1"
                    strokeDasharray="2 9"
                    opacity="0.52"
                  />
                </svg>
              )}
            </>
          )}

          {/* Central Interactive Arc Reactor / Brain / Equalizer / Checkmark */}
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
            aria-label={`JARVIS Neural Core — ${isChargingVfx ? 'TRANSMITTING...' : visual.prompt}`}
            className={`relative flex items-center justify-center transition-all duration-300 hover:scale-[1.03] active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00f0ff] cursor-pointer ${
              effectiveState === 'speaking'
                ? 'w-full h-16 sm:h-20 rounded-[999px] px-3 border-2'
                : orbStyle === 'arc' && effectiveState !== 'thinking' && effectiveState !== 'completed'
                  ? `${sizeMap.core} rounded-full bg-transparent border-0`
                  : `${sizeMap.core} rounded-full border-2`
            } ${animationsEnabled && effectiveState !== 'speaking' && orbStyle !== 'arc' ? 'animate-glow-pulse' : ''}`}
            style={
              orbStyle === 'arc' && effectiveState !== 'speaking' && effectiveState !== 'thinking' && effectiveState !== 'completed'
                ? {
                    transform:
                      effectiveState === 'listening'
                        ? `scale(${reactiveScale.toFixed(3)})`
                        : isChargingVfx
                          ? 'scale(1.08)'
                          : undefined,
                  }
                : {
                    background: visual.coreGradient,
                    borderColor: `${visual.primary}d9`,
                    boxShadow: visual.glow,
                    transform: effectiveState === 'listening' ? `scale(${reactiveScale.toFixed(3)})` : undefined,
                  }
            }
          >
            {renderCoreCenter()}
          </button>

          {/* Subtle glowing holographic pedestal ring beneath core */}
          <div
            aria-hidden="true"
            className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-24 sm:w-32 h-2.5 rounded-[100%] blur-[1px] pointer-events-none opacity-80"
            style={{
              background: `radial-gradient(ellipse at center, ${visual.primary}cc 0%, ${visual.secondary}55 46%, transparent 78%)`,
            }}
          />
        </div>

        {effectiveState !== 'speaking' && renderSideWaveform('right')}
      </div>

      {/* Horizontal Cyan/Gold Waveform (Matches Iron Man Reference Mockup) */}
      {effectiveState !== 'speaking' && (
        <div
          aria-hidden="true"
          className="flex sm:hidden items-center justify-center gap-1 h-6 w-full max-w-[260px]"
        >
          {[...bars, ...[...bars].reverse().slice(1)].map((amp, i) => {
            const isReactive = liveBars !== null;
            const h = Math.max(4, Math.round(amp * (isChargingVfx ? 24 : 20)));
            const isGoldEdge = i < 3 || i > 17;
            return (
              <span
                key={`m-${i}`}
                className={`w-[2.5px] rounded-full ${animationsEnabled && !isReactive ? 'animate-wave-bar' : ''}`}
                style={{
                  height: `${h}px`,
                  background: isGoldEdge
                    ? 'linear-gradient(180deg, #ffd700 0%, #f59e0b 100%)'
                    : 'linear-gradient(180deg, #e0fbff 0%, #00f0ff 55%, #0ea5e9 100%)',
                  boxShadow: isGoldEdge
                    ? '0 0 8px rgba(255,215,0,0.65)'
                    : '0 0 8px rgba(0,240,255,0.72)',
                  opacity: isBusy || isChargingVfx ? 0.98 : 0.72,
                  animationDelay: `${(i % 7) * 0.1}s`,
                  animationDuration: isChargingVfx ? '0.62s' : '1.4s',
                }}
              />
            );
          })}
        </div>
      )}

      {/* Clean HUD Status Pill */}
      <p
        data-testid="neural-core-status-label"
        className={`inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full border text-[10px] sm:text-[11px] font-mono font-semibold uppercase tracking-[0.2em] shadow-[0_0_16px_rgba(0,240,255,0.18)] ${
          isChargingVfx
            ? 'border-[#ffd700]/80 bg-[#0b1f38]/90 text-[#fef08a] animate-pulse'
            : effectiveState === 'idle'
              ? 'border-[#00f0ff]/45 bg-[#061229]/85 text-cyan-100'
              : effectiveState === 'error'
                ? 'border-rose-500/45 bg-rose-500/15 text-rose-200'
                : 'border-[#00f0ff]/65 bg-[#00f0ff]/14 text-[#e0fbff]'
        }`}
      >
        <span
          aria-hidden="true"
          className={`w-1.5 h-1.5 rounded-full ${
            isChargingVfx
              ? 'bg-[#ffd700] shadow-[0_0_8px_#ffd700] animate-pulse'
              : effectiveState === 'error'
                ? 'bg-rose-400 shadow-[0_0_8px_#fb7185]'
                : effectiveState === 'thinking'
                  ? 'bg-violet-400 shadow-[0_0_8px_#a855f7] animate-pulse'
                  : 'bg-[#00f0ff] shadow-[0_0_8px_#00f0ff] animate-pulse'
          }`}
        />
        {isChargingVfx ? 'TRANSMITTING...' : visual.prompt}
      </p>

      {/* Concise Status Line (hidden during TRANSMITTING charging phase per spec) */}
      {!isChargingVfx && (
        <p
          data-testid="neural-core-status-subline"
          className="text-[11px] sm:text-xs text-slate-300/90 tracking-wide text-center"
        >
          All systems online • {pendingTaskCount} pending {pendingTaskCount === 1 ? 'task' : 'tasks'} today.
        </p>
      )}
    </div>
  );
}
