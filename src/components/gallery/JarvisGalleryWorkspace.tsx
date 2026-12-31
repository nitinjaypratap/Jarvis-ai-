import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowDownUp,
  Calendar,
  Check,
  CheckSquare,
  FileText,
  FolderOpen,
  Heart,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import type { JarvisContact, WhatsAppChatThread } from '../../types/jarvis';
import {
  GALLERY_DEFAULT_PAGE_SIZE,
  batchSetGalleryFavorites,
  computeGalleryAlbums,
  extractAvailableYearsAndMonths,
  filterGalleryItems,
  formatGalleryDateLabel,
  galleryItemToWaMediaItem,
  galleryItemsFromBrowserFiles,
  getGalleryPermissionInfo,
  groupGalleryItemsByMonth,
  hasNativeGalleryBridge,
  isGalleryFavorite,
  loadGalleryFavorites,
  openNativeAndroidPhotoPicker,
  parseGalleryVoiceCommand,
  queryNativeDeviceGallery,
  requestNativeGalleryPermissions,
  toggleGalleryFavorite,
  type GalleryAlbumId,
  type GalleryDateRangeFilter,
  type GalleryMediaItem,
  type GalleryMediaTypeFilter,
  type GalleryPermissionInfo,
  type GallerySortOrder,
} from '../../utils/jarvisGallery';
import {
  WA_MEDIA_MAX_ITEMS,
  runWhatsAppMediaSharePipeline,
} from '../../utils/whatsappMediaShare';
import type { WaThreadRecord } from '../../utils/whatsappMode';
import { loadExcludedChats } from '../../utils/jarvisV2Engine';
import { loadVisionAnalysisCache } from '../../utils/whatsappVision';
import { VoiceDictationButton } from '../VoiceDictationButton';
import { MediaSendPreviewModal } from '../whatsapp/MediaSendPreviewModal';
import { GalleryAskJarvisPanel } from './GalleryAskJarvisPanel';
import { GalleryImageViewerModal } from './GalleryImageViewerModal';
import { GalleryThumbnail } from './GalleryThumbnail';

interface JarvisGalleryWorkspaceProps {
  contacts: JarvisContact[];
  threads: WhatsAppChatThread[];
  onSpeakFeedback: (text: string) => void;
  onOpenWhatsAppDirect?: (
    label: string,
    url: string,
    profile?: null,
    messageBody?: string,
  ) => void;
}

/**
 * JARVIS — Phase 03.6 / 03.6B Real Android Smart Gallery Workspace.
 * - Queries Android MediaStore / ContentResolver with pagination & Photo Picker
 *   on Android APK, and uses honest real device file selection on Web.
 * - Populates Smart Albums (Favorites, Recent, Camera, Screenshots, Downloads,
 *   Documents, Videos, AR Captures, real device folders) strictly from real media.
 * - Provides persistent Favorites, Month/Year grouping, Advanced Search/Sort/Filters,
 *   Multi-Select Batch Favorite/Share/Group Ask JARVIS AI, and Full-Screen Viewer.
 */
export function JarvisGalleryWorkspace({
  contacts,
  threads,
  onSpeakFeedback,
}: JarvisGalleryWorkspaceProps) {
  const isNative = hasNativeGalleryBridge();
  const [permInfo, setPermInfo] = useState<GalleryPermissionInfo>(() =>
    getGalleryPermissionInfo(),
  );
  const [items, setItems] = useState<GalleryMediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMoreMedia, setHasMoreMedia] = useState(false);
  const [totalNativeCount, setTotalNativeCount] = useState(0);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  // Albums, search, filters & sort
  const [activeAlbumId, setActiveAlbumId] = useState<GalleryAlbumId | 'all'>('all');
  const [mediaTypeFilter, setMediaTypeFilter] = useState<GalleryMediaTypeFilter>('all');
  const [dateRangeFilter, setDateRangeFilter] = useState<GalleryDateRangeFilter>('all');
  const [yearFilter, setYearFilter] = useState<number | null>(null);
  const [monthFilter, setMonthFilter] = useState<number | null>(null);
  const [sortOrder, setSortOrder] = useState<GallerySortOrder>('newest');
  const [showFilters, setShowFilters] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Persistent Favorites & Selection & Overlays
  const [favoriteKeys, setFavoriteKeys] = useState<Set<string>>(() => loadGalleryFavorites());
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [askTargetItems, setAskTargetItems] = useState<GalleryMediaItem[]>([]);
  const [askInitialQuestion, setAskInitialQuestion] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareItems, setShareItems] = useState<GalleryMediaItem[]>([]);
  const [shareInitialThreadId, setShareInitialThreadId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const queryAbortRef = useRef<AbortController | null>(null);
  const shareInFlightRef = useRef(false);
  const loadInFlightRef = useRef(false);
  const nativeOffsetRef = useRef(0);

  // Convert AppCentre threads into WaThreadRecord list for MediaSendPreviewModal
  const makeThreadKey = (raw: string) =>
    `gal-wa-${(raw || 'chat').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  const waThreads = useMemo<WaThreadRecord[]>(() => {
    const out: WaThreadRecord[] = [];
    const seenPhones = new Set<string>();
    for (const t of threads) {
      const phone = t.phone || '';
      if (phone) seenPhones.add(phone.replace(/\D/g, ''));
      out.push({
        id: t.id || makeThreadKey(phone || t.contactName),
        contactId: undefined,
        contactName: t.contactName,
        phone,
        kind: 'direct',
        initials: (t.contactName || 'W').slice(0, 2).toUpperCase(),
        avatarBg: '#00a884',
        onlineStatus: '',
        lastMessage: t.lastMessage || '',
        timeLabel: '',
        timestampMs: Date.now(),
        unreadCount: t.unreadCount || 0,
        messages: [],
      });
    }
    for (const c of contacts) {
      const digits = (c.phone || '').replace(/\D/g, '');
      if (!digits || seenPhones.has(digits)) continue;
      seenPhones.add(digits);
      out.push({
        id: makeThreadKey(c.phone || c.name),
        contactId: c.id,
        contactName: c.name,
        phone: c.phone,
        kind: 'direct',
        initials: (c.name || 'C').slice(0, 2).toUpperCase(),
        avatarBg: '#0284c7',
        onlineStatus: '',
        lastMessage: '',
        timeLabel: '',
        timestampMs: Date.now(),
        unreadCount: 0,
        messages: [],
      });
    }
    return out;
  }, [threads, contacts]);

  const loadAndroidGallery = useCallback(async (append = false) => {
    if (!hasNativeGalleryBridge()) return;
    if (append && loadInFlightRef.current) return;
    if (!append) {
      queryAbortRef.current?.abort();
      nativeOffsetRef.current = 0;
    }

    const ctrl = new AbortController();
    queryAbortRef.current = ctrl;
    loadInFlightRef.current = true;
    if (append) setLoadingMore(true);
    else setLoading(true);
    setErrorNotice(null);

    try {
      const offset = append ? nativeOffsetRef.current : 0;
      const res = await queryNativeDeviceGallery({
        limit: GALLERY_DEFAULT_PAGE_SIZE,
        offset,
        signal: ctrl.signal,
      });
      if (ctrl.signal.aborted) return;
      setPermInfo(getGalleryPermissionInfo());
      if (res.ok) {
        nativeOffsetRef.current = offset + res.items.length;
        setHasMoreMedia(Boolean(res.hasMore));
        setTotalNativeCount(res.totalCount);
        setItems((prev) => {
          const preserved = append
            ? prev
            : prev.filter((p) => p.source !== 'android_mediastore');
          const seenUris = new Set(preserved.map((x) => x.uri));
          const merged = [
            ...preserved,
            ...res.items.filter((i) => !seenUris.has(i.uri)),
          ];
          return merged.sort((a, b) => b.dateModifiedMs - a.dateModifiedMs);
        });
        setStatusNotice(
          res.items.length === 0 && !append
            ? 'No accessible photos or videos found in MediaStore.'
            : append
              ? `Loaded ${res.items.length} more item(s) from Android MediaStore.`
              : `Loaded ${res.items.length} real media item(s) from Android MediaStore.`,
        );
      } else {
        setErrorNotice(res.message || 'Unable to read Android MediaStore.');
      }
    } finally {
      loadInFlightRef.current = false;
      if (!ctrl.signal.aborted) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  // Auto-query MediaStore on Android APK if permission is already granted
  useEffect(() => {
    if (!isNative) return;
    const p = getGalleryPermissionInfo();
    setPermInfo(p);
    if (
      p.state === 'full' ||
      p.state === 'partial' ||
      p.state === 'images_only' ||
      p.state === 'videos_only'
    ) {
      void loadAndroidGallery(false);
    }
    return () => {
      queryAbortRef.current?.abort();
    };
  }, [isNative, loadAndroidGallery]);

  const visionCache = useMemo(
    () => loadVisionAnalysisCache(),
    // Re-read cache whenever items change or Ask panel closes after AI analysis
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items.length, askTargetItems.length],
  );

  const visionDocIds = useMemo(() => {
    const out = new Set<string>();
    for (const entry of Object.values(visionCache.entries || {})) {
      if (entry?.isDocument && entry.mediaId) out.add(entry.mediaId);
    }
    return out;
  }, [visionCache]);

  // Derive ONLY populated Smart Albums from real accessible items
  const albums = useMemo(
    () => computeGalleryAlbums(items, Date.now(), { favoriteKeys, visionDocIds }),
    [items, favoriteKeys, visionDocIds],
  );

  const availableYearsAndMonths = useMemo(
    () => extractAvailableYearsAndMonths(items),
    [items],
  );

  const filteredItems = useMemo(
    () =>
      filterGalleryItems(items, {
        albumId: activeAlbumId,
        query: searchQuery,
        mediaType: mediaTypeFilter,
        dateRange: dateRangeFilter,
        year: yearFilter,
        month: monthFilter,
        sortOrder,
        favoriteKeys,
        visionCache,
      }),
    [
      items,
      activeAlbumId,
      searchQuery,
      mediaTypeFilter,
      dateRangeFilter,
      yearFilter,
      monthFilter,
      sortOrder,
      favoriteKeys,
      visionCache,
    ],
  );

  const monthGroups = useMemo(
    () => groupGalleryItemsByMonth(filteredItems),
    [filteredItems],
  );

  const itemIndexById = useMemo(() => {
    const map = new Map<string, number>();
    filteredItems.forEach((it, idx) => map.set(it.id, idx));
    return map;
  }, [filteredItems]);

  const recentItems = useMemo(() => filteredItems.slice(0, 6), [filteredItems]);

  const selectedItems = useMemo(
    () =>
      selectedIds
        .map((id) => items.find((i) => i.id === id))
        .filter((x): x is GalleryMediaItem => Boolean(x)),
    [selectedIds, items],
  );

  const activeFilterCount =
    (mediaTypeFilter !== 'all' ? 1 : 0) +
    (dateRangeFilter !== 'all' ? 1 : 0) +
    (yearFilter !== null ? 1 : 0) +
    (monthFilter !== null ? 1 : 0) +
    (sortOrder !== 'newest' ? 1 : 0);

  const allFilteredSelected =
    filteredItems.length > 0 &&
    filteredItems.every((it) => selectedIds.includes(it.id));

  const allSelectedAreFavorite =
    selectedItems.length > 0 &&
    selectedItems.every((it) => isGalleryFavorite(it, favoriteKeys));

  const selectedPhotoCount = useMemo(
    () => selectedItems.filter((i) => i.kind === 'photo').length,
    [selectedItems],
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleToggleSelectAll = () => {
    if (filteredItems.length === 0) return;
    if (allFilteredSelected) {
      const visibleSet = new Set(filteredItems.map((i) => i.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
      setStatusNotice('Cleared visible selection.');
    } else {
      const merged = new Set(selectedIds);
      filteredItems.forEach((i) => merged.add(i.id));
      setSelectedIds(Array.from(merged));
      setStatusNotice(`Selected all ${filteredItems.length} visible media item(s).`);
    }
  };

  const handleToggleFavorite = (item: GalleryMediaItem) => {
    const wasFav = isGalleryFavorite(item, favoriteKeys);
    const next = toggleGalleryFavorite(favoriteKeys, item);
    setFavoriteKeys(next);
    setStatusNotice(
      wasFav ? `Removed "${item.title}" from Favorites.` : `Added "${item.title}" to Favorites.`,
    );
  };

  const handleBatchFavorite = () => {
    if (selectedItems.length === 0) return;
    const nextFav = !allSelectedAreFavorite;
    const next = batchSetGalleryFavorites(favoriteKeys, selectedItems, nextFav);
    setFavoriteKeys(next);
    setStatusNotice(
      nextFav
        ? `Added ${selectedItems.length} selected item(s) to Favorites.`
        : `Removed ${selectedItems.length} selected item(s) from Favorites.`,
    );
  };

  const resetAdvancedFilters = () => {
    setMediaTypeFilter('all');
    setDateRangeFilter('all');
    setYearFilter(null);
    setMonthFilter(null);
    setSortOrder('newest');
    setSearchQuery('');
    setStatusNotice('Cleared active search filters.');
  };

  const handleGrantPermissions = async () => {
    const next = await requestNativeGalleryPermissions();
    setPermInfo(next);
    if (next.state !== 'denied') {
      void loadAndroidGallery(false);
    } else {
      setStatusNotice(
        'Media permission denied. You can still select specific photos via Photo Picker.',
      );
    }
  };

  const handlePickMedia = async () => {
    if (isNative) {
      const res = await openNativeAndroidPhotoPicker({ maxItems: 25, mediaFilter: 'all' });
      if (res.cancelled) return;
      if (!res.ok || res.items.length === 0) {
        setStatusNotice(res.error || 'No media selected from Android Photo Picker.');
        return;
      }
      setItems((prev) => {
        const seen = new Set(prev.map((p) => p.uri));
        const additions = res.items.filter((i) => !seen.has(i.uri));
        return [...additions, ...prev].sort((a, b) => b.dateModifiedMs - a.dateModifiedMs);
      });
      setErrorNotice(null);
      setStatusNotice(`Added ${res.items.length} item(s) via Android Photo Picker.`);
      return;
    }
    fileInputRef.current?.click();
  };

  const handleBrowserFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const added = galleryItemsFromBrowserFiles(files);
    if (added.length === 0) {
      setStatusNotice('No supported photo or video files were selected.');
      e.target.value = '';
      return;
    }
    setItems((prev) =>
      [...added, ...prev].sort((a, b) => b.dateModifiedMs - a.dateModifiedMs),
    );
    setActiveAlbumId('all');
    setDateRangeFilter('all');
    setErrorNotice(null);
    setStatusNotice(
      `Loaded ${added.length} real local file(s) via browser picker (device MediaStore requires Android APK).`,
    );
    e.target.value = '';
  };

  const openShareModal = (batch: GalleryMediaItem[], recipientHint?: string) => {
    if (batch.length === 0) return;
    const capped = batch.slice(0, WA_MEDIA_MAX_ITEMS);
    if (batch.length > WA_MEDIA_MAX_ITEMS) {
      setStatusNotice(
        `WhatsApp accepts up to ${WA_MEDIA_MAX_ITEMS} attachments per batch — prepared the first ${WA_MEDIA_MAX_ITEMS} selected items.`,
      );
    }
    let matchedThreadId: string | null = null;
    if (recipientHint) {
      const lower = recipientHint.toLowerCase();
      const found = waThreads.find((t) => t.contactName.toLowerCase().includes(lower));
      if (found) matchedThreadId = found.id;
    }
    setShareItems(capped);
    setShareInitialThreadId(matchedThreadId);
    setShareOpen(true);
  };

  const handleRunCommandOrSearch = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setSearchQuery('');
      setDateRangeFilter('all');
      return;
    }
    const cmd = parseGalleryVoiceCommand(trimmed);
    setStatusNotice(cmd.summary);
    onSpeakFeedback(cmd.summary);

    if (cmd.sortOrder) {
      setSortOrder(cmd.sortOrder);
    }

    if (cmd.action === 'open_gallery') {
      setActiveAlbumId('all');
      setMediaTypeFilter('all');
      setDateRangeFilter('all');
      setYearFilter(null);
      setMonthFilter(null);
      setSearchQuery('');
      return;
    }
    if (cmd.action === 'open_latest') {
      if (filteredItems.length === 0) {
        setStatusNotice('No media loaded yet. Grant permission or pick photos first.');
        return;
      }
      setViewerIndex(0);
      return;
    }
    if (cmd.action === 'analyze_group') {
      if (selectedItems.length >= 1) {
        setAskTargetItems(selectedItems);
        setAskInitialQuestion('Compare and describe these selected images.');
        return;
      }
      setStatusNotice(
        'Select one or more photos in the grid first, then tap Ask JARVIS to analyze them together.',
      );
      return;
    }
    if (cmd.action === 'analyze_latest') {
      if (selectedItems.length >= 1) {
        setAskTargetItems(selectedItems);
        setAskInitialQuestion('Is photo mein kya hai?');
        return;
      }
      if (filteredItems.length === 0) {
        setStatusNotice('No photo loaded yet to analyze. Pick a photo first.');
        return;
      }
      if (cmd.needsSelection && filteredItems.length > 1) {
        setStatusNotice('Multiple photos found — tap a photo to select it, then tap Ask JARVIS.');
        return;
      }
      const firstPhoto = filteredItems.find((i) => i.kind === 'photo') || filteredItems[0];
      setAskTargetItems([firstPhoto]);
      setAskInitialQuestion('Is photo mein kya hai?');
      return;
    }
    if (cmd.action === 'prepare_share') {
      if (selectedItems.length > 0) {
        openShareModal(selectedItems, cmd.recipientQuery);
        return;
      }
      if (filteredItems.length === 0) {
        setStatusNotice('No media loaded yet to prepare for WhatsApp.');
        return;
      }
      if (cmd.needsSelection && filteredItems.length > 1) {
        setStatusNotice(
          `Multiple media items found — select the item(s) to send${cmd.recipientQuery ? ` to ${cmd.recipientQuery}` : ''}.`,
        );
        return;
      }
      openShareModal([filteredItems[0]], cmd.recipientQuery);
      return;
    }
    if (cmd.action === 'filter_album') {
      setActiveAlbumId(cmd.albumId ?? 'all');
      if (cmd.mediaType) setMediaTypeFilter(cmd.mediaType);
      setDateRangeFilter(
        cmd.dateFilter === 'today'
          ? 'today'
          : cmd.dateFilter === 'yesterday'
            ? 'yesterday'
            : cmd.dateFilter === 'recent'
              ? 'last_7_days'
              : cmd.dateFilter === 'this_month'
                ? 'this_month'
                : 'all',
      );
      setYearFilter(cmd.year ?? null);
      setMonthFilter(cmd.month ?? null);
      setSearchQuery('');
      return;
    }
    setDateRangeFilter(
      cmd.dateFilter === 'today'
        ? 'today'
        : cmd.dateFilter === 'yesterday'
          ? 'yesterday'
          : cmd.dateFilter === 'recent'
            ? 'last_7_days'
            : cmd.dateFilter === 'this_month'
              ? 'this_month'
              : 'all',
    );
    setSearchQuery(cmd.searchText ?? trimmed);
  };

  const handleConfirmWhatsAppShare = async (payload: {
    threadId: string;
    items: ReturnType<typeof galleryItemToWaMediaItem>[];
    caption: string;
    isHd: boolean;
    viewOnce: boolean;
  }) => {
    if (shareInFlightRef.current) return;
    shareInFlightRef.current = true;
    try {
      const targetThread = waThreads.find((t) => t.id === payload.threadId);
      const result = await runWhatsAppMediaSharePipeline(
        {
          rawCommand: `gallery share ${targetThread?.contactName || ''}`.trim(),
          items: payload.items,
          recipientQuery: targetThread?.contactName || '',
          selectedCandidateId: targetThread?.contactId,
          caption: payload.caption,
          isHd: payload.isHd,
          viewOnce: payload.viewOnce,
          userConfirmed: true,
          contacts,
          threads: waThreads,
        },
        {
          excludedChats: loadExcludedChats(),
        },
      );
      setShareOpen(false);
      setSelectedIds([]);
      setStatusNotice(result.message);
      onSpeakFeedback(result.message);
    } finally {
      shareInFlightRef.current = false;
    }
  };

  const viewerItem = viewerIndex !== null ? filteredItems[viewerIndex] ?? null : null;

  return (
    <div
      data-testid="jarvis-gallery-workspace"
      className="w-full max-w-full min-w-0 space-y-4 overflow-x-hidden"
    >
      {/* Hidden Browser File Input (Real Device Media Fallback on Web) */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        data-testid="gallery-web-file-input"
        onChange={handleBrowserFileChange}
        className="hidden"
      />

      {/* Gallery Home Header */}
      <section className="glass-panel rounded-2xl p-4 border border-cyan-500/25 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-100">
                JARVIS Smart Gallery
              </h2>
              <span
                data-testid="gallery-source-badge"
                className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold border ${
                  isNative
                    ? 'text-emerald-300 bg-emerald-500/15 border-emerald-400/35'
                    : 'text-amber-200 bg-amber-500/15 border-amber-400/35'
                }`}
              >
                {isNative
                  ? permInfo.state === 'partial'
                    ? 'Android · Partial Access'
                    : permInfo.state === 'full'
                      ? 'Android · MediaStore'
                      : 'Android · Photo Picker'
                  : 'Web Browser Picker'}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {isNative
                ? permInfo.message
                : 'Select real photos or videos from your device to organize by Smart Albums & Month, favorite, analyze with Ask JARVIS AI, or share on WhatsApp.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isNative && (
              <button
                type="button"
                data-testid="gallery-refresh-btn"
                onClick={() => void loadAndroidGallery(false)}
                disabled={loading}
                aria-label="Refresh gallery"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-cyan-300 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            )}
            <button
              type="button"
              data-testid="gallery-pick-media-btn"
              onClick={() => void handlePickMedia()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isNative ? 'Photo Picker' : 'Pick Device Media'}</span>
            </button>
          </div>
        </div>

        {/* Permission Callout (Android Denied / Partial) */}
        {isNative && (permInfo.state === 'denied' || permInfo.state === 'partial') && (
          <div
            data-testid="gallery-permission-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900/90 border border-cyan-500/30 px-3 py-2.5"
          >
            <div className="flex items-center gap-2 text-xs text-slate-200 min-w-0">
              <ShieldCheck className="w-4 h-4 text-cyan-300 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {permInfo.state === 'partial'
                  ? 'Android 14+ partial photo access active. Allow more media anytime.'
                  : 'Grant media access to browse Camera, Screenshots, Downloads, Documents & Videos.'}
              </span>
            </div>
            <button
              type="button"
              data-testid="gallery-grant-perm-btn"
              onClick={() => void handleGrantPermissions()}
              className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-[11px] font-semibold text-cyan-200 cursor-pointer shrink-0"
            >
              {permInfo.state === 'partial' ? 'Manage Access' : 'Grant Permission'}
            </button>
          </div>
        )}

        {/* Inline Error Callout */}
        {errorNotice && (
          <div
            role="alert"
            data-testid="gallery-error-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-950/50 border border-rose-500/40 px-3 py-2 text-xs text-rose-200"
          >
            <div className="flex items-center gap-2 min-w-0">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
              <span>{errorNotice}</span>
            </div>
            {isNative && (
              <button
                type="button"
                onClick={() => void loadAndroidGallery(false)}
                className="px-2.5 py-1 rounded-lg bg-rose-900/70 hover:bg-rose-800 text-[11px] font-semibold cursor-pointer"
              >
                Retry
              </button>
            )}
          </div>
        )}

        {/* Search & Natural-Language Command Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleRunCommandOrSearch(searchQuery);
          }}
          className="flex items-center gap-2"
        >
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="text"
              data-testid="gallery-search-input"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (!e.target.value.trim()) setDateRangeFilter('all');
              }}
              placeholder='Search filename, text, month, or command ("Favorites dikhao", "December 2026")...'
              aria-label="Search gallery or enter JARVIS gallery command"
              className="w-full pl-9 pr-8 py-2.5 rounded-xl bg-slate-950/90 border border-slate-700 focus:border-cyan-400 focus:outline-none text-xs sm:text-sm text-slate-100 placeholder:text-slate-500"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchQuery('');
                  setDateRangeFilter('all');
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <VoiceDictationButton
            value={searchQuery}
            onChangeValue={setSearchQuery}
            inputRef={searchInputRef}
            label="Voice command for JARVIS Gallery"
          />
          <button
            type="button"
            data-testid="gallery-toggle-filters-btn"
            aria-expanded={showFilters}
            onClick={() => setShowFilters((s) => !s)}
            className={`inline-flex items-center gap-1 px-2.5 py-2.5 rounded-xl border text-xs font-medium cursor-pointer shrink-0 transition-colors ${
              showFilters || activeFilterCount > 0
                ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Filters</span>
            {activeFilterCount > 0 && (
              <span className="px-1 rounded bg-cyan-400 text-slate-950 text-[10px] font-bold tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </button>
          <button
            type="submit"
            data-testid="gallery-command-run-btn"
            className="px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-cyan-500/35 text-xs font-semibold text-cyan-200 cursor-pointer shrink-0"
          >
            Go
          </button>
        </form>

        {/* Collapsible Advanced Filters & Sort Panel */}
        {showFilters && (
          <div
            data-testid="gallery-filters-panel"
            className="rounded-xl bg-slate-950/75 border border-cyan-500/20 p-3 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by media type">
                {(['all', 'photo', 'video', 'document'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    data-testid={`gallery-filter-type-${t}`}
                    aria-pressed={mediaTypeFilter === t}
                    onClick={() => setMediaTypeFilter(t)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium capitalize cursor-pointer border ${
                      mediaTypeFilter === t
                        ? 'bg-cyan-400 text-slate-950 border-cyan-400'
                        : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-cyan-400/40'
                    }`}
                  >
                    {t === 'all' ? 'All Types' : `${t}s`}
                  </button>
                ))}
              </div>

              <button
                type="button"
                data-testid="gallery-sort-toggle-btn"
                onClick={() => setSortOrder((s) => (s === 'newest' ? 'oldest' : 'newest'))}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-medium text-cyan-200 cursor-pointer"
              >
                <ArrowDownUp className="w-3 h-3" aria-hidden="true" />
                <span>{sortOrder === 'newest' ? 'Newest First' : 'Oldest First'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select
                data-testid="gallery-filter-date"
                aria-label="Filter by date range"
                value={dateRangeFilter}
                onChange={(e) => setDateRangeFilter(e.target.value as GalleryDateRangeFilter)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                <option value="all">Any Date</option>
                <option value="today">Today</option>
                <option value="yesterday">Yesterday</option>
                <option value="last_7_days">Last 7 Days</option>
                <option value="this_month">This Month</option>
              </select>

              <select
                data-testid="gallery-filter-year"
                aria-label="Filter by year"
                value={yearFilter === null ? '' : String(yearFilter)}
                onChange={(e) => setYearFilter(e.target.value ? Number(e.target.value) : null)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                <option value="">All Years</option>
                {availableYearsAndMonths.years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>

              <select
                data-testid="gallery-filter-month"
                aria-label="Filter by month"
                value={monthFilter === null ? '' : String(monthFilter)}
                onChange={(e) => setMonthFilter(e.target.value ? Number(e.target.value) : null)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                <option value="">All Months</option>
                {availableYearsAndMonths.months.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            {activeFilterCount > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  data-testid="gallery-filter-reset-btn"
                  onClick={resetAdvancedFilters}
                  className="text-[11px] text-cyan-300 hover:underline cursor-pointer"
                >
                  Reset all filters
                </button>
              </div>
            )}
          </div>
        )}

        {/* Honest Status Line */}
        {statusNotice && (
          <p
            role="status"
            data-testid="gallery-status-notice"
            className="text-[11px] text-cyan-200/90 leading-snug"
          >
            {statusNotice}
          </p>
        )}

        {/* Smart Albums (ONLY Populated Categories — Never Invents Empty Ones) */}
        {albums.length > 0 && (
          <div
            role="tablist"
            aria-label="Smart gallery albums and folders"
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeAlbumId === 'all'}
              data-testid="gallery-album-all"
              onClick={() => {
                setActiveAlbumId('all');
                setDateRangeFilter('all');
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border ${
                activeAlbumId === 'all'
                  ? 'bg-cyan-400 text-slate-950 border-cyan-400'
                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-cyan-400/40'
              }`}
            >
              All ({items.length})
            </button>
            {albums.map((alb) => {
              const active = activeAlbumId === alb.id;
              return (
                <button
                  key={alb.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`gallery-album-${alb.id}`}
                  onClick={() => {
                    setActiveAlbumId(alb.id);
                    setDateRangeFilter('all');
                  }}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border ${
                    active
                      ? 'bg-cyan-400 text-slate-950 border-cyan-400'
                      : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-cyan-400/40'
                  }`}
                >
                  {alb.id === 'favorites' && (
                    <Heart
                      className={`w-3 h-3 ${active ? 'fill-slate-950' : 'fill-rose-400 text-rose-400'}`}
                      aria-hidden="true"
                    />
                  )}
                  <span>
                    {alb.label} ({alb.count})
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Multi-Selection Action Bar */}
      {selectedItems.length > 0 && (
        <section
          data-testid="gallery-selection-bar"
          className="glass-panel rounded-xl px-4 py-2.5 border border-cyan-400/45 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="text-xs font-semibold text-cyan-200 tabular-nums">
            {selectedItems.length} item(s) selected
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="gallery-selection-select-all-btn"
              onClick={handleToggleSelectAll}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 cursor-pointer"
            >
              <CheckSquare className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
              <span>{allFilteredSelected ? 'Deselect All' : 'Select All'}</span>
            </button>
            <button
              type="button"
              data-testid="gallery-selected-ask-btn"
              onClick={() => {
                setAskTargetItems(selectedItems);
                setAskInitialQuestion(null);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {selectedItems.length > 1 && selectedPhotoCount > 0
                  ? `Ask JARVIS (${selectedPhotoCount})`
                  : 'Ask JARVIS'}
              </span>
            </button>
            {selectedPhotoCount > 0 && (
              <button
                type="button"
                data-testid="gallery-selected-ocr-btn"
                onClick={() => {
                  setAskTargetItems(selectedItems);
                  setAskInitialQuestion('Is image mein kya likha hai?');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-100 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
                <span>Extract Text</span>
              </button>
            )}
            <button
              type="button"
              data-testid="gallery-batch-fav-btn"
              onClick={handleBatchFavorite}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                allSelectedAreFavorite
                  ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                  : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-100'
              }`}
            >
              <Heart
                className={`w-3.5 h-3.5 ${allSelectedAreFavorite ? 'fill-rose-400 text-rose-400' : 'text-rose-400'}`}
                aria-hidden="true"
              />
              <span>{allSelectedAreFavorite ? 'Unfavorite' : 'Favorite'}</span>
            </button>
            <button
              type="button"
              data-testid="gallery-selected-share-btn"
              onClick={() => openShareModal(selectedItems)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Share</span>
            </button>
            <button
              type="button"
              data-testid="gallery-selected-clear-btn"
              onClick={() => setSelectedIds([])}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs text-slate-300 cursor-pointer"
            >
              Clear
            </button>
          </div>
        </section>
      )}

      {/* Initial Loading State */}
      {loading && items.length === 0 ? (
        <section
          data-testid="gallery-loading-state"
          className="glass-panel rounded-2xl p-8 text-center space-y-3 border border-cyan-500/20"
        >
          <Loader2 className="w-7 h-7 text-cyan-300 animate-spin mx-auto" aria-hidden="true" />
          <p className="text-xs text-slate-300">Loading accessible Android MediaStore items…</p>
        </section>
      ) : items.length === 0 ? (
        /* Honest Empty State (Zero Simulated Demo Gallery!) */
        <section
          data-testid="gallery-empty-state"
          className="glass-panel rounded-2xl p-8 text-center space-y-3 border border-slate-800"
        >
          <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-400/35 text-cyan-300 flex items-center justify-center mx-auto">
            <ImageIcon className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-sm font-semibold text-slate-100">
              {isNative
                ? permInfo.state === 'denied'
                  ? 'Connect Your Android Gallery'
                  : 'No Accessible Media Loaded Yet'
                : 'Select Real Photos or Videos from Your Device'}
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              {isNative
                ? 'Grant Android media access to browse Camera, Screenshots, Downloads, Documents & Videos — or choose specific items securely with Photo Picker.'
                : 'Browser security prevents automatic scanning of your phone gallery. Pick real images or videos directly from your device to browse, group by month, favorite, ask JARVIS AI, or share to WhatsApp.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {isNative && permInfo.state === 'denied' && (
              <button
                type="button"
                onClick={() => void handleGrantPermissions()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-cyan-400/50 text-xs font-semibold text-cyan-200 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                <span>Grant Media Permission</span>
              </button>
            )}
            <button
              type="button"
              data-testid="gallery-empty-pick-btn"
              onClick={() => void handlePickMedia()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-semibold cursor-pointer"
            >
              <FolderOpen className="w-4 h-4" aria-hidden="true" />
              <span>{isNative ? 'Open Photo Picker' : 'Pick Device Photos & Videos'}</span>
            </button>
          </div>
          <p className="text-[10px] text-slate-500 pt-1">
            JARVIS never injects fake demo photos as device media. Full MediaStore browsing requires the Android APK.
          </p>
        </section>
      ) : filteredItems.length === 0 ? (
        <section
          data-testid="gallery-filtered-empty-state"
          className="glass-panel rounded-2xl p-8 text-center space-y-2.5 text-xs text-slate-400"
        >
          <p>No accessible media matched your active album, search, or date filters.</p>
          {activeFilterCount > 0 || searchQuery.trim() || activeAlbumId !== 'all' ? (
            <button
              type="button"
              onClick={() => {
                setActiveAlbumId('all');
                resetAdvancedFilters();
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-cyan-500/35 text-cyan-200 cursor-pointer"
            >
              Show All Media
            </button>
          ) : null}
        </section>
      ) : (
        <div className="space-y-4">
          {/* Recent Media Strip */}
          {recentItems.length > 0 &&
            activeAlbumId === 'all' &&
            !searchQuery.trim() &&
            activeFilterCount === 0 && (
              <section className="space-y-2">
                <div className="flex items-center justify-between px-0.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                    Recent Media
                  </h3>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {filteredItems.length}
                    {totalNativeCount > filteredItems.length ? ` of ${totalNativeCount}` : ''} total
                  </span>
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {recentItems.map((item, idx) => (
                    <button
                      key={`recent-${item.id}`}
                      type="button"
                      data-testid={`gallery-recent-${item.id}`}
                      onClick={() => setViewerIndex(idx)}
                      className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-xl overflow-hidden border border-cyan-500/25 hover:border-cyan-400 shrink-0 cursor-pointer"
                    >
                      <GalleryThumbnail item={item} sizePx={240} />
                      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-1.5 py-1 text-[9px] text-slate-100 truncate text-left">
                        {formatGalleryDateLabel(item.dateModifiedMs)}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

          {/* Month / Year Grouped Grid */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                {activeAlbumId === 'videos' ? (
                  <Video className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
                ) : activeAlbumId === 'favorites' ? (
                  <Heart className="w-3.5 h-3.5 text-rose-400 fill-rose-400" aria-hidden="true" />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
                )}
                <span>
                  {activeAlbumId === 'all'
                    ? 'All Accessible Media'
                    : albums.find((a) => a.id === activeAlbumId)?.label || 'Media'}
                </span>
              </h3>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="gallery-select-all-btn"
                  onClick={handleToggleSelectAll}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-medium text-cyan-200 cursor-pointer"
                >
                  <CheckSquare className="w-3 h-3" aria-hidden="true" />
                  <span>{allFilteredSelected ? 'Deselect All' : 'Select All'}</span>
                </button>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {filteredItems.length} item(s)
                </span>
              </div>
            </div>

            {monthGroups.map((group) => (
              <div
                key={group.key}
                data-testid={`gallery-month-group-${group.key}`}
                className="space-y-2"
              >
                <div className="flex items-center justify-between px-0.5 border-b border-slate-800/80 pb-1">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-200">
                    <Calendar className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                    <span>{group.label}</span>
                  </span>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {group.items.length} item(s)
                  </span>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
                  {group.items.map((item) => {
                    const isSelected = selectedIds.includes(item.id);
                    const isFav = isGalleryFavorite(item, favoriteKeys);
                    const viewerIdx = itemIndexById.get(item.id) ?? 0;

                    return (
                      <div
                        key={item.id}
                        className={`relative aspect-square rounded-xl overflow-hidden bg-slate-900 border transition-colors ${
                          isSelected
                            ? 'border-cyan-400 ring-2 ring-cyan-400/50'
                            : 'border-slate-800 hover:border-cyan-500/40'
                        }`}
                      >
                        <button
                          type="button"
                          data-testid={`gallery-grid-item-${item.id}`}
                          onClick={() => setViewerIndex(viewerIdx)}
                          aria-label={`Open ${item.title}`}
                          className="w-full h-full block cursor-pointer"
                        >
                          <GalleryThumbnail item={item} sizePx={320} />
                        </button>

                        {/* Favorite Heart Toggle */}
                        <button
                          type="button"
                          data-testid={`gallery-fav-btn-${item.id}`}
                          aria-pressed={isFav}
                          aria-label={`${isFav ? 'Remove from favorites' : 'Add to favorites'} ${item.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleFavorite(item);
                          }}
                          className={`absolute top-1.5 ${
                            item.isArCapture ? 'left-9' : 'left-1.5'
                          } w-6 h-6 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                            isFav
                              ? 'bg-rose-500/85 text-white shadow'
                              : 'bg-black/55 text-slate-200 hover:text-rose-300'
                          }`}
                        >
                          <Heart
                            className={`w-3 h-3 ${isFav ? 'fill-white' : ''}`}
                            aria-hidden="true"
                          />
                        </button>

                        {/* Multi-Select Checkbox */}
                        <button
                          type="button"
                          data-testid={`gallery-select-btn-${item.id}`}
                          aria-pressed={isSelected}
                          aria-label={`${isSelected ? 'Deselect' : 'Select'} ${item.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelect(item.id);
                          }}
                          className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-cyan-400 text-slate-950 shadow'
                              : 'bg-black/55 border border-white/75 text-transparent hover:border-cyan-300'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                        </button>

                        {/* Quick Ask JARVIS Sparkle */}
                        <button
                          type="button"
                          data-testid={`gallery-ask-btn-${item.id}`}
                          aria-label={`Ask JARVIS about ${item.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setAskTargetItems([item]);
                            setAskInitialQuestion(null);
                          }}
                          className="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-full bg-slate-950/85 border border-cyan-400/50 text-cyan-300 flex items-center justify-center cursor-pointer hover:bg-slate-900"
                        >
                          <Sparkles className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}

            {/* Android MediaStore Pagination Button */}
            {isNative && hasMoreMedia && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  data-testid="gallery-load-more-btn"
                  disabled={loadingMore}
                  onClick={() => void loadAndroidGallery(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-cyan-500/35 text-xs font-semibold text-cyan-200 cursor-pointer disabled:opacity-50"
                >
                  {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  <span>
                    {loadingMore ? 'Loading more media…' : 'Load More Media'}
                  </span>
                </button>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Full-Screen Image & Video Viewer */}
      <GalleryImageViewerModal
        open={viewerItem !== null}
        items={filteredItems}
        activeIndex={viewerIndex ?? 0}
        isFavorite={(it) => isGalleryFavorite(it, favoriteKeys)}
        onToggleFavorite={handleToggleFavorite}
        onChangeIndex={setViewerIndex}
        onClose={() => setViewerIndex(null)}
        onAskJarvis={(it, q) => {
          setViewerIndex(null);
          setAskTargetItems([it]);
          setAskInitialQuestion(q ?? null);
        }}
        onShare={(it) => {
          setViewerIndex(null);
          openShareModal([it]);
        }}
      />

      {/* Dedicated Selected-Image / Group Ask JARVIS AI Conversation Panel */}
      <GalleryAskJarvisPanel
        open={askTargetItems.length > 0}
        items={askTargetItems}
        initialQuestion={askInitialQuestion}
        onInitialQuestionConsumed={() => setAskInitialQuestion(null)}
        onClose={() => {
          setAskTargetItems([]);
          setAskInitialQuestion(null);
        }}
        onShare={(batch) => {
          setAskTargetItems([]);
          openShareModal([...batch]);
        }}
      />

      {/* Mandatory Phase 03.3 WhatsApp Share Preview Confirmation Gate */}
      <MediaSendPreviewModal
        open={shareOpen}
        items={shareItems.map(galleryItemToWaMediaItem)}
        threads={waThreads}
        initialThreadId={shareInitialThreadId}
        onClose={() => setShareOpen(false)}
        onSend={(payload) => void handleConfirmWhatsAppShare(payload)}
      />
    </div>
  );
}
