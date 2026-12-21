import { isDirectClientMode, resolveApiUrl } from './api';
import {
  DEFAULT_DIRECT_GEMINI_MODEL,
  DIRECT_GEMINI_MODELS,
  generateDirectGeminiText,
  getSavedGeminiKeyStatus,
  normalizeDirectGeminiModel,
  resolveAutoSmartGeminiModel,
  testDirectGeminiKey,
  type DirectGeminiImagePart,
  type SmartGeminiTaskKind,
} from './directGemini';
import type {
  AiAttachment,
  AiDiscoveryResponse,
  AiLanguage,
  AiOutputMode,
  AiPrivacyMode,
  AiProviderId,
  AiProviderSummary,
  AiProviderTestResponse,
} from '../types/ai';

export interface AiConversationTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface PersonalAiStreamCallbacks {
  onStart?: (info: { requestId: string; providerId: AiProviderId; model: string }) => void;
  onDelta: (chunk: string) => void;
  onDone: (result: {
    requestId: string;
    providerId: AiProviderId;
    modelUsed: string;
    text: string;
    latencyMs: number;
    usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
  }) => void;
  onError: (err: { message: string; code?: string; statusCode?: number; quotaExhausted?: boolean }) => void;
  onCancelled?: () => void;
}

export interface PersonalAiStreamPayload {
  requestId: string;
  providerId: AiProviderId;
  model?: string;
  taskKind?: SmartGeminiTaskKind;
  prompt: string;
  conversationHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
  memoryContext?: string;
  outputMode: AiOutputMode;
  language: AiLanguage;
  privacyMode: AiPrivacyMode;
  attachments: AiAttachment[];
  personaId?: string;
  personaDirective?: string;
}

function shouldUseDirectGemini(providerId: AiProviderId): boolean {
  if (providerId !== 'gemini') return isDirectClientMode();
  return isDirectClientMode() || getSavedGeminiKeyStatus().hasKey;
}

function buildDirectSystemInstruction(payload: PersonalAiStreamPayload): string {
  const parts: string[] = [];
  if (payload.personaDirective?.trim()) {
    parts.push(payload.personaDirective.trim());
  } else {
    parts.push('You are JARVIS, a concise, accurate, helpful personal AI assistant.');
  }
  if (payload.language === 'hi') {
    parts.push('Respond naturally in Hindi.');
  } else if (payload.language === 'hinglish') {
    parts.push('Respond naturally in Hinglish (Hindi written in Roman script mixed with English).');
  }
  if (payload.outputMode === 'concise') {
    parts.push('Keep the response crisp and concise.');
  } else if (payload.outputMode === 'code_first') {
    parts.push('Lead directly with clean, working code followed by a brief explanation.');
  } else if (payload.outputMode === 'structured_json') {
    parts.push('Return valid structured JSON.');
  } else if (payload.outputMode === 'deep_reasoning') {
    parts.push('Reason step by step carefully before answering.');
  }
  if (payload.memoryContext?.trim()) {
    parts.push(`Personal Memory Context:\n${payload.memoryContext.trim()}`);
  }
  return parts.join('\n\n');
}

function buildDirectPromptWithHistory(payload: PersonalAiStreamPayload): string {
  const blocks: string[] = [];
  if (payload.conversationHistory && payload.conversationHistory.length > 0) {
    const historyLines = payload.conversationHistory
      .slice(-8)
      .map((turn) => `${turn.role === 'user' ? 'User' : 'JARVIS'}: ${turn.content}`);
    blocks.push(`[Conversation History]\n${historyLines.join('\n')}`);
  }
  blocks.push(payload.prompt.trim());
  return blocks.join('\n\n');
}

function buildClientDiscoveryResponse(): AiDiscoveryResponse {
  const keyStatus = getSavedGeminiKeyStatus();
  return {
    ok: true,
    zeroBudgetOnly: true,
    gemini: {
      configured: keyStatus.hasKey,
      discoveredLive: false,
      models: DIRECT_GEMINI_MODELS.map((id) => ({
        id,
        displayName: id,
        providerId: 'gemini' as const,
        isFreeTier: true,
        supportsVision: true,
        supportsCode: true,
      })),
    },
    local: {
      ollamaReachable: false,
      lmStudioReachable: false,
      localAiReachable: false,
      models: [],
    },
  };
}

export async function fetchPersonalAiProviders(): Promise<AiProviderSummary[]> {
  if (isDirectClientMode()) {
    const keyStatus = getSavedGeminiKeyStatus();
    return [
      {
        id: 'gemini',
        label: 'Gemini (Direct API)',
        isLocal: false,
        configured: keyStatus.hasKey,
        statusLabel: keyStatus.hasKey ? 'Direct API Key Ready' : 'Add Key in Settings → AI Brain',
        envHint: 'Settings → AI Brain → Gemini API Key',
        defaultModel: keyStatus.model || DEFAULT_DIRECT_GEMINI_MODEL,
        models: [...DIRECT_GEMINI_MODELS],
        capabilities: {
          text: true,
          vision: true,
          code: true,
          embeddings: false,
          toolCalling: false,
          streaming: false,
          local: false,
        },
      },
    ];
  }
  const resp = await fetch(resolveApiUrl('/api/ai/providers'));
  if (!resp.ok) {
    throw new Error(`Failed to load providers (HTTP ${resp.status}).`);
  }
  const data = (await resp.json()) as { providers?: AiProviderSummary[] };
  return Array.isArray(data.providers) ? data.providers : [];
}

export async function discoverFreeAndLocalModels(): Promise<AiDiscoveryResponse> {
  // On standalone Android APK, never probe dead backend or localhost Ollama/LM Studio
  if (isDirectClientMode()) {
    return buildClientDiscoveryResponse();
  }
  try {
    const resp = await fetch(resolveApiUrl('/api/ai/models'));
    if (!resp.ok) {
      return buildClientDiscoveryResponse();
    }
    const serverData = (await resp.json()) as AiDiscoveryResponse;
    const keyStatus = getSavedGeminiKeyStatus();
    if (keyStatus.hasKey && !serverData.gemini.configured) {
      return {
        ...serverData,
        gemini: {
          ...serverData.gemini,
          configured: true,
        },
      };
    }
    return serverData;
  } catch {
    return buildClientDiscoveryResponse();
  }
}

export async function testAiProviderConnection(
  providerId: AiProviderId,
  model?: string,
): Promise<AiProviderTestResponse> {
  if (providerId === 'gemini' && (isDirectClientMode() || getSavedGeminiKeyStatus().hasKey)) {
    return testDirectGeminiKey(undefined, model || DEFAULT_DIRECT_GEMINI_MODEL);
  }
  if (isDirectClientMode()) {
    return {
      ok: false,
      providerId,
      configured: false,
      reachable: false,
      latencyMs: 0,
      modelTested: model || '',
      message:
        'Desktop localhost AI servers (Ollama / LM Studio) are optional and not required on Android. Use Direct Gemini API or Offline On-Device MediaPipe instead.',
    };
  }
  const resp = await fetch(resolveApiUrl('/api/ai/test'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ providerId, model }),
  });
  return (await resp.json()) as AiProviderTestResponse;
}

export async function cancelAiRequest(requestId: string): Promise<void> {
  if (isDirectClientMode()) {
    try {
      window.JarvisNative?.cancelGeminiDirectRequest?.(requestId);
    } catch {
      // Ignore cancel error
    }
    return;
  }
  try {
    await fetch(resolveApiUrl('/api/ai/cancel'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId }),
    });
  } catch {
    // Ignore network cancel errors after abort
  }
}

export async function streamPersonalAiResponse(
  payload: PersonalAiStreamPayload,
  callbacks: PersonalAiStreamCallbacks,
  signal: AbortSignal,
): Promise<void> {
  let terminalEventFired = false;

  const emitDone = (result: Parameters<PersonalAiStreamCallbacks['onDone']>[0]) => {
    if (terminalEventFired) return;
    terminalEventFired = true;
    callbacks.onDone(result);
  };

  const emitError = (err: Parameters<PersonalAiStreamCallbacks['onError']>[0]) => {
    if (terminalEventFired) return;
    terminalEventFired = true;
    callbacks.onError(err);
  };

  const emitCancelled = () => {
    if (terminalEventFired) return;
    terminalEventFired = true;
    callbacks.onCancelled?.();
  };

  // Direct client-side Google AI Studio Gemini REST (APK or BYOK Guest Mode)
  if (shouldUseDirectGemini(payload.providerId)) {
    const keyStatus = getSavedGeminiKeyStatus();
    const imageParts: DirectGeminiImagePart[] = payload.attachments
      .filter(
        (att) =>
          (att.kind === 'image' || att.kind === 'video') &&
          Boolean(att.base64Data && att.base64Data.trim()),
      )
      .slice(0, 3)
      .map((att) => ({
        mimeType: att.kind === 'video' ? 'image/jpeg' : att.mimeType || 'image/jpeg',
        base64Data: att.base64Data!,
      }));

    const inferredTask: SmartGeminiTaskKind =
      payload.taskKind ||
      (imageParts.length > 0
        ? 'screen_vision'
        : payload.outputMode === 'deep_reasoning'
          ? 'reasoning'
          : 'chat');

    const preferredChatModel = normalizeDirectGeminiModel(
      payload.providerId === 'gemini' && payload.model ? payload.model : keyStatus.model,
    );

    const modelToUse = resolveAutoSmartGeminiModel(
      inferredTask,
      preferredChatModel,
      keyStatus.visionModel,
      keyStatus.autoSmartRouting,
    );

    callbacks.onStart?.({
      requestId: payload.requestId,
      providerId: 'gemini',
      model: modelToUse,
    });
    try {
      const result = await generateDirectGeminiText({
        requestId: payload.requestId,
        prompt: buildDirectPromptWithHistory(payload),
        systemInstruction: buildDirectSystemInstruction(payload),
        model: modelToUse,
        imageParts,
        signal,
      });
      if (result.text) {
        callbacks.onDelta(result.text);
      }
      emitDone({
        requestId: payload.requestId,
        providerId: 'gemini',
        modelUsed: result.modelUsed,
        text: result.text,
        latencyMs: result.latencyMs,
        usage: {
          promptTokens: Math.ceil(payload.prompt.length / 4),
          completionTokens: Math.ceil(result.text.length / 4),
          totalTokens: Math.ceil((payload.prompt.length + result.text.length) / 4),
        },
      });
    } catch (err) {
      if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        emitCancelled();
      } else {
        const typed = err as Error & {
          statusCode?: number;
          code?: string;
          quotaExhausted?: boolean;
        };
        emitError({
          message: typed.message || 'Direct Gemini API request failed.',
          code: typed.code,
          statusCode: typed.statusCode,
          quotaExhausted: Boolean(typed.quotaExhausted),
        });
      }
    }
    return;
  }

  try {
    const resp = await fetch(resolveApiUrl('/api/ai/stream'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        requestId: payload.requestId,
        providerId: payload.providerId,
        model: payload.model,
        prompt: payload.prompt,
        conversationHistory: payload.conversationHistory,
        memoryContext: payload.memoryContext,
        outputMode: payload.outputMode,
        language: payload.language,
        privacyMode: payload.privacyMode,
        personaId: payload.personaId,
        personaDirective: payload.personaDirective,
        attachments: payload.attachments.map((att) => ({
          name: att.name,
          mimeType: att.mimeType,
          kind: att.kind,
          textPreview: att.textPreview,
          base64Data: att.base64Data,
        })),
      }),
    });

    if (!resp.ok) {
      let errorMsg = `Request failed (HTTP ${resp.status}).`;
      let code: string | undefined;
      let statusCode: number = resp.status;
      let quotaExhausted = resp.status === 429;
      try {
        const errBody = (await resp.json()) as {
          error?: string;
          code?: string;
          statusCode?: number;
          quotaExhausted?: boolean;
        };
        if (errBody.error) errorMsg = errBody.error;
        code = errBody.code;
        if (typeof errBody.statusCode === 'number') statusCode = errBody.statusCode;
        if (errBody.quotaExhausted) quotaExhausted = true;
      } catch {
        // Non-JSON error body
      }
      emitError({ message: errorMsg, code, statusCode, quotaExhausted });
      return;
    }

    if (!resp.body) {
      emitError({ message: 'Streaming response body unavailable.' });
      return;
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const processBlock = (block: string) => {
      const lines = block.split('\n');
      let eventName = 'message';
      const dataLines: string[] = [];

      for (const line of lines) {
        const cleanLine = line.replace(/\r$/, '');
        if (cleanLine.startsWith('event:')) {
          eventName = cleanLine.slice(6).trim();
        } else if (cleanLine.startsWith('data:')) {
          dataLines.push(cleanLine.slice(5).trim());
        }
      }

      if (dataLines.length === 0) return;
      const rawJson = dataLines.join('\n');
      try {
        const parsed = JSON.parse(rawJson) as Record<string, unknown>;
        if (eventName === 'start') {
          callbacks.onStart?.({
            requestId: String(parsed.requestId || payload.requestId),
            providerId: (parsed.providerId as AiProviderId) || 'gemini',
            model: String(parsed.model || ''),
          });
        } else if (eventName === 'delta') {
          const text = typeof parsed.text === 'string' ? parsed.text : '';
          if (text) callbacks.onDelta(text);
        } else if (eventName === 'done') {
          emitDone({
            requestId: String(parsed.requestId || payload.requestId),
            providerId: (parsed.providerId as AiProviderId) || 'gemini',
            modelUsed: String(parsed.modelUsed || ''),
            text: String(parsed.text || ''),
            latencyMs: Number(parsed.latencyMs || 0),
            usage: parsed.usage as
              | { promptTokens: number; completionTokens: number; totalTokens: number }
              | undefined,
          });
        } else if (eventName === 'cancelled') {
          emitCancelled();
        } else if (eventName === 'error') {
          emitError({
            message: String(parsed.error || 'AI streaming failed.'),
            statusCode: typeof parsed.statusCode === 'number' ? parsed.statusCode : undefined,
            quotaExhausted: Boolean(parsed.quotaExhausted),
          });
        }
      } catch {
        // Ignore malformed SSE block
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, '\n');
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        if (block.trim()) processBlock(block);
      }
    }
    if (buffer.trim()) {
      processBlock(buffer);
    }

    if (!terminalEventFired) {
      if (signal.aborted) {
        emitCancelled();
      } else {
        emitError({ message: 'Stream ended unexpectedly before completion.' });
      }
    }
  } catch (err) {
    if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      emitCancelled();
    } else {
      emitError({
        message: err instanceof Error ? err.message : 'Connection interrupted.',
      });
    }
  }
}
