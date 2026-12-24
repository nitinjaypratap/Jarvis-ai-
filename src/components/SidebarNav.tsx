import {
  Activity,
  Brain,
  CalendarCheck,
  Cast,
  Code2,
  Cpu,
  Database,
  LayoutGrid,
  Mic,
  Palette,
  RotateCcw,
  Settings,
  Sparkles,
  Terminal,
  Users,
  Wifi,
  Workflow,
  X,
} from 'lucide-react';
import type { WorkspaceTab } from '../types/jarvis';

interface SidebarNavProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenAi?: () => void;
  onOpenTerminal?: () => void;
  onReplayIntro?: () => void;
  fxEnabled?: boolean;
  onToggleFx?: () => void;
  sfxMuted?: boolean;
  onToggleSfxMute?: () => void;
  unreadNotifications: number;
  unreadWhatsapp: number;
  offlineMode: boolean;
}

interface NavGroup {
  title: string;
  items: Array<{
    id: WorkspaceTab;
    label: string;
    icon: typeof Terminal;
    badge?: number;
  }>;
}

export function SidebarNav({
  activeTab,
  onSelectTab,
  mobileOpen,
  onCloseMobile,
  onOpenAi,
  onOpenTerminal,
  onReplayIntro,
  fxEnabled = true,
  onToggleFx,
  sfxMuted = true,
  onToggleSfxMute,
  unreadNotifications,
  unreadWhatsapp,
  offlineMode,
}: SidebarNavProps) {
  const groups: NavGroup[] = [
    {
      title: 'Core OS',
      items: [
        { id: 'command', label: 'Home Dashboard', icon: Terminal },
        { id: 'home_studio', label: 'Home Studio', icon: Palette },
        { id: 'brain', label: 'AI Brain Center', icon: Brain },
        { id: 'screencast_guide', label: 'Screencasting Guide', icon: Cast },
        { id: 'voice', label: 'Voice Studio', icon: Mic },
      ],
    },
    {
      title: 'Productivity & Comms',
      items: [
        { id: 'commands', label: 'Automation Engine v2', icon: Workflow },
        { id: 'productivity', label: 'Productivity Suite', icon: CalendarCheck },
        { id: 'contacts', label: 'Contacts Database', icon: Users },
        {
          id: 'whatsapp',
          label: 'App Centre',
          icon: LayoutGrid,
          badge: unreadWhatsapp + unreadNotifications,
        },
      ],
    },
    {
      title: 'System & Memory',
      items: [
        { id: 'connectivity', label: 'WiFi & Hotspot', icon: Wifi },
        { id: 'hardware', label: 'Hardware Center', icon: Cpu },
        { id: 'memory', label: '3-Layer Memory', icon: Database },
        { id: 'activity', label: 'Activity Center', icon: Activity },
      ],
    },
    {
      title: 'System Config',
      items: [
        { id: 'settings', label: 'Settings Center', icon: Settings },
        { id: 'code', label: 'Desktop Python', icon: Code2 },
      ],
    },
  ];

  const renderLinks = (isMobile: boolean) => (
    <div className="space-y-5">
      {onOpenAi && (
        <button
          type="button"
          onClick={() => {
            onOpenAi();
            if (isMobile) onCloseMobile();
          }}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-cyan-200 bg-sky-500/15 hover:bg-sky-500/25 border border-cyan-400/35 rounded-lg transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-cyan-300" aria-hidden="true" />
            <span>JARVIS AI</span>
          </span>
          <span className="text-[11px] font-mono text-cyan-300">Swipe →</span>
        </button>
      )}
      {onReplayIntro && (
        <button
          type="button"
          data-testid="sidebar-replay-intro-btn"
          onClick={() => {
            onReplayIntro();
            if (isMobile) onCloseMobile();
          }}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-mono font-semibold text-[#e0fbff] bg-[#061830]/90 hover:bg-[#0b274d] border border-[#00f0ff]/40 rounded-lg transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <RotateCcw className="w-3.5 h-3.5 text-[#ffd700]" aria-hidden="true" />
            <span>Replay Intro</span>
          </span>
          <span className="text-[10px] text-[#00f0ff]">HUD</span>
        </button>
      )}
      {(onToggleFx || onToggleSfxMute) && (
        <div className="space-y-1.5 rounded-xl border border-slate-800/80 bg-slate-900/55 px-3 py-2.5">
          {onToggleFx && (
            <button
              type="button"
              data-testid="sidebar-fx-toggle"
              onClick={onToggleFx}
              role="switch"
              aria-checked={!fxEnabled}
              className="w-full flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer"
            >
              <span>Reduced Motion / FX OFF</span>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  !fxEnabled
                    ? 'bg-cyan-500/35 border-[#00f0ff]'
                    : 'bg-slate-800 border-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                    !fxEnabled ? 'translate-x-4' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
          )}
          {onToggleSfxMute && (
            <button
              type="button"
              data-testid="sidebar-sound-toggle"
              onClick={onToggleSfxMute}
              role="switch"
              aria-checked={!sfxMuted}
              className="w-full flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer pt-1 border-t border-slate-800/80"
            >
              <span>Sound effects</span>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  !sfxMuted
                    ? 'bg-cyan-500/35 border-[#00f0ff]'
                    : 'bg-slate-800 border-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                    !sfxMuted ? 'translate-x-4' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
          )}
        </div>
      )}
      {onOpenTerminal && (
        <button
          type="button"
          onClick={() => {
            onOpenTerminal();
            if (isMobile) onCloseMobile();
          }}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-mono font-semibold text-slate-200 bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-sky-400" aria-hidden="true" />
            <span>CLI Terminal</span>
          </span>
          <span className="text-[10px] text-slate-400">&gt;_</span>
        </button>
      )}
      {groups.map((group) => (
        <div key={group.title} className="space-y-1">
          <p className="px-3 text-xs font-medium text-slate-400">
            {group.title}
          </p>
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTab(item.id);
                      if (isMobile) onCloseMobile();
                    }}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'bg-sky-500/15 text-sky-300 border border-sky-400/30'
                        : 'text-slate-300 hover:text-white hover:bg-slate-800/60 border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-sky-400' : 'text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.label}</span>
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0 shadow-[0_0_8px_rgba(56,189,248,0.9)]"
                        />
                      )}
                    </span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="text-xs font-mono tabular-nums text-sky-300 shrink-0">
                        {item.badge}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      <div className="pt-3 border-t border-slate-800/80 px-3 text-xs text-slate-400 space-y-1">
        <p>Runtime Mode</p>
        <p className="font-medium text-slate-200">
          {offlineMode ? 'Offline Rule Engine Active' : 'Hybrid Online + Local'}
        </p>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent 240px glassmorphism sidebar */}
      <aside
        aria-label="JARVIS OS Modules"
        className="hidden lg:block w-60 shrink-0 glass-panel rounded-xl p-4 self-start sticky top-20"
      >
        {renderLinks(false)}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-950/80 backdrop-blur-sm flex"
          role="dialog"
          aria-modal="true"
          aria-label="JARVIS OS Navigation Menu"
        >
          <div className="w-72 max-w-[84vw] h-full bg-slate-950 border-r border-slate-800 p-4 overflow-y-auto space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800">
              <span className="font-display text-base font-bold text-slate-100">
                JARVIS OS v2
              </span>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation menu"
                className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            {renderLinks(true)}
          </div>
          <button
            type="button"
            aria-label="Close overlay"
            onClick={onCloseMobile}
            className="flex-1 cursor-pointer"
          />
        </div>
      )}
    </>
  );
}
