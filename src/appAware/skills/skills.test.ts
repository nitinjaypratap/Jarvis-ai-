import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HybridCommandRouter } from '../automation/hybridRouter';
import type { ScreenControlAdapter, ScreenControlStatus } from '../automation/types';
import { AppChatRepository, type KeyValueStorageLike } from '../data/appChatStore';
import {
  parseJsonSkillCard,
  parseMarkdownSkillCard,
  validateSkillCard,
  type SkillCard,
} from './skillSchema';
import { STARTER_SKILL_CARDS, SkillLibraryStore } from './skillStore';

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

function createFakeScreenControl(connected: boolean): ScreenControlAdapter {
  const status: ScreenControlStatus = {
    connected,
    status: connected ? 'active' : 'off',
    hasProjection: connected,
    privacyPaused: false,
    accessibilityConnected: connected,
    activePackageName: null,
    lastError: '',
  };
  return {
    getStatus: () => status,
    getActivePackageName: () => status.activePackageName,
    start: () => status,
    stop: () => status,
    setPrivacyPaused: () => status,
    subscribe: () => () => {},
  };
}

describe('Phase 02 skillSchema', () => {
  it('validates a well-formed SkillCard JSON object', () => {
    const res = validateSkillCard({
      id: 'custom_yt_1',
      appId: 'com.google.android.youtube',
      packageName: 'com.google.android.youtube',
      displayName: 'YouTube Shorts Helper',
      version: '1.2.0',
      enabled: true,
      sourceFormat: 'JSON',
      updatedAt: 1_735_000_000_000,
      actions: [
        {
          id: 'next_short',
          name: 'Next Short',
          description: 'Scroll to the next short video.',
          triggers: ['next short', 'skip short'],
          routeHint: 'SKILL_DOC',
          safetyLevel: 'SAFE',
          steps: [{ type: 'SCROLL', target: 'vertical_feed', value: 'down' }],
        },
      ],
    });

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.card.id, 'custom_yt_1');
      assert.equal(res.card.actions.length, 1);
      assert.equal(res.card.actions[0].steps[0].type, 'SCROLL');
    }
  });

  it('rejects malformed JSON and invalid/missing SkillCard fields cleanly', () => {
    const badJson = parseJsonSkillCard('{invalid-json');
    assert.equal(badJson.ok, false);
    if (!badJson.ok) {
      assert.match(badJson.errors[0], /Invalid JSON syntax/);
    }

    const missingFields = validateSkillCard({
      id: '',
      appId: '',
      displayName: 'Broken Card',
      version: '',
      sourceFormat: 'CSV',
      actions: [
        {
          id: 'dup',
          name: 'Action 1',
          triggers: [],
          routeHint: 'INVALID_TIER',
          safetyLevel: 'RISKY',
          steps: [{ type: 'BOOM', target: '' }],
        },
        {
          id: 'dup',
          name: 'Action 2',
          triggers: ['ok'],
          routeHint: 'FAST_INTENT',
          safetyLevel: 'SAFE',
          steps: [],
        },
      ],
    });

    assert.equal(missingFields.ok, false);
    if (!missingFields.ok) {
      const joined = missingFields.errors.join(' | ');
      assert.match(joined, /"id"/);
      assert.match(joined, /"appId"/);
      assert.match(joined, /sourceFormat/);
      assert.match(joined, /duplicated/);
      assert.match(joined, /triggers/);
      assert.match(joined, /routeHint/);
      assert.match(joined, /safetyLevel/);
      assert.match(joined, /type "BOOM"/);
      assert.match(joined, /target is required/);
      assert.match(joined, /non-empty array/);
    }
  });

  it('parses a Markdown skill document into a validated SkillCard', () => {
    const md = `
# Spotify Quick Controls
- appId: com.spotify.music
- packageName: com.spotify.music
- version: 0.9.0

## Like Current Song
- description: Save playing track to Liked Songs
- triggers: like song, save track, favorite song
- route: SKILL_DOC
- safety: SAFE
- step: TAP_TEXT | Like | heart_icon | Marks song as favorite
- step: SCREEN_CHECK | Added to Liked Songs
`;
    const res = parseMarkdownSkillCard(md);
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.card.sourceFormat, 'MARKDOWN');
      assert.equal(res.card.appId, 'com.spotify.music');
      assert.equal(res.card.displayName, 'Spotify Quick Controls');
      assert.equal(res.card.actions[0].triggers.length, 3);
      assert.equal(res.card.actions[0].steps.length, 2);
      assert.equal(res.card.actions[0].steps[0].type, 'TAP_TEXT');
    }

    const badMd = parseMarkdownSkillCard('# Empty Skill\n- appId: com.test.app');
    assert.equal(badMd.ok, false);
  });
});

describe('Phase 02 SkillLibraryStore', () => {
  it('seeds starter cards idempotently and persists toggles and custom imports', () => {
    const storage = createMemoryStorage();
    const store1 = new SkillLibraryStore(storage);

    assert.equal(store1.listSkills().length, STARTER_SKILL_CARDS.length);
    assert.ok(store1.getSkillById('starter_settings')?.isStarter);
    assert.ok(store1.getSkillById('starter_youtube')?.isStarter);
    assert.ok(store1.getSkillById('starter_whatsapp')?.isStarter);

    // Toggle off YouTube starter
    store1.toggleSkill('starter_youtube', false);
    assert.equal(
      store1.getEnabledSkillsForApp('com.google.android.youtube', 'com.google.android.youtube')
        .length,
      0,
    );

    // Import custom Markdown card for YouTube
    const imported = store1.importSkillText(
      `# YouTube Study Mode
- id: custom_yt_study
- appId: com.google.android.youtube
- packageName: com.google.android.youtube
- version: 1.0.0

## Focus Search
- triggers: study lecture, physics video
- route: SKILL_DOC
- safety: SAFE
- step: DEEP_LINK | youtube://results | physics`,
      'AUTO',
    );
    assert.equal(imported.ok, true);

    // Re-open store from same storage — starter seed must NOT duplicate or overwrite toggle
    const store2 = new SkillLibraryStore(storage);
    assert.equal(store2.listSkills().length, STARTER_SKILL_CARDS.length + 1);
    assert.equal(store2.getSkillById('starter_youtube')?.enabled, false);
    assert.equal(
      store2.getEnabledSkillsForApp('com.google.android.youtube', 'com.google.android.youtube')
        .length,
      1,
    );
    assert.match(store2.exportSkillJson('custom_yt_study') ?? '', /YouTube Study Mode/);
    assert.equal(store2.deleteSkill('custom_yt_study'), true);
    assert.equal(store2.getSkillById('custom_yt_study'), null);
  });
});

describe('Phase 02 HybridCommandRouter & Safety Gate', () => {
  it('enforces priority order: FAST_INTENT > SKILL_DOC > VISUAL_FALLBACK', () => {
    const storage = createMemoryStorage();
    const skillStore = new SkillLibraryStore(storage);

    const priorityCard: SkillCard = {
      id: 'priority_test_card',
      appId: 'com.google.android.youtube',
      packageName: 'com.google.android.youtube',
      displayName: 'Priority Test',
      version: '1.0.0',
      enabled: true,
      sourceFormat: 'JSON',
      updatedAt: Date.now(),
      actions: [
        {
          id: 'doc_match',
          name: 'Skill Doc Mute',
          description: 'Longer SKILL_DOC trigger for same command',
          triggers: ['mute video right now'],
          routeHint: 'SKILL_DOC',
          safetyLevel: 'SAFE',
          steps: [{ type: 'TAP_TEXT', target: 'Mute' }],
        },
        {
          id: 'fast_match',
          name: 'Fast Mute',
          description: 'Direct FAST_INTENT trigger',
          triggers: ['mute'],
          routeHint: 'FAST_INTENT',
          safetyLevel: 'SAFE',
          steps: [{ type: 'OPEN_INTENT', target: 'MEDIA_VOLUME_MUTE' }],
        },
      ],
    };
    const saved = skillStore.upsertSkill(priorityCard);
    assert.equal(saved.ok, true);

    const routerOffline = new HybridCommandRouter({
      skillStore,
      screenControl: createFakeScreenControl(false),
      logger: () => {},
    });

    // Tier 1 beats Tier 2 even when SKILL_DOC trigger is longer
    const tier1 = routerOffline.route({
      appId: 'com.google.android.youtube',
      packageName: 'com.google.android.youtube',
      inputText: 'mute video right now',
      source: 'TEXT',
      history: [],
    });
    assert.equal(tier1.routeDecision, 'FAST_INTENT');
    assert.ok((tier1.stepsPreview ?? []).length > 0);
    assert.ok((tier1.confidence ?? 0) > 0.5);

    // Tier 2 matches when no FAST_INTENT applies
    const tier2 = routerOffline.route({
      appId: 'com.google.android.youtube',
      packageName: 'com.google.android.youtube',
      inputText: 'search video for thermodynamics',
      source: 'TEXT',
      history: [],
    });
    assert.equal(tier2.routeDecision, 'SKILL_DOC');
    assert.equal(tier2.matchedActionId, 'youtube_search');

    // Tier 3 falls back to VISUAL_FALLBACK referencing ScreenControlAdapter status
    const fallbackInactive = routerOffline.route({
      appId: 'com.google.android.youtube',
      packageName: 'com.google.android.youtube',
      inputText: 'check the thumbnail color',
      source: 'TEXT',
      history: [],
    });
    assert.equal(fallbackInactive.routeDecision, 'VISUAL_FALLBACK');
    assert.match(fallbackInactive.replyText, /Start Screen Casting/i);

    const routerConnected = new HybridCommandRouter({
      skillStore,
      screenControl: createFakeScreenControl(true),
      logger: () => {},
    });
    const fallbackConnected = routerConnected.route({
      appId: 'com.google.android.youtube',
      packageName: 'com.google.android.youtube',
      inputText: 'check the thumbnail color',
      source: 'TEXT',
      history: [],
    });
    assert.equal(fallbackConnected.routeDecision, 'VISUAL_FALLBACK');
    assert.match(fallbackConnected.replyText, /Screen Casting is connected/i);
  });

  it('gates CONFIRM actions into NEEDS_CONFIRMATION and refuses BLOCKED actions', () => {
    const storage = createMemoryStorage();
    const skillStore = new SkillLibraryStore(storage);
    const router = new HybridCommandRouter({
      skillStore,
      screenControl: createFakeScreenControl(true),
      logger: () => {},
    });

    // WhatsApp Send Message -> NEEDS_CONFIRMATION
    const sendRes = router.route({
      appId: 'com.whatsapp',
      packageName: 'com.whatsapp',
      inputText: 'send whatsapp message to Rahul',
      source: 'VOICE',
      history: [],
    });
    assert.equal(sendRes.routeDecision, 'NEEDS_CONFIRMATION');
    assert.ok(sendRes.pendingAction);
    assert.equal(sendRes.pendingAction?.status, 'PENDING');
    assert.equal(sendRes.pendingAction?.appId, 'com.whatsapp');
    assert.ok((sendRes.pendingAction?.stepsPreview.length ?? 0) > 0);

    // Persisting confirmation status via AppChatRepository
    const chatRepo = new AppChatRepository(storage);
    chatRepo.appendMessage({
      id: 'm_confirm_1',
      appId: 'com.whatsapp',
      role: 'ASSISTANT',
      text: sendRes.replyText,
      source: 'VOICE',
      timestamp: sendRes.loggedAt,
      routeHint: sendRes.routeDecision,
      pendingAction: sendRes.pendingAction,
    });
    chatRepo.updateMessagePendingActionStatus('com.whatsapp', 'm_confirm_1', 'CONFIRMED');
    const reloaded = new AppChatRepository(storage).getMessages('com.whatsapp')[0];
    assert.equal(reloaded.pendingAction?.status, 'CONFIRMED');

    // WhatsApp Delete Chat -> BLOCKED (no step preview returned)
    const blockedRes = router.route({
      appId: 'com.whatsapp',
      packageName: 'com.whatsapp',
      inputText: 'delete chat with unknown number',
      source: 'TEXT',
      history: [],
    });
    assert.equal(blockedRes.routeDecision, 'BLOCKED');
    assert.equal(blockedRes.pendingAction, undefined);
    assert.equal(blockedRes.stepsPreview, undefined);
    assert.match(blockedRes.replyText, /Blocked for safety/i);
  });
});
