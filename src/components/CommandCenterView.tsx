import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlarmClock,
  Calendar,
  CheckSquare,
  CloudSun,
  ExternalLink,
  Heart,
  Mic,
  Music,
  Palette,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { openExternalUrl, isNativeAndroid, speakNativeOrWeb } from '../lib/nativeBridge';
import type {
  ActiveCallSession,
  AgentCollaborationStep,
  ChatMessage,
  ConsoleActivityEvent,
  ContactProfile,
  DeviceHardwareSnapshot,
  JarvisAlarm,
  JarvisCalendarEvent,
  JarvisContact,
  JarvisFeelPhase,
  JarvisNote,
  JarvisNotification,
  JarvisPreference,
  JarvisTask,
  OrbState,
  PendingConfirmation,
  TaskPriority,
  WorkspaceTab,
} from '../types/jarvis';
import {
  DEFAULT_HOME_STUDIO_CONFIG,
  buildSmartRecommendations,
  formatNextEnabledAlarm,
  formatPersonalizedGreeting,
  type HomeQuickAction,
  type HomeStudioConfig,
  type HomeWidgetConfig,
} from '../utils/homeStudio';
import { toContactProfile } from '../utils/jarvisCommands';
import {
  V4_OFFLINE_QUOTES,
  loadLastQuoteState,
  loadLikedQuoteIdsV4,
  pickFreshQuote,
  pickNextQuoteTypoStyle,
  saveLastQuoteState,
  saveLikedQuoteIdsV4,
  toggleLikedQuoteId,
  type QuoteTypographyStyle,
  type V4Quote,
} from '../utils/v4Experience';
import { getVoiceMoodPreset, loadActiveVoiceMood, type VoiceMoodId } from '../utils/voicePersona';
import { ContactProfileCard } from './ContactProfileCard';
import { QUICK_ACTION_ICONS } from './HomeStudioView';
import { JarvisNeuralCore, type NeuralCoreState } from './JarvisNeuralCore';
import { NeonCommandBar } from './NeonCommandBar';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  }
}

interface CommandCenterViewProps {
  messages: ChatMessage[];
  tasks: JarvisTask[];
  alarms: JarvisAlarm[];
  events?: JarvisCalendarEvent[];
  notes?: JarvisNote[];
  notifications?: JarvisNotification[];
  preferences: JarvisPreference[];
  contacts?: JarvisContact[];
  hardware: DeviceHardwareSnapshot;
  activeCall: ActiveCallSession | null;
  consoleEvents: ConsoleActivityEvent[];
  inlineConfirmation: PendingConfirmation | null;
  autoListenForConfirmation: boolean;
  isProcessing: boolean;
  voiceOutputEnabled: boolean;
  orbState: OrbState;
  feelPhase: JarvisFeelPhase;
  activeProviderLabel: string;
  agentTrace: AgentCollaborationStep[];
  launchAction?: { label: string; url: string } | null;
  online?: boolean;
  homeConfig?: HomeStudioConfig;
  onUpdateHomeConfig?: (next: HomeStudioConfig) => void;
  onOpenHomeStudio?: () => void;
  onOpenVoiceStudio?: () => void;
  onStopSpeaking?: () => void;
  onDismissLaunchAction?: () => void;
  onToggleVoiceOutput: () => void;
  onListeningChange?: (listening: boolean) => void;
  onNavigateTab?: (tab: WorkspaceTab) => void;
  onSendCommand: (command: string, options?: { fromVoice?: boolean }) => Promise<void>;
  onAddTask?: (text: string, priority?: TaskPriority, dueLabel?: string) => void;
  offlineModeForced?: boolean;
  onSelectConfirmContact: (index: number) => void;
  onSelectConfirmPhone: (index: number) => void;
  onConfirmInlineAction: () => void;
  onCancelInlineAction: () => void;
  onDirectCallFromCard: (phone: string, profile: ContactProfile) => void;
  onDirectWhatsAppCallFromCard: (phone: string, profile: ContactProfile) => void;
  onDirectVideoFromCard: (phone: string, profile: ContactProfile) => void;
  onDirectMessageFromCard: (phone: string, profile: ContactProfile) => void;
  onAddPreference: (key: string, value: string) => void;
  onDeletePreference: (id: string) => void;
  onRefreshHardware: () => void;
  onToggleFlashlight: (nextOn: boolean) => void;
  onSetVolumePercent: (percent: number) => void;
  onOpenDevicePanel: (panel: 'wifi' | 'bluetooth' | 'hotspot' | 'brightness' | 'mobile_data') => void;
  onCallControl: (
    action: 'answer' | 'mute' | 'unmute' | 'hold' | 'resume' | 'speaker_on' | 'speaker_off' | 'end',
  ) => void;
}

export function CommandCenterView({
  messages,
  tasks,
  alarms,
  events = [],
  notes = [],
  notifications = [],
  preferences,
  hardware,
  activeCall,
  inlineConfirmation,
  isProcessing,
  voiceOutputEnabled,
  orbState,
  feelPhase,
  activeProviderLabel,
  launchAction,
  online = true,
  homeConfig = DEFAULT_HOME_STUDIO_CONFIG,
  onUpdateHomeConfig,
  onOpenHomeStudio,
  onOpenVoiceStudio,
  onStopSpeaking,
  onDismissLaunchAction,
  onToggleVoiceOutput,
  onListeningChange,
  onNavigateTab,
  onSendCommand,
  onSelectConfirmContact,
  onSelectConfirmPhone,
  onConfirmInlineAction,
  onCancelInlineAction,
  onDirectCallFromCard,
  onDirectWhatsAppCallFromCard,
  onDirectVideoFromCard,
  onDirectMessageFromCard,
  onDeletePreference,
  onToggleFlashlight,
  onOpenDevicePanel,
  onCallControl,
}: CommandCenterViewProps) {
  const [now, setNow] = useState(() => new Date());
  const [activePersonaId, setActivePersonaId] = useState<VoiceMoodId>(() => loadActiveVoiceMood());
  const [input, setInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isTtsSpeaking, setIsTtsSpeaking] = useState(false);
  const [micPermissionLabel, setMicPermissionLabel] = useState<string>('Unavailable');
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [docHidden, setDocHidden] = useState(false);
  const [justCompleted, setJustCompleted] = useState(false);
  const [responseRevealing, setResponseRevealing] = useState(false);

  // V4 Fresh Quote + Typography variation on every open/refresh (no immediate repeat)
  const [quoteBundle] = useState<{ quote: V4Quote; style: QuoteTypographyStyle }>(() => {
    const last = loadLastQuoteState();
    const quote = pickFreshQuote(V4_OFFLINE_QUOTES, last.quoteId);
    const style = pickNextQuoteTypoStyle(last.styleId);
    saveLastQuoteState(quote.id, style.id);
    return { quote, style };
  });
  const [likedQuoteIds, setLikedQuoteIds] = useState<string[]>(() => loadLikedQuoteIdsV4());
  const [heartFlash, setHeartFlash] = useState<{ key: number; liked: boolean } | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const greetedRef = useRef(false);
  const prevProcessingRef = useRef(isProcessing);
  const quoteLastTapRef = useRef(0);
  const heartTimerRef = useRef<number | null>(null);
  const completedTimerRef = useRef<number | null>(null);
  const responseTimerRef = useRef<number | null>(null);

  // Pause decorative animations when tab/app is hidden (low CPU & battery)
  useEffect(() => {
    const onVisibility = () => setDocHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Track real completion/response reveal flash after AI command finishes
  useEffect(() => {
    if (prevProcessingRef.current && !isProcessing) {
      if (orbState === 'error') {
        setJustCompleted(false);
        setResponseRevealing(false);
      } else {
        setJustCompleted(true);
        setResponseRevealing(true);
        if (completedTimerRef.current !== null) window.clearTimeout(completedTimerRef.current);
        if (responseTimerRef.current !== null) window.clearTimeout(responseTimerRef.current);
        completedTimerRef.current = window.setTimeout(() => setJustCompleted(false), 1800);
        responseTimerRef.current = window.setTimeout(() => setResponseRevealing(false), 2600);
      }
    }
    prevProcessingRef.current = isProcessing;
  }, [isProcessing, orbState]);

  useEffect(() => {
    return () => {
      if (heartTimerRef.current !== null) window.clearTimeout(heartTimerRef.current);
      if (completedTimerRef.current !== null) window.clearTimeout(completedTimerRef.current);
      if (responseTimerRef.current !== null) window.clearTimeout(responseTimerRef.current);
    };
  }, []);

  // Live clock tick — updates greeting & time automatically without page reload
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Sync active personality chip immediately when Voice Studio changes it
  useEffect(() => {
    const syncPersona = (ev?: Event) => {
      const next = (ev as CustomEvent<{ personaId?: VoiceMoodId }> | undefined)?.detail?.personaId;
      setActivePersonaId(next ?? loadActiveVoiceMood());
    };
    window.addEventListener('jarvis-persona-changed', syncPersona);
    window.addEventListener('storage', syncPersona);
    return () => {
      window.removeEventListener('jarvis-persona-changed', syncPersona);
      window.removeEventListener('storage', syncPersona);
    };
  }, []);

  // Sync TTS speaking state for orb animation
  useEffect(() => {
    const onTts = (e: Event) => {
      setIsTtsSpeaking(Boolean((e as CustomEvent<{ speaking?: boolean }>).detail?.speaking));
    };
    window.addEventListener('jarvis-tts-state', onTts);
    return () => window.removeEventListener('jarvis-tts-state', onTts);
  }, []);

  // Query real microphone permission / availability (no fake statuses)
  useEffect(() => {
    const hasSpeech =
      typeof window !== 'undefined' &&
      Boolean(window.SpeechRecognition || window.webkitSpeechRecognition || isNativeAndroid());
    if (!hasSpeech) {
      setMicPermissionLabel('Unavailable');
      return;
    }
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((status) => {
          const map = (state: PermissionState) =>
            state === 'granted' ? 'Ready' : state === 'denied' ? 'Blocked' : 'Prompt';
          setMicPermissionLabel(map(status.state));
          status.onchange = () => setMicPermissionLabel(map(status.state));
        })
        .catch(() => setMicPermissionLabel('Available'));
    } else {
      setMicPermissionLabel('Available');
    }
  }, []);

  // Optional speak greeting once on load if enabled in Home Studio
  const greetingInfo = useMemo(
    () => formatPersonalizedGreeting(homeConfig, now),
    [homeConfig, now],
  );

  useEffect(() => {
    if (!homeConfig.speakGreetingOnOpen || greetedRef.current || !voiceOutputEnabled) return;
    greetedRef.current = true;
    speakNativeOrWeb(greetingInfo.headline, true, activePersonaId);
  }, [homeConfig.speakGreetingOnOpen, greetingInfo.headline, voiceOutputEnabled, activePersonaId]);

  useEffect(() => {
    onListeningChange?.(isListening);
  }, [isListening, onListeningChange]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors
      }
    };
  }, []);

  // Uniform dark futuristic canvas (no automatic full-page time-of-day wallpaper switching)

  const showNotice = (msg: string) => {
    setActionNotice(msg);
  };

  const stopListening = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore
    }
    recognitionRef.current = null;
    setIsListening(false);
  };

  const handleOrbTap = () => {
    if (isListening) {
      stopListening();
      return;
    }
    const SpeechCtor =
      typeof window !== 'undefined'
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : undefined;
    if (!SpeechCtor) {
      showNotice('Voice recognition is unavailable in this browser. Type your command below.');
      return;
    }
    try {
      const rec = new SpeechCtor();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = homeConfig.greetingLanguage === 'hi' ? 'hi-IN' : 'en-IN';
      rec.onresult = (event) => {
        const transcript = event.results[event.results.length - 1]?.[0]?.transcript?.trim() ?? '';
        setIsListening(false);
        if (transcript) {
          void onSendCommand(transcript, { fromVoice: true });
        }
      };
      rec.onerror = (ev) => {
        setIsListening(false);
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setMicPermissionLabel('Blocked');
          showNotice('Microphone permission blocked. Allow mic access in browser settings.');
        } else if (ev.error !== 'aborted' && ev.error !== 'no-speech') {
          showNotice(`Microphone notice: ${ev.error}.`);
        }
      };
      rec.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
      showNotice('Could not start microphone.');
    }
  };

  const handleOrbDoubleTap = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    onStopSpeaking?.();
    stopListening();
    showNotice('Voice output stopped.');
  };

  const handleOrbLongPress = () => {
    if (onOpenVoiceStudio) {
      onOpenVoiceStudio();
    } else {
      onNavigateTab?.('voice');
    }
  };

  const handleQuickAction = async (action: HomeQuickAction) => {
    switch (action.actionType) {
      case 'flashlight': {
        onToggleFlashlight(!hardware.flashlightOn);
        showNotice(
          isNativeAndroid()
            ? `Flashlight turned ${!hardware.flashlightOn ? 'ON' : 'OFF'}.`
            : 'Flashlight state toggled. Physical camera torch requires the Android APK.',
        );
        return;
      }
      case 'wifi': {
        onOpenDevicePanel('wifi');
        if (!isNativeAndroid()) {
          showNotice('Browser cannot toggle system WiFi directly — opened Connectivity settings.');
        }
        return;
      }
      case 'bluetooth': {
        onOpenDevicePanel('bluetooth');
        if (!isNativeAndroid()) {
          showNotice('Browser cannot toggle system Bluetooth directly — opened device controls.');
        }
        return;
      }
      case 'whatsapp': {
        if (onNavigateTab) onNavigateTab('whatsapp');
        else openExternalUrl('https://web.whatsapp.com');
        return;
      }
      case 'music': {
        openExternalUrl(action.target || 'https://music.youtube.com');
        return;
      }
      case 'camera': {
        if (isNativeAndroid()) {
          openExternalUrl('intent://camera#Intent;action=android.media.action.IMAGE_CAPTURE;end');
          return;
        }
        if (navigator.mediaDevices?.getUserMedia) {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: true });
            stream.getTracks().forEach((t) => t.stop());
            showNotice('Camera permission verified and ready. Full capture app runs on Android.');
          } catch {
            showNotice('Camera access denied or unavailable in this browser.');
          }
        } else {
          showNotice('Camera API is unavailable on this browser.');
        }
        return;
      }
      case 'tab': {
        if (action.target && onNavigateTab) {
          onNavigateTab(action.target as WorkspaceTab);
        }
        return;
      }
      case 'url': {
        if (action.target) openExternalUrl(action.target);
        return;
      }
    }
  };

  const handleSubmitCommand = async (overrideText?: string) => {
    const trimmed = (overrideText ?? input).trim();
    if (!trimmed || isProcessing) return;
    setInput('');
    await onSendCommand(trimmed, { fromVoice: false });
  };

  // Daily quote embedded inside Smart Greeting Card (double-tap to like/unlike, zero visible icons)
  const quoteText = homeConfig.quoteLanguage === 'hi' ? quoteBundle.quote.hi : quoteBundle.quote.en;
  const isQuoteLiked = likedQuoteIds.includes(quoteBundle.quote.id);

  const triggerQuoteLikeToggle = () => {
    const res = toggleLikedQuoteId(likedQuoteIds, quoteBundle.quote.id);
    setLikedQuoteIds(res.next);
    saveLikedQuoteIdsV4(res.next);
    setHeartFlash({ key: Date.now(), liked: res.liked });
    if (heartTimerRef.current !== null) window.clearTimeout(heartTimerRef.current);
    heartTimerRef.current = window.setTimeout(() => setHeartFlash(null), 900);
  };

  const handleQuoteTap = () => {
    const ts = Date.now();
    if (ts - quoteLastTapRef.current < 350) {
      quoteLastTapRef.current = 0;
      triggerQuoteLikeToggle();
    } else {
      quoteLastTapRef.current = ts;
    }
  };

  // Real data summaries (zero fabricated numbers!)
  const pendingTasks = useMemo(() => tasks.filter((t) => !t.completed), [tasks]);
  const enabledAlarms = useMemo(() => alarms.filter((a) => a.enabled), [alarms]);
  const nextAlarmLabel = useMemo(() => formatNextEnabledAlarm(alarms), [alarms]);
  const remindersCount = useMemo(
    () => notes.filter((n) => /remind/i.test(`${n.title} ${n.category}`)).length + notifications.filter((n) => n.unread).length,
    [notes, notifications],
  );
  const recommendations = useMemo(
    () =>
      buildSmartRecommendations({
        tasks,
        alarms,
        events,
        notifications,
        hardware,
      }),
    [tasks, alarms, events, notifications, hardware],
  );

  const activePersonaPreset = getVoiceMoodPreset(activePersonaId);
  const timeFormatted = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateFormatted = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const networkStatus =
    typeof navigator !== 'undefined'
      ? online
        ? 'Online'
        : 'Offline'
      : 'Unavailable';
  const batteryStatus =
    hardware.batteryLevel !== null
      ? `${hardware.batteryLevel}%${hardware.batteryCharging ? ' Charging' : ''}`
      : 'Unavailable';

  const latestJarvisReply = useMemo(() => {
    const found = [...messages].reverse().find((m) => m.role === 'jarvis');
    return found?.text || null;
  }, [messages]);

  const effectiveCoreState: NeuralCoreState = isListening
    ? 'listening'
    : isTtsSpeaking
      ? 'speaking'
      : isProcessing
        ? 'thinking'
        : justCompleted
          ? 'completed'
          : orbState === 'processing'
            ? 'executing'
            : orbState === 'error'
              ? 'error'
              : 'idle';

  const confirmContacts = inlineConfirmation?.contacts ?? [];
  const selectedConfirmIdx = inlineConfirmation?.selectedContactIndex ?? 0;
  const activeConfirmContact = confirmContacts[selectedConfirmIdx];
  const inlineProfile: ContactProfile | null = inlineConfirmation
    ? activeConfirmContact
      ? toContactProfile(activeConfirmContact)
      : inlineConfirmation.metadata?.phoneNumber || inlineConfirmation.metadata?.contactName
        ? {
            name:
              inlineConfirmation.metadata.contactName ||
              inlineConfirmation.metadata.phoneNumber ||
              'Contact',
            label: inlineConfirmation.metadata.contactLabel,
            phones: inlineConfirmation.metadata.phoneNumber
              ? [{ number: inlineConfirmation.metadata.phoneNumber, label: inlineConfirmation.metadata.contactLabel }]
              : [],
            email: inlineConfirmation.metadata.email,
            photoUri: inlineConfirmation.metadata.photoUri,
            whatsappAvailable: inlineConfirmation.metadata.whatsappAvailable ?? true,
          }
        : null
    : null;

  const getWidgetSpanClass = (widget: HomeWidgetConfig): string => {
    if (widget.size === 'wide') return 'lg:col-span-12';
    if (widget.size === 'compact') return 'lg:col-span-4';
    return 'lg:col-span-6';
  };

  const renderWidget = (widget: HomeWidgetConfig) => {
    if (!widget.visible) return null;

    switch (widget.id) {
      case 'greeting':
        return (
          <section
            key={widget.id}
            data-testid="smart-greeting-card"
            className={`${getWidgetSpanClass(widget)} greeting-card-surface rounded-3xl p-5 sm:p-7 space-y-5`}
          >
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                {homeConfig.showGreetingTime && (
                  <p className="text-xs font-mono tabular-nums text-cyan-200/80">
                    {dateFormatted} · {timeFormatted}
                  </p>
                )}
                <h1
                  className="font-display font-bold tracking-tight text-white leading-tight text-balance"
                  style={{ fontSize: 'clamp(1.65rem, 3.6vw, 2.55rem)' }}
                >
                  {greetingInfo.headline}
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="active-personality-chip"
                  onClick={() => (onOpenVoiceStudio ? onOpenVoiceStudio() : onNavigateTab?.('voice'))}
                  className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2 text-[11px] sm:text-xs font-medium text-sky-100 bg-slate-900/70 hover:bg-slate-800/80 border border-sky-400/35 hover:border-cyan-300/60 rounded-full cursor-pointer min-h-[40px] whitespace-nowrap transition-colors"
                >
                  <span aria-hidden="true">{activePersonaPreset.emoji}</span>
                  <span>Voice: {activePersonaPreset.label}</span>
                </button>

                {onOpenHomeStudio && (
                  <button
                    type="button"
                    data-testid="open-home-studio-btn"
                    onClick={onOpenHomeStudio}
                    className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2 text-[11px] sm:text-xs font-medium text-slate-100 bg-slate-900/70 hover:bg-slate-800/80 border border-sky-400/30 hover:border-cyan-300/60 rounded-full cursor-pointer min-h-[40px] whitespace-nowrap transition-colors"
                  >
                    <Palette className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
                    <span>Home Studio</span>
                  </button>
                )}
              </div>
            </div>

            {homeConfig.showQuote && (
              <div
                data-testid="daily-quote-area"
                data-quote-id={quoteBundle.quote.id}
                data-quote-liked={isQuoteLiked ? 'true' : 'false'}
                data-quote-font={quoteBundle.style.id}
                onClick={handleQuoteTap}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    triggerQuoteLikeToggle();
                  }
                }}
                role="button"
                tabIndex={0}
                aria-label="Daily Quote. Double tap to like or unlike."
                className="relative pt-4 border-t border-sky-400/18 select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60 rounded-xl"
              >
                <p className="text-[11px] font-medium tracking-wide text-cyan-300/80 mb-1.5">
                  Daily Quote
                </p>
                <p
                  className={`text-sm sm:text-base md:text-lg text-slate-100/95 max-w-3xl ${quoteBundle.style.className}`}
                  style={{ fontFamily: quoteBundle.style.fontFamily }}
                >
                  &ldquo;{quoteText}&rdquo;
                </p>

                {heartFlash && (
                  <span
                    key={heartFlash.key}
                    data-testid="quote-heart-flash"
                    aria-hidden="true"
                    className="pointer-events-none absolute right-2 top-3 flex items-center justify-center animate-heart-pop"
                  >
                    <Heart
                      className={`w-7 h-7 ${heartFlash.liked ? 'text-rose-400' : 'text-slate-400'}`}
                      fill={heartFlash.liked ? 'currentColor' : 'none'}
                    />
                  </span>
                )}
              </div>
            )}
          </section>
        );

      case 'quote':
        // Daily Quote is now integrated directly inside the standalone Smart Greeting Card.
        return null;

      case 'orb':
        return (
          <section
            key={widget.id}
            className={`${getWidgetSpanClass(widget)} rounded-3xl border border-sky-400/20 bg-[#050c1f]/75 backdrop-blur-xl ${
              homeConfig.density === 'compact' ? 'p-4 sm:p-6' : 'p-5 sm:p-8'
            } flex flex-col items-center gap-5 shadow-[0_18px_50px_rgba(2,6,23,0.52)]`}
          >
            <JarvisNeuralCore
              coreState={effectiveCoreState}
              orbState={orbState}
              phaseLabel={feelPhase}
              isListening={isListening}
              isSpeaking={isTtsSpeaking}
              orbStyle={homeConfig.orbStyle}
              orbSize={homeConfig.orbSize}
              animationsEnabled={homeConfig.animationsEnabled && !docHidden}
              onTap={handleOrbTap}
              onDoubleTap={handleOrbDoubleTap}
              onLongPress={handleOrbLongPress}
            />

            {latestJarvisReply && (
              <p className="max-w-2xl text-center text-xs sm:text-sm text-slate-200/95 leading-relaxed line-clamp-2">
                {latestJarvisReply}
              </p>
            )}

            <NeonCommandBar
              value={input}
              onChangeValue={setInput}
              onSubmit={handleSubmitCommand}
              onStopProcessing={handleOrbDoubleTap}
              isProcessing={isProcessing}
              isResponseRevealing={responseRevealing}
              voiceOutputEnabled={voiceOutputEnabled}
              onToggleVoiceOutput={onToggleVoiceOutput}
              isListening={isListening}
              onToggleMic={handleOrbTap}
              lang={homeConfig.greetingLanguage === 'hi' ? 'hi-IN' : 'en-IN'}
              placeholder="Ask JARVIS..."
            />
          </section>
        );

      case 'status':
        return (
          <section
            key={widget.id}
            data-testid="smart-status-bar"
            aria-label="System Status"
            className={`${getWidgetSpanClass(widget)} flex flex-wrap items-center justify-center sm:justify-between gap-x-5 gap-y-2 px-4 py-3 glass-panel-muted rounded-2xl text-xs text-slate-200 tabular-nums`}
          >
            <span>
              <span className="text-slate-400">AI:</span>{' '}
              <span className="font-medium text-white">{activeProviderLabel || 'Unavailable'}</span>
            </span>
            <span className="text-slate-600 hidden sm:inline" aria-hidden="true">·</span>
            <span>
              <span className="text-slate-400">Battery:</span>{' '}
              <span className="font-mono font-medium text-white">{batteryStatus}</span>
            </span>
            <span className="text-slate-600 hidden sm:inline" aria-hidden="true">·</span>
            <span>
              <span className="text-slate-400">Network:</span>{' '}
              <span className="font-medium text-white">{networkStatus}</span>
            </span>
            <span className="text-slate-600 hidden sm:inline" aria-hidden="true">·</span>
            <span>
              <span className="text-slate-400">Mic:</span>{' '}
              <span className="font-medium text-white">{micPermissionLabel}</span>
            </span>
            <span className="text-slate-600 hidden sm:inline" aria-hidden="true">·</span>
            <span>
              <span className="text-slate-400">Voice:</span>{' '}
              <span className="font-medium text-white">{activePersonaPreset.label}</span>
            </span>
          </section>
        );

      case 'recommendations':
        if (!homeConfig.showSmartRecommendations || recommendations.length === 0) return null;
        return (
          <section
            key={widget.id}
            data-testid="smart-recommendations"
            className={`${getWidgetSpanClass(widget)} glass-panel-muted rounded-2xl px-4 py-3.5 flex flex-wrap items-center gap-3`}
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300 shrink-0">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              Suggestions
            </span>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-200">
              {recommendations.map((rec) => (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => onNavigateTab?.(rec.targetTab)}
                  className={`text-left hover:text-white underline decoration-slate-600 hover:decoration-sky-400 underline-offset-4 cursor-pointer ${
                    rec.priority === 'high' ? 'text-amber-300 font-medium' : ''
                  }`}
                >
                  {rec.text}
                </button>
              ))}
            </div>
          </section>
        );

      case 'quick_actions':
        return (
          <section
            key={widget.id}
            data-testid="quick-actions-grid"
            className={`${getWidgetSpanClass(widget)} glass-panel rounded-2xl p-5 space-y-4`}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Quick Actions</h2>
              {onOpenHomeStudio && (
                <button
                  type="button"
                  onClick={onOpenHomeStudio}
                  className="text-xs text-sky-300 hover:text-sky-200 cursor-pointer"
                >
                  Edit
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {homeConfig.quickActions.map((action) => {
                const Icon = QUICK_ACTION_ICONS[action.icon] ?? Sparkles;
                const isTorchActive = action.actionType === 'flashlight' && hardware.flashlightOn;
                return (
                  <button
                    key={action.id}
                    type="button"
                    data-testid={`quick-action-${action.id}`}
                    onClick={() => void handleQuickAction(action)}
                    className={`min-h-[76px] p-3 rounded-xl border flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer ${
                      isTorchActive
                        ? 'bg-amber-500/20 border-amber-400/60 text-amber-100'
                        : 'bg-slate-950/60 border-slate-800/90 text-slate-200 hover:border-sky-400/50 hover:text-white'
                    }`}
                  >
                    <Icon className="w-5 h-5" aria-hidden="true" />
                    <span className="text-xs font-medium truncate max-w-full">{action.label}</span>
                  </button>
                );
              })}
            </div>
          </section>
        );

      case 'overview':
        return (
          <section
            key={widget.id}
            data-testid="todays-overview"
            className={`${getWidgetSpanClass(widget)} glass-panel rounded-2xl p-5 space-y-4`}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Today&apos;s Overview</h2>
              <button
                type="button"
                onClick={() => onNavigateTab?.('productivity')}
                className="text-xs text-sky-300 hover:text-sky-200 cursor-pointer"
              >
                Open Suite
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onNavigateTab?.('productivity')}
                className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/90 hover:border-sky-400/45 text-left space-y-1 cursor-pointer min-h-[76px]"
              >
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <CheckSquare className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
                  Tasks Pending
                </div>
                <p className="text-2xl font-bold font-mono tabular-nums text-white">
                  {pendingTasks.length}
                </p>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab?.('productivity')}
                className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/90 hover:border-sky-400/45 text-left space-y-1 cursor-pointer min-h-[76px]"
              >
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <AlarmClock className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
                  Alarms
                </div>
                <p className="text-2xl font-bold font-mono tabular-nums text-white">
                  {enabledAlarms.length}
                </p>
                {nextAlarmLabel && (
                  <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                    Next {nextAlarmLabel}
                  </p>
                )}
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab?.('productivity')}
                className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/90 hover:border-sky-400/45 text-left space-y-1 cursor-pointer min-h-[76px]"
              >
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Calendar className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                  Reminders
                </div>
                <p className="text-2xl font-bold font-mono tabular-nums text-white">
                  {remindersCount}
                </p>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab?.('productivity')}
                className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/90 hover:border-sky-400/45 text-left space-y-1 cursor-pointer min-h-[76px]"
              >
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Mic className="w-3.5 h-3.5 text-violet-300" aria-hidden="true" />
                  Next Event
                </div>
                <p className="text-xs font-medium text-white truncate">
                  {events[0] ? events[0].title : 'No upcoming event'}
                </p>
                {events[0] && (
                  <p className="text-[11px] text-slate-400 truncate">{events[0].timeRange}</p>
                )}
              </button>
            </div>
          </section>
        );

      case 'tasks':
        return (
          <section key={widget.id} className={`${getWidgetSpanClass(widget)} glass-panel rounded-2xl p-5 space-y-3`}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Tasks</h2>
              <button type="button" onClick={() => onNavigateTab?.('productivity')} className="text-xs text-sky-300 cursor-pointer">
                View All
              </button>
            </div>
            {pendingTasks.length === 0 ? (
              <p className="text-xs text-slate-400">All caught up — no pending tasks.</p>
            ) : (
              <ul className="space-y-2 text-xs text-slate-200">
                {pendingTasks.slice(0, 4).map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2 py-1 border-b border-slate-800/70 last:border-0">
                    <span className="truncate">{t.text}</span>
                    <span className="text-slate-400 shrink-0">{t.dueLabel}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );

      case 'alarms':
        return (
          <section key={widget.id} className={`${getWidgetSpanClass(widget)} glass-panel rounded-2xl p-5 space-y-3`}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Alarms</h2>
              <button type="button" onClick={() => onNavigateTab?.('productivity')} className="text-xs text-sky-300 cursor-pointer">
                Manage
              </button>
            </div>
            {enabledAlarms.length === 0 ? (
              <p className="text-xs text-slate-400">No active alarms set.</p>
            ) : (
              <ul className="space-y-2 text-xs text-slate-200 font-mono tabular-nums">
                {enabledAlarms.slice(0, 3).map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2">
                    <span className="font-sans truncate">{a.label}</span>
                    <span className="text-sky-300">
                      {String(a.hour).padStart(2, '0')}:{String(a.minute).padStart(2, '0')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );

      case 'memory':
        return (
          <section key={widget.id} className={`${getWidgetSpanClass(widget)} glass-panel rounded-2xl p-5 space-y-3`}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Memory</h2>
              <button type="button" onClick={() => onNavigateTab?.('memory')} className="text-xs text-sky-300 cursor-pointer">
                Open Memory
              </button>
            </div>
            {preferences.length === 0 ? (
              <p className="text-xs text-slate-400">No saved memory preferences yet.</p>
            ) : (
              <ul className="space-y-2 text-xs text-slate-200">
                {preferences.slice(0, 4).map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      <span className="text-slate-400">{p.key}:</span> {p.value}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeletePreference(p.id)}
                      aria-label={`Remove ${p.key}`}
                      className="text-slate-500 hover:text-rose-300 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );

      case 'weather':
        return (
          <section key={widget.id} className={`${getWidgetSpanClass(widget)} glass-panel rounded-2xl p-5 space-y-2`}>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <CloudSun className="w-4 h-4 text-amber-300" aria-hidden="true" />
              Weather
            </div>
            <p className="text-xs text-slate-300">
              Unavailable offline (zero-budget mode uses no paid weather API).
            </p>
            <button
              type="button"
              onClick={() => openExternalUrl('https://weather.google.com')}
              className="text-xs font-medium text-sky-300 hover:text-sky-200 underline underline-offset-4 cursor-pointer"
            >
              Open Live Weather
            </button>
          </section>
        );

      case 'music':
        return (
          <section key={widget.id} className={`${getWidgetSpanClass(widget)} glass-panel rounded-2xl p-5 space-y-2`}>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Music className="w-4 h-4 text-cyan-300" aria-hidden="true" />
              Music
            </div>
            <p className="text-xs text-slate-300">Launch your music app quickly.</p>
            <button
              type="button"
              onClick={() => openExternalUrl('https://music.youtube.com')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-300 hover:text-sky-200 cursor-pointer"
            >
              Open YouTube Music
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </button>
          </section>
        );

      default:
        return null;
    }
  };

  const orderedWidgets = [...homeConfig.widgets].sort((a, b) => a.order - b.order);

  return (
    <div
      className={`relative rounded-3xl overflow-hidden min-h-[calc(100vh-7rem)] ${
        docHidden ? 'jarvis-paused' : ''
      }`}
    >
      {/* Consistent Dark Futuristic Ambient Background (no full-page time-of-day image switching) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          background:
            'radial-gradient(880px 460px at 18% 8%, rgba(34, 211, 238, 0.1), transparent 62%), radial-gradient(760px 440px at 84% 22%, rgba(139, 92, 246, 0.1), transparent 64%), linear-gradient(180deg, rgba(3, 8, 22, 0.92) 0%, rgba(2, 6, 18, 0.98) 100%)',
        }}
      />

      {/* Main Responsive Dashboard Content */}
      <div className={`relative z-10 ${homeConfig.density === 'compact' ? 'p-3 sm:p-5 space-y-4' : 'p-3 sm:p-6 space-y-4 sm:space-y-5'}`}>
        {activeCall && activeCall.status !== 'ended' && (
          <div
            role="status"
            className="px-4 py-2.5 rounded-xl glass-panel border border-emerald-400/40 text-xs text-slate-100 flex flex-wrap items-center justify-between gap-2"
          >
            <span className="font-medium">
              {activeCall.status === 'incoming'
                ? 'Incoming Call'
                : activeCall.status === 'dialing'
                  ? 'Dialing'
                  : 'Active Call'}: {activeCall.contactName}
            </span>
            <div className="flex items-center gap-1.5">
              {activeCall.status === 'incoming' && (
                <button
                  type="button"
                  onClick={() => onCallControl('answer')}
                  className="px-2.5 py-1.5 text-[11px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg cursor-pointer"
                >
                  Answer
                </button>
              )}
              <button
                type="button"
                onClick={() => onCallControl(activeCall.muted ? 'unmute' : 'mute')}
                className="px-2.5 py-1.5 text-[11px] font-medium bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
              >
                {activeCall.muted ? 'Unmute' : 'Mute'}
              </button>
              <button
                type="button"
                onClick={() => onCallControl(activeCall.speakerOn ? 'speaker_off' : 'speaker_on')}
                className="px-2.5 py-1.5 text-[11px] font-medium bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
              >
                {activeCall.speakerOn ? 'Speaker Off' : 'Speaker On'}
              </button>
              <button
                type="button"
                onClick={() => onCallControl('end')}
                className="px-2.5 py-1.5 text-[11px] font-semibold bg-rose-500 hover:bg-rose-400 text-white rounded-lg cursor-pointer"
              >
                End
              </button>
            </div>
          </div>
        )}

        {actionNotice && (
          <div
            role="status"
            className="px-4 py-2.5 rounded-xl glass-panel border border-sky-400/40 text-xs text-sky-100 flex items-center justify-between gap-2"
          >
            <span>{actionNotice}</span>
            <button
              type="button"
              onClick={() => setActionNotice(null)}
              aria-label="Dismiss notice"
              className="text-sky-300 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {launchAction && (
          <div className="px-4 py-2.5 rounded-xl glass-panel border border-sky-400/35 flex items-center justify-between gap-3">
            <span className="text-xs text-slate-100 truncate">{launchAction.label}</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openExternalUrl(launchAction.url)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                Open
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              {onDismissLaunchAction && (
                <button
                  type="button"
                  onClick={onDismissLaunchAction}
                  aria-label="Dismiss launch action"
                  className="p-1 text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}

        {inlineConfirmation && (
          <section className="glass-panel rounded-2xl p-5 border border-sky-400/40 space-y-3">
            <div>
              <p className="text-xs font-semibold text-sky-300">{inlineConfirmation.title}</p>
              <p className="text-xs text-slate-300">{inlineConfirmation.description}</p>
            </div>
            {confirmContacts.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {confirmContacts.map((contact, idx) => (
                  <button
                    key={`${contact.name}-${contact.phone}-${idx}`}
                    type="button"
                    onClick={() => onSelectConfirmContact(idx)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg border cursor-pointer ${
                      idx === selectedConfirmIdx
                        ? 'bg-sky-400 text-slate-950 border-sky-400'
                        : 'bg-slate-900 text-slate-200 border-slate-700'
                    }`}
                  >
                    {contact.name}
                  </button>
                ))}
              </div>
            )}
            {inlineProfile && (
              <ContactProfileCard
                profile={inlineProfile}
                selectedPhoneIndex={inlineConfirmation.selectedPhoneIndex ?? 0}
                onSelectPhone={onSelectConfirmPhone}
                onCall={onDirectCallFromCard}
                onWhatsAppCall={onDirectWhatsAppCallFromCard}
                onVideoCall={onDirectVideoFromCard}
                onMessage={onDirectMessageFromCard}
                confirmButtonLabel={
                  inlineConfirmation.actionType === 'LAUNCH_EXTERNAL_MESSAGE'
                    ? 'Send on WhatsApp'
                    : 'Confirm & Call'
                }
                onConfirmAction={onConfirmInlineAction}
                onCancelAction={onCancelInlineAction}
              />
            )}
          </section>
        )}

        {/* Dynamic Ordered Widget Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
          {orderedWidgets.map((w) => renderWidget(w))}
        </div>
      </div>
    </div>
  );
}
