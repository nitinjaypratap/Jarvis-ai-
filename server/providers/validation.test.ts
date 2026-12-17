import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASELINE_FREE_GEMINI_MODELS,
  DEFAULT_GEMINI_MODEL,
  buildPersonalAiSystemInstruction,
  buildProviderPublicInfo,
  formatGeminiUserError,
  formatPromptWithAttachmentText,
  hasPrimaryProviderConfigured,
  isFreeTierGeminiTextModel,
  isPaidGeminiModel,
  parseProviderSelection,
  resolveGeminiModel,
  sanitizeErrorMessage,
  validateAiRequestBody,
} from './validation';
import type { AIProvider } from './types';

const isLocal = (id: string) => id === 'ollama' || id === 'lmstudio' || id === 'custom';

test('parseProviderSelection allows only zero-budget free Gemini and local providers', () => {
  assert.deepEqual(parseProviderSelection('gemini:gemini-4-hydrogen'), {
    providerId: 'gemini',
    model: 'gemini-4-hydrogen',
  });
  assert.deepEqual(parseProviderSelection('ollama', 'qwen2.5:7b'), {
    providerId: 'ollama',
    model: 'qwen2.5:7b',
  });
  assert.deepEqual(parseProviderSelection('chatgpt'), { providerId: null });
  assert.deepEqual(parseProviderSelection('grok'), { providerId: null });
  assert.deepEqual(parseProviderSelection('claude'), { providerId: null });
});

test('isPaidGeminiModel and resolveGeminiModel block paid models and allow discovered free models', () => {
  assert.equal(isPaidGeminiModel('gemini-4-carbon'), true);
  assert.equal(isPaidGeminiModel('gemini-4-neon'), true);
  assert.equal(isPaidGeminiModel('gemini-4-argon'), true);
  assert.equal(isPaidGeminiModel('gemini-3-pro-image'), true);
  assert.equal(isFreeTierGeminiTextModel('gemini-4-hydrogen'), true);
  assert.equal(isFreeTierGeminiTextModel('gemini-3.5-flash-lite'), true);
  assert.equal(isFreeTierGeminiTextModel('gemini-4-carbon'), false);

  assert.deepEqual(resolveGeminiModel(''), { ok: true, model: DEFAULT_GEMINI_MODEL });
  for (const model of BASELINE_FREE_GEMINI_MODELS) {
    assert.deepEqual(resolveGeminiModel(model), { ok: true, model });
    assert.deepEqual(resolveGeminiModel(`models/${model}`), { ok: true, model });
  }

  const paidRejected = resolveGeminiModel('gemini-4-carbon');
  assert.equal(paidRejected.ok, false);
  if (paidRejected.ok === false) {
    assert.equal(paidRejected.isPaid, true);
    assert.match(paidRejected.error, /requires a paid plan/i);
  }

  const unknownRejected = resolveGeminiModel('unknown-model-xyz');
  assert.equal(unknownRejected.ok, false);
  if (unknownRejected.ok === false) {
    assert.match(unknownRejected.error, /Model not available/i);
  }
});

test('formatGeminiUserError returns exact Free AI limit reached message on quota exhaustion', () => {
  assert.equal(
    formatGeminiUserError(new Error('429 RESOURCE_EXHAUSTED quota exceeded')),
    'Free AI limit reached.',
  );
  assert.equal(
    formatGeminiUserError(new Error('401 UNAUTHENTICATED: API_KEY_INVALID')),
    'Gemini API Key missing or invalid. Configure GEMINI_API_KEY on the server or switch to Local AI.',
  );
  assert.equal(
    formatGeminiUserError(new Error('404 NOT_FOUND is not found for api version')),
    `Model not available. Try ${DEFAULT_GEMINI_MODEL}.`,
  );
  assert.match(
    formatGeminiUserError(new Error('fetch failed: ENOTFOUND generativelanguage.googleapis.com')),
    /Network error contacting Gemini API/i,
  );
});

test('validateAiRequestBody enforces local_only mode, paid model blocking, and conversationHistory', () => {
  const emptyRes = validateAiRequestBody({ providerId: 'gemini', prompt: '   ' }, isLocal);
  assert.equal(emptyRes.ok, false);
  if (emptyRes.ok === false) assert.equal(emptyRes.status, 400);

  const cloudBlocked = validateAiRequestBody(
    { providerId: 'gemini', prompt: 'Hello', privacyMode: 'local_only' },
    isLocal,
  );
  assert.equal(cloudBlocked.ok, false);
  if (cloudBlocked.ok === false) {
    assert.equal(cloudBlocked.status, 403);
    assert.match(cloudBlocked.error, /Local-only mode is active/i);
  }

  const paidGeminiBlocked = validateAiRequestBody(
    { providerId: 'gemini:gemini-4-carbon', prompt: 'Explain photosynthesis' },
    isLocal,
  );
  assert.equal(paidGeminiBlocked.ok, false);
  if (paidGeminiBlocked.ok === false) {
    assert.equal(paidGeminiBlocked.status, 403);
    assert.match(paidGeminiBlocked.error, /requires a paid plan/i);
  }

  const validGemini = validateAiRequestBody(
    {
      providerId: 'gemini',
      prompt: 'Jarvis tum kya kar sakte ho?',
      language: 'hinglish',
      conversationHistory: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello!' }],
    },
    isLocal,
  );
  assert.equal(validGemini.ok, true);
  if (validGemini.ok) {
    assert.equal(validGemini.value.model, 'gemini-4-hydrogen');
    assert.equal(validGemini.value.conversationHistory?.length, 2);
  }
});

test('buildPersonalAiSystemInstruction includes JARVIS identity, Hinglish support, and memory context', () => {
  const sys = buildPersonalAiSystemInstruction({
    requestId: 'req_1234',
    providerId: 'gemini',
    prompt: 'Ask anything',
    language: 'hinglish',
    outputMode: 'code_first',
    memoryContext: 'Favorite browser is Chrome',
  });
  assert.match(sys, /JARVIS/);
  assert.match(sys, /Hinglish/);
  assert.match(sys, /Favorite browser is Chrome/);
  assert.equal(sys.includes('AI Arena'), false);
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

test('hasPrimaryProviderConfigured checks GEMINI_API_KEY only without paid keys', () => {
  assert.equal(hasPrimaryProviderConfigured({}), false);
  assert.equal(hasPrimaryProviderConfigured({ GEMINI_API_KEY: 'MY_GEMINI_API_KEY' }), false);
  assert.equal(hasPrimaryProviderConfigured({ GEMINI_API_KEY: 'real-gemini-key' }), true);
});

test('buildProviderPublicInfo uses honest Configured / Not Configured status labels', () => {
  const mkProvider = (id: 'gemini' | 'ollama', configured: boolean): AIProvider => ({
    id,
    label: id === 'gemini' ? 'Gemini Free Tier' : 'Ollama (Local)',
    isLocal: id === 'ollama',
    defaultModel: id === 'gemini' ? 'gemini-4-hydrogen' : 'llama3.2:latest',
    models: [id === 'gemini' ? 'gemini-4-hydrogen' : 'llama3.2:latest'],
    envHint: id === 'gemini' ? 'GEMINI_API_KEY' : 'OLLAMA_BASE_URL',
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
      local: id === 'ollama',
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

  assert.equal(buildProviderPublicInfo(mkProvider('gemini', true)).statusLabel, 'Configured');
  assert.equal(buildProviderPublicInfo(mkProvider('ollama', false)).statusLabel, 'Not Configured');
});
