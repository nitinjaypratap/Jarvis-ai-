import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Cast,
  CheckCircle2,
  ChevronRight,
  Menu,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  isNativeAndroid,
  startNativeDraftVoiceTyping,
  stopNativeDraftVoiceTyping,
} from '../../lib/nativeBridge';
import {
  GENERAL_APP,
  QUICK_TARGET_APPS,
  getAppById,
  resolveAppContextFromPackage,
} from '../automation/appRegistry';
import { HybridCommandRouter } from '../automation/hybridRouter';
import { defaultScreenControlAdapter } from '../automation/screenControlAdapter';
import type {
  AppContextEntry,
  ChatMessage,
  CommandRouter,
  InputSource,
  RouteDecision,
  ScreenControlAdapter,
  ScreenControlStatus,
} from '../automation/types';
import {
  createChatMessageId,
  defaultAppChatRepository,
  type AppChatRepository,
} from '../data/appChatStore';
import { defaultSkillLibraryStore, type SkillLibraryStore } from '../skills/skillStore';
import { SkillLibraryDrawer } from './SkillLibraryDrawer';

type VoiceUiState = 'idle' | 'listening' | 'stopped';

interface DraftSpeechEventDetail {
  text?: string | null;
  isFinal?: boolean;
  error?: string | null;
}

interface BrowserSpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface BrowserSpeechRecognitionResultLike {
  isFinal?: boolean;
  0?: BrowserSpeechRecognitionAlternativeLike;
}

interface BrowserSpeechRecognitionEventLike {
  results: ArrayLike<BrowserSpeechRecognitionResultLike>;
}

interface BrowserSpeechRecognitionErrorEventLike {
  error?: string;
}

interface BrowserSpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: BrowserSpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: BrowserSpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type BrowserSpeechRecognitionCtor = new () => BrowserSpeechRecognitionLike;

function getBrowserSpeechRecognitionCtor(): BrowserSpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: BrowserSpeechRecognitionCtor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function formatMessageTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function getRouteBadgeClasses(route?: RouteDecision): string {
  switch (route) {
    case 'FAST_INTENT':
      return 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300';
    case 'SKILL_DOC':
      return 'border-sky-400/40 bg-sky-500/10 text-sky-300';
    case 'VISUAL_FALLBACK':
      return 'border-amber-400/40 bg-amber-500/10 text-amber-300';
    case 'NEEDS_CONFIRMATION':
      return 'border-amber-300/50 bg-amber-500/15 text-amber-200';
    case 'BLOCKED':
      return 'border-rose-400/50 bg-rose-500/15 text-rose-300';
    default:
      return 'border-slate-600/60 bg-slate-800/60 text-slate-300';
  }
}

export interface AppAwareChatScreenProps {
  onOpenMenu: () => void;
  onOpenHomeDashboard: () => void;
  onOpenLegacyAi?: () => void;
  router?: CommandRouter;
  repository?: AppChatRepository;
  screenControl?: ScreenControlAdapter;
  skillStore?: SkillLibraryStore;
  voiceLanguage?: string;
}

/**
 * Phase 02 — App-Aware Chat Shell with Hybrid Router, Dynamic Skill Cards, and Safety Gate.
 *
 * Pre-scopes the chat screen on launch to the active/last-opened target app
 * (falling back to "General"), persists per-app conversation history locally,
 * routes commands through HybridCommandRouter (FAST_INTENT > SKILL_DOC > VISUAL_FALLBACK),
 * gates CONFIRM/BLOCKED actions safely, and delegates casting/control strictly through
 * ScreenControlAdapter.
 */
export function AppAwareChatScreen({
  onOpenMenu,
  onOpenHomeDashboard,
  onOpenLegacyAi,
  router,
  repository = defaultAppChatRepository,
  screenControl = defaultScreenControlAdapter,
  skillStore = defaultSkillLibraryStore,
  voiceLanguage = 'en-IN',
}: AppAwareChatScreenProps) {
  const activeRouter = useMemo<CommandRouter>(
    () => router ?? new HybridCommandRouter({ skillStore, screenControl }),
    [router, skillStore, screenControl],
  );
  const initialContext = useMemo<AppContextEntry>(() => {
    const detected = resolveAppContextFromPackage(screenControl.getActivePackageName());
    if (detected) return detected;
    const savedId = repository.loadLastActiveAppId();
    if (savedId) return getAppById(savedId);
    return GENERAL_APP;
  }, [repository, screenControl]);

  const [activeApp, setActiveApp] = useState<AppContextEntry>(initialContext);
  const [detectedApp, setDetectedApp] = useState<AppContextEntry | null>(() =>
    resolveAppContextFromPackage(screenControl.getActivePackageName()),
  );
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    repository.getMessages(initialContext.appId),
  );
  const [draftText, setDraftText] = useState('');
  const [pendingSource, setPendingSource] = useState<InputSource>('TEXT');
  const [voiceState, setVoiceState] = useState<VoiceUiState>('idle');
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [autoSendVoice, setAutoSendVoice] = useState<boolean>(false);
  const [controlStatus, setControlStatus] = useState<ScreenControlStatus>(() =>
    screenControl.getStatus(),
  );
  const [skillDrawerOpen, setSkillDrawerOpen] = useState(false);
  const [skillsVersion, setSkillsVersion] = useState(0);

  const activeAppRef = useRef(activeApp);
  activeAppRef.current = activeApp;
  const autoSendVoiceRef = useRef(autoSendVoice);
  autoSendVoiceRef.current = autoSendVoice;
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const browserRecognitionRef = useRef<BrowserSpeechRecognitionLike | null>(null);
  const voiceStateRef = useRef<VoiceUiState>(voiceState);
  voiceStateRef.current = voiceState;

  // Keep casting/control status and active target package synced through the adapter only
  useEffect(() => {
    const syncStatus = (next: ScreenControlStatus) => {
      setControlStatus(next);
      const resolved = resolveAppContextFromPackage(next.activePackageName);
      if (resolved) {
        setDetectedApp(resolved);
      }
    };
    syncStatus(screenControl.getStatus());
    return screenControl.subscribe(syncStatus);
  }, [screenControl]);

  // Reload isolated per-app history immediately whenever active app switches
  useEffect(() => {
    setMessages(repository.getMessages(activeApp.appId));
    repository.saveLastActiveAppId(activeApp.appId);
  }, [activeApp.appId, repository]);

  // Auto-scroll to latest message on append or app switch
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, activeApp.appId]);

  const handleSelectApp = useCallback((nextApp: AppContextEntry) => {
    setActiveApp(nextApp);
    setVoiceNotice(null);
  }, []);

  const submitCommand = useCallback(
    (rawText: string, source: InputSource) => {
      const clean = rawText.trim();
      if (!clean) return;
      const targetApp = activeAppRef.current;

      const userMsg: ChatMessage = {
        id: createChatMessageId('user'),
        appId: targetApp.appId,
        role: 'USER',
        text: clean,
        source,
        timestamp: Date.now(),
      };

      const historyWithUser = repository.appendMessage(userMsg);
      const routeResult = activeRouter.route({
        appId: targetApp.appId,
        packageName: targetApp.packageName,
        inputText: clean,
        source,
        history: historyWithUser,
      });

      const assistantMsg: ChatMessage = {
        id: createChatMessageId('asst'),
        appId: targetApp.appId,
        role: 'ASSISTANT',
        text: routeResult.replyText,
        source,
        timestamp: routeResult.loggedAt,
        routeHint: routeResult.routeDecision,
        skillCardRef: routeResult.skillCardRef,
        matchedSkillId: routeResult.matchedSkillId,
        matchedActionId: routeResult.matchedActionId,
        confidence: routeResult.confidence,
        stepsPreview: routeResult.stepsPreview,
        pendingAction: routeResult.pendingAction,
      };

      const updated = repository.appendMessage(assistantMsg);
      setMessages(updated);
      setDraftText('');
      setPendingSource('TEXT');
      if (voiceStateRef.current === 'stopped') {
        setVoiceState('idle');
      }
    },
    [activeRouter, repository],
  );

  const handleResolvePendingAction = useCallback(
    (msg: ChatMessage, decision: 'CONFIRMED' | 'CANCELLED') => {
      if (!msg.pendingAction || msg.pendingAction.status !== 'PENDING') return;
      repository.updateMessagePendingActionStatus(activeApp.appId, msg.id, decision);

      const logText =
        decision === 'CONFIRMED'
          ? `[Dry-Run Confirmed] Approved "${msg.pendingAction.actionName}" for ${msg.pendingAction.appLabel}. No live Android action executed in Phase 02 (Phase 03 executes).`
          : `[Cancelled] "${msg.pendingAction.actionName}" for ${msg.pendingAction.appLabel} was cancelled safely.`;

      const updated = repository.appendMessage({
        id: createChatMessageId('asst'),
        appId: activeApp.appId,
        role: 'ASSISTANT',
        text: logText,
        source: msg.source,
        timestamp: Date.now(),
        routeHint: 'NEEDS_CONFIRMATION',
        matchedSkillId: msg.pendingAction.skillId,
        matchedActionId: msg.pendingAction.actionId,
      });
      setMessages(updated);
    },
    [activeApp.appId, repository],
  );

  // Listen to native Android SpeechRecognizer events (jarvis-draft-speech)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onNativeDraftSpeech = (ev: Event) => {
      if (voiceStateRef.current !== 'listening') return;
      const detail = (ev as CustomEvent<DraftSpeechEventDetail>).detail;
      if (!detail) return;

      if (detail.error) {
        setVoiceState('idle');
        if (detail.error === 'permission-denied') {
          setVoiceNotice('Microphone permission denied. Enable RECORD_AUDIO to use voice commands.');
        } else if (detail.error === 'not-available') {
          setVoiceNotice('Android SpeechRecognizer is unavailable on this device.');
        } else if (detail.error === 'no-speech') {
          setVoiceNotice('No speech detected. Tap the mic and try again.');
        } else {
          setVoiceNotice(`Voice recognition error (${detail.error}). You can still type below.`);
        }
        return;
      }

      const transcript = typeof detail.text === 'string' ? detail.text.trim() : '';
      if (!transcript) return;

      setVoiceNotice(null);
      setPendingSource('VOICE');

      if (detail.isFinal) {
        if (autoSendVoiceRef.current) {
          setVoiceState('idle');
          submitCommand(transcript, 'VOICE');
        } else {
          setDraftText(transcript);
          setVoiceState('stopped');
        }
      } else {
        setDraftText(transcript);
      }
    };

    window.addEventListener('jarvis-draft-speech', onNativeDraftSpeech);
    return () => {
      window.removeEventListener('jarvis-draft-speech', onNativeDraftSpeech);
    };
  }, [submitCommand]);

  // Clean up any active speech recognizer on unmount
  useEffect(() => {
    return () => {
      try {
        browserRecognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
      browserRecognitionRef.current = null;
      if (isNativeAndroid()) {
        stopNativeDraftVoiceTyping();
      }
    };
  }, []);

  const stopVoiceInput = useCallback(() => {
    if (isNativeAndroid()) {
      stopNativeDraftVoiceTyping();
    }
    try {
      browserRecognitionRef.current?.stop();
    } catch {
      // Ignore stop errors
    }
    browserRecognitionRef.current = null;
    setVoiceState((prev) => (prev === 'listening' ? (draftText.trim() ? 'stopped' : 'idle') : prev));
  }, [draftText]);

  const handleToggleMic = useCallback(() => {
    if (voiceState === 'listening') {
      stopVoiceInput();
      return;
    }

    setVoiceNotice(null);
    setPendingSource('VOICE');

    // Native Android APK path: invokes Android SpeechRecognizer and requests RECORD_AUDIO ONLY on tap
    if (isNativeAndroid()) {
      setVoiceState('listening');
      const started = startNativeDraftVoiceTyping();
      if (!started) {
        setVoiceState('idle');
        setVoiceNotice('Android SpeechRecognizer could not start on this device.');
      }
      return;
    }

    // Browser preview fallback using Web SpeechRecognition API when available
    const Ctor = getBrowserSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceState('idle');
      setVoiceNotice(
        'Voice input uses Android SpeechRecognizer on APK or a supported browser (Chrome/Edge). Type your command below.',
      );
      return;
    }

    try {
      const rec = new Ctor();
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = voiceLanguage;

      let lastTranscript = '';
      let sentFinal = false;

      rec.onresult = (ev) => {
        let interim = '';
        let finalText = '';
        for (let i = 0; i < ev.results.length; i += 1) {
          const item = ev.results[i];
          const chunk = item?.[0]?.transcript || '';
          if (item?.isFinal) {
            finalText += chunk;
          } else {
            interim += chunk;
          }
        }
        const combined = (finalText || interim).trim();
        if (!combined) return;
        lastTranscript = combined;
        setDraftText(combined);
        setPendingSource('VOICE');

        if (finalText.trim() && autoSendVoiceRef.current && !sentFinal) {
          sentFinal = true;
          setVoiceState('idle');
          submitCommand(finalText.trim(), 'VOICE');
        }
      };

      rec.onerror = (ev) => {
        browserRecognitionRef.current = null;
        setVoiceState('idle');
        if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
          setVoiceNotice('Microphone permission denied. Allow mic access to dictate commands.');
        } else if (ev?.error === 'no-speech') {
          setVoiceNotice('No speech detected. Tap the mic and try again.');
        } else {
          setVoiceNotice('Voice recognition stopped. You can edit or type your command below.');
        }
      };

      rec.onend = () => {
        browserRecognitionRef.current = null;
        if (!sentFinal) {
          setVoiceState(lastTranscript.trim() ? 'stopped' : 'idle');
        }
      };

      browserRecognitionRef.current = rec;
      setVoiceState('listening');
      rec.start();
    } catch {
      browserRecognitionRef.current = null;
      setVoiceState('idle');
      setVoiceNotice('Could not start browser speech recognition. Type your command below.');
    }
  }, [voiceState, stopVoiceInput, voiceLanguage, submitCommand]);

  const handleToggleScreenControl = useCallback(() => {
    const next = controlStatus.hasProjection || controlStatus.status === 'active'
      ? screenControl.stop()
      : screenControl.start();
    setControlStatus(next);
  }, [controlStatus.hasProjection, controlStatus.status, screenControl]);

  const handleClearCurrentAppHistory = useCallback(() => {
    repository.clearAppHistory(activeApp.appId);
    setMessages([]);
  }, [repository, activeApp.appId]);

  const quickApps = useMemo<AppContextEntry[]>(() => {
    const list: AppContextEntry[] = [...QUICK_TARGET_APPS];
    if (detectedApp && !list.some((item) => item.appId === detectedApp.appId)) {
      list.push(detectedApp);
    }
    return list;
  }, [detectedApp]);

  const enabledSkillsCount = useMemo(() => {
    void skillsVersion;
    return skillStore.getEnabledSkillsForApp(activeApp.appId, activeApp.packageName).length;
  }, [activeApp.appId, activeApp.packageName, skillStore, skillsVersion]);

  const canSend = draftText.trim().length > 0;
  const controlLabel = controlStatus.privacyPaused
    ? 'Paused'
    : controlStatus.connected
      ? 'Connected'
      : 'Inactive';

  return (
    <div
      data-testid="app-aware-chat-screen"
      className="h-[100dvh] w-full flex flex-col bg-[#030712] text-slate-100 overflow-hidden"
    >
      {/* Compact Top App-Context Bar */}
      <header className="shrink-0 bg-[#050c1d]/95 backdrop-blur-xl border-b border-cyan-500/25 pt-[env(safe-area-inset-top)]">
        <div className="max-w-3xl mx-auto px-3 sm:px-5 pt-2.5 pb-2 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                data-testid="app-chat-menu-btn"
                onClick={onOpenMenu}
                aria-label="Open JARVIS navigation menu"
                className="p-1.5 rounded-lg text-cyan-200 hover:text-white bg-slate-900/70 hover:bg-slate-800 border border-slate-700/70 cursor-pointer shrink-0"
              >
                <Menu className="w-4 h-4" aria-hidden="true" />
              </button>

              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" aria-hidden="true" />
                  <span
                    data-testid="app-chat-active-label"
                    className="text-sm font-semibold text-white truncate"
                  >
                    {activeApp.label}
                  </span>
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/30 text-cyan-200 shrink-0">
                    Phase 02
                  </span>
                </div>
                <p
                  data-testid="app-chat-active-package"
                  className="text-[10px] font-mono text-slate-400 truncate"
                >
                  {activeApp.packageName || 'general context · no package bound'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="app-chat-skills-btn"
                onClick={() => setSkillDrawerOpen(true)}
                title={`Manage Skill Cards for ${activeApp.label}`}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/10 hover:bg-cyan-500/20 text-[11px] font-mono text-cyan-200 transition-colors cursor-pointer"
              >
                <BookOpen className="w-3 h-3" aria-hidden="true" />
                <span>Skills</span>
                <span className="px-1 rounded bg-cyan-400/20 text-[10px] text-cyan-100">
                  {enabledSkillsCount}
                </span>
              </button>

              <button
                type="button"
                data-testid="app-chat-control-toggle"
                onClick={handleToggleScreenControl}
                title="Start or stop existing Screen Casting / Control service"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-mono transition-colors cursor-pointer ${
                  controlStatus.privacyPaused
                    ? 'border-amber-400/40 bg-amber-500/10 text-amber-200'
                    : controlStatus.connected
                      ? 'border-emerald-400/45 bg-emerald-500/12 text-emerald-300'
                      : 'border-slate-700 bg-slate-900/80 text-slate-300 hover:border-cyan-400/45 hover:text-white'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full ${
                    controlStatus.privacyPaused
                      ? 'bg-amber-400'
                      : controlStatus.connected
                        ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                        : 'bg-slate-500'
                  }`}
                />
                <Cast className="w-3 h-3" aria-hidden="true" />
                <span className="hidden sm:inline">{controlLabel}</span>
              </button>

              <button
                type="button"
                data-testid="app-chat-clear-btn"
                onClick={handleClearCurrentAppHistory}
                disabled={messages.length === 0}
                aria-label={`Clear chat history for ${activeApp.label}`}
                title={`Clear history for ${activeApp.label} only`}
                className="p-1.5 rounded-lg border border-slate-700/80 bg-slate-900/80 text-slate-300 hover:text-rose-300 hover:border-rose-400/40 disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* App Context Switcher Quick Pills */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {quickApps.map((app) => {
                const isSelected = app.appId === activeApp.appId;
                return (
                  <button
                    key={app.appId}
                    type="button"
                    data-testid={`app-pill-${app.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                    onClick={() => handleSelectApp(app)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-cyan-400 text-slate-950 border-cyan-300 font-semibold shadow-[0_0_12px_rgba(34,211,238,0.35)]'
                        : 'bg-slate-900/75 text-slate-300 border-slate-700/80 hover:border-cyan-400/40 hover:text-white'
                    }`}
                  >
                    {app.label}
                  </button>
                );
              })}
            </div>

            <div className="hidden sm:flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onOpenHomeDashboard}
                className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md text-[10px] font-mono text-slate-400 hover:text-cyan-200 hover:bg-slate-800/70 cursor-pointer"
              >
                <span>Dashboard</span>
                <ChevronRight className="w-3 h-3" aria-hidden="true" />
              </button>
              {onOpenLegacyAi && (
                <button
                  type="button"
                  onClick={onOpenLegacyAi}
                  className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md text-[10px] font-mono text-slate-400 hover:text-cyan-200 hover:bg-slate-800/70 cursor-pointer"
                >
                  <span>Full AI</span>
                  <ChevronRight className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Per-App Isolated Chat Message List */}
      <main className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-4">
        <div className="max-w-3xl mx-auto space-y-3">
          {messages.length === 0 ? (
            <div
              data-testid="app-chat-empty-state"
              className="mt-8 rounded-2xl border border-cyan-500/20 bg-slate-950/75 p-5 sm:p-6 text-center space-y-3"
            >
              <div className="mx-auto w-10 h-10 rounded-xl bg-cyan-500/12 border border-cyan-400/35 flex items-center justify-center">
                <ShieldCheck className="w-5 h-5 text-cyan-300" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h1 className="text-base font-semibold text-white">
                  {activeApp.label} Assistant Thread
                </h1>
                <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                  Messages here are isolated to <strong className="text-slate-200">{activeApp.label}</strong>
                  {activeApp.packageName ? ` (${activeApp.packageName})` : ''}. Phase 02 routes commands
                  through <span className="font-mono text-cyan-300">HybridCommandRouter</span> (
                  <span className="font-mono text-emerald-300">FAST_INTENT</span> →{' '}
                  <span className="font-mono text-sky-300">SKILL_DOC</span> →{' '}
                  <span className="font-mono text-amber-300">VISUAL_FALLBACK</span>) with dry-run plans
                  and safety confirmations.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-cyan-400/35 bg-cyan-500/10 text-cyan-200">
                  {enabledSkillsCount} Skill{enabledSkillsCount === 1 ? '' : 's'} Enabled
                </span>
                {controlStatus.accessibilityConnected && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-emerald-400/35 bg-emerald-500/10 text-emerald-300">
                    Accessibility Ready
                  </span>
                )}
                <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-slate-700 bg-slate-900 text-slate-300">
                  Casting: {controlLabel}
                </span>
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.role === 'SYSTEM') {
                return (
                  <div
                    key={msg.id}
                    className="flex justify-center"
                  >
                    <p className="text-[11px] font-mono text-slate-400 bg-slate-900/80 border border-slate-800 rounded-full px-3 py-1">
                      {msg.text}
                    </p>
                  </div>
                );
              }

              const isUser = msg.role === 'USER';
              return (
                <div
                  key={msg.id}
                  data-testid={`chat-msg-${msg.role.toLowerCase()}`}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] sm:max-w-[80%] rounded-2xl px-3.5 py-2.5 border space-y-2 ${
                      isUser
                        ? 'bg-cyan-500/16 border-cyan-400/40 text-slate-50 rounded-br-md'
                        : msg.routeHint === 'BLOCKED'
                          ? 'bg-rose-950/40 border-rose-400/40 text-rose-100 rounded-bl-md'
                          : 'bg-slate-900/90 border-slate-700/80 text-slate-100 rounded-bl-md'
                    }`}
                  >
                    <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">
                      {msg.text}
                    </p>

                    {/* Dry-Run Step Preview for safe/visual routes */}
                    {!isUser &&
                      !msg.pendingAction &&
                      msg.stepsPreview &&
                      msg.stepsPreview.length > 0 && (
                        <div className="rounded-lg border border-slate-700/70 bg-slate-950/75 px-2.5 py-2 space-y-1">
                          <p className="text-[9px] font-mono uppercase tracking-wider text-slate-400">
                            Dry-Run Plan
                          </p>
                          <ul className="space-y-0.5">
                            {msg.stepsPreview.map((step, idx) => (
                              <li
                                key={idx}
                                className="text-[10px] font-mono text-cyan-200/90 leading-snug"
                              >
                                {idx + 1}. {step}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                    {/* Inline Safety Confirmation Card */}
                    {!isUser && msg.pendingAction && (
                      <div
                        data-testid={`confirm-card-${msg.pendingAction.id}`}
                        className={`rounded-xl border p-3 space-y-2 ${
                          msg.pendingAction.status === 'PENDING'
                            ? 'border-amber-400/50 bg-amber-500/10'
                            : msg.pendingAction.status === 'CONFIRMED'
                              ? 'border-emerald-400/40 bg-emerald-500/10'
                              : 'border-slate-700 bg-slate-950/75'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {msg.pendingAction.status === 'PENDING' ? (
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
                            ) : msg.pendingAction.status === 'CONFIRMED' ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                            )}
                            <span className="text-xs font-semibold text-white truncate">
                              {msg.pendingAction.actionName} · {msg.pendingAction.appLabel}
                            </span>
                          </div>
                          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded border border-slate-600/60 bg-slate-900/80 text-slate-200 shrink-0">
                            {msg.pendingAction.status}
                          </span>
                        </div>

                        <p className="text-[11px] text-slate-300 leading-snug">
                          {msg.pendingAction.riskReason}
                        </p>

                        {msg.pendingAction.stepsPreview.length > 0 && (
                          <ul className="rounded-lg bg-slate-950/75 border border-slate-800 px-2.5 py-1.5 space-y-0.5">
                            {msg.pendingAction.stepsPreview.map((step, idx) => (
                              <li key={idx} className="text-[10px] font-mono text-cyan-200/90">
                                {idx + 1}. {step}
                              </li>
                            ))}
                          </ul>
                        )}

                        {msg.pendingAction.status === 'PENDING' && (
                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              data-testid="confirm-action-approve-btn"
                              onClick={() => handleResolvePendingAction(msg, 'CONFIRMED')}
                              className="flex-1 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-semibold cursor-pointer transition-colors"
                            >
                              Confirm (Dry-Run)
                            </button>
                            <button
                              type="button"
                              data-testid="confirm-action-cancel-btn"
                              onClick={() => handleResolvePendingAction(msg, 'CANCELLED')}
                              className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:border-slate-500 text-slate-200 text-[11px] font-medium cursor-pointer transition-colors"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-400">
                      <span>{formatMessageTime(msg.timestamp)}</span>
                      <span>·</span>
                      <span className={msg.source === 'VOICE' ? 'text-cyan-300' : 'text-slate-400'}>
                        {msg.source}
                      </span>
                      {msg.routeHint && (
                        <span
                          className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border ${getRouteBadgeClasses(
                            msg.routeHint,
                          )}`}
                        >
                          {msg.routeHint === 'BLOCKED' && (
                            <ShieldAlert className="w-2.5 h-2.5" aria-hidden="true" />
                          )}
                          {msg.routeHint}
                        </span>
                      )}
                      {typeof msg.confidence === 'number' && msg.confidence > 0 && (
                        <span className="text-[9px] text-slate-400">
                          {Math.round(msg.confidence * 100)}%
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>
      </main>

      {/* Fixed Bottom Command Composer (Text + Voice) */}
      <footer className="shrink-0 bg-[#050c1d]/95 backdrop-blur-xl border-t border-slate-800/90 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-3xl mx-auto px-3 sm:px-5 pt-2.5 space-y-1.5">
          {/* Voice UX Status / Notice Strip */}
          {(voiceState !== 'idle' || voiceNotice) && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-slate-900/90 border border-slate-700/70 text-[11px]">
              <span
                data-testid="app-chat-voice-status"
                className={`inline-flex items-center gap-1.5 ${
                  voiceState === 'listening'
                    ? 'text-cyan-300'
                    : voiceNotice
                      ? 'text-amber-300'
                      : 'text-slate-300'
                }`}
              >
                {voiceState === 'listening' && (
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full bg-rose-400 animate-pulse"
                  />
                )}
                <span>
                  {voiceNotice
                    ? voiceNotice
                    : voiceState === 'listening'
                      ? 'Listening... speak your command'
                      : 'Voice stopped — edit transcript or tap Send'}
                </span>
              </span>

              <button
                type="button"
                onClick={() => setAutoSendVoice((v) => !v)}
                className="text-[10px] font-mono text-slate-400 hover:text-cyan-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Auto-send: {autoSendVoice ? 'ON' : 'OFF'}
              </button>
            </div>
          )}

          <div className="flex items-end gap-2">
            <button
              type="button"
              data-testid="app-chat-mic-btn"
              onClick={handleToggleMic}
              aria-label={voiceState === 'listening' ? 'Stop voice input' : 'Start voice command'}
              title={voiceState === 'listening' ? 'Stop listening' : 'Voice command (SpeechRecognizer)'}
              className={`h-11 w-11 rounded-xl border flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                voiceState === 'listening'
                  ? 'bg-rose-500/20 border-rose-400 text-rose-300 shadow-[0_0_16px_rgba(244,63,94,0.35)] animate-pulse'
                  : voiceState === 'stopped'
                    ? 'bg-cyan-500/15 border-cyan-400/60 text-cyan-200'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white hover:border-cyan-400/50'
              }`}
            >
              {voiceState === 'listening' ? (
                <MicOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Mic className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <textarea
              data-testid="app-chat-input"
              rows={1}
              value={draftText}
              onChange={(e) => {
                setDraftText(e.target.value);
                if (pendingSource === 'VOICE' && voiceState === 'idle') {
                  setPendingSource('TEXT');
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (canSend) {
                    submitCommand(draftText, pendingSource);
                  }
                }
              }}
              placeholder={`Ask or command for ${activeApp.label}...`}
              aria-label={`Command input for ${activeApp.label}`}
              className="flex-1 min-h-[44px] max-h-28 resize-none rounded-xl bg-slate-950/90 border border-slate-700/90 focus:border-cyan-400 focus:outline-none px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500"
            />

            <button
              type="button"
              data-testid="app-chat-send-btn"
              disabled={!canSend}
              onClick={() => submitCommand(draftText, pendingSource)}
              aria-label="Send command"
              className="h-11 px-4 rounded-xl bg-cyan-400 hover:bg-cyan-300 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </div>
        </div>
      </footer>

      <SkillLibraryDrawer
        open={skillDrawerOpen}
        onClose={() => setSkillDrawerOpen(false)}
        activeApp={activeApp}
        skillStore={skillStore}
        skillsVersion={skillsVersion}
        onSkillsChanged={() => setSkillsVersion((v) => v + 1)}
      />
    </div>
  );
}
