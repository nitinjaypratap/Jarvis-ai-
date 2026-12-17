import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { createArenaRouter } from './arenaRoutes';
import type { AIProvider } from '../providers/types';

function makeMockGeminiProvider(opts: {
  configured: boolean;
  chunks?: string[];
  failError?: string;
}): AIProvider {
  return {
    id: 'gemini',
    label: 'Google Gemini',
    isLocal: false,
    defaultModel: 'gemini-1.5-flash',
    models: ['gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-2.0-flash', 'gemini-2.0-flash-exp'],
    envHint: 'GEMINI_API_KEY',
    supportsVision: true,
    supportsImageGeneration: false,
    supportsVideoGeneration: false,
    supportsEmbeddings: false,
    supportsToolCalling: true,
    capabilities: {
      text: true,
      vision: true,
      code: true,
      imageGeneration: false,
      videoGeneration: false,
      embeddings: false,
      toolCalling: true,
      streaming: true,
      citations: true,
      local: false,
    },
    isConfigured: () => opts.configured,
    testConnection: async () => ({
      ok: opts.configured,
      providerId: 'gemini',
      configured: opts.configured,
      reachable: opts.configured,
      latencyMs: 5,
      modelTested: 'gemini-1.5-flash',
      message: opts.configured ? 'ok' : 'missing key',
    }),
    generateText: async (req) => ({
      providerId: 'gemini',
      modelUsed: req.model || 'gemini-1.5-flash',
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
      for (const chunk of opts.chunks || ['Photo', 'synthesis ', 'converts sunlight.']) {
        if (signal.aborted) {
          throw new Error('Aborted');
        }
        onDelta(chunk);
        full += chunk;
        await new Promise((r) => setTimeout(r, 10));
      }
      return {
        providerId: 'gemini',
        modelUsed: req.model || 'gemini-1.5-flash',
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
  app.use('/api/arena', createArenaRouter({ resolveProvider: () => provider }));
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

test('POST /api/arena/stream rejects unknown Gemini models with 400 and clear message', async () => {
  await withServer(makeMockGeminiProvider({ configured: true }), async (baseUrl) => {
    const resp = await fetch(`${baseUrl}/api/arena/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req_bad_model',
        modelId: 'gemini:gemini-4-hydrogen',
        prompt: 'Explain photosynthesis',
      }),
    });
    assert.equal(resp.status, 400);
    const data = (await resp.json()) as { ok: boolean; error: string };
    assert.equal(data.ok, false);
    assert.equal(data.error, 'Model not available. Try gemini-1.5-flash');
  });
});

test('POST /api/arena/stream reports missing Gemini API key immediately without hanging', async () => {
  await withServer(makeMockGeminiProvider({ configured: false }), async (baseUrl) => {
    const resp = await fetch(`${baseUrl}/api/arena/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req_missing_key',
        modelId: 'gemini:gemini-1.5-flash',
        prompt: 'Explain photosynthesis',
      }),
    });
    assert.equal(resp.status, 424);
    const data = (await resp.json()) as { ok: boolean; error: string };
    assert.equal(data.error, 'Gemini API Key missing or invalid. Add it in settings.');
  });
});

test('POST /api/arena/stream streams incremental SSE delta events and done payload', async () => {
  const chunks = ['Plants ', 'convert light ', 'energy into ', 'chemical energy.'];
  await withServer(makeMockGeminiProvider({ configured: true, chunks }), async (baseUrl) => {
    const resp = await fetch(`${baseUrl}/api/arena/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: 'req_stream_ok',
        modelId: 'gemini:gemini-2.0-flash',
        prompt: 'Explain photosynthesis',
      }),
    });
    assert.equal(resp.status, 200);
    const text = await resp.text();
    assert.match(text, /event: start/);
    assert.match(text, /"model":"gemini-2\.0-flash"/);
    for (const c of chunks) {
      assert.ok(text.includes(c));
    }
    assert.match(text, /event: done/);
  });
});

test('POST /api/arena/stream emits SSE error event cleanly when provider fails mid-stream', async () => {
  await withServer(
    makeMockGeminiProvider({
      configured: true,
      failError: 'Gemini API Key missing or invalid. Add it in settings.',
    }),
    async (baseUrl) => {
      const resp = await fetch(`${baseUrl}/api/arena/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: 'req_stream_err',
          modelId: 'gemini:gemini-1.5-flash',
          prompt: 'Explain photosynthesis',
        }),
      });
      assert.equal(resp.status, 200);
      const text = await resp.text();
      assert.match(text, /event: start/);
      assert.match(text, /event: error/);
      assert.match(text, /Gemini API Key missing or invalid\. Add it in settings\./);
    },
  );
});
