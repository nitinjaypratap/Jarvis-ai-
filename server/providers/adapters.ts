import { GoogleGenAI } from '@google/genai';
import type {
  AIProvider,
  AIProviderCapabilities,
  ArenaGenerateRequest,
  ArenaGenerateResult,
  ProviderTestResult,
  ServerArenaProviderId,
} from './types';
import {
  DEFAULT_GEMINI_MODEL,
  SUPPORTED_GEMINI_MODELS,
  buildArenaSystemInstruction,
  formatGeminiUserError,
  formatPromptWithAttachmentText,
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

export class GeminiArenaProvider implements AIProvider {
  readonly id: ServerArenaProviderId = 'gemini';
  readonly label = 'Google Gemini';
  readonly isLocal = false;
  readonly defaultModel = DEFAULT_GEMINI_MODEL;
  readonly models = [...SUPPORTED_GEMINI_MODELS];
  readonly envHint = 'GEMINI_API_KEY';
  readonly supportsVision = true;
  readonly supportsImageGeneration = true;
  readonly supportsVideoGeneration = false;
  readonly supportsEmbeddings = true;
  readonly supportsToolCalling = true;
  readonly capabilities: AIProviderCapabilities = {
    text: true,
    vision: true,
    code: true,
    imageGeneration: true,
    videoGeneration: false,
    embeddings: true,
    toolCalling: true,
    streaming: true,
    citations: true,
    local: false,
  };

  isConfigured(): boolean {
    return Boolean(createGeminiClient());
  }

  private buildContents(req: ArenaGenerateRequest) {
    const promptBody = formatPromptWithAttachmentText(req);
    const imageParts = (req.attachments || [])
      .filter((att) => att.kind === 'image' && att.base64Data && att.mimeType.startsWith('image/'))
      .map((att) => ({
        inlineData: {
          mimeType: att.mimeType,
          data: att.base64Data!,
        },
      }));

    if (imageParts.length > 0) {
      return [...imageParts, { text: promptBody }];
    }
    return promptBody;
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
        message: 'Gemini API Key missing or invalid. Add it in settings.',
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
        message: `Connected cleanly to ${this.defaultModel}.`,
      };
    } catch (err) {
      return {
        ok: false,
        providerId: this.id,
        configured: true,
        reachable: false,
        latencyMs: Date.now() - startedAt,
        modelTested: this.defaultModel,
        message: formatGeminiUserError(err),
      };
    }
  }

  async generateText(req: ArenaGenerateRequest, signal: AbortSignal): Promise<ArenaGenerateResult> {
    const startedAt = Date.now();
    const ai = createGeminiClient();
    if (!ai) {
      throw new Error('Gemini API Key missing or invalid. Add it in settings.');
    }

    const resolvedModel = resolveGeminiModel(req.model);
    if (resolvedModel.ok === false) {
      throw new Error(resolvedModel.error);
    }

    const modelUsed = resolvedModel.model;
    const systemInstruction = buildArenaSystemInstruction(req);
    const contents = this.buildContents(req);
    const promptString = typeof contents === 'string' ? contents : req.prompt;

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
      const fallbackUsage = estimateUsage(promptString, text);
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
    req: ArenaGenerateRequest,
    onDelta: (chunk: string) => void,
    signal: AbortSignal,
  ): Promise<ArenaGenerateResult> {
    const startedAt = Date.now();
    const ai = createGeminiClient();
    if (!ai) {
      throw new Error('Gemini API Key missing or invalid. Add it in settings.');
    }

    const resolvedModel = resolveGeminiModel(req.model);
    if (resolvedModel.ok === false) {
      throw new Error(resolvedModel.error);
    }

    const modelUsed = resolvedModel.model;
    const systemInstruction = buildArenaSystemInstruction(req);
    const contents = this.buildContents(req);
    const promptString = typeof contents === 'string' ? contents : req.prompt;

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

    const fallbackUsage = estimateUsage(promptString, fullText);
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

interface OpenAICompatibleConfig {
  id: ServerArenaProviderId;
  label: string;
  isLocal: boolean;
  defaultModel: string;
  models: string[];
  envHint: string;
  getBaseUrl: () => string;
  getApiKey: () => string | undefined;
  capabilities: AIProviderCapabilities;
}

class OpenAICompatibleProvider implements AIProvider {
  readonly id: ServerArenaProviderId;
  readonly label: string;
  readonly isLocal: boolean;
  readonly defaultModel: string;
  readonly models: string[];
  readonly envHint: string;
  readonly capabilities: AIProviderCapabilities;
  readonly supportsVision: boolean;
  readonly supportsImageGeneration: boolean;
  readonly supportsVideoGeneration: boolean;
  readonly supportsEmbeddings: boolean;
  readonly supportsToolCalling: boolean;
  private readonly cfg: OpenAICompatibleConfig;

  constructor(cfg: OpenAICompatibleConfig) {
    this.cfg = cfg;
    this.id = cfg.id;
    this.label = cfg.label;
    this.isLocal = cfg.isLocal;
    this.defaultModel = cfg.defaultModel;
    this.models = cfg.models;
    this.envHint = cfg.envHint;
    this.capabilities = cfg.capabilities;
    this.supportsVision = cfg.capabilities.vision;
    this.supportsImageGeneration = cfg.capabilities.imageGeneration;
    this.supportsVideoGeneration = cfg.capabilities.videoGeneration;
    this.supportsEmbeddings = cfg.capabilities.embeddings;
    this.supportsToolCalling = cfg.capabilities.toolCalling;
  }

  isConfigured(): boolean {
    if (this.isLocal) {
      return Boolean(this.cfg.getBaseUrl());
    }
    return Boolean(this.cfg.getBaseUrl() && this.cfg.getApiKey());
  }

  async testConnection(signal: AbortSignal): Promise<ProviderTestResult> {
    const startedAt = Date.now();
    const baseUrl = this.cfg.getBaseUrl();
    const apiKey = this.cfg.getApiKey();

    if (!this.isLocal && (!baseUrl || !apiKey)) {
      return {
        ok: false,
        providerId: this.id,
        configured: false,
        reachable: false,
        latencyMs: Date.now() - startedAt,
        modelTested: this.defaultModel,
        message: `Missing server configuration (${this.envHint}).`,
      };
    }

    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    const timeout = setTimeout(() => controller.abort(), 3500);

    try {
      const headers: Record<string, string> = {};
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

      const resp = await fetch(`${baseUrl.replace(/\/+$/, '')}/models`, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      if (!resp.ok) {
        return {
          ok: false,
          providerId: this.id,
          configured: true,
          reachable: false,
          latencyMs: Date.now() - startedAt,
          modelTested: this.defaultModel,
          message: `${this.label} responded with HTTP ${resp.status}.`,
        };
      }

      return {
        ok: true,
        providerId: this.id,
        configured: true,
        reachable: true,
        latencyMs: Date.now() - startedAt,
        modelTested: this.defaultModel,
        message: `${this.label} endpoint is reachable.`,
      };
    } catch (err) {
      return {
        ok: false,
        providerId: this.id,
        configured: this.isConfigured(),
        reachable: false,
        latencyMs: Date.now() - startedAt,
        modelTested: this.defaultModel,
        message: this.isLocal
          ? `${this.label} daemon is not running locally at configured host.`
          : sanitizeErrorMessage(err),
      };
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', onAbort);
    }
  }

  private buildMessages(req: ArenaGenerateRequest) {
    const systemInstruction = buildArenaSystemInstruction(req);
    const promptBody = formatPromptWithAttachmentText(req);
    return {
      systemInstruction,
      promptBody,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: promptBody },
      ],
    };
  }

  async generateText(req: ArenaGenerateRequest, signal: AbortSignal): Promise<ArenaGenerateResult> {
    const startedAt = Date.now();
    if (!this.isConfigured()) {
      throw new Error(`${this.label} is not configured on the server (${this.envHint}).`);
    }

    const modelUsed = req.model || this.defaultModel;
    const baseUrl = this.cfg.getBaseUrl().replace(/\/+$/, '');
    const apiKey = this.cfg.getApiKey();
    const { promptBody, messages } = this.buildMessages(req);

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({
        model: modelUsed,
        messages,
        stream: false,
      }),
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
    if (!text) {
      throw new Error(`${this.label} returned an empty response.`);
    }

    const fallbackUsage = estimateUsage(promptBody, text);
    return {
      providerId: this.id,
      modelUsed,
      text,
      latencyMs: Date.now() - startedAt,
      usage: {
        promptTokens: data.usage?.prompt_tokens ?? fallbackUsage.promptTokens,
        completionTokens: data.usage?.completion_tokens ?? fallbackUsage.completionTokens,
        totalTokens: data.usage?.total_tokens ?? fallbackUsage.totalTokens,
      },
      citations: [],
    };
  }

  async streamText(
    req: ArenaGenerateRequest,
    onDelta: (chunk: string) => void,
    signal: AbortSignal,
  ): Promise<ArenaGenerateResult> {
    const startedAt = Date.now();
    if (!this.isConfigured()) {
      throw new Error(`${this.label} is not configured on the server (${this.envHint}).`);
    }

    const modelUsed = req.model || this.defaultModel;
    const baseUrl = this.cfg.getBaseUrl().replace(/\/+$/, '');
    const apiKey = this.cfg.getApiKey();
    const { promptBody, messages } = this.buildMessages(req);

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({
        model: modelUsed,
        messages,
        stream: true,
      }),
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
          // Ignore partial JSON lines
        }
      }
    }

    if (!fullText.trim()) {
      throw new Error(`${this.label} stream completed without output.`);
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

export class ClaudeArenaProvider implements AIProvider {
  readonly id: ServerArenaProviderId = 'claude';
  readonly label = 'Anthropic Claude';
  readonly isLocal = false;
  readonly defaultModel = 'claude-sonnet-4-20250514';
  readonly models = ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest'];
  readonly envHint = 'ANTHROPIC_API_KEY';
  readonly supportsVision = true;
  readonly supportsImageGeneration = false;
  readonly supportsVideoGeneration = false;
  readonly supportsEmbeddings = false;
  readonly supportsToolCalling = true;
  readonly capabilities: AIProviderCapabilities = {
    text: true,
    vision: true,
    code: true,
    imageGeneration: false,
    videoGeneration: false,
    embeddings: false,
    toolCalling: true,
    streaming: true,
    citations: false,
    local: false,
  };

  isConfigured(): boolean {
    return Boolean(process.env.ANTHROPIC_API_KEY);
  }

  async testConnection(signal: AbortSignal): Promise<ProviderTestResult> {
    const startedAt = Date.now();
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return {
        ok: false,
        providerId: this.id,
        configured: false,
        reachable: false,
        latencyMs: Date.now() - startedAt,
        modelTested: this.defaultModel,
        message: 'ANTHROPIC_API_KEY is not configured on the server.',
      };
    }

    try {
      const resp = await fetch('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        signal,
      });
      return {
        ok: resp.ok,
        providerId: this.id,
        configured: true,
        reachable: resp.ok,
        latencyMs: Date.now() - startedAt,
        modelTested: this.defaultModel,
        message: resp.ok
          ? 'Connected cleanly to Anthropic Claude API.'
          : `Anthropic API responded with HTTP ${resp.status}.`,
      };
    } catch (err) {
      return {
        ok: false,
        providerId: this.id,
        configured: true,
        reachable: false,
        latencyMs: Date.now() - startedAt,
        modelTested: this.defaultModel,
        message: sanitizeErrorMessage(err),
      };
    }
  }

  async generateText(req: ArenaGenerateRequest, signal: AbortSignal): Promise<ArenaGenerateResult> {
    const startedAt = Date.now();
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error('ANTHROPIC_API_KEY is not configured on the server.');
    }

    const modelUsed = req.model || this.defaultModel;
    const promptBody = formatPromptWithAttachmentText(req);
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: modelUsed,
        max_tokens: 2048,
        system: buildArenaSystemInstruction(req),
        messages: [{ role: 'user', content: promptBody }],
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(sanitizeErrorMessage(`Claude HTTP ${resp.status}: ${errText}`));
    }

    const data = (await resp.json()) as {
      content?: Array<{ type: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = (data.content || [])
      .filter((c) => c.type === 'text' && c.text)
      .map((c) => c.text)
      .join('')
      .trim();

    if (!text) {
      throw new Error('Claude returned an empty response.');
    }

    const fallbackUsage = estimateUsage(promptBody, text);
    const promptTokens = data.usage?.input_tokens ?? fallbackUsage.promptTokens;
    const completionTokens = data.usage?.output_tokens ?? fallbackUsage.completionTokens;

    return {
      providerId: this.id,
      modelUsed,
      text,
      latencyMs: Date.now() - startedAt,
      usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
      citations: [],
    };
  }

  async streamText(
    req: ArenaGenerateRequest,
    onDelta: (chunk: string) => void,
    signal: AbortSignal,
  ): Promise<ArenaGenerateResult> {
    const startedAt = Date.now();
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error('ANTHROPIC_API_KEY is not configured on the server.');
    }

    const modelUsed = req.model || this.defaultModel;
    const promptBody = formatPromptWithAttachmentText(req);
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: modelUsed,
        max_tokens: 2048,
        stream: true,
        system: buildArenaSystemInstruction(req),
        messages: [{ role: 'user', content: promptBody }],
      }),
    });

    if (!resp.ok || !resp.body) {
      const errText = await resp.text().catch(() => '');
      throw new Error(sanitizeErrorMessage(`Claude HTTP ${resp.status}: ${errText}`));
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
        try {
          const parsed = JSON.parse(trimmed.slice(5).trim()) as {
            type?: string;
            delta?: { type?: string; text?: string };
          };
          if (parsed.type === 'content_block_delta' && parsed.delta?.text) {
            fullText += parsed.delta.text;
            onDelta(parsed.delta.text);
          }
        } catch {
          // Ignore partial SSE lines
        }
      }
    }

    if (!fullText.trim()) {
      throw new Error('Claude stream completed without output.');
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

export class OllamaArenaProvider implements AIProvider {
  readonly id: ServerArenaProviderId = 'ollama';
  readonly label = 'Ollama (Local)';
  readonly isLocal = true;
  readonly defaultModel = 'llama3.2:latest';
  readonly models = ['llama3.2:latest', 'qwen2.5:7b', 'deepseek-r1:8b'];
  readonly envHint = 'OLLAMA_BASE_URL (default http://127.0.0.1:11434)';
  readonly supportsVision = true;
  readonly supportsImageGeneration = false;
  readonly supportsVideoGeneration = false;
  readonly supportsEmbeddings = true;
  readonly supportsToolCalling = true;
  readonly capabilities: AIProviderCapabilities = {
    text: true,
    vision: true,
    code: true,
    imageGeneration: false,
    videoGeneration: false,
    embeddings: true,
    toolCalling: true,
    streaming: true,
    citations: false,
    local: true,
  };

  private getBaseUrl(): string {
    return (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  }

  isConfigured(): boolean {
    return Boolean(process.env.OLLAMA_BASE_URL?.trim());
  }

  async testConnection(signal: AbortSignal): Promise<ProviderTestResult> {
    const startedAt = Date.now();
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    const timeout = setTimeout(() => controller.abort(), 2500);

    try {
      const resp = await fetch(`${this.getBaseUrl()}/api/tags`, { signal: controller.signal });
      if (!resp.ok) {
        return {
          ok: false,
          providerId: this.id,
          configured: true,
          reachable: false,
          latencyMs: Date.now() - startedAt,
          modelTested: this.defaultModel,
          message: `Ollama responded with HTTP ${resp.status}.`,
        };
      }
      const data = (await resp.json()) as { models?: Array<{ name: string }> };
      const count = Array.isArray(data.models) ? data.models.length : 0;
      return {
        ok: true,
        providerId: this.id,
        configured: true,
        reachable: true,
        latencyMs: Date.now() - startedAt,
        modelTested: data.models?.[0]?.name || this.defaultModel,
        message: `Connected to local Ollama (${count} installed model${count === 1 ? '' : 's'}).`,
      };
    } catch {
      return {
        ok: false,
        providerId: this.id,
        configured: true,
        reachable: false,
        latencyMs: Date.now() - startedAt,
        modelTested: this.defaultModel,
        message: 'Local Ollama daemon is not reachable at OLLAMA_BASE_URL.',
      };
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', onAbort);
    }
  }

  async generateText(req: ArenaGenerateRequest, signal: AbortSignal): Promise<ArenaGenerateResult> {
    const startedAt = Date.now();
    const modelUsed = req.model || this.defaultModel;
    const promptBody = formatPromptWithAttachmentText(req);
    const resp = await fetch(`${this.getBaseUrl()}/api/chat`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelUsed,
        stream: false,
        messages: [
          { role: 'system', content: buildArenaSystemInstruction(req) },
          { role: 'user', content: promptBody },
        ],
      }),
    });

    if (!resp.ok) {
      throw new Error(`Ollama returned HTTP ${resp.status}.`);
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
    req: ArenaGenerateRequest,
    onDelta: (chunk: string) => void,
    signal: AbortSignal,
  ): Promise<ArenaGenerateResult> {
    const startedAt = Date.now();
    const modelUsed = req.model || this.defaultModel;
    const promptBody = formatPromptWithAttachmentText(req);
    const resp = await fetch(`${this.getBaseUrl()}/api/chat`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelUsed,
        stream: true,
        messages: [
          { role: 'system', content: buildArenaSystemInstruction(req) },
          { role: 'user', content: promptBody },
        ],
      }),
    });

    if (!resp.ok || !resp.body) {
      throw new Error(`Ollama returned HTTP ${resp.status}.`);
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

export function createOpenAICompatibleProviders(): AIProvider[] {
  return [
    new OpenAICompatibleProvider({
      id: 'chatgpt',
      label: 'ChatGPT / OpenAI',
      isLocal: false,
      defaultModel: 'gpt-4o-mini',
      models: ['gpt-4o-mini', 'gpt-4.1', 'o4-mini'],
      envHint: 'OPENAI_API_KEY',
      getBaseUrl: () => process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
      getApiKey: () => process.env.OPENAI_API_KEY,
      capabilities: {
        text: true,
        vision: true,
        code: true,
        imageGeneration: true,
        videoGeneration: false,
        embeddings: true,
        toolCalling: true,
        streaming: true,
        citations: false,
        local: false,
      },
    }),
    new OpenAICompatibleProvider({
      id: 'grok',
      label: 'xAI Grok',
      isLocal: false,
      defaultModel: 'grok-2-latest',
      models: ['grok-2-latest', 'grok-3'],
      envHint: 'XAI_API_KEY',
      getBaseUrl: () => 'https://api.x.ai/v1',
      getApiKey: () => process.env.XAI_API_KEY,
      capabilities: {
        text: true,
        vision: false,
        code: true,
        imageGeneration: false,
        videoGeneration: false,
        embeddings: false,
        toolCalling: true,
        streaming: true,
        citations: true,
        local: false,
      },
    }),
    new OpenAICompatibleProvider({
      id: 'deepseek',
      label: 'DeepSeek',
      isLocal: false,
      defaultModel: 'deepseek-chat',
      models: ['deepseek-chat', 'deepseek-reasoner'],
      envHint: 'DEEPSEEK_API_KEY',
      getBaseUrl: () => 'https://api.deepseek.com/v1',
      getApiKey: () => process.env.DEEPSEEK_API_KEY,
      capabilities: {
        text: true,
        vision: false,
        code: true,
        imageGeneration: false,
        videoGeneration: false,
        embeddings: false,
        toolCalling: true,
        streaming: true,
        citations: false,
        local: false,
      },
    }),
    new OpenAICompatibleProvider({
      id: 'copilot',
      label: 'Microsoft Copilot',
      isLocal: false,
      defaultModel: 'copilot-gpt-4',
      models: ['copilot-gpt-4', 'gpt-4o'],
      envHint: 'COPILOT_API_KEY + COPILOT_BASE_URL',
      getBaseUrl: () => process.env.COPILOT_BASE_URL || '',
      getApiKey: () => process.env.COPILOT_API_KEY,
      capabilities: {
        text: true,
        vision: false,
        code: true,
        imageGeneration: false,
        videoGeneration: false,
        embeddings: false,
        toolCalling: true,
        streaming: true,
        citations: true,
        local: false,
      },
    }),
    new OpenAICompatibleProvider({
      id: 'lmstudio',
      label: 'LM Studio (Local)',
      isLocal: true,
      defaultModel: 'local-model',
      models: ['local-model'],
      envHint: 'LMSTUDIO_BASE_URL (optional)',
      getBaseUrl: () => process.env.LMSTUDIO_BASE_URL || '',
      getApiKey: () => process.env.LMSTUDIO_API_KEY,
      capabilities: {
        text: true,
        vision: false,
        code: true,
        imageGeneration: false,
        videoGeneration: false,
        embeddings: true,
        toolCalling: false,
        streaming: true,
        citations: false,
        local: true,
      },
    }),
    new OpenAICompatibleProvider({
      id: 'custom',
      label: 'Custom OpenAI Endpoint',
      isLocal: false,
      defaultModel: process.env.CUSTOM_AI_MODEL || 'custom-model',
      models: [process.env.CUSTOM_AI_MODEL || 'custom-model'],
      envHint: 'CUSTOM_AI_BASE_URL + CUSTOM_AI_API_KEY',
      getBaseUrl: () => process.env.CUSTOM_AI_BASE_URL || '',
      getApiKey: () => process.env.CUSTOM_AI_API_KEY,
      capabilities: {
        text: true,
        vision: false,
        code: true,
        imageGeneration: false,
        videoGeneration: false,
        embeddings: false,
        toolCalling: false,
        streaming: true,
        citations: false,
        local: false,
      },
    }),
  ];
}
