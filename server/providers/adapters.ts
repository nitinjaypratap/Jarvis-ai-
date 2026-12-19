import { GoogleGenAI } from '@google/genai';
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
  extractHttpStatusCode,
  formatGeminiUserError,
  formatLocalAiError,
  formatPromptWithAttachmentText,
  isFreeTierGeminiTextModel,
  isModelNotFoundError,
  isQuotaExhaustedError,
  resolveGeminiModel,
  resolveServerGeminiApiKey,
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
  const rawKey = resolveServerGeminiApiKey(process.env);
  if (!rawKey) return null;
  return new GoogleGenAI({
    apiKey: rawKey,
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
  readonly envHint = 'GEMINI_API_KEY or API_KEY (server env)';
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
      {
        id: 'gemini-helium',
        displayName: 'Gemini Helium (Free Tier Balanced)',
        providerId: 'gemini',
        isFreeTier: true,
        supportsVision: true,
        supportsCode: true,
        description: 'General-purpose fast text and reasoning model.',
      },
      {
        id: 'gemini-2.5-flash',
        displayName: 'Gemini 2.5 Flash',
        providerId: 'gemini',
        isFreeTier: true,
        supportsVision: true,
        supportsCode: true,
        description: 'Fast balanced Gemini 2.5 model.',
      },
      {
        id: 'gemini-2.5-flash-lite',
        displayName: 'Gemini 2.5 Flash Lite',
        providerId: 'gemini',
        isFreeTier: true,
        supportsVision: true,
        supportsCode: true,
        description: 'Ultra-lightweight Gemini 2.5 Flash Lite model.',
      },
      {
        id: 'gemini-flash-latest',
        displayName: 'Gemini Flash Latest',
        providerId: 'gemini',
        isFreeTier: true,
        supportsVision: true,
        supportsCode: true,
        description: 'Latest rolling Gemini Flash alias.',
      },
    ];

    const ai = createGeminiClient();
    if (!ai) {
      return {
        discoveredLive: false,
        models: baselineEntries,
        error:
          '401 Invalid API Key: GEMINI_API_KEY is not configured or contains a placeholder on the server.',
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

  private buildInteractionInput(req: AiGenerateRequest) {
    const promptBody = formatPromptWithAttachmentText(req);
    const currentContents: Array<
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'text'; text: string }
    > = [];

    for (const att of req.attachments || []) {
      if (att.kind === 'image' && att.base64Data && att.mimeType.startsWith('image/')) {
        currentContents.push({
          type: 'image',
          mime_type: att.mimeType,
          data: att.base64Data,
        });
      }
    }
    currentContents.push({ type: 'text', text: promptBody });

    const history = req.conversationHistory || [];
    if (history.length === 0) {
      return currentContents.length === 1 ? promptBody : currentContents;
    }

    const steps: Array<
      | {
          type: 'user_input';
          content: Array<
            | { type: 'image'; mime_type: string; data: string }
            | { type: 'text'; text: string }
          >;
        }
      | {
          type: 'model_output';
          content: Array<{ type: 'text'; text: string }>;
        }
    > = history.map((msg) =>
      msg.role === 'assistant'
        ? { type: 'model_output' as const, content: [{ type: 'text' as const, text: msg.content }] }
        : { type: 'user_input' as const, content: [{ type: 'text' as const, text: msg.content }] },
    );

    steps.push({
      type: 'user_input',
      content: currentContents,
    });

    return steps;
  }

  async testConnection(signal: AbortSignal, requestedModel?: string): Promise<ProviderTestResult> {
    const startedAt = Date.now();
    const resolved = resolveGeminiModel(requestedModel, this.cachedDiscoveredIds);
    const modelToTest = resolved.ok ? resolved.model : this.defaultModel;
    const ai = createGeminiClient();
    if (!ai) {
      return {
        ok: false,
        providerId: this.id,
        configured: false,
        reachable: false,
        statusCode: 401,
        latencyMs: Date.now() - startedAt,
        modelTested: modelToTest,
        message:
          '401 Invalid API Key: API key galat hai. AI Studio ke top-right ⚙️ (Settings) > Secrets me free Gemini key update karo.',
      };
    }

    if (resolved.ok === false) {
      return {
        ok: false,
        providerId: this.id,
        configured: true,
        reachable: false,
        statusCode: resolved.isPaid ? 403 : 404,
        latencyMs: Date.now() - startedAt,
        modelTested: requestedModel || this.defaultModel,
        message: resolved.isPaid
          ? `403 Permission Denied: ${resolved.error}`
          : `404 Model Not Found: ${resolved.error}`,
      };
    }

    try {
      const interaction = await ai.interactions.create(
        {
          model: modelToTest,
          input: 'Reply with OK.',
          store: false,
        },
        { signal },
      );
      const reply = interaction.output_text?.trim() || '';
      return {
        ok: Boolean(reply),
        providerId: this.id,
        configured: true,
        reachable: Boolean(reply),
        statusCode: reply ? 200 : 502,
        latencyMs: Date.now() - startedAt,
        modelTested: modelToTest,
        message: reply
          ? `Connected to Gemini Free Tier (${modelToTest}) · 200 OK.`
          : '502 Bad Gateway: Gemini responded with an empty health check.',
      };
    } catch (err) {
      return {
        ok: false,
        providerId: this.id,
        configured: true,
        reachable: false,
        statusCode: extractHttpStatusCode(err),
        quotaExhausted: isQuotaExhaustedError(err),
        latencyMs: Date.now() - startedAt,
        modelTested: modelToTest,
        message: formatGeminiUserError(err),
      };
    }
  }

  async generateText(req: AiGenerateRequest, signal: AbortSignal): Promise<AiGenerateResult> {
    const startedAt = Date.now();
    const ai = createGeminiClient();
    if (!ai) {
      throw new Error(
        '401 Invalid API Key: API key galat hai. AI Studio ke top-right ⚙️ (Settings) > Secrets me free Gemini key update karo.',
      );
    }

    const resolvedModel = resolveGeminiModel(req.model, this.cachedDiscoveredIds);
    if (resolvedModel.ok === false) {
      throw new Error(resolvedModel.error);
    }

    const systemInstruction = buildPersonalAiSystemInstruction(req);
    const input = this.buildInteractionInput(req);
    const promptBody = formatPromptWithAttachmentText(req);
    const candidateModels =
      resolvedModel.model === this.defaultModel
        ? [resolvedModel.model]
        : [resolvedModel.model, this.defaultModel];

    let lastErr: unknown = null;
    for (let i = 0; i < candidateModels.length; i += 1) {
      const modelUsed = candidateModels[i];
      try {
        const interaction = await ai.interactions.create(
          {
            model: modelUsed,
            input,
            system_instruction: systemInstruction,
            store: false,
            ...(req.outputMode === 'structured_json'
              ? { response_format: { type: 'text' as const, mime_type: 'application/json' } }
              : {}),
          },
          { signal },
        );

        const text = interaction.output_text?.trim() || '';
        if (!text) {
          throw new Error('Gemini returned an empty response.');
        }

        const usageMeta = interaction.usage;
        const fallbackUsage = estimateUsage(promptBody, text);
        return {
          providerId: this.id,
          modelUsed,
          text,
          latencyMs: Date.now() - startedAt,
          usage: {
            promptTokens: usageMeta?.total_input_tokens ?? fallbackUsage.promptTokens,
            completionTokens: usageMeta?.total_output_tokens ?? fallbackUsage.completionTokens,
            totalTokens: usageMeta?.total_tokens ?? fallbackUsage.totalTokens,
          },
          citations: [],
        };
      } catch (err) {
        if (signal.aborted) {
          throw new Error('Request cancelled.');
        }
        lastErr = err;
        if (i === 0 && candidateModels.length > 1 && isModelNotFoundError(err)) {
          continue;
        }
        throw new Error(formatGeminiUserError(err));
      }
    }

    throw new Error(formatGeminiUserError(lastErr));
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
        '401 Invalid API Key: API key galat hai. AI Studio ke top-right ⚙️ (Settings) > Secrets me free Gemini key update karo.',
      );
    }

    const resolvedModel = resolveGeminiModel(req.model, this.cachedDiscoveredIds);
    if (resolvedModel.ok === false) {
      throw new Error(resolvedModel.error);
    }

    const systemInstruction = buildPersonalAiSystemInstruction(req);
    const input = this.buildInteractionInput(req);
    const promptBody = formatPromptWithAttachmentText(req);
    const candidateModels =
      resolvedModel.model === this.defaultModel
        ? [resolvedModel.model]
        : [resolvedModel.model, this.defaultModel];

    let fullText = '';
    let usageMeta:
      | { total_input_tokens?: number; total_output_tokens?: number; total_tokens?: number }
      | undefined;
    let finalModelUsed = candidateModels[0];

    for (let i = 0; i < candidateModels.length; i += 1) {
      const modelUsed = candidateModels[i];
      finalModelUsed = modelUsed;
      try {
        const stream = await ai.interactions.create(
          {
            model: modelUsed,
            input,
            system_instruction: systemInstruction,
            stream: true,
            store: false,
            ...(req.outputMode === 'structured_json'
              ? { response_format: { type: 'text' as const, mime_type: 'application/json' } }
              : {}),
          },
          { signal },
        );

        for await (const event of stream) {
          if (signal.aborted) {
            throw new Error('Request cancelled.');
          }
          if (
            event.event_type === 'step.delta' &&
            event.delta?.type === 'text' &&
            event.delta.text
          ) {
            fullText += event.delta.text;
            onDelta(event.delta.text);
          } else if (
            event.event_type === 'interaction.completed' &&
            event.interaction?.usage
          ) {
            usageMeta = event.interaction.usage;
          }
        }
        break;
      } catch (err) {
        if (signal.aborted) {
          throw new Error('Request cancelled.');
        }
        if (
          i === 0 &&
          candidateModels.length > 1 &&
          !fullText &&
          isModelNotFoundError(err)
        ) {
          continue;
        }
        throw new Error(formatGeminiUserError(err));
      }
    }

    if (!fullText.trim()) {
      throw new Error('Gemini stream completed without output.');
    }

    const fallbackUsage = estimateUsage(promptBody, fullText);
    return {
      providerId: this.id,
      modelUsed: finalModelUsed,
      text: fullText,
      latencyMs: Date.now() - startedAt,
      usage: {
        promptTokens: usageMeta?.total_input_tokens ?? fallbackUsage.promptTokens,
        completionTokens: usageMeta?.total_output_tokens ?? fallbackUsage.completionTokens,
        totalTokens: usageMeta?.total_tokens ?? fallbackUsage.totalTokens,
      },
      citations: [],
    };
  }
}

export class OllamaLocalProvider implements AIProvider {
  readonly id: ServerAiProviderId = 'ollama';
  readonly label = 'Ollama (Local)';
  readonly isLocal = true;
  readonly defaultModel = (process.env.LOCAL_AI_MODEL || 'llama3').trim() || 'llama3';
  readonly models = ['llama3', 'llama3.2:latest', 'qwen2.5:7b', 'deepseek-r1:8b'];
  readonly envHint = 'OLLAMA_BASE_URL (default http://localhost:11434)';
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
    return (process.env.OLLAMA_BASE_URL || 'http://localhost:11434').trim().replace(/\/+$/, '');
  }

  isConfigured(): boolean {
    return isLocalhostUrl(this.getBaseUrl());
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
        error: 'Local AI server not running. Start Ollama or LM Studio first.',
      };
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  async testConnection(signal: AbortSignal, requestedModel?: string): Promise<ProviderTestResult> {
    const startedAt = Date.now();
    const targetModel = requestedModel?.trim() || this.defaultModel;
    const discovered = await this.discoverModels(signal);
    if (!discovered.discoveredLive) {
      return {
        ok: false,
        providerId: this.id,
        configured: this.isConfigured(),
        reachable: false,
        statusCode: 503,
        latencyMs: Date.now() - startedAt,
        modelTested: targetModel,
        message: `Local AI Not Connected: ${discovered.error || 'Local AI server not running. Start Ollama or LM Studio first.'}`,
      };
    }
    const count = discovered.models.length;
    return {
      ok: count > 0,
      providerId: this.id,
      configured: true,
      reachable: true,
      statusCode: count > 0 ? 200 : 404,
      latencyMs: Date.now() - startedAt,
      modelTested: discovered.models[0]?.id || targetModel,
      message:
        count > 0
          ? `Connected to local Ollama (${count} installed model${count === 1 ? '' : 's'}) · 200 OK.`
          : '404 Model Not Found: Ollama is reachable, but no local models are pulled yet (run: ollama pull llama3).',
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
    let resp: Response;
    try {
      resp = await fetch(`${this.getBaseUrl()}/api/chat`, {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelUsed,
          stream: false,
          messages,
        }),
      });
    } catch (err) {
      if (signal.aborted) throw new Error('Request cancelled.');
      throw new Error(formatLocalAiError(err));
    }

    if (!resp.ok) {
      throw new Error(`Ollama returned HTTP ${resp.status}. Make sure Ollama is running and model "${modelUsed}" is pulled.`);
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
    let resp: Response;
    try {
      resp = await fetch(`${this.getBaseUrl()}/api/chat`, {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelUsed,
          stream: true,
          messages,
        }),
      });
    } catch (err) {
      if (signal.aborted) throw new Error('Request cancelled.');
      throw new Error(formatLocalAiError(err));
    }

    if (!resp.ok || !resp.body) {
      throw new Error(`Ollama returned HTTP ${resp.status}. Make sure Ollama is running and model "${modelUsed}" is pulled.`);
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

    if (buffer.trim()) {
      try {
        const parsed = JSON.parse(buffer.trim()) as { message?: { content?: string } };
        const delta = parsed.message?.content;
        if (delta) {
          fullText += delta;
          onDelta(delta);
        }
      } catch {
        // Ignore trailing partial line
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

export class LocalOpenAICompatibleProvider implements AIProvider {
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
        error: 'Local AI server not running. Start Ollama or LM Studio first.',
      };
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  async testConnection(signal: AbortSignal, requestedModel?: string): Promise<ProviderTestResult> {
    const startedAt = Date.now();
    const targetModel = requestedModel?.trim() || this.defaultModel;
    if (!this.isConfigured()) {
      return {
        ok: false,
        providerId: this.id,
        configured: false,
        reachable: false,
        statusCode: 503,
        latencyMs: Date.now() - startedAt,
        modelTested: targetModel,
        message: `Local AI Not Connected: ${this.label} requires a local server URL (${this.envHint}).`,
      };
    }
    const discovered = await this.discoverModels(signal);
    return {
      ok: discovered.discoveredLive,
      providerId: this.id,
      configured: true,
      reachable: discovered.discoveredLive,
      statusCode: discovered.discoveredLive ? 200 : 503,
      latencyMs: Date.now() - startedAt,
      modelTested: discovered.models[0]?.id || targetModel,
      message: discovered.discoveredLive
        ? `${this.label} is reachable locally · 200 OK.`
        : `Local AI Not Connected: ${discovered.error || 'Local AI server not running. Start Ollama or LM Studio first.'}`,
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

    let resp: Response;
    try {
      resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({ model: modelUsed, messages, stream: false }),
      });
    } catch (err) {
      if (signal.aborted) throw new Error('Request cancelled.');
      throw new Error(formatLocalAiError(err));
    }

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      if (resp.status === 404) {
        throw new Error(
          `Local AI model "${modelUsed}" not found. Start Ollama or LM Studio and ensure "${modelUsed}" is available.`,
        );
      }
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

    let resp: Response;
    try {
      resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({ model: modelUsed, messages, stream: true }),
      });
    } catch (err) {
      if (signal.aborted) throw new Error('Request cancelled.');
      throw new Error(formatLocalAiError(err));
    }

    if (!resp.ok || !resp.body) {
      const errText = await resp.text().catch(() => '');
      if (resp.status === 404) {
        throw new Error(
          `Local AI model "${modelUsed}" not found. Start Ollama or LM Studio and ensure "${modelUsed}" is available.`,
        );
      }
      throw new Error(sanitizeErrorMessage(`${this.label} HTTP ${resp.status}: ${errText}`));
    }

    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/json')) {
      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      };
      const text = data.choices?.[0]?.message?.content?.trim() || '';
      if (!text) throw new Error(`${this.label} returned an empty response.`);
      onDelta(text);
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

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';

    const parseSseLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) return;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === '[DONE]') return;
      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
        };
        const delta = parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content;
        if (delta) {
          fullText += delta;
          onDelta(delta);
        }
      } catch {
        // Ignore partial SSE lines
      }
    };

    while (true) {
      if (signal.aborted) throw new Error('Request cancelled.');
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        parseSseLine(line);
      }
    }

    if (buffer.trim()) {
      parseSseLine(buffer);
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
      envHint: 'LMSTUDIO_BASE_URL (default http://localhost:1234/v1)',
      getBaseUrl: () => process.env.LMSTUDIO_BASE_URL || 'http://localhost:1234/v1',
    }),
    new LocalOpenAICompatibleProvider({
      id: 'custom',
      label: 'Local AI',
      defaultModel: (process.env.LOCAL_AI_MODEL || 'llama3').trim() || 'llama3',
      envHint: 'LOCAL_AI_BASE_URL (default http://localhost:11434/v1)',
      getBaseUrl: () => process.env.LOCAL_AI_BASE_URL || 'http://localhost:11434/v1',
    }),
  ];
}
