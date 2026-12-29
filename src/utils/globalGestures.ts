import type { JarvisTask } from '../types/jarvis';
import type { AutonomousRoutine } from './autonomousAgent';
import type { ScheduledTask } from './chronosSchedule';
import {
  evaluateSwipeDirectionLock,
  shouldIgnoreGestureTarget,
  type GestureAxisLock,
} from './swipeNavigation';

export type GlobalDeckPage = 'ai' | 'whatsapp' | 'study';

export type GlobalDrawerType = 'none' | 'control_shade' | 'app_center' | 'side_menu';

export const GLOBAL_DECK_ORDER: readonly GlobalDeckPage[] = [
  'ai',
  'whatsapp',
  'study',
] as const;

export const LEFT_EDGE_SWIPE_MAX_X = 28;
export const VERTICAL_DRAWER_MIN_DISTANCE_PX = 64;
export const HORIZONTAL_DECK_MIN_DISTANCE_PX = 72;
export const HORIZONTAL_DECK_FLICK_DISTANCE_PX = 44;
export const HORIZONTAL_DECK_FLICK_VELOCITY = 0.42;

export type GlobalGestureKind =
  | 'left_edge_menu'
  | 'top_control_shade'
  | 'bottom_app_center'
  | 'center_horizontal_deck';

export interface GestureStartContext {
  startX: number;
  startY: number;
  viewportHeight: number;
  startedInTopHandle?: boolean;
  startedInBottomHandle?: boolean;
  hasBlockingModal?: boolean;
  activeDrawer?: GlobalDrawerType;
  targetBlocked?: boolean;
}

export interface ScrollPositionInfo {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

export interface GlobalGestureResolution {
  kind: GlobalGestureKind | 'close_active_drawer' | 'ignore';
  direction?: 'left' | 'right' | 'up' | 'down';
}

export interface RightNowSuggestion {
  badge: string;
  title: string;
  detail: string;
  actionLabel: string;
  actionCommand: string;
  targetPage: GlobalDeckPage;
}

export function isLeftEdgeStart(startX: number): boolean {
  return Number.isFinite(startX) && startX >= 0 && startX <= LEFT_EDGE_SWIPE_MAX_X;
}

export function isAtScrollTop(scroll?: ScrollPositionInfo | null): boolean {
  if (!scroll) return true;
  return scroll.scrollTop <= 2;
}

export function isAtScrollBottom(scroll?: ScrollPositionInfo | null): boolean {
  if (!scroll) return true;
  const remaining = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight;
  return remaining <= 3;
}

export function stepDeckPage(
  current: GlobalDeckPage,
  direction: 'next' | 'prev',
  wrap = true,
): GlobalDeckPage {
  const idx = GLOBAL_DECK_ORDER.indexOf(current);
  const safeIdx = idx >= 0 ? idx : 0;
  const delta = direction === 'next' ? 1 : -1;
  if (wrap) {
    const wrapped = (safeIdx + delta + GLOBAL_DECK_ORDER.length) % GLOBAL_DECK_ORDER.length;
    return GLOBAL_DECK_ORDER[wrapped];
  }
  const clamped = Math.max(0, Math.min(GLOBAL_DECK_ORDER.length - 1, safeIdx + delta));
  return GLOBAL_DECK_ORDER[clamped];
}

export function resolveDeckSwipeTransition(
  current: GlobalDeckPage,
  dx: number,
  durationMs: number,
): GlobalDeckPage | null {
  const safeDuration = Math.max(16, durationMs);
  const velocity = Math.abs(dx) / safeDuration;
  const passed =
    Math.abs(dx) >= HORIZONTAL_DECK_MIN_DISTANCE_PX ||
    (Math.abs(dx) >= HORIZONTAL_DECK_FLICK_DISTANCE_PX &&
      velocity >= HORIZONTAL_DECK_FLICK_VELOCITY);

  if (!passed) return null;
  // Swipe left (dx < 0) advances forward (AI -> WhatsApp -> Study -> AI)
  // Swipe right (dx > 0) moves backward (Study -> WhatsApp -> AI -> Study)
  return dx < 0 ? stepDeckPage(current, 'next', true) : stepDeckPage(current, 'prev', true);
}

/**
 * Classifies a completed drag gesture into one of the 4 conflict-free Global OS gestures,
 * obeying scroll-position bounds, left-edge (x <= 28px) detection, and modal/input isolation.
 */
export function classifyGlobalGesture(
  ctx: GestureStartContext,
  dx: number,
  dy: number,
  durationMs: number,
  scroll?: ScrollPositionInfo | null,
): GlobalGestureResolution {
  if (ctx.hasBlockingModal || ctx.targetBlocked) {
    return { kind: 'ignore' };
  }

  const activeDrawer = ctx.activeDrawer ?? 'none';
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  const axisLock: GestureAxisLock = evaluateSwipeDirectionLock(dx, dy);

  // When a global drawer is already open, only allow opposite-direction swipe to close it
  if (activeDrawer !== 'none') {
    if (activeDrawer === 'control_shade' && dy <= -VERTICAL_DRAWER_MIN_DISTANCE_PX && absY > absX) {
      return { kind: 'close_active_drawer', direction: 'up' };
    }
    if (activeDrawer === 'app_center' && dy >= VERTICAL_DRAWER_MIN_DISTANCE_PX && absY > absX) {
      return { kind: 'close_active_drawer', direction: 'down' };
    }
    if (activeDrawer === 'side_menu' && dx <= -HORIZONTAL_DECK_MIN_DISTANCE_PX && absX > absY) {
      return { kind: 'close_active_drawer', direction: 'left' };
    }
    return { kind: 'ignore' };
  }

  // 1) Left-Edge Swipe Right (startX <= 28px) -> Open Global Side Menu Drawer
  if (isLeftEdgeStart(ctx.startX) && dx >= 48 && absX > absY * 1.2) {
    return { kind: 'left_edge_menu', direction: 'right' };
  }

  // 2) Vertical Pulls (guarded strictly by handle zone OR scrollTop / scrollBottom boundaries)
  if (axisLock === 'vertical' || absY > absX * 1.35) {
    if (dy >= VERTICAL_DRAWER_MIN_DISTANCE_PX) {
      const topSafe =
        Boolean(ctx.startedInTopHandle) ||
        ctx.startY <= 56 ||
        isAtScrollTop(scroll);
      if (topSafe) {
        return { kind: 'top_control_shade', direction: 'down' };
      }
      return { kind: 'ignore' };
    }

    if (dy <= -VERTICAL_DRAWER_MIN_DISTANCE_PX) {
      const bottomSafe =
        Boolean(ctx.startedInBottomHandle) ||
        (ctx.viewportHeight > 0 && ctx.startY >= ctx.viewportHeight - 56) ||
        isAtScrollBottom(scroll);
      if (bottomSafe) {
        return { kind: 'bottom_app_center', direction: 'up' };
      }
      return { kind: 'ignore' };
    }
    return { kind: 'ignore' };
  }

  // 3) Center Horizontal Swipe Left/Right (startX > 28px) -> Switch 3-page Mode Deck
  if (!isLeftEdgeStart(ctx.startX) && axisLock === 'horizontal') {
    const safeDuration = Math.max(16, durationMs);
    const velocity = absX / safeDuration;
    const passed =
      absX >= HORIZONTAL_DECK_MIN_DISTANCE_PX ||
      (absX >= HORIZONTAL_DECK_FLICK_DISTANCE_PX &&
        velocity >= HORIZONTAL_DECK_FLICK_VELOCITY);
    if (passed) {
      return {
        kind: 'center_horizontal_deck',
        direction: dx < 0 ? 'left' : 'right',
      };
    }
  }

  return { kind: 'ignore' };
}

export function isGlobalGestureElementBlocked(target: EventTarget | null): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) {
    return false;
  }
  let current: Element | null = target;
  while (current) {
    const htmlEl = current as HTMLElement;
    const role = current.getAttribute('role');
    const noSwipe = current.getAttribute('data-no-swipe') === 'true';
    const insideModal =
      role === 'dialog' && current.getAttribute('aria-modal') === 'true';
    if (insideModal) {
      return true;
    }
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

export function findNearestScrollableParent(
  target: EventTarget | null,
): ScrollPositionInfo | null {
  if (typeof Element === 'undefined' || !(target instanceof Element)) {
    return null;
  }
  let current: Element | null = target;
  while (current) {
    if (current.scrollHeight > current.clientHeight + 4) {
      const overflowY =
        typeof window !== 'undefined' ? window.getComputedStyle(current).overflowY : 'auto';
      if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
        return {
          scrollTop: current.scrollTop,
          scrollHeight: current.scrollHeight,
          clientHeight: current.clientHeight,
        };
      }
    }
    current = current.parentElement;
  }
  if (typeof document !== 'undefined' && document.scrollingElement) {
    const root = document.scrollingElement;
    return {
      scrollTop: root.scrollTop,
      scrollHeight: root.scrollHeight,
      clientHeight: root.clientHeight,
    };
  }
  return null;
}

function toHHMM(date: Date): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function computeRightNowSuggestion(input: {
  now?: Date;
  tasks?: readonly JarvisTask[];
  routines?: readonly AutonomousRoutine[];
  scheduledTasks?: readonly ScheduledTask[];
}): RightNowSuggestion {
  const now = input.now ?? new Date();
  const hhmm = toHHMM(now);
  const hour = now.getHours();
  const scheduled = input.scheduledTasks ?? [];
  const tasks = input.tasks ?? [];
  const routines = input.routines ?? [];

  // 1) Active scheduled timetable slot right now
  const activeSlot = scheduled.find(
    (st) =>
      st.status !== 'completed' &&
      st.startTimeHHMM <= hhmm &&
      hhmm <= st.endTimeHHMM,
  );
  if (activeSlot) {
    return {
      badge: `Active Timetable · ${activeSlot.startTimeHHMM}–${activeSlot.endTimeHHMM}`,
      title: activeSlot.title,
      detail: `${activeSlot.estimatedMinutes}m planned block. Tap to enter Study Focus.`,
      actionLabel: 'Start Study Focus',
      actionCommand: 'focus mode lagao',
      targetPage: 'study',
    };
  }

  // 2) Next upcoming timetable slot today
  const upcomingSlot = [...scheduled]
    .filter((st) => st.status !== 'completed' && st.startTimeHHMM > hhmm)
    .sort((a, b) => a.startTimeHHMM.localeCompare(b.startTimeHHMM))[0];
  if (upcomingSlot) {
    return {
      badge: `Up Next · ${upcomingSlot.startTimeHHMM}`,
      title: upcomingSlot.title,
      detail: `Scheduled for ${upcomingSlot.startTimeHHMM}–${upcomingSlot.endTimeHHMM}. Prepare with Study Focus.`,
      actionLabel: 'Start Study Focus',
      actionCommand: 'focus mode lagao',
      targetPage: 'study',
    };
  }

  // 3) Enabled contextual / time routine match
  const contextHint = hour >= 21 || hour < 5 ? 'night' : hour >= 6 && hour < 11 ? 'morning' : 'study';
  const matchedRoutine = routines.find(
    (r) =>
      r.enabled &&
      ((r.trigger.type === 'context_tag' && r.trigger.tag.toLowerCase() === contextHint) ||
        (r.trigger.type === 'time_of_day' &&
          r.trigger.time24.slice(0, 2) === String(hour).padStart(2, '0'))),
  );
  if (matchedRoutine) {
    return {
      badge: 'Smart Routine Match',
      title: matchedRoutine.title,
      detail: matchedRoutine.description,
      actionLabel:
        matchedRoutine.title === 'Study Focus'
          ? 'Start Study Focus'
          : `Run ${matchedRoutine.title}`,
      actionCommand: matchedRoutine.steps[0]?.commandText || 'focus mode lagao',
      targetPage: matchedRoutine.title === 'Study Focus' ? 'study' : 'ai',
    };
  }

  // 4) Open JARVIS task
  const nextTask = tasks.find((t) => !t.completed);
  if (nextTask) {
    return {
      badge: `Task Priority · ${nextTask.priority}`,
      title: nextTask.text,
      detail: nextTask.dueLabel ? `Due: ${nextTask.dueLabel}` : 'Ready when you are.',
      actionLabel: 'Start Study Focus',
      actionCommand: 'focus mode lagao',
      targetPage: 'study',
    };
  }

  return {
    badge: 'Right Now',
    title: 'Schedule Clear — Take a Quick Break',
    detail: 'No urgent timetable blocks active. Start a study sprint or take a 5-min break.',
    actionLabel: 'Take Break',
    actionCommand: 'set a timer for 5 minutes',
    targetPage: 'study',
  };
}
