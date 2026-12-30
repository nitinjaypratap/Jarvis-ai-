import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  WA_RELIABLE_SEND_STATUSES,
  evaluateDualSendToggleReadiness,
  formatReliableSendStatusMessage,
  generateWaSendIdempotencyKey,
  isValidReliableSendStatus,
  normalizeWaMessageText,
  normalizeWaRecipientText,
  parseReliableSendEventDetail,
} from './whatsappNativeActions';
import { dispatchWhatsAppDraft } from './whatsappAutomation';

const JAVA_DIR = path.resolve(
  process.cwd(),
  'android/app/src/main/java/com/jarvis/assistant',
);

function readJava(filename: string): string {
  return fs.readFileSync(path.join(JAVA_DIR, filename), 'utf8');
}

test('normalizeWaMessageText cleans NBSP and extra whitespace while preserving Hindi Devanagari', () => {
  assert.equal(normalizeWaMessageText('  Hello\u00A0\u00A0world \n  again '), 'Hello world again');
  assert.equal(
    normalizeWaMessageText('नमस्ते\u00A0\u00A0भाई,\n  कैसे   हो? '),
    'नमस्ते भाई, कैसे हो?',
  );
  assert.equal(normalizeWaMessageText(''), '');
});

test('normalizeWaRecipientText normalizes punctuation and casing while keeping Hindi and + digits', () => {
  assert.equal(normalizeWaRecipientText('  Maa (Home)!  '), 'maa home');
  assert.equal(normalizeWaRecipientText('+91-98765 43210'), '+91 98765 43210');
  assert.equal(normalizeWaRecipientText('रोहित शर्मा!'), 'रोहित शर्मा');
  assert.equal(normalizeWaRecipientText('   '), '');
});

test('generateWaSendIdempotencyKey is deterministic for identical inputs and distinct on changes', () => {
  const ts = 1767110400000;
  const k1 = generateWaSendIdempotencyKey('Rohit (Work)', '  Hello\u00A0world  ', ts);
  const k2 = generateWaSendIdempotencyKey('rohit work', 'Hello world', ts);
  assert.equal(k1, k2);
  assert.match(k1, /^wa-[a-z0-9]+-[0-9a-f]{8}$/);

  const diffRecipient = generateWaSendIdempotencyKey('Ankit', 'Hello world', ts);
  const diffMessage = generateWaSendIdempotencyKey('Rohit (Work)', 'Hello friend', ts);
  const diffTime = generateWaSendIdempotencyKey('Rohit (Work)', 'Hello world', ts + 1);

  assert.notEqual(k1, diffRecipient);
  assert.notEqual(k1, diffMessage);
  assert.notEqual(k1, diffTime);
});

test('parseReliableSendEventDetail & formatReliableSendStatusMessage cover all 10 honest statuses', () => {
  assert.equal(WA_RELIABLE_SEND_STATUSES.length, 10);

  for (const status of WA_RELIABLE_SEND_STATUSES) {
    assert.equal(isValidReliableSendStatus(status), true);
    const defaultMsg = formatReliableSendStatusMessage(status, undefined, 'Maa');
    assert.ok(defaultMsg.length > 10, `Expected readable message for ${status}`);

    const parsed = parseReliableSendEventDetail({
      ok: true, // Even if caller passes ok:true, ONLY sent_verified stays ok:true
      status,
      recipient: 'Maa',
      idempotencyKey: 'wa-abc-12345678',
      timestampMs: 1767110400000,
    });
    assert.ok(parsed, `Expected parsed object for ${status}`);
    assert.equal(parsed.status, status);
    assert.equal(parsed.recipient, 'Maa');
    assert.equal(parsed.idempotencyKey, 'wa-abc-12345678');

    if (status === 'sent_verified') {
      assert.equal(parsed.ok, true);
    } else {
      assert.equal(
        parsed.ok,
        false,
        `Status "${status}" must NEVER report ok:true`,
      );
    }
  }

  // sent_verified with ok:false must still remain ok:false
  const unconfirmedVerified = parseReliableSendEventDetail({
    ok: false,
    status: 'sent_verified',
    recipient: 'Maa',
  });
  assert.equal(unconfirmedVerified?.ok, false);

  // Unknown or malformed payloads return null safely
  assert.equal(parseReliableSendEventDetail(null), null);
  assert.equal(parseReliableSendEventDetail('sent_verified'), null);
  assert.equal(parseReliableSendEventDetail({ ok: true, status: 'fake_sent' }), null);
  assert.equal(isValidReliableSendStatus('fake_sent'), false);
});

test('evaluateDualSendToggleReadiness checks BOTH system Accessibility and in-app armed flag', () => {
  assert.deepEqual(
    evaluateDualSendToggleReadiness({
      systemAccessibilityEnabled: false,
      systemAccessibilityConnected: false,
      inAppAutoSendArmed: false,
    }).status,
    'accessibility_disabled',
  );

  const offArmed = evaluateDualSendToggleReadiness({
    systemAccessibilityEnabled: false,
    systemAccessibilityConnected: false,
    inAppAutoSendArmed: true,
  });
  assert.equal(offArmed.ready, false);
  assert.equal(offArmed.status, 'accessibility_disabled');
  assert.equal(offArmed.label, 'Draft Only (Accessibility OFF)');

  const disconnected = evaluateDualSendToggleReadiness({
    systemAccessibilityEnabled: true,
    systemAccessibilityConnected: false,
    inAppAutoSendArmed: true,
  });
  assert.equal(disconnected.ready, false);
  assert.equal(disconnected.status, 'accessibility_disconnected');

  const notArmed = evaluateDualSendToggleReadiness({
    systemAccessibilityEnabled: true,
    systemAccessibilityConnected: true,
    inAppAutoSendArmed: false,
  });
  assert.equal(notArmed.ready, false);
  assert.equal(notArmed.status, 'not_armed');

  const ready = evaluateDualSendToggleReadiness({
    systemAccessibilityEnabled: true,
    systemAccessibilityConnected: true,
    inAppAutoSendArmed: true,
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.label, 'Reliable Auto-Send Ready');
});

test('dispatchWhatsAppDraft sends idempotencyKey when armed and never fakes autoSent on accessibility_armed', () => {
  let capturedPayload = '';
  const armedResult = dispatchWhatsAppDraft(
    {
      recipientName: 'Rohit',
      recipientPhone: '+919876543210',
      text: 'Reached home safely',
      autoSend: true,
    },
    {
      isNativeAvailable: () => true,
      isAccessibilityEnabled: () => true,
      executeNative: (json) => {
        capturedPayload = json;
        return JSON.stringify({
          ok: true,
          mode: 'accessibility_armed',
          message: 'Opened WhatsApp draft — verifying recipient & text before sending.',
        });
      },
      openExternal: () => false,
    },
  );

  const parsedPayload = JSON.parse(capturedPayload) as {
    appId: string;
    action: string;
    params: Record<string, unknown>;
  };
  assert.equal(parsedPayload.appId, 'com.whatsapp');
  assert.equal(parsedPayload.action, 'draft_message');
  assert.equal(parsedPayload.params.recipient, 'Rohit');
  assert.equal(parsedPayload.params.message, 'Reached home safely');
  assert.equal(parsedPayload.params.autoSend, true);
  assert.match(String(parsedPayload.params.idempotencyKey || ''), /^wa-[a-z0-9]+-[0-9a-f]{8}$/);

  assert.equal(armedResult.ok, true);
  assert.equal(armedResult.mode, 'accessibility_armed');
  assert.equal(armedResult.autoSent, false);

  // duplicate_blocked stays failed/honest with autoSent: false
  const dupResult = dispatchWhatsAppDraft(
    {
      recipientName: 'Rohit',
      text: 'Reached home safely',
      autoSend: true,
    },
    {
      isNativeAvailable: () => true,
      isAccessibilityEnabled: () => true,
      executeNative: () =>
        JSON.stringify({
          ok: false,
          mode: 'duplicate_blocked',
          status: 'duplicate_blocked',
          message: 'Duplicate send blocked safely.',
        }),
      openExternal: () => false,
    },
  );
  assert.equal(dupResult.ok, false);
  assert.equal(dupResult.mode, 'duplicate_blocked');
  assert.equal(dupResult.autoSent, false);

  // When Accessibility is OFF, autoSend and idempotencyKey are NOT passed
  let unarmedPayload = '';
  dispatchWhatsAppDraft(
    {
      recipientName: 'Rohit',
      text: 'Hello',
      autoSend: true,
    },
    {
      isNativeAvailable: () => true,
      isAccessibilityEnabled: () => false,
      executeNative: (json) => {
        unarmedPayload = json;
        return JSON.stringify({
          ok: true,
          mode: 'native_draft',
          message: 'Opened draft.',
        });
      },
      openExternal: () => false,
    },
  );
  const parsedUnarmed = JSON.parse(unarmedPayload) as { params: Record<string, unknown> };
  assert.equal(parsedUnarmed.params.autoSend, undefined);
  assert.equal(parsedUnarmed.params.idempotencyKey, undefined);
});

test('Java Reliable Send Engine & Reusable Accessibility Core static contracts remain intact', () => {
  const adapterInterface = readJava('AppAccessibilityAdapter.java');
  assert.match(adapterInterface, /interface AppAccessibilityAdapter/);
  assert.match(adapterInterface, /findTargetActionNode/);
  assert.match(adapterInterface, /verifyPostAction/);
  for (const status of [
    'sent_verified',
    'click_attempted_unverified',
    'recipient_mismatch',
    'text_mismatch',
    'button_not_found',
    'duplicate_blocked',
    'timeout',
    'accessibility_disabled',
    'not_armed',
    'aborted',
  ]) {
    assert.ok(
      adapterInterface.includes(`"${status}"`),
      `AppAccessibilityAdapter.java missing status "${status}"`,
    );
  }

  const waAdapter = readJava('WhatsAppAccessibilityAdapter.java');
  assert.match(waAdapter, /implements AppAccessibilityAdapter/);
  assert.match(waAdapter, /com\.whatsapp/);
  assert.match(waAdapter, /com\.whatsapp\.w4b/);
  assert.match(waAdapter, /भेजें/);
  assert.match(waAdapter, /isSensitiveInputNode/);
  assert.match(waAdapter, /verifyPostAction/);
  assert.doesNotMatch(waAdapter, /dispatchGesture|GestureDescription/); // No blind coordinate taps

  const serviceJava = readJava('JarvisAccessibilityService.java');
  assert.match(serviceJava, /WHATSAPP_ADAPTER/);
  assert.match(serviceJava, /5_000L/);
  assert.match(serviceJava, /isSensitiveInputNode/);
  assert.match(serviceJava, /armWhatsAppAutoSend\(\s*String\s+expectedRecipient/);
  assert.match(serviceJava, /abortActiveGestures/);

  const executorJava = readJava('AppActionExecutor.java');
  assert.match(executorJava, /idempotencyKey/);
  assert.match(executorJava, /accessibility_armed/);
  assert.match(executorJava, /duplicate_blocked/);
  assert.match(executorJava, /STATUS_ACCESSIBILITY_DISABLED/);
  assert.match(executorJava, /STATUS_NOT_ARMED/);

  const mainActivityJava = readJava('MainActivity.java');
  assert.match(mainActivityJava, /jarvis-whatsapp-send-result/);
  assert.match(mainActivityJava, /getAccessibilityServiceStatus/);

  // Path A (Notification RemoteInput) must remain separate and untouched
  const notifListener = readJava('JarvisNotificationListenerService.java');
  assert.match(notifListener, /RemoteInput/);
  assert.doesNotMatch(notifListener, /WhatsAppAccessibilityAdapter/);
});
