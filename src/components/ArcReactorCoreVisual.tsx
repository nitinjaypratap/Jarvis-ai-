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

export type ReactorPowerMode = 'idle' | 'active' | 'processing' | 'alert';

interface ArcReactorCoreVisualProps {
  size?: 'full' | 'mini';
  state?: ArcReactorVisualState;
  showPcbBackground?: boolean;
  animationsEnabled?: boolean;
  className?: string;
}

interface StateVisualConfig {
  mode: ReactorPowerMode;
  core: string;
  coreHot: string;
  halo: string;
  haloOuter: string;
  copperGlow: string;
  ring: string;
  imgFilter: string;
  auraOpacity: number;
  ringOpacity: number;
  copperOpacity: number;
}

const STATE_CONFIG: Record<ArcReactorVisualState, StateVisualConfig> = {
  idle: {
    mode: 'idle',
    core: '#00f0ff',
    coreHot: '#e0fbff',
    halo: 'rgba(0, 224, 255, 0.50)',
    haloOuter: 'rgba(0, 112, 243, 0.22)',
    copperGlow: 'rgba(245, 158, 11, 0.28)',
    ring: '#38bdf8',
    imgFilter: 'brightness(1.03) contrast(1.08) saturate(1.06)',
    auraOpacity: 0.62,
    ringOpacity: 0.48,
    copperOpacity: 0.34,
  },
  listening: {
    mode: 'active',
    core: '#22d3ee',
    coreHot: '#ffffff',
    halo: 'rgba(0, 240, 255, 0.92)',
    haloOuter: 'rgba(14, 165, 233, 0.48)',
    copperGlow: 'rgba(251, 191, 36, 0.62)',
    ring: '#67e8f9',
    imgFilter: 'brightness(1.26) contrast(1.14) saturate(1.22)',
    auraOpacity: 0.95,
    ringOpacity: 0.96,
    copperOpacity: 0.72,
  },
  charging: {
    mode: 'active',
    core: '#67e8f9',
    coreHot: '#ffffff',
    halo: 'rgba(0, 240, 255, 0.96)',
    haloOuter: 'rgba(56, 189, 248, 0.52)',
    copperGlow: 'rgba(253, 224, 71, 0.68)',
    ring: '#a5f3fc',
    imgFilter: 'brightness(1.30) contrast(1.15) saturate(1.26)',
    auraOpacity: 1,
    ringOpacity: 1,
    copperOpacity: 0.78,
  },
  thinking: {
    mode: 'processing',
    core: '#7dd3fc',
    coreHot: '#f0f9ff',
    halo: 'rgba(56, 189, 248, 0.78)',
    haloOuter: 'rgba(99, 102, 241, 0.36)',
    copperGlow: 'rgba(251, 191, 36, 0.48)',
    ring: '#93c5fd',
    imgFilter: 'brightness(1.16) contrast(1.1) saturate(1.14)',
    auraOpacity: 0.84,
    ringOpacity: 0.82,
    copperOpacity: 0.54,
  },
  speaking: {
    mode: 'active',
    core: '#00f0ff',
    coreHot: '#ffffff',
    halo: 'rgba(0, 240, 255, 0.86)',
    haloOuter: 'rgba(14, 165, 233, 0.42)',
    copperGlow: 'rgba(251, 191, 36, 0.54)',
    ring: '#67e8f9',
    imgFilter: 'brightness(1.20) contrast(1.11) saturate(1.18)',
    auraOpacity: 0.88,
    ringOpacity: 0.88,
    copperOpacity: 0.62,
  },
  executing: {
    mode: 'processing',
    core: '#38bdf8',
    coreHot: '#fefce8',
    halo: 'rgba(0, 240, 255, 0.84)',
    haloOuter: 'rgba(245, 158, 11, 0.38)',
    copperGlow: 'rgba(253, 224, 71, 0.72)',
    ring: '#fde047',
    imgFilter: 'brightness(1.22) contrast(1.12) saturate(1.22)',
    auraOpacity: 0.9,
    ringOpacity: 0.88,
    copperOpacity: 0.76,
  },
  completed: {
    mode: 'idle',
    core: '#22d3ee',
    coreHot: '#ecfeff',
    halo: 'rgba(0, 240, 255, 0.82)',
    haloOuter: 'rgba(16, 185, 129, 0.28)',
    copperGlow: 'rgba(251, 191, 36, 0.42)',
    ring: '#67e8f9',
    imgFilter: 'brightness(1.14) contrast(1.09) saturate(1.12)',
    auraOpacity: 0.78,
    ringOpacity: 0.72,
    copperOpacity: 0.48,
  },
  error: {
    mode: 'alert',
    core: '#fb7185',
    coreHot: '#ffe4e6',
    halo: 'rgba(244, 63, 94, 0.72)',
    haloOuter: 'rgba(225, 29, 72, 0.30)',
    copperGlow: 'rgba(249, 115, 22, 0.42)',
    ring: '#fda4af',
    imgFilter: 'brightness(1.06) contrast(1.1) hue-rotate(148deg) saturate(1.2)',
    auraOpacity: 0.76,
    ringOpacity: 0.74,
    copperOpacity: 0.44,
  },
};

const COIL_ANGLES = Array.from({ length: 10 }, (_, i) => i * 36);
const SLOT_ANGLES = Array.from({ length: 30 }, (_, i) => i * 12);

const ENERGY_PARTICLES = [
  { r: 104, size: 2.6, deg: 18, color: '#e0fbff', dur: '11s', delay: '0s' },
  { r: 96, size: 2.0, deg: 94, color: '#00f0ff', dur: '14s', delay: '-3s' },
  { r: 110, size: 2.4, deg: 162, color: '#fde047', dur: '16s', delay: '-6s' },
  { r: 100, size: 1.9, deg: 230, color: '#67e8f9', dur: '12.5s', delay: '-2s' },
  { r: 108, size: 2.2, deg: 308, color: '#00f0ff', dur: '15s', delay: '-8s' },
  { r: 86, size: 1.8, deg: 58, color: '#ffffff', dur: '9.5s', delay: '-1.5s' },
  { r: 92, size: 1.7, deg: 204, color: '#fbbf24', dur: '13s', delay: '-5s' },
  { r: 102, size: 2.1, deg: 344, color: '#a5f3fc', dur: '10.5s', delay: '-4s' },
];

/**
 * Ultra-Realistic Metallic-and-Copper Iron Man Arc Reactor (Phase 1).
 *
 * Layered strictly inside its own container (pointer-events: none overlays):
 * 0. Soft blue atmospheric aura (~4.5s smooth breathe; expands on mic power-on)
 * 1. Photorealistic machined silver/gunmetal/copper CGI render (circularly feathered)
 * 2. Metallic specular sheen & warm copper coil reflection boost
 * 3. Concentric thin cyan energy rings (illuminate sequentially when mic is active)
 * 4. High-intensity central white-cyan plasma core bloom
 * 5. Subtle orbiting energy particles (never rotate the metallic chassis itself)
 * 6. Detailed multi-layered SVG fallback (metallic housing, 10 wound copper coils, 30 radial slots)
 */
export function ArcReactorCoreVisual({
  size = 'full',
  state = 'idle',
  animationsEnabled = true,
  className = '',
}: ArcReactorCoreVisualProps) {
  const uid = useId().replace(/:/g, '');
  const [imgFailed, setImgFailed] = useState(false);
  const cfg = STATE_CONFIG[state];
  const isMini = size === 'mini';
  const isPowerOn = cfg.mode === 'active';
  const isProcessing = cfg.mode === 'processing';

  return (
    <div
      aria-hidden="true"
      data-reactor-mode={cfg.mode}
      data-reactor-state={state}
      className={`relative flex items-center justify-center select-none ${
        isMini ? 'w-12 h-12 sm:w-14 sm:h-14' : 'w-full h-full'
      } ${className}`}
    >
      {/* Layer 0: Soft Blue Atmospheric Glow (strictly bounded inside reactor container) */}
      <div
        className={`pointer-events-none absolute -inset-[10%] rounded-full blur-2xl transition-all duration-500 ${
          animationsEnabled
            ? isPowerOn
              ? 'jarvis-aura-charge'
              : 'jarvis-aura-breathe'
            : ''
        }`}
        style={{
          background: `radial-gradient(circle, ${cfg.halo} 0%, ${cfg.haloOuter} 44%, transparent 72%)`,
          opacity: isMini ? cfg.auraOpacity * 0.72 : cfg.auraOpacity,
        }}
      />

      {/* Layer 1–5: Photorealistic Reactor Housing + Precision Lighting Layers */}
      <div
        className={`relative w-full h-full rounded-full flex items-center justify-center transition-all duration-500 ${
          !isMini && animationsEnabled && cfg.mode === 'idle' ? 'jarvis-reactor-breathe' : ''
        }`}
        style={{
          filter: `drop-shadow(0 0 ${isMini ? '10px' : isPowerOn ? '32px' : '20px'} ${cfg.halo})`,
        }}
      >
        {!imgFailed ? (
          <img
            src={ARC_REACTOR_IMAGE_URL}
            alt="Metallic silver and copper Arc Reactor core"
            draggable={false}
            onError={() => setImgFailed(true)}
            className="w-full h-full rounded-full object-contain pointer-events-none transition-[filter,transform] duration-500"
            style={{
              filter: cfg.imgFilter,
              transform: isPowerOn ? 'scale(1.035)' : 'scale(1.02)',
              WebkitMaskImage:
                'radial-gradient(circle at 50% 50%, #000 58%, rgba(0,0,0,0.92) 66%, transparent 72%)',
              maskImage:
                'radial-gradient(circle at 50% 50%, #000 58%, rgba(0,0,0,0.92) 66%, transparent 72%)',
            }}
          />
        ) : (
          /* High-Detail Layered Metallic Silver + Gunmetal + Wound Copper SVG Fallback */
          <svg
            viewBox="0 0 240 240"
            className="w-full h-full pointer-events-none"
          >
            <defs>
              <radialGradient id={`silverShell-${uid}`} cx="38%" cy="32%" r="68%">
                <stop offset="0%" stopColor="#cbd5e1" />
                <stop offset="28%" stopColor="#64748b" />
                <stop offset="68%" stopColor="#1e293b" />
                <stop offset="100%" stopColor="#090f1a" />
              </radialGradient>
              <linearGradient id={`gunmetal-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#475569" />
                <stop offset="50%" stopColor="#0f172a" />
                <stop offset="100%" stopColor="#334155" />
              </linearGradient>
              <linearGradient id={`copperBlock-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#f59e0b" />
                <stop offset="26%" stopColor="#b45309" />
                <stop offset="54%" stopColor="#fbbf24" />
                <stop offset="78%" stopColor="#92400e" />
                <stop offset="100%" stopColor="#451a03" />
              </linearGradient>
              <radialGradient id={`corePlasma-${uid}`} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="26%" stopColor={cfg.coreHot} />
                <stop offset="58%" stopColor={cfg.core} />
                <stop offset="100%" stopColor="#0369a1" stopOpacity="0" />
              </radialGradient>
            </defs>
            {/* Outer thick metallic silver housing */}
            <circle cx="120" cy="120" r="108" fill={`url(#silverShell-${uid})`} stroke="#94a3b8" strokeWidth="2.5" />
            <circle cx="120" cy="120" r="99" fill={`url(#gunmetal-${uid})`} stroke="#334155" strokeWidth="1.5" />
            {/* Dark gunmetal track */}
            <circle cx="120" cy="120" r="88" fill="#070d18" stroke="#64748b" strokeWidth="2" />
            {/* 10 wound copper electromagnetic coil blocks */}
            {COIL_ANGLES.map((angle, i) => (
              <g key={`c-${i}`} transform={`rotate(${angle} 120 120)`}>
                <rect
                  x="105"
                  y="19"
                  width="30"
                  height="26"
                  rx="3.5"
                  fill={`url(#copperBlock-${uid})`}
                  stroke="#0f172a"
                  strokeWidth="1.8"
                />
                {/* Individual copper wire windings */}
                {[109, 113, 117, 121, 125, 129, 133].map((wx) => (
                  <line
                    key={wx}
                    x1={wx}
                    y1="21"
                    x2={wx}
                    y2="43"
                    stroke="#fef3c7"
                    strokeOpacity="0.45"
                    strokeWidth="1"
                  />
                ))}
                {/* Steel clamp lug */}
                <rect x="115" y="13" width="10" height="8" rx="1.5" fill="#94a3b8" stroke="#1e293b" strokeWidth="1" />
              </g>
            ))}
            {/* Inner mechanical silver rings + 30 radial slots */}
            <circle cx="120" cy="120" r="68" fill="#0a1628" stroke="#cbd5e1" strokeWidth="3.5" />
            <circle cx="120" cy="120" r="61" fill="#030914" stroke={cfg.core} strokeWidth="2.5" opacity="0.9" />
            {SLOT_ANGLES.map((angle, i) => (
              <line
                key={`s-${i}`}
                x1="120"
                y1="56"
                x2="120"
                y2="65"
                stroke="#94a3b8"
                strokeWidth="1.5"
                transform={`rotate(${angle} 120 120)`}
              />
            ))}
            <circle cx="120" cy="120" r="46" fill={`url(#corePlasma-${uid})`} />
            <circle cx="120" cy="120" r="24" fill="#ffffff" opacity="0.94" />
          </svg>
        )}

        {/* Layer 2: Copper Coil Reflection Boost + Silver Specular Rim (stays visible even at idle) */}
        {!isMini && (
          <div
            className={`pointer-events-none absolute inset-[8%] rounded-full transition-opacity duration-500 ${
              animationsEnabled
                ? isPowerOn
                  ? 'jarvis-copper-charge'
                  : 'jarvis-copper-breathe'
                : ''
            }`}
            style={{
              background: `radial-gradient(circle, transparent 42%, ${cfg.copperGlow} 58%, transparent 74%)`,
              mixBlendMode: 'screen',
              opacity: cfg.copperOpacity,
            }}
          />
        )}

        {/* Layer 3: Concentric Thin Cyan Energy Rings (sequential illumination on mic power-on) */}
        <svg
          viewBox="0 0 240 240"
          className="pointer-events-none absolute inset-0 w-full h-full"
          style={{ mixBlendMode: 'screen' }}
        >
          {/* Ring 1 — Inner plasma containment ring (ignites first) */}
          <circle
            cx="120"
            cy="120"
            r="46"
            fill="none"
            stroke={cfg.coreHot}
            strokeWidth={isMini ? '2.4' : isPowerOn ? '2.4' : '1.4'}
            strokeOpacity={cfg.ringOpacity}
            className={
              animationsEnabled
                ? isPowerOn || isProcessing
                  ? 'jarvis-ring-ignite'
                  : 'jarvis-ring-breathe'
                : ''
            }
            style={{ animationDelay: isPowerOn ? '0ms' : '0s' }}
          />
          {/* Ring 2 — Mid mechanical divider energy ring (ignites 2nd) */}
          <circle
            cx="120"
            cy="120"
            r="72"
            fill="none"
            stroke={cfg.core}
            strokeWidth={isMini ? '2' : isPowerOn ? '2' : '1.1'}
            strokeDasharray="18 8 6 8"
            strokeLinecap="round"
            strokeOpacity={cfg.ringOpacity * 0.85}
            className={
              animationsEnabled
                ? isPowerOn || isProcessing
                  ? 'jarvis-ring-ignite'
                  : 'jarvis-ring-breathe'
                : ''
            }
            style={{ animationDelay: isPowerOn ? '160ms' : '0.45s' }}
          />
          {/* Ring 3 — Outer silver housing containment ring (ignites 3rd) */}
          <circle
            cx="120"
            cy="120"
            r="98"
            fill="none"
            stroke={cfg.ring}
            strokeWidth={isMini ? '2.2' : isPowerOn ? '2.2' : '1.1'}
            strokeDasharray={isPowerOn ? '42 12 18 12' : '30 16'}
            strokeLinecap="round"
            strokeOpacity={cfg.ringOpacity * 0.78}
            className={
              animationsEnabled
                ? isPowerOn || isProcessing
                  ? 'jarvis-ring-ignite'
                  : 'jarvis-ring-breathe'
                : ''
            }
            style={{ animationDelay: isPowerOn ? '320ms' : '0.9s' }}
          />
          {/* Ring 4 — Hairline outer atmospheric rim (ignites 4th on power-on) */}
          {!isMini && (
            <circle
              cx="120"
              cy="120"
              r="112"
              fill="none"
              stroke={cfg.core}
              strokeWidth={isPowerOn ? '1.6' : '0.9'}
              strokeOpacity={isPowerOn ? 0.78 : 0.28}
              className={
                animationsEnabled
                  ? isPowerOn
                    ? 'jarvis-ring-ignite'
                    : 'jarvis-ring-breathe'
                  : ''
              }
              style={{ animationDelay: isPowerOn ? '460ms' : '1.35s' }}
            />
          )}
          {/* Delicate slow metallic sheen arc along inner edge (does NOT rotate the reactor!) */}
          {!isMini && (
            <circle
              cx="120"
              cy="120"
              r="60"
              fill="none"
              stroke="#e0fbff"
              strokeWidth="1.2"
              strokeDasharray="24 352"
              strokeLinecap="round"
              strokeOpacity={isPowerOn ? 0.85 : 0.35}
              className={animationsEnabled ? (isPowerOn ? 'jarvis-sheen-fast' : 'jarvis-sheen-slow') : ''}
            />
          )}
        </svg>

        {/* Layer 4: Central White-Cyan Energy Core Bloom (strictly centered on honeycomb core) */}
        <div
          className={`pointer-events-none absolute w-[36%] h-[36%] rounded-full transition-all duration-500 ${
            animationsEnabled
              ? isPowerOn
                ? 'jarvis-core-charge'
                : isProcessing
                  ? 'jarvis-core-pulse'
                  : 'jarvis-core-breathe'
              : ''
          }`}
          style={{
            background: `radial-gradient(circle, #ffffff 0%, ${cfg.coreHot} 26%, ${cfg.core} 58%, transparent 80%)`,
            mixBlendMode: 'screen',
            opacity: isMini ? 0.72 : isPowerOn ? 0.96 : 0.62,
          }}
        />

        {/* Layer 5: Subtle Orbiting Energy Particles (contained inside reactor bounds) */}
        {!isMini && (
          <svg
            viewBox="0 0 240 240"
            className="pointer-events-none absolute inset-0 w-full h-full overflow-visible"
            aria-hidden="true"
          >
            {ENERGY_PARTICLES.map((p, idx) => {
              const rad = (p.deg * Math.PI) / 180;
              const cx = 120 + p.r * Math.cos(rad);
              const cy = 120 + p.r * Math.sin(rad);
              return (
                <g
                  key={idx}
                  className={animationsEnabled ? 'jarvis-particle-orbit' : ''}
                  style={{
                    transformOrigin: '120px 120px',
                    animationDuration: isPowerOn ? `${parseFloat(p.dur) * 0.45}s` : p.dur,
                    animationDelay: p.delay,
                  }}
                >
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isPowerOn ? p.size * 1.25 : p.size}
                    fill={p.color}
                    opacity={isPowerOn ? 0.92 : 0.62}
                    style={{ filter: `drop-shadow(0 0 4px ${p.color})` }}
                  />
                </g>
              );
            })}
          </svg>
        )}
      </div>
    </div>
  );
}
