import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  X,
} from 'lucide-react';
import {
  openExternalUrl,
  isNativeAndroid,
  speakNativeOrWeb,
  startNativeVoiceInput,
} from '../lib/nativeBridge';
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
  buildBossGreeting,
  type HomeStudioConfig,
} from '../utils/homeStudio';
import type { SharedAnimationSettings } from '../utils/animationTagRegistry';
import type { NameAnimationConfig } from '../utils/decryptText';
import type { OperatorVideoSettings } from '../utils/videoBannerEngine';
import type { CustomBannerWallpaperConfig } from '../utils/wallpaperEngine';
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
import { loadActiveVoiceMood, type VoiceMoodId } from '../utils/voicePersona';
import { ContactProfileCard } from './ContactProfileCard';
import { HolographicBossHeader } from './HolographicBossHeader';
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
  bannerWallpaper?: CustomBannerWallpaperConfig;
  nameAnimationConfig?: NameAnimationConfig;
  sharedAnimationSettings?: SharedAnimationSettings;
  videoSettings?: OperatorVideoSettings;
  videoObjectUrl?: string | null;
  videoPlaybackCommand?: { state: 'playing' | 'paused'; replayKey: number };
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
  activeCall,
  inlineConfirmation,
  isProcessing,
  voiceOutputEnabled,
  orbState,
  feelPhase,
  launchAction,
  homeConfig = DEFAULT_HOME_STUDIO_CONFIG,
  bannerWallpaper,
  nameAnimationConfig,
  sharedAnimationSettings,
  videoSettings,
  videoObjectUrl,
  videoPlaybackCommand,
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
  onCallControl,
}: CommandCenterViewProps) {
  const [now, setNow] = useState(() => new Date());
  const [activePersonaId, setActivePersonaId] = useState<VoiceMoodId>(() => loadActiveVoiceMood());
  const [input, setInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isTtsSpeaking, setIsTtsSpeaking] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [docHidden, setDocHidden] = useState(false);
  const [justCompleted, setJustCompleted] = useState(false);
  const [responseRevealing, setResponseRevealing] = useState(false);
  const [decryptRetriggerKey, setDecryptRetriggerKey] = useState(0);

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
        completedTimerRef.current = window.setTimeout(() => setJustCompleted(false), 1200);
        responseTimerRef.current = window.setTimeout(() => setResponseRevealing(false), 2800);
      }
    }
    prevProcessingRef.current = isProcessing;
  }, [isProcessing, orbState]);

  // Listen for manual decrypt animation re-trigger from Home Studio / Settings
  useEffect(() => {
    const onRetrigger = () => setDecryptRetriggerKey((k) => k + 1);
    window.addEventListener('jarvis-retrigger-decrypt', onRetrigger);
    return () => window.removeEventListener('jarvis-retrigger-decrypt', onRetrigger);
  }, []);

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

  // Time-aware personalized launch greeting
  const bossGreeting = useMemo(
    () => buildBossGreeting(now, homeConfig.preferredTitle, homeConfig.displayName),
    [now, homeConfig.preferredTitle, homeConfig.displayName],
  );

  // Automatically trigger brief voice greeting once on app launch ONLY when enabled in Home Studio
  useEffect(() => {
    if (greetedRef.current || !voiceOutputEnabled || !homeConfig.speakGreetingOnOpen) return;
    greetedRef.current = true;
    try {
      speakNativeOrWeb(bossGreeting.speechGreeting, true, activePersonaId);
    } catch {
      // Autoplay blocked by browser policy before first user gesture
    }
  }, [bossGreeting.speechGreeting, voiceOutputEnabled, homeConfig.speakGreetingOnOpen, activePersonaId]);

  // Listen for native Android SpeechRecognizer transcript events -> send directly to Cloud Gemini
  useEffect(() => {
    const onNativeSpeech = (ev: Event) => {
      const detail = (ev as CustomEvent<{ text?: string; error?: string }>).detail;
      setIsListening(false);
      const transcript = detail?.text?.trim() ?? '';
      if (transcript) {
        void onSendCommand(transcript, { fromVoice: true });
      } else if (detail?.error && !/no match|cancelled|aborted/i.test(detail.error)) {
        showNotice(`Microphone: ${detail.error}`);
      }
    };
    window.addEventListener('jarvis-native-speech', onNativeSpeech);
    return () => window.removeEventListener('jarvis-native-speech', onNativeSpeech);
  }, [onSendCommand]);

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

    // Native Android APK: invoke Android SpeechRecognizer directly (fires 'jarvis-native-speech' -> Cloud Gemini)
    if (isNativeAndroid()) {
      setActionNotice(null);
      const started = startNativeVoiceInput();
      if (started) {
        setIsListening(true);
        return;
      }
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
      setActionNotice(null);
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

  const timeFormatted = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateFormatted = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const periodLabel = bossGreeting.cardLabel.replace(/,\s*Boss$/i, '');

  const latestJarvisReply = useMemo(() => {
    const found = [...messages]
      .reverse()
      .find(
        (m) =>
          m.role === 'jarvis' &&
          m.id !== 'welcome' &&
          m.text &&
          !/Operating in local device mode while cloud AI is unreachable/i.test(m.text) &&
          !/All seven internal agents, 3-layer memory, and voice pipelines are standing by/i.test(
            m.text,
          ),
      );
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

  const hasFullscreenCustomWallpaper = Boolean(
    bannerWallpaper &&
      bannerWallpaper.sourceType !== 'default' &&
      bannerWallpaper.imageUrl &&
      bannerWallpaper.scope === 'fullscreen',
  );

  return (
    <div
      data-testid="home-hud-viewport"
      className={`relative rounded-2xl sm:rounded-3xl overflow-hidden flex-1 min-h-0 flex flex-col ${
        docHidden ? 'jarvis-paused' : ''
      }`}
    >
      {/* Consistent Dark Futuristic Ambient Background (respects Home Studio overlay & fullscreen wallpaper) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          background: hasFullscreenCustomWallpaper
            ? `rgba(3, 7, 18, ${Math.min(0.85, Math.max(0.12, homeConfig.overlayOpacity * 0.45)).toFixed(2)})`
            : 'radial-gradient(880px 460px at 18% 8%, rgba(34, 211, 238, 0.12), transparent 62%), radial-gradient(760px 440px at 84% 22%, rgba(139, 92, 246, 0.12), transparent 64%), linear-gradient(180deg, rgba(3, 8, 22, 0.92) 0%, rgba(2, 6, 18, 0.98) 100%)',
          backdropFilter:
            hasFullscreenCustomWallpaper && homeConfig.wallpaperBlur > 0
              ? `blur(${Math.min(12, homeConfig.wallpaperBlur * 0.35).toFixed(1)}px)`
              : undefined,
        }}
      />

      {/* Single-Screen Zero-Clip HUD Stack */}
      <div className="relative z-10 flex-1 min-h-0 flex flex-col justify-between gap-2 sm:gap-3 p-2 sm:p-3.5 overflow-y-auto overflow-x-hidden">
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

        {/* 1. Ultra-Compact Top HUD Card (Date, Time, Dynamic Boss Greeting & Quote) */}
        <HolographicBossHeader
          dateFormatted={dateFormatted}
          timeFormatted={timeFormatted}
          periodLabel={periodLabel}
          operatorTitle={homeConfig.preferredTitle}
          operatorName={homeConfig.displayName}
          showGreetingTime={homeConfig.showGreetingTime}
          showQuote={homeConfig.showQuote}
          quoteId={quoteBundle.quote.id}
          quoteText={quoteText}
          quoteStyle={quoteBundle.style}
          isQuoteLiked={isQuoteLiked}
          heartFlash={heartFlash}
          animationsEnabled={homeConfig.animationsEnabled}
          docHidden={docHidden}
          retriggerKey={decryptRetriggerKey}
          wallpaperConfig={bannerWallpaper}
          nameAnimationConfig={nameAnimationConfig}
          sharedAnimationSettings={sharedAnimationSettings}
          videoSettings={videoSettings}
          videoObjectUrl={videoObjectUrl}
          videoPlaybackCommand={videoPlaybackCommand}
          onQuoteTap={handleQuoteTap}
          onQuoteKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              triggerQuoteLikeToggle();
            }
          }}
        />

        {/* 2. Compact Central Animated Mic Core + Status + 2-Line Preview */}
        <section
          data-testid="home-orb-panel"
          className="flex-1 min-h-0 w-full rounded-2xl sm:rounded-3xl border border-sky-400/25 bg-[#050c1f]/75 backdrop-blur-xl px-3 sm:px-5 py-2 sm:py-3 flex flex-col items-center justify-between gap-1.5 sm:gap-2 shadow-[0_12px_32px_rgba(2,6,23,0.5)]"
        >
          <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center gap-1.5 sm:gap-2">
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
              <div
                data-testid="home-latest-reply"
                className="w-full max-w-xl max-h-12 sm:max-h-14 overflow-y-auto px-3 py-1.5 rounded-xl bg-[#040a1a]/80 border border-[#00f0ff]/20 text-center text-[11px] sm:text-xs text-cyan-50/95 leading-snug"
              >
                <p className="line-clamp-2">{latestJarvisReply}</p>
              </div>
            )}
          </div>

          {/* 3. Anchored Bottom Command Bar */}
          <div className="shrink-0 w-full pt-0.5">
            <NeonCommandBar
              value={input}
              onChangeValue={setInput}
              onSubmit={handleSubmitCommand}
              onStopProcessing={handleOrbDoubleTap}
              isProcessing={isProcessing}
              isResponseRevealing={responseRevealing}
              latestReplyPreview={null}
              voiceOutputEnabled={voiceOutputEnabled}
              onToggleVoiceOutput={onToggleVoiceOutput}
              isListening={isListening}
              onToggleMic={handleOrbTap}
              lang={homeConfig.greetingLanguage === 'hi' ? 'hi-IN' : 'en-IN'}
              placeholder="Ask JARVIS..."
            />
          </div>
        </section>
      </div>
    </div>
  );
}
