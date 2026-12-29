import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  CheckCheck,
  Image as ImageIcon,
  Pause,
  Phone,
  Play,
  Send,
  Smile,
  Video,
  X,
} from 'lucide-react';
import {
  WA_EMOJIS,
  formatDuration,
  type WaMessage,
  type WaThreadRecord,
  type WaTickStatus,
} from '../../utils/whatsappMode';
import { DualModeMicButton } from './DualModeMicButton';

interface WhatsAppThreadViewProps {
  thread: WaThreadRecord;
  onBack: () => void;
  onSendText: (text: string) => void;
  onSendVoiceNote: (durationSec: number, waveform: number[]) => void;
  onOpenCamera: (mode?: 'standard' | 'ar') => void;
  onOpenAlbum: () => void;
  onStartCall: (mode: 'voice' | 'video') => void;
  onMarkViewOnceOpened?: (messageId: string) => void;
}

export function StatusTicks({ status }: { status?: WaTickStatus }) {
  if (!status) return null;
  if (status === 'sent') {
    return <Check className="w-3.5 h-3.5 text-[#8696a0] shrink-0" aria-label="Sent" />;
  }
  return (
    <CheckCheck
      className={`w-3.5 h-3.5 shrink-0 ${
        status === 'read' ? 'text-[#53bdeb]' : 'text-[#8696a0]'
      }`}
      aria-label={status === 'read' ? 'Read' : 'Delivered'}
    />
  );
}

function VoiceNoteBubble({
  message,
  isMe,
}: {
  message: WaMessage;
  isMe: boolean;
}) {
  const duration = Math.max(1, message.voiceDurationSec ?? 6);
  const bars = message.waveform?.length
    ? message.waveform
    : [0.3, 0.5, 0.8, 0.6, 0.9, 0.5, 0.7, 0.4, 0.85, 0.6, 0.4, 0.75, 0.5, 0.35, 0.65, 0.8, 0.45, 0.3];
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (!playing) return;
    const stepMs = 100;
    const id = setInterval(() => {
      setProgress((prev) => {
        const next = prev + stepMs / (duration * 1000);
        if (next >= 1) {
          setPlaying(false);
          return 0;
        }
        return next;
      });
    }, stepMs);
    return () => clearInterval(id);
  }, [playing, duration]);

  return (
    <div className="flex items-center gap-2.5 min-w-[205px] max-w-[250px] py-0.5">
      <button
        type="button"
        onClick={() => setPlaying((p) => !p)}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
          isMe
            ? 'bg-[#00a884] text-[#0b141a]'
            : 'bg-[#00a884]/20 text-[#25d366]'
        }`}
      >
        {playing ? (
          <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
        ) : (
          <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
        )}
      </button>

      <div className="flex-1 min-w-0 space-y-1">
        <div
          className="flex items-end gap-[2px] h-6 cursor-pointer"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            setProgress(ratio);
          }}
        >
          {bars.map((amp, idx) => {
            const active = idx / bars.length <= progress;
            return (
              <span
                key={idx}
                className={`flex-1 rounded-full transition-colors ${
                  active
                    ? isMe
                      ? 'bg-[#53bdeb]'
                      : 'bg-[#25d366]'
                    : isMe
                      ? 'bg-[#e9edef]/35'
                      : 'bg-[#8696a0]/45'
                }`}
                style={{ height: `${Math.max(4, Math.round(amp * 22))}px` }}
              />
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[#d1d7db]/80">
          <span>{playing ? formatDuration(progress * duration) : formatDuration(duration)}</span>
        </div>
      </div>
    </div>
  );
}

/**
 * Native WhatsApp-style conversation view (slide-in on mobile, split-pane on desktop).
 */
export function WhatsAppThreadView({
  thread,
  onBack,
  onSendText,
  onSendVoiceNote,
  onOpenCamera,
  onOpenAlbum,
  onStartCall,
  onMarkViewOnceOpened,
}: WhatsAppThreadViewProps) {
  const [draft, setDraft] = useState('');
  const [showEmojis, setShowEmojis] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [thread.id, thread.messages.length]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    onSendText(clean);
    setDraft('');
    setShowEmojis(false);
  };

  return (
    <div
      data-testid="wa-thread-view"
      className="flex flex-col h-full w-full min-w-0 bg-[#0b141a] overflow-hidden wa-slide-in-right"
    >
      {/* Top Thread Header */}
      <header className="flex items-center justify-between gap-2 px-2.5 sm:px-3.5 py-2.5 bg-[#202c33] border-b border-[#2a3942] shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            data-testid="wa-thread-back-btn"
            onClick={onBack}
            aria-label="Back to chats"
            className="w-9 h-9 rounded-full hover:bg-[#2a3942] text-[#e9edef] flex items-center justify-center shrink-0 cursor-pointer lg:hidden"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <div
            className="w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0"
            style={{ backgroundColor: thread.avatarBg }}
          >
            {thread.initials}
          </div>

          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-[#e9edef] truncate leading-tight">
              {thread.contactName}
            </h2>
            <p className="text-[11px] text-[#8696a0] truncate leading-tight">
              {thread.onlineStatus}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onStartCall('video')}
            aria-label={`Video call ${thread.contactName}`}
            className="w-9 h-9 rounded-full hover:bg-[#2a3942] text-[#e9edef] flex items-center justify-center cursor-pointer"
          >
            <Video className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onStartCall('voice')}
            aria-label={`Voice call ${thread.contactName}`}
            className="w-9 h-9 rounded-full hover:bg-[#2a3942] text-[#e9edef] flex items-center justify-center cursor-pointer"
          >
            <Phone className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onOpenCamera('ar')}
            aria-label="Open AR Camera"
            title="AR Camera"
            className="w-9 h-9 rounded-full hover:bg-[#2a3942] text-[#22d3ee] flex items-center justify-center cursor-pointer"
          >
            <Camera className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Doodle Wallpaper Conversation Scroll Area */}
      <div className="wa-doodle-bg flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-3 sm:px-5 py-3 space-y-2.5">
        {/* Date Separator */}
        <div className="flex justify-center py-1">
          <span className="px-3 py-1 rounded-lg bg-[#182229]/95 text-[11px] font-medium text-[#8696a0] shadow-xs">
            Today
          </span>
        </div>

        {thread.messages.length === 0 ? (
          <div className="flex justify-center pt-10">
            <p className="text-xs text-[#8696a0] bg-[#182229]/90 px-4 py-2 rounded-xl text-center">
              Send a message, voice note, or photo to {thread.contactName}.
            </p>
          </div>
        ) : (
          thread.messages.map((msg) => {
            const isMe = msg.sender === 'me';
            return (
              <div
                key={msg.id}
                className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`relative max-w-[85%] sm:max-w-[72%] rounded-xl px-2.5 py-1.5 shadow-sm min-w-0 ${
                    isMe
                      ? 'bg-[#005c4b] text-[#e9edef] rounded-tr-none'
                      : 'bg-[#202c33] text-[#e9edef] rounded-tl-none'
                  }`}
                >
                  {/* Authentic CSS Speech Bubble Tail */}
                  <span
                    aria-hidden="true"
                    className={`absolute top-0 w-2.5 h-2.5 ${
                      isMe
                        ? '-right-1.5 bg-[#005c4b] [clip-path:polygon(0_0,100%_0,0_100%)]'
                        : '-left-1.5 bg-[#202c33] [clip-path:polygon(0_0,100%_0,100%_100%)]'
                    }`}
                  />

                  {!isMe && msg.senderName && thread.kind === 'group' && (
                    <p className="text-[11px] font-semibold text-[#25d366] mb-0.5">
                      {msg.senderName}
                    </p>
                  )}

                  {msg.type === 'text' && (
                    <p className="text-[13.5px] leading-snug whitespace-pre-wrap break-words pr-12">
                      {msg.text}
                    </p>
                  )}

                  {msg.type === 'voice' && (
                    <VoiceNoteBubble message={msg} isMe={isMe} />
                  )}

                  {msg.type === 'media' && msg.mediaItems && (
                    <div className="space-y-1.5 pb-1">
                      {msg.viewOnce ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (!msg.viewed) {
                              setLightboxUrl(msg.mediaItems![0].url);
                              onMarkViewOnceOpened?.(msg.id);
                            }
                          }}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg bg-black/25 text-xs font-medium text-[#e9edef] cursor-pointer"
                        >
                          <span className="w-5 h-5 rounded-full border border-dashed border-[#00a884] text-[#00a884] flex items-center justify-center text-[10px] font-bold">
                            1
                          </span>
                          <span>{msg.viewed ? 'Opened' : 'View once photo'}</span>
                        </button>
                      ) : (
                        <div
                          className={`grid gap-1 ${
                            msg.mediaItems.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                          }`}
                        >
                          {msg.mediaItems.slice(0, 4).map((media) => (
                            <button
                              key={media.id}
                              type="button"
                              onClick={() => setLightboxUrl(media.url)}
                              className="relative rounded-lg overflow-hidden bg-black/30 cursor-pointer block"
                            >
                              <img
                                src={media.url}
                                alt={media.title}
                                referrerPolicy="no-referrer"
                                className="w-full max-h-56 object-cover"
                              />
                              {msg.isHd && (
                                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/65 text-[9px] font-semibold text-white">
                                  HD
                                </span>
                              )}
                              {media.isArCapture && (
                                <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-[#0b141a]/80 text-[9px] font-mono text-[#22d3ee]">
                                  AR
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                      {msg.caption && (
                        <p className="text-[13px] leading-snug break-words px-0.5">
                          {msg.caption}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Timestamp + Blue Double Read Ticks */}
                  <div className="flex items-center justify-end gap-1 -mt-0.5 text-[10px] text-[#e9edef]/65 tabular-nums">
                    <span>{msg.timeLabel}</span>
                    {isMe && <StatusTicks status={msg.status ?? 'read'} />}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Emoji Picker Strip */}
      {showEmojis && (
        <div
          role="region"
          aria-label="Emoji picker"
          className="bg-[#202c33] border-t border-[#2a3942] px-3 py-2 grid grid-cols-8 gap-1 shrink-0"
        >
          {WA_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => setDraft((d) => `${d}${emoji}`)}
              className="h-9 rounded-lg hover:bg-[#2a3942] text-lg flex items-center justify-center cursor-pointer"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* Bottom Thread Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 px-2.5 pt-2 pb-[max(0.6rem,env(safe-area-inset-bottom))] bg-[#111b21] border-t border-[#2a3942] shrink-0"
      >
        <div className="flex-1 min-w-0 flex items-center gap-1 bg-[#2a3942] rounded-full px-2 py-1">
          <button
            type="button"
            onClick={() => setShowEmojis((v) => !v)}
            aria-label="Toggle emoji picker"
            aria-pressed={showEmojis}
            className="w-8 h-8 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-[#e9edef] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Smile className="w-5 h-5" aria-hidden="true" />
          </button>

          <input
            ref={inputRef}
            type="text"
            data-testid="wa-thread-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Message"
            aria-label={`Message ${thread.contactName}`}
            className="flex-1 min-w-0 bg-transparent text-sm text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none py-1.5"
          />

          <button
            type="button"
            data-testid="wa-thread-album-btn"
            onClick={onOpenAlbum}
            aria-label="Open media album"
            className="w-8 h-8 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-[#e9edef] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ImageIcon className="w-4.5 h-4.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="wa-thread-camera-btn"
            onClick={() => onOpenCamera('standard')}
            aria-label="Open camera"
            className="w-8 h-8 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-[#e9edef] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Camera className="w-4.5 h-4.5" aria-hidden="true" />
          </button>
        </div>

        {/* Dual-Mode Mic OR Send Button */}
        {draft.trim().length > 0 ? (
          <button
            type="submit"
            data-testid="wa-thread-send-btn"
            aria-label="Send message"
            className="w-11 h-11 rounded-full bg-[#00a884] hover:bg-[#25d366] text-[#0b141a] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <Send className="w-5 h-5" aria-hidden="true" />
          </button>
        ) : (
          <DualModeMicButton
            value={draft}
            onChangeValue={setDraft}
            onVoiceNoteReady={onSendVoiceNote}
            inputRef={inputRef}
            size="round"
            variant="whatsapp"
            label="Tap to dictate or hold for voice note"
            testId="wa-thread-mic-btn"
          />
        )}
      </form>

      {/* Media Lightbox */}
      {lightboxUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Media preview"
          className="fixed inset-0 z-[100] bg-black/92 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            aria-label="Close media preview"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
          <img
            src={lightboxUrl}
            alt="Full media view"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[88dvh] rounded-xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
