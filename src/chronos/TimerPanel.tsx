import { BellOff, ChevronDown, ChevronUp, Pause, Play, RotateCcw } from 'lucide-react';
import { formatCountdownSec } from './chronosLogic';
import { soundEngine } from './soundEngine';
import type { SuiteThemeDef } from './types';

interface TimerPanelProps {
  theme: SuiteThemeDef;
  durationSec: number;
  remainingSec: number;
  running: boolean;
  finished: boolean;
  onSelectPreset: (seconds: number) => void;
  onAdjustDuration: (deltaSec: number) => void;
  onStartPause: () => void;
  onReset: () => void;
  onDismissAlert: () => void;
  /** timer-side ringtone/volume/vibration controls (independent from alarms) */
  audioSlot?: React.ReactNode;
}

const PRESETS: readonly { label: string; seconds: number }[] = [
  { label: '1m', seconds: 60 },
  { label: '5m', seconds: 300 },
  { label: '10m', seconds: 600 },
  { label: '15m', seconds: 900 },
  { label: '25m Focus', seconds: 1500 },
  { label: '45m', seconds: 2700 },
] as const;

export function TimerPanel({
  theme,
  durationSec,
  remainingSec,
  running,
  finished,
  onSelectPreset,
  onAdjustDuration,
  onStartPause,
  onReset,
  onDismissAlert,
  audioSlot,
}: TimerPanelProps) {
  const safeDuration = Math.max(1, durationSec);
  const ratio = Math.min(1, Math.max(0, remainingSec / safeDuration));
  const isUrgent = (running && remainingSec <= 10 && remainingSec > 0) || finished;
  const strokeColor = isUrgent ? '#f43f5e' : theme.hex;
  const radius = 122;
  const circumference = 2 * Math.PI * radius;

  const h = Math.floor(durationSec / 3600);
  const m = Math.floor((durationSec % 3600) / 60);
  const s = durationSec % 60;

  const etaLabel =
    remainingSec > 0
      ? new Date(Date.now() + remainingSec * 1000).toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      : '—';

  const steppers = [
    { label: 'Hours', val: h, step: 3600 },
    { label: 'Minutes', val: m, step: 60 },
    { label: 'Seconds', val: s, step: 1 },
  ];

  return (
    <div className="cq-panel-enter grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <div
        className={`lg:col-span-7 rounded-3xl p-6 sm:p-8 flex flex-col items-center gap-6 transition-all ${
          isUrgent ? 'cq-glass-accent cq-urgent-pulse border-rose-500/70' : 'cq-glass-accent'
        }`}
      >
        <div className="relative w-[240px] h-[240px] sm:w-[280px] sm:h-[280px] flex items-center justify-center">
          <svg viewBox="0 0 280 280" className="w-full h-full">
            <circle
              cx="140"
              cy="140"
              r={radius}
              fill="none"
              stroke="rgba(148, 163, 184, 0.14)"
              strokeWidth="7"
            />
            <circle
              cx="140"
              cy="140"
              r={radius}
              fill="none"
              stroke={strokeColor}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - ratio)}
              transform="rotate(-90 140 140)"
              style={{
                filter: `drop-shadow(0 0 12px ${strokeColor})`,
                transition: 'stroke-dashoffset 140ms linear, stroke 240ms ease',
              }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span
              className={`font-mono tabular-nums text-4xl sm:text-5xl font-bold tracking-tight ${
                isUrgent ? 'text-rose-300' : 'text-slate-50'
              }`}
              style={{ textShadow: `0 0 20px ${isUrgent ? 'rgba(244,63,94,0.65)' : `rgba(${theme.rgb}, 0.35)`}` }}
            >
              {formatCountdownSec(remainingSec)}
            </span>
            <p className="mt-2 text-xs font-mono tabular-nums text-slate-400">
              {finished ? 'Time complete' : `ETA ${etaLabel}`}
            </p>
            {isUrgent && !finished && (
              <p className="mt-1 text-[11px] font-semibold text-rose-400 tracking-wide">
                Final 10 seconds
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          {finished ? (
            <button
              type="button"
              data-testid="timer-dismiss-btn"
              onClick={() => {
                soundEngine.playClick();
                onDismissAlert();
              }}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold bg-rose-500 hover:bg-rose-400 text-white cursor-pointer shadow-[0_0_24px_rgba(244,63,94,0.45)]"
            >
              <BellOff className="w-4 h-4" aria-hidden="true" />
              <span>Dismiss Alert</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="timer-start-btn"
              onClick={() => {
                soundEngine.playToggle(!running);
                onStartPause();
              }}
              disabled={remainingSec <= 0 && durationSec <= 0}
              className="cq-accent-btn inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-40"
            >
              {running ? <Pause className="w-4 h-4" aria-hidden="true" /> : <Play className="w-4 h-4" aria-hidden="true" />}
              <span>{running ? 'Pause' : remainingSec < durationSec && remainingSec > 0 ? 'Resume' : 'Start'}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="timer-reset-btn"
            onClick={() => {
              soundEngine.playClick();
              onReset();
            }}
            className="cq-glass inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium text-slate-300 hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      <div className="lg:col-span-5 space-y-4">
        <div className="cq-glass rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-100">Quick Presets</h3>
          <div className="grid grid-cols-3 gap-2">
            {PRESETS.map((preset) => {
              const active = durationSec === preset.seconds && !running;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    onSelectPreset(preset.seconds);
                  }}
                  className={`px-3 py-2 rounded-xl text-xs font-medium cursor-pointer transition-all whitespace-nowrap ${
                    active ? 'text-slate-950 font-semibold' : 'cq-key-btn text-slate-200'
                  }`}
                  style={
                    active
                      ? { background: theme.hex, boxShadow: `0 0 14px rgba(${theme.rgb}, 0.4)` }
                      : undefined
                  }
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="cq-glass rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-100">Custom Duration</h3>
          <div className="grid grid-cols-3 gap-3">
            {steppers.map((item) => (
              <div
                key={item.label}
                className="rounded-xl bg-slate-950/65 border border-slate-800/80 p-2.5 flex flex-col items-center gap-1"
              >
                <button
                  type="button"
                  disabled={running}
                  onClick={() => {
                    soundEngine.playClick();
                    onAdjustDuration(item.step);
                  }}
                  aria-label={`Increase ${item.label}`}
                  className="p-1 text-slate-400 hover:text-white disabled:opacity-30 cursor-pointer"
                >
                  <ChevronUp className="w-4 h-4" aria-hidden="true" />
                </button>
                <span className="font-mono tabular-nums text-2xl font-bold text-slate-100">
                  {String(item.val).padStart(2, '0')}
                </span>
                <span className="text-[10px] text-slate-400">{item.label}</span>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => {
                    soundEngine.playClick();
                    onAdjustDuration(-item.step);
                  }}
                  aria-label={`Decrease ${item.label}`}
                  className="p-1 text-slate-400 hover:text-white disabled:opacity-30 cursor-pointer"
                >
                  <ChevronDown className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {audioSlot && (
          <div className="cq-glass rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-100">Timer Sound &amp; Vibration</h3>
            {audioSlot}
          </div>
        )}
      </div>
    </div>
  );
}
