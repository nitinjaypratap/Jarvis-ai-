import { Router } from 'express';
import {
  discoverAllFreeAndLocalModels,
  getAiProvider,
  getDiscoveredGeminiModelSet,
  isLocalAiProvider,
  listAiProviderSummaries,
} from '../providers/registry';
import type { ServerAiProviderId } from '../providers/types';
import {
  ALLOWED_SERVER_PROVIDERS,
  isQuotaExhaustedError,
  sanitizeErrorMessage,
  validateAiRequestBody,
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

export function createPersonalAiRouter(deps?: {
  resolveProvider?: typeof getAiProvider;
}): Router {
  const resolveProvider = deps?.resolveProvider ?? getAiProvider;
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
      zeroBudgetOnly: true,
      providers: listAiProviderSummaries(),
    });
  });

  router.get('/models', async (req, res) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    req.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    try {
      const discovery = await discoverAllFreeAndLocalModels(controller.signal);
      res.json({
        ok: true,
        zeroBudgetOnly: true,
        ...discovery,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err),
      });
    } finally {
      clearTimeout(timer);
    }
  });

  router.post('/test', async (req, res) => {
    const rawProvider = String((req.body as { providerId?: string })?.providerId || '')
      .trim()
      .toLowerCase() as ServerAiProviderId;

    if (!ALLOWED_SERVER_PROVIDERS.has(rawProvider)) {
      res.status(400).json({
        ok: false,
        error: 'Only zero-budget Gemini Free Tier and Local AI (Ollama / LM Studio) are supported.',
      });
      return;
    }

    const provider = resolveProvider(rawProvider);
    if (!provider) {
      res.status(404).json({ ok: false, error: 'Provider adapter not found.' });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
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
    const validated = validateAiRequestBody(
      req.body,
      isLocalAiProvider,
      getDiscoveredGeminiModelSet(),
    );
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

    if (!provider.isLocal && !provider.isConfigured()) {
      res.status(424).json({
        ok: false,
        code: 'PROVIDER_NOT_CONFIGURED',
        providerId: provider.id,
        error:
          'Gemini API Key missing or invalid. Configure GEMINI_API_KEY on the server or switch to Local AI.',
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
        ...result,
      });
    } catch (err) {
      const msg = sanitizeErrorMessage(err);
      const quotaExhausted = isQuotaExhaustedError(msg);
      const status = controller.signal.aborted
        ? 499
        : quotaExhausted
          ? 429
          : 502;
      res.status(status).json({
        ok: false,
        requestId: payload.requestId,
        providerId: payload.providerId,
        quotaExhausted,
        cancelled: controller.signal.aborted && !didTimeout(),
        error: didTimeout()
          ? 'Request timed out waiting for AI response. Please retry.'
          : controller.signal.aborted
            ? 'Generation stopped by user.'
            : quotaExhausted
              ? 'Free AI limit reached.'
              : msg,
      });
    } finally {
      cleanup();
    }
  });

  router.post('/stream', async (req, res) => {
    const validated = validateAiRequestBody(
      req.body,
      isLocalAiProvider,
      getDiscoveredGeminiModelSet(),
    );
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

    if (!provider.isLocal && !provider.isConfigured()) {
      res.status(424).json({
        ok: false,
        code: 'PROVIDER_NOT_CONFIGURED',
        providerId: provider.id,
        error:
          'Gemini API Key missing or invalid. Configure GEMINI_API_KEY on the server or switch to Local AI.',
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
          const clean = sanitizeErrorMessage(err);
          const quotaExhausted = isQuotaExhaustedError(clean);
          writeSseEvent(res, 'error', {
            requestId: payload.requestId,
            providerId: provider.id,
            quotaExhausted,
            error: quotaExhausted ? 'Free AI limit reached.' : clean,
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
