/**
 * JARVIS — Phase 03.5
 * AI Vision, OCR & Image Understanding Intelligence Engine
 * ---------------------------------------------------------------------------
 * Modular architecture:
 *   Selected Image -> Secure Media Resolver -> Image Validation
 *                  -> Provider Selection (On-Device vs Consented Cloud)
 *                  -> Structured Analysis -> Versioned Cache & Search Index
 *
 * Strict Honesty & Privacy Rules:
 *  - NEVER fakes visual descriptions, object lists, colors, or OCR text.
 *  - NEVER uploads private images to cloud AI without explicit user consent.
 *  - NEVER claims on-device processing ran when cloud processing ran (or vice versa).
 *  - Face/person identity recognition remains disabled.
 *  - Redacts OTP/PIN/CVV/card numbers/emails/phones before diagnostic logging.
 *  - Preserves Phase 03.4 metadata-only search fallback intact.
 */

import type { MediaIndexEntry, MediaIndexStore } from './whatsappMediaIntelligence';
import { attachMetadataToIndexEntry } from './whatsappMediaIntelligence';

export const VISION_ANALYSIS_CACHE_KEY = 'jarvis_vision_analysis_cache_v1';
export const VISION_CACHE_VERSION = 1;
export const VISION_CACHE_MAX_ENTRIES = 80;
export const VISION_MAX_BASE64_CHARS = 6_000_000;
export const VISION_DEFAULT_TIMEOUT_MS = 25_000;
export const VISION_MAX_IMAGE_EDGE_PX = 1024;
export const VISION_ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export type VisionTask =
  | 'analyze'
  | 'describe'
  | 'objects'
  | 'ocr'
  | 'document'
  | 'question';

export type VisionDocumentType =
  | 'none'
  | 'receipt'
  | 'invoice'
  | 'notes'
  | 'screenshot'
  | 'form'
  | 'id_document'
  | 'letter'
  | 'other';

export type VisionConfidence = 'high' | 'medium' | 'low';
export type OcrConfidence = 'high' | 'medium' | 'low' | 'none';
export type VisionProcessingMode = 'on_device' | 'cloud';

export interface VisionFunctionSpec {
  readonly name: string;
  readonly description: string;
  readonly parameters: readonly string[];
  readonly riskTier: 'SAFE' | 'CONFIRM';
}

/**
 * Phase 03.5 Function Registry descriptors.
 */
export const VISION_INTELLIGENCE_FUNCTIONS: readonly VisionFunctionSpec[] = [
  {
    name: 'vision.analyze_image',
    description: 'Analyze an accessible image for description, objects, scene, colors, OCR text, and document classification.',
    parameters: ['mediaId', 'task', 'question', 'cloudConsentGranted'],
    riskTier: 'SAFE',
  },
  {
    name: 'vision.detect_objects',
    description: 'Detect and count clearly visible objects in a selected image via on-device or consented cloud vision.',
    parameters: ['mediaId', 'cloudConsentGranted'],
    riskTier: 'SAFE',
  },
  {
    name: 'vision.describe_image',
    description: 'Generate a factual visual description from actual image pixels (never simulated from filename).',
    parameters: ['mediaId', 'cloudConsentGranted'],
    riskTier: 'SAFE',
  },
  {
    name: 'vision.answer_image_question',
    description: 'Answer custom and follow-up questions about the currently selected image session.',
    parameters: ['mediaId', 'question', 'followUpHistory', 'cloudConsentGranted'],
    riskTier: 'SAFE',
  },
  {
    name: 'vision.search_visual_content',
    description: 'Search cached real vision analysis (objects, colors, descriptions, OCR text) ranked with metadata fallback.',
    parameters: ['query', 'entries', 'analysisCache'],
    riskTier: 'SAFE',
  },
  {
    name: 'ocr.extract_text',
    description: 'Extract clearly readable Hindi and English text from a selected image while reporting low-confidence notes honestly.',
    parameters: ['mediaId', 'cloudConsentGranted'],
    riskTier: 'SAFE',
  },
  {
    name: 'ocr.detect_language',
    description: 'Detect visible script/language(s) (Hindi Devanagari, English, Hinglish) from extracted OCR text.',
    parameters: ['text'],
    riskTier: 'SAFE',
  },
  {
    name: 'document.detect_type',
    description: 'Classify extracted text/document content into receipt, invoice, notes, screenshot, form, id_document, letter, or other.',
    parameters: ['text'],
    riskTier: 'SAFE',
  },
  {
    name: 'document.summarize',
    description: 'Produce a concise factual summary from extracted document OCR text.',
    parameters: ['text'],
    riskTier: 'SAFE',
  },
  {
    name: 'document.extract_information',
    description: 'Extract dates, currency amounts, and key lines from OCR text without fabricating missing details.',
    parameters: ['text'],
    riskTier: 'SAFE',
  },
  {
    name: 'vision.get_capabilities',
    description: 'Inspect actual on-device and server-side cloud vision/OCR availability honestly.',
    parameters: [],
    riskTier: 'SAFE',
  },
  {
    name: 'vision.clear_analysis_cache',
    description: 'Clear all stored vision analysis results and OCR caches.',
    parameters: [],
    riskTier: 'SAFE',
  },
];

export interface VisionCapabilities {
  readonly cloudVisionAvailable: boolean;
  readonly cloudOcrAvailable: boolean;
  readonly cloudProvider: string | null;
  readonly cloudModel: string | null;
  readonly cloudRequiresConsent: true;
  readonly onDeviceVisionAvailable: boolean;
  readonly onDeviceOcrAvailable: boolean;
  readonly faceRecognitionSupported: false;
  readonly note: string;
}

export interface VisionAnalysisResult {
  readonly mediaId: string;
  readonly cacheVersion: number;
  readonly description: string;
  readonly objects: readonly string[];
  readonly scene: string;
  readonly dominantColors: readonly string[];
  readonly isDocument: boolean;
  readonly documentType: VisionDocumentType;
  readonly extractedText: string;
  readonly detectedLanguages: readonly string[];
  readonly documentSummary: string;
  readonly importantInfo: readonly string[];
  readonly dates: readonly string[];
  readonly amounts: readonly string[];
  readonly answer: string;
  readonly confidence: VisionConfidence;
  readonly ocrConfidence: OcrConfidence;
  readonly lowConfidenceNotes: readonly string[];
  readonly processingMode: VisionProcessingMode;
  readonly provider: string;
  readonly model: string;
  readonly timestampMs: number;
}

export interface VisionProviderRequest {
  readonly mediaId: string;
  readonly imageDataUrl: string;
  readonly task: VisionTask;
  readonly question: string;
  readonly followUpHistory?: readonly VisionFollowUpTurn[];
  readonly signal?: AbortSignal;
}

export interface VisionEngineProvider {
  readonly id: string;
  readonly model: string;
  readonly processingMode: VisionProcessingMode;
  readonly supportsOcr: boolean;
  analyze: (req: VisionProviderRequest) => Promise<Omit<VisionAnalysisResult, 'mediaId' | 'cacheVersion'>>;
}

export interface VisionFollowUpTurn {
  readonly role: 'user' | 'assistant';
  readonly text: string;
}

export interface VisionAnalysisOutcome {
  readonly ok: boolean;
  readonly status:
    | 'ok'
    | 'consent_required'
    | 'consent_denied'
    | 'provider_unavailable'
    | 'invalid_image'
    | 'unsupported_format'
    | 'image_too_large'
    | 'revoked_uri'
    | 'duplicate_in_flight'
    | 'timeout'
    | 'cancelled'
    | 'error';
  readonly message: string;
  readonly fromCache?: boolean;
  readonly analysis?: VisionAnalysisResult;
  readonly processingMode?: VisionProcessingMode;
}

export interface VisionAnalysisCache {
  readonly version: number;
  readonly entries: Record<string, VisionAnalysisResult>;
}

// ---------------------------------------------------------------------------
// 1. Privacy Redaction & Image Validation
// ---------------------------------------------------------------------------

/**
 * Redacts OTPs, card-like numbers, emails, and long phone numbers from diagnostic strings.
 */
export function redactSensitiveLogText(raw: string): string {
  return (raw || '')
    .replace(/\b\d{12,19}\b/g, '[REDACTED_NUMBER]')
    .replace(/\b(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g, '[REDACTED_PHONE]')
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/\b(otp|mpin|cvv|pin)\s*[:=-]?\s*\d{3,8}\b/gi, '$1: [REDACTED]');
}

export function validateImageDataUrl(
  rawDataUrl: string,
): { ok: true; mimeType: string; base64Length: number } | { ok: false; status: 'invalid_image' | 'unsupported_format' | 'image_too_large'; message: string } {
  const url = (rawDataUrl || '').trim();
  const match = url.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    return {
      ok: false,
      status: 'invalid_image',
      message: 'Selected image could not be decoded into a valid base64 image payload.',
    };
  }
  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  if (!VISION_ALLOWED_MIME_TYPES.has(mimeType)) {
    return {
      ok: false,
      status: 'unsupported_format',
      message: `Unsupported image format "${mimeType}". Supported formats: JPEG, PNG, WebP, GIF.`,
    };
  }
  const base64Clean = match[2].replace(/\s+/g, '');
  if (base64Clean.length < 16) {
    return {
      ok: false,
      status: 'invalid_image',
      message: 'Image payload is empty or corrupted.',
    };
  }
  if (base64Clean.length > VISION_MAX_BASE64_CHARS) {
    return {
      ok: false,
      status: 'image_too_large',
      message: 'Image exceeds safe upload size limit. Please choose a smaller photo.',
    };
  }
  return { ok: true, mimeType, base64Length: base64Clean.length };
}

// ---------------------------------------------------------------------------
// 2. OCR & Document Intelligence Helpers (Deterministic, Zero Fabrication)
// ---------------------------------------------------------------------------

export function detectOcrLanguages(text: string): string[] {
  const clean = (text || '').trim();
  if (!clean) return [];
  const hasDevanagari = /[\u0900-\u097F]/.test(clean);
  const hasLatin = /[A-Za-z]/.test(clean);
  const langs: string[] = [];
  if (hasDevanagari) langs.push('hi');
  if (hasLatin) langs.push('en');
  if (hasDevanagari && hasLatin) langs.push('hinglish');
  return langs;
}

export function detectDocumentType(text: string): VisionDocumentType {
  const lower = (text || '').toLowerCase();
  if (!lower.trim()) return 'none';
  if (/\b(invoice|gstin|bill\s*to|tax\s*invoice|invoice\s*#?)\b/i.test(lower)) return 'invoice';
  if (/\b(receipt|subtotal|grand\s*total|paid|cash|upi|merchant|change\s*due)\b/i.test(lower)) {
    return 'receipt';
  }
  if (/\b(aadhaar|passport|driving\s*licen[cs]e|pan\s*card|identity|id\s*no|dob)\b/i.test(lower)) {
    return 'id_document';
  }
  if (/\b(application|registration|signature|fill\s+in|applicant|form)\b/i.test(lower)) {
    return 'form';
  }
  if (/\b(dear\s+|sincerely|regards|subject\s*:)\b/i.test(lower)) return 'letter';
  if (/\b(notes?|chapter|formula|todo|definition|summary|lecture)\b/i.test(lower)) return 'notes';
  if (/\b(am|pm|battery|5g|4g|wifi|message|whatsapp|route|km|min)\b/i.test(lower)) {
    return 'screenshot';
  }
  return 'other';
}

export function extractDocumentInformation(text: string): {
  dates: string[];
  amounts: string[];
  importantInfo: string[];
} {
  const clean = (text || '').trim();
  if (!clean) return { dates: [], amounts: [], importantInfo: [] };

  const dateMatches =
    clean.match(
      /\b(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|20\d{2}-\d{2}-\d{2}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{2,4})\b/gi,
    ) || [];
  const amountMatches =
    clean.match(/(?:₹|Rs\.?|INR|\$|€)\s?\d{1,3}(?:[,\d]*)(?:\.\d{1,2})?/gi) || [];

  const lines = clean
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 4)
    .slice(0, 6);

  return {
    dates: Array.from(new Set(dateMatches.map((d) => d.trim()))).slice(0, 10),
    amounts: Array.from(new Set(amountMatches.map((a) => a.trim()))).slice(0, 10),
    importantInfo: lines,
  };
}

export function summarizeExtractedText(text: string, maxChars = 240): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(40, maxChars - 3)).trimEnd()}...`;
}

export function searchExtractedText(
  text: string,
  query: string,
): { matched: boolean; snippets: string[] } {
  const q = (query || '').trim().toLowerCase();
  if (!q || !text) return { matched: false, snippets: [] };
  const terms = q.split(/\s+/).filter((t) => t.length >= 2);
  if (terms.length === 0) return { matched: false, snippets: [] };
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const snippets = lines.filter((line) => {
    const lower = line.toLowerCase();
    return terms.some((t) => lower.includes(t));
  });
  return { matched: snippets.length > 0, snippets: snippets.slice(0, 4) };
}

// ---------------------------------------------------------------------------
// 3. Versioned Analysis Cache (Metadata/Analysis Only — Never Image Bytes)
// ---------------------------------------------------------------------------

export function createEmptyVisionCache(): VisionAnalysisCache {
  return { version: VISION_CACHE_VERSION, entries: {} };
}

export function makeVisionCacheKey(mediaId: string, version = VISION_CACHE_VERSION): string {
  return `${mediaId}::v${version}`;
}

export function loadVisionAnalysisCache(): VisionAnalysisCache {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createEmptyVisionCache();
  }
  try {
    const raw = window.localStorage.getItem(VISION_ANALYSIS_CACHE_KEY);
    if (!raw) return createEmptyVisionCache();
    const parsed = JSON.parse(raw) as Partial<VisionAnalysisCache>;
    if (parsed?.version !== VISION_CACHE_VERSION || !parsed.entries || typeof parsed.entries !== 'object') {
      return createEmptyVisionCache();
    }
    return {
      version: VISION_CACHE_VERSION,
      entries: parsed.entries,
    };
  } catch {
    return createEmptyVisionCache();
  }
}

export function saveVisionAnalysisCache(cache: VisionAnalysisCache): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const keys = Object.keys(cache.entries);
    let entries = cache.entries;
    if (keys.length > VISION_CACHE_MAX_ENTRIES) {
      const sorted = keys
        .map((k) => ({ k, ts: cache.entries[k]?.timestampMs ?? 0 }))
        .sort((a, b) => b.ts - a.ts)
        .slice(0, VISION_CACHE_MAX_ENTRIES);
      entries = {};
      for (const item of sorted) entries[item.k] = cache.entries[item.k];
    }
    window.localStorage.setItem(
      VISION_ANALYSIS_CACHE_KEY,
      JSON.stringify({ version: VISION_CACHE_VERSION, entries }),
    );
  } catch {
    // Ignore quota failures gracefully
  }
}

export function clearVisionAnalysisCache(): VisionAnalysisCache {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(VISION_ANALYSIS_CACHE_KEY);
    } catch {
      // Ignore removal errors
    }
  }
  return createEmptyVisionCache();
}

export function getCachedVisionAnalysis(
  cache: VisionAnalysisCache,
  mediaId: string,
): VisionAnalysisResult | null {
  const key = makeVisionCacheKey(mediaId, VISION_CACHE_VERSION);
  const found = cache.entries[key];
  if (!found || found.cacheVersion !== VISION_CACHE_VERSION) return null;
  return found;
}

export function putCachedVisionAnalysis(
  cache: VisionAnalysisCache,
  result: VisionAnalysisResult,
): VisionAnalysisCache {
  const key = makeVisionCacheKey(result.mediaId, result.cacheVersion);
  return {
    version: VISION_CACHE_VERSION,
    entries: {
      ...cache.entries,
      [key]: result,
    },
  };
}

// ---------------------------------------------------------------------------
// 4. Visual Search Over Real Cached Vision Analysis
// ---------------------------------------------------------------------------

export function searchVisionAnalysisCache(
  query: string,
  cache: VisionAnalysisCache,
  allowedMediaIds?: ReadonlySet<string>,
): Array<{ mediaId: string; score: number; matchedReasons: string[] }> {
  const tokens = (query || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097F\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return [];

  const results: Array<{ mediaId: string; score: number; matchedReasons: string[] }> = [];

  for (const entry of Object.values(cache.entries)) {
    if (allowedMediaIds && !allowedMediaIds.has(entry.mediaId)) continue;
    let score = 0;
    const reasons = new Set<string>();

    const objectsText = entry.objects.join(' ').toLowerCase();
    const colorsText = entry.dominantColors.join(' ').toLowerCase();
    const descText = `${entry.description} ${entry.scene}`.toLowerCase();
    const ocrText = `${entry.extractedText} ${entry.documentSummary} ${entry.documentType}`.toLowerCase();

    for (const token of tokens) {
      if (objectsText.includes(token)) {
        score += 4;
        reasons.add(`object:${token}`);
      }
      if (colorsText.includes(token)) {
        score += 3;
        reasons.add(`color:${token}`);
      }
      if (descText.includes(token)) {
        score += 2;
        reasons.add(`scene:${token}`);
      }
      if (ocrText.includes(token)) {
        score += 3;
        reasons.add(`text:${token}`);
      }
      if (token === 'document' || token === 'documents' || token === 'receipt' || token === 'invoice') {
        if (entry.isDocument) {
          score += 4;
          reasons.add('document');
        }
      }
    }

    if (score > 0) {
      results.push({ mediaId: entry.mediaId, score, matchedReasons: Array.from(reasons) });
    }
  }

  return results.sort((a, b) => b.score - a.score);
}

/**
 * Feeds real vision analysis back into the Phase 03.4 Smart Media Search index.
 */
export function applyVisionAnalysisToMediaIndex(
  store: MediaIndexStore,
  result: VisionAnalysisResult,
): MediaIndexStore {
  const tags = [
    ...result.objects,
    ...(result.scene ? result.scene.toLowerCase().split(/\s+/).filter((w) => w.length >= 3) : []),
    ...(result.isDocument ? ['document', result.documentType] : []),
    ...result.detectedLanguages,
  ];
  return attachMetadataToIndexEntry(
    store,
    result.mediaId,
    {
      description: result.description,
      extractedText: result.extractedText,
      tags,
      colors: result.dominantColors,
    },
    result.timestampMs,
  );
}

// ---------------------------------------------------------------------------
// 5. Response Parsing & Provider Abstraction
// ---------------------------------------------------------------------------

export function parseVisionServerResponse(
  raw: unknown,
  mediaId: string,
  fallbackProcessingMode: VisionProcessingMode = 'cloud',
): VisionAnalysisResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const toList = (v: unknown): string[] =>
    Array.isArray(v)
      ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim())
      : [];

  const extractedText = typeof obj.extractedText === 'string' ? obj.extractedText.trim() : '';
  const detectedLanguages = toList(obj.detectedLanguages);
  const effectiveLanguages =
    detectedLanguages.length > 0 ? detectedLanguages : detectOcrLanguages(extractedText);

  const validDocTypes = new Set<VisionDocumentType>([
    'none', 'receipt', 'invoice', 'notes', 'screenshot', 'form', 'id_document', 'letter', 'other',
  ]);
  const rawDocType = typeof obj.documentType === 'string' ? (obj.documentType as VisionDocumentType) : 'none';
  const docType = validDocTypes.has(rawDocType)
    ? rawDocType
    : extractedText
      ? detectDocumentType(extractedText)
      : 'none';

  const parsedInfo = extractedText ? extractDocumentInformation(extractedText) : null;
  const description = typeof obj.description === 'string' ? obj.description.trim() : '';
  const answer =
    typeof obj.answer === 'string' && obj.answer.trim() ? obj.answer.trim() : description;
  if (!description && !answer && !extractedText) return null;

  const processingMode: VisionProcessingMode =
    obj.processingMode === 'on_device' ? 'on_device' : fallbackProcessingMode;

  return {
    mediaId,
    cacheVersion: VISION_CACHE_VERSION,
    description,
    objects: toList(obj.objects),
    scene: typeof obj.scene === 'string' ? obj.scene.trim() : '',
    dominantColors: toList(obj.dominantColors).map((c) => c.toLowerCase()),
    isDocument: Boolean(obj.isDocument) || (docType !== 'none' && docType !== 'screenshot'),
    documentType: docType,
    extractedText,
    detectedLanguages: effectiveLanguages,
    documentSummary:
      typeof obj.documentSummary === 'string' && obj.documentSummary.trim()
        ? obj.documentSummary.trim()
        : extractedText && Boolean(obj.isDocument)
          ? summarizeExtractedText(extractedText)
          : '',
    importantInfo: toList(obj.importantInfo).length > 0
      ? toList(obj.importantInfo)
      : parsedInfo?.importantInfo ?? [],
    dates: toList(obj.dates).length > 0 ? toList(obj.dates) : parsedInfo?.dates ?? [],
    amounts: toList(obj.amounts).length > 0 ? toList(obj.amounts) : parsedInfo?.amounts ?? [],
    answer,
    confidence:
      obj.confidence === 'high' || obj.confidence === 'medium' || obj.confidence === 'low'
        ? obj.confidence
        : 'medium',
    ocrConfidence:
      obj.ocrConfidence === 'high' ||
      obj.ocrConfidence === 'medium' ||
      obj.ocrConfidence === 'low' ||
      obj.ocrConfidence === 'none'
        ? obj.ocrConfidence
        : extractedText
          ? 'medium'
          : 'none',
    lowConfidenceNotes: toList(obj.lowConfidenceNotes),
    processingMode,
    provider: typeof obj.provider === 'string' && obj.provider.trim() ? obj.provider.trim() : 'gemini',
    model: typeof obj.model === 'string' && obj.model.trim() ? obj.model.trim() : 'gemini-helium',
    timestampMs:
      typeof obj.timestampMs === 'number' && Number.isFinite(obj.timestampMs)
        ? obj.timestampMs
        : Date.now(),
  };
}

/**
 * Fetches actual capabilities from the server without exposing API keys.
 */
export async function fetchVisionCapabilities(signal?: AbortSignal): Promise<VisionCapabilities> {
  try {
    const resp = await fetch('/api/jarvis/vision/capabilities', { signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = (await resp.json()) as Partial<VisionCapabilities>;
    return {
      cloudVisionAvailable: Boolean(data.cloudVisionAvailable),
      cloudOcrAvailable: Boolean(data.cloudOcrAvailable),
      cloudProvider: data.cloudProvider ?? null,
      cloudModel: data.cloudModel ?? null,
      cloudRequiresConsent: true,
      onDeviceVisionAvailable: Boolean(data.onDeviceVisionAvailable),
      onDeviceOcrAvailable: Boolean(data.onDeviceOcrAvailable),
      faceRecognitionSupported: false,
      note: data.note || 'Vision capability status retrieved.',
    };
  } catch {
    return {
      cloudVisionAvailable: false,
      cloudOcrAvailable: false,
      cloudProvider: null,
      cloudModel: null,
      cloudRequiresConsent: true,
      onDeviceVisionAvailable: false,
      onDeviceOcrAvailable: false,
      faceRecognitionSupported: false,
      note: 'Vision service is unreachable right now — metadata-only search remains available.',
    };
  }
}

/**
 * Server-backed Cloud Vision provider (calls /api/jarvis/vision/analyze; no client secrets).
 */
export function createServerGeminiVisionProvider(cloudConsentGranted: boolean): VisionEngineProvider {
  return {
    id: 'gemini',
    model: 'gemini-helium',
    processingMode: 'cloud',
    supportsOcr: true,
    async analyze(req) {
      const resp = await fetch('/api/jarvis/vision/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: req.signal,
        body: JSON.stringify({
          imageDataUrl: req.imageDataUrl,
          task: req.task,
          question: req.question,
          cloudConsentGranted,
          followUpHistory: req.followUpHistory,
        }),
      });
      const json = (await resp.json().catch(() => ({}))) as { error?: string; code?: string };
      if (!resp.ok) {
        const err = new Error(json.error || `Vision request failed (${resp.status}).`);
        (err as Error & { code?: string; status?: number }).code = json.code;
        (err as Error & { code?: string; status?: number }).status = resp.status;
        throw err;
      }
      const parsed = parseVisionServerResponse(json, req.mediaId, 'cloud');
      if (!parsed) {
        throw new Error('Vision provider returned an unreadable or empty analysis payload.');
      }
      const { mediaId: _m, cacheVersion: _v, ...rest } = parsed;
      return rest;
    },
  };
}

/**
 * Securely resolves and downscales an accessible image URL to a JPEG data URL in the browser.
 * Avoids sending large raw originals over the network or blowing mobile WebView memory.
 */
export async function resolveImageToDataUrl(
  rawUrl: string,
  options?: { maxEdgePx?: number; signal?: AbortSignal },
): Promise<string> {
  const url = (rawUrl || '').trim();
  if (!url) throw new Error('Empty image URL.');
  if (url.startsWith('data:')) {
    const check = validateImageDataUrl(url);
    if (!check.ok) throw new Error(check.message);
    return url;
  }

  const maxEdge = Math.max(256, options?.maxEdgePx ?? VISION_MAX_IMAGE_EDGE_PX);

  const response = await fetch(url, { signal: options?.signal });
  if (!response.ok) {
    throw new Error(`Unable to read selected media (${response.status}).`);
  }
  const blob = await response.blob();
  if (!blob.type.startsWith('image/')) {
    throw new Error(`Unsupported media format "${blob.type || 'unknown'}". Select a photo or screenshot.`);
  }

  if (typeof document !== 'undefined' && typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
      const targetW = Math.max(1, Math.round(bitmap.width * scale));
      const targetH = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, targetW, targetH);
        bitmap.close();
        return canvas.toDataURL('image/jpeg', 0.82);
      }
      bitmap.close();
    } catch {
      // Fallback to FileReader below
    }
  }

  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to encode image.'));
    };
    reader.onerror = () => reject(new Error('Failed to read image bytes.'));
    reader.readAsDataURL(blob);
  });
}

// ---------------------------------------------------------------------------
// 6. Orchestrator: Provider Selection, Consent Gate, Timeout & Dedup
// ---------------------------------------------------------------------------

export function selectVisionProvider(params: {
  onDeviceProvider?: VisionEngineProvider | null;
  cloudProvider?: VisionEngineProvider | null;
  preferOnDevice?: boolean;
}): VisionEngineProvider | null {
  if (params.preferOnDevice !== false && params.onDeviceProvider) {
    return params.onDeviceProvider;
  }
  if (params.cloudProvider) return params.cloudProvider;
  return params.onDeviceProvider ?? null;
}

const defaultInFlightRequests = new Set<string>();

export async function runImageVisionAnalysis(
  entry: Pick<MediaIndexEntry, 'id' | 'url' | 'kind' | 'uriAccessible' | 'uriIssue'>,
  params: {
    task: VisionTask;
    question: string;
    imageDataUrl?: string;
    followUpHistory?: readonly VisionFollowUpTurn[];
    cloudConsentGranted: boolean;
    cloudConsentDenied?: boolean;
    onDeviceProvider?: VisionEngineProvider | null;
    cloudProvider?: VisionEngineProvider | null;
    cache?: VisionAnalysisCache;
    forceRefresh?: boolean;
    signal?: AbortSignal;
    timeoutMs?: number;
    inFlightSet?: Set<string>;
  },
): Promise<VisionAnalysisOutcome> {
  if (params.signal?.aborted) {
    return { ok: false, status: 'cancelled', message: 'Image analysis cancelled.' };
  }
  if (!entry.uriAccessible) {
    return {
      ok: false,
      status: 'revoked_uri',
      message: entry.uriIssue || 'Media URI permission was revoked or expired — pick the image again.',
    };
  }

  // Return cached structured analysis for non-question base tasks when not force-refreshing
  const isCustomQuestion = params.task === 'question' && Boolean(params.followUpHistory?.length);
  if (params.cache && !params.forceRefresh && !isCustomQuestion && params.task === 'analyze') {
    const cached = getCachedVisionAnalysis(params.cache, entry.id);
    if (cached) {
      return {
        ok: true,
        status: 'ok',
        message: `Loaded cached ${cached.processingMode === 'on_device' ? 'on-device' : 'cloud'} analysis.`,
        fromCache: true,
        analysis: cached,
        processingMode: cached.processingMode,
      };
    }
  }

  const provider = selectVisionProvider({
    onDeviceProvider: params.onDeviceProvider,
    cloudProvider: params.cloudProvider,
  });

  if (!provider) {
    return {
      ok: false,
      status: 'provider_unavailable',
      message:
        'No on-device or cloud vision provider is currently available. Metadata-only search remains available.',
    };
  }

  // Strict explicit consent gate for cloud processing
  if (provider.processingMode === 'cloud') {
    if (params.cloudConsentDenied) {
      return {
        ok: false,
        status: 'consent_denied',
        message: 'Cloud analysis declined — your image was NOT uploaded.',
      };
    }
    if (!params.cloudConsentGranted) {
      return {
        ok: false,
        status: 'consent_required',
        message:
          'Explicit permission required before sending this image to server-side Gemini Vision. No image has been uploaded.',
      };
    }
  }

  const dataUrl = params.imageDataUrl ?? '';
  const validation = validateImageDataUrl(dataUrl);
  if (!validation.ok) {
    return {
      ok: false,
      status: validation.status,
      message: validation.message,
    };
  }

  const inFlight = params.inFlightSet ?? defaultInFlightRequests;
  const dedupKey = `${entry.id}:${params.task}:${params.question.trim().toLowerCase()}`;
  if (inFlight.has(dedupKey)) {
    return {
      ok: false,
      status: 'duplicate_in_flight',
      message: 'Analysis is already running for this image — please wait.',
    };
  }

  inFlight.add(dedupKey);
  const timeoutMs = Math.max(500, params.timeoutMs ?? VISION_DEFAULT_TIMEOUT_MS);
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  params.signal?.addEventListener('abort', onParentAbort, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const rawResult = await provider.analyze({
      mediaId: entry.id,
      imageDataUrl: dataUrl,
      task: params.task,
      question: params.question,
      followUpHistory: params.followUpHistory,
      signal: controller.signal,
    });

    const fullResult: VisionAnalysisResult = {
      ...rawResult,
      mediaId: entry.id,
      cacheVersion: VISION_CACHE_VERSION,
      processingMode: provider.processingMode,
      provider: rawResult.provider || provider.id,
      model: rawResult.model || provider.model,
    };

    return {
      ok: true,
      status: 'ok',
      message:
        provider.processingMode === 'on_device'
          ? `Analyzed on-device (${fullResult.model}).`
          : `Analyzed via cloud AI (${fullResult.provider} · ${fullResult.model}, store=false).`,
      fromCache: false,
      analysis: fullResult,
      processingMode: provider.processingMode,
    };
  } catch (err: unknown) {
    if (timedOut) {
      return { ok: false, status: 'timeout', message: 'Image analysis timed out — please retry.' };
    }
    if (params.signal?.aborted) {
      return { ok: false, status: 'cancelled', message: 'Image analysis cancelled.' };
    }
    const errObj = err as { message?: string; code?: string };
    return {
      ok: false,
      status:
        errObj.code === 'consent_required'
          ? 'consent_required'
          : errObj.code === 'provider_unavailable'
            ? 'provider_unavailable'
            : 'error',
      message: errObj.message || 'Image analysis failed — please retry.',
    };
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener('abort', onParentAbort);
    inFlight.delete(dedupKey);
  }
}
