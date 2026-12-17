import type { JarvisFeelPhase, OrbState } from '../types/jarvis';

interface JarvisOrbProps {
  orbState: OrbState;
  phaseLabel: JarvisFeelPhase;
  activeProviderLabel?: string;
  onActivateVoice?: () => void;
  compact?: boolean;
  centered?: boolean;
  statusSubtext?: string;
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
    ringBorder: 'border-sky-400/60',
    innerRing: 'border-blue-300/60',
    coreGradient: 'from-sky-400 via-blue-500 to-indigo-700',
    haloBg: 'bg-sky-500/25',
    textAccent: 'text-sky-300',
  },
  listening: {
    label: 'Green · Listening',
    ringBorder: 'border-emerald-400/75',
    innerRing: 'border-emerald-300/75',
    coreGradient: 'from-emerald-400 via-emerald-500 to-teal-700',
    haloBg: 'bg-emerald-500/25',
    textAccent: 'text-emerald-300',
  },
  thinking: {
    label: 'Purple · Thinking',
    ringBorder: 'border-violet-400/75',
    innerRing: 'border-purple-300/75',
    coreGradient: 'from-violet-400 via-purple-500 to-indigo-700',
    haloBg: 'bg-violet-500/25',
    textAccent: 'text-violet-300',
  },
  reasoning: {
    label: 'Purple · Thinking',
    ringBorder: 'border-violet-400/75',
    innerRing: 'border-purple-300/75',
    coreGradient: 'from-violet-400 via-purple-500 to-indigo-700',
    haloBg: 'bg-violet-500/25',
    textAccent: 'text-violet-300',
  },
  responding: {
    label: 'Cyan · Responding',
    ringBorder: 'border-cyan-400/80',
    innerRing: 'border-cyan-200/80',
    coreGradient: 'from-cyan-300 via-cyan-500 to-sky-700',
    haloBg: 'bg-cyan-500/30',
    textAccent: 'text-cyan-300',
  },
  processing: {
    label: 'Orange · Processing',
    ringBorder: 'border-amber-400/70',
    innerRing: 'border-orange-300/75',
    coreGradient: 'from-amber-400 via-orange-500 to-amber-700',
    haloBg: 'bg-orange-500/25',
    textAccent: 'text-amber-300',
  },
  error: {
    label: 'Red · Error',
    ringBorder: 'border-rose-500/80',
    innerRing: 'border-red-300/80',
    coreGradient: 'from-rose-400 via-red-500 to-rose-800',
    haloBg: 'bg-rose-500/30',
    textAccent: 'text-rose-300',
  },
};

export function JarvisOrb({
  orbState,
  phaseLabel,
  activeProviderLabel,
  onActivateVoice,
  compact = false,
  centered = false,
  statusSubtext,
}: JarvisOrbProps) {
  const palette = ORB_PALETTE[orbState] ?? ORB_PALETTE.idle;
  const outerSize = compact ? 'w-14 h-14' : 'w-24 h-24 sm:w-28 sm:h-28';
  const coreSize = compact ? 'w-8 h-8' : 'w-14 h-14 sm:w-16 sm:h-16';
  const isBusy =
    orbState === 'processing' ||
    orbState === 'reasoning' ||
    orbState === 'thinking' ||
    orbState === 'responding';

  if (centered) {
    return (
      <div
        data-testid="jarvis-core-orb"
        data-orb-state={orbState}
        data-phase={phaseLabel}
        className="flex flex-col items-center text-center gap-2"
      >
        <button
          type="button"
          onClick={onActivateVoice}
          aria-label={`JARVIS Orb — ${palette.label}. Tap to activate voice input`}
          className={`relative ${outerSize} flex items-center justify-center rounded-full shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400`}
        >
          <span
            aria-hidden="true"
            className={`absolute inset-0 rounded-full blur-2xl transition-colors duration-300 ${palette.haloBg}`}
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
            <span className="w-2/5 h-2/5 rounded-full bg-white/85 blur-[1px]" />
          </span>
        </button>
        <div className="space-y-0.5">
          <p className={`text-xs font-semibold tracking-wide ${palette.textAccent}`}>
            {palette.label}
          </p>
          {statusSubtext && (
            <p className="text-[11px] text-slate-400">{statusSubtext}</p>
          )}
        </div>
      </div>
    );
  }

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
