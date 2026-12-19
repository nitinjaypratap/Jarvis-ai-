import { resolveApiUrl } from './api';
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

export async function fetchPersonalAiProviders(): Promise<AiProviderSummary[]> {
  const resp = await fetch(resolveApiUrl('/api/ai/providers'));
  if (!resp.ok) {
    throw new Error(`Failed to load providers (HTTP ${resp.status}).`);
  }
  const data = (await resp.json()) as { providers?: AiProviderSummary[] };
  return Array.isArray(data.providers) ? data.providers : [];
}

export async function discoverFreeAndLocalModels(): Promise<AiDiscoveryResponse> {
  const resp = await fetch(resolveApiUrl('/api/ai/models'));
  if (!resp.ok) {
    throw new Error(`Failed to discover available models (HTTP ${resp.status}).`);
  }
  return (await resp.json()) as AiDiscoveryResponse;
}

export async function testAiProviderConnection(
  providerId: AiProviderId,
  model?: string,
): Promise<AiProviderTestResponse> {
  const resp = await fetch(resolveApiUrl('/api/ai/test'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ providerId, model }),
  });
  return (await resp.json()) as AiProviderTestResponse;
}

export async function cancelAiRequest(requestId: string): Promise<void> {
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
