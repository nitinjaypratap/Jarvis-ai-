import { useId, useMemo, useState } from 'react';
import {
  DEFAULT_SHARED_ANIMATION_SETTINGS,
  resolveTagColors,
  type SharedAnimationSettings,
} from '../utils/animationTagRegistry';
import type { CrownStyleId } from '../utils/decryptText';
import { AnimatedTextTag } from './AnimatedTextTag';

interface AnimatedOperatorIdentityProps {
  operatorTitle: string;
  operatorName: string;
  sharedAnimation?: SharedAnimationSettings;
  crownStyle?: CrownStyleId;
  animationsEnabled?: boolean;
  replayTrigger?: number;
  compact?: boolean;
  showHorizonFlare?: boolean;
  periodLabel?: string;
  videoElement?: HTMLVideoElement | null;
  videoTextureActive?: boolean;
  onClickName?: () => void;
  testId?: string;
}

const CROWN_PALETTES: Record<
  Exclude<CrownStyleId, 'none'>,
  {
    stop1: string;
    stop2: string;
    stop3: string;
    gemSide: string;
    gemCenter: string;
    glow: string;
  }
> = {
  royal_gold: {
    stop1: '#ffd700',
    stop2: '#fff3a1',
    stop3: '#f59e0b',
    gemSide: '#fde047',
    gemCenter: '#ffd700',
    glow: 'drop-shadow(0 0 12px rgba(255,215,0,0.78)) drop-shadow(0 0 22px rgba(245,158,11,0.45))',
  },
  cyber_cyan: {
    stop1: '#00f0ff',
    stop2: '#bae6fd',
    stop3: '#0070f3',
    gemSide: '#00f0ff',
    gemCenter: '#e0f2fe',
    glow: 'drop-shadow(0 0 12px rgba(0,240,255,0.85)) drop-shadow(0 0 24px rgba(0,112,243,0.55))',
  },
  neon_purple: {
    stop1: '#c084fc',
    stop2: '#f0abfc',
    stop3: '#00f0ff',
    gemSide: '#00f0ff',
    gemCenter: '#c084fc',
    glow: 'drop-shadow(0 0 12px rgba(168,85,247,0.85)) drop-shadow(0 0 24px rgba(0,240,255,0.45))',
  },
};

export function AnimatedOperatorIdentity({
  operatorTitle,
  operatorName,
  sharedAnimation = DEFAULT_SHARED_ANIMATION_SETTINGS,
  crownStyle = 'royal_gold',
  animationsEnabled = true,
  replayTrigger = 0,
  compact = false,
  showHorizonFlare = true,
  periodLabel,
  videoElement = null,
  videoTextureActive = false,
  onClickName,
  testId = 'boss-decrypt-name',
}: AnimatedOperatorIdentityProps) {
  const gradId = useId().replace(/:/g, '');
  const fullLabel = useMemo(() => {
    const t = operatorTitle.trim();
    const n = operatorName.trim() || 'Nitinjay Pratap';
    return t ? `${t} ${n}` : n;
  }, [operatorTitle, operatorName]);

  const [localReplay, setLocalReplay] = useState(0);
  const colors = useMemo(() => resolveTagColors(sharedAnimation), [sharedAnimation]);

  const effectiveSettings: SharedAnimationSettings = useMemo(
    () => ({
      ...sharedAnimation,
      animationsEnabled: animationsEnabled && sharedAnimation.animationsEnabled,
    }),
    [sharedAnimation, animationsEnabled],
  );

  const crownPalette =
    crownStyle === 'none' ? null : CROWN_PALETTES[crownStyle] ?? CROWN_PALETTES.royal_gold;

  return (
    <div
      className="flex flex-col items-center text-center max-w-full"
      data-animation-style={effectiveSettings.tagId}
      data-animation-speed={effectiveSettings.speedMultiplier}
      data-crown-style={crownStyle}
    >
      {/* Floating Crown Icon (Hidden cleanly when crownStyle === 'none') */}
      {crownPalette && (
        <svg
          aria-hidden="true"
          data-testid="operator-crown-svg"
          viewBox="0 0 64 44"
          style={{ filter: crownPalette.glow }}
          className={`${compact ? 'w-8 h-5.5 mb-0.5' : 'w-12 h-9 sm:w-14 sm:h-10 mb-1'} animate-crown-float`}
        >
          <defs>
            <linearGradient id={`crown-${gradId}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={crownPalette.stop1} />
              <stop offset="52%" stopColor={crownPalette.stop2} />
              <stop offset="100%" stopColor={crownPalette.stop3} />
            </linearGradient>
          </defs>
          <path
            d="M8 34 L5 13 L20 22 L32 6 L44 22 L59 13 L56 34 Z"
            fill={`url(#crown-${gradId})`}
            fillOpacity="0.24"
            stroke={`url(#crown-${gradId})`}
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <rect
            x="9"
            y="34"
            width="46"
            height="4.5"
            rx="2.2"
            fill={`url(#crown-${gradId})`}
            opacity="0.94"
          />
          <circle cx="5" cy="11.5" r="2.8" fill={crownPalette.gemSide} />
          <circle cx="32" cy="5" r="3.2" fill={crownPalette.gemCenter} />
          <circle cx="59" cy="11.5" r="2.8" fill={crownPalette.gemSide} />
        </svg>
      )}

      {periodLabel && (
        <p
          data-testid="operator-greeting-line"
          className={`${
            compact ? 'text-[11px] sm:text-xs' : 'text-xs sm:text-sm'
          } font-display font-bold uppercase tracking-[0.22em] text-slate-100 drop-shadow-[0_2px_10px_rgba(0,112,243,0.55)]`}
        >
          {periodLabel.toUpperCase()}, BOSS.
        </p>
      )}

      {/* Animated Operator Name Display — ONE glowing gold title by default when royal_gold */}
      <h1
        data-testid={testId}
        title="Tap to replay animation"
        onClick={() => {
          setLocalReplay((k) => k + 1);
          onClickName?.();
        }}
        className={`${compact ? 'mt-0.5' : 'mt-1'} inline-flex items-center justify-center flex-wrap max-w-full font-display font-extrabold uppercase tracking-tight leading-tight cursor-pointer select-none break-words`}
        style={{
          fontSize: compact ? 'clamp(1.22rem, 4.6vw, 1.9rem)' : 'clamp(1.6rem, 4.5vw, 3rem)',
        }}
      >
        {crownStyle === 'royal_gold' && !videoTextureActive ? (
          <span data-testid={`${testId}-tag`} className="jarvis-gold-title">
            {fullLabel.toUpperCase()}
          </span>
        ) : (
          <AnimatedTextTag
            text={fullLabel}
            target="operator_name"
            settings={effectiveSettings}
            replayKey={replayTrigger + localReplay}
            videoElement={videoElement}
            videoTextureActive={videoTextureActive}
            testId={`${testId}-tag`}
          />
        )}
      </h1>

      {showHorizonFlare && (
        <div
          aria-hidden="true"
          className={`${compact ? 'mt-1 w-28' : 'mt-2.5 w-48 sm:w-72'} max-w-[85%] h-[1.5px] rounded-full`}
          style={{
            background:
              crownStyle === 'royal_gold'
                ? 'linear-gradient(to right, transparent, rgba(255,215,0,0.85), rgba(0,240,255,0.65), transparent)'
                : `linear-gradient(to right, transparent, ${colors.c1}, transparent)`,
            boxShadow:
              crownStyle === 'royal_gold'
                ? '0 0 12px rgba(255,215,0,0.65)'
                : `0 0 16px ${colors.glow}cc`,
          }}
        />
      )}
    </div>
  );
}
