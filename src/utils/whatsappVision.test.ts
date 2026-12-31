import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createEmptyMediaIndex,
  refreshMediaIndex,
  searchSmartMedia,
} from './whatsappMediaIntelligence';
import {
  VISION_CACHE_VERSION,
  VISION_INTELLIGENCE_FUNCTIONS,
  VISION_MAX_BASE64_CHARS,
  applyVisionAnalysisToMediaIndex,
  clearVisionAnalysisCache,
  createEmptyVisionCache,
  detectDocumentType,
  detectOcrLanguages,
  extractDocumentInformation,
  getCachedVisionAnalysis,
  makeVisionCacheKey,
  parseVisionServerResponse,
  putCachedVisionAnalysis,
  redactSensitiveLogText,
  runImageVisionAnalysis,
  searchExtractedText,
  searchVisionAnalysisCache,
  selectVisionProvider,
  summarizeExtractedText,
  validateImageDataUrl,
  type VisionAnalysisResult,
  type VisionEngineProvider,
} from './whatsappVision';

const SAMPLE_DATA_URL = 'data:image/jpeg;base64,' + 'A'.repeat(64);

const SAMPLE_ENTRY = {
  id: 'img-1',
  url: 'https://example.com/photo.jpg',
  kind: 'photo' as const,
  uriAccessible: true,
};

function makeFakeProvider(
  overrides?: Partial<VisionEngineProvider>,
): VisionEngineProvider {
  return {
    id: overrides?.id ?? 'mock-cloud',
    model: overrides?.model ?? 'gemini-helium',
    processingMode: overrides?.processingMode ?? 'cloud',
    supportsOcr: overrides?.supportsOcr ?? true,
    analyze:
      overrides?.analyze ??
      (async () => ({
        description: 'A red sedan parked beside a green tree on an asphalt road.',
        objects: ['car', 'tree', 'road'],
        scene: 'outdoor street',
        dominantColors: ['red', 'green', 'gray'],
        isDocument: false,
        documentType: 'none',
        extractedText: 'DL 01 AB 1234',
        detectedLanguages: ['en'],
        documentSummary: '',
        importantInfo: ['DL 01 AB 1234'],
        dates: [],
        amounts: [],
        answer: 'The car in the photo is red.',
        confidence: 'high',
        ocrConfidence: 'medium',
        lowConfidenceNotes: [],
        processingMode: overrides?.processingMode ?? 'cloud',
        provider: overrides?.id ?? 'mock-cloud',
        model: overrides?.model ?? 'gemini-helium',
        timestampMs: 1_700_000_000_000,
      })),
  };
}

// 1. Vision provider availability & Function Registry descriptors
test('exposes all 12 Phase 03.5 Vision/OCR/Document Function Registry descriptors', () => {
  assert.equal(VISION_INTELLIGENCE_FUNCTIONS.length, 12);
  const names = new Set(VISION_INTELLIGENCE_FUNCTIONS.map((f) => f.name));
  for (const expected of [
    'vision.analyze_image',
    'vision.detect_objects',
    'vision.describe_image',
    'vision.answer_image_question',
    'vision.search_visual_content',
    'ocr.extract_text',
    'ocr.detect_language',
    'document.detect_type',
    'document.summarize',
    'document.extract_information',
    'vision.get_capabilities',
    'vision.clear_analysis_cache',
  ]) {
    assert.ok(names.has(expected), `Missing descriptor: ${expected}`);
  }
});

// 2. On-device provider preference selection
test('prefers on-device provider over cloud provider when available', () => {
  const onDevice = makeFakeProvider({
    id: 'mlkit',
    model: 'on-device-v1',
    processingMode: 'on_device',
  });
  const cloud = makeFakeProvider({ id: 'gemini', processingMode: 'cloud' });
  const chosen = selectVisionProvider({ onDeviceProvider: onDevice, cloudProvider: cloud });
  assert.equal(chosen?.id, 'mlkit');
  assert.equal(chosen?.processingMode, 'on_device');

  const cloudOnly = selectVisionProvider({ onDeviceProvider: null, cloudProvider: cloud });
  assert.equal(cloudOnly?.id, 'gemini');
});

// 3. Cloud consent required
test('blocks cloud upload when explicit consent has not been granted', async () => {
  let uploaded = false;
  const cloud = makeFakeProvider({
    analyze: async () => {
      uploaded = true;
      throw new Error('Should not be called');
    },
  });
  const res = await runImageVisionAnalysis(SAMPLE_ENTRY, {
    task: 'describe',
    question: 'What is in this photo?',
    imageDataUrl: SAMPLE_DATA_URL,
    cloudConsentGranted: false,
    cloudProvider: cloud,
  });
  assert.equal(res.ok, false);
  assert.equal(res.status, 'consent_required');
  assert.equal(uploaded, false);
});

// 4. Cloud consent denied
test('returns consent_denied and does not upload when user declines cloud AI', async () => {
  let uploaded = false;
  const cloud = makeFakeProvider({
    analyze: async () => {
      uploaded = true;
      throw new Error('Should not be called');
    },
  });
  const res = await runImageVisionAnalysis(SAMPLE_ENTRY, {
    task: 'ocr',
    question: 'Extract text',
    imageDataUrl: SAMPLE_DATA_URL,
    cloudConsentGranted: false,
    cloudConsentDenied: true,
    cloudProvider: cloud,
  });
  assert.equal(res.ok, false);
  assert.equal(res.status, 'consent_denied');
  assert.equal(uploaded, false);
  assert.match(res.message, /NOT uploaded/i);
});

// 5. Real response parsing
test('parseVisionServerResponse parses structured vision, OCR, and document fields accurately', () => {
  const parsed = parseVisionServerResponse(
    {
      description: 'Store receipt lying on a wooden table.',
      objects: ['receipt', 'table'],
      scene: 'indoor desk',
      dominantColors: ['White', 'Brown'],
      isDocument: true,
      documentType: 'receipt',
      extractedText: 'Total Rs. 450.00\nDate: 12/05/2026\nThank you!',
      confidence: 'high',
      ocrConfidence: 'high',
      answer: 'This is a receipt totaling Rs. 450.00.',
      provider: 'gemini',
      model: 'gemini-helium',
    },
    'doc-42',
    'cloud',
  );
  assert.ok(parsed);
  assert.equal(parsed.mediaId, 'doc-42');
  assert.equal(parsed.isDocument, true);
  assert.equal(parsed.documentType, 'receipt');
  assert.deepEqual(parsed.dominantColors, ['white', 'brown']);
  assert.ok(parsed.amounts.some((a) => a.includes('450')));
  assert.ok(parsed.dates.includes('12/05/2026'));
  assert.equal(parsed.processingMode, 'cloud');
  assert.equal(parseVisionServerResponse({}, 'empty'), null);
});

// 6. Invalid image input
test('rejects invalid or empty image data URLs', async () => {
  assert.equal(validateImageDataUrl('not-a-data-url').ok, false);
  assert.equal(validateImageDataUrl('data:image/jpeg;base64,short').ok, false);
  const res = await runImageVisionAnalysis(SAMPLE_ENTRY, {
    task: 'describe',
    question: 'Describe',
    imageDataUrl: 'https://evil.example/image.jpg',
    cloudConsentGranted: true,
    cloudProvider: makeFakeProvider(),
  });
  assert.equal(res.ok, false);
  assert.equal(res.status, 'invalid_image');
});

// 7. Unsupported image format & oversized image guard
test('rejects unsupported formats like SVG/BMP and oversized base64 payloads', () => {
  const svgCheck = validateImageDataUrl('data:image/svg+xml;base64,' + 'A'.repeat(40));
  assert.equal(svgCheck.ok, false);
  if (!svgCheck.ok) assert.equal(svgCheck.status, 'unsupported_format');

  const bmpCheck = validateImageDataUrl('data:image/bmp;base64,' + 'A'.repeat(40));
  assert.equal(bmpCheck.ok, false);
  if (!bmpCheck.ok) assert.equal(bmpCheck.status, 'unsupported_format');

  const hugeCheck = validateImageDataUrl(
    'data:image/png;base64,' + 'A'.repeat(VISION_MAX_BASE64_CHARS + 10),
  );
  assert.equal(hugeCheck.ok, false);
  if (!hugeCheck.ok) assert.equal(hugeCheck.status, 'image_too_large');
});

// 8. OCR extraction & search
test('extracts document info and searches OCR text snippets', () => {
  const ocr = 'Tax Invoice #99\nBill To: Aarav\nDate: 2026-10-14\nGrand Total ₹1,250.50\nPaid via UPI';
  const info = extractDocumentInformation(ocr);
  assert.ok(info.dates.includes('2026-10-14'));
  assert.ok(info.amounts.some((a) => a.includes('1,250.50')));
  assert.ok(info.importantInfo.length >= 3);

  const searchHit = searchExtractedText(ocr, 'grand total');
  assert.equal(searchHit.matched, true);
  assert.ok(searchHit.snippets.some((s) => s.includes('1,250.50')));
  assert.equal(searchExtractedText(ocr, 'nonexistentword').matched, false);
});

// 9. Hindi, English & Hinglish OCR language detection
test('detects Hindi Devanagari, English Latin, and Hinglish OCR text', () => {
  assert.deepEqual(detectOcrLanguages(''), []);
  assert.deepEqual(detectOcrLanguages('Hello World'), ['en']);
  assert.deepEqual(detectOcrLanguages('नमस्ते भारत'), ['hi']);
  assert.deepEqual(detectOcrLanguages('बिल राशि Rs. 500'), ['hi', 'en', 'hinglish']);
});

// 10. Low-confidence OCR notes preserved honestly
test('preserves low-confidence OCR notes from vision analysis', () => {
  const parsed = parseVisionServerResponse(
    {
      description: 'Slightly blurry handwritten note.',
      extractedText: 'Meeting at 4 PM ...',
      ocrConfidence: 'low',
      lowConfidenceNotes: ['Bottom-right corner is smeared and unreadable'],
      confidence: 'low',
    },
    'note-1',
  );
  assert.ok(parsed);
  assert.equal(parsed.ocrConfidence, 'low');
  assert.equal(parsed.confidence, 'low');
  assert.equal(parsed.lowConfidenceNotes.length, 1);
  assert.match(parsed.lowConfidenceNotes[0], /smeared/i);
});

// 11. Document classification & summary
test('classifies documents accurately across receipt, invoice, notes, id_document, form, letter, screenshot', () => {
  assert.equal(detectDocumentType(''), 'none');
  assert.equal(detectDocumentType('GSTIN: 27ABCDE Tax Invoice Bill To Rahul'), 'invoice');
  assert.equal(detectDocumentType('Receipt Subtotal Rs 100 Grand Total Paid Cash'), 'receipt');
  assert.equal(detectDocumentType('Aadhaar DOB 01/01/2000 ID No 1234'), 'id_document');
  assert.equal(detectDocumentType('Registration Form Applicant Signature'), 'form');
  assert.equal(detectDocumentType('Dear Sir, Subject: Leave, Sincerely'), 'letter');
  assert.equal(detectDocumentType('Chapter 4 Light Formula Summary Notes'), 'notes');
  assert.equal(detectDocumentType('5G WiFi Battery 82% WhatsApp 10:15 AM'), 'screenshot');

  const summary = summarizeExtractedText('A'.repeat(300), 100);
  assert.ok(summary.length <= 100);
  assert.ok(summary.endsWith('...'));
});

// 12. Image Q&A with follow-up session history
test('passes follow-up conversation history to provider for image Q&A', async () => {
  let receivedHistoryLen = 0;
  const cloud = makeFakeProvider({
    analyze: async (req) => {
      receivedHistoryLen = req.followUpHistory?.length ?? 0;
      return {
        description: 'Red car on road',
        objects: ['car'],
        scene: 'street',
        dominantColors: ['red'],
        isDocument: false,
        documentType: 'none',
        extractedText: '',
        detectedLanguages: [],
        documentSummary: '',
        importantInfo: [],
        dates: [],
        amounts: [],
        answer: 'Yes, there is only 1 car visible.',
        confidence: 'high',
        ocrConfidence: 'none',
        lowConfidenceNotes: [],
        processingMode: 'cloud',
        provider: 'gemini',
        model: 'gemini-helium',
        timestampMs: Date.now(),
      };
    },
  });

  const res = await runImageVisionAnalysis(SAMPLE_ENTRY, {
    task: 'question',
    question: 'Is there only one car?',
    imageDataUrl: SAMPLE_DATA_URL,
    followUpHistory: [
      { role: 'user', text: 'What color is the car?' },
      { role: 'assistant', text: 'It is red.' },
    ],
    cloudConsentGranted: true,
    cloudProvider: cloud,
  });
  assert.equal(res.ok, true);
  assert.equal(receivedHistoryLen, 2);
  assert.match(res.analysis?.answer || '', /1 car/i);
});

// 13. Visual search over cached real analysis + MediaIndex integration
test('ranks visual search matches from real cached vision/OCR analysis and feeds Phase 03.4 index', async () => {
  const analysis: VisionAnalysisResult = {
    mediaId: 'm-car',
    cacheVersion: VISION_CACHE_VERSION,
    description: 'Parked crimson sports car near mall entrance.',
    objects: ['car', 'building'],
    scene: 'outdoor parking',
    dominantColors: ['red', 'black'],
    isDocument: false,
    documentType: 'none',
    extractedText: 'PARKING SLOT B12',
    detectedLanguages: ['en'],
    documentSummary: '',
    importantInfo: [],
    dates: [],
    amounts: [],
    answer: 'A red sports car.',
    confidence: 'high',
    ocrConfidence: 'high',
    lowConfidenceNotes: [],
    processingMode: 'cloud',
    provider: 'gemini',
    model: 'gemini-helium',
    timestampMs: 1_700_000_000_000,
  };

  let cache = createEmptyVisionCache();
  cache = putCachedVisionAnalysis(cache, analysis);
  const hits = searchVisionAnalysisCache('red car slot b12', cache);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].mediaId, 'm-car');
  assert.ok(hits[0].matchedReasons.some((r) => r.startsWith('color:red')));
  assert.ok(hits[0].matchedReasons.some((r) => r.startsWith('object:car')));

  const mediaItems = [
    {
      id: 'm-car',
      title: 'IMG_001',
      url: 'https://example.com/img1.jpg',
      folder: 'Camera' as const,
      kind: 'photo' as const,
      createdAtMs: 1_700_000_000_000,
      timeLabel: 'Today',
    },
  ];
  const refreshed = refreshMediaIndex(mediaItems, { previousIndex: createEmptyMediaIndex() });
  const enriched = applyVisionAnalysisToMediaIndex(refreshed.store, analysis);
  const smartRes = await searchSmartMedia('crimson parking slot', mediaItems, enriched);
  assert.equal(smartRes.items.length, 1);
  assert.equal(smartRes.items[0].id, 'm-car');
});

// 14. Missing vision provider
test('returns provider_unavailable honestly when neither on-device nor cloud provider exists', async () => {
  const res = await runImageVisionAnalysis(SAMPLE_ENTRY, {
    task: 'describe',
    question: 'Describe',
    imageDataUrl: SAMPLE_DATA_URL,
    cloudConsentGranted: true,
    onDeviceProvider: null,
    cloudProvider: null,
  });
  assert.equal(res.ok, false);
  assert.equal(res.status, 'provider_unavailable');
  assert.match(res.message, /Metadata-only/i);
});

// 15. Timeout & AbortSignal cancellation
test('handles provider timeout and AbortSignal cancellation cleanly', async () => {
  const slowProvider = makeFakeProvider({
    analyze: async (req) =>
      new Promise((_, reject) => {
        const onAbort = () => reject(new Error('Aborted'));
        req.signal?.addEventListener('abort', onAbort, { once: true });
      }),
  });

  const timedOut = await runImageVisionAnalysis(SAMPLE_ENTRY, {
    task: 'describe',
    question: 'Slow test',
    imageDataUrl: SAMPLE_DATA_URL,
    cloudConsentGranted: true,
    cloudProvider: slowProvider,
    timeoutMs: 500,
  });
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.status, 'timeout');

  const controller = new AbortController();
  controller.abort();
  const cancelled = await runImageVisionAnalysis(SAMPLE_ENTRY, {
    task: 'describe',
    question: 'Already cancelled',
    imageDataUrl: SAMPLE_DATA_URL,
    cloudConsentGranted: true,
    cloudProvider: slowProvider,
    signal: controller.signal,
  });
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.status, 'cancelled');
});

// 16. Duplicate in-flight analysis prevention
test('blocks duplicate concurrent analysis requests for the same image and question', async () => {
  const inFlight = new Set<string>();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const provider = makeFakeProvider({
    analyze: async () => {
      await gate;
      return {
        description: 'Done',
        objects: [],
        scene: '',
        dominantColors: [],
        isDocument: false,
        documentType: 'none',
        extractedText: '',
        detectedLanguages: [],
        documentSummary: '',
        importantInfo: [],
        dates: [],
        amounts: [],
        answer: 'Done',
        confidence: 'medium',
        ocrConfidence: 'none',
        lowConfidenceNotes: [],
        processingMode: 'cloud',
        provider: 'gemini',
        model: 'gemini-helium',
        timestampMs: Date.now(),
      };
    },
  });

  const first = runImageVisionAnalysis(SAMPLE_ENTRY, {
    task: 'describe',
    question: 'Same q',
    imageDataUrl: SAMPLE_DATA_URL,
    cloudConsentGranted: true,
    cloudProvider: provider,
    inFlightSet: inFlight,
  });
  const second = await runImageVisionAnalysis(SAMPLE_ENTRY, {
    task: 'describe',
    question: 'same q',
    imageDataUrl: SAMPLE_DATA_URL,
    cloudConsentGranted: true,
    cloudProvider: provider,
    inFlightSet: inFlight,
  });
  assert.equal(second.ok, false);
  assert.equal(second.status, 'duplicate_in_flight');

  release();
  const firstRes = await first;
  assert.equal(firstRes.ok, true);
});

// 17. Cache version invalidation
test('invalidates stale vision cache entries whose cacheVersion does not match current version', () => {
  const stale: VisionAnalysisResult = {
    mediaId: 'old-1',
    cacheVersion: VISION_CACHE_VERSION + 99,
    description: 'Old',
    objects: [],
    scene: '',
    dominantColors: [],
    isDocument: false,
    documentType: 'none',
    extractedText: '',
    detectedLanguages: [],
    documentSummary: '',
    importantInfo: [],
    dates: [],
    amounts: [],
    answer: 'Old',
    confidence: 'low',
    ocrConfidence: 'none',
    lowConfidenceNotes: [],
    processingMode: 'cloud',
    provider: 'gemini',
    model: 'old',
    timestampMs: 1,
  };
  const cache = {
    version: VISION_CACHE_VERSION,
    entries: { [makeVisionCacheKey('old-1', VISION_CACHE_VERSION)]: stale },
  };
  assert.equal(getCachedVisionAnalysis(cache, 'old-1'), null);
});

// 18. Redaction & Privacy Shield hygiene
test('redacts OTP, MPIN, card-like digits, phone numbers, and emails from log strings', () => {
  const raw =
    'OTP: 482910 card 4111222233334444 phone +91 98765 43210 mail user@example.com mpin=1234';
  const clean = redactSensitiveLogText(raw);
  assert.ok(!clean.includes('482910'));
  assert.ok(!clean.includes('4111222233334444'));
  assert.ok(!clean.includes('98765'));
  assert.ok(!clean.includes('user@example.com'));
  assert.ok(!clean.includes('1234'));
  assert.ok(clean.includes('[REDACTED]'));
  assert.ok(clean.includes('[REDACTED_NUMBER]'));
  assert.ok(clean.includes('[REDACTED_PHONE]'));
  assert.ok(clean.includes('[REDACTED_EMAIL]'));
});

// 19. Analysis cache clearing & revoked URI protection
test('clearVisionAnalysisCache returns an empty cache and revoked URIs are rejected safely', async () => {
  const cleared = clearVisionAnalysisCache();
  assert.deepEqual(cleared.entries, {});
  assert.equal(cleared.version, VISION_CACHE_VERSION);

  const revoked = await runImageVisionAnalysis(
    { ...SAMPLE_ENTRY, uriAccessible: false, uriIssue: 'Permission revoked' },
    {
      task: 'describe',
      question: 'Inspect',
      imageDataUrl: SAMPLE_DATA_URL,
      cloudConsentGranted: true,
      cloudProvider: makeFakeProvider(),
    },
  );
  assert.equal(revoked.ok, false);
  assert.equal(revoked.status, 'revoked_uri');
});

// 20. Phase 03.4 fallback preserved when vision cache is empty
test('Phase 03.4 metadata-only search remains functional with empty vision cache', async () => {
  const items = [
    {
      id: 'ss-1',
      title: 'Electricity Bill Screenshot',
      url: 'https://example.com/ss1.png',
      folder: 'Screenshots' as const,
      kind: 'photo' as const,
      createdAtMs: Date.now(),
      timeLabel: 'Today',
    },
  ];
  const { store } = refreshMediaIndex(items, { previousIndex: createEmptyMediaIndex() });
  const visualHits = searchVisionAnalysisCache('screenshot', createEmptyVisionCache());
  assert.equal(visualHits.length, 0);
  const metaRes = await searchSmartMedia('last screenshot', items, store);
  assert.equal(metaRes.items.length, 1);
  assert.equal(metaRes.items[0].id, 'ss-1');
});
