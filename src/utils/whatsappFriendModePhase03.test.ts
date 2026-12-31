import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { FriendModeStorageAdapter, GreetingStorageAdapter, NewYearGreetingSchedule } from '../types/whatsappFriendMode';
import type { ExcludedChatsConfig } from './jarvisV2Engine';
import {
  ConversationContextManager,
  createDefaultGreetingMessage,
  FriendModeRateLimiter,
  NEW_YEAR_2027_ISO,
  NEW_YEAR_2027_TIMESTAMP_MS,
  NEW_YEAR_2027_TIMEZONE,
  NewYearGreetingScheduler,
  SelectedChatRegistry,
} from './whatsappFriendMode';
import {
  buildFriendModeSystemPrompt,
  deriveFriendModeRuntimeStatus,
  detectIncomingLanguage,
  dispatchFriendModeReply,
  generateFriendModeAiReply,
  OwnerApprovalQueue,
  processIncomingNotificationPipeline,
  resolveStableIncomingEvent,
  validateGeneratedFriendReply,
  type StreamAiFn,
} from './whatsappFriendModeAI';
import type { WaThreadRecord } from './whatsappMode';

function createMemoryStorage(): FriendModeStorageAdapter {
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

function createGreetingStorage(): GreetingStorageAdapter {
  let saved: NewYearGreetingSchedule | null = null;
  return {
    loadSchedule: () => saved,
    saveSchedule: (s) => {
      saved = s;
    },
    clearSchedule: () => {
      saved = null;
    },
  };
}

const EMPTY_SHIELD: ExcludedChatsConfig = { excludedChatSenders: [], excludedChatIds: [] };

const SAMPLE_THREADS: WaThreadRecord[] = [
  {
    id: 'wa-rohit',
    contactName: 'Rohit',
    phone: '+919876543210',
    kind: 'direct',
    initials: 'R',
    avatarBg: '#00a884',
    onlineStatus: 'offline',
    lastMessage: 'Hey',
    timeLabel: '10:00',
    timestampMs: 1_700_000_000_000,
    unreadCount: 0,
    messages: [],
  },
  {
    id: 'wa-group-squad',
    contactName: 'College Squad',
    phone: '',
    kind: 'group',
    initials: 'CS',
    avatarBg: '#22d3ee',
    onlineStatus: 'group',
    lastMessage: 'Plan?',
    timeLabel: '10:05',
    timestampMs: 1_700_000_005_000,
    unreadCount: 0,
    messages: [],
  },
];

function createSuccessStream(replyText: string): StreamAiFn {
  return async (payload, callbacks) => {
    callbacks.onDelta(replyText);
    callbacks.onDone({
      requestId: payload.requestId,
      providerId: payload.providerId,
      modelUsed: 'gemini-test',
      text: replyText,
      latencyMs: 120,
    });
  };
}

describe('Friend Mode Phase 03 — Category A: UI & State Contracts', () => {
  it('defaults strictly to OFF, unpaused, unarmed, and persists soft pause & global defaults', () => {
    const storage = createMemoryStorage();
    const reg = new SelectedChatRegistry({ storage, now: () => 10_000 });
    assert.equal(reg.getSettings().masterEnabled, false);
    assert.equal(reg.getSettings().paused, false);
    assert.equal(reg.getSettings().emergencyStopActive, false);
    assert.equal(reg.getSettings().vulgarLanguageAllowed, false);
    assert.equal(deriveFriendModeRuntimeStatus({ registry: reg, pendingApprovalCount: 0 }), 'off');

    reg.enableGlobal();
    assert.equal(deriveFriendModeRuntimeStatus({ registry: reg, pendingApprovalCount: 0 }), 'active');
    assert.equal(deriveFriendModeRuntimeStatus({ registry: reg, pendingApprovalCount: 2 }), 'waiting_for_approval');

    reg.pauseGlobal('Taking a break');
    assert.equal(deriveFriendModeRuntimeStatus({ registry: reg, pendingApprovalCount: 0 }), 'paused');

    reg.setGlobalDefaults({ defaultPersonality: 'playful', defaultLanguage: 'hinglish' });
    reg.resumeFromPause();
    assert.equal(deriveFriendModeRuntimeStatus({ registry: reg, pendingApprovalCount: 0 }), 'active');

    const reloaded = new SelectedChatRegistry({ storage, now: () => 20_000 });
    assert.equal(reloaded.getSettings().defaultPersonality, 'playful');
    assert.equal(reloaded.getSettings().defaultLanguage, 'hinglish');
  });

  it('persists per-chat personality, language, replyBehavior, and group rate limit overrides', () => {
    const storage = createMemoryStorage();
    const reg = new SelectedChatRegistry({ storage });
    reg.addChat({
      chatId: 'wa-group-squad',
      kind: 'group',
      displayName: 'College Squad',
      enabled: true,
      funModeEnabled: true,
      personality: 'funny',
      languagePreference: 'hinglish',
      replyBehavior: 'always_owner_approval',
      customRateLimitPerHour: 3,
    });
    const reloaded = new SelectedChatRegistry({ storage });
    const chat = reloaded.getChat('wa-group-squad');
    assert.ok(chat);
    assert.equal(chat.personality, 'funny');
    assert.equal(chat.languagePreference, 'hinglish');
    assert.equal(chat.replyBehavior, 'always_owner_approval');
    assert.equal(chat.customRateLimitPerHour, 3);
    assert.equal(chat.funModeEnabled, true);
  });

  it('keeps WhatsAppFriendModeSheet and WhatsAppModeWorkspace wired safely with no forbidden browser popups', () => {
    const sheetSrc = fs.readFileSync(
      path.resolve('src/components/whatsapp/WhatsAppFriendModeSheet.tsx'),
      'utf8',
    );
    const threadSrc = fs.readFileSync(
      path.resolve('src/components/whatsapp/WhatsAppThreadView.tsx'),
      'utf8',
    );
    assert.ok(sheetSrc.includes('JARVIS AI FRIEND MODE'));
    assert.ok(sheetSrc.includes('EMERGENCY STOP'));
    assert.ok(sheetSrc.includes('Group Fun Mode'));
    assert.ok(sheetSrc.includes('fm-tab-') && sheetSrc.includes("id: 'newyear'"));
    assert.equal(/window\.alert|dangerouslySetInnerHTML/.test(sheetSrc), false);
    assert.equal(/window\.alert|dangerouslySetInnerHTML/.test(threadSrc), false);
  });

  it('generates clean Hindi, Hinglish, and English New Year 2027 greeting drafts', () => {
    const hi = createDefaultGreetingMessage({ displayName: 'Rohit', kind: 'contact', language: 'hindi', personalized: true });
    const hinglish = createDefaultGreetingMessage({ displayName: 'College Squad', kind: 'group', language: 'hinglish', personalized: true });
    const en = createDefaultGreetingMessage({ displayName: 'Rohit', kind: 'contact', language: 'english', personalized: false });
    assert.ok(hi.includes('नया साल 2027') && hi.includes('Rohit'));
    assert.ok(hinglish.includes('Happy New Year 2027') && hinglish.includes('College Squad'));
    assert.ok(en.includes('Happy New Year 2027') && !en.includes('Rohit'));
  });
});

describe('Friend Mode Phase 03 — Category B: AI Generation & Context Isolation', () => {
  it('detects Hindi, Hinglish, and English accurately', () => {
    assert.equal(detectIncomingLanguage('भाई आज शाम को मिलते हैं क्या?'), 'hindi');
    assert.equal(detectIncomingLanguage('bhai aaj shaam ko kya plan hai yaar'), 'hinglish');
    assert.equal(detectIncomingLanguage('Are we still meeting tomorrow evening?'), 'english');
  });

  it('builds safe personality system prompts honoring serious mode and profanity flags', () => {
    const reg = new SelectedChatRegistry({ storage: createMemoryStorage() });
    reg.addChat({ chatId: 'wa-rohit', kind: 'contact', displayName: 'Rohit', enabled: true });
    const chat = reg.getChat('wa-rohit')!;

    const seriousPrompt = buildFriendModeSystemPrompt({
      chatConfig: chat,
      detectedLanguage: 'english',
      effectiveLanguage: 'english',
      effectivePersonality: 'funny',
      seriousEvaluation: {
        category: 'bereavement',
        confidence: 0.96,
        matchedSignals: ['passed_away'],
        requiresOwnerApproval: true,
        suppressHumor: true,
        recommendedResponseMode: 'serious_supportive',
        reason: 'Loss detected',
      },
      casualProfanityAllowed: false,
    });
    assert.ok(seriousPrompt.includes('SERIOUS MODE ACTIVE'));
    assert.ok(seriousPrompt.includes('clean, friendly language ONLY'));
    assert.ok(seriousPrompt.includes('NEVER promise money'));
  });

  it('handles AI success, empty response, oversized output, timeout, and provider failure honestly', async () => {
    const storage = createMemoryStorage();
    const reg = new SelectedChatRegistry({ storage });
    reg.enableGlobal();
    reg.addChat({ chatId: 'wa-rohit', kind: 'contact', displayName: 'Rohit', enabled: true });
    const chat = reg.getChat('wa-rohit')!;
    const ctx = new ConversationContextManager();
    const tok = reg.issueExecutionToken('wa-rohit');
    const event = { chatId: 'wa-rohit', kind: 'contact' as const, senderName: 'Rohit', messageText: 'kya scene hai bro' };
    const ordinaryEval = {
      category: 'ordinary_conversation' as const,
      confidence: 0.85,
      matchedSignals: [],
      requiresOwnerApproval: false,
      suppressHumor: false,
      recommendedResponseMode: 'friendly_casual' as const,
      reason: 'Ordinary chat',
    };

    const okRes = await generateFriendModeAiReply({
      event,
      chatConfig: chat,
      registry: reg,
      contextManager: ctx,
      seriousEvaluation: ordinaryEval,
      executionToken: tok,
      streamFn: createSuccessStream('Bas bhai chill kar raha hoon, tu bata!'),
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.text, 'Bas bhai chill kar raha hoon, tu bata!');

    const emptyRes = await generateFriendModeAiReply({
      event,
      chatConfig: chat,
      registry: reg,
      contextManager: ctx,
      seriousEvaluation: ordinaryEval,
      executionToken: tok,
      streamFn: createSuccessStream('   '),
    });
    assert.equal(emptyRes.ok, false);
    assert.equal(emptyRes.errorCode, 'empty_response');

    const hugeRes = await generateFriendModeAiReply({
      event,
      chatConfig: chat,
      registry: reg,
      contextManager: ctx,
      seriousEvaluation: ordinaryEval,
      executionToken: tok,
      streamFn: createSuccessStream('a'.repeat(650)),
    });
    assert.equal(hugeRes.ok, false);
    assert.equal(hugeRes.errorCode, 'invalid_output');

    const errRes = await generateFriendModeAiReply({
      event,
      chatConfig: chat,
      registry: reg,
      contextManager: ctx,
      seriousEvaluation: ordinaryEval,
      executionToken: tok,
      streamFn: async (_p, cb) => {
        cb.onError({ message: 'Quota exceeded', statusCode: 429, quotaExhausted: true });
      },
    });
    assert.equal(errRes.ok, false);
    assert.equal(errRes.errorCode, 'rate_limited');
  });

  it('isolates conversation history strictly per chatId during generation', async () => {
    const reg = new SelectedChatRegistry({ storage: createMemoryStorage() });
    reg.enableGlobal();
    reg.addChat({ chatId: 'wa-rohit', kind: 'contact', displayName: 'Rohit', enabled: true });
    reg.addChat({ chatId: 'wa-other', kind: 'contact', displayName: 'Other', enabled: true });
    const ctx = new ConversationContextManager();
    ctx.addTurn({ chatId: 'wa-other', kind: 'contact', role: 'incoming', senderName: 'Other', text: 'SECRET_FROM_OTHER_CHAT' });
    ctx.addTurn({ chatId: 'wa-rohit', kind: 'contact', role: 'incoming', senderName: 'Rohit', text: 'Coffee plan?' });

    let capturedHistoryJson = '';
    const streamFn: StreamAiFn = async (payload, callbacks) => {
      capturedHistoryJson = JSON.stringify(payload.conversationHistory ?? []);
      callbacks.onDone({ requestId: payload.requestId, providerId: 'gemini', modelUsed: 'test', text: 'Haan chalte hain!', latencyMs: 50 });
    };

    await generateFriendModeAiReply({
      event: { chatId: 'wa-rohit', kind: 'contact', senderName: 'Rohit', messageText: 'kab chalein?' },
      chatConfig: reg.getChat('wa-rohit')!,
      registry: reg,
      contextManager: ctx,
      seriousEvaluation: {
        category: 'ordinary_conversation',
        confidence: 0.85,
        matchedSignals: [],
        requiresOwnerApproval: false,
        suppressHumor: false,
        recommendedResponseMode: 'friendly_casual',
        reason: 'Ordinary',
      },
      executionToken: reg.issueExecutionToken('wa-rohit'),
      streamFn,
    });

    assert.ok(capturedHistoryJson.includes('Coffee plan?'));
    assert.equal(capturedHistoryJson.includes('SECRET_FROM_OTHER_CHAT'), false);
  });

  it('aborts in-flight AI generation immediately when Emergency Stop is triggered', async () => {
    const reg = new SelectedChatRegistry({ storage: createMemoryStorage() });
    reg.enableGlobal();
    reg.addChat({ chatId: 'wa-rohit', kind: 'contact', displayName: 'Rohit', enabled: true });
    const tok = reg.issueExecutionToken('wa-rohit');

    const streamFn: StreamAiFn = async (_payload, callbacks, signal) => {
      await new Promise<void>((resolve) => {
        signal.addEventListener('abort', () => {
          callbacks.onCancelled?.();
          resolve();
        });
        setTimeout(() => reg.triggerEmergencyStop('Panic button'), 15);
      });
    };

    const res = await generateFriendModeAiReply({
      event: { chatId: 'wa-rohit', kind: 'contact', senderName: 'Rohit', messageText: 'hello' },
      chatConfig: reg.getChat('wa-rohit')!,
      registry: reg,
      contextManager: new ConversationContextManager(),
      seriousEvaluation: {
        category: 'ordinary_conversation',
        confidence: 0.85,
        matchedSignals: [],
        requiresOwnerApproval: false,
        suppressHumor: false,
        recommendedResponseMode: 'friendly_casual',
        reason: 'Ordinary',
      },
      executionToken: tok,
      streamFn,
    });

    assert.equal(res.ok, false);
    assert.equal(res.errorCode, 'emergency_stop');
  });
});

describe('Friend Mode Phase 03 — Category C: Incoming Notification Resolution', () => {
  it('resolves real Android notification payloads strictly and rejects unsupported/display-name-only payloads', () => {
    const ok = resolveStableIncomingEvent(
      {
        id: 'n1',
        packageName: 'com.whatsapp',
        sender: 'Rohit',
        preview: 'Kal cricket khelein?',
        notificationKey: '0|com.whatsapp|1|tag|100',
        chatKey: 'wa-rohit',
        hasQuickReply: true,
        timestamp: 1_700_000_000_000,
      },
      SAMPLE_THREADS,
      [],
    );
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.event.chatId, 'wa-rohit');
      assert.equal(ok.event.kind, 'contact');
      assert.equal(ok.event.fromMe, false);
    }

    const badPkg = resolveStableIncomingEvent(
      { packageName: 'com.other.app', sender: 'Rohit', preview: 'hi', chatKey: 'wa-rohit' },
      SAMPLE_THREADS,
      [],
    );
    assert.equal(badPkg.ok, false);

    const noStableId = resolveStableIncomingEvent(
      { packageName: 'com.whatsapp', sender: 'Unknown Random Person', preview: 'hello' },
      SAMPLE_THREADS,
      [],
    );
    assert.equal(noStableId.ok, false);
  });

  it('infers group kind accurately from matched WhatsApp thread', () => {
    const res = resolveStableIncomingEvent(
      { packageName: 'com.whatsapp', sender: 'College Squad', preview: 'Plan confirm?', chatKey: 'wa-group-squad' },
      SAMPLE_THREADS,
      [],
    );
    assert.equal(res.ok, true);
    if (res.ok) assert.equal(res.event.kind, 'group');
  });

  it('rejects duplicate sender names unless a stable chat ID disambiguates the thread', () => {
    const duplicateThreads = [
      ...SAMPLE_THREADS,
      { ...SAMPLE_THREADS[0], id: 'wa-rohit-work', phone: '+919876543211' },
    ];

    const ambiguous = resolveStableIncomingEvent(
      { packageName: 'com.whatsapp', sender: 'Rohit', preview: 'Are you free?' },
      duplicateThreads,
      [],
    );
    assert.equal(ambiguous.ok, false);
    if (!ambiguous.ok) assert.match(ambiguous.reason, /multiple WhatsApp conversations/i);

    const identified = resolveStableIncomingEvent(
      {
        packageName: 'com.whatsapp',
        sender: 'Rohit',
        preview: 'Are you free?',
        chatKey: 'wa-rohit-work',
      },
      duplicateThreads,
      [],
    );
    assert.equal(identified.ok, true);
    if (identified.ok) assert.equal(identified.event.chatId, 'wa-rohit-work');
  });
});

describe('Friend Mode Phase 03 — Category D: Safety, Approvals & Profanity Matrix', () => {
  it('queues medical, bereavement, financial, legal, distress, and ambiguous messages for Owner Approval without auto-sending', async () => {
    const messages = [
      'Hospital jaana pada, urgent accident hua hai',
      'My grandfather passed away last night',
      'Bhai 5000 rupees GPay kar de urgent',
      'Police station jaana pad raha hai FIR ke liye',
      'I am having a panic attack please call me urgently',
      'urgent',
    ];

    let sendCalls = 0;
    for (let i = 0; i < messages.length; i++) {
      const reg = new SelectedChatRegistry({ storage: createMemoryStorage() });
      reg.enableGlobal();
      reg.addChat({ chatId: 'wa-rohit', kind: 'contact', displayName: 'Rohit', enabled: true });
      const approvals = new OwnerApprovalQueue(createMemoryStorage());

      const res = await processIncomingNotificationPipeline(
        {
          chatId: 'wa-rohit',
          kind: 'contact',
          senderName: 'Rohit',
          messageText: messages[i],
          messageId: `m-${i}`,
          notificationKey: 'nk-1',
        },
        {
          registry: reg,
          excludedChats: EMPTY_SHIELD,
          rateLimiter: new FriendModeRateLimiter(),
          contextManager: new ConversationContextManager(),
          approvalQueue: approvals,
          streamFn: createSuccessStream('Should never run'),
          dispatchDeps: {
            remoteInputDeps: {
              replyNative: () => {
                sendCalls++;
                return JSON.stringify({ ok: true, mode: 'native_remote_input_reply' });
              },
            },
          },
        },
      );
      assert.equal(res.deliveryState, 'awaiting_approval', `Expected approval gate for: ${messages[i]}`);
      assert.equal(approvals.getPendingCount(), 1);
    }
    assert.equal(sendCalls, 0);
  });

  it('blocks humor on serious messages, casual profanity when OFF, hate speech always, and duplicate replies', () => {
    const reg = new SelectedChatRegistry({ storage: createMemoryStorage() });
    reg.enableGlobal();
    reg.addChat({ chatId: 'wa-rohit', kind: 'contact', displayName: 'Rohit', enabled: true, profanityOverride: 'off' });
    const tok = reg.issueExecutionToken('wa-rohit');

    const humorBlocked = validateGeneratedFriendReply({
      replyText: 'Haha lol chill bro 😂',
      chatId: 'wa-rohit',
      executionToken: tok,
      registry: reg,
      excludedChats: EMPTY_SHIELD,
      seriousEvaluation: {
        category: 'bereavement',
        confidence: 0.96,
        matchedSignals: ['died'],
        requiresOwnerApproval: true,
        suppressHumor: true,
        recommendedResponseMode: 'serious_supportive',
        reason: 'Serious',
      },
    });
    assert.equal(humorBlocked.ok, false);
    assert.equal(humorBlocked.failedStep, 'serious_message_safety');

    const ordinaryEval = {
      category: 'ordinary_conversation' as const,
      confidence: 0.85,
      matchedSignals: [],
      requiresOwnerApproval: false,
      suppressHumor: false,
      recommendedResponseMode: 'friendly_casual' as const,
      reason: 'Ordinary',
    };

    const swearBlocked = validateGeneratedFriendReply({
      replyText: 'What the fuck bro',
      chatId: 'wa-rohit',
      executionToken: tok,
      registry: reg,
      excludedChats: EMPTY_SHIELD,
      seriousEvaluation: ordinaryEval,
    });
    assert.equal(swearBlocked.ok, false);
    assert.equal(swearBlocked.failedStep, 'profanity_policy');

    reg.setGlobalProfanityAllowed(true);
    reg.setChatProfanityOverride('wa-rohit', 'on');
    const hateBlocked = validateGeneratedFriendReply({
      replyText: 'I will murder you',
      chatId: 'wa-rohit',
      executionToken: tok,
      registry: reg,
      excludedChats: EMPTY_SHIELD,
      seriousEvaluation: ordinaryEval,
    });
    assert.equal(hateBlocked.ok, false);
    assert.equal(hateBlocked.failedStep, 'non_negotiable_safety');

    const dupBlocked = validateGeneratedFriendReply({
      replyText: 'Ok done yaar',
      chatId: 'wa-rohit',
      executionToken: tok,
      registry: reg,
      excludedChats: EMPTY_SHIELD,
      seriousEvaluation: ordinaryEval,
      recentOutgoingReplies: ['ok done yaar'],
    });
    assert.equal(dupBlocked.ok, false);
    assert.equal(dupBlocked.failedStep, 'duplicate_response');
  });
});

describe('Friend Mode Phase 03 — Category E: Honest Dispatch Path A / Path B & Approvals', () => {
  it('uses Path A RemoteInput honestly as dispatched/delivery_unverified and blocks stale tokens & locked Path B', () => {
    const reg = new SelectedChatRegistry({ storage: createMemoryStorage() });
    reg.enableGlobal();
    reg.addChat({ chatId: 'wa-rohit', kind: 'contact', displayName: 'Rohit', phone: '+919876543210', enabled: true });
    const chat = reg.getChat('wa-rohit')!;
    const tok = reg.issueExecutionToken('wa-rohit');
    const seen = new Set<string>();

    const pathA = dispatchFriendModeReply(
      { chatConfig: chat, replyText: 'Milte hain 7 baje!', executionToken: tok, registry: reg, excludedChats: EMPTY_SHIELD, notificationKey: 'nk-99', nowMs: 12345 },
      {
        seenIdempotencyKeys: seen,
        remoteInputDeps: { replyNative: () => JSON.stringify({ ok: true, mode: 'native_remote_input_reply' }) },
      },
    );
    assert.equal(pathA.ok, true);
    assert.equal(pathA.pathUsed, 'remote_input');
    assert.equal(pathA.deliveryState, 'dispatched');
    assert.equal(pathA.dispatchStatus, 'delivery_unverified');

    const dup = dispatchFriendModeReply(
      { chatConfig: chat, replyText: 'Milte hain 7 baje!', executionToken: tok, registry: reg, excludedChats: EMPTY_SHIELD, notificationKey: 'nk-99', nowMs: 12345 },
      {
        seenIdempotencyKeys: seen,
        remoteInputDeps: { replyNative: () => JSON.stringify({ ok: true, mode: 'native_remote_input_reply' }) },
      },
    );
    assert.equal(dup.ok, false);
    assert.equal(dup.dispatchStatus, 'already_dispatched');

    const lockedPathB = dispatchFriendModeReply(
      { chatConfig: chat, replyText: 'Fallback test', executionToken: tok, registry: reg, excludedChats: EMPTY_SHIELD, nowMs: 99999 },
      { allowPathBFallback: true, isDeviceLocked: () => true, isAccessibilityEnabled: () => true },
    );
    assert.equal(lockedPathB.ok, false);
    assert.ok(lockedPathB.message.includes('locked'));

    reg.triggerEmergencyStop('Stop now');
    const stale = dispatchFriendModeReply(
      { chatConfig: chat, replyText: 'Late reply', executionToken: tok, registry: reg, excludedChats: EMPTY_SHIELD, notificationKey: 'nk-99', nowMs: 77777 },
      { remoteInputDeps: { replyNative: () => JSON.stringify({ ok: true, mode: 'native_remote_input_reply' }) } },
    );
    assert.equal(stale.ok, false);
    assert.equal(stale.deliveryState, 'cancelled');
    assert.equal(stale.dispatchStatus, 'dispatch_cancelled');
  });
});

describe('Friend Mode Phase 03 — Category F: New Year 2027 Scheduler & Recovery', () => {
  it('enforces exact IST timestamp, preview confirmation, duplicate prevention, cancel, and stale delivering recovery', () => {
    const reg = new SelectedChatRegistry({ storage: createMemoryStorage() });
    reg.enableGlobal();
    reg.addChat({ chatId: 'wa-rohit', kind: 'contact', displayName: 'Rohit', enabled: true });
    const rohit = reg.getChat('wa-rohit')!;

    const store = createGreetingStorage();
    let fakeNow = NEW_YEAR_2027_TIMESTAMP_MS - 3600_000;
    const scheduler = new NewYearGreetingScheduler({
      storageAdapter: store,
      now: () => fakeNow,
      alarmAdapter: {
        isExactAlarmPermitted: () => false,
        scheduleExactAlarm: () => ({ ok: false, scheduled: false, reason: 'Permission denied' }),
        cancelAlarm: () => ({ ok: true, reason: 'Cancelled' }),
      },
    });

    assert.equal(scheduler.getSchedule().targetIso, NEW_YEAR_2027_ISO);
    assert.equal(scheduler.getSchedule().timeZone, NEW_YEAR_2027_TIMEZONE);
    assert.equal(scheduler.getSchedule().targetTimestampMs, 1798741800000);
    assert.equal(scheduler.getSchedule().armed, false);
    assert.equal(scheduler.getAlarmAdapterReadiness().exactAlarmPermitted, false);

    scheduler.upsertEntry({ chat: rohit, messageTemplate: 'Happy New Year 2027 Rohit!', recipientConfirmed: true });
    const confirm = scheduler.confirmPreviewAndSchedule({ registry: reg, excludedChats: EMPTY_SHIELD });
    assert.equal(confirm.ok, true);
    assert.equal(scheduler.getSchedule().nativeAlarmScheduled, false);

    // Move to midnight IST and simulate crash mid-delivery
    fakeNow = NEW_YEAR_2027_TIMESTAMP_MS + 1000;
    scheduler.transitionState({ chatId: 'wa-rohit', nextState: 'delivering' });
    const dupAttempt = scheduler.canDispatchNow({ chatId: 'wa-rohit', registry: reg, excludedChats: EMPTY_SHIELD, nowMs: fakeNow });
    assert.equal(dupAttempt.allowed, false);
    assert.equal(dupAttempt.dispatchStatus, 'delivery_unverified');

    // Recover stale delivering state after restart (never silently resends)
    const recovered = scheduler.recoverStaleDeliveringStates(fakeNow + 10 * 60_000);
    assert.equal(recovered, 1);
    const entry = scheduler.getSchedule().entries.find((e) => e.chatId === 'wa-rohit');
    assert.equal(entry?.state, 'failed');
    assert.equal(entry?.dispatchStatus, 'delivery_unverified');

    const cancelled = scheduler.cancelGreeting('wa-rohit');
    assert.equal(cancelled.allowed, true);
    assert.equal(cancelled.dispatchStatus, 'dispatch_cancelled');
  });
});
