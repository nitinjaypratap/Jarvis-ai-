import test from 'node:test';
import assert from 'node:assert/strict';
import type { ArenaImageAsset, ArenaProviderSummary } from '../types/arena';
import {
  buildImagePromptSpec,
  buildVisualBriefInstructionPrompt,
  evaluateImageGenerationCapability,
  imageAssetToComposerAttachment,
  sanitizeImageAssetsForStorage,
} from './arenaImage';

const BASE_CAPS = {
  text: true,
  vision: true,
  code: true,
  imageGeneration: false,
  videoGeneration: false,
  embeddings: false,
  toolCalling: true,
  streaming: true,
  citations: false,
  local: false,
};

test('evaluateImageGenerationCapability blocks cloud in localOnly mode and reports declined Gemini paid key cleanly', () => {
  const providers: ArenaProviderSummary[] = [
    {
      id: 'gemini',
      label: 'Google Gemini',
      isLocal: false,
      configured: true,
      statusLabel: '✅ Connected',
      envHint: 'GEMINI_API_KEY',
      defaultModel: 'gemini-4-hydrogen',
      models: ['gemini-4-hydrogen'],
      capabilities: { ...BASE_CAPS, imageGeneration: true },
    },
    {
      id: 'chatgpt',
      label: 'ChatGPT / OpenAI',
      isLocal: false,
      configured: false,
      statusLabel: '❌ Not Connected',
      envHint: 'OPENAI_API_KEY',
      defaultModel: 'gpt-4o-mini',
      models: ['gpt-4o-mini'],
      capabilities: { ...BASE_CAPS, imageGeneration: true },
    },
  ];

  const localResult = evaluateImageGenerationCapability(providers, true);
  assert.equal(localResult.canGenerateViaOpenAI, false);
  assert.match(localResult.reason, /Local-only/i);

  const declinedResult = evaluateImageGenerationCapability(providers, false);
  assert.equal(declinedResult.canGenerateViaOpenAI, false);
  assert.equal(declinedResult.geminiPaidKeyDeclined, true);
  assert.equal(declinedResult.availableImageProviders.length, 0);

  providers[1].configured = true;
  const openaiReady = evaluateImageGenerationCapability(providers, false);
  assert.equal(openaiReady.canGenerateViaOpenAI, true);
  assert.equal(openaiReady.availableImageProviders[0].id, 'chatgpt');
});

test('buildImagePromptSpec and buildVisualBriefInstructionPrompt format style, aspect ratio, and negative constraints', () => {
  const spec = buildImagePromptSpec({
    prompt: 'Futuristic cybernetic drone',
    aspectRatio: '16:9',
    stylePreset: 'cybernetic_hud',
    resolution: '2K',
    negativePrompt: 'blurry text, watermark',
  });
  assert.match(spec, /Futuristic cybernetic drone/);
  assert.match(spec, /Cybernetic HUD/);
  assert.match(spec, /16:9 aspect ratio, 2K target detail/);
  assert.match(spec, /Avoid: blurry text, watermark/);

  const brief = buildVisualBriefInstructionPrompt({
    prompt: 'Futuristic cybernetic drone',
    aspectRatio: '16:9',
    stylePreset: 'cybernetic_hud',
    resolution: '2K',
  });
  assert.match(brief, /Refined Visual Prompt/);
  assert.match(brief, /Camera, Lens & Lighting Breakdown/);
});

test('imageAssetToComposerAttachment and sanitizeImageAssetsForStorage preserve lightweight PNG data and drop oversized blobs', () => {
  const smallAsset: ArenaImageAsset = {
    id: 'img_1',
    title: 'Cyber Drone',
    prompt: 'Drone over Tokyo',
    aspectRatio: '16:9',
    stylePreset: 'cybernetic_hud',
    resolution: '1K',
    providerId: 'local_upload',
    modelUsed: 'local-upload',
    mimeType: 'image/png',
    dataUrl: 'data:image/png;base64,AAAA',
    source: 'uploaded',
    createdAt: '05:10 PM',
  };
  const oversizedAsset: ArenaImageAsset = {
    ...smallAsset,
    id: 'img_big',
    dataUrl: `data:image/png;base64,${'A'.repeat(950_000)}`,
  };

  const sanitized = sanitizeImageAssetsForStorage([smallAsset, oversizedAsset]);
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].id, 'img_1');

  const attachment = imageAssetToComposerAttachment(smallAsset);
  assert.equal(attachment.kind, 'image');
  assert.equal(attachment.base64Data, 'AAAA');
  assert.equal(attachment.mimeType, 'image/png');
});
