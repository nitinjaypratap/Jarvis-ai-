import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Send, X } from 'lucide-react';
import type { WaMediaItem, WaThreadRecord } from '../../utils/whatsappMode';
import { DualModeMicButton } from './DualModeMicButton';

interface MediaSendPreviewModalProps {
  open: boolean;
  items: readonly WaMediaItem[];
  threads: readonly WaThreadRecord[];
  initialThreadId: string | null;
  onClose: () => void;
  onSend: (payload: {
    threadId: string;
    items: WaMediaItem[];
    caption: string;
    isHd: boolean;
    viewOnce: boolean;
  }) => void;
}

/**
 * WhatsApp Send Preview screen opened immediately after Camera capture or Album selection.
 * Includes Recipient selector, Caption box (Type + Mic), HD quality toggle, View Once (1) toggle, and 1-tap Send.
 */
export function MediaSendPreviewModal({
  open,
  items,
  threads,
  initialThreadId,
  onClose,
  onSend,
}: MediaSendPreviewModalProps) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [recipientThreadId, setRecipientThreadId] = useState(
    initialThreadId || threads[0]?.id || '',
  );
  const [caption, setCaption] = useState('');
  const [isHd, setIsHd] = useState(false);
  const [viewOnce, setViewOnce] = useState(false);
  const captionRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setActiveIdx(0);
      setCaption('');
      setIsHd(false);
      setViewOnce(false);
      setRecipientThreadId(initialThreadId || threads[0]?.id || '');
    }
  }, [open, initialThreadId, threads]);

  if (!open || items.length === 0) return null;

  const activeItem = items[Math.min(activeIdx, items.length - 1)];

  const handleConfirmSend = () => {
    if (!recipientThreadId) return;
    onSend({
      threadId: recipientThreadId,
      items: [...items],
      caption: caption.trim(),
      isHd,
      viewOnce,
    });
  };

  const node = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Send Media Preview"
      data-testid="wa-media-preview-modal"
      className="fixed inset-0 z-[98] w-full max-w-[100vw] h-[100dvh] bg-[#0b141a] flex flex-col overflow-hidden"
    >
      {/* Top Preview Toolbar */}
      <header className="flex items-center justify-between gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2.5 bg-[#111b21] border-b border-[#2a3942] shrink-0">
        <button
          type="button"
          onClick={onClose}
          aria-label="Cancel media send"
          className="w-10 h-10 rounded-full hover:bg-[#202c33] text-[#e9edef] flex items-center justify-center shrink-0 cursor-pointer"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="wa-preview-hd-toggle"
            onClick={() => setIsHd((v) => !v)}
            aria-pressed={isHd}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer transition-colors ${
              isHd
                ? 'bg-[#22d3ee] text-[#0b141a] border-[#22d3ee]'
                : 'bg-[#202c33] text-[#e9edef] border-[#2a3942]'
            }`}
          >
            HD
          </button>
          <button
            type="button"
            data-testid="wa-preview-viewonce-toggle"
            onClick={() => setViewOnce((v) => !v)}
            aria-pressed={viewOnce}
            title="View Once"
            aria-label="Toggle View Once"
            className={`w-8 h-8 rounded-full text-xs font-bold border flex items-center justify-center cursor-pointer transition-colors ${
              viewOnce
                ? 'bg-[#00a884] text-[#0b141a] border-[#00a884]'
                : 'bg-[#202c33] text-[#e9edef] border-[#2a3942]'
            }`}
          >
            1
          </button>
        </div>
      </header>

      {/* Main Media Preview */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center bg-black p-3 overflow-hidden">
        <img
          src={activeItem.url}
          alt={activeItem.title}
          referrerPolicy="no-referrer"
          className="max-w-full max-h-full rounded-xl object-contain"
        />
        {activeItem.isArCapture && (
          <span className="absolute top-4 left-4 px-2 py-0.5 rounded bg-[#0b141a]/80 border border-[#22d3ee]/45 text-[11px] font-mono text-[#22d3ee]">
            AR Capture
          </span>
        )}
        {viewOnce && (
          <span className="absolute top-4 right-4 px-2 py-0.5 rounded bg-[#00a884] text-[11px] font-semibold text-[#0b141a]">
            View Once
          </span>
        )}
      </div>

      {/* Multi-select Thumbnail Strip */}
      {items.length > 1 && (
        <div className="flex items-center gap-2 px-4 py-2 bg-[#111b21] border-t border-[#2a3942] overflow-x-auto shrink-0">
          {items.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveIdx(idx)}
              className={`relative w-12 h-12 rounded-lg overflow-hidden shrink-0 cursor-pointer ${
                idx === activeIdx ? 'ring-2 ring-[#25d366]' : 'opacity-60 hover:opacity-100'
              }`}
            >
              <img
                src={item.url}
                alt={item.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </button>
          ))}
        </div>
      )}

      {/* Bottom Recipient + Caption + Send Controls */}
      <footer className="bg-[#111b21] border-t border-[#2a3942] px-3 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-2.5 shrink-0">
        <div className="flex items-center gap-2 max-w-2xl mx-auto">
          <label htmlFor="wa-preview-recipient" className="text-xs text-[#8696a0] shrink-0">
            To
          </label>
          <div className="relative flex-1 min-w-0">
            <select
              id="wa-preview-recipient"
              data-testid="wa-preview-recipient-select"
              value={recipientThreadId}
              onChange={(e) => setRecipientThreadId(e.target.value)}
              className="w-full appearance-none pl-3 pr-8 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs font-medium text-[#e9edef] focus:outline-none focus:border-[#00a884] cursor-pointer"
            >
              {threads.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.contactName}
                  {t.kind === 'group' ? ' (Group)' : ''}
                </option>
              ))}
            </select>
            <ChevronDown
              className="w-3.5 h-3.5 text-[#8696a0] pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 max-w-2xl mx-auto">
          <div className="flex-1 min-w-0 flex items-center gap-1.5 bg-[#202c33] border border-[#2a3942] rounded-full px-3 py-1.5">
            <input
              ref={captionRef}
              type="text"
              data-testid="wa-preview-caption-input"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Add a caption..."
              aria-label="Media caption"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleConfirmSend();
                }
              }}
              className="flex-1 min-w-0 bg-transparent text-sm text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
            />
            <DualModeMicButton
              value={caption}
              onChangeValue={setCaption}
              inputRef={captionRef}
              size="xs"
              variant="subtle"
              label="Dictate media caption"
            />
          </div>

          <button
            type="button"
            data-testid="wa-preview-send-btn"
            onClick={handleConfirmSend}
            aria-label="Send media"
            className="w-11 h-11 rounded-full bg-[#00a884] hover:bg-[#25d366] text-[#0b141a] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <Send className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </footer>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}
