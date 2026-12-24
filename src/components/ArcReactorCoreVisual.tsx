import { useId, useState } from 'react';
import { ARC_REACTOR_IMAGE_URL } from '../utils/holographicTimeline';

export type ArcReactorVisualState =
  | 'idle'
  | 'charging'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'executing'
  | 'completed'
  | 'error';

interface ArcReactorCoreVisualProps {
  size?: 'full' | 'mini';
  state?: ArcReactorVisualState;
  showPcbBackground?: boolean;
  animationsEnabled?: boolean;
  className?: string;
}

const STATE_TINT: Record<
  ArcReactorVisualState,
  { core: string; halo: string; circuit: string; gold: string; spinClass: string; brightness: string }
> = {
  idle: {
    core: '#00f0ff',
    halo: 'rgba(0, 240, 255, 0.56)',
    circuit: '#00f0ff',
    gold: '#ffd700',
    spinClass: 'animate-orb-spin',
    brightness: 'brightness(1.04) contrast(1.06)',
  },
  charging: {
    core: '#e0fbff',
    halo: 'rgba(0, 240, 255, 0.96)',
    circuit: '#38bdf8',
    gold: '#fde047',
    spinClass: 'animate-orb-spin-fast',
    brightness: 'brightness(1.32) contrast(1.12) saturate(1.18)',
  },
  listening: {
    core: '#67e8f9',
    halo: 'rgba(0, 240, 255, 0.88)',
    circuit: '#00f0ff',
    gold: '#ffd700',
    spinClass: 'animate-orb-spin-fast',
    brightness: 'brightness(1.22) contrast(1.08)',
  },
  thinking: {
    core: '#c4b5fd',
    halo: 'rgba(168, 85, 247, 0.78)',
    circuit: '#a855f7',
    gold: '#ffd700',
    spinClass: 'animate-orb-spin-fast',
    brightness: 'brightness(1.14) hue-rotate(28deg)',
  },
  speaking: {
    core: '#e0fbff',
    halo: 'rgba(0, 240, 255, 0.85)',
    circuit: '#00f0ff',
    gold: '#fbbf24',
    spinClass: 'animate-orb-spin-fast',
    brightness: 'brightness(1.2) contrast(1.08)',
  },
  executing: {
    core: '#fef08a',
    halo: 'rgba(255, 215, 0, 0.78)',
    circuit: '#00f0ff',
    gold: '#ffd700',
    spinClass: 'animate-orb-spin-fast',
    brightness: 'brightness(1.22) saturate(1.2)',
  },
  completed: {
    core: '#a5f3fc',
    halo: 'rgba(0, 240, 255, 0.9)',
    circuit: '#22d3ee',
    gold: '#ffd700',
    spinClass: 'animate-orb-spin',
    brightness: 'brightness(1.18) contrast(1.06)',
  },
  error: {
    core: '#fda4af',
    halo: 'rgba(244, 63, 94, 0.78)',
    circuit: '#fb7185',
    gold: '#f59e0b',
    spinClass: 'animate-orb-spin',
    brightness: 'brightness(1.05) hue-rotate(155deg) saturate(1.25)',
  },
};

const COIL_ANGLES = Array.from({ length: 12 }, (_, i) => i * 30);

/**
 * Photorealistic Metallic-and-Copper Iron Man Arc Reactor.
 * Uses the high-resolution reactor render extracted directly from the user's
 * uploaded 720p Arc Reactor video (real machined steel chassis, wound copper coils,
 * concentric metal rings, blazing white-cyan plasma core & electrical arcs),
 * enhanced with breathing radial PCB circuit lines and reactive energy rings.
 * Falls back cleanly to a layered metallic SVG if the PNG fails to load.
 */
export function ArcReactorCoreVisual({
  size = 'full',
  state = 'idle',
  showPcbBackground = false,
  animationsEnabled = true,
  className = '',
}: ArcReactorCoreVisualProps) {
  const uid = useId().replace(/:/g, '');
  const [imgFailed, setImgFailed] = useState(false);
  const tint = STATE_TINT[state];
  const isMini = size === 'mini';
  const isEnergized = state === 'charging' || state === 'listening' || state === 'executing';

  return (
    <div
      aria-hidden="true"
      className={`relative flex items-center justify-center select-none ${
        isMini ? 'w-12 h-12 sm:w-14 sm:h-14' : 'w-full h-full'
      } ${className}`}
    >
      {/* Always-Breathing Radial PCB Circuit Core Background (~4.5s smooth fade visible <-> invisible) */}
      {showPcbBackground && !isMini && (
        <svg
          viewBox="0 0 440 260"
          className={`pointer-events-none absolute -inset-x-24 sm:-inset-x-36 -inset-y-8 w-[calc(100%+12rem)] sm:w-[calc(100%+18rem)] h-[calc(100%+4rem)] ${
            animationsEnabled ? 'jarvis-pcb-breathe' : 'opacity-60'
          }`}
        >
          <defs>
            <linearGradient id={`pcbL-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={tint.circuit} stopOpacity="0" />
              <stop offset="45%" stopColor={tint.circuit} stopOpacity="0.88" />
              <stop offset="100%" stopColor={tint.gold} stopOpacity="0.65" />
            </linearGradient>
            <linearGradient id={`pcbR-${uid}`} x1="100%" y1="0%" x2="0%" y2="0%">
              <stop offset="0%" stopColor={tint.circuit} stopOpacity="0" />
              <stop offset="45%" stopColor={tint.circuit} stopOpacity="0.88" />
              <stop offset="100%" stopColor={tint.gold} stopOpacity="0.65" />
            </linearGradient>
          </defs>
          <g fill="none" stroke={`url(#pcbL-${uid})`} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M160 112 H108 L86 90 H30" />
            <path d="M158 128 H80 L64 112 H16" />
            <path d="M156 144 H94 L72 166 H24" />
            <path d="M164 162 H118 L92 188 H42" />
            <path d="M180 96 L150 66 H94" stroke={tint.gold} strokeOpacity="0.72" />
            <path d="M180 176 L150 206 H98" stroke={tint.gold} strokeOpacity="0.68" />
          </g>
          <g fill="none" stroke={`url(#pcbR-${uid})`} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M280 112 H332 L354 90 H410" />
            <path d="M282 128 H360 L376 112 H424" />
            <path d="M284 144 H346 L368 166 H416" />
            <path d="M276 162 H322 L348 188 H398" />
            <path d="M260 96 L290 66 H346" stroke={tint.gold} strokeOpacity="0.72" />
            <path d="M260 176 L290 206 H342" stroke={tint.gold} strokeOpacity="0.68" />
          </g>
          {[
            [30, 90, tint.circuit],
            [16, 112, tint.circuit],
            [24, 166, tint.gold],
            [94, 66, tint.gold],
            [410, 90, tint.circuit],
            [424, 112, tint.circuit],
            [416, 166, tint.gold],
            [346, 66, tint.gold],
          ].map(([cx, cy, color], idx) => (
            <circle key={idx} cx={cx as number} cy={cy as number} r="3" fill={color as string} />
          ))}
        </svg>
      )}

      {/* Ambient Cyan Plasma Halo */}
      <div
        className={`pointer-events-none absolute -inset-2 rounded-full blur-xl transition-all duration-300 ${
          animationsEnabled ? (isEnergized ? 'animate-pulse' : 'animate-glow-pulse') : ''
        }`}
        style={{
          background: `radial-gradient(circle, ${tint.halo} 0%, rgba(0, 112, 243, 0.24) 48%, transparent 74%)`,
          opacity: isMini ? 0.55 : isEnergized ? 0.92 : 0.65,
        }}
      />

      {/* Primary Photorealistic Arc Reactor Image (extracted cleanly from user's uploaded CGI video) */}
      {!imgFailed ? (
        <div
          className={`relative w-full h-full rounded-full overflow-hidden flex items-center justify-center transition-transform duration-300 ${
            animationsEnabled && state === 'idle' ? 'jarvis-reactor-breathe' : ''
          }`}
          style={{
            filter: `drop-shadow(0 0 ${isMini ? '10px' : '22px'} ${tint.halo})`,
          }}
        >
          <img
            src={ARC_REACTOR_IMAGE_URL}
            alt="Metallic silver and copper Arc Reactor core"
            draggable={false}
            onError={() => setImgFailed(true)}
            className="w-full h-full object-contain scale-[1.06] pointer-events-none transition-[filter] duration-300"
            style={{
              filter: tint.brightness,
            }}
          />

          {/* Subtle Dynamic Energy Arc Ring Overlay (screen-blended for seamless metallic realism) */}
          <svg
            viewBox="0 0 220 220"
            className={`pointer-events-none absolute inset-0 w-full h-full ${
              animationsEnabled ? tint.spinClass : ''
            }`}
            style={{ mixBlendMode: 'screen', opacity: isEnergized ? 0.9 : 0.42 }}
          >
            <circle
              cx="110"
              cy="110"
              r="98"
              fill="none"
              stroke={tint.core}
              strokeWidth={isMini ? '3.4' : '2.2'}
              strokeDasharray="46 28 18 32"
              strokeLinecap="round"
            />
            {isEnergized && (
              <circle
                cx="110"
                cy="110"
                r="82"
                fill="none"
                stroke={tint.gold}
                strokeWidth="2"
                strokeDasharray="20 44"
                strokeLinecap="round"
              />
            )}
          </svg>
        </div>
      ) : (
        /* Graceful Layered Metallic SVG Fallback if image fails to load */
        <svg
          viewBox="0 0 220 220"
          className="relative w-full h-full overflow-visible"
          style={{
            filter: `drop-shadow(0 0 ${isMini ? '10px' : '20px'} ${tint.halo})`,
          }}
        >
          <defs>
            <radialGradient id={`plasma-${uid}`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
              <stop offset="32%" stopColor="#e0fbff" stopOpacity="0.96" />
              <stop offset="60%" stopColor={tint.core} stopOpacity="0.88" />
              <stop offset="100%" stopColor="#020617" stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`copper-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#f59e0b" />
              <stop offset="50%" stopColor="#b45309" />
              <stop offset="100%" stopColor="#7c2d12" />
            </linearGradient>
          </defs>
          <circle cx="110" cy="110" r="95" fill="#1e293b" stroke="#64748b" strokeWidth="2.5" />
          <circle cx="110" cy="110" r="76" fill="none" stroke={tint.core} strokeWidth="8.5" opacity="0.86" />
          {COIL_ANGLES.map((angle, i) => (
            <g key={i} transform={`rotate(${angle} 110 110)`}>
              <rect x="100" y="18" width="20" height="26" rx="3" fill={`url(#copper-${uid})`} stroke="#0f172a" strokeWidth="1.5" />
            </g>
          ))}
          <circle cx="110" cy="110" r="58" fill="#071022" stroke="#475569" strokeWidth="3.5" />
          <circle cx="110" cy="110" r="39" fill={`url(#plasma-${uid})`} />
        </svg>
      )}
    </div>
  );
}
