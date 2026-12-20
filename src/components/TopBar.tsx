import type { User } from 'firebase/auth';
import { Clock, Code2, LogIn, LogOut, Menu, RefreshCw, Sparkles } from 'lucide-react';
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
  onOpenTerminal?: () => void;
  onOpenChronos?: () => void;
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
  onOpenTerminal,
  onOpenChronos,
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
  const initial = firstName.charAt(0).toUpperCase() || 'A';

  return (
    <header className="bg-slate-950/85 backdrop-blur-xl border-b border-slate-800/80 sticky top-0 z-30 pt-[env(safe-area-inset-top)]">
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-6">
        <div className="flex items-center gap-2 sm:gap-3 shrink-0 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open workspace navigation"
            className="lg:hidden p-1.5 sm:p-2 -ml-1 sm:-ml-2 text-slate-300 hover:text-white rounded-lg hover:bg-slate-800/70 cursor-pointer"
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
                  isActive
                    ? 'text-sky-300'
                    : 'text-slate-300 hover:text-white'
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

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onOpenChronos && (
            <button
              type="button"
              data-testid="open-chronos-btn"
              onClick={onOpenChronos}
              aria-label="Open Chronos & Quantum suite"
              title="Open Chronos & Quantum suite"
              className="p-2 text-cyan-300 hover:text-white bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors shrink-0 cursor-pointer"
            >
              <Clock className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          {onOpenTerminal && (
            <button
              type="button"
              data-testid="open-terminal-btn"
              onClick={onOpenTerminal}
              aria-label="Open JARVIS Terminal / CLI Console"
              title="Open JARVIS Terminal / CLI Console"
              className="p-2 text-cyan-300 hover:text-white bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors shrink-0 cursor-pointer"
            >
              <Code2 className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          {onOpenAi && (
            <button
              type="button"
              data-testid="open-ai-btn"
              onClick={onOpenAi}
              title="Open JARVIS AI (or swipe right / Alt+→)"
              className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-cyan-200 bg-sky-500/20 hover:bg-sky-500/30 border border-cyan-400/40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
              <span>AI</span>
            </button>
          )}
          {!isGuestMode && (
            !authReady ? (
              <span className="text-xs text-slate-400 whitespace-nowrap shrink-0">
                Checking...
              </span>
            ) : user ? (
              <div className="flex items-center gap-1.5 sm:gap-2">
                {onSyncGoogle && (
                  <button
                    type="button"
                    onClick={onSyncGoogle}
                    disabled={isSyncing}
                    aria-label="Sync Google Calendar and Tasks"
                    title="Sync Google Calendar & Tasks"
                    className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>{isSyncing ? 'Syncing...' : 'Sync'}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="topbar-signout-btn"
                  onClick={onSignOut}
                  aria-label={`Sign out (${firstName})`}
                  title={`Signed in as ${user.email || firstName}. Click to sign out.`}
                  className="inline-flex items-center gap-1.5 px-2 sm:px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-4 h-4 rounded-full object-cover shrink-0"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="w-4 h-4 rounded-full bg-sky-500/30 text-sky-200 text-[10px] font-bold inline-flex items-center justify-center shrink-0"
                    >
                      {initial}
                    </span>
                  )}
                  <span className="hidden sm:inline max-w-[90px] truncate">{firstName}</span>
                  <LogOut className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid="topbar-signin-btn"
                onClick={onSignIn}
                disabled={isSigningIn || isSyncing}
                aria-label="Sign in with Google"
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-700 disabled:text-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{isSigningIn ? 'Signing in...' : 'Sign In'}</span>
              </button>
            )
          )}
        </div>
      </div>
    </header>
  );
}
