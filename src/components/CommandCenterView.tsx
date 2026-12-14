import { useEffect, useRef, useState } from 'react';
import {
  Battery,
  Bluetooth,
  Clock,
  Cpu,
  ExternalLink,
  Flashlight,
  HardDrive,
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
import { isNativeAndroid, openExternalUrl, startNativeVoiceInput } from '../lib/nativeBridge';
import type {
  ActiveCallSession,
  ChatMessage,
  ConsoleActivityEvent,
  ContactProfile,
  DeviceHardwareSnapshot,
  JarvisAlarm,
  JarvisPreference,
  JarvisTask,
  PendingConfirmation,
} from '../types/jarvis';
import { toContactProfile } from '../utils/jarvisCommands';
import { ContactProfileCard } from './ContactProfileCard';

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
  launchAction?: { label: string; url: string } | null;
  onDismissLaunchAction?: () => void;
  onToggleVoiceOutput: () => void;
  onSendCommand: (command: string, options?: { fromVoice?: boolean }) => Promise<void>;
  onSelectConfirmContact: (index: number) => void;
  onSelectConfirmPhone: (index: number) => void;
  onConfirmInlineAction: () => void;
  onCancelInlineAction: () => void;
  onDirectCallFromCard: (phone: string, profile: ContactProfile) => void;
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
  launchAction,
  onDismissLaunchAction,
  onToggleVoiceOutput,
  onSendCommand,
  onSelectConfirmContact,
  onSelectConfirmPhone,
  onConfirmInlineAction,
  onCancelInlineAction,
  onDirectCallFromCard,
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
  const [voiceLang, setVoiceLang] = useState<'en-IN' | 'hi-IN'>('en-IN');
  const [speechHint, setSpeechHint] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  const [prefKey, setPrefKey] = useState('');
  const [prefValue, setPrefValue] = useState('');

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const wakeModeRef = useRef(wakeWordMode);
  wakeModeRef.current = wakeWordMode;

  const nativeAndroid = isNativeAndroid();
  const webSpeechSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  const speechSupported = nativeAndroid || webSpeechSupported;

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, inlineConfirmation?.id]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    const handleNativeSpeech = (event: Event) => {
      const detail = (event as CustomEvent<{ text?: string | null; error?: string | null }>).detail;
      setIsListening(false);
      setWakeWordMode(false);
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

  const stopListening = () => {
    setWakeWordMode(false);
    setIsListening(false);
    recognitionRef.current?.stop();
    recognitionRef.current = null;
  };

  const startListening = (continuousWakeMode: boolean) => {
    if (!webSpeechSupported && nativeAndroid) {
      setSpeechHint(null);
      setWakeWordMode(false);
      setIsListening(true);
      const started = startNativeVoiceInput();
      if (!started) {
        setIsListening(false);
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

    recognitionRef.current?.stop();
    const recognition = new SpeechCtor();
    recognition.continuous = continuousWakeMode;
    recognition.interimResults = false;
    recognition.lang = voiceLang;

    recognition.onresult = (event) => {
      const lastIndex = event.results.length - 1;
      const transcript = event.results[lastIndex]?.[0]?.transcript?.trim() ?? '';
      if (!transcript) return;

      if (continuousWakeMode) {
        const lower = transcript.toLowerCase();
        const wakeIdx = lower.indexOf('jarvis');
        if (wakeIdx !== -1) {
          const commandPart = transcript.slice(wakeIdx);
          void onSendCommand(commandPart, { fromVoice: true });
        } else {
          setSpeechHint(`Heard "${transcript}" — say "Jarvis" or "Hey Jarvis" first.`);
        }
      } else {
        setIsListening(false);
        void onSendCommand(transcript, { fromVoice: true });
      }
    };

    recognition.onerror = (event) => {
      setSpeechHint(`Microphone notice: ${event.error}`);
      if (!continuousWakeMode) {
        setIsListening(false);
      }
    };

    recognition.onend = () => {
      if (wakeModeRef.current) {
        try {
          recognition.start();
        } catch {
          setIsListening(false);
          setWakeWordMode(false);
        }
      } else {
        setIsListening(false);
      }
    };

    recognitionRef.current = recognition;
    setSpeechHint(null);
    setWakeWordMode(continuousWakeMode);
    setIsListening(true);
    try {
      recognition.start();
    } catch {
      setIsListening(false);
      setWakeWordMode(false);
      setSpeechHint('Could not access microphone. Check browser permissions.');
    }
  };

  // Automatically trigger hands-free confirmation listening after a voice command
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
          }
        : null
    : null;

  return (
    <div className="space-y-6">
      {/* Executive Intro & Voice Controls */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-1.5 max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
              Personal AI Operating System
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Voice, console, hardware diagnostics, device control, confirmed calls, WhatsApp, and automation in English & Hindi.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => (isListening ? stopListening() : startListening(false))}
              className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isListening && !wakeWordMode
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-sky-700 text-white hover:bg-sky-800'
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
              className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                wakeWordMode
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {wakeWordMode ? 'Wake Word Active ("Jarvis")' : 'Enable Wake Word'}
            </button>

            <select
              aria-label="Voice recognition language"
              value={voiceLang}
              onChange={(e) => setVoiceLang(e.target.value as 'en-IN' | 'hi-IN')}
              className="px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 cursor-pointer"
            >
              <option value="en-IN">EN / Hinglish</option>
              <option value="hi-IN">Hindi (IN)</option>
            </select>

            <button
              type="button"
              onClick={onToggleVoiceOutput}
              aria-pressed={voiceOutputEnabled}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {voiceOutputEnabled ? (
                <>
                  <Volume2 className="w-4 h-4 text-sky-700" aria-hidden="true" />
                  Voice On
                </>
              ) : (
                <>
                  <VolumeX className="w-4 h-4 text-slate-500" aria-hidden="true" />
                  Voice Muted
                </>
              )}
            </button>
          </div>
        </div>

        {speechHint && (
          <p className="mt-3 text-xs text-amber-700">{speechHint}</p>
        )}
      </section>

      {/* Live Call & Comms Status Card (Clean White Card Style) */}
      {(activeCall || consoleEvents.length > 0) && (
        <section
          aria-label="Live Call and Comms Status"
          data-testid="console-live-status"
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {activeCall?.status === 'incoming' ? (
                <PhoneIncoming className="w-4 h-4 text-amber-600" aria-hidden="true" />
              ) : (
                <Phone className="w-4 h-4 text-sky-700" aria-hidden="true" />
              )}
              <h2 className="text-sm font-semibold text-slate-900">
                Live Call & Comms Status
              </h2>
            </div>

            {activeCall && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`px-2 py-0.5 font-medium rounded-md border ${
                    activeCall.status === 'incoming'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : activeCall.status === 'ended'
                        ? 'bg-slate-100 text-slate-700 border-slate-200'
                        : 'bg-sky-50 text-sky-800 border-sky-200'
                  }`}
                >
                  {activeCall.status === 'incoming'
                    ? 'Incoming Call'
                    : activeCall.status === 'dialing'
                      ? 'Outgoing Call'
                      : activeCall.status === 'ended'
                        ? 'Call Ended'
                        : 'Active Call'}
                </span>
                <span className="px-2 py-0.5 font-medium rounded-md border border-slate-200 bg-slate-50 text-slate-700">
                  Speaker: {activeCall.speakerOn ? 'On' : 'Off'}
                </span>
                <span className="px-2 py-0.5 font-medium rounded-md border border-slate-200 bg-slate-50 text-slate-700">
                  Mic: {activeCall.muted ? 'Muted' : 'Live'}
                </span>
              </div>
            )}
          </div>

          {activeCall && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-slate-900">
                    {activeCall.contactName}
                  </p>
                  {activeCall.contactLabel && (
                    <span className="px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-sky-800 bg-sky-50 border border-sky-200 rounded-md">
                      {activeCall.contactLabel}
                    </span>
                  )}
                  <span className="text-xs text-slate-500">
                    ·{' '}
                    {activeCall.channel === 'whatsapp_video'
                      ? 'WhatsApp Video'
                      : activeCall.channel === 'whatsapp_voice'
                        ? 'WhatsApp Voice'
                        : 'Phone Call'}
                  </span>
                </div>
                <p className="text-xs font-mono text-slate-600">{activeCall.phoneNumber}</p>
                {activeCall.note && (
                  <p className="text-xs text-slate-600">{activeCall.note}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {activeCall.status === 'incoming' && (
                  <button
                    type="button"
                    onClick={() => onCallControl('answer')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer"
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
                      ? 'bg-amber-50 text-amber-800 border-amber-300'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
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
                      ? 'bg-sky-50 text-sky-800 border-sky-300'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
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
                      ? 'bg-sky-700 text-white border-sky-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  {activeCall.speakerOn ? 'Speaker On' : 'Speaker Off'}
                </button>

                <button
                  type="button"
                  onClick={() => onCallControl('end')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors cursor-pointer"
                >
                  <PhoneOff className="w-3.5 h-3.5" aria-hidden="true" />
                  End Call
                </button>
              </div>
            </div>
          )}

          {consoleEvents.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-500">Recent Call & WhatsApp Log</p>
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg bg-white">
                {consoleEvents.slice(0, 5).map((ev) => (
                  <li
                    key={ev.id}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {ev.kind === 'whatsapp_sent' ? (
                        <MessageSquare className="w-3.5 h-3.5 text-sky-700 shrink-0" aria-hidden="true" />
                      ) : ev.kind === 'speaker' ? (
                        <Volume2 className="w-3.5 h-3.5 text-sky-700 shrink-0" aria-hidden="true" />
                      ) : ev.kind === 'incoming_call' ? (
                        <PhoneIncoming className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                      ) : (
                        <Phone className="w-3.5 h-3.5 text-sky-700 shrink-0" aria-hidden="true" />
                      )}
                      <span className="font-semibold text-slate-900">{ev.title}</span>
                      <span className="text-slate-600 truncate">{ev.detail}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2 py-0.5 font-medium text-sky-800 bg-sky-50 border border-sky-200 rounded-md">
                        {ev.statusLabel}
                      </span>
                      <span className="text-slate-400 tabular-nums">{ev.timestamp}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Main Split: Conversation Console + System/Device Control & Memory */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Conversation & Console (8 cols) */}
        <section
          aria-label="JARVIS Conversation Console"
          className="lg:col-span-8 bg-white border border-slate-200 rounded-xl flex flex-col"
        >
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Command & Console Stream
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {messages.length} {messages.length === 1 ? 'message' : 'messages'}
            </span>
          </div>

          <div
            data-testid="conversation-feed"
            className="p-5 space-y-4 max-h-[440px] min-h-[200px] sm:min-h-[300px] overflow-y-auto"
          >
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col gap-1 ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                  <span className="font-medium text-slate-700 whitespace-nowrap">
                    {msg.role === 'user' ? 'You' : 'JARVIS'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums whitespace-nowrap">{msg.timestamp}</span>
                  {msg.actionSummary && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{msg.actionSummary}</span>
                    </>
                  )}
                </div>
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                    msg.role === 'user'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-50 border border-slate-200 text-slate-800'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            ))}
            {isProcessing && (
              <div className="text-xs text-slate-500">
                JARVIS is analyzing your request...
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Inline Voice Confirmation Contact Profile Card */}
          {inlineConfirmation && (
            <div
              data-testid="console-inline-confirmation"
              className="px-5 py-4 border-t border-sky-200 bg-sky-50/50 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-sky-800">
                    {inlineConfirmation.title}
                  </p>
                  <p className="text-xs text-slate-600">{inlineConfirmation.description}</p>
                </div>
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
                          ? 'bg-sky-700 text-white border-sky-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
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
                  onVideoCall={onDirectVideoFromCard}
                  onMessage={onDirectMessageFromCard}
                  confirmationPrompt={
                    inlineConfirmation.actionType === 'LAUNCH_EXTERNAL_MESSAGE'
                      ? 'Say "Send", "Send message", "Yes", or "Confirm" to open WhatsApp — or "Cancel".'
                      : 'Say "Yes", "Call", or "Confirm" to place the call — or "Cancel".'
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
          <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/60">
            <div className="flex flex-wrap items-center gap-2">
              {QUICK_COMMAND_EXAMPLES.map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  disabled={isProcessing}
                  onClick={() => void onSendCommand(cmd, { fromVoice: false })}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-sky-300 hover:text-sky-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {cmd}
                </button>
              ))}
            </div>
          </div>

          {/* Inline External Destination Action */}
          {launchAction && (
            <div className="px-4 py-2.5 border-t border-sky-200 bg-sky-50 flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-slate-700 truncate">
                External link ready: <span className="text-slate-900">{launchAction.label}</span>
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openExternalUrl(launchAction.url)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors cursor-pointer"
                >
                  {launchAction.label}
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                {onDismissLaunchAction && (
                  <button
                    type="button"
                    onClick={onDismissLaunchAction}
                    aria-label="Dismiss launch action"
                    className="p-1 text-slate-500 hover:text-slate-700 cursor-pointer"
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
            className="p-3 sm:p-4 border-t border-slate-200 flex items-center gap-2 sm:gap-3"
          >
            <label htmlFor="jarvis-command-input" className="sr-only">
              Enter a command or question for JARVIS
            </label>
            <input
              id="jarvis-command-input"
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='Type command (e.g., "call Mom", "speaker on")...'
              className="flex-1 min-w-0 px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600"
            />
            <button
              type="button"
              onClick={() => (isListening ? stopListening() : startListening(false))}
              aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
              title={isListening ? 'Stop Listening' : 'Speak Command'}
              className={`p-2.5 rounded-lg border transition-colors shrink-0 cursor-pointer ${
                isListening
                  ? 'bg-red-600 text-white border-red-600 hover:bg-red-700'
                  : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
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
              className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2.5 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:bg-slate-200 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              Send
            </button>
          </form>
        </section>

        {/* System Diagnostics, Device Controls & Memory (4 cols) */}
        <aside className="lg:col-span-4 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                System & Hardware Snapshot
              </h2>
              <button
                type="button"
                onClick={onRefreshHardware}
                aria-label="Refresh hardware diagnostics"
                className="p-1.5 text-slate-500 hover:text-sky-700 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <dl className="divide-y divide-slate-100 text-xs sm:text-sm">
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="flex items-center gap-2 text-slate-600">
                  <Clock className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  Local Time
                </dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {now.toLocaleTimeString('en-US', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="flex items-center gap-2 text-slate-600">
                  <Cpu className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  CPU / Cores
                </dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums text-right truncate">
                  {hardware.cpuCores} cores · {hardware.cpuUsageLabel}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="flex items-center gap-2 text-slate-600">
                  <HardDrive className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  RAM / Storage
                </dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums text-right">
                  {hardware.ramTotalMb
                    ? `${Math.round((hardware.ramTotalMb / 1024) * 10) / 10} GB RAM`
                    : 'Browser RAM'}
                  {hardware.storageFreeGb !== null ? ` · ${hardware.storageFreeGb} GB free` : ''}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="flex items-center gap-2 text-slate-600">
                  <Battery className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  Battery
                </dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums text-right">
                  {hardware.batteryLevel !== null
                    ? `${hardware.batteryLevel}%${hardware.batteryCharging ? ' (Charging)' : ''}${hardware.batteryTempC ? ` · ${hardware.batteryTempC}°C` : ''}`
                    : 'AC / Browser'}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="text-slate-600">Cameras / Mics</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {hardware.camerasCount} cam · {hardware.microphonesCount} mic
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="text-slate-600">Pending Tasks</dt>
                <dd
                  data-testid="pending-task-count"
                  className="font-mono font-medium text-slate-900 tabular-nums"
                >
                  {pendingTasksCount}
                </dd>
              </div>
              <div className="py-2 flex items-center justify-between gap-4">
                <dt className="text-slate-600">Active Alarms</dt>
                <dd
                  data-testid="active-alarm-count"
                  className="font-mono font-medium text-slate-900 tabular-nums"
                >
                  {activeAlarmsCount}
                </dd>
              </div>
            </dl>
          </section>

          {/* Device & Network Controls */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Device & Network Controls
            </h2>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onToggleFlashlight(!hardware.flashlightOn)}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  hardware.flashlightOn
                    ? 'bg-amber-50 text-amber-800 border-amber-300'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Flashlight className="w-3.5 h-3.5" aria-hidden="true" />
                {hardware.flashlightOn ? 'Flashlight On' : 'Flashlight Off'}
              </button>

              <button
                type="button"
                onClick={() => onOpenDevicePanel('wifi')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                <Wifi className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                {hardware.wifiSsid ? hardware.wifiSsid : 'WiFi Panel'}
              </button>

              <button
                type="button"
                onClick={() => onOpenDevicePanel('bluetooth')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                <Bluetooth className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                BT ({hardware.bluetoothDevices.length})
              </button>

              <button
                type="button"
                onClick={() => onOpenDevicePanel('hotspot')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                Hotspot {hardware.hotspotEnabled ? 'On' : 'Panel'}
              </button>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <label htmlFor="jarvis-volume-slider">Device Volume</label>
                <span className="font-mono font-medium text-slate-900 tabular-nums">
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
                className="w-full accent-sky-700 cursor-pointer"
              />
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Remembered Memory
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {preferences.length} saved
              </span>
            </div>

            {preferences.length === 0 ? (
              <p className="text-xs text-slate-500">
                No memories stored yet. Say &ldquo;Jarvis remember this: ...&rdquo; or add one below.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {preferences.map((pref) => (
                  <li
                    key={pref.id}
                    className="py-2.5 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900">
                        {pref.key}
                      </p>
                      <p className="text-xs text-slate-600 break-words">
                        {pref.value}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeletePreference(pref.id)}
                      aria-label={`Remove preference ${pref.key}`}
                      className="p-1 text-slate-400 hover:text-red-600 transition-colors shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <form onSubmit={handleAddPref} className="space-y-2 pt-2 border-t border-slate-100">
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
                  className="px-3 py-1.5 text-xs text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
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
                  className="px-3 py-1.5 text-xs text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>
              <button
                type="submit"
                disabled={!prefKey.trim() || !prefValue.trim()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 hover:bg-slate-200 disabled:bg-slate-50 disabled:text-slate-400 rounded-lg transition-colors cursor-pointer"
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
