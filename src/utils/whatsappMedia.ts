/**
 * Pure Media, Smart Album, Camera & Send Preview Helpers (Phase 07).
 * Decoupled for deterministic node:test verification.
 */

import type { WaMediaFolder, WaMediaItem, WaMessage, WaTickStatus } from './whatsappMode';

export type CameraStreamStatus =
  | 'initializing'
  | 'live'
  | 'permission_denied'
  | 'unavailable';

export interface CameraErrorState {
  status: 'permission_denied' | 'unavailable';
  title: string;
  message: string;
}

export interface MediaSendPayload {
  threadId: string;
  items: readonly WaMediaItem[];
  caption: string;
  isHd: boolean;
  viewOnce: boolean;
  nowMs?: number;
  timeLabel?: string;
  messageId?: string;
  status?: WaTickStatus;
}

export function filterAlbumItemsByFolder(
  items: readonly WaMediaItem[],
  folder: WaMediaFolder,
): WaMediaItem[] {
  if (folder === 'All') return [...items];
  return items.filter((item) => item.folder === folder);
}

/**
 * Toggles item selection while preserving ordered multi-select numbering (1, 2, 3...).
 */
export function toggleAlbumSelection(
  selectedIds: readonly string[],
  itemId: string,
): string[] {
  if (selectedIds.includes(itemId)) {
    return selectedIds.filter((id) => id !== itemId);
  }
  return [...selectedIds, itemId];
}

/** Returns 1-based badge number when selected, or null when unselected. */
export function getSelectionBadgeNumber(
  selectedIds: readonly string[],
  itemId: string,
): number | null {
  const idx = selectedIds.indexOf(itemId);
  return idx >= 0 ? idx + 1 : null;
}

export function reorderPreviewItems<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number,
): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function removePreviewItemAt<T>(items: readonly T[], index: number): T[] {
  if (index < 0 || index >= items.length) return [...items];
  return items.filter((_, i) => i !== index);
}

/**
 * Builds an honest WhatsApp media message preserving HD, View Once, AR HUD, and caption metadata.
 * Defaults status to 'queued' during the Phase 04 3-second Undo window (never fakes 'read').
 */
export function buildMediaMessagePayload(input: MediaSendPayload): WaMessage {
  const ts = input.nowMs ?? Date.now();
  const cleanCaption = input.caption.trim();
  return {
    id: input.messageId ?? `media-${ts}`,
    threadId: input.threadId,
    sender: 'me',
    type: 'media',
    mediaItems: input.items.map((m) => ({
      id: m.id,
      url: m.url,
      title: m.title,
      kind: m.kind,
      isArCapture: Boolean(m.isArCapture),
      durationSec: m.durationSec,
    })),
    caption: cleanCaption || undefined,
    isHd: Boolean(input.isHd),
    viewOnce: Boolean(input.viewOnce),
    timestampMs: ts,
    timeLabel: input.timeLabel ?? 'Now',
    status: input.status ?? 'queued',
  };
}

/**
 * Maps browser/WebView camera errors to honest fallback states without faking a live camera feed.
 */
export function resolveCameraErrorState(err: unknown): CameraErrorState {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name || '')
      : '';

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError'
  ) {
    return {
      status: 'permission_denied',
      title: 'Camera permission denied',
      message:
        'Allow camera access in your browser or Android app settings, or pick media from Album instead.',
    };
  }

  return {
    status: 'unavailable',
    title: 'Camera unavailable',
    message:
      'No live camera feed is available in this preview/device. You can pick photos or videos from your Album.',
  };
}
