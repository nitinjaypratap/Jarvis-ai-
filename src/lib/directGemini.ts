import { isNativeAndroid } from './nativeBridge';
import type { AiProviderTestResponse } from '../types/ai';

export const DEFAULT_DIRECT_GEMINI_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_DIRECT_GEMINI_VISION_MODEL = 'gemini-helium';
export const DEFAULT_FAST_VOICE_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const WEB_BYOK_GEMINI_KEY_STORAGE = 'jarvis_user_gemini_api_key_v1';
export const WEB_BYOK_GEMINI_MODEL_STORAGE = 'jarvis_user_gemini_model_v1';
export const WEB_BYOK_GEMINI_VISION_MODEL_STORAGE = 'jarvis_user_gemini_vision_model_v1';
export const WEB_BYOK_GEMINI_AUTO_ROUTING_STORAGE = 'jarvis_user_gemini_auto_routing_v1';
export const GEMINI_V1BETA_MODELS_BASE =
  'https://generativelanguage.googleapis.com/v1beta/models';
export const GEMINI_TEST_PROMPT = 'Hello JARVIS, test connection.';

export type SmartGeminiTaskKind =
  | 'voice_reply'
  | 'mood_detect'
  | 'chat'
  | 'screen_vision'
  | 'reasoning'
  | 'routine';

export interface SmartGeminiTierInfo {
  id: string;
  tierLabel: string;
  speedBadge: string;
  description: string;
  recommendedFor: string;
}

export const SMART_GEMINI_TIERS: SmartGeminiTierInfo[] = [
  {
    id: 'gemini-3.5-flash-lite',
    tierLabel: 'Ultra-Fast',
    speedBadge: 'Fastest · Voice & Mood',
    description: 'Lowest latency for voice chat, quick replies & instant mood tagging.',
    recommendedFor: 'voice_reply',
  },
  {
    id: 'gemini-3.8-flash',
    tierLabel: 'Balanced Fast',
    speedBadge: 'Fast · Everyday',
    description: 'Strong everyday chat, summarization, and multimodal capture.',
    recommendedFor: 'chat',
  },
  {
    id: 'gemini-4-hydrogen',
    tierLabel: 'Smart Agentic / Vision',
    speedBadge: 'Free-Tier Friendly',
    description: 'Smart agentic planning, routines & crisp visual understanding.',
    recommendedFor: 'screen_vision',
  },
  {
    id: 'gemini-helium',
    tierLabel: 'Flagship Reasoning',
    speedBadge: 'Deep · Vision Pro',
    description: 'Newest Hydrogen successor for chess boards, code, and multi-step reasoning.',
    recommendedFor: 'reasoning',
  },
];

// Tiered Gemini models featured first alongside live Google AI Studio models
export const DIRECT_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-helium',
  'gemini-flash-latest',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-1.5-flash',
  'gemini-1.5-flash-8b',
  'gemini-1.5-pro',
] as const;

export const GEMINI_MODEL_LABELS: Record<string, string> = {
  'gemini-3.5-flash-lite': 'gemini-3.5-flash-lite — Ultra-Fast (Voice chat & quick replies)',
  'gemini-3.8-flash': 'gemini-3.8-flash — Balanced Fast (Everyday chat & multimodal)',
  'gemini-4-hydrogen': 'gemini-4-hydrogen — Smart Agentic / Vision (Free-tier friendly)',
  'gemini-helium': 'gemini-helium — Flagship Reasoning (Newest Hydrogen successor)',
  'gemini-flash-latest': 'gemini-flash-latest — Latest Flash Alias',
  'gemini-2.5-flash': 'gemini-2.5-flash — Balanced Multimodal',
  'gemini-2.5-flash-lite': 'gemini-2.5-flash-lite — Ultra-Light Free Tier',
  'gemini-2.0-flash': 'gemini-2.0-flash — Legacy Fast',
  'gemini-1.5-flash': 'gemini-1.5-flash — Standard Fast',
  'gemini-1.5-flash-8b': 'gemini-1.5-flash-8b — Compact',
  'gemini-1.5-pro': 'gemini-1.5-pro — Legacy Pro',
};

export function formatGeminiModelLabel(modelId: string): string {
  const clean = normalizeDirectGeminiModel(modelId);
  return GEMINI_MODEL_LABELS[clean] || clean;
}

const PREFERRED_LIVE_FALLBACKS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-helium',
  'gemini-flash-latest',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-1.5-flash',
  'gemini-1.5-flash-8b',
  'gemini-1.5-pro',
] as const;

export const MAX_GEMINI_RETRIES = 3;
export const INITIAL_GEMINI_BACKOFF_MS = 1000;
export const MAX_GEMINI_BACKOFF_MS = 8000;

export interface GeminiKeyStatus {
  hasKey: boolean;
  maskedKey: string;
  model: string;
  visionModel: string;
  autoSmartRouting: boolean;
  encrypted: boolean;
  source: 'android_keystore' | 'web_local' | 'none';
}

export function maskApiKey(rawKey: string): string {
  const clean = String(rawKey || '').trim();
  if (!clean) return '';
  if (clean.length <= 8) return '****';
  return `${clean.slice(0, 4)}...${clean.slice(-4)}`;
}

/**
 * Strips any repeated leading "models/" prefix and invalid path chars so the
 * endpoint never becomes .../models/models/gemini-1.5-flash.
 */
export function normalizeDirectGeminiModel(rawModel?: string | null): string {
  let candidate = String(rawModel || '').trim();
  if (!candidate) return DEFAULT_DIRECT_GEMINI_MODEL;
  while (candidate.toLowerCase().startsWith('models/')) {
    candidate = candidate.slice('models/'.length).trim();
  }
  const cleaned = candidate.replace(/[^a-zA-Z0-9._-]/g, '');
  return cleaned || DEFAULT_DIRECT_GEMINI_MODEL;
}

export function buildDirectGeminiEndpoint(model: string, apiKey: string): string {
  const cleanModel = normalizeDirectGeminiModel(model);
  const cleanKey = encodeURIComponent(String(apiKey || '').trim());
  return `${GEMINI_V1BETA_MODELS_BASE}/${cleanModel}:generateContent?key=${cleanKey}`;
}

export function computeGeminiBackoffMs(attempt: number, retryAfterHeader?: string | null): number {
  if (retryAfterHeader) {
    const parsedSeconds = Number.parseInt(retryAfterHeader.trim(), 10);
    if (Number.isFinite(parsedSeconds) && parsedSeconds > 0) {
      return Math.min(MAX_GEMINI_BACKOFF_MS, parsedSeconds * 1000);
    }
  }
  const exp = INITIAL_GEMINI_BACKOFF_MS * Math.pow(2, Math.max(0, Math.min(attempt, 3)));
  return Math.min(MAX_GEMINI_BACKOFF_MS, exp);
}

export function mapDirectGeminiHttpError(
  statusCode: number,
  detail?: string,
  attemptedMaskedUrl?: string,
): {
  code: string;
  message: string;
  quotaExhausted: boolean;
} {
  const cleanDetail = String(detail || '').trim();

  if (statusCode === 400) {
    return {
      code: 'INVALID_REQUEST',
      message: cleanDetail ? `Invalid Request Format: ${cleanDetail}` : 'Invalid Request Format',
      quotaExhausted: false,
    };
  }
  if (statusCode === 401 || statusCode === 403) {
    return {
      code: 'INVALID_API_KEY',
      message: 'Invalid API Key. Please verify key from aistudio.google.com',
      quotaExhausted: false,
    };
  }
  if (statusCode === 429) {
    return {
      code: 'QUOTA_EXCEEDED',
      message: 'Free Tier Quota limit reached. Wait a few seconds',
      quotaExhausted: true,
    };
  }
  if (statusCode === 404) {
    const endpointNote = attemptedMaskedUrl
      ? `Endpoint attempted: POST ${attemptedMaskedUrl}`
      : 'Endpoint attempted: v1beta/models/{model}:generateContent';
    return {
      code: 'MODEL_NOT_FOUND',
      message: cleanDetail
        ? `Model not found (HTTP 404). ${endpointNote} — ${cleanDetail}`
        : `Model not found (HTTP 404). ${endpointNote}`,
      quotaExhausted: false,
    };
  }
  if (statusCode >= 500) {
    return {
      code: `HTTP_${statusCode}`,
      message: `Google Gemini service is temporarily busy (HTTP ${statusCode}). Please try again shortly.`,
      quotaExhausted: false,
    };
  }
  return {
    code: statusCode > 0 ? `HTTP_${statusCode}` : 'NETWORK_ERROR',
    message: cleanDetail
      ? `Gemini API error (HTTP ${statusCode}): ${cleanDetail}`
      : 'Network error contacting Gemini API. Check your internet connection and retry.',
    quotaExhausted: false,
  };
}

function hasNativeGeminiBridge(): boolean {
  return (
    typeof window !== 'undefined' &&
    isNativeAndroid() &&
    typeof window.JarvisNative?.getGeminiKeyStatus === 'function' &&
    typeof window.JarvisNative?.saveGeminiApiKey === 'function'
  );
}

export function getAutoSmartRoutingEnabled(): boolean {
  if (hasNativeGeminiBridge() && typeof window.JarvisNative?.getAutoSmartRouting === 'function') {
    try {
      return Boolean(window.JarvisNative.getAutoSmartRouting());
    } catch {
      // Fallback below
    }
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(WEB_BYOK_GEMINI_AUTO_ROUTING_STORAGE);
      if (raw === 'false') return false;
      if (raw === 'true') return true;
    } catch {
      // Ignore storage error
    }
  }
  return true;
}

export function saveAutoSmartRoutingEnabled(enabled: boolean): boolean {
  const next = Boolean(enabled);
  if (hasNativeGeminiBridge() && typeof window.JarvisNative?.saveAutoSmartRouting === 'function') {
    try {
      window.JarvisNative.saveAutoSmartRouting(next);
    } catch {
      // Ignore native bridge error
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(WEB_BYOK_GEMINI_AUTO_ROUTING_STORAGE, next ? 'true' : 'false');
    } catch {
      // Ignore storage error
    }
  }
  return next;
}

export function resolveAutoSmartGeminiModel(
  task: SmartGeminiTaskKind,
  preferredModel?: string | null,
  visionModel?: string | null,
  autoSmartRouting = true,
): string {
  const baseChat = normalizeDirectGeminiModel(preferredModel || DEFAULT_DIRECT_GEMINI_MODEL);
  const baseVision = normalizeDirectGeminiModel(visionModel || DEFAULT_DIRECT_GEMINI_VISION_MODEL);
  if (!autoSmartRouting) {
    return task === 'screen_vision' ? baseVision : baseChat;
  }
  switch (task) {
    case 'voice_reply':
    case 'mood_detect':
      return DEFAULT_FAST_VOICE_GEMINI_MODEL;
    case 'screen_vision':
      return baseVision === 'gemini-4-hydrogen' || baseVision === 'gemini-helium'
        ? baseVision
        : DEFAULT_DIRECT_GEMINI_VISION_MODEL;
    case 'reasoning':
      return 'gemini-helium';
    case 'routine':
      return 'gemini-4-hydrogen';
    case 'chat':
    default:
      return baseChat;
  }
}

export function getSavedGeminiKeyStatus(): GeminiKeyStatus {
  const autoSmartRouting = getAutoSmartRoutingEnabled();
  if (hasNativeGeminiBridge()) {
    try {
      const parsed = JSON.parse(window.JarvisNative!.getGeminiKeyStatus!()) as {
        hasKey?: boolean;
        maskedKey?: string;
        model?: string;
        visionModel?: string;
        autoSmartRouting?: boolean;
        encrypted?: boolean;
      };
      return {
        hasKey: Boolean(parsed.hasKey),
        maskedKey: parsed.maskedKey || '',
        model: normalizeDirectGeminiModel(parsed.model),
        visionModel: normalizeDirectGeminiModel(parsed.visionModel || DEFAULT_DIRECT_GEMINI_VISION_MODEL),
        autoSmartRouting:
          typeof parsed.autoSmartRouting === 'boolean' ? parsed.autoSmartRouting : autoSmartRouting,
        encrypted: Boolean(parsed.encrypted),
        source: parsed.hasKey ? 'android_keystore' : 'none',
      };
    } catch {
      // Fallback below
    }
  }

  if (typeof window !== 'undefined') {
    try {
      const storedKey = (window.localStorage.getItem(WEB_BYOK_GEMINI_KEY_STORAGE) || '').trim();
      const storedModel = window.localStorage.getItem(WEB_BYOK_GEMINI_MODEL_STORAGE) || '';
      const storedVision = window.localStorage.getItem(WEB_BYOK_GEMINI_VISION_MODEL_STORAGE) || '';
      return {
        hasKey: storedKey.length > 0,
        maskedKey: maskApiKey(storedKey),
        model: normalizeDirectGeminiModel(storedModel),
        visionModel: normalizeDirectGeminiModel(storedVision || DEFAULT_DIRECT_GEMINI_VISION_MODEL),
        autoSmartRouting,
        encrypted: false,
        source: storedKey.length > 0 ? 'web_local' : 'none',
      };
    } catch {
      // Ignore storage errors
    }
  }

  return {
    hasKey: false,
    maskedKey: '',
    model: DEFAULT_DIRECT_GEMINI_MODEL,
    visionModel: DEFAULT_DIRECT_GEMINI_VISION_MODEL,
    autoSmartRouting,
    encrypted: false,
    source: 'none',
  };
}

export function savePersonalGeminiKey(rawKey: string, model?: string): GeminiKeyStatus {
  const cleanKey = String(rawKey || '').trim();
  const cleanModel = normalizeDirectGeminiModel(model);

  if (hasNativeGeminiBridge()) {
    try {
      if (model && window.JarvisNative?.saveGeminiModel) {
        window.JarvisNative.saveGeminiModel(cleanModel);
      }
      const res = JSON.parse(window.JarvisNative!.saveGeminiApiKey!(cleanKey)) as {
        hasKey?: boolean;
        maskedKey?: string;
        model?: string;
        visionModel?: string;
        encrypted?: boolean;
      };
      return {
        hasKey: Boolean(res.hasKey),
        maskedKey: res.maskedKey || '',
        model: normalizeDirectGeminiModel(res.model || cleanModel),
        visionModel: normalizeDirectGeminiModel(res.visionModel || DEFAULT_DIRECT_GEMINI_VISION_MODEL),
        autoSmartRouting: getAutoSmartRoutingEnabled(),
        encrypted: Boolean(res.encrypted),
        source: res.hasKey ? 'android_keystore' : 'none',
      };
    } catch {
      // Fall through to status read
    }
  }

  if (typeof window !== 'undefined') {
    try {
      if (cleanKey) {
        window.localStorage.setItem(WEB_BYOK_GEMINI_KEY_STORAGE, cleanKey);
      } else {
        window.localStorage.removeItem(WEB_BYOK_GEMINI_KEY_STORAGE);
      }
      window.localStorage.setItem(WEB_BYOK_GEMINI_MODEL_STORAGE, cleanModel);
    } catch {
      // Ignore storage errors
    }
  }

  return getSavedGeminiKeyStatus();
}

export function savePersonalGeminiModel(model: string): void {
  const cleanModel = normalizeDirectGeminiModel(model);
  if (hasNativeGeminiBridge() && window.JarvisNative?.saveGeminiModel) {
    try {
      window.JarvisNative.saveGeminiModel(cleanModel);
      return;
    } catch {
      // Fallback below
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(WEB_BYOK_GEMINI_MODEL_STORAGE, cleanModel);
    } catch {
      // Ignore storage errors
    }
  }
}

export function savePersonalGeminiVisionModel(model: string): void {
  const cleanModel = normalizeDirectGeminiModel(model || DEFAULT_DIRECT_GEMINI_VISION_MODEL);
  if (hasNativeGeminiBridge() && window.JarvisNative?.saveGeminiVisionModel) {
    try {
      window.JarvisNative.saveGeminiVisionModel(cleanModel);
      return;
    } catch {
      // Fallback below
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(WEB_BYOK_GEMINI_VISION_MODEL_STORAGE, cleanModel);
    } catch {
      // Ignore storage errors
    }
  }
}

export function getSavedGeminiVisionModel(): string {
  if (hasNativeGeminiBridge() && window.JarvisNative?.getGeminiVisionModelStatus) {
    try {
      const parsed = JSON.parse(window.JarvisNative.getGeminiVisionModelStatus()) as {
        visionModel?: string;
      };
      if (parsed.visionModel) return normalizeDirectGeminiModel(parsed.visionModel);
    } catch {
      // Fallback below
    }
  }
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(WEB_BYOK_GEMINI_VISION_MODEL_STORAGE);
      if (stored) return normalizeDirectGeminiModel(stored);
    } catch {
      // Ignore storage errors
    }
  }
  return DEFAULT_DIRECT_GEMINI_VISION_MODEL;
}

export async function fetchAvailableGeminiModels(apiKeyOverride?: string): Promise<string[]> {
  if (
    hasNativeGeminiBridge() &&
    typeof window.JarvisNative?.fetchAvailableGeminiModels === 'function'
  ) {
    const requestId = `gem_models_${Date.now()}`;
    return new Promise<string[]>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        window.removeEventListener('jarvis-gemini-models-list', onList);
        resolve([...DIRECT_GEMINI_MODELS]);
      }, 15000);
      const onList = (ev: Event) => {
        const d = (ev as CustomEvent<{ requestId?: string; models?: string[] }>).detail;
        if (!d || d.requestId !== requestId || settled) return;
        settled = true;
        window.clearTimeout(timer);
        window.removeEventListener('jarvis-gemini-models-list', onList);
        const merged = Array.from(
          new Set([
            'gemini-3.5-flash-lite',
            'gemini-3.8-flash',
            'gemini-4-hydrogen',
            'gemini-helium',
            ...(d.models || []),
          ]),
        );
        resolve(merged);
      };
      window.addEventListener('jarvis-gemini-models-list', onList);
      window.JarvisNative!.fetchAvailableGeminiModels!(requestId, apiKeyOverride || '');
    });
  }

  const key = String(apiKeyOverride || getWebStoredApiKey()).trim();
  if (!key) {
    return [...DIRECT_GEMINI_MODELS];
  }
  const fetched = await discoverLiveBrowserModels(key);
  return Array.from(
    new Set([
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-4-hydrogen',
      'gemini-helium',
      ...fetched,
    ]),
  );
}

export function clearPersonalGeminiKey(): GeminiKeyStatus {
  if (hasNativeGeminiBridge() && window.JarvisNative?.clearGeminiApiKey) {
    try {
      window.JarvisNative.clearGeminiApiKey();
    } catch {
      // Ignore clear error
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(WEB_BYOK_GEMINI_KEY_STORAGE);
    } catch {
      // Ignore storage error
    }
  }
  return getSavedGeminiKeyStatus();
}

function getWebStoredApiKey(): string {
  if (typeof window === 'undefined' || hasNativeGeminiBridge()) return '';
  try {
    return (window.localStorage.getItem(WEB_BYOK_GEMINI_KEY_STORAGE) || '').trim();
  } catch {
    return '';
  }
}

async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function extractGeminiCandidateText(data: unknown): string {
  const root = data as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const parts = root?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .map((p) => (typeof p?.text === 'string' ? p.text : ''))
    .join('')
    .trim();
}

async function discoverLiveBrowserModels(apiKey: string): Promise<string[]> {
  const found: string[] = [];
  try {
    const resp = await fetch(`${GEMINI_V1BETA_MODELS_BASE}?key=${encodeURIComponent(apiKey.trim())}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (resp.ok) {
      const root = (await resp.json()) as {
        models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
      };
      const allValid: string[] = [];
      for (const m of root.models || []) {
        const clean = normalizeDirectGeminiModel(m.name);
        const lower = clean.toLowerCase();
        if (
          !lower.startsWith('gemini-') ||
          lower.includes('embedding') ||
          lower.includes('imagen') ||
          lower.includes('veo') ||
          lower.includes('tts')
        ) {
          continue;
        }
        if ((m.supportedGenerationMethods || []).includes('generateContent')) {
          allValid.push(clean);
        }
      }
      for (const pref of PREFERRED_LIVE_FALLBACKS) {
        if (allValid.includes(pref) && !found.includes(pref)) found.push(pref);
      }
      for (const any of allValid) {
        if (any.toLowerCase().includes('flash') && !found.includes(any)) found.push(any);
      }
      for (const any of allValid) {
        if (!found.includes(any)) found.push(any);
      }
    }
  } catch {
    // Fall back to ordered static list below
  }
  if (found.length === 0) {
    return [...PREFERRED_LIVE_FALLBACKS];
  }
  return found;
}

async function executeSingleBrowserCall(
  apiKey: string,
  model: string,
  bodyPayload: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<
  | { ok: true; text: string; modelUsed: string; latencyMs: number }
  | { ok: false; statusCode: number; code: string; message: string; quotaExhausted: boolean }
> {
  const startedAt = performance.now();
  const endpoint = buildDirectGeminiEndpoint(model, apiKey);
  const maskedUrl = buildDirectGeminiEndpoint(model, maskApiKey(apiKey));

  for (let attempt = 0; ; attempt += 1) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(bodyPayload),
        signal,
      });

      const rawJson = await resp.json().catch(() => ({}));
      if (resp.ok) {
        const text = extractGeminiCandidateText(rawJson);
        return {
          ok: true,
          text: text || 'Connection Successful: JARVIS Brain Online',
          modelUsed: normalizeDirectGeminiModel(model),
          latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
        };
      }

      const retryable = resp.status === 429 || resp.status === 503 || resp.status === 500;
      if (retryable && attempt < MAX_GEMINI_RETRIES) {
        const waitMs = computeGeminiBackoffMs(attempt, resp.headers.get('Retry-After'));
        const ok = await sleepWithAbort(waitMs, signal);
        if (!ok) {
          throw new DOMException('Request aborted', 'AbortError');
        }
        continue;
      }

      const detail = (rawJson as { error?: { message?: string } })?.error?.message || '';
      const mapped = mapDirectGeminiHttpError(resp.status, detail, maskedUrl);
      return {
        ok: false,
        statusCode: resp.status,
        code: mapped.code,
        message: mapped.message,
        quotaExhausted: mapped.quotaExhausted,
      };
    } catch (error) {
      if (signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
        throw error;
      }
      if (attempt < MAX_GEMINI_RETRIES) {
        const waitMs = computeGeminiBackoffMs(attempt);
        const ok = await sleepWithAbort(waitMs, signal);
        if (!ok) {
          throw new DOMException('Request aborted', 'AbortError');
        }
        continue;
      }
      return {
        ok: false,
        statusCode: 0,
        code: 'NETWORK_ERROR',
        message: 'Network error contacting Gemini API. Check your internet connection and retry.',
        quotaExhausted: false,
      };
    }
  }
}

export interface DirectGeminiImagePart {
  mimeType: string;
  base64Data: string;
}

export async function generateDirectGeminiText(options: {
  requestId: string;
  prompt: string;
  systemInstruction?: string;
  model?: string;
  taskKind?: SmartGeminiTaskKind;
  apiKeyOverride?: string;
  imageParts?: DirectGeminiImagePart[];
  signal?: AbortSignal;
}): Promise<{ text: string; modelUsed: string; latencyMs: number }> {
  const imageParts = (options.imageParts || []).filter(
    (part) => Boolean(part?.base64Data && part.base64Data.trim()),
  );
  const keyStatus = getSavedGeminiKeyStatus();
  const baseRequestedModel =
    options.model || (imageParts.length > 0 ? keyStatus.visionModel : keyStatus.model);
  const model = normalizeDirectGeminiModel(
    options.taskKind
      ? resolveAutoSmartGeminiModel(
          options.taskKind,
          baseRequestedModel,
          keyStatus.visionModel,
          keyStatus.autoSmartRouting,
        )
      : baseRequestedModel,
  );

  if (
    hasNativeGeminiBridge() &&
    typeof window.JarvisNative?.generateGeminiDirectResponse === 'function' &&
    !options.apiKeyOverride
  ) {
    if (
      imageParts.length > 0 &&
      typeof window.JarvisNative?.generateGeminiMultimodalResponse === 'function'
    ) {
      return new Promise((resolve, reject) => {
        let settled = false;
        const cleanup = () => {
          window.removeEventListener('jarvis-gemini-direct-done', onDone);
          window.removeEventListener('jarvis-gemini-direct-error', onError);
          options.signal?.removeEventListener('abort', onAbort);
        };
        const onAbort = () => {
          if (settled) return;
          settled = true;
          cleanup();
          try {
            window.JarvisNative?.cancelGeminiDirectRequest?.(options.requestId);
          } catch {
            // Ignore cancel error
          }
          reject(new DOMException('Request aborted', 'AbortError'));
        };
        const onDone = (ev: Event) => {
          const d = (ev as CustomEvent<{ requestId?: string; text?: string; model?: string; latencyMs?: number }>).detail;
          if (!d || d.requestId !== options.requestId || settled) return;
          settled = true;
          cleanup();
          resolve({
            text: d.text || '',
            modelUsed: d.model || model,
            latencyMs: Number(d.latencyMs || 0),
          });
        };
        const onError = (ev: Event) => {
          const d = (ev as CustomEvent<{
            requestId?: string;
            statusCode?: number;
            errorCode?: string;
            message?: string;
            quotaExhausted?: boolean;
          }>).detail;
          if (!d || d.requestId !== options.requestId || settled) return;
          settled = true;
          cleanup();
          const err = new Error(d.message || 'Direct Gemini Vision API request failed.') as Error & {
            statusCode?: number;
            code?: string;
            quotaExhausted?: boolean;
          };
          err.statusCode = d.statusCode;
          err.code = d.errorCode;
          err.quotaExhausted = d.quotaExhausted;
          reject(err);
        };

        if (options.signal?.aborted) {
          onAbort();
          return;
        }
        window.addEventListener('jarvis-gemini-direct-done', onDone);
        window.addEventListener('jarvis-gemini-direct-error', onError);
        options.signal?.addEventListener('abort', onAbort, { once: true });

        const primaryImage = imageParts[0];
        const started = window.JarvisNative!.generateGeminiMultimodalResponse!(
          options.requestId,
          options.prompt,
          options.systemInstruction || '',
          model,
          primaryImage.base64Data.replace(/^data:[^;]+;base64,/i, ''),
          primaryImage.mimeType || 'image/jpeg',
        );
        if (!started) {
          settled = true;
          cleanup();
          reject(new Error('Native Gemini Vision client could not start request.'));
        }
      });
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener('jarvis-gemini-direct-done', onDone);
        window.removeEventListener('jarvis-gemini-direct-error', onError);
        options.signal?.removeEventListener('abort', onAbort);
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          window.JarvisNative?.cancelGeminiDirectRequest?.(options.requestId);
        } catch {
          // Ignore cancel error
        }
        reject(new DOMException('Request aborted', 'AbortError'));
      };
      const onDone = (ev: Event) => {
        const d = (ev as CustomEvent<{ requestId?: string; text?: string; model?: string; latencyMs?: number }>).detail;
        if (!d || d.requestId !== options.requestId || settled) return;
        settled = true;
        cleanup();
        resolve({
          text: d.text || '',
          modelUsed: d.model || model,
          latencyMs: Number(d.latencyMs || 0),
        });
      };
      const onError = (ev: Event) => {
        const d = (ev as CustomEvent<{
          requestId?: string;
          statusCode?: number;
          errorCode?: string;
          message?: string;
          quotaExhausted?: boolean;
        }>).detail;
        if (!d || d.requestId !== options.requestId || settled) return;
        settled = true;
        cleanup();
        const err = new Error(d.message || 'Direct Gemini API request failed.') as Error & {
          statusCode?: number;
          code?: string;
          quotaExhausted?: boolean;
        };
        err.statusCode = d.statusCode;
        err.code = d.errorCode;
        err.quotaExhausted = d.quotaExhausted;
        reject(err);
      };

      if (options.signal?.aborted) {
        onAbort();
        return;
      }
      window.addEventListener('jarvis-gemini-direct-done', onDone);
      window.addEventListener('jarvis-gemini-direct-error', onError);
      options.signal?.addEventListener('abort', onAbort, { once: true });

      const started = window.JarvisNative!.generateGeminiDirectResponse!(
        options.requestId,
        options.prompt,
        options.systemInstruction || '',
        model,
      );
      if (!started) {
        settled = true;
        cleanup();
        reject(new Error('Native Gemini client could not start request.'));
      }
    });
  }

  const apiKey = String(options.apiKeyOverride || getWebStoredApiKey()).trim();
  if (!apiKey) {
    const err = new Error(
      'No Gemini API key configured. Open Settings → AI Brain to add your Google AI Studio API key.',
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 401;
    err.code = 'MISSING_API_KEY';
    throw err;
  }

  const userParts: Array<Record<string, unknown>> = [{ text: options.prompt.trim() }];
  for (const img of imageParts) {
    const cleanBase64 = img.base64Data.replace(/^data:[^;]+;base64,/i, '').trim();
    if (!cleanBase64) continue;
    userParts.push({
      inlineData: {
        mimeType: img.mimeType || 'image/jpeg',
        data: cleanBase64,
      },
    });
  }

  const bodyPayload: Record<string, unknown> = {
    contents: [{ role: 'user', parts: userParts }],
  };
  if (options.systemInstruction?.trim()) {
    bodyPayload.systemInstruction = {
      parts: [{ text: options.systemInstruction.trim() }],
    };
  }

  const firstAttempt = await executeSingleBrowserCall(apiKey, model, bodyPayload, options.signal);
  if (firstAttempt.ok) {
    return {
      text: firstAttempt.text,
      modelUsed: firstAttempt.modelUsed,
      latencyMs: firstAttempt.latencyMs,
    };
  }

  // On HTTP 404 (e.g. deprecated gemini-1.5-flash), auto-discover live models enabled for this key
  if (firstAttempt.statusCode === 404) {
    const candidates = await discoverLiveBrowserModels(apiKey);
    for (const candidate of candidates) {
      if (candidate.toLowerCase() === model.toLowerCase()) continue;
      const retry = await executeSingleBrowserCall(apiKey, candidate, bodyPayload, options.signal);
      if (retry.ok) {
        savePersonalGeminiModel(candidate);
        return {
          text: retry.text,
          modelUsed: retry.modelUsed,
          latencyMs: retry.latencyMs,
        };
      }
      if (retry.statusCode !== 404 && retry.statusCode !== 0) {
        const err = new Error(retry.message) as Error & {
          statusCode?: number;
          code?: string;
          quotaExhausted?: boolean;
        };
        err.statusCode = retry.statusCode;
        err.code = retry.code;
        err.quotaExhausted = retry.quotaExhausted;
        throw err;
      }
    }
  }

  const err = new Error(firstAttempt.message) as Error & {
    statusCode?: number;
    code?: string;
    quotaExhausted?: boolean;
  };
  err.statusCode = firstAttempt.statusCode;
  err.code = firstAttempt.code;
  err.quotaExhausted = firstAttempt.quotaExhausted;
  throw err;
}

export async function testDirectGeminiKey(
  apiKeyOverride?: string,
  modelOverride?: string,
): Promise<AiProviderTestResponse> {
  const model = normalizeDirectGeminiModel(modelOverride || getSavedGeminiKeyStatus().model);

  if (
    hasNativeGeminiBridge() &&
    typeof window.JarvisNative?.testGeminiApiKey === 'function'
  ) {
    const requestId = `gem_test_${Date.now()}`;
    return new Promise<AiProviderTestResponse>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        window.removeEventListener('jarvis-gemini-test-result', onResult);
        resolve({
          ok: false,
          providerId: 'gemini',
          configured: getSavedGeminiKeyStatus().hasKey || Boolean(apiKeyOverride?.trim()),
          reachable: false,
          latencyMs: 0,
          modelTested: model,
          message: 'Timed out contacting Google Gemini API. Check your internet connection.',
        });
      }, 30000);

      const onResult = (ev: Event) => {
        const d = (ev as CustomEvent<{
          requestId?: string;
          ok?: boolean;
          model?: string;
          latencyMs?: number;
          statusCode?: number;
          errorCode?: string;
          message?: string;
          quotaExhausted?: boolean;
        }>).detail;
        if (!d || d.requestId !== requestId || settled) return;
        settled = true;
        window.clearTimeout(timer);
        window.removeEventListener('jarvis-gemini-test-result', onResult);
        resolve({
          ok: Boolean(d.ok),
          providerId: 'gemini',
          configured: d.errorCode !== 'MISSING_API_KEY',
          reachable: Boolean(d.ok),
          latencyMs: Number(d.latencyMs || 0),
          modelTested: d.model || model,
          statusCode: d.statusCode,
          quotaExhausted: Boolean(d.quotaExhausted),
          message: d.ok
            ? 'Connection Successful: JARVIS Brain Online'
            : d.message || 'Gemini key verification failed.',
        });
      };

      window.addEventListener('jarvis-gemini-test-result', onResult);
      window.JarvisNative!.testGeminiApiKey!(requestId, apiKeyOverride || '', model);
    });
  }

  try {
    const res = await generateDirectGeminiText({
      requestId: `gem_web_test_${Date.now()}`,
      prompt: GEMINI_TEST_PROMPT,
      model,
      apiKeyOverride,
    });
    return {
      ok: true,
      providerId: 'gemini',
      configured: true,
      reachable: true,
      latencyMs: res.latencyMs,
      modelTested: res.modelUsed,
      message: 'Connection Successful: JARVIS Brain Online',
    };
  } catch (err) {
    const typed = err as Error & { statusCode?: number; code?: string; quotaExhausted?: boolean };
    return {
      ok: false,
      providerId: 'gemini',
      configured: typed.code !== 'MISSING_API_KEY',
      reachable: false,
      latencyMs: 0,
      modelTested: model,
      statusCode: typed.statusCode,
      quotaExhausted: Boolean(typed.quotaExhausted),
      message: typed.message || 'Gemini connection failed.',
    };
  }
}
