import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Lock,
  Search,
  Send,
  Settings,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type {
  ContactProfile,
  JarvisContact,
  JarvisNotification,
  WhatsAppChatThread,
} from '../types/jarvis';
import {
  type AppChatMessage,
  DEFAULT_PHONE_APPS,
  type PhoneAppEntry,
  type ScheduledWhatsAppMessage,
  getAppCommandChips,
  loadAppChatHistory,
  routeAppCommand,
  saveAppChatHistory,
} from '../utils/appCentre';
import { buildYouTubeAutoPlayUrls, extractYouTubeQuery } from '../utils/commandRoutines';
import { openExternalUrl } from '../lib/nativeBridge';
import { AppBrandIcon } from './miniapps/AppBrandIcon';
import { VoiceDictationButton } from './VoiceDictationButton';
import { GENERAL_APP, getAppById } from '../appAware/automation/appRegistry';
import { defaultSkillLibraryStore } from '../appAware/skills/skillStore';
import { SkillLibraryDrawer } from '../appAware/ui/SkillLibraryDrawer';
import { WhatsAppWorkspacePanel } from './appCentre/WhatsAppWorkspacePanel';
import { YouTubeWorkspacePanel } from './appCentre/YouTubeWorkspacePanel';
import { JarvisGalleryWorkspace } from './gallery/JarvisGalleryWorkspace';
import type { ChronosTabId } from '../chronos/types';

interface AppCentreViewProps {
  contacts: JarvisContact[];
  threads: WhatsAppChatThread[];
  notifications: JarvisNotification[];
  offlineModeForced: boolean;
  initialSelectedContact?: JarvisContact | null;
  initialAppId?: string | null;
  scheduledMessages: ScheduledWhatsAppMessage[];
  onSaveScheduledMessage: (msg: ScheduledWhatsAppMessage) => void;
  onCancelScheduledMessage: (id: string) => void;
  onSendScheduledNow: (msg: ScheduledWhatsAppMessage) => void;
  onSelectThread: (threadId: string) => void;
  onMarkNotificationRead: (id: string) => void;
  onReadNotificationsAloud: () => void;
  onOpenWhatsAppDirect: (
    label: string,
    url: string,
    profile?: ContactProfile | null,
    messageBody?: string,
  ) => void;
  onRequestExternalLaunch: (
    label: string,
    url: string,
    profile?: ContactProfile | null,
    messageBody?: string,
  ) => void;
  onPlacePhoneCall: (phone: string, profile?: ContactProfile | null) => void;
  onOpenWhatsAppCall: (phone: string, profile?: ContactProfile | null) => void;
  onOpenWhatsAppVideo: (phone: string, profile?: ContactProfile | null) => void;
  onDelegateCommand: (command: string) => Promise<void>;
  onOpenDevicePanel: (panel: 'wifi' | 'bluetooth' | 'hotspot' | 'brightness' | 'mobile_data') => void;
  onSpeakFeedback: (text: string) => void;
  onOpenChronos?: (tab?: ChronosTabId) => void;
  onOpenQuantum?: () => void;
  blockedAppCentreIds?: string[];
  activeLockTaskTitle?: string | null;
  onOpenFocusLock?: () => void;
}

export function AppCentreView({
  contacts,
  threads,
  notifications,
  offlineModeForced,
  initialSelectedContact,
  initialAppId,
  scheduledMessages,
  onSaveScheduledMessage,
  onCancelScheduledMessage,
  onSendScheduledNow,
  onSelectThread,
  onMarkNotificationRead,
  onReadNotificationsAloud,
  onOpenWhatsAppDirect,
  onRequestExternalLaunch,
  onPlacePhoneCall,
  onOpenWhatsAppCall,
  onOpenWhatsAppVideo,
  onDelegateCommand,
  onOpenDevicePanel,
  onSpeakFeedback,
  onOpenChronos,
  onOpenQuantum,
  blockedAppCentreIds = [],
  activeLockTaskTitle = null,
  onOpenFocusLock,
}: AppCentreViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAppId, setSelectedAppId] = useState<string | null>(
    initialSelectedContact ? 'whatsapp' : initialAppId || null,
  );
  const [globalInput, setGlobalInput] = useState('');
  const [appCommandInput, setAppCommandInput] = useState('');
  const [appHistory, setAppHistory] = useState<AppChatMessage[]>([]);
  const [lastGlobalNotice, setLastGlobalNotice] = useState<string | null>(null);
  const [ytEmbedUrl, setYtEmbedUrl] = useState<string | null>(null);
  const [skillDrawerOpen, setSkillDrawerOpen] = useState(false);
  const [skillsVersion, setSkillsVersion] = useState(0);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const appCmdRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const globalInputRef = useRef<HTMLInputElement | null>(null);

  // Auto-populated standard installed phone apps (Add App UI removed)
  const allApps = DEFAULT_PHONE_APPS;
  const selectedApp = useMemo(
    () => (selectedAppId ? allApps.find((a) => a.id === selectedAppId) || null : null),
    [allApps, selectedAppId],
  );
  const activeSkillAppContext = useMemo(() => {
    if (!selectedApp) return GENERAL_APP;
    if (selectedApp.id === 'whatsapp') return getAppById('com.whatsapp');
    if (selectedApp.id === 'youtube') return getAppById('com.google.android.youtube');
    if (selectedApp.id === 'settings') return getAppById('com.android.settings');
    return getAppById(selectedApp.packageName || selectedApp.id);
  }, [selectedApp]);
  const enabledSkillsCount = useMemo(() => {
    void skillsVersion;
    return defaultSkillLibraryStore.getEnabledSkillsForApp(
      activeSkillAppContext.appId,
      activeSkillAppContext.packageName,
    ).length;
  }, [activeSkillAppContext.appId, activeSkillAppContext.packageName, skillsVersion]);

  useEffect(() => {
    if (initialSelectedContact) {
      setSelectedAppId('whatsapp');
    }
  }, [initialSelectedContact]);

  useEffect(() => {
    setYtEmbedUrl(null);
    if (!selectedAppId) {
      setAppHistory([]);
      return;
    }
    setAppHistory(loadAppChatHistory(selectedAppId));
  }, [selectedAppId]);

  useEffect(() => {
    if (chatEndRef.current && appHistory.length > 0) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [appHistory.length]);

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allApps;
    return allApps.filter(
      (app) =>
        app.name.toLowerCase().includes(q) ||
        app.category.toLowerCase().includes(q) ||
        app.keywords.some((k) => k.toLowerCase().includes(q)),
    );
  }, [allApps, searchQuery]);

  const appendAppMessages = (appId: string, additions: AppChatMessage[]) => {
    setAppHistory((prev) => {
      const next = [...prev, ...additions].slice(-100);
      saveAppChatHistory(appId, next);
      return next;
    });
  };

  const executeRoutedCommand = async (rawCommand: string, forcedApp: PhoneAppEntry | null) => {
    const trimmed = rawCommand.trim();
    if (!trimmed) return;

    const routed = routeAppCommand(trimmed, forcedApp, allApps);

    if (!routed) {
      setLastGlobalNotice(`No specific app detected — sent "${trimmed}" to JARVIS Console.`);
      await onDelegateCommand(trimmed);
      return;
    }

    const nowLabel = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    const targetAppId = routed.appId;

    // YouTube Auto-Play fix: extract clean query and launch + stage auto-playing iframe
    let launchUrl = routed.launchUrl;
    let replyText = routed.replyText;
    if (targetAppId === 'youtube' && !/^trending$/i.test(trimmed)) {
      const q = extractYouTubeQuery(trimmed) || trimmed;
      const yt = buildYouTubeAutoPlayUrls(q);
      launchUrl = yt.searchUrl;
      setYtEmbedUrl(yt.embedAutoPlayUrl);
      replyText = `Auto-playing "${yt.query}" on YouTube.`;
    }

    if (routed.delegateAction === 'open_chronos') {
      const tab = (routed.delegateValue as ChronosTabId) || 'clock';
      setLastGlobalNotice(replyText);
      onOpenChronos?.(tab);
      return;
    }

    if (routed.delegateAction === 'open_quantum') {
      setLastGlobalNotice(replyText);
      onOpenQuantum?.();
      return;
    }

    if (blockedAppCentreIds.includes(targetAppId)) {
      const msg = `${routed.appName} is locked by Focus Guard${activeLockTaskTitle ? ` (${activeLockTaskTitle})` : ''}. Submit proof to unlock.`;
      setLastGlobalNotice(msg);
      onSpeakFeedback(msg);
      onOpenFocusLock?.();
      return;
    }

    if (!forcedApp) {
      setSelectedAppId(targetAppId);
      const existing = loadAppChatHistory(targetAppId);
      const updated = [
        ...existing,
        { id: `u_${Date.now()}`, role: 'user' as const, text: trimmed, timestamp: nowLabel },
        {
          id: `j_${Date.now() + 1}`,
          role: 'jarvis' as const,
          text: replyText,
          timestamp: nowLabel,
          launchUrl,
          launchLabel: routed.launchLabel,
        },
      ].slice(-100);
      saveAppChatHistory(targetAppId, updated);
      setAppHistory(updated);
    } else {
      appendAppMessages(targetAppId, [
        { id: `u_${Date.now()}`, role: 'user', text: trimmed, timestamp: nowLabel },
        {
          id: `j_${Date.now() + 1}`,
          role: 'jarvis',
          text: replyText,
          timestamp: nowLabel,
          launchUrl,
          launchLabel: routed.launchLabel,
        },
      ]);
    }

    onSpeakFeedback(replyText);

    if (launchUrl) {
      openExternalUrl(launchUrl);
      return;
    }

    if (routed.delegateAction === 'schedule_whatsapp') {
      document.getElementById('whatsapp-schedule-section')?.scrollIntoView({ behavior: 'smooth' });
      return;
    }

    if (routed.delegateAction === 'settings_panel') {
      const panel = routed.delegateValue;
      if (
        panel === 'wifi' ||
        panel === 'bluetooth' ||
        panel === 'brightness' ||
        panel === 'hotspot' ||
        panel === 'mobile_data'
      ) {
        onOpenDevicePanel(panel);
      } else {
        await onDelegateCommand(trimmed);
      }
      return;
    }

    if (
      routed.delegateAction === 'whatsapp_send' ||
      routed.delegateAction === 'whatsapp_call' ||
      routed.delegateAction === 'whatsapp_video' ||
      routed.delegateAction === 'call' ||
      routed.delegateAction === 'general_command'
    ) {
      await onDelegateCommand(trimmed);
    }
  };

  // DEDICATED APP WORKSPACE
  if (selectedApp) {
    const chips = getAppCommandChips(selectedApp.id);
    const launchUrl = selectedApp.fallbackUrl || selectedApp.deepLink;
    const isMiniApp = selectedApp.id === 'chronos' || selectedApp.id === 'quantum';

    const isWhatsApp = selectedApp.id === 'whatsapp';
    const isYouTube = selectedApp.id === 'youtube';
    const isPhotos = selectedApp.id === 'photos';

    return (
      <div className="w-full max-w-full min-w-0 overflow-x-hidden space-y-4">
        {/* Dedicated App Header */}
        <section className="glass-panel rounded-xl p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full max-w-full min-w-0 overflow-x-hidden">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 w-full sm:w-auto sm:flex-1">
            <button
              type="button"
              onClick={() => setSelectedAppId(null)}
              aria-label="Back to App Centre grid"
              className="p-2 text-slate-300 hover:text-white bg-slate-900 border border-slate-700 rounded-lg shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-slate-900 border border-slate-700 flex items-center justify-center shrink-0">
              <AppBrandIcon iconKey={selectedApp.iconKey} className="w-6 h-6 sm:w-7 sm:h-7" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-slate-100 truncate">
                  {selectedApp.name}
                </h1>
                <span className="px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold text-sky-200 bg-sky-500/20 border border-sky-400/40 rounded-md shrink-0">
                  {isMiniApp
                    ? 'HUD Mini-App'
                    : isWhatsApp || isYouTube || isPhotos
                      ? 'Workspace'
                      : 'Selected App'}
                </span>
              </div>
              <p className="text-xs text-slate-400 truncate">
                {isMiniApp
                  ? `Running native in-app ${selectedApp.name} widget inside App Centre.`
                  : isPhotos
                    ? 'Real Android Gallery with Ask JARVIS AI Vision & WhatsApp Share.'
                    : `Scoped controls & Skill Cards for ${selectedApp.name}.`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0 w-full sm:w-auto">
            <button
              type="button"
              data-testid="app-centre-settings-btn"
              onClick={() => setSkillDrawerOpen(true)}
              aria-label="Open App Center Settings & Skill Library"
              title="PDF/Doc → JSON Skill Card & Skill Library"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-cyan-200 bg-cyan-500/12 hover:bg-cyan-500/20 border border-cyan-400/40 rounded-lg cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Settings</span>
              <span className="px-1 rounded bg-cyan-400/20 text-[10px] font-mono text-cyan-100">
                {enabledSkillsCount}
              </span>
            </button>
            {!isMiniApp && launchUrl && (
              <button
                type="button"
                onClick={() => openExternalUrl(launchUrl)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                <span>Open</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </section>

        {/* Direct HUD Suite Launchers */}
        {selectedApp.id === 'chronos' && (
          <section className="glass-panel rounded-xl p-6 text-center space-y-3 border border-amber-400/30">
            <p className="text-sm text-slate-200">
              AI Clock, Orbital Dial, Alarms &amp; Focus-Lock Schedule Timetable HUD.
            </p>
            <button
              type="button"
              onClick={() => onOpenChronos?.('clock')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-xl cursor-pointer"
            >
              Launch CHRONOS HUD
            </button>
          </section>
        )}
        {selectedApp.id === 'quantum' && (
          <section className="glass-panel rounded-xl p-6 text-center space-y-3 border border-cyan-400/30">
            <p className="text-sm text-slate-200">
              Standard, Scientific, Unit Converter &amp; AR Camera Calculator HUD.
            </p>
            <button
              type="button"
              onClick={() => onOpenQuantum?.()}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-xl cursor-pointer"
            >
              Launch QUANTUM HUD
            </button>
          </section>
        )}

        {/* In-app YouTube Auto-Play Player */}
        {selectedApp.id === 'youtube' && ytEmbedUrl && (
          <section className="glass-panel rounded-xl p-4 space-y-2.5 border border-rose-500/30">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-100">YouTube Auto-Play Stream</span>
              <button
                type="button"
                onClick={() => setYtEmbedUrl(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                Hide Player
              </button>
            </div>
            <div className="aspect-video w-full rounded-lg overflow-hidden bg-slate-950 border border-slate-800">
              <iframe
                src={ytEmbedUrl}
                title="YouTube Auto-Play"
                allow="autoplay; encrypted-media; picture-in-picture"
                allowFullScreen
                className="w-full h-full"
              />
            </div>
          </section>
        )}

        {/* Per-App Chat History + Command Bar (for external apps other than WhatsApp/YouTube/Photos) */}
        {!isMiniApp && !isWhatsApp && !isYouTube && !isPhotos && (
          <section className="glass-panel rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-3 border-b border-slate-800/80 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-200">
                {selectedApp.name} Command History
              </h2>
              {appHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAppHistory([]);
                    saveAppChatHistory(selectedApp.id, []);
                  }}
                  className="text-xs text-slate-400 hover:text-rose-300 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            <div
              data-testid="app-workspace-history"
              className="p-5 space-y-3 max-h-[340px] min-h-[150px] overflow-y-auto"
            >
              {appHistory.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  No commands sent to {selectedApp.name} yet. Tap a chip or type below.
                </p>
              ) : (
                appHistory.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col gap-1 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed ${
                        msg.role === 'user'
                          ? 'bg-sky-400 text-slate-950 font-medium'
                          : 'bg-slate-950/80 border border-slate-800 text-slate-100'
                      }`}
                    >
                      <p>{msg.text}</p>
                      {msg.launchUrl && (
                        <button
                          type="button"
                          onClick={() => openExternalUrl(msg.launchUrl!)}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-sky-300 hover:underline cursor-pointer"
                        >
                          {msg.launchLabel || `Open ${selectedApp.name}`}
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-500 tabular-nums">{msg.timestamp}</span>
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Command Chips */}
            <div className="px-4 py-2.5 border-t border-slate-800/80 bg-slate-950/50 flex flex-wrap gap-1.5">
              {chips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    setAppCommandInput(chip);
                    void executeRoutedCommand(chip, selectedApp);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-sky-200 bg-slate-900 hover:bg-sky-500/20 border border-slate-700 hover:border-sky-400/40 rounded-lg cursor-pointer"
                >
                  {chip}
                </button>
              ))}
            </div>

            {/* Pinned Command Bar */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const cmd = appCommandInput.trim();
                if (!cmd) return;
                setAppCommandInput('');
                void executeRoutedCommand(cmd, selectedApp);
              }}
              className="p-3 sm:p-4 border-t border-slate-800/80 flex items-center gap-2 bg-slate-950/70"
            >
              <label htmlFor="app-workspace-command-input" className="sr-only">
                Command for {selectedApp.name}
              </label>
              <input
                ref={appCmdRef}
                id="app-workspace-command-input"
                type="text"
                value={appCommandInput}
                onChange={(e) => setAppCommandInput(e.target.value)}
                placeholder={`Give any command for ${selectedApp.name}…`}
                className="flex-1 min-w-0 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
              <VoiceDictationButton
                value={appCommandInput}
                onChangeValue={setAppCommandInput}
                inputRef={appCmdRef}
                label={`Dictate command for ${selectedApp.name}`}
              />
              <button
                type="submit"
                disabled={!appCommandInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-800 disabled:text-slate-500 rounded-lg shrink-0 cursor-pointer"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                Run
              </button>
            </form>
          </section>
        )}

        {/* Tabbed/Swipeable WhatsApp Workspace + Safety Confirmation Gate */}
        {isWhatsApp && (
          <WhatsAppWorkspacePanel
            contacts={contacts}
            threads={threads}
            notifications={notifications}
            offlineModeForced={offlineModeForced}
            initialSelectedContact={initialSelectedContact}
            scheduledMessages={scheduledMessages}
            skillStore={defaultSkillLibraryStore}
            skillsVersion={skillsVersion}
            onSaveScheduledMessage={onSaveScheduledMessage}
            onCancelScheduledMessage={onCancelScheduledMessage}
            onSendScheduledNow={onSendScheduledNow}
            onSelectThread={onSelectThread}
            onMarkNotificationRead={onMarkNotificationRead}
            onReadNotificationsAloud={onReadNotificationsAloud}
            onOpenWhatsAppDirect={onOpenWhatsAppDirect}
            onRequestExternalLaunch={onRequestExternalLaunch}
            onPlacePhoneCall={onPlacePhoneCall}
            onOpenWhatsAppCall={onOpenWhatsAppCall}
            onOpenWhatsAppVideo={onOpenWhatsAppVideo}
            onSpeakFeedback={onSpeakFeedback}
          />
        )}

        {/* Matching Tabbed/Swipeable YouTube Workspace */}
        {isYouTube && (
          <YouTubeWorkspacePanel
            skillStore={defaultSkillLibraryStore}
            skillsVersion={skillsVersion}
            onSpeakFeedback={onSpeakFeedback}
          />
        )}

        {/* Phase 03.6 Real Android Gallery + Ask JARVIS AI Workspace */}
        {isPhotos && (
          <JarvisGalleryWorkspace
            contacts={contacts}
            threads={threads}
            onSpeakFeedback={onSpeakFeedback}
            onOpenWhatsAppDirect={onOpenWhatsAppDirect}
          />
        )}

        {/* App Center Settings → PDF / Doc → JSON Skill Card & Skill Library */}
        <SkillLibraryDrawer
          open={skillDrawerOpen}
          onClose={() => setSkillDrawerOpen(false)}
          activeApp={activeSkillAppContext}
          skillStore={defaultSkillLibraryStore}
          skillsVersion={skillsVersion}
          onSkillsChanged={() => setSkillsVersion((v) => v + 1)}
        />
      </div>
    );
  }

  // APP CENTRE LANDING GRID (auto-populated installed apps + CHRONOS & QUANTUM HUD cards)
  return (
    <div className="w-full max-w-full min-w-0 overflow-x-hidden space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold text-slate-100">App Centre</h1>
          <p className="text-sm text-slate-400">
            Auto-populated installed apps with native brand icons, tabbed WhatsApp &amp; YouTube workspaces, and JSON Skill Card tools.
          </p>
        </div>
        <button
          type="button"
          data-testid="app-centre-settings-btn"
          onClick={() => setSkillDrawerOpen(true)}
          aria-label="Open App Center Settings & Skill Library"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-cyan-200 bg-cyan-500/12 hover:bg-cyan-500/20 border border-cyan-400/40 shrink-0 cursor-pointer transition-colors"
        >
          <Settings className="w-4 h-4" aria-hidden="true" />
          <span>Settings &amp; Skills</span>
        </button>
      </div>

      {blockedAppCentreIds.length > 0 && (
        <button
          type="button"
          data-testid="app-centre-focus-lock-banner"
          onClick={() => onOpenFocusLock?.()}
          className="w-full text-left rounded-xl p-3.5 bg-rose-500/15 border border-rose-500/50 hover:border-rose-400 flex items-center justify-between gap-3 cursor-pointer transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-rose-300">
                Focus Guard · ACTIVE LOCK
              </p>
              <p className="text-xs text-rose-100/90 truncate">
                {activeLockTaskTitle
                  ? `"${activeLockTaskTitle}" is overdue — tap to submit photo proof and unlock apps.`
                  : 'Distracted apps are locked until photo proof is verified.'}
              </p>
            </div>
          </div>
          <span className="shrink-0 px-2.5 py-1 text-[11px] font-semibold bg-rose-500 text-white rounded-lg">
            Unlock
          </span>
        </button>
      )}

      {/* Smart Global Auto-Router Bar + Search */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <label htmlFor="app-centre-search" className="sr-only">
              Search phone apps
            </label>
            <input
              ref={searchInputRef}
              id="app-centre-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search apps (YouTube, WhatsApp, CHRONOS, QUANTUM…)"
              className="w-full pl-9 pr-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
            />
          </div>
          <VoiceDictationButton
            value={searchQuery}
            onChangeValue={setSearchQuery}
            inputRef={searchInputRef}
            label="Dictate app search"
          />
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const cmd = globalInput.trim();
            if (!cmd) return;
            setGlobalInput('');
            void executeRoutedCommand(cmd, null);
          }}
          className="lg:col-span-7 flex items-center gap-2"
        >
          <label htmlFor="app-centre-auto-route" className="sr-only">
            Auto-route command to any app
          </label>
          <div className="relative flex-1 min-w-0">
            <Sparkles className="w-4 h-4 text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              ref={globalInputRef}
              id="app-centre-auto-route"
              type="text"
              value={globalInput}
              onChange={(e) => setGlobalInput(e.target.value)}
              placeholder='Auto-route: "youtube par gaana play karo", "mom ko msg bhejo"…'
              className="w-full pl-9 pr-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
            />
          </div>
          <VoiceDictationButton
            value={globalInput}
            onChangeValue={setGlobalInput}
            inputRef={globalInputRef}
            label="Dictate auto-route command"
          />
          <button
            type="submit"
            disabled={!globalInput.trim()}
            className="px-4 py-2.5 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-800 disabled:text-slate-500 rounded-lg shrink-0 cursor-pointer"
          >
            Route
          </button>
        </form>
      </div>

      {lastGlobalNotice && (
        <p role="status" className="text-xs text-sky-300">
          {lastGlobalNotice}
        </p>
      )}

      {/* Searchable App Grid */}
      {filteredApps.length === 0 ? (
        <div className="glass-panel rounded-xl p-10 text-center text-sm text-slate-400">
          No installed apps match &ldquo;{searchQuery}&rdquo;.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
          {filteredApps.map((app) => {
            const isChronos = app.id === 'chronos';
            const isQuantum = app.id === 'quantum';
            const isMiniApp = isChronos || isQuantum;
            const isBlocked = blockedAppCentreIds.includes(app.id);
            const badgeCount =
              app.id === 'whatsapp'
                ? threads.reduce((acc, t) => acc + t.unreadCount, 0) +
                  notifications.filter((n) => n.unread).length
                : 0;
            const subtitle = isChronos
              ? 'AI Clock & Schedule HUD'
              : isQuantum
                ? 'AI & AR Calc HUD'
                : isBlocked
                  ? 'Locked by Focus Guard'
                  : app.category;
            return (
              <button
                key={app.id}
                type="button"
                data-testid={`app-tile-${app.id}`}
                onClick={() => {
                  if (isChronos) {
                    if (onOpenChronos) {
                      onOpenChronos('clock');
                      return;
                    }
                  } else if (isQuantum) {
                    if (onOpenQuantum) {
                      onOpenQuantum();
                      return;
                    }
                  } else if (isBlocked) {
                    onSpeakFeedback(`${app.name} is locked. Submit photo proof in CHRONOS Schedule to unlock.`);
                    onOpenFocusLock?.();
                    return;
                  }
                  setSelectedAppId(app.id);
                }}
                className={`glass-panel rounded-xl p-4 flex flex-col items-center gap-2.5 text-center transition-colors cursor-pointer relative group overflow-hidden ${
                  isBlocked
                    ? 'border-rose-500/60 bg-rose-950/25 hover:border-rose-400'
                    : isChronos
                      ? 'hover:border-amber-400/60 border-amber-400/25'
                      : isQuantum
                        ? 'hover:border-cyan-400/60 border-cyan-400/25'
                        : 'hover:border-sky-400/50'
                }`}
              >
                {badgeCount > 0 && !isBlocked && (
                  <span className="absolute top-2.5 right-2.5 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-950 bg-sky-400 rounded-md tabular-nums">
                    {badgeCount}
                  </span>
                )}
                {isMiniApp && (
                  <span
                    className={`absolute top-2 left-2 px-1.5 py-0.5 text-[9px] font-mono uppercase rounded border ${
                      isChronos
                        ? 'text-amber-300 bg-amber-500/15 border-amber-400/35'
                        : 'text-cyan-300 bg-cyan-500/15 border-cyan-400/35'
                    }`}
                  >
                    HUD
                  </span>
                )}
                {isBlocked && (
                  <span className="absolute top-2 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] font-mono font-bold uppercase text-rose-200 bg-rose-600/40 border border-rose-400/60 rounded">
                    <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                    LOCKED
                  </span>
                )}
                <div
                  className={`w-12 h-12 rounded-xl bg-slate-900/90 border flex items-center justify-center relative ${
                    isBlocked
                      ? 'border-rose-500/50 opacity-55'
                      : isChronos
                        ? 'border-amber-400/30 group-hover:border-amber-400/70'
                        : isQuantum
                          ? 'border-cyan-400/30 group-hover:border-cyan-400/70'
                          : 'border-slate-800 group-hover:border-sky-400/40'
                  }`}
                >
                  <AppBrandIcon iconKey={app.iconKey} className="w-8 h-8" />
                </div>
                <div className="min-w-0 w-full">
                  <p className="text-xs font-semibold text-slate-100 truncate">{app.name}</p>
                  <p
                    className={`text-[11px] truncate ${
                      isBlocked ? 'text-rose-300 font-medium' : 'text-slate-400'
                    }`}
                  >
                    {subtitle}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* App Center Settings → PDF / Doc → JSON Skill Card & Skill Library */}
      <SkillLibraryDrawer
        open={skillDrawerOpen}
        onClose={() => setSkillDrawerOpen(false)}
        activeApp={activeSkillAppContext}
        skillStore={defaultSkillLibraryStore}
        skillsVersion={skillsVersion}
        onSkillsChanged={() => setSkillsVersion((v) => v + 1)}
      />
    </div>
  );
}
