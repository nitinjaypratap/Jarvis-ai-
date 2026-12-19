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
  DEFAULT_GEMINI_MODEL,
  extractHttpStatusCode,
  isModelNotFoundError,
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
    const body = (req.body || {}) as { providerId?: string; model?: string };
    const rawProvider = String(body.providerId || '')
      .trim()
      .toLowerCase() as ServerAiProviderId;
    const requestedModel = typeof body.model === 'string' ? body.model.trim() : undefined;

    if (!ALLOWED_SERVER_PROVIDERS.has(rawProvider)) {
      res.status(400).json({
        ok: false,
        statusCode: 400,
        error: 'Only zero-budget Gemini Free Tier and Local AI (Ollama / LM Studio) are supported.',
      });
      return;
    }

    const provider = resolveProvider(rawProvider);
    if (!provider) {
      res.status(404).json({ ok: false, statusCode: 404, error: 'Provider adapter not found.' });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      const result = await provider.testConnection(controller.signal, requestedModel);
      res.json(result);
    } catch (err) {
      const statusCode = extractHttpStatusCode(err);
      res.status(500).json({
        ok: false,
        providerId: rawProvider,
        configured: provider.isConfigured(),
        reachable: false,
        statusCode,
        latencyMs: 0,
        modelTested: requestedModel || provider.defaultModel,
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
      res.status(401).json({
        ok: false,
        statusCode: 401,
        code: 'INVALID_API_KEY',
        providerId: provider.id,
        error:
          '401 Invalid API Key: API key galat hai. AI Studio ke top-right ⚙️ (Settings) > Secrets me free Gemini key update karo.',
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
      const inferredStatus = extractHttpStatusCode(err);
      const status = controller.signal.aborted
        ? 499
        : quotaExhausted
          ? 429
          : inferredStatus;
      res.status(status).json({
        ok: false,
        statusCode: status,
        requestId: payload.requestId,
        providerId: payload.providerId,
        quotaExhausted,
        cancelled: controller.signal.aborted && !didTimeout(),
        error: didTimeout()
          ? '503 Service Unavailable: Request timed out waiting for AI response. Please retry.'
          : controller.signal.aborted
            ? 'Generation stopped by user.'
            : quotaExhausted
              ? '429 Rate Limit Exceeded: Free AI limit reached.'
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
      res.status(validated.status).json({ ok: false, statusCode: validated.status, error: validated.error });
      return;
    }

    const payload = validated.value;
    const provider = resolveProvider(payload.providerId);
    if (!provider) {
      res.status(404).json({ ok: false, statusCode: 404, error: '404 Model Not Found: Provider not found.' });
      return;
    }

    if (!provider.isLocal && !provider.isConfigured()) {
      res.status(401).json({
        ok: false,
        statusCode: 401,
        code: 'INVALID_API_KEY',
        providerId: provider.id,
        error:
          '401 Invalid API Key: API key galat hai. AI Studio ke top-right ⚙️ (Settings) > Secrets me free Gemini key update karo.',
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

    let emittedAnyDelta = false;
    try {
      let result;
      try {
        result = await provider.streamText(
          payload,
          (chunk) => {
            if (!clientDisconnected && !controller.signal.aborted) {
              emittedAnyDelta = true;
              writeSseEvent(res, 'delta', { text: chunk });
            }
          },
          controller.signal,
        );
      } catch (firstErr) {
        if (
          !provider.isLocal &&
          !emittedAnyDelta &&
          !controller.signal.aborted &&
          payload.model !== DEFAULT_GEMINI_MODEL &&
          isModelNotFoundError(firstErr)
        ) {
          const fallbackPayload = { ...payload, model: DEFAULT_GEMINI_MODEL };
          writeSseEvent(res, 'start', {
            requestId: payload.requestId,
            providerId: provider.id,
            model: DEFAULT_GEMINI_MODEL,
          });
          result = await provider.streamText(
            fallbackPayload,
            (chunk) => {
              if (!clientDisconnected && !controller.signal.aborted) {
                emittedAnyDelta = true;
                writeSseEvent(res, 'delta', { text: chunk });
              }
            },
            controller.signal,
          );
        } else {
          throw firstErr;
        }
      }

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
            statusCode: 503,
            error: '503 Service Unavailable: Network issue hai. Internet connection check karo.',
          });
        } else if (controller.signal.aborted) {
          writeSseEvent(res, 'cancelled', {
            requestId: payload.requestId,
            message: 'Generation stopped by user.',
          });
        } else {
          const clean = sanitizeErrorMessage(err);
          const quotaExhausted = isQuotaExhaustedError(clean);
          const statusCode = quotaExhausted ? 429 : extractHttpStatusCode(err);
          writeSseEvent(res, 'error', {
            requestId: payload.requestId,
            providerId: provider.id,
            statusCode,
            quotaExhausted,
            error: quotaExhausted
              ? '429 Rate Limit Exceeded: Free AI limit reached. Free limit hit (15 requests/min).'
              : clean,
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
