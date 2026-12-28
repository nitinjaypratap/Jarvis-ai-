import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ActionExecutor,
  buildAllowlistedWhatsAppDraftUri,
  buildAllowlistedYouTubeSearchUri,
  extractActionParams,
  resolveAllowlistedNativePayload,
  type NativeActionBridgeLike,
} from './actionExecutor';
import type { ScreenControlAdapter, ScreenControlStatus } from './types';
import type { SkillAction } from '../skills/skillSchema';
import { STARTER_SKILL_CARDS } from '../skills/skillStore';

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
    getActivePackageName: () => null,
    start: () => status,
    stop: () => status,
    setPrivacyPaused: () => status,
    subscribe: () => () => {},
  };
}

function createMockBridge(
  available: boolean,
  handler: (payloadJson: string) => string | null,
): { bridge: NativeActionBridgeLike; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    bridge: {
      isAvailable: () => available,
      execute: (payloadJson) => {
        calls.push(payloadJson);
        return handler(payloadJson);
      },
    },
  };
}

function findStarterAction(cardId: string, actionId: string): SkillAction {
  const card = STARTER_SKILL_CARDS.find((c) => c.id === cardId);
  const action = card?.actions.find((a) => a.id === actionId);
  assert.ok(action, `Missing starter action ${cardId}.${actionId}`);
  return action;
}

describe('Phase 03 Parameter Extraction & URI Encoding', () => {
  it('extracts YouTube search queries cleanly', () => {
    assert.deepEqual(
      extractActionParams('search video thermodynamics', 'com.google.android.youtube', 'youtube_search'),
      { query: 'thermodynamics' },
    );
    assert.deepEqual(
      extractActionParams('play lofi beats on youtube', 'com.google.android.youtube', 'youtube_search'),
      { query: 'lofi beats' },
    );
  });

  it('extracts WhatsApp recipient and message text drafts', () => {
    assert.deepEqual(
      extractActionParams('send message to Rahul saying hello', 'com.whatsapp', 'whatsapp_send_message'),
      { recipient: 'Rahul', message: 'hello' },
    );
    assert.deepEqual(
      extractActionParams('whatsapp Rahul hi there', 'com.whatsapp', 'whatsapp_send_message'),
      { recipient: 'Rahul', message: 'hi there' },
    );
    assert.deepEqual(
      extractActionParams('send good morning to Mom on whatsapp', 'com.whatsapp', 'whatsapp_send_message'),
      { recipient: 'Mom', message: 'good morning' },
    );
  });

  it('maps Settings targets accurately', () => {
    assert.deepEqual(
      extractActionParams('turn on wifi', 'com.android.settings', 'settings_wifi'),
      { settingsTarget: 'wifi' },
    );
    assert.deepEqual(
      extractActionParams('open bluetooth', 'com.android.settings', 'settings_bluetooth'),
      { settingsTarget: 'bluetooth' },
    );
    assert.deepEqual(
      extractActionParams('lower screen brightness', 'com.android.settings', 'settings_display'),
      { settingsTarget: 'brightness' },
    );
    assert.deepEqual(
      extractActionParams('battery saver', 'com.android.settings', 'settings_battery'),
      { settingsTarget: 'battery' },
    );
  });

  it('safely encodes URI query parameters and enforces allowlist', () => {
    assert.equal(
      buildAllowlistedYouTubeSearchUri('c++ & physics'),
      'https://www.youtube.com/results?search_query=c%2B%2B%20%26%20physics',
    );
    assert.equal(
      buildAllowlistedWhatsAppDraftUri('Meet at 5:30 & bring notes'),
      'https://api.whatsapp.com/send?text=Meet%20at%205%3A30%20%26%20bring%20notes',
    );

    const deleteChat = findStarterAction('starter_whatsapp', 'whatsapp_delete_chat');
    assert.equal(
      resolveAllowlistedNativePayload('com.whatsapp', deleteChat, deleteChat.steps[0], {}),
      null,
    );

    const arbitraryPkgPayload = resolveAllowlistedNativePayload(
      'com.unknown.evil',
      findStarterAction('starter_settings', 'settings_wifi'),
      findStarterAction('starter_settings', 'settings_wifi').steps[0],
      {},
    );
    assert.equal(arbitraryPkgPayload, null);
  });
});

describe('Phase 03 ActionExecutor (DRY_RUN, LIVE & Safety Gates)', () => {
  it('never calls native bridge in DRY_RUN and degrades cleanly if bridge missing in LIVE', () => {
    const wifiAction = findStarterAction('starter_settings', 'settings_wifi');
    const mock = createMockBridge(true, () =>
      JSON.stringify({ ok: true, status: 'OK', message: 'Opened Wi-Fi', fallbackNeeded: false }),
    );
    const exec = new ActionExecutor({
      nativeBridge: mock.bridge,
      screenControl: createFakeScreenControl(false),
    });

    const dryRes = exec.execute({
      appId: 'com.android.settings',
      action: wifiAction,
      inputText: 'turn on wifi',
      mode: 'DRY_RUN',
      confirmedByUser: false,
    });
    assert.equal(dryRes.ok, true);
    assert.equal(dryRes.mode, 'DRY_RUN');
    assert.equal(mock.calls.length, 0);
    assert.equal(dryRes.steps[0].status, 'SKIPPED_DRY_RUN');

    // Unavailable bridge when LIVE is requested falls back safely to DRY_RUN
    const noBridge = createMockBridge(false, () => null);
    const browserExec = new ActionExecutor({
      nativeBridge: noBridge.bridge,
      screenControl: createFakeScreenControl(false),
    });
    const fallbackRes = browserExec.execute({
      appId: 'com.android.settings',
      action: wifiAction,
      inputText: 'turn on wifi',
      mode: 'LIVE',
      confirmedByUser: false,
    });
    assert.equal(fallbackRes.mode, 'DRY_RUN');
    assert.equal(fallbackRes.usedFallbackMode, true);
    assert.equal(noBridge.calls.length, 0);
  });

  it('invokes mocked native bridge in LIVE mode and handles APP_NOT_INSTALLED gracefully', () => {
    const ytSearch = findStarterAction('starter_youtube', 'youtube_search');
    const okMock = createMockBridge(true, () =>
      JSON.stringify({
        ok: true,
        status: 'OK',
        message: 'Opened YouTube search.',
        fallbackNeeded: false,
      }),
    );
    const okExec = new ActionExecutor({
      nativeBridge: okMock.bridge,
      screenControl: createFakeScreenControl(true),
    });
    const okRes = okExec.execute({
      appId: 'com.google.android.youtube',
      action: ytSearch,
      inputText: 'search video thermodynamics',
      mode: 'LIVE',
      confirmedByUser: false,
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.mode, 'LIVE');
    assert.equal(okMock.calls.length, 1);
    const sentPayload = JSON.parse(okMock.calls[0]) as {
      appId: string;
      action: string;
      params: { query: string };
    };
    assert.equal(sentPayload.appId, 'com.google.android.youtube');
    assert.equal(sentPayload.action, 'search');
    assert.equal(sentPayload.params.query, 'thermodynamics');

    // APP_NOT_INSTALLED -> ok:false, fallbackNeeded:true
    const missingMock = createMockBridge(true, () =>
      JSON.stringify({
        ok: false,
        status: 'APP_NOT_INSTALLED',
        message: 'YouTube is not installed.',
        fallbackNeeded: true,
      }),
    );
    const missingExec = new ActionExecutor({
      nativeBridge: missingMock.bridge,
      screenControl: createFakeScreenControl(false),
    });
    const missingRes = missingExec.execute({
      appId: 'com.google.android.youtube',
      action: ytSearch,
      inputText: 'search video optics',
      mode: 'LIVE',
      confirmedByUser: false,
    });
    assert.equal(missingRes.ok, false);
    assert.equal(missingRes.fallbackNeeded, true);
    assert.equal(missingRes.steps[0].status, 'FAILED');
    assert.equal(missingRes.steps[0].nativeStatus, 'APP_NOT_INSTALLED');
  });

  it('hands off UI-only steps to Visual Fallback with fallbackNeeded=true', () => {
    const openChat = findStarterAction('starter_whatsapp', 'whatsapp_open_chat');
    const mock = createMockBridge(true, () =>
      JSON.stringify({ ok: true, status: 'OK', message: 'Opened WhatsApp.', fallbackNeeded: false }),
    );
    const exec = new ActionExecutor({
      nativeBridge: mock.bridge,
      screenControl: createFakeScreenControl(true),
    });
    const res = exec.execute({
      appId: 'com.whatsapp',
      action: openChat,
      inputText: 'open chat with Rahul',
      mode: 'LIVE',
      confirmedByUser: false,
    });
    assert.equal(res.fallbackNeeded, true);
    assert.equal(res.steps[0].status, 'OK');
    assert.equal(res.steps[1].status, 'HANDOFF_VISUAL');
    assert.match(res.summaryText, /Visual Fallback/i);
  });

  it('enforces safety gate: CONFIRM waits for approval; BLOCKED never executes', () => {
    const sendMsg = findStarterAction('starter_whatsapp', 'whatsapp_send_message');
    const deleteChat = findStarterAction('starter_whatsapp', 'whatsapp_delete_chat');
    const mock = createMockBridge(true, () =>
      JSON.stringify({
        ok: true,
        status: 'OK',
        message: 'Opened WhatsApp draft composer.',
        fallbackNeeded: false,
      }),
    );
    const exec = new ActionExecutor({
      nativeBridge: mock.bridge,
      screenControl: createFakeScreenControl(true),
    });

    // Unconfirmed CONFIRM action must NOT touch native bridge
    const blockedUntilConfirmed = exec.execute({
      appId: 'com.whatsapp',
      action: sendMsg,
      inputText: 'send message to Rahul saying hello',
      mode: 'LIVE',
      confirmedByUser: false,
    });
    assert.equal(blockedUntilConfirmed.ok, false);
    assert.equal(mock.calls.length, 0);

    // Confirmed CONFIRM action opens draft_message (never auto-send)
    const confirmedRes = exec.execute({
      appId: 'com.whatsapp',
      action: sendMsg,
      inputText: 'send message to Rahul saying hello',
      mode: 'LIVE',
      confirmedByUser: true,
    });
    assert.equal(confirmedRes.ok, true);
    assert.equal(mock.calls.length, 1);
    const payload = JSON.parse(mock.calls[0]) as {
      action: string;
      params: { recipient?: string; message?: string };
    };
    assert.equal(payload.action, 'draft_message');
    assert.equal(payload.params.recipient, 'Rahul');
    assert.equal(payload.params.message, 'hello');
    assert.equal(confirmedRes.steps[1]?.status, 'HANDOFF_VISUAL');

    // BLOCKED action NEVER executes even if confirmedByUser is true
    const blockedRes = exec.execute({
      appId: 'com.whatsapp',
      action: deleteChat,
      inputText: 'delete chat Rahul',
      mode: 'LIVE',
      confirmedByUser: true,
    });
    assert.equal(blockedRes.ok, false);
    assert.equal(mock.calls.length, 1);
    assert.match(blockedRes.summaryText, /Blocked/i);
  });
});
