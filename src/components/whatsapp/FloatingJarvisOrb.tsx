import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Mic, Send, X } from 'lucide-react';
import { DualModeMicButton } from './DualModeMicButton';

const EXAMPLE_COMMANDS = [
  'Rohit ko bhejo main 10 minute mein aa raha hoon',
  'Mere unread messages ka summary do',
  'Rohit ne last time kya kaha tha',
  'AR Camera kholo',
] as const;

interface FloatingJarvisOrbProps {
  onRunCommand: (commandText: string) => void;
  /** Optional Phase 07 hook for quick Camera / AR HUD launch inside the orb panel. */
  onOpenCameraMode?: (mode: 'standard' | 'ar') => void;
  /** Lift above the thread bottom composer bar when a conversation is open. */
  liftAboveComposer?: boolean;
}

/**
 * Subtle draggable floating corner JARVIS mic orb for natural Hinglish/English WhatsApp voice commands.
 */
export function FloatingJarvisOrb({
  onRunCommand,
  onOpenCameraMode,
  liftAboveComposer = true,
}: FloatingJarvisOrbProps) {
  const [open, setOpen] = useState(false);
  const [cmdText, setCmdText] = useState('');
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const inputRef = useRef<HTMLInputElement | null>(null);
  const didDragRef = useRef(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    baseX: number;
    baseY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const clampOffset = () => {
      const maxLeft = -(window.innerWidth - 76);
      const maxUp = -(window.innerHeight - 140);
      setOffset((prev) => ({
        x: Math.max(maxLeft, Math.min(0, prev.x)),
        y: Math.max(maxUp, Math.min(0, prev.y)),
      }));
    };
    window.addEventListener('resize', clampOffset);
    return () => window.removeEventListener('resize', clampOffset);
  }, []);

  const handlePointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    didDragRef.current = false;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      baseX: offset.x,
      baseY: offset.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.hypot(dx, dy) > 6) {
      d.moved = true;
      didDragRef.current = true;
    }
    const maxLeft = -(window.innerWidth - 76);
    const maxUp = -(window.innerHeight - 140);
    setOffset({
      x: Math.max(maxLeft, Math.min(0, d.baseX + dx)),
      y: Math.max(maxUp, Math.min(0, d.baseY + dy)),
    });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleClick = () => {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    setOpen((v) => !v);
  };

  const runAndClose = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setCmdText('');
    setOpen(false);
    onRunCommand(clean);
  };

  const node = (
    <div
      className={`fixed right-4 z-[85] flex flex-col items-end gap-2.5 pointer-events-none ${
        liftAboveComposer
          ? 'bottom-[max(6.5rem,calc(env(safe-area-inset-bottom)+6rem))] sm:bottom-[max(5.5rem,calc(env(safe-area-inset-bottom)+5rem))]'
          : 'bottom-[max(6.25rem,calc(env(safe-area-inset-bottom)+5.75rem))] sm:bottom-[max(5.25rem,calc(env(safe-area-inset-bottom)+4.75rem))]'
      }`}
      style={{
        transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
      }}
    >
      {open && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="JARVIS Voice Command"
          data-testid="jarvis-orb-panel"
          className="pointer-events-auto w-[min(19.5rem,calc(100vw-2rem))] rounded-2xl bg-[#111b21]/98 border border-[#22d3ee]/45 shadow-2xl p-3.5 space-y-2.5 wa-slide-up"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#22d3ee]">
              JARVIS Voice Command
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close voice command panel"
              className="w-7 h-7 rounded-full hover:bg-[#202c33] text-[#8696a0] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAndClose(cmdText);
            }}
            className="flex items-center gap-1.5"
          >
            <input
              ref={inputRef}
              type="text"
              data-testid="jarvis-orb-input"
              value={cmdText}
              onChange={(e) => setCmdText(e.target.value)}
              placeholder='Say or type "AR Camera kholo"...'
              aria-label="JARVIS voice command input"
              className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#202c33] border border-[#2a3942] focus:border-[#22d3ee] text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
            />
            <DualModeMicButton
              value={cmdText}
              onChangeValue={setCmdText}
              inputRef={inputRef}
              size="xs"
              variant="cyan"
              label="Dictate JARVIS command"
            />
            <button
              type="submit"
              data-testid="jarvis-orb-send"
              disabled={!cmdText.trim()}
              aria-label="Run command"
              className="w-8 h-8 rounded-lg bg-[#22d3ee] hover:bg-[#67e8f9] disabled:bg-[#202c33] disabled:text-[#8696a0] text-[#0b141a] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </form>

          <div className="space-y-1">
            {EXAMPLE_COMMANDS.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => runAndClose(example)}
                className="w-full text-left px-2.5 py-1.5 rounded-lg bg-[#202c33]/80 hover:bg-[#2a3942] text-[11px] text-[#e9edef]/90 transition-colors cursor-pointer truncate"
              >
                “{example}”
              </button>
            ))}
          </div>

          {onOpenCameraMode && (
            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-[#2a3942]">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenCameraMode('standard');
                }}
                className="py-1.5 px-2 rounded-lg bg-[#202c33] hover:bg-[#2a3942] text-[11px] font-medium text-[#e9edef] cursor-pointer"
              >
                Camera
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenCameraMode('ar');
                }}
                className="py-1.5 px-2 rounded-lg bg-[#0b141a] hover:bg-[#22d3ee]/15 border border-[#22d3ee]/45 text-[11px] font-semibold text-[#22d3ee] cursor-pointer"
              >
                AR HUD Cam
              </button>
            </div>
          )}
        </div>
      )}

      {/* Draggable Floating Cyan JARVIS Orb */}
      <button
        type="button"
        data-testid="jarvis-floating-orb"
        aria-label="Open JARVIS Voice Command Orb"
        aria-expanded={open}
        title="Drag to move · Tap for JARVIS voice commands"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onClick={handleClick}
        className="pointer-events-auto relative w-12 h-12 rounded-full bg-[#111b21] border-2 border-[#22d3ee] text-[#22d3ee] shadow-[0_0_24px_rgba(34,211,238,0.38)] flex items-center justify-center cursor-grab active:cursor-grabbing touch-none select-none hover:bg-[#202c33] hover:shadow-[0_0_30px_rgba(34,211,238,0.52)] transition-all"
      >
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full ring-2 ring-[#22d3ee]/25 pointer-events-none"
        />
        <Mic className="w-5 h-5" aria-hidden="true" />
      </button>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}
