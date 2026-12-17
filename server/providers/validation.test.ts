import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GEMINI_MODEL,
  SUPPORTED_GEMINI_MODELS,
  buildArenaSystemInstruction,
  buildProviderPublicInfo,
  formatGeminiUserError,
  formatPromptWithAttachmentText,
  hasPrimaryProviderConfigured,
  parseProviderSelection,
  resolveGeminiModel,
  sanitizeErrorMessage,
  validateArenaRequestBody,
} from './validation';
import type { AIProvider } from './types';

const isLocal = (id: string) => id === 'ollama' || id === 'lmstudio';

test('parseProviderSelection handles provider:model pairs and bare provider IDs', () => {
  assert.deepEqual(parseProviderSelection('gemini:gemini-1.5-flash'), {
    providerId: 'gemini',
    model: 'gemini-1.5-flash',
  });
  assert.deepEqual(parseProviderSelection('ollama', 'qwen2.5:7b'), {
    providerId: 'ollama',
    model: 'qwen2.5:7b',
  });
  assert.deepEqual(parseProviderSelection('unknown_provider'), { providerId: null });
});

test('resolveGeminiModel accepts supported models, defaults empty, and rejects invalid names', () => {
  assert.deepEqual(resolveGeminiModel(''), { ok: true, model: DEFAULT_GEMINI_MODEL });
  for (const model of SUPPORTED_GEMINI_MODELS) {
    assert.deepEqual(resolveGeminiModel(model), { ok: true, model });
    assert.deepEqual(resolveGeminiModel(`models/${model}`), { ok: true, model });
  }
  assert.deepEqual(resolveGeminiModel('gemini-4-hydrogen'), {
    ok: false,
    error: 'Model not available. Try gemini-1.5-flash',
  });
  assert.deepEqual(resolveGeminiModel('gemini-unknown-99'), {
    ok: false,
    error: 'Model not available. Try gemini-1.5-flash',
  });
});

test('formatGeminiUserError maps auth, quota, model-not-found, and network failures cleanly', () => {
  assert.equal(
    formatGeminiUserError(new Error('401 UNAUTHENTICATED: API_KEY_INVALID')),
    'Gemini API Key missing or invalid. Add it in settings.',
  );
  assert.equal(
    formatGeminiUserError(new Error('429 RESOURCE_EXHAUSTED quota exceeded')),
    'Gemini API quota exceeded. Check billing or retry in a few moments.',
  );
  assert.equal(
    formatGeminiUserError(new Error('404 NOT_FOUND is not found for api version')),
    'Model not available. Try gemini-1.5-flash',
  );
  assert.equal(
    formatGeminiUserError(new Error('fetch failed: ENOTFOUND generativelanguage.googleapis.com')),
    'Network error contacting Gemini API. Check your internet connection and retry.',
  );
});

test('validateArenaRequestBody enforces privacyMode local_only and non-empty prompts', () => {
  const emptyRes = validateArenaRequestBody({ providerId: 'gemini', prompt: '   ' }, isLocal);
  assert.equal(emptyRes.ok, false);
  if (emptyRes.ok === false) assert.equal(emptyRes.status, 400);

  const cloudBlocked = validateArenaRequestBody(
    { providerId: 'chatgpt', prompt: 'Hello', privacyMode: 'local_only' },
    isLocal,
  );
  assert.equal(cloudBlocked.ok, false);
  if (cloudBlocked.ok === false) {
    assert.equal(cloudBlocked.status, 403);
    assert.match(cloudBlocked.error, /Local-only privacy mode/i);
  }

  const invalidGeminiModel = validateArenaRequestBody(
    { providerId: 'gemini:gemini-4-hydrogen', prompt: 'Explain photosynthesis' },
    isLocal,
  );
  assert.equal(invalidGeminiModel.ok, false);
  if (invalidGeminiModel.ok === false) {
    assert.equal(invalidGeminiModel.status, 400);
    assert.equal(invalidGeminiModel.error, 'Model not available. Try gemini-1.5-flash');
  }

  const validGemini = validateArenaRequestBody(
    { providerId: 'gemini', prompt: 'Explain photosynthesis' },
    isLocal,
  );
  assert.equal(validGemini.ok, true);
  if (validGemini.ok) {
    assert.equal(validGemini.value.model, 'gemini-1.5-flash');
  }

  const localAllowed = validateArenaRequestBody(
    {
      providerId: 'ollama:llama3.2',
      prompt: 'Summarize this',
      privacyMode: 'local_only',
      adminMode: true,
      language: 'hinglish',
      outputMode: 'code_first',
    },
    isLocal,
  );
  assert.equal(localAllowed.ok, true);
  if (localAllowed.ok) {
    assert.equal(localAllowed.value.providerId, 'ollama');
    assert.equal(localAllowed.value.model, 'llama3.2');
    assert.equal(localAllowed.value.adminMode, true);
  }
});

test('buildArenaSystemInstruction reflects Admin mode, Hinglish language, and output mode', () => {
  const sys = buildArenaSystemInstruction({
    requestId: 'req_1234',
    providerId: 'gemini',
    prompt: 'Ask anything',
    adminMode: true,
    language: 'hinglish',
    outputMode: 'code_first',
  });
  assert.match(sys, /Admin/);
  assert.match(sys, /Hinglish/);
  assert.match(sys, /production-ready TypeScript\/code/);
});

test('formatPromptWithAttachmentText embeds code attachment previews cleanly', () => {
  const formatted = formatPromptWithAttachmentText({
    requestId: 'req_1234',
    providerId: 'gemini',
    prompt: 'Review file',
    attachments: [
      {
        name: 'app.ts',
        mimeType: 'text/plain',
        kind: 'code',
        textPreview: 'export const x = 1;',
      },
    ],
  });
  assert.match(formatted, /Review file/);
  assert.match(formatted, /app\.ts/);
  assert.match(formatted, /export const x = 1;/);
});

test('sanitizeErrorMessage redacts secret tokens and Bearer credentials', () => {
  const clean = sanitizeErrorMessage(
    new Error('Auth failed: Bearer sk-abc1234567890xyz and AIzaSyD_1234567890abcdefg'),
  );
  assert.equal(clean.includes('sk-abc1234567890xyz'), false);
  assert.equal(clean.includes('AIzaSyD_1234567890abcdefg'), false);
  assert.match(clean, /REDACTED/);
});

test('hasPrimaryProviderConfigured returns true when either GEMINI_API_KEY or XAI_API_KEY is set', () => {
  assert.equal(hasPrimaryProviderConfigured({}), false);
  assert.equal(hasPrimaryProviderConfigured({ GEMINI_API_KEY: 'MY_GEMINI_API_KEY' }), false);
  assert.equal(hasPrimaryProviderConfigured({ GEMINI_API_KEY: 'real-gemini-key' }), true);
  assert.equal(hasPrimaryProviderConfigured({ XAI_API_KEY: 'real-xai-key' }), true);
  assert.equal(
    hasPrimaryProviderConfigured({ GEMINI_API_KEY: 'real-gemini-key', XAI_API_KEY: 'real-xai-key' }),
    true,
  );
});

test('buildProviderPublicInfo uses exact Connected / Not Connected status labels', () => {
  const mkProvider = (id: 'gemini' | 'grok', configured: boolean): AIProvider => ({
    id,
    label: id === 'gemini' ? 'Google Gemini' : 'xAI Grok',
    isLocal: false,
    defaultModel: id === 'gemini' ? 'gemini-1.5-flash' : 'grok-2-latest',
    models: [id === 'gemini' ? 'gemini-1.5-flash' : 'grok-2-latest'],
    envHint: id === 'gemini' ? 'GEMINI_API_KEY' : 'XAI_API_KEY',
    supportsVision: id === 'gemini',
    supportsImageGeneration: false,
    supportsVideoGeneration: false,
    supportsEmbeddings: false,
    supportsToolCalling: true,
    capabilities: {
      text: true,
      vision: id === 'gemini',
      code: true,
      imageGeneration: false,
      videoGeneration: false,
      embeddings: false,
      toolCalling: true,
      streaming: true,
      citations: true,
      local: false,
    },
    isConfigured: () => configured,
    testConnection: async () => ({
      ok: configured,
      providerId: id,
      configured,
      reachable: configured,
      latencyMs: 1,
      modelTested: 'test',
      message: 'ok',
    }),
    generateText: async () => {
      throw new Error('unused');
    },
    streamText: async () => {
      throw new Error('unused');
    },
  });

  assert.equal(buildProviderPublicInfo(mkProvider('gemini', true)).statusLabel, '✅ Connected');
  assert.equal(buildProviderPublicInfo(mkProvider('grok', false)).statusLabel, '❌ Not Connected');
});
