import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Sparkles } from 'lucide-react';
import type { AppMode } from '../types/jarvis';
import {
  evaluateSwipeDirectionLock,
  isInteractiveSwipeBlocked,
  resolveKeyboardModeTransition,
  resolveSwipeModeTransition,
  resolveWheelModeTransition,
  type GestureAxisLock,
} from '../utils/swipeNavigation';

interface HorizontalModeDeckProps {
  mode: AppMode;
  onChangeMode: (nextMode: AppMode) => void;
  hasBlockingOverlay?: boolean;
  homeScreen: ReactNode;
  aiScreen: ReactNode;
}

interface ActiveGestureState {
  startX: number;
  startY: number;
  startTime: number;
  lock: GestureAxisLock;
  source: 'touch' | 'mouse';
}

export function HorizontalModeDeck({
  mode,
  onChangeMode,
  hasBlockingOverlay = false,
  homeScreen,
  aiScreen,
}: HorizontalModeDeckProps) {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDraggingHorizontal, setIsDraggingHorizontal] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const homePaneRef = useRef<HTMLDivElement | null>(null);
  const arenaPaneRef = useRef<HTMLDivElement | null>(null);
  const gestureRef = useRef<ActiveGestureState | null>(null);
  const wheelAccumRef = useRef(0);
  const wheelResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wheelCooldownUntilRef = useRef(0);

  const modeRef = useRef(mode);
  modeRef.current = mode;
  const overlayRef = useRef(hasBlockingOverlay);
  overlayRef.current = hasBlockingOverlay;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setPrefersReducedMotion(mq.matches);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  // Keep inactive pane non-focusable via native HTML inert attribute and guard viewport scrollLeft
  useEffect(() => {
    if (homePaneRef.current) {
      homePaneRef.current.inert = mode !== 'home';
    }
    if (arenaPaneRef.current) {
      arenaPaneRef.current.inert = mode !== 'ai';
    }
    if (viewportRef.current && viewportRef.current.scrollLeft !== 0) {
      viewportRef.current.scrollLeft = 0;
    }
  }, [mode]);

  useEffect(() => {
    const resetViewportScroll = () => {
      if (viewportRef.current && viewportRef.current.scrollLeft !== 0) {
        viewportRef.current.scrollLeft = 0;
      }
    };
    window.addEventListener('resize', resetViewportScroll);
    return () => window.removeEventListener('resize', resetViewportScroll);
  }, []);

  // Global keyboard navigation (Alt+Right, Alt+Left, Escape, or Left/Right outside form inputs)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey) return;
      const activeEl = document.activeElement as HTMLElement | null;
      const tag = activeEl?.tagName?.toUpperCase() || '';
      const isEditable =
        Boolean(activeEl?.isContentEditable) ||
        ['INPUT', 'TEXTAREA', 'SELECT', 'OPTION'].includes(tag) ||
        activeEl?.getAttribute('role') === 'slider';

      const domHasModal = Boolean(
        document.querySelector('[role="dialog"][aria-modal="true"]'),
      );

      const next = resolveKeyboardModeTransition(
        modeRef.current,
        e.key,
        e.altKey,
        isEditable,
        overlayRef.current || domHasModal,
      );
      if (next) {
        e.preventDefault();
        onChangeMode(next);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onChangeMode]);

  const finishGesture = useCallback(
    (clientX: number) => {
      const active = gestureRef.current;
      gestureRef.current = null;
      setIsDraggingHorizontal(false);
      setDragOffsetPx(0);
      if (!active || active.lock !== 'horizontal') return;

      const dx = clientX - active.startX;
      const durationMs = Date.now() - active.startTime;
      const next = resolveSwipeModeTransition(modeRef.current, dx, durationMs);
      if (next) {
        onChangeMode(next);
      }
    },
    [onChangeMode],
  );

  // Touch drag handlers (mobile / tablet touchscreens)
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (hasBlockingOverlay || e.touches.length !== 1) {
      gestureRef.current = null;
      return;
    }
    const touch = e.touches[0];
    // Reserve left-edge swipes (x <= 28px) exclusively for GlobalGestureShell Side Menu
    if (touch.clientX <= 28 || isInteractiveSwipeBlocked(e.target)) {
      gestureRef.current = null;
      return;
    }
    gestureRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      lock: 'undecided',
      source: 'touch',
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const active = gestureRef.current;
    if (!active || active.source !== 'touch' || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - active.startX;
    const dy = touch.clientY - active.startY;

    if (active.lock === 'undecided') {
      const nextLock = evaluateSwipeDirectionLock(dx, dy);
      if (nextLock === 'vertical') {
        gestureRef.current = null;
        setIsDraggingHorizontal(false);
        setDragOffsetPx(0);
        return;
      }
      if (nextLock === 'horizontal') {
        active.lock = 'horizontal';
        setIsDraggingHorizontal(true);
      } else {
        return;
      }
    }

    if (active.lock === 'horizontal') {
      // Visual resistance preview without allowing over-scroll past boundaries
      const validDir =
        (modeRef.current === 'home' && dx > 0) || (modeRef.current === 'ai' && dx < 0);
      const clamped = validDir
        ? Math.max(-140, Math.min(140, modeRef.current === 'home' ? -dx * 0.45 : -dx * 0.45))
        : Math.max(-28, Math.min(28, -dx * 0.15));
      setDragOffsetPx(clamped);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const active = gestureRef.current;
    if (!active || active.source !== 'touch') return;
    const touch = e.changedTouches[0];
    finishGesture(touch ? touch.clientX : active.startX);
  };

  // Mouse drag handlers (desktop pointer drag)
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (hasBlockingOverlay || e.button !== 0) return;
    if (isInteractiveSwipeBlocked(e.target)) return;

    gestureRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startTime: Date.now(),
      lock: 'undecided',
      source: 'mouse',
    };
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      const active = gestureRef.current;
      if (!active || active.source !== 'mouse') return;

      const selectionText = window.getSelection?.()?.toString();
      if (selectionText && selectionText.length > 0 && active.lock !== 'horizontal') {
        gestureRef.current = null;
        return;
      }

      const dx = e.clientX - active.startX;
      const dy = e.clientY - active.startY;

      if (active.lock === 'undecided') {
        const nextLock = evaluateSwipeDirectionLock(dx, dy);
        if (nextLock === 'vertical') {
          gestureRef.current = null;
          return;
        }
        if (nextLock === 'horizontal') {
          active.lock = 'horizontal';
          setIsDraggingHorizontal(true);
        } else {
          return;
        }
      }

      if (active.lock === 'horizontal') {
        const validDir =
          (modeRef.current === 'home' && dx > 0) || (modeRef.current === 'ai' && dx < 0);
        const clamped = validDir
          ? Math.max(-140, Math.min(140, -dx * 0.45))
          : Math.max(-28, Math.min(28, -dx * 0.15));
        setDragOffsetPx(clamped);
      }
    };

    const handleMouseUp = (e: MouseEvent) => {
      const active = gestureRef.current;
      if (!active || active.source !== 'mouse') return;
      finishGesture(e.clientX);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [finishGesture]);

  // Trackpad two-finger horizontal gesture support
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (hasBlockingOverlay) return;
    if (Date.now() < wheelCooldownUntilRef.current) return;
    if (isInteractiveSwipeBlocked(e.target)) return;

    const { nextMode, nextAccumulatedX } = resolveWheelModeTransition(
      modeRef.current,
      e.deltaX,
      e.deltaY,
      wheelAccumRef.current,
    );
    wheelAccumRef.current = nextAccumulatedX;

    if (wheelResetTimerRef.current) {
      clearTimeout(wheelResetTimerRef.current);
    }
    wheelResetTimerRef.current = setTimeout(() => {
      wheelAccumRef.current = 0;
    }, 260);

    if (nextMode) {
      wheelCooldownUntilRef.current = Date.now() + 550;
      wheelAccumRef.current = 0;
      onChangeMode(nextMode);
    }
  };

  const basePercent = mode === 'home' ? 0 : -50;
  const transformValue =
    isDraggingHorizontal && !prefersReducedMotion
      ? `translate3d(calc(${basePercent}% + ${dragOffsetPx}px), 0, 0)`
      : `translate3d(${basePercent}%, 0, 0)`;

  return (
    <div
      ref={viewportRef}
      data-testid="mode-deck-viewport"
      data-app-mode={mode}
      onScroll={(e) => {
        if (e.currentTarget.scrollLeft !== 0) {
          e.currentTarget.scrollLeft = 0;
        }
      }}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={() => {
        gestureRef.current = null;
        setIsDraggingHorizontal(false);
        setDragOffsetPx(0);
      }}
      onMouseDown={handleMouseDown}
      onWheel={handleWheel}
      className="relative w-full h-dvh overflow-clip"
    >
      {/* Subtle swipe direction feedback badge during horizontal drag */}
      {isDraggingHorizontal && Math.abs(dragOffsetPx) > 12 && (
        <div
          aria-live="polite"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-2rem)] px-4 py-2 rounded-full bg-slate-950/90 border border-sky-400/40 text-xs font-medium text-sky-300 shadow-lg flex items-center gap-2 pointer-events-none"
        >
          {mode === 'home' ? (
            <>
              <Sparkles className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
              <span>Release to open JARVIS AI</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </>
          ) : (
            <>
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Release to return Home</span>
            </>
          )}
        </div>
      )}

      <div
        data-testid="mode-deck-track"
        style={{
          transform: transformValue,
          transitionProperty: isDraggingHorizontal || prefersReducedMotion ? 'none' : 'transform',
          transitionDuration: isDraggingHorizontal || prefersReducedMotion ? '0ms' : '320ms',
          transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="w-[200%] h-full flex will-change-transform"
      >
        {/* Left Screen: Preserved JARVIS Home / Device Assistant */}
        <div
          ref={homePaneRef}
          data-testid="jarvis-home-screen"
          aria-hidden={mode !== 'home'}
          className="w-1/2 shrink-0 min-w-0 h-dvh overflow-y-auto overflow-x-hidden"
        >
          {homeScreen}
        </div>

        {/* Right Screen: JARVIS Personal AI */}
        <div
          ref={arenaPaneRef}
          data-testid="jarvis-ai-screen"
          aria-hidden={mode !== 'ai'}
          className="w-1/2 shrink-0 min-w-0 h-dvh overflow-y-auto overflow-x-hidden"
        >
          {aiScreen}
        </div>
      </div>
    </div>
  );
}
