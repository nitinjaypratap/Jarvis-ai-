import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_JARVIS_SETTINGS } from '../data/jarvisSeed';
import {
  ARENA_NAV_ITEMS,
  ARENA_PROMPT_TEMPLATES,
  MAX_ATTACHMENT_SIZE_BYTES,
  MAX_COMPOSER_ATTACHMENTS,
  applyPromptTemplate,
  buildArenaCatalog,
  classifyAttachmentKind,
  filterCatalogForPrivacy,
  formatFileSize,
  isTextReadableFile,
  normalizeSelectedModelsForMode,
  toggleArenaModelSelection,
  validateAttachmentBatch,
} from './arenaComposer';

test('ARENA_NAV_ITEMS exposes all 10 required workspace modes', () => {
  const ids = ARENA_NAV_ITEMS.map((item) => item.id);
  assert.deepEqual(ids, [
    'chat',
    'battle',
    'image',
    'code',
    'video',
    'prompt',
    'research',
    'rankings',
    'history',
    'providers',
  ]);
});

test('classifyAttachmentKind categorizes images, code, audio, video, and documents accurately', () => {
  assert.equal(classifyAttachmentKind('photo.png', 'image/png'), 'image');
  assert.equal(classifyAttachmentKind('App.tsx', 'text/plain'), 'code');
  assert.equal(classifyAttachmentKind('voice.m4a', 'audio/mp4'), 'audio');
  assert.equal(classifyAttachmentKind('clip.webm', 'video/webm'), 'video');
  assert.equal(classifyAttachmentKind('notes.pdf', 'application/pdf'), 'document');
  assert.equal(isTextReadableFile('server.ts', ''), true);
  assert.equal(isTextReadableFile('photo.jpg', 'image/jpeg'), false);
});

test('formatFileSize displays B, KB, and MB cleanly', () => {
  assert.equal(formatFileSize(0), '0 B');
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(2048), '2.0 KB');
  assert.equal(formatFileSize(3 * 1024 * 1024), '3.0 MB');
});

test('validateAttachmentBatch enforces per-file size limit and max attachment count', () => {
  const result = validateAttachmentBatch(MAX_COMPOSER_ATTACHMENTS - 1, [
    { name: 'ok.txt', sizeBytes: 1024 },
    { name: 'too-big.bin', sizeBytes: MAX_ATTACHMENT_SIZE_BYTES + 10 },
    { name: 'over-cap.txt', sizeBytes: 512 },
  ]);
  assert.equal(result.acceptedCount, 1);
  assert.equal(result.errors.length, 2);
});

test('toggleArenaModelSelection allows multi-select in battle mode and single-select in chat mode', () => {
  assert.deepEqual(
    toggleArenaModelSelection(['gemini:gemini-2.5-flash'], 'chatgpt:gpt-4.1', 'chat'),
    ['chatgpt:gpt-4.1'],
  );

  const battleAdded = toggleArenaModelSelection(
    ['gemini:gemini-2.5-flash'],
    'chatgpt:gpt-4.1',
    'battle',
  );
  assert.deepEqual(battleAdded, ['gemini:gemini-2.5-flash', 'chatgpt:gpt-4.1']);

  const battleRemoved = toggleArenaModelSelection(battleAdded, 'gemini:gemini-2.5-flash', 'battle');
  assert.deepEqual(battleRemoved, ['chatgpt:gpt-4.1']);

  // Cannot unselect the final remaining model
  assert.deepEqual(toggleArenaModelSelection(['chatgpt:gpt-4.1'], 'chatgpt:gpt-4.1', 'battle'), [
    'chatgpt:gpt-4.1',
  ]);
});

test('buildArenaCatalog lists all 4 supported Gemini models with gemini-1.5-flash first by default', () => {
  const catalog = buildArenaCatalog(DEFAULT_JARVIS_SETTINGS.brain);
  const geminiModels = catalog.filter((m) => m.providerId === 'gemini').map((m) => m.modelName);
  assert.deepEqual(geminiModels, [
    'gemini-1.5-flash',
    'gemini-1.5-pro',
    'gemini-2.0-flash',
    'gemini-2.0-flash-exp',
  ]);
});

test('normalizeSelectedModelsForMode promotes 2 distinct providers when entering battle mode', () => {
  const catalog = buildArenaCatalog(DEFAULT_JARVIS_SETTINGS.brain);
  const normalized = normalizeSelectedModelsForMode([catalog[0].id], 'battle', catalog);
  assert.equal(normalized.length, 2);
  assert.equal(normalized[0], 'gemini:gemini-1.5-flash');
  assert.equal(normalized[1], 'chatgpt:gpt-4o-mini');

  const configuredCatalog = buildArenaCatalog(DEFAULT_JARVIS_SETTINGS.brain, [
    { id: 'gemini', label: 'Google Gemini', defaultModel: 'gemini-1.5-flash', isLocal: false, configured: true },
    { id: 'chatgpt', label: 'OpenAI', defaultModel: 'gpt-4o-mini', isLocal: false, configured: false },
    { id: 'grok', label: 'xAI Grok', defaultModel: 'grok-2-latest', isLocal: false, configured: true },
  ]);
  const battlePair = normalizeSelectedModelsForMode(['gemini:gemini-1.5-flash'], 'battle', configuredCatalog);
  assert.deepEqual(battlePair, ['gemini:gemini-1.5-flash', 'grok:grok-2-latest']);
});

test('applyPromptTemplate fills empty drafts and prepends once to existing text', () => {
  const tpl = ARENA_PROMPT_TEMPLATES[0];
  assert.equal(applyPromptTemplate('', tpl), tpl.prompt);
  const combined = applyPromptTemplate('Check line 42', tpl);
  assert.ok(combined.includes(tpl.prompt));
  assert.ok(combined.includes('Check line 42'));
  assert.equal(applyPromptTemplate(combined, tpl), combined);
});

test('filterCatalogForPrivacy restricts models to local engines when localOnly is true', () => {
  const catalog = buildArenaCatalog(DEFAULT_JARVIS_SETTINGS.brain);
  const localModels = filterCatalogForPrivacy(catalog, true);
  assert.ok(localModels.length >= 2);
  assert.equal(
    localModels.every((m) => m.isLocal),
    true,
  );
});
