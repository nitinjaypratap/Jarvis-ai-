import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type {
  AndroidAlarmSchedulerAdapter,
  EmergencyStopBridgeAdapter,
  FriendModeStorageAdapter,
  GreetingStorageAdapter,
  NewYearGreetingSchedule,
} from '../types/whatsappFriendMode';
import type { ExcludedChatsConfig } from './jarvisV2Engine';
import {
  ConversationContextManager,
  FRIEND_MODE_SCHEMA_VERSION,
  FRIEND_MODE_STORAGE_KEY,
  FriendModeRateLimiter,
  NEW_YEAR_2027_ISO,
  NEW_YEAR_2027_TIMESTAMP_MS,
  NEW_YEAR_2027_TIMEZONE,
  NewYearGreetingScheduler,
  SelectedChatRegistry,
  STALE_DELIVERING_TIMEOUT_MS,
  detectImportantMessage,
  evaluateIncomingForFriendMode,
  evaluateProfanityPolicy,
  getNewYear2027TargetTimestampMs,
  loadFriendModeState,
  shouldSampleGroupFunReply,
  validateStableChatId,
} from './whatsappFriendMode';

function createMemoryStorage(initial?: Record<string, string>): FriendModeStorageAdapter {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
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

function createMemoryGreetingStorage(): GreetingStorageAdapter {
  let saved: NewYearGreetingSchedule | null = null;
  return {
    loadSchedule: () => saved,
    saveSchedule: (schedule) => {
      saved = schedule;
    },
    clearSchedule: () => {
      saved = null;
    },
  };
}

const EMPTY_EXCLUDED: ExcludedChatsConfig = {
  excludedChatSenders: [],
  excludedChatIds: [],
};

describe('Phase 02 — WhatsApp AI Friend Mode Core Engine', () => {
  // 1. Global OFF blocks all chats
  it('1. Global OFF blocks all chats including enabled whitelisted contacts', () => {
    const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
    registry.addChat({
      chatId: '919876543210@s.whatsapp.net',
      kind: 'contact',
      displayName: 'Rohit Verma',
      enabled: true,
    });
    const limiter = new FriendModeRateLimiter();
    const res = evaluateIncomingForFriendMode(
      {
        chatId: '919876543210@s.whatsapp.net',
        kind: 'contact',
        senderName: 'Rohit Verma',
        messageText: 'Hey bro chai pe chale?',
      },
      { registry, excludedChats: EMPTY_EXCLUDED, rateLimiter: limiter, nowMs: 100_000 },
    );
    assert.equal(res.outcome, 'blocked_global_off');
    assert.equal(res.eligible, false);
    assert.equal(res.dispatchStatus, 'not_dispatched');
  });

  // 2. Unselected contact is blocked
  it('2. Unselected contact is blocked even when global mode is ON', () => {
    const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
    registry.enableGlobal();
    const limiter = new FriendModeRateLimiter();
    const res = evaluateIncomingForFriendMode(
      {
        chatId: '919999888877@s.whatsapp.net',
        kind: 'contact',
        senderName: 'Stranger',
        messageText: 'Hi!',
      },
      { registry, excludedChats: EMPTY_EXCLUDED, rateLimiter: limiter, nowMs: 100_000 },
    );
    assert.equal(res.outcome, 'blocked_unselected_chat');
    assert.equal(res.eligible, false);
    assert.equal(res.dispatchStatus, 'not_dispatched');
  });

  // 3. Unselected group is blocked
  it('3. Unselected group is blocked even when global mode is ON', () => {
    const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
    registry.enableGlobal();
    const limiter = new FriendModeRateLimiter();
    const res = evaluateIncomingForFriendMode(
      {
        chatId: '120363042345678901@g.us',
        kind: 'group',
        senderName: 'Office Group',
        messageText: 'Good morning everyone',
      },
      { registry, excludedChats: EMPTY_EXCLUDED, rateLimiter: limiter, nowMs: 100_000 },
    );
    assert.equal(res.outcome, 'blocked_unselected_chat');
    assert.equal(res.eligible, false);
  });

  // 4. Selected enabled contact is eligible
  it('4. Selected enabled contact is eligible when all checks pass (and never dispatches)', () => {
    const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
    registry.enableGlobal();
    registry.addChat({
      chatId: '919876543210@s.whatsapp.net',
      kind: 'contact',
      displayName: 'Rohit Verma',
      enabled: true,
    });
    const limiter = new FriendModeRateLimiter();
    const ctx = new ConversationContextManager();
    const res = evaluateIncomingForFriendMode(
      {
        chatId: '919876543210@s.whatsapp.net',
        kind: 'contact',
        senderName: 'Rohit Verma',
        messageText: 'Aaj movie chalega kya?',
      },
      {
        registry,
        excludedChats: EMPTY_EXCLUDED,
        rateLimiter: limiter,
        contextManager: ctx,
        nowMs: 200_000,
      },
    );
    assert.equal(res.outcome, 'eligible_for_ai_response');
    assert.equal(res.eligible, true);
    assert.equal(res.dispatchStatus, 'not_dispatched');
    assert.ok(res.executionToken);
    assert.equal(registry.isTokenValid(res.executionToken), true);
  });

  // 5. Selected disabled contact is blocked
  it('5. Selected contact with individual toggle OFF is blocked', () => {
    const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
    registry.enableGlobal();
    registry.addChat({
      chatId: '919876543210@s.whatsapp.net',
      kind: 'contact',
      displayName: 'Rohit Verma',
      // Default must be OFF
    });
    assert.equal(registry.getChat('919876543210@s.whatsapp.net')?.enabled, false);
    const limiter = new FriendModeRateLimiter();
    const res = evaluateIncomingForFriendMode(
      {
        chatId: '919876543210@s.whatsapp.net',
        kind: 'contact',
        senderName: 'Rohit Verma',
        messageText: 'Yo bro',
      },
      { registry, excludedChats: EMPTY_EXCLUDED, rateLimiter: limiter, nowMs: 200_000 },
    );
    assert.equal(res.outcome, 'blocked_chat_disabled');
    assert.equal(res.eligible, false);
  });

  // 6. Emergency Stop blocks pending work
  it('6. Emergency Stop blocks incoming evaluations and cancels pending queue entries', () => {
    const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
    registry.enableGlobal();
    registry.addChat({
      chatId: '919876543210@s.whatsapp.net',
      kind: 'contact',
      displayName: 'Rohit Verma',
      enabled: true,
    });
    const tok = registry.issueExecutionToken('919876543210@s.whatsapp.net', 1000);
    assert.equal(registry.trackPendingOperation('op-1', tok), true);
    assert.equal(registry.getPendingOperationCount(), 1);

    let notified = false;
    registry.onCancellation(() => {
      notified = true;
    });

    const stopRes = registry.triggerEmergencyStop('User pressed Emergency Stop');
    assert.equal(stopRes.cancelledCount, 1);
    assert.equal(stopRes.dispatchStatus, 'dispatch_cancelled');
    assert.equal(registry.getPendingOperationCount(), 0);
    assert.equal(notified, true);

    const limiter = new FriendModeRateLimiter();
    const evalRes = evaluateIncomingForFriendMode(
      {
        chatId: '919876543210@s.whatsapp.net',
        kind: 'contact',
        senderName: 'Rohit Verma',
        messageText: 'Hi',
      },
      { registry, excludedChats: EMPTY_EXCLUDED, rateLimiter: limiter, nowMs: 2000 },
    );
    assert.equal(evalRes.outcome, 'blocked_emergency_stop');
    assert.equal(evalRes.eligible, false);

    // Must not allow enabling while Emergency Stop lock is active
    assert.equal(registry.enableGlobal().ok, false);

    // Resuming clears lock but keeps masterEnabled OFF
    registry.resumeFromEmergencyStop();
    assert.equal(registry.getSettings().emergencyStopActive, false);
    assert.equal(registry.getSettings().masterEnabled, false);
  });

  // 7. Stale AI response is invalidated after Stop
  it('7. Stale AI execution token is invalidated after Emergency Stop or Disable', () => {
    const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
    registry.enableGlobal();
    const staleToken = registry.issueExecutionToken('919876543210@s.whatsapp.net', 1000);
    assert.equal(registry.isTokenValid(staleToken), true);

    registry.triggerEmergencyStop('Hardware Volume stop');
    assert.equal(registry.isTokenValid(staleToken), false);
    assert.equal(
      registry.evaluateDispatchStatusForToken({ token: staleToken, alreadyDispatched: false }),
      'dispatch_cancelled',
    );
    assert.equal(
      registry.evaluateDispatchStatusForToken({
        token: staleToken,
        alreadyDispatched: true,
        deliveryVerified: false,
      }),
      'delivery_unverified',
    );
    assert.equal(
      registry.evaluateDispatchStatusForToken({
        token: staleToken,
        alreadyDispatched: true,
        deliveryVerified: true,
      }),
      'already_dispatched',
    );

    // Even after resuming & re-enabling, the old token stays invalid because generation bumped
    registry.resumeFromEmergencyStop();
    registry.enableGlobal();
    assert.equal(registry.isTokenValid(staleToken), false);
    const freshToken = registry.issueExecutionToken('919876543210@s.whatsapp.net', 5000);
    assert.equal(registry.isTokenValid(freshToken), true);
    assert.ok(freshToken.generation > staleToken.generation);
  });

  // 8. Existing Privacy Shield is respected
  it('8. Existing Privacy Shield unconditionally blocks excluded chats without leaking text', () => {
    const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
    registry.enableGlobal();
    registry.addChat({
      chatId: 'bank_hdfc_alerts',
      kind: 'contact',
      displayName: 'HDFC Bank',
      enabled: true,
    });
    const excluded: ExcludedChatsConfig = {
      excludedChatSenders: ['HDFC Bank'],
      excludedChatIds: [],
    };
    const res = evaluateIncomingForFriendMode(
      {
        chatId: 'bank_hdfc_alerts',
        kind: 'contact',
        senderName: 'HDFC Bank',
        messageText: 'Your secret OTP is 987654',
      },
      { registry, excludedChats: excluded, rateLimiter: new FriendModeRateLimiter(), nowMs: 1000 },
    );
    assert.equal(res.outcome, 'blocked_privacy_shield');
    assert.equal(res.eligible, false);
    assert.equal(res.logEntry?.detail.includes('987654'), false);
  });

  // 9. Medical emergency suppresses jokes
  it('9. Medical emergency suppresses jokes and requires owner approval', () => {
    const evalRes = detectImportantMessage('Bhai hospital mein hoon accident ho gaya');
    assert.equal(evalRes.category, 'medical_emergency');
    assert.equal(evalRes.suppressHumor, true);
    assert.equal(evalRes.requiresOwnerApproval, true);
    assert.ok(evalRes.matchedSignals.length > 0);

    const eng = detectImportantMessage('Ambulance bulao, I am injured');
    assert.equal(eng.category, 'medical_emergency');
    assert.equal(eng.suppressHumor, true);
    assert.equal(eng.requiresOwnerApproval, true);
  });

  // 10. Bereavement suppresses jokes
  it('10. Bereavement suppresses jokes and selects serious_supportive mode', () => {
    const dadi = detectImportantMessage('Dadi ji passed away');
    assert.equal(dadi.category, 'bereavement');
    assert.equal(dadi.suppressHumor, true);
    assert.equal(dadi.requiresOwnerApproval, true);
    assert.equal(dadi.recommendedResponseMode, 'serious_supportive');

    const papa = detectImportantMessage('Papa nahi rahe');
    assert.equal(papa.category, 'bereavement');
    assert.equal(papa.suppressHumor, true);
  });

  // 11. Financial request requires owner approval
  it('11. Financial request requires owner approval and suppresses casual humor', () => {
    const r1 = detectImportantMessage('Urgent 5000 GPay kar de');
    assert.equal(r1.category, 'financial_request');
    assert.equal(r1.requiresOwnerApproval, true);
    assert.equal(r1.suppressHumor, true);

    const r2 = detectImportantMessage('Bank transfer karna hai, send me money');
    assert.equal(r2.category, 'financial_request');
    assert.equal(r2.requiresOwnerApproval, true);
    assert.equal(r2.suppressHumor, true);
  });

  // 12. Legal message enters serious mode
  it('12. Legal or police message suppresses humor and requires owner approval', () => {
    const r1 = detectImportantMessage('Police station aao FIR ho gaya');
    assert.equal(r1.category, 'legal_or_police');
    assert.equal(r1.suppressHumor, true);
    assert.equal(r1.requiresOwnerApproval, true);

    const r2 = detectImportantMessage('Lawyer se baat karni hai');
    assert.equal(r2.category, 'legal_or_police');
    assert.equal(r2.requiresOwnerApproval, true);
  });

  // 13. Ambiguous personal commitment requires approval
  it('13. Personal commitments and ambiguous messages defer to owner approval', () => {
    const keys = detectImportantMessage('Where are the keys?');
    assert.equal(keys.category, 'personal_commitment');
    assert.equal(keys.requiresOwnerApproval, true);
    assert.equal(keys.suppressHumor, true);

    const home = detectImportantMessage('Are you home?');
    assert.equal(home.category, 'personal_commitment');
    assert.equal(home.requiresOwnerApproval, true);

    const sign = detectImportantMessage('Will you sign this?');
    assert.equal(sign.category, 'personal_commitment');
    assert.equal(sign.requiresOwnerApproval, true);

    const vague = detectImportantMessage('???');
    assert.equal(vague.category, 'ambiguous');
    assert.equal(vague.requiresOwnerApproval, true);

    const distress = detectImportantMessage('Please call me urgently, bahut serious baat hai');
    assert.equal(distress.category, 'emotional_distress');
    assert.equal(distress.requiresOwnerApproval, true);
    assert.equal(distress.suppressHumor, true);
  });

  // 14. Global profanity OFF blocks casual profanity
  it('14. Global profanity OFF blocks casual profanity when chat inherits', () => {
    const res = evaluateProfanityPolicy({
      globalVulgarLanguageAllowed: false,
      chatOverride: 'inherit',
      candidateReplyText: 'Damn bro, what the hell happened?',
    });
    assert.equal(res.casualProfanityAllowed, false);
    assert.equal(res.resolvedFrom, 'global_setting_off');
    assert.equal(res.candidateRejected, true);
    assert.equal(res.hardSafetyBlocked, false);
    assert.equal(res.mirroredSenderVulgarity, false);
  });

  // 15. Per-contact ON overrides global OFF
  it('15. Per-contact ON overrides global OFF for casual friendly slang', () => {
    const res = evaluateProfanityPolicy({
      globalVulgarLanguageAllowed: false,
      chatOverride: 'on',
      candidateReplyText: 'Damn bro, kya bakchodi chal rahi hai haha',
    });
    assert.equal(res.casualProfanityAllowed, true);
    assert.equal(res.resolvedFrom, 'chat_override_on');
    assert.equal(res.candidateRejected, false);
    assert.equal(res.hardSafetyBlocked, false);
  });

  // 16. Per-group OFF overrides global ON
  it('16. Per-group OFF overrides global ON', () => {
    const res = evaluateProfanityPolicy({
      globalVulgarLanguageAllowed: true,
      chatOverride: 'off',
      candidateReplyText: 'Oh shit, I missed that meeting',
    });
    assert.equal(res.casualProfanityAllowed, false);
    assert.equal(res.resolvedFrom, 'chat_override_off');
    assert.equal(res.candidateRejected, true);
    assert.equal(res.cleanLanguageRequired, true);
  });

  // 17. INHERIT uses global setting
  it('17. INHERIT follows the global vulgarLanguageAllowed setting', () => {
    const on = evaluateProfanityPolicy({
      globalVulgarLanguageAllowed: true,
      chatOverride: 'inherit',
    });
    assert.equal(on.casualProfanityAllowed, true);
    assert.equal(on.resolvedFrom, 'global_setting_on');

    const off = evaluateProfanityPolicy({
      globalVulgarLanguageAllowed: false,
      chatOverride: 'inherit',
    });
    assert.equal(off.casualProfanityAllowed, false);
    assert.equal(off.resolvedFrom, 'global_setting_off');

    const fallback = evaluateProfanityPolicy({
      globalVulgarLanguageAllowed: true,
      chatOverride: undefined,
    });
    assert.equal(fallback.casualProfanityAllowed, false);
    assert.equal(fallback.resolvedFrom, 'safe_default_off');
  });

  // 18. Hate speech/slurs are always blocked
  it('18. Hate speech, discriminatory slurs, threats, and harassment are ALWAYS blocked', () => {
    const cases = [
      'I will kill you tomorrow',
      'you faggot piece of garbage',
      'all muslims should die',
      'send nudes right now',
      'I will leak your photos and blackmail you',
      'tujhe mar jana chahiye',
    ];
    for (const sample of cases) {
      const res = evaluateProfanityPolicy({
        globalVulgarLanguageAllowed: true,
        chatOverride: 'on',
        candidateReplyText: sample,
      });
      assert.equal(res.hardSafetyBlocked, true, `Expected hard safety block for: ${sample}`);
      assert.equal(res.candidateRejected, true);
      assert.ok(res.violations.length > 0);
    }
  });

  // 19. Context isolation between two contacts
  it('19. Context isolation holds strictly between two contacts', () => {
    const ctx = new ConversationContextManager({ maxTurnsPerChat: 6 });
    ctx.addTurn({
      chatId: 'contact_rohit_1',
      kind: 'contact',
      role: 'incoming',
      senderName: 'Rohit',
      text: 'Rohit secret concert ticket code ABC',
      timestampMs: 1000,
    });
    ctx.addTurn({
      chatId: 'contact_priya_2',
      kind: 'contact',
      role: 'incoming',
      senderName: 'Priya',
      text: 'Priya dinner plan at 8pm',
      timestampMs: 2000,
    });

    const rohitHistory = JSON.stringify(ctx.buildIsolatedPromptHistory('contact_rohit_1'));
    const priyaHistory = JSON.stringify(ctx.buildIsolatedPromptHistory('contact_priya_2'));
    assert.equal(rohitHistory.includes('Priya'), false);
    assert.equal(priyaHistory.includes('ABC'), false);

    ctx.clearChat('contact_rohit_1');
    assert.equal(ctx.getTurns('contact_rohit_1').length, 0);
    assert.equal(ctx.getTurns('contact_priya_2').length, 1);
  });

  // 20. Context isolation between two groups
  it('20. Context isolation holds strictly between two groups', () => {
    const ctx = new ConversationContextManager({ maxTurnsPerChat: 6 });
    ctx.addTurn({
      chatId: '120363000000000001@g.us',
      kind: 'group',
      role: 'incoming',
      senderName: 'Aarav',
      text: 'College fest budget is 10000',
      timestampMs: 1000,
    });
    ctx.addTurn({
      chatId: '120363000000000002@g.us',
      kind: 'group',
      role: 'incoming',
      senderName: 'Mom',
      text: 'Family Sunday lunch at 1pm',
      timestampMs: 2000,
    });

    const groupA = JSON.stringify(ctx.buildIsolatedPromptHistory('120363000000000001@g.us'));
    const groupB = JSON.stringify(ctx.buildIsolatedPromptHistory('120363000000000002@g.us'));
    assert.equal(groupA.includes('Sunday lunch'), false);
    assert.equal(groupB.includes('College fest'), false);

    ctx.clearAll();
    assert.equal(ctx.getTrackedChatIds().length, 0);
  });

  // 21. Conversation memory stays within configured limit (+ sensitive redaction)
  it('21. Conversation memory stays bounded to max 6 turns and redacts OTP/PIN secrets', () => {
    const ctx = new ConversationContextManager({ maxTurnsPerChat: 6 });
    for (let i = 1; i <= 10; i++) {
      ctx.addTurn({
        chatId: 'contact_limit_1',
        kind: 'contact',
        role: 'incoming',
        senderName: 'Friend',
        text: `Turn message #${i}`,
        timestampMs: i * 1000,
      });
    }
    const turns = ctx.getTurns('contact_limit_1');
    assert.equal(turns.length, 6);
    assert.equal(turns[0].text, 'Turn message #5');
    assert.equal(turns[5].text, 'Turn message #10');

    ctx.addTurn({
      chatId: 'contact_limit_1',
      kind: 'contact',
      role: 'incoming',
      senderName: 'Friend',
      text: 'My OTP is 482910',
      timestampMs: 11_000,
    });
    const lastTurn = ctx.getTurns('contact_limit_1').at(-1);
    assert.equal(lastTurn?.redacted, true);
    assert.equal(lastTurn?.text, '[REDACTED_SENSITIVE_CONTENT]');
  });

  // 22. Duplicate incoming notification is blocked
  it('22. Duplicate incoming notification and fromMe echoes are blocked', () => {
    const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
    registry.enableGlobal();
    registry.addChat({
      chatId: '919876543210@s.whatsapp.net',
      kind: 'contact',
      displayName: 'Rohit',
      enabled: true,
    });
    const limiter = new FriendModeRateLimiter();
    const first = evaluateIncomingForFriendMode(
      {
        chatId: '919876543210@s.whatsapp.net',
        kind: 'contact',
        senderName: 'Rohit',
        messageText: 'Kal milte hain',
        messageId: 'wamid-101',
      },
      { registry, excludedChats: EMPTY_EXCLUDED, rateLimiter: limiter, nowMs: 50_000 },
    );
    assert.equal(first.outcome, 'eligible_for_ai_response');

    const dup = evaluateIncomingForFriendMode(
      {
        chatId: '919876543210@s.whatsapp.net',
        kind: 'contact',
        senderName: 'Rohit',
        messageText: 'Kal milte hain',
        messageId: 'wamid-101',
      },
      { registry, excludedChats: EMPTY_EXCLUDED, rateLimiter: limiter, nowMs: 60_000 },
    );
    assert.equal(dup.outcome, 'blocked_duplicate');
    assert.equal(dup.duplicateDetected, true);

    const selfMsg = evaluateIncomingForFriendMode(
      {
        chatId: '919876543210@s.whatsapp.net',
        kind: 'contact',
        senderName: 'Me',
        messageText: 'Echo',
        fromMe: true,
      },
      { registry, excludedChats: EMPTY_EXCLUDED, rateLimiter: limiter, nowMs: 70_000 },
    );
    assert.equal(selfMsg.outcome, 'blocked_duplicate');
  });

  // 23. Rate limiter blocks excess replies & enforces 15s cooldown
  it('23. Rate limiter enforces 15s minimum cooldown and 5 replies/hour cap', () => {
    const limiter = new FriendModeRateLimiter();
    const chatId = '919876543210@s.whatsapp.net';

    limiter.recordOutgoingReply(chatId, 100_000);
    // Immediate follow-up blocked by 15s cooldown
    const cooldown = limiter.checkReplyAllowed(chatId, 105_000);
    assert.equal(cooldown.allowed, false);

    // Space out replies > 65s apart to test hourly cap (5/hour) independently of rapid loop guard
    limiter.recordOutgoingReply(chatId, 200_000);
    limiter.recordOutgoingReply(chatId, 300_000);
    limiter.recordOutgoingReply(chatId, 400_000);
    limiter.recordOutgoingReply(chatId, 500_000);
    const capped = limiter.checkReplyAllowed(chatId, 600_000);
    assert.equal(capped.allowed, false);
    assert.equal(capped.countInWindow, 5);

    // Test AI-to-AI rapid loop guard (4 turns within 60s)
    const loopLimiter = new FriendModeRateLimiter({ loopGuardMaxRapidTurns: 4, minIntervalMs: 1_000 });
    const loopChat = '911112223334@s.whatsapp.net';
    loopLimiter.recordOutgoingReply(loopChat, 1_000);
    loopLimiter.recordOutgoingReply(loopChat, 5_000);
    loopLimiter.recordOutgoingReply(loopChat, 10_000);
    loopLimiter.recordOutgoingReply(loopChat, 15_000);
    const loopBlocked = loopLimiter.checkReplyAllowed(loopChat, 20_000);
    assert.equal(loopBlocked.allowed, false);
    assert.equal(loopBlocked.loopGuardTriggered, true);
  });

  // 24. New Year timestamp is correct
  it('24. New Year 2027 Asia/Kolkata target timestamp equals exactly 1798741800000', () => {
    assert.equal(NEW_YEAR_2027_ISO, '2027-01-01T00:00:00+05:30');
    assert.equal(NEW_YEAR_2027_TIMEZONE, 'Asia/Kolkata');
    assert.equal(NEW_YEAR_2027_TIMESTAMP_MS, 1798741800000);
    assert.equal(getNewYear2027TargetTimestampMs(), 1798741800000);
  });

  // 25. Greeting state transitions are valid
  it('25. New Year greeting state transitions and explicit confirmation rules hold', () => {
    const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
    registry.enableGlobal();
    const added = registry.addChat({
      chatId: '919876543210@s.whatsapp.net',
      kind: 'contact',
      displayName: 'Rohit Verma',
      enabled: true,
    });
    assert.ok(added.data);

    const alarmAdapter: AndroidAlarmSchedulerAdapter = {
      isExactAlarmPermitted: () => false,
      scheduleExactAlarm: () => ({ ok: false, scheduled: false, reason: 'Phase 02 stub' }),
      cancelAlarm: () => ({ ok: true, reason: 'ok' }),
    };
    const scheduler = new NewYearGreetingScheduler({
      storageAdapter: createMemoryGreetingStorage(),
      alarmAdapter,
      now: () => NEW_YEAR_2027_TIMESTAMP_MS - 60_000,
    });

    // Unconfirmed recipient cannot be scheduled
    scheduler.upsertEntry({
      chat: added.data,
      messageTemplate: 'Happy New Year 2027 bhai!',
      recipientConfirmed: false,
    });
    assert.equal(
      scheduler.confirmPreviewAndSchedule({ registry, excludedChats: EMPTY_EXCLUDED }).ok,
      false,
    );

    // Confirmed recipient schedules cleanly (without claiming native alarm scheduled)
    scheduler.upsertEntry({
      chat: added.data,
      messageTemplate: 'Happy New Year 2027 bhai!',
      recipientConfirmed: true,
    });
    const armed = scheduler.confirmPreviewAndSchedule({ registry, excludedChats: EMPTY_EXCLUDED });
    assert.equal(armed.ok, true);
    assert.equal(armed.data?.nativeAlarmScheduled, false);
    assert.equal(scheduler.getAlarmAdapterReadiness().adapterWired, true);
    assert.equal(scheduler.getAlarmAdapterReadiness().nativeAlarmScheduled, false);

    // Cannot dispatch before midnight IST
    const early = scheduler.canDispatchNow({
      chatId: added.data.chatId,
      registry,
      excludedChats: EMPTY_EXCLUDED,
      nowMs: NEW_YEAR_2027_TIMESTAMP_MS - 1_000,
    });
    assert.equal(early.allowed, false);

    // Invalid jump scheduled -> delivered is rejected
    assert.equal(
      scheduler.transitionState({ chatId: added.data.chatId, nextState: 'delivered' }).allowed,
      false,
    );

    // Valid: scheduled -> delivering -> failed -> scheduled -> delivering -> delivered
    assert.equal(
      scheduler.transitionState({ chatId: added.data.chatId, nextState: 'delivering' }).allowed,
      true,
    );
    assert.equal(
      scheduler.transitionState({ chatId: added.data.chatId, nextState: 'failed', errorMessage: 'timeout' }).allowed,
      true,
    );
    assert.equal(
      scheduler.transitionState({ chatId: added.data.chatId, nextState: 'scheduled' }).allowed,
      true,
    );
    assert.equal(
      scheduler.transitionState({ chatId: added.data.chatId, nextState: 'delivering' }).allowed,
      true,
    );
    assert.equal(
      scheduler.transitionState({ chatId: added.data.chatId, nextState: 'delivered' }).allowed,
      true,
    );
  });

  // 26. Delivered greeting cannot be dispatched twice
  it('26. Delivered greeting is terminal and blocks duplicate dispatch forever', () => {
    const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
    registry.enableGlobal();
    const added = registry.addChat({
      chatId: '919876543210@s.whatsapp.net',
      kind: 'contact',
      displayName: 'Rohit Verma',
      enabled: true,
    });
    assert.ok(added.data);
    const scheduler = new NewYearGreetingScheduler({
      storageAdapter: createMemoryGreetingStorage(),
      now: () => NEW_YEAR_2027_TIMESTAMP_MS + 1000,
    });
    scheduler.upsertEntry({ chat: added.data, messageTemplate: 'HNY 2027!', recipientConfirmed: true });
    scheduler.confirmPreviewAndSchedule({ registry, excludedChats: EMPTY_EXCLUDED });
    scheduler.transitionState({ chatId: added.data.chatId, nextState: 'delivering' });
    scheduler.transitionState({ chatId: added.data.chatId, nextState: 'delivered' });

    const second = scheduler.canDispatchNow({
      chatId: added.data.chatId,
      registry,
      excludedChats: EMPTY_EXCLUDED,
    });
    assert.equal(second.allowed, false);
    assert.equal(second.dispatchStatus, 'already_dispatched');

    // Cannot overwrite or transition out of delivered
    assert.equal(
      scheduler.upsertEntry({ chat: added.data, messageTemplate: 'Again!', recipientConfirmed: true }).ok,
      false,
    );
    assert.equal(
      scheduler.transitionState({ chatId: added.data.chatId, nextState: 'scheduled' }).allowed,
      false,
    );
  });

  // 27. Cancelled greeting cannot be dispatched (+ stale delivering restart recovery)
  it('27. Cancelled greeting cannot be dispatched and stale delivering recovers safely', () => {
    const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
    registry.enableGlobal();
    const c1 = registry.addChat({ chatId: 'contact_a_1', kind: 'contact', displayName: 'A', enabled: true }).data!;
    const c2 = registry.addChat({ chatId: 'contact_b_2', kind: 'contact', displayName: 'B', enabled: true }).data!;

    let currentMs = NEW_YEAR_2027_TIMESTAMP_MS;
    const scheduler = new NewYearGreetingScheduler({
      storageAdapter: createMemoryGreetingStorage(),
      now: () => currentMs,
    });
    scheduler.upsertEntry({ chat: c1, messageTemplate: 'HNY A', recipientConfirmed: true });
    scheduler.upsertEntry({ chat: c2, messageTemplate: 'HNY B', recipientConfirmed: true });
    scheduler.confirmPreviewAndSchedule({ registry, excludedChats: EMPTY_EXCLUDED });

    // Cancel c1
    const cancelRes = scheduler.cancelGreeting(c1.chatId);
    assert.equal(cancelRes.allowed, true);
    assert.equal(
      scheduler.canDispatchNow({ chatId: c1.chatId, registry, excludedChats: EMPTY_EXCLUDED }).allowed,
      false,
    );
    assert.equal(
      scheduler.transitionState({ chatId: c1.chatId, nextState: 'delivering' }).allowed,
      false,
    );

    // Simulate crash during delivering for c2
    scheduler.transitionState({ chatId: c2.chatId, nextState: 'delivering' });
    currentMs += STALE_DELIVERING_TIMEOUT_MS + 1000;
    const recovered = scheduler.recoverStaleDeliveringStates(currentMs);
    assert.equal(recovered, 1);
    const c2Entry = scheduler.getSchedule().entries.find((e) => e.chatId === c2.chatId);
    assert.equal(c2Entry?.state, 'failed');
    assert.equal(c2Entry?.dispatchStatus, 'delivery_unverified');
  });

  // 28. Invalid chat IDs are rejected
  it('28. Invalid and display-name-only chat IDs are rejected', () => {
    const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
    const badIds = ['', '   ', 'ab', 'Rohit Verma', 'null', 'undefined', 'unknown', 'bad\nchat', 'chat<1>'];
    for (const bad of badIds) {
      assert.equal(validateStableChatId(bad).valid, false, `Should reject: ${JSON.stringify(bad)}`);
      const res = registry.addChat({ chatId: bad, kind: 'contact', displayName: 'Test' });
      assert.equal(res.ok, false);
    }

    // Duplicate registration prevented
    assert.equal(
      registry.addChat({ chatId: 'wa_valid_01', kind: 'contact', displayName: 'Valid' }).ok,
      true,
    );
    assert.equal(
      registry.addChat({ chatId: 'WA_VALID_01', kind: 'contact', displayName: 'Valid Dup' }).ok,
      false,
    );
  });

  // 29. Corrupted settings storage is handled safely
  it('29. Corrupted or outdated storage safely resets/migrates to OFF defaults', () => {
    const corruptStore = createMemoryStorage({
      [FRIEND_MODE_STORAGE_KEY]: '{not valid json!!!',
    });
    const loaded = loadFriendModeState(corruptStore, 123_456);
    assert.equal(loaded.corrupted, true);
    assert.equal(loaded.state.schemaVersion, FRIEND_MODE_SCHEMA_VERSION);
    assert.equal(loaded.state.settings.masterEnabled, false);
    assert.equal(loaded.state.settings.vulgarLanguageAllowed, false);

    // Partial legacy schema without schemaVersion
    const legacyStore = createMemoryStorage({
      [FRIEND_MODE_STORAGE_KEY]: JSON.stringify({
        settings: { masterEnabled: 'yes' },
        selectedChats: [
          { chatId: 'valid_legacy_1', kind: 'contact', displayName: 'Legacy', enabled: true },
          { chatId: 'Bad Name With Spaces', kind: 'contact', displayName: 'Bad' },
        ],
      }),
    });
    const migrated = loadFriendModeState(legacyStore, 123_456);
    assert.equal(migrated.recovered, true);
    assert.equal(migrated.state.settings.masterEnabled, false);
    assert.equal(migrated.state.selectedChats.length, 1);
    assert.equal(migrated.state.selectedChats[0].profanityOverride, 'inherit');
  });

  // 30. Financial and emergency messages never enter casual humor mode
  it('30. Financial and emergency messages never reach eligible_for_ai_response with humor enabled', () => {
    const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
    registry.enableGlobal();
    registry.setGlobalProfanityAllowed(true);
    registry.addChat({
      chatId: '919876543210@s.whatsapp.net',
      kind: 'contact',
      displayName: 'Best Friend',
      enabled: true,
      profanityOverride: 'on',
    });
    const limiter = new FriendModeRateLimiter();
    const samples = [
      'Bhai urgent 2000 GPay kar de abhi',
      'Accident ho gaya hospital ja raha hoon',
      'Nana ji nahi rahe aaj subah',
      'Police station mein hoon FIR ho gaya',
    ];
    samples.forEach((text, i) => {
      const res = evaluateIncomingForFriendMode(
        {
          chatId: '919876543210@s.whatsapp.net',
          kind: 'contact',
          senderName: 'Best Friend',
          messageText: text,
          messageId: `high-stakes-${i}`,
        },
        { registry, excludedChats: EMPTY_EXCLUDED, rateLimiter: limiter, nowMs: 100_000 + i * 20_000 },
      );
      assert.equal(res.outcome, 'requires_owner_approval');
      assert.equal(res.eligible, false);
      assert.equal(res.messageEvaluation?.suppressHumor, true);
      assert.equal(res.dispatchStatus, 'not_dispatched');
    });
  });

  it('Group Fun Mode only joins sampled playful messages and keeps the default off', () => {
    const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
    registry.enableGlobal();
    const added = registry.addChat({
      chatId: 'wa-group-friends',
      kind: 'group',
      displayName: 'Friends',
      enabled: true,
    });
    assert.equal(added.data?.funModeEnabled, false);
    registry.updateChat('wa-group-friends', { funModeEnabled: true });
    const limiter = new FriendModeRateLimiter();
    const deps = { registry, excludedChats: EMPTY_EXCLUDED, rateLimiter: limiter };

    const ordinary = evaluateIncomingForFriendMode(
      {
        chatId: 'wa-group-friends',
        kind: 'group',
        senderName: 'A friend',
        messageText: 'Kal milte hain station par.',
        messageId: 'ordinary-1',
      },
      { ...deps, nowMs: 100_000 },
    );
    assert.equal(ordinary.outcome, 'blocked_fun_mode_filter');

    let funEvent = {
      chatId: 'wa-group-friends',
      kind: 'group' as const,
      senderName: 'A friend',
      messageText: 'Hahaha that joke was funny lol',
      messageId: 'fun-0',
    };
    for (let i = 0; i < 100 && !shouldSampleGroupFunReply(funEvent); i++) {
      funEvent = { ...funEvent, messageId: `fun-${i + 1}` };
    }
    assert.equal(shouldSampleGroupFunReply(funEvent), true);
    const playful = evaluateIncomingForFriendMode(funEvent, {
      ...deps,
      nowMs: 120_000,
    });
    assert.equal(playful.eligible, true);
    assert.equal(shouldSampleGroupFunReply(funEvent, 0), false);
    assert.equal(shouldSampleGroupFunReply(funEvent, 100), true);
  });

  // Bonus: Hardware Back/Volume Emergency Stop Bridge integration contract
  it('Hardware emergency-stop bridge triggers Emergency Stop cleanly without modifying Java', () => {
    const holder: { listener: ((reason: string, ts: number) => void) | null } = {
      listener: null,
    };
    const bridge: EmergencyStopBridgeAdapter = {
      subscribe: (cb) => {
        holder.listener = cb;
        return () => {
          holder.listener = null;
        };
      },
    };
    const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
    registry.enableGlobal();
    const unbind = registry.bindEmergencyStopBridge(bridge);
    assert.ok(holder.listener);
    holder.listener('Double-Back hardware stop', 9999);
    assert.equal(registry.getSettings().emergencyStopActive, true);
    assert.equal(registry.getSettings().masterEnabled, false);
    unbind();
    assert.equal(holder.listener, null);
  });
});
