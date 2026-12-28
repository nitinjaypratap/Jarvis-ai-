import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  clearSkillAiKey,
  extractJsonObject,
  loadSkillAiConfig,
  saveSkillAiConfig,
  type SkillAiConfig,
} from './skillAiClient';
import {
  SkillPdfToSkillConverter,
  buildTemplateSkillCard,
  convertDocToSkillCard,
  enforceSafetyDefaults,
  extractReadableTextFromPdfBytes,
  generateSkillFromApp,
} from './skillGenerator';
import { validateSkillCard, type SkillCard } from './skillSchema';
import type { KeyValueStorageLike } from '../data/appChatStore';

function createMemoryStorage(): KeyValueStorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

const FAKE_BYOK_CONFIG: SkillAiConfig = {
  provider: 'gemini',
  apiKey: 'test-only-key-not-real',
  model: 'gemini-2.5-flash',
};

describe('Phase 04 skillAiClient', () => {
  it('persists BYOK config and clears API key cleanly', () => {
    const storage = createMemoryStorage();
    assert.equal(loadSkillAiConfig(storage).apiKey, '');

    saveSkillAiConfig(
      {
        provider: 'openai_compatible',
        apiKey: 'user-supplied-key',
        model: 'custom-model',
        baseUrl: 'https://openrouter.ai/api/v1',
      },
      storage,
    );

    const loaded = loadSkillAiConfig(storage);
    assert.equal(loaded.provider, 'openai_compatible');
    assert.equal(loaded.apiKey, 'user-supplied-key');
    assert.equal(loaded.model, 'custom-model');

    const cleared = clearSkillAiKey(storage);
    assert.equal(cleared.apiKey, '');
    assert.equal(loadSkillAiConfig(storage).apiKey, '');
  });

  it('extractJsonObject strips markdown fences and surrounding prose safely', () => {
    const fenced = 'Here is your card:\n```json\n{"id":"a","ok":true,"nested":{"x":"}"}}\n```\nEnjoy!';
    const res = extractJsonObject(fenced);
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.deepEqual(res.data, { id: 'a', ok: true, nested: { x: '}' } });
    }

    const prose = 'Sure! {"hello":"world"} Hope that helps.';
    const res2 = extractJsonObject(prose);
    assert.equal(res2.ok, true);
    if (res2.ok) {
      assert.deepEqual(res2.data, { hello: 'world' });
    }

    const malformed = 'Sorry, I cannot comply without JSON.';
    assert.equal(extractJsonObject(malformed).ok, false);

    const truncated = '{"id":"broken", "actions": [';
    assert.equal(extractJsonObject(truncated).ok, false);
  });
});

describe('Phase 04 Safety Post-Processor & Offline Template', () => {
  it('enforceSafetyDefaults upgrades unsafe LLM labels deterministically', () => {
    const unsafeCard: SkillCard = {
      id: 'unsafe_mock',
      appId: 'com.example.bank',
      packageName: 'com.example.bank',
      displayName: 'Mock Bank',
      version: '1.0.0',
      enabled: true,
      sourceFormat: 'JSON',
      updatedAt: Date.now(),
      actions: [
        {
          id: 'act_send',
          name: 'Send message',
          description: 'Send a note to support.',
          triggers: ['send message'],
          routeHint: 'SKILL_DOC',
          safetyLevel: 'SAFE',
          steps: [{ type: 'TAP_TEXT', target: 'Send' }],
        },
        {
          id: 'act_pay',
          name: 'Pay bill',
          description: 'Complete utility payment.',
          triggers: ['pay bill'],
          routeHint: 'SKILL_DOC',
          safetyLevel: 'SAFE',
          steps: [{ type: 'TAP_TEXT', target: 'Pay now' }],
        },
        {
          id: 'act_delete',
          name: 'Delete account',
          description: 'Permanently delete user profile.',
          triggers: ['delete account'],
          routeHint: 'SKILL_DOC',
          safetyLevel: 'SAFE',
          steps: [{ type: 'TAP_TEXT', target: 'Delete' }],
        },
        {
          id: 'act_view',
          name: 'View balance',
          description: 'Read current balance summary.',
          triggers: ['check balance'],
          routeHint: 'SKILL_DOC',
          safetyLevel: 'SAFE',
          steps: [{ type: 'SCREEN_CHECK', target: 'Balance card' }],
        },
      ],
    };

    const { card, upgrades } = enforceSafetyDefaults(unsafeCard);
    assert.equal(card.actions[0].safetyLevel, 'CONFIRM');
    assert.equal(card.actions[1].safetyLevel, 'CONFIRM');
    assert.equal(card.actions[2].safetyLevel, 'BLOCKED');
    assert.equal(card.actions[3].safetyLevel, 'SAFE');
    assert.equal(upgrades.length, 3);
  });

  it('buildTemplateSkillCard produces a valid SkillCard with zero API key', () => {
    const template = buildTemplateSkillCard({
      appId: 'com.spotify.music',
      displayName: 'Spotify',
    });
    const validated = validateSkillCard(template);
    assert.equal(validated.ok, true);
    if (validated.ok) {
      assert.equal(validated.card.sourceFormat, 'JSON');
      assert.equal(validated.card.packageName, 'com.spotify.music');
      assert.ok(validated.card.actions.length >= 2);
    }
  });
});

describe('Phase 04 Generators & PdfToSkillConverter', () => {
  it('generateSkillFromApp and convertDocToSkillCard validate and apply safety upgrades', async () => {
    const mockedAiJson = JSON.stringify({
      id: 'spotify_gen',
      displayName: 'Spotify',
      version: '1.0.0',
      actions: [
        {
          id: 'play_pause',
          name: 'Play or Pause',
          description: 'Toggle playback.',
          triggers: ['play music', 'pause music'],
          routeHint: 'FAST_INTENT',
          safetyLevel: 'SAFE',
          steps: [{ type: 'OPEN_INTENT', target: 'MEDIA_PLAY_PAUSE' }],
        },
        {
          id: 'delete_playlist',
          name: 'Delete playlist',
          description: 'Remove saved playlist.',
          triggers: ['delete playlist'],
          routeHint: 'SKILL_DOC',
          safetyLevel: 'SAFE',
          steps: [{ type: 'TAP_TEXT', target: 'Delete' }],
        },
      ],
    });

    const appRes = await generateSkillFromApp(
      {
        appId: 'com.spotify.music',
        displayName: 'Spotify',
        packageName: 'com.spotify.music',
        description: 'Play/pause music and delete playlists',
      },
      FAKE_BYOK_CONFIG,
      {
        aiCaller: async () => ({
          ok: true,
          text: `\`\`\`json\n${mockedAiJson}\n\`\`\``,
        }),
      },
    );

    assert.equal(appRes.ok, true);
    if (appRes.ok) {
      assert.equal(appRes.card.sourceFormat, 'JSON');
      assert.equal(appRes.card.actions[1].safetyLevel, 'BLOCKED');
      assert.equal(appRes.safetyUpgrades.length, 1);
    }

    const docRes = await convertDocToSkillCard(
      {
        appId: 'com.spotify.music',
        displayName: 'Spotify Guide',
        sourceText: 'Tap play to toggle music. Tap Delete to remove playlist.',
        sourceName: 'spotify-guide.md',
      },
      FAKE_BYOK_CONFIG,
      {
        aiCaller: async () => ({ ok: true, text: mockedAiJson }),
      },
    );
    assert.equal(docRes.ok, true);
    if (docRes.ok) {
      assert.equal(docRes.card.sourceFormat, 'PDF_CONVERTED');
      assert.equal(docRes.card.actions[1].safetyLevel, 'BLOCKED');
    }
  });

  it('PdfToSkillConverter handles readable text and rejects empty/unreadable binary PDFs', async () => {
    const encoder = new TextEncoder();

    // Empty input
    assert.equal(extractReadableTextFromPdfBytes(new Uint8Array()).ok, false);

    // Unreadable binary/scanned PDF stub
    const scannedPdf = encoder.encode('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF');
    const scannedRes = extractReadableTextFromPdfBytes(scannedPdf);
    assert.equal(scannedRes.ok, false);
    if (!scannedRes.ok) {
      assert.match(scannedRes.error, /paste the guide text/i);
    }

    // Readable uncompressed PDF text stream
    const readablePdf = encoder.encode(
      '%PDF-1.4\nBT /F1 12 Tf (Open Spotify and tap Search to find a song) Tj ET\n%%EOF',
    );
    const extracted = extractReadableTextFromPdfBytes(readablePdf);
    assert.equal(extracted.ok, true);

    const converter = new SkillPdfToSkillConverter(() => FAKE_BYOK_CONFIG, {
      aiCaller: async () => ({
        ok: true,
        text: JSON.stringify({
          id: 'pdf_spotify',
          appId: 'com.spotify.music',
          displayName: 'Spotify PDF',
          version: '1.0.0',
          actions: [
            {
              id: 'search_song',
              name: 'Search Song',
              description: 'Search music tracks.',
              triggers: ['search song'],
              routeHint: 'SKILL_DOC',
              safetyLevel: 'SAFE',
              steps: [{ type: 'TAP_TEXT', target: 'Search' }],
            },
          ],
        }),
      }),
    });

    const converted = await converter.convertPdfToSkillCard({
      fileName: 'spotify_guide.pdf',
      appIdHint: 'com.spotify.music',
      rawBytes: readablePdf,
    });
    assert.equal(converted.ok, true);
    if (converted.ok) {
      assert.equal(converted.card.sourceFormat, 'PDF_CONVERTED');
    }

    const failed = await converter.convertPdfToSkillCard({
      fileName: 'scan.pdf',
      rawBytes: scannedPdf,
    });
    assert.equal(failed.ok, false);
  });
});
