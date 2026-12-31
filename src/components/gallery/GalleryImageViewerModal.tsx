import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Heart,
  Info,
  Share2,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  formatGalleryDateLabel,
  formatGalleryDuration,
  formatGalleryFileSize,
  readNativeGalleryImageDataUrl,
  type GalleryMediaItem,
} from '../../utils/jarvisGallery';

interface GalleryImageViewerModalProps {
  open: boolean;
  items: readonly GalleryMediaItem[];
  activeIndex: number;
  isFavorite?: (item: GalleryMediaItem) => boolean;
  onToggleFavorite?: (item: GalleryMediaItem) => void;
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
  onAskJarvis: (item: GalleryMediaItem, initialQuestion?: string) => void;
  onShare: (item: GalleryMediaItem) => void;
}

/**
 * Full-screen/expanded JARVIS Gallery Image & Video Viewer.
 * Supports high-resolution preview, 1x/2x zoom, prev/next navigation,
 * real playable <video> for accessible videos, Favorite toggle,
 * detailed Media Metadata sheet, Ask JARVIS, Extract Text (OCR), and Share.
 */
export function GalleryImageViewerModal({
  open,
  items,
  activeIndex,
  isFavorite,
  onToggleFavorite,
  onChangeIndex,
  onClose,
  onAskJarvis,
  onShare,
}: GalleryImageViewerModalProps) {
  const [zoomed, setZoomed] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [nativeFullUrl, setNativeFullUrl] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const safeIndex = items.length > 0 ? Math.max(0, Math.min(activeIndex, items.length - 1)) : 0;
  const item = open && items.length > 0 ? items[safeIndex] : null;
  const fav = item && isFavorite ? isFavorite(item) : false;

  useEffect(() => {
    setZoomed(false);
    setLoadError(null);
    setNativeFullUrl(null);
    if (!item || !item.uri.startsWith('content://') || item.kind === 'video') return;
    const controller = new AbortController();
    void readNativeGalleryImageDataUrl(item.uri, 1440, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res.ok) setNativeFullUrl(res.dataUrl);
      else setLoadError(res.message);
    });
    return () => controller.abort();
  }, [item]);

  // Keyboard navigation
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && safeIndex > 0) onChangeIndex(safeIndex - 1);
      else if (e.key === 'ArrowRight' && safeIndex < items.length - 1) onChangeIndex(safeIndex + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, safeIndex, items.length, onChangeIndex, onClose]);

  if (!open || !item) return null;

  const displaySrc = item.uri.startsWith('content://')
    ? item.kind === 'video'
      ? item.uri
      : nativeFullUrl
    : item.uri;

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Gallery Image Viewer"
      data-testid="gallery-image-viewer"
      className="fixed inset-0 z-[94] bg-slate-950/96 backdrop-blur-md flex flex-col overflow-hidden"
    >
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-2 px-3 sm:px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2.5 border-b border-cyan-500/20 bg-slate-950/90 shrink-0">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-slate-100 truncate">{item.title}</h2>
          <p className="text-[11px] text-slate-400 truncate tabular-nums">
            {formatGalleryDateLabel(item.dateTakenMs || item.dateModifiedMs)}
            {item.bucketName ? ` · ${item.bucketName}` : ''}
            {item.width > 0 && item.height > 0 ? ` · ${item.width}×${item.height}` : ''}
            {item.sizeBytes > 0 ? ` · ${formatGalleryFileSize(item.sizeBytes)}` : ''}
            {item.kind === 'video' && item.durationMs > 0
              ? ` · ${formatGalleryDuration(item.durationMs)}`
              : ''}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {items.length > 1 && (
            <span className="text-xs font-mono text-slate-400 px-1.5 tabular-nums">
              {safeIndex + 1}/{items.length}
            </span>
          )}
          <button
            type="button"
            data-testid="gallery-viewer-info-btn"
            aria-expanded={showInfo}
            aria-label="Toggle media metadata"
            onClick={() => setShowInfo((s) => !s)}
            className={`w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer transition-colors ${
              showInfo
                ? 'bg-cyan-400 text-slate-950 border-cyan-400'
                : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
            }`}
          >
            <Info className="w-4 h-4" />
          </button>
          {item.kind === 'photo' && (
            <button
              type="button"
              data-testid="gallery-viewer-zoom-btn"
              onClick={() => setZoomed((z) => !z)}
              aria-label={zoomed ? 'Reset zoom' : 'Zoom in'}
              className="w-9 h-9 rounded-full bg-slate-900 hover:bg-slate-800 border border-slate-700 text-cyan-300 flex items-center justify-center cursor-pointer"
            >
              {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            data-testid="gallery-viewer-close-btn"
            onClick={onClose}
            aria-label="Close image viewer"
            className="w-9 h-9 rounded-full bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Media Stage */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center overflow-auto p-3 sm:p-6">
        {loadError ? (
          <div className="max-w-sm text-center p-5 rounded-2xl bg-slate-900 border border-rose-500/40 text-xs text-rose-200">
            <p className="font-semibold mb-1">Media Unavailable</p>
            <p className="text-slate-300">{loadError}</p>
          </div>
        ) : item.kind === 'video' ? (
          <video
            src={displaySrc || undefined}
            controls
            playsInline
            className="max-w-full max-h-full rounded-xl bg-black"
          />
        ) : displaySrc ? (
          <img
            src={displaySrc}
            alt={item.title}
            onClick={() => setZoomed((z) => !z)}
            className={`rounded-xl transition-transform duration-200 cursor-zoom-in ${
              zoomed
                ? 'scale-175 cursor-zoom-out max-w-none'
                : 'max-w-full max-h-full object-contain'
            }`}
          />
        ) : (
          <p className="text-xs text-cyan-300">Loading high-resolution preview…</p>
        )}

        {/* Expandable Media Metadata Overlay */}
        {showInfo && (
          <aside
            data-testid="gallery-viewer-metadata-card"
            className="absolute bottom-3 left-3 right-3 sm:left-auto sm:right-4 sm:w-80 rounded-2xl bg-slate-900/95 border border-cyan-500/35 p-3.5 text-xs text-slate-200 space-y-1.5 backdrop-blur-md shadow-xl"
          >
            <p className="font-semibold text-cyan-300 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Media Metadata</span>
            </p>
            <dl className="grid grid-cols-[88px_1fr] gap-y-1 gap-x-2 text-[11px]">
              <dt className="text-slate-400">Filename</dt>
              <dd className="truncate font-mono text-slate-100">{item.displayName}</dd>
              <dt className="text-slate-400">Type</dt>
              <dd className="text-slate-100">{item.mimeType}</dd>
              <dt className="text-slate-400">Album</dt>
              <dd className="text-slate-100">{item.bucketName || 'Selected'}</dd>
              <dt className="text-slate-400">Size</dt>
              <dd className="text-slate-100 tabular-nums">{formatGalleryFileSize(item.sizeBytes)}</dd>
              {item.width > 0 && item.height > 0 && (
                <>
                  <dt className="text-slate-400">Dimensions</dt>
                  <dd className="text-slate-100 tabular-nums">
                    {item.width} × {item.height} px
                  </dd>
                </>
              )}
              <dt className="text-slate-400">Modified</dt>
              <dd className="text-slate-100">
                {new Date(item.dateTakenMs || item.dateModifiedMs).toLocaleString()}
              </dd>
              <dt className="text-slate-400">Source</dt>
              <dd className="text-cyan-200">{item.source}</dd>
            </dl>
          </aside>
        )}

        {/* Prev / Next Navigation */}
        {safeIndex > 0 && (
          <button
            type="button"
            data-testid="gallery-viewer-prev-btn"
            onClick={() => onChangeIndex(safeIndex - 1)}
            aria-label="Previous media item"
            className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-slate-950/80 hover:bg-slate-900 border border-cyan-500/35 text-slate-100 flex items-center justify-center cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}
        {safeIndex < items.length - 1 && (
          <button
            type="button"
            data-testid="gallery-viewer-next-btn"
            onClick={() => onChangeIndex(safeIndex + 1)}
            aria-label="Next media item"
            className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-slate-950/80 hover:bg-slate-900 border border-cyan-500/35 text-slate-100 flex items-center justify-center cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bottom Action Dock */}
      <footer className="px-3 sm:px-4 pt-3 pb-[max(0.9rem,env(safe-area-inset-bottom))] border-t border-cyan-500/20 bg-slate-950/95 flex flex-wrap items-center justify-center gap-2 shrink-0">
        {onToggleFavorite && (
          <button
            type="button"
            data-testid="gallery-viewer-fav-btn"
            aria-pressed={fav}
            onClick={() => onToggleFavorite(item)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
              fav
                ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
            }`}
          >
            <Heart
              className={`w-4 h-4 ${fav ? 'fill-rose-400 text-rose-400' : ''}`}
              aria-hidden="true"
            />
            <span>{fav ? 'Favorited' : 'Favorite'}</span>
          </button>
        )}
        <button
          type="button"
          data-testid="gallery-viewer-ask-btn"
          onClick={() => onAskJarvis(item)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold cursor-pointer"
        >
          <Sparkles className="w-4 h-4" aria-hidden="true" />
          <span>Ask JARVIS</span>
        </button>
        <button
          type="button"
          data-testid="gallery-viewer-ocr-btn"
          onClick={() => onAskJarvis(item, 'Is image mein kya likha hai?')}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-100 text-xs font-medium cursor-pointer"
        >
          <FileText className="w-4 h-4 text-cyan-300" aria-hidden="true" />
          <span>Extract Text</span>
        </button>
        <button
          type="button"
          data-testid="gallery-viewer-share-btn"
          onClick={() => onShare(item)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer"
        >
          <Share2 className="w-4 h-4" aria-hidden="true" />
          <span>Share</span>
        </button>
      </footer>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
