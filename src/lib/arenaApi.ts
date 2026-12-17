import { resolveApiUrl } from './api';
import type {
  ArenaAttachment,
  ArenaLanguage,
  ArenaOutputMode,
  ArenaPrivacyMode,
  ArenaProviderId,
  ArenaProviderSummary,
  ArenaProviderTestResponse,
} from '../types/arena';

export interface ArenaStreamCallbacks {
  onStart?: (info: { requestId: string; providerId: ArenaProviderId; model: string }) => void;
  onDelta: (chunk: string) => void;
  onDone: (result: {
    requestId: string;
    providerId: ArenaProviderId;
    modelUsed: string;
    text: string;
    latencyMs: number;
    usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
  }) => void;
  onError: (err: { message: string; code?: string }) => void;
  onCancelled?: () => void;
}

export interface ArenaStreamPayload {
  requestId: string;
  modelId: string;
  prompt: string;
  outputMode: ArenaOutputMode;
  language: ArenaLanguage;
  privacyMode: ArenaPrivacyMode;
  adminMode: boolean;
  attachments: ArenaAttachment[];
}

export async function fetchArenaProviders(): Promise<ArenaProviderSummary[]> {
  const resp = await fetch(resolveApiUrl('/api/arena/providers'));
  if (!resp.ok) {
    throw new Error(`Failed to load providers (HTTP ${resp.status}).`);
  }
  const data = (await resp.json()) as { providers?: ArenaProviderSummary[] };
  return Array.isArray(data.providers) ? data.providers : [];
}

export async function testArenaProviderConnection(
  providerId: ArenaProviderId,
): Promise<ArenaProviderTestResponse> {
  const resp = await fetch(resolveApiUrl('/api/arena/test'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ providerId }),
  });
  return (await resp.json()) as ArenaProviderTestResponse;
}

export async function cancelArenaRequest(requestId: string): Promise<void> {
  try {
    await fetch(resolveApiUrl('/api/arena/cancel'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId }),
    });
  } catch {
    // Ignore network cancel errors after abort
  }
}

export async function streamArenaResponse(
  payload: ArenaStreamPayload,
  callbacks: ArenaStreamCallbacks,
  signal: AbortSignal,
): Promise<void> {
  let terminalEventFired = false;

  const emitDone = (result: Parameters<ArenaStreamCallbacks['onDone']>[0]) => {
    if (terminalEventFired) return;
    terminalEventFired = true;
    callbacks.onDone(result);
  };

  const emitError = (err: Parameters<ArenaStreamCallbacks['onError']>[0]) => {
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
    const resp = await fetch(resolveApiUrl('/api/arena/stream'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        requestId: payload.requestId,
        modelId: payload.modelId,
        prompt: payload.prompt,
        outputMode: payload.outputMode,
        language: payload.language,
        privacyMode: payload.privacyMode,
        adminMode: payload.adminMode,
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
      try {
        const errBody = (await resp.json()) as { error?: string; code?: string };
        if (errBody.error) errorMsg = errBody.error;
        code = errBody.code;
      } catch {
        // Non-JSON error body
      }
      emitError({ message: errorMsg, code });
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
            providerId: (parsed.providerId as ArenaProviderId) || 'gemini',
            model: String(parsed.model || ''),
          });
        } else if (eventName === 'delta') {
          const text = typeof parsed.text === 'string' ? parsed.text : '';
          if (text) callbacks.onDelta(text);
        } else if (eventName === 'done') {
          emitDone({
            requestId: String(parsed.requestId || payload.requestId),
            providerId: (parsed.providerId as ArenaProviderId) || 'gemini',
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
            message: String(parsed.error || 'Provider streaming failed.'),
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

export interface ArenaImageGenerateResponse {
  ok: boolean;
  providerId?: ArenaProviderId;
  modelUsed?: string;
  mimeType?: string;
  dataUrl?: string;
  revisedPrompt?: string;
  latencyMs?: number;
  code?: string;
  error?: string;
}

export async function generateArenaImage(payload: {
  providerId: ArenaProviderId;
  prompt: string;
  aspectRatio: string;
  privacyMode: ArenaPrivacyMode;
}): Promise<ArenaImageGenerateResponse> {
  const resp = await fetch(resolveApiUrl('/api/arena/image'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return (await resp.json()) as ArenaImageGenerateResponse;
}

export interface ArenaVideoGenerateResponse {
  ok: boolean;
  providerId?: ArenaProviderId;
  modelUsed?: string;
  mimeType?: string;
  videoUrl?: string;
  latencyMs?: number;
  code?: string;
  error?: string;
}

export async function generateArenaVideo(payload: {
  providerId: ArenaProviderId;
  prompt: string;
  aspectRatio: string;
  duration: string;
  resolution: string;
  privacyMode: ArenaPrivacyMode;
}): Promise<ArenaVideoGenerateResponse> {
  const resp = await fetch(resolveApiUrl('/api/arena/video'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return (await resp.json()) as ArenaVideoGenerateResponse;
}
