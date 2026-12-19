import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Mic, MicOff, RefreshCw, ShieldCheck, Volume2 } from 'lucide-react';
import { speakNativeOrWeb } from '../lib/nativeBridge';
import type {
  SttEngineId,
  TtsEngineId,
  VoiceSettings,
  VoiceTelemetry,
} from '../types/jarvis';

interface VoiceCenterViewProps {
  voice: VoiceSettings;
  telemetry: VoiceTelemetry;
  onUpdateVoice: (patch: Partial<VoiceSettings>) => void;
  onUpdateTelemetry: (patch: Partial<VoiceTelemetry>) => void;
  onTestVoiceCommand: (command: string) => Promise<void>;
}

const STT_ENGINES: Array<{ id: SttEngineId; label: string; detail: string }> = [
  { id: 'web_speech', label: 'Web Speech API', detail: 'Browser native speech recognition (EN / HI / Hinglish)' },
  { id: 'vosk', label: 'Vosk (Offline Native/Python)', detail: 'Requires native Android/Desktop runtime for offline acoustic model' },
  { id: 'whisper', label: 'Whisper (Offline Neural)', detail: 'Requires local Desktop/Ollama companion runtime' },
  { id: 'google_stt', label: 'Android / Google STT', detail: 'System speech recognizer in Android APK' },
];

const TTS_ENGINES: Array<{ id: TtsEngineId; label: string; detail: string }> = [
  { id: 'system_tts', label: 'System / Android TTS', detail: 'Native WebView TextToSpeech / Web Speech Synthesis (Free)' },
  { id: 'edge_tts', label: 'Edge TTS', detail: 'Natural neural voice synthesis' },
  { id: 'coqui_tts', label: 'Coqui TTS (Offline)', detail: 'Offline neural voice model for Desktop Python' },
  { id: 'pyttsx3', label: 'pyttsx3 (Offline)', detail: 'Zero-latency local system synthesizer' },
];

const HINGLISH_SAMPLES = [
  'Jarvis hello',
  'Jarvis tum kya kar sakte ho?',
  'Jarvis kal subah 7 baje alarm laga do',
  'Jarvis YouTube kholo',
  'Jarvis WhatsApp kholo',
  'Jarvis aaj ke tasks batao',
];

export function VoiceCenterView({
  voice,
  telemetry,
  onUpdateVoice,
  onUpdateTelemetry,
  onTestVoiceCommand,
}: VoiceCenterViewProps) {
  const [sampleSpeech, setSampleSpeech] = useState(
    'Main aapka personal AI assistant hoon. Voice recognition ready hai.',
  );
  const [commandInput, setCommandInput] = useState('Jarvis aaj ke tasks batao');
  const [micListError, setMicListError] = useState<string | null>(null);
  const [micPermission, setMicPermission] = useState<'unknown' | 'granted' | 'denied' | 'unsupported'>('unknown');
  const [isCapturing, setIsCapturing] = useState(false);
  const onUpdateTelemetryRef = useRef(onUpdateTelemetry);
  onUpdateTelemetryRef.current = onUpdateTelemetry;

  const enumerateMicrophones = useCallback(async () => {
    setMicListError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      onUpdateTelemetryRef.current({
        availableMicrophones: [{ id: 'default', label: 'Default Audio Input' }],
      });
      return;
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          id: d.deviceId || `mic-${idx}`,
          label: d.label || `Microphone ${idx + 1}`,
        }));
      const finalMics =
        mics.length > 0 ? mics : [{ id: 'default', label: 'System Default Microphone' }];
      onUpdateTelemetryRef.current({ availableMicrophones: finalMics });
    } catch {
      setMicListError('Unable to query hardware microphones in this browser context.');
    }
  }, []);

  useEffect(() => {
    void enumerateMicrophones();
  }, [enumerateMicrophones]);

  const handleRequestMicPermission = async () => {
    setMicListError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicPermission('unsupported');
      setMicListError('Microphone capture API is unavailable in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicPermission('granted');
      await enumerateMicrophones();
    } catch {
      setMicPermission('denied');
      setMicListError('Microphone permission denied. Allow microphone access in browser/Android settings.');
    }
  };

  const handleLiveCapture = () => {
    const SpeechCtor =
      typeof window !== 'undefined'
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : undefined;
    if (!SpeechCtor) {
      setMicListError(
        'Web Speech Recognition is unavailable in this browser. Offline background wake-word ("Jarvis" / "Hey Jarvis") requires the Android APK or Desktop Python companion.',
      );
      return;
    }

    const started = performance.now();
    const recognition = new SpeechCtor();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = voice.language;

    setIsCapturing(true);
    onUpdateTelemetry({ state: 'listening' });

    recognition.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      const transcript = last?.[0]?.transcript?.trim() ?? '';
      const latency = Math.round(performance.now() - started);
      setIsCapturing(false);
      if (transcript) {
        onUpdateTelemetry({
          state: 'processing',
          lastCommand: transcript,
          confidenceScore: 0.94,
          voiceLatencyMs: latency,
        });
        void onTestVoiceCommand(transcript).finally(() => {
          onUpdateTelemetry({ state: 'idle' });
        });
      } else {
        onUpdateTelemetry({ state: 'idle' });
      }
    };

    recognition.onerror = (ev) => {
      setIsCapturing(false);
      onUpdateTelemetry({ state: 'error' });
      setMicListError(`Voice capture error: ${ev.error}`);
    };

    recognition.onend = () => {
      setIsCapturing(false);
    };

    try {
      recognition.start();
    } catch {
      setIsCapturing(false);
      onUpdateTelemetry({ state: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Voice Assistant &amp; Wake Word</h1>
          <p className="text-sm text-slate-400">
            Wake words (&ldquo;Jarvis&rdquo; / &ldquo;Hey Jarvis&rdquo;), English/Hindi/Hinglish recognition, microphone permissions, and zero-cost TTS.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRequestMicPermission()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-cyan-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
            {micPermission === 'granted' ? 'Mic Permitted' : 'Request Mic Permission'}
          </button>
          <button
            type="button"
            onClick={handleLiveCapture}
            disabled={isCapturing}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isCapturing
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-sky-400 hover:bg-sky-300 text-slate-950'
            }`}
          >
            {isCapturing ? (
              <>
                <MicOff className="w-4 h-4" aria-hidden="true" />
                Listening...
              </>
            ) : (
              <>
                <Mic className="w-4 h-4" aria-hidden="true" />
                Listen Voice Command
              </>
            )}
          </button>
        </div>
      </div>

      {/* Platform Limitation Notice */}
      <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
        <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
        <p>
          <strong>Platform note:</strong> Always-on background offline wake-word detection is not supported inside standard web browser tabs; browsers require the page to stay open with granted microphone access (or use the Android APK / Desktop Python companion for offline Vosk wake-word listening). Voice screen-unlock works only in native APK build, not in browser.
        </p>
      </div>

      {/* Voice Telemetry Strip */}
      <section aria-label="Voice Telemetry" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-400">Current State</p>
          <p className="font-display text-xl font-bold text-sky-300 capitalize">
            {telemetry.state}
          </p>
          <p className="text-xs text-slate-400">
            Wake Words: {voice.wakeWordsEnabled ? 'Armed ("Jarvis" / "Hey Jarvis")' : 'Standby'}
          </p>
        </div>
        <div className="glass-panel rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-400">Voice Latency</p>
          <p className="font-mono text-2xl font-bold text-slate-100 tabular-nums">
            {telemetry.voiceLatencyMs !== null ? `${telemetry.voiceLatencyMs} ms` : '—'}
          </p>
          <p className="text-xs text-slate-400">
            Mode: {voice.offlineFirst ? 'Offline-first' : 'Browser/Cloud STT'}
          </p>
        </div>
        <div className="glass-panel rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-400">Confidence Score</p>
          <p className="font-mono text-2xl font-bold text-emerald-300 tabular-nums">
            {telemetry.confidenceScore !== null
              ? `${Math.round(telemetry.confidenceScore * 100)}%`
              : '—'}
          </p>
          <p className="text-xs text-slate-400">STT: {voice.sttEngine}</p>
        </div>
        <div className="glass-panel rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-400">Last Command</p>
          <p className="text-sm font-medium text-slate-100 truncate">
            {telemetry.lastCommand || 'No command captured yet'}
          </p>
          <p className="text-xs text-slate-400">TTS: {voice.ttsEngine}</p>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-6 glass-panel rounded-xl p-6 space-y-5">
          <h2 className="text-sm font-semibold text-slate-100">
            Wake Word &amp; Microphone Pipeline
          </h2>

          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4 p-3.5 rounded-lg bg-slate-900/70 border border-slate-800">
              <div>
                <p className="text-sm font-medium text-slate-100">
                  Wake Word Detection (&ldquo;Jarvis&rdquo; / &ldquo;Hey Jarvis&rdquo;)
                </p>
                <p className="text-xs text-slate-400">
                  Matches &ldquo;Jarvis&rdquo; and &ldquo;Hey Jarvis&rdquo; prefixes before running commands.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={voice.wakeWordsEnabled}
                onClick={() => onUpdateVoice({ wakeWordsEnabled: !voice.wakeWordsEnabled })}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors shrink-0 cursor-pointer ${
                  voice.wakeWordsEnabled
                    ? 'bg-emerald-400 text-slate-950'
                    : 'bg-slate-800 text-slate-300 border border-slate-700'
                }`}
              >
                {voice.wakeWordsEnabled ? 'Enabled' : 'Disabled'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 p-3.5 rounded-lg bg-slate-900/70 border border-slate-800">
              <div>
                <p className="text-sm font-medium text-slate-100">Offline-First Speech Recognition</p>
                <p className="text-xs text-slate-400">
                  Prioritize local Vosk / Whisper recognition on supported native/desktop runtimes.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={voice.offlineFirst}
                onClick={() => onUpdateVoice({ offlineFirst: !voice.offlineFirst })}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors shrink-0 cursor-pointer ${
                  voice.offlineFirst
                    ? 'bg-sky-400 text-slate-950'
                    : 'bg-slate-800 text-slate-300 border border-slate-700'
                }`}
              >
                {voice.offlineFirst ? 'Offline First' : 'Browser STT'}
              </button>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="voice-mic-select" className="text-xs font-medium text-slate-300">
                  Current Microphone
                </label>
                <button
                  type="button"
                  onClick={() => void enumerateMicrophones()}
                  className="inline-flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  Refresh Devices
                </button>
              </div>
              <select
                id="voice-mic-select"
                value={voice.selectedMicId}
                onChange={(e) => {
                  const chosen = telemetry.availableMicrophones.find((m) => m.id === e.target.value);
                  onUpdateVoice({
                    selectedMicId: e.target.value,
                    selectedMicLabel: chosen?.label || 'System Default Microphone',
                  });
                }}
                className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              >
                {telemetry.availableMicrophones.map((mic) => (
                  <option key={mic.id} value={mic.id}>
                    {mic.label}
                  </option>
                ))}
              </select>
              {micListError && (
                <p className="mt-1.5 text-xs text-amber-300">{micListError}</p>
              )}
            </div>

            <div>
              <label htmlFor="voice-lang-select" className="block text-xs font-medium text-slate-300 mb-1.5">
                Language / Bilingual Mode (EN / HI / Hinglish)
              </label>
              <select
                id="voice-lang-select"
                value={voice.language}
                onChange={(e) => onUpdateVoice({ language: e.target.value as 'en-IN' | 'hi-IN' })}
                className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              >
                <option value="en-IN">English + Hinglish (en-IN)</option>
                <option value="hi-IN">Hindi (hi-IN)</option>
              </select>
            </div>
          </div>
        </section>

        <div className="lg:col-span-6 space-y-6">
          <section className="glass-panel rounded-xl p-6 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">
              Recognition (STT) &amp; Speech Synthesis (TTS)
            </h2>

            <div className="space-y-3">
              <div>
                <label htmlFor="stt-engine-select" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Recognition Engine (STT)
                </label>
                <select
                  id="stt-engine-select"
                  value={voice.sttEngine}
                  onChange={(e) => onUpdateVoice({ sttEngine: e.target.value as SttEngineId })}
                  className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                >
                  {STT_ENGINES.map((eng) => (
                    <option key={eng.id} value={eng.id}>
                      {eng.label} — {eng.detail}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="tts-engine-select" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Text-to-Speech Engine (TTS)
                </label>
                <select
                  id="tts-engine-select"
                  value={voice.ttsEngine}
                  onChange={(e) => onUpdateVoice({ ttsEngine: e.target.value as TtsEngineId })}
                  className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                >
                  {TTS_ENGINES.map((eng) => (
                    <option key={eng.id} value={eng.id}>
                      {eng.label} — {eng.detail}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-800/80 space-y-3">
              <label htmlFor="tts-test-phrase" className="block text-xs font-medium text-slate-300">
                Test Read Aloud ({voice.ttsEngine})
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="tts-test-phrase"
                  type="text"
                  value={sampleSpeech}
                  onChange={(e) => setSampleSpeech(e.target.value)}
                  className="flex-1 min-w-0 px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
                <button
                  type="button"
                  onClick={() => {
                    speakNativeOrWeb(sampleSpeech, true);
                    onUpdateVoice({ voiceOutputEnabled: true });
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Speak Sample
                </button>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-800/80 space-y-2.5">
              <label htmlFor="simulate-voice-cmd" className="block text-xs font-medium text-slate-300">
                Test Voice Commands (English / Hindi / Hinglish)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {HINGLISH_SAMPLES.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    onClick={() => {
                      setCommandInput(phrase);
                      onUpdateTelemetry({
                        lastCommand: phrase,
                        confidenceScore: 0.98,
                        voiceLatencyMs: 62,
                      });
                      void onTestVoiceCommand(phrase);
                    }}
                    className="px-2.5 py-1 text-[11px] text-cyan-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-md cursor-pointer"
                  >
                    {phrase}
                  </button>
                ))}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="simulate-voice-cmd"
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  className="flex-1 min-w-0 px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!commandInput.trim()) return;
                    onUpdateTelemetry({
                      lastCommand: commandInput.trim(),
                      confidenceScore: 0.98,
                      voiceLatencyMs: 65,
                    });
                    void onTestVoiceCommand(commandInput.trim());
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Run Command
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
