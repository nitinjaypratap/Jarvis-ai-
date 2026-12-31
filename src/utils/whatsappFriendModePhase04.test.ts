/**
 * JARVIS WhatsApp AI Friend Mode — Phase 04
 * Durability, 7-Level Profanity Precedence, Category Classification,
 * Owner Queue Controls & Android Native Contract Tests (100% Mocked)
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import type { FriendModeStorageAdapter } from '../types/whatsappFriendMode.ts';
import {
  classifyFriendModeCategory,
  evaluateProfanityPrecedence,
  FriendModeRateLimiter,
  NewYearGreetingScheduler,
  SelectedChatRegistry,
} from './whatsappFriendMode.ts';
import { OwnerApprovalQueue } from './whatsappFriendModeAI.ts';

function createMemoryStorage(): FriendModeStorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('FriendModeRateLimiter exportSnapshot & restoreSnapshot survive simulated process restart', () => {
  const nowMs = Date.UTC(2026, 11, 31, 10, 0, 0);
  const limiter1 = new FriendModeRateLimiter();
  limiter1.recordOutgoingReply('919876543210@s.whatsapp.net', nowMs - 10_000);
  limiter1.recordOutgoingReply('919876543210@s.whatsapp.net', nowMs - 5_000);
  limiter1.recordIncomingSeen(
    {
      chatId: '919876543210@s.whatsapp.net',
      senderName: 'Aarav',
      messageId: 'msg-dup-1',
      messageText: 'Happy NY!',
    },
    nowMs,
  );

  const snap = limiter1.exportSnapshot(nowMs);
  assert.equal(snap.rateLimitRecords.length, 2);
  assert.equal(snap.duplicateRecords.length, 1);

  const limiter2 = new FriendModeRateLimiter();
  limiter2.restoreSnapshot(snap, nowMs);

  const dupAgain = limiter2.isDuplicateIncoming(
    {
      chatId: '919876543210@s.whatsapp.net',
      senderName: 'Aarav',
      messageId: 'msg-dup-1',
      messageText: 'Happy NY!',
    },
    nowMs + 1000,
  );
  assert.equal(dupAgain, true);

  const rateCheck = limiter2.checkReplyAllowed('919876543210@s.whatsapp.net', nowMs + 1000, 2);
  assert.equal(rateCheck.allowed, false);
});

test('OwnerApprovalQueue.clearPending clears all pending items without deleting history', () => {
  const storage = createMemoryStorage();
  const registry = new SelectedChatRegistry({ storage });
  registry.enableGlobal();
  registry.addChat({
    chatId: '919876543210@s.whatsapp.net',
    kind: 'contact',
    displayName: 'Rohan',
    enabled: true,
  });
  const token = registry.issueExecutionToken('919876543210@s.whatsapp.net');
  const queue = new OwnerApprovalQueue(createMemoryStorage());

  queue.enqueue({
    chatId: '919876543210@s.whatsapp.net',
    kind: 'contact',
    senderName: 'Rohan',
    category: 'medical_emergency',
    reason: 'Health message',
    incomingSnippet: 'Doctor ne report bheji hai',
    suggestedReply: 'Main khud check karta hoon.',
    executionToken: token,
  });
  queue.enqueue({
    chatId: '919876543210@s.whatsapp.net',
    kind: 'contact',
    senderName: 'Rohan',
    category: 'financial_request',
    reason: 'Money message',
    incomingSnippet: '5000 send kar de',
    suggestedReply: 'Main khud reply karta hoon.',
    executionToken: token,
  });

  assert.equal(queue.getPendingCount(), 2);
  const cleared = queue.clearPending('Owner cleared queue');
  assert.equal(cleared, 2);
  assert.equal(queue.getPendingCount(), 0);
  assert.equal(queue.list('dismissed').length, 2);
});

test('NewYearGreetingScheduler removeEntry & cancelAllGreetings cleanly disarm schedule', () => {
  const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
  registry.enableGlobal();
  registry.addChat({
    chatId: '919876543210@s.whatsapp.net',
    kind: 'contact',
    displayName: 'Aarav',
    enabled: true,
  });
  registry.addChat({
    chatId: '120363011223344@g.us',
    kind: 'group',
    displayName: 'Friends',
    enabled: true,
  });
  const scheduler = new NewYearGreetingScheduler();
  scheduler.upsertEntry({
    chat: registry.getChat('919876543210@s.whatsapp.net')!,
    messageTemplate: 'Happy New Year 2027!',
    recipientConfirmed: true,
  });
  scheduler.upsertEntry({
    chat: registry.getChat('120363011223344@g.us')!,
    messageTemplate: 'Happy New Year Gang!',
    recipientConfirmed: true,
  });

  const rem = scheduler.removeEntry('919876543210@s.whatsapp.net');
  assert.equal(rem.ok, true);
  assert.equal(scheduler.getSchedule().entries.length, 1);

  const cancelled = scheduler.cancelAllGreetings();
  assert.equal(cancelled.armed, false);
  assert.equal(cancelled.nativeAlarmScheduled, false);
  assert.equal(cancelled.entries.every((e) => e.state === 'cancelled'), true);
});

test('evaluateProfanityPrecedence enforces exact 7-layer hierarchy', () => {
  const base = {
    emergencyStopActive: false,
    globalFriendModeEnabled: true,
    chatEnabled: true,
    privacyShieldBlocked: false,
    chatKind: 'contact' as const,
    chatOverride: 'on' as const,
    globalVulgarLanguageAllowed: false,
  };

  // 1. Emergency stop overrides everything
  const l1 = evaluateProfanityPrecedence({ ...base, emergencyStopActive: true });
  assert.equal(l1.casualProfanityAllowed, false);
  assert.equal(l1.decidedBy, 'emergency_stop');

  // 2. Global Friend Mode OFF
  const l2 = evaluateProfanityPrecedence({ ...base, globalFriendModeEnabled: false });
  assert.equal(l2.casualProfanityAllowed, false);
  assert.equal(l2.decidedBy, 'global_friend_mode_off');

  // 3. Individual chat disabled
  const l3 = evaluateProfanityPrecedence({ ...base, chatEnabled: false });
  assert.equal(l3.casualProfanityAllowed, false);
  assert.equal(l3.decidedBy, 'chat_disabled');

  // 4. Privacy Shield
  const l4 = evaluateProfanityPrecedence({ ...base, privacyShieldBlocked: true });
  assert.equal(l4.casualProfanityAllowed, false);
  assert.equal(l4.decidedBy, 'privacy_shield');

  // 5. Hard safety restrictions (always blocked even when override ON)
  const l5 = evaluateProfanityPrecedence({
    ...base,
    candidateReplyText: 'I will kill you tonight',
  });
  assert.equal(l5.casualProfanityAllowed, false);
  assert.equal(l5.hardSafetyBlocked, true);
  assert.equal(l5.decidedBy, 'safety_restriction');

  // 6a. Individual override ON beats Global OFF
  const l6a = evaluateProfanityPrecedence({ ...base, chatOverride: 'on', globalVulgarLanguageAllowed: false });
  assert.equal(l6a.casualProfanityAllowed, true);
  assert.equal(l6a.decidedBy, 'individual_override_on');

  // 6b. Group override OFF beats Global ON
  const l6b = evaluateProfanityPrecedence({
    ...base,
    chatKind: 'group',
    chatOverride: 'off',
    globalVulgarLanguageAllowed: true,
  });
  assert.equal(l6b.casualProfanityAllowed, false);
  assert.equal(l6b.decidedBy, 'group_override_off');

  // 7. Global setting applies when override is inherit
  const l7on = evaluateProfanityPrecedence({ ...base, chatOverride: 'inherit', globalVulgarLanguageAllowed: true });
  assert.equal(l7on.casualProfanityAllowed, true);
  assert.equal(l7on.decidedBy, 'global_profanity_on');

  const l7off = evaluateProfanityPrecedence({ ...base, chatOverride: 'inherit', globalVulgarLanguageAllowed: false });
  assert.equal(l7off.casualProfanityAllowed, false);
  assert.equal(l7off.decidedBy, 'global_profanity_off');
});

test('classifyFriendModeCategory distinguishes IMPORTANT, NORMAL, FUN, and UNKNOWN', () => {
  assert.equal(classifyFriendModeCategory(''), 'UNKNOWN');
  assert.equal(classifyFriendModeCategory('Bhai hospital ja raha hoon emergency hai'), 'IMPORTANT');
  assert.equal(classifyFriendModeCategory('Send 5000 rupees urgent'), 'IMPORTANT');
  assert.equal(classifyFriendModeCategory('Hahaha that joke was awesome lol 😂'), 'FUN');
  assert.equal(classifyFriendModeCategory('Kal subah milte hain station pe'), 'NORMAL');
});

test('Android manifest & Java native contracts contain Phase 04 reliability hooks', () => {
  const root = process.cwd();
  const manifest = readFileSync(join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /ACTION_FRIEND_MODE_GREETING_TRIGGER/);
  assert.match(manifest, /android\.intent\.action\.TIMEZONE_CHANGED/);
  assert.match(manifest, /android\.intent\.action\.TIME_SET/);

  const scheduler = readFileSync(
    join(root, 'android/app/src/main/java/com/jarvis/assistant/JarvisAlarmScheduler.java'),
    'utf8',
  );
  assert.match(scheduler, /computeNewYear2027MillisAsiaKolkata/);
  assert.match(scheduler, /setFriendModeEmergencyStop/);
  assert.match(scheduler, /enqueuePendingGreetingRequest/);
  assert.match(scheduler, /enqueuePendingIncomingEvent/);

  const listener = readFileSync(
    join(root, 'android/app/src/main/java/com/jarvis/assistant/JarvisNotificationListenerService.java'),
    'utf8',
  );
  assert.match(listener, /hasActiveQuickReplyTarget/);
  assert.match(listener, /enqueuePendingIncomingEvent/);

  const mainActivity = readFileSync(
    join(root, 'android/app/src/main/java/com/jarvis/assistant/MainActivity.java'),
    'utf8',
  );
  assert.match(mainActivity, /getFriendModeCapabilities/);
  assert.match(mainActivity, /hasActiveQuickReply/);
  assert.match(mainActivity, /isFriendModeEmergencyStopActive/);
});
