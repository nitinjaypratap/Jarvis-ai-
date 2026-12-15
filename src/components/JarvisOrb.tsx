import type { JarvisFeelPhase, OrbState } from '../types/jarvis';

interface JarvisOrbProps {
  orbState: OrbState;
  phaseLabel: JarvisFeelPhase;
  activeProviderLabel?: string;
  onActivateVoice?: () => void;
  compact?: boolean;
}

const ORB_PALETTE: Record<
  OrbState,
  {
    label: string;
    ringBorder: string;
    innerRing: string;
    coreGradient: string;
    haloBg: string;
    textAccent: string;
  }
> = {
  idle: {
    label: 'Blue · Idle',
    ringBorder: 'border-sky-400/50',
    innerRing: 'border-cyan-300/60',
    coreGradient: 'from-sky-400 via-sky-500 to-blue-700',
    haloBg: 'bg-sky-500/20',
    textAccent: 'text-sky-300',
  },
  listening: {
    label: 'Green · Listening',
    ringBorder: 'border-emerald-400/70',
    innerRing: 'border-emerald-300/70',
    coreGradient: 'from-emerald-400 via-emerald-500 to-teal-700',
    haloBg: 'bg-emerald-500/25',
    textAccent: 'text-emerald-300',
  },
  processing: {
    label: 'Orange · Processing',
    ringBorder: 'border-amber-400/70',
    innerRing: 'border-orange-300/75',
    coreGradient: 'from-amber-400 via-orange-500 to-amber-700',
    haloBg: 'bg-orange-500/25',
    textAccent: 'text-amber-300',
  },
  reasoning: {
    label: 'Purple · Reasoning',
    ringBorder: 'border-violet-400/70',
    innerRing: 'border-purple-300/75',
    coreGradient: 'from-violet-400 via-purple-500 to-indigo-700',
    haloBg: 'bg-violet-500/25',
    textAccent: 'text-violet-300',
  },
  error: {
    label: 'Red · Error',
    ringBorder: 'border-rose-500/75',
    innerRing: 'border-red-300/75',
    coreGradient: 'from-rose-400 via-red-500 to-rose-800',
    haloBg: 'bg-rose-500/25',
    textAccent: 'text-rose-300',
  },
};

export function JarvisOrb({
  orbState,
  phaseLabel,
  activeProviderLabel,
  onActivateVoice,
  compact = false,
}: JarvisOrbProps) {
  const palette = ORB_PALETTE[orbState];
  const outerSize = compact ? 'w-16 h-16' : 'w-28 h-28 sm:w-32 sm:h-32';
  const coreSize = compact ? 'w-9 h-9' : 'w-16 h-16 sm:w-18 sm:h-18';
  const isBusy = orbState === 'processing' || orbState === 'reasoning';

  return (
    <div
      data-testid="jarvis-core-orb"
      data-orb-state={orbState}
      data-phase={phaseLabel}
      className="flex items-center gap-3.5 sm:gap-5 sm:shrink-0 min-w-0"
    >
      <button
        type="button"
        onClick={onActivateVoice}
        aria-label={`JARVIS Core Orb — State ${palette.label}, Phase ${phaseLabel}. Activate voice command`}
        className={`relative ${outerSize} flex items-center justify-center rounded-full shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400`}
      >
        <span
          aria-hidden="true"
          className={`absolute inset-0 rounded-full blur-xl transition-colors duration-300 ${palette.haloBg}`}
        />

        {(orbState === 'listening' || isBusy) && (
          <span
            aria-hidden="true"
            className={`absolute inset-0 rounded-full border ${palette.ringBorder} animate-orb-ripple`}
          />
        )}

        <span
          aria-hidden="true"
          className={`absolute inset-1 rounded-full border border-dashed ${palette.ringBorder} ${
            isBusy ? 'animate-orb-spin-fast' : 'animate-orb-spin'
          }`}
        />

        <span
          aria-hidden="true"
          className={`absolute inset-3 rounded-full border ${palette.innerRing} animate-orb-spin-reverse`}
        />

        <span
          aria-hidden="true"
          className={`relative ${coreSize} rounded-full bg-gradient-to-br ${palette.coreGradient} shadow-lg animate-orb-breathe flex items-center justify-center`}
        >
          <span className="w-2/5 h-2/5 rounded-full bg-white/80 blur-[1px]" />
        </span>
      </button>

      {!compact && (
        <div className="min-w-0 sm:min-w-[195px] space-y-1">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:whitespace-nowrap text-xs text-slate-400">
            <span className={`font-semibold ${palette.textAccent}`}>{phaseLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{palette.label}</span>
          </div>
          <p className="text-sm font-medium text-slate-100 sm:whitespace-nowrap leading-snug">
            Tap Core Orb or say &ldquo;Hey Jarvis&rdquo;
          </p>
          {activeProviderLabel && (
            <p className="text-xs text-slate-400 sm:whitespace-nowrap">
              Active Brain: <span className="text-slate-200">{activeProviderLabel}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
