import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { createPersonalAiRouter } from './aiRoutes';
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
    testConnection: async () => ({
      ok: opts.configured,
      providerId: 'gemini',
      configured: opts.configured,
      reachable: opts.configured,
      latencyMs: 5,
      modelTested: 'gemini-4-hydrogen',
      message: opts.configured ? 'ok' : 'missing key',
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

test('POST /api/ai/stream reports missing Gemini API key immediately without hanging', async () => {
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
    assert.equal(resp.status, 424);
    const data = (await resp.json()) as { ok: boolean; error: string };
    assert.match(data.error, /Gemini API Key missing or invalid/i);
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
