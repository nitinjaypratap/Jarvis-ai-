import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  BellOff,
  Bluetooth,
  Brain,
  Camera,
  ChevronRight,
  Clock,
  Database,
  LayoutGrid,
  MessageCircle,
  Mic,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Search,
  Send,
  Settings,
  Shield,
  Sparkles,
  Sun,
  Terminal,
  Timer,
  Volume2,
  VolumeX,
  Wifi,
  Workflow,
  X,
  Youtube,
} from 'lucide-react';
import type { JarvisNotification, JarvisTask, WorkspaceTab } from '../../types/jarvis';
import { loadAutonomousRoutines, type AutonomousRoutine } from '../../utils/autonomousAgent';
import { loadScheduleTasks } from '../../utils/chronosSchedule';
import {
  GLOBAL_DECK_ORDER,
  classifyGlobalGesture,
  computeRightNowSuggestion,
  findNearestScrollableParent,
  isGlobalGestureElementBlocked,
  resolveDeckSwipeTransition,
  type GestureStartContext,
  type GlobalDeckPage,
  type GlobalDrawerType,
} from '../../utils/globalGestures';
import { isChatExcluded, loadExcludedChats } from '../../utils/jarvisV2Engine';
import { executeSettingsCommand, parseSettingsIntent } from '../../utils/settingsAutomation';
import {
  executeUniversalAppAction,
  universalAdapterRegistry,
  type UniversalAppAdapter,
} from '../../utils/universalAutomation';
import { loadWaNotifications } from '../../utils/whatsappMode';
import { DualModeMicButton } from '../whatsapp/DualModeMicButton';

interface GlobalGestureShellProps {
  children: ReactNode;
  deckPage: GlobalDeckPage;
  onChangeDeckPage: (next: GlobalDeckPage) => void;
  activeTab: WorkspaceTab;
  onNavigateTab: (tab: WorkspaceTab) => void;
  onOpenCameraHud: () => void;
  onRunCommand: (command: string, options?: { fromVoice?: boolean }) => void;
  onOpenPrivacyShield: () => void;
  tasks: readonly JarvisTask[];
  notifications: readonly JarvisNotification[];
  hasBlockingModal?: boolean;
  voiceLanguage?: string;
}

const DECK_PAGE_LABELS: Record<GlobalDeckPage, string> = {
  ai: 'JARVIS AI',
  whatsapp: 'WhatsApp Hub',
  study: 'Study Mode',
};

export function GlobalGestureShell({
  children,
  deckPage,
  onChangeDeckPage,
  activeTab,
  onNavigateTab,
  onOpenCameraHud,
  onRunCommand,
  onOpenPrivacyShield,
  tasks,
  notifications,
  hasBlockingModal = false,
  voiceLanguage = 'en-IN',
}: GlobalGestureShellProps) {
  const [activeDrawer, setActiveDrawer] = useState<GlobalDrawerType>('none');
  const [now, setNow] = useState<Date>(() => new Date());
  const [shadeCommand, setShadeCommand] = useState('');
  const [shadeFeedback, setShadeFeedback] = useState<string | null>(null);
  const [mutedAudio, setMutedAudio] = useState(false);
  const [dndActive, setDndActive] = useState(false);
  const [focusTimerSec, setFocusTimerSec] = useState(25 * 60);
  const [focusTimerRunning, setFocusTimerRunning] = useState(false);

  // App Center Drawer state
  const [appSearch, setAppSearch] = useState('');
  const [appDrawerTab, setAppDrawerTab] = useState<'apps' | 'routines'>('apps');
  const [appDrawerFeedback, setAppDrawerFeedback] = useState<string | null>(null);

  const shadeInputRef = useRef<HTMLInputElement | null>(null);
  const appSearchInputRef = useRef<HTMLInputElement | null>(null);
  const gestureStartRef = useRef<
    (GestureStartContext & {
      startTime: number;
      target: EventTarget | null;
    }) | null
  >(null);

  // Live clock in Control Shade
  useEffect(() => {
    if (activeDrawer !== 'control_shade') return;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [activeDrawer]);

  // Quick focus timer countdown when active
  useEffect(() => {
    if (!focusTimerRunning) return;
    const id = window.setInterval(() => {
      setFocusTimerSec((prev) => {
        if (prev <= 1) {
          setFocusTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [focusTimerRunning]);

  // Escape closes active global drawer
  useEffect(() => {
    if (activeDrawer === 'none') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveDrawer('none');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeDrawer]);

  const routines = useMemo<AutonomousRoutine[]>(() => loadAutonomousRoutines(), [activeDrawer]);
  const scheduledTasks = useMemo(() => loadScheduleTasks(), [activeDrawer]);
  const rightNow = useMemo(
    () =>
      computeRightNowSuggestion({
        now,
        tasks,
        routines,
        scheduledTasks,
      }),
    [now, tasks, routines, scheduledTasks],
  );

  // Merge notifications respecting Phase 01 Privacy Shield
  const shieldedNotifications = useMemo(() => {
    const excluded = loadExcludedChats();
    const waNotifs = loadWaNotifications().map((n) => ({
      id: `wa-${n.id}`,
      title: n.sender,
      body: n.preview,
      timeLabel: n.timeLabel,
      chatId: n.threadId,
    }));
    const sysNotifs = notifications.map((n) => ({
      id: `sys-${n.id}`,
      title: n.sender,
      body: n.preview,
      timeLabel: n.timeLabel,
      chatId: n.id,
    }));
    return [...waNotifs, ...sysNotifs]
      .filter((item) => !isChatExcluded({ sender: item.title, chatId: item.chatId }, excluded))
      .slice(0, 4);
  }, [notifications, activeDrawer]);

  const registeredAdapters = useMemo<UniversalAppAdapter[]>(
    () => universalAdapterRegistry.listAdapters(),
    [activeDrawer],
  );

  const jarvisModules = useMemo(
    () => [
      { id: 'ai', label: 'JARVIS AI', hint: 'Neural assistant', icon: Sparkles, run: () => onChangeDeckPage('ai') },
      { id: 'whatsapp', label: 'WhatsApp Hub', hint: 'Messages & calls', icon: MessageCircle, run: () => onChangeDeckPage('whatsapp') },
      { id: 'study', label: 'Study Mode', hint: 'Timetable & lock', icon: Clock, run: () => onChangeDeckPage('study') },
      { id: 'camera', label: 'AR Camera', hint: 'Standard / AR HUD', icon: Camera, run: () => onOpenCameraHud() },
      { id: 'voice', label: 'Voice Lab', hint: 'XTTS & Whisper', icon: Mic, run: () => onNavigateTab('voice') },
      { id: 'youtube', label: 'YouTube', hint: 'Direct play', icon: Youtube, run: () => onRunCommand('YouTube kholo') },
      { id: 'commands', label: 'Routines', hint: 'Autonomous agent', icon: Workflow, run: () => onNavigateTab('commands') },
      { id: 'memory', label: 'Memory', hint: '3-Layer vault', icon: Database, run: () => onNavigateTab('memory') },
      { id: 'brain', label: 'AI Brain', hint: 'Models & routing', icon: Brain, run: () => onNavigateTab('brain') },
      { id: 'settings', label: 'Settings', hint: 'Privacy Shield', icon: Settings, run: () => onNavigateTab('settings') },
    ],
    [onChangeDeckPage, onOpenCameraHud, onNavigateTab, onRunCommand],
  );

  const filteredModules = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    if (!q) return jarvisModules;
    return jarvisModules.filter(
      (m) => m.label.toLowerCase().includes(q) || m.hint.toLowerCase().includes(q),
    );
  }, [appSearch, jarvisModules]);

  const filteredAdapters = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    if (!q) return registeredAdapters;
    return registeredAdapters.filter(
      (a) =>
        a.displayName.toLowerCase().includes(q) ||
        a.aliases.some((al) => al.toLowerCase().includes(q)),
    );
  }, [appSearch, registeredAdapters]);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (hasBlockingModal || e.touches.length !== 1) {
        gestureStartRef.current = null;
        return;
      }
      const touch = e.touches[0];
      const targetEl = e.target instanceof Element ? e.target : null;
      const startedInTopHandle = Boolean(targetEl?.closest('[data-global-handle="top"]'));
      const startedInBottomHandle = Boolean(targetEl?.closest('[data-global-handle="bottom"]'));
      const targetBlocked = isGlobalGestureElementBlocked(e.target);

      gestureStartRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 800,
        startedInTopHandle,
        startedInBottomHandle,
        hasBlockingModal,
        activeDrawer,
        targetBlocked,
        startTime: Date.now(),
        target: e.target,
      };
    },
    [activeDrawer, hasBlockingModal],
  );

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      const start = gestureStartRef.current;
      gestureStartRef.current = null;
      if (!start) return;
      const touch = e.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - start.startX;
      const dy = touch.clientY - start.startY;
      const durationMs = Date.now() - start.startTime;
      const scrollInfo = findNearestScrollableParent(start.target);

      const resolution = classifyGlobalGesture(start, dx, dy, durationMs, scrollInfo);
      if (resolution.kind === 'close_active_drawer') {
        setActiveDrawer('none');
        return;
      }
      if (resolution.kind === 'top_control_shade') {
        setActiveDrawer('control_shade');
        return;
      }
      if (resolution.kind === 'bottom_app_center') {
        setActiveDrawer('app_center');
        return;
      }
      if (resolution.kind === 'left_edge_menu') {
        setActiveDrawer('side_menu');
        return;
      }
      if (resolution.kind === 'center_horizontal_deck') {
        const nextPage = resolveDeckSwipeTransition(deckPage, dx, durationMs);
        if (nextPage) {
          onChangeDeckPage(nextPage);
        }
      }
    },
    [deckPage, onChangeDeckPage],
  );

  const handleQuickSetting = (rawCommand: string) => {
    const parsed = parseSettingsIntent(rawCommand);
    if (!parsed) return;
    const report = executeSettingsCommand(parsed);
    if (parsed.target === 'dnd') setDndActive((v) => !v);
    if (parsed.target === 'volume') {
      setMutedAudio(parsed.direction === 'mute');
    }
    setShadeFeedback(`[${report.statusLabel}] ${report.message}`);
  };

  const handleShadeCommandSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = shadeCommand.trim();
    if (!clean) return;
    setShadeCommand('');
    setActiveDrawer('none');
    onRunCommand(clean);
  };

  const handleLaunchAdapter = (adapter: UniversalAppAdapter) => {
    const res = executeUniversalAppAction({
      appId: adapter.id,
      packageName: adapter.packageName,
      action: 'open',
    });
    setAppDrawerFeedback(`[${res.statusLabel}] ${res.message}`);
  };

  const formatClockTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = String(sec % 60).padStart(2, '0');
    return `${String(m).padStart(2, '0')}:${s}`;
  };

  return (
    <div
      data-testid="global-gesture-shell"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="relative w-full min-h-[100dvh] flex flex-col"
    >
      {/* Subtle Top Edge Drag Handle -> Control Shade */}
      <div
        data-global-handle="top"
        className="fixed top-0 left-1/2 -translate-x-1/2 z-40"
      >
        <button
          type="button"
          data-testid="global-top-handle-btn"
          aria-label="Open JARVIS Daily Control Shade"
          onClick={() => setActiveDrawer('control_shade')}
          className="h-3.5 px-6 flex items-start justify-center pt-1 cursor-pointer group"
        >
          <span className="w-10 h-1 rounded-full bg-cyan-400/75 group-hover:bg-cyan-300 transition-colors shadow-[0_0_8px_rgba(34,211,238,0.4)]" />
        </button>
      </div>

      {/* Subtle Left Edge Handle (<= 28px zone) -> Side Menu Drawer */}
      <button
        type="button"
        data-testid="global-left-handle-btn"
        aria-label="Open Global Side Menu"
        onClick={() => setActiveDrawer('side_menu')}
        className="fixed left-0 top-1/2 -translate-y-1/2 z-40 w-2 h-16 rounded-r-full bg-cyan-400/25 hover:bg-cyan-400/60 border-y border-r border-cyan-400/35 cursor-pointer transition-all"
      />

      {/* Main Content */}
      <div className="flex-1 min-h-0">{children}</div>

      {/* Subtle Bottom Mode Deck Dots + App Center Drag Handle */}
      <div
        data-global-handle="bottom"
        className="fixed bottom-1 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-slate-950/85 backdrop-blur-md border border-slate-700/70 shadow-lg"
      >
        <div
          role="tablist"
          aria-label="Global 3-Page Mode Deck"
          className="flex items-center gap-1"
        >
          {GLOBAL_DECK_ORDER.map((page) => {
            const active = deckPage === page;
            return (
              <button
                key={page}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`global-deck-dot-${page}`}
                onClick={() => onChangeDeckPage(page)}
                title={DECK_PAGE_LABELS[page]}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  active
                    ? 'w-5 bg-cyan-400'
                    : 'w-1.5 bg-slate-500 hover:bg-slate-300'
                }`}
              />
            );
          })}
        </div>
        <span className="h-3 w-px bg-slate-700" aria-hidden="true" />
        <button
          type="button"
          data-testid="global-bottom-handle-btn"
          aria-label="Open Global App Center"
          onClick={() => setActiveDrawer('app_center')}
          className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-300 hover:text-cyan-300 cursor-pointer"
        >
          <LayoutGrid className="w-3 h-3" aria-hidden="true" />
          <span>Apps</span>
        </button>
      </div>

      {/* 1) GLOBAL JARVIS DAILY CONTROL SHADE (Swipe Down) */}
      {activeDrawer === 'control_shade' &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="JARVIS Daily Control Shade"
            data-testid="global-control-shade"
            className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-md flex flex-col justify-start"
            onClick={(e) => {
              if (e.target === e.currentTarget) setActiveDrawer('none');
            }}
          >
            <div className="w-full max-w-xl mx-auto bg-[#0b141a]/95 border-b sm:border sm:rounded-b-3xl border-cyan-500/30 shadow-2xl p-4 sm:p-5 space-y-4 max-h-[90dvh] overflow-y-auto">
              {/* Header: Live Clock & Date + Focus Timer */}
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-2xl font-bold tracking-tight text-slate-100 tabular-nums">
                    {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                  <p className="text-xs text-slate-400">
                    {now.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs">
                    <Timer className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
                    <span className="font-mono text-slate-100 tabular-nums">
                      {formatClockTimer(focusTimerSec)}
                    </span>
                    <button
                      type="button"
                      aria-label={focusTimerRunning ? 'Pause focus timer' : 'Start focus timer'}
                      onClick={() => setFocusTimerRunning((v) => !v)}
                      className="text-cyan-300 hover:text-cyan-200 cursor-pointer"
                    >
                      {focusTimerRunning ? (
                        <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label="Reset focus timer"
                      onClick={() => {
                        setFocusTimerRunning(false);
                        setFocusTimerSec(25 * 60);
                      }}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                  <button
                    type="button"
                    aria-label="Close Control Shade"
                    onClick={() => setActiveDrawer('none')}
                    className="w-8 h-8 rounded-full bg-slate-900 hover:bg-slate-800 text-slate-300 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Right Now Smart Suggestion Card */}
              <div
                data-testid="control-shade-right-now"
                className="rounded-2xl p-3.5 bg-gradient-to-br from-cyan-500/15 via-slate-900 to-slate-900 border border-cyan-400/35 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-cyan-300">
                    {rightNow.badge}
                  </p>
                  <p className="text-sm font-semibold text-slate-100 truncate">
                    {rightNow.title}
                  </p>
                  <p className="text-xs text-slate-300 truncate">{rightNow.detail}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveDrawer('none');
                    onRunCommand(rightNow.actionCommand);
                    onChangeDeckPage(rightNow.targetPage);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold shrink-0 cursor-pointer"
                >
                  {rightNow.actionLabel}
                </button>
              </div>

              {/* Compact Quick Toggles Row (reuses Phase 08 Settings resolvers) */}
              <div className="grid grid-cols-5 gap-2">
                <button
                  type="button"
                  onClick={() => handleQuickSetting('open wifi settings')}
                  className="flex flex-col items-center gap-1 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
                >
                  <Wifi className="w-4 h-4 text-sky-400" aria-hidden="true" />
                  <span className="text-[10px]">Wi-Fi</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickSetting('open bluetooth settings')}
                  className="flex flex-col items-center gap-1 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
                >
                  <Bluetooth className="w-4 h-4 text-indigo-400" aria-hidden="true" />
                  <span className="text-[10px]">Bluetooth</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickSetting(dndActive ? 'dnd off karo' : 'dnd on karo')}
                  className={`flex flex-col items-center gap-1 py-2.5 rounded-xl border cursor-pointer ${
                    dndActive
                      ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                      : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
                  }`}
                >
                  {dndActive ? (
                    <BellOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Moon className="w-4 h-4 text-amber-300" aria-hidden="true" />
                  )}
                  <span className="text-[10px]">DND</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickSetting(mutedAudio ? 'unmute volume' : 'mute volume')}
                  className={`flex flex-col items-center gap-1 py-2.5 rounded-xl border cursor-pointer ${
                    mutedAudio
                      ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                      : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
                  }`}
                >
                  {mutedAudio ? (
                    <VolumeX className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  )}
                  <span className="text-[10px]">{mutedAudio ? 'Muted' : 'Sound'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickSetting('brightness 70% karo')}
                  className="flex flex-col items-center gap-1 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
                >
                  <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
                  <span className="text-[10px]">Display</span>
                </button>
              </div>

              {shadeFeedback && (
                <p className="text-[11px] text-cyan-200 bg-cyan-500/10 border border-cyan-500/30 rounded-lg px-2.5 py-1.5">
                  {shadeFeedback}
                </p>
              )}

              {/* Live Notifications Preview (Privacy Shield filtered) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1 font-medium">
                    <Bell className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    Notifications (Privacy Shield active)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveDrawer('none');
                      onChangeDeckPage('whatsapp');
                    }}
                    className="text-cyan-300 hover:text-cyan-200 cursor-pointer"
                  >
                    Open Hub
                  </button>
                </div>
                {shieldedNotifications.length === 0 ? (
                  <p className="text-xs text-slate-500 py-1">No new notifications.</p>
                ) : (
                  <div className="space-y-1.5">
                    {shieldedNotifications.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl bg-slate-900/90 border border-slate-800 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-100 truncate">{item.title}</p>
                          <p className="text-slate-400 truncate">{item.body}</p>
                        </div>
                        <span className="text-[10px] text-slate-500 shrink-0">
                          {item.timeLabel}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Quick Voice & Type Command Bar */}
              <form onSubmit={handleShadeCommandSubmit} className="flex items-center gap-2 pt-1">
                <input
                  ref={shadeInputRef}
                  type="text"
                  value={shadeCommand}
                  onChange={(e) => setShadeCommand(e.target.value)}
                  placeholder="Command JARVIS from anywhere…"
                  aria-label="Global Control Shade command input"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 focus:border-cyan-400 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
                <DualModeMicButton
                  value={shadeCommand}
                  onChangeValue={setShadeCommand}
                  inputRef={shadeInputRef}
                  lang={voiceLanguage}
                  size="sm"
                  variant="cyan"
                  label="Voice command from Control Shade"
                />
                <button
                  type="submit"
                  aria-label="Send Control Shade command"
                  className="w-9 h-9 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                </button>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* 2) GLOBAL APP CENTER DRAWER (Swipe Up) */}
      {activeDrawer === 'app_center' &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Global App Center Drawer"
            data-testid="global-app-center"
            className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-md flex flex-col justify-end"
            onClick={(e) => {
              if (e.target === e.currentTarget) setActiveDrawer('none');
            }}
          >
            <div className="w-full max-w-2xl mx-auto bg-[#0b141a]/95 border-t sm:border sm:rounded-t-3xl border-cyan-500/30 shadow-2xl p-4 sm:p-5 space-y-4 max-h-[88dvh] overflow-y-auto">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <LayoutGrid className="w-4.5 h-4.5 text-cyan-300" aria-hidden="true" />
                  <h2 className="text-sm font-bold text-slate-100">Global App Center</h2>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAppDrawerTab('apps')}
                    className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer ${
                      appDrawerTab === 'apps'
                        ? 'bg-cyan-400 text-slate-950'
                        : 'bg-slate-900 text-slate-300 border border-slate-700'
                    }`}
                  >
                    Apps
                  </button>
                  <button
                    type="button"
                    onClick={() => setAppDrawerTab('routines')}
                    className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer ${
                      appDrawerTab === 'routines'
                        ? 'bg-cyan-400 text-slate-950'
                        : 'bg-slate-900 text-slate-300 border border-slate-700'
                    }`}
                  >
                    Routines &amp; Widgets
                  </button>
                  <button
                    type="button"
                    aria-label="Close App Center"
                    onClick={() => setActiveDrawer('none')}
                    className="w-8 h-8 rounded-full bg-slate-900 hover:bg-slate-800 text-slate-300 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Search Bar (Typing + DualModeMicButton) */}
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-slate-900 border border-slate-700 focus-within:border-cyan-400">
                <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <input
                  ref={appSearchInputRef}
                  type="text"
                  value={appSearch}
                  onChange={(e) => setAppSearch(e.target.value)}
                  placeholder="Search JARVIS tools & Android apps…"
                  aria-label="Search apps and tools"
                  className="flex-1 min-w-0 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none py-1"
                />
                <DualModeMicButton
                  value={appSearch}
                  onChangeValue={setAppSearch}
                  inputRef={appSearchInputRef}
                  lang={voiceLanguage}
                  size="xs"
                  variant="cyan"
                  label="Voice search apps"
                />
              </div>

              {appDrawerTab === 'apps' ? (
                <div className="space-y-4">
                  {/* Suggestions Row */}
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-mono uppercase tracking-wide text-slate-400">
                      Suggestions
                    </p>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                      {jarvisModules.slice(0, 6).map((mod) => {
                        const Icon = mod.icon;
                        return (
                          <button
                            key={`sug-${mod.id}`}
                            type="button"
                            onClick={() => {
                              setActiveDrawer('none');
                              mod.run();
                            }}
                            className="flex flex-col items-center gap-1.5 p-2.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-800 text-center cursor-pointer"
                          >
                            <Icon className="w-5 h-5 text-cyan-300" aria-hidden="true" />
                            <span className="text-[11px] font-medium text-slate-100 truncate w-full">
                              {mod.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* All Apps / Tools Grid */}
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-mono uppercase tracking-wide text-slate-400">
                      All Apps &amp; Tools
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {filteredModules.map((mod) => {
                        const Icon = mod.icon;
                        return (
                          <button
                            key={`mod-${mod.id}`}
                            type="button"
                            onClick={() => {
                              setActiveDrawer('none');
                              mod.run();
                            }}
                            className="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-left cursor-pointer"
                          >
                            <Icon className="w-4 h-4 text-cyan-300 shrink-0" aria-hidden="true" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-100 truncate">
                                {mod.label}
                              </p>
                              <p className="text-[10px] text-slate-400 truncate">{mod.hint}</p>
                            </div>
                          </button>
                        );
                      })}
                      {filteredAdapters.map((adapter) => (
                        <button
                          key={`adapter-${adapter.id}`}
                          type="button"
                          onClick={() => handleLaunchAdapter(adapter)}
                          className="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-900/70 hover:bg-slate-800 border border-slate-800 text-left cursor-pointer"
                        >
                          <LayoutGrid className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-100 truncate">
                              {adapter.displayName}
                            </p>
                            <p className="text-[10px] text-slate-400 truncate">
                              {adapter.packageName}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {routines.map((routine) => (
                    <div
                      key={routine.id}
                      className="rounded-xl bg-slate-900 border border-slate-800 p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-100">{routine.title}</p>
                        <p className="text-[11px] text-slate-400 truncate">{routine.description}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveDrawer('none');
                          onRunCommand(
                            routine.steps.map((s) => s.commandText).join(' aur '),
                          );
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-semibold shrink-0 cursor-pointer"
                      >
                        Run
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {appDrawerFeedback && (
                <p className="text-xs text-cyan-200 bg-cyan-500/10 border border-cyan-500/30 rounded-lg px-3 py-2">
                  {appDrawerFeedback}
                </p>
              )}
            </div>
          </div>,
          document.body,
        )}

      {/* 3) GLOBAL SIDE MENU DRAWER (Left-Edge Swipe Right) */}
      {activeDrawer === 'side_menu' &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Global Side Menu Drawer"
            data-testid="global-side-menu"
            className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex"
            onClick={(e) => {
              if (e.target === e.currentTarget) setActiveDrawer('none');
            }}
          >
            <nav
              aria-label="Global Navigation Menu"
              className="w-72 max-w-[85vw] h-full bg-[#0b141a]/95 border-r border-cyan-500/30 p-4 flex flex-col justify-between overflow-y-auto shadow-2xl"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4.5 h-4.5 text-cyan-300" aria-hidden="true" />
                    <span className="text-sm font-bold text-slate-100">JARVIS OS</span>
                  </div>
                  <button
                    type="button"
                    aria-label="Close Side Menu"
                    onClick={() => setActiveDrawer('none')}
                    className="w-8 h-8 rounded-full bg-slate-900 hover:bg-slate-800 text-slate-300 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="space-y-1">
                  {[
                    {
                      label: 'Home / JARVIS AI',
                      icon: Terminal,
                      active: deckPage === 'ai',
                      onClick: () => {
                        onChangeDeckPage('ai');
                        setActiveDrawer('none');
                      },
                    },
                    {
                      label: 'WhatsApp Hub',
                      icon: MessageCircle,
                      active: deckPage === 'whatsapp' && activeTab === 'whatsapp',
                      onClick: () => {
                        onChangeDeckPage('whatsapp');
                        setActiveDrawer('none');
                      },
                    },
                    {
                      label: 'Study Mode',
                      icon: Clock,
                      active: deckPage === 'study',
                      onClick: () => {
                        onChangeDeckPage('study');
                        setActiveDrawer('none');
                      },
                    },
                    {
                      label: 'Commands & Routines',
                      icon: Workflow,
                      active: activeTab === 'commands',
                      onClick: () => {
                        onNavigateTab('commands');
                        setActiveDrawer('none');
                      },
                    },
                    {
                      label: 'Voice Lab',
                      icon: Mic,
                      active: activeTab === 'voice',
                      onClick: () => {
                        onNavigateTab('voice');
                        setActiveDrawer('none');
                      },
                    },
                    {
                      label: 'Memory Center',
                      icon: Database,
                      active: activeTab === 'memory',
                      onClick: () => {
                        onNavigateTab('memory');
                        setActiveDrawer('none');
                      },
                    },
                    {
                      label: 'Camera / AR HUD',
                      icon: Camera,
                      active: false,
                      onClick: () => {
                        setActiveDrawer('none');
                        onOpenCameraHud();
                      },
                    },
                    {
                      label: 'Settings & Privacy Shield',
                      icon: Shield,
                      active: activeTab === 'settings',
                      onClick: () => {
                        setActiveDrawer('none');
                        onOpenPrivacyShield();
                      },
                    },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={item.onClick}
                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                          item.active
                            ? 'bg-cyan-500/20 border border-cyan-400/40 text-cyan-200'
                            : 'bg-slate-900/60 hover:bg-slate-800 text-slate-200 border border-transparent'
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="w-4 h-4 text-cyan-300" aria-hidden="true" />
                          <span>{item.label}</span>
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800 text-[11px] text-slate-500">
                Swipe left to close · Center swipe switches AI / WhatsApp / Study
              </div>
            </nav>
          </div>,
          document.body,
        )}
    </div>
  );
}
