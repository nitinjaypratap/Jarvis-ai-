import type { User } from 'firebase/auth';
import {
  LogOut,
  Menu,
  RefreshCw,
  Sparkles,
  UserCircle2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { WorkspaceTab } from '../types/jarvis';
import {
  DEFAULT_SHARED_ANIMATION_SETTINGS,
  HEADER_FIXED_GIF_TAG_ID,
  type SharedAnimationSettings,
} from '../utils/animationTagRegistry';
import { AnimatedTextTag } from './AnimatedTextTag';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  onOpenMobileMenu: () => void;
  onOpenAi?: () => void;
  onOpenStudy?: () => void;
  onOpenTerminal?: () => void;
  onOpenChronos?: () => void;
  sfxMuted?: boolean;
  onToggleSfxMute?: () => void;
  user: User | null;
  authReady: boolean;
  isSigningIn?: boolean;
  isSyncing?: boolean;
  onSignIn: () => void;
  onSyncGoogle?: () => void;
  onSignOut: () => void;
  isGuestMode?: boolean;
  animationSettings?: SharedAnimationSettings;
  replayKey?: number;
}

const PRIMARY_LINKS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'command', label: 'Console' },
  { id: 'brain', label: 'AI Brain' },
  { id: 'screencast_guide', label: 'Screencasting Guide' },
  { id: 'productivity', label: 'Productivity' },
  { id: 'whatsapp', label: 'App Centre' },
  { id: 'commands', label: 'Automation v2' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  onOpenMobileMenu,
  onOpenAi,
  onOpenStudy,
  sfxMuted = true,
  onToggleSfxMute,
  user,
  authReady,
  isSigningIn = false,
  isSyncing = false,
  onSignIn,
  onSyncGoogle,
  onSignOut,
  isGuestMode = false,
  animationSettings = DEFAULT_SHARED_ANIMATION_SETTINGS,
  replayKey = 0,
}: TopBarProps) {
  const firstName = user?.displayName?.split(' ')[0] || user?.email?.split('@')[0] || 'Account';

  return (
    <header className="w-full max-w-full overflow-x-hidden bg-[#030916]/90 backdrop-blur-xl border-b border-[#00f0ff]/25 sticky top-0 z-30 pt-[env(safe-area-inset-top)] shadow-[0_6px_28px_rgba(0,0,0,0.45)]">
      <div className="max-w-[1440px] w-full mx-auto px-2 sm:px-6 h-14 flex items-center justify-between gap-1.5 sm:gap-5 min-w-0">
        {/* Left: Hamburger + Glowing Cyan JARVIS Wordmark */}
        <div className="flex items-center gap-1 sm:gap-3 shrink-0 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open workspace navigation"
            className="lg:hidden p-1.5 sm:p-2 -ml-1 text-cyan-200 hover:text-white rounded-lg hover:bg-slate-800/70 cursor-pointer"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              onSelectTab('command');
            }}
            className="font-display text-lg font-extrabold tracking-tight whitespace-nowrap shrink-0"
          >
            <AnimatedTextTag
              text="JARVIS"
              target="header_wordmark"
              settings={{
                ...animationSettings,
                tagId: HEADER_FIXED_GIF_TAG_ID,
              }}
              replayKey={replayKey}
              testId="header-jarvis-wordmark"
            />
          </a>
        </div>

        {/* Desktop Quick Navigation */}
        <nav
          aria-label="Quick workspace navigation"
          className="hidden md:flex items-center gap-4 lg:gap-5 h-full overflow-x-auto no-scrollbar"
        >
          {PRIMARY_LINKS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`topbar-nav-${item.id}`}
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative h-full inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive ? 'text-sky-300' : 'text-slate-300 hover:text-white'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full transition-opacity ${
                    isActive
                      ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)] opacity-100'
                      : 'bg-sky-400/0 opacity-0'
                  }`}
                />
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-sky-400"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right: Chamfered Cyber Tags — STUDY | AI | SYNC / LOGIN (+ subtle SFX mute toggle) */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0 min-w-0">
          {onOpenStudy && (
            <button
              type="button"
              data-testid="topbar-study-btn"
              onClick={onOpenStudy}
              title="Open Study & Schedule HUD"
              className="jarvis-chamfer-sm relative inline-flex items-center justify-center px-2 sm:px-3 py-1.5 text-[10px] sm:text-[11px] font-mono font-bold tracking-[0.1em] sm:tracking-[0.14em] text-[#f8fafc] bg-gradient-to-b from-[#0b1f3b]/95 to-[#061224]/95 border border-[#00f0ff]/65 hover:border-[#ffd700] shadow-[0_0_12px_rgba(0,240,255,0.28),inset_0_-2px_0_rgba(255,215,0,0.65)] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              STUDY
            </button>
          )}

          {onOpenAi && (
            <button
              type="button"
              data-testid="open-ai-btn"
              onClick={onOpenAi}
              title="Open JARVIS AI (or swipe right / Alt+→)"
              className="jarvis-chamfer-sm relative inline-flex items-center gap-1 px-2 sm:px-3 py-1.5 text-[10px] sm:text-[11px] font-mono font-bold tracking-[0.1em] sm:tracking-[0.14em] text-[#e0fbff] bg-gradient-to-b from-[#09294f]/95 to-[#06172d]/95 border border-[#00f0ff]/75 hover:border-[#ffd700] shadow-[0_0_14px_rgba(0,240,255,0.34),inset_0_-2px_0_rgba(255,215,0,0.55)] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3 h-3 text-[#00f0ff]" aria-hidden="true" />
              <span>AI</span>
            </button>
          )}

          {!isGuestMode && (
            !authReady ? (
              <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap shrink-0 px-1">
                ...
              </span>
            ) : user ? (
              <div className="flex items-center gap-1.5">
                {onSyncGoogle && (
                  <button
                    type="button"
                    data-testid="topbar-sync-btn"
                    onClick={onSyncGoogle}
                    disabled={isSyncing}
                    aria-label="Sync Google Calendar and Tasks"
                    title="Sync Google Calendar & Tasks"
                    className="jarvis-chamfer-sm inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-[10px] sm:text-[11px] font-mono font-semibold tracking-[0.08em] text-[#e0fbff] bg-[#081f38]/90 hover:bg-[#0d3054] border border-[#00f0ff]/60 shadow-[0_0_12px_rgba(0,240,255,0.22),inset_0_-2px_0_rgba(255,215,0,0.45)] disabled:opacity-60 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 text-[#00f0ff] ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span className="hidden sm:inline">{isSyncing ? 'SYNCING' : 'SYNC'}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="topbar-signout-btn"
                  onClick={onSignOut}
                  aria-label={`Sign out (${firstName})`}
                  title={`Signed in as ${user.email || firstName}. Click to sign out.`}
                  className="jarvis-chamfer-sm inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-[10px] sm:text-[11px] font-mono font-medium text-slate-100 bg-[#0a182d]/90 hover:bg-slate-800 border border-[#00f0ff]/35 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span className="hidden sm:inline max-w-[74px] truncate">{firstName}</span>
                  <LogOut className="w-3 h-3 text-cyan-300 shrink-0" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid="topbar-signin-btn"
                onClick={onSignIn}
                disabled={isSigningIn || isSyncing}
                aria-label="Sync or Sign in with Google"
                className="jarvis-chamfer-sm inline-flex items-center gap-1 px-2 sm:px-3 py-1.5 text-[10px] sm:text-[11px] font-mono font-bold tracking-[0.06em] sm:tracking-[0.09em] text-[#f8fafc] bg-gradient-to-b from-[#0b2342]/95 to-[#061326]/95 border border-[#00f0ff]/70 hover:border-[#ffd700] shadow-[0_0_14px_rgba(0,240,255,0.28),inset_0_-2px_0_rgba(255,215,0,0.65)] disabled:opacity-60 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserCircle2 className="w-3 h-3 text-[#00f0ff] shrink-0" aria-hidden="true" />
                <span className="sm:hidden">{isSigningIn ? '...' : 'SYNC'}</span>
                <span className="hidden sm:inline">{isSigningIn ? 'SYNC...' : 'SYNC / LOGIN'}</span>
              </button>
            )
          )}

          {onToggleSfxMute && (
            <button
              type="button"
              data-testid="topbar-sfx-mute-btn"
              onClick={onToggleSfxMute}
              aria-label={sfxMuted ? 'Unmute holographic video audio' : 'Mute holographic video audio'}
              title={sfxMuted ? 'Audio muted — tap to enable' : 'Audio enabled — tap to mute'}
              className="p-1.5 text-cyan-200 hover:text-white bg-[#071429]/85 hover:bg-[#0c2345] border border-[#00f0ff]/35 rounded-lg transition-colors shrink-0 cursor-pointer"
            >
              {sfxMuted ? (
                <VolumeX className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-[#00f0ff]" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

