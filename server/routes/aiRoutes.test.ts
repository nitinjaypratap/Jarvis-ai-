import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { createPersonalAiRouter } from './aiRoutes';
import { LocalOpenAICompatibleProvider } from '../providers/adapters';
import type { AIProvider } from '../providers/types';

function makeMockGeminiProvider(opts: {
  configured: boolean;
  chunks?: string[];
  failError?: string;
}): AIProvider {
  return {
    id: 'gemini',
    label: 'Gemini Free Tier',
    isLocal: false,
    defaultModel: 'gemini-4-hydrogen',
    models: ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
    envHint: 'GEMINI_API_KEY (server env)',
    supportsVision: true,
    supportsEmbeddings: true,
    supportsToolCalling: true,
    capabilities: {
      text: true,
      vision: true,
      code: true,
      embeddings: true,
      toolCalling: true,
      streaming: true,
      local: false,
    },
    isConfigured: () => opts.configured,
    testConnection: async (_signal, model) => ({
      ok: opts.configured,
      providerId: 'gemini',
      configured: opts.configured,
      reachable: opts.configured,
      statusCode: opts.configured ? 200 : 401,
      latencyMs: 5,
      modelTested: model || 'gemini-4-hydrogen',
      message: opts.configured ? 'Connected to Gemini Free Tier.' : '401 Invalid API Key: missing key',
    }),
    generateText: async (req) => ({
      providerId: 'gemini',
      modelUsed: req.model || 'gemini-4-hydrogen',
      text: (opts.chunks || ['Photosynthesis']).join(''),
      latencyMs: 10,
      usage: { promptTokens: 4, completionTokens: 6, totalTokens: 10 },
      citations: [],
    }),
    streamText: async (req, onDelta, signal) => {
      if (opts.failError) {
        throw new Error(opts.failError);
      }
      let full = '';
      for (const chunk of opts.chunks || ['Main ', 'aapka personal AI ', 'assistant hoon.']) {
        if (signal.aborted) {
          throw new Error('Aborted');
        }
        onDelta(chunk);
        full += chunk;
        await new Promise((r) => setTimeout(r, 10));
      }
      return {
        providerId: 'gemini',
        modelUsed: req.model || 'gemini-4-hydrogen',
        text: full,
        latencyMs: 30,
        usage: { promptTokens: 4, completionTokens: 6, totalTokens: 10 },
        citations: [],
      };
    },
  };
}

async function withServer(
  provider: AIProvider,
  fn: (baseUrl: string) => Promise<void>,
) {
  const app = express();
  app.use(express.json());
  app.use('/api/ai', createPersonalAiRouter({ resolveProvider: () => provider }));
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const addr = server.address() as AddressInfo;
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('POST /api/ai/stream blocks paid Gemini models with 403 and free-tier guidance', async () => {
  await withServer(makeMockGeminiProvider({ configured: true }), async (baseUrl) => {
    const resp = await fetch(`${baseUrl}/api/ai/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req_paid_model',
        modelId: 'gemini:gemini-4-carbon',
        prompt: 'Explain photosynthesis',
      }),
    });
    assert.equal(resp.status, 403);
    const data = (await resp.json()) as { ok: boolean; error: string };
    assert.equal(data.ok, false);
    assert.match(data.error, /requires a paid plan/i);
  });
});

test('POST /api/ai/stream reports 401 Invalid API Key immediately without hanging', async () => {
  await withServer(makeMockGeminiProvider({ configured: false }), async (baseUrl) => {
    const resp = await fetch(`${baseUrl}/api/ai/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req_missing_key',
        modelId: 'gemini:gemini-4-hydrogen',
        prompt: 'Explain photosynthesis',
      }),
    });
    assert.equal(resp.status, 401);
    const data = (await resp.json()) as { ok: boolean; statusCode: number; error: string };
    assert.equal(data.statusCode, 401);
    assert.match(data.error, /401 Invalid API Key/i);
  });
});

test('POST /api/ai/test passes requested model and returns verified statusCode', async () => {
  await withServer(makeMockGeminiProvider({ configured: true }), async (baseUrl) => {
    const resp = await fetch(`${baseUrl}/api/ai/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        providerId: 'gemini',
        model: 'gemini-3.5-flash-lite',
      }),
    });
    assert.equal(resp.status, 200);
    const data = (await resp.json()) as { ok: boolean; statusCode: number; modelTested: string };
    assert.equal(data.ok, true);
    assert.equal(data.statusCode, 200);
    assert.equal(data.modelTested, 'gemini-3.5-flash-lite');
  });
});

test('POST /api/ai/stream streams incremental SSE delta events and done payload', async () => {
  const chunks = ['Main ', 'aapka personal AI ', 'assistant hoon.'];
  await withServer(makeMockGeminiProvider({ configured: true, chunks }), async (baseUrl) => {
    const resp = await fetch(`${baseUrl}/api/ai/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req_stream_ok',
        modelId: 'gemini:gemini-4-hydrogen',
        prompt: 'Jarvis tum kya kar sakte ho?',
      }),
    });
    assert.equal(resp.status, 200);
    const text = await resp.text();
    assert.match(text, /event: start/);
    assert.match(text, /"model":"gemini-4-hydrogen"/);
    for (const c of chunks) {
      assert.ok(text.includes(c));
    }
    assert.match(text, /event: done/);
  });
});

test('POST /api/ai/stream maps 429 quota errors to exact Free AI limit reached message', async () => {
  await withServer(
    makeMockGeminiProvider({
      configured: true,
      failError: '429 RESOURCE_EXHAUSTED quota exceeded',
    }),
    async (baseUrl) => {
      const resp = await fetch(`${baseUrl}/api/ai/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: 'req_stream_quota',
          modelId: 'gemini:gemini-4-hydrogen',
          prompt: 'Explain photosynthesis',
        }),
      });
      assert.equal(resp.status, 200);
      const text = await resp.text();
      assert.match(text, /event: error/);
      assert.match(text, /Free AI limit reached\./);
    },
  );
});

test('POST /api/ai/stream forwards multi-turn conversationHistory and Hindi/Hinglish language preference', async () => {
  let capturedHistoryCount = 0;
  let capturedLang = '';
  const baseProvider = makeMockGeminiProvider({ configured: true, chunks: ['Ji bilkul.'] });
  const spyProvider: AIProvider = {
    ...baseProvider,
    streamText: async (req, onDelta, signal) => {
      capturedHistoryCount = req.conversationHistory?.length ?? 0;
      capturedLang = req.language ?? '';
      return baseProvider.streamText(req, onDelta, signal);
    },
  };

  await withServer(spyProvider, async (baseUrl) => {
    const resp = await fetch(`${baseUrl}/api/ai/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req_context_turn',
        providerId: 'gemini',
        model: 'gemini-4-hydrogen',
        language: 'hinglish',
        conversationHistory: [
          { role: 'user', content: 'Mera naam Aarav hai' },
          { role: 'assistant', content: 'Namaste Aarav!' },
        ],
        prompt: 'Mera naam kya hai?',
      }),
    });
    assert.equal(resp.status, 200);
    const body = await resp.text();
    assert.match(body, /Ji bilkul\./);
    assert.equal(capturedHistoryCount, 2);
    assert.equal(capturedLang, 'hinglish');
  });
});

test('Local AI (custom OpenAI-compatible) streams tokens from LOCAL_AI_BASE_URL with llama3', async () => {
  const mockLocalLlm = express();
  mockLocalLlm.use(express.json());
  let capturedBody: { model?: string; stream?: boolean; messages?: Array<{ role: string; content: string }> } | null = null;
  mockLocalLlm.post('/v1/chat/completions', (req, res) => {
    capturedBody = req.body;
    res.setHeader('Content-Type', 'text/event-stream');
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Plants ' } }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'convert light into energy.' } }] })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  });

  const localServer = await new Promise<import('node:http').Server>((resolve) => {
    const s = mockLocalLlm.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = localServer.address() as AddressInfo;
    const localProvider = new LocalOpenAICompatibleProvider({
      id: 'custom',
      label: 'Local AI',
      defaultModel: 'llama3',
      envHint: 'LOCAL_AI_BASE_URL',
      getBaseUrl: () => `http://127.0.0.1:${addr.port}/v1`,
    });

    await withServer(localProvider, async (baseUrl) => {
      const resp = await fetch(`${baseUrl}/api/ai/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: 'req_local_stream',
          providerId: 'custom',
          model: 'llama3',
          prompt: 'Explain photosynthesis',
        }),
      });
      assert.equal(resp.status, 200);
      const sse = await resp.text();
      assert.match(sse, /event: start/);
      assert.match(sse, /Plants /);
      assert.match(sse, /convert light into energy\./);
      assert.match(sse, /event: done/);
      assert.equal(capturedBody?.model, 'llama3');
      assert.equal(capturedBody?.stream, true);
    });
  } finally {
    await new Promise<void>((resolve) => localServer.close(() => resolve()));
  }
});

test('Local AI reports explicit error when Ollama / LM Studio server is not running', async () => {
  // Bind and immediately close an ephemeral port so connections are guaranteed refused
  const closedServer = await new Promise<import('node:http').Server>((resolve) => {
    const s = express().listen(0, '127.0.0.1', () => resolve(s));
  });
  const closedPort = (closedServer.address() as AddressInfo).port;
  await new Promise<void>((resolve) => closedServer.close(() => resolve()));

  const downProvider = new LocalOpenAICompatibleProvider({
    id: 'custom',
    label: 'Local AI',
    defaultModel: 'llama3',
    envHint: 'LOCAL_AI_BASE_URL',
    getBaseUrl: () => `http://127.0.0.1:${closedPort}/v1`,
  });

  await withServer(downProvider, async (baseUrl) => {
    const resp = await fetch(`${baseUrl}/api/ai/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req_local_down',
        providerId: 'custom',
        model: 'llama3',
        prompt: 'Explain photosynthesis',
      }),
    });
    assert.equal(resp.status, 200);
    const sse = await resp.text();
    assert.match(sse, /event: error/);
    assert.match(sse, /Local AI server not running\. Start Ollama or LM Studio first\./);
  });
});

test('POST /api/ai/stream verifies Hello Jarvis, Explain photosynthesis, Python hello world, Hindi, and SSE status codes', async () => {
  const promptMatrix = [
    { prompt: 'Hello Jarvis', language: 'en', expected: 'Hello! I am JARVIS.' },
    { prompt: 'Explain photosynthesis', language: 'en', expected: 'Photosynthesis converts sunlight into chemical energy.' },
    { prompt: 'Write Python hello world code', language: 'en', expected: 'print("Hello, World!")' },
    { prompt: 'Jarvis tum kya kar sakte ho?', language: 'hi', expected: 'मैं आपकी सहायता कर सकता हूँ।' },
  ];

  const baseProvider = makeMockGeminiProvider({ configured: true });
  const matrixProvider: AIProvider = {
    ...baseProvider,
    streamText: async (req, onDelta) => {
      const hit = promptMatrix.find((p) => p.prompt === req.prompt);
      const reply = hit ? hit.expected : 'Unknown';
      onDelta(reply);
      return {
        providerId: 'gemini',
        modelUsed: req.model || 'gemini-4-hydrogen',
        text: reply,
        latencyMs: 12,
        usage: { promptTokens: 5, completionTokens: 8, totalTokens: 13 },
        citations: [],
      };
    },
  };

  await withServer(matrixProvider, async (baseUrl) => {
    for (const item of promptMatrix) {
      const resp = await fetch(`${baseUrl}/api/ai/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: `req_${Math.random().toString(36).slice(2, 7)}`,
          providerId: 'gemini',
          model: 'gemini-4-hydrogen',
          language: item.language,
          privacyMode: 'standard',
          prompt: item.prompt,
        }),
      });
      assert.equal(resp.status, 200);
      const sse = await resp.text();
      assert.match(sse, /event: done/);
      const doneMatch = sse.match(/event: done\ndata: (.+)/);
      assert.ok(doneMatch);
      const doneData = JSON.parse(doneMatch[1]) as { text: string };
      assert.equal(doneData.text, item.expected);
    }
  });

  for (const code of [403, 404, 500, 503]) {
    await withServer(
      makeMockGeminiProvider({ configured: true, failError: `${code} simulated error` }),
      async (baseUrl) => {
        const resp = await fetch(`${baseUrl}/api/ai/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestId: `req_err_${code}`,
            providerId: 'gemini',
            model: 'gemini-4-hydrogen',
            prompt: 'Hello Jarvis',
          }),
        });
        assert.equal(resp.status, 200);
        const sse = await resp.text();
        assert.match(sse, new RegExp(`"statusCode":${code}`));
      },
    );
  }
});

test('POST /api/ai/stream auto-falls back once to gemini-4-hydrogen on 404 model not found', async () => {
  const attemptedModels: string[] = [];
  const baseProvider = makeMockGeminiProvider({ configured: true });
  const fallbackProvider: AIProvider = {
    ...baseProvider,
    streamText: async (req, onDelta) => {
      attemptedModels.push(req.model || '');
      if (req.model === 'gemini-2.5-flash') {
        throw new Error('404 NOT_FOUND: model not found');
      }
      onDelta('Recovered via fallback!');
      return {
        providerId: 'gemini',
        modelUsed: req.model || 'gemini-4-hydrogen',
        text: 'Recovered via fallback!',
        latencyMs: 14,
        usage: { promptTokens: 4, completionTokens: 5, totalTokens: 9 },
        citations: [],
      };
    },
  };

  await withServer(fallbackProvider, async (baseUrl) => {
    const resp = await fetch(`${baseUrl}/api/ai/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req_404_fallback',
        providerId: 'gemini',
        model: 'gemini-2.5-flash',
        prompt: 'Explain photosynthesis',
      }),
    });
    assert.equal(resp.status, 200);
    const sse = await resp.text();
    assert.deepEqual(attemptedModels, ['gemini-2.5-flash', 'gemini-4-hydrogen']);
    assert.match(sse, /Recovered via fallback!/);
    assert.match(sse, /event: done/);
  });
});


