import { useMemo } from 'react';
import { Copy, Flag, Pause, Play, RotateCcw } from 'lucide-react';
import { analyzeLapExtremes, formatStopwatchMs } from './chronosLogic';
import { soundEngine } from './soundEngine';
import type { StopwatchLap, SuiteThemeDef } from './types';

interface StopwatchPanelProps {
  theme: SuiteThemeDef;
  elapsedMs: number;
  running: boolean;
  laps: StopwatchLap[];
  onStartPause: () => void;
  onLap: () => void;
  onReset: () => void;
  onToast: (message: string) => void;
}

export function StopwatchPanel({
  theme,
  elapsedMs,
  running,
  laps,
  onStartPause,
  onLap,
  onReset,
  onToast,
}: StopwatchPanelProps) {
  const formatted = formatStopwatchMs(elapsedMs);
  const { fastestId, slowestId } = useMemo(() => analyzeLapExtremes(laps), [laps]);

  const secFraction = ((elapsedMs % 60000) / 60000);
  const radius = 122;
  const circumference = 2 * Math.PI * radius;

  const handleCopyLaps = async () => {
    if (laps.length === 0) return;
    const text = laps
      .map((l) => {
        const tag = l.id === fastestId ? ' [FASTEST]' : l.id === slowestId ? ' [SLOWEST]' : '';
        return `Lap ${String(l.index).padStart(2, '0')}  +${formatStopwatchMs(l.splitMs).full}  (Total ${formatStopwatchMs(l.totalMs).full})${tag}`;
      })
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      soundEngine.playEquals();
      onToast('Copied lap times to clipboard');
    } catch {
      onToast('Clipboard unavailable');
    }
  };

  return (
    <div className="cq-panel-enter grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <div className="lg:col-span-6 cq-glass-accent rounded-3xl p-6 sm:p-8 flex flex-col items-center gap-6">
        <div className="relative w-[240px] h-[240px] sm:w-[276px] sm:h-[276px] flex items-center justify-center">
          <svg viewBox="0 0 280 280" className="w-full h-full">
            <circle
              cx="140"
              cy="140"
              r={radius + 10}
              fill="none"
              stroke={`rgba(${theme.rgb}, 0.22)`}
              strokeWidth="1"
              strokeDasharray="4 8"
              className={running ? 'animate-orb-spin' : ''}
              style={{ transformOrigin: '140px 140px', animationDuration: '24s' }}
            />
            <circle
              cx="140"
              cy="140"
              r={radius}
              fill="none"
              stroke="rgba(148, 163, 184, 0.14)"
              strokeWidth="6"
            />
            <circle
              cx="140"
              cy="140"
              r={radius}
              fill="none"
              stroke={theme.hex}
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - secFraction)}
              transform="rotate(-90 140 140)"
              style={{ filter: `drop-shadow(0 0 10px rgba(${theme.rgb}, 0.72))` }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-mono tabular-nums text-3xl sm:text-4xl font-bold text-slate-50 tracking-tight">
              {formatted.hours !== '00' ? `${formatted.hours}:` : ''}
              {formatted.minutes}:{formatted.seconds}
            </span>
            <span
              className="mt-1 font-mono tabular-nums text-2xl font-semibold"
              style={{ color: theme.hex, textShadow: `0 0 14px rgba(${theme.rgb}, 0.45)` }}
            >
              .{formatted.centiseconds}
            </span>
            <span className="mt-2 text-[11px] text-slate-400">
              {running ? 'Running · Space to pause' : 'Ready · Space to start'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            data-testid="stopwatch-start-btn"
            onClick={() => {
              soundEngine.playToggle(!running);
              onStartPause();
            }}
            className="cq-accent-btn inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
          >
            {running ? <Pause className="w-4 h-4" aria-hidden="true" /> : <Play className="w-4 h-4" aria-hidden="true" />}
            <span>{running ? 'Pause' : elapsedMs > 0 ? 'Resume' : 'Start'}</span>
          </button>
          <button
            type="button"
            data-testid="stopwatch-lap-btn"
            onClick={() => {
              if (!running && elapsedMs === 0) return;
              soundEngine.playLap();
              onLap();
            }}
            disabled={!running && elapsedMs === 0}
            className="cq-glass inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium text-slate-200 hover:text-white disabled:opacity-40 cursor-pointer transition-colors"
          >
            <Flag className="w-4 h-4" aria-hidden="true" />
            <span>Lap</span>
          </button>
          <button
            type="button"
            data-testid="stopwatch-reset-btn"
            onClick={() => {
              soundEngine.playClick();
              onReset();
            }}
            disabled={elapsedMs === 0 && laps.length === 0}
            className="cq-glass inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      <div className="lg:col-span-6 cq-glass rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Recorded Laps</h3>
            <p className="text-xs text-slate-400">
              {laps.length === 0 ? 'Press Lap while timing to record splits' : `${laps.length} ${laps.length === 1 ? 'lap' : 'laps'} captured`}
            </p>
          </div>
          <button
            type="button"
            data-testid="stopwatch-copy-laps-btn"
            onClick={() => void handleCopyLaps()}
            disabled={laps.length === 0}
            className="cq-glass inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-200 hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Copy Laps</span>
          </button>
        </div>

        {laps.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            No laps recorded yet.
          </div>
        ) : (
          <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-800/70 pr-1">
            {laps.map((lap) => {
              const isFast = lap.id === fastestId;
              const isSlow = lap.id === slowestId;
              return (
                <div
                  key={lap.id}
                  className="py-3 flex items-center justify-between gap-3 text-sm font-mono tabular-nums"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs text-slate-400 w-10">
                      #{String(lap.index).padStart(2, '0')}
                    </span>
                    {isFast && (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-[10px] font-sans font-semibold tracking-wide">
                        FASTEST
                      </span>
                    )}
                    {isSlow && (
                      <span className="px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 text-[10px] font-sans font-semibold tracking-wide">
                        SLOWEST
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-4">
                    <span
                      className={`font-semibold ${
                        isFast ? 'text-emerald-300' : isSlow ? 'text-rose-300' : 'text-slate-100'
                      }`}
                    >
                      +{formatStopwatchMs(lap.splitMs).full}
                    </span>
                    <span className="text-xs text-slate-400 w-20 text-right">
                      {formatStopwatchMs(lap.totalMs).full}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
