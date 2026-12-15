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

export function createArenaRouter(): Router {
  const router = Router();
  const activeControllers = new Map<string, AbortController>();

  const registerController = (requestId: string) => {
    const controller = new AbortController();
    activeControllers.set(requestId, controller);
    const timeout = setTimeout(() => {
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    return {
      controller,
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

    const provider = getArenaProvider(rawProvider);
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
    const provider = getArenaProvider(payload.providerId);
    if (!provider) {
      res.status(404).json({ ok: false, error: 'Provider not found.' });
      return;
    }

    if (!provider.isConfigured()) {
      res.status(424).json({
        ok: false,
        code: 'PROVIDER_NOT_CONFIGURED',
        providerId: provider.id,
        error: `${provider.label} is not configured on the server (${provider.envHint}).`,
      });
      return;
    }

    const { controller, cleanup } = registerController(payload.requestId);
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
        cancelled: controller.signal.aborted,
        error: controller.signal.aborted ? 'Generation stopped by user.' : msg,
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
    const provider = getArenaProvider(payload.providerId);
    if (!provider) {
      res.status(404).json({ ok: false, error: 'Provider not found.' });
      return;
    }

    if (!provider.isConfigured()) {
      res.status(424).json({
        ok: false,
        code: 'PROVIDER_NOT_CONFIGURED',
        providerId: provider.id,
        error: `${provider.label} is not configured on the server (${provider.envHint}).`,
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const { controller, cleanup } = registerController(payload.requestId);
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
        if (controller.signal.aborted) {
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
