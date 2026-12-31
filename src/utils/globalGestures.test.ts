import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyGlobalGesture,
  computeRightNowSuggestion,
  isLeftEdgeStart,
  resolveDeckSwipeTransition,
  stepDeckPage,
} from './globalGestures';
import {
  SEED_DEMO_CONTACT_IDS,
  buildSeedWhatsAppThreads,
  buildWhatsAppDirectUrl,
  clearDemoWaContactsAndThreads,
  deletePersistentWaContact,
  isWaDemoContactsCleared,
  loadPersistentWaContacts,
  loadWaThreads,
  normalizeIndianPhone,
  resolveDirectRecipientInput,
  WA_USER_CONTACTS_STORAGE_KEY,
} from './whatsappMode';
import type { WaStorageLike } from './whatsappAutomation';
import type { JarvisContact } from '../types/jarvis';

function createMemoryStorage(): WaStorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (k) => (data.has(k) ? data.get(k)! : null),
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  };
}

test('left-edge detection & conflict-free global gesture classification', () => {
  assert.equal(isLeftEdgeStart(0), true);
  assert.equal(isLeftEdgeStart(28), true);
  assert.equal(isLeftEdgeStart(29), false);

  // 1) Left-edge swipe right -> Side Menu Drawer
  assert.deepEqual(
    classifyGlobalGesture(
      { startX: 16, startY: 320, viewportHeight: 800, activeDrawer: 'none' },
      84,
      10,
      200,
    ),
    { kind: 'left_edge_menu', direction: 'right' },
  );

  // 2) Swipe down from top / scrollTop === 0 -> Control Shade
  assert.deepEqual(
    classifyGlobalGesture(
      { startX: 180, startY: 160, viewportHeight: 800, activeDrawer: 'none' },
      6,
      90,
      220,
      { scrollTop: 0, scrollHeight: 1600, clientHeight: 800 },
    ),
    { kind: 'top_control_shade', direction: 'down' },
  );

  // Swipe down while page is already scrolled down -> ignored (never hijack scrolling!)
  assert.deepEqual(
    classifyGlobalGesture(
      { startX: 180, startY: 160, viewportHeight: 800, activeDrawer: 'none' },
      4,
      96,
      220,
      { scrollTop: 240, scrollHeight: 1600, clientHeight: 800 },
    ),
    { kind: 'ignore' },
  );

  // 3) Swipe up at bottom / bottom handle -> App Center Drawer
  assert.deepEqual(
    classifyGlobalGesture(
      { startX: 180, startY: 770, viewportHeight: 800, startedInBottomHandle: true, activeDrawer: 'none' },
      4,
      -90,
      210,
      { scrollTop: 100, scrollHeight: 1600, clientHeight: 800 },
    ),
    { kind: 'bottom_app_center', direction: 'up' },
  );

  // Swipe up in middle of scrollable area -> ignored
  assert.deepEqual(
    classifyGlobalGesture(
      { startX: 180, startY: 400, viewportHeight: 800, activeDrawer: 'none' },
      2,
      -90,
      210,
      { scrollTop: 150, scrollHeight: 1600, clientHeight: 800 },
    ),
    { kind: 'ignore' },
  );

  // 4) Center horizontal swipe -> 3-page Mode Deck
  assert.deepEqual(
    classifyGlobalGesture(
      { startX: 190, startY: 400, viewportHeight: 800, activeDrawer: 'none' },
      -95,
      8,
      200,
    ),
    { kind: 'center_horizontal_deck', direction: 'left' },
  );

  // 5) Opposite swipe closes active drawer
  assert.deepEqual(
    classifyGlobalGesture(
      { startX: 180, startY: 500, viewportHeight: 800, activeDrawer: 'control_shade' },
      0,
      -90,
      180,
    ),
    { kind: 'close_active_drawer', direction: 'up' },
  );

  // 6) Modal / blocked element suppresses global gestures
  assert.deepEqual(
    classifyGlobalGesture(
      { startX: 12, startY: 200, viewportHeight: 800, targetBlocked: true },
      90,
      0,
      150,
    ),
    { kind: 'ignore' },
  );
});

test('3-page Mode Deck wraps cleanly across ai <-> whatsapp <-> study', () => {
  assert.equal(stepDeckPage('ai', 'next'), 'whatsapp');
  assert.equal(stepDeckPage('whatsapp', 'next'), 'study');
  assert.equal(stepDeckPage('study', 'next'), 'ai');
  assert.equal(stepDeckPage('ai', 'prev'), 'study');

  assert.equal(resolveDeckSwipeTransition('whatsapp', -90, 200), 'study');
  assert.equal(resolveDeckSwipeTransition('whatsapp', 90, 200), 'ai');
  assert.equal(resolveDeckSwipeTransition('whatsapp', 20, 400), null);
});

test('Right Now Smart Suggestion prioritizes active timetable, upcoming slot, then tasks', () => {
  const activeSuggestion = computeRightNowSuggestion({
    now: new Date(2026, 0, 1, 10, 15, 0),
    scheduledTasks: [
      {
        id: 'st-1',
        title: 'DSA Graphs Revision',
        difficulty: 'medium',
        startTimeHHMM: '10:00',
        endTimeHHMM: '11:30',
        estimatedMinutes: 90,
        dateKey: '2026-01-01',
        subtasks: [],
        focusLockEnabled: true,
        blockedApps: ['youtube_shorts'],
        status: 'planned',
        proofStatus: 'none',
        createdAtIso: new Date().toISOString(),
      },
    ],
    tasks: [],
    routines: [],
  });
  assert.equal(activeSuggestion.title, 'DSA Graphs Revision');
  assert.equal(activeSuggestion.targetPage, 'study');

  const taskSuggestion = computeRightNowSuggestion({
    now: new Date(2026, 0, 1, 15, 0, 0),
    scheduledTasks: [],
    routines: [],
    tasks: [
      {
        id: 't1',
        text: 'Submit System Design Assignment',
        completed: false,
        priority: 'high',
        dueLabel: 'Today · 5:00 PM',
        createdAt: new Date().toISOString(),
      },
    ],
  });
  assert.equal(taskSuggestion.title, 'Submit System Design Assignment');
});

test('WhatsApp phone normalization, direct api.whatsapp.com/send URLs, and contact deletion reload persistence', () => {
  // 10-digit Indian phone auto-normalizes with +91
  const tenDigit = normalizeIndianPhone('9876543210');
  assert.equal(tenDigit.isPhone, true);
  assert.equal(tenDigit.e164, '+919876543210');
  assert.equal(tenDigit.digits, '919876543210');

  // Direct WhatsApp URL builders
  assert.equal(
    buildWhatsAppDirectUrl('+919876543210', 'Hello Kabir'),
    'https://api.whatsapp.com/send?phone=919876543210&text=Hello%20Kabir',
  );
  assert.equal(
    buildWhatsAppDirectUrl('', 'Hey there'),
    'https://api.whatsapp.com/send?text=Hey%20there',
  );

  // Direct recipient resolver handles raw phone, saved contact, and unsaved name
  const seedContacts: JarvisContact[] = [
    {
      id: 'contact-mom',
      name: 'Mom',
      phone: '+919811223344',
      whatsappAvailable: true,
      favorite: true,
      createdAt: new Date().toISOString(),
    },
  ];
  const seedThreads = buildSeedWhatsAppThreads();

  const rawPhoneRes = resolveDirectRecipientInput('9123456789', seedThreads, seedContacts);
  assert.equal(rawPhoneRes?.kind, 'phone');
  if (rawPhoneRes?.kind === 'phone') {
    assert.equal(rawPhoneRes.phone, '+919123456789');
  }

  const savedRes = resolveDirectRecipientInput('Mom', seedThreads, seedContacts);
  assert.equal(savedRes?.kind, 'saved');

  const unsavedRes = resolveDirectRecipientInput('Kabir', seedThreads, seedContacts);
  assert.equal(unsavedRes?.kind, 'unsaved_name');

  // Persistence migration drops generated local recipient records and never re-seeds demo contacts.
  const storage = createMemoryStorage();
  const initialContacts: JarvisContact[] = [
    ...seedContacts,
    {
      id: 'contact-rahul',
      name: 'Rahul Sharma',
      phone: '+919876543210',
      whatsappAvailable: true,
      favorite: true,
      createdAt: new Date().toISOString(),
    },
  ];

  const legacyContact: JarvisContact = {
    id: 'wa-contact-1700000000000-a1b2',
    name: 'Ananya',
    phone: '+919988776655',
    whatsappAvailable: true,
    favorite: false,
    createdAt: new Date().toISOString(),
  };
  const contactsWithLegacyRecipient = [...initialContacts, legacyContact];
  storage.setItem(WA_USER_CONTACTS_STORAGE_KEY, JSON.stringify(contactsWithLegacyRecipient));

  // Delete single demo contact
  const afterSingleDelete = deletePersistentWaContact(
    contactsWithLegacyRecipient,
    'contact-mom',
    storage,
  );
  assert.equal(afterSingleDelete.some((c) => c.id === 'contact-mom'), false);

  // Reload removes typed local recipient records and keeps deleted device contacts removed.
  const reloaded1 = loadPersistentWaContacts(initialContacts, storage);
  assert.equal(reloaded1.some((c) => c.id === 'contact-mom'), false);
  assert.equal(reloaded1.some((c) => c.name === 'Ananya'), false);

  // Clear all demo contacts & demo threads
  const cleared = clearDemoWaContactsAndThreads(reloaded1, seedThreads, storage);
  assert.equal(cleared.contacts.some((c) => SEED_DEMO_CONTACT_IDS.has(c.id)), false);
  assert.equal(cleared.contacts.some((c) => c.name === 'Ananya'), false);
  assert.equal(cleared.threads.length, 0);
  assert.equal(isWaDemoContactsCleared(storage), true);

  // Reload after clear -> demo contacts & demo threads do NOT reappear
  const reloadedAfterClearContacts = loadPersistentWaContacts(initialContacts, storage);
  const reloadedAfterClearThreads = loadWaThreads(seedThreads, storage);
  assert.equal(reloadedAfterClearContacts.some((c) => SEED_DEMO_CONTACT_IDS.has(c.id)), false);
  assert.equal(reloadedAfterClearContacts.some((c) => c.name === 'Ananya'), false);
  assert.equal(reloadedAfterClearThreads.length, 0);
});
