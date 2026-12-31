import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { JarvisContact } from '../types/jarvis';
import type { ExcludedChatsConfig } from './jarvisV2Engine';
import type { WaMediaItem, WaThreadRecord } from './whatsappMode';
import {
  WHATSAPP_MEDIA_FUNCTIONS,
  detectMediaMimeType,
  generateMediaShareIdempotencyKey,
  getMediaShareCapabilities,
  parseMediaShareEventDetail,
  parseWhatsAppMediaCommand,
  resolveBatchMimeType,
  resolvePreferredWhatsAppPackage,
  runWhatsAppMediaSharePipeline,
  validateAndPrepareMediaBatch,
  validateMediaShareUri,
} from './whatsappMediaShare';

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
    lastMessage: 'Kal milte hai',
    timeLabel: '10:00 AM',
    timestampMs: 1_700_000_000_000,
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
    lastMessage: 'Reached safely',
    timeLabel: '9:30 AM',
    timestampMs: 1_699_999_000_000,
    unreadCount: 0,
    messages: [],
  },
  {
    id: 't-dev',
    contactName: 'Dev Team',
    phone: '',
    initials: 'DT',
    avatarBg: '#2563eb',
    kind: 'group',
    onlineStatus: '4 participants',
    lastMessage: 'Build green!',
    timeLabel: '11:00 AM',
    timestampMs: 1_700_001_000_000,
    unreadCount: 1,
    messages: [],
  },
];

const PHOTO_ITEM: WaMediaItem = {
  id: 'm-photo-1',
  kind: 'photo',
  title: 'Sunset.jpg',
  url: 'content://media/picker/0/com.android.providers.media.photopicker/media/101.jpg',
  folder: 'Camera',
  createdAtMs: 1_700_002_000_000,
  timeLabel: '11:10 AM',
};

const PHOTO_ITEM_2: WaMediaItem = {
  id: 'm-photo-2',
  kind: 'photo',
  title: 'Notes.png',
  url: 'content://media/picker/0/com.android.providers.media.photopicker/media/102.png',
  folder: 'Screenshots',
  createdAtMs: 1_700_002_005_000,
  timeLabel: '11:11 AM',
};

const VIDEO_ITEM: WaMediaItem = {
  id: 'm-video-1',
  kind: 'video',
  title: 'Demo.mp4',
  url: 'content://media/picker/0/com.android.providers.media.photopicker/media/201.mp4',
  folder: 'Camera',
  durationSec: 12,
  createdAtMs: 1_700_002_010_000,
  timeLabel: '11:12 AM',
};

const EMPTY_SHIELD: ExcludedChatsConfig = {
  excludedChatSenders: [],
  excludedChatIds: [],
};

test('exposes all 8 Phase 03.3 Function Registry descriptors', () => {
  const names = WHATSAPP_MEDIA_FUNCTIONS.map((f) => f.name);
  assert.deepEqual(names, [
    'whatsapp.open_camera',
    'whatsapp.capture_photo',
    'whatsapp.record_video',
    'whatsapp.open_album',
    'whatsapp.select_media',
    'whatsapp.prepare_media_share',
    'whatsapp.share_media',
    'whatsapp.verify_media_share',
  ]);
  const shareSpec = WHATSAPP_MEDIA_FUNCTIONS.find((f) => f.name === 'whatsapp.share_media');
  assert.equal(shareSpec?.riskTier, 'CONFIRM');
});

test('capabilities honestly declare HD & View Once are preview-only in native intents', () => {
  const caps = getMediaShareCapabilities();
  assert.equal(caps.hdToggleSupportedInNativeShare, false);
  assert.equal(caps.viewOnceSupportedInNativeShare, false);
  assert.match(caps.note, /WhatsApp/i);
});

test('detects MIME types and resolves single, homogeneous, and mixed batch MIME types', () => {
  assert.equal(detectMediaMimeType('content://media/101.jpg', 'photo'), 'image/jpeg');
  assert.equal(detectMediaMimeType('content://media/102.png', 'photo'), 'image/png');
  assert.equal(detectMediaMimeType('content://media/201.mp4', 'video'), 'video/mp4');
  assert.equal(detectMediaMimeType('data:image/webp;base64,AAAA', 'photo'), 'image/webp');
  assert.equal(detectMediaMimeType('content://media/noext', 'video'), 'video/mp4');

  const photoOnly = validateAndPrepareMediaBatch([PHOTO_ITEM]);
  assert.equal(photoOnly.ok, true);
  assert.equal(photoOnly.batchMimeType, 'image/jpeg');
  assert.equal(photoOnly.allNativeShareable, true);

  const twoDifferentPhotos = validateAndPrepareMediaBatch([PHOTO_ITEM, PHOTO_ITEM_2]);
  assert.equal(twoDifferentPhotos.ok, true);
  assert.equal(twoDifferentPhotos.batchMimeType, 'image/*');

  const mixed = validateAndPrepareMediaBatch([PHOTO_ITEM, VIDEO_ITEM]);
  assert.equal(mixed.ok, true);
  assert.equal(mixed.batchMimeType, '*/*');

  const empty = validateAndPrepareMediaBatch([]);
  assert.equal(empty.ok, false);
});

test('validates URIs strictly and rejects traversal, null bytes, empty, and malformed payloads', () => {
  assert.equal(validateMediaShareUri('content://media/picker/123').valid, true);
  assert.equal(validateMediaShareUri('content://media/picker/123').isNativeShareable, true);
  assert.equal(validateMediaShareUri('data:image/jpeg;base64,/9j/4AAQ').valid, true);
  assert.equal(validateMediaShareUri('blob:http://localhost:3000/abc').valid, true);
  assert.equal(validateMediaShareUri('blob:http://localhost:3000/abc').isNativeShareable, false);
  assert.equal(validateMediaShareUri('/wa-media/sample.jpg').isNativeShareable, false);

  assert.equal(validateMediaShareUri('').valid, false);
  assert.equal(validateMediaShareUri('content://media/../secret').valid, false);
  assert.equal(validateMediaShareUri('content://media/123\0.jpg').valid, false);
  assert.equal(validateMediaShareUri('content://bad uri with spaces').valid, false);
  assert.equal(validateMediaShareUri('data:text/html;base64,PGh0bWw+').valid, false);
  assert.equal(validateMediaShareUri('javascript:alert(1)').valid, false);
});

test('parses all 6 required Hindi/Hinglish/English natural-language media commands', () => {
  const c1 = parseWhatsAppMediaCommand('Rohit ko ye photo bhejo.');
  assert.equal(c1.kind, 'SHARE_MEDIA');
  if (c1.kind === 'SHARE_MEDIA') {
    assert.equal(c1.recipientQuery, 'Rohit');
    assert.equal(c1.mediaRef, 'selected');
  }

  const c2 = parseWhatsAppMediaCommand('WhatsApp camera kholo.');
  assert.equal(c2.kind, 'OPEN_CAMERA');
  if (c2.kind === 'OPEN_CAMERA') {
    assert.equal(c2.mode, 'standard');
    assert.equal(c2.mediaKind, 'photo');
  }

  const c3 = parseWhatsAppMediaCommand('Gallery open karo.');
  assert.equal(c3.kind, 'OPEN_ALBUM');

  const c4 = parseWhatsAppMediaCommand('Last photo Papa ko bhejo.');
  assert.equal(c4.kind, 'SHARE_MEDIA');
  if (c4.kind === 'SHARE_MEDIA') {
    assert.equal(c4.mediaRef, 'last_photo');
    assert.equal(c4.recipientQuery, 'Papa');
  }

  const c5 = parseWhatsAppMediaCommand('Ye video Dev Team group mein share karo.');
  assert.equal(c5.kind, 'SHARE_MEDIA');
  if (c5.kind === 'SHARE_MEDIA') {
    assert.equal(c5.mediaRef, 'current_video');
    assert.equal(c5.recipientQuery, 'Dev Team group');
    assert.equal(c5.isGroupHint, true);
  }

  const c6 = parseWhatsAppMediaCommand('Is photo ke saath ye caption bhejo: Sunset vibes');
  assert.equal(c6.kind, 'ATTACH_CAPTION');
  if (c6.kind === 'ATTACH_CAPTION') {
    assert.equal(c6.caption, 'Sunset vibes');
  }

  const c7 = parseWhatsAppMediaCommand('Open AR camera');
  assert.equal(c7.kind, 'OPEN_CAMERA');
  if (c7.kind === 'OPEN_CAMERA') assert.equal(c7.mode, 'ar');

  const c8 = parseWhatsAppMediaCommand('What is the weather tomorrow?');
  assert.equal(c8.kind, 'UNKNOWN');
});

test('pipeline enforces mandatory preview confirmation gate and never fakes HD/ViewOnce/delivery', async () => {
  const res = await runWhatsAppMediaSharePipeline(
    {
      rawCommand: 'Rohit ko ye photo bhejo.',
      recipientQuery: 'Rohit',
      items: [PHOTO_ITEM],
      caption: 'Hello!',
      isHd: true,
      viewOnce: true,
      contacts: CONTACTS,
      threads: THREADS,
      userConfirmed: false,
    },
    { excludedChats: EMPTY_SHIELD, idempotencyCache: new Map() },
  );

  assert.equal(res.ok, true);
  assert.equal(res.status, 'preview_required');
  assert.equal(res.requiresUserConfirmation, true);
  assert.equal(res.verifiedRecipient?.name, 'Rohit Sharma');
  assert.equal(res.hdConfirmedByWhatsApp, false);
  assert.equal(res.viewOnceConfirmedByWhatsApp, false);
  assert.equal(res.deliveredConfirmed, false);
});

test('pipeline handles picker cancellation, permission denied, abort, and WhatsApp unavailable', async () => {
  const cancelledPicker = await runWhatsAppMediaSharePipeline({
    rawCommand: 'Rohit ko ye photo bhejo.',
    recipientQuery: 'Rohit',
    items: [PHOTO_ITEM],
    contacts: CONTACTS,
    threads: THREADS,
    userConfirmed: true,
    pickerCancelled: true,
  });
  assert.equal(cancelledPicker.ok, false);
  assert.equal(cancelledPicker.status, 'picker_cancelled');

  const permDenied = await runWhatsAppMediaSharePipeline({
    rawCommand: 'Rohit ko ye photo bhejo.',
    recipientQuery: 'Rohit',
    items: [PHOTO_ITEM],
    contacts: CONTACTS,
    threads: THREADS,
    userConfirmed: true,
    permissionDenied: true,
  });
  assert.equal(permDenied.ok, false);
  assert.equal(permDenied.status, 'permission_denied');

  const controller = new AbortController();
  controller.abort();
  const aborted = await runWhatsAppMediaSharePipeline({
    rawCommand: 'Rohit ko ye photo bhejo.',
    recipientQuery: 'Rohit',
    items: [PHOTO_ITEM],
    contacts: CONTACTS,
    threads: THREADS,
    userConfirmed: true,
    signal: controller.signal,
  });
  assert.equal(aborted.ok, false);
  assert.equal(aborted.status, 'cancelled');

  const waMissing = await runWhatsAppMediaSharePipeline(
    {
      rawCommand: 'Rohit ko ye photo bhejo.',
      recipientQuery: 'Rohit',
      items: [PHOTO_ITEM],
      contacts: CONTACTS,
      threads: THREADS,
      userConfirmed: true,
    },
    { isWhatsAppInstalled: () => false },
  );
  assert.equal(waMissing.ok, false);
  assert.equal(waMissing.status, 'whatsapp_unavailable');
});

test('pipeline handles ambiguous recipients, recipient mismatch, invalid URI, and Privacy Shield', async () => {
  const ambig = await runWhatsAppMediaSharePipeline({
    rawCommand: 'Ankit ko ye photo bhejo.',
    recipientQuery: 'Ankit',
    items: [PHOTO_ITEM],
    contacts: CONTACTS,
    threads: THREADS,
    userConfirmed: true,
  });
  assert.equal(ambig.ok, false);
  assert.equal(ambig.status, 'recipient_ambiguous');

  const mismatch = await runWhatsAppMediaSharePipeline({
    rawCommand: 'Rohit ko ye photo bhejo.',
    recipientQuery: 'Rohit',
    selectedCandidateId: 'non-existent-id',
    items: [PHOTO_ITEM],
    contacts: CONTACTS,
    threads: THREADS,
    userConfirmed: true,
  });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.status, 'recipient_mismatch');

  const invalidUri = await runWhatsAppMediaSharePipeline({
    rawCommand: 'Rohit ko ye photo bhejo.',
    recipientQuery: 'Rohit',
    items: [{ ...PHOTO_ITEM, url: 'content://media/../etc/passwd' }],
    contacts: CONTACTS,
    threads: THREADS,
    userConfirmed: true,
  });
  assert.equal(invalidUri.ok, false);
  assert.equal(invalidUri.status, 'invalid_uri');

  const shieldBlocked = await runWhatsAppMediaSharePipeline(
    {
      rawCommand: 'Papa ko ye photo bhejo.',
      recipientQuery: 'Papa',
      items: [PHOTO_ITEM],
      contacts: CONTACTS,
      threads: THREADS,
      userConfirmed: true,
    },
    {
      excludedChats: { excludedChatSenders: ['Papa'], excludedChatIds: [] },
      idempotencyCache: new Map(),
    },
  );
  assert.equal(shieldBlocked.ok, false);
  assert.equal(shieldBlocked.status, 'privacy_blocked');
});

test('pipeline dispatches WhatsApp Business (w4b), blocks duplicates, and reports EXPIRED_URI honestly', async () => {
  const cache = new Map<string, number>();
  const capturedPayloads: string[] = [];
  const fixedNow = 1_700_005_000_000;
  const fixedKey = generateMediaShareIdempotencyKey('Rohit Sharma', [PHOTO_ITEM.id, VIDEO_ITEM.id], 'Trip', 123);

  assert.equal(
    resolvePreferredWhatsAppPackage('com.whatsapp.w4b', ['com.whatsapp', 'com.whatsapp.w4b']),
    'com.whatsapp.w4b',
  );
  assert.equal(resolvePreferredWhatsAppPackage('com.whatsapp', ['com.whatsapp.w4b']), 'com.whatsapp.w4b');
  assert.equal(resolvePreferredWhatsAppPackage('com.whatsapp', []), null);

  const first = await runWhatsAppMediaSharePipeline(
    {
      rawCommand: 'Rohit ko ye photo bhejo.',
      recipientQuery: 'Rohit',
      items: [PHOTO_ITEM, VIDEO_ITEM],
      caption: 'Trip',
      targetPackage: 'com.whatsapp.w4b',
      idempotencyKey: fixedKey,
      contacts: CONTACTS,
      threads: THREADS,
      userConfirmed: true,
    },
    {
      installedPackages: ['com.whatsapp.w4b'],
      idempotencyCache: cache,
      now: () => fixedNow,
      isNativeAvailable: () => true,
      executeNative: (payloadJson) => {
        capturedPayloads.push(payloadJson);
        return JSON.stringify({
          ok: true,
          status: 'MEDIA_INTENT_OPENED',
          mode: 'native_media_share',
          message: 'Opened WhatsApp Business share sheet for Rohit Sharma (2 item(s)) — confirm send inside WhatsApp.',
        });
      },
    },
  );

  assert.equal(first.ok, true);
  assert.equal(first.status, 'media_intent_opened');
  assert.equal(first.targetPackage, 'com.whatsapp.w4b');
  assert.equal(first.batchMimeType, '*/*');
  assert.equal(first.deliveredConfirmed, false);
  assert.equal(capturedPayloads.length, 1);
  const parsedPayload = JSON.parse(capturedPayloads[0]);
  assert.equal(parsedPayload.action, 'share_media');
  assert.equal(parsedPayload.params.targetPackage, 'com.whatsapp.w4b');
  assert.equal(parsedPayload.params.idempotencyKey, fixedKey);
  assert.equal(parsedPayload.params.mediaItems.length, 2);

  // Duplicate retry within TTL must be blocked safely
  const second = await runWhatsAppMediaSharePipeline(
    {
      rawCommand: 'Rohit ko ye photo bhejo.',
      recipientQuery: 'Rohit',
      items: [PHOTO_ITEM, VIDEO_ITEM],
      caption: 'Trip',
      targetPackage: 'com.whatsapp.w4b',
      idempotencyKey: fixedKey,
      contacts: CONTACTS,
      threads: THREADS,
      userConfirmed: true,
    },
    {
      installedPackages: ['com.whatsapp.w4b'],
      idempotencyCache: cache,
      now: () => fixedNow + 5_000,
      isNativeAvailable: () => true,
      executeNative: () => {
        throw new Error('Should not invoke native bridge on duplicate');
      },
    },
  );
  assert.equal(second.ok, false);
  assert.equal(second.status, 'duplicate_blocked');

  // Expired URI reported by Android ContentResolver probe
  const expired = await runWhatsAppMediaSharePipeline(
    {
      rawCommand: 'Papa ko ye photo bhejo.',
      recipientQuery: 'Papa',
      items: [PHOTO_ITEM],
      contacts: CONTACTS,
      threads: THREADS,
      userConfirmed: true,
    },
    {
      idempotencyCache: new Map(),
      isNativeAvailable: () => true,
      executeNative: () =>
        JSON.stringify({
          ok: false,
          status: 'EXPIRED_URI',
          message: 'Selected media URI is no longer readable — please pick the file again.',
        }),
    },
  );
  assert.equal(expired.ok, false);
  assert.equal(expired.status, 'expired_uri');
});

test('parses jarvis-whatsapp-media-result events strictly', () => {
  assert.equal(parseMediaShareEventDetail(null), null);
  assert.equal(parseMediaShareEventDetail({ status: 'bogus_status', ok: true }), null);

  const okEvent = parseMediaShareEventDetail({
    ok: true,
    status: 'media_intent_opened',
    message: 'Opened WhatsApp share sheet.',
    itemCount: 2,
    targetPackage: 'com.whatsapp.w4b',
    idempotencyKey: 'wamedia-1',
    recipient: 'Rohit Sharma',
    timestampMs: 1234,
  });
  assert.equal(okEvent?.ok, true);
  assert.equal(okEvent?.targetPackage, 'com.whatsapp.w4b');
  assert.equal(okEvent?.itemCount, 2);

  // Error statuses can never coerce ok=true
  const forcedFail = parseMediaShareEventDetail({
    ok: true,
    status: 'expired_uri',
    message: 'Expired URI',
  });
  assert.equal(forcedFail?.ok, false);
});

test('static Java contract verification preserves Phase 03.1/03.2 and hardens Phase 03.3 share_media', () => {
  const executorPath = path.resolve(
    'android/app/src/main/java/com/jarvis/assistant/AppActionExecutor.java',
  );
  const notifPath = path.resolve(
    'android/app/src/main/java/com/jarvis/assistant/JarvisNotificationListenerService.java',
  );
  const accessPath = path.resolve(
    'android/app/src/main/java/com/jarvis/assistant/JarvisAccessibilityService.java',
  );

  const executorSrc = fs.readFileSync(executorPath, 'utf8');
  assert.match(executorSrc, /import android\.content\.ClipData;/);
  assert.match(executorSrc, /MEDIA_MAX_BASE64_CHARS/);
  assert.match(executorSrc, /isDuplicateMediaKey/);
  assert.match(executorSrc, /isContentUriReadable/);
  assert.match(executorSrc, /EXPIRED_URI/);
  assert.match(executorSrc, /targetPackage/);
  assert.match(executorSrc, /com\.whatsapp\.w4b/);
  assert.match(executorSrc, /setClipData/);
  assert.match(executorSrc, /FLAG_GRANT_READ_URI_PERMISSION/);
  assert.match(executorSrc, /contains\("\.\."\)/);

  // Confirm Path A (RemoteInput) and Path B (armWhatsAppAutoSend) are intact
  const notifSrc = fs.readFileSync(notifPath, 'utf8');
  assert.match(notifSrc, /RemoteInput/);
  const accessSrc = fs.readFileSync(accessPath, 'utf8');
  assert.match(accessSrc, /armWhatsAppAutoSend/);
  assert.match(accessSrc, /isSensitiveInputNode/);
});
