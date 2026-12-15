import type { AppMode } from '../types/jarvis';

export const SWIPE_MIN_DISTANCE_PX = 72;
export const SWIPE_FLICK_MIN_DISTANCE_PX = 44;
export const SWIPE_FLICK_VELOCITY_PX_PER_MS = 0.45;
export const HORIZONTAL_LOCK_PX = 18;
export const VERTICAL_CANCEL_PX = 12;
export const HORIZONTAL_DOMINANCE_RATIO = 1.5;
export const WHEEL_SWIPE_THRESHOLD_PX = 85;

export type GestureAxisLock = 'undecided' | 'horizontal' | 'vertical';

export interface GestureTargetInfo {
  tagName?: string;
  isContentEditable?: boolean;
  role?: string | null;
  noSwipe?: boolean;
  insideHorizontalScroll?: boolean;
}

const INTERACTIVE_TAGS = new Set([
  'INPUT',
  'TEXTAREA',
  'SELECT',
  'OPTION',
  'BUTTON',
  'A',
  'LABEL',
]);

export function shouldIgnoreGestureTarget(info: GestureTargetInfo): boolean {
  const tag = (info.tagName || '').toUpperCase();
  if (INTERACTIVE_TAGS.has(tag)) return true;
  if (info.isContentEditable) return true;
  if (info.role === 'slider' || info.role === 'textbox') return true;
  if (info.noSwipe) return true;
  if (info.insideHorizontalScroll) return true;
  return false;
}

export function isInteractiveSwipeBlocked(target: EventTarget | null): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) {
    return false;
  }

  let current: Element | null = target;
  while (current) {
    const htmlEl = current as HTMLElement;
    const role = current.getAttribute('role');
    const noSwipe = current.getAttribute('data-no-swipe') === 'true';
    const hasHorizScroll =
      current.getAttribute('data-horizontal-scroll') === 'true' ||
      (current.scrollWidth > current.clientWidth + 4 &&
        typeof window !== 'undefined' &&
        ['auto', 'scroll'].includes(window.getComputedStyle(current).overflowX));

    if (
      shouldIgnoreGestureTarget({
        tagName: current.tagName,
        isContentEditable: Boolean(htmlEl.isContentEditable),
        role,
        noSwipe,
        insideHorizontalScroll: hasHorizScroll,
      })
    ) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

export function evaluateSwipeDirectionLock(dx: number, dy: number): GestureAxisLock {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);

  // Cancel immediately if vertical scrolling is detected first
  if (absY >= VERTICAL_CANCEL_PX && absY >= absX) {
    return 'vertical';
  }

  if (absX >= HORIZONTAL_LOCK_PX && absX >= absY * HORIZONTAL_DOMINANCE_RATIO) {
    return 'horizontal';
  }

  return 'undecided';
}

export function resolveSwipeModeTransition(
  currentMode: AppMode,
  dx: number,
  durationMs: number,
): AppMode | null {
  const safeDuration = Math.max(durationMs, 16);
  const velocity = Math.abs(dx) / safeDuration;

  if (currentMode === 'home') {
    const passedDistance = dx >= SWIPE_MIN_DISTANCE_PX;
    const passedFlick =
      dx >= SWIPE_FLICK_MIN_DISTANCE_PX && velocity >= SWIPE_FLICK_VELOCITY_PX_PER_MS;
    return passedDistance || passedFlick ? 'arena' : null;
  }

  if (currentMode === 'arena') {
    const passedDistance = dx <= -SWIPE_MIN_DISTANCE_PX;
    const passedFlick =
      dx <= -SWIPE_FLICK_MIN_DISTANCE_PX && velocity >= SWIPE_FLICK_VELOCITY_PX_PER_MS;
    return passedDistance || passedFlick ? 'home' : null;
  }

  return null;
}

export function resolveWheelModeTransition(
  currentMode: AppMode,
  deltaX: number,
  deltaY: number,
  accumulatedX: number,
): { nextMode: AppMode | null; nextAccumulatedX: number } {
  // Strictly ignore vertical or mostly-vertical wheel scrolling
  if (Math.abs(deltaX) <= Math.abs(deltaY) * HORIZONTAL_DOMINANCE_RATIO) {
    return { nextMode: null, nextAccumulatedX: 0 };
  }

  const nextAccum = accumulatedX + deltaX;
  if (currentMode === 'home' && nextAccum >= WHEEL_SWIPE_THRESHOLD_PX) {
    return { nextMode: 'arena', nextAccumulatedX: 0 };
  }
  if (currentMode === 'arena' && nextAccum <= -WHEEL_SWIPE_THRESHOLD_PX) {
    return { nextMode: 'home', nextAccumulatedX: 0 };
  }

  return { nextMode: null, nextAccumulatedX: nextAccum };
}

export function resolveKeyboardModeTransition(
  currentMode: AppMode,
  key: string,
  altKey: boolean,
  isEditableTarget: boolean,
  hasBlockingOverlay: boolean,
): AppMode | null {
  if (hasBlockingOverlay) return null;

  if (key === 'Escape' && currentMode === 'arena') {
    return 'home';
  }

  if (altKey && key === 'ArrowRight' && currentMode === 'home') {
    return 'arena';
  }

  if (altKey && key === 'ArrowLeft' && currentMode === 'arena') {
    return 'home';
  }

  if (!isEditableTarget && !altKey) {
    if (key === 'ArrowRight' && currentMode === 'home') {
      return 'arena';
    }
    if (key === 'ArrowLeft' && currentMode === 'arena') {
      return 'home';
    }
  }

  return null;
}
