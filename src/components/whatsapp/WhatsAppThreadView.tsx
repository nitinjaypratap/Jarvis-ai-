import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Clock,
  Image as ImageIcon,
  MoreVertical,
  Pause,
  Phone,
  Play,
  Search,
  Send,
  Shield,
  ShieldOff,
  Smile,
  Users,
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
import {
  findInThreadMatchIds,
  getGroupSenderColor,
  getNextPlaybackSpeed,
  getStatusTickMeta,
  groupMessagesByDate,
  stepSearchMatchIndex,
  suggestContextQuickReplies,
  type VoicePlaybackSpeed,
} from '../../utils/whatsappThread';
import { DualModeMicButton } from './DualModeMicButton';

interface WhatsAppThreadViewProps {
  thread: WaThreadRecord;
  isExcludedFromMemory?: boolean;
  onToggleExcludeFromMemory?: () => void;
  onBack: () => void;
  onSendText: (text: string) => void;
  onSendVoiceNote: (durationSec: number, waveform: number[], audioUrl?: string) => void;
  onOpenCamera: (mode?: 'standard' | 'ar') => void;
  onOpenAlbum: () => void;
  onStartCall: (mode: 'voice' | 'video') => void;
  onMarkViewOnceOpened?: (messageId: string) => void;
}

/**
 * Honest WhatsApp status tick component:
 * - queued: clock icon during 3-second Undo send window
 * - sent: single grey tick (sent / draft)
 * - delivered: double grey tick
 * - read: double blue tick (#53bdeb) ONLY when genuinely marked read
 */
export function StatusTicks({ status }: { status?: WaTickStatus }) {
  const meta = getStatusTickMeta(status);
  if (meta.kind === 'clock') {
    return (
      <Clock
        className={`w-3 h-3 shrink-0 ${meta.colorClass}`}
        aria-label={meta.label}
        data-status="queued"
      />
    );
  }
  if (meta.kind === 'single') {
    return (
      <Check
        className={`w-3.5 h-3.5 shrink-0 ${meta.colorClass}`}
        aria-label={meta.label}
        data-status="sent"
      />
    );
  }
  return (
    <CheckCheck
      className={`w-3.5 h-3.5 shrink-0 ${meta.colorClass}`}
      aria-label={meta.label}
      data-status={meta.status}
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
  const [speed, setSpeed] = useState<VoicePlaybackSpeed>(1);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Sync HTMLAudioElement playback when a real audio URL/Blob is attached
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    if (!message.audioUrl) return;
    const audio = new Audio(message.audioUrl);
    audio.playbackRate = speed;
    audioRef.current = audio;

    const handleTime = () => {
      if (audio.duration && Number.isFinite(audio.duration)) {
        setProgress(Math.min(1, audio.currentTime / audio.duration));
      }
    };
    const handleEnd = () => {
      setPlaying(false);
      setProgress(0);
    };
    audio.addEventListener('timeupdate', handleTime);
    audio.addEventListener('ended', handleEnd);
    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', handleTime);
      audio.removeEventListener('ended', handleEnd);
      audioRef.current = null;
    };
  }, [message.audioUrl]);

  // Smooth timer fallback for waveform-only voice notes (no Blob URL attached)
  useEffect(() => {
    if (!playing || message.audioUrl) return;
    const stepMs = 100;
    const id = setInterval(() => {
      setProgress((prev) => {
        const next = prev + (stepMs * speed) / (duration * 1000);
        if (next >= 1) {
          setPlaying(false);
          return 0;
        }
        return next;
      });
    }, stepMs);
    return () => clearInterval(id);
  }, [playing, duration, speed, message.audioUrl]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (audio) {
      if (playing) {
        audio.pause();
        setPlaying(false);
      } else {
        audio.playbackRate = speed;
        audio
          .play()
          .then(() => setPlaying(true))
          .catch(() => setPlaying(false));
      }
      return;
    }
    setPlaying((p) => !p);
  };

  const handleScrub = (ratio: number) => {
    const clamped = Math.min(1, Math.max(0, ratio));
    setProgress(clamped);
    const audio = audioRef.current;
    if (audio && audio.duration && Number.isFinite(audio.duration)) {
      audio.currentTime = clamped * audio.duration;
    }
  };

  const cycleSpeed = () => {
    setSpeed((curr) => getNextPlaybackSpeed(curr));
  };

  return (
    <div className="flex items-center gap-2 min-w-[215px] max-w-[265px] py-0.5">
      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
          isMe ? 'bg-[#00a884] text-[#0b141a]' : 'bg-[#00a884]/20 text-[#25d366]'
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
          role="slider"
          tabIndex={0}
          aria-label="Voice note progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          className="flex items-end gap-[2px] h-6 cursor-pointer"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            handleScrub((e.clientX - rect.left) / rect.width);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') handleScrub(progress + 0.1);
            if (e.key === 'ArrowLeft') handleScrub(progress - 0.1);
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
        <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-[#d1d7db]/80">
          <span>{playing ? formatDuration(progress * duration) : formatDuration(duration)}</span>
          <button
            type="button"
            data-testid={`wa-voice-speed-${message.id}`}
            onClick={cycleSpeed}
            aria-label={`Playback speed ${speed}x, tap to change`}
            className="px-1.5 py-0.5 rounded-full bg-black/25 hover:bg-black/40 text-[9px] font-semibold text-[#e9edef] cursor-pointer"
          >
            {speed}x
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Phase 06 — Native WhatsApp-style conversation view.
 * Slide-in on mobile portrait, split-pane on desktop (lg:).
 */
export function WhatsAppThreadView({
  thread,
  isExcludedFromMemory = false,
  onToggleExcludeFromMemory,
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
  const [showMenu, setShowMenu] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [lightboxMedia, setLightboxMedia] = useState<{ url: string; caption?: string } | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const bubbleRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Auto-grow composer textarea cleanly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(112, Math.max(34, el.scrollHeight))}px`;
  }, [draft]);

  // Close overflow menu on outside click
  useEffect(() => {
    if (!showMenu) return;
    const onDocClick = (ev: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(ev.target as Node)) {
        setShowMenu(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [showMenu]);

  // Reset transient state when switching threads
  useEffect(() => {
    setShowMenu(false);
    setSearchOpen(false);
    setSearchQuery('');
    setActiveMatchIdx(0);
    setShowEmojis(false);
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [thread.id]);

  // Auto-scroll to latest message when new message arrives (unless actively searching)
  useEffect(() => {
    if (!searchOpen) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [thread.messages.length, searchOpen]);

  const dateSections = useMemo(
    () => groupMessagesByDate(thread.messages),
    [thread.messages],
  );

  const matchIds = useMemo(
    () => (searchOpen ? findInThreadMatchIds(thread.messages, searchQuery) : []),
    [searchOpen, thread.messages, searchQuery],
  );
  const matchIdSet = useMemo(() => new Set(matchIds), [matchIds]);
  const activeMatchId = matchIds.length > 0 ? matchIds[Math.min(activeMatchIdx, matchIds.length - 1)] : null;

  useEffect(() => {
    setActiveMatchIdx(0);
  }, [searchQuery]);

  useEffect(() => {
    if (activeMatchId && bubbleRefs.current[activeMatchId]) {
      bubbleRefs.current[activeMatchId]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeMatchId]);

  const contextReplies = useMemo(
    () => suggestContextQuickReplies(thread.messages),
    [thread.messages],
  );

  const honestStatusLine = useMemo(() => {
    if (isExcludedFromMemory) return 'Privacy Shield active · hidden from JARVIS';
    if (thread.kind === 'group') {
      const count = thread.groupMembers?.length;
      return count ? `${count} members · ${thread.onlineStatus}` : thread.onlineStatus;
    }
    return thread.onlineStatus || 'Draft mode';
  }, [isExcludedFromMemory, thread.kind, thread.groupMembers, thread.onlineStatus]);

  const handleSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    onSendText(clean);
    setDraft('');
    setShowEmojis(false);
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleStepMatch = (dir: 'prev' | 'next') => {
    if (matchIds.length === 0) return;
    setActiveMatchIdx((curr) => stepSearchMatchIndex(curr, matchIds.length, dir));
  };

  return (
    <div
      data-testid="wa-thread-view"
      className="flex flex-col h-full w-full min-w-0 bg-[#0b141a] overflow-hidden wa-slide-in-right"
    >
      {/* ── Top Thread Header ──────────────────────────────────────── */}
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
            {thread.kind === 'group' ? (
              <Users className="w-5 h-5" aria-hidden="true" />
            ) : (
              thread.initials
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <h2 className="text-sm font-semibold text-[#e9edef] truncate leading-tight">
                {thread.contactName}
              </h2>
              {isExcludedFromMemory && (
                <Shield
                  className="w-3.5 h-3.5 text-[#00a884] shrink-0"
                  aria-label="Excluded from JARVIS Memory"
                />
              )}
            </div>
            <p
              className={`text-[11px] truncate leading-tight ${
                isExcludedFromMemory ? 'text-[#00a884]' : 'text-[#8696a0]'
              }`}
            >
              {honestStatusLine}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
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
            data-testid="wa-thread-search-toggle"
            onClick={() => {
              setSearchOpen((v) => {
                const next = !v;
                if (next) setTimeout(() => searchInputRef.current?.focus(), 40);
                else setSearchQuery('');
                return next;
              });
            }}
            aria-label="Search in conversation"
            aria-pressed={searchOpen}
            className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ${
              searchOpen
                ? 'bg-[#00a884]/20 text-[#25d366]'
                : 'hover:bg-[#2a3942] text-[#e9edef]'
            }`}
          >
            <Search className="w-4 h-4" aria-hidden="true" />
          </button>

          {/* Overflow Menu with Phase 01 Per-Chat Privacy Shield Toggle */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              data-testid="wa-thread-menu-btn"
              onClick={() => setShowMenu((v) => !v)}
              aria-label="Chat options"
              aria-expanded={showMenu}
              className="w-9 h-9 rounded-full hover:bg-[#2a3942] text-[#e9edef] flex items-center justify-center cursor-pointer"
            >
              <MoreVertical className="w-4 h-4" aria-hidden="true" />
            </button>

            {showMenu && (
              <div
                role="menu"
                data-testid="wa-thread-overflow-menu"
                className="absolute right-0 top-11 z-40 w-64 max-w-[calc(100vw-2rem)] rounded-xl bg-[#202c33] border border-[#2a3942] shadow-2xl py-1.5"
              >
                {onToggleExcludeFromMemory && (
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={isExcludedFromMemory}
                    data-testid="wa-thread-privacy-toggle"
                    onClick={() => {
                      onToggleExcludeFromMemory();
                      setShowMenu(false);
                    }}
                    className="w-full px-3 py-2.5 flex items-start gap-2.5 text-left hover:bg-[#2a3942] cursor-pointer"
                  >
                    {isExcludedFromMemory ? (
                      <ShieldOff className="w-4 h-4 text-[#00a884] shrink-0 mt-0.5" aria-hidden="true" />
                    ) : (
                      <Shield className="w-4 h-4 text-[#22d3ee] shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#e9edef]">
                        {isExcludedFromMemory
                          ? 'Remove from Privacy Shield'
                          : 'Exclude from JARVIS Memory'}
                      </p>
                      <p className="text-[10px] text-[#8696a0]">
                        {isExcludedFromMemory
                          ? 'Allow notifications & summaries again'
                          : 'Hide chat from summaries & native alerts'}
                      </p>
                    </div>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowMenu(false);
                    onOpenCamera('ar');
                  }}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-left text-xs text-[#e9edef] hover:bg-[#2a3942] cursor-pointer"
                >
                  <Camera className="w-4 h-4 text-[#22d3ee] shrink-0" aria-hidden="true" />
                  <span>Open AR HUD Camera</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowMenu(false);
                    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
                  }}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-left text-xs text-[#e9edef] hover:bg-[#2a3942] cursor-pointer"
                >
                  <ChevronDown className="w-4 h-4 text-[#8696a0] shrink-0" aria-hidden="true" />
                  <span>Jump to latest</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ── Collapsible In-Thread Search Bar (Typing + Dual-Mode Mic) ── */}
      {searchOpen && (
        <div
          data-testid="wa-thread-search-bar"
          className="flex items-center gap-1.5 px-3 py-2 bg-[#111b21] border-b border-[#2a3942] shrink-0"
        >
          <div className="flex-1 min-w-0 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#202c33]">
            <Search className="w-3.5 h-3.5 text-[#8696a0] shrink-0" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              data-testid="wa-thread-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search text, photo, voice, date…"
              aria-label="Search messages in this chat"
              className="flex-1 min-w-0 bg-transparent text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none py-0.5"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search query"
                className="text-[#8696a0] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <DualModeMicButton
            value={searchQuery}
            onChangeValue={setSearchQuery}
            inputRef={searchInputRef}
            size="xs"
            variant="subtle"
            label="Voice search messages"
          />

          {searchQuery.trim() && (
            <div className="flex items-center gap-0.5 shrink-0">
              <span
                data-testid="wa-thread-search-count"
                className="text-[10px] font-mono tabular-nums text-[#8696a0] px-1"
              >
                {matchIds.length === 0 ? '0' : `${activeMatchIdx + 1}/${matchIds.length}`}
              </span>
              <button
                type="button"
                data-testid="wa-thread-search-prev"
                disabled={matchIds.length === 0}
                onClick={() => handleStepMatch('prev')}
                aria-label="Previous match"
                className="w-7 h-7 rounded-full hover:bg-[#202c33] disabled:opacity-35 text-[#e9edef] flex items-center justify-center cursor-pointer"
              >
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="wa-thread-search-next"
                disabled={matchIds.length === 0}
                onClick={() => handleStepMatch('next')}
                aria-label="Next match"
                className="w-7 h-7 rounded-full hover:bg-[#202c33] disabled:opacity-35 text-[#e9edef] flex items-center justify-center cursor-pointer"
              >
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery('');
            }}
            aria-label="Close in-thread search"
            className="w-7 h-7 rounded-full hover:bg-[#202c33] text-[#8696a0] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* ── Doodle Wallpaper Conversation Scroll Area ───────────────── */}
      <div className="wa-doodle-bg flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-3 sm:px-5 py-3">
        {dateSections.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 pt-10">
            <span className="px-3 py-1 rounded-lg bg-[#182229]/95 text-[11px] font-medium text-[#8696a0]">
              Today
            </span>
            <p className="text-xs text-[#8696a0] bg-[#182229]/90 px-4 py-2 rounded-xl text-center">
              Send a message, voice note, or photo to {thread.contactName}.
            </p>
          </div>
        ) : (
          dateSections.map((section) => (
            <div key={section.key} className="space-y-0.5 mb-3">
              {/* Sticky Date Separator Pill */}
              <div className="sticky top-1 z-10 flex justify-center py-1.5 pointer-events-none">
                <span
                  data-testid={`wa-date-separator-${section.key}`}
                  className="px-3 py-1 rounded-lg bg-[#182229]/95 border border-[#2a3942]/60 text-[11px] font-medium text-[#8696a0] shadow-sm"
                >
                  {section.label}
                </span>
              </div>

              {section.items.map(({ message: msg, isFirstInGroup }) => {
                const isMe = msg.sender === 'me';
                const isMatched = matchIdSet.has(msg.id);
                const isActiveMatch = activeMatchId === msg.id;

                if (msg.type === 'system') {
                  return (
                    <div key={msg.id} className="flex justify-center py-1.5">
                      <span className="px-3 py-1 rounded-lg bg-[#182229]/90 text-[11px] text-[#8696a0] text-center max-w-[85%]">
                        {msg.text}
                      </span>
                    </div>
                  );
                }

                return (
                  <div
                    key={msg.id}
                    ref={(el) => {
                      bubbleRefs.current[msg.id] = el;
                    }}
                    data-testid={`wa-msg-bubble-${msg.id}`}
                    className={`flex ${isMe ? 'justify-end' : 'justify-start'} ${
                      isFirstInGroup ? 'mt-2.5' : 'mt-0.5'
                    }`}
                  >
                    <div
                      className={`relative max-w-[85%] sm:max-w-[72%] rounded-xl px-2.5 py-1.5 shadow-sm min-w-0 transition-shadow ${
                        isMe
                          ? `bg-[#005c4b] text-[#e9edef] ${isFirstInGroup ? 'rounded-tr-none' : ''}`
                          : `bg-[#202c33] text-[#e9edef] ${isFirstInGroup ? 'rounded-tl-none' : ''}`
                      } ${
                        isActiveMatch
                          ? 'ring-2 ring-[#22d3ee] shadow-[0_0_16px_rgba(34,211,238,0.28)]'
                          : isMatched
                            ? 'ring-1 ring-[#25d366]/70'
                            : ''
                      }`}
                    >
                      {/* Authentic CSS Speech Bubble Tail ONLY on first message of a sender run */}
                      {isFirstInGroup && (
                        <span
                          aria-hidden="true"
                          className={`absolute top-0 w-2.5 h-2.5 ${
                            isMe
                              ? '-right-1.5 bg-[#005c4b] [clip-path:polygon(0_0,100%_0,0_100%)]'
                              : '-left-1.5 bg-[#202c33] [clip-path:polygon(0_0,100%_0,100%_100%)]'
                          }`}
                        />
                      )}

                      {!isMe && isFirstInGroup && msg.senderName && thread.kind === 'group' && (
                        <p
                          className="text-[11px] font-semibold mb-0.5"
                          style={{ color: getGroupSenderColor(msg.senderName) }}
                        >
                          {msg.senderName}
                        </p>
                      )}

                      {msg.type === 'text' && (
                        <p className="text-[13.5px] leading-snug whitespace-pre-wrap break-words pr-12">
                          {msg.text}
                        </p>
                      )}

                      {msg.type === 'voice' && <VoiceNoteBubble message={msg} isMe={isMe} />}

                      {msg.type === 'media' && msg.mediaItems && (
                        <div className="space-y-1.5 pb-1">
                          {msg.viewOnce ? (
                            <button
                              type="button"
                              onClick={() => {
                                if (!msg.viewed) {
                                  setLightboxMedia({
                                    url: msg.mediaItems![0].url,
                                    caption: msg.caption,
                                  });
                                  onMarkViewOnceOpened?.(msg.id);
                                }
                              }}
                              className="flex items-center gap-2 px-3 py-2 rounded-lg bg-black/25 hover:bg-black/35 text-xs font-medium text-[#e9edef] cursor-pointer"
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
                                  onClick={() =>
                                    setLightboxMedia({
                                      url: media.url,
                                      caption: msg.caption || media.title,
                                    })
                                  }
                                  className="relative rounded-lg overflow-hidden bg-black/30 cursor-pointer block"
                                >
                                  <img
                                    src={media.url}
                                    alt={media.title}
                                    referrerPolicy="no-referrer"
                                    className="w-full max-h-56 object-cover"
                                  />
                                  {msg.isHd && (
                                    <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[9px] font-semibold text-white">
                                      HD
                                    </span>
                                  )}
                                  {media.isArCapture && (
                                    <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-[#0b141a]/85 border border-[#22d3ee]/45 text-[9px] font-mono text-[#22d3ee]">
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

                      {/* Timestamp + Honest Status Indicator (never fakes 'read') */}
                      <div className="flex items-center justify-end gap-1 -mt-0.5 text-[10px] text-[#e9edef]/65 tabular-nums">
                        <span>{msg.timeLabel}</span>
                        {isMe && <StatusTicks status={msg.status ?? 'sent'} />}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* ── Context-Aware Smart Quick-Reply Strip ──────────────────── */}
      <div
        data-testid="wa-thread-quick-replies"
        className="flex items-center gap-1.5 px-3 py-1.5 bg-[#111b21] border-t border-[#202c33] overflow-x-auto shrink-0"
      >
        {contextReplies.map((reply) => (
          <button
            key={reply}
            type="button"
            onClick={() => {
              setDraft(reply);
              textareaRef.current?.focus();
            }}
            className="px-2.5 py-1 rounded-full bg-[#202c33] hover:bg-[#005c4b] border border-[#2a3942] text-[11px] font-medium text-[#e9edef] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            {reply}
          </button>
        ))}
      </div>

      {/* ── Emoji Picker Strip ─────────────────────────────────────── */}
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
              onClick={() => {
                setDraft((d) => `${d}${emoji}`);
                textareaRef.current?.focus();
              }}
              className="h-9 rounded-lg hover:bg-[#2a3942] text-lg flex items-center justify-center cursor-pointer"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* ── Bottom Thread Composer (Auto-Grow + Dual-Mode Mic Locked) ── */}
      <form
        onSubmit={handleSubmit}
        className="flex items-end gap-2 px-2.5 pt-2 pb-[max(0.6rem,env(safe-area-inset-bottom))] bg-[#111b21] border-t border-[#2a3942] shrink-0"
      >
        <div className="flex-1 min-w-0 flex items-end gap-1 bg-[#2a3942] rounded-2xl px-2 py-1">
          <button
            type="button"
            onClick={() => setShowEmojis((v) => !v)}
            aria-label="Toggle emoji picker"
            aria-pressed={showEmojis}
            className="w-8 h-8 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-[#e9edef] flex items-center justify-center shrink-0 cursor-pointer mb-0.5"
          >
            <Smile className="w-5 h-5" aria-hidden="true" />
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            data-testid="wa-thread-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleComposerKeyDown}
            placeholder="Message"
            aria-label={`Message ${thread.contactName}`}
            className="flex-1 min-w-0 bg-transparent text-sm text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none py-1.5 resize-none max-h-28 leading-snug"
          />

          <button
            type="button"
            data-testid="wa-thread-album-btn"
            onClick={onOpenAlbum}
            aria-label="Open media album"
            className="w-8 h-8 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-[#e9edef] flex items-center justify-center shrink-0 cursor-pointer mb-0.5"
          >
            <ImageIcon className="w-4.5 h-4.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="wa-thread-camera-btn"
            onClick={() => onOpenCamera('standard')}
            aria-label="Open camera"
            className="w-8 h-8 rounded-full hover:bg-white/10 text-[#8696a0] hover:text-[#e9edef] flex items-center justify-center shrink-0 cursor-pointer mb-0.5"
          >
            <Camera className="w-4.5 h-4.5" aria-hidden="true" />
          </button>
        </div>

        {/* Dual-Mode Mic (350ms threshold) OR Green Send Button */}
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
            onVoiceNoteReady={(sec, wf) => onSendVoiceNote(sec, wf)}
            inputRef={textareaRef}
            size="round"
            variant="whatsapp"
            label="Tap to dictate or hold for voice note"
            testId="wa-thread-mic-btn"
          />
        )}
      </form>

      {/* ── Fullscreen Media Lightbox ──────────────────────────────── */}
      {lightboxMedia && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Media preview"
          onClick={() => setLightboxMedia(null)}
          className="fixed inset-0 z-[100] bg-black/92 flex flex-col items-center justify-center gap-3 p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxMedia(null)}
            aria-label="Close media preview"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
          <img
            src={lightboxMedia.url}
            alt={lightboxMedia.caption || 'Full media view'}
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[82dvh] rounded-xl object-contain"
          />
          {lightboxMedia.caption && (
            <p
              onClick={(e) => e.stopPropagation()}
              className="text-xs text-[#e9edef] bg-[#202c33]/90 px-4 py-2 rounded-full max-w-md text-center"
            >
              {lightboxMedia.caption}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
