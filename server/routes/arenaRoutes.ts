import { Router } from 'express';
import {
  getArenaCapabilityMatrix,
  getArenaProvider,
  isLocalArenaProvider,
  listArenaProviderSummaries,
} from '../providers/registry';
import type { ServerArenaProviderId } from '../providers/types';
import {
  ALLOWED_SERVER_PROVIDERS,
  sanitizeErrorMessage,
  validateArenaRequestBody,
} from '../providers/validation';

const REQUEST_TIMEOUT_MS = 45000;

function writeSseEvent(
  res: import('express').Response,
  event: string,
  data: Record<string, unknown>,
) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

export function createArenaRouter(deps?: {
  resolveProvider?: typeof getArenaProvider;
}): Router {
  const resolveProvider = deps?.resolveProvider ?? getArenaProvider;
  const router = Router();
  const activeControllers = new Map<string, AbortController>();

  const registerController = (requestId: string) => {
    const controller = new AbortController();
    let timedOut = false;
    activeControllers.set(requestId, controller);
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    return {
      controller,
      didTimeout: () => timedOut,
      cleanup: () => {
        clearTimeout(timeout);
        activeControllers.delete(requestId);
      },
    };
  };

  router.get('/providers', (_req, res) => {
    res.json({
      ok: true,
      providers: listArenaProviderSummaries(),
    });
  });

  router.get('/capabilities', (_req, res) => {
    res.json({
      ok: true,
      ...getArenaCapabilityMatrix(),
    });
  });

  router.post('/test', async (req, res) => {
    const rawProvider = String((req.body as { providerId?: string })?.providerId || '')
      .trim()
      .toLowerCase() as ServerArenaProviderId;

    if (!ALLOWED_SERVER_PROVIDERS.has(rawProvider)) {
      res.status(400).json({ ok: false, error: 'Unsupported providerId.' });
      return;
    }

    const provider = resolveProvider(rawProvider);
    if (!provider) {
      res.status(404).json({ ok: false, error: 'Provider adapter not found.' });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      const result = await provider.testConnection(controller.signal);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        providerId: rawProvider,
        configured: provider.isConfigured(),
        reachable: false,
        latencyMs: 0,
        modelTested: provider.defaultModel,
        message: sanitizeErrorMessage(err),
      });
    } finally {
      clearTimeout(timer);
    }
  });

  router.post('/generate', async (req, res) => {
    const validated = validateArenaRequestBody(req.body, isLocalArenaProvider);
    if (validated.ok === false) {
      res.status(validated.status).json({ ok: false, error: validated.error });
      return;
    }

    const payload = validated.value;
    const provider = resolveProvider(payload.providerId);
    if (!provider) {
      res.status(404).json({ ok: false, error: 'Provider not found.' });
      return;
    }

    if (!provider.isConfigured()) {
      res.status(424).json({
        ok: false,
        code: 'PROVIDER_NOT_CONFIGURED',
        providerId: provider.id,
        error:
          provider.id === 'gemini'
            ? 'Gemini API Key missing or invalid. Add it in settings.'
            : `${provider.label} is not configured on the server (${provider.envHint}).`,
      });
      return;
    }

    const { controller, didTimeout, cleanup } = registerController(payload.requestId);
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      const result = await provider.generateText(payload, controller.signal);
      res.json({
        ok: true,
        requestId: payload.requestId,
        adminMode: Boolean(payload.adminMode),
        ...result,
      });
    } catch (err) {
      const msg = sanitizeErrorMessage(err);
      const status = controller.signal.aborted
        ? 499
        : msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : 502;
      res.status(status).json({
        ok: false,
        requestId: payload.requestId,
        providerId: payload.providerId,
        cancelled: controller.signal.aborted && !didTimeout(),
        error: didTimeout()
          ? 'Request timed out waiting for AI response. Please retry.'
          : controller.signal.aborted
            ? 'Generation stopped by user.'
            : msg,
      });
    } finally {
      cleanup();
    }
  });

  router.post('/stream', async (req, res) => {
    const validated = validateArenaRequestBody(req.body, isLocalArenaProvider);
    if (validated.ok === false) {
      res.status(validated.status).json({ ok: false, error: validated.error });
      return;
    }

    const payload = validated.value;
    const provider = resolveProvider(payload.providerId);
    if (!provider) {
      res.status(404).json({ ok: false, error: 'Provider not found.' });
      return;
    }

    if (!provider.isConfigured()) {
      res.status(424).json({
        ok: false,
        code: 'PROVIDER_NOT_CONFIGURED',
        providerId: provider.id,
        error:
          provider.id === 'gemini'
            ? 'Gemini API Key missing or invalid. Add it in settings.'
            : `${provider.label} is not configured on the server (${provider.envHint}).`,
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const { controller, didTimeout, cleanup } = registerController(payload.requestId);
    let clientDisconnected = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientDisconnected = true;
        controller.abort();
      }
    });

    writeSseEvent(res, 'start', {
      requestId: payload.requestId,
      providerId: provider.id,
      model: payload.model || provider.defaultModel,
    });

    try {
      const result = await provider.streamText(
        payload,
        (chunk) => {
          if (!clientDisconnected && !controller.signal.aborted) {
            writeSseEvent(res, 'delta', { text: chunk });
          }
        },
        controller.signal,
      );

      if (!clientDisconnected) {
        writeSseEvent(res, 'done', {
          requestId: payload.requestId,
          ...result,
        });
      }
    } catch (err) {
      if (!clientDisconnected) {
        if (didTimeout()) {
          writeSseEvent(res, 'error', {
            requestId: payload.requestId,
            providerId: provider.id,
            error: 'Request timed out waiting for AI response. Please retry.',
          });
        } else if (controller.signal.aborted) {
          writeSseEvent(res, 'cancelled', {
            requestId: payload.requestId,
            message: 'Generation stopped by user.',
          });
        } else {
          writeSseEvent(res, 'error', {
            requestId: payload.requestId,
            providerId: provider.id,
            error: sanitizeErrorMessage(err),
          });
        }
      }
    } finally {
      cleanup();
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  router.post('/image', async (req, res) => {
    const startedAt = Date.now();
    const record = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    const rawProvider = String(record.providerId || record.modelId || 'chatgpt').trim().toLowerCase();
    const providerId = rawProvider.includes(':') ? rawProvider.split(':')[0] : rawProvider;
    const prompt = typeof record.prompt === 'string' ? record.prompt.trim() : '';
    const aspectRatio = ['1:1', '16:9', '9:16', '4:3', '3:4'].includes(String(record.aspectRatio))
      ? String(record.aspectRatio)
      : '1:1';
    const privacyMode = String(record.privacyMode || 'standard');

    if (!prompt) {
      res.status(400).json({ ok: false, error: 'Image prompt cannot be empty.' });
      return;
    }
    if (prompt.length > 4000) {
      res.status(400).json({ ok: false, error: 'Image prompt exceeds 4,000 characters.' });
      return;
    }
    if (privacyMode === 'local_only') {
      res.status(403).json({
        ok: false,
        code: 'LOCAL_ONLY_BLOCKED',
        error: 'Local-only privacy mode blocks cloud image synthesis.',
      });
      return;
    }

    if (providerId === 'gemini') {
      res.status(402).json({
        ok: false,
        code: 'PAID_KEY_DECLINED',
        error:
          'Gemini image generation models require a billing-enabled Gemini API key, and paid key setup was declined. Use Visual Brief Mode with Gemini text or configure OPENAI_API_KEY.',
      });
      return;
    }

    if (providerId !== 'chatgpt') {
      const provider = resolveProvider(providerId as ServerArenaProviderId);
      res.status(400).json({
        ok: false,
        code: 'CAPABILITY_UNSUPPORTED',
        error: `${provider?.label || providerId} does not support direct raster image generation in this workspace.`,
      });
      return;
    }

    const openaiKey = process.env.OPENAI_API_KEY?.trim();
    const openaiBase = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    if (!openaiKey) {
      res.status(424).json({
        ok: false,
        code: 'PROVIDER_NOT_CONFIGURED',
        error: 'ChatGPT / OpenAI image generation requires OPENAI_API_KEY on the server.',
      });
      return;
    }

    const sizeMap: Record<string, string> = {
      '1:1': '1024x1024',
      '16:9': '1792x1024',
      '4:3': '1792x1024',
      '9:16': '1024x1792',
      '3:4': '1024x1792',
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      const resp = await fetch(`${openaiBase}/images/generations`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: 'dall-e-3',
          prompt,
          size: sizeMap[aspectRatio] || '1024x1024',
          response_format: 'b64_json',
          n: 1,
        }),
      });

      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        res.status(resp.status >= 400 && resp.status < 600 ? resp.status : 502).json({
          ok: false,
          error: sanitizeErrorMessage(`OpenAI Images HTTP ${resp.status}: ${errText}`),
        });
        return;
      }

      const data = (await resp.json()) as {
        data?: Array<{ b64_json?: string; revised_prompt?: string }>;
      };
      const first = data.data?.[0];
      if (!first?.b64_json) {
        res.status(502).json({ ok: false, error: 'Image API returned no image payload.' });
        return;
      }

      res.json({
        ok: true,
        providerId: 'chatgpt',
        modelUsed: 'dall-e-3',
        mimeType: 'image/png',
        dataUrl: `data:image/png;base64,${first.b64_json}`,
        revisedPrompt: first.revised_prompt,
        latencyMs: Date.now() - startedAt,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: sanitizeErrorMessage(err),
      });
    } finally {
      clearTimeout(timer);
    }
  });

  router.post('/video', async (req, res) => {
    const startedAt = Date.now();
    const record = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    const rawProvider = String(record.providerId || record.modelId || 'gemini')
      .trim()
      .toLowerCase();
    const providerId = rawProvider.includes(':') ? rawProvider.split(':')[0] : rawProvider;
    const prompt = typeof record.prompt === 'string' ? record.prompt.trim() : '';
    const aspectRatio = ['16:9', '9:16', '1:1', '21:9'].includes(String(record.aspectRatio))
      ? String(record.aspectRatio)
      : '16:9';
    const duration = ['4s', '8s', '12s', '15s'].includes(String(record.duration))
      ? String(record.duration)
      : '8s';
    const resolution = ['720p', '1080p', '4K'].includes(String(record.resolution))
      ? String(record.resolution)
      : '1080p';
    const privacyMode = String(record.privacyMode || 'standard');

    if (!prompt) {
      res.status(400).json({ ok: false, error: 'Video prompt cannot be empty.' });
      return;
    }
    if (prompt.length > 4000) {
      res.status(400).json({ ok: false, error: 'Video prompt exceeds 4,000 characters.' });
      return;
    }
    if (privacyMode === 'local_only') {
      res.status(403).json({
        ok: false,
        code: 'LOCAL_ONLY_BLOCKED',
        error: 'Local-only privacy mode blocks cloud video synthesis.',
      });
      return;
    }

    if (providerId === 'gemini') {
      res.status(402).json({
        ok: false,
        code: 'PAID_KEY_DECLINED',
        error:
          'Gemini Omni video synthesis requires a billing-enabled Gemini API key, and paid key setup was declined. Use Storyboard Breakdown with Gemini text or configure ARENA_VIDEO_ENDPOINT.',
      });
      return;
    }

    const customEndpoint = process.env.ARENA_VIDEO_ENDPOINT?.trim();
    if (!['custom', 'ollama', 'lmstudio'].includes(providerId) && !customEndpoint) {
      const provider = resolveProvider(providerId as ServerArenaProviderId);
      res.status(400).json({
        ok: false,
        code: 'CAPABILITY_UNSUPPORTED',
        error: `${provider?.label || providerId} does not support direct raster video synthesis in this workspace.`,
      });
      return;
    }

    if (!customEndpoint) {
      res.status(424).json({
        ok: false,
        code: 'VIDEO_ENDPOINT_NOT_CONFIGURED',
        error:
          'No video synthesis worker endpoint is configured on the server (set ARENA_VIDEO_ENDPOINT to enable direct video rendering).',
      });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120000);
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const workerKey = process.env.ARENA_VIDEO_API_KEY?.trim();
      if (workerKey) {
        headers.Authorization = `Bearer ${workerKey}`;
      }

      const upstream = await fetch(customEndpoint, {
        method: 'POST',
        signal: controller.signal,
        headers,
        body: JSON.stringify({
          prompt,
          aspectRatio,
          duration,
          resolution,
        }),
      });

      if (!upstream.ok) {
        const errText = await upstream.text().catch(() => '');
        res.status(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502).json({
          ok: false,
          error: sanitizeErrorMessage(`Video worker HTTP ${upstream.status}: ${errText}`),
        });
        return;
      }

      const data = (await upstream.json()) as {
        videoUrl?: string;
        dataUrl?: string;
        mimeType?: string;
        modelUsed?: string;
      };
      const videoUrl = data.dataUrl || data.videoUrl;
      if (!videoUrl) {
        res.status(502).json({ ok: false, error: 'Video worker returned no playable output.' });
        return;
      }

      res.json({
        ok: true,
        providerId,
        modelUsed: data.modelUsed || 'arena-video-worker',
        mimeType: data.mimeType || 'video/mp4',
        videoUrl,
        latencyMs: Date.now() - startedAt,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: sanitizeErrorMessage(err),
      });
    } finally {
      clearTimeout(timer);
    }
  });

  router.post('/cancel', (req, res) => {
    const requestId = String((req.body as { requestId?: string })?.requestId || '').trim();
    if (!requestId) {
      res.status(400).json({ ok: false, error: 'requestId is required.' });
      return;
    }
    const controller = activeControllers.get(requestId);
    if (controller) {
      controller.abort();
      activeControllers.delete(requestId);
      res.json({ ok: true, cancelled: true, requestId });
      return;
    }
    res.json({ ok: true, cancelled: false, requestId });
  });

  return router;
}
