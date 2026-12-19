import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Search,
  Send,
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
import { HudCalculatorMiniApp } from './miniapps/HudCalculatorMiniApp';
import { HudClockMiniApp } from './miniapps/HudClockMiniApp';
import { WhatsAppCenterView } from './WhatsAppCenterView';
import { WhatsAppScheduledSection } from './WhatsAppScheduledSection';
import { VoiceDictationButton } from './VoiceDictationButton';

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
    const isMiniApp = selectedApp.id === 'clock' || selectedApp.id === 'calculator';

    return (
      <div className="space-y-5">
        {/* Dedicated App Header */}
        <section className="glass-panel rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSelectedAppId(null)}
              aria-label="Back to App Centre grid"
              className="p-2 text-slate-300 hover:text-white bg-slate-900 border border-slate-700 rounded-lg cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <div className="w-11 h-11 rounded-xl bg-slate-900 border border-slate-700 flex items-center justify-center shrink-0">
              <AppBrandIcon iconKey={selectedApp.iconKey} className="w-7 h-7" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold text-slate-100 truncate">{selectedApp.name}</h1>
                <span className="px-2 py-0.5 text-[11px] font-semibold text-sky-200 bg-sky-500/20 border border-sky-400/40 rounded-md">
                  {isMiniApp ? 'Built-in HUD Mini-App' : 'Selected App'}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {isMiniApp
                  ? `Running native in-app ${selectedApp.name} widget inside App Centre.`
                  : `Every command typed here routes inside ${selectedApp.name} only.`}
              </p>
            </div>
          </div>

          {!isMiniApp && launchUrl && (
            <button
              type="button"
              onClick={() => openExternalUrl(launchUrl)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
            >
              Open {selectedApp.name}
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </section>

        {/* Built-in HUD Mini-Apps */}
        {selectedApp.id === 'clock' && <HudClockMiniApp />}
        {selectedApp.id === 'calculator' && <HudCalculatorMiniApp />}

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

        {/* Per-App Chat History + Command Bar (for external & comms apps) */}
        {!isMiniApp && (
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

        {/* Full Preserved WhatsApp Workspace + Scheduled Messages */}
        {selectedApp.id === 'whatsapp' && (
          <WhatsAppCenterView
            embedded
            contacts={contacts}
            threads={threads}
            notifications={notifications}
            offlineModeForced={offlineModeForced}
            initialSelectedContact={initialSelectedContact}
            onSelectThread={onSelectThread}
            onMarkNotificationRead={onMarkNotificationRead}
            onReadNotificationsAloud={onReadNotificationsAloud}
            onOpenWhatsAppDirect={onOpenWhatsAppDirect}
            onRequestExternalLaunch={onRequestExternalLaunch}
            onPlacePhoneCall={onPlacePhoneCall}
            onOpenWhatsAppCall={onOpenWhatsAppCall}
            onOpenWhatsAppVideo={onOpenWhatsAppVideo}
            scheduledSection={
              <WhatsAppScheduledSection
                contacts={contacts}
                scheduledMessages={scheduledMessages}
                onSaveScheduled={onSaveScheduledMessage}
                onCancelScheduled={onCancelScheduledMessage}
                onSendNow={onSendScheduledNow}
              />
            }
          />
        )}
      </div>
    );
  }

  // APP CENTRE LANDING GRID (auto-populated installed apps + built-in mini-apps)
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-100">App Centre</h1>
        <p className="text-sm text-slate-400">
          Auto-populated installed apps with native brand icons, built-in Clock &amp; Calculator HUD mini-apps, and smart auto-routing.
        </p>
      </div>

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
              placeholder="Search apps (YouTube, WhatsApp, Clock, Calculator…)"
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
            const isMiniApp = app.id === 'clock' || app.id === 'calculator';
            const badgeCount =
              app.id === 'whatsapp'
                ? threads.reduce((acc, t) => acc + t.unreadCount, 0) +
                  notifications.filter((n) => n.unread).length
                : 0;
            return (
              <button
                key={app.id}
                type="button"
                data-testid={`app-tile-${app.id}`}
                onClick={() => setSelectedAppId(app.id)}
                className="glass-panel hover:border-sky-400/50 rounded-xl p-4 flex flex-col items-center gap-2.5 text-center transition-colors cursor-pointer relative group"
              >
                {badgeCount > 0 && (
                  <span className="absolute top-2.5 right-2.5 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-950 bg-sky-400 rounded-md tabular-nums">
                    {badgeCount}
                  </span>
                )}
                {isMiniApp && (
                  <span className="absolute top-2 left-2 px-1.5 py-0.5 text-[9px] font-mono uppercase text-cyan-300 bg-cyan-500/15 border border-cyan-400/30 rounded">
                    HUD
                  </span>
                )}
                <div className="w-12 h-12 rounded-xl bg-slate-900/90 border border-slate-800 group-hover:border-sky-400/40 flex items-center justify-center">
                  <AppBrandIcon iconKey={app.iconKey} className="w-8 h-8" />
                </div>
                <div className="min-w-0 w-full">
                  <p className="text-xs font-semibold text-slate-100 truncate">{app.name}</p>
                  <p className="text-[11px] text-slate-400 truncate">
                    {isMiniApp ? 'In-App Mini-App' : app.category}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
