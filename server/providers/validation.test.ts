import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASELINE_FREE_GEMINI_MODELS,
  DEFAULT_GEMINI_MODEL,
  buildPersonalAiSystemInstruction,
  buildProviderPublicInfo,
  formatGeminiUserError,
  formatLocalAiError,
  formatPromptWithAttachmentText,
  hasPrimaryProviderConfigured,
  isFreeTierGeminiTextModel,
  isPaidGeminiModel,
  isPlaceholderApiKey,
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

  for (const deprecated of ['gemini-1.5-flash', 'gemini-2.0-flash', 'gemini-pro']) {
    assert.equal(isFreeTierGeminiTextModel(deprecated), false);
    const deprecatedRes = resolveGeminiModel(deprecated);
    assert.equal(deprecatedRes.ok, false);
    if (deprecatedRes.ok === false) {
      assert.match(deprecatedRes.error, /Model not available\. Try gemini-4-hydrogen\./);
    }
  }
});

test('formatGeminiUserError returns meaningful Hinglish/English messages with exact status codes for 400/401, 403, 404, 429, 500, and 503', () => {
  assert.match(
    formatGeminiUserError(new Error('429 RESOURCE_EXHAUSTED quota exceeded')),
    /429 Rate Limit Exceeded: Free AI limit reached\. Free limit hit \(15 requests\/min\)\./,
  );
  assert.match(
    formatGeminiUserError(new Error('401 UNAUTHENTICATED: API_KEY_INVALID')),
    /401 Invalid API Key: API key galat hai\. AI Studio ke top-right ⚙️ \(Settings\) > Secrets me free Gemini key update karo\./,
  );
  assert.match(
    formatGeminiUserError(new Error('400 API_KEY_INVALID: API key not valid')),
    /401 Invalid API Key: API key galat hai\. AI Studio ke top-right ⚙️ \(Settings\) > Secrets me free Gemini key update karo\./,
  );
  assert.match(
    formatGeminiUserError(new Error('403 PERMISSION_DENIED: Caller does not have permission')),
    /403 Permission Denied:/,
  );
  assert.match(
    formatGeminiUserError(new Error('404 NOT_FOUND is not found for api version')),
    /404 Model Not Found: Model not available\. Try gemini-4-hydrogen\./,
  );
  assert.match(
    formatGeminiUserError(new Error('500 INTERNAL: Internal error encountered')),
    /500 Server Error:/,
  );
  assert.match(
    formatGeminiUserError(new Error('503 UNAVAILABLE: Service overloaded')),
    /503 Service Unavailable:/,
  );
  assert.match(
    formatGeminiUserError(new Error('fetch failed: ENOTFOUND generativelanguage.googleapis.com')),
    /503 Service Unavailable: Network issue hai\. Internet connection check karo\./i,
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

test('sanitizeErrorMessage redacts secret tokens, AQ keys, and Bearer credentials', () => {
  const clean = sanitizeErrorMessage(
    new Error('Auth failed: Bearer sk-abc1234567890xyz and AIzaSyD_1234567890abcdefg and AQ.Ab8FAKE_TEST_TOKEN_1234567890abcd'),
  );
  assert.equal(clean.includes('sk-abc1234567890xyz'), false);
  assert.equal(clean.includes('AIzaSyD_1234567890abcdefg'), false);
  assert.equal(clean.includes('AQ.Ab8FAKE_TEST_TOKEN_1234567890abcd'), false);
  assert.match(clean, /REDACTED/);
});

test('hasPrimaryProviderConfigured checks GEMINI_API_KEY and API_KEY fallback while rejecting placeholder keys', () => {
  assert.equal(isPlaceholderApiKey(''), true);
  assert.equal(isPlaceholderApiKey('MY_GEMINI_API_KEY'), true);
  assert.equal(isPlaceholderApiKey('__AISTUDIO_PLACEHOLDER__'), true);
  assert.equal(hasPrimaryProviderConfigured({}), false);
  assert.equal(hasPrimaryProviderConfigured({ GEMINI_API_KEY: 'MY_GEMINI_API_KEY' }), false);
  assert.equal(hasPrimaryProviderConfigured({ GEMINI_API_KEY: '__AISTUDIO_KEY__' }), false);
  assert.equal(hasPrimaryProviderConfigured({ GEMINI_API_KEY: 'real-gemini-key' }), true);
  assert.equal(hasPrimaryProviderConfigured({ API_KEY: ' "auto-injected-key" ' }), true);
  assert.equal(
    hasPrimaryProviderConfigured({ GEMINI_API_KEY: '__AISTUDIO_KEY__', API_KEY: 'real-fallback-key' }),
    true,
  );
  assert.equal(hasPrimaryProviderConfigured({ API_KEY: '__AISTUDIO_KEY__' }), false);
});

test('formatLocalAiError returns explicit message when Ollama/LM Studio is not running', () => {
  assert.equal(
    formatLocalAiError(new Error('fetch failed: connect ECONNREFUSED 127.0.0.1:11434')),
    'Local AI server not running. Start Ollama or LM Studio first.',
  );
  assert.equal(
    formatLocalAiError(new Error('TimeoutError: operation timed out')),
    'Local AI server not running. Start Ollama or LM Studio first.',
  );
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
