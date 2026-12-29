export const LOCAL_VOICE_SERVER_URL_KEY = 'jarvis_local_voice_url_v1';
export const DEFAULT_LOCAL_VOICE_SERVER_URL = 'http://127.0.0.1:8000';
export const ANDROID_LAN_SERVER_HINT =
  'On Android devices, use your PC LAN IP (e.g. http://192.168.x.x:8000) instead of 127.0.0.1.';
export const LOCAL_VOICE_START_COMMAND =
  'pip install -r local_voice_server/requirements.txt && uvicorn server:app --host 127.0.0.1 --port 8000';

export function isLoopbackVoiceServerUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  } catch {
    return false;
  }
}

export interface LocalVoiceHealth {
  connected: boolean;
  url: string;
  xtts: boolean;
  whisper: boolean;
  xttsLoaded?: boolean;
  whisperLoaded?: boolean;
  voicesCount: number;
  error?: string;
}

export interface LocalVoiceCloneResult {
  ok: boolean;
  voiceId?: string;
  displayName?: string;
  engine?: 'xtts_v2';
  filename?: string;
  error?: string;
}

export interface LocalWhisperResult {
  ok: boolean;
  text: string;
  language?: string;
  durationSec?: number;
  error?: string;
}

let activeAudioEl: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;

export function normalizeLocalVoiceServerUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

export function loadLocalVoiceServerUrl(): string {
  try {
    const raw = localStorage.getItem(LOCAL_VOICE_SERVER_URL_KEY);
    if (raw) {
      const safe = normalizeLocalVoiceServerUrl(raw);
      if (safe) return safe;
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_LOCAL_VOICE_SERVER_URL;
}

export function saveLocalVoiceServerUrl(url: string): string {
  const safe = normalizeLocalVoiceServerUrl(url) || DEFAULT_LOCAL_VOICE_SERVER_URL;
  try {
    localStorage.setItem(LOCAL_VOICE_SERVER_URL_KEY, safe);
  } catch {
    // Ignore storage errors
  }
  return safe;
}

export async function checkLocalVoiceHealth(
  baseUrl?: string,
  timeoutMs = 2500,
): Promise<LocalVoiceHealth> {
  const url = normalizeLocalVoiceServerUrl(baseUrl || loadLocalVoiceServerUrl());
  if (!url) {
    return {
      connected: false,
      url: baseUrl || '',
      xtts: false,
      whisper: false,
      voicesCount: 0,
      error: 'Enter a valid http:// or https:// local server URL.',
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${url}/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        connected: false,
        url,
        xtts: false,
        whisper: false,
        voicesCount: 0,
        error: `Local server responded with HTTP ${res.status}.`,
      };
    }
    const data = (await res.json()) as {
      status?: string;
      xtts?: boolean;
      whisper?: boolean;
      xtts_loaded?: boolean;
      whisper_loaded?: boolean;
      voices_count?: number;
    };
    return {
      connected: data.status === 'ok',
      url,
      xtts: Boolean(data.xtts),
      whisper: Boolean(data.whisper),
      xttsLoaded: Boolean(data.xtts_loaded),
      whisperLoaded: Boolean(data.whisper_loaded),
      voicesCount: Number(data.voices_count || 0),
    };
  } catch {
    const lanNote = isLoopbackVoiceServerUrl(url) ? ` ${ANDROID_LAN_SERVER_HINT}` : '';
    return {
      connected: false,
      url,
      xtts: false,
      whisper: false,
      voicesCount: 0,
      error: `Disconnected — start local_voice_server/server.py on ${url} for XTTSv2 cloning & Whisper STT.${lanNote}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function cloneVoiceOnLocalServer(params: {
  blob: Blob;
  filename: string;
  displayName: string;
  baseUrl?: string;
}): Promise<LocalVoiceCloneResult> {
  const url = normalizeLocalVoiceServerUrl(params.baseUrl || loadLocalVoiceServerUrl());
  if (!url) {
    return { ok: false, error: 'Invalid local voice server URL.' };
  }
  if (params.blob.size > 25 * 1024 * 1024) {
    return { ok: false, error: 'Audio file exceeds the 25 MB limit.' };
  }
  try {
    const form = new FormData();
    form.append('audio', params.blob, params.filename || 'reference.wav');
    form.append('display_name', params.displayName.trim() || 'Cloned Voice');
    const res = await fetch(`${url}/voice/clone`, {
      method: 'POST',
      body: form,
    });
    if (!res.ok) {
      let detail = `Clone failed (HTTP ${res.status}).`;
      try {
        const errData = (await res.json()) as { detail?: string };
        if (errData.detail) detail = errData.detail;
      } catch {
        // Keep HTTP error text
      }
      return { ok: false, error: detail };
    }
    const data = (await res.json()) as {
      voice_id?: string;
      display_name?: string;
      engine?: 'xtts_v2';
      filename?: string;
    };
    if (!data.voice_id) {
      return { ok: false, error: 'Local server did not return a voice_id.' };
    }
    return {
      ok: true,
      voiceId: data.voice_id,
      displayName: data.display_name || params.displayName,
      engine: data.engine || 'xtts_v2',
      filename: data.filename,
    };
  } catch {
    return {
      ok: false,
      error: `Cannot reach local XTTSv2 server at ${url}. Start server.py before cloning.`,
    };
  }
}

export function stopLocalXttsAudio(): void {
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.src = '';
    } catch {
      // Ignore cleanup errors
    }
    activeAudioEl = null;
  }
  if (activeObjectUrl) {
    try {
      URL.revokeObjectURL(activeObjectUrl);
    } catch {
      // Ignore revoke errors
    }
    activeObjectUrl = null;
  }
}

export async function speakViaLocalXtts(params: {
  text: string;
  voiceId: string;
  language?: string;
  speed?: number;
  temperature?: number;
  baseUrl?: string;
  onStart?: () => void;
  onEnd?: () => void;
}): Promise<{ ok: boolean; error?: string }> {
  const url = normalizeLocalVoiceServerUrl(params.baseUrl || loadLocalVoiceServerUrl());
  if (!url) {
    return { ok: false, error: 'Invalid local voice server URL.' };
  }
  const cleanText = params.text.trim().slice(0, 1000);
  if (!cleanText || !params.voiceId.trim()) {
    return { ok: false, error: 'Missing text or local voice_id.' };
  }
  stopLocalXttsAudio();
  try {
    const langCode = (params.language || 'en').split('-')[0].toLowerCase();
    const res = await fetch(`${url}/voice/speak`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: cleanText,
        voice_id: params.voiceId.trim(),
        language: langCode === 'hi' ? 'hi' : 'en',
        speed: Math.max(0.5, Math.min(1.6, params.speed ?? 1.0)),
        temperature: Math.max(0.1, Math.min(1.2, params.temperature ?? 0.7)),
      }),
    });
    if (!res.ok) {
      let detail = `XTTSv2 speech failed (HTTP ${res.status}).`;
      try {
        const errData = (await res.json()) as { detail?: string };
        if (errData.detail) detail = errData.detail;
      } catch {
        // Keep HTTP error text
      }
      return { ok: false, error: detail };
    }
    const audioBlob = await res.blob();
    const objectUrl = URL.createObjectURL(audioBlob);
    activeObjectUrl = objectUrl;
    const audio = new Audio(objectUrl);
    activeAudioEl = audio;
    audio.onended = () => {
      stopLocalXttsAudio();
      params.onEnd?.();
    };
    audio.onerror = () => {
      stopLocalXttsAudio();
      params.onEnd?.();
    };
    params.onStart?.();
    await audio.play();
    return { ok: true };
  } catch {
    stopLocalXttsAudio();
    return {
      ok: false,
      error: `Local XTTSv2 server at ${url} is offline.`,
    };
  }
}

export async function transcribeViaLocalWhisper(params: {
  blob: Blob;
  filename?: string;
  language?: string;
  baseUrl?: string;
}): Promise<LocalWhisperResult> {
  const url = normalizeLocalVoiceServerUrl(params.baseUrl || loadLocalVoiceServerUrl());
  if (!url) {
    return { ok: false, text: '', error: 'Invalid local voice server URL.' };
  }
  if (params.blob.size > 25 * 1024 * 1024) {
    return { ok: false, text: '', error: 'Recording exceeds the 25 MB limit.' };
  }
  try {
    const form = new FormData();
    form.append('audio', params.blob, params.filename || 'dictation.webm');
    if (params.language) {
      form.append('language', params.language);
    }
    const res = await fetch(`${url}/voice/transcribe`, {
      method: 'POST',
      body: form,
    });
    if (!res.ok) {
      let detail = `Whisper transcription failed (HTTP ${res.status}).`;
      try {
        const errData = (await res.json()) as { detail?: string };
        if (errData.detail) detail = errData.detail;
      } catch {
        // Keep HTTP error text
      }
      return { ok: false, text: '', error: detail };
    }
    const data = (await res.json()) as {
      text?: string;
      language?: string;
      duration_sec?: number;
    };
    return {
      ok: true,
      text: (data.text || '').trim(),
      language: data.language,
      durationSec: data.duration_sec,
    };
  } catch {
    return {
      ok: false,
      text: '',
      error: `Local Whisper server at ${url} is disconnected. Start server.py for offline transcription.`,
    };
  }
}
