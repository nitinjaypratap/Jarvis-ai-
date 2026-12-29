import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Compass, Maximize2, Minimize2, Orbit, RectangleHorizontal } from 'lucide-react';
import { getClockTelemetry } from './chronosLogic';
import { soundEngine } from './soundEngine';
import type { ClockFaceStyle, SuiteThemeDef } from './types';

interface ClockPanelProps {
  theme: SuiteThemeDef;
  clockFace: ClockFaceStyle;
  use24Hour: boolean;
  showMilliseconds: boolean;
  zenMode: boolean;
  onChangeClockFace: (face: ClockFaceStyle) => void;
  onToggle24Hour: () => void;
  onToggleMilliseconds: () => void;
  onToggleZenMode: () => void;
}

export function ClockPanel({
  theme,
  clockFace,
  use24Hour,
  showMilliseconds,
  zenMode,
  onChangeClockFace,
  onToggle24Hour,
  onToggleMilliseconds,
  onToggleZenMode,
}: ClockPanelProps) {
  const [now, setNow] = useState(() => new Date());
  const prevMinRef = useRef<number>(now.getMinutes());
  const [flipTick, setFlipTick] = useState(0);

  useEffect(() => {
    const intervalMs = showMilliseconds || clockFace === 'orbital' ? 40 : 250;
    const timer = window.setInterval(() => {
      const next = new Date();
      if (next.getMinutes() !== prevMinRef.current) {
        prevMinRef.current = next.getMinutes();
        setFlipTick((k) => k + 1);
      }
      setNow(next);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [showMilliseconds, clockFace]);

  const telemetry = useMemo(
    () => getClockTelemetry(now),
    // Recalculate telemetry once per second to keep 60fps smooth
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()],
  );

  const rawHours = now.getHours();
  const displayHourNum = use24Hour ? rawHours : rawHours % 12 === 0 ? 12 : rawHours % 12;
  const hh = String(displayHourNum).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  const ms = String(now.getMilliseconds()).padStart(3, '0').slice(0, 2);
  const ampm = rawHours >= 12 ? 'PM' : 'AM';
  const dateString = now.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  // Smooth orbital ring math
  const secProgress = (now.getSeconds() + now.getMilliseconds() / 1000) / 60;
  const minProgress = (now.getMinutes() + secProgress) / 60;
  const rSec = 148;
  const rMin = 126;
  const cSec = 2 * Math.PI * rSec;
  const cMin = 2 * Math.PI * rMin;
  const dotAngle = secProgress * Math.PI * 2 - Math.PI / 2;
  const dotX = 180 + rSec * Math.cos(dotAngle);
  const dotY = 180 + rSec * Math.sin(dotAngle);
  const colonVisible = now.getMilliseconds() < 560;

  const renderFace = () => {
    if (clockFace === 'orbital') {
      return (
        <div
          data-testid="clock-orbital-dial"
          className={`relative mx-auto flex items-center justify-center ${
            zenMode ? 'w-[min(86vw,440px)] h-[min(86vw,440px)]' : 'w-[280px] h-[280px] sm:w-[340px] sm:h-[340px] lg:w-[368px] lg:h-[368px]'
          }`}
        >
          {/* Breathing soft radial core glow (never washes out center digits) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-[8%] rounded-full cq-core-breathe"
            style={{
              background: `radial-gradient(circle, rgba(${theme.rgb}, 0.24) 0%, rgba(${theme.rgb}, 0.08) 44%, transparent 72%)`,
            }}
          />
          <svg
            viewBox="0 0 360 360"
            className="w-full h-full overflow-visible"
            role="img"
            aria-label={`Orbital HUD clock showing ${hh}:${mm}:${ss}`}
          >
            {/* Outer slowly rotating dashed tech ring */}
            <circle
              cx="180"
              cy="180"
              r="168"
              fill="none"
              stroke={`rgba(${theme.rgb}, 0.28)`}
              strokeWidth="1.25"
              strokeDasharray="6 10"
              className="origin-center animate-orb-spin"
              style={{ transformOrigin: '180px 180px', animationDuration: '48s' }}
            />
            {/* Counter-rotating precision tick ring */}
            <circle
              cx="180"
              cy="180"
              r="112"
              fill="none"
              stroke={`rgba(${theme.rgb}, 0.2)`}
              strokeWidth="1"
              strokeDasharray="2 11"
              className="origin-center animate-orb-spin-reverse"
              style={{ transformOrigin: '180px 180px', animationDuration: '32s' }}
            />
            {/* Track rings */}
            <circle
              cx="180"
              cy="180"
              r={rSec}
              fill="none"
              stroke="rgba(148, 163, 184, 0.14)"
              strokeWidth="3.5"
            />
            <circle
              cx="180"
              cy="180"
              r={rMin}
              fill="none"
              stroke="rgba(148, 163, 184, 0.12)"
              strokeWidth="2.5"
            />
            {/* Minutes progress arc */}
            <circle
              cx="180"
              cy="180"
              r={rMin}
              fill="none"
              stroke={theme.secondaryHex}
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={cMin}
              strokeDashoffset={cMin * (1 - minProgress)}
              transform="rotate(-90 180 180)"
              style={{ opacity: 0.78 }}
            />
            {/* Seconds progress arc */}
            <circle
              cx="180"
              cy="180"
              r={rSec}
              fill="none"
              stroke={theme.hex}
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={cSec}
              strokeDashoffset={cSec * (1 - secProgress)}
              transform="rotate(-90 180 180)"
              style={{ filter: `drop-shadow(0 0 8px rgba(${theme.rgb}, 0.85))` }}
            />
            {/* Orbiting neon dot on second ring */}
            <circle
              cx={dotX}
              cy={dotY}
              r="5.5"
              fill="#f8fafc"
              style={{ filter: `drop-shadow(0 0 10px ${theme.hex})` }}
            />
          </svg>

          {/* Center digital readout */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
            <div className="flex items-baseline justify-center font-mono tabular-nums tracking-tight text-slate-50">
              <span
                className="text-4xl sm:text-5xl lg:text-6xl font-bold"
                style={{ textShadow: `0 0 24px rgba(${theme.rgb}, 0.42)` }}
              >
                {hh}:{mm}
              </span>
              <span
                className="ml-1.5 text-lg sm:text-xl font-semibold"
                style={{ color: theme.hex }}
              >
                {ss}
              </span>
            </div>
            <div className="mt-1.5 flex items-center gap-2 text-xs font-mono tabular-nums text-slate-300">
              {showMilliseconds && (
                <span style={{ color: theme.hex }}>.{ms}</span>
              )}
              {!use24Hour && <span>{ampm}</span>}
              {(!use24Hour || showMilliseconds) && <span aria-hidden="true">·</span>}
              <span className="text-slate-400">{telemetry.utcOffsetLabel}</span>
            </div>
            <p className="mt-2 text-[11px] sm:text-xs text-slate-400 truncate max-w-[210px]">
              {now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
            </p>
          </div>
        </div>
      );
    }

    // Cyber Flip Digital
    return (
      <div
        data-testid="clock-flip-digital"
        className="flex flex-col items-center justify-center gap-4 py-4 sm:py-8"
      >
        <div className="flex items-center justify-center gap-2 sm:gap-3 lg:gap-4">
          {/* Hours card */}
          <div
            className="cq-glass-accent relative rounded-2xl px-4 sm:px-7 py-5 sm:py-8 min-w-[92px] sm:min-w-[140px] lg:min-w-[172px] text-center overflow-hidden"
          >
            <div aria-hidden="true" className="absolute inset-x-0 top-1/2 h-px bg-black/55" />
            <span
              className="relative font-mono tabular-nums text-5xl sm:text-7xl lg:text-8xl font-bold text-slate-50 leading-none"
              style={{ textShadow: `0 0 26px rgba(${theme.rgb}, 0.35)` }}
            >
              {hh}
            </span>
          </div>

          <span
            aria-hidden="true"
            className={`font-mono text-4xl sm:text-6xl font-bold transition-opacity duration-150 ${
              colonVisible ? 'opacity-100' : 'opacity-25'
            }`}
            style={{ color: theme.hex, textShadow: `0 0 18px ${theme.hex}` }}
          >
            :
          </span>

          {/* Minutes card (animated pop on minute tick) */}
          <div
            key={`min-${flipTick}`}
            className="cq-glass-accent cq-flip-pop relative rounded-2xl px-4 sm:px-7 py-5 sm:py-8 min-w-[92px] sm:min-w-[140px] lg:min-w-[172px] text-center overflow-hidden"
          >
            <div aria-hidden="true" className="absolute inset-x-0 top-1/2 h-px bg-black/55" />
            <span
              className="relative font-mono tabular-nums text-5xl sm:text-7xl lg:text-8xl font-bold text-slate-50 leading-none"
              style={{ textShadow: `0 0 26px rgba(${theme.rgb}, 0.35)` }}
            >
              {mm}
            </span>
          </div>

          {/* Seconds + optional ms */}
          <div className="flex flex-col items-center gap-1.5 pl-0.5 sm:pl-2">
            <div className="cq-glass rounded-xl px-3 sm:px-4 py-2 sm:py-3 min-w-[54px] sm:min-w-[74px] text-center relative overflow-hidden">
              <div aria-hidden="true" className="absolute inset-x-0 top-1/2 h-px bg-black/45" />
              <span
                className="relative font-mono tabular-nums text-2xl sm:text-4xl font-semibold leading-none"
                style={{ color: theme.hex }}
              >
                {ss}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-mono tabular-nums text-slate-300">
              {!use24Hour && <span>{ampm}</span>}
              {showMilliseconds && <span style={{ color: theme.hex }}>.{ms}</span>}
            </div>
          </div>
        </div>
        <p className="text-xs sm:text-sm text-slate-300 tracking-wide">{dateString}</p>
      </div>
    );
  };

  if (zenMode) {
    return (
      <div
        data-testid="clock-zen-overlay"
        onClick={() => {
          soundEngine.playToggle(false);
          onToggleZenMode();
        }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggleZenMode();
          }
        }}
        aria-label="Exit Focus Mode"
        className="fixed inset-0 z-[60] w-full max-w-[100vw] h-[100dvh] overflow-hidden flex flex-col items-center justify-center bg-[#02050d]/96 backdrop-blur-xl cursor-pointer px-4"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute w-[520px] h-[520px] rounded-full blur-[140px] opacity-20"
          style={{ background: theme.hex }}
        />
        <div className="relative z-10 flex flex-col items-center gap-6">
          {renderFace()}
          <div className="inline-flex items-center gap-2 text-xs text-slate-400">
            <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Tap anywhere or press F to exit focus mode</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="cq-panel-enter space-y-5">
      {/* Control strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl cq-glass">
          <button
            type="button"
            data-testid="clock-style-orbital"
            onClick={() => {
              soundEngine.playClick();
              onChangeClockFace('orbital');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-all ${
              clockFace === 'orbital'
                ? 'text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-white'
            }`}
            style={
              clockFace === 'orbital'
                ? { background: theme.hex, boxShadow: `0 0 18px rgba(${theme.rgb}, 0.4)` }
                : undefined
            }
          >
            <Orbit className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Orbital Dial</span>
          </button>
          <button
            type="button"
            data-testid="clock-style-flip"
            onClick={() => {
              soundEngine.playClick();
              onChangeClockFace('flip');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-all ${
              clockFace === 'flip'
                ? 'text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-white'
            }`}
            style={
              clockFace === 'flip'
                ? { background: theme.hex, boxShadow: `0 0 18px rgba(${theme.rgb}, 0.4)` }
                : undefined
            }
          >
            <RectangleHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Cyber Flip</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="clock-format-toggle"
            onClick={() => {
              soundEngine.playToggle(!use24Hour);
              onToggle24Hour();
            }}
            className="cq-glass px-3 py-1.5 rounded-lg text-xs font-mono font-medium text-slate-200 hover:text-white cursor-pointer whitespace-nowrap"
          >
            {use24Hour ? '24H' : '12H'}
          </button>
          <button
            type="button"
            data-testid="clock-ms-toggle"
            onClick={() => {
              soundEngine.playToggle(!showMilliseconds);
              onToggleMilliseconds();
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium cursor-pointer whitespace-nowrap border transition-colors ${
              showMilliseconds ? 'text-slate-950 font-semibold' : 'cq-glass text-slate-300 hover:text-white border-transparent'
            }`}
            style={
              showMilliseconds
                ? { background: theme.hex, borderColor: theme.hex }
                : undefined
            }
          >
            MS {showMilliseconds ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            data-testid="clock-zen-btn"
            onClick={() => {
              soundEngine.playToggle(true);
              onToggleZenMode();
            }}
            className="cq-accent-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap"
            title="Focus / Zen Mode (Shortcut: F)"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Focus</span>
          </button>
        </div>
      </div>

      {/* Main focal clock stage */}
      <div className="cq-glass-accent rounded-3xl p-6 sm:p-8 flex flex-col items-center justify-center min-h-[340px] sm:min-h-[410px]">
        {renderFace()}
        {clockFace === 'orbital' && (
          <p className="mt-2 text-xs sm:text-sm text-slate-300">{dateString}</p>
        )}
      </div>

      {/* Telemetry cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="cq-glass rounded-2xl p-4 sm:p-5 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Day Progress</span>
            <span className="font-mono tabular-nums font-semibold" style={{ color: theme.hex }}>
              {telemetry.dayProgressPct.toFixed(1)}%
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-900/90 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${telemetry.dayProgressPct}%`,
                background: `linear-gradient(90deg, ${theme.secondaryHex}, ${theme.hex})`,
                boxShadow: `0 0 12px rgba(${theme.rgb}, 0.65)`,
              }}
            />
          </div>
          <p className="text-[11px] text-slate-400 font-mono tabular-nums">
            {(100 - telemetry.dayProgressPct).toFixed(1)}% remaining today
          </p>
        </div>

        <div className="cq-glass rounded-2xl p-4 sm:p-5 flex items-start gap-3">
          <Compass className="w-4 h-4 mt-0.5 shrink-0" style={{ color: theme.hex }} aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-xs text-slate-400">Local Timezone</p>
            <p className="mt-1 text-sm sm:text-base font-semibold text-slate-100 truncate">
              {telemetry.timeZone}
            </p>
            <p className="text-xs font-mono tabular-nums mt-0.5" style={{ color: theme.hex }}>
              {telemetry.utcOffsetLabel}
            </p>
          </div>
        </div>

        <div className="cq-glass rounded-2xl p-4 sm:p-5 flex items-start gap-3">
          <CalendarDays className="w-4 h-4 mt-0.5 shrink-0" style={{ color: theme.hex }} aria-hidden="true" />
          <div className="flex-1 min-w-0 grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-slate-400">Week</p>
              <p className="mt-1 text-xl font-mono tabular-nums font-bold text-slate-100">
                W{String(telemetry.weekNumber).padStart(2, '0')}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Day of Year</p>
              <p className="mt-1 text-xl font-mono tabular-nums font-bold text-slate-100">
                {telemetry.dayOfYear}
                <span className="text-xs font-normal text-slate-400 ml-1">/{telemetry.daysInYear}</span>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
