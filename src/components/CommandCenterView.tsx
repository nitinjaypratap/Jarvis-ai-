import { useEffect, useRef, useState } from 'react';
import {
  Battery,
  Clock,
  Cpu,
  ExternalLink,
  Mic,
  MicOff,
  Plus,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { QUICK_COMMAND_EXAMPLES } from '../data/jarvisSeed';
import { isNativeAndroid, openExternalUrl, startNativeVoiceInput } from '../lib/nativeBridge';
import type {
  ChatMessage,
  JarvisAlarm,
  JarvisPreference,
  JarvisTask,
} from '../types/jarvis';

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
  isProcessing: boolean;
  voiceOutputEnabled: boolean;
  launchAction?: { label: string; url: string } | null;
  onDismissLaunchAction?: () => void;
  onToggleVoiceOutput: () => void;
  onSendCommand: (command: string) => Promise<void>;
  onAddPreference: (key: string, value: string) => void;
  onDeletePreference: (id: string) => void;
}

export function CommandCenterView({
  messages,
  tasks,
  alarms,
  preferences,
  isProcessing,
  voiceOutputEnabled,
  launchAction,
  onDismissLaunchAction,
  onToggleVoiceOutput,
  onSendCommand,
  onAddPreference,
  onDeletePreference,
}: CommandCenterViewProps) {
  const [input, setInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [wakeWordMode, setWakeWordMode] = useState(false);
  const [speechHint, setSpeechHint] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [batteryCharging, setBatteryCharging] = useState<boolean>(false);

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
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{
        level: number;
        charging: boolean;
        addEventListener?: (type: string, listener: () => void) => void;
      }>;
    };
    if (typeof nav.getBattery === 'function') {
      nav
        .getBattery()
        .then((bat) => {
          setBatteryLevel(Math.round(bat.level * 100));
          setBatteryCharging(bat.charging);
        })
        .catch(() => {
          // Battery API unavailable in this browser context
        });
    }
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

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
        void onSendCommand(detail.text);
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
    recognition.lang = 'en-IN';

    recognition.onresult = (event) => {
      const lastIndex = event.results.length - 1;
      const transcript = event.results[lastIndex]?.[0]?.transcript?.trim() ?? '';
      if (!transcript) return;

      if (continuousWakeMode) {
        const lower = transcript.toLowerCase();
        const wakeIdx = lower.indexOf('jarvis');
        if (wakeIdx !== -1) {
          const commandPart = transcript.slice(wakeIdx);
          void onSendCommand(commandPart);
        } else {
          setSpeechHint(`Heard "${transcript}" — say "Jarvis" first in wake-word mode.`);
        }
      } else {
        setIsListening(false);
        void onSendCommand(transcript);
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isProcessing) return;
    setInput('');
    await onSendCommand(trimmed);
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
  const cpuCores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;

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
              Issue natural voice or text commands to manage tasks, alarms, schedules, messages, and multi-step workflows.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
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

      {/* Main Split: Conversation Console + System & Preferences */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Conversation Console (8 cols) */}
        <section
          aria-label="JARVIS Conversation Console"
          className="lg:col-span-8 bg-white border border-slate-200 rounded-xl flex flex-col"
        >
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Command & Assistant Stream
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
                  className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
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

          {/* Quick Command Prompts */}
          <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/60">
            <div className="flex flex-wrap items-center gap-2">
              {QUICK_COMMAND_EXAMPLES.map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  disabled={isProcessing}
                  onClick={() => void onSendCommand(cmd)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-sky-300 hover:text-sky-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {cmd}
                </button>
              ))}
            </div>
          </div>

          {/* Inline External Destination Action (visible right inside Console) */}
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
              placeholder='Type a command (e.g., "Jarvis, set an alarm for 6:00 AM")...'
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

        {/* System Diagnostics & Remembered Preferences (4 cols) */}
        <aside className="lg:col-span-4 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              System Snapshot
            </h2>
            <dl className="divide-y divide-slate-100 text-sm">
              <div className="py-2.5 flex items-center justify-between gap-4">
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
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="flex items-center gap-2 text-slate-600">
                  <Cpu className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  Logical Cores
                </dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {cpuCores} threads
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="flex items-center gap-2 text-slate-600">
                  <Battery className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  Battery
                </dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {batteryLevel !== null
                    ? `${batteryLevel}%${batteryCharging ? ' (Charging)' : ''}`
                    : 'AC / Browser'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-slate-600">Pending Tasks</dt>
                <dd
                  data-testid="pending-task-count"
                  className="font-mono font-medium text-slate-900 tabular-nums"
                >
                  {pendingTasksCount}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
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

          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Remembered Preferences
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {preferences.length} saved
              </span>
            </div>

            {preferences.length === 0 ? (
              <p className="text-xs text-slate-500">
                No preferences stored yet. Tell JARVIS &ldquo;Remember that my favorite workspace is Studio&rdquo; or add one below.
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
                  placeholder="Preference name (e.g., Focus Playlist)"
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
                  placeholder="Preference value"
                  className="px-3 py-1.5 text-xs text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>
              <button
                type="submit"
                disabled={!prefKey.trim() || !prefValue.trim()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 hover:bg-slate-200 disabled:bg-slate-50 disabled:text-slate-400 rounded-lg transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Save Preference
              </button>
            </form>
          </section>
        </aside>
      </div>
    </div>
  );
}
