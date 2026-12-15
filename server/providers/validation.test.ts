import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildArenaSystemInstruction,
  formatPromptWithAttachmentText,
  parseProviderSelection,
  sanitizeErrorMessage,
  validateArenaRequestBody,
} from './validation';

const isLocal = (id: string) => id === 'ollama' || id === 'lmstudio';

test('parseProviderSelection handles provider:model pairs and bare provider IDs', () => {
  assert.deepEqual(parseProviderSelection('gemini:gemini-4-hydrogen'), {
    providerId: 'gemini',
    model: 'gemini-4-hydrogen',
  });
  assert.deepEqual(parseProviderSelection('ollama', 'qwen2.5:7b'), {
    providerId: 'ollama',
    model: 'qwen2.5:7b',
  });
  assert.deepEqual(parseProviderSelection('unknown_provider'), { providerId: null });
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
