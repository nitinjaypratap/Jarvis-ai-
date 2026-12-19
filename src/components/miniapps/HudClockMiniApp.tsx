import { useEffect, useRef, useState } from 'react';
import { BellRing, Flag, Pause, Play, RotateCcw, Timer } from 'lucide-react';
import { speakNativeOrWeb } from '../../lib/nativeBridge';

function playTimerChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.22);
      gain.gain.setValueAtTime(0.18, ctx.currentTime + i * 0.22);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.22 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.22);
      osc.stop(ctx.currentTime + i * 0.22 + 0.5);
    });
    setTimeout(() => void ctx.close().catch(() => undefined), 1500);
  } catch {
    // Ignore audio errors
  }
}

function formatMs(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const centi = Math.floor((ms % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centi).padStart(2, '0')}`;
}

export function HudClockMiniApp() {
  const [tab, setTab] = useState<'clock' | 'stopwatch' | 'timer'>('clock');
  const [now, setNow] = useState(() => new Date());

  // Stopwatch state
  const [swRunning, setSwRunning] = useState(false);
  const [swElapsedMs, setSwElapsedMs] = useState(0);
  const [laps, setLaps] = useState<string[]>([]);
  const swStartRef = useRef<number>(0);

  // Countdown timer state
  const [timerMinInput, setTimerMinInput] = useState('5');
  const [timerSecInput, setTimerSecInput] = useState('0');
  const [timerRemainingSec, setTimerRemainingSec] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerDone, setTimerDone] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!swRunning) return;
    swStartRef.current = performance.now() - swElapsedMs;
    const id = setInterval(() => {
      setSwElapsedMs(performance.now() - swStartRef.current);
    }, 30);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swRunning]);

  useEffect(() => {
    if (!timerRunning || timerRemainingSec <= 0) return;
    const id = setInterval(() => {
      setTimerRemainingSec((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          setTimerDone(true);
          playTimerChime();
          speakNativeOrWeb('HUD countdown timer complete.', true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning, timerRemainingSec]);

  const secDeg = now.getSeconds() * 6;
  const minDeg = now.getMinutes() * 6 + now.getSeconds() * 0.1;
  const hrDeg = (now.getHours() % 12) * 30 + now.getMinutes() * 0.5;

  const startCountdown = (totalSec: number) => {
    if (totalSec <= 0) return;
    setTimerDone(false);
    setTimerRemainingSec(totalSec);
    setTimerRunning(true);
  };

  return (
    <section
      data-testid="hud-clock-miniapp"
      className="glass-panel rounded-xl p-5 space-y-5 border border-sky-400/30"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-100">HUD Clock Mini-App</h2>
          <p className="text-xs text-slate-400">Analog/Digital time, lap stopwatch, and countdown alarm.</p>
        </div>
        <div className="flex items-center gap-1.5 bg-slate-950/80 p-1 rounded-lg border border-slate-800">
          {(['clock', 'stopwatch', 'timer'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md capitalize cursor-pointer ${
                tab === t ? 'bg-sky-400 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {tab === 'clock' && (
        <div className="flex flex-col sm:flex-row items-center justify-center gap-8 py-4">
          <svg viewBox="0 0 180 180" className="w-44 h-44 shrink-0" aria-label="Analog Clock">
            <circle cx="90" cy="90" r="82" fill="#020617" stroke="#38BDF8" strokeWidth="3" />
            <circle cx="90" cy="90" r="74" fill="none" stroke="#1E293B" strokeWidth="1.5" strokeDasharray="3 5" />
            {Array.from({ length: 12 }).map((_, i) => {
              const ang = (i * 30 * Math.PI) / 180;
              const x1 = 90 + Math.sin(ang) * 64;
              const y1 = 90 - Math.cos(ang) * 64;
              const x2 = 90 + Math.sin(ang) * 73;
              const y2 = 90 - Math.cos(ang) * 73;
              return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#94A3B8" strokeWidth={i % 3 === 0 ? 3 : 1.5} />;
            })}
            <line
              x1="90"
              y1="90"
              x2="90"
              y2="46"
              stroke="#F8FAFC"
              strokeWidth="4"
              strokeLinecap="round"
              transform={`rotate(${hrDeg} 90 90)`}
            />
            <line
              x1="90"
              y1="90"
              x2="90"
              y2="30"
              stroke="#38BDF8"
              strokeWidth="3"
              strokeLinecap="round"
              transform={`rotate(${minDeg} 90 90)`}
            />
            <line
              x1="90"
              y1="98"
              x2="90"
              y2="22"
              stroke="#22D3EE"
              strokeWidth="1.8"
              strokeLinecap="round"
              transform={`rotate(${secDeg} 90 90)`}
            />
            <circle cx="90" cy="90" r="4.5" fill="#38BDF8" />
          </svg>
          <div className="text-center sm:text-left space-y-2">
            <p className="font-mono text-4xl sm:text-5xl font-bold text-slate-100 tabular-nums tracking-tight">
              {now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </p>
            <p className="text-sm text-sky-300 font-medium">
              {now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
            </p>
          </div>
        </div>
      )}

      {tab === 'stopwatch' && (
        <div className="space-y-4 py-2">
          <p className="font-mono text-4xl sm:text-5xl font-bold text-center text-cyan-300 tabular-nums">
            {formatMs(swElapsedMs)}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => setSwRunning((r) => !r)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
            >
              {swRunning ? <Pause className="w-4 h-4" aria-hidden="true" /> : <Play className="w-4 h-4" aria-hidden="true" />}
              {swRunning ? 'Pause' : 'Start'}
            </button>
            <button
              type="button"
              onClick={() => setLaps((prev) => [formatMs(swElapsedMs), ...prev])}
              disabled={swElapsedMs === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-200 bg-slate-900 border border-slate-700 hover:border-sky-400/40 rounded-lg disabled:opacity-40 cursor-pointer"
            >
              <Flag className="w-4 h-4 text-cyan-300" aria-hidden="true" />
              Lap
            </button>
            <button
              type="button"
              onClick={() => {
                setSwRunning(false);
                setSwElapsedMs(0);
                setLaps([]);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-200 bg-slate-900 border border-slate-700 hover:border-rose-400/40 rounded-lg cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              Reset
            </button>
          </div>
          {laps.length > 0 && (
            <ul className="max-h-40 overflow-y-auto divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-950/70">
              {laps.map((lap, idx) => (
                <li key={`${lap}-${idx}`} className="px-4 py-2 flex items-center justify-between text-xs font-mono">
                  <span className="text-slate-400">Lap #{laps.length - idx}</span>
                  <span className="text-slate-100 tabular-nums">{lap}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'timer' && (
        <div className="space-y-4 py-2">
          <div className="flex flex-col items-center gap-2">
            <p className={`font-mono text-4xl sm:text-5xl font-bold tabular-nums ${timerDone ? 'text-amber-300' : 'text-sky-300'}`}>
              {String(Math.floor(timerRemainingSec / 60)).padStart(2, '0')}:
              {String(timerRemainingSec % 60).padStart(2, '0')}
            </p>
            {timerDone && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <BellRing className="w-4 h-4" aria-hidden="true" />
                Timer finished!
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            {[
              { label: '1 min', sec: 60 },
              { label: '5 min', sec: 300 },
              { label: '15 min', sec: 900 },
              { label: '25 min', sec: 1500 },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => startCountdown(p.sec)}
                className="px-3 py-1.5 text-xs font-medium text-cyan-200 bg-slate-900 border border-slate-700 hover:border-sky-400/50 rounded-lg cursor-pointer"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <input
              type="number"
              min={0}
              max={180}
              aria-label="Timer minutes"
              value={timerMinInput}
              onChange={(e) => setTimerMinInput(e.target.value)}
              className="w-20 px-2.5 py-2 text-xs font-mono text-center text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
            />
            <span className="text-xs text-slate-400">min</span>
            <input
              type="number"
              min={0}
              max={59}
              aria-label="Timer seconds"
              value={timerSecInput}
              onChange={(e) => setTimerSecInput(e.target.value)}
              className="w-20 px-2.5 py-2 text-xs font-mono text-center text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
            />
            <span className="text-xs text-slate-400">sec</span>
            <button
              type="button"
              onClick={() =>
                startCountdown(
                  Math.max(0, Number(timerMinInput) || 0) * 60 +
                    Math.max(0, Number(timerSecInput) || 0),
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
            >
              <Timer className="w-4 h-4" aria-hidden="true" />
              Start
            </button>
            <button
              type="button"
              onClick={() => setTimerRunning((r) => !r)}
              disabled={timerRemainingSec === 0}
              className="px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900 border border-slate-700 rounded-lg disabled:opacity-40 cursor-pointer"
            >
              {timerRunning ? 'Pause' : 'Resume'}
            </button>
            <button
              type="button"
              onClick={() => {
                setTimerRunning(false);
                setTimerRemainingSec(0);
                setTimerDone(false);
              }}
              className="px-3 py-2 text-xs font-medium text-slate-300 bg-slate-900 border border-slate-700 rounded-lg cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
