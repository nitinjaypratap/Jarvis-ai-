import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  X,
} from 'lucide-react';
import {
  openExternalUrl,
  isNativeAndroid,
  speakNativeOrWeb,
  startNativeVoiceInput,
} from '../lib/nativeBridge';
import { useWakeWordLoop } from '../lib/useWakeWordLoop';
import { detectWakeWord, shouldExecuteVoiceTranscript } from '../utils/wakeWordEngine';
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
import {
  formatSearchResultItems,
} from '../utils/holographicTimeline';
import { ArcReactorCoreVisual } from './ArcReactorCoreVisual';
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
  sfxMuted?: boolean;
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
  activeCall,
  inlineConfirmation,
  isProcessing,
  voiceOutputEnabled,
  orbState,
  feelPhase,
  activeProviderLabel,
  launchAction,
  online = true,
  offlineModeForced = false,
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
  // Phase 1 keeps command-bar shatter & full-screen conduits disabled (reserved for Phase 2)
  const vfxPhase = 'idle' as const;
  const [resultPanelOpen, setResultPanelOpen] = useState(false);
  const [activeSearchQuery, setActiveSearchQuery] = useState('');
  const [copiedResult, setCopiedResult] = useState(false);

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
  // True between a deliberate mic/orb tap and the transcript that answers it, so
  // push-to-talk transcripts are never gated behind the wake word.
  const userCaptureRef = useRef(false);
  const userCaptureTimerRef = useRef<number | null>(null);
  const greetedRef = useRef(false);
  const prevProcessingRef = useRef(isProcessing);
  const quoteLastTapRef = useRef(0);
  const heartTimerRef = useRef<number | null>(null);
  const completedTimerRef = useRef<number | null>(null);
  const responseTimerRef = useRef<number | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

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
      if (userCaptureTimerRef.current !== null) window.clearTimeout(userCaptureTimerRef.current);
      if (heartTimerRef.current !== null) window.clearTimeout(heartTimerRef.current);
      if (completedTimerRef.current !== null) window.clearTimeout(completedTimerRef.current);
      if (responseTimerRef.current !== null) window.clearTimeout(responseTimerRef.current);
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  // Live clock tick — updates greeting & time automatically without page reload
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 15_000);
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

  // Hands-free "Jarvis" wake word loop (state machine: utils/wakeWordEngine.ts)
  const recognitionLang = homeConfig.greetingLanguage === 'hi' ? 'hi-IN' : 'en-IN';
  const wakeLoop = useWakeWordLoop({
    lang: recognitionLang,
    isTtsSpeaking,
    isProcessing,
    onWakeWord: () => {
      try {
        speakNativeOrWeb('Yes, Commander?', true, activePersonaId);
      } catch {
        // Autoplay policy may block the prompt; the orb state still shows listening.
      }
    },
    onCommand: (command) => {
      setActiveSearchQuery(command);
      void onSendCommand(command, { fromVoice: true });
    },
  });

  // Listen for native Android SpeechRecognizer transcript events -> send directly to Cloud Gemini
  const wakeEnabled = wakeLoop.enabled;
  const { resume: resumeWakeLoop, pause: pauseWakeLoop } = wakeLoop;
  useEffect(() => {
    const onNativeSpeech = (ev: Event) => {
      const detail = (ev as CustomEvent<{ text?: string; error?: string }>).detail;
      setIsListening(false);
      const transcript = detail?.text?.trim() ?? '';
      // This transcript came from a session the user started by tapping the orb or
      // the mic button, so it is a command regardless of the wake gate. Gating it
      // by the wake word is what made tap-to-talk silently drop every utterance.
      const userInitiated = userCaptureRef.current;
      userCaptureRef.current = false;
      if (userCaptureTimerRef.current !== null) {
        window.clearTimeout(userCaptureTimerRef.current);
        userCaptureTimerRef.current = null;
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore stop errors
        }
        recognitionRef.current = null;
      }
      resumeWakeLoop();
      if (transcript) {
        if (
          shouldExecuteVoiceTranscript({
            userInitiated,
            wakeLoopEnabled: wakeEnabled,
            hasWakeWord: detectWakeWord(transcript).hasWakeWord,
          })
        ) {
          setActiveSearchQuery(transcript);
          void onSendCommand(transcript, { fromVoice: true });
        } else {
          setActiveSearchQuery(transcript);
          showNotice('Say "Jarvis" first, or tap the orb to speak a direct command.');
        }
      } else if (detail?.error && !/no match|cancelled|aborted/i.test(detail.error)) {
        showNotice(`Microphone: ${detail.error}`);
      }
    };
    window.addEventListener('jarvis-native-speech', onNativeSpeech);
    return () => window.removeEventListener('jarvis-native-speech', onNativeSpeech);
  }, [onSendCommand, wakeEnabled, resumeWakeLoop]);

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
    userCaptureRef.current = false;
    if (userCaptureTimerRef.current !== null) {
      window.clearTimeout(userCaptureTimerRef.current);
      userCaptureTimerRef.current = null;
    }
    resumeWakeLoop();
  };

  const handleOrbTap = () => {
    if (isListening) {
      stopListening();
      return;
    }

    // Mark this as a deliberate capture and free the microphone from the wake-word
    // loop: a document only gets one live recognition session, so starting a second
    // one while the loop is running used to abort the tap silently.
    userCaptureRef.current = true;
    if (userCaptureTimerRef.current !== null) window.clearTimeout(userCaptureTimerRef.current);
    userCaptureTimerRef.current = window.setTimeout(() => {
      userCaptureRef.current = false;
      userCaptureTimerRef.current = null;
      resumeWakeLoop();
    }, 20_000);
    pauseWakeLoop();

    // Native Android APK: invoke Android SpeechRecognizer directly (fires 'jarvis-native-speech' -> Cloud Gemini)
    if (isNativeAndroid()) {
      setActionNotice(null);
      const started = startNativeVoiceInput();
      if (started) {
        setIsListening(true);
        return;
      }
      // Native launcher unavailable — fall through to browser recognition.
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
        userCaptureRef.current = false;
        resumeWakeLoop();
        if (transcript) {
          setActiveSearchQuery(transcript);
          void onSendCommand(transcript, { fromVoice: true });
        }
      };
      rec.onerror = (ev) => {
        setIsListening(false);
        userCaptureRef.current = false;
        resumeWakeLoop();
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          showNotice('Microphone permission blocked. Allow mic access in browser settings.');
        } else if (ev.error === 'audio-capture') {
          showNotice('No microphone found on this device.');
        } else if (ev.error !== 'aborted' && ev.error !== 'no-speech') {
          showNotice(`Microphone notice: ${ev.error}.`);
        }
      };
      rec.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
        userCaptureRef.current = false;
        resumeWakeLoop();
      };
      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
      userCaptureRef.current = false;
      resumeWakeLoop();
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
    setActiveSearchQuery(trimmed);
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
  const periodLabel = bossGreeting.cardLabel.split(',')[0] || 'Good Morning';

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

  const pendingTaskCount = useMemo(() => tasks.filter((t) => !t.completed).length, [tasks]);
  const showResultSurface = resultPanelOpen;
  const parsedResult = useMemo(
    () => formatSearchResultItems(latestJarvisReply || ''),
    [latestJarvisReply],
  );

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

        {/* 2. Central Arc Reactor Voice Core OR Frosted-Glass AI Search Result Panel */}
        <section
          data-testid="home-orb-panel"
          className="relative flex-1 min-h-0 w-full rounded-2xl sm:rounded-3xl border border-[#00f0ff]/35 bg-[#040c1f]/82 backdrop-blur-xl px-3 sm:px-5 py-2.5 sm:py-3.5 flex flex-col items-center justify-between gap-2 shadow-[0_12px_36px_rgba(2,6,23,0.62),inset_0_0_24px_rgba(0,240,255,0.06)] overflow-hidden"
        >
          {/* Chamfered HUD Corner Accents */}
          <span aria-hidden="true" className="pointer-events-none absolute top-1.5 left-1.5 w-4 h-4 border-t-2 border-l-2 border-[#00f0ff]/75 rounded-tl" />
          <span aria-hidden="true" className="pointer-events-none absolute top-1.5 right-1.5 w-4 h-4 border-t-2 border-r-2 border-[#00f0ff]/75 rounded-tr" />
          <span aria-hidden="true" className="pointer-events-none absolute bottom-1.5 left-1.5 w-4 h-4 border-b-2 border-l-2 border-[#00f0ff]/65 rounded-bl" />
          <span aria-hidden="true" className="pointer-events-none absolute bottom-1.5 right-1.5 w-4 h-4 border-b-2 border-r-2 border-[#00f0ff]/65 rounded-br" />

          {showResultSurface ? (
            /* Frosted-Glass AI Search Result Panel + Docked Top-Right Mini Arc Reactor */
            <div
              data-testid="ai-search-result-panel"
              className="relative z-10 flex-1 min-h-0 w-full flex flex-col justify-between gap-2 jarvis-result-reveal overflow-y-auto pr-0.5"
            >
              {/* Header Bar: Status Summary + Docked Clickable Mini Arc Reactor */}
              <div className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-[#071630]/85 border border-[#00f0ff]/45 shadow-[0_0_18px_rgba(0,240,255,0.16)]">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] font-mono font-bold uppercase tracking-[0.14em] text-[#e0fbff]">
                    <span className="w-2 h-2 rounded-full bg-[#00f0ff] shadow-[0_0_8px_#00f0ff] shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {isProcessing ? 'Synthesizing Neural Result...' : `RESULT READY • ${pendingTaskCount} pending tasks`}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-300 truncate">
                    {activeSearchQuery ? `Query: “${activeSearchQuery}”` : parsedResult.headline}
                  </p>
                </div>

                {/* Docked Mini Arc Reactor — Clickable anytime for follow-up search/voice */}
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    data-testid="docked-mini-arc-reactor"
                    onClick={handleOrbTap}
                    title="Tap Mini Arc Reactor for follow-up voice search"
                    aria-label="Follow-up voice search via Mini Arc Reactor"
                    className="rounded-full p-0.5 border border-[#00f0ff]/65 bg-[#040f24]/90 shadow-[0_0_18px_rgba(0,240,255,0.42)] hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                  >
                    <ArcReactorCoreVisual
                      size="mini"
                      state={isListening ? 'listening' : isProcessing ? 'charging' : 'idle'}
                      animationsEnabled={homeConfig.animationsEnabled && !docHidden}
                    />
                  </button>
                  <button
                    type="button"
                    data-testid="close-result-panel-btn"
                    onClick={() => setResultPanelOpen(false)}
                    aria-label="Close search result panel"
                    className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800/80 rounded-lg cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Structured Search Summary Body */}
              <div className="flex-1 min-h-0 overflow-y-auto space-y-2 py-0.5">
                <p className="px-1 text-[10px] font-mono uppercase tracking-[0.18em] text-[#7dd3fc]">
                  Search Summary • {isProcessing ? 'Streaming Live Output' : 'Response Ready'}
                </p>

                {isProcessing && !latestJarvisReply ? (
                  <div className="p-3 rounded-xl bg-[#07142b]/80 border border-[#00f0ff]/30 text-xs text-cyan-100 animate-pulse">
                    Processing your instruction through JARVIS neural core…
                  </div>
                ) : (
                  <>
                    <div className="px-3 py-2.5 rounded-xl bg-[#07152e]/85 border border-[#00f0ff]/35">
                      <p className="text-xs sm:text-sm font-medium text-slate-50 leading-relaxed">
                        {parsedResult.headline}
                      </p>
                    </div>

                    {parsedResult.items.map((item) => (
                      <div
                        key={item.id}
                        className={`px-3 py-2 rounded-xl border ${
                          item.accent === 'gold'
                            ? 'bg-[#1a1506]/75 border-[#ffd700]/45'
                            : 'bg-[#061830]/80 border-[#00f0ff]/35'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-[11px] font-mono font-bold uppercase tracking-wider ${
                              item.accent === 'gold' ? 'text-[#fde047]' : 'text-[#7dd3fc]'
                            }`}
                          >
                            {item.title}
                          </span>
                          <span
                            className={`w-10 h-1.5 rounded-full ${
                              item.accent === 'gold' ? 'bg-[#ffd700]/80' : 'bg-[#00f0ff]/80'
                            }`}
                            aria-hidden="true"
                          />
                        </div>
                        <p className="mt-1 text-xs text-slate-200 leading-snug">{item.detail}</p>
                      </div>
                    ))}

                    {parsedResult.insight && (
                      <div className="px-3 py-2 rounded-xl bg-[#041022]/85 border border-slate-700/70 text-[11px] text-slate-300 leading-snug">
                        <span className="font-semibold text-[#00f0ff]">AI Insights: </span>
                        {parsedResult.insight}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Result Panel Footer: Honest Mode Badge + Copy Response */}
              <div className="shrink-0 pt-1.5 border-t border-[#00f0ff]/20 flex items-center justify-between gap-2">
                <span
                  data-testid="result-mode-badge"
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-mono font-semibold uppercase tracking-[0.12em] border ${
                    online && !offlineModeForced
                      ? 'bg-[#00f0ff]/10 border-[#00f0ff]/40 text-[#a5f3fc]'
                      : 'bg-amber-500/10 border-amber-400/40 text-amber-200'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full ${
                      online && !offlineModeForced ? 'bg-[#00f0ff]' : 'bg-amber-400'
                    }`}
                  />
                  {online && !offlineModeForced ? activeProviderLabel : 'LOCAL / DEMO MODE'}
                </span>

                <button
                  type="button"
                  data-testid="copy-result-btn"
                  disabled={!latestJarvisReply}
                  onClick={() => {
                    if (!latestJarvisReply) return;
                    const markCopied = () => {
                      setCopiedResult(true);
                      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
                      copiedTimerRef.current = window.setTimeout(() => setCopiedResult(false), 1800);
                    };
                    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                      void navigator.clipboard
                        .writeText(latestJarvisReply)
                        .then(markCopied)
                        .catch(() => showNotice('Clipboard unavailable. Select text to copy.'));
                    } else {
                      showNotice('Clipboard unavailable. Select text to copy.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#071630]/85 hover:bg-[#0b2349] border border-[#00f0ff]/35 text-[10px] font-mono font-semibold uppercase tracking-wider text-cyan-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  {copiedResult ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-300" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" aria-hidden="true" />
                      Copy Response
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            /* Default Idle / Active Arc Reactor Core + Breathing PCB Background */
            <div className="relative z-10 flex-1 min-h-0 w-full flex flex-col items-center justify-center gap-1.5 sm:gap-2">
              <JarvisNeuralCore
                coreState={effectiveCoreState}
                orbState={orbState}
                phaseLabel={feelPhase}
                isListening={isListening}
                isSpeaking={isTtsSpeaking}
                orbStyle={homeConfig.orbStyle}
                orbSize={homeConfig.orbSize}
                animationsEnabled={homeConfig.animationsEnabled && !docHidden}
                vfxPhase={vfxPhase}
                pendingTaskCount={pendingTaskCount}
                onTap={handleOrbTap}
                onDoubleTap={handleOrbDoubleTap}
                onLongPress={handleOrbLongPress}
              />

              {latestJarvisReply && vfxPhase === 'idle' && (
                <button
                  type="button"
                  data-testid="home-latest-reply"
                  onClick={() => setResultPanelOpen(true)}
                  className="w-full max-w-xl max-h-12 overflow-hidden px-3 py-1.5 rounded-xl bg-[#040a1a]/80 hover:bg-[#071630]/90 border border-[#00f0ff]/25 hover:border-[#00f0ff]/55 text-center text-[11px] sm:text-xs text-cyan-50/95 leading-snug cursor-pointer transition-colors"
                >
                  <p className="line-clamp-2">{latestJarvisReply}</p>
                </button>
              )}
            </div>
          )}

          {/* 3. Anchored Bottom Obsidian Microchip PCB Command Bar */}
          <div className="relative z-20 shrink-0 w-full pt-0.5">
            {/* Hands-free wake-word control pill */}
            <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
              <button
                type="button"
                role="switch"
                aria-checked={wakeLoop.enabled}
                data-testid="wake-word-toggle"
                onClick={() => {
                  const next = !wakeLoop.enabled;
                  wakeLoop.setEnabled(next);
                  showNotice(
                    next
                      ? 'Hands-free wake word armed. Say "Jarvis" then your command.'
                      : 'Hands-free wake word off. Tap the orb to speak.',
                  );
                }}
                className={`group flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-semibold tracking-wide transition-colors ${
                  wakeLoop.enabled
                    ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200'
                    : 'border-slate-700/70 bg-slate-900/55 text-slate-400 hover:text-slate-200'
                }`}
                title={
                  wakeLoop.supported
                    ? 'Say "Jarvis" to activate hands-free voice commands'
                    : 'Needs browser speech recognition or the Android APK mic'
                }
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    wakeLoop.enabled ? 'animate-pulse bg-cyan-300' : 'bg-slate-600'
                  }`}
                  aria-hidden="true"
                />
                <span>{wakeLoop.enabled ? 'WAKE ON' : 'WAKE OFF'}</span>
                {wakeLoop.enabled ? (
                  <span className="font-mono text-[10px] text-cyan-300/80">
                    {wakeLoop.statusLabel}
                  </span>
                ) : null}
              </button>
              {wakeLoop.notice ? (
                <span className="truncate text-[10px] text-amber-300/80">{wakeLoop.notice}</span>
              ) : null}
            </div>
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
              isListening={isListening || wakeLoop.enabled}
              onToggleMic={handleOrbTap}
              vfxPhase={vfxPhase}
              animationsEnabled={homeConfig.animationsEnabled && !docHidden}
              lang={recognitionLang}
              placeholder="Ask JARVIS..."
            />
          </div>
        </section>
      </div>
    </div>
  );
}
