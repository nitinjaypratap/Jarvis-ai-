import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  GENERAL_APP,
  GENERAL_APP_ID,
  JARVIS_OWN_PACKAGE,
  QUICK_TARGET_APPS,
  getAppById,
  resolveAppContextFromPackage,
} from './automation/appRegistry';
import { Phase1EchoRouter, classifyFutureHybridRoute } from './automation/phase1EchoRouter';
import {
  APP_AWARE_CHAT_STORAGE_KEY,
  AppChatRepository,
  createChatMessageId,
  type KeyValueStorageLike,
} from './data/appChatStore';
import type { ChatMessage, CommandRequest } from './automation/types';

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

function makeMessage(overrides: Partial<ChatMessage> & { appId: string; text: string }): ChatMessage {
  return {
    id: overrides.id ?? createChatMessageId('test'),
    appId: overrides.appId,
    role: overrides.role ?? 'USER',
    text: overrides.text,
    source: overrides.source ?? 'TEXT',
    timestamp: overrides.timestamp ?? 1_700_000_000_000,
    routeHint: overrides.routeHint,
    skillCardRef: overrides.skillCardRef,
  };
}

describe('Phase 01 appRegistry', () => {
  it('exposes General, Settings, YouTube, and WhatsApp quick targets', () => {
    assert.deepEqual(
      QUICK_TARGET_APPS.map((a) => a.label),
      ['General', 'Settings', 'YouTube', 'WhatsApp'],
    );
    assert.equal(GENERAL_APP.appId, GENERAL_APP_ID);
  });

  it('ignores blank values and JARVIS own package name', () => {
    assert.equal(resolveAppContextFromPackage(null), null);
    assert.equal(resolveAppContextFromPackage('   '), null);
    assert.equal(resolveAppContextFromPackage(JARVIS_OWN_PACKAGE), null);
  });

  it('maps known packages including WhatsApp Business alias', () => {
    const settings = resolveAppContextFromPackage('com.android.settings');
    assert.equal(settings?.appId, 'com.android.settings');
    assert.equal(settings?.label, 'Settings');
    assert.equal(settings?.isAutoDetected, true);

    const yt = resolveAppContextFromPackage('com.google.android.youtube');
    assert.equal(yt?.appId, 'com.google.android.youtube');
    assert.equal(yt?.label, 'YouTube');

    const waBusiness = resolveAppContextFromPackage('com.whatsapp.w4b');
    assert.equal(waBusiness?.appId, 'com.whatsapp');
    assert.equal(waBusiness?.label, 'WhatsApp');
    assert.equal(waBusiness?.packageName, 'com.whatsapp.w4b');
  });

  it('formats unknown package names cleanly and resolves fallback via getAppById', () => {
    const spotify = resolveAppContextFromPackage('com.spotify.music');
    assert.equal(spotify?.appId, 'com.spotify.music');
    assert.equal(spotify?.label, 'Music');
    assert.equal(spotify?.isAutoDetected, true);

    assert.equal(getAppById(null).appId, GENERAL_APP_ID);
    assert.equal(getAppById('com.whatsapp').label, 'WhatsApp');
  });
});

describe('Phase 01 AppChatRepository', () => {
  it('isolates histories per app and persists across repository restarts', () => {
    const storage = createMemoryStorage();
    const repo1 = new AppChatRepository(storage);

    repo1.appendMessage(makeMessage({ appId: GENERAL_APP_ID, text: 'hello general' }));
    repo1.appendMessage(
      makeMessage({ appId: 'com.google.android.youtube', text: 'play lo-fi', source: 'VOICE' }),
    );
    repo1.appendMessage(makeMessage({ appId: 'com.whatsapp', text: 'draft reply' }));
    repo1.saveLastActiveAppId('com.google.android.youtube');

    const repo2 = new AppChatRepository(storage);
    assert.equal(repo2.loadLastActiveAppId(), 'com.google.android.youtube');
    assert.equal(repo2.getMessageCount(GENERAL_APP_ID), 1);
    assert.equal(repo2.getMessages('com.google.android.youtube')[0].source, 'VOICE');
    assert.equal(repo2.getMessages('com.whatsapp')[0].text, 'draft reply');
  });

  it('clears history strictly for the active app without affecting others', () => {
    const storage = createMemoryStorage();
    const repo = new AppChatRepository(storage);

    repo.appendMessage(makeMessage({ appId: 'com.android.settings', text: 'turn on wifi' }));
    repo.appendMessage(makeMessage({ appId: 'com.whatsapp', text: 'check unread' }));

    repo.clearAppHistory('com.android.settings');
    assert.equal(repo.getMessageCount('com.android.settings'), 0);
    assert.equal(repo.getMessageCount('com.whatsapp'), 1);
  });

  it('recovers cleanly from malformed JSON and drops invalid entries', () => {
    const storage = createMemoryStorage();
    storage.setItem(APP_AWARE_CHAT_STORAGE_KEY, '{not-valid-json');
    const repo = new AppChatRepository(storage);
    assert.deepEqual(repo.getMessages(GENERAL_APP_ID), []);

    storage.setItem(
      APP_AWARE_CHAT_STORAGE_KEY,
      JSON.stringify({
        general: [
          { id: 'bad', role: 'NOPE', source: 'TEXT', text: 'x', appId: 'general', timestamp: 1 },
          {
            id: 'ok1',
            role: 'USER',
            source: 'TEXT',
            text: 'valid',
            appId: 'general',
            timestamp: 10,
          },
        ],
      }),
    );
    assert.equal(repo.getMessageCount('general'), 1);
    assert.equal(repo.getMessages('general')[0].id, 'ok1');
  });
});

describe('Phase 01 Phase1EchoRouter', () => {
  it('classifies hybrid routes across all RouteDecision variants', () => {
    const base = {
      source: 'TEXT' as const,
      history: [] as ChatMessage[],
    };

    assert.equal(
      classifyFutureHybridRoute({
        ...base,
        appId: 'com.whatsapp',
        packageName: 'com.whatsapp',
        inputText: 'send hi to Rahul',
      }).decision,
      'NEEDS_CONFIRMATION',
    );
    assert.equal(
      classifyFutureHybridRoute({
        ...base,
        appId: 'com.android.settings',
        packageName: 'com.android.settings',
        inputText: 'toggle wifi',
      }).decision,
      'FAST_INTENT',
    );
    assert.equal(
      classifyFutureHybridRoute({
        ...base,
        appId: GENERAL_APP_ID,
        packageName: null,
        inputText: 'tap the blue button on screen',
      }).decision,
      'VISUAL_FALLBACK',
    );
    assert.equal(
      classifyFutureHybridRoute({
        ...base,
        appId: 'com.google.android.youtube',
        packageName: 'com.google.android.youtube',
        inputText: 'search physics lecture',
      }).decision,
      'SKILL_DOC',
    );
    assert.equal(
      classifyFutureHybridRoute({
        ...base,
        appId: GENERAL_APP_ID,
        packageName: null,
        inputText: 'tell me a fun fact',
      }).decision,
      'UNROUTED',
    );
  });

  it('logs context and echoes active app, source, count, and SkillCardRef stub', () => {
    const logged: Array<{ message: string; context: Record<string, unknown> }> = [];
    const router = new Phase1EchoRouter((message, context) => {
      logged.push({ message, context });
    });

    const req: CommandRequest = {
      appId: 'com.google.android.youtube',
      packageName: 'com.google.android.youtube',
      inputText: 'open subscriptions',
      source: 'VOICE',
      history: [
        makeMessage({ appId: 'com.google.android.youtube', text: 'first' }),
        makeMessage({ appId: 'com.google.android.youtube', text: 'second' }),
      ],
    };

    const result = router.route(req);
    assert.equal(logged.length, 1);
    assert.equal(logged[0].context.appId, 'com.google.android.youtube');
    assert.equal(logged[0].context.source, 'VOICE');
    assert.equal(logged[0].context.historyCount, 2);

    assert.equal(result.routeDecision, 'SKILL_DOC');
    assert.equal(result.skillCardRef?.appId, 'com.google.android.youtube');
    assert.equal(result.skillCardRef?.sourceFormat, 'MARKDOWN');
    assert.match(result.replyText, /YouTube/);
    assert.match(result.replyText, /VOICE/);
    assert.match(result.replyText, /2 messages/);
    assert.match(result.replyText, /No automation action was executed in Phase 01/);
  });
});
