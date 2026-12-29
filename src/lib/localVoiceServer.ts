export const LOCAL_VOICE_SERVER_URL_KEY = 'jarvis_local_voice_url_v1';
export const DEFAULT_LOCAL_VOICE_SERVER_URL = 'http://127.0.0.1:8000';
export const ANDROID_LAN_SERVER_HINT =
  'On Android devices, use your PC LAN IP (e.g. http://192.168.x.x:8000) instead of 127.0.0.1.';
export const LOCAL_VOICE_START_COMMAND =
  'pip install -r local_voice_server/requirements.txt && uvicorn server:app --host 127.0.0.1 --port 8000';
export const LOCAL_VOICE_LAN_START_COMMAND =
  'cd local_voice_server && uvicorn server:app --host 0.0.0.0 --port 8000';

export function getLocalVoiceStartCommand(options?: { lan?: boolean }): string {
  return options?.lan ? LOCAL_VOICE_LAN_START_COMMAND : LOCAL_VOICE_START_COMMAND;
}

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

export interface LocalVoiceCapabilityProbe {
  connected: boolean;
  xttsReady: boolean;
  whisperReady: boolean;
  serverUrl: string;
  isLoopbackOnAndroid: boolean;
  message: string;
  voicesCount: number;
  xttsLoaded?: boolean;
  whisperLoaded?: boolean;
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

export interface LocalVoiceRequestOptions {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const DEFAULT_HEALTH_TIMEOUT_MS = 2500;
const DEFAULT_ACTION_TIMEOUT_MS = 20_000;

let activeAudioEl: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;

function isAbortError(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'name' in err &&
      (err as { name?: string }).name === 'AbortError',
  );
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchImpl?: typeof fetch,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(100, timeoutMs));
  const doFetch = fetchImpl ?? fetch;
  try {
    return await doFetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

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

export function isLocalVoiceHealthEqual(a: LocalVoiceHealth, b: LocalVoiceHealth): boolean {
  return (
    a.connected === b.connected &&
    a.url === b.url &&
    a.xtts === b.xtts &&
    a.whisper === b.whisper &&
    Boolean(a.xttsLoaded) === Boolean(b.xttsLoaded) &&
    Boolean(a.whisperLoaded) === Boolean(b.whisperLoaded) &&
    a.voicesCount === b.voicesCount &&
    (a.error || '') === (b.error || '')
  );
}

/**
 * Unified health & capability probe returning honest connectivity, model
 * readiness, Android loopback warning, and a user-facing summary message.
 */
export async function probeLocalVoiceCapabilities(options?: {
  baseUrl?: string;
  timeoutMs?: number;
  isNativeAndroid?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<LocalVoiceCapabilityProbe> {
  const rawUrl = options?.baseUrl || loadLocalVoiceServerUrl();
  const url = normalizeLocalVoiceServerUrl(rawUrl);
  const runningAndroid = Boolean(options?.isNativeAndroid);
  if (!url) {
    const err = 'Enter a valid http:// or https:// local server URL.';
    return {
      connected: false,
      xttsReady: false,
      whisperReady: false,
      serverUrl: rawUrl || '',
      isLoopbackOnAndroid: false,
      voicesCount: 0,
      message: err,
      error: err,
    };
  }

  const loopbackOnAndroid = runningAndroid && isLoopbackVoiceServerUrl(url);
  try {
    const res = await fetchWithTimeout(
      `${url}/health`,
      { method: 'GET' },
      options?.timeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS,
      options?.fetchImpl,
    );
    if (!res.ok) {
      const err = `Local server responded with HTTP ${res.status}.`;
      return {
        connected: false,
        xttsReady: false,
        whisperReady: false,
        serverUrl: url,
        isLoopbackOnAndroid: loopbackOnAndroid,
        voicesCount: 0,
        message: err,
        error: err,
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
    const connected = data.status === 'ok';
    const xttsReady = connected && Boolean(data.xtts);
    const whisperReady = connected && Boolean(data.whisper);
    const voicesCount = Number(data.voices_count || 0);
    const message = connected
      ? `Connected at ${url} — XTTSv2 ${xttsReady ? 'ready' : 'unavailable'}, Whisper ${whisperReady ? 'ready' : 'unavailable'} (${voicesCount} saved).`
      : `Local server at ${url} returned status "${String(data.status || 'unknown')}".`;
    return {
      connected,
      xttsReady,
      whisperReady,
      serverUrl: url,
      isLoopbackOnAndroid: loopbackOnAndroid,
      voicesCount,
      xttsLoaded: Boolean(data.xtts_loaded),
      whisperLoaded: Boolean(data.whisper_loaded),
      message,
      error: connected ? undefined : message,
    };
  } catch (err) {
    const timedOut = isAbortError(err);
    const lanNote = loopbackOnAndroid || isLoopbackVoiceServerUrl(url) ? ` ${ANDROID_LAN_SERVER_HINT}` : '';
    const msg = timedOut
      ? `Connection timed out contacting ${url}.${lanNote}`
      : `Disconnected — start local_voice_server/server.py on ${url} for XTTSv2 cloning & Whisper STT.${lanNote}`;
    return {
      connected: false,
      xttsReady: false,
      whisperReady: false,
      serverUrl: url,
      isLoopbackOnAndroid: loopbackOnAndroid,
      voicesCount: 0,
      message: msg,
      error: msg,
    };
  }
}

export async function checkLocalVoiceHealth(
  baseUrl?: string,
  timeoutMs = DEFAULT_HEALTH_TIMEOUT_MS,
  options?: { isNativeAndroid?: boolean; fetchImpl?: typeof fetch },
): Promise<LocalVoiceHealth> {
  const probe = await probeLocalVoiceCapabilities({
    baseUrl,
    timeoutMs,
    isNativeAndroid: options?.isNativeAndroid,
    fetchImpl: options?.fetchImpl,
  });
  return {
    connected: probe.connected,
    url: probe.serverUrl,
    xtts: probe.xttsReady,
    whisper: probe.whisperReady,
    xttsLoaded: probe.xttsLoaded,
    whisperLoaded: probe.whisperLoaded,
    voicesCount: probe.voicesCount,
    error: probe.error,
  };
}

export async function cloneVoiceOnLocalServer(params: {
  blob: Blob;
  filename: string;
  displayName: string;
  baseUrl?: string;
} & LocalVoiceRequestOptions): Promise<LocalVoiceCloneResult> {
  const url = normalizeLocalVoiceServerUrl(params.baseUrl || loadLocalVoiceServerUrl());
  if (!url) {
    return { ok: false, error: 'Invalid local voice server URL.' };
  }
  if (params.blob.size === 0) {
    return { ok: false, error: 'Reference audio clip is empty.' };
  }
  if (params.blob.size > 25 * 1024 * 1024) {
    return { ok: false, error: 'Audio file exceeds the 25 MB limit.' };
  }
  try {
    const form = new FormData();
    form.append('audio', params.blob, params.filename || 'reference.wav');
    form.append('display_name', params.displayName.trim() || 'Cloned Voice');
    const res = await fetchWithTimeout(
      `${url}/voice/clone`,
      {
        method: 'POST',
        body: form,
      },
      params.timeoutMs ?? DEFAULT_ACTION_TIMEOUT_MS,
      params.fetchImpl,
    );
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
  } catch (err) {
    if (isAbortError(err)) {
      return {
        ok: false,
        error: `Local XTTSv2 clone request timed out at ${url}.`,
      };
    }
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
} & LocalVoiceRequestOptions): Promise<{ ok: boolean; error?: string }> {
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
    const res = await fetchWithTimeout(
      `${url}/voice/speak`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: cleanText,
          voice_id: params.voiceId.trim(),
          language: langCode === 'hi' ? 'hi' : 'en',
          speed: Math.max(0.5, Math.min(1.6, params.speed ?? 1.0)),
          temperature: Math.max(0.1, Math.min(1.2, params.temperature ?? 0.7)),
        }),
      },
      params.timeoutMs ?? DEFAULT_ACTION_TIMEOUT_MS,
      params.fetchImpl,
    );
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
    if (!audioBlob || audioBlob.size === 0) {
      return { ok: false, error: 'Local XTTSv2 server returned empty audio.' };
    }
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
  } catch (err) {
    stopLocalXttsAudio();
    if (isAbortError(err)) {
      return { ok: false, error: `Local XTTSv2 synthesis timed out at ${url}.` };
    }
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
} & LocalVoiceRequestOptions): Promise<LocalWhisperResult> {
  const url = normalizeLocalVoiceServerUrl(params.baseUrl || loadLocalVoiceServerUrl());
  if (!url) {
    return { ok: false, text: '', error: 'Invalid local voice server URL.' };
  }
  if (params.blob.size === 0) {
    return { ok: false, text: '', error: 'Recorded audio clip is empty.' };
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
    const res = await fetchWithTimeout(
      `${url}/voice/transcribe`,
      {
        method: 'POST',
        body: form,
      },
      params.timeoutMs ?? DEFAULT_ACTION_TIMEOUT_MS,
      params.fetchImpl,
    );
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
  } catch (err) {
    if (isAbortError(err)) {
      return {
        ok: false,
        text: '',
        error: `Local Whisper transcription timed out at ${url}.`,
      };
    }
    return {
      ok: false,
      text: '',
      error: `Local Whisper server at ${url} is disconnected. Start server.py for offline transcription.`,
    };
  }
}
