import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calculator,
  Camera,
  Chrome,
  Clock,
  CreditCard,
  ExternalLink,
  FolderOpen,
  Image as ImageIcon,
  Instagram,
  LayoutGrid,
  Mail,
  MapPin,
  MessageCircle,
  Music,
  Phone,
  Play,
  Plus,
  Search,
  Send,
  Settings,
  ShoppingBag,
  Sparkles,
  Trash2,
  X,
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
  isSafeAppUrl,
  loadAppChatHistory,
  loadCustomApps,
  normalizeAppLaunchTarget,
  routeAppCommand,
  saveAppChatHistory,
  saveCustomApps,
} from '../utils/appCentre';
import { openExternalUrl } from '../lib/nativeBridge';
import { WhatsAppCenterView } from './WhatsAppCenterView';
import { WhatsAppScheduledSection } from './WhatsAppScheduledSection';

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

function renderAppIcon(iconKey: string, className = 'w-5 h-5') {
  switch (iconKey) {
    case 'whatsapp':
      return <MessageCircle className={className} aria-hidden="true" />;
    case 'youtube':
      return <Play className={className} aria-hidden="true" />;
    case 'chrome':
      return <Chrome className={className} aria-hidden="true" />;
    case 'gmail':
      return <Mail className={className} aria-hidden="true" />;
    case 'maps':
      return <MapPin className={className} aria-hidden="true" />;
    case 'phone':
      return <Phone className={className} aria-hidden="true" />;
    case 'camera':
      return <Camera className={className} aria-hidden="true" />;
    case 'settings':
      return <Settings className={className} aria-hidden="true" />;
    case 'instagram':
      return <Instagram className={className} aria-hidden="true" />;
    case 'telegram':
      return <Send className={className} aria-hidden="true" />;
    case 'spotify':
      return <Music className={className} aria-hidden="true" />;
    case 'gpay':
    case 'phonepe':
      return <CreditCard className={className} aria-hidden="true" />;
    case 'files':
      return <FolderOpen className={className} aria-hidden="true" />;
    case 'clock':
      return <Clock className={className} aria-hidden="true" />;
    case 'calculator':
      return <Calculator className={className} aria-hidden="true" />;
    case 'playstore':
      return <ShoppingBag className={className} aria-hidden="true" />;
    case 'photos':
      return <ImageIcon className={className} aria-hidden="true" />;
    default:
      return <LayoutGrid className={className} aria-hidden="true" />;
  }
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
  const [customApps, setCustomApps] = useState<PhoneAppEntry[]>(() => loadCustomApps());
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAppId, setSelectedAppId] = useState<string | null>(
    initialSelectedContact ? 'whatsapp' : initialAppId || null,
  );
  const [showAddForm, setShowAddForm] = useState(false);
  const [newAppName, setNewAppName] = useState('');
  const [newAppTarget, setNewAppTarget] = useState('');
  const [addError, setAddError] = useState<string | null>(null);

  const [globalInput, setGlobalInput] = useState('');
  const [appCommandInput, setAppCommandInput] = useState('');
  const [appHistory, setAppHistory] = useState<AppChatMessage[]>([]);
  const [lastGlobalNotice, setLastGlobalNotice] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const allApps = useMemo(() => [...DEFAULT_PHONE_APPS, ...customApps], [customApps]);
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

    if (!forcedApp) {
      setSelectedAppId(targetAppId);
      const existing = loadAppChatHistory(targetAppId);
      const updated = [
        ...existing,
        { id: `u_${Date.now()}`, role: 'user' as const, text: trimmed, timestamp: nowLabel },
        {
          id: `j_${Date.now() + 1}`,
          role: 'jarvis' as const,
          text: routed.replyText,
          timestamp: nowLabel,
          launchUrl: routed.launchUrl,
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
          text: routed.replyText,
          timestamp: nowLabel,
          launchUrl: routed.launchUrl,
          launchLabel: routed.launchLabel,
        },
      ]);
    }

    onSpeakFeedback(routed.replyText);

    if (routed.launchUrl) {
      openExternalUrl(routed.launchUrl);
      return;
    }

    if (routed.delegateAction === 'schedule_whatsapp') {
      document.getElementById('whatsapp-schedule-section')?.scrollIntoView({ behavior: 'smooth' });
      return;
    }

    if (routed.delegateAction === 'settings_panel') {
      const panel = routed.delegateValue;
      if (panel === 'wifi' || panel === 'bluetooth' || panel === 'brightness' || panel === 'hotspot' || panel === 'mobile_data') {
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

  const handleAddCustomApp = (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    const name = newAppName.trim();
    const rawTarget = newAppTarget.trim();
    if (!name) {
      setAddError('Enter an app name.');
      return;
    }
    if (!isSafeAppUrl(rawTarget)) {
      setAddError('Enter a valid URL (https://...) or Android package name (com.example.app).');
      return;
    }
    const normalized = normalizeAppLaunchTarget(rawTarget);
    if (!normalized) {
      setAddError('Could not parse that URL or package name.');
      return;
    }

    const entry: PhoneAppEntry = {
      id: `custom_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36)}`,
      name,
      category: 'Utilities',
      deepLink: normalized.deepLink,
      fallbackUrl: normalized.fallbackUrl,
      packageName: normalized.packageName,
      iconKey: 'custom',
      accentColor: 'text-cyan-300',
      keywords: [name.toLowerCase()],
      isCustom: true,
    };

    const next = [...customApps, entry];
    setCustomApps(next);
    saveCustomApps(next);
    setNewAppName('');
    setNewAppTarget('');
    setShowAddForm(false);
  };

  const handleDeleteCustomApp = (id: string) => {
    const next = customApps.filter((a) => a.id !== id);
    setCustomApps(next);
    saveCustomApps(next);
    if (selectedAppId === id) setSelectedAppId(null);
  };

  // DEDICATED APP WORKSPACE
  if (selectedApp) {
    const chips = getAppCommandChips(selectedApp.id);
    const launchUrl = selectedApp.fallbackUrl || selectedApp.deepLink;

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
            <div className={`w-10 h-10 rounded-xl bg-slate-900 border border-slate-700 flex items-center justify-center shrink-0 ${selectedApp.accentColor}`}>
              {renderAppIcon(selectedApp.iconKey, 'w-5 h-5')}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold text-slate-100 truncate">{selectedApp.name}</h1>
                <span className="px-2 py-0.5 text-[11px] font-semibold text-sky-200 bg-sky-500/20 border border-sky-400/40 rounded-md">
                  Selected App
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Every command typed here routes inside {selectedApp.name} only.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {launchUrl && (
              <button
                type="button"
                onClick={() => openExternalUrl(launchUrl)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                Open {selectedApp.name}
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
            {selectedApp.isCustom && (
              <button
                type="button"
                onClick={() => handleDeleteCustomApp(selectedApp.id)}
                aria-label={`Remove custom app ${selectedApp.name}`}
                className="p-2 text-slate-400 hover:text-rose-400 bg-slate-900 border border-slate-700 rounded-lg cursor-pointer"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </section>

        {/* Per-App Chat History + Command Bar */}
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
            className="p-5 space-y-3 max-h-[340px] min-h-[160px] overflow-y-auto"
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
              id="app-workspace-command-input"
              type="text"
              value={appCommandInput}
              onChange={(e) => setAppCommandInput(e.target.value)}
              placeholder={`Give any command for ${selectedApp.name}…`}
              className="flex-1 min-w-0 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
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

  // APP CENTRE LANDING GRID
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">App Centre</h1>
          <p className="text-sm text-slate-400">
            Select any app for its dedicated command workspace, or type a command to auto-route.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddForm((prev) => !prev)}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Add App
        </button>
      </div>

      {/* Add Custom App Form */}
      {showAddForm && (
        <section className="glass-panel rounded-xl p-5 space-y-3 border border-sky-400/30">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Add Custom App</h2>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              aria-label="Close Add App form"
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <form onSubmit={handleAddCustomApp} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4">
              <label htmlFor="custom-app-name" className="block text-xs font-medium text-slate-300 mb-1">
                App Name
              </label>
              <input
                id="custom-app-name"
                type="text"
                value={newAppName}
                onChange={(e) => setNewAppName(e.target.value)}
                placeholder="e.g. Notion"
                className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
            </div>
            <div className="md:col-span-6">
              <label htmlFor="custom-app-url" className="block text-xs font-medium text-slate-300 mb-1">
                URL or Android Package Name
              </label>
              <input
                id="custom-app-url"
                type="text"
                value={newAppTarget}
                onChange={(e) => setNewAppTarget(e.target.value)}
                placeholder="https://notion.so or notion.id"
                className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                className="w-full px-4 py-2 text-sm font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg cursor-pointer"
              >
                Save App
              </button>
            </div>
          </form>
          {addError && <p role="alert" className="text-xs text-rose-300">{addError}</p>}
        </section>
      )}

      {/* Smart Global Auto-Router Bar + Search */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <label htmlFor="app-centre-search" className="sr-only">
            Search phone apps
          </label>
          <input
            id="app-centre-search"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search apps (YouTube, WhatsApp, Maps…)"
            className="w-full pl-9 pr-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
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
              id="app-centre-auto-route"
              type="text"
              value={globalInput}
              onChange={(e) => setGlobalInput(e.target.value)}
              placeholder='Auto-route: "youtube par gaana chalao", "mom ko msg bhejo"…'
              className="w-full pl-9 pr-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
            />
          </div>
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
          No apps match &ldquo;{searchQuery}&rdquo;. Click <strong>Add App</strong> to create a custom entry.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
          {filteredApps.map((app) => {
            const badgeCount =
              app.id === 'whatsapp'
                ? threads.reduce((acc, t) => acc + t.unreadCount, 0) +
                  notifications.filter((n) => n.unread).length
                : 0;
            return (
              <button
                key={app.id}
                type="button"
                onClick={() => setSelectedAppId(app.id)}
                className="glass-panel hover:border-sky-400/50 rounded-xl p-4 flex flex-col items-center gap-2.5 text-center transition-colors cursor-pointer relative group"
              >
                {badgeCount > 0 && (
                  <span className="absolute top-2.5 right-2.5 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-950 bg-sky-400 rounded-md tabular-nums">
                    {badgeCount}
                  </span>
                )}
                <div
                  className={`w-12 h-12 rounded-xl bg-slate-900/90 border border-slate-800 group-hover:border-sky-400/40 flex items-center justify-center ${app.accentColor}`}
                >
                  {renderAppIcon(app.iconKey, 'w-6 h-6')}
                </div>
                <div className="min-w-0 w-full">
                  <p className="text-xs font-semibold text-slate-100 truncate">{app.name}</p>
                  <p className="text-[11px] text-slate-400 truncate">{app.category}</p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
