import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlarmClock,
  BellRing,
  Calculator,
  CalendarClock,
  Clock,
  Globe2,
  Home,
  Sparkles,
  Timer,
  Volume2,
  VolumeX,
  Watch,
} from 'lucide-react';
import { AlarmsPanel } from './AlarmsPanel';
import { ClockPanel } from './ClockPanel';
import { FocusLockOverlay } from './FocusLockOverlay';
import { HolographicBackdrop } from './HolographicBackdrop';
import { QuantumCalcModule } from './QuantumCalcModule';
import { SchedulePanel } from './SchedulePanel';
import { StopwatchPanel } from './StopwatchPanel';
import { TimerPanel } from './TimerPanel';
import { WorldClockPanel } from './WorldClockPanel';
import { formatAlarmClockLabel, shouldAlarmTrigger } from './chronosLogic';
import { soundEngine } from './soundEngine';
import {
  evaluateFocusGuardState,
  loadScheduleStreak,
  loadScheduleTasks,
  recordTaskCompletionStreak,
  saveScheduleStreak,
  saveScheduleTasks,
  type ProofVerificationRecord,
  type ScheduleStreakState,
  type ScheduledTask,
} from '../utils/chronosSchedule';
import {
  CQ_STORAGE_KEYS,
  DEFAULT_SUITE_PREFS,
  DEFAULT_WORLD_CITIES,
  SUITE_THEMES,
  getSuiteTheme,
  type CalcHistoryEntry,
  type ChronosAlarm,
  type ChronosTabId,
  type StopwatchLap,
  type SuiteModuleId,
  type SuitePreferences,
  type WorldClockCity,
} from './types';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const CHRONOS_TABS: readonly { id: ChronosTabId; label: string; shortLabel?: string; keyNum: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'clock', label: 'Clock', keyNum: '1', icon: Clock },
  { id: 'world', label: 'World Clock', shortLabel: 'World', keyNum: '2', icon: Globe2 },
  { id: 'stopwatch', label: 'Stopwatch', shortLabel: 'Watch', keyNum: '3', icon: Watch },
  { id: 'timer', label: 'Timer', keyNum: '4', icon: Timer },
  { id: 'alarms', label: 'Alarms', keyNum: '5', icon: AlarmClock },
  { id: 'schedule', label: 'Schedule', keyNum: '6', icon: CalendarClock },
] as const;

interface ChronosQuantumSuiteProps {
  onOpenJarvisOs?: () => void;
  initialModule?: SuiteModuleId;
  initialChronosTab?: ChronosTabId;
  launchNonce?: number;
  openLockOverlayNonce?: number;
}

export function ChronosQuantumSuite({
  onOpenJarvisOs,
  initialModule,
  initialChronosTab,
  launchNonce = 0,
  openLockOverlayNonce = 0,
}: ChronosQuantumSuiteProps) {
  const [prefs, setPrefs] = useState<SuitePreferences>(() => ({
    ...DEFAULT_SUITE_PREFS,
    ...readJson<Partial<SuitePreferences>>(CQ_STORAGE_KEYS.prefs, {}),
  }));
  const [worldCities, setWorldCities] = useState<WorldClockCity[]>(() =>
    readJson<WorldClockCity[]>(CQ_STORAGE_KEYS.worldCities, DEFAULT_WORLD_CITIES),
  );
  const [alarms, setAlarms] = useState<ChronosAlarm[]>(() =>
    readJson<ChronosAlarm[]>(CQ_STORAGE_KEYS.alarms, [
      {
        id: 'alarm_default_1',
        hour: 7,
        minute: 0,
        label: 'System Sync Briefing',
        days: [1, 2, 3, 4, 5],
        tone: 'chime',
        enabled: false,
      },
    ]),
  );
  const [calcHistory, setCalcHistory] = useState<CalcHistoryEntry[]>(() =>
    readJson<CalcHistoryEntry[]>(CQ_STORAGE_KEYS.calcHistory, []),
  );
  const [calcMemory, setCalcMemory] = useState<number>(() =>
    readJson<number>(CQ_STORAGE_KEYS.calcMemory, 0),
  );
  const [zenMode, setZenMode] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Stopwatch state (persists across tab switches)
  const [swElapsedMs, setSwElapsedMs] = useState(0);
  const [swRunning, setSwRunning] = useState(false);
  const [swLaps, setSwLaps] = useState<StopwatchLap[]>([]);
  const swStartRef = useRef<number>(0);
  const swBaseRef = useRef<number>(0);

  // Timer state (persists across tab switches)
  const [tmDurationSec, setTmDurationSec] = useState(300);
  const [tmRemainingSec, setTmRemainingSec] = useState(300);
  const [tmRunning, setTmRunning] = useState(false);
  const [tmFinished, setTmFinished] = useState(false);
  const tmEndMsRef = useRef<number>(0);

  // Ringing alarm overlay
  const [ringingAlarm, setRingingAlarm] = useState<ChronosAlarm | null>(null);
  const lastFiredMinRef = useRef<string>('');

  // Schedule & Focus-Lock state
  const [scheduleTasks, setScheduleTasks] = useState<ScheduledTask[]>(() => loadScheduleTasks());
  const [scheduleStreak, setScheduleStreak] = useState<ScheduleStreakState>(() => loadScheduleStreak());
  const [nowTick, setNowTick] = useState<Date>(() => new Date());
  const [lockOverlayVisible, setLockOverlayVisible] = useState(false);
  const [proofModalTaskId, setProofModalTaskId] = useState<string | null>(null);
  const lastAlertedLockKeyRef = useRef<string>('');

  const theme = getSuiteTheme(prefs.theme);

  // Respect explicit deep-link launch targets (e.g., from App Centre or TopBar clock shortcut)
  useEffect(() => {
    if (!initialModule && !initialChronosTab) return;
    setPrefs((p) => ({
      ...p,
      activeModule: initialModule ?? p.activeModule,
      chronosTab: initialChronosTab ?? p.chronosTab,
    }));
  }, [initialModule, initialChronosTab, launchNonce]);

  useEffect(() => {
    if (openLockOverlayNonce > 0) {
      setPrefs((p) => ({ ...p, activeModule: 'chronos', chronosTab: 'schedule' }));
      setLockOverlayVisible(true);
    }
  }, [openLockOverlayNonce]);

  // Persist schedule & streak
  useEffect(() => {
    saveScheduleTasks(scheduleTasks);
  }, [scheduleTasks]);
  useEffect(() => {
    saveScheduleStreak(scheduleStreak);
  }, [scheduleStreak]);

  // Live 1s clock tick for overdue Focus-Lock timers & NOW line
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const focusGuard = evaluateFocusGuardState(scheduleTasks, nowTick);

  // Automatically raise Focus Lock overlay once when a task newly becomes overdue
  useEffect(() => {
    if (!focusGuard.primaryLockedTask) {
      lastAlertedLockKeyRef.current = '';
      setLockOverlayVisible(false);
      return;
    }
    const lockKey = `${focusGuard.primaryLockedTask.id}:${Boolean(focusGuard.primaryLockedTask.forceLocked)}`;
    if (lastAlertedLockKeyRef.current !== lockKey) {
      lastAlertedLockKeyRef.current = lockKey;
      setLockOverlayVisible(true);
      soundEngine.playLockAlert();
    }
  }, [focusGuard.primaryLockedTask]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  // Sync audio mute state
  useEffect(() => {
    soundEngine.setMuted(prefs.soundMuted);
  }, [prefs.soundMuted]);

  // Persist to localStorage
  useEffect(() => {
    try { localStorage.setItem(CQ_STORAGE_KEYS.prefs, JSON.stringify(prefs)); } catch { /* ignore */ }
  }, [prefs]);
  useEffect(() => {
    try { localStorage.setItem(CQ_STORAGE_KEYS.worldCities, JSON.stringify(worldCities)); } catch { /* ignore */ }
  }, [worldCities]);
  useEffect(() => {
    try { localStorage.setItem(CQ_STORAGE_KEYS.alarms, JSON.stringify(alarms)); } catch { /* ignore */ }
  }, [alarms]);
  useEffect(() => {
    try { localStorage.setItem(CQ_STORAGE_KEYS.calcHistory, JSON.stringify(calcHistory.slice(0, 60))); } catch { /* ignore */ }
  }, [calcHistory]);
  useEffect(() => {
    try { localStorage.setItem(CQ_STORAGE_KEYS.calcMemory, JSON.stringify(calcMemory)); } catch { /* ignore */ }
  }, [calcMemory]);

  // Stopwatch high-precision RAF loop
  useEffect(() => {
    if (!swRunning) return;
    swStartRef.current = performance.now();
    let raf = 0;
    const tick = () => {
      setSwElapsedMs(swBaseRef.current + (performance.now() - swStartRef.current));
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [swRunning]);

  const toggleStopwatch = useCallback(() => {
    setSwRunning((prev) => {
      if (prev) {
        swBaseRef.current += performance.now() - swStartRef.current;
        return false;
      }
      swStartRef.current = performance.now();
      return true;
    });
  }, []);

  const handleStopwatchLap = useCallback(() => {
    const totalMs = swRunning
      ? swBaseRef.current + (performance.now() - swStartRef.current)
      : swElapsedMs;
    setSwLaps((prev) => {
      const prevTotal = prev[0]?.totalMs ?? 0;
      const next: StopwatchLap = {
        id: `lap_${Date.now()}_${prev.length}`,
        index: prev.length + 1,
        splitMs: Math.max(0, totalMs - prevTotal),
        totalMs,
      };
      return [next, ...prev];
    });
  }, [swRunning, swElapsedMs]);

  const handleStopwatchReset = useCallback(() => {
    setSwRunning(false);
    swBaseRef.current = 0;
    setSwElapsedMs(0);
    setSwLaps([]);
  }, []);

  // Countdown timer loop
  useEffect(() => {
    if (!tmRunning) return;
    const timer = window.setInterval(() => {
      const left = Math.max(0, (tmEndMsRef.current - Date.now()) / 1000);
      setTmRemainingSec(left);
      if (left <= 0) {
        setTmRunning(false);
        setTmFinished(true);
        soundEngine.playTimerDone();
        soundEngine.startAlarmLoop('pulse');
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [tmRunning]);

  const toggleTimer = useCallback(() => {
    if (tmFinished) {
      setTmFinished(false);
      soundEngine.stopAlarmLoop();
      return;
    }
    setTmRunning((prev) => {
      if (prev) return false;
      const seed = tmRemainingSec > 0 ? tmRemainingSec : tmDurationSec;
      if (seed <= 0) return false;
      setTmRemainingSec(seed);
      tmEndMsRef.current = Date.now() + seed * 1000;
      return true;
    });
  }, [tmFinished, tmRemainingSec, tmDurationSec]);

  const resetTimer = useCallback(() => {
    setTmRunning(false);
    setTmFinished(false);
    soundEngine.stopAlarmLoop();
    setTmRemainingSec(tmDurationSec);
  }, [tmDurationSec]);

  // Background alarm monitor (works even while inside Quantum Calc)
  useEffect(() => {
    const checker = window.setInterval(() => {
      const now = new Date();
      const minKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`;
      for (const alarm of alarms) {
        const isSnoozeDue = Boolean(alarm.snoozedUntilMs && now.getTime() >= alarm.snoozedUntilMs);
        if (!isSnoozeDue && lastFiredMinRef.current === `${alarm.id}@${minKey}`) continue;
        if (shouldAlarmTrigger(alarm, now)) {
          lastFiredMinRef.current = `${alarm.id}@${minKey}`;
          if (isSnoozeDue) {
            setAlarms((prev) =>
              prev.map((a) => (a.id === alarm.id ? { ...a, snoozedUntilMs: null } : a)),
            );
          }
          setRingingAlarm(alarm);
          soundEngine.startAlarmLoop(alarm.tone);
          break;
        }
      }
    }, 1000);
    return () => window.clearInterval(checker);
  }, [alarms]);

  // Global keyboard shortcuts (1-5 Chronos tabs, Space start/pause, F zen mode)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() || '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || target?.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'f' || e.key === 'F') {
        if (prefs.activeModule === 'chronos' && prefs.chronosTab === 'clock') {
          e.preventDefault();
          soundEngine.playToggle(!zenMode);
          setZenMode((z) => !z);
        }
        return;
      }

      if (e.key === 'Escape' && zenMode) {
        e.preventDefault();
        setZenMode(false);
        return;
      }

      if (prefs.activeModule === 'chronos' && ['1', '2', '3', '4', '5', '6'].includes(e.key)) {
        const tabMap: ChronosTabId[] = ['clock', 'world', 'stopwatch', 'timer', 'alarms', 'schedule'];
        const nextTab = tabMap[Number(e.key) - 1];
        if (nextTab) {
          e.preventDefault();
          soundEngine.playClick();
          setPrefs((p) => ({ ...p, chronosTab: nextTab }));
        }
        return;
      }

      if (e.key === ' ' && prefs.activeModule === 'chronos') {
        if (prefs.chronosTab === 'stopwatch') {
          e.preventDefault();
          soundEngine.playToggle(!swRunning);
          toggleStopwatch();
        } else if (prefs.chronosTab === 'timer') {
          e.preventDefault();
          soundEngine.playToggle(!tmRunning);
          toggleTimer();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [prefs.activeModule, prefs.chronosTab, zenMode, swRunning, tmRunning, toggleStopwatch, toggleTimer]);

  useEffect(() => {
    return () => {
      soundEngine.stopAlarmLoop();
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleDismissAlarm = () => {
    soundEngine.stopAlarmLoop();
    setRingingAlarm(null);
  };

  const handleSnoozeAlarm = () => {
    soundEngine.stopAlarmLoop();
    if (ringingAlarm) {
      const snoozeUntil = Date.now() + 5 * 60 * 1000;
      setAlarms((prev) =>
        prev.map((a) => (a.id === ringingAlarm.id ? { ...a, snoozedUntilMs: snoozeUntil } : a)),
      );
      showToast('Snoozed for 5 minutes');
    }
    setRingingAlarm(null);
  };

  return (
    <div
      data-testid="chronos-quantum-suite"
      className="cq-root min-h-[100dvh] w-full relative overflow-x-hidden flex flex-col"
      style={
        {
          '--cq-accent': theme.hex,
          '--cq-accent-rgb': theme.rgb,
          '--cq-secondary': theme.secondaryHex,
        } as React.CSSProperties
      }
    >
      <HolographicBackdrop enabled={prefs.fxEnabled} theme={theme} />

      {/* Top Glass Navigation Header */}
      <header className="sticky top-0 z-30 cq-glass border-x-0 border-t-0">
        {/* Desktop & Tablet Single-Line 3-Zone Bar / Mobile Row 1 */}
        <div className="max-w-[1280px] mx-auto px-3 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-2 sm:gap-4">
          {/* Brand + Optional return to JARVIS OS */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0 min-w-0">
            {onOpenJarvisOs && (
              <button
                type="button"
                data-testid="cq-back-jarvis-btn"
                onClick={() => {
                  soundEngine.playClick();
                  onOpenJarvisOs();
                }}
                title="Open JARVIS AI Operating System"
                aria-label="Open JARVIS AI Operating System"
                className="p-2 rounded-lg cq-glass text-slate-300 hover:text-white cursor-pointer shrink-0"
              >
                <Home className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            <span
              className="font-display text-sm sm:text-base font-bold tracking-wide whitespace-nowrap truncate"
              style={{ textShadow: `0 0 18px rgba(${theme.rgb}, 0.45)` }}
            >
              <span className="hidden lg:inline">JARVIS HUD: </span>
              <span style={{ color: theme.hex }}>CHRONOS</span>
              <span className="text-slate-400 mx-1">&amp;</span>
              <span className="text-slate-100">QUANTUM</span>
            </span>
          </div>

          {/* Center Module Switcher (Desktop/Tablet inline) */}
          <div
            role="tablist"
            aria-label="Suite modules"
            className="hidden md:inline-flex items-center gap-1 p-1 rounded-xl bg-slate-950/70 border border-slate-800/80 shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={prefs.activeModule === 'chronos'}
              data-testid="suite-module-chronos"
              onClick={() => {
                soundEngine.playToggle(true);
                setPrefs((p) => ({ ...p, activeModule: 'chronos' }));
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-all ${
                prefs.activeModule === 'chronos' ? 'text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
              style={
                prefs.activeModule === 'chronos'
                  ? { background: theme.hex, boxShadow: `0 0 18px rgba(${theme.rgb}, 0.42)` }
                  : undefined
              }
            >
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>CHRONOS</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={prefs.activeModule === 'quantum'}
              data-testid="suite-module-quantum"
              onClick={() => {
                soundEngine.playToggle(true);
                setPrefs((p) => ({ ...p, activeModule: 'quantum' }));
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-all ${
                prefs.activeModule === 'quantum' ? 'text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
              style={
                prefs.activeModule === 'quantum'
                  ? { background: theme.hex, boxShadow: `0 0 18px rgba(${theme.rgb}, 0.42)` }
                  : undefined
              }
            >
              <Calculator className="w-3.5 h-3.5" aria-hidden="true" />
              <span>QUANTUM</span>
            </button>
          </div>

          {/* Theme Swatches, FX Switch, Sound Toggle */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden md:flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-slate-950/65 border border-slate-800/80">
              {SUITE_THEMES.map((t) => {
                const active = prefs.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    data-testid={`cq-theme-${t.id}`}
                    aria-label={`Switch theme to ${t.label}`}
                    title={t.label}
                    onClick={() => {
                      soundEngine.playClick();
                      setPrefs((p) => ({ ...p, theme: t.id }));
                    }}
                    className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                      active ? 'scale-125 ring-2 ring-white/80' : 'opacity-70 hover:opacity-100'
                    }`}
                    style={{
                      background: t.hex,
                      boxShadow: active ? `0 0 12px ${t.hex}` : undefined,
                    }}
                  />
                );
              })}
            </div>

            <button
              type="button"
              data-testid="cq-fx-toggle"
              aria-pressed={prefs.fxEnabled}
              title="Toggle Holographic FX (particles, grid, scanlines)"
              onClick={() => {
                soundEngine.playToggle(!prefs.fxEnabled);
                setPrefs((p) => ({ ...p, fxEnabled: !p.fxEnabled }));
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-semibold cursor-pointer border transition-all whitespace-nowrap ${
                prefs.fxEnabled ? 'text-slate-950' : 'bg-slate-950/65 text-slate-400 border-slate-800'
              }`}
              style={
                prefs.fxEnabled
                  ? { background: theme.hex, borderColor: theme.hex }
                  : undefined
              }
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>FX</span>
            </button>

            <button
              type="button"
              data-testid="cq-sound-toggle"
              aria-label={prefs.soundMuted ? 'Unmute Sound FX' : 'Mute Sound FX'}
              title={prefs.soundMuted ? 'Unmute Sound FX' : 'Mute Sound FX'}
              onClick={() => {
                const nextMuted = !prefs.soundMuted;
                setPrefs((p) => ({ ...p, soundMuted: nextMuted }));
                soundEngine.setMuted(nextMuted);
                if (!nextMuted) soundEngine.playToggle(true);
              }}
              className="p-2 rounded-lg cq-glass text-slate-200 hover:text-white cursor-pointer"
            >
              {prefs.soundMuted ? (
                <VolumeX className="w-4 h-4 text-slate-400" aria-hidden="true" />
              ) : (
                <Volume2 className="w-4 h-4" style={{ color: theme.hex }} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Row 2: Module Switcher + Compact Theme Swatches */}
        <div className="md:hidden px-3 pb-2.5 flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 p-0.5 rounded-xl bg-slate-950/75 border border-slate-800/80">
            <button
              type="button"
              data-testid="suite-module-chronos-mobile"
              onClick={() => {
                soundEngine.playToggle(true);
                setPrefs((p) => ({ ...p, activeModule: 'chronos' }));
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                prefs.activeModule === 'chronos' ? 'text-slate-950' : 'text-slate-300'
              }`}
              style={
                prefs.activeModule === 'chronos'
                  ? { background: theme.hex, boxShadow: `0 0 14px rgba(${theme.rgb}, 0.4)` }
                  : undefined
              }
            >
              <Clock className="w-3 h-3" aria-hidden="true" />
              <span>CHRONOS</span>
            </button>
            <button
              type="button"
              data-testid="suite-module-quantum-mobile"
              onClick={() => {
                soundEngine.playToggle(true);
                setPrefs((p) => ({ ...p, activeModule: 'quantum' }));
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                prefs.activeModule === 'quantum' ? 'text-slate-950' : 'text-slate-300'
              }`}
              style={
                prefs.activeModule === 'quantum'
                  ? { background: theme.hex, boxShadow: `0 0 14px rgba(${theme.rgb}, 0.4)` }
                  : undefined
              }
            >
              <Calculator className="w-3 h-3" aria-hidden="true" />
              <span>QUANTUM</span>
            </button>
          </div>

          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-slate-950/65 border border-slate-800/80">
            {SUITE_THEMES.map((t) => {
              const active = prefs.theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-label={`Switch theme to ${t.label}`}
                  onClick={() => {
                    soundEngine.playClick();
                    setPrefs((p) => ({ ...p, theme: t.id }));
                  }}
                  className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                    active ? 'scale-115 ring-2 ring-white/80' : 'opacity-70'
                  }`}
                  style={{
                    background: t.hex,
                    boxShadow: active ? `0 0 10px ${t.hex}` : undefined,
                  }}
                />
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="relative flex-1 max-w-[1280px] w-full mx-auto px-3 sm:px-6 py-5 sm:py-7 space-y-6">
        {prefs.activeModule === 'chronos' ? (
          <>
            {/* Chronos Sub-Navigation Pill Bar */}
            <nav
              aria-label="Chronos modules"
              className="w-full flex items-center justify-center"
            >
              <div className="w-full sm:w-auto grid grid-cols-6 sm:inline-flex items-center gap-0.5 sm:gap-1 p-1 rounded-2xl cq-glass">
                {CHRONOS_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const active = prefs.chronosTab === tab.id;
                  const hasLockAlert = tab.id === 'schedule' && focusGuard.shieldStatus === 'ACTIVE LOCK';
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      data-testid={`chronos-tab-${tab.id}`}
                      onClick={() => {
                        soundEngine.playClick();
                        setPrefs((p) => ({ ...p, chronosTab: tab.id }));
                      }}
                      className={`relative inline-flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-0.5 sm:px-3.5 py-2 rounded-xl text-[9.5px] sm:text-xs font-medium whitespace-nowrap cursor-pointer transition-all min-w-0 ${
                        active ? 'text-slate-950 font-semibold' : 'text-slate-300 hover:text-white'
                      }`}
                      style={
                        active
                          ? { background: theme.hex, boxShadow: `0 0 18px rgba(${theme.rgb}, 0.42)` }
                          : undefined
                      }
                    >
                      {hasLockAlert && !active && (
                        <span
                          aria-hidden="true"
                          className="absolute top-1 right-1 w-2 h-2 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.9)]"
                        />
                      )}
                      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate max-w-full leading-tight">
                        {tab.shortLabel ? (
                          <>
                            <span className="sm:hidden">{tab.shortLabel}</span>
                            <span className="hidden sm:inline">{tab.label}</span>
                          </>
                        ) : (
                          tab.label
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </nav>

            {prefs.chronosTab === 'clock' && (
              <ClockPanel
                theme={theme}
                clockFace={prefs.clockFace}
                use24Hour={prefs.use24Hour}
                showMilliseconds={prefs.showMilliseconds}
                zenMode={zenMode}
                onChangeClockFace={(face) => setPrefs((p) => ({ ...p, clockFace: face }))}
                onToggle24Hour={() => setPrefs((p) => ({ ...p, use24Hour: !p.use24Hour }))}
                onToggleMilliseconds={() =>
                  setPrefs((p) => ({ ...p, showMilliseconds: !p.showMilliseconds }))
                }
                onToggleZenMode={() => setZenMode((z) => !z)}
              />
            )}

            {prefs.chronosTab === 'world' && (
              <WorldClockPanel
                theme={theme}
                cities={worldCities}
                onAddCity={(city) =>
                  setWorldCities((prev) =>
                    prev.some((c) => c.id === city.id) ? prev : [...prev, city],
                  )
                }
                onRemoveCity={(id) =>
                  setWorldCities((prev) => prev.filter((c) => c.id !== id))
                }
              />
            )}

            {prefs.chronosTab === 'stopwatch' && (
              <StopwatchPanel
                theme={theme}
                elapsedMs={swElapsedMs}
                running={swRunning}
                laps={swLaps}
                onStartPause={toggleStopwatch}
                onLap={handleStopwatchLap}
                onReset={handleStopwatchReset}
                onToast={showToast}
              />
            )}

            {prefs.chronosTab === 'timer' && (
              <TimerPanel
                theme={theme}
                durationSec={tmDurationSec}
                remainingSec={tmRemainingSec}
                running={tmRunning}
                finished={tmFinished}
                onSelectPreset={(seconds) => {
                  setTmRunning(false);
                  setTmFinished(false);
                  soundEngine.stopAlarmLoop();
                  setTmDurationSec(seconds);
                  setTmRemainingSec(seconds);
                }}
                onAdjustDuration={(deltaSec) => {
                  setTmDurationSec((prev) => {
                    const next = Math.max(10, Math.min(35999, prev + deltaSec));
                    setTmRemainingSec(next);
                    return next;
                  });
                }}
                onStartPause={toggleTimer}
                onReset={resetTimer}
                onDismissAlert={() => {
                  setTmFinished(false);
                  soundEngine.stopAlarmLoop();
                  setTmRemainingSec(tmDurationSec);
                }}
              />
            )}

            {prefs.chronosTab === 'alarms' && (
              <AlarmsPanel
                theme={theme}
                use24Hour={prefs.use24Hour}
                alarms={alarms}
                onCreateAlarm={(draft) =>
                  setAlarms((prev) => [
                    ...prev,
                    { ...draft, id: `alarm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` },
                  ])
                }
                onToggleAlarm={(id) =>
                  setAlarms((prev) =>
                    prev.map((a) => (a.id === id ? { ...a, enabled: !a.enabled, snoozedUntilMs: null } : a)),
                  )
                }
                onDeleteAlarm={(id) => setAlarms((prev) => prev.filter((a) => a.id !== id))}
                onTestAlarm={(alarm) => {
                  setRingingAlarm(alarm);
                  soundEngine.startAlarmLoop(alarm.tone);
                }}
              />
            )}

            {prefs.chronosTab === 'schedule' && (
              <SchedulePanel
                theme={theme}
                use24Hour={prefs.use24Hour}
                tasks={scheduleTasks}
                streak={scheduleStreak}
                now={nowTick}
                proofModalTaskId={proofModalTaskId}
                onChangeProofModalTaskId={setProofModalTaskId}
                onAddTask={(task) => setScheduleTasks((prev) => [...prev, task])}
                onToggleSubtask={(taskId, subtaskId) =>
                  setScheduleTasks((prev) =>
                    prev.map((t) =>
                      t.id !== taskId
                        ? t
                        : {
                            ...t,
                            subtasks: t.subtasks.map((s) =>
                              s.id === subtaskId ? { ...s, done: !s.done } : s,
                            ),
                            status: t.status === 'planned' ? 'in_progress' : t.status,
                          },
                    ),
                  )
                }
                onToggleFocusLock={(taskId) =>
                  setScheduleTasks((prev) =>
                    prev.map((t) =>
                      t.id !== taskId
                        ? t
                        : {
                            ...t,
                            focusLockEnabled: !t.focusLockEnabled,
                            forceLocked: !t.focusLockEnabled ? t.forceLocked : false,
                          },
                    ),
                  )
                }
                onDeleteTask={(taskId) =>
                  setScheduleTasks((prev) => prev.filter((t) => t.id !== taskId))
                }
                onPreviewLockTask={(taskId) => {
                  setScheduleTasks((prev) =>
                    prev.map((t) => (t.id === taskId ? { ...t, forceLocked: true } : t)),
                  );
                  setLockOverlayVisible(true);
                  soundEngine.playLockAlert();
                }}
                onRecordProofResult={(taskId, result: ProofVerificationRecord) => {
                  setScheduleTasks((prev) =>
                    prev.map((t) => {
                      if (t.id !== taskId) return t;
                      if (result.verified) {
                        return {
                          ...t,
                          status: 'completed',
                          proofStatus: 'verified',
                          lastProof: result,
                          forceLocked: false,
                          completedAtIso: result.checkedAtIso,
                          blockedMinutesSaved: t.focusLockEnabled ? t.estimatedMinutes : 0,
                          subtasks: t.subtasks.map((s) => ({ ...s, done: true })),
                        };
                      }
                      return {
                        ...t,
                        proofStatus: 'rejected',
                        lastProof: result,
                      };
                    }),
                  );
                  if (result.verified) {
                    const matched = scheduleTasks.find((t) => t.id === taskId);
                    const savedMins = matched?.focusLockEnabled ? matched.estimatedMinutes : 0;
                    setScheduleStreak((prev) =>
                      recordTaskCompletionStreak(prev, matched?.dateKey, savedMins),
                    );
                    setLockOverlayVisible(false);
                  }
                }}
                onOpenLockOverlay={() => setLockOverlayVisible(true)}
                onToast={showToast}
              />
            )}
          </>
        ) : (
          <QuantumCalcModule
            theme={theme}
            mode={prefs.calcMode}
            angleMode={prefs.angleMode}
            memory={calcMemory}
            history={calcHistory}
            soundMuted={prefs.soundMuted}
            onChangeMode={(calcMode) => setPrefs((p) => ({ ...p, calcMode }))}
            onToggleAngleMode={() =>
              setPrefs((p) => ({ ...p, angleMode: p.angleMode === 'DEG' ? 'RAD' : 'DEG' }))
            }
            onChangeMemory={setCalcMemory}
            onAddHistory={(entry) => setCalcHistory((prev) => [entry, ...prev].slice(0, 60))}
            onClearHistory={() => setCalcHistory([])}
            onToast={showToast}
          />
        )}
      </main>

      {/* Quiet Keyboard Shortcuts Footer Hint */}
      <footer className="relative z-10 max-w-[1280px] w-full mx-auto px-4 sm:px-6 pb-5 pt-1 text-center text-[11px] text-slate-500">
        {prefs.activeModule === 'chronos'
          ? 'Keys: 1–6 switch tabs · Space starts/pauses timer & stopwatch · F toggles Focus Mode'
          : 'Keys: 0–9, + − × ÷, Enter evaluates · Backspace deletes · Esc clears · Voice & AR HUD active'}
      </footer>

      {/* Dramatic Focus-Lock Red/Amber Holographic Overlay */}
      {lockOverlayVisible && focusGuard.primaryLockedTask && !proofModalTaskId && (
        <FocusLockOverlay
          task={focusGuard.primaryLockedTask}
          overdueSeconds={focusGuard.overdueSeconds}
          onSubmitProof={(task) => {
            setLockOverlayVisible(false);
            setPrefs((p) => ({ ...p, activeModule: 'chronos', chronosTab: 'schedule' }));
            setProofModalTaskId(task.id);
          }}
          onMinimize={() => {
            setLockOverlayVisible(false);
            setPrefs((p) => ({ ...p, activeModule: 'chronos', chronosTab: 'schedule' }));
          }}
          onCancelForceLock={(taskId) => {
            setScheduleTasks((prev) =>
              prev.map((t) => (t.id === taskId ? { ...t, forceLocked: false } : t)),
            );
            setLockOverlayVisible(false);
            showToast('Exited lock preview');
          }}
        />
      )}

      {/* Full-Screen Pulsing Alarm Overlay */}
      {ringingAlarm && (
        <div
          role="alertdialog"
          aria-modal="true"
          data-testid="cq-alarm-overlay"
          className="jarvis-modal-backdrop z-[70] bg-[#02050c]/92 backdrop-blur-xl"
        >
          <div className="jarvis-modal-card cq-glass-accent cq-urgent-pulse rounded-3xl p-6 sm:p-10 text-center space-y-6 border-rose-500/70">
            <div className="w-16 h-16 mx-auto rounded-full bg-rose-500/20 border border-rose-400/60 flex items-center justify-center">
              <BellRing className="w-8 h-8 text-rose-300 animate-bounce" aria-hidden="true" />
            </div>
            <div>
              <p className="font-mono tabular-nums text-5xl font-bold text-slate-50">
                {(() => {
                  const f = formatAlarmClockLabel(ringingAlarm.hour, ringingAlarm.minute, prefs.use24Hour);
                  return `${f.time}${f.suffix ? ` ${f.suffix}` : ''}`;
                })()}
              </p>
              <p className="mt-2 text-lg font-medium text-rose-200">{ringingAlarm.label}</p>
              <p className="mt-1 text-xs text-slate-400">
                Tone: {ringingAlarm.tone.charAt(0).toUpperCase() + ringingAlarm.tone.slice(1)}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <button
                type="button"
                data-testid="alarm-snooze-btn"
                onClick={handleSnoozeAlarm}
                className="cq-accent-btn px-6 py-3 rounded-xl text-sm font-semibold cursor-pointer"
              >
                Snooze (5 min)
              </button>
              <button
                type="button"
                data-testid="alarm-dismiss-btn"
                onClick={handleDismissAlarm}
                className="px-6 py-3 rounded-xl text-sm font-semibold bg-rose-500 hover:bg-rose-400 text-white cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Animated Toast Confirmation */}
      {toast && (
        <div
          role="status"
          data-testid="cq-toast"
          className="cq-toast-enter fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-[80] max-w-[calc(100vw-2rem)] px-4 py-2 rounded-xl cq-glass-accent text-xs font-medium text-slate-100 text-center break-words"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
