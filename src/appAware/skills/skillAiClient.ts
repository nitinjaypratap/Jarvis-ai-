import type { KeyValueStorageLike } from '../data/appChatStore';

export type SkillAiProvider = 'gemini' | 'openai_compatible';

export interface SkillAiConfig {
  readonly provider: SkillAiProvider;
  readonly apiKey: string;
  readonly model: string;
  readonly baseUrl?: string;
}

export interface SkillAiCallOptions {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export type SkillAiCallResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly error: string };

export type ExtractJsonResult =
  | { readonly ok: true; readonly data: unknown; readonly rawJson: string }
  | { readonly ok: false; readonly error: string };

export const SKILL_AI_CONFIG_STORAGE_KEY = 'jarvis_app_aware_skill_ai_config_v1';
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
export const DEFAULT_OPENAI_COMPAT_MODEL = 'gpt-4o-mini';
export const DEFAULT_OPENAI_COMPAT_BASE_URL = 'https://api.openai.com/v1';

const DEFAULT_TIMEOUT_MS = 25_000;

function getDefaultStorage(): KeyValueStorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getDefaultModelForProvider(provider: SkillAiProvider): string {
  return provider === 'gemini' ? DEFAULT_GEMINI_MODEL : DEFAULT_OPENAI_COMPAT_MODEL;
}

export function getDefaultSkillAiConfig(): SkillAiConfig {
  return {
    provider: 'gemini',
    apiKey: '',
    model: DEFAULT_GEMINI_MODEL,
    baseUrl: '',
  };
}

/**
 * Loads the user-supplied BYOK AI config from localStorage.
 * Never provides or falls back to any hardcoded API key.
 */
export function loadSkillAiConfig(storage?: KeyValueStorageLike | null): SkillAiConfig {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) return getDefaultSkillAiConfig();
  try {
    const raw = target.getItem(SKILL_AI_CONFIG_STORAGE_KEY);
    if (!raw) return getDefaultSkillAiConfig();
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const provider: SkillAiProvider =
      parsed.provider === 'openai_compatible' ? 'openai_compatible' : 'gemini';
    const apiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '';
    const model =
      typeof parsed.model === 'string' && parsed.model.trim()
        ? parsed.model.trim()
        : getDefaultModelForProvider(provider);
    const baseUrl = typeof parsed.baseUrl === 'string' ? parsed.baseUrl.trim() : '';
    return { provider, apiKey, model, baseUrl };
  } catch {
    return getDefaultSkillAiConfig();
  }
}

export function saveSkillAiConfig(
  config: SkillAiConfig,
  storage?: KeyValueStorageLike | null,
): void {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) return;
  try {
    target.setItem(
      SKILL_AI_CONFIG_STORAGE_KEY,
      JSON.stringify({
        provider: config.provider,
        apiKey: config.apiKey.trim(),
        model: config.model.trim() || getDefaultModelForProvider(config.provider),
        baseUrl: (config.baseUrl ?? '').trim(),
      }),
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearSkillAiKey(storage?: KeyValueStorageLike | null): SkillAiConfig {
  const existing = loadSkillAiConfig(storage);
  const cleared: SkillAiConfig = {
    ...existing,
    apiKey: '',
  };
  saveSkillAiConfig(cleared, storage);
  return cleared;
}

/**
 * Strips markdown fences (```json ... ```) and surrounding prose, then extracts
 * and parses the first balanced JSON object safely without throwing.
 */
export function extractJsonObject(rawText: string): ExtractJsonResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: 'AI returned an empty response.' };
  }

  // 1. Prefer fenced code block if present
  const fenceMatch = trimmed.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  const candidatePool = fenceMatch ? fenceMatch[1].trim() : trimmed;

  // 2. Fast path if candidate itself is valid JSON object
  if (candidatePool.startsWith('{') && candidatePool.endsWith('}')) {
    try {
      const parsed = JSON.parse(candidatePool) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { ok: true, data: parsed, rawJson: candidatePool };
      }
    } catch {
      // Fall through to balanced-brace extraction
    }
  }

  // 3. Scan for first balanced {...} respecting quoted strings and escapes
  const start = candidatePool.indexOf('{');
  if (start < 0) {
    return {
      ok: false,
      error: 'Could not find a JSON object in the AI response.',
    };
  }

  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;

  for (let i = start; i < candidatePool.length; i += 1) {
    const ch = candidatePool[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }

  if (end < 0) {
    return {
      ok: false,
      error: 'JSON object in AI response appears truncated or incomplete.',
    };
  }

  const slice = candidatePool.slice(start, end + 1);
  try {
    const parsed = JSON.parse(slice) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Extracted JSON is not an object.' };
    }
    return { ok: true, data: parsed, rawJson: slice };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Syntax error';
    return { ok: false, error: `Invalid JSON in AI response: ${detail}` };
  }
}

function isAllowedEndpointUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function formatHttpError(status: number, bodyText: string): string {
  if (status === 401 || status === 403) {
    return `Authentication failed (HTTP ${status}). Check your API key in AI Provider Settings.`;
  }
  if (status === 429) {
    return 'Rate limit or quota reached (HTTP 429). Wait a moment and try again.';
  }
  const snippet = bodyText.trim().slice(0, 140);
  return snippet
    ? `AI provider returned HTTP ${status}: ${snippet}`
    : `AI provider returned HTTP ${status}.`;
}

/**
 * Vendor-agnostic BYOK AI caller using plain fetch (no SDK dependencies).
 * Supports Gemini REST and OpenAI-compatible /chat/completions endpoints.
 */
export async function callSkillAi(
  systemPrompt: string,
  userPrompt: string,
  config: SkillAiConfig,
  options: SkillAiCallOptions = {},
): Promise<SkillAiCallResult> {
  const apiKey = config.apiKey.trim();
  const baseUrlRaw = (config.baseUrl ?? '').trim().replace(/\/+$/, '');
  const isLocalEndpoint =
    config.provider === 'openai_compatible' &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(baseUrlRaw);

  if (!apiKey && !isLocalEndpoint) {
    return {
      ok: false,
      error:
        'No API key configured. Open AI Provider Settings to enter your own key, or use the Offline Template.',
    };
  }

  const fetchFn = options.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : null);
  if (!fetchFn) {
    return { ok: false, error: 'Fetch API is unavailable in this runtime.' };
  }

  const model = config.model.trim() || getDefaultModelForProvider(config.provider);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (config.provider === 'gemini') {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model,
      )}:generateContent`;

      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: userPrompt }],
            },
          ],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (!response.ok) {
        const bodyText = await response.text().catch(() => '');
        return { ok: false, error: formatHttpError(response.status, bodyText) };
      }

      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text =
        data.candidates?.[0]?.content?.parts
          ?.map((p) => (typeof p.text === 'string' ? p.text : ''))
          .join('')
          .trim() ?? '';

      if (!text) {
        return { ok: false, error: 'Gemini returned an empty response.' };
      }
      return { ok: true, text };
    }

    // OpenAI-compatible /chat/completions endpoint
    const resolvedBase = baseUrlRaw || DEFAULT_OPENAI_COMPAT_BASE_URL;
    if (!isAllowedEndpointUrl(resolvedBase)) {
      return {
        ok: false,
        error: 'Base URL must be a valid http:// or https:// endpoint.',
      };
    }

    const endpoint = resolvedBase.endsWith('/chat/completions')
      ? resolvedBase
      : `${resolvedBase}/chat/completions`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    if (!response.ok) {
      const bodyText = await response.text().catch(() => '');
      return { ok: false, error: formatHttpError(response.status, bodyText) };
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim() ?? '';
    if (!text) {
      return { ok: false, error: 'AI endpoint returned an empty response.' };
    }
    return { ok: true, text };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        error: `Request timed out after ${Math.round(timeoutMs / 1000)}s. Check your network and try again.`,
      };
    }
    const msg = err instanceof Error ? err.message : 'Network error';
    if (/failed to fetch|networkerror|cors/i.test(msg)) {
      return {
        ok: false,
        error: 'Network or CORS error calling AI provider. Verify connectivity and endpoint URL.',
      };
    }
    return { ok: false, error: `AI request failed: ${msg}` };
  } finally {
    clearTimeout(timer);
  }
}
