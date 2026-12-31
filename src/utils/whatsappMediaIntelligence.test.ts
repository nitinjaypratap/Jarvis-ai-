import assert from 'node:assert/strict';
import test from 'node:test';
import type { JarvisContact } from '../types/jarvis';
import type { ExcludedChatsConfig } from './jarvisV2Engine';
import type { WaMediaItem, WaThreadRecord } from './whatsappMode';
import {
  MEDIA_INTELLIGENCE_FUNCTIONS,
  attachMetadataToIndexEntry,
  categorizeMediaItem,
  clearMediaIndex,
  describeMediaItem,
  extractTextFromMediaItem,
  getMediaIntelligenceCapabilities,
  parseSmartMediaQuery,
  prepareMediaSearchForWhatsAppShare,
  refreshMediaIndex,
  searchSmartMedia,
} from './whatsappMediaIntelligence';

// Fixed reference timestamp: 2026-12-30 15:00:00 local time
const NOW = new Date(2026, 11, 30, 15, 0, 0).getTime();
const TODAY_EARLY = new Date(2026, 11, 30, 10, 30, 0).getTime();
const YESTERDAY = new Date(2026, 11, 29, 18, 0, 0).getTime();
const TWO_DAYS_AGO = new Date(2026, 11, 28, 12, 0, 0).getTime();
const LAST_WEEK = new Date(2026, 11, 20, 9, 0, 0).getTime();

const ITEMS: WaMediaItem[] = [
  {
    id: 'm-ar-today',
    title: 'City Balcony AR',
    url: 'content://media/picker/1.jpg',
    folder: 'AR Captures',
    kind: 'photo',
    isArCapture: true,
    createdAtMs: TODAY_EARLY,
    timeLabel: 'Today',
  },
  {
    id: 'm-scr-today',
    title: 'Route Map Screenshot',
    url: 'content://media/picker/2.png',
    folder: 'Screenshots',
    kind: 'photo',
    createdAtMs: TODAY_EARLY - 30 * 60_000,
    timeLabel: 'Today',
  },
  {
    id: 'm-doc-yday',
    title: 'Project Invoice PDF',
    url: 'content://media/picker/3.jpg',
    folder: 'Screenshots',
    kind: 'photo',
    createdAtMs: YESTERDAY,
    timeLabel: 'Yesterday',
  },
  {
    id: 'm-vid-yday',
    title: 'Rooftop Cafe Video',
    url: 'content://media/picker/4.mp4',
    folder: 'Camera',
    kind: 'video',
    durationSec: 18,
    createdAtMs: YESTERDAY - 3600_000,
    timeLabel: 'Yesterday',
  },
  {
    id: 'm-car-2d',
    title: 'Red Car Sunset',
    url: 'content://media/picker/5.jpg',
    folder: 'Camera',
    kind: 'photo',
    createdAtMs: TWO_DAYS_AGO,
    timeLabel: '2d ago',
  },
  {
    id: 'm-old',
    title: 'Old Receipt',
    url: 'content://media/picker/6.jpg',
    folder: 'Camera',
    kind: 'photo',
    createdAtMs: LAST_WEEK,
    timeLabel: 'Last week',
  },
];

const CONTACTS: JarvisContact[] = [
  {
    id: 'c-rohit',
    name: 'Rohit Sharma',
    phone: '+91 98765 43210',
    whatsappAvailable: true,
    favorite: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'c-papa',
    name: 'Papa',
    phone: '+91 98111 22334',
    whatsappAvailable: true,
    favorite: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'c-ankit-1',
    name: 'Ankit Verma',
    phone: '+91 98222 11001',
    whatsappAvailable: true,
    favorite: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'c-ankit-2',
    name: 'Ankit Gupta',
    phone: '+91 98222 11002',
    whatsappAvailable: true,
    favorite: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

const THREADS: WaThreadRecord[] = [
  {
    id: 't-rohit',
    contactId: 'c-rohit',
    contactName: 'Rohit Sharma',
    phone: '+91 98765 43210',
    initials: 'RS',
    avatarBg: '#00a884',
    kind: 'direct',
    onlineStatus: 'Online',
    lastMessage: 'Hello',
    timeLabel: '10:00 AM',
    timestampMs: TODAY_EARLY,
    unreadCount: 0,
    messages: [],
  },
  {
    id: 't-papa',
    contactId: 'c-papa',
    contactName: 'Papa',
    phone: '+91 98111 22334',
    initials: 'P',
    avatarBg: '#0f766e',
    kind: 'direct',
    onlineStatus: 'Last seen today',
    lastMessage: 'Ok',
    timeLabel: '9:00 AM',
    timestampMs: TODAY_EARLY,
    unreadCount: 0,
    messages: [],
  },
];

const EMPTY_SHIELD: ExcludedChatsConfig = { excludedChatSenders: [], excludedChatIds: [] };

function buildTestIndex() {
  const refreshed = refreshMediaIndex(ITEMS, { nowMs: NOW });
  let store = refreshed.store;
  store = attachMetadataToIndexEntry(
    store,
    'm-car-2d',
    { tags: ['car', 'sunset'], colors: ['red'], relatedContactHint: 'Rohit Sharma' },
    NOW,
  );
  return store;
}

test('exposes all 10 Phase 03.4 media intelligence function descriptors and honest capabilities', () => {
  const names = MEDIA_INTELLIGENCE_FUNCTIONS.map((f) => f.name);
  assert.deepEqual(names, [
    'media.search',
    'media.search_by_date',
    'media.search_by_visual_content',
    'media.get_recent',
    'media.get_metadata',
    'media.describe_image',
    'media.extract_text',
    'media.categorize',
    'media.refresh_index',
    'media.clear_index',
  ]);
  const caps = getMediaIntelligenceCapabilities();
  assert.equal(caps.metadataSearchSupported, true);
  assert.equal(caps.faceRecognitionSupported, false);
  assert.equal(caps.cloudVisionRequiresConsent, true);
  assert.equal(caps.ocrSupported, false);
});

test('categorizes media accurately into Photos, Videos, Screenshots, Documents, Camera, AR, and Recent', () => {
  const docCat = categorizeMediaItem(ITEMS[2], { nowMs: NOW });
  assert.equal(docCat.isDocument, true);
  assert.equal(docCat.primaryCategory, 'documents');
  assert.ok(docCat.categories.includes('screenshots'));
  assert.ok(docCat.categories.includes('documents'));

  const arCat = categorizeMediaItem(ITEMS[0], { nowMs: NOW });
  assert.equal(arCat.primaryCategory, 'ar');
  assert.ok(arCat.categories.includes('recent'));

  const vidCat = categorizeMediaItem(ITEMS[3], { nowMs: NOW });
  assert.equal(vidCat.primaryCategory, 'videos');
  assert.ok(vidCat.categories.includes('videos'));
  assert.ok(vidCat.categories.includes('camera'));
});

test('parses Hindi, Hinglish, and English natural-language media commands accurately', () => {
  const q1 = parseSmartMediaQuery('Kal Rohit ke saath wali photo dhundo.');
  assert.equal(q1.kind, 'SEARCH_MEDIA');
  if (q1.kind === 'SEARCH_MEDIA') {
    assert.equal(q1.dateFilter?.kind, 'yesterday');
    assert.equal(q1.contactHint, 'Rohit');
    assert.equal(q1.mediaKind, 'photo');
  }

  const q2 = parseSmartMediaQuery('Last screenshot dikhao.');
  assert.equal(q2.kind, 'SEARCH_MEDIA');
  if (q2.kind === 'SEARCH_MEDIA') {
    assert.equal(q2.category, 'screenshots');
    assert.equal(q2.limit, 1);
  }

  const q3 = parseSmartMediaQuery('Red car wali photo search karo.');
  assert.equal(q3.kind, 'SEARCH_MEDIA');
  if (q3.kind === 'SEARCH_MEDIA') {
    assert.ok(q3.colors.includes('red'));
    assert.ok(q3.keywords.includes('car'));
  }

  const q4 = parseSmartMediaQuery('Aaj ki photos dikhao.');
  assert.equal(q4.kind, 'SEARCH_MEDIA');
  if (q4.kind === 'SEARCH_MEDIA') {
    assert.equal(q4.dateFilter?.kind, 'today');
    assert.equal(q4.mediaKind, 'photo');
  }

  const q5 = parseSmartMediaQuery('Is photo mein kya hai?');
  assert.equal(q5.kind, 'DESCRIBE_IMAGE');

  const q6 = parseSmartMediaQuery('Kya ye document hai?');
  assert.equal(q6.kind, 'CHECK_DOCUMENT');

  const q7 = parseSmartMediaQuery('Is image mein likha kya hai?');
  assert.equal(q7.kind, 'EXTRACT_TEXT');

  const q8 = parseSmartMediaQuery('Last photo Papa ko bhejne ke liye prepare karo.');
  assert.equal(q8.kind, 'SEARCH_AND_PREPARE_SHARE');
  if (q8.kind === 'SEARCH_AND_PREPARE_SHARE') {
    assert.equal(q8.recipientQuery, 'Papa');
    assert.equal(q8.searchCriteria.limit, 1);
  }

  const q9 = parseSmartMediaQuery('Red car wali photo Papa ko share karni hai.');
  assert.equal(q9.kind, 'SEARCH_AND_PREPARE_SHARE');
  if (q9.kind === 'SEARCH_AND_PREPARE_SHARE') {
    assert.equal(q9.recipientQuery, 'Papa');
    assert.ok(q9.searchCriteria.colors.includes('red'));
  }
});

test('supports date-based search, recent search, screenshot filtering, and image/video filtering', async () => {
  const store = buildTestIndex();

  const todayPhotos = await searchSmartMedia('Aaj ki photos dikhao.', ITEMS, store, { now: () => NOW });
  assert.equal(todayPhotos.ok, true);
  assert.equal(todayPhotos.items.length, 2);
  assert.equal(todayPhotos.status, 'ambiguous_matches');

  const yesterdayVid = await searchSmartMedia('Kal wali video find karo.', ITEMS, store, { now: () => NOW });
  assert.equal(yesterdayVid.ok, true);
  assert.equal(yesterdayVid.items.length, 1);
  assert.equal(yesterdayVid.items[0].id, 'm-vid-yday');

  const lastScr = await searchSmartMedia('Last screenshot dikhao.', ITEMS, store, { now: () => NOW });
  assert.equal(lastScr.ok, true);
  assert.equal(lastScr.items.length, 1);
  assert.equal(lastScr.items[0].id, 'm-scr-today');

  const allVideos = await searchSmartMedia('videos', ITEMS, store, { kind: 'video', now: () => NOW });
  assert.equal(allVideos.items.length, 1);
  assert.equal(allVideos.items[0].kind, 'video');

  const redCar = await searchSmartMedia('Red car wali photo search karo.', ITEMS, store, { now: () => NOW });
  assert.equal(redCar.ok, true);
  assert.equal(redCar.items[0].id, 'm-car-2d');

  const contactHintSearch = await searchSmartMedia('Rohit ke saath wali photo dhundo.', ITEMS, store, {
    now: () => NOW,
  });
  assert.equal(contactHintSearch.ok, true);
  assert.equal(contactHintSearch.items[0].id, 'm-car-2d');
  assert.match(contactHintSearch.faceIdDisclaimer || '', /Face\/person recognition/i);
});

test('honestly reports visual search unavailable, OCR unavailable, and cloud AI consent gating', async () => {
  const store = buildTestIndex();

  const unseenObj = await searchSmartMedia('Blue elephant wali photo search karo.', ITEMS, store, {
    now: () => NOW,
  });
  assert.equal(unseenObj.ok, false);
  assert.equal(unseenObj.status, 'capability_unavailable');
  assert.match(unseenObj.visualCapabilityNote || '', /not available/i);

  const entry = store.entries.find((e) => e.id === 'm-scr-today')!;
  const metaDesc = await describeMediaItem(entry, 'Ismein kya hai?');
  assert.equal(metaDesc.ok, true);
  assert.equal(metaDesc.status, 'metadata_only');
  assert.match(metaDesc.answer, /Metadata only/i);

  const cloudBlocked = await describeMediaItem(entry, 'Describe', {
    visionProvider: {
      name: 'CloudVision',
      isCloud: true,
      describe: async () => ({ description: 'Should never run without consent' }),
    },
    cloudConsentGranted: false,
  });
  assert.equal(cloudBlocked.ok, false);
  assert.equal(cloudBlocked.status, 'consent_required');

  const ocrUnavailable = await extractTextFromMediaItem(entry);
  assert.equal(ocrUnavailable.ok, false);
  assert.equal(ocrUnavailable.status, 'capability_unavailable');

  const ocrCloudBlocked = await extractTextFromMediaItem(entry, {
    ocrProvider: {
      name: 'CloudOCR',
      isCloud: true,
      extractText: async () => 'secret',
    },
    cloudConsentGranted: false,
  });
  assert.equal(ocrCloudBlocked.ok, false);
  assert.equal(ocrCloudBlocked.status, 'consent_required');
});

test('handles permission denied, revoked URIs, empty results, cancellation, and timeout', async () => {
  const store = refreshMediaIndex(ITEMS, {
    nowMs: NOW,
    uriAccessibilityProbe: (item) => item.id !== 'm-scr-today',
  });
  assert.equal(store.revokedCount, 1);

  const permDenied = await searchSmartMedia('Last photo', ITEMS, store.store, {
    permissionDenied: true,
    now: () => NOW,
  });
  assert.equal(permDenied.ok, false);
  assert.equal(permDenied.status, 'permission_denied');

  const skipRevoked = await searchSmartMedia('Last screenshot dikhao.', ITEMS, store.store, {
    now: () => NOW,
  });
  assert.equal(skipRevoked.ok, true);
  assert.equal(skipRevoked.items[0].id, 'm-doc-yday');
  assert.equal(skipRevoked.skippedRevokedCount, 1);

  const allRevokedStore = refreshMediaIndex(ITEMS, {
    nowMs: NOW,
    uriAccessibilityProbe: (item) => item.folder !== 'Screenshots',
  });
  const emptyRevoked = await searchSmartMedia('Last screenshot dikhao.', ITEMS, allRevokedStore.store, {
    now: () => NOW,
  });
  assert.equal(emptyRevoked.ok, false);
  assert.equal(emptyRevoked.status, 'empty');
  assert.equal(emptyRevoked.skippedRevokedCount, 2);

  const revokedEntry = store.store.entries.find((e) => e.id === 'm-scr-today')!;
  const revokedDescribe = await describeMediaItem(revokedEntry, 'Describe');
  assert.equal(revokedDescribe.status, 'revoked_uri');

  const controller = new AbortController();
  controller.abort();
  const cancelled = await searchSmartMedia('photos', ITEMS, store.store, {
    signal: controller.signal,
    now: () => NOW,
  });
  assert.equal(cancelled.status, 'cancelled');

  let tick = 0;
  const timedOut = await searchSmartMedia('photos', ITEMS, store.store, {
    timeoutMs: 300,
    now: () => {
      tick += 400;
      return NOW + tick;
    },
  });
  assert.equal(timedOut.status, 'timeout');
});

test('refreshes, prunes stale items, respects Privacy Shield, and clears index', () => {
  const initial = buildTestIndex();
  assert.equal(initial.entries.length, ITEMS.length);

  // Privacy Shield strips excluded contact hint on refresh
  const shielded = refreshMediaIndex(ITEMS.slice(0, 5), {
    previousIndex: initial,
    excludedChats: { excludedChatSenders: ['Rohit Sharma'], excludedChatIds: [] },
    nowMs: NOW,
  });
  assert.equal(shielded.removedCount, 1);
  const carEntry = shielded.store.entries.find((e) => e.id === 'm-car-2d');
  assert.equal(carEntry?.relatedContactHint, undefined);

  const cleared = clearMediaIndex();
  assert.equal(cleared.entries.length, 0);
});

test('WhatsApp integration separates find from share, enforces ambiguous selection, recipient verification, Phase 03.3 preview gate, and duplicate blocking', async () => {
  const store = buildTestIndex();

  // Ambiguous multiple media matches must NOT auto-select
  const ambigMedia = await prepareMediaSearchForWhatsAppShare(
    {
      rawCommand: 'Aaj ki photo Papa ko bhejo.',
      items: ITEMS,
      contacts: CONTACTS,
      threads: THREADS,
    },
    store,
    { excludedChats: EMPTY_SHIELD, now: () => NOW },
  );
  assert.equal(ambigMedia.ok, false);
  assert.equal(ambigMedia.status, 'ambiguous_media');
  assert.equal(ambigMedia.mediaCandidates.length, 2);

  // Ambiguous recipient must stop and ask for recipient selection
  const ambigRecipient = await prepareMediaSearchForWhatsAppShare(
    {
      rawCommand: 'Red car wali photo Ankit ko share karni hai.',
      items: ITEMS,
      contacts: CONTACTS,
      threads: THREADS,
    },
    store,
    { excludedChats: EMPTY_SHIELD, now: () => NOW },
  );
  assert.equal(ambigRecipient.ok, false);
  assert.equal(ambigRecipient.status, 'recipient_ambiguous');

  // Privacy Shield blocks excluded recipient
  const shielded = await prepareMediaSearchForWhatsAppShare(
    {
      rawCommand: 'Red car wali photo Papa ko share karni hai.',
      items: ITEMS,
      contacts: CONTACTS,
      threads: THREADS,
    },
    store,
    { excludedChats: { excludedChatSenders: ['Papa'], excludedChatIds: [] }, now: () => NOW },
  );
  assert.equal(shielded.ok, false);
  assert.equal(shielded.status, 'privacy_blocked');

  // Unique match without confirmation MUST stop at preview_required (never auto-send!)
  const previewGate = await prepareMediaSearchForWhatsAppShare(
    {
      rawCommand: 'Red car wali photo Papa ko share karni hai.',
      items: ITEMS,
      contacts: CONTACTS,
      threads: THREADS,
      userConfirmed: false,
    },
    store,
    { excludedChats: EMPTY_SHIELD, idempotencyCache: new Map(), now: () => NOW },
  );
  assert.equal(previewGate.ok, true);
  assert.equal(previewGate.status, 'preview_required');
  assert.equal(previewGate.requiresUserConfirmation, true);
  assert.equal(previewGate.selectedMedia?.id, 'm-car-2d');
  assert.equal(previewGate.verifiedRecipient?.name, 'Papa');
  assert.equal(previewGate.hdConfirmedByWhatsApp, false);
  assert.equal(previewGate.viewOnceConfirmedByWhatsApp, false);
  assert.equal(previewGate.deliveredConfirmed, false);

  // Confirmed dispatch delegates to Phase 03.3 and blocks duplicate retry
  const cache = new Map<string, number>();
  const first = await prepareMediaSearchForWhatsAppShare(
    {
      rawCommand: 'Red car wali photo Papa ko share karni hai.',
      items: ITEMS,
      contacts: CONTACTS,
      threads: THREADS,
      userConfirmed: true,
    },
    store,
    {
      excludedChats: EMPTY_SHIELD,
      idempotencyCache: cache,
      now: () => NOW,
      isNativeAvailable: () => true,
      executeNative: () =>
        JSON.stringify({
          ok: true,
          status: 'MEDIA_INTENT_OPENED',
          mode: 'native_media_share',
          message: 'Opened WhatsApp share sheet for Papa.',
        }),
    },
  );
  assert.equal(first.ok, true);
  assert.equal(first.status, 'media_intent_opened');

  const dup = await prepareMediaSearchForWhatsAppShare(
    {
      rawCommand: 'Red car wali photo Papa ko share karni hai.',
      items: ITEMS,
      contacts: CONTACTS,
      threads: THREADS,
      userConfirmed: true,
    },
    store,
    {
      excludedChats: EMPTY_SHIELD,
      idempotencyCache: cache,
      now: () => NOW + 2_000,
      isNativeAvailable: () => true,
      executeNative: () => {
        throw new Error('Should not dispatch duplicate');
      },
    },
  );
  assert.equal(dup.ok, false);
  assert.equal(dup.status, 'duplicate_blocked');
});
