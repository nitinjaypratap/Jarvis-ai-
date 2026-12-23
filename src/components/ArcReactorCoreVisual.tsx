import { useId } from 'react';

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

const COIL_COUNT = 12;
const COIL_ANGLES = Array.from({ length: COIL_COUNT }, (_, i) => i * (360 / COIL_COUNT));

const STATE_TINT: Record<
  ArcReactorVisualState,
  { core: string; halo: string; circuit: string; gold: string; spinClass: string }
> = {
  idle: {
    core: '#00f0ff',
    halo: 'rgba(0, 240, 255, 0.55)',
    circuit: '#00f0ff',
    gold: '#ffd700',
    spinClass: 'animate-orb-spin',
  },
  charging: {
    core: '#e0fbff',
    halo: 'rgba(0, 240, 255, 0.92)',
    circuit: '#38bdf8',
    gold: '#fde047',
    spinClass: 'animate-orb-spin-fast',
  },
  listening: {
    core: '#67e8f9',
    halo: 'rgba(0, 240, 255, 0.85)',
    circuit: '#00f0ff',
    gold: '#ffd700',
    spinClass: 'animate-orb-spin-fast',
  },
  thinking: {
    core: '#c4b5fd',
    halo: 'rgba(168, 85, 247, 0.72)',
    circuit: '#a855f7',
    gold: '#ffd700',
    spinClass: 'animate-orb-spin-fast',
  },
  speaking: {
    core: '#e0fbff',
    halo: 'rgba(0, 240, 255, 0.82)',
    circuit: '#00f0ff',
    gold: '#fbbf24',
    spinClass: 'animate-orb-spin-fast',
  },
  executing: {
    core: '#fef08a',
    halo: 'rgba(255, 215, 0, 0.72)',
    circuit: '#00f0ff',
    gold: '#ffd700',
    spinClass: 'animate-orb-spin-fast',
  },
  completed: {
    core: '#a5f3fc',
    halo: 'rgba(0, 240, 255, 0.88)',
    circuit: '#22d3ee',
    gold: '#ffd700',
    spinClass: 'animate-orb-spin',
  },
  error: {
    core: '#fda4af',
    halo: 'rgba(244, 63, 94, 0.72)',
    circuit: '#fb7185',
    gold: '#f59e0b',
    spinClass: 'animate-orb-spin',
  },
};

/**
 * Metallic-and-copper Iron Man Arc Reactor rendered cleanly in layered SVG.
 * Matches the reference mockup (gunmetal housing, 12 copper coil windings,
 * glowing cyan/white inner plasma reticle, optional always-breathing radial PCB circuit core).
 */
export function ArcReactorCoreVisual({
  size = 'full',
  state = 'idle',
  showPcbBackground = false,
  animationsEnabled = true,
  className = '',
}: ArcReactorCoreVisualProps) {
  const uid = useId().replace(/:/g, '');
  const tint = STATE_TINT[state];
  const isMini = size === 'mini';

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
          viewBox="0 0 420 260"
          className={`pointer-events-none absolute -inset-x-24 sm:-inset-x-36 -inset-y-10 w-[calc(100%+12rem)] sm:w-[calc(100%+18rem)] h-[calc(100%+5rem)] ${
            animationsEnabled ? 'jarvis-pcb-breathe' : 'opacity-65'
          }`}
        >
          <defs>
            <linearGradient id={`pcbL-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={tint.circuit} stopOpacity="0" />
              <stop offset="45%" stopColor={tint.circuit} stopOpacity="0.85" />
              <stop offset="100%" stopColor={tint.gold} stopOpacity="0.6" />
            </linearGradient>
            <linearGradient id={`pcbR-${uid}`} x1="100%" y1="0%" x2="0%" y2="0%">
              <stop offset="0%" stopColor={tint.circuit} stopOpacity="0" />
              <stop offset="45%" stopColor={tint.circuit} stopOpacity="0.85" />
              <stop offset="100%" stopColor={tint.gold} stopOpacity="0.6" />
            </linearGradient>
          </defs>
          {/* Left Radiating PCB Traces */}
          <g fill="none" stroke={`url(#pcbL-${uid})`} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M150 112 H102 L82 92 H34" />
            <path d="M148 128 H76 L62 114 H18" />
            <path d="M146 142 H90 L70 162 H26" />
            <path d="M154 158 H112 L88 182 H44" />
            <path d="M170 96 L142 68 H92" stroke={tint.gold} strokeOpacity="0.72" />
            <path d="M170 174 L142 202 H96" stroke={tint.gold} strokeOpacity="0.65" />
          </g>
          {/* Right Radiating PCB Traces */}
          <g fill="none" stroke={`url(#pcbR-${uid})`} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M270 112 H318 L338 92 H386" />
            <path d="M272 128 H344 L358 114 H402" />
            <path d="M274 142 H330 L350 162 H394" />
            <path d="M266 158 H308 L332 182 H376" />
            <path d="M250 96 L278 68 H328" stroke={tint.gold} strokeOpacity="0.72" />
            <path d="M250 174 L278 202 H324" stroke={tint.gold} strokeOpacity="0.65" />
          </g>
          {/* Glowing PCB Solder Nodes */}
          {[
            [34, 92, tint.circuit],
            [18, 114, tint.circuit],
            [26, 162, tint.gold],
            [92, 68, tint.gold],
            [386, 92, tint.circuit],
            [402, 114, tint.circuit],
            [394, 162, tint.gold],
            [328, 68, tint.gold],
          ].map(([cx, cy, color], idx) => (
            <circle key={idx} cx={cx as number} cy={cy as number} r="3" fill={color as string} />
          ))}
        </svg>
      )}

      {/* Main Metallic & Copper Arc Reactor SVG */}
      <svg
        viewBox="0 0 220 220"
        className="relative w-full h-full overflow-visible"
        style={{
          filter: isMini
            ? `drop-shadow(0 0 10px ${tint.halo})`
            : `drop-shadow(0 0 20px ${tint.halo})`,
        }}
      >
        <defs>
          <radialGradient id={`plasma-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
            <stop offset="28%" stopColor="#e0fbff" stopOpacity="0.98" />
            <stop offset="56%" stopColor={tint.core} stopOpacity="0.9" />
            <stop offset="82%" stopColor="#0070f3" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#020617" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`gunmetal-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#475569" />
            <stop offset="35%" stopColor="#1e293b" />
            <stop offset="68%" stopColor="#0f172a" />
            <stop offset="100%" stopColor="#334155" />
          </linearGradient>
          <linearGradient id={`copper-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#f59e0b" />
            <stop offset="36%" stopColor="#b45309" />
            <stop offset="65%" stopColor="#fdba74" />
            <stop offset="100%" stopColor="#7c2d12" />
          </linearGradient>
          <linearGradient id={`rim-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={tint.circuit} stopOpacity="0.95" />
            <stop offset="50%" stopColor="#ffffff" stopOpacity="0.8" />
            <stop offset="100%" stopColor={tint.gold} stopOpacity="0.85" />
          </linearGradient>
        </defs>

        {/* Soft Ambient Plasma Halo */}
        <circle cx="110" cy="110" r="102" fill={`url(#plasma-${uid})`} opacity={state === 'charging' ? 0.52 : 0.28} />

        {/* Gunmetal Outer Chassis Ring */}
        <circle cx="110" cy="110" r="95" fill={`url(#gunmetal-${uid})`} stroke="#64748b" strokeWidth="2.4" />
        <circle cx="110" cy="110" r="88" fill="#060c1a" stroke={`url(#rim-${uid})`} strokeWidth="1.5" strokeOpacity="0.8" />

        {/* Inner Glowing Neon Ring beneath Copper Windings */}
        <circle
          cx="110"
          cy="110"
          r="76"
          fill="none"
          stroke={tint.core}
          strokeWidth={isMini ? '10' : '8.5'}
          opacity={state === 'charging' ? 0.96 : 0.78}
        />
        <circle cx="110" cy="110" r="76" fill="none" stroke="#ffffff" strokeWidth="2" opacity="0.72" />

        {/* 12 Metallic Copper Coil Windings */}
        <g>
          {COIL_ANGLES.map((angle, i) => (
            <g key={i} transform={`rotate(${angle} 110 110)`}>
              {/* Coil housing bracket */}
              <rect
                x="100"
                y="18"
                width="20"
                height="26"
                rx="3"
                fill={`url(#copper-${uid})`}
                stroke="#0f172a"
                strokeWidth="1.6"
              />
              {/* Fine copper wire grooves */}
              <line x1="104" y1="19" x2="104" y2="43" stroke="#451a03" strokeWidth="1.1" opacity="0.65" />
              <line x1="108" y1="19" x2="108" y2="43" stroke="#451a03" strokeWidth="1.1" opacity="0.65" />
              <line x1="112" y1="19" x2="112" y2="43" stroke="#451a03" strokeWidth="1.1" opacity="0.65" />
              <line x1="116" y1="19" x2="116" y2="43" stroke="#451a03" strokeWidth="1.1" opacity="0.65" />
              {/* Top gunmetal clamp */}
              <rect x="97" y="16" width="26" height="5" rx="1.5" fill="#334155" stroke="#94a3b8" strokeWidth="0.7" />
              {/* Inner cyan bridge segment */}
              <rect x="106" y="44" width="8" height="10" rx="1" fill="#1e293b" stroke={tint.core} strokeWidth="0.9" opacity="0.9" />
            </g>
          ))}
        </g>

        {/* Inner Gunmetal Aperture Frame */}
        <circle cx="110" cy="110" r="61" fill="#071022" stroke="#475569" strokeWidth="4" />

        {/* Rotating Segmented Reticle */}
        <g className={animationsEnabled ? tint.spinClass : ''} style={{ transformOrigin: '110px 110px' }}>
          <circle
            cx="110"
            cy="110"
            r="53"
            fill="none"
            stroke={tint.core}
            strokeWidth="2.8"
            strokeDasharray="24 12 10 12"
            strokeLinecap="round"
            opacity="0.92"
          />
          <circle
            cx="110"
            cy="110"
            r="46"
            fill="none"
            stroke="#e0fbff"
            strokeWidth="1.4"
            strokeDasharray="4 6"
            opacity="0.82"
          />
        </g>

        {/* Counter-Rotating Inner Technical Spokes */}
        <g
          className={animationsEnabled ? 'animate-orb-spin-reverse' : ''}
          style={{ transformOrigin: '110px 110px' }}
        >
          {[0, 120, 240].map((deg) => (
            <g key={deg} transform={`rotate(${deg} 110 110)`}>
              <rect x="107" y="62" width="6" height="16" rx="1" fill="#334155" stroke={tint.core} strokeWidth="0.8" />
            </g>
          ))}
        </g>

        {/* Intense White-Cyan Plasma Heart */}
        <circle cx="110" cy="110" r="39" fill={`url(#plasma-${uid})`} />
        <circle cx="110" cy="110" r="26" fill="none" stroke="#ffffff" strokeWidth="2.2" opacity="0.88" />

        {/* Subtle Honeycomb Emitter Mesh Center */}
        <g opacity="0.58" fill={tint.core}>
          {[
            [110, 110],
            [101, 110],
            [119, 110],
            [105, 102],
            [115, 102],
            [105, 118],
            [115, 118],
            [97, 102],
            [123, 102],
            [97, 118],
            [123, 118],
            [110, 95],
            [110, 125],
          ].map(([cx, cy], idx) => (
            <circle key={idx} cx={cx} cy={cy} r="2" />
          ))}
        </g>
      </svg>
    </div>
  );
}
