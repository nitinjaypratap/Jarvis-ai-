import { useEffect, useRef, useState } from 'react';
import {
  Battery,
  Bluetooth,
  Clock,
  Cpu,
  ExternalLink,
  Flashlight,
  HardDrive,
  Layers,
  MessageSquare,
  Mic,
  MicOff,
  Pause,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Play,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  Wifi,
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
  JarvisFeelPhase,
  JarvisPreference,
  JarvisTask,
  OrbState,
  PendingConfirmation,
  WorkspaceTab,
} from '../types/jarvis';
import { toContactProfile } from '../utils/jarvisCommands';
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
import { JarvisOrb } from './JarvisOrb';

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

export function CommandCenterView({
  messages,
  tasks,
  alarms,
  preferences,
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
  onRefreshHardware,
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
  const [now, setNow] = useState(() => new Date());

  const [prefKey, setPrefKey] = useState('');
  const [prefValue, setPrefValue] = useState('');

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
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (chatFeedRef.current && messages.length > 1) {
      chatFeedRef.current.scrollTop = chatFeedRef.current.scrollHeight;
    }
  }, [messages.length, inlineConfirmation?.id]);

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
            ? 'Android Speech Recognizer is not installed on this device. Type your command below.'
            : 'No speech detected. Tap the microphone and try again.',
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
    const { allowed, delayMs } = computeRestartDelayMs(
      lastRestartMsRef.current,
      nowMs,
      alwaysWakeRef.current,
    );
    const waitMs = Math.max(delayOverride ?? 0, allowed ? delayMs : delayMs);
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
        // Already running or temporarily blocked — retry once after min throttle
        scheduleSafeRestart(alwaysWakeRef.current ? 2000 : 1000);
      }
    }, waitMs);
  };

  // Echo guard: pause SpeechRecognition while JARVIS TTS speaks, resume safely afterward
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

  // Auto-execute queued voice commands when page becomes visible / unlocked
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
      if (!document.hidden) {
        void flushQueue();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Auto-start wake-word loop when Always Wake is enabled on mount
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
        setSpeechHint('Always Wake preference saved. Continuous browser mic requires Web Speech support or native APK.');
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
        setSpeechHint('Could not start Android voice input. Type your command below.');
      }
      return;
    }

    if (!speechSupported) {
      setSpeechHint(
        'Voice input is not supported in this browser. Type your command below instead.',
      );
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

        if (wakeIdx === -1 && !waitingForCommand) {
          return;
        }

        const commandPart =
          wakeIdx !== -1
            ? transcript
                .slice(wakeIdx + 'jarvis'.length)
                .replace(/^[\s,.:;!?-]+/, '')
                .trim()
            : transcript;

        if (!commandPart) {
          setWakeLoopState((prev) => nextWakeLoopState(prev, 'WAKE_DETECTED'));
          setSpeechHint('Yes, Commander? Say your command now.');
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
          setSpeechHint(`Queued: ${commandPart} (will execute when unlocked/visible)`);
          setWakeLoopState('IDLE_LISTENING');
          return;
        }

        setWakeLoopState('EXECUTING');
        setSpeechHint(null);
        void onSendCommandRef.current(`Jarvis ${commandPart}`, { fromVoice: true }).finally(() => {
          if (wakeModeRef.current) {
            setWakeLoopState('IDLE_LISTENING');
          } else {
            setWakeLoopState('OFF');
          }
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
      setSpeechHint(`Microphone notice: ${event.error}`);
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
        setSpeechHint('Could not access microphone. Check browser permissions.');
      }
    }
  };

  useEffect(() => {
    if (!inlineConfirmation || !autoListenForConfirmation || wakeWordMode || isListening) {
      return;
    }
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
  };

  const pendingTasksCount = tasks.filter((t) => !t.completed).length;
  const activeAlarmsCount = alarms.filter((a) => a.enabled).length;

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
    <div className="space-y-6">
      {/* JARVIS OS v2 Core Orb & Voice Executive Header */}
      <section className="glass-panel rounded-xl p-6 space-y-5">
        <div className="flex flex-col 2xl:flex-row 2xl:items-center 2xl:justify-between gap-5">
          <div className="flex flex-col md:flex-row md:items-center gap-5 min-w-0">
            <JarvisOrb
              orbState={isListening ? 'listening' : orbState}
              phaseLabel={isListening ? 'Listening' : feelPhase}
              activeProviderLabel={activeProviderLabel}
              onActivateVoice={() => (isListening ? stopListening() : startListening(false))}
            />
            <div className="space-y-1.5 min-w-0">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-100 [text-wrap:balance]">
                JARVIS OS v2
              </h1>
              <p className="text-sm text-slate-400 leading-relaxed max-w-xl">
                Multi-brain reasoning, offline voice pipeline, 3-layer memory, confirmed calling, WhatsApp center, and 7-agent automation.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => (isListening ? stopListening() : startListening(false))}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isListening && !wakeWordMode
                  ? 'bg-rose-500 text-white hover:bg-rose-400'
                  : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
              }`}
            >
              {isListening && !wakeWordMode ? (
                <>
                  <MicOff className="w-4 h-4" aria-hidden="true" />
                  Stop Listening
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4" aria-hidden="true" />
                  Listen Once
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => (wakeWordMode ? stopListening() : startListening(true))}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                wakeWordMode
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                  : 'bg-slate-900/90 text-slate-200 border-slate-700 hover:border-slate-500'
              }`}
            >
              {wakeWordMode ? 'Wake Word Active ("Jarvis")' : 'Enable Wake Word'}
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={alwaysWake}
              onClick={handleToggleAlwaysWake}
              data-testid="always-wake-toggle"
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                alwaysWake
                  ? 'bg-sky-500/20 text-sky-300 border-sky-400/40'
                  : 'bg-slate-900/90 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${alwaysWake ? 'bg-sky-400' : 'bg-slate-500'}`}
                aria-hidden="true"
              />
              Always Wake: {alwaysWake ? 'ON' : 'OFF'}
            </button>

            <select
              aria-label="Voice recognition language"
              value={voiceLang}
              onChange={(e) => setVoiceLang(e.target.value as 'en-IN' | 'hi-IN')}
              className="px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400 cursor-pointer"
            >
              <option value="en-IN">EN / Hinglish</option>
              <option value="hi-IN">Hindi (IN)</option>
            </select>

            <button
              type="button"
              onClick={onToggleVoiceOutput}
              aria-pressed={voiceOutputEnabled}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-900/90 border border-slate-700 hover:border-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {voiceOutputEnabled ? (
                <>
                  <Volume2 className="w-4 h-4 text-sky-400" aria-hidden="true" />
                  Voice On
                </>
              ) : (
                <>
                  <VolumeX className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  Voice Muted
                </>
              )}
            </button>
          </div>
        </div>

        {onNavigateTab && (
          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-800/80 text-xs">
            <span className="text-slate-400 mr-1">Jump to Center:</span>
            {(
              [
                { id: 'brain', label: 'AI Brain' },
                { id: 'voice', label: 'Voice' },
                { id: 'contacts', label: 'Contacts' },
                { id: 'whatsapp', label: 'App Centre' },
                { id: 'commands', label: 'Commands' },
                { id: 'connectivity', label: 'WiFi & Hotspot' },
                { id: 'hardware', label: 'Hardware' },
                { id: 'memory', label: 'Memory' },
                { id: 'activity', label: 'Activity' },
              ] as Array<{ id: WorkspaceTab; label: string }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigateTab(item.id)}
                className="px-2.5 py-1 text-slate-300 hover:text-sky-300 bg-slate-900/70 hover:bg-slate-800 border border-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}

        {(wakeWordMode || queuedCommands.length > 0 || isTtsSpeaking) && (
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span
              data-testid="wake-loop-status-pill"
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-md border font-medium ${
                queuedCommands.length > 0
                  ? 'bg-amber-500/15 text-amber-200 border-amber-400/40'
                  : wakeLoopState === 'EXECUTING'
                    ? 'bg-violet-500/15 text-violet-200 border-violet-400/40'
                    : wakeLoopState === 'WAKE_WORD_DETECTED' || wakeLoopState === 'COMMAND_LISTENING'
                      ? 'bg-sky-500/15 text-sky-200 border-sky-400/40'
                      : 'bg-emerald-500/15 text-emerald-200 border-emerald-400/40'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
              {getWakeLoopStatusLabel(
                wakeLoopState,
                queuedCommands[0]?.text ?? null,
              )}
            </span>
            {isTtsSpeaking && (
              <span className="text-slate-400">Echo guard active (mic paused while speaking)</span>
            )}
          </div>
        )}

        {speechHint && (
          <p className="text-xs text-amber-300">{speechHint}</p>
        )}
      </section>

      {/* Multi-Agent Collaboration Trace */}
      {agentTrace.length > 0 && (
        <section
          aria-label="Multi-Agent Collaboration Trace"
          data-testid="agent-collaboration-trace"
          className="glass-panel-muted rounded-xl p-4 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-sky-400" aria-hidden="true" />
              <h2 className="text-xs font-semibold text-slate-200">
                Multi-Agent Collaboration Pipeline
              </h2>
            </div>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {agentTrace.length} agents coordinated
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5">
            {agentTrace.map((step) => (
              <div
                key={step.id}
                className="p-3 rounded-lg bg-slate-950/75 border border-slate-800 space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-sky-300">{step.agentLabel}</span>
                  <span className="font-mono text-slate-500 tabular-nums">{step.timestamp}</span>
                </div>
                <p className="text-xs text-slate-300 leading-snug">{step.summary}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Live Call & Comms Status Card */}
      {(activeCall || consoleEvents.length > 0) && (
        <section
          aria-label="Live Call and Comms Status"
          data-testid="console-live-status"
          className="glass-panel rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {activeCall?.status === 'incoming' ? (
                <PhoneIncoming className="w-4 h-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Phone className="w-4 h-4 text-sky-400" aria-hidden="true" />
              )}
              <h2 className="text-sm font-semibold text-slate-100">
                Live Call &amp; Comms Status
              </h2>
            </div>

            {activeCall && (
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                <span className="font-medium text-sky-300">
                  {activeCall.status === 'incoming'
                    ? 'Incoming Call'
                    : activeCall.status === 'dialing'
                      ? 'Outgoing Call'
                      : activeCall.status === 'ended'
                        ? 'Call Ended'
                        : 'Active Call'}
                </span>
                <span aria-hidden="true">·</span>
                <span>Speaker: {activeCall.speakerOn ? 'On' : 'Off'}</span>
                <span aria-hidden="true">·</span>
                <span>Mic: {activeCall.muted ? 'Muted' : 'Live'}</span>
              </div>
            )}
          </div>

          {activeCall && (
            <div className="p-4 rounded-xl bg-slate-950/75 border border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-slate-100">
                    {activeCall.contactName}
                  </p>
                  {activeCall.contactLabel && (
                    <span className="text-xs font-medium text-sky-300">
                      · {activeCall.contactLabel}
                    </span>
                  )}
                  <span className="text-xs text-slate-400">
                    ·{' '}
                    {activeCall.channel === 'whatsapp_video'
                      ? 'WhatsApp Video'
                      : activeCall.channel === 'whatsapp_voice'
                        ? 'WhatsApp Voice'
                        : 'Phone Call'}
                  </span>
                </div>
                <p className="text-xs font-mono text-slate-300 tabular-nums">{activeCall.phoneNumber}</p>
                {activeCall.note && (
                  <p className="text-xs text-slate-400">{activeCall.note}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {activeCall.status === 'incoming' && (
                  <button
                    type="button"
                    onClick={() => onCallControl('answer')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg transition-colors cursor-pointer"
                  >
                    <PhoneIncoming className="w-3.5 h-3.5" aria-hidden="true" />
                    Answer
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onCallControl(activeCall.muted ? 'unmute' : 'mute')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    activeCall.muted
                      ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                      : 'bg-slate-900 text-slate-200 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  {activeCall.muted ? (
                    <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {activeCall.muted ? 'Unmute' : 'Mute'}
                </button>

                <button
                  type="button"
                  onClick={() => onCallControl(activeCall.onHold ? 'resume' : 'hold')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    activeCall.onHold
                      ? 'bg-sky-500/20 text-sky-300 border-sky-400/40'
                      : 'bg-slate-900 text-slate-200 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  {activeCall.onHold ? (
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {activeCall.onHold ? 'Resume' : 'Hold'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onCallControl(activeCall.speakerOn ? 'speaker_off' : 'speaker_on')
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    activeCall.speakerOn
                      ? 'bg-sky-400 text-slate-950 border-sky-400'
                      : 'bg-slate-900 text-slate-200 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  {activeCall.speakerOn ? 'Speaker On' : 'Speaker Off'}
                </button>

                <button
                  type="button"
                  onClick={() => onCallControl('end')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-lg transition-colors cursor-pointer"
                >
                  <PhoneOff className="w-3.5 h-3.5" aria-hidden="true" />
                  End Call
                </button>
              </div>
            </div>
          )}

          {consoleEvents.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-400">Recent Call &amp; WhatsApp Log</p>
              <ul className="divide-y divide-slate-800 border border-slate-800 rounded-lg bg-slate-950/60">
                {consoleEvents.slice(0, 5).map((ev) => (
                  <li
                    key={ev.id}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {ev.kind === 'whatsapp_sent' ? (
                        <MessageSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                      ) : ev.kind === 'speaker' ? (
                        <Volume2 className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                      ) : ev.kind === 'incoming_call' ? (
                        <PhoneIncoming className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <Phone className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                      )}
                      <span className="font-semibold text-slate-100">{ev.title}</span>
                      <span className="text-slate-400 truncate">{ev.detail}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-sky-300 font-medium">{ev.statusLabel}</span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="text-slate-400 font-mono tabular-nums">{ev.timestamp}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Main Split: Conversation Console + System Diagnostics & Memory */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section
          aria-label="JARVIS Conversation Console"
          className="lg:col-span-8 glass-panel rounded-xl flex flex-col"
        >
          <div className="px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-slate-100">
              Command &amp; Console Stream
            </h2>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {messages.length} {messages.length === 1 ? 'message' : 'messages'}
            </span>
          </div>

          <div
            ref={chatFeedRef}
            data-testid="conversation-feed"
            className="p-5 space-y-4 max-h-[440px] min-h-[220px] sm:min-h-[300px] overflow-y-auto"
          >
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col gap-1 ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                  <span className="font-medium text-slate-200 whitespace-nowrap">
                    {msg.role === 'user' ? 'You' : 'JARVIS'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums whitespace-nowrap">{msg.timestamp}</span>
                  {msg.actionSummary && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-sky-300">{msg.actionSummary}</span>
                    </>
                  )}
                </div>
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                    msg.role === 'user'
                      ? 'bg-sky-400 text-slate-950 font-medium'
                      : 'bg-slate-950/75 border border-slate-800 text-slate-100'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            ))}
            {isProcessing && (
              <div className="text-xs text-violet-300">
                JARVIS is reasoning across active brains...
              </div>
            )}
          </div>

          {/* Inline Voice Confirmation Contact Profile Card */}
          {inlineConfirmation && (
            <div
              data-testid="console-inline-confirmation"
              className="px-5 py-4 border-t border-sky-400/30 bg-sky-500/10 space-y-3"
            >
              <div>
                <p className="text-xs font-semibold text-sky-300">
                  {inlineConfirmation.title}
                </p>
                <p className="text-xs text-slate-300">{inlineConfirmation.description}</p>
              </div>

              {confirmContacts.length > 1 && (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Select matching contact">
                  {confirmContacts.map((contact, idx) => (
                    <button
                      key={`${contact.name}-${contact.phone}-${idx}`}
                      type="button"
                      onClick={() => onSelectConfirmContact(idx)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        idx === selectedConfirmIdx
                          ? 'bg-sky-400 text-slate-950 border-sky-400'
                          : 'bg-slate-900 text-slate-200 border-slate-700 hover:border-slate-500'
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
                  confirmationPrompt={
                    inlineConfirmation.actionType === 'LAUNCH_EXTERNAL_MESSAGE'
                      ? 'Say "Send", "Send message", "Yes", or "Confirm" to open WhatsApp — or "Cancel".'
                      : 'Confirm call? Say "Yes", "Call", or "Confirm" — or select Call / WhatsApp Call / Video Call.'
                  }
                  voiceListeningStatus={
                    isListening
                      ? 'Listening for voice confirmation…'
                      : 'Tap Microphone or type "Confirm" / "Yes" / "Call" / "Send".'
                  }
                  confirmButtonLabel={
                    inlineConfirmation.actionType === 'LAUNCH_EXTERNAL_MESSAGE'
                      ? 'Send on WhatsApp'
                      : 'Confirm & Call'
                  }
                  onConfirmAction={onConfirmInlineAction}
                  onCancelAction={onCancelInlineAction}
                />
              )}
            </div>
          )}

          {/* Quick Command Prompts */}
          <div className="px-5 py-3 border-t border-slate-800/80 bg-slate-950/40">
            <div className="flex flex-wrap items-center gap-2">
              {QUICK_COMMAND_EXAMPLES.map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  disabled={isProcessing}
                  onClick={() => void onSendCommand(cmd, { fromVoice: false })}
                  className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-900/90 border border-slate-700 hover:border-sky-400/50 hover:text-sky-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {cmd}
                </button>
              ))}
            </div>
          </div>

          {launchAction && (
            <div className="px-4 py-2.5 border-t border-sky-400/30 bg-sky-500/10 flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-slate-300 truncate">
                External link ready: <span className="text-slate-100">{launchAction.label}</span>
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openExternalUrl(launchAction.url)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors cursor-pointer"
                >
                  {launchAction.label}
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

          {/* Input Form */}
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="p-3 sm:p-4 border-t border-slate-800/80 flex items-center gap-2 sm:gap-3"
          >
            <label htmlFor="jarvis-command-input" className="sr-only">
              Enter a command or question for JARVIS
            </label>
            <input
              id="jarvis-command-input"
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='Type command (e.g., "Jarvis, call Rahul", "start coding mode")...'
              className="flex-1 min-w-0 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400 focus:border-sky-400"
            />
            <button
              type="button"
              onClick={() => (isListening ? stopListening() : startListening(false))}
              aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
              title={isListening ? 'Stop Listening' : 'Speak Command'}
              className={`p-2.5 rounded-lg border transition-colors shrink-0 cursor-pointer ${
                isListening
                  ? 'bg-rose-500 text-white border-rose-500 hover:bg-rose-400'
                  : 'bg-slate-900 text-slate-200 border-slate-700 hover:bg-slate-800'
              }`}
            >
              {isListening ? (
                <MicOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Mic className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="submit"
              disabled={isProcessing || !input.trim()}
              className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2.5 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-800 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              Send
            </button>
          </form>
        </section>

        {/* System Diagnostics, Device Controls & Memory (4 cols) */}
        <aside className="lg:col-span-4 space-y-6">
          <section className="glass-panel rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">
                System &amp; Hardware Snapshot
              </h2>
              <button
                type="button"
                onClick={onRefreshHardware}
                aria-label="Refresh hardware diagnostics"
                className="p-1.5 text-slate-400 hover:text-sky-300 rounded-md hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <dl className="divide-y divide-slate-800/80 text-xs sm:text-sm">
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="flex items-center gap-2 text-slate-400">
                  <Clock className="w-4 h-4 text-slate-500" aria-hidden="true" />
                  Local Time
                </dt>
                <dd className="font-mono font-medium text-slate-100 tabular-nums">
                  {now.toLocaleTimeString('en-US', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="flex items-center gap-2 text-slate-400">
                  <Cpu className="w-4 h-4 text-slate-500" aria-hidden="true" />
                  CPU / Cores
                </dt>
                <dd className="font-mono font-medium text-slate-100 tabular-nums text-right truncate">
                  {hardware.cpuCores} cores · {hardware.cpuUsageLabel}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="flex items-center gap-2 text-slate-400">
                  <HardDrive className="w-4 h-4 text-slate-500" aria-hidden="true" />
                  RAM / Storage
                </dt>
                <dd className="font-mono font-medium text-slate-100 tabular-nums text-right">
                  {hardware.ramTotalMb
                    ? `${Math.round((hardware.ramTotalMb / 1024) * 10) / 10} GB RAM`
                    : 'Browser RAM'}
                  {hardware.storageFreeGb !== null ? ` · ${hardware.storageFreeGb} GB free` : ''}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="flex items-center gap-2 text-slate-400">
                  <Battery className="w-4 h-4 text-slate-500" aria-hidden="true" />
                  Battery
                </dt>
                <dd className="font-mono font-medium text-slate-100 tabular-nums text-right">
                  {hardware.batteryLevel !== null
                    ? `${hardware.batteryLevel}%${hardware.batteryCharging ? ' (Charging)' : ''}${hardware.batteryTempC ? ` · ${hardware.batteryTempC}°C` : ''}`
                    : 'AC / Browser'}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="text-slate-400">Cameras / Mics</dt>
                <dd className="font-mono font-medium text-slate-100 tabular-nums">
                  {hardware.camerasCount} cam · {hardware.microphonesCount} mic
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="text-slate-400">Pending Tasks</dt>
                <dd
                  data-testid="pending-task-count"
                  className="font-mono font-medium text-sky-300 tabular-nums"
                >
                  {pendingTasksCount}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="text-slate-400">Active Alarms</dt>
                <dd
                  data-testid="active-alarm-count"
                  className="font-mono font-medium text-sky-300 tabular-nums"
                >
                  {activeAlarmsCount}
                </dd>
              </div>
            </dl>
          </section>

          <section className="glass-panel rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">
              Device &amp; Network Controls
            </h2>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onToggleFlashlight(!hardware.flashlightOn)}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  hardware.flashlightOn
                    ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                    : 'bg-slate-900/90 text-slate-200 border-slate-700 hover:border-slate-500'
                }`}
              >
                <Flashlight className="w-3.5 h-3.5" aria-hidden="true" />
                {hardware.flashlightOn ? 'Flashlight On' : 'Flashlight Off'}
              </button>

              <button
                type="button"
                onClick={() => onOpenDevicePanel('wifi')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900/90 hover:border-slate-500 border border-slate-700 rounded-lg transition-colors cursor-pointer"
              >
                <Wifi className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                {hardware.wifiSsid ? hardware.wifiSsid : 'WiFi Panel'}
              </button>

              <button
                type="button"
                onClick={() => onOpenDevicePanel('bluetooth')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900/90 hover:border-slate-500 border border-slate-700 rounded-lg transition-colors cursor-pointer"
              >
                <Bluetooth className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                BT ({hardware.bluetoothDevices.length})
              </button>

              <button
                type="button"
                onClick={() => onOpenDevicePanel('hotspot')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900/90 hover:border-slate-500 border border-slate-700 rounded-lg transition-colors cursor-pointer"
              >
                Hotspot {hardware.hotspotEnabled ? 'On' : 'Panel'}
              </button>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <label htmlFor="jarvis-volume-slider">Device Volume</label>
                <span className="font-mono font-medium text-slate-100 tabular-nums">
                  {hardware.volumePercent}%
                </span>
              </div>
              <input
                id="jarvis-volume-slider"
                type="range"
                min={0}
                max={100}
                value={hardware.volumePercent}
                onChange={(e) => onSetVolumePercent(Number.parseInt(e.target.value, 10))}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </div>
          </section>

          <section className="glass-panel rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">
                Quick Memory
              </h2>
              <span className="text-xs text-slate-400 font-mono tabular-nums">
                {preferences.length} saved
              </span>
            </div>

            {preferences.length === 0 ? (
              <p className="text-xs text-slate-400">
                No memories stored yet. Say &ldquo;Jarvis remember this: ...&rdquo; or add one below.
              </p>
            ) : (
              <ul className="divide-y divide-slate-800/80">
                {preferences.map((pref) => (
                  <li
                    key={pref.id}
                    className="py-2.5 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-100">
                        {pref.key}
                      </p>
                      <p className="text-xs text-slate-400 break-words">
                        {pref.value}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeletePreference(pref.id)}
                      aria-label={`Remove preference ${pref.key}`}
                      className="p-1 text-slate-500 hover:text-rose-400 transition-colors shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <form onSubmit={handleAddPref} className="space-y-2 pt-2 border-t border-slate-800/80">
              <div className="grid grid-cols-1 gap-2">
                <label htmlFor="pref-key" className="sr-only">
                  Preference name
                </label>
                <input
                  id="pref-key"
                  type="text"
                  value={prefKey}
                  onChange={(e) => setPrefKey(e.target.value)}
                  placeholder="Memory name (e.g., Frequent Contact)"
                  className="px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
                <label htmlFor="pref-val" className="sr-only">
                  Preference value
                </label>
                <input
                  id="pref-val"
                  type="text"
                  value={prefValue}
                  onChange={(e) => setPrefValue(e.target.value)}
                  placeholder="Value or shortcut"
                  className="px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </div>
              <button
                type="submit"
                disabled={!prefKey.trim() || !prefValue.trim()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 border border-slate-700 hover:bg-slate-700 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Remember Entry
              </button>
            </form>
          </section>
        </aside>
      </div>
    </div>
  );
}
