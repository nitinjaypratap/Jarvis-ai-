import { isNativeAndroid } from './nativeBridge';
import type { AiProviderTestResponse } from '../types/ai';

export const DEFAULT_DIRECT_GEMINI_MODEL = 'gemini-1.5-flash';
export const WEB_BYOK_GEMINI_KEY_STORAGE = 'jarvis_user_gemini_api_key_v1';
export const WEB_BYOK_GEMINI_MODEL_STORAGE = 'jarvis_user_gemini_model_v1';

export const DIRECT_GEMINI_MODELS = [
  'gemini-1.5-flash',
  'gemini-2.0-flash',
  'gemini-2.5-flash',
  'gemini-1.5-pro',
] as const;

export const MAX_GEMINI_RETRIES = 3;
export const INITIAL_GEMINI_BACKOFF_MS = 1000;
export const MAX_GEMINI_BACKOFF_MS = 8000;

export interface GeminiKeyStatus {
  hasKey: boolean;
  maskedKey: string;
  model: string;
  encrypted: boolean;
  source: 'android_keystore' | 'web_local' | 'none';
}

export function maskApiKey(rawKey: string): string {
  const clean = String(rawKey || '').trim();
  if (!clean) return '';
  if (clean.length <= 8) return '****';
  return `${clean.slice(0, 4)}...${clean.slice(-4)}`;
}

export function normalizeDirectGeminiModel(rawModel?: string | null): string {
  const candidate = String(rawModel || '').trim().replace(/^models\//, '');
  if (!candidate) return DEFAULT_DIRECT_GEMINI_MODEL;
  // Clean path-unsafe characters
  const cleaned = candidate.replace(/[^a-zA-Z0-9._-]/g, '');
  return cleaned || DEFAULT_DIRECT_GEMINI_MODEL;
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

export function mapDirectGeminiHttpError(statusCode: number, detail?: string): {
  code: string;
  message: string;
  quotaExhausted: boolean;
} {
  const cleanDetail = String(detail || '').trim();
  const lower = cleanDetail.toLowerCase();

  if (statusCode === 429) {
    return {
      code: 'QUOTA_EXCEEDED',
      message:
        'Gemini API rate limit / quota reached (HTTP 429). Wait a moment and retry, or check your Google AI Studio quota.',
      quotaExhausted: true,
    };
  }
  if (statusCode === 400 && (lower.includes('api key') || lower.includes('key not valid'))) {
    return {
      code: 'INVALID_API_KEY',
      message:
        'Invalid Gemini API key. Verify your key from Google AI Studio in Settings → AI Brain.',
      quotaExhausted: false,
    };
  }
  if (statusCode === 401 || statusCode === 403) {
    return {
      code: 'INVALID_API_KEY',
      message: `Gemini API key rejected (HTTP ${statusCode}). Check key permissions in Google AI Studio.`,
      quotaExhausted: false,
    };
  }
  if (statusCode === 404) {
    return {
      code: 'MODEL_NOT_FOUND',
      message: `Selected Gemini model was not found (HTTP 404). Switch to '${DEFAULT_DIRECT_GEMINI_MODEL}' in Settings → AI Brain.`,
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

export function getSavedGeminiKeyStatus(): GeminiKeyStatus {
  if (hasNativeGeminiBridge()) {
    try {
      const parsed = JSON.parse(window.JarvisNative!.getGeminiKeyStatus!()) as {
        hasKey?: boolean;
        maskedKey?: string;
        model?: string;
        encrypted?: boolean;
      };
      return {
        hasKey: Boolean(parsed.hasKey),
        maskedKey: parsed.maskedKey || '',
        model: normalizeDirectGeminiModel(parsed.model),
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
      return {
        hasKey: storedKey.length > 0,
        maskedKey: maskApiKey(storedKey),
        model: normalizeDirectGeminiModel(storedModel),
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
        encrypted?: boolean;
      };
      return {
        hasKey: Boolean(res.hasKey),
        maskedKey: res.maskedKey || '',
        model: normalizeDirectGeminiModel(res.model || cleanModel),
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

export async function generateDirectGeminiText(options: {
  requestId: string;
  prompt: string;
  systemInstruction?: string;
  model?: string;
  apiKeyOverride?: string;
  signal?: AbortSignal;
}): Promise<{ text: string; modelUsed: string; latencyMs: number }> {
  const model = normalizeDirectGeminiModel(options.model || getSavedGeminiKeyStatus().model);

  // Route through Android native OkHttp + EncryptedSharedPreferences when running inside APK
  if (
    hasNativeGeminiBridge() &&
    typeof window.JarvisNative?.generateGeminiDirectResponse === 'function' &&
    !options.apiKeyOverride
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

  // Browser direct REST call with exponential backoff
  const apiKey = String(options.apiKeyOverride || getWebStoredApiKey()).trim();
  if (!apiKey) {
    const err = new Error(
      'No Gemini API key configured. Open Settings → AI Brain to add your free Google AI Studio API key.',
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 401;
    err.code = 'MISSING_API_KEY';
    throw err;
  }

  const startedAt = performance.now();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const bodyPayload: Record<string, unknown> = {
    contents: [{ role: 'user', parts: [{ text: options.prompt.trim() }] }],
    generationConfig: { temperature: 0.7, maxOutputTokens: 1024 },
  };
  if (options.systemInstruction?.trim()) {
    bodyPayload.systemInstruction = {
      parts: [{ text: options.systemInstruction.trim() }],
    };
  }

  for (let attempt = 0; ; attempt += 1) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(bodyPayload),
        signal: options.signal,
      });

      const rawJson = await resp.json().catch(() => ({}));
      if (resp.ok) {
        const text = extractGeminiCandidateText(rawJson);
        if (!text) {
          throw new Error('Gemini returned an empty response. Try rephrasing your prompt.');
        }
        return {
          text,
          modelUsed: model,
          latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
        };
      }

      const retryable = resp.status === 429 || resp.status === 503 || resp.status === 500;
      if (retryable && attempt < MAX_GEMINI_RETRIES) {
        const waitMs = computeGeminiBackoffMs(attempt, resp.headers.get('Retry-After'));
        const ok = await sleepWithAbort(waitMs, options.signal);
        if (!ok) {
          throw new DOMException('Request aborted', 'AbortError');
        }
        continue;
      }

      const detail = (rawJson as { error?: { message?: string } })?.error?.message || '';
      const mapped = mapDirectGeminiHttpError(resp.status, detail);
      const err = new Error(mapped.message) as Error & {
        statusCode?: number;
        code?: string;
        quotaExhausted?: boolean;
      };
      err.statusCode = resp.status;
      err.code = mapped.code;
      err.quotaExhausted = mapped.quotaExhausted;
      throw err;
    } catch (error) {
      if (options.signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
        throw error;
      }
      if ((error as { statusCode?: number }).statusCode) {
        throw error;
      }
      if (attempt < MAX_GEMINI_RETRIES) {
        const waitMs = computeGeminiBackoffMs(attempt);
        const ok = await sleepWithAbort(waitMs, options.signal);
        if (!ok) {
          throw new DOMException('Request aborted', 'AbortError');
        }
        continue;
      }
      const err = new Error(
        'Network error contacting Gemini API. Check your internet connection and retry.',
      ) as Error & { statusCode?: number; code?: string };
      err.statusCode = 0;
      err.code = 'NETWORK_ERROR';
      throw err;
    }
  }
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
            ? `Direct Gemini API connected (${d.model || model}).`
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
      prompt: 'Reply with exactly: OK',
      systemInstruction: 'You are a connectivity test. Answer briefly.',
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
      message: `Direct Gemini API connected (${res.modelUsed}).`,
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
