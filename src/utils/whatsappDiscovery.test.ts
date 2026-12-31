import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { JarvisContact } from '../types/jarvis';
import type { WaThreadRecord } from './whatsappMode';
import {
  WHATSAPP_DISCOVERY_FUNCTIONS,
  canonicalizePhoneDigits,
  cleanDiscoveryQuery,
  discoverWhatsAppContacts,
  parseWaNavEventDetail,
  phoneMatchesQuery,
  recoverContactsPermission,
  runWhatsAppDiscoveryNavigationPipeline,
  searchWhatsAppConversations,
  verifySelectedRecipient,
} from './whatsappDiscovery';
import {
  parseWhatsAppAutomationCommand,
  resolveWhatsAppRecipient,
} from './whatsappAutomation';
import {
  executeMultiAppWorkflow,
  parseMultiAppWorkflow,
} from './multiAppWorkflow';

const JAVA_DIR = path.resolve(
  process.cwd(),
  'android/app/src/main/java/com/jarvis/assistant',
);

function readJava(filename: string): string {
  return fs.readFileSync(path.join(JAVA_DIR, filename), 'utf8');
}

const SAMPLE_CONTACTS: JarvisContact[] = [
  {
    id: 'c-dad',
    name: 'Dad',
    phone: '+919811100001',
    label: 'Home',
    whatsappAvailable: true,
    favorite: true,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'c-rohit-1',
    name: 'Rohit Verma',
    phone: '+919811100002',
    label: 'Personal',
    whatsappAvailable: true,
    favorite: false,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'c-rohit-2',
    name: 'Rohit Verma',
    phone: '+919811100003',
    label: 'Work',
    whatsappAvailable: true,
    favorite: false,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'c-ananya',
    name: 'Ananya',
    phone: '9822200004',
    label: 'Mobile',
    whatsappAvailable: true,
    favorite: false,
    createdAt: '2026-01-01T00:00:00Z',
  },
];

const SAMPLE_THREADS: WaThreadRecord[] = [
  {
    id: 'wa-dad',
    contactId: 'c-dad',
    contactName: 'Dad',
    phone: '+919811100001',
    kind: 'direct',
    initials: 'D',
    avatarBg: '#005c4b',
    onlineStatus: 'online',
    lastMessage: 'Call once home',
    timeLabel: '9:00 AM',
    timestampMs: 1767110000000,
    unreadCount: 1,
    messages: [],
  },
  {
    id: 'wa-ananya',
    contactId: 'c-ananya',
    contactName: 'Ananya',
    phone: '+919822200004',
    kind: 'direct',
    initials: 'A',
    avatarBg: '#128c7e',
    onlineStatus: 'online',
    lastMessage: 'Ready for demo',
    timeLabel: '9:15 AM',
    timestampMs: 1767110100000,
    unreadCount: 2,
    messages: [],
  },
  {
    id: 'wa-group-dev',
    contactName: 'Dev Team',
    phone: '',
    kind: 'group',
    initials: 'DT',
    avatarBg: '#0b5a6f',
    onlineStatus: 'group',
    lastMessage: 'Build green!',
    timeLabel: '9:30 AM',
    timestampMs: 1767110200000,
    unreadCount: 3,
    groupMembers: ['Ananya', 'Rohit'],
    messages: [],
  },
  {
    id: 'wa-secret',
    contactName: 'HDFC Bank OTP',
    phone: '+911800123456',
    kind: 'direct',
    initials: 'HB',
    avatarBg: '#333333',
    onlineStatus: 'offline',
    lastMessage: 'Your OTP is 123456',
    timeLabel: '9:35 AM',
    timestampMs: 1767110300000,
    unreadCount: 1,
    messages: [],
  },
];

test('Phase 03.2: phone canonicalization and query cleanup handle Indian numbers and possessives', () => {
  assert.equal(canonicalizePhoneDigits('98111 00001'), '919811100001');
  assert.equal(canonicalizePhoneDigits('+91-98111-00001'), '919811100001');
  assert.equal(canonicalizePhoneDigits('09811100001'), '919811100001');
  assert.equal(phoneMatchesQuery('+919811100001', '9811100001'), true);
  assert.equal(phoneMatchesQuery('9811100001', '+91 98111 00001'), true);
  assert.equal(phoneMatchesQuery('+919811100001', '55555'), false);

  assert.equal(cleanDiscoveryQuery("Papa's WhatsApp chat."), 'Papa');
  assert.equal(cleanDiscoveryQuery("Ananya's latest chat."), 'Ananya');
  assert.equal(cleanDiscoveryQuery("Rohit's conversation."), 'Rohit');
  assert.equal(cleanDiscoveryQuery('Dev Team group.'), 'Dev Team group');
});

test('Phase 03.2: contact permission granted discovers native contacts; denied returns recovery state', () => {
  let requested = false;
  let openedSettings = false;

  const granted = discoverWhatsAppContacts('Kabir', [], [], {
    isNativeAvailable: () => true,
    hasContactsPermission: () => true,
    searchDeviceContacts: () => [
      {
        name: 'Kabir Mehta',
        phone: '+919900112233',
        label: 'Mobile',
        whatsappAvailable: true,
      },
    ],
  });
  assert.equal(granted.permissionState, 'granted');
  assert.equal(granted.status, 'found');
  assert.equal(granted.selected?.name, 'Kabir Mehta');
  assert.equal(granted.selected?.source, 'native_device');

  const denied = discoverWhatsAppContacts('Kabir', [], [], {
    isNativeAvailable: () => true,
    hasContactsPermission: () => false,
    searchDeviceContacts: () => {
      throw new Error('Must not query contacts when permission denied');
    },
  });
  assert.equal(denied.permissionState, 'denied');
  assert.equal(denied.status, 'permission_denied');
  assert.ok(denied.recoveryHint?.includes('READ_CONTACTS'));

  const reqRec = recoverContactsPermission('request', {
    requestContactsPermission: () => {
      requested = true;
    },
  });
  const setRec = recoverContactsPermission('settings', {
    openPermissionSettings: () => {
      openedSettings = true;
      return true;
    },
  });
  assert.equal(reqRec.triggered, true);
  assert.equal(requested, true);
  assert.equal(setRec.triggered, true);
  assert.equal(openedSettings, true);
});

test('Phase 03.2: duplicate contact names NEVER collapse and require explicit verification', () => {
  const dup = discoverWhatsAppContacts('Rohit Verma', SAMPLE_CONTACTS, SAMPLE_THREADS);
  assert.equal(dup.status, 'duplicate_names');
  assert.equal(dup.hasDuplicateNames, true);
  assert.equal(dup.matches.length, 2);
  assert.equal(dup.selected, undefined);

  const blocked = verifySelectedRecipient(dup);
  assert.equal(blocked.ok, false);
  assert.match(blocked.reason, /Duplicate contact names/i);

  const verified = verifySelectedRecipient(dup, 'c-rohit-2');
  assert.equal(verified.ok, true);
  assert.equal(verified.recipient?.phone, '+919811100003');

  // Phone-less identical names must also never merge
  const phonelessDup = resolveWhatsAppRecipient('Sam', [
    { id: 's1', name: 'Sam', phone: '', whatsappAvailable: true, favorite: false, createdAt: '2026-01-01T00:00:00Z' },
    { id: 's2', name: 'Sam', phone: '', whatsappAvailable: true, favorite: false, createdAt: '2026-01-01T00:00:00Z' },
  ]);
  assert.equal(phonelessDup.status, 'NEEDS_DISAMBIGUATION');
  assert.equal(phonelessDup.candidates.length, 2);

  // Canonical +91 vs 10-digit same contact merges cleanly (Ananya)
  const ananya = resolveWhatsAppRecipient('Ananya', SAMPLE_CONTACTS, SAMPLE_THREADS);
  assert.equal(ananya.status, 'RESOLVED');
  assert.equal(ananya.candidate.threadId, 'wa-ananya');
});

test('Phase 03.2: missing contacts return not_found honestly without guessing', () => {
  const missing = discoverWhatsAppContacts('Zzz Nonexistent', SAMPLE_CONTACTS, SAMPLE_THREADS);
  assert.equal(missing.status, 'not_found');
  assert.equal(missing.matches.length, 0);
  assert.equal(missing.selected, undefined);
  assert.equal(verifySelectedRecipient(missing).ok, false);
});

test('Phase 03.2: smart chat search handles groups, phone lookup, empty, loading, and Privacy Shield', () => {
  const loading = searchWhatsAppConversations('Dev Team', SAMPLE_THREADS, { loading: true });
  assert.equal(loading.status, 'loading');
  assert.equal(loading.conversations.length, 0);

  const groupHit = searchWhatsAppConversations('Dev Team group', SAMPLE_THREADS, {
    filter: 'group',
  });
  assert.equal(groupHit.status, 'ok');
  assert.equal(groupHit.groupCount, 1);
  assert.equal(groupHit.conversations[0].id, 'wa-group-dev');

  const phoneHit = searchWhatsAppConversations('+919822200004', SAMPLE_THREADS);
  assert.equal(phoneHit.status, 'ok');
  assert.equal(phoneHit.conversations[0].name, 'Ananya');

  const empty = searchWhatsAppConversations('No Such Group', SAMPLE_THREADS, {
    filter: 'group',
  });
  assert.equal(empty.status, 'empty');
  assert.equal(empty.totalMatches, 0);

  const shielded = searchWhatsAppConversations('HDFC', SAMPLE_THREADS, {
    excludedChats: { excludedChatSenders: ['HDFC Bank OTP'], excludedChatIds: [] },
  });
  assert.equal(shielded.status, 'empty');
  assert.equal(shielded.excludedCount, 1);
});

test('Phase 03.2: natural-language commands parse and integrate with multi-app task planner', async () => {
  const papa = parseWhatsAppAutomationCommand("Open Papa's WhatsApp chat.", SAMPLE_CONTACTS, SAMPLE_THREADS);
  assert.equal(papa.kind, 'OPEN_CHAT');
  assert.equal(papa.resolution.status, 'RESOLVED');
  assert.equal(papa.resolution.candidate.name, 'Dad');

  const rohit = parseWhatsAppAutomationCommand("Find Rohit's conversation.", SAMPLE_CONTACTS, SAMPLE_THREADS);
  assert.equal(rohit.kind, 'OPEN_CHAT');
  assert.equal(rohit.resolution.status, 'NEEDS_DISAMBIGUATION');

  const ananya = parseWhatsAppAutomationCommand("Open Ananya's latest chat.", SAMPLE_CONTACTS, SAMPLE_THREADS);
  assert.equal(ananya.kind, 'OPEN_CHAT');
  assert.equal(ananya.resolution.status, 'RESOLVED');
  assert.equal(ananya.resolution.candidate.name, 'Ananya');

  const devGroup = parseWhatsAppAutomationCommand('Search for Dev Team group.', SAMPLE_CONTACTS, SAMPLE_THREADS);
  assert.equal(devGroup.kind, 'SEARCH_CHAT');
  assert.equal(devGroup.filter, 'group');
  assert.equal(devGroup.contactQuery, 'Dev Team');

  const byPhone = parseWhatsAppAutomationCommand(
    'Find the correct conversation using +919822200004',
    SAMPLE_CONTACTS,
    SAMPLE_THREADS,
  );
  assert.equal(byPhone.kind, 'SEARCH_CHAT');
  assert.equal(byPhone.contactQuery, '+919822200004');

  const plan = parseMultiAppWorkflow(
    'DND on karo aur Search for Dev Team group.',
    SAMPLE_CONTACTS,
    SAMPLE_THREADS,
  );
  assert.ok(plan !== null);
  assert.equal(plan.steps.length, 2);
  assert.equal(plan.steps[1].action, 'whatsapp.search_chat');

  const run = executeMultiAppWorkflow(plan, {
    contacts: SAMPLE_CONTACTS,
    threads: SAMPLE_THREADS,
    settingsDeps: {
      isNativeAvailable: () => false,
    },
  });
  assert.equal(run.stepSummaries[1].action, 'whatsapp.search_chat');
  assert.equal(run.stepSummaries[1].statusLabel, 'Applied');
  assert.ok(WHATSAPP_DISCOVERY_FUNCTIONS.length === 4);
});

test('Phase 03.2: pipeline handles retries, loading delays, timeout, cancellation, and wrong-recipient block', async () => {
  // 1. WhatsApp unavailable recovery
  const unavailable = await runWhatsAppDiscoveryNavigationPipeline(
    {
      rawCommand: "Open Ananya's chat",
      query: 'Ananya',
      mode: 'open_chat',
      contacts: SAMPLE_CONTACTS,
      threads: SAMPLE_THREADS,
    },
    { isWhatsAppInstalled: () => false },
  );
  assert.equal(unavailable.ok, false);
  assert.equal(unavailable.status, 'whatsapp_unavailable');

  // 2. Bounded retries on loading delay during native chat search
  let attempts = 0;
  const retried = await runWhatsAppDiscoveryNavigationPipeline(
    {
      rawCommand: 'Search for Dev Team group',
      query: 'Dev Team group',
      mode: 'search_chat',
      filter: 'group',
      contacts: SAMPLE_CONTACTS,
      threads: SAMPLE_THREADS,
    },
    {
      isNativeAvailable: () => true,
      sleep: async () => {},
      executeNative: () => {
        attempts += 1;
        if (attempts === 1) {
          return JSON.stringify({ ok: false, status: 'loading', message: 'Still loading' });
        }
        return JSON.stringify({ ok: true, status: 'search_opened', message: 'Search opened' });
      },
    },
  );
  assert.equal(retried.ok, true);
  assert.equal(attempts, 2);
  assert.ok(retried.logs.some((l) => l.status === 'loading'));

  // 3. Cancellation via AbortController
  const ac = new AbortController();
  ac.abort();
  const cancelled = await runWhatsAppDiscoveryNavigationPipeline({
    rawCommand: 'Open Ananya chat',
    query: 'Ananya',
    mode: 'open_chat',
    contacts: SAMPLE_CONTACTS,
    threads: SAMPLE_THREADS,
    signal: ac.signal,
  });
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.status, 'cancelled');

  // 4. Timeout handling
  let tick = 0;
  const timedOut = await runWhatsAppDiscoveryNavigationPipeline(
    {
      rawCommand: 'Open Unknown chat',
      query: 'Unknown Person',
      mode: 'open_chat',
      contacts: [],
      threads: [],
    },
    {
      timeoutMs: 600,
      maxRetries: 2,
      now: () => {
        tick += 400;
        return tick;
      },
      sleep: async () => {},
    },
  );
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.status, 'timeout');

  // 5. Wrong-recipient protection blocks mismatched candidate selection
  const wrongPick = await runWhatsAppDiscoveryNavigationPipeline({
    rawCommand: 'Message Rohit Verma Hi',
    query: 'Rohit Verma',
    mode: 'prepare_send',
    messageBody: 'Hi',
    selectedCandidateId: 'wrong-id-999',
    contacts: SAMPLE_CONTACTS,
    threads: SAMPLE_THREADS,
  });
  assert.equal(wrongPick.ok, false);
  assert.equal(wrongPick.stage, 'recipient_verification');

  // 6. Sensitive log redaction + verified handoff into existing Reliable Send Engine
  let capturedPayload = '';
  const handedOff = await runWhatsAppDiscoveryNavigationPipeline(
    {
      rawCommand: "Message Ananya I'm ready",
      query: 'Ananya',
      mode: 'prepare_send',
      messageBody: 'Reached office safely',
      autoSend: true,
      contacts: SAMPLE_CONTACTS,
      threads: SAMPLE_THREADS,
    },
    {
      isNativeAvailable: () => false,
      dispatchDeps: {
        isNativeAvailable: () => true,
        isAccessibilityEnabled: () => true,
        executeNative: (json) => {
          capturedPayload = json;
          return JSON.stringify({
            ok: true,
            mode: 'accessibility_armed',
            message: 'Verifying recipient & message before clicking Send.',
          });
        },
        openExternal: () => false,
      },
    },
  );
  assert.equal(handedOff.ok, true);
  assert.equal(handedOff.status, 'send_handed_off');
  assert.equal(handedOff.dispatchResult?.mode, 'accessibility_armed');
  assert.equal(handedOff.dispatchResult?.autoSent, false); // Never fake sent_verified prematurely!
  const sentJson = JSON.parse(capturedPayload) as { action: string; params: Record<string, unknown> };
  assert.equal(sentJson.action, 'draft_message');
  assert.equal(sentJson.params.recipient, 'Ananya');
  assert.equal(sentJson.params.autoSend, true);
  assert.ok(typeof sentJson.params.idempotencyKey === 'string');

  // 7. Native nav event parser rejects malformed statuses
  assert.equal(parseWaNavEventDetail({ ok: true, status: 'bogus_status' }), null);
  const validNav = parseWaNavEventDetail({
    ok: true,
    status: 'navigated',
    query: 'Ananya',
    message: 'Verified and opened chat with Ananya.',
  });
  assert.equal(validNav?.ok, true);
  assert.equal(validNav?.status, 'navigated');
});

test('Phase 03.2: Java Accessibility search/nav extensions preserve Path A RemoteInput and Path B Send Engine', () => {
  const adapter = readJava('WhatsAppAccessibilityAdapter.java');
  assert.match(adapter, /findSearchButtonNode/);
  assert.match(adapter, /findSearchInputNode/);
  assert.match(adapter, /extractMatchingConversationRows/);
  assert.match(adapter, /isLoadingIndicatorVisible/);
  assert.match(adapter, /verifyHeaderMatchesRecipient/);
  assert.match(adapter, /isSensitiveInputNode/);
  assert.doesNotMatch(adapter, /dispatchGesture|GestureDescription/);

  const service = readJava('JarvisAccessibilityService.java');
  assert.match(service, /startWhatsAppChatSearch/);
  assert.match(service, /startWhatsAppChatNavigation/);
  assert.match(service, /WhatsAppNavListener/);
  assert.match(service, /armWhatsAppAutoSend\(\s*String\s+expectedRecipient/);

  const executor = readJava('AppActionExecutor.java');
  assert.match(executor, /case "search_chats":/);
  assert.match(executor, /case "open_chat":/);
  assert.match(executor, /case "draft_message":/);

  const mainActivity = readJava('MainActivity.java');
  assert.match(mainActivity, /jarvis-whatsapp-nav-result/);
  assert.match(mainActivity, /jarvis-whatsapp-send-result/);

  const notif = readJava('JarvisNotificationListenerService.java');
  assert.match(notif, /RemoteInput/);
  assert.doesNotMatch(notif, /WhatsAppAccessibilityAdapter/);
});
