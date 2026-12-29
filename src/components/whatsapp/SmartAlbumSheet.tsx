import { useRef, useState, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, FolderOpen, Video, X } from 'lucide-react';
import {
  filterAlbumItemsByFolder,
  getSelectionBadgeNumber,
  toggleAlbumSelection,
} from '../../utils/whatsappMedia';
import { formatDuration, type WaMediaFolder, type WaMediaItem } from '../../utils/whatsappMode';

const FOLDERS: readonly WaMediaFolder[] = ['All', 'Camera', 'AR Captures', 'Screenshots'];

interface SmartAlbumSheetProps {
  open: boolean;
  items: readonly WaMediaItem[];
  onClose: () => void;
  onAddDeviceMedia: (newItems: WaMediaItem[]) => void;
  onProceedToPreview: (selected: WaMediaItem[]) => void;
}

/**
 * Phase 07 — In-app slide-up Smart Album / Gallery Bottom Sheet.
 * Supports folder filter chips (All, Camera, AR Captures, Screenshots),
 * real multi-file picking (<input type="file" accept="image/*,video/*" multiple />),
 * and numbered multi-select badges (1, 2, 3...) without leaving WhatsApp Hub.
 */
export function SmartAlbumSheet({
  open,
  items,
  onClose,
  onAddDeviceMedia,
  onProceedToPreview,
}: SmartAlbumSheetProps) {
  const [folder, setFolder] = useState<WaMediaFolder>('All');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const filtered = filterAlbumItemsByFolder(items, folder);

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
      <div className="wa-slide-up relative z-10 w-full max-w-2xl max-h-[82dvh] bg-[#111b21] border-t border-x border-[#2a3942] rounded-t-3xl flex flex-col overflow-hidden pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {/* Drag Handle */}
        <div className="pt-2.5 pb-1 flex justify-center shrink-0">
          <span className="w-10 h-1 rounded-full bg-[#2a3942]" aria-hidden="true" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-[#2a3942]/80 shrink-0">
          <h2 className="text-sm font-semibold text-[#e9edef]">Recent Media</h2>
          <div className="flex items-center gap-2">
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
              className="w-9 h-9 rounded-full hover:bg-[#202c33] text-[#8696a0] hover:text-[#e9edef] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Folder Filter Chips */}
        <div
          role="tablist"
          aria-label="Media folders"
          className="flex items-center gap-1.5 px-4 py-2.5 overflow-x-auto shrink-0"
        >
          {FOLDERS.map((name) => {
            const active = folder === name;
            return (
              <button
                key={name}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`wa-album-folder-${name.toLowerCase().replace(/\s+/g, '-')}`}
                onClick={() => setFolder(name)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#00a884] text-[#0b141a]'
                    : 'bg-[#202c33] text-[#8696a0] hover:text-[#e9edef]'
                }`}
              >
                {name}
              </button>
            );
          })}
        </div>

        {/* Multi-Select Media Grid */}
        <div className="flex-1 overflow-y-auto px-3 pb-3 min-h-[220px]">
          {filtered.length === 0 ? (
            <p className="text-xs text-[#8696a0] text-center py-12">
              No media in {folder}.
            </p>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {filtered.map((item) => {
                const badgeNum = getSelectionBadgeNumber(selectedIds, item.id);
                const isSelected = badgeNum !== null;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`wa-album-item-${item.id}`}
                    onClick={() => toggleSelect(item.id)}
                    aria-pressed={isSelected}
                    aria-label={`${isSelected ? `Deselect (${badgeNum})` : 'Select'} ${item.title}`}
                    className={`relative aspect-square rounded-lg overflow-hidden bg-[#202c33] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00a884] ${
                      isSelected ? 'ring-2 ring-[#25d366]' : ''
                    }`}
                  >
                    {item.kind === 'video' ? (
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
                        referrerPolicy="no-referrer"
                        className={`w-full h-full object-cover transition-transform duration-150 ${
                          isSelected ? 'scale-95 opacity-85' : 'hover:scale-105'
                        }`}
                      />
                    )}

                    <span className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/75 to-transparent pointer-events-none" />

                    {item.kind === 'video' && (
                      <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 text-[10px] font-mono text-white tabular-nums">
                        <Video className="w-3 h-3" aria-hidden="true" />
                        {formatDuration(item.durationSec ?? 0)}
                      </span>
                    )}

                    {item.isArCapture && (
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#0b141a]/80 border border-[#22d3ee]/45 text-[9px] font-mono text-[#22d3ee]">
                        AR
                      </span>
                    )}

                    {/* Ordered Numbered Multi-Select Badge */}
                    <span
                      data-testid={isSelected ? `wa-album-badge-${item.id}` : undefined}
                      className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold tabular-nums transition-colors ${
                        isSelected
                          ? 'bg-[#25d366] text-[#0b141a] shadow'
                          : 'bg-black/45 border border-white/75 text-transparent'
                      }`}
                    >
                      {badgeNum ?? ''}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Selection Action Footer */}
        <div className="px-4 pt-2.5 border-t border-[#2a3942] flex items-center justify-between gap-3 shrink-0 bg-[#111b21]">
          <span className="text-xs text-[#8696a0] tabular-nums">
            {selectedItems.length === 0
              ? 'Tap photos or videos to select'
              : `${selectedItems.length} selected`}
          </span>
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
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#00a884] hover:bg-[#25d366] disabled:bg-[#202c33] disabled:text-[#8696a0] text-[#0b141a] text-xs font-semibold cursor-pointer transition-colors"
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
