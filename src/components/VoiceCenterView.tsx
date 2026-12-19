import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bluetooth,
  Brain,
  Check,
  Dna,
  ExternalLink,
  Headphones,
  Heart,
  Link2,
  Lock,
  Mic,
  MicOff,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  Rocket,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { speakNativeOrWeb } from '../lib/nativeBridge';
import type { VoiceSettings, VoiceTelemetry } from '../types/jarvis';
import { isSafeAppUrl } from '../utils/appCentre';
import {
  VOICE_MOOD_PRESETS,
  applyActivePersonaSelection,
  classifyAudioInputDevice,
  deriveVoiceDnaFromMetrics,
  getVoiceMoodPreset,
  loadNeuralVoiceDnaProfile,
  loadOwnerAuthConfig,
  loadSavedVoiceSamples,
  loadVoiceHabitStore,
  loadVoiceTtsConfig,
  recordVoiceCommandHabit,
  resolveHabitShortcut,
  saveNeuralVoiceDnaProfile,
  saveOwnerAuthConfig,
  saveVoiceHabitStore,
  saveVoiceSamples,
  saveVoiceTtsConfig,
  verifyOwnerAuthorization,
  type NeuralVoiceDnaProfile,
  type OwnerVoiceAuthConfig,
  type SavedVoiceSample,
  type VoiceHabitStore,
  type VoiceMoodId,
  type VoiceTtsConfig,
} from '../utils/voicePersona';
import {
  VOICE_ENGINES_COMPAT,
  buildSubPresetDirective,
  loadCustomVoiceProfiles,
  saveCustomVoiceProfiles,
  saveSelectedSubPresetId,
  saveUnifiedVoiceProfile,
  type CustomVoiceProfile,
  type VoiceSubPreset,
} from '../utils/v4Experience';
import { VoiceDictationButton } from './VoiceDictationButton';
import { VoicePresetBottomSheet } from './VoicePresetBottomSheet';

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

const PERSONA_ICONS = {
  heart: Heart,
  users: Users,
  rocket: Rocket,
  sparkles: Sparkles,
  brain: Brain,
  dna: Dna,
};

const WAVEFORM_BARS = 24;

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read audio file'));
    reader.readAsDataURL(blob);
  });
}

async function analyzeAudioBlobForDna(
  source: Blob | ArrayBuffer,
  sourceName: string,
): Promise<NeuralVoiceDnaProfile | null> {
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;
  if (!AudioCtx) return null;
  let ctx: AudioContext | null = null;
  try {
    const buffer = source instanceof ArrayBuffer ? source.slice(0) : await source.arrayBuffer();
    ctx = new AudioCtx();
    const decoded = await ctx.decodeAudioData(buffer);
    const data = decoded.getChannelData(0);
    if (!data || data.length === 0) return null;
    let sumSq = 0;
    let zeroCrossings = 0;
    const step = Math.max(1, Math.floor(data.length / 40_000));
    let count = 0;
    let prev = data[0] ?? 0;
    for (let i = 0; i < data.length; i += step) {
      const sample = data[i] ?? 0;
      sumSq += sample * sample;
      if ((sample >= 0 && prev < 0) || (sample < 0 && prev >= 0)) {
        zeroCrossings += 1;
      }
      prev = sample;
      count += 1;
    }
    const avgRms = Math.sqrt(sumSq / Math.max(1, count));
    const zeroCrossingRate = zeroCrossings / Math.max(1, count);
    return deriveVoiceDnaFromMetrics({
      sourceName,
      durationSec: decoded.duration || 1,
      avgRms,
      zeroCrossingRate,
    });
  } catch {
    return null;
  } finally {
    if (ctx) {
      void ctx.close().catch(() => undefined);
    }
  }
}

async function dataUrlToArrayBuffer(dataUrl: string): Promise<ArrayBuffer> {
  const resp = await fetch(dataUrl);
  return resp.arrayBuffer();
}

export function VoiceCenterView({
  voice,
  telemetry,
  onUpdateVoice,
  onUpdateTelemetry,
  onTestVoiceCommand,
}: VoiceCenterViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<'studio' | 'habits'>('studio');
  const [micListError, setMicListError] = useState<string | null>(null);
  const [micPermission, setMicPermission] = useState<'unknown' | 'granted' | 'denied' | 'unsupported'>('unknown');
  const [isCapturing, setIsCapturing] = useState(false);

  // Audio Console Waveform state (real AnalyserNode when recording, pulse when speaking preview)
  const [waveformLevels, setWaveformLevels] = useState<number[]>(() =>
    Array.from({ length: WAVEFORM_BARS }, () => 0.14),
  );
  const [isSpeakingPreview, setIsSpeakingPreview] = useState(false);

  // Real Browser TTS Config & Voices
  const [ttsConfig, setTtsConfig] = useState<VoiceTtsConfig>(() => loadVoiceTtsConfig());
  const [dnaProfile, setDnaProfile] = useState<NeuralVoiceDnaProfile | null>(() =>
    loadNeuralVoiceDnaProfile(),
  );
  const [browserVoices, setBrowserVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [sampleText, setSampleText] = useState(
    () => getVoiceMoodPreset(loadVoiceTtsConfig().personaId).samplePhrase,
  );

  // Custom Voice Lab (honest local samples + real acoustic RMS/ZCR DNA calibration + YouTube reference links)
  const [samples, setSamples] = useState<SavedVoiceSample[]>(() => loadSavedVoiceSamples());
  const [sampleName, setSampleName] = useState('');
  const [ytReferenceUrl, setYtReferenceUrl] = useState('');
  const [isRecordingSample, setIsRecordingSample] = useState(false);
  const [isAnalyzingDnaId, setIsAnalyzingDnaId] = useState<string | null>(null);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [studioNotice, setStudioNotice] = useState<string | null>(null);

  // V4 Bottom-sheet Voice Studio Popups + Authorized Custom Voice Profiles
  const [presetSheetMode, setPresetSheetMode] = useState<'girlfriend' | 'bestie' | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [customProfiles, setCustomProfiles] = useState<CustomVoiceProfile[]>(() =>
    loadCustomVoiceProfiles(),
  );

  // User Input & Habits
  const [habits, setHabits] = useState<VoiceHabitStore>(() => loadVoiceHabitStore());
  const [newShortcut, setNewShortcut] = useState('');
  const [newExpanded, setNewExpanded] = useState('');
  const [editingAbbrId, setEditingAbbrId] = useState<string | null>(null);
  const [editShortcut, setEditShortcut] = useState('');
  const [editExpanded, setEditExpanded] = useState('');
  const [commandInput, setCommandInput] = useState('Jarvis aaj ke tasks batao');

  // Owner Voice Authorization (honest local passphrase + PIN)
  const [ownerAuth, setOwnerAuth] = useState<OwnerVoiceAuthConfig>(() => loadOwnerAuthConfig());
  const [authTestInput, setAuthTestInput] = useState('');
  const [authTestResult, setAuthTestResult] = useState<string | null>(null);

  // Refs for cursor-aware dictation insertion
  const sampleTextRef = useRef<HTMLTextAreaElement | null>(null);
  const sampleNameRef = useRef<HTMLInputElement | null>(null);
  const ytRefInputRef = useRef<HTMLInputElement | null>(null);
  const commandInputRef = useRef<HTMLInputElement | null>(null);
  const newShortcutRef = useRef<HTMLInputElement | null>(null);
  const newExpandedRef = useRef<HTMLInputElement | null>(null);
  const passphraseRef = useRef<HTMLInputElement | null>(null);
  const authTestRef = useRef<HTMLInputElement | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const onUpdateTelemetryRef = useRef(onUpdateTelemetry);
  onUpdateTelemetryRef.current = onUpdateTelemetry;

  useEffect(() => {
    saveVoiceTtsConfig(ttsConfig);
  }, [ttsConfig]);

  useEffect(() => {
    saveVoiceHabitStore(habits);
  }, [habits]);

  useEffect(() => {
    saveOwnerAuthConfig(ownerAuth);
  }, [ownerAuth]);

  // Load real browser SpeechSynthesis voices
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const syncVoices = () => {
      const list = window.speechSynthesis.getVoices();
      setBrowserVoices(list);
    };
    syncVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
    };
  }, []);

  // Track real TTS speaking state for waveform visual pulse
  useEffect(() => {
    const onTtsState = (e: Event) => {
      const speaking = Boolean((e as CustomEvent<{ speaking?: boolean }>).detail?.speaking);
      setIsSpeakingPreview(speaking);
    };
    const onPersonaSync = () => {
      const next = loadVoiceTtsConfig();
      setTtsConfig((prev) =>
        prev.personaId === next.personaId &&
        prev.pitch === next.pitch &&
        prev.rate === next.rate &&
        prev.volume === next.volume &&
        prev.voiceName === next.voiceName
          ? prev
          : next,
      );
      setDnaProfile(loadNeuralVoiceDnaProfile());
    };
    window.addEventListener('jarvis-tts-state', onTtsState);
    window.addEventListener('jarvis-persona-changed', onPersonaSync);
    window.addEventListener('storage', onPersonaSync);
    return () => {
      window.removeEventListener('jarvis-tts-state', onTtsState);
      window.removeEventListener('jarvis-persona-changed', onPersonaSync);
      window.removeEventListener('storage', onPersonaSync);
    };
  }, []);

  // Visual waveform animation during speech preview (not recording)
  useEffect(() => {
    if (isRecordingSample) return;
    if (!isSpeakingPreview && !isCapturing) {
      setWaveformLevels(Array.from({ length: WAVEFORM_BARS }, () => 0.14));
      return;
    }
    const id = window.setInterval(() => {
      setWaveformLevels((prev) =>
        prev.map((_, idx) => {
          const centerWeight = 1 - Math.abs(idx - (WAVEFORM_BARS - 1) / 2) / (WAVEFORM_BARS / 1.4);
          return Math.max(0.18, Math.min(1, 0.25 + Math.random() * 0.72 * centerWeight));
        }),
      );
    }, 110);
    return () => window.clearInterval(id);
  }, [isSpeakingPreview, isCapturing, isRecordingSample]);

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
      setMicListError('Unable to list hardware microphones in this browser.');
    }
  }, []);

  useEffect(() => {
    void enumerateMicrophones();
  }, [enumerateMicrophones]);

  useEffect(() => {
    return () => {
      if (recTimerRef.current !== null) window.clearInterval(recTimerRef.current);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (audioCtxRef.current) void audioCtxRef.current.close().catch(() => undefined);
    };
  }, []);

  const persistSamples = (next: SavedVoiceSample[]) => {
    setSamples(next);
    const fullSaved = saveVoiceSamples(next);
    if (!fullSaved) {
      setStudioNotice('Local storage nearly full. Metadata kept; very large audio blobs were skipped.');
    }
  };

  const handleRequestMicPermission = async () => {
    setMicListError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicPermission('unsupported');
      setMicListError('Microphone API unavailable in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicPermission('granted');
      await enumerateMicrophones();
    } catch {
      setMicPermission('denied');
      setMicListError('Microphone permission denied. Allow mic access in browser settings.');
    }
  };

  const handleSelectPersona = (personaId: VoiceMoodId) => {
    const nextCfg = applyActivePersonaSelection(personaId);
    const preset = getVoiceMoodPreset(personaId);
    setTtsConfig(nextCfg);
    setSampleText(preset.samplePhrase);
    saveUnifiedVoiceProfile({
      profileId: `unified_${personaId}`,
      personaId,
      displayName: preset.label,
      ttsEngine: 'browser_speech',
      voiceId: nextCfg.voiceName,
      language: voice.language === 'hi-IN' ? 'hi-IN' : preset.langHint === 'en-US' ? 'en-US' : 'en-IN',
      speed: nextCfg.rate,
      pitch: nextCfg.pitch,
      volume: nextCfg.volume,
      expressiveness: 0.72,
      personalityInstructions: preset.systemDirective,
      vocabularyStyle: preset.tagline,
      responseStyle: preset.label,
      memoryPreferences: 'Keep active conversation context.',
      aiGeneratedDisclosure: true,
      updatedAtIso: new Date().toISOString(),
    });
    if (personaId === 'girlfriend' || personaId === 'bestie') {
      setPresetSheetMode(personaId);
    }
  };

  const handlePreviewSubPreset = (
    preset: VoiceSubPreset,
    customRate: number,
    customExpressiveness: number,
  ) => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    const nextCfg: VoiceTtsConfig = {
      ...ttsConfig,
      personaId: preset.modeId,
      voiceName: '',
      pitch: Number(Math.max(0.75, Math.min(1.4, preset.pitch + (customExpressiveness - 0.7) * 0.12)).toFixed(2)),
      rate: customRate,
      volume: ttsConfig.volume,
    };
    saveVoiceTtsConfig(nextCfg);
    speakNativeOrWeb(preset.samplePhrase, true, preset.modeId);
  };

  const handleSaveSubPreset = (
    preset: VoiceSubPreset,
    customRate: number,
    customExpressiveness: number,
  ) => {
    saveSelectedSubPresetId(preset.modeId, preset.id);
    const calibratedPitch = Number(
      Math.max(0.75, Math.min(1.4, preset.pitch + (customExpressiveness - 0.7) * 0.12)).toFixed(2),
    );
    const nextCfg: VoiceTtsConfig = {
      personaId: preset.modeId,
      voiceName: '',
      pitch: calibratedPitch,
      rate: customRate,
      volume: ttsConfig.volume,
    };
    saveVoiceTtsConfig(nextCfg);
    setTtsConfig(nextCfg);
    setSampleText(preset.samplePhrase);
    saveUnifiedVoiceProfile({
      profileId: `unified_${preset.id}`,
      personaId: preset.modeId,
      subPresetId: preset.id,
      displayName: `${preset.modeId === 'girlfriend' ? 'Girlfriend' : 'Bestie'} · ${preset.name}`,
      ttsEngine: 'browser_speech',
      voiceId: '',
      language: 'en-IN',
      speed: customRate,
      pitch: calibratedPitch,
      volume: ttsConfig.volume,
      expressiveness: customExpressiveness,
      personalityInstructions: buildSubPresetDirective(preset),
      vocabularyStyle: preset.vocabularyHints.join(', '),
      responseStyle: preset.name,
      memoryPreferences: 'Remember active companion tone across sessions.',
      aiGeneratedDisclosure: true,
      updatedAtIso: new Date().toISOString(),
    });
    setStudioNotice(`Activated "${preset.name}" (${preset.modeId === 'girlfriend' ? 'Sweet Companion' : 'Bestie'} AI-generated profile).`);
    setPresetSheetMode(null);
  };

  const handleActivateCustomProfile = (cp: CustomVoiceProfile) => {
    const nextCfg: VoiceTtsConfig = {
      personaId: 'neural_dna',
      voiceName: ttsConfig.voiceName,
      pitch: cp.pitch,
      rate: cp.rate,
      volume: cp.volume,
    };
    saveVoiceTtsConfig(nextCfg);
    setTtsConfig(nextCfg);
    saveUnifiedVoiceProfile({
      profileId: cp.id,
      personaId: 'neural_dna',
      customProfileId: cp.id,
      displayName: cp.displayName,
      ttsEngine: cp.engine,
      voiceId: ttsConfig.voiceName,
      language: voice.language === 'hi-IN' ? 'hi-IN' : 'en-IN',
      speed: cp.rate,
      pitch: cp.pitch,
      volume: cp.volume,
      expressiveness: 0.72,
      personalityInstructions: getVoiceMoodPreset('neural_dna').systemDirective,
      vocabularyStyle: 'Personal calibrated acoustic cadence',
      responseStyle: cp.displayName,
      memoryPreferences: 'Local private profile.',
      aiGeneratedDisclosure: true,
      updatedAtIso: new Date().toISOString(),
    });
    setStudioNotice(`Activated authorized profile "${cp.displayName}".`);
  };

  const handleDeleteCustomProfile = (id: string) => {
    const next = customProfiles.filter((p) => p.id !== id);
    setCustomProfiles(next);
    saveCustomVoiceProfiles(next);
    setStudioNotice('Deleted custom voice profile from local storage.');
  };

  const handleAnalyzeSampleDna = async (item: SavedVoiceSample) => {
    if (!item.dataUrl) return;
    setIsAnalyzingDnaId(item.id);
    setStudioNotice(null);
    try {
      const buf = await dataUrlToArrayBuffer(item.dataUrl);
      const profile = await analyzeAudioBlobForDna(buf, item.name);
      if (!profile) {
        setStudioNotice('Could not decode audio metrics in this browser.');
        return;
      }
      saveNeuralVoiceDnaProfile(profile);
      setDnaProfile(profile);
      const updatedSamples = samples.map((s) =>
        s.id === item.id
          ? {
              ...s,
              durationSec: s.durationSec ?? Math.max(1, Math.round(profile.durationSec)),
              dnaPitchHint: profile.suggestedPitch,
              dnaRateHint: profile.suggestedRate,
              dnaRms: profile.avgRms,
            }
          : s,
      );
      persistSamples(updatedSamples);
      const nextCfg = applyActivePersonaSelection('neural_dna');
      setTtsConfig(nextCfg);
      setSampleText(getVoiceMoodPreset('neural_dna').samplePhrase);
      if (consentChecked) {
        const newProfile: CustomVoiceProfile = {
          id: `cvp_${Date.now()}`,
          displayName: item.name,
          consentConfirmed: true,
          consentNote: 'Confirmed own voice or explicit permission.',
          source: item.source === 'recorded' ? 'recorded' : 'uploaded',
          mimeType: item.mimeType,
          durationSec: Math.max(1, Math.round(profile.durationSec)),
          pitch: profile.suggestedPitch,
          rate: profile.suggestedRate,
          volume: profile.suggestedVolume,
          rms: profile.avgRms,
          zcr: profile.zeroCrossingRate,
          engine: 'browser_speech',
          createdAtIso: new Date().toISOString(),
        };
        const updatedProfiles = [newProfile, ...customProfiles];
        setCustomProfiles(updatedProfiles);
        saveCustomVoiceProfiles(updatedProfiles);
      }
      setStudioNotice(
        `Applied Neural Voice DNA from "${item.name}" → Pitch ${profile.suggestedPitch.toFixed(2)}, Rate ${profile.suggestedRate.toFixed(2)}×, Volume ${Math.round(profile.suggestedVolume * 100)}%.`,
      );
    } catch {
      setStudioNotice('Unable to analyze audio clip locally.');
    } finally {
      setIsAnalyzingDnaId(null);
    }
  };

  const handleAuditionVoice = () => {
    saveVoiceTtsConfig(ttsConfig);
    speakNativeOrWeb(sampleText, true, ttsConfig.personaId);
  };

  const stopRecordingSample = () => {
    if (recTimerRef.current !== null) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // Ignore stop errors
    }
    setIsRecordingSample(false);
  };

  const startRecordingSample = async () => {
    setStudioNotice(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setStudioNotice('Audio recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      let durationElapsed = 0;

      // Real AnalyserNode waveform during recording
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const draw = () => {
          analyser.getByteFrequencyData(data);
          const next = Array.from({ length: WAVEFORM_BARS }, (_, idx) => {
            const bin = data[idx % data.length] ?? 0;
            return Math.max(0.12, bin / 255);
          });
          setWaveformLevels(next);
          rafRef.current = window.requestAnimationFrame(draw);
        };
        rafRef.current = window.requestAnimationFrame(draw);
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const name = sampleName.trim() || `Recorded Sample ${samples.length + 1}`;
        try {
          const dataUrl = await blobToDataUrl(blob);
          const entry: SavedVoiceSample = {
            id: `vs_${Date.now()}`,
            name,
            source: 'recorded',
            dataUrl,
            mimeType: blob.type || 'audio/webm',
            durationSec: Math.max(1, durationElapsed),
            createdAtIso: new Date().toISOString(),
          };
          persistSamples([entry, ...samples]);
          setSampleName('');
          setStudioNotice(`Saved "${name}" (${entry.durationSec}s) locally for playback.`);
        } catch {
          setStudioNotice('Could not save recorded audio locally.');
        }
      };

      mediaRecorderRef.current = recorder;
      setRecordSeconds(0);
      setIsRecordingSample(true);
      recorder.start();

      recTimerRef.current = window.setInterval(() => {
        durationElapsed += 1;
        setRecordSeconds(durationElapsed);
        if (durationElapsed >= 15) {
          stopRecordingSample();
        }
      }, 1000);
    } catch {
      setStudioNotice('Microphone permission denied for sample recording.');
      setIsRecordingSample(false);
    }
  };

  const handleUploadAudioFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setStudioNotice(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2_500_000) {
      setStudioNotice('File too large for local browser storage (max ~2.5 MB).');
      return;
    }
    try {
      const dataUrl = await blobToDataUrl(file);
      const name = sampleName.trim() || file.name.replace(/\.[^.]+$/, '');
      const entry: SavedVoiceSample = {
        id: `vs_${Date.now()}`,
        name,
        source: 'uploaded',
        dataUrl,
        mimeType: file.type || 'audio/mpeg',
        createdAtIso: new Date().toISOString(),
      };
      persistSamples([entry, ...samples]);
      setSampleName('');
      setStudioNotice(`Uploaded "${name}" locally for playback.`);
    } catch {
      setStudioNotice('Could not read audio file.');
    }
  };

  const handleSaveYouTubeReference = (e: React.FormEvent) => {
    e.preventDefault();
    const url = ytReferenceUrl.trim();
    if (!url || !isSafeAppUrl(url)) {
      setStudioNotice('Enter a valid https:// YouTube URL.');
      return;
    }
    const name = sampleName.trim() || `YouTube Ref ${samples.length + 1}`;
    const entry: SavedVoiceSample = {
      id: `vs_${Date.now()}`,
      name,
      source: 'youtube_reference',
      referenceUrl: url,
      createdAtIso: new Date().toISOString(),
    };
    persistSamples([entry, ...samples]);
    setYtReferenceUrl('');
    setSampleName('');
    setStudioNotice(`Saved reference link "${name}".`);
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
      setMicListError('Web Speech Recognition is unavailable in this browser.');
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
        setCommandInput(transcript);
        onUpdateTelemetry({ state: 'idle' });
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

  const handleSaveEditAbbr = (id: string) => {
    const sc = editShortcut.trim().toLowerCase();
    const ex = editExpanded.trim();
    if (!sc || !ex) return;
    setHabits((prev) => ({
      ...prev,
      abbreviations: prev.abbreviations.map((a) =>
        a.id === id ? { ...a, shortcut: sc, expandedCommand: ex } : a,
      ),
    }));
    setEditingAbbrId(null);
  };

  const handleVerifyOwnerTest = () => {
    const res = verifyOwnerAuthorization(authTestInput, ownerAuth);
    if (res.ok) {
      setAuthTestResult(
        res.method ? `Authorized via ${res.method}.` : 'Authorization disabled (always allowed).',
      );
    } else {
      setAuthTestResult('Passphrase or PIN did not match.');
    }
  };

  const activeDeviceKind = classifyAudioInputDevice(voice.selectedMicLabel);
  const currentMoodPreset = getVoiceMoodPreset(ttsConfig.personaId);
  const heroActive = isRecordingSample || isSpeakingPreview || isCapturing;

  return (
    <div className="space-y-6">
      {/* Futuristic Audio Console Hero */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 overflow-hidden relative">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5 min-w-0">
            {/* Holographic Voice Core */}
            <div className="relative w-24 h-24 shrink-0 flex items-center justify-center mx-auto sm:mx-0">
              <div
                className={`absolute inset-0 rounded-full border border-sky-400/35 ${
                  heroActive ? 'animate-spin' : ''
                }`}
                style={{ animationDuration: '9s' }}
              />
              <div
                className={`absolute inset-2 rounded-full border border-dashed border-cyan-300/45 ${
                  heroActive ? 'animate-ping' : ''
                }`}
                style={{ animationDuration: '2.2s' }}
              />
              <button
                type="button"
                onClick={handleLiveCapture}
                aria-label="Capture voice command into test box"
                className={`relative w-16 h-16 rounded-full flex items-center justify-center border transition-transform cursor-pointer ${
                  heroActive
                    ? 'bg-cyan-400/25 border-cyan-300 shadow-[0_0_28px_rgba(34,211,238,0.55)] scale-105'
                    : 'bg-sky-500/15 border-sky-400/60 shadow-[0_0_20px_rgba(56,189,248,0.3)] hover:scale-105'
                }`}
              >
                {isCapturing || isRecordingSample ? (
                  <MicOff className="w-6 h-6 text-cyan-200" aria-hidden="true" />
                ) : (
                  <Mic className="w-6 h-6 text-sky-300" aria-hidden="true" />
                )}
              </button>
            </div>

            <div className="space-y-2 min-w-0 text-center sm:text-left">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-100 tracking-tight">
                Voice Center Studio
              </h1>
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs">
                <span className="px-2.5 py-1 rounded-md bg-sky-500/15 text-sky-200 border border-sky-400/30 font-medium">
                  {currentMoodPreset.label}
                </span>
                <span className="px-2.5 py-1 rounded-md bg-slate-900/90 text-slate-300 border border-slate-700 font-mono tabular-nums">
                  P {ttsConfig.pitch.toFixed(2)} · R {ttsConfig.rate.toFixed(2)} · V {Math.round(ttsConfig.volume * 100)}%
                </span>
                <span
                  className={`px-2.5 py-1 rounded-md border font-medium ${
                    ownerAuth.enabled
                      ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30'
                      : 'bg-slate-900/90 text-slate-400 border-slate-700'
                  }`}
                >
                  Auth: {ownerAuth.enabled ? 'Passphrase ON' : 'Off'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-stretch sm:items-end gap-3 shrink-0">
            {/* Live Reactive Waveform */}
            <div
              aria-label="Audio level waveform"
              className="h-12 flex items-center justify-center sm:justify-end gap-1 px-3 py-2 rounded-xl bg-slate-950/80 border border-slate-800/90"
            >
              {waveformLevels.map((lvl, idx) => (
                <span
                  key={idx}
                  className={`w-1 rounded-full transition-all duration-100 ${
                    isRecordingSample
                      ? 'bg-rose-400'
                      : isSpeakingPreview || isCapturing
                        ? 'bg-cyan-300'
                        : 'bg-sky-500/45'
                  }`}
                  style={{ height: `${Math.round(lvl * 32)}px` }}
                />
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-center sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => void handleRequestMicPermission()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-cyan-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
                {micPermission === 'granted' ? 'Mic Ready' : 'Allow Mic'}
              </button>
              <button
                type="button"
                onClick={handleAuditionVoice}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                Audition Voice
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Two Compact Segmented Tabs */}
      <div
        role="tablist"
        aria-label="Voice Center Tabs"
        className="inline-grid grid-cols-2 w-full sm:w-auto p-1 rounded-xl bg-slate-950/80 border border-slate-800 gap-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'studio'}
          onClick={() => setActiveSubTab('studio')}
          className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
            activeSubTab === 'studio'
              ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          AI Voice &amp; Persona Studio
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'habits'}
          onClick={() => setActiveSubTab('habits')}
          className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
            activeSubTab === 'habits'
              ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          User Input &amp; Habits
        </button>
      </div>

      {/* TAB 1: AI VOICE & PERSONA STUDIO */}
      {activeSubTab === 'studio' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Persona Grid + Real Browser Voice Sliders */}
          <section className="lg:col-span-6 glass-panel rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Persona Matrix</h2>
              <span className="text-[11px] font-mono text-cyan-300">
                {VOICE_MOOD_PRESETS.length} profiles synced
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {VOICE_MOOD_PRESETS.map((mood) => {
                const resolvedMood = mood.id === 'neural_dna' ? getVoiceMoodPreset('neural_dna') : mood;
                const selected = ttsConfig.personaId === mood.id;
                const Icon = PERSONA_ICONS[mood.iconKey];
                const genderBadge =
                  mood.gender === 'female'
                    ? 'Female'
                    : mood.gender === 'male'
                      ? 'Male'
                      : 'DNA Auto';
                return (
                  <button
                    key={mood.id}
                    type="button"
                    data-testid={`voice-mood-${mood.id}`}
                    onClick={() => handleSelectPersona(mood.id)}
                    className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                      selected
                        ? 'bg-sky-500/18 border-cyan-300/70 text-slate-100 shadow-[0_0_16px_rgba(34,211,238,0.2)]'
                        : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-200 min-w-0">
                        <span aria-hidden="true">{mood.emoji}</span>
                        <Icon className="w-3.5 h-3.5 text-cyan-300 shrink-0" aria-hidden="true" />
                        <span className="truncate">{mood.label}</span>
                      </span>
                      {selected && <span className="w-2 h-2 rounded-full bg-cyan-300 shrink-0" aria-hidden="true" />}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">{resolvedMood.tagline}</p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-2 text-[10px] font-mono tabular-nums text-slate-400">
                      <span
                        className={`px-1.5 py-0.5 rounded border ${
                          mood.gender === 'female'
                            ? 'bg-rose-500/10 border-rose-400/30 text-rose-200'
                            : mood.gender === 'male'
                              ? 'bg-sky-500/10 border-sky-400/30 text-sky-200'
                              : 'bg-violet-500/10 border-violet-400/30 text-violet-200'
                        }`}
                      >
                        {genderBadge}
                      </span>
                      <span>P {resolvedMood.pitch.toFixed(2)}</span>
                      <span>·</span>
                      <span>R {resolvedMood.rate.toFixed(2)}×</span>
                      <span>·</span>
                      <span>V {Math.round(resolvedMood.volume * 100)}%</span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                data-testid="open-girlfriend-studio-btn"
                onClick={() => setPresetSheetMode('girlfriend')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-200 bg-rose-500/12 hover:bg-rose-500/20 border border-rose-400/35 rounded-xl cursor-pointer min-h-[40px]"
              >
                <Heart className="w-3.5 h-3.5" aria-hidden="true" />
                Sweet Companion Presets
              </button>
              <button
                type="button"
                data-testid="open-bestie-studio-btn"
                onClick={() => setPresetSheetMode('bestie')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-cyan-200 bg-cyan-500/12 hover:bg-cyan-500/20 border border-cyan-400/35 rounded-xl cursor-pointer min-h-[40px]"
              >
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                Bestie Presets
              </button>
            </div>

            {/* Real Browser Voice Selector + Pitch / Rate / Volume */}
            <div className="pt-4 border-t border-slate-800 space-y-4">
              <div>
                <label htmlFor="browser-voice-select" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Browser SpeechSynthesis Voice
                </label>
                <select
                  id="browser-voice-select"
                  value={ttsConfig.voiceName}
                  onChange={(e) => setTtsConfig((prev) => ({ ...prev, voiceName: e.target.value }))}
                  className="w-full px-3 py-2 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
                >
                  <option value="">System Default Voice</option>
                  {browserVoices.map((v) => (
                    <option key={`${v.name}-${v.lang}`} value={v.name}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label className="space-y-1.5 text-xs text-slate-300">
                  <span className="flex items-center justify-between">
                    <span>Pitch</span>
                    <span className="font-mono text-sky-300 tabular-nums">{ttsConfig.pitch.toFixed(2)}</span>
                  </span>
                  <input
                    type="range"
                    min={0.5}
                    max={1.8}
                    step={0.02}
                    value={ttsConfig.pitch}
                    onChange={(e) => setTtsConfig((prev) => ({ ...prev, pitch: Number(e.target.value) }))}
                    className="w-full accent-sky-400 cursor-pointer"
                  />
                </label>
                <label className="space-y-1.5 text-xs text-slate-300">
                  <span className="flex items-center justify-between">
                    <span>Speed</span>
                    <span className="font-mono text-sky-300 tabular-nums">{ttsConfig.rate.toFixed(2)}×</span>
                  </span>
                  <input
                    type="range"
                    min={0.6}
                    max={1.6}
                    step={0.02}
                    value={ttsConfig.rate}
                    onChange={(e) => setTtsConfig((prev) => ({ ...prev, rate: Number(e.target.value) }))}
                    className="w-full accent-cyan-400 cursor-pointer"
                  />
                </label>
                <label className="space-y-1.5 text-xs text-slate-300">
                  <span className="flex items-center justify-between">
                    <span>Volume</span>
                    <span className="font-mono text-sky-300 tabular-nums">{Math.round(ttsConfig.volume * 100)}%</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={ttsConfig.volume}
                    onChange={(e) => setTtsConfig((prev) => ({ ...prev, volume: Number(e.target.value) }))}
                    className="w-full accent-emerald-400 cursor-pointer"
                  />
                </label>
              </div>
            </div>

            {/* Audition Phrase with VoiceDictationButton */}
            <div className="pt-4 border-t border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="studio-sample-text" className="text-xs font-medium text-slate-300">
                  Audition Phrase
                </label>
                <VoiceDictationButton
                  value={sampleText}
                  onChangeValue={setSampleText}
                  inputRef={sampleTextRef}
                  lang={voice.language}
                  size="xs"
                  label="Dictate audition phrase"
                />
              </div>
              <textarea
                ref={sampleTextRef}
                id="studio-sample-text"
                rows={2}
                value={sampleText}
                onChange={(e) => setSampleText(e.target.value)}
                className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
              <button
                type="button"
                onClick={handleAuditionVoice}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                <Volume2 className="w-4 h-4" aria-hidden="true" />
                Audition Voice
              </button>
            </div>
          </section>

          {/* Right: Honest Custom Voice Lab */}
          <section className="lg:col-span-6 glass-panel rounded-xl p-5 sm:p-6 space-y-5">
            <h2 className="text-sm font-semibold text-slate-100">Custom Voice Lab</h2>

            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
              <p>
                Local neural voice cloning (Coqui XTTS-v2 / F5-TTS) is <strong>not connected</strong> inside a browser-only session; a separate local Python/GPU server is required. Samples stay private locally and drive real acoustic tuning (RMS energy, zero-crossing rate, duration) for your <strong>Neural Voice DNA</strong> profile.
              </p>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-900/75 border border-slate-700/80 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={consentChecked}
                onChange={(e) => setConsentChecked(e.target.checked)}
                className="mt-0.5 accent-cyan-400"
              />
              <span>
                I confirm this recording is my own voice or I have <strong>explicit permission</strong> from the speaker. Do not clone celebrities or unauthorized voices.
              </span>
            </label>

            {customProfiles.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-200">
                  Authorized Custom Profiles ({customProfiles.length})
                </p>
                <ul className="space-y-2">
                  {customProfiles.map((cp) => (
                    <li
                      key={cp.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-white truncate">{cp.displayName}</p>
                        <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                          P {cp.pitch.toFixed(2)} · R {cp.rate.toFixed(2)}× · Consent Verified
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => speakNativeOrWeb(`Testing authorized voice profile ${cp.displayName}.`, true, 'neural_dna')}
                          className="px-2.5 py-1 text-[11px] text-cyan-200 bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer"
                        >
                          Preview
                        </button>
                        <button
                          type="button"
                          onClick={() => handleActivateCustomProfile(cp)}
                          className="px-2.5 py-1 text-[11px] font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-lg cursor-pointer"
                        >
                          Activate
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomProfile(cp.id)}
                          aria-label={`Delete profile ${cp.displayName}`}
                          className="p-1 text-slate-400 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {dnaProfile && (
              <div className="p-3 rounded-xl bg-violet-500/10 border border-violet-400/35 text-xs text-violet-100 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="font-semibold inline-flex items-center gap-1.5">
                    <Dna className="w-3.5 h-3.5 text-violet-300" aria-hidden="true" />
                    Active DNA: {dnaProfile.sourceName}
                  </p>
                  <p className="text-[11px] text-violet-200/80 font-mono tabular-nums">
                    {dnaProfile.durationSec.toFixed(1)}s · RMS {dnaProfile.avgRms.toFixed(2)} · ZCR {dnaProfile.zeroCrossingRate.toFixed(2)} → P {dnaProfile.suggestedPitch.toFixed(2)} / R {dnaProfile.suggestedRate.toFixed(2)}×
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectPersona('neural_dna')}
                  className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-violet-400 text-slate-950 hover:bg-violet-300 cursor-pointer"
                >
                  Use DNA
                </button>
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                ref={sampleNameRef}
                type="text"
                value={sampleName}
                onChange={(e) => setSampleName(e.target.value)}
                placeholder="Sample or link name"
                className="flex-1 min-w-0 px-3 py-2 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
              />
              <VoiceDictationButton
                value={sampleName}
                onChangeValue={setSampleName}
                inputRef={sampleNameRef}
                lang={voice.language}
                size="xs"
                label="Dictate sample name"
              />
            </div>

            {/* Record / Upload */}
            <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-200">Record or Upload Audio Sample</p>
                {isRecordingSample && (
                  <span className="font-mono text-xs text-rose-300 tabular-nums">
                    {recordSeconds}s / 15s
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
                    Record Sample
                  </button>
                )}

                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
                  Upload Audio
                  <input
                    type="file"
                    accept="audio/*"
                    onChange={(e) => void handleUploadAudioFile(e)}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            {/* YouTube Reference Link Only */}
            <form
              onSubmit={handleSaveYouTubeReference}
              className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5"
            >
              <label htmlFor="yt-voice-ref" className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <Link2 className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                Save YouTube Reference Link
              </label>
              <div className="flex items-center gap-2">
                <input
                  ref={ytRefInputRef}
                  id="yt-voice-ref"
                  type="url"
                  value={ytReferenceUrl}
                  onChange={(e) => setYtReferenceUrl(e.target.value)}
                  placeholder="https://youtube.com/watch?v=..."
                  className="flex-1 min-w-0 px-3 py-2 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
                />
                <VoiceDictationButton
                  value={ytReferenceUrl}
                  onChangeValue={setYtReferenceUrl}
                  inputRef={ytRefInputRef}
                  lang="en-US"
                  size="xs"
                  label="Dictate YouTube URL"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 text-xs font-semibold text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer shrink-0"
                >
                  Save
                </button>
              </div>
              <p className="text-[11px] text-slate-400">
                Reference link only — browsers cannot extract audio or clone voices from YouTube URLs.
              </p>
            </form>

            {studioNotice && <p className="text-xs text-sky-300">{studioNotice}</p>}

            {/* Saved Clips & Links */}
            {samples.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <p className="text-xs font-semibold text-slate-200">
                  Saved Clips &amp; Reference Links ({samples.length})
                </p>
                <ul className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                  {samples.map((item) => (
                    <li
                      key={item.id}
                      className="p-3 rounded-lg bg-slate-900/80 border border-slate-800 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-100 truncate">{item.name}</p>
                          <p className="text-[11px] text-slate-400">
                            {item.source === 'recorded'
                              ? `Recorded audio${item.durationSec ? ` · ${item.durationSec}s` : ''}`
                              : item.source === 'uploaded'
                                ? 'Uploaded audio file'
                                : 'YouTube reference link'}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {item.dataUrl && item.source !== 'youtube_reference' && (
                            <button
                              type="button"
                              disabled={isAnalyzingDnaId === item.id}
                              onClick={() => void handleAnalyzeSampleDna(item)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-violet-200 bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/40 rounded-md cursor-pointer"
                            >
                              <Dna className="w-3 h-3" aria-hidden="true" />
                              {isAnalyzingDnaId === item.id ? 'Analyzing…' : 'Analyze & Apply Voice DNA'}
                            </button>
                          )}
                          {item.source === 'youtube_reference' && item.referenceUrl && (
                            <a
                              href={item.referenceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 text-sky-300 hover:bg-slate-800 rounded-md"
                              aria-label={`Open ${item.name}`}
                            >
                              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => persistSamples(samples.filter((s) => s.id !== item.id))}
                            aria-label={`Delete ${item.name}`}
                            className="p-1.5 text-slate-400 hover:text-rose-300 hover:bg-slate-800 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      {typeof item.dnaPitchHint === 'number' && typeof item.dnaRateHint === 'number' && (
                        <p className="text-[10px] font-mono text-violet-300 tabular-nums">
                          DNA Hint: P {item.dnaPitchHint.toFixed(2)} · R {item.dnaRateHint.toFixed(2)}×
                          {typeof item.dnaRms === 'number' ? ` · RMS ${item.dnaRms.toFixed(2)}` : ''}
                        </p>
                      )}
                      {item.dataUrl && (
                        <audio controls src={item.dataUrl} className="w-full h-8" />
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: USER INPUT & HABITS */}
      {activeSubTab === 'habits' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Device Selector & Quick Test */}
          <section className="lg:col-span-6 glass-panel rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Input Device</h2>
              <button
                type="button"
                onClick={() => void enumerateMicrophones()}
                className="inline-flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Refresh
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
                    className={`p-2.5 rounded-lg border text-center space-y-1 ${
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

            <select
              aria-label="Active audio input device"
              value={voice.selectedMicId}
              onChange={(e) => {
                const chosen = telemetry.availableMicrophones.find((m) => m.id === e.target.value);
                onUpdateVoice({
                  selectedMicId: e.target.value,
                  selectedMicLabel: chosen?.label || 'Phone Microphone',
                });
              }}
              className="w-full px-3 py-2 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
            >
              {telemetry.availableMicrophones.map((mic) => (
                <option key={mic.id} value={mic.id}>
                  {mic.label}
                </option>
              ))}
            </select>
            {micListError && <p className="text-xs text-amber-300">{micListError}</p>}

            <div className="flex items-center justify-between gap-4 p-3 rounded-lg bg-slate-900/70 border border-slate-800">
              <div>
                <p className="text-xs font-semibold text-slate-100">Smart Habit Matching</p>
                <p className="text-[11px] text-slate-400">Expand shortcuts directly to full commands.</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={habits.smartGatingEnabled}
                onClick={() =>
                  setHabits((prev) => ({ ...prev, smartGatingEnabled: !prev.smartGatingEnabled }))
                }
                className={`px-3 py-1 text-xs font-semibold rounded-lg shrink-0 cursor-pointer ${
                  habits.smartGatingEnabled
                    ? 'bg-emerald-400 text-slate-950'
                    : 'bg-slate-800 text-slate-300 border border-slate-700'
                }`}
              >
                {habits.smartGatingEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* Quick Voice-Command Test Area */}
            <div className="pt-3 border-t border-slate-800 space-y-2.5">
              <p className="text-xs font-semibold text-slate-200">Quick Voice Command Test</p>
              <div className="flex flex-wrap gap-1.5">
                {HINGLISH_SAMPLES.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    onClick={() => setCommandInput(phrase)}
                    className="px-2.5 py-1 text-[11px] text-cyan-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-md cursor-pointer"
                  >
                    {phrase}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={commandInputRef}
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  placeholder='Try "gm" or any command…'
                  className="flex-1 min-w-0 px-3 py-2 text-sm text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
                />
                <VoiceDictationButton
                  value={commandInput}
                  onChangeValue={setCommandInput}
                  inputRef={commandInputRef}
                  lang={voice.language}
                  label="Dictate test command"
                />
                <button
                  type="button"
                  onClick={() => void runWithHabitTracking(commandInput)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer shrink-0"
                >
                  Run
                </button>
              </div>
            </div>
          </section>

          {/* Habit Shortcuts with Add / Edit / Delete / Trigger */}
          <section className="lg:col-span-6 glass-panel rounded-xl p-5 sm:p-6 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">Habit Shortcuts</h2>

            <form onSubmit={handleAddAbbreviation} className="space-y-2">
              <div className="flex items-center gap-2">
                <input
                  ref={newShortcutRef}
                  type="text"
                  value={newShortcut}
                  onChange={(e) => setNewShortcut(e.target.value)}
                  placeholder='Shortcut (e.g. "work")'
                  className="flex-1 min-w-0 px-3 py-2 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
                />
                <VoiceDictationButton
                  value={newShortcut}
                  onChangeValue={setNewShortcut}
                  inputRef={newShortcutRef}
                  lang={voice.language}
                  size="xs"
                  label="Dictate shortcut trigger"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={newExpandedRef}
                  type="text"
                  value={newExpanded}
                  onChange={(e) => setNewExpanded(e.target.value)}
                  placeholder="Expanded command / routine"
                  className="flex-1 min-w-0 px-3 py-2 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
                />
                <VoiceDictationButton
                  value={newExpanded}
                  onChangeValue={setNewExpanded}
                  inputRef={newExpandedRef}
                  lang={voice.language}
                  size="xs"
                  label="Dictate expanded command"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add
                </button>
              </div>
            </form>

            <ul className="divide-y divide-slate-800 border border-slate-800 rounded-xl bg-slate-950/60 max-h-64 overflow-y-auto">
              {habits.abbreviations.map((abbr) => (
                <li key={abbr.id} className="px-3 py-2.5 space-y-2">
                  {editingAbbrId === abbr.id ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={editShortcut}
                        onChange={(e) => setEditShortcut(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-md"
                      />
                      <input
                        type="text"
                        value={editExpanded}
                        onChange={(e) => setEditExpanded(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-md"
                      />
                      <div className="flex items-center gap-1.5 justify-end">
                        <button
                          type="button"
                          onClick={() => handleSaveEditAbbr(abbr.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-emerald-400 text-slate-950 rounded-md cursor-pointer"
                        >
                          <Check className="w-3 h-3" aria-hidden="true" />
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingAbbrId(null)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] text-slate-300 bg-slate-800 rounded-md cursor-pointer"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-xs font-semibold text-cyan-300">
                          &ldquo;{abbr.shortcut}&rdquo;
                        </span>
                        <p className="text-xs text-slate-300 truncate">{abbr.expandedCommand}</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void runWithHabitTracking(abbr.shortcut)}
                          className="px-2 py-1 text-[11px] font-medium text-sky-300 bg-sky-500/15 rounded-md cursor-pointer"
                        >
                          Trigger
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAbbrId(abbr.id);
                            setEditShortcut(abbr.shortcut);
                            setEditExpanded(abbr.expandedCommand);
                          }}
                          aria-label={`Edit shortcut ${abbr.shortcut}`}
                          className="p-1 text-slate-400 hover:text-sky-300 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setHabits((prev) => ({
                              ...prev,
                              abbreviations: prev.abbreviations.filter((a) => a.id !== abbr.id),
                            }))
                          }
                          aria-label={`Delete shortcut ${abbr.shortcut}`}
                          className="p-1 text-slate-400 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>

            {habits.commands.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-slate-800">
                <p className="text-xs font-semibold text-slate-200">Recent Frequency</p>
                <ul className="space-y-1 max-h-36 overflow-y-auto">
                  {habits.commands.slice(0, 6).map((c) => (
                    <li
                      key={c.command}
                      className="flex items-center justify-between gap-2 text-xs px-3 py-1.5 rounded-lg bg-slate-900/70 border border-slate-800"
                    >
                      <span className="text-slate-200 truncate">{c.command}</span>
                      <span className="font-mono text-sky-300 shrink-0 tabular-nums">{c.count}×</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Owner Voice Authorization (Always accessible in Voice Center) */}
      <section className="glass-panel rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-cyan-300" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-100">Owner Voice Authorization</h2>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={ownerAuth.enabled}
            onClick={() => setOwnerAuth((prev) => ({ ...prev, enabled: !prev.enabled }))}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
              ownerAuth.enabled
                ? 'bg-emerald-400 text-slate-950'
                : 'bg-slate-800 text-slate-300 border border-slate-700'
            }`}
          >
            {ownerAuth.enabled ? 'Enabled' : 'Disabled'}
          </button>
        </div>

        <p className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2 leading-relaxed">
          Local voice-passphrase convenience only — <strong>NOT secure biometric speaker verification</strong>. Pitch comparison is not used for authentication, and browser apps cannot unlock a locked Android phone.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="vc-owner-passphrase" className="block text-xs font-medium text-slate-300">
              Personal Passphrase
            </label>
            <div className="flex items-center gap-2">
              <input
                ref={passphraseRef}
                id="vc-owner-passphrase"
                type="text"
                value={ownerAuth.passphrase}
                onChange={(e) => setOwnerAuth((prev) => ({ ...prev, passphrase: e.target.value }))}
                placeholder="e.g. alpha shield online"
                className="flex-1 min-w-0 px-3 py-2 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
              />
              <VoiceDictationButton
                value={ownerAuth.passphrase}
                onChangeValue={(next) => setOwnerAuth((prev) => ({ ...prev, passphrase: next }))}
                inputRef={passphraseRef}
                lang={voice.language}
                size="xs"
                label="Dictate passphrase"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="vc-owner-pin" className="block text-xs font-medium text-slate-300">
              PIN Fallback
            </label>
            <input
              id="vc-owner-pin"
              type="password"
              inputMode="numeric"
              value={ownerAuth.pin}
              onChange={(e) => setOwnerAuth((prev) => ({ ...prev, pin: e.target.value }))}
              placeholder="4–8 digit fallback PIN"
              className="w-full px-3 py-2 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={ownerAuth.requireForSensitive}
              onChange={(e) =>
                setOwnerAuth((prev) => ({ ...prev, requireForSensitive: e.target.checked }))
              }
              className="accent-sky-400"
            />
            Require passphrase or PIN before sensitive confirmations (calls, messages, automation)
          </label>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <input
              ref={authTestRef}
              type="text"
              value={authTestInput}
              onChange={(e) => {
                setAuthTestInput(e.target.value);
                setAuthTestResult(null);
              }}
              placeholder="Test passphrase or PIN"
              className="flex-1 sm:w-44 px-3 py-1.5 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
            />
            <VoiceDictationButton
              value={authTestInput}
              onChangeValue={setAuthTestInput}
              inputRef={authTestRef}
              lang={voice.language}
              size="xs"
              label="Speak passphrase to test"
            />
            <button
              type="button"
              onClick={handleVerifyOwnerTest}
              className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer shrink-0"
            >
              Verify
            </button>
          </div>
        </div>
        {authTestResult && (
          <p
            className={`text-xs ${
              authTestResult.startsWith('Authorized') || authTestResult.includes('disabled')
                ? 'text-emerald-300'
                : 'text-rose-300'
            }`}
          >
            {authTestResult}
          </p>
        )}
      </section>

      {/* Honest Zero-Budget Voice & Cloning Engine Compatibility */}
      <section className="glass-panel rounded-xl p-5 sm:p-6 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">
            Zero-Budget Voice Engine Compatibility (₹0)
          </h2>
          <span className="text-[11px] text-cyan-300 font-medium">No paid TTS APIs</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {VOICE_ENGINES_COMPAT.map((eng) => (
            <div
              key={eng.id}
              className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-100">{eng.name}</p>
                <span className="text-[10px] font-mono text-emerald-300 shrink-0">{eng.cost}</span>
              </div>
              <p className="text-[11px] text-slate-300">{eng.hardwareNote}</p>
              <p className="text-[11px] text-slate-400">
                <strong className="text-slate-300">License:</strong> {eng.license}
              </p>
              <p className="text-[11px] text-cyan-200/90">
                {eng.runsInBrowser ? 'Active in browser' : eng.requiresLocalServer ? 'Needs separate local server' : 'Native Android APK'} · {eng.hiEnSupport}
              </p>
            </div>
          ))}
        </div>
      </section>

      <VoicePresetBottomSheet
        mode={presetSheetMode}
        onClose={() => setPresetSheetMode(null)}
        onPreview={handlePreviewSubPreset}
        onSaveAndActivate={handleSaveSubPreset}
      />
    </div>
  );
}
