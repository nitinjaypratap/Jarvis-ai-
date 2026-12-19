import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bluetooth,
  Headphones,
  Link2,
  Mic,
  MicOff,
  Play,
  Plus,
  Radio,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Square,
  Trash2,
  Volume2,
  Wand2,
} from 'lucide-react';
import { speakNativeOrWeb } from '../lib/nativeBridge';
import type {
  VoiceSettings,
  VoiceTelemetry,
} from '../types/jarvis';
import { isSafeAppUrl } from '../utils/appCentre';
import {
  VOICE_MOOD_PRESETS,
  classifyAudioInputDevice,
  getVoiceMoodPreset,
  loadActiveVoiceMood,
  loadVoiceCloneProfiles,
  loadVoiceHabitStore,
  recordVoiceCommandHabit,
  resolveHabitShortcut,
  saveActiveVoiceMood,
  saveVoiceCloneProfiles,
  saveVoiceHabitStore,
  type VoiceCloneProfile,
  type VoiceHabitStore,
  type VoiceMoodId,
} from '../utils/voicePersona';

interface VoiceCenterViewProps {
  voice: VoiceSettings;
  telemetry: VoiceTelemetry;
  onUpdateVoice: (patch: Partial<VoiceSettings>) => void;
  onUpdateTelemetry: (patch: Partial<VoiceTelemetry>) => void;
  onTestVoiceCommand: (command: string) => Promise<void>;
}

const HINGLISH_SAMPLES = [
  'Jarvis hello',
  'Jarvis YouTube par lofi music play karo',
  'Jarvis kal subah 7 baje alarm laga do',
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
  const [activeSubTab, setActiveSubTab] = useState<'advice' | 'studio'>('advice');
  const [micListError, setMicListError] = useState<string | null>(null);
  const [micPermission, setMicPermission] = useState<'unknown' | 'granted' | 'denied' | 'unsupported'>('unknown');
  const [isCapturing, setIsCapturing] = useState(false);

  // TAB A: User Advice & Device Profiling
  const [habits, setHabits] = useState<VoiceHabitStore>(() => loadVoiceHabitStore());
  const [newShortcut, setNewShortcut] = useState('');
  const [newExpanded, setNewExpanded] = useState('');
  const [commandInput, setCommandInput] = useState('Jarvis aaj ke tasks batao');

  // TAB B: AI Voice Synthesis & Persona Studio
  const [activeMood, setActiveMood] = useState<VoiceMoodId>(() => loadActiveVoiceMood());
  const [sampleText, setSampleText] = useState(
    'Systems online, Commander. All neural subsystems and voice synthesis profiles are calibrated.',
  );
  const [profiles, setProfiles] = useState<VoiceCloneProfile[]>(() => loadVoiceCloneProfiles());
  const [isRecordingSample, setIsRecordingSample] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [ytAudioLink, setYtAudioLink] = useState('');
  const [elevenLabsVoiceId, setElevenLabsVoiceId] = useState('');
  const [profileName, setProfileName] = useState('');
  const [studioNotice, setStudioNotice] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const onUpdateTelemetryRef = useRef(onUpdateTelemetry);
  onUpdateTelemetryRef.current = onUpdateTelemetry;

  useEffect(() => {
    saveVoiceHabitStore(habits);
  }, [habits]);

  useEffect(() => {
    saveActiveVoiceMood(activeMood);
  }, [activeMood]);

  useEffect(() => {
    saveVoiceCloneProfiles(profiles);
  }, [profiles]);

  const enumerateMicrophones = useCallback(async () => {
    setMicListError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      onUpdateTelemetryRef.current({
        availableMicrophones: [{ id: 'default', label: 'Default Phone Microphone' }],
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
      onUpdateTelemetryRef.current({
        availableMicrophones:
          mics.length > 0 ? mics : [{ id: 'default', label: 'System Default Microphone' }],
      });
    } catch {
      setMicListError('Unable to query hardware microphones in this browser context.');
    }
  }, []);

  useEffect(() => {
    void enumerateMicrophones();
  }, [enumerateMicrophones]);

  useEffect(() => {
    return () => {
      if (recTimerRef.current !== null) window.clearInterval(recTimerRef.current);
      if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
    };
  }, [recordedAudioUrl]);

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

  const runWithHabitTracking = async (rawCommand: string) => {
    const trimmed = rawCommand.trim();
    if (!trimmed) return;
    const gate = resolveHabitShortcut(habits, trimmed);
    const effective = gate.matched ? gate.expandedCommand : trimmed;
    setHabits((prev) => recordVoiceCommandHabit(prev, trimmed));
    onUpdateTelemetry({
      lastCommand: gate.matched ? `${trimmed} → ${effective}` : trimmed,
      confidenceScore: gate.matched ? 0.99 : 0.95,
      voiceLatencyMs: gate.matched ? 24 : 68,
    });
    await onTestVoiceCommand(effective);
  };

  const handleLiveCapture = () => {
    const SpeechCtor =
      typeof window !== 'undefined'
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : undefined;
    if (!SpeechCtor) {
      setMicListError(
        'Web Speech Recognition is unavailable in this browser. Always-on offline wake word requires the native Android APK.',
      );
      return;
    }
    const recognition = new SpeechCtor();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = voice.language;
    setIsCapturing(true);
    onUpdateTelemetry({ state: 'listening' });

    recognition.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      const transcript = last?.[0]?.transcript?.trim() ?? '';
      setIsCapturing(false);
      if (transcript) {
        onUpdateTelemetry({ state: 'processing' });
        void runWithHabitTracking(transcript).finally(() =>
          onUpdateTelemetry({ state: 'idle' }),
        );
      } else {
        onUpdateTelemetry({ state: 'idle' });
      }
    };
    recognition.onerror = (ev) => {
      setIsCapturing(false);
      onUpdateTelemetry({ state: 'error' });
      setMicListError(`Voice capture error: ${ev.error}`);
    };
    recognition.onend = () => setIsCapturing(false);
    try {
      recognition.start();
    } catch {
      setIsCapturing(false);
      onUpdateTelemetry({ state: 'error' });
    }
  };

  const handleAddAbbreviation = (e: React.FormEvent) => {
    e.preventDefault();
    const sc = newShortcut.trim().toLowerCase();
    const ex = newExpanded.trim();
    if (!sc || !ex) return;
    setHabits((prev) => ({
      ...prev,
      abbreviations: [
        { id: `abbr_${Date.now()}`, shortcut: sc, expandedCommand: ex, autoRun: true },
        ...prev.abbreviations,
      ],
    }));
    setNewShortcut('');
    setNewExpanded('');
  };

  // Option 1: Record up to 10s voice sample via MediaRecorder
  const stopRecordingSample = () => {
    if (recTimerRef.current !== null) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // Ignore stop error
    }
    setIsRecordingSample(false);
  };

  const startRecordingSample = async () => {
    setStudioNotice(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setStudioNotice('MediaRecorder audio capture is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
        const url = URL.createObjectURL(blob);
        setRecordedAudioUrl(url);
        const name = profileName.trim() || `Mic Sample ${profiles.length + 1}`;
        setProfiles((prev) => [
          {
            id: `vp_${Date.now()}`,
            name,
            source: 'recorded_sample',
            reference: `${recordSeconds || 1}s captured audio blob`,
            durationSec: recordSeconds || 1,
            formantShiftHz: getVoiceMoodPreset(activeMood).filterFreqHz,
            createdAtIso: new Date().toISOString(),
          },
          ...prev,
        ]);
        setProfileName('');
        setStudioNotice(`Saved voice sample "${name}". Use Play or Audition Mood Filter below.`);
      };

      mediaRecorderRef.current = recorder;
      setRecordSeconds(0);
      setIsRecordingSample(true);
      recorder.start();

      let elapsed = 0;
      recTimerRef.current = window.setInterval(() => {
        elapsed += 1;
        setRecordSeconds(elapsed);
        if (elapsed >= 10) {
          stopRecordingSample();
        }
      }, 1000);
    } catch {
      setStudioNotice('Microphone permission denied for voice sample recording.');
      setIsRecordingSample(false);
    }
  };

  // Client-side Web Audio API formant/pitch preview audition (biquad filter)
  const playWebAudioFormantPreview = () => {
    const mood = getVoiceMoodPreset(activeMood);
    speakNativeOrWeb(sampleText, true, activeMood);
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140 * mood.pitch, ctx.currentTime);
      filter.type = mood.filterType;
      filter.frequency.setValueAtTime(mood.filterFreqHz, ctx.currentTime);
      filter.Q.setValueAtTime(mood.filterQ, ctx.currentTime);
      gain.gain.setValueAtTime(0.03, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.38);
      setTimeout(() => void ctx.close().catch(() => undefined), 600);
    } catch {
      // Ignore Web Audio preview errors
    }
  };

  const handleSaveYouTubePreset = (e: React.FormEvent) => {
    e.preventDefault();
    const link = ytAudioLink.trim();
    if (!link || !isSafeAppUrl(link)) {
      setStudioNotice('Enter a valid https:// YouTube audio link.');
      return;
    }
    const name = profileName.trim() || `YouTube Preset ${profiles.length + 1}`;
    setProfiles((prev) => [
      {
        id: `vp_${Date.now()}`,
        name,
        source: 'youtube_link',
        reference: link,
        formantShiftHz: getVoiceMoodPreset(activeMood).filterFreqHz,
        createdAtIso: new Date().toISOString(),
      },
      ...prev,
    ]);
    setYtAudioLink('');
    setProfileName('');
    setStudioNotice(`Saved YouTube audio preset "${name}".`);
  };

  const handleSaveElevenLabsHook = (e: React.FormEvent) => {
    e.preventDefault();
    const voiceId = elevenLabsVoiceId.trim();
    if (!voiceId) return;
    const name = profileName.trim() || `ElevenLabs ${voiceId.slice(0, 6)}`;
    setProfiles((prev) => [
      {
        id: `vp_${Date.now()}`,
        name,
        source: 'elevenlabs_id',
        reference: voiceId,
        elevenLabsVoiceId: voiceId,
        formantShiftHz: getVoiceMoodPreset(activeMood).filterFreqHz,
        createdAtIso: new Date().toISOString(),
      },
      ...prev,
    ]);
    setElevenLabsVoiceId('');
    setProfileName('');
    setStudioNotice(`Saved ElevenLabs Voice ID hook "${name}". Configure server secret to stream live.`);
  };

  const activeDeviceKind = classifyAudioInputDevice(voice.selectedMicLabel);
  const currentMoodPreset = getVoiceMoodPreset(activeMood);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Voice Center Studio</h1>
          <p className="text-sm text-slate-400">
            Device profiling, voice habit shortcuts, smart gating, dynamic mood synthesis, and voice profile studio.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRequestMicPermission()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-cyan-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
            {micPermission === 'granted' ? 'Mic Permitted' : 'Mic Permission'}
          </button>
          <button
            type="button"
            onClick={handleLiveCapture}
            disabled={isCapturing}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
              isCapturing ? 'bg-emerald-500 text-slate-950' : 'bg-sky-400 hover:bg-sky-300 text-slate-950'
            }`}
          >
            {isCapturing ? <MicOff className="w-4 h-4" aria-hidden="true" /> : <Mic className="w-4 h-4" aria-hidden="true" />}
            {isCapturing ? 'Listening…' : 'Capture Voice'}
          </button>
        </div>
      </div>

      {/* Platform Limitation Note */}
      <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
        <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
        <p>
          <strong>Platform note:</strong> Voice screen-unlock works only in native APK build, not in browser. Continuous listening runs while this tab stays open with microphone permission granted.
        </p>
      </div>

      {/* Two Distinct Tabs */}
      <div role="tablist" aria-label="Voice Center Tabs" className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'advice'}
          onClick={() => setActiveSubTab('advice')}
          className={`px-4 py-3 text-sm font-semibold rounded-xl border transition-colors text-left cursor-pointer ${
            activeSubTab === 'advice'
              ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
              : 'bg-slate-950/70 text-slate-300 border-slate-800 hover:border-slate-700'
          }`}
        >
          Tab A · User Advice &amp; Device Profiling
          <span className="block text-xs font-normal text-slate-400 mt-0.5">
            Active mic detection, voice habits, custom abbreviations &amp; Smart Voice Gating
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'studio'}
          onClick={() => setActiveSubTab('studio')}
          className={`px-4 py-3 text-sm font-semibold rounded-xl border transition-colors text-left cursor-pointer ${
            activeSubTab === 'studio'
              ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
              : 'bg-slate-950/70 text-slate-300 border-slate-800 hover:border-slate-700'
          }`}
        >
          Tab B · AI Voice Synthesis &amp; Persona Studio
          <span className="block text-xs font-normal text-slate-400 mt-0.5">
            5 dynamic voice moods, 10s sample recorder, YouTube link &amp; ElevenLabs Voice ID hook
          </span>
        </button>
      </div>

      {/* TAB A: USER ADVICE & DEVICE PROFILING */}
      {activeSubTab === 'advice' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-6 glass-panel rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Active Input Device Tracker</h2>
              <button
                type="button"
                onClick={() => void enumerateMicrophones()}
                className="inline-flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Detect
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { kind: 'phone_mic', label: 'Phone Mic', icon: Smartphone },
                { kind: 'bluetooth', label: 'Bluetooth', icon: Bluetooth },
                { kind: 'earphone', label: 'Earphone', icon: Headphones },
                { kind: 'external', label: 'External', icon: Radio },
              ].map((d) => {
                const Icon = d.icon;
                const active = activeDeviceKind === d.kind;
                return (
                  <div
                    key={d.kind}
                    className={`p-3 rounded-lg border text-center space-y-1 ${
                      active
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                        : 'bg-slate-950/60 border-slate-800 text-slate-500'
                    }`}
                  >
                    <Icon className="w-4 h-4 mx-auto" aria-hidden="true" />
                    <p className="text-[11px] font-semibold">{d.label}</p>
                  </div>
                );
              })}
            </div>

            <div>
              <label htmlFor="voice-mic-select" className="block text-xs font-medium text-slate-300 mb-1.5">
                Active Audio Input Device
              </label>
              <select
                id="voice-mic-select"
                value={voice.selectedMicId}
                onChange={(e) => {
                  const chosen = telemetry.availableMicrophones.find((m) => m.id === e.target.value);
                  onUpdateVoice({
                    selectedMicId: e.target.value,
                    selectedMicLabel: chosen?.label || 'Phone Microphone',
                  });
                }}
                className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg"
              >
                {telemetry.availableMicrophones.map((mic) => (
                  <option key={mic.id} value={mic.id}>
                    {mic.label}
                  </option>
                ))}
              </select>
              {micListError && <p className="mt-1.5 text-xs text-amber-300">{micListError}</p>}
            </div>

            <div className="flex items-center justify-between gap-4 p-3.5 rounded-lg bg-slate-900/70 border border-slate-800">
              <div>
                <p className="text-sm font-medium text-slate-100">Smart Voice Gating</p>
                <p className="text-xs text-slate-400">
                  Match custom abbreviations &amp; habits directly to routines without extra clarification turns.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={habits.smartGatingEnabled}
                onClick={() =>
                  setHabits((prev) => ({ ...prev, smartGatingEnabled: !prev.smartGatingEnabled }))
                }
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg shrink-0 cursor-pointer ${
                  habits.smartGatingEnabled
                    ? 'bg-emerald-400 text-slate-950'
                    : 'bg-slate-800 text-slate-300 border border-slate-700'
                }`}
              >
                {habits.smartGatingEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="pt-2 border-t border-slate-800/80 space-y-2.5">
              <p className="text-xs font-semibold text-slate-200">Quick Voice Command Test</p>
              <div className="flex flex-wrap gap-1.5">
                {HINGLISH_SAMPLES.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    onClick={() => {
                      setCommandInput(phrase);
                      void runWithHabitTracking(phrase);
                    }}
                    className="px-2.5 py-1 text-[11px] text-cyan-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-md cursor-pointer"
                  >
                    {phrase}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  placeholder='Try shortcut "gm" or any command…'
                  className="flex-1 min-w-0 px-3 py-2 text-sm text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => void runWithHabitTracking(commandInput)}
                  className="px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
                >
                  Run
                </button>
              </div>
            </div>
          </section>

          <section className="lg:col-span-6 glass-panel rounded-xl p-6 space-y-5">
            <h2 className="text-sm font-semibold text-slate-100">
              Custom Abbreviations &amp; Habit Tracker
            </h2>

            <form onSubmit={handleAddAbbreviation} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                value={newShortcut}
                onChange={(e) => setNewShortcut(e.target.value)}
                placeholder='Shortcut (e.g. "work")'
                className="sm:col-span-4 px-3 py-2 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
              />
              <input
                type="text"
                value={newExpanded}
                onChange={(e) => setNewExpanded(e.target.value)}
                placeholder="Full command / routine"
                className="sm:col-span-6 px-3 py-2 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
              />
              <button
                type="submit"
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add
              </button>
            </form>

            <ul className="divide-y divide-slate-800 border border-slate-800 rounded-xl bg-slate-950/60">
              {habits.abbreviations.map((abbr) => (
                <li key={abbr.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="font-mono text-xs font-semibold text-cyan-300">
                      &ldquo;{abbr.shortcut}&rdquo;
                    </span>
                    <p className="text-xs text-slate-300 truncate">{abbr.expandedCommand}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void runWithHabitTracking(abbr.shortcut)}
                      className="px-2 py-1 text-[11px] font-medium text-sky-300 bg-sky-500/15 rounded-md cursor-pointer"
                    >
                      Trigger
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setHabits((prev) => ({
                          ...prev,
                          abbreviations: prev.abbreviations.filter((a) => a.id !== abbr.id),
                        }))
                      }
                      aria-label={`Delete abbreviation ${abbr.shortcut}`}
                      className="p-1 text-slate-400 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            <div className="space-y-2 pt-2 border-t border-slate-800/80">
              <p className="text-xs font-semibold text-slate-200">
                Frequently Used Voice Commands ({habits.commands.length})
              </p>
              {habits.commands.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Run a few voice commands to build your habit profile automatically.
                </p>
              ) : (
                <ul className="space-y-1.5 max-h-48 overflow-y-auto">
                  {habits.commands.slice(0, 8).map((c) => (
                    <li
                      key={c.command}
                      className="flex items-center justify-between gap-2 text-xs px-3 py-1.5 rounded-lg bg-slate-900/70 border border-slate-800"
                    >
                      <span className="text-slate-200 truncate">{c.command}</span>
                      <span className="font-mono text-sky-300 shrink-0 tabular-nums">
                        {c.count}×
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB B: AI VOICE SYNTHESIS & PERSONA STUDIO */}
      {activeSubTab === 'studio' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-6 glass-panel rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Voice Mood Selector</h2>
              <p className="text-xs text-slate-400">
                Dynamically adjusts SpeechSynthesisUtterance pitch, rate, and volume across JARVIS.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {VOICE_MOOD_PRESETS.map((mood) => {
                const selected = activeMood === mood.id;
                return (
                  <button
                    key={mood.id}
                    type="button"
                    data-testid={`voice-mood-${mood.id}`}
                    onClick={() => setActiveMood(mood.id)}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-sky-500/20 border-sky-400/60 text-slate-100'
                        : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <p className="text-xs font-semibold text-sky-300">{mood.label}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">{mood.description}</p>
                    <p className="text-[10px] font-mono text-slate-500 mt-1.5 tabular-nums">
                      pitch {mood.pitch} · rate {mood.rate} · vol {mood.volume}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-800 space-y-2.5">
              <label htmlFor="studio-sample-text" className="block text-xs font-medium text-slate-300">
                Audition Phrase ({currentMoodPreset.label})
              </label>
              <textarea
                id="studio-sample-text"
                rows={2}
                value={sampleText}
                onChange={(e) => setSampleText(e.target.value)}
                className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
              <button
                type="button"
                onClick={playWebAudioFormantPreview}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                <Volume2 className="w-4 h-4" aria-hidden="true" />
                Speak with {currentMoodPreset.label}
              </button>
            </div>
          </section>

          <section className="lg:col-span-6 glass-panel rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Custom Voice Cloner / Sample Importer
              </h2>
              <p className="text-xs text-slate-400">
                Record up to 10s via MediaRecorder, attach a YouTube audio reference, or bind an ElevenLabs Voice ID hook.
              </p>
            </div>

            <input
              type="text"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              placeholder="Profile name (e.g. Jarvis Calm, Mentor Voice)"
              className="w-full px-3 py-2 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
            />

            {/* Option 1: Record Voice Sample */}
            <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-200">Option 1 · Record Voice Sample (max 10s)</p>
                {isRecordingSample && (
                  <span className="font-mono text-xs text-rose-300 tabular-nums">
                    {recordSeconds}s / 10s
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isRecordingSample ? (
                  <button
                    type="button"
                    onClick={stopRecordingSample}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-lg cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5" aria-hidden="true" />
                    Stop Recording
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void startRecordingSample()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-lg cursor-pointer"
                  >
                    <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                    Record Voice Sample
                  </button>
                )}
                {recordedAudioUrl && (
                  <audio controls src={recordedAudioUrl} className="h-8 max-w-full" />
                )}
              </div>
            </div>

            {/* Option 2: YouTube Audio Link */}
            <form
              onSubmit={handleSaveYouTubePreset}
              className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5"
            >
              <label htmlFor="yt-voice-link" className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <Link2 className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                Option 2 · Paste YouTube Audio Link
              </label>
              <div className="flex gap-2">
                <input
                  id="yt-voice-link"
                  type="url"
                  value={ytAudioLink}
                  onChange={(e) => setYtAudioLink(e.target.value)}
                  placeholder="https://youtube.com/watch?v=..."
                  className="flex-1 min-w-0 px-3 py-2 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 text-xs font-semibold text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
                >
                  Import
                </button>
              </div>
            </form>

            {/* ElevenLabs Voice ID Integration Hook */}
            <form
              onSubmit={handleSaveElevenLabsHook}
              className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5"
            >
              <label htmlFor="elevenlabs-voice-id" className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <Wand2 className="w-3.5 h-3.5 text-violet-400" aria-hidden="true" />
                ElevenLabs Voice ID Hook (profile ID only)
              </label>
              <div className="flex gap-2">
                <input
                  id="elevenlabs-voice-id"
                  type="text"
                  value={elevenLabsVoiceId}
                  onChange={(e) => setElevenLabsVoiceId(e.target.value)}
                  placeholder="e.g. 21m00Tcm4TlvDq8ikWAM"
                  className="flex-1 min-w-0 px-3 py-2 text-xs font-mono text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 text-xs font-semibold text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
                >
                  Save ID
                </button>
              </div>
              <p className="text-[11px] text-slate-400">
                Client-side Web Audio biquad formant filter previews profiles locally. Keep any external synthesis API keys in server Secrets only.
              </p>
            </form>

            {studioNotice && <p className="text-xs text-sky-300">{studioNotice}</p>}

            {profiles.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <p className="text-xs font-semibold text-slate-200">Saved Voice Profiles</p>
                <ul className="space-y-2">
                  {profiles.map((p) => (
                    <li
                      key={p.id}
                      className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-100 truncate">{p.name}</p>
                        <p className="text-[11px] text-slate-400 truncate">
                          {p.source.replace('_', ' ')} · {p.formantShiftHz}Hz filter
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={playWebAudioFormantPreview}
                          aria-label={`Audition ${p.name}`}
                          className="p-1.5 text-sky-300 hover:bg-slate-800 rounded-md cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setProfiles((prev) => prev.filter((x) => x.id !== p.id))}
                          aria-label={`Delete voice profile ${p.name}`}
                          className="p-1.5 text-slate-400 hover:text-rose-300 hover:bg-slate-800 rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
