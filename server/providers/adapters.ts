import { GoogleGenAI, type Content, type Part } from '@google/genai';
import type {
  AIProvider,
  AIProviderCapabilities,
  AiGenerateRequest,
  AiGenerateResult,
  DiscoveredModelInfo,
  ProviderTestResult,
  ServerAiProviderId,
} from './types';
import {
  BASELINE_FREE_GEMINI_MODELS,
  DEFAULT_GEMINI_MODEL,
  buildPersonalAiSystemInstruction,
  formatGeminiUserError,
  formatPromptWithAttachmentText,
  isFreeTierGeminiTextModel,
  isQuotaExhaustedError,
  resolveGeminiModel,
  sanitizeErrorMessage,
} from './validation';

function estimateUsage(promptText: string, responseText: string) {
  const promptTokens = Math.max(1, Math.ceil(promptText.length / 4));
  const completionTokens = Math.max(1, Math.ceil(responseText.length / 4));
  return {
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
  };
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 45000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isLocalhostUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      /^192\.168\.\d+\.\d+$/.test(host) ||
      /^10\.\d+\.\d+\.\d+$/.test(host)
    );
  } catch {
    return false;
  }
}

export class GeminiFreeProvider implements AIProvider {
  readonly id: ServerAiProviderId = 'gemini';
  readonly label = 'Gemini Free Tier';
  readonly isLocal = false;
  readonly defaultModel = DEFAULT_GEMINI_MODEL;
  readonly models = [...BASELINE_FREE_GEMINI_MODELS];
  readonly envHint = 'GEMINI_API_KEY (server env)';
  readonly supportsVision = true;
  readonly supportsEmbeddings = true;
  readonly supportsToolCalling = true;
  readonly capabilities: AIProviderCapabilities = {
    text: true,
    vision: true,
    code: true,
    embeddings: true,
    toolCalling: true,
    streaming: true,
    local: false,
  };

  private cachedDiscoveredIds = new Set<string>(BASELINE_FREE_GEMINI_MODELS);
  private cacheExpiresAt = 0;

  isConfigured(): boolean {
    return Boolean(createGeminiClient());
  }

  getKnownFreeModels(): Set<string> {
    return this.cachedDiscoveredIds;
  }

  async discoverModels(signal?: AbortSignal): Promise<{
    discoveredLive: boolean;
    models: DiscoveredModelInfo[];
    error?: string;
  }> {
    const baselineEntries: DiscoveredModelInfo[] = [
      {
        id: 'gemini-4-hydrogen',
        displayName: 'Gemini 4 Hydrogen (Free Tier Primary)',
        providerId: 'gemini',
        isFreeTier: true,
        supportsVision: true,
        supportsCode: true,
        description: 'Fast multimodal free-tier default for chat, coding, and vision.',
      },
      {
        id: 'gemini-3.5-flash-lite',
        displayName: 'Gemini 3.5 Flash Lite (Free Tier Fast)',
        providerId: 'gemini',
        isFreeTier: true,
        supportsVision: true,
        supportsCode: true,
        description: 'Lightweight high-speed free-tier model.',
      },
    ];

    const ai = createGeminiClient();
    if (!ai) {
      return {
        discoveredLive: false,
        models: baselineEntries,
        error: 'GEMINI_API_KEY is not configured on the server.',
      };
    }

    if (Date.now() < this.cacheExpiresAt && this.cachedDiscoveredIds.size > 0) {
      return {
        discoveredLive: true,
        models: Array.from(this.cachedDiscoveredIds).map((id) => {
          const base = baselineEntries.find((b) => b.id === id);
          return (
            base || {
              id,
              displayName: id,
              providerId: 'gemini',
              isFreeTier: true,
              supportsVision: true,
              supportsCode: true,
              description: 'Discovered free-tier Gemini model.',
            }
          );
        }),
      };
    }

    try {
      const discoveredMap = new Map<string, DiscoveredModelInfo>(
        baselineEntries.map((m) => [m.id, m]),
      );
      const pager = await ai.models.list({ config: { pageSize: 50, abortSignal: signal } });
      for await (const model of pager) {
        if (signal?.aborted) break;
        const cleanId = (model.name || '').replace(/^models\//i, '').trim();
        if (!cleanId || !isFreeTierGeminiTextModel(cleanId)) continue;
        const actions = model.supportedActions || [];
        if (actions.length > 0 && !actions.includes('generateContent')) continue;
        if (!discoveredMap.has(cleanId)) {
          discoveredMap.set(cleanId, {
            id: cleanId,
            displayName: model.displayName || cleanId,
            providerId: 'gemini',
            isFreeTier: true,
            supportsVision: true,
            supportsCode: true,
            description: model.description || 'Discovered free-tier Gemini model.',
          });
        }
      }
      this.cachedDiscoveredIds = new Set(discoveredMap.keys());
      this.cacheExpiresAt = Date.now() + 5 * 60 * 1000;
      return {
        discoveredLive: true,
        models: Array.from(discoveredMap.values()),
      };
    } catch (err) {
      return {
        discoveredLive: false,
        models: baselineEntries,
        error: formatGeminiUserError(err),
      };
    }
  }

  private buildContents(req: AiGenerateRequest): Content[] {
    const turns: Content[] = [];
    for (const msg of req.conversationHistory || []) {
      turns.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }],
      });
    }

    const promptBody = formatPromptWithAttachmentText(req);
    const currentParts: Part[] = [];
    for (const att of req.attachments || []) {
      if (att.kind === 'image' && att.base64Data && att.mimeType.startsWith('image/')) {
        currentParts.push({
          inlineData: {
            mimeType: att.mimeType,
            data: att.base64Data,
          },
        });
      }
    }
    currentParts.push({ text: promptBody });
    turns.push({ role: 'user', parts: currentParts });
    return turns;
  }

  async testConnection(signal: AbortSignal): Promise<ProviderTestResult> {
    const startedAt = Date.now();
    const ai = createGeminiClient();
    if (!ai) {
      return {
        ok: false,
        providerId: this.id,
        configured: false,
        reachable: false,
        latencyMs: Date.now() - startedAt,
        modelTested: this.defaultModel,
        message: 'Gemini API Key missing or invalid. Configure GEMINI_API_KEY on the server or switch to Local AI.',
      };
    }

    try {
      const response = await ai.models.generateContent({
        model: this.defaultModel,
        contents: 'Reply with OK.',
        config: { abortSignal: signal },
      });
      return {
        ok: Boolean(response.text),
        providerId: this.id,
        configured: true,
        reachable: true,
        latencyMs: Date.now() - startedAt,
        modelTested: this.defaultModel,
        message: `Connected to Gemini Free Tier (${this.defaultModel}).`,
      };
    } catch (err) {
      return {
        ok: false,
        providerId: this.id,
        configured: true,
        reachable: false,
        quotaExhausted: isQuotaExhaustedError(err),
        latencyMs: Date.now() - startedAt,
        modelTested: this.defaultModel,
        message: formatGeminiUserError(err),
      };
    }
  }

  async generateText(req: AiGenerateRequest, signal: AbortSignal): Promise<AiGenerateResult> {
    const startedAt = Date.now();
    const ai = createGeminiClient();
    if (!ai) {
      throw new Error(
        'Gemini API Key missing or invalid. Configure GEMINI_API_KEY on the server or switch to Local AI.',
      );
    }

    const resolvedModel = resolveGeminiModel(req.model, this.cachedDiscoveredIds);
    if (resolvedModel.ok === false) {
      throw new Error(resolvedModel.error);
    }

    const modelUsed = resolvedModel.model;
    const systemInstruction = buildPersonalAiSystemInstruction(req);
    const contents = this.buildContents(req);
    const promptBody = formatPromptWithAttachmentText(req);

    try {
      const response = await ai.models.generateContent({
        model: modelUsed,
        contents,
        config: {
          systemInstruction,
          abortSignal: signal,
          ...(req.outputMode === 'structured_json'
            ? { responseMimeType: 'application/json' }
            : {}),
        },
      });

      const text = response.text?.trim() || '';
      if (!text) {
        throw new Error('Gemini returned an empty response.');
      }

      const usageMeta = response.usageMetadata;
      const fallbackUsage = estimateUsage(promptBody, text);
      return {
        providerId: this.id,
        modelUsed,
        text,
        latencyMs: Date.now() - startedAt,
        usage: {
          promptTokens: usageMeta?.promptTokenCount ?? fallbackUsage.promptTokens,
          completionTokens: usageMeta?.candidatesTokenCount ?? fallbackUsage.completionTokens,
          totalTokens: usageMeta?.totalTokenCount ?? fallbackUsage.totalTokens,
        },
        citations: [],
      };
    } catch (err) {
      if (signal.aborted) {
        throw new Error('Request cancelled.');
      }
      throw new Error(formatGeminiUserError(err));
    }
  }

  async streamText(
    req: AiGenerateRequest,
    onDelta: (chunk: string) => void,
    signal: AbortSignal,
  ): Promise<AiGenerateResult> {
    const startedAt = Date.now();
    const ai = createGeminiClient();
    if (!ai) {
      throw new Error(
        'Gemini API Key missing or invalid. Configure GEMINI_API_KEY on the server or switch to Local AI.',
      );
    }

    const resolvedModel = resolveGeminiModel(req.model, this.cachedDiscoveredIds);
    if (resolvedModel.ok === false) {
      throw new Error(resolvedModel.error);
    }

    const modelUsed = resolvedModel.model;
    const systemInstruction = buildPersonalAiSystemInstruction(req);
    const contents = this.buildContents(req);
    const promptBody = formatPromptWithAttachmentText(req);

    let fullText = '';
    let usageMeta:
      | { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number }
      | undefined;

    try {
      const stream = await ai.models.generateContentStream({
        model: modelUsed,
        contents,
        config: {
          systemInstruction,
          abortSignal: signal,
          ...(req.outputMode === 'structured_json'
            ? { responseMimeType: 'application/json' }
            : {}),
        },
      });

      for await (const chunk of stream) {
        if (signal.aborted) {
          throw new Error('Request cancelled.');
        }
        const deltaText = chunk.text;
        if (deltaText) {
          fullText += deltaText;
          onDelta(deltaText);
        }
        if (chunk.usageMetadata) {
          usageMeta = chunk.usageMetadata;
        }
      }
    } catch (err) {
      if (signal.aborted) {
        throw new Error('Request cancelled.');
      }
      throw new Error(formatGeminiUserError(err));
    }

    if (!fullText.trim()) {
      throw new Error('Gemini stream completed without output.');
    }

    const fallbackUsage = estimateUsage(promptBody, fullText);
    return {
      providerId: this.id,
      modelUsed,
      text: fullText,
      latencyMs: Date.now() - startedAt,
      usage: {
        promptTokens: usageMeta?.promptTokenCount ?? fallbackUsage.promptTokens,
        completionTokens: usageMeta?.candidatesTokenCount ?? fallbackUsage.completionTokens,
        totalTokens: usageMeta?.totalTokenCount ?? fallbackUsage.totalTokens,
      },
      citations: [],
    };
  }
}

export class OllamaLocalProvider implements AIProvider {
  readonly id: ServerAiProviderId = 'ollama';
  readonly label = 'Ollama (Local)';
  readonly isLocal = true;
  readonly defaultModel = 'llama3.2:latest';
  readonly models = ['llama3.2:latest', 'qwen2.5:7b', 'deepseek-r1:8b'];
  readonly envHint = 'OLLAMA_BASE_URL (default http://127.0.0.1:11434)';
  readonly supportsVision = true;
  readonly supportsEmbeddings = true;
  readonly supportsToolCalling = true;
  readonly capabilities: AIProviderCapabilities = {
    text: true,
    vision: true,
    code: true,
    embeddings: true,
    toolCalling: true,
    streaming: true,
    local: true,
  };

  private getBaseUrl(): string {
    return (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  }

  isConfigured(): boolean {
    return Boolean(process.env.OLLAMA_BASE_URL?.trim());
  }

  async discoverModels(signal?: AbortSignal): Promise<{
    discoveredLive: boolean;
    models: DiscoveredModelInfo[];
    error?: string;
  }> {
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const timeout = setTimeout(() => controller.abort(), 1600);

    try {
      const resp = await fetch(`${this.getBaseUrl()}/api/tags`, { signal: controller.signal });
      if (!resp.ok) {
        return {
          discoveredLive: false,
          models: [],
          error: `Ollama returned HTTP ${resp.status}.`,
        };
      }
      const data = (await resp.json()) as { models?: Array<{ name: string }> };
      const list = Array.isArray(data.models) ? data.models : [];
      return {
        discoveredLive: true,
        models: list.map((m) => ({
          id: m.name,
          displayName: m.name,
          providerId: 'ollama',
          isFreeTier: true,
          supportsVision: /llava|vision|gemma3|qwen2\.5vl|minicpm/i.test(m.name),
          supportsCode: true,
          description: 'Installed locally in Ollama.',
        })),
      };
    } catch {
      return {
        discoveredLive: false,
        models: [],
        error: 'Local Ollama daemon is not running.',
      };
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  async testConnection(signal: AbortSignal): Promise<ProviderTestResult> {
    const startedAt = Date.now();
    const discovered = await this.discoverModels(signal);
    if (!discovered.discoveredLive) {
      return {
        ok: false,
        providerId: this.id,
        configured: this.isConfigured(),
        reachable: false,
        latencyMs: Date.now() - startedAt,
        modelTested: this.defaultModel,
        message: discovered.error || 'Local Ollama daemon is not reachable.',
      };
    }
    const count = discovered.models.length;
    return {
      ok: count > 0,
      providerId: this.id,
      configured: true,
      reachable: true,
      latencyMs: Date.now() - startedAt,
      modelTested: discovered.models[0]?.id || this.defaultModel,
      message:
        count > 0
          ? `Connected to local Ollama (${count} installed model${count === 1 ? '' : 's'}).`
          : 'Ollama is reachable, but no local models are pulled yet (run: ollama pull llama3.2).',
    };
  }

  private buildMessages(req: AiGenerateRequest) {
    const systemInstruction = buildPersonalAiSystemInstruction(req);
    const promptBody = formatPromptWithAttachmentText(req);
    const historyMsgs = (req.conversationHistory || []).map((turn) => ({
      role: turn.role,
      content: turn.content,
    }));
    const images = (req.attachments || [])
      .filter((a) => a.kind === 'image' && a.base64Data)
      .map((a) => a.base64Data as string);

    return {
      promptBody,
      messages: [
        { role: 'system', content: systemInstruction },
        ...historyMsgs,
        {
          role: 'user',
          content: promptBody,
          ...(images.length > 0 ? { images } : {}),
        },
      ],
    };
  }

  async generateText(req: AiGenerateRequest, signal: AbortSignal): Promise<AiGenerateResult> {
    const startedAt = Date.now();
    const modelUsed = req.model || this.defaultModel;
    const { promptBody, messages } = this.buildMessages(req);
    const resp = await fetch(`${this.getBaseUrl()}/api/chat`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelUsed,
        stream: false,
        messages,
      }),
    });

    if (!resp.ok) {
      throw new Error(`Ollama returned HTTP ${resp.status}. Make sure Ollama is running and the model is pulled.`);
    }

    const data = (await resp.json()) as { message?: { content?: string } };
    const text = data.message?.content?.trim() || '';
    if (!text) {
      throw new Error('Ollama returned an empty response.');
    }

    return {
      providerId: this.id,
      modelUsed,
      text,
      latencyMs: Date.now() - startedAt,
      usage: estimateUsage(promptBody, text),
      citations: [],
    };
  }

  async streamText(
    req: AiGenerateRequest,
    onDelta: (chunk: string) => void,
    signal: AbortSignal,
  ): Promise<AiGenerateResult> {
    const startedAt = Date.now();
    const modelUsed = req.model || this.defaultModel;
    const { promptBody, messages } = this.buildMessages(req);
    const resp = await fetch(`${this.getBaseUrl()}/api/chat`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelUsed,
        stream: true,
        messages,
      }),
    });

    if (!resp.ok || !resp.body) {
      throw new Error(`Ollama returned HTTP ${resp.status}. Make sure Ollama is running locally.`);
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';

    while (true) {
      if (signal.aborted) throw new Error('Request cancelled.');
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed) as { message?: { content?: string } };
          const delta = parsed.message?.content;
          if (delta) {
            fullText += delta;
            onDelta(delta);
          }
        } catch {
          // Ignore incomplete NDJSON line
        }
      }
    }

    if (!fullText.trim()) {
      throw new Error('Ollama stream ended without output.');
    }

    return {
      providerId: this.id,
      modelUsed,
      text: fullText,
      latencyMs: Date.now() - startedAt,
      usage: estimateUsage(promptBody, fullText),
      citations: [],
    };
  }
}

class LocalOpenAICompatibleProvider implements AIProvider {
  readonly id: ServerAiProviderId;
  readonly label: string;
  readonly isLocal = true;
  readonly defaultModel: string;
  readonly models: string[];
  readonly envHint: string;
  readonly capabilities: AIProviderCapabilities = {
    text: true,
    vision: false,
    code: true,
    embeddings: true,
    toolCalling: false,
    streaming: true,
    local: true,
  };
  readonly supportsVision = false;
  readonly supportsEmbeddings = true;
  readonly supportsToolCalling = false;
  private readonly getBaseUrl: () => string;

  constructor(cfg: {
    id: ServerAiProviderId;
    label: string;
    defaultModel: string;
    envHint: string;
    getBaseUrl: () => string;
  }) {
    this.id = cfg.id;
    this.label = cfg.label;
    this.defaultModel = cfg.defaultModel;
    this.models = [cfg.defaultModel];
    this.envHint = cfg.envHint;
    this.getBaseUrl = cfg.getBaseUrl;
  }

  isConfigured(): boolean {
    const baseUrl = this.getBaseUrl().trim();
    if (!baseUrl) return false;
    return isLocalhostUrl(baseUrl);
  }

  async discoverModels(signal?: AbortSignal): Promise<{
    discoveredLive: boolean;
    models: DiscoveredModelInfo[];
    error?: string;
  }> {
    const baseUrl = this.getBaseUrl().trim().replace(/\/+$/, '');
    if (!baseUrl || !isLocalhostUrl(baseUrl)) {
      return {
        discoveredLive: false,
        models: [],
        error: `${this.label} local URL is not configured.`,
      };
    }
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const timeout = setTimeout(() => controller.abort(), 1600);
    try {
      const resp = await fetch(`${baseUrl}/models`, { signal: controller.signal });
      if (!resp.ok) {
        return { discoveredLive: false, models: [], error: `HTTP ${resp.status}` };
      }
      const data = (await resp.json()) as { data?: Array<{ id: string }> };
      const list = Array.isArray(data.data) ? data.data : [];
      return {
        discoveredLive: true,
        models: list.map((m) => ({
          id: m.id,
          displayName: m.id,
          providerId: this.id,
          isFreeTier: true,
          supportsVision: false,
          supportsCode: true,
          description: `Loaded in ${this.label}.`,
        })),
      };
    } catch {
      return {
        discoveredLive: false,
        models: [],
        error: `${this.label} is not running locally.`,
      };
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  async testConnection(signal: AbortSignal): Promise<ProviderTestResult> {
    const startedAt = Date.now();
    if (!this.isConfigured()) {
      return {
        ok: false,
        providerId: this.id,
        configured: false,
        reachable: false,
        latencyMs: Date.now() - startedAt,
        modelTested: this.defaultModel,
        message: `${this.label} requires a local server URL (${this.envHint}).`,
      };
    }
    const discovered = await this.discoverModels(signal);
    return {
      ok: discovered.discoveredLive,
      providerId: this.id,
      configured: true,
      reachable: discovered.discoveredLive,
      latencyMs: Date.now() - startedAt,
      modelTested: discovered.models[0]?.id || this.defaultModel,
      message: discovered.discoveredLive
        ? `${this.label} is reachable locally.`
        : discovered.error || `${this.label} is not reachable.`,
    };
  }

  private buildMessages(req: AiGenerateRequest) {
    const systemInstruction = buildPersonalAiSystemInstruction(req);
    const promptBody = formatPromptWithAttachmentText(req);
    const historyMsgs = (req.conversationHistory || []).map((t) => ({
      role: t.role,
      content: t.content,
    }));
    return {
      promptBody,
      messages: [
        { role: 'system', content: systemInstruction },
        ...historyMsgs,
        { role: 'user', content: promptBody },
      ],
    };
  }

  async generateText(req: AiGenerateRequest, signal: AbortSignal): Promise<AiGenerateResult> {
    const startedAt = Date.now();
    if (!this.isConfigured()) {
      throw new Error(`${this.label} is not configured locally (${this.envHint}).`);
    }
    const baseUrl = this.getBaseUrl().trim().replace(/\/+$/, '');
    const modelUsed = req.model || this.defaultModel;
    const { promptBody, messages } = this.buildMessages(req);

    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({ model: modelUsed, messages, stream: false }),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(sanitizeErrorMessage(`${this.label} HTTP ${resp.status}: ${errText}`));
    }
    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    const text = data.choices?.[0]?.message?.content?.trim() || '';
    if (!text) throw new Error(`${this.label} returned an empty response.`);
    const fallback = estimateUsage(promptBody, text);
    return {
      providerId: this.id,
      modelUsed,
      text,
      latencyMs: Date.now() - startedAt,
      usage: {
        promptTokens: data.usage?.prompt_tokens ?? fallback.promptTokens,
        completionTokens: data.usage?.completion_tokens ?? fallback.completionTokens,
        totalTokens: data.usage?.total_tokens ?? fallback.totalTokens,
      },
      citations: [],
    };
  }

  async streamText(
    req: AiGenerateRequest,
    onDelta: (chunk: string) => void,
    signal: AbortSignal,
  ): Promise<AiGenerateResult> {
    const startedAt = Date.now();
    if (!this.isConfigured()) {
      throw new Error(`${this.label} is not configured locally (${this.envHint}).`);
    }
    const baseUrl = this.getBaseUrl().trim().replace(/\/+$/, '');
    const modelUsed = req.model || this.defaultModel;
    const { promptBody, messages } = this.buildMessages(req);

    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({ model: modelUsed, messages, stream: true }),
    });
    if (!resp.ok || !resp.body) {
      const errText = await resp.text().catch(() => '');
      throw new Error(sanitizeErrorMessage(`${this.label} HTTP ${resp.status}: ${errText}`));
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';

    while (true) {
      if (signal.aborted) throw new Error('Request cancelled.');
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) {
            fullText += delta;
            onDelta(delta);
          }
        } catch {
          // Ignore partial SSE lines
        }
      }
    }

    if (!fullText.trim()) throw new Error(`${this.label} stream completed without output.`);

    return {
      providerId: this.id,
      modelUsed,
      text: fullText,
      latencyMs: Date.now() - startedAt,
      usage: estimateUsage(promptBody, fullText),
      citations: [],
    };
  }
}

export function createLocalCompatibleProviders(): AIProvider[] {
  return [
    new LocalOpenAICompatibleProvider({
      id: 'lmstudio',
      label: 'LM Studio (Local)',
      defaultModel: 'local-model',
      envHint: 'LMSTUDIO_BASE_URL (e.g. http://127.0.0.1:1234/v1)',
      getBaseUrl: () => process.env.LMSTUDIO_BASE_URL || '',
    }),
    new LocalOpenAICompatibleProvider({
      id: 'custom',
      label: 'Local Compatible Endpoint',
      defaultModel: process.env.LOCAL_AI_MODEL || 'local-model',
      envHint: 'LOCAL_AI_BASE_URL (localhost/LAN only)',
      getBaseUrl: () => process.env.LOCAL_AI_BASE_URL || '',
    }),
  ];
}
