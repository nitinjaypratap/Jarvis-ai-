import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  GALLERY_FAVORITES_STORAGE_KEY,
  GALLERY_QUICK_QUESTIONS,
  appendGalleryAskMessage,
  batchSetGalleryFavorites,
  clearGalleryAskSession,
  computeGalleryAlbums,
  createGalleryAskSession,
  extractAvailableYearsAndMonths,
  filterGalleryItems,
  formatGalleryDateLabel,
  formatGalleryDuration,
  formatGalleryFileSize,
  galleryItemToWaMediaItem,
  galleryItemsFromBrowserFiles,
  getGalleryFavoriteKey,
  groupGalleryItemsByMonth,
  isExpiredUriMessage,
  isGalleryDocumentItem,
  isGalleryFavorite,
  isSafeGalleryUri,
  loadGalleryFavorites,
  makeGalleryAskScopeKey,
  matchesAlbum,
  parseGalleryVoiceCommand,
  toVisionFollowUpHistory,
  toggleGalleryFavorite,
  type GalleryMediaItem,
  type GalleryStorageLike,
} from './jarvisGallery';
import {
  VISION_CACHE_VERSION,
  createEmptyVisionCache,
  putCachedVisionAnalysis,
  runImageVisionAnalysis,
} from './whatsappVision';

const ROOT = process.cwd();
const NOW = new Date('2026-12-30T14:00:00Z').getTime();

function makeItem(overrides: Partial<GalleryMediaItem> = {}): GalleryMediaItem {
  return {
    id: overrides.id ?? 'ms-img-101',
    uri: overrides.uri ?? 'content://media/external/images/media/101',
    displayName: overrides.displayName ?? 'IMG_20261230_120000.jpg',
    title: overrides.title ?? 'IMG_20261230_120000',
    mimeType: overrides.mimeType ?? 'image/jpeg',
    kind: overrides.kind ?? 'photo',
    bucketName: overrides.bucketName ?? 'Camera',
    relativePath: overrides.relativePath ?? 'DCIM/Camera/',
    sizeBytes: overrides.sizeBytes ?? 2_457_600,
    width: overrides.width ?? 4000,
    height: overrides.height ?? 3000,
    durationMs: overrides.durationMs ?? 0,
    dateModifiedMs: overrides.dateModifiedMs ?? NOW - 3600_000,
    dateTakenMs: overrides.dateTakenMs ?? overrides.dateModifiedMs ?? NOW - 3600_000,
    source: overrides.source ?? 'android_mediastore',
    isArCapture: overrides.isArCapture ?? false,
    uriAccessible: overrides.uriAccessible ?? true,
    uriIssue: overrides.uriIssue,
  };
}

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

// 1. Android gallery loading & MediaStore static contract
test('01. Android MediaStore bridge helper and MainActivity wiring exist', () => {
  const helper = readRepoFile('android/app/src/main/java/com/jarvis/assistant/GalleryBridgeHelper.java');
  const mainActivity = readRepoFile('android/app/src/main/java/com/jarvis/assistant/MainActivity.java');
  const manifest = readRepoFile('android/app/src/main/AndroidManifest.xml');

  assert.match(helper, /MediaStore\.Images\.Media\.EXTERNAL_CONTENT_URI/);
  assert.match(helper, /MediaStore\.Video\.Media\.EXTERNAL_CONTENT_URI/);
  assert.match(helper, /DATE_MODIFIED\s*\+\s*" DESC"/);
  assert.match(helper, /LruCache<String, String>/);
  assert.match(helper, /clearThumbnailCache/);
  assert.doesNotMatch(helper, /Manifest\.permission\.MANAGE_EXTERNAL_STORAGE/);
  assert.doesNotMatch(manifest, /MANAGE_EXTERNAL_STORAGE/);

  assert.match(mainActivity, /public String getGalleryPermissionStatus\(\)/);
  assert.match(mainActivity, /public boolean requestGalleryPermissions\(\)/);
  assert.match(mainActivity, /public boolean queryDeviceGallery\(/);
  assert.match(mainActivity, /public boolean loadGalleryThumbnail\(/);
  assert.match(mainActivity, /public boolean readGalleryImageDataUrl\(/);
  assert.match(mainActivity, /galleryExecutor\.shutdownNow\(\)/);
  assert.match(mainActivity, /GalleryBridgeHelper\.clearThumbnailCache\(\)/);

  assert.match(manifest, /READ_MEDIA_IMAGES/);
  assert.match(manifest, /READ_MEDIA_VIDEO/);
  assert.match(manifest, /READ_MEDIA_VISUAL_USER_SELECTED/);
});

// 2. Photo Picker integration contract
test('02. Android Photo Picker supports ACTION_PICK_IMAGES with document fallback', () => {
  const helper = readRepoFile('android/app/src/main/java/com/jarvis/assistant/GalleryBridgeHelper.java');
  const mainActivity = readRepoFile('android/app/src/main/java/com/jarvis/assistant/MainActivity.java');
  const bridge = readRepoFile('src/lib/nativeBridge.ts');

  assert.match(helper, /MediaStore\.ACTION_PICK_IMAGES/);
  assert.match(helper, /EXTRA_PICK_IMAGES_MAX/);
  assert.match(helper, /Intent\.ACTION_OPEN_DOCUMENT/);
  assert.match(helper, /takePersistableUriPermission/);
  assert.match(mainActivity, /openNativePhotoPicker\(/);
  assert.match(mainActivity, /jarvis-gallery-picked/);
  assert.match(bridge, /openNativePhotoPicker\?\:/);
  assert.match(bridge, /queryDeviceGallery\?\:/);
});

// 3. Camera album derivation (populated-only)
test('03. Camera album matches DCIM/Camera items and omits empty categories', () => {
  const camPhoto = makeItem({ id: 'c1', bucketName: 'Camera', relativePath: 'DCIM/Camera/' });
  assert.equal(matchesAlbum(camPhoto, 'camera', NOW), true);
  assert.equal(matchesAlbum(camPhoto, 'screenshots', NOW), false);
  assert.equal(matchesAlbum(camPhoto, 'videos', NOW), false);

  const albums = computeGalleryAlbums([camPhoto], NOW);
  const ids = albums.map((a) => a.id);
  assert.ok(ids.includes('all_photos'));
  assert.ok(ids.includes('recent'));
  assert.ok(ids.includes('camera'));
  assert.ok(!ids.includes('screenshots'), 'Empty Screenshots album must be omitted');
  assert.ok(!ids.includes('downloads'), 'Empty Downloads album must be omitted');
  assert.ok(!ids.includes('videos'), 'Empty Videos album must be omitted');
  assert.ok(!ids.includes('ar_captures'), 'Empty AR Captures album must be omitted');
});

// 4. Screenshots album derivation & custom device buckets
test('04. Screenshots and real device buckets derive accurately without empty albums', () => {
  const ss = makeItem({
    id: 'ss-1',
    displayName: 'Screenshot_20261230.png',
    bucketName: 'Screenshots',
    relativePath: 'Pictures/Screenshots/',
  });
  const wa = makeItem({
    id: 'wa-1',
    displayName: 'IMG-WA-001.jpg',
    bucketName: 'WhatsApp Images',
    relativePath: 'Android/media/com.whatsapp/WhatsApp Images/',
    dateModifiedMs: NOW - 20 * 86_400_000,
  });
  const dl = makeItem({
    id: 'dl-1',
    displayName: 'invoice.jpg',
    bucketName: 'Download',
    relativePath: 'Download/',
  });
  const ar = makeItem({
    id: 'ar-1',
    displayName: 'jarvis_ar_capture_01.jpg',
    bucketName: 'AR Captures',
    isArCapture: true,
  });

  const albums = computeGalleryAlbums([ss, wa, dl, ar], NOW);
  const byId = new Map(albums.map((a) => [a.id, a]));
  assert.equal(byId.get('screenshots')?.count, 1);
  assert.equal(byId.get('downloads')?.count, 1);
  assert.equal(byId.get('ar_captures')?.count, 1);
  assert.equal(byId.get('bucket:whatsapp images')?.label, 'WhatsApp Images');
  assert.equal(byId.get('bucket:whatsapp images')?.kind, 'device_bucket');
  assert.equal(byId.get('recent')?.count, 3, '20-day-old WhatsApp photo is not Recent');
  assert.equal(byId.has('videos'), false);
});

// 5. Video gallery filtering & duration formatting
test('05. Video filtering and duration formatting work correctly', () => {
  const vid = makeItem({
    id: 'v-1',
    uri: 'content://media/external/video/media/99',
    kind: 'video',
    mimeType: 'video/mp4',
    bucketName: 'Movies',
    durationMs: 125_400,
  });
  const photo = makeItem({ id: 'p-1', kind: 'photo' });

  const videosOnly = filterGalleryItems([photo, vid], { albumId: 'videos', nowMs: NOW });
  assert.deepEqual(
    videosOnly.map((i) => i.id),
    ['v-1'],
  );
  assert.equal(formatGalleryDuration(0), '0:00');
  assert.equal(formatGalleryDuration(5_000), '0:05');
  assert.equal(formatGalleryDuration(125_400), '2:05');
});

// 6. Partial media permission contract (Android 14+)
test('06. GalleryBridgeHelper handles Android 14+ partial visual media access', () => {
  const helper = readRepoFile('android/app/src/main/java/com/jarvis/assistant/GalleryBridgeHelper.java');
  assert.match(helper, /VERSION_CODES\.UPSIDE_DOWN_CAKE/);
  assert.match(helper, /READ_MEDIA_VISUAL_USER_SELECTED/);
  assert.match(helper, /state = "partial"/);
  assert.match(helper, /hasPartialAccess/);
});

// 7. Permission denial handling
test('07. GalleryBridgeHelper returns explicit permission_denied without fake data', () => {
  const helper = readRepoFile('android/app/src/main/java/com/jarvis/assistant/GalleryBridgeHelper.java');
  assert.match(helper, /state = "denied"/);
  assert.match(helper, /out\.put\("code", "permission_denied"\)/);
  assert.match(helper, /catch \(SecurityException se\)/);
  assert.match(helper, /Media permission is required to browse the device gallery\./);
});

// 8. Multiple media selection & real browser file conversion
test('08. galleryItemsFromBrowserFiles converts valid images/videos and skips unsupported files', () => {
  const img = new File([new Uint8Array([1, 2, 3])], 'Screenshot_today.png', {
    type: 'image/png',
    lastModified: NOW - 1000,
  });
  const vid = new File([new Uint8Array([4, 5, 6, 7])], 'trip_clip.mp4', {
    type: 'video/mp4',
    lastModified: NOW,
  });
  const txt = new File(['hello'], 'notes.txt', { type: 'text/plain', lastModified: NOW });

  const items = galleryItemsFromBrowserFiles([img, txt, vid], NOW);
  assert.equal(items.length, 2, 'Unsupported text/plain file must be skipped');
  assert.equal(items[0].kind, 'video', 'Newest item should sort first');
  assert.equal(items[0].bucketName, 'Videos');
  assert.equal(items[0].source, 'browser_file_picker');
  assert.equal(items[1].kind, 'photo');
  assert.equal(items[1].bucketName, 'Screenshots');
  assert.ok(items[1].uri.startsWith('blob:'));
});

// 9. Image metadata formatting (file size & date labels)
test('09. Metadata formatting returns accurate sizes and relative date labels', () => {
  assert.equal(formatGalleryFileSize(0), 'Unknown size');
  assert.equal(formatGalleryFileSize(512), '512 B');
  assert.equal(formatGalleryFileSize(2048), '2.0 KB');
  assert.equal(formatGalleryFileSize(2_621_440), '2.5 MB');
  assert.equal(formatGalleryDateLabel(NOW - 30_000, NOW), 'Today');
  assert.equal(formatGalleryDateLabel(NOW - 86_400_000, NOW), 'Yesterday');
  assert.equal(formatGalleryDateLabel(0, NOW), 'Unknown date');
});

// 10. Video kind preservation when bridging to WaMediaItem
test('10. galleryItemToWaMediaItem preserves video kind, duration, and AR metadata', () => {
  const vid = makeItem({
    id: 'vid-77',
    uri: 'content://media/external/video/media/77',
    title: 'Sunset Video',
    kind: 'video',
    mimeType: 'video/mp4',
    durationMs: 42_600,
    bucketName: 'Camera',
  });
  const waVid = galleryItemToWaMediaItem(vid);
  assert.equal(waVid.kind, 'video');
  assert.equal(waVid.durationSec, 43);
  assert.equal(waVid.url, vid.uri);
  assert.equal(waVid.folder, 'Camera');

  const ar = makeItem({
    id: 'ar-88',
    kind: 'photo',
    isArCapture: true,
    bucketName: 'AR Captures',
  });
  assert.equal(galleryItemToWaMediaItem(ar).folder, 'AR Captures');
});

// 11. Ask JARVIS session creation & message appending
test('11. Ask JARVIS session creates empty state and appends messages cleanly', () => {
  let session = createGalleryAskSession('img-A');
  assert.equal(session.mediaId, 'img-A');
  assert.equal(session.messages.length, 0);

  session = appendGalleryAskMessage(session, 'img-A', {
    id: 'u1',
    role: 'user',
    text: 'Is photo mein kya hai?',
    timestampMs: NOW,
  });
  session = appendGalleryAskMessage(session, 'img-A', {
    id: 'a1',
    role: 'assistant',
    text: 'A red car parked near a park.',
    timestampMs: NOW + 1000,
    processingMode: 'cloud',
    model: 'gemini-helium',
  });
  assert.equal(session.messages.length, 2);

  const cleared = clearGalleryAskSession('img-A');
  assert.equal(cleared.messages.length, 0);
});

// 12. Follow-up history conversion excludes error turns
test('12. toVisionFollowUpHistory omits failed turns and respects mediaId', () => {
  let session = createGalleryAskSession('img-A');
  session = appendGalleryAskMessage(session, 'img-A', {
    id: 'u1',
    role: 'user',
    text: 'What color is the car?',
    timestampMs: NOW,
  });
  session = appendGalleryAskMessage(session, 'img-A', {
    id: 'e1',
    role: 'assistant',
    text: 'Network error',
    timestampMs: NOW + 500,
    error: true,
  });
  session = appendGalleryAskMessage(session, 'img-A', {
    id: 'a1',
    role: 'assistant',
    text: 'It is metallic red.',
    timestampMs: NOW + 1000,
  });

  const history = toVisionFollowUpHistory(session, 'img-A');
  assert.deepEqual(history, [
    { role: 'user', text: 'What color is the car?' },
    { role: 'assistant', text: 'It is metallic red.' },
  ]);
  assert.deepEqual(toVisionFollowUpHistory(session, 'img-B'), []);
});

// 13. Switching images isolates Ask JARVIS context (zero leakage)
test('13. Appending message for a different image wipes previous image context', () => {
  let session = createGalleryAskSession('img-A');
  session = appendGalleryAskMessage(session, 'img-A', {
    id: 'u-a',
    role: 'user',
    text: 'Secret photo A note',
    timestampMs: NOW,
  });

  const switched = appendGalleryAskMessage(session, 'img-B', {
    id: 'u-b',
    role: 'user',
    text: 'Describe photo B',
    timestampMs: NOW + 100,
  });

  assert.equal(switched.mediaId, 'img-B');
  assert.equal(switched.messages.length, 1);
  assert.equal(switched.messages[0].text, 'Describe photo B');
});

// 14. Honest unavailable state & strict URI sanitization
test('14. isSafeGalleryUri rejects traversal, null bytes, and file:// paths', () => {
  assert.equal(isSafeGalleryUri('content://media/external/images/media/12'), true);
  assert.equal(isSafeGalleryUri('blob:http://localhost:3000/abc-123'), true);
  assert.equal(isSafeGalleryUri('data:image/jpeg;base64,/9j/4AAQ='), true);
  assert.equal(isSafeGalleryUri('https://example.com/photo.jpg'), true);

  assert.equal(isSafeGalleryUri('file:///sdcard/DCIM/secret.jpg'), false);
  assert.equal(isSafeGalleryUri('content://media/../../../etc/passwd'), false);
  assert.equal(isSafeGalleryUri('content://media/img\0.jpg'), false);
  assert.equal(isSafeGalleryUri('javascript:alert(1)'), false);
  assert.equal(isSafeGalleryUri(''), false);
});

// 15. Cloud consent gating reused from Phase 03.5
test('15. Cloud vision analysis is blocked without explicit consent', async () => {
  let providerCalled = false;
  const result = await runImageVisionAnalysis(
    {
      id: 'gal-1',
      url: 'content://media/external/images/media/1',
      kind: 'photo',
      uriAccessible: true,
    },
    {
      task: 'question',
      question: 'Is photo mein kya hai?',
      imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      cloudConsentGranted: false,
      cloudProvider: {
        id: 'mock_cloud',
        model: 'gemini-helium',
        processingMode: 'cloud',
        supportsOcr: true,
        analyze: async () => {
          providerCalled = true;
          throw new Error('Cloud provider must not be called without consent');
        },
      },
      forceRefresh: true,
    },
  );
  assert.equal(providerCalled, false, 'Cloud provider MUST NOT execute without consent');
  assert.equal(result.ok, false);
  assert.equal(result.status, 'consent_required');
});

// 16. OCR quick questions & Hindi/Hinglish/English gallery voice commands
test('16. Natural-language gallery commands parse Hindi/Hinglish/English accurately', () => {
  assert.ok(GALLERY_QUICK_QUESTIONS.includes('Is image mein kya likha hai?'));

  const openCmd = parseGalleryVoiceCommand('Jarvis gallery kholo.');
  assert.equal(openCmd.action, 'open_gallery');

  const todayCmd = parseGalleryVoiceCommand('Aaj ki photos dikhao.');
  assert.equal(todayCmd.action, 'filter_album');
  assert.equal(todayCmd.dateFilter, 'today');

  const latestCmd = parseGalleryVoiceCommand('Latest photo kholo.');
  assert.equal(latestCmd.action, 'open_latest');

  const ssCmd = parseGalleryVoiceCommand('Screenshots dikhao.');
  assert.equal(ssCmd.action, 'filter_album');
  assert.equal(ssCmd.albumId, 'screenshots');

  const analyzeLatest = parseGalleryVoiceCommand('Last photo ke baare mein batao.');
  assert.equal(analyzeLatest.action, 'analyze_latest');
  assert.equal(analyzeLatest.needsSelection, false);

  const analyzeThis = parseGalleryVoiceCommand('Is photo ko analyse karo.');
  assert.equal(analyzeThis.action, 'analyze_latest');
  assert.equal(analyzeThis.needsSelection, true);

  const shareCmd = parseGalleryVoiceCommand('Last photo Rohit ko bhejne ke liye prepare karo.');
  assert.equal(shareCmd.action, 'prepare_share');
  assert.match(shareCmd.recipientQuery || '', /rohit/i);
  assert.equal(shareCmd.needsSelection, false);

  const dayFilter = filterGalleryItems(
    [
      makeItem({ id: 'today-1', dateModifiedMs: NOW - 1000 }),
      makeItem({ id: 'yest-1', dateModifiedMs: NOW - 86_400_000 }),
    ],
    { albumId: 'all', dateFilter: 'today', nowMs: NOW },
  );
  assert.deepEqual(
    dayFilter.map((i) => i.id),
    ['today-1'],
  );
});

// 17. Expired URI detection
test('17. isExpiredUriMessage flags revoked/expired Android URIs honestly', () => {
  assert.equal(isExpiredUriMessage('Permission for this media item expired.'), true);
  assert.equal(isExpiredUriMessage('URI access revoked by system'), true);
  assert.equal(isExpiredUriMessage('Image could not be opened'), true);
  assert.equal(isExpiredUriMessage('Loaded 24 photos'), false);
});

// 18. WhatsApp sharing conversion & mandatory MediaSendPreviewModal wiring
test('18. GalleryWorkspace wires sharing strictly through MediaSendPreviewModal and Phase 03.3', () => {
  const workspace = readRepoFile('src/components/gallery/JarvisGalleryWorkspace.tsx');
  assert.match(workspace, /MediaSendPreviewModal/);
  assert.match(workspace, /runWhatsAppMediaSharePipeline/);
  assert.match(workspace, /userConfirmed:\s*true/);
  assert.match(workspace, /excludedChats:\s*loadExcludedChats\(\)/);
  assert.match(workspace, /galleryItemToWaMediaItem/);
});

// 19. Duplicate-send protection guard
test('19. GalleryWorkspace guards against duplicate concurrent WhatsApp share submissions', () => {
  const workspace = readRepoFile('src/components/gallery/JarvisGalleryWorkspace.tsx');
  assert.match(workspace, /shareInFlightRef\s*=\s*useRef\(false\)/);
  assert.match(workspace, /if\s*\(shareInFlightRef\.current\)\s*return;/);
  assert.match(workspace, /shareInFlightRef\.current\s*=\s*true;/);
  assert.match(workspace, /finally\s*\{\s*shareInFlightRef\.current\s*=\s*false;/);
});

// 20. Existing SmartAlbumSheet & AppCentre integration regression guard
test('20. SmartAlbumSheet remains intact and AppCentre mounts JarvisGalleryWorkspace for Photos', () => {
  const smartAlbum = readRepoFile('src/components/whatsapp/SmartAlbumSheet.tsx');
  const appCentre = readRepoFile('src/components/AppCentreView.tsx');
  const workspace = readRepoFile('src/components/gallery/JarvisGalleryWorkspace.tsx');

  assert.ok(smartAlbum.length > 500, 'SmartAlbumSheet.tsx must remain intact');
  assert.match(appCentre, /JarvisGalleryWorkspace/);
  assert.match(appCentre, /selectedApp\.id === 'photos'/);
  assert.doesNotMatch(
    workspace,
    /demoPhotos|DEMO_GALLERY|sampleImages|picsum\.photos|unsplash\.com/i,
    'Gallery must never inject fake demo photos',
  );
});

// ---------------------------------------------------------------------------
// Phase 03.6B Smart AI Album Completion Tests (21–27)
// ---------------------------------------------------------------------------

function makeMemoryStorage(): GalleryStorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
  };
}

// 21. Documents album derivation from filename/folder and cached Vision doc flag
test('21. Documents smart album matches document names and Vision-detected documents', () => {
  const docImg = makeItem({
    id: 'doc-1',
    displayName: 'electricity_bill_dec.jpg',
    title: 'electricity_bill_dec',
    bucketName: 'Camera',
  });
  const selfie = makeItem({
    id: 'selfie-1',
    displayName: 'IMG_beach.jpg',
    title: 'IMG_beach',
    bucketName: 'Camera',
  });
  const visionFlagged = makeItem({
    id: 'vis-doc-2',
    displayName: 'IMG_9999.jpg',
    title: 'IMG_9999',
    bucketName: 'Camera',
  });

  const visionDocIds = new Set(['vis-doc-2']);
  assert.equal(isGalleryDocumentItem(docImg, visionDocIds), true);
  assert.equal(isGalleryDocumentItem(selfie, visionDocIds), false);
  assert.equal(isGalleryDocumentItem(visionFlagged, visionDocIds), true);

  const albums = computeGalleryAlbums([docImg, selfie, visionFlagged], NOW, { visionDocIds });
  const docAlbum = albums.find((a) => a.id === 'documents');
  assert.equal(docAlbum?.count, 2);
});

// 22. Favorites persistence across simulated restarts & batch favorite updates
test('22. Favorites persist via storage and drive dedicated Favorites smart album', () => {
  const storage = makeMemoryStorage();
  const itemA = makeItem({
    id: 'fav-a',
    uri: 'content://media/external/images/media/501',
    displayName: 'A.jpg',
  });
  const itemB = makeItem({
    id: 'web-session-1',
    uri: 'blob:http://localhost:3000/ephemeral-uuid',
    displayName: 'receipt_scan.png',
    sizeBytes: 42_000,
    dateModifiedMs: NOW - 5000,
    source: 'browser_file_picker',
  });

  // Deterministic key keeps local picked files favorite even when blob URL rotates on restart
  const keyB1 = getGalleryFavoriteKey(itemB);
  const keyB2 = getGalleryFavoriteKey({
    ...itemB,
    id: 'web-session-2',
    uri: 'blob:http://localhost:3000/new-uuid-after-restart',
  });
  assert.equal(keyB1, keyB2);

  let favs = loadGalleryFavorites(storage);
  assert.equal(favs.size, 0);

  favs = toggleGalleryFavorite(favs, itemA, storage);
  assert.equal(isGalleryFavorite(itemA, favs), true);
  assert.ok(storage.store.has(GALLERY_FAVORITES_STORAGE_KEY));

  // Batch add both
  favs = batchSetGalleryFavorites(favs, [itemA, itemB], true, storage);
  assert.equal(isGalleryFavorite(itemB, favs), true);

  // Simulate app restart reloading from storage
  const reloaded = loadGalleryFavorites(storage);
  assert.equal(isGalleryFavorite(itemA, reloaded), true);
  assert.equal(
    isGalleryFavorite(
      { ...itemB, id: 'web-session-2', uri: 'blob:http://localhost:3000/new-uuid-after-restart' },
      reloaded,
    ),
    true,
  );

  const albums = computeGalleryAlbums([itemA, itemB], NOW, { favoriteKeys: reloaded });
  const favAlbum = albums.find((a) => a.id === 'favorites');
  assert.equal(favAlbum?.count, 2);

  // Batch unfavorite removes cleanly
  const afterRemove = batchSetGalleryFavorites(reloaded, [itemA, itemB], false, storage);
  assert.equal(afterRemove.size, 0);
});

// 23. Month/Year grouping & real year/month option extraction
test('23. groupGalleryItemsByMonth and extractAvailableYearsAndMonths reflect real items only', () => {
  const dec2026 = makeItem({
    id: 'm1',
    dateTakenMs: new Date('2026-12-20T10:00:00Z').getTime(),
    dateModifiedMs: new Date('2026-12-20T10:00:00Z').getTime(),
  });
  const nov2026 = makeItem({
    id: 'm2',
    dateTakenMs: new Date('2026-11-05T10:00:00Z').getTime(),
    dateModifiedMs: new Date('2026-11-05T10:00:00Z').getTime(),
  });
  const jan2025 = makeItem({
    id: 'm3',
    dateTakenMs: new Date('2025-01-12T10:00:00Z').getTime(),
    dateModifiedMs: new Date('2025-01-12T10:00:00Z').getTime(),
  });

  const groups = groupGalleryItemsByMonth([dec2026, nov2026, jan2025]);
  assert.deepEqual(
    groups.map((g) => g.key),
    ['2026-12', '2026-11', '2025-01'],
  );
  assert.equal(groups[0].items.length, 1);

  const avail = extractAvailableYearsAndMonths([dec2026, jan2025]);
  assert.deepEqual(avail.years, [2026, 2025]);
  assert.equal(avail.months.length, 2);
});

// 24. Advanced search (metadata + Vision OCR text), media type, date/month/year filters & sort
test('24. filterGalleryItems supports mediaType, year/month, sortOrder, and Vision OCR search', () => {
  const pNew = makeItem({
    id: 'p-new',
    displayName: 'car_park.jpg',
    title: 'car_park',
    kind: 'photo',
    dateTakenMs: new Date('2026-12-28T10:00:00Z').getTime(),
    dateModifiedMs: new Date('2026-12-28T10:00:00Z').getTime(),
  });
  const vOld = makeItem({
    id: 'v-old',
    displayName: 'concert.mp4',
    title: 'concert',
    kind: 'video',
    mimeType: 'video/mp4',
    dateTakenMs: new Date('2025-06-15T10:00:00Z').getTime(),
    dateModifiedMs: new Date('2025-06-15T10:00:00Z').getTime(),
  });
  const dMid = makeItem({
    id: 'd-mid',
    displayName: 'invoice_2026.jpg',
    title: 'invoice_2026',
    kind: 'photo',
    dateTakenMs: new Date('2026-12-10T10:00:00Z').getTime(),
    dateModifiedMs: new Date('2026-12-10T10:00:00Z').getTime(),
  });

  let vCache = createEmptyVisionCache();
  vCache = putCachedVisionAnalysis(vCache, {
    mediaId: 'd-mid',
    cacheVersion: VISION_CACHE_VERSION,
    processingMode: 'cloud',
    provider: 'gemini',
    model: 'gemini-helium',
    description: 'Electricity bill receipt',
    objects: ['receipt', 'paper'],
    scene: 'desk',
    dominantColors: ['white'],
    extractedText: 'Total Amount Due Rs 1450',
    detectedLanguages: ['en'],
    isDocument: true,
    documentType: 'receipt',
    documentSummary: 'Monthly electricity bill receipt',
    importantInfo: ['Amount Rs 1450'],
    dates: ['2026-12-10'],
    amounts: ['Rs 1450'],
    answer: 'Total amount is Rs 1450.',
    confidence: 'high',
    ocrConfidence: 'high',
    lowConfidenceNotes: [],
    timestampMs: NOW,
  });

  const docsOnly = filterGalleryItems([pNew, vOld, dMid], {
    albumId: 'all',
    mediaType: 'document',
    visionCache: vCache,
    nowMs: NOW,
  });
  assert.deepEqual(
    docsOnly.map((i) => i.id),
    ['d-mid'],
  );

  // Search by extracted OCR text inside cached vision results
  const ocrSearch = filterGalleryItems([pNew, vOld, dMid], {
    albumId: 'all',
    query: '1450',
    visionCache: vCache,
    nowMs: NOW,
  });
  assert.deepEqual(
    ocrSearch.map((i) => i.id),
    ['d-mid'],
  );

  // Oldest first + year filter
  const oldestDec2026 = filterGalleryItems([pNew, vOld, dMid], {
    albumId: 'all',
    year: 2026,
    month: 11, // December (0-indexed)
    sortOrder: 'oldest',
    nowMs: NOW,
  });
  assert.deepEqual(
    oldestDec2026.map((i) => i.id),
    ['d-mid', 'p-new'],
  );
});

// 25. Phase 03.6B Hindi/Hinglish/English commands (Favorites, Documents, Month/Year, Sort, Group AI)
test('25. parseGalleryVoiceCommand recognizes Favorites, Documents, Month/Year, Sort, and Group AI', () => {
  const favCmd = parseGalleryVoiceCommand('Favorites dikhao');
  assert.equal(favCmd.action, 'filter_album');
  assert.equal(favCmd.albumId, 'favorites');

  const docCmd = parseGalleryVoiceCommand('Documents dikhao');
  assert.equal(docCmd.action, 'filter_album');
  assert.equal(docCmd.albumId, 'documents');

  const decCmd = parseGalleryVoiceCommand('December 2026 ki photos dikhao');
  assert.equal(decCmd.action, 'filter_album');
  assert.equal(decCmd.year, 2026);
  assert.equal(decCmd.month, 11);

  const sortCmd = parseGalleryVoiceCommand('Purane photos dikhao');
  assert.equal(sortCmd.sortOrder, 'oldest');

  const groupCmd = parseGalleryVoiceCommand('Selected photos ko analyze karo');
  assert.equal(groupCmd.action, 'analyze_group');
});

// 26. Group Ask JARVIS strict context isolation (scopeKey order independence & leakage prevention)
test('26. makeGalleryAskScopeKey isolates selected groups cleanly without cross-group leakage', () => {
  const k1 = makeGalleryAskScopeKey([{ id: 'a' }, { id: 'b' }]);
  const k1Reordered = makeGalleryAskScopeKey([{ id: 'b' }, { id: 'a' }]);
  const k2 = makeGalleryAskScopeKey([{ id: 'a' }, { id: 'c' }]);
  assert.equal(k1, k1Reordered);
  assert.notEqual(k1, k2);

  let session = createGalleryAskSession(k1);
  session = appendGalleryAskMessage(session, k1, {
    id: 'm1',
    role: 'user',
    text: 'Compare Group 1',
    timestampMs: NOW,
  });
  assert.deepEqual(toVisionFollowUpHistory(session, k2), []);
});

// 27. Phase 03.6B Workspace, Viewer Metadata & Group Ask UI wiring contracts
test('27. Phase 03.6B components expose Favorites, Select All, Pagination, Metadata & Group AI controls', () => {
  const workspace = readRepoFile('src/components/gallery/JarvisGalleryWorkspace.tsx');
  const viewer = readRepoFile('src/components/gallery/GalleryImageViewerModal.tsx');
  const askPanel = readRepoFile('src/components/gallery/GalleryAskJarvisPanel.tsx');

  assert.match(workspace, /gallery-select-all-btn/);
  assert.match(workspace, /gallery-batch-fav-btn/);
  assert.match(workspace, /gallery-load-more-btn/);
  assert.match(workspace, /gallery-month-group-/);
  assert.match(workspace, /GALLERY_DEFAULT_PAGE_SIZE/);

  assert.match(viewer, /gallery-viewer-fav-btn/);
  assert.match(viewer, /gallery-viewer-metadata-card/);

  assert.match(askPanel, /gallery-ask-group-strip/);
  assert.match(askPanel, /store:\s*false/);
  assert.match(askPanel, /MAX_GROUP_IMAGES_PER_QUERY/);
});

