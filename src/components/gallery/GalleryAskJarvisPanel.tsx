import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText,
  Loader2,
  Send,
  Share2,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  GALLERY_QUICK_QUESTIONS,
  appendGalleryAskMessage,
  clearGalleryAskSession,
  createGalleryAskSession,
  formatGalleryDateLabel,
  formatGalleryFileSize,
  makeGalleryAskScopeKey,
  readNativeGalleryImageDataUrl,
  toVisionFollowUpHistory,
  type GalleryAskMessage,
  type GalleryAskSession,
  type GalleryMediaItem,
} from '../../utils/jarvisGallery';
import {
  clearVisionAnalysisCache,
  createServerGeminiVisionProvider,
  fetchVisionCapabilities,
  loadVisionAnalysisCache,
  putCachedVisionAnalysis,
  resolveImageToDataUrl,
  runImageVisionAnalysis,
  saveVisionAnalysisCache,
  type VisionCapabilities,
  type VisionTask,
} from '../../utils/whatsappVision';
import { VoiceDictationButton } from '../VoiceDictationButton';
import { GalleryThumbnail } from './GalleryThumbnail';

interface GalleryAskJarvisPanelProps {
  open: boolean;
  items: readonly GalleryMediaItem[];
  initialQuestion?: string | null;
  onInitialQuestionConsumed?: () => void;
  onClose: () => void;
  onShare: (items: readonly GalleryMediaItem[]) => void;
}

interface PendingCloudQuestion {
  readonly scopeKey: string;
  readonly question: string;
  readonly task: VisionTask;
}

const MAX_GROUP_IMAGES_PER_QUERY = 6;

/**
 * Dedicated Ask JARVIS AI conversation panel strictly scoped to ONE image OR
 * ONE explicit multi-selected image group.
 * - Reuses Phase 03.5 Vision Engine & server routes (/api/jarvis/vision/capabilities
 *   and /api/jarvis/vision/analyze) with explicit cloud consent gating (store: false).
 * - Zero cross-image/cross-group context leakage: switching selection resets session.
 * - Never fabricates answers from filenames or metadata.
 */
export function GalleryAskJarvisPanel({
  open,
  items,
  initialQuestion,
  onInitialQuestionConsumed,
  onClose,
  onShare,
}: GalleryAskJarvisPanelProps) {
  const scopeKey = useMemo(() => makeGalleryAskScopeKey(items), [items]);
  const primaryItem = items[0] ?? null;
  const photoItems = useMemo(
    () => items.filter((i) => i.kind === 'photo').slice(0, MAX_GROUP_IMAGES_PER_QUERY),
    [items],
  );
  const videoCount = useMemo(() => items.filter((i) => i.kind === 'video').length, [items]);
  const isGroupMode = items.length > 1;

  const [caps, setCaps] = useState<VisionCapabilities | null>(null);
  const [session, setSession] = useState<GalleryAskSession>(() => createGalleryAskSession(scopeKey));
  const [consentByScopeKey, setConsentByScopeKey] = useState<Record<string, boolean>>({});
  const [pendingConsent, setPendingConsent] = useState<PendingCloudQuestion | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [progressLabel, setProgressLabel] = useState('Analyzing selected image pixels…');
  const [notice, setNotice] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Fetch honest vision capabilities whenever panel opens
  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    void fetchVisionCapabilities(ctrl.signal).then((c) => {
      if (!ctrl.signal.aborted) setCaps(c);
    });
    return () => ctrl.abort();
  }, [open]);

  // Reset conversation strictly whenever the selected image/group changes or panel closes
  useEffect(() => {
    abortRef.current?.abort();
    setBusy(false);
    setPendingConsent(null);
    setNotice(null);
    setInput('');
    setSession(createGalleryAskSession(scopeKey));
  }, [scopeKey, open]);

  // Auto-scroll chat feed
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [session.messages.length, busy]);

  // Consume initial quick action question (e.g. from Viewer "Extract Text")
  useEffect(() => {
    if (!open || items.length === 0 || !initialQuestion || caps === null) return;
    onInitialQuestionConsumed?.();
    const isOcr = /likha|text|ocr|read/i.test(initialQuestion);
    triggerQuestion(initialQuestion, isOcr ? 'ocr' : 'question');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, scopeKey, initialQuestion, caps]);

  if (!open || !primaryItem) return null;

  const onlyVideosSelected = photoItems.length === 0 && videoCount > 0;

  const appendMsg = (targetScopeKey: string, msg: GalleryAskMessage) => {
    setSession((prev) => appendGalleryAskMessage(prev, targetScopeKey, msg));
  };

  const resolveItemDataUrl = async (
    target: GalleryMediaItem,
    signal: AbortSignal,
  ): Promise<{ ok: true; dataUrl: string } | { ok: false; message: string }> => {
    if (target.uri.startsWith('content://')) {
      const readRes = await readNativeGalleryImageDataUrl(target.uri, 1024, signal);
      if (!readRes.ok) return { ok: false, message: readRes.message };
      return { ok: true, dataUrl: readRes.dataUrl };
    }
    const dataUrl = await resolveImageToDataUrl(target.uri, { signal });
    return { ok: true, dataUrl };
  };

  const executeAnalysis = async (
    targetScopeKey: string,
    targetPhotos: readonly GalleryMediaItem[],
    question: string,
    task: VisionTask,
    consentGranted: boolean,
  ) => {
    if (targetPhotos.length === 0) {
      setNotice(
        'Direct AI vision currently analyzes photos, screenshots, and documents. Video frame extraction is not yet available.',
      );
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setBusy(true);
    setNotice(null);
    setPendingConsent(null);

    const historySnapshot = toVisionFollowUpHistory(session, targetScopeKey);
    appendMsg(targetScopeKey, {
      id: `u_${Date.now()}`,
      role: 'user',
      text: question,
      timestampMs: Date.now(),
    });

    try {
      const provider = createServerGeminiVisionProvider(consentGranted);
      let cache = loadVisionAnalysisCache();

      if (targetPhotos.length === 1) {
        const single = targetPhotos[0];
        setProgressLabel('Analyzing selected image pixels…');
        const resolved = await resolveItemDataUrl(single, controller.signal);
        if (controller.signal.aborted) return;
        if (!resolved.ok) {
          appendMsg(targetScopeKey, {
            id: `e_${Date.now()}`,
            role: 'assistant',
            text: resolved.message,
            timestampMs: Date.now(),
            error: true,
          });
          return;
        }

        const outcome = await runImageVisionAnalysis(
          {
            id: single.id,
            url: single.uri,
            kind: single.kind,
            uriAccessible: single.uriAccessible,
            uriIssue: single.uriIssue,
          },
          {
            task,
            question,
            imageDataUrl: resolved.dataUrl,
            followUpHistory: historySnapshot,
            cloudConsentGranted: consentGranted,
            cloudProvider: provider,
            forceRefresh: true,
            signal: controller.signal,
          },
        );

        if (controller.signal.aborted) return;
        if (!outcome.ok || !outcome.analysis) {
          appendMsg(targetScopeKey, {
            id: `e_${Date.now()}`,
            role: 'assistant',
            text: outcome.message,
            timestampMs: Date.now(),
            error: true,
          });
          return;
        }

        cache = putCachedVisionAnalysis(cache, outcome.analysis);
        saveVisionAnalysisCache(cache);

        appendMsg(targetScopeKey, {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: outcome.analysis.answer || outcome.analysis.description,
          timestampMs: Date.now(),
          processingMode: outcome.analysis.processingMode,
          model: outcome.analysis.model,
          objects: outcome.analysis.objects,
          dominantColors: outcome.analysis.dominantColors,
          extractedText: outcome.analysis.extractedText,
          detectedLanguages: outcome.analysis.detectedLanguages,
          isDocument: outcome.analysis.isDocument,
          documentType: outcome.analysis.documentType,
        });
      } else {
        // Selected-Group Image Analysis: analyze each selected photo strictly sequentially
        const sections: string[] = [];
        const combinedObjects = new Set<string>();
        const combinedColors = new Set<string>();
        const combinedOcrParts: string[] = [];
        const combinedLangs = new Set<string>();
        let usedModel = caps?.cloudModel || 'gemini-helium';
        let anyDoc = false;

        for (let idx = 0; idx < targetPhotos.length; idx++) {
          if (controller.signal.aborted) return;
          const cur = targetPhotos[idx];
          setProgressLabel(`Analyzing selected image ${idx + 1} of ${targetPhotos.length}…`);
          const resolved = await resolveItemDataUrl(cur, controller.signal);
          if (controller.signal.aborted) return;
          if (!resolved.ok) {
            sections.push(`${idx + 1}. ${cur.title}: ${resolved.message}`);
            continue;
          }

          const outcome = await runImageVisionAnalysis(
            {
              id: cur.id,
              url: cur.uri,
              kind: cur.kind,
              uriAccessible: cur.uriAccessible,
              uriIssue: cur.uriIssue,
            },
            {
              task,
              question,
              imageDataUrl: resolved.dataUrl,
              followUpHistory: historySnapshot,
              cloudConsentGranted: consentGranted,
              cloudProvider: provider,
              forceRefresh: true,
              signal: controller.signal,
            },
          );

          if (controller.signal.aborted) return;
          if (!outcome.ok || !outcome.analysis) {
            sections.push(`${idx + 1}. ${cur.title}: ${outcome.message}`);
            continue;
          }

          const a = outcome.analysis;
          usedModel = a.model || usedModel;
          cache = putCachedVisionAnalysis(cache, a);
          sections.push(`${idx + 1}. ${cur.title}: ${a.answer || a.description}`);
          a.objects.forEach((o) => combinedObjects.add(o));
          a.dominantColors.forEach((c) => combinedColors.add(c));
          a.detectedLanguages.forEach((l) => combinedLangs.add(l));
          if (a.extractedText) {
            combinedOcrParts.push(`[${cur.title}]\n${a.extractedText}`);
          }
          if (a.isDocument) anyDoc = true;
        }

        saveVisionAnalysisCache(cache);
        appendMsg(targetScopeKey, {
          id: `a_grp_${Date.now()}`,
          role: 'assistant',
          text:
            sections.join('\n\n') +
            (videoCount > 0
              ? `\n\nNote: ${videoCount} selected video(s) were skipped because video frame extraction is not supported.`
              : ''),
          timestampMs: Date.now(),
          processingMode: 'cloud',
          model: usedModel,
          objects: Array.from(combinedObjects).slice(0, 12),
          dominantColors: Array.from(combinedColors).slice(0, 8),
          extractedText: combinedOcrParts.join('\n\n'),
          detectedLanguages: Array.from(combinedLangs),
          isDocument: anyDoc,
        });
      }

      setInput('');
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      const message =
        err instanceof Error ? err.message : 'Unable to read selected image pixels.';
      appendMsg(targetScopeKey, {
        id: `e_${Date.now()}`,
        role: 'assistant',
        text: `${message} Original image was NOT uploaded.`,
        timestampMs: Date.now(),
        error: true,
      });
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  const triggerQuestion = (rawQ: string, task: VisionTask = 'question') => {
    const q = rawQ.trim();
    if (!q || items.length === 0 || busy) return;

    if (onlyVideosSelected) {
      setNotice(
        'Direct AI vision analyzes photos and screenshots only. Video frame extraction is not enabled on this device.',
      );
      return;
    }

    if (caps && !caps.onDeviceVisionAvailable && !caps.cloudVisionAvailable) {
      setNotice(
        'Gemini Vision is not configured on the server (GEMINI_API_KEY missing) and on-device ML Kit is unavailable. AI answers cannot be simulated from filenames.',
      );
      return;
    }

    if (!consentByScopeKey[scopeKey] && !caps?.onDeviceVisionAvailable) {
      setPendingConsent({ scopeKey, question: q, task });
      setNotice(null);
      return;
    }

    void executeAnalysis(scopeKey, photoItems, q, task, true);
  };

  const handleAllowConsent = () => {
    if (!pendingConsent || pendingConsent.scopeKey !== scopeKey) return;
    const req = pendingConsent;
    setConsentByScopeKey((prev) => ({ ...prev, [req.scopeKey]: true }));
    void executeAnalysis(req.scopeKey, photoItems, req.question, req.task, true);
  };

  const handleDeclineConsent = () => {
    setPendingConsent(null);
    setNotice('Cloud analysis declined — your selected media was NOT uploaded.');
  };

  const handleClearSession = () => {
    setSession(clearGalleryAskSession(scopeKey));
    setConsentByScopeKey((prev) => {
      const next = { ...prev };
      delete next[scopeKey];
      return next;
    });
    setPendingConsent(null);
    clearVisionAnalysisCache();
    setNotice('Selected conversation context and cached vision results cleared.');
  };

  const node = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ask JARVIS about selected media"
      data-testid="gallery-ask-panel"
      className="fixed inset-0 z-[96] bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 overflow-hidden"
    >
      <button
        type="button"
        aria-label="Dismiss Ask JARVIS panel"
        onClick={onClose}
        className="absolute inset-0 cursor-pointer"
      />
      <div className="relative z-10 w-full max-w-xl h-[88dvh] sm:h-[82dvh] bg-slate-950 border border-cyan-500/35 rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {/* Header with Selected Image / Group Strip */}
        <header className="flex items-center gap-3 px-4 py-3 border-b border-cyan-500/20 bg-slate-900/80 shrink-0">
          {isGroupMode ? (
            <div
              data-testid="gallery-ask-group-strip"
              className="flex items-center -space-x-2 shrink-0"
            >
              {items.slice(0, 3).map((it) => (
                <div
                  key={it.id}
                  className="w-10 h-10 rounded-lg overflow-hidden border-2 border-slate-950 ring-1 ring-cyan-400/50"
                >
                  <GalleryThumbnail item={it} sizePx={120} />
                </div>
              ))}
              {items.length > 3 && (
                <span className="w-8 h-8 rounded-lg bg-slate-800 border border-cyan-400/40 text-[10px] font-bold text-cyan-200 flex items-center justify-center">
                  +{items.length - 3}
                </span>
              )}
            </div>
          ) : (
            <div className="w-12 h-12 rounded-xl overflow-hidden border border-cyan-400/35 shrink-0">
              <GalleryThumbnail item={primaryItem} sizePx={160} />
            </div>
          )}

          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-slate-100 truncate flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-cyan-300 shrink-0" aria-hidden="true" />
              <span>
                {isGroupMode
                  ? `Ask JARVIS · ${items.length} Selected Items`
                  : `Ask JARVIS · ${primaryItem.title}`}
              </span>
            </h2>
            <p className="text-[11px] text-slate-400 truncate tabular-nums">
              {isGroupMode
                ? `${photoItems.length} photo(s) queued for AI${items.length > MAX_GROUP_IMAGES_PER_QUERY ? ` (first ${MAX_GROUP_IMAGES_PER_QUERY})` : ''}${videoCount > 0 ? ` · ${videoCount} video(s) skipped` : ''}`
                : `${formatGalleryDateLabel(primaryItem.dateTakenMs || primaryItem.dateModifiedMs)}${
                    primaryItem.sizeBytes > 0 ? ` · ${formatGalleryFileSize(primaryItem.sizeBytes)}` : ''
                  }`}
            </p>
            <span
              data-testid="gallery-ask-cap-status"
              className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-medium ${
                caps?.cloudVisionAvailable
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35'
                  : 'bg-slate-800 text-slate-300 border border-slate-700'
              }`}
            >
              {caps === null
                ? 'Checking vision providers…'
                : caps.cloudVisionAvailable
                  ? `Cloud Gemini Ready (${caps.cloudModel || 'gemini-helium'}, consent req.)`
                  : 'Cloud Vision Unavailable (add GEMINI_API_KEY)'}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="gallery-ask-clear-btn"
              onClick={handleClearSession}
              aria-label="Clear image conversation"
              title="Clear context & cache"
              className="w-8 h-8 rounded-full hover:bg-slate-800 text-slate-400 hover:text-rose-300 flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="gallery-ask-share-btn"
              onClick={() => onShare(items)}
              aria-label="Share selected media on WhatsApp"
              title="Share on WhatsApp"
              className="w-8 h-8 rounded-full hover:bg-slate-800 text-emerald-400 flex items-center justify-center cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="gallery-ask-close-btn"
              onClick={onClose}
              aria-label="Close Ask JARVIS"
              className="w-8 h-8 rounded-full hover:bg-slate-800 text-slate-300 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Action Quick Buttons */}
        <div className="flex items-center gap-1.5 px-4 py-2 border-b border-slate-800/80 overflow-x-auto shrink-0">
          <button
            type="button"
            data-testid="gallery-ask-ocr-btn"
            disabled={busy}
            onClick={() => triggerQuestion('Is image mein kya likha hai?', 'ocr')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-cyan-500/35 text-[11px] font-medium text-cyan-200 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <FileText className="w-3 h-3" aria-hidden="true" />
            <span>Extract Text (OCR)</span>
          </button>
          {GALLERY_QUICK_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={busy}
              onClick={() => triggerQuestion(q, 'question')}
              className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>

        {/* Conversation Area */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 min-h-0">
          {pendingConsent && pendingConsent.scopeKey === scopeKey && (
            <div
              data-testid="gallery-ask-consent-prompt"
              className="rounded-xl bg-slate-900 border border-amber-400/50 p-3 space-y-2"
            >
              <div className="flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-xs text-slate-100 leading-snug">
                  <p className="font-semibold text-amber-300">Cloud AI Permission Required</p>
                  <p className="text-slate-300 mt-0.5 text-[11px]">
                    On-device vision is not installed. Sending{' '}
                    {photoItems.length === 1
                      ? 'this selected image'
                      : `these ${photoItems.length} selected images`}{' '}
                    to server-side Gemini Vision ({caps?.cloudModel || 'gemini-helium'},{' '}
                    <code>store: false</code>) requires your explicit permission. Nothing has been
                    uploaded yet.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  data-testid="gallery-ask-consent-decline-btn"
                  onClick={handleDeclineConsent}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
                >
                  Decline
                </button>
                <button
                  type="button"
                  data-testid="gallery-ask-consent-allow-btn"
                  onClick={handleAllowConsent}
                  className="px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-[11px] font-semibold text-slate-950 cursor-pointer"
                >
                  Allow &amp; Analyze
                </button>
              </div>
            </div>
          )}

          {notice && (
            <p
              data-testid="gallery-ask-notice"
              className="text-xs text-amber-200 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 leading-relaxed"
            >
              {notice}
            </p>
          )}

          {session.messages.length === 0 && !pendingConsent && !notice && (
            <div className="text-center py-8 px-4 space-y-1.5">
              <p className="text-xs font-medium text-slate-200">
                {isGroupMode
                  ? `Context locked strictly to these ${items.length} selected items.`
                  : `Context locked to "${primaryItem.title}" only.`}
              </p>
              <p className="text-[11px] text-slate-400">
                Ask anything in Hindi, Hinglish, or English. Responses come strictly from actual
                image analysis — never from filenames.
              </p>
            </div>
          )}

          {session.messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col gap-1 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed space-y-2 ${
                  msg.role === 'user'
                    ? 'bg-cyan-400 text-slate-950 font-medium'
                    : msg.error
                      ? 'bg-rose-950/50 border border-rose-500/40 text-rose-100'
                      : 'bg-slate-900 border border-cyan-500/25 text-slate-100'
                }`}
              >
                <p className="whitespace-pre-wrap break-words">{msg.text}</p>

                {msg.objects && msg.objects.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {msg.objects.map((o) => (
                      <span
                        key={o}
                        className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-cyan-200"
                      >
                        {o}
                      </span>
                    ))}
                  </div>
                )}

                {msg.dominantColors && msg.dominantColors.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {msg.dominantColors.map((c) => (
                      <span
                        key={c}
                        className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300 capitalize"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                )}

                {msg.extractedText && (
                  <div className="rounded-lg bg-slate-950 border border-slate-700 p-2">
                    <p className="text-[10px] text-cyan-300 mb-1">
                      OCR Text {msg.detectedLanguages?.length ? `(${msg.detectedLanguages.join('/')})` : ''}
                    </p>
                    <pre className="whitespace-pre-wrap break-words font-sans text-[11px] text-slate-100 max-h-28 overflow-y-auto">
                      {msg.extractedText}
                    </pre>
                  </div>
                )}

                {msg.model && (
                  <p className="text-[9px] font-mono text-slate-400">
                    {msg.processingMode === 'on_device' ? 'On-device' : 'Cloud'} · {msg.model}
                    {msg.processingMode === 'cloud' ? ' · store=false' : ''}
                  </p>
                )}
              </div>
            </div>
          ))}

          {busy && (
            <div className="flex items-center gap-2 text-xs text-cyan-300 px-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>{progressLabel}</span>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input Bar (Text + Mic) */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            triggerQuestion(input, 'question');
          }}
          className="px-3 py-2.5 border-t border-cyan-500/20 bg-slate-900/90 flex items-center gap-2 shrink-0"
        >
          <input
            ref={inputRef}
            type="text"
            data-testid="gallery-ask-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              isGroupMode
                ? `In ${photoItems.length} photos ke baare mein poochho…`
                : 'Is photo ke baare mein poochho…'
            }
            aria-label="Ask a question about selected media"
            className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 focus:border-cyan-400 focus:outline-none text-xs text-slate-100 placeholder:text-slate-500"
          />
          <VoiceDictationButton
            value={input}
            onChangeValue={setInput}
            inputRef={inputRef}
            label="Dictate question about selected media"
          />
          <button
            type="submit"
            data-testid="gallery-ask-send-btn"
            disabled={busy || !input.trim()}
            aria-label="Send question"
            className="w-9 h-9 rounded-xl bg-cyan-400 hover:bg-cyan-300 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}
