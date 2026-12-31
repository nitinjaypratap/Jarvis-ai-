/**
 * JARVIS WhatsApp AI Friend Mode — Phase 04
 * Greeting Executor & Capability-Aware Orchestrator Tests (100% Mocked — ZERO Real Sends)
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  AndroidDispatchCapabilities,
  FriendModeStorageAdapter,
  GreetingStorageAdapter,
  NewYearGreetingSchedule,
} from '../types/whatsappFriendMode.ts';
import type { ExcludedChatsConfig } from './jarvisV2Engine.ts';
import {
  NEW_YEAR_2027_TIMEZONE,
  NewYearGreetingScheduler,
  SelectedChatRegistry,
} from './whatsappFriendMode.ts';
import {
  DEFAULT_LATE_ALARM_GRACE_MS,
  determineGreetingDispatchCapability,
  executeScheduledGreetingBatch,
  generatePersonalizedGreetingDraft,
  getZonedParts,
  isValidTimeZone,
  validateGreetingTargetTimestamp,
} from './whatsappFriendModeGreetingExecutor.ts';

const NY2027_IST_MS = Date.UTC(2026, 11, 31, 18, 30, 0); // 2027-01-01 00:00:00 Asia/Kolkata (+05:30)
const EMPTY_SHIELD: ExcludedChatsConfig = { excludedChatSenders: [], excludedChatIds: [] };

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

function createGreetingMemoryAdapter(): GreetingStorageAdapter {
  let saved: NewYearGreetingSchedule | null = null;
  return {
    loadSchedule: () => saved,
    saveSchedule: (s) => {
      saved = JSON.parse(JSON.stringify(s)) as NewYearGreetingSchedule;
    },
    clearSchedule: () => {
      saved = null;
    },
  };
}

function setupConfirmedGreetingFixture() {
  const registry = new SelectedChatRegistry({ storage: createMemoryStorage() });
  registry.enableGlobal();
  const addA = registry.addChat({
    chatId: '919876543210@s.whatsapp.net',
    kind: 'contact',
    displayName: 'Aarav',
    phone: '+919876543210',
    enabled: true,
  });
  const addB = registry.addChat({
    chatId: '120363011223344@g.us',
    kind: 'group',
    displayName: 'College Gang',
    enabled: true,
  });
  assert.equal(addA.ok, true);
  assert.equal(addB.ok, true);

  const storageAdapter = createGreetingMemoryAdapter();
  const scheduler = new NewYearGreetingScheduler({ storageAdapter });
  const chatA = registry.getChat('919876543210@s.whatsapp.net')!;
  const chatB = registry.getChat('120363011223344@g.us')!;

  scheduler.upsertEntry({
    chat: chatA,
    messageTemplate: 'Happy New Year 2027 Aarav bhai!',
    recipientConfirmed: true,
  });
  scheduler.upsertEntry({
    chat: chatB,
    messageTemplate: 'Happy New Year 2027 everyone!',
    recipientConfirmed: true,
  });
  const confirmRes = scheduler.confirmPreviewAndSchedule({
    registry,
    excludedChats: EMPTY_SHIELD,
  });
  assert.equal(confirmRes.ok, true);

  return { registry, scheduler, storageAdapter, chatA, chatB };
}

test('getZonedParts & validateGreetingTargetTimestamp verify Asia/Kolkata 2027-01-01 00:00:00 accurately', () => {
  assert.equal(isValidTimeZone('Asia/Kolkata'), true);
  assert.equal(isValidTimeZone('Mars/Olympus_Mons'), false);

  const parts = getZonedParts(NY2027_IST_MS, NEW_YEAR_2027_TIMEZONE);
  assert.equal(parts.valid, true);
  assert.equal(parts.year, 2027);
  assert.equal(parts.month, 1);
  assert.equal(parts.day, 1);
  assert.equal(parts.hour, 0);
  assert.equal(parts.minute, 0);
  assert.equal(parts.second, 0);

  // Future valid check
  const futureRes = validateGreetingTargetTimestamp({
    targetTimestampMs: NY2027_IST_MS,
    timeZone: NEW_YEAR_2027_TIMEZONE,
    nowMs: NY2027_IST_MS - 60_000,
  });
  assert.equal(futureRes.ok, true);
  assert.equal(futureRes.isPast, false);

  // Past schedule rejected when allowPastForLateEvaluation=false
  const pastRes = validateGreetingTargetTimestamp({
    targetTimestampMs: NY2027_IST_MS,
    timeZone: NEW_YEAR_2027_TIMEZONE,
    nowMs: NY2027_IST_MS + 60_000,
    allowPastForLateEvaluation: false,
  });
  assert.equal(pastRes.ok, false);
  assert.equal(pastRes.isPast, true);
  assert.equal(pastRes.isLateWithinGrace, true);

  // Misaligned hour in Asia/Kolkata rejected
  const wrongHour = validateGreetingTargetTimestamp({
    targetTimestampMs: NY2027_IST_MS + 3600_000,
    timeZone: NEW_YEAR_2027_TIMEZONE,
    nowMs: NY2027_IST_MS - 60_000,
  });
  assert.equal(wrongHour.ok, false);
  assert.match(wrongHour.reason, /does not align/i);
});

test('determineGreetingDispatchCapability differentiates browser, missing WhatsApp, RemoteInput, locked Accessibility, and waiting states', () => {
  const base: AndroidDispatchCapabilities = {
    isNativeAndroid: true,
    whatsappInstalled: true,
    notificationAccessEnabled: true,
    accessibilityEnabled: true,
    deviceLocked: false,
    exactAlarmPermitted: true,
    activeNotificationKeyAvailable: false,
  };

  assert.equal(
    determineGreetingDispatchCapability({
      capabilities: { ...base, isNativeAndroid: false },
      allowPathBAccessibility: true,
    }).status,
    'WAITING_FOR_USER',
  );

  assert.equal(
    determineGreetingDispatchCapability({
      capabilities: { ...base, whatsappInstalled: false },
      allowPathBAccessibility: true,
    }).status,
    'FAILED',
  );

  // Path A RemoteInput ONLY when live handle is active
  const remoteRes = determineGreetingDispatchCapability({
    capabilities: { ...base, activeNotificationKeyAvailable: true, activeNotificationKey: 'notif-key-1' },
    allowPathBAccessibility: false,
  });
  assert.equal(remoteRes.status, 'REMOTE_INPUT_AVAILABLE');
  assert.equal(remoteRes.route, 'remote_input');

  // Path B Accessibility blocked while locked
  const lockedRes = determineGreetingDispatchCapability({
    capabilities: { ...base, deviceLocked: true },
    allowPathBAccessibility: true,
  });
  assert.equal(lockedRes.status, 'WAITING_FOR_UNLOCK');
  assert.equal(lockedRes.route, 'none');

  // Path B Accessibility allowed when unlocked + permitted
  const unlockedRes = determineGreetingDispatchCapability({
    capabilities: { ...base, deviceLocked: false },
    allowPathBAccessibility: true,
  });
  assert.equal(unlockedRes.status, 'ACCESSIBILITY_AVAILABLE');
  assert.equal(unlockedRes.route, 'accessibility_send');

  // Neither live notification nor Path B permitted -> waiting for notification action
  const noNotifRes = determineGreetingDispatchCapability({
    capabilities: { ...base, accessibilityEnabled: false },
    allowPathBAccessibility: false,
  });
  assert.equal(noNotifRes.status, 'WAITING_FOR_NOTIFICATION_ACTION');
});

test('executeScheduledGreetingBatch handles schedule mismatch, early trigger, Emergency Stop, and Global OFF honestly', () => {
  const { registry, scheduler, storageAdapter } = setupConfirmedGreetingFixture();
  const sched = scheduler.getSchedule();

  // Schedule ID mismatch
  const mismatch = executeScheduledGreetingBatch(
    {
      scheduleId: 'wrong-id',
      alarmId: 'jarvis_ny_2027_ist',
      targetTimestampMs: sched.targetTimestampMs,
      timeZone: NEW_YEAR_2027_TIMEZONE,
      triggeredAtMs: sched.targetTimestampMs,
      source: 'android_alarm',
    },
    { registry, scheduler, storageAdapter, excludedChats: EMPTY_SHIELD, nowMs: sched.targetTimestampMs },
  );
  assert.equal(mismatch.overallStatus, 'SKIPPED');
  assert.equal(mismatch.attemptedCount, 0);

  // Early trigger does not send early
  const early = executeScheduledGreetingBatch(
    {
      scheduleId: sched.scheduleId,
      alarmId: 'jarvis_ny_2027_ist',
      targetTimestampMs: sched.targetTimestampMs,
      timeZone: NEW_YEAR_2027_TIMEZONE,
      triggeredAtMs: sched.targetTimestampMs - 5000,
      source: 'android_alarm',
    },
    { registry, scheduler, storageAdapter, excludedChats: EMPTY_SHIELD, nowMs: sched.targetTimestampMs - 5000 },
  );
  assert.equal(early.overallStatus, 'SCHEDULED');
  assert.equal(early.attemptedCount, 0);

  // Emergency Stop blocks unconditionally
  registry.triggerEmergencyStop('Test emergency stop');
  const stopped = executeScheduledGreetingBatch(
    {
      scheduleId: sched.scheduleId,
      alarmId: 'jarvis_ny_2027_ist',
      targetTimestampMs: sched.targetTimestampMs,
      timeZone: NEW_YEAR_2027_TIMEZONE,
      triggeredAtMs: sched.targetTimestampMs,
      source: 'android_alarm',
    },
    { registry, scheduler, storageAdapter, excludedChats: EMPTY_SHIELD, nowMs: sched.targetTimestampMs },
  );
  assert.equal(stopped.overallStatus, 'CANCELLED');
  assert.equal(stopped.attemptedCount, 0);
  assert.equal(stopped.results.every((r) => r.status === 'CANCELLED'), true);

  // Global OFF holds waiting for user
  registry.resumeFromEmergencyStop();
  const globalOff = executeScheduledGreetingBatch(
    {
      scheduleId: sched.scheduleId,
      alarmId: 'jarvis_ny_2027_ist',
      targetTimestampMs: sched.targetTimestampMs,
      timeZone: NEW_YEAR_2027_TIMEZONE,
      triggeredAtMs: sched.targetTimestampMs,
      source: 'android_alarm',
    },
    { registry, scheduler, storageAdapter, excludedChats: EMPTY_SHIELD, nowMs: sched.targetTimestampMs },
  );
  assert.equal(globalOff.overallStatus, 'WAITING_FOR_USER');
  assert.equal(globalOff.requiresUserAction, true);
});

test('executeScheduledGreetingBatch executes each recipient independently, prevents duplicates, and respects Privacy Shield/disabled/cancelled', () => {
  const { registry, scheduler, storageAdapter, chatA, chatB } = setupConfirmedGreetingFixture();
  const completedKeys = new Set<string>();
  const remoteReplies: string[] = [];

  // Disable group B? Wait: instead cancel group B to verify independent skip vs A dispatch
  scheduler.cancelGreeting(chatB.chatId);

  const sched = scheduler.getSchedule();
  const batch1 = executeScheduledGreetingBatch(
    {
      scheduleId: sched.scheduleId,
      alarmId: 'jarvis_ny_2027_ist',
      targetTimestampMs: sched.targetTimestampMs,
      timeZone: NEW_YEAR_2027_TIMEZONE,
      triggeredAtMs: sched.targetTimestampMs + 1000,
      source: 'android_alarm',
    },
    {
      registry,
      scheduler,
      storageAdapter,
      excludedChats: EMPTY_SHIELD,
      nowMs: sched.targetTimestampMs + 1000,
      completedIdempotencyKeys: completedKeys,
      getCapabilities: (chat) => ({
        isNativeAndroid: true,
        whatsappInstalled: true,
        notificationAccessEnabled: true,
        accessibilityEnabled: false,
        deviceLocked: false,
        exactAlarmPermitted: true,
        activeNotificationKeyAvailable: chat.chatId === chatA.chatId,
        activeNotificationKey: chat.chatId === chatA.chatId ? 'live-notif-a' : undefined,
      }),
      remoteInputDeps: {
        replyNative: (key, text) => {
          remoteReplies.push(`${key}:${text}`);
          return JSON.stringify({
            ok: true,
            mode: 'native_remote_input_reply',
            message: 'Sent via mock RemoteInput',
          });
        },
      },
    },
  );

  assert.equal(batch1.attemptedCount, 1);
  assert.equal(batch1.overallStatus, 'DELIVERY_UNVERIFIED');
  assert.equal(remoteReplies.length, 1);
  const resA = batch1.results.find((r) => r.chatId === chatA.chatId)!;
  const resB = batch1.results.find((r) => r.chatId === chatB.chatId)!;
  assert.equal(resA.status, 'DELIVERY_UNVERIFIED');
  assert.equal(resA.deliveredWithEvidence, false);
  assert.equal(resB.status, 'CANCELLED');

  // Re-running same batch must NEVER duplicate send to chatA
  const batch2 = executeScheduledGreetingBatch(
    {
      scheduleId: sched.scheduleId,
      alarmId: 'jarvis_ny_2027_ist',
      targetTimestampMs: sched.targetTimestampMs,
      timeZone: NEW_YEAR_2027_TIMEZONE,
      triggeredAtMs: sched.targetTimestampMs + 2000,
      source: 'process_recovery',
    },
    {
      registry,
      scheduler,
      storageAdapter,
      excludedChats: EMPTY_SHIELD,
      nowMs: sched.targetTimestampMs + 2000,
      completedIdempotencyKeys: completedKeys,
      getCapabilities: () => ({
        isNativeAndroid: true,
        whatsappInstalled: true,
        notificationAccessEnabled: true,
        accessibilityEnabled: false,
        deviceLocked: false,
        exactAlarmPermitted: true,
        activeNotificationKeyAvailable: true,
        activeNotificationKey: 'live-notif-a',
      }),
      remoteInputDeps: {
        replyNative: () => {
          remoteReplies.push('DUPLICATE');
          return JSON.stringify({
            ok: true,
            mode: 'native_remote_input_reply',
            message: 'should not run',
          });
        },
      },
    },
  );
  assert.equal(batch2.attemptedCount, 0);
  assert.equal(remoteReplies.length, 1);
  assert.equal(batch2.results.find((r) => r.chatId === chatA.chatId)?.status, 'COMPLETED_WITH_EVIDENCE');
});

test('executeScheduledGreetingBatch enforces late-alarm grace window and Privacy Shield unconditionally', () => {
  const { registry, scheduler, storageAdapter, chatA, chatB } = setupConfirmedGreetingFixture();
  const sched = scheduler.getSchedule();

  // Privacy Shield blocks chatA
  const shield: ExcludedChatsConfig = {
    excludedChatSenders: [],
    excludedChatIds: [chatA.chatId],
  };

  // Excessively late automatic trigger holds chatB for owner confirmation
  const lateRes = executeScheduledGreetingBatch(
    {
      scheduleId: sched.scheduleId,
      alarmId: 'jarvis_ny_2027_ist',
      targetTimestampMs: sched.targetTimestampMs,
      timeZone: NEW_YEAR_2027_TIMEZONE,
      triggeredAtMs: sched.targetTimestampMs + DEFAULT_LATE_ALARM_GRACE_MS + 60_000,
      source: 'android_alarm',
    },
    {
      registry,
      scheduler,
      storageAdapter,
      excludedChats: shield,
      nowMs: sched.targetTimestampMs + DEFAULT_LATE_ALARM_GRACE_MS + 60_000,
      allowPathBAccessibility: true,
      getCapabilities: () => ({
        isNativeAndroid: true,
        whatsappInstalled: true,
        notificationAccessEnabled: true,
        accessibilityEnabled: true,
        deviceLocked: false,
        exactAlarmPermitted: true,
        activeNotificationKeyAvailable: false,
      }),
    },
  );
  assert.equal(lateRes.attemptedCount, 0);
  assert.equal(lateRes.results.find((r) => r.chatId === chatA.chatId)?.status, 'SKIPPED');
  assert.equal(lateRes.results.find((r) => r.chatId === chatB.chatId)?.status, 'WAITING_FOR_USER');
});

test('generatePersonalizedGreetingDraft returns AI text on success and safe template fallback on failure', async () => {
  const { chatA, chatB } = setupConfirmedGreetingFixture();

  const okDraft = await generatePersonalizedGreetingDraft({
    chat: chatA,
    language: 'hinglish',
    style: 'friendly',
    streamFn: async (_payload, callbacks) => {
      callbacks.onDelta('Happy New Year 2027 Aarav!');
      callbacks.onDone({
        requestId: 'ny-test-1',
        modelUsed: 'gemini-test',
        latencyMs: 120,
        text: 'Happy New Year 2027 Aarav! Naya saal shandaar rahe.',
        providerId: 'gemini',
      });
    },
  });
  assert.equal(okDraft.ok, true);
  assert.equal(okDraft.generatedByAi, true);
  assert.match(okDraft.text, /2027/);

  const fallbackDraft = await generatePersonalizedGreetingDraft({
    chat: chatB,
    language: 'english',
    style: 'funny',
    streamFn: async (_payload, callbacks) => {
      callbacks.onError({ message: 'offline', code: 'NETWORK' });
    },
  });
  assert.equal(fallbackDraft.ok, true);
  assert.equal(fallbackDraft.generatedByAi, false);
  assert.ok(fallbackDraft.text.length > 0);
});
