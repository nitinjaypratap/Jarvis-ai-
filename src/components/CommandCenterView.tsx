import { useEffect, useRef, useState } from 'react';
import {
  Battery,
  Bluetooth,
  Brain,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  Flashlight,
  Layers,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Pause,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Play,
  Plus,
  Send,
  SlidersHorizontal,
  Trash2,
  Volume2,
  VolumeX,
  Wifi,
  Workflow,
  X,
} from 'lucide-react';
import { QUICK_COMMAND_EXAMPLES } from '../data/jarvisSeed';
import {
  isNativeAndroid,
  openExternalUrl,
  releaseScreenWakeLock,
  requestNativeScreenWake,
  requestNativeUnlock,
  requestScreenWakeLock,
  setNativeForegroundMicService,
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
  JarvisContact,
  JarvisFeelPhase,
  JarvisPreference,
  JarvisTask,
  OrbState,
  PendingConfirmation,
  WorkspaceTab,
} from '../types/jarvis';
import {
  loadHudLayoutPrefs,
  saveHudLayoutPrefs,
  type HudLayoutPrefs,
} from '../utils/hudPrefs';
import { toContactProfile } from '../utils/jarvisCommands';
import { loadOwnerAuthConfig } from '../utils/voicePersona';
import {
  computeRestartDelayMs,
  getWakeLoopStatusLabel,
  loadAlwaysWakeEnabled,
  loadQueuedVoiceCommands,
  nextWakeLoopState,
  saveAlwaysWakeEnabled,
  saveQueuedVoiceCommands,
  shouldPauseForEchoGuard,
  type QueuedVoiceCommand,
  type WakeWordLoopState,
} from '../utils/wakeWordEngine';
import { ContactProfileCard } from './ContactProfileCard';
import { VoiceDictationButton } from './VoiceDictationButton';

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
  onDismissLaunchAction?: () => void;
  onToggleVoiceOutput: () => void;
  onListeningChange?: (listening: boolean) => void;
  onNavigateTab?: (tab: WorkspaceTab) => void;
  onSendCommand: (command: string, options?: { fromVoice?: boolean }) => Promise<void>;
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

const REACTOR_PULSE_BARS = 14;

export function CommandCenterView({
  messages,
  tasks,
  alarms,
  preferences,
  contacts = [],
  hardware,
  activeCall,
  consoleEvents,
  inlineConfirmation,
  autoListenForConfirmation,
  isProcessing,
  voiceOutputEnabled,
  orbState,
  feelPhase,
  activeProviderLabel,
  agentTrace,
  launchAction,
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
  onAddPreference,
  onDeletePreference,
  onToggleFlashlight,
  onSetVolumePercent,
  onOpenDevicePanel,
  onCallControl,
}: CommandCenterViewProps) {
  const [input, setInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [wakeWordMode, setWakeWordMode] = useState(false);
  const [alwaysWake, setAlwaysWake] = useState<boolean>(() => loadAlwaysWakeEnabled());
  const [wakeLoopState, setWakeLoopState] = useState<WakeWordLoopState>('OFF');
  const [isTtsSpeaking, setIsTtsSpeaking] = useState(false);
  const [queuedCommands, setQueuedCommands] = useState<QueuedVoiceCommand[]>(() =>
    loadQueuedVoiceCommands(),
  );
  const [voiceLang, setVoiceLang] = useState<'en-IN' | 'hi-IN'>('en-IN');
  const [speechHint, setSpeechHint] = useState<string | null>(null);

  // HUD Layout Preferences & Customizer
  const [hudPrefs, setHudPrefs] = useState<HudLayoutPrefs>(() => loadHudLayoutPrefs());
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [consoleExpanded, setConsoleExpanded] = useState(false);
  const [showMemoryForm, setShowMemoryForm] = useState(false);
  const [prefKey, setPrefKey] = useState('');
  const [prefValue, setPrefValue] = useState('');
  const [ownerAuthEnabled, setOwnerAuthEnabled] = useState(() => loadOwnerAuthConfig().enabled);

  const commandInputRef = useRef<HTMLInputElement | null>(null);
  const prefKeyRef = useRef<HTMLInputElement | null>(null);
  const prefValRef = useRef<HTMLInputElement | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const lastRestartMsRef = useRef(0);
  const chatFeedRef = useRef<HTMLDivElement | null>(null);
  const wakeModeRef = useRef(wakeWordMode);
  wakeModeRef.current = wakeWordMode;
  const alwaysWakeRef = useRef(alwaysWake);
  alwaysWakeRef.current = alwaysWake;
  const wakeLoopStateRef = useRef<WakeWordLoopState>(wakeLoopState);
  wakeLoopStateRef.current = wakeLoopState;
  const isTtsSpeakingRef = useRef(isTtsSpeaking);
  isTtsSpeakingRef.current = isTtsSpeaking;
  const queuedCommandsRef = useRef(queuedCommands);
  queuedCommandsRef.current = queuedCommands;
  const onSendCommandRef = useRef(onSendCommand);
  onSendCommandRef.current = onSendCommand;
  const onListeningChangeRef = useRef(onListeningChange);
  onListeningChangeRef.current = onListeningChange;
  const prevListeningRef = useRef(isListening);

  const nativeAndroid = isNativeAndroid();
  const webSpeechSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  const speechSupported = nativeAndroid || webSpeechSupported;

  const clearRestartTimer = () => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  };

  useEffect(() => {
    saveHudLayoutPrefs(hudPrefs);
  }, [hudPrefs]);

  useEffect(() => {
    const syncAuth = () => setOwnerAuthEnabled(loadOwnerAuthConfig().enabled);
    window.addEventListener('focus', syncAuth);
    window.addEventListener('storage', syncAuth);
    return () => {
      window.removeEventListener('focus', syncAuth);
      window.removeEventListener('storage', syncAuth);
    };
  }, []);

  useEffect(() => {
    saveAlwaysWakeEnabled(alwaysWake);
    setNativeForegroundMicService(alwaysWake);
  }, [alwaysWake]);

  useEffect(() => {
    saveQueuedVoiceCommands(queuedCommands);
  }, [queuedCommands]);

  useEffect(() => {
    if (prevListeningRef.current === isListening) return;
    prevListeningRef.current = isListening;
    onListeningChangeRef.current?.(isListening);
  }, [isListening]);

  useEffect(() => {
    if (chatFeedRef.current && messages.length > 1) {
      chatFeedRef.current.scrollTop = chatFeedRef.current.scrollHeight;
    }
  }, [messages.length, inlineConfirmation?.id, consoleExpanded]);

  useEffect(() => {
    return () => {
      clearRestartTimer();
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors
      }
      void releaseScreenWakeLock();
    };
  }, []);

  useEffect(() => {
    const handleNativeSpeech = (event: Event) => {
      const detail = (event as CustomEvent<{ text?: string | null; error?: string | null }>).detail;
      setIsListening(false);
      setWakeWordMode(false);
      setWakeLoopState('OFF');
      if (detail?.text) {
        setSpeechHint(null);
        void onSendCommand(detail.text, { fromVoice: true });
      } else if (detail?.error && detail.error !== 'aborted') {
        setSpeechHint(
          detail.error === 'not-available'
            ? 'Android Speech Recognizer unavailable. Type your command below.'
            : 'No speech detected. Try again.',
        );
      }
    };
    window.addEventListener('jarvis-native-speech', handleNativeSpeech);
    return () => window.removeEventListener('jarvis-native-speech', handleNativeSpeech);
  }, [onSendCommand]);

  const scheduleSafeRestart = (delayOverride?: number) => {
    clearRestartTimer();
    if (!wakeModeRef.current || shouldPauseForEchoGuard(isTtsSpeakingRef.current)) return;
    const nowMs = Date.now();
    const { delayMs } = computeRestartDelayMs(
      lastRestartMsRef.current,
      nowMs,
      alwaysWakeRef.current,
    );
    const waitMs = Math.max(delayOverride ?? 0, delayMs);
    restartTimerRef.current = window.setTimeout(() => {
      if (!wakeModeRef.current || shouldPauseForEchoGuard(isTtsSpeakingRef.current)) return;
      const rec = recognitionRef.current;
      if (!rec) {
        startListening(true);
        return;
      }
      lastRestartMsRef.current = Date.now();
      try {
        rec.start();
        setIsListening(true);
      } catch {
        scheduleSafeRestart(alwaysWakeRef.current ? 2000 : 1000);
      }
    }, waitMs);
  };

  useEffect(() => {
    const handleTtsState = (event: Event) => {
      const speaking = Boolean((event as CustomEvent<{ speaking?: boolean }>).detail?.speaking);
      setIsTtsSpeaking(speaking);
      if (speaking) {
        clearRestartTimer();
        try {
          recognitionRef.current?.stop();
        } catch {
          // Ignore stop errors
        }
      } else if (wakeModeRef.current) {
        scheduleSafeRestart(600);
      }
    };
    window.addEventListener('jarvis-tts-state', handleTtsState);
    return () => window.removeEventListener('jarvis-tts-state', handleTtsState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const flushQueue = async () => {
      if (document.hidden) return;
      const pending = queuedCommandsRef.current;
      if (pending.length === 0) return;
      setQueuedCommands([]);
      setWakeLoopState('EXECUTING');
      for (const item of pending) {
        try {
          await onSendCommandRef.current(item.text, { fromVoice: true });
        } catch {
          // Continue flushing remaining queued items
        }
      }
      setWakeLoopState(wakeModeRef.current ? 'IDLE_LISTENING' : 'OFF');
    };
    const onVisibility = () => {
      if (!document.hidden) void flushQueue();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    if (alwaysWake && webSpeechSupported && !wakeWordMode) {
      startListening(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopListening = () => {
    clearRestartTimer();
    setWakeWordMode(false);
    setIsListening(false);
    setWakeLoopState((prev) => nextWakeLoopState(prev, 'STOP'));
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop errors
    }
    recognitionRef.current = null;
    void releaseScreenWakeLock();
  };

  const handleToggleAlwaysWake = () => {
    const next = !alwaysWake;
    setAlwaysWake(next);
    if (next) {
      if (webSpeechSupported) {
        startListening(true);
      } else {
        setSpeechHint('Always Wake saved. Browser continuous mic needs Web Speech or native APK.');
      }
    } else if (wakeWordMode) {
      stopListening();
    }
  };

  const startListening = (continuousWakeMode: boolean) => {
    if (!webSpeechSupported && nativeAndroid) {
      setSpeechHint(null);
      setWakeWordMode(false);
      setWakeLoopState('COMMAND_LISTENING');
      setIsListening(true);
      const started = startNativeVoiceInput();
      if (!started) {
        setIsListening(false);
        setWakeLoopState('OFF');
        setSpeechHint('Could not start Android voice input.');
      }
      return;
    }

    if (!speechSupported) {
      setSpeechHint('Voice input unsupported in this browser.');
      return;
    }

    const SpeechCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechCtor) return;

    clearRestartTimer();
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore prior stop errors
    }

    const recognition = new SpeechCtor();
    recognition.continuous = continuousWakeMode;
    recognition.interimResults = false;
    recognition.lang = voiceLang;

    recognition.onresult = (event) => {
      const lastIndex = event.results.length - 1;
      const transcript = event.results[lastIndex]?.[0]?.transcript?.trim() ?? '';
      if (!transcript) return;
      if (shouldPauseForEchoGuard(isTtsSpeakingRef.current)) return;

      if (continuousWakeMode) {
        const lower = transcript.toLowerCase();
        const wakeIdx = lower.indexOf('jarvis');
        const waitingForCommand = wakeLoopStateRef.current === 'COMMAND_LISTENING';

        if (wakeIdx === -1 && !waitingForCommand) return;

        const commandPart =
          wakeIdx !== -1
            ? transcript
                .slice(wakeIdx + 'jarvis'.length)
                .replace(/^[\s,.:;!?-]+/, '')
                .trim()
            : transcript;

        if (!commandPart) {
          setWakeLoopState((prev) => nextWakeLoopState(prev, 'WAKE_DETECTED'));
          setSpeechHint('Listening for your command…');
          window.setTimeout(() => {
            if (wakeLoopStateRef.current === 'WAKE_WORD_DETECTED') {
              setWakeLoopState((prev) => nextWakeLoopState(prev, 'PROMPT_READY'));
            }
          }, 120);
          return;
        }

        if (document.hidden) {
          void requestScreenWakeLock();
          requestNativeScreenWake();
          requestNativeUnlock();
          const queued: QueuedVoiceCommand = {
            id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            text: commandPart,
            capturedAtIso: new Date().toISOString(),
          };
          setQueuedCommands((prev) => [...prev, queued]);
          setSpeechHint(`Queued: ${commandPart}`);
          setWakeLoopState('IDLE_LISTENING');
          return;
        }

        setWakeLoopState('EXECUTING');
        setSpeechHint(null);
        void onSendCommandRef.current(`Jarvis ${commandPart}`, { fromVoice: true }).finally(() => {
          setWakeLoopState(wakeModeRef.current ? 'IDLE_LISTENING' : 'OFF');
        });
      } else {
        setIsListening(false);
        setWakeLoopState('OFF');
        void onSendCommandRef.current(transcript, { fromVoice: true });
      }
    };

    recognition.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') {
        if (continuousWakeMode && wakeModeRef.current && !isTtsSpeakingRef.current) {
          scheduleSafeRestart(500);
        }
        return;
      }
      setSpeechHint(`Mic notice: ${event.error}`);
      if (!continuousWakeMode) {
        setIsListening(false);
        setWakeLoopState('OFF');
      } else if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setWakeWordMode(false);
        setIsListening(false);
        setWakeLoopState('OFF');
      } else if (wakeModeRef.current) {
        scheduleSafeRestart(1200);
      }
    };

    recognition.onend = () => {
      if (wakeModeRef.current) {
        if (!shouldPauseForEchoGuard(isTtsSpeakingRef.current)) {
          scheduleSafeRestart(500);
        }
      } else {
        setIsListening(false);
        setWakeLoopState('OFF');
      }
    };

    recognitionRef.current = recognition;
    setSpeechHint(null);
    setWakeWordMode(continuousWakeMode);
    setWakeLoopState(continuousWakeMode ? 'IDLE_LISTENING' : 'COMMAND_LISTENING');
    setIsListening(true);
    lastRestartMsRef.current = Date.now();
    try {
      recognition.start();
    } catch {
      if (continuousWakeMode) {
        scheduleSafeRestart(alwaysWakeRef.current ? 2000 : 1000);
      } else {
        setIsListening(false);
        setWakeWordMode(false);
        setWakeLoopState('OFF');
        setSpeechHint('Could not access microphone.');
      }
    }
  };

  useEffect(() => {
    if (!inlineConfirmation || !autoListenForConfirmation || wakeWordMode || isListening) return;
    const timer = setTimeout(() => {
      startListening(false);
    }, 1800);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inlineConfirmation?.id, autoListenForConfirmation]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isProcessing) return;
    setInput('');
    await onSendCommand(trimmed, { fromVoice: false });
  };

  const handleAddPref = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prefKey.trim() || !prefValue.trim()) return;
    onAddPreference(prefKey.trim(), prefValue.trim());
    setPrefKey('');
    setPrefValue('');
    setShowMemoryForm(false);
  };

  const pendingTasksCount = tasks.filter((t) => !t.completed).length;
  const activeAlarmsCount = alarms.filter((a) => a.enabled).length;
  const displayedMessages = consoleExpanded ? messages : messages.slice(-4);
  const quickContacts = contacts.slice(0, 6);

  const reactorActive = isListening || isTtsSpeaking || isProcessing || orbState !== 'idle';
  const reactorLabel = isListening
    ? 'Listening'
    : isTtsSpeaking
      ? 'Speaking'
      : isProcessing
        ? 'Thinking'
        : feelPhase;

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
              ? [
                  {
                    number: inlineConfirmation.metadata.phoneNumber,
                    label: inlineConfirmation.metadata.contactLabel,
                  },
                ]
              : [],
            email: inlineConfirmation.metadata.email,
            photoUri: inlineConfirmation.metadata.photoUri,
            whatsappAvailable: inlineConfirmation.metadata.whatsappAvailable ?? true,
          }
        : null
    : null;

  return (
    <div className="space-y-5">
      {/* Top HUD Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span className="font-mono tracking-widest uppercase text-sky-300 font-semibold">
            JARVIS HUD
          </span>
          <span className="text-slate-600">·</span>
          <span className="font-mono tabular-nums">
            {pendingTasksCount} tasks · {activeAlarmsCount} alarms
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setHudPrefs((prev) => ({ ...prev, stealthMode: !prev.stealthMode }))}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors ${
              hudPrefs.stealthMode
                ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50'
                : 'bg-slate-900/90 text-slate-300 border-slate-700 hover:border-slate-500'
            }`}
          >
            {hudPrefs.stealthMode ? (
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {hudPrefs.stealthMode ? 'Stealth ON' : 'Stealth HUD'}
          </button>

          <button
            type="button"
            onClick={() => setCustomizerOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-900/90 hover:border-slate-500 border border-slate-700 rounded-lg cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
            Customize
          </button>
        </div>
      </div>

      {/* HUD Customizer Panel */}
      {customizerOpen && (
        <div className="glass-panel rounded-xl p-4 flex flex-wrap items-center gap-4 text-xs">
          {[
            { key: 'showTelemetryPills' as const, label: 'Telemetry Pills' },
            { key: 'showQuickActions' as const, label: 'Quick Action Ring' },
            { key: 'showCompactConsole' as const, label: 'Compact Console' },
            { key: 'showQuickCommander' as const, label: 'Quick Commander Dial' },
          ].map((item) => (
            <label key={item.key} className="inline-flex items-center gap-2 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={hudPrefs[item.key]}
                onChange={() =>
                  setHudPrefs((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                }
                className="accent-sky-400"
              />
              {item.label}
            </label>
          ))}
        </div>
      )}

      {/* HERO: Cybernetic Arc Reactor Orb */}
      <section className="glass-panel rounded-2xl p-6 sm:p-8 flex flex-col items-center justify-center gap-6 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(56,189,248,0.14),transparent_62%)]"
        />

        {/* Animated Concentric Arc Reactor */}
        <div className="relative flex flex-col items-center gap-3 z-10">
          <div className="relative w-44 h-44 sm:w-52 sm:h-52 flex items-center justify-center">
            {/* Outer segmented ring */}
            <div
              className={`absolute inset-0 rounded-full border-2 border-dashed ${
                isListening
                  ? 'border-rose-400/60'
                  : isTtsSpeaking
                    ? 'border-cyan-300/70'
                    : 'border-sky-400/40'
              } animate-spin`}
              style={{ animationDuration: reactorActive ? '8s' : '22s' }}
            />
            {/* Mid counter-rotating ring */}
            <div
              className={`absolute inset-4 rounded-full border ${
                isListening
                  ? 'border-rose-300/50'
                  : 'border-cyan-400/45'
              } animate-spin`}
              style={{
                animationDuration: reactorActive ? '5s' : '14s',
                animationDirection: 'reverse',
              }}
            />
            {/* Inner glow pulse */}
            <div
              className={`absolute inset-8 rounded-full transition-all duration-300 ${
                isListening
                  ? 'bg-rose-500/20 shadow-[0_0_50px_rgba(244,63,94,0.45)] animate-pulse'
                  : isTtsSpeaking
                    ? 'bg-cyan-400/25 shadow-[0_0_55px_rgba(34,211,238,0.5)] animate-pulse'
                    : isProcessing
                      ? 'bg-violet-500/25 shadow-[0_0_50px_rgba(167,139,250,0.45)] animate-pulse'
                      : 'bg-sky-500/15 shadow-[0_0_40px_rgba(56,189,248,0.35)]'
              }`}
            />
            {/* Reactor Core Button */}
            <button
              type="button"
              onClick={() => (isListening ? stopListening() : startListening(false))}
              aria-label={isListening ? 'Stop voice listening' : 'Activate JARVIS Arc Reactor voice'}
              className={`relative w-24 h-24 sm:w-28 sm:h-28 rounded-full border-2 flex flex-col items-center justify-center gap-1 transition-transform cursor-pointer ${
                isListening
                  ? 'bg-slate-950/90 border-rose-400 text-rose-200 scale-105'
                  : isTtsSpeaking
                    ? 'bg-slate-950/90 border-cyan-300 text-cyan-100 scale-105'
                    : 'bg-slate-950/90 border-sky-400 text-sky-200 hover:scale-105'
              }`}
            >
              {isListening ? (
                <MicOff className="w-7 h-7" aria-hidden="true" />
              ) : (
                <Mic className="w-7 h-7" aria-hidden="true" />
              )}
              <span className="text-[10px] font-mono tracking-widest uppercase">
                {reactorLabel}
              </span>
            </button>
          </div>

          {/* Audio-Reactive Pulse Bar Strip */}
          <div className="flex items-center gap-1 h-5" aria-hidden="true">
            {Array.from({ length: REACTOR_PULSE_BARS }, (_, i) => {
              const centerDist = Math.abs(i - (REACTOR_PULSE_BARS - 1) / 2);
              const baseHeight = Math.max(4, 18 - centerDist * 2.2);
              return (
                <span
                  key={i}
                  className={`w-1 rounded-full transition-all duration-200 ${
                    isListening
                      ? 'bg-rose-400 animate-pulse'
                      : isTtsSpeaking
                        ? 'bg-cyan-300 animate-pulse'
                        : isProcessing
                          ? 'bg-violet-400 animate-pulse'
                          : 'bg-sky-400/40'
                  }`}
                  style={{
                    height: `${reactorActive ? baseHeight : Math.max(4, baseHeight * 0.4)}px`,
                    animationDelay: `${i * 60}ms`,
                  }}
                />
              );
            })}
          </div>
        </div>

        {/* Compact Telemetry Pills */}
        {!hudPrefs.stealthMode && hudPrefs.showTelemetryPills && (
          <div className="relative z-10 flex flex-wrap items-center justify-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-950/80 border border-slate-700/90 text-slate-200">
              <Brain className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              {activeProviderLabel}
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-950/80 border border-slate-700/90 text-slate-200 font-mono tabular-nums">
              <Battery className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              {hardware.batteryLevel !== null
                ? `${hardware.batteryLevel}%${hardware.batteryCharging ? '⚡' : ''}`
                : 'AC'}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border ${
                ownerAuthEnabled
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : 'bg-slate-950/80 border-slate-700/90 text-slate-400'
              }`}
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              {ownerAuthEnabled ? 'Voice Auth ON' : 'Voice Auth Off'}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={alwaysWake}
              onClick={handleToggleAlwaysWake}
              data-testid="always-wake-toggle"
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border font-medium cursor-pointer transition-colors ${
                alwaysWake
                  ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                  : 'bg-slate-950/80 border-slate-700/90 text-slate-400 hover:text-slate-200'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${alwaysWake ? 'bg-sky-300' : 'bg-slate-500'}`}
                aria-hidden="true"
              />
              Always Wake: {alwaysWake ? 'ON' : 'OFF'}
            </button>
          </div>
        )}

        {/* Primary Voice & Mode Controls */}
        <div className="relative z-10 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => (isListening ? stopListening() : startListening(false))}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
              isListening && !wakeWordMode
                ? 'bg-rose-500 text-white hover:bg-rose-400'
                : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
            }`}
          >
            {isListening && !wakeWordMode ? (
              <>
                <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                Stop
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                Listen Once
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => (wakeWordMode ? stopListening() : startListening(true))}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
              wakeWordMode
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                : 'bg-slate-900/90 text-slate-200 border-slate-700 hover:border-slate-500'
            }`}
          >
            {wakeWordMode ? 'Wake Word Active' : 'Enable Wake Word'}
          </button>

          <select
            aria-label="Voice recognition language"
            value={voiceLang}
            onChange={(e) => setVoiceLang(e.target.value as 'en-IN' | 'hi-IN')}
            className="px-2.5 py-2 text-xs font-medium text-slate-200 bg-slate-900/90 border border-slate-700 rounded-lg cursor-pointer"
          >
            <option value="en-IN">EN / Hinglish</option>
            <option value="hi-IN">Hindi</option>
          </select>

          <button
            type="button"
            onClick={onToggleVoiceOutput}
            aria-pressed={voiceOutputEnabled}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900/90 border border-slate-700 hover:border-slate-500 rounded-lg cursor-pointer"
          >
            {voiceOutputEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            )}
            {voiceOutputEnabled ? 'Voice On' : 'Muted'}
          </button>
        </div>

        {(wakeWordMode || queuedCommands.length > 0 || isTtsSpeaking || speechHint) && (
          <div className="relative z-10 flex flex-wrap items-center justify-center gap-2 text-xs">
            {(wakeWordMode || queuedCommands.length > 0) && (
              <span
                data-testid="wake-loop-status-pill"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
                {getWakeLoopStatusLabel(wakeLoopState, queuedCommands[0]?.text ?? null)}
              </span>
            )}
            {isTtsSpeaking && <span className="text-slate-400">Echo guard active</span>}
            {speechHint && <span className="text-amber-300">{speechHint}</span>}
          </div>
        )}

        {/* Always-accessible Command Input with VoiceDictationButton */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="relative z-10 w-full max-w-2xl flex items-center gap-2"
        >
          <label htmlFor="jarvis-command-input" className="sr-only">
            Enter a command for JARVIS
          </label>
          <input
            ref={commandInputRef}
            id="jarvis-command-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Command JARVIS…"
            className="flex-1 min-w-0 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-950/90 border border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-400"
          />
          <VoiceDictationButton
            value={input}
            onChangeValue={setInput}
            inputRef={commandInputRef}
            lang={voiceLang}
            label="Dictate command"
          />
          <button
            type="submit"
            disabled={isProcessing || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-800 disabled:text-slate-500 rounded-xl cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </section>

      {/* Inline Voice Confirmation Contact Profile Card */}
      {inlineConfirmation && (
        <section
          data-testid="console-inline-confirmation"
          className="glass-panel rounded-xl p-5 border border-sky-400/40 bg-sky-500/10 space-y-3"
        >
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

      {/* Launch Action Banner */}
      {launchAction && (
        <div className="px-4 py-2.5 rounded-xl border border-sky-400/30 bg-sky-500/10 flex items-center justify-between gap-3">
          <span className="text-xs text-slate-200 truncate">{launchAction.label}</span>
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
                className="p-1 text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Active Call Bar */}
      {activeCall && (
        <section
          aria-label="Live Call Controls"
          data-testid="console-live-status"
          className="glass-panel rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {activeCall.status === 'incoming' ? (
              <PhoneIncoming className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            ) : (
              <Phone className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-100 truncate">{activeCall.contactName}</p>
              <p className="text-xs font-mono text-slate-400 truncate">{activeCall.phoneNumber}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {activeCall.status === 'incoming' && (
              <button
                type="button"
                onClick={() => onCallControl('answer')}
                className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 rounded-lg cursor-pointer"
              >
                Answer
              </button>
            )}
            <button
              type="button"
              onClick={() => onCallControl(activeCall.muted ? 'unmute' : 'mute')}
              className="px-3 py-1.5 text-xs text-slate-200 bg-slate-900 border border-slate-700 rounded-lg cursor-pointer"
            >
              {activeCall.muted ? 'Unmute' : 'Mute'}
            </button>
            <button
              type="button"
              onClick={() => onCallControl(activeCall.onHold ? 'resume' : 'hold')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs text-slate-200 bg-slate-900 border border-slate-700 rounded-lg cursor-pointer"
            >
              {activeCall.onHold ? <Play className="w-3 h-3" aria-hidden="true" /> : <Pause className="w-3 h-3" aria-hidden="true" />}
              {activeCall.onHold ? 'Resume' : 'Hold'}
            </button>
            <button
              type="button"
              onClick={() => onCallControl(activeCall.speakerOn ? 'speaker_off' : 'speaker_on')}
              className="px-3 py-1.5 text-xs text-slate-200 bg-slate-900 border border-slate-700 rounded-lg cursor-pointer"
            >
              {activeCall.speakerOn ? 'Speaker On' : 'Speaker Off'}
            </button>
            <button
              type="button"
              onClick={() => onCallControl('end')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-lg cursor-pointer"
            >
              <PhoneOff className="w-3 h-3" aria-hidden="true" />
              End
            </button>
          </div>
        </section>
      )}

      {/* Multi-Agent Trace (only when active) */}
      {!hudPrefs.stealthMode && agentTrace.length > 0 && (
        <section
          aria-label="Multi-Agent Trace"
          data-testid="agent-collaboration-trace"
          className="glass-panel-muted rounded-xl p-4 space-y-2"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <Layers className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            Pipeline Trace
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
            {agentTrace.map((step) => (
              <div key={step.id} className="p-2.5 rounded-lg bg-slate-950/75 border border-slate-800 text-xs">
                <p className="font-semibold text-sky-300">{step.agentLabel}</p>
                <p className="text-slate-300 line-clamp-2 mt-0.5">{step.summary}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* MODULAR WIDGET DOCK (Hidden in Stealth HUD mode) */}
      {!hudPrefs.stealthMode && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Quick Action Ring */}
          {hudPrefs.showQuickActions && (
            <section className="lg:col-span-5 glass-panel rounded-xl p-5 space-y-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Quick Action Ring
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onToggleFlashlight(!hardware.flashlightOn)}
                  className={`flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium rounded-xl border cursor-pointer ${
                    hardware.flashlightOn
                      ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                      : 'bg-slate-950/70 text-slate-200 border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <Flashlight className="w-3.5 h-3.5" aria-hidden="true" />
                  Torch {hardware.flashlightOn ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenDevicePanel('wifi')}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium rounded-xl border bg-slate-950/70 text-slate-200 border-slate-800 hover:border-slate-600 cursor-pointer"
                >
                  <Wifi className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                  Wi-Fi
                </button>
                <button
                  type="button"
                  onClick={() => onOpenDevicePanel('bluetooth')}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium rounded-xl border bg-slate-950/70 text-slate-200 border-slate-800 hover:border-slate-600 cursor-pointer"
                >
                  <Bluetooth className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                  Bluetooth
                </button>
                <button
                  type="button"
                  onClick={() => onSetVolumePercent(hardware.volumePercent > 0 ? 0 : 70)}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium rounded-xl border bg-slate-950/70 text-slate-200 border-slate-800 hover:border-slate-600 cursor-pointer"
                >
                  {hardware.volumePercent > 0 ? (
                    <Volume2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                  )}
                  {hardware.volumePercent > 0 ? 'Mute' : 'Unmute'}
                </button>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <label htmlFor="hud-vol-slider">Volume</label>
                  <span className="font-mono text-slate-200 tabular-nums">{hardware.volumePercent}%</span>
                </div>
                <input
                  id="hud-vol-slider"
                  type="range"
                  min={0}
                  max={100}
                  value={hardware.volumePercent}
                  onChange={(e) => onSetVolumePercent(Number.parseInt(e.target.value, 10))}
                  className="w-full accent-sky-400 cursor-pointer"
                />
              </div>

              {onNavigateTab && (
                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => onNavigateTab('whatsapp')}
                    className="px-2.5 py-1.5 text-[11px] font-medium text-sky-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
                  >
                    App Centre
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('automation')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-cyan-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
                  >
                    <Workflow className="w-3 h-3" aria-hidden="true" />
                    Automation v2
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('voice')}
                    className="px-2.5 py-1.5 text-[11px] font-medium text-emerald-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
                  >
                    Voice Studio
                  </button>
                </div>
              )}

              {/* Compact Quick Memory Toggle */}
              <div className="pt-2 border-t border-slate-800/80 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">Memory ({preferences.length})</span>
                  <button
                    type="button"
                    onClick={() => setShowMemoryForm((v) => !v)}
                    className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    Add
                  </button>
                </div>
                {showMemoryForm && (
                  <form onSubmit={handleAddPref} className="space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <input
                        ref={prefKeyRef}
                        type="text"
                        value={prefKey}
                        onChange={(e) => setPrefKey(e.target.value)}
                        placeholder="Key"
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                      />
                      <VoiceDictationButton
                        value={prefKey}
                        onChangeValue={setPrefKey}
                        inputRef={prefKeyRef}
                        size="xs"
                        label="Dictate memory key"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        ref={prefValRef}
                        type="text"
                        value={prefValue}
                        onChange={(e) => setPrefValue(e.target.value)}
                        placeholder="Value"
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                      />
                      <VoiceDictationButton
                        value={prefValue}
                        onChangeValue={setPrefValue}
                        inputRef={prefValRef}
                        size="xs"
                        label="Dictate memory value"
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full py-1.5 text-xs font-semibold bg-sky-400 text-slate-950 rounded-lg cursor-pointer"
                    >
                      Save Memory
                    </button>
                  </form>
                )}
                {preferences.slice(0, 2).map((pref) => (
                  <div key={pref.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-300 truncate">
                      <strong className="text-slate-100">{pref.key}:</strong> {pref.value}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeletePreference(pref.id)}
                      aria-label={`Remove ${pref.key}`}
                      className="text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Compact Console (last 4 messages by default) */}
          {hudPrefs.showCompactConsole && (
            <section
              aria-label="JARVIS Compact Console"
              className={`${
                hudPrefs.showQuickActions ? 'lg:col-span-7' : 'lg:col-span-12'
              } glass-panel rounded-xl flex flex-col`}
            >
              <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between gap-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Compact Console
                </h2>
                {messages.length > 4 && (
                  <button
                    type="button"
                    onClick={() => setConsoleExpanded((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs text-sky-300 hover:text-sky-200 cursor-pointer"
                  >
                    {consoleExpanded ? (
                      <>
                        Show Last 4 <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                      </>
                    ) : (
                      <>
                        All ({messages.length}) <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      </>
                    )}
                  </button>
                )}
              </div>

              <div
                ref={chatFeedRef}
                data-testid="conversation-feed"
                className="p-4 space-y-3 max-h-[300px] overflow-y-auto"
              >
                {displayedMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col gap-0.5 ${
                      msg.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <span className="text-[10px] text-slate-500">
                      {msg.role === 'user' ? 'You' : 'JARVIS'} · {msg.timestamp}
                    </span>
                    <div
                      className={`max-w-[88%] rounded-xl px-3.5 py-2 text-xs sm:text-sm leading-relaxed whitespace-pre-line ${
                        msg.role === 'user'
                          ? 'bg-sky-400 text-slate-950 font-medium'
                          : 'bg-slate-950/75 border border-slate-800 text-slate-100'
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                ))}
              </div>

              <div className="px-4 py-2.5 border-t border-slate-800/80 flex flex-wrap gap-1.5 bg-slate-950/40">
                {QUICK_COMMAND_EXAMPLES.slice(0, 4).map((cmd) => (
                  <button
                    key={cmd}
                    type="button"
                    disabled={isProcessing}
                    onClick={() => void onSendCommand(cmd, { fromVoice: false })}
                    className="px-2.5 py-1 text-[11px] font-medium text-slate-300 bg-slate-900 border border-slate-700 hover:border-sky-400/50 hover:text-sky-300 rounded-md cursor-pointer"
                  >
                    {cmd}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Quick Commander Dial */}
          {hudPrefs.showQuickCommander && (
            <section className="lg:col-span-12 glass-panel rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Quick Commander Dial
                </h2>
                {onNavigateTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('contacts')}
                    className="text-xs text-sky-300 hover:text-sky-200 cursor-pointer"
                  >
                    All Contacts
                  </button>
                )}
              </div>
              {quickContacts.length === 0 ? (
                <p className="text-xs text-slate-400">Add contacts to enable quick dial.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {quickContacts.map((c) => {
                    const profile = toContactProfile({
                      name: c.name,
                      label: c.label,
                      phone: c.phone,
                      phones: [{ number: c.phone, label: c.label || 'Mobile' }],
                      email: c.email,
                      photoUri: c.photoUri,
                      telegramHandle: c.telegramHandle,
                      whatsappAvailable: c.whatsappAvailable,
                    });
                    return (
                      <div
                        key={c.id}
                        className="p-3 rounded-xl bg-slate-950/75 border border-slate-800 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-100 truncate">{c.name}</p>
                          <p className="text-[11px] font-mono text-slate-400 truncate">{c.phone}</p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => onDirectCallFromCard(c.phone, profile)}
                            aria-label={`Call ${c.name}`}
                            className="p-2 text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 rounded-lg cursor-pointer"
                          >
                            <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDirectMessageFromCard(c.phone, profile)}
                            aria-label={`WhatsApp ${c.name}`}
                            className="p-2 text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25 rounded-lg cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Compact Recent Event Footer */}
      {!hudPrefs.stealthMode && consoleEvents.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 px-1">
          <span className="font-semibold text-slate-300">Latest:</span>
          <span>
            {consoleEvents[0].title} — {consoleEvents[0].detail} ({consoleEvents[0].timestamp})
          </span>
        </div>
      )}
    </div>
  );
}
