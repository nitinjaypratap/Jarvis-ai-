import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { JarvisContact } from '../types/jarvis';
import {
  WA_UNDO_WINDOW_MS,
  cancelScheduledWaItem,
  clearWaNotifications,
  createScheduledWaItem,
  createWhatsAppPendingQueue,
  dismissWaNotification,
  dispatchWhatsAppDraft,
  editScheduledWaItem,
  getDueScheduledWaItems,
  listScheduledWaItems,
  loadScheduledWaQueue,
  markWaNotificationRead,
  normalizeIncomingWaNotification,
  parseWhatsAppAutomationCommand,
  resolveWhatsAppRecipient,
  saveScheduledWaQueue,
  summarizeWhatsAppIntelligence,
  triggerDueScheduledWaItem,
  type WaStorageLike,
} from './whatsappAutomation';
import { buildSeedWhatsAppThreads } from './whatsappMode';

function createMemoryStorage(): WaStorageLike {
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

const SAMPLE_CONTACTS: JarvisContact[] = [
  {
    id: 'c_rohit_1',
    name: 'Rohit Verma',
    phone: '+919876501234',
    whatsappAvailable: true,
    favorite: true,
    lastContacted: '2026-12-01T00:00:00Z',
    createdAt: '2026-11-01T00:00:00Z',
  },
  {
    id: 'c_rohit_2',
    name: 'Rohit Sharma',
    phone: '+919876509999',
    whatsappAvailable: true,
    favorite: false,
    lastContacted: '2026-12-01T00:00:00Z',
    createdAt: '2026-11-01T00:00:00Z',
  },
  {
    id: 'c_ananya',
    name: 'Ananya Rao',
    phone: '+919900112233',
    whatsappAvailable: true,
    favorite: false,
    lastContacted: '2026-12-01T00:00:00Z',
    createdAt: '2026-11-01T00:00:00Z',
  },
  {
    id: 'c_mom',
    name: 'Mom',
    phone: '+919811223344',
    whatsappAvailable: true,
    favorite: true,
    lastContacted: '2026-12-01T00:00:00Z',
    createdAt: '2026-11-01T00:00:00Z',
  },
];

test('resolveWhatsAppRecipient disambiguates duplicate names and handles kinship aliases', () => {
  const ambig = resolveWhatsAppRecipient('Rohit', SAMPLE_CONTACTS);
  assert.equal(ambig.status, 'NEEDS_DISAMBIGUATION');
  assert.equal(ambig.candidates.length, 2);

  const exact = resolveWhatsAppRecipient('Rohit Verma', SAMPLE_CONTACTS);
  assert.equal(exact.status, 'RESOLVED');
  if (exact.status === 'RESOLVED') {
    assert.equal(exact.candidate.phone, '+919876501234');
  }

  const maa = resolveWhatsAppRecipient('Maa', SAMPLE_CONTACTS);
  assert.equal(maa.status, 'RESOLVED');
  if (maa.status === 'RESOLVED') {
    assert.equal(maa.candidate.name, 'Mom');
  }

  const direct = resolveWhatsAppRecipient('+919988776655', SAMPLE_CONTACTS);
  assert.equal(direct.status, 'RESOLVED');
  if (direct.status === 'RESOLVED') {
    assert.equal(direct.candidate.source, 'direct_phone');
  }

  const missing = resolveWhatsAppRecipient('Unknown Person', SAMPLE_CONTACTS);
  assert.equal(missing.status, 'NOT_FOUND');
});

test('3-second pending queue cancels cleanly without dispatching and flushes on timeout', () => {
  let fakeNow = 10_000;
  let nextId = 1;
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let dispatchCalls = 0;

  const queue = createWhatsAppPendingQueue({
    now: () => fakeNow,
    undoWindowMs: WA_UNDO_WINDOW_MS,
    setTimeoutFn: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeoutFn: (id) => {
      timers.delete(id as number);
    },
    dispatch: () => {
      dispatchCalls += 1;
      return {
        ok: true,
        status: 'pending_user_send',
        message: 'Opened WhatsApp draft — tap Send manually.',
        autoSent: false,
      };
    },
  });

  // Case 1: cancel within 3 seconds
  const itemA = queue.enqueue({
    recipientName: 'Ananya Rao',
    recipientPhone: '+919900112233',
    text: 'On my way',
  });
  assert.equal(itemA.expiresAtMs - itemA.createdAtMs, 3000);
  assert.equal(queue.getPending().length, 1);

  const cancelled = queue.cancelPending(itemA.queueId);
  assert.equal(cancelled, true);
  assert.equal(queue.getItem(itemA.queueId)?.status, 'cancelled');
  assert.equal(dispatchCalls, 0);
  assert.equal(timers.size, 0);

  // Case 2: flush after 3 seconds
  const itemB = queue.enqueue({
    recipientName: 'Mom',
    recipientPhone: '+919811223344',
    text: 'Reached home',
  });
  fakeNow += 3000;
  for (const t of [...timers.values()]) t.fn();
  assert.equal(dispatchCalls, 1);
  assert.equal(queue.getItem(itemB.queueId)?.status, 'dispatched');
  assert.equal(queue.getItem(itemB.queueId)?.dispatchResult?.status, 'pending_user_send');
  assert.equal(queue.getItem(itemB.queueId)?.dispatchResult?.autoSent, false);
});

test('dispatchWhatsAppDraft returns honest native/web draft status and never fakes read', () => {
  const nativeDraft = dispatchWhatsAppDraft(
    { recipientName: 'Ananya Rao', recipientPhone: '+919900112233', text: 'I am ready' },
    {
      isNativeAvailable: () => true,
      executeNative: (payloadJson) => {
        const parsed = JSON.parse(payloadJson);
        assert.equal(parsed.appId, 'com.whatsapp');
        assert.equal(parsed.action, 'draft_message');
        return JSON.stringify({ ok: true, status: 'OK', message: 'Opened draft composer.' });
      },
    },
  );
  assert.equal(nativeDraft.ok, true);
  assert.equal(nativeDraft.status, 'pending_user_send');
  assert.equal(nativeDraft.autoSent, false);
  assert.notEqual(nativeDraft.status as string, 'read');

  const nativeOpen = dispatchWhatsAppDraft(
    { openOnly: true },
    {
      isNativeAvailable: () => true,
      executeNative: () => JSON.stringify({ ok: true, status: 'OK', message: 'Opened WhatsApp.' }),
    },
  );
  assert.equal(nativeOpen.status, 'draft_opened');

  const webFallback = dispatchWhatsAppDraft(
    { recipientName: 'Mom', recipientPhone: '+919811223344', text: 'Hello' },
    {
      isNativeAvailable: () => false,
      openExternal: (url) => {
        assert.match(url, /^https:\/\/wa\.me\/919811223344\?text=Hello$/);
        return true;
      },
    },
  );
  assert.equal(webFallback.ok, true);
  assert.equal(webFallback.status, 'web_fallback');
  assert.equal(webFallback.autoSent, false);
});

test('scheduled message queue supports CRUD, due detection, persistence, and honest draft trigger', () => {
  const storage = createMemoryStorage();
  const baseNow = 1_750_000_000_000;

  let { items, created } = createScheduledWaItem([], {
    recipientName: 'Ananya Rao',
    recipientPhone: '+919900112233',
    message: 'Meeting at 4 PM',
    scheduledAtMs: baseNow + 60_000,
    nowMs: baseNow,
  });
  saveScheduledWaQueue(items, storage);
  items = loadScheduledWaQueue(storage);
  assert.equal(listScheduledWaItems(items).length, 1);

  items = editScheduledWaItem(items, created.id, { message: 'Meeting moved to 5 PM' }, baseNow + 1000);
  assert.equal(items[0].message, 'Meeting moved to 5 PM');

  assert.equal(getDueScheduledWaItems(items, baseNow + 30_000).length, 0);
  assert.equal(getDueScheduledWaItems(items, baseNow + 60_000).length, 1);

  const triggered = triggerDueScheduledWaItem(
    items,
    created.id,
    { isNativeAvailable: () => false, openExternal: () => true },
    baseNow + 65_000,
  );
  assert.equal(triggered.result?.status, 'web_fallback');
  assert.equal(triggered.items[0].status, 'triggered_draft');
  assert.equal(listScheduledWaItems(triggered.items).length, 0);

  const created2 = createScheduledWaItem(triggered.items, {
    recipientName: 'Mom',
    recipientPhone: '+919811223344',
    message: 'Good night',
    scheduledAtMs: baseNow + 120_000,
    nowMs: baseNow,
  });
  const afterCancel = cancelScheduledWaItem(created2.items, created2.created.id, baseNow + 1000);
  assert.equal(afterCancel.find((i) => i.id === created2.created.id)?.status, 'cancelled');
});

test('parseWhatsAppAutomationCommand handles Hinglish/English sends, context, summary, and shortcuts', () => {
  const sendHi = parseWhatsAppAutomationCommand(
    'Rohit ko bhejo main 10 minute mein aa raha hoon',
    SAMPLE_CONTACTS,
  );
  assert.equal(sendHi.kind, 'SEND_MESSAGE');
  if (sendHi.kind === 'SEND_MESSAGE') {
    assert.equal(sendHi.messageBody, 'main 10 minute mein aa raha hoon');
    assert.equal(sendHi.resolution.status, 'NEEDS_DISAMBIGUATION');
  }

  const sendEn = parseWhatsAppAutomationCommand("message Ananya I'm ready", SAMPLE_CONTACTS);
  assert.equal(sendEn.kind, 'SEND_MESSAGE');
  if (sendEn.kind === 'SEND_MESSAGE') {
    assert.equal(sendEn.contactQuery, 'Ananya');
    assert.equal(sendEn.messageBody, "I'm ready");
    assert.equal(sendEn.resolution.status, 'RESOLVED');
  }

  const openChat = parseWhatsAppAutomationCommand('Maa ki chat kholo', SAMPLE_CONTACTS);
  assert.equal(openChat.kind, 'OPEN_CHAT');
  if (openChat.kind === 'OPEN_CHAT') {
    assert.equal(openChat.resolution.status, 'RESOLVED');
    if (openChat.resolution.status === 'RESOLVED') {
      assert.equal(openChat.resolution.candidate.name, 'Mom');
    }
  }

  const summary = parseWhatsAppAutomationCommand('mere unread messages ka summary do', SAMPLE_CONTACTS);
  assert.equal(summary.kind, 'UNREAD_SUMMARY');

  const ctx = parseWhatsAppAutomationCommand('Rohit ne last time kya kaha tha', SAMPLE_CONTACTS);
  assert.equal(ctx.kind, 'CONTACT_CONTEXT');
  if (ctx.kind === 'CONTACT_CONTEXT') {
    assert.equal(ctx.contactQuery, 'Rohit');
  }

  const arCam = parseWhatsAppAutomationCommand('AR camera kholo', SAMPLE_CONTACTS);
  assert.deepEqual(arCam, { kind: 'OPEN_CAMERA', mode: 'ar', raw: 'AR camera kholo' });

  const lastPhoto = parseWhatsAppAutomationCommand('last photo Rohit ko bhejo', SAMPLE_CONTACTS);
  assert.equal(lastPhoto.kind, 'SEND_LAST_PHOTO');
  if (lastPhoto.kind === 'SEND_LAST_PHOTO') {
    assert.equal(lastPhoto.resolution.status, 'NEEDS_DISAMBIGUATION');
  }
});

test('notification normalization and Conversation Intelligence strictly obey Privacy Shield', () => {
  const excluded = {
    excludedChatSenders: ['HDFC Bank', 'Bank OTP'],
    excludedChatIds: ['wa-secret'],
  };

  const blocked = normalizeIncomingWaNotification(
    {
      packageName: 'com.whatsapp',
      sender: 'HDFC Bank',
      text: 'Your OTP is 123456',
      timestamp: 1_750_000_000_000,
    },
    excluded,
  );
  assert.equal(blocked, null);

  const wrongPkg = normalizeIncomingWaNotification(
    {
      packageName: 'com.android.mms',
      sender: 'Friend',
      text: 'Hey',
    },
    excluded,
  );
  assert.equal(wrongPkg, null);

  const allowed = normalizeIncomingWaNotification(
    {
      id: 'n1',
      packageName: 'com.whatsapp.w4b',
      sender: 'Ananya Rao',
      text: 'See you at 5 PM',
      timestamp: 1_750_000_000_000,
    },
    excluded,
  );
  assert.ok(allowed);
  assert.equal(allowed?.unread, true);

  const afterRead = markWaNotificationRead([allowed!], 'n1');
  assert.equal(afterRead[0].unread, false);
  assert.equal(dismissWaNotification(afterRead, 'n1').length, 0);
  assert.equal(clearWaNotifications().length, 0);

  const threads = buildSeedWhatsAppThreads(1_750_000_000_000);
  const unreadIntel = summarizeWhatsAppIntelligence({
    mode: 'unread',
    threads,
    notifications: [
      {
        id: 'n-otp',
        threadId: 'wa-secret',
        sender: 'Bank OTP',
        phone: '',
        preview: 'OTP 998877',
        timeLabel: 'Now',
        unread: true,
      },
      allowed!,
    ],
    excludedChats: {
      excludedChatSenders: ['Bank OTP', 'Rohit Verma'],
      excludedChatIds: ['wa-secret'],
    },
  });
  assert.equal(unreadIntel.excludedCount >= 2, true);
  assert.ok(!unreadIntel.summaryText.includes('998877'));
  assert.ok(!unreadIntel.summaryText.includes('Rohit Verma'));
  assert.ok(unreadIntel.summaryText.includes('Ananya Rao'));

  const blockedContactCtx = summarizeWhatsAppIntelligence({
    mode: 'contact',
    contactQuery: 'Rohit',
    threads,
    notifications: [],
    excludedChats: { excludedChatSenders: ['Rohit Verma'], excludedChatIds: [] },
  });
  assert.equal(blockedContactCtx.ok, false);
  assert.equal(blockedContactCtx.excludedCount, 1);
  assert.match(blockedContactCtx.summaryText, /Privacy Shield/i);
});

test('WhatsAppCenterView has zero telegram or email platform switcher options', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'src/components/WhatsAppCenterView.tsx'),
    'utf8',
  );
  // Ignore the Web Contacts Picker API field list (['name', 'tel', 'email'])
  const sanitized = src.replace(/\['name',\s*'tel',\s*'email'\]/g, '');
  assert.doesNotMatch(sanitized, /'telegram'|'email'|mailto:|t\.me\/share/);
});
