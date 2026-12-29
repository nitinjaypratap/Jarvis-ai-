import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createWhatsAppPendingQueue, WA_UNDO_WINDOW_MS } from './whatsappAutomation';
import {
  buildMediaMessagePayload,
  filterAlbumItemsByFolder,
  getSelectionBadgeNumber,
  removePreviewItemAt,
  reorderPreviewItems,
  resolveCameraErrorState,
  toggleAlbumSelection,
} from './whatsappMedia';
import type { WaMediaItem } from './whatsappMode';

const SAMPLE_MEDIA: WaMediaItem[] = [
  {
    id: 'm_cam_1',
    title: 'Sunset Road',
    url: '/wa-media/a.jpg',
    folder: 'Camera',
    kind: 'photo',
    createdAtMs: 1000,
    timeLabel: 'Now',
  },
  {
    id: 'm_ar_1',
    title: 'HUD Reticle',
    url: '/wa-media/b.jpg',
    folder: 'AR Captures',
    kind: 'photo',
    isArCapture: true,
    createdAtMs: 2000,
    timeLabel: '2m ago',
  },
  {
    id: 'm_ss_1',
    title: 'Deploy Log',
    url: '/wa-media/c.jpg',
    folder: 'Screenshots',
    kind: 'photo',
    createdAtMs: 3000,
    timeLabel: '5m ago',
  },
  {
    id: 'm_vid_1',
    title: 'Demo Clip',
    url: '/wa-media/d.mp4',
    folder: 'Camera',
    kind: 'video',
    durationSec: 9,
    createdAtMs: 4000,
    timeLabel: '8m ago',
  },
];

test('filterAlbumItemsByFolder filters All, Camera, AR Captures, and Screenshots accurately', () => {
  assert.equal(filterAlbumItemsByFolder(SAMPLE_MEDIA, 'All').length, 4);
  assert.deepEqual(
    filterAlbumItemsByFolder(SAMPLE_MEDIA, 'Camera').map((i) => i.id),
    ['m_cam_1', 'm_vid_1'],
  );
  assert.deepEqual(
    filterAlbumItemsByFolder(SAMPLE_MEDIA, 'AR Captures').map((i) => i.id),
    ['m_ar_1'],
  );
  assert.deepEqual(
    filterAlbumItemsByFolder(SAMPLE_MEDIA, 'Screenshots').map((i) => i.id),
    ['m_ss_1'],
  );
});

test('multi-select ordered badge numbering toggles and re-indexes remaining badges cleanly', () => {
  let sel: string[] = [];
  sel = toggleAlbumSelection(sel, 'm_cam_1');
  sel = toggleAlbumSelection(sel, 'm_ar_1');
  sel = toggleAlbumSelection(sel, 'm_ss_1');

  assert.equal(getSelectionBadgeNumber(sel, 'm_cam_1'), 1);
  assert.equal(getSelectionBadgeNumber(sel, 'm_ar_1'), 2);
  assert.equal(getSelectionBadgeNumber(sel, 'm_ss_1'), 3);
  assert.equal(getSelectionBadgeNumber(sel, 'm_vid_1'), null);

  // Removing middle item shifts badge 3 -> 2
  sel = toggleAlbumSelection(sel, 'm_ar_1');
  assert.equal(getSelectionBadgeNumber(sel, 'm_cam_1'), 1);
  assert.equal(getSelectionBadgeNumber(sel, 'm_ar_1'), null);
  assert.equal(getSelectionBadgeNumber(sel, 'm_ss_1'), 2);
});

test('Send Preview reorder/remove and metadata propagation preserve HD, View Once, AR HUD, and caption', () => {
  const reordered = reorderPreviewItems(SAMPLE_MEDIA.slice(0, 3), 0, 2);
  assert.deepEqual(
    reordered.map((i) => i.id),
    ['m_ar_1', 'm_ss_1', 'm_cam_1'],
  );

  const afterRemove = removePreviewItemAt(reordered, 1);
  assert.deepEqual(
    afterRemove.map((i) => i.id),
    ['m_ar_1', 'm_cam_1'],
  );

  const msg = buildMediaMessagePayload({
    threadId: 'wa-rohit',
    items: [SAMPLE_MEDIA[1]],
    caption: '  Ye final photo hai  ',
    isHd: true,
    viewOnce: true,
    nowMs: 1_750_000_000_000,
    timeLabel: '1:25 PM',
  });

  assert.equal(msg.type, 'media');
  assert.equal(msg.caption, 'Ye final photo hai');
  assert.equal(msg.isHd, true);
  assert.equal(msg.viewOnce, true);
  assert.equal(msg.mediaItems?.[0].isArCapture, true);
  assert.equal(msg.status, 'queued');
  assert.notEqual(msg.status as string, 'read');
});

test('resolveCameraErrorState distinguishes permission denied from unavailable without faking live stream', () => {
  const denied = resolveCameraErrorState({ name: 'NotAllowedError' });
  assert.equal(denied.status, 'permission_denied');
  assert.match(denied.message, /Album/i);

  const missing = resolveCameraErrorState({ name: 'NotFoundError' });
  assert.equal(missing.status, 'unavailable');
  assert.match(missing.message, /Album/i);
});

test('media send routes through Phase 04 3-second Undo queue with honest cancel and flush', () => {
  let fakeNow = 50_000;
  let timerId = 1;
  const timers = new Map<number, () => void>();
  let flushedCount = 0;

  const queue = createWhatsAppPendingQueue({
    now: () => fakeNow,
    undoWindowMs: WA_UNDO_WINDOW_MS,
    setTimeoutFn: (fn) => {
      const id = timerId++;
      timers.set(id, fn);
      return id;
    },
    clearTimeoutFn: (id) => {
      timers.delete(id as number);
    },
    dispatch: () => {
      flushedCount += 1;
      return {
        ok: true,
        status: 'pending_user_send',
        message: 'Media draft queued — confirm send in WhatsApp.',
        autoSent: false,
      };
    },
  });

  const mediaA = queue.enqueue({
    recipientName: 'Rohit Verma',
    recipientPhone: '+919876501234',
    text: 'Ye final photo hai',
  });
  assert.equal(queue.cancelPending(mediaA.queueId), true);
  assert.equal(queue.getItem(mediaA.queueId)?.status, 'cancelled');
  assert.equal(flushedCount, 0);

  const mediaB = queue.enqueue({
    recipientName: 'Mom',
    recipientPhone: '+919811223344',
    text: 'AR HUD Capture',
  });
  fakeNow += WA_UNDO_WINDOW_MS;
  for (const fn of [...timers.values()]) fn();
  assert.equal(flushedCount, 1);
  assert.equal(queue.getItem(mediaB.queueId)?.status, 'dispatched');
  assert.equal(queue.getItem(mediaB.queueId)?.dispatchResult?.autoSent, false);
});

test('Phase 07 Camera, Album, and Preview files clean up tracks and contain zero Telegram/Email', () => {
  const dir = path.join(process.cwd(), 'src/components/whatsapp');
  const cam = fs.readFileSync(path.join(dir, 'DualModeCameraModal.tsx'), 'utf8');
  const album = fs.readFileSync(path.join(dir, 'SmartAlbumSheet.tsx'), 'utf8');
  const preview = fs.readFileSync(path.join(dir, 'MediaSendPreviewModal.tsx'), 'utf8');

  assert.match(cam, /getTracks\(\)\.forEach/);
  assert.match(cam, /wa-camera-fallback/);
  assert.doesNotMatch(cam, /FALLBACK_SCENE_/);
  assert.match(album, /accept="image\/\*,video\/\*"\s+multiple/);
  assert.match(preview, /wa-preview-move-left/);
  assert.match(preview, /wa-preview-remove-/);

  for (const [name, src] of [
    ['DualModeCameraModal.tsx', cam],
    ['SmartAlbumSheet.tsx', album],
    ['MediaSendPreviewModal.tsx', preview],
  ] as const) {
    assert.doesNotMatch(src, /\btelegram\b|\bemail\b/i, `${name} must stay WhatsApp-only`);
  }
});
