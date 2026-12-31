import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Eye,
  FileText,
  FolderOpen,
  Loader2,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type { ExcludedChatsConfig } from '../../utils/jarvisV2Engine';
import {
  getSelectionBadgeNumber,
  toggleAlbumSelection,
} from '../../utils/whatsappMedia';
import {
  clearMediaIndex,
  describeMediaItem,
  extractTextFromMediaItem,
  loadMediaIndex,
  refreshMediaIndex,
  saveMediaIndex,
  searchSmartMedia,
  type MediaIndexEntry,
  type MediaIndexStore,
  type MediaIntelligenceResponse,
  type MediaSmartCategory,
} from '../../utils/whatsappMediaIntelligence';
import {
  applyVisionAnalysisToMediaIndex,
  clearVisionAnalysisCache,
  createServerGeminiVisionProvider,
  fetchVisionCapabilities,
  getCachedVisionAnalysis,
  loadVisionAnalysisCache,
  putCachedVisionAnalysis,
  resolveImageToDataUrl,
  runImageVisionAnalysis,
  saveVisionAnalysisCache,
  searchVisionAnalysisCache,
  type VisionAnalysisCache,
  type VisionAnalysisResult,
  type VisionCapabilities,
  type VisionFollowUpTurn,
  type VisionTask,
} from '../../utils/whatsappVision';
import { formatDuration, type WaMediaItem } from '../../utils/whatsappMode';
import { DualModeMicButton } from './DualModeMicButton';

const RASTER_IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif)(?:[?#]|$)/i;

interface PendingVisionRequest {
  readonly mediaId: string;
  readonly task: VisionTask;
  readonly question: string;
  readonly forceRefresh?: boolean;
}

const CATEGORY_CHIPS: readonly { id: MediaSmartCategory; label: string; testId: string }[] = [
  { id: 'all', label: 'All', testId: 'wa-album-folder-all' },
  { id: 'photos', label: 'Photos', testId: 'wa-album-folder-photos' },
  { id: 'videos', label: 'Videos', testId: 'wa-album-folder-videos' },
  { id: 'screenshots', label: 'Screenshots', testId: 'wa-album-folder-screenshots' },
  { id: 'documents', label: 'Documents', testId: 'wa-album-folder-documents' },
  { id: 'camera', label: 'Camera', testId: 'wa-album-folder-camera' },
  { id: 'ar', label: 'AR Captures', testId: 'wa-album-folder-ar-captures' },
  { id: 'recent', label: 'Recent', testId: 'wa-album-folder-recent' },
];

interface SmartAlbumSheetProps {
  open: boolean;
  items: readonly WaMediaItem[];
  excludedChats?: ExcludedChatsConfig;
  initialSearchQuery?: string;
  onInitialSearchConsumed?: () => void;
  onClose: () => void;
  onAddDeviceMedia: (newItems: WaMediaItem[]) => void;
  onProceedToPreview: (selected: WaMediaItem[]) => void;
}

/**
 * Phase 07 / 03.4 — Smart Album, Smart Media Search & Media Intelligence Sheet.
 * Supports natural-language Hindi/Hinglish/English search (Type + Mic),
 * smart categorization (no file moves), lightweight metadata-only index with refresh/clear,
 * honest Ask JARVIS inspection (no fake vision/OCR/face ID),
 * and Prepare WhatsApp Share routing through the mandatory MediaSendPreviewModal.
 */
export function SmartAlbumSheet({
  open,
  items,
  excludedChats,
  initialSearchQuery,
  onInitialSearchConsumed,
  onClose,
  onAddDeviceMedia,
  onProceedToPreview,
}: SmartAlbumSheetProps) {
  const [category, setCategory] = useState<MediaSmartCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [indexStore, setIndexStore] = useState<MediaIndexStore>(() => loadMediaIndex());
  const [visionCache, setVisionCache] = useState<VisionAnalysisCache>(() =>
    loadVisionAnalysisCache(),
  );
  const [visionCaps, setVisionCaps] = useState<VisionCapabilities | null>(null);
  const [consentByMediaId, setConsentByMediaId] = useState<Record<string, boolean>>({});
  const [pendingVision, setPendingVision] = useState<PendingVisionRequest | null>(null);
  const [visionResult, setVisionResult] = useState<VisionAnalysisResult | null>(null);
  const [visionNotice, setVisionNotice] = useState<string | null>(null);
  const [customQuestion, setCustomQuestion] = useState('');
  const [followUpHistory, setFollowUpHistory] = useState<VisionFollowUpTurn[]>([]);
  const [indexNotice, setIndexNotice] = useState<string | null>(null);
  const [searchStatus, setSearchStatus] = useState<string | null>(null);
  const [matchedItems, setMatchedItems] = useState<readonly WaMediaItem[]>(items);
  const [detailItemId, setDetailItemId] = useState<string | null>(null);
  const [aiResponse, setAiResponse] = useState<MediaIntelligenceResponse | null>(null);
  const [aiBusy, setAiBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const visionAbortRef = useRef<AbortController | null>(null);

  // Fetch actual on-device / cloud vision capabilities whenever sheet opens
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetchVisionCapabilities(controller.signal).then((caps) => {
      if (!controller.signal.aborted) setVisionCaps(caps);
    });
    return () => {
      controller.abort();
      visionAbortRef.current?.abort();
    };
  }, [open]);

  // Clear per-image follow-up session & consent prompt when switching/closing detail panel
  const resetDetailSession = (nextMediaId: string | null) => {
    visionAbortRef.current?.abort();
    setDetailItemId(nextMediaId);
    setAiResponse(null);
    setPendingVision(null);
    setVisionNotice(null);
    setCustomQuestion('');
    setFollowUpHistory([]);
    setAiBusy(false);
    setVisionResult(nextMediaId ? getCachedVisionAnalysis(visionCache, nextMediaId) : null);
  };

  // Sync lightweight metadata-only index when sheet opens or media list changes
  useEffect(() => {
    if (!open) return;
    const { store } = refreshMediaIndex(items, {
      previousIndex: indexStore,
      excludedChats,
    });
    setIndexStore(store);
    saveMediaIndex(store);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, items]);

  // Consume voice-triggered initial search query cleanly
  useEffect(() => {
    if (!open || !initialSearchQuery) return;
    setSearchQuery(initialSearchQuery);
    setCategory('all');
    resetDetailSession(null);
    onInitialSearchConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialSearchQuery, onInitialSearchConsumed]);

  // Bounded cancellable Smart Media Search (Phase 03.5 visual cache + Phase 03.4 metadata fallback)
  useEffect(() => {
    if (!open) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const trimmed = searchQuery.trim();
    if (!trimmed && category === 'all') {
      setMatchedItems(items);
      setSearchStatus(null);
      return;
    }

    let cancelled = false;
    void searchSmartMedia(trimmed || category, items, indexStore, {
      category: category !== 'all' ? category : undefined,
      excludedChats,
      signal: controller.signal,
    }).then((res) => {
      if (cancelled || controller.signal.aborted) return;
      if (!trimmed) {
        setMatchedItems(res.items);
        setSearchStatus(res.message);
        return;
      }

      const categoryPool =
        category === 'all'
          ? items
          : items.filter((it) => {
              const e = indexStore.entries.find((en) => en.id === it.id);
              return e ? e.categories.includes(category) : true;
            });
      const allowedIds = new Set(categoryPool.map((it) => it.id));
      const visualHits = searchVisionAnalysisCache(trimmed, visionCache, allowedIds);

      if (visualHits.length === 0) {
        setMatchedItems(res.items);
        setSearchStatus(res.message);
        return;
      }

      const itemById = new Map(categoryPool.map((it) => [it.id, it]));
      const merged: WaMediaItem[] = [];
      const seen = new Set<string>();
      for (const hit of visualHits) {
        const found = itemById.get(hit.mediaId);
        if (found && !seen.has(found.id)) {
          seen.add(found.id);
          merged.push(found);
        }
      }
      for (const metaItem of res.items) {
        if (!seen.has(metaItem.id)) {
          seen.add(metaItem.id);
          merged.push(metaItem);
        }
      }
      setMatchedItems(merged);
      setSearchStatus(
        `${merged.length} match(es) — ${visualHits.length} from real vision/OCR analysis`,
      );
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, searchQuery, category, items, indexStore, visionCache, excludedChats]);

  const entryById = useMemo(() => {
    const map = new Map<string, MediaIndexEntry>();
    for (const e of indexStore.entries) map.set(e.id, e);
    return map;
  }, [indexStore]);

  if (!open) return null;

  const detailItem = detailItemId ? items.find((i) => i.id === detailItemId) || null : null;
  const detailEntry = detailItemId ? entryById.get(detailItemId) || null : null;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => toggleAlbumSelection(prev, id));
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const now = Date.now();
    const added: WaMediaItem[] = files.map((file, idx) => {
      const isVideo = file.type.startsWith('video/');
      return {
        id: `dev-${now}-${idx}`,
        title: file.name.replace(/\.[^.]+$/, '') || (isVideo ? 'Video' : 'Photo'),
        url: URL.createObjectURL(file),
        folder: 'Camera',
        kind: isVideo ? 'video' : 'photo',
        durationSec: isVideo ? 12 : undefined,
        createdAtMs: now - idx,
        timeLabel: 'Just now',
      };
    });
    onAddDeviceMedia(added);
    setSelectedIds((prev) => [...prev, ...added.map((a) => a.id)]);
    e.target.value = '';
  };

  const handleRefreshIndex = () => {
    const res = refreshMediaIndex(items, { previousIndex: indexStore, excludedChats });
    setIndexStore(res.store);
    saveMediaIndex(res.store);
    setIndexNotice(
      `Index refreshed (${res.store.entries.length} item(s), ${res.removedCount} pruned, ${res.revokedCount} revoked).`,
    );
  };

  const handleClearAnalysisCache = () => {
    const empty = clearVisionAnalysisCache();
    setVisionCache(empty);
    setVisionResult(null);
    setConsentByMediaId({});
    setPendingVision(null);
    setFollowUpHistory([]);
    setVisionNotice('All cached vision analysis and OCR results cleared (original files untouched).');
  };

  const handleClearIndex = () => {
    const empty = clearMediaIndex();
    setIndexStore(empty);
    setAiResponse(null);
    handleClearAnalysisCache();
    setIndexNotice('Generated media metadata index and vision cache cleared.');
  };

  const runMetadataFallback = async (entry: MediaIndexEntry, task: VisionTask) => {
    if (task === 'ocr') {
      const res = await extractTextFromMediaItem(entry);
      setAiResponse(res);
    } else if (task === 'document') {
      const isDoc = entry.categories.includes('documents');
      setAiResponse({
        ok: true,
        status: 'metadata_only',
        source: 'metadata_only',
        isDocument: isDoc,
        answer: isDoc
          ? `Metadata only — "${entry.title}" looks like a document based on filename/MIME (${entry.mimeType}).`
          : `Metadata only — no document markers found for "${entry.title}" (${entry.mimeType}). Real pixel scanning is unavailable.`,
      });
    } else {
      const res = await describeMediaItem(entry, 'What is in this photo?');
      setAiResponse(res);
    }
  };

  const executeVisionAnalysis = async (req: PendingVisionRequest, consentGranted: boolean) => {
    if (!detailItem || !detailEntry || detailItem.id !== req.mediaId) return;

    // Video files without raster poster images cannot be analyzed directly without frame extraction
    if (
      detailItem.kind === 'video' &&
      !detailItem.url.startsWith('data:image/') &&
      !RASTER_IMAGE_EXT_RE.test(detailItem.url)
    ) {
      setVisionNotice(
        'Direct AI vision supports photos, screenshots, and poster images. Video frame extraction is not enabled on this device.',
      );
      await runMetadataFallback(detailEntry, req.task);
      return;
    }

    visionAbortRef.current?.abort();
    const controller = new AbortController();
    visionAbortRef.current = controller;

    setAiBusy(true);
    setVisionNotice(null);
    setAiResponse(null);
    setPendingVision(null);

    try {
      const imageDataUrl = await resolveImageToDataUrl(detailItem.url, {
        signal: controller.signal,
      });
      const outcome = await runImageVisionAnalysis(detailEntry, {
        task: req.task,
        question: req.question,
        imageDataUrl,
        followUpHistory: req.task === 'question' ? followUpHistory : undefined,
        cloudConsentGranted: consentGranted,
        cloudProvider: createServerGeminiVisionProvider(consentGranted),
        cache: visionCache,
        forceRefresh: req.forceRefresh ?? req.task !== 'analyze',
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      if (!outcome.ok || !outcome.analysis) {
        setVisionNotice(outcome.message);
        if (outcome.status === 'provider_unavailable') {
          await runMetadataFallback(detailEntry, req.task);
        }
        return;
      }

      const analysis = outcome.analysis;
      setVisionResult(analysis);
      setVisionNotice(outcome.message);

      if (req.task === 'question') {
        setFollowUpHistory((prev) => [
          ...prev,
          { role: 'user', text: req.question },
          { role: 'assistant', text: analysis.answer || analysis.description },
        ]);
        setCustomQuestion('');
      }

      const nextCache = putCachedVisionAnalysis(visionCache, analysis);
      setVisionCache(nextCache);
      saveVisionAnalysisCache(nextCache);

      const updatedIndex = applyVisionAnalysisToMediaIndex(indexStore, analysis);
      setIndexStore(updatedIndex);
      saveMediaIndex(updatedIndex);
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      const msg = err instanceof Error ? err.message : 'Unable to read image for analysis.';
      setVisionNotice(
        `${msg} Original image was NOT uploaded. Metadata-only search remains available.`,
      );
      await runMetadataFallback(detailEntry, req.task);
    } finally {
      if (!controller.signal.aborted) setAiBusy(false);
    }
  };

  const requestVisionAction = (task: VisionTask, question: string, forceRefresh = false) => {
    if (!detailItem || !detailEntry) return;

    // Serve cached structured analysis immediately when available for non-question actions
    if (!forceRefresh && task !== 'question') {
      const cached = getCachedVisionAnalysis(visionCache, detailItem.id);
      if (cached) {
        setVisionResult(cached);
        setAiResponse(null);
        setPendingVision(null);
        setVisionNotice(
          `Loaded cached ${cached.processingMode === 'on_device' ? 'on-device' : 'cloud'} analysis (${cached.model}).`,
        );
        return;
      }
    }

    // If cloud vision is unavailable (and no on-device vision), fall back honestly to metadata
    if (visionCaps && !visionCaps.onDeviceVisionAvailable && !visionCaps.cloudVisionAvailable) {
      setVisionNotice(
        'Cloud Gemini Vision is not configured on the server (missing API key) and on-device ML Kit is unavailable. Showing metadata-only info below.',
      );
      void runMetadataFallback(detailEntry, task);
      return;
    }

    // Explicit per-image session consent required before ANY cloud image upload
    if (!consentByMediaId[detailItem.id] && !visionCaps?.onDeviceVisionAvailable) {
      setPendingVision({ mediaId: detailItem.id, task, question, forceRefresh });
      setVisionNotice(null);
      return;
    }

    void executeVisionAnalysis({ mediaId: detailItem.id, task, question, forceRefresh }, true);
  };

  const handleConsentAllow = () => {
    if (!pendingVision) return;
    const req = pendingVision;
    setConsentByMediaId((prev) => ({ ...prev, [req.mediaId]: true }));
    void executeVisionAnalysis(req, true);
  };

  const handleConsentDecline = () => {
    setPendingVision(null);
    setVisionNotice('Cloud analysis declined — your image was NOT uploaded.');
  };

  const handleAskCustomQuestion = () => {
    const q = customQuestion.trim();
    if (!q || aiBusy) return;
    requestVisionAction('question', q, true);
  };

  const selectedItems = selectedIds
    .map((id) => items.find((item) => item.id === id))
    .filter((item): item is WaMediaItem => Boolean(item));

  const node = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Smart Album Gallery"
      data-testid="wa-album-sheet"
      className="fixed inset-0 z-[92] w-full max-w-[100vw] h-[100dvh] bg-black/65 backdrop-blur-xs flex items-end justify-center overflow-hidden"
    >
      <button
        type="button"
        aria-label="Dismiss album"
        onClick={onClose}
        className="absolute inset-0 cursor-pointer"
      />
      <div className="wa-slide-up relative z-10 w-full max-w-2xl max-h-[86dvh] bg-[#111b21] border-t border-x border-[#2a3942] rounded-t-3xl flex flex-col overflow-hidden pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {/* Drag Handle */}
        <div className="pt-2.5 pb-1 flex justify-center shrink-0">
          <span className="w-10 h-1 rounded-full bg-[#2a3942]" aria-hidden="true" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-[#2a3942]/80 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#e9edef] leading-tight">
              Smart Media Search
            </h2>
            <p className="text-[11px] text-[#8696a0] truncate">
              {visionCaps?.cloudVisionAvailable
                ? 'Real Vision/OCR ready (consent req.)'
                : 'Metadata index · On-device vision N/A'}{' '}
              · {indexStore.entries.length} item(s)
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="wa-media-refresh-index-btn"
              onClick={handleRefreshIndex}
              title="Refresh media index"
              aria-label="Refresh media index"
              className="w-8 h-8 rounded-full bg-[#202c33] hover:bg-[#2a3942] text-[#22d3ee] flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="wa-media-clear-index-btn"
              onClick={handleClearIndex}
              title="Clear generated media index"
              aria-label="Clear generated media index"
              className="w-8 h-8 rounded-full bg-[#202c33] hover:bg-[#2a3942] text-[#8696a0] hover:text-rose-400 flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*"
              multiple
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              data-testid="wa-album-device-picker-btn"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#202c33] hover:bg-[#2a3942] text-xs font-medium text-[#e9edef] cursor-pointer whitespace-nowrap"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#00a884]" aria-hidden="true" />
              <span>Device</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close album"
              className="w-8 h-8 rounded-full hover:bg-[#202c33] text-[#8696a0] hover:text-[#e9edef] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Natural-Language Search Bar (Type + Mic) */}
        <div className="px-4 pt-2.5 pb-1 shrink-0 space-y-1.5">
          <div className="flex items-center gap-2 bg-[#0b141a] border border-[#22d3ee]/30 focus-within:border-[#22d3ee] rounded-full px-3 py-1.5">
            <Search className="w-3.5 h-3.5 text-[#22d3ee] shrink-0" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              data-testid="wa-smart-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder='Try "Last screenshot", "Kal wali video", "Red car"...'
              aria-label="Smart media search"
              className="flex-1 min-w-0 bg-transparent text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search query"
                onClick={() => setSearchQuery('')}
                className="w-5 h-5 rounded-full hover:bg-[#202c33] text-[#8696a0] hover:text-[#e9edef] flex items-center justify-center cursor-pointer"
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
            <DualModeMicButton
              value={searchQuery}
              onChangeValue={setSearchQuery}
              inputRef={searchInputRef}
              size="xs"
              variant="subtle"
              label="Voice search media"
            />
          </div>

          {(searchStatus || indexNotice) && (
            <p
              data-testid="wa-smart-search-status"
              className="text-[11px] text-[#22d3ee]/90 leading-snug px-1"
            >
              {searchStatus || indexNotice}
            </p>
          )}
        </div>

        {/* Smart Category Filter Chips */}
        <div
          role="tablist"
          aria-label="Media folders and smart categories"
          className="flex items-center gap-1.5 px-4 py-2 overflow-x-auto shrink-0"
        >
          {CATEGORY_CHIPS.map((chip) => {
            const active = category === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={chip.testId}
                onClick={() => setCategory(chip.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#00a884] text-[#0b141a]'
                    : 'bg-[#202c33] text-[#8696a0] hover:text-[#e9edef]'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        {/* Media Detail & Ask JARVIS Vision/OCR Panel (when inspecting an item) */}
        {detailItem && detailEntry && (
          <div
            data-testid="wa-media-detail-panel"
            className="mx-3 mb-2 p-3 rounded-2xl bg-[#0b141a] border border-[#22d3ee]/35 shrink-0 space-y-2.5 max-h-[48dvh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-xs font-semibold text-[#e9edef] truncate">
                  {detailItem.title}
                </h3>
                <p className="text-[11px] text-[#8696a0]">
                  {detailEntry.kind === 'video' ? 'Video' : 'Photo'} · {detailEntry.mimeType} ·{' '}
                  {detailEntry.folder} · {detailEntry.timeLabel}
                  {!detailEntry.uriAccessible ? ' · Revoked URI' : ''}
                </p>
                <div className="flex flex-wrap items-center gap-1 mt-1">
                  <span
                    data-testid="wa-vision-cap-status"
                    className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                      visionCaps?.cloudVisionAvailable
                        ? 'bg-[#00a884]/20 text-[#25d366] border border-[#00a884]/40'
                        : 'bg-[#202c33] text-[#8696a0] border border-[#2a3942]'
                    }`}
                  >
                    {visionCaps === null
                      ? 'Checking vision providers...'
                      : visionCaps.cloudVisionAvailable
                        ? 'Cloud Gemini Ready (consent req.) · On-device: N/A'
                        : 'Cloud unavailable · Metadata only'}
                  </span>
                  {detailEntry.categories
                    .filter((c) => c !== 'all')
                    .map((cat) => (
                      <span
                        key={cat}
                        className="px-1.5 py-0.5 rounded bg-[#202c33] text-[10px] text-[#22d3ee] capitalize"
                      >
                        {cat}
                      </span>
                    ))}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close media details"
                onClick={() => resetDetailSession(null)}
                className="w-7 h-7 rounded-full hover:bg-[#202c33] text-[#8696a0] hover:text-[#e9edef] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {/* Primary Vision & OCR Action Controls */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                data-testid="wa-media-ask-describe-btn"
                disabled={aiBusy}
                onClick={() => requestVisionAction('describe', 'What is in this photo?')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#202c33] hover:bg-[#2a3942] border border-[#22d3ee]/30 text-[11px] text-[#e9edef] disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="w-3 h-3 text-[#22d3ee]" aria-hidden="true" />
                <span>What&apos;s in this?</span>
              </button>
              <button
                type="button"
                data-testid="wa-media-ask-objects-btn"
                disabled={aiBusy}
                onClick={() =>
                  requestVisionAction('objects', 'List and count the clearly visible objects in this image.', true)
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#202c33] hover:bg-[#2a3942] text-[11px] text-[#e9edef] disabled:opacity-50 cursor-pointer"
              >
                <Eye className="w-3 h-3 text-[#22d3ee]" aria-hidden="true" />
                <span>Detect objects</span>
              </button>
              <button
                type="button"
                data-testid="wa-media-ask-doc-btn"
                disabled={aiBusy}
                onClick={() =>
                  requestVisionAction('document', 'Identify whether this image is a document and summarize key dates, amounts, and information.', true)
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#202c33] hover:bg-[#2a3942] text-[11px] text-[#e9edef] disabled:opacity-50 cursor-pointer"
              >
                <FileText className="w-3 h-3 text-[#00a884]" aria-hidden="true" />
                <span>Document summary</span>
              </button>
              <button
                type="button"
                data-testid="wa-media-ask-ocr-btn"
                disabled={aiBusy}
                onClick={() =>
                  requestVisionAction('ocr', 'Extract all clearly readable text (Hindi and English) from this image.', true)
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#202c33] hover:bg-[#2a3942] text-[11px] text-[#e9edef] disabled:opacity-50 cursor-pointer"
              >
                <span>Extract text (OCR)</span>
              </button>
              <button
                type="button"
                data-testid="wa-vision-clear-cache-btn"
                onClick={handleClearAnalysisCache}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#202c33] hover:bg-rose-500/20 text-[11px] text-[#8696a0] hover:text-rose-300 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
                <span>Clear Analysis</span>
              </button>
              <button
                type="button"
                data-testid="wa-media-prepare-share-btn"
                onClick={() => {
                  resetDetailSession(null);
                  setSelectedIds([]);
                  onProceedToPreview([detailItem]);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00a884] hover:bg-[#25d366] text-[11px] font-semibold text-[#0b141a] cursor-pointer ml-auto"
              >
                <span>Prepare WhatsApp Share</span>
                <ArrowRight className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>

            {/* Explicit Cloud AI Consent Prompt — Never Uploads Silently */}
            {pendingVision && pendingVision.mediaId === detailItem.id && (
              <div
                data-testid="wa-vision-consent-prompt"
                className="rounded-xl bg-[#111b21] border border-amber-400/45 p-2.5 space-y-2"
              >
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="text-[11px] text-[#e9edef] leading-snug">
                    <p className="font-semibold text-amber-300">Cloud AI Permission Required</p>
                    <p className="text-[#aebac1] mt-0.5">
                      No on-device vision model is available. Sending this selected image to
                      server-side Gemini Vision ({visionCaps?.cloudModel || 'gemini-helium'}, not
                      stored) requires your permission. Nothing has been uploaded yet.
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    data-testid="wa-vision-consent-decline-btn"
                    onClick={handleConsentDecline}
                    className="px-2.5 py-1 rounded-lg bg-[#202c33] hover:bg-[#2a3942] text-[11px] text-[#e9edef] cursor-pointer"
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    data-testid="wa-vision-consent-allow-btn"
                    onClick={handleConsentAllow}
                    className="px-2.5 py-1 rounded-lg bg-[#00a884] hover:bg-[#25d366] text-[11px] font-semibold text-[#0b141a] cursor-pointer"
                  >
                    Allow &amp; Analyze
                  </button>
                </div>
              </div>
            )}

            {/* Loading State */}
            {aiBusy && (
              <div className="flex items-center gap-2 text-[11px] text-[#22d3ee] bg-[#111b21] border border-[#22d3ee]/25 rounded-xl px-2.5 py-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                <span>Analyzing selected image pixels...</span>
              </div>
            )}

            {/* Notice / Honest Status Line */}
            {visionNotice && !aiBusy && (
              <p
                data-testid="wa-vision-status-notice"
                className="text-[11px] leading-snug text-[#aebac1] bg-[#111b21] border border-[#2a3942] rounded-xl px-2.5 py-1.5"
              >
                {visionNotice}
              </p>
            )}

            {/* Real Structured Vision, OCR & Document Results */}
            {visionResult && (
              <div
                data-testid="wa-vision-result-panel"
                className="rounded-xl bg-[#111b21] border border-[#2a3942] p-2.5 space-y-2 text-[11px] text-[#e9edef]"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-1.5 py-0.5 rounded bg-[#202c33] text-[10px] font-mono text-[#22d3ee]">
                    {visionResult.processingMode === 'on_device'
                      ? `On-Device · ${visionResult.model}`
                      : `Cloud · ${visionResult.model} · store=false`}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-[#202c33] text-[10px] text-[#8696a0] capitalize">
                    Confidence: {visionResult.confidence}
                  </span>
                  {visionResult.scene && (
                    <span className="px-1.5 py-0.5 rounded bg-[#202c33] text-[10px] text-[#aebac1]">
                      Scene: {visionResult.scene}
                    </span>
                  )}
                </div>

                <p className="leading-relaxed text-[#e9edef]">
                  {visionResult.answer || visionResult.description}
                </p>

                {visionResult.objects.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10px] text-[#8696a0] mr-0.5">Objects:</span>
                    {visionResult.objects.map((obj) => (
                      <span
                        key={obj}
                        className="px-1.5 py-0.5 rounded bg-[#202c33] text-[10px] text-[#e9edef]"
                      >
                        {obj}
                      </span>
                    ))}
                  </div>
                )}

                {visionResult.dominantColors.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10px] text-[#8696a0] mr-0.5">Colors:</span>
                    {visionResult.dominantColors.map((col) => (
                      <span
                        key={col}
                        className="px-1.5 py-0.5 rounded bg-[#202c33] text-[10px] text-[#22d3ee] capitalize"
                      >
                        {col}
                      </span>
                    ))}
                  </div>
                )}

                {visionResult.extractedText && (
                  <div className="rounded-lg bg-[#0b141a] border border-[#2a3942] p-2 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-[#8696a0]">
                      <span>
                        Extracted Text (OCR · {visionResult.ocrConfidence})
                      </span>
                      {visionResult.detectedLanguages.length > 0 && (
                        <span className="uppercase text-[#22d3ee]">
                          {visionResult.detectedLanguages.join(' / ')}
                        </span>
                      )}
                    </div>
                    <pre className="whitespace-pre-wrap break-words font-sans text-[11px] text-[#e9edef] max-h-28 overflow-y-auto">
                      {visionResult.extractedText}
                    </pre>
                    {visionResult.lowConfidenceNotes.length > 0 && (
                      <p className="text-[10px] text-amber-300">
                        Uncertain regions: {visionResult.lowConfidenceNotes.join('; ')}
                      </p>
                    )}
                  </div>
                )}

                {(visionResult.isDocument || visionResult.documentType !== 'none') && (
                  <div className="rounded-lg bg-[#0b141a] border border-[#00a884]/35 p-2 space-y-1">
                    <p className="text-[10px] font-semibold text-[#25d366] capitalize">
                      Document: {visionResult.documentType.replace('_', ' ')}
                    </p>
                    {visionResult.documentSummary && (
                      <p className="text-[11px] text-[#e9edef]">{visionResult.documentSummary}</p>
                    )}
                    {visionResult.dates.length > 0 && (
                      <p className="text-[10px] text-[#aebac1]">
                        Dates: {visionResult.dates.join(', ')}
                      </p>
                    )}
                    {visionResult.amounts.length > 0 && (
                      <p className="text-[10px] text-[#aebac1]">
                        Amounts: {visionResult.amounts.join(', ')}
                      </p>
                    )}
                    {visionResult.importantInfo.length > 0 && (
                      <ul className="list-disc list-inside text-[10px] text-[#aebac1] space-y-0.5">
                        {visionResult.importantInfo.slice(0, 4).map((line, i) => (
                          <li key={i}>{line}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Metadata-only Fallback Response (clearly separated from AI vision) */}
            {aiResponse && (
              <p
                data-testid="wa-media-ask-response"
                className="text-[11px] leading-relaxed text-[#e9edef] bg-[#111b21] border border-[#2a3942] rounded-xl px-2.5 py-2"
              >
                {aiResponse.answer}
              </p>
            )}

            {/* Selected-Image Follow-Up Q&A Session */}
            {followUpHistory.length > 0 && (
              <div className="space-y-1 max-h-24 overflow-y-auto px-0.5">
                {followUpHistory.slice(-4).map((turn, idx) => (
                  <p
                    key={idx}
                    className={`text-[10px] leading-snug rounded-lg px-2 py-1 ${
                      turn.role === 'user'
                        ? 'bg-[#202c33] text-[#22d3ee]'
                        : 'bg-[#111b21] text-[#aebac1]'
                    }`}
                  >
                    <span className="font-semibold mr-1">
                      {turn.role === 'user' ? 'You:' : 'JARVIS:'}
                    </span>
                    {turn.text}
                  </p>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAskCustomQuestion();
              }}
              className="flex items-center gap-1.5 bg-[#111b21] border border-[#2a3942] focus-within:border-[#22d3ee] rounded-full px-2.5 py-1"
            >
              <input
                type="text"
                data-testid="wa-vision-question-input"
                value={customQuestion}
                onChange={(e) => setCustomQuestion(e.target.value)}
                placeholder="Ask a question about this image..."
                aria-label="Ask a question about this image"
                className="flex-1 min-w-0 bg-transparent text-[11px] text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
              />
              <button
                type="submit"
                data-testid="wa-vision-question-send-btn"
                disabled={aiBusy || !customQuestion.trim()}
                aria-label="Send image question"
                className="w-6 h-6 rounded-full bg-[#22d3ee] hover:bg-[#67e8f9] disabled:bg-[#202c33] disabled:text-[#8696a0] text-[#0b141a] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Send className="w-3 h-3" aria-hidden="true" />
              </button>
            </form>
          </div>
        )}

        {/* Multi-Select Media Grid */}
        <div className="flex-1 overflow-y-auto px-3 pb-3 min-h-[200px]">
          {matchedItems.length === 0 ? (
            <p className="text-xs text-[#8696a0] text-center py-12">
              {searchQuery.trim()
                ? `No accessible media matched "${searchQuery.trim()}".`
                : `No media in ${CATEGORY_CHIPS.find((c) => c.id === category)?.label || category}.`}
            </p>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {matchedItems.map((item) => {
                const badgeNum = getSelectionBadgeNumber(selectedIds, item.id);
                const isSelected = badgeNum !== null;
                return (
                  <div
                    key={item.id}
                    className={`relative aspect-square rounded-lg overflow-hidden bg-[#202c33] ${
                      isSelected ? 'ring-2 ring-[#25d366]' : ''
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`wa-album-item-${item.id}`}
                      onClick={() => toggleSelect(item.id)}
                      aria-pressed={isSelected}
                      aria-label={`${isSelected ? `Deselect (${badgeNum})` : 'Select'} ${item.title}`}
                      className="w-full h-full block cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00a884]"
                    >
                      {item.kind === 'video' &&
                      !/\.(jpe?g|png|webp|gif)(?:[?#]|$)/i.test(item.url) ? (
                        <video
                          src={item.url}
                          muted
                          playsInline
                          preload="metadata"
                          className={`w-full h-full object-cover transition-transform duration-150 ${
                            isSelected ? 'scale-95 opacity-85' : 'hover:scale-105'
                          }`}
                        />
                      ) : (
                        <img
                          src={item.url}
                          alt={item.title}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className={`w-full h-full object-cover transition-transform duration-150 ${
                            isSelected ? 'scale-95 opacity-85' : 'hover:scale-105'
                          }`}
                        />
                      )}
                    </button>

                    <span className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/75 to-transparent pointer-events-none" />

                    {item.kind === 'video' && (
                      <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 text-[10px] font-mono text-white tabular-nums pointer-events-none">
                        <Video className="w-3 h-3" aria-hidden="true" />
                        {formatDuration(item.durationSec ?? 0)}
                      </span>
                    )}

                    {item.isArCapture && (
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#0b141a]/80 border border-[#22d3ee]/45 text-[9px] font-mono text-[#22d3ee] pointer-events-none">
                        AR
                      </span>
                    )}

                    {/* Ask JARVIS Detail Button */}
                    <button
                      type="button"
                      data-testid={`wa-album-inspect-${item.id}`}
                      aria-label={`Ask JARVIS about ${item.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        resetDetailSession(item.id);
                      }}
                      className="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-full bg-[#0b141a]/80 border border-[#22d3ee]/50 text-[#22d3ee] flex items-center justify-center cursor-pointer hover:bg-[#0b141a]"
                    >
                      <Sparkles className="w-3 h-3" aria-hidden="true" />
                    </button>

                    {/* Ordered Numbered Multi-Select Badge */}
                    <span
                      data-testid={isSelected ? `wa-album-badge-${item.id}` : undefined}
                      className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold tabular-nums transition-colors pointer-events-none ${
                        isSelected
                          ? 'bg-[#25d366] text-[#0b141a] shadow'
                          : 'bg-black/45 border border-white/75 text-transparent'
                      }`}
                    >
                      {badgeNum ?? ''}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Selection Action Footer */}
        <div className="px-4 pt-2.5 border-t border-[#2a3942] flex items-center justify-between gap-3 shrink-0 bg-[#111b21]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs text-[#8696a0] tabular-nums truncate">
              {selectedItems.length === 0
                ? 'Tap to select · Sparkle to Ask JARVIS'
                : `${selectedItems.length} selected`}
            </span>
            {selectedItems.length === 1 && (
              <button
                type="button"
                data-testid="wa-album-footer-ask-btn"
                onClick={() => {
                  resetDetailSession(selectedItems[0].id);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#202c33] border border-[#22d3ee]/35 text-[11px] text-[#22d3ee] cursor-pointer shrink-0"
              >
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                <span>Ask JARVIS</span>
              </button>
            )}
          </div>
          <button
            type="button"
            data-testid="wa-album-next-btn"
            disabled={selectedItems.length === 0}
            onClick={() => {
              if (selectedItems.length === 0) return;
              const batch = [...selectedItems];
              setSelectedIds([]);
              onProceedToPreview(batch);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#00a884] hover:bg-[#25d366] disabled:bg-[#202c33] disabled:text-[#8696a0] text-[#0b141a] text-xs font-semibold cursor-pointer transition-colors shrink-0"
          >
            <span>Next</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}
