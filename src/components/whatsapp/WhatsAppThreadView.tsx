import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  BarChart2,
  Bot,
  Camera,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Clock,
  Contact,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  Forward,
  Image as ImageIcon,
  Info,
  Languages,
  MapPin,
  MoreVertical,
  Paperclip,
  Pause,
  Phone,
  Play,
  Plus,
  Reply,
  Search,
  Send,
  Shield,
  ShieldOff,
  Smile,
  Sparkles,
  Star,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { JarvisContact } from '../../types/jarvis';
import {
  WA_EMOJIS,
  extractUrlsFromText,
  formatDuration,
  formatMessagePreview,
  formatPollAsShareText,
  parseDocumentFromText,
  type WaDocumentMeta,
  type WaMessage,
  type WaMessageReplyRef,
  type WaPollData,
  type WaThreadRecord,
  type WaTickStatus,
} from '../../utils/whatsappMode';
import {
  parseWhatsAppMarkdown,
  rewriteDraftTone,
  translateSimpleHiEn,
  type WaDraftRewriteTone,
} from '../../utils/whatsappFormatting';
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
import { triggerWaSfx } from '../../utils/waSoundEffects';
import { DualModeMicButton } from './DualModeMicButton';

export const REACTION_SHELF_EMOJIS = ['❤️', '👍', '😂', '🔥', '😮', '⚡', '🙏'] as const;

export interface ForwardTargetThread {
  id: string;
  contactName: string;
  phone: string;
  initials: string;
  avatarBg: string;
}

interface WhatsAppThreadViewProps {
  thread: WaThreadRecord;
  isExcludedFromMemory?: boolean;
  friendModeEnabled?: boolean;
  isJarvisPreparing?: boolean;
  hudAccentMode?: boolean;
  sfxMuted?: boolean;
  forwardTargets?: ForwardTargetThread[];
  savedContacts?: JarvisContact[];
  onToggleExcludeFromMemory?: () => void;
  onBack: () => void;
  onSendText: (text: string, replyTo?: WaMessageReplyRef) => void;
  onSendVoiceNote: (durationSec: number, waveform: number[], audioUrl?: string) => void;
  onOpenCamera: (mode?: 'standard' | 'ar') => void;
  onOpenAlbum: () => void;
  onStartCall: (mode: 'voice' | 'video') => void;
  onMarkViewOnceOpened?: (messageId: string) => void;
  onToggleReaction?: (messageId: string, emoji: string) => void;
  onToggleStar?: (messageId: string) => void;
  onForwardMessage?: (targetThreadId: string, message: WaMessage) => void;
  onEditLocalMessage?: (messageId: string, newText: string) => void;
  onDeleteMessageForMe?: (messageId: string) => void;
  onCreatePoll?: (payload: {
    question: string;
    options: string[];
    allowMultiple: boolean;
  }) => void;
  onVotePoll?: (messageId: string, optionId: string) => void;
  onSendDocument?: (doc: WaDocumentMeta) => void;
  onOpenContactInfo?: () => void;
  onExportChat?: () => void;
  onClearChat?: () => void;
  onStatusNotice?: (msg: string) => void;
}

/**
 * XSS-safe React token renderer for WhatsApp markdown (*bold*, _italic_, ~strike~, `code`, ```codeblock```).
 */
export function FormattedWhatsAppText({ text }: { text: string }) {
  const tokens = useMemo(() => parseWhatsAppMarkdown(text), [text]);
  return (
    <>
      {tokens.map((tok, idx) => {
        if (tok.type === 'bold') {
          return (
            <strong key={idx} className="font-semibold text-white">
              {tok.text}
            </strong>
          );
        }
        if (tok.type === 'italic') {
          return (
            <em key={idx} className="italic text-[#e9edef]/95">
              {tok.text}
            </em>
          );
        }
        if (tok.type === 'strike') {
          return (
            <s key={idx} className="line-through text-[#e9edef]/70">
              {tok.text}
            </s>
          );
        }
        if (tok.type === 'code') {
          return (
            <code
              key={idx}
              className="px-1.5 py-0.5 rounded bg-black/35 border border-white/10 font-mono text-[12px] text-[#67e8f9]"
            >
              {tok.text}
            </code>
          );
        }
        if (tok.type === 'codeblock') {
          return (
            <pre
              key={idx}
              className="my-1 p-2 rounded-lg bg-[#0b141a]/90 border border-white/10 font-mono text-[11.5px] text-[#a5f3fc] overflow-x-auto whitespace-pre-wrap"
            >
              <code>{tok.text}</code>
            </pre>
          );
        }
        return <span key={idx}>{tok.text}</span>;
      })}
    </>
  );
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

function PollMessageCard({
  poll,
  messageId,
  isMe,
  onVote,
  onShareText,
}: {
  poll: WaPollData;
  messageId: string;
  isMe: boolean;
  onVote: (optionId: string) => void;
  onShareText: () => void;
}) {
  const totalVotes = poll.options.reduce((sum, opt) => sum + opt.votes.length, 0);

  return (
    <div
      data-testid={`wa-poll-card-${messageId}`}
      className="min-w-[230px] max-w-[290px] space-y-2 py-0.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-medium text-[#22d3ee]">Local Poll</p>
          <p className="text-[13.5px] font-semibold text-[#e9edef] leading-snug break-words">
            {poll.question}
          </p>
        </div>
        <BarChart2 className="w-4 h-4 text-[#25d366] shrink-0 mt-0.5" aria-hidden="true" />
      </div>

      <div className="space-y-1.5">
        {poll.options.map((opt) => {
          const votedByMe = opt.votes.includes('me');
          const pct = totalVotes > 0 ? Math.round((opt.votes.length / totalVotes) * 100) : 0;
          return (
            <button
              key={opt.id}
              type="button"
              data-testid={`wa-poll-opt-${messageId}-${opt.id}`}
              onClick={() => onVote(opt.id)}
              className={`w-full text-left rounded-lg px-2.5 py-2 border transition-colors cursor-pointer ${
                votedByMe
                  ? 'border-[#25d366] bg-black/25'
                  : isMe
                    ? 'border-white/15 bg-black/15 hover:bg-black/25'
                    : 'border-[#2a3942] bg-[#111b21]/80 hover:bg-[#111b21]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                      votedByMe
                        ? 'bg-[#25d366] border-[#25d366] text-[#0b141a]'
                        : 'border-[#8696a0]'
                    }`}
                  >
                    {votedByMe && <Check className="w-2.5 h-2.5" aria-hidden="true" />}
                  </span>
                  <span className="truncate font-medium text-[#e9edef]">{opt.text}</span>
                </span>
                <span className="text-[11px] font-mono tabular-nums text-[#8696a0] shrink-0">
                  {opt.votes.length} · {pct}%
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-black/30 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#25d366] transition-[width] duration-200"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-2 pt-0.5 text-[10px] text-[#e9edef]/70">
        <span className="tabular-nums">
          {totalVotes} vote{totalVotes === 1 ? '' : 's'}
          {poll.allowMultiple ? ' · Multi-select' : ''}
        </span>
        <button
          type="button"
          data-testid={`wa-poll-share-${messageId}`}
          onClick={onShareText}
          className="text-[11px] font-semibold text-[#22d3ee] hover:underline cursor-pointer"
        >
          Share poll text to WhatsApp
        </button>
      </div>
    </div>
  );
}

/**
 * Phase 06 + 13.5 — Native WhatsApp-style conversation view.
 * Slide-in on mobile portrait, split-pane on desktop (lg:).
 */
export function WhatsAppThreadView({
  thread,
  isExcludedFromMemory = false,
  friendModeEnabled = false,
  isJarvisPreparing = false,
  hudAccentMode = false,
  sfxMuted = false,
  forwardTargets = [],
  savedContacts = [],
  onToggleExcludeFromMemory,
  onBack,
  onSendText,
  onSendVoiceNote,
  onOpenCamera,
  onOpenAlbum,
  onStartCall,
  onMarkViewOnceOpened,
  onToggleReaction,
  onToggleStar,
  onForwardMessage,
  onEditLocalMessage,
  onDeleteMessageForMe,
  onCreatePoll,
  onVotePoll,
  onSendDocument,
  onOpenContactInfo,
  onExportChat,
  onClearChat,
  onStatusNotice,
}: WhatsAppThreadViewProps) {
  const [draft, setDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState<WaMessageReplyRef | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [activeBubbleMenuId, setActiveBubbleMenuId] = useState<string | null>(null);
  const [swipeOffsets, setSwipeOffsets] = useState<Record<string, number>>({});
  const [translatedIds, setTranslatedIds] = useState<Record<string, { text: string; direction: string }>>({});

  const [showEmojis, setShowEmojis] = useState(false);
  const [showAttachSheet, setShowAttachSheet] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [lightboxMedia, setLightboxMedia] = useState<{ url: string; caption?: string } | null>(null);

  // Modals (all portaled via createPortal)
  const [pollBuilderOpen, setPollBuilderOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [pollMulti, setPollMulti] = useState(false);

  const [forwardMsg, setForwardMsg] = useState<WaMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<WaMessage | null>(null);
  const [editDraftText, setEditDraftText] = useState('');
  const [infoMsg, setInfoMsg] = useState<WaMessage | null>(null);
  const [contactShareOpen, setContactShareOpen] = useState(false);
  const [confirmClearChat, setConfirmClearChat] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const bubbleRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const menuRef = useRef<HTMLDivElement | null>(null);
  const attachRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipeStateRef = useRef<{
    messageId: string;
    startX: number;
    startY: number;
    lockedAxis: 'x' | 'y' | null;
    lastDx: number;
  } | null>(null);

  // Auto-grow composer textarea cleanly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(112, Math.max(34, el.scrollHeight))}px`;
  }, [draft]);

  // Close overflow menu, attach sheet, or bubble menu on outside click
  useEffect(() => {
    const onDocDown = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (showMenu && menuRef.current && !menuRef.current.contains(target)) {
        setShowMenu(false);
      }
      if (showAttachSheet && attachRef.current && !attachRef.current.contains(target)) {
        setShowAttachSheet(false);
      }
      if (
        activeBubbleMenuId &&
        !(target instanceof Element && target.closest('[data-bubble-menu-root="true"]'))
      ) {
        setActiveBubbleMenuId(null);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [showMenu, showAttachSheet, activeBubbleMenuId]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  // Reset transient state when switching threads
  useEffect(() => {
    setShowMenu(false);
    setShowAttachSheet(false);
    setActiveBubbleMenuId(null);
    setReplyTarget(null);
    setSearchOpen(false);
    setSearchQuery('');
    setActiveMatchIdx(0);
    setShowEmojis(false);
    if (listContainerRef.current) {
      listContainerRef.current.scrollTop = listContainerRef.current.scrollHeight;
    }
  }, [thread.id]);

  // Auto-scroll internal list to latest message when new message arrives (never scroll ancestor containers)
  useEffect(() => {
    if (!searchOpen && listContainerRef.current) {
      listContainerRef.current.scrollTo({
        top: listContainerRef.current.scrollHeight,
        behavior: 'smooth',
      });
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

  const jumpToMessage = (messageId: string) => {
    const el = bubbleRefs.current[messageId];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(messageId);
    setTimeout(() => {
      setHighlightedMsgId((curr) => (curr === messageId ? null : curr));
    }, 1600);
  };

  const beginQuoteReply = (msg: WaMessage) => {
    const snippet = formatMessagePreview(msg).slice(0, 90) || 'Message';
    const senderLabel =
      msg.sender === 'me' ? 'You' : msg.senderName || thread.contactName;
    setReplyTarget({
      id: msg.id,
      senderName: senderLabel,
      snippet,
    });
    setActiveBubbleMenuId(null);
    textareaRef.current?.focus();
  };

  const handleSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    onSendText(clean, replyTarget ?? undefined);
    setDraft('');
    setReplyTarget(null);
    setShowEmojis(false);
    setShowAttachSheet(false);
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

  const handleBubblePointerDown = (msg: WaMessage, e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (
      e.target instanceof Element &&
      e.target.closest('button, a, input, textarea, [role="slider"]')
    ) {
      return;
    }

    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      setActiveBubbleMenuId(msg.id);
    }, 460);

    swipeStateRef.current = {
      messageId: msg.id,
      startX: e.clientX,
      startY: e.clientY,
      lockedAxis: null,
      lastDx: 0,
    };
  };

  const handleBubblePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const state = swipeStateRef.current;
    if (!state) return;
    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;

    if (!state.lockedAxis) {
      if (Math.hypot(dx, dy) < 10) return;
      state.lockedAxis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }

    if (state.lockedAxis === 'y' || Math.abs(dx) > 12) {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    }

    if (state.lockedAxis === 'x' && dx > 0) {
      const clamped = Math.min(64, dx);
      state.lastDx = clamped;
      setSwipeOffsets((prev) => ({ ...prev, [state.messageId]: clamped }));
    }
  };

  const handleBubblePointerEnd = (msg: WaMessage) => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    const state = swipeStateRef.current;
    swipeStateRef.current = null;
    if (state && state.messageId === msg.id) {
      if (state.lastDx >= 42) {
        beginQuoteReply(msg);
      }
      setSwipeOffsets((prev) => {
        if (!(msg.id in prev)) return prev;
        const copy = { ...prev };
        delete copy[msg.id];
        return copy;
      });
    }
  };

  const handleReact = (messageId: string, emoji: string) => {
    onToggleReaction?.(messageId, emoji);
    triggerWaSfx('reaction_pop', { mutedOverride: sfxMuted });
    setActiveBubbleMenuId(null);
  };

  const handleCreatePollSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = pollQuestion.trim();
    const opts = pollOptions.map((o) => o.trim()).filter(Boolean).slice(0, 4);
    if (!q || opts.length < 2) return;
    onCreatePoll?.({ question: q, options: opts, allowMultiple: pollMulti });
    setPollQuestion('');
    setPollOptions(['', '']);
    setPollMulti(false);
    setPollBuilderOpen(false);
    triggerWaSfx('send_tick', { mutedOverride: sfxMuted });
  };

  const handleLocationAttach = () => {
    setShowAttachSheet(false);
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude.toFixed(5);
          const lng = pos.coords.longitude.toFixed(5);
          setDraft(`📍 Current Location: https://maps.google.com/?q=${lat},${lng}`);
          textareaRef.current?.focus();
        },
        () => {
          setDraft('📍 Location share draft (enable location permission for exact coordinates)');
          onStatusNotice?.('Location permission unavailable — added draft placeholder.');
          textareaRef.current?.focus();
        },
        { timeout: 4500 },
      );
      return;
    }
    setDraft('📍 Location share draft');
    textareaRef.current?.focus();
  };

  const applyRewrite = (tone: WaDraftRewriteTone) => {
    const rewritten = rewriteDraftTone(draft, tone);
    if (rewritten) {
      setDraft(rewritten);
      textareaRef.current?.focus();
    }
  };

  return (
    <div
      data-testid="wa-thread-view"
      className={`flex flex-col h-full w-full min-w-0 bg-[#0b141a] overflow-hidden wa-slide-in-right ${
        hudAccentMode ? 'ring-1 ring-[#22d3ee]/25 shadow-[inset_0_0_24px_rgba(34,211,238,0.06)]' : ''
      }`}
    >
      {/* Hidden File Input for Document attachment */}
      <input
        ref={docInputRef}
        type="file"
        aria-label="Choose document to share"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            const kb = Math.max(1, Math.round(file.size / 1024));
            const sizeLabel = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`;
            const extMatch = file.name.match(/\.([a-z0-9]{1,6})$/i);
            const ext = (extMatch?.[1] || 'FILE').toUpperCase();
            if (onSendDocument) {
              onSendDocument({
                name: file.name,
                sizeLabel,
                ext,
                mime: file.type || undefined,
              });
            } else {
              setDraft((prev) =>
                prev.trim()
                  ? `${prev.trim()}\n📎 Document: ${file.name} (${sizeLabel})`
                  : `📎 Document: ${file.name} (${sizeLabel})`,
              );
              onStatusNotice?.(`Attached "${file.name}" metadata to draft (attach file inside WhatsApp if needed).`);
              textareaRef.current?.focus();
            }
          }
          e.target.value = '';
        }}
      />

      {/* ── Top Thread Header ──────────────────────────────────────── */}
      <header
        className={`flex items-center justify-between gap-2 px-2.5 sm:px-3.5 py-2.5 bg-[#202c33] border-b shrink-0 ${
          hudAccentMode ? 'border-[#22d3ee]/35' : 'border-[#2a3942]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            data-testid="wa-thread-back-btn"
            onClick={onBack}
            aria-label="Back to chats"
            className="w-10 h-10 rounded-full hover:bg-[#2a3942] text-[#e9edef] flex items-center justify-center shrink-0 cursor-pointer lg:hidden"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="wa-thread-header-info-btn"
            onClick={() => onOpenContactInfo?.()}
            aria-label={`Open ${thread.contactName} info`}
            className="flex items-center gap-2 min-w-0 flex-1 text-left rounded-lg hover:bg-[#2a3942]/60 py-0.5 pr-1 cursor-pointer"
          >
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
                {friendModeEnabled && !isExcludedFromMemory && (
                  <span
                    data-testid="wa-thread-friend-mode-badge"
                    title="JARVIS AI Friend Mode enabled for this chat"
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#22d3ee]/15 border border-[#22d3ee]/40 text-[#22d3ee] text-[9px] font-bold shrink-0"
                  >
                    <Bot className="w-2.5 h-2.5" aria-hidden="true" />
                    AI
                  </span>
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
          </button>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => onStartCall('video')}
            aria-label={`Video call ${thread.contactName}`}
            className="w-10 h-10 rounded-full hover:bg-[#2a3942] text-[#e9edef] flex items-center justify-center cursor-pointer"
          >
            <Video className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onStartCall('voice')}
            aria-label={`Voice call ${thread.contactName}`}
            className="w-10 h-10 rounded-full hover:bg-[#2a3942] text-[#e9edef] flex items-center justify-center cursor-pointer"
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
            className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer ${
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
              className="w-10 h-10 rounded-full hover:bg-[#2a3942] text-[#e9edef] flex items-center justify-center cursor-pointer"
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
                    setPollBuilderOpen(true);
                  }}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-left text-xs text-[#e9edef] hover:bg-[#2a3942] cursor-pointer"
                >
                  <BarChart2 className="w-4 h-4 text-[#25d366] shrink-0" aria-hidden="true" />
                  <span>Create Poll</span>
                </button>
                {onOpenContactInfo && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMenu(false);
                      setConfirmClearChat(false);
                      onOpenContactInfo();
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2.5 text-left text-xs text-[#e9edef] hover:bg-[#2a3942] cursor-pointer"
                  >
                    <Info className="w-4 h-4 text-[#00a884] shrink-0" aria-hidden="true" />
                    <span>{thread.kind === 'group' ? 'Group Info' : 'Contact Info'}</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowMenu(false);
                    listContainerRef.current?.scrollTo({
                      top: listContainerRef.current.scrollHeight,
                      behavior: 'smooth',
                    });
                  }}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-left text-xs text-[#e9edef] hover:bg-[#2a3942] cursor-pointer"
                >
                  <ChevronDown className="w-4 h-4 text-[#8696a0] shrink-0" aria-hidden="true" />
                  <span>Jump to latest</span>
                </button>
                {onExportChat && (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="wa-thread-export-btn"
                    onClick={() => {
                      setShowMenu(false);
                      setConfirmClearChat(false);
                      onExportChat();
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2.5 text-left text-xs text-[#e9edef] hover:bg-[#2a3942] cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-[#22d3ee] shrink-0" aria-hidden="true" />
                    <span>Export chat (.txt)</span>
                  </button>
                )}
                {onClearChat && (
                  confirmClearChat ? (
                    <div className="mx-2 my-1.5 rounded-lg bg-rose-950/50 border border-rose-500/40 p-2 space-y-1.5">
                      <p className="text-[11px] text-rose-200">
                        Clear local messages in this thread?
                      </p>
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmClearChat(false)}
                          className="px-2 py-0.5 rounded bg-[#202c33] text-[10px] text-[#e9edef] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          data-testid="wa-thread-clear-confirm-btn"
                          onClick={() => {
                            setConfirmClearChat(false);
                            setShowMenu(false);
                            onClearChat();
                          }}
                          className="px-2 py-0.5 rounded bg-rose-500 text-[10px] font-semibold text-white cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="wa-thread-clear-btn"
                      onClick={() => setConfirmClearChat(true)}
                      className="w-full px-3 py-2 flex items-center gap-2.5 text-left text-xs text-rose-300 hover:bg-rose-950/40 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Clear chat</span>
                    </button>
                  )
                )}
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
              placeholder="Search text, photo, voice, poll, date…"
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
      <div
        ref={listContainerRef}
        className="wa-doodle-bg flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-3 sm:px-5 py-3"
      >
        {dateSections.length === 0 ? (
          <div
            data-testid="wa-thread-empty-state"
            className="flex flex-col items-center justify-center gap-2 pt-12"
          >
            <span className="px-3 py-1 rounded-lg bg-[#182229]/95 text-[11px] font-medium text-[#8696a0]">
              Today
            </span>
            <p className="text-xs font-medium text-[#e9edef] bg-[#182229]/90 px-4 py-2 rounded-xl text-center">
              No messages yet
            </p>
            <p className="text-[11px] text-[#8696a0] text-center max-w-xs">
              Send a formatted message, poll, voice note, or AR photo to {thread.contactName}.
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
                const isActiveMatch = activeMatchId === msg.id || highlightedMsgId === msg.id;
                const swipeX = swipeOffsets[msg.id] || 0;
                const reactionEntries = Object.entries(msg.reactions || {}).filter(
                  ([, actors]) => actors.length > 0,
                );
                const translation = translatedIds[msg.id];
                const menuOpen = activeBubbleMenuId === msg.id;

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
                    data-bubble-menu-root="true"
                    className={`relative group flex items-center ${
                      isMe ? 'justify-end' : 'justify-start'
                    } ${isFirstInGroup ? 'mt-2.5' : 'mt-0.5'} ${
                      reactionEntries.length > 0 ? 'mb-3' : ''
                    }`}
                  >
                    {/* Swipe-right Quote-Reply indicator */}
                    {swipeX > 12 && (
                      <span
                        aria-hidden="true"
                        className="absolute left-1 flex items-center justify-center w-7 h-7 rounded-full bg-[#202c33] text-[#22d3ee] transition-opacity"
                        style={{ opacity: Math.min(1, swipeX / 42) }}
                      >
                        <Reply className="w-3.5 h-3.5" />
                      </span>
                    )}

                    <div
                      onPointerDown={(e) => handleBubblePointerDown(msg, e)}
                      onPointerMove={handleBubblePointerMove}
                      onPointerUp={() => handleBubblePointerEnd(msg)}
                      onPointerCancel={() => handleBubblePointerEnd(msg)}
                      onDoubleClick={() => setActiveBubbleMenuId((curr) => (curr === msg.id ? null : msg.id))}
                      style={
                        swipeX > 0
                          ? { transform: `translate3d(${swipeX}px, 0, 0)` }
                          : undefined
                      }
                      className={`relative max-w-[85%] sm:max-w-[72%] rounded-xl px-2.5 py-1.5 shadow-sm min-w-0 transition-transform duration-150 ${
                        isMe
                          ? `bg-[#005c4b] text-[#e9edef] ${isFirstInGroup ? 'rounded-tr-none' : ''}`
                          : `bg-[#202c33] text-[#e9edef] ${isFirstInGroup ? 'rounded-tl-none' : ''}`
                      } ${
                        isActiveMatch
                          ? 'ring-2 ring-[#22d3ee] shadow-[0_0_16px_rgba(34,211,238,0.28)]'
                          : isMatched
                            ? 'ring-1 ring-[#25d366]/70'
                            : hudAccentMode
                              ? 'ring-1 ring-[#22d3ee]/20'
                              : ''
                      }`}
                    >
                      {/* Hover / Focus quick action trigger */}
                      <button
                        type="button"
                        data-testid={`wa-msg-actions-btn-${msg.id}`}
                        aria-label="Message actions"
                        aria-expanded={menuOpen}
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveBubbleMenuId((curr) => (curr === msg.id ? null : msg.id));
                        }}
                        className={`absolute top-1 right-1 z-10 w-6 h-6 rounded-full bg-black/35 hover:bg-black/55 text-[#e9edef] flex items-center justify-center cursor-pointer transition-opacity ${
                          menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                        }`}
                      >
                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>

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
                          className="text-[11px] font-semibold mb-0.5 pr-6"
                          style={{ color: getGroupSenderColor(msg.senderName) }}
                        >
                          {msg.senderName}
                        </p>
                      )}

                      {/* Quoted Reply Reference Block */}
                      {msg.replyTo && (
                        <button
                          type="button"
                          data-testid={`wa-quoted-block-${msg.id}`}
                          onClick={() => jumpToMessage(msg.replyTo!.id)}
                          className="w-full text-left mb-1.5 px-2.5 py-1.5 rounded-lg bg-black/25 hover:bg-black/35 border border-white/10 cursor-pointer transition-colors"
                        >
                          <p className="text-[10.5px] font-semibold text-[#22d3ee] truncate">
                            {msg.replyTo.senderName}
                          </p>
                          <p className="text-[11.5px] text-[#d1d7db]/90 truncate">
                            {msg.replyTo.snippet}
                          </p>
                        </button>
                      )}

                      {msg.type === 'document' && msg.document && (
                        <div
                          data-testid={`wa-doc-card-${msg.id}`}
                          className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg bg-black/25 border border-white/10 min-w-[13rem] max-w-full"
                        >
                          <span className="w-9 h-9 rounded-lg bg-[#00a884]/25 border border-[#00a884]/40 text-[#25d366] flex items-center justify-center shrink-0">
                            <FileText className="w-4.5 h-4.5" aria-hidden="true" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-[#e9edef] truncate">
                              {msg.document.name}
                            </p>
                            <p className="text-[10px] text-[#8696a0]">
                              {msg.document.ext} · {msg.document.sizeLabel} · Local preview
                            </p>
                          </div>
                        </div>
                      )}

                      {msg.type === 'text' && (() => {
                        const docMeta = parseDocumentFromText(msg.text);
                        const urls = extractUrlsFromText(msg.text || '');
                        return (
                          <div className="space-y-1.5">
                            {docMeta && (
                              <div
                                data-testid={`wa-doc-card-${msg.id}`}
                                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg bg-black/25 border border-white/10 max-w-full"
                              >
                                <span className="w-8 h-8 rounded-lg bg-[#00a884]/25 border border-[#00a884]/40 text-[#25d366] flex items-center justify-center shrink-0">
                                  <FileText className="w-4 h-4" aria-hidden="true" />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold text-[#e9edef] truncate">
                                    {docMeta.name}
                                  </p>
                                  <p className="text-[10px] text-[#8696a0]">
                                    {docMeta.ext} · {docMeta.sizeLabel}
                                  </p>
                                </div>
                              </div>
                            )}
                            <div className="text-[13.5px] leading-snug whitespace-pre-wrap break-words pr-12">
                              <FormattedWhatsAppText text={msg.text || ''} />
                            </div>
                            {urls.length > 0 && (
                              <a
                                href={urls[0].url}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-testid={`wa-link-preview-${msg.id}`}
                                className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-black/25 border border-white/10 hover:bg-black/40 transition-colors"
                              >
                                <div className="min-w-0">
                                  <p className="text-[11px] font-semibold text-[#22d3ee] truncate">
                                    {urls[0].domain}
                                  </p>
                                  <p className="text-[10px] text-[#8696a0] truncate">
                                    {urls[0].url}
                                  </p>
                                </div>
                                <ExternalLink className="w-3.5 h-3.5 text-[#8696a0] shrink-0" aria-hidden="true" />
                              </a>
                            )}
                          </div>
                        );
                      })()}

                      {msg.type === 'voice' && <VoiceNoteBubble message={msg} isMe={isMe} />}

                      {msg.type === 'poll' && msg.poll && (
                        <PollMessageCard
                          poll={msg.poll}
                          messageId={msg.id}
                          isMe={isMe}
                          onVote={(optionId) => onVotePoll?.(msg.id, optionId)}
                          onShareText={() => {
                            if (msg.poll) onSendText(formatPollAsShareText(msg.poll));
                          }}
                        />
                      )}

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
                            <div className="text-[13px] leading-snug break-words px-0.5">
                              <FormattedWhatsAppText text={msg.caption} />
                            </div>
                          )}
                        </div>
                      )}

                      {/* Inline Local Translation Drawer */}
                      {translation && (
                        <div
                          data-testid={`wa-msg-translation-${msg.id}`}
                          className="mt-1.5 pt-1 border-t border-white/15 text-[11.5px] text-[#a5f3fc]"
                        >
                          <span className="text-[9.5px] text-[#8696a0] block">
                            Local translation ({translation.direction})
                          </span>
                          <p className="leading-snug">{translation.text}</p>
                        </div>
                      )}

                      {/* Timestamp + Star + Edited Locally + Honest Status Indicator */}
                      <div className="flex items-center justify-end gap-1 mt-0.5 text-[10px] text-[#e9edef]/65 tabular-nums">
                        {msg.starred && (
                          <Star
                            data-testid={`wa-msg-starred-${msg.id}`}
                            className="w-2.5 h-2.5 text-amber-400 fill-amber-400"
                            aria-label="Starred message"
                          />
                        )}
                        {msg.editedLocally && (
                          <span className="text-[9.5px] text-[#22d3ee]">Edited locally</span>
                        )}
                        <span>{msg.timeLabel}</span>
                        {isMe && <StatusTicks status={msg.status ?? 'sent'} />}
                      </div>

                      {/* Toggleable Emoji Reaction Badges */}
                      {reactionEntries.length > 0 && (
                        <div
                          data-testid={`wa-reactions-${msg.id}`}
                          className={`absolute -bottom-3 ${
                            isMe ? 'right-2' : 'left-2'
                          } z-10 flex items-center gap-1`}
                        >
                          {reactionEntries.map(([emoji, actors]) => {
                            const mine = actors.includes('me');
                            return (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => handleReact(msg.id, emoji)}
                                aria-label={`Toggle reaction ${emoji} (${actors.length})`}
                                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[11px] border shadow cursor-pointer ${
                                  mine
                                    ? 'bg-[#202c33] border-[#25d366]/70 text-[#e9edef]'
                                    : 'bg-[#182229] border-[#2a3942] text-[#d1d7db]'
                                }`}
                              >
                                <span>{emoji}</span>
                                {actors.length > 1 && (
                                  <span className="text-[9.5px] font-mono tabular-nums">
                                    {actors.length}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Floating Reaction Shelf + Message Action Sheet */}
                      {menuOpen && (
                        <div
                          data-testid="wa-msg-action-sheet"
                          className={`absolute z-30 top-full mt-1.5 ${
                            isMe ? 'right-0' : 'left-0'
                          } w-56 max-w-[calc(100vw-2rem)] rounded-2xl bg-[#182229] border border-[#2a3942] shadow-2xl p-2 space-y-1.5`}
                        >
                          {/* Emoji Reaction Shelf */}
                          <div
                            data-testid="wa-reaction-shelf"
                            className="flex items-center justify-between gap-0.5 px-1 py-1 rounded-xl bg-[#111b21]"
                          >
                            {REACTION_SHELF_EMOJIS.map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                data-testid={`wa-react-${emoji}-${msg.id}`}
                                onClick={() => handleReact(msg.id, emoji)}
                                className="w-7 h-7 rounded-lg hover:bg-[#2a3942] text-sm flex items-center justify-center cursor-pointer transition-transform active:scale-110"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>

                          <div className="divide-y divide-[#202c33] text-xs text-[#e9edef]">
                            <button
                              type="button"
                              onClick={() => beginQuoteReply(msg)}
                              className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-[#202c33] rounded-lg cursor-pointer"
                            >
                              <Reply className="w-3.5 h-3.5 text-[#22d3ee]" aria-hidden="true" />
                              <span>Reply</span>
                            </button>

                            {(msg.text || msg.caption) && (
                              <button
                                type="button"
                                onClick={() => {
                                  const txt = (msg.text || msg.caption || '').trim();
                                  if (txt && typeof navigator !== 'undefined' && navigator.clipboard) {
                                    void navigator.clipboard.writeText(txt).catch(() => {});
                                  }
                                  setActiveBubbleMenuId(null);
                                  onStatusNotice?.('Copied message text.');
                                }}
                                className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-[#202c33] rounded-lg cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5 text-[#8696a0]" aria-hidden="true" />
                                <span>Copy Text</span>
                              </button>
                            )}

                            <button
                              type="button"
                              data-testid={`wa-action-star-${msg.id}`}
                              onClick={() => {
                                onToggleStar?.(msg.id);
                                setActiveBubbleMenuId(null);
                              }}
                              className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-[#202c33] rounded-lg cursor-pointer"
                            >
                              <Star
                                className={`w-3.5 h-3.5 ${
                                  msg.starred ? 'text-amber-400 fill-amber-400' : 'text-[#8696a0]'
                                }`}
                                aria-hidden="true"
                              />
                              <span>{msg.starred ? 'Unstar' : 'Star'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setForwardMsg(msg);
                                setActiveBubbleMenuId(null);
                              }}
                              className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-[#202c33] rounded-lg cursor-pointer"
                            >
                              <Forward className="w-3.5 h-3.5 text-[#25d366]" aria-hidden="true" />
                              <span>Forward</span>
                            </button>

                            {isMe && msg.type === 'text' && (
                              <button
                                type="button"
                                data-testid={`wa-action-edit-${msg.id}`}
                                onClick={() => {
                                  setEditingMsg(msg);
                                  setEditDraftText(msg.text || '');
                                  setActiveBubbleMenuId(null);
                                }}
                                className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-[#202c33] rounded-lg cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5 text-[#22d3ee]" aria-hidden="true" />
                                <span>Edit Local Draft</span>
                              </button>
                            )}

                            {(msg.text || msg.caption) && (
                              <button
                                type="button"
                                data-testid={`wa-action-translate-${msg.id}`}
                                onClick={() => {
                                  setTranslatedIds((prev) => {
                                    if (prev[msg.id]) {
                                      const copy = { ...prev };
                                      delete copy[msg.id];
                                      return copy;
                                    }
                                    const res = translateSimpleHiEn(msg.text || msg.caption || '');
                                    return {
                                      ...prev,
                                      [msg.id]: {
                                        text: res.translated,
                                        direction: res.direction,
                                      },
                                    };
                                  });
                                  setActiveBubbleMenuId(null);
                                }}
                                className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-[#202c33] rounded-lg cursor-pointer"
                              >
                                <Languages className="w-3.5 h-3.5 text-[#53bdeb]" aria-hidden="true" />
                                <span>{translation ? 'Hide Translation' : 'Translate (Hi ↔ En)'}</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                setInfoMsg(msg);
                                setActiveBubbleMenuId(null);
                              }}
                              className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-[#202c33] rounded-lg cursor-pointer"
                            >
                              <Info className="w-3.5 h-3.5 text-[#8696a0]" aria-hidden="true" />
                              <span>Message Info</span>
                            </button>

                            <button
                              type="button"
                              data-testid={`wa-action-delete-${msg.id}`}
                              onClick={() => {
                                onDeleteMessageForMe?.(msg.id);
                                setActiveBubbleMenuId(null);
                              }}
                              className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-rose-500/15 text-rose-300 rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Delete for Me</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))
        )}

        {/* Honest Local Typing / Preparing Indicator (ONLY when JARVIS is actively drafting/transcribing) */}
        {isJarvisPreparing && (
          <div
            data-testid="wa-jarvis-typing-indicator"
            className="flex justify-start mt-2"
          >
            <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl rounded-tl-none bg-[#202c33] border border-[#22d3ee]/30 text-[11px] text-[#22d3ee]">
              <span className="flex items-center gap-1" aria-hidden="true">
                <span className="w-1.5 h-1.5 rounded-full bg-[#22d3ee] animate-bounce [animation-delay:0ms]" />
                <span className="w-1.5 h-1.5 rounded-full bg-[#22d3ee] animate-bounce [animation-delay:150ms]" />
                <span className="w-1.5 h-1.5 rounded-full bg-[#22d3ee] animate-bounce [animation-delay:300ms]" />
              </span>
              <span>JARVIS is drafting locally…</span>
            </div>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* ── Quoted Reply Preview Bar above Composer ─────────────────── */}
      {replyTarget && (
        <div
          data-testid="wa-reply-preview-bar"
          className="flex items-center justify-between gap-2 px-3 py-2 bg-[#182229] border-t border-[#2a3942] shrink-0"
        >
          <div className="min-w-0 flex-1 pl-2 border-l-2 border-[#25d366]">
            <p className="text-[11px] font-semibold text-[#25d366] truncate">
              Replying to {replyTarget.senderName}
            </p>
            <p className="text-xs text-[#d1d7db] truncate">{replyTarget.snippet}</p>
          </div>
          <button
            type="button"
            data-testid="wa-reply-cancel-btn"
            onClick={() => setReplyTarget(null)}
            aria-label="Cancel quote reply"
            className="w-8 h-8 rounded-full hover:bg-[#2a3942] text-[#8696a0] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* ── AI Draft Rewrite Chip (ONLY visible when draft text exists) ── */}
      {draft.trim().length > 0 && (
        <div
          data-testid="wa-ai-rewrite-bar"
          className="flex items-center gap-1.5 px-3 py-1.5 bg-[#111b21] border-t border-[#202c33] overflow-x-auto shrink-0"
        >
          <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#22d3ee] whitespace-nowrap shrink-0">
            <Sparkles className="w-3 h-3" aria-hidden="true" />
            <span>Rewrite:</span>
          </span>
          {(
            [
              { id: 'casual', label: 'Casual' },
              { id: 'formal', label: 'Formal' },
              { id: 'short', label: 'Short' },
            ] as const
          ).map((tone) => (
            <button
              key={tone.id}
              type="button"
              data-testid={`wa-rewrite-${tone.id}`}
              onClick={() => applyRewrite(tone.id)}
              className="px-2.5 py-0.5 rounded-full bg-[#202c33] hover:bg-[#22d3ee]/20 border border-[#22d3ee]/35 text-[11px] font-medium text-[#e9edef] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              {tone.label}
            </button>
          ))}
        </div>
      )}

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

      {/* ── Attachment Sheet (Document, Album, Camera, Location, Contact, Poll) ── */}
      {showAttachSheet && (
        <div
          ref={attachRef}
          data-testid="wa-attachment-sheet"
          className="bg-[#202c33] border-t border-[#2a3942] px-3 py-3 grid grid-cols-3 sm:grid-cols-6 gap-2 shrink-0 wa-slide-up"
        >
          <button
            type="button"
            onClick={() => {
              setShowAttachSheet(false);
              docInputRef.current?.click();
            }}
            className="flex flex-col items-center gap-1 p-2 rounded-xl bg-[#111b21] hover:bg-[#2a3942] text-[#e9edef] cursor-pointer"
          >
            <FileText className="w-4 h-4 text-violet-400" aria-hidden="true" />
            <span className="text-[11px]">Document</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAttachSheet(false);
              onOpenAlbum();
            }}
            className="flex flex-col items-center gap-1 p-2 rounded-xl bg-[#111b21] hover:bg-[#2a3942] text-[#e9edef] cursor-pointer"
          >
            <ImageIcon className="w-4 h-4 text-[#25d366]" aria-hidden="true" />
            <span className="text-[11px]">Album</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAttachSheet(false);
              onOpenCamera('standard');
            }}
            className="flex flex-col items-center gap-1 p-2 rounded-xl bg-[#111b21] hover:bg-[#2a3942] text-[#e9edef] cursor-pointer"
          >
            <Camera className="w-4 h-4 text-rose-400" aria-hidden="true" />
            <span className="text-[11px]">Camera</span>
          </button>
          <button
            type="button"
            onClick={handleLocationAttach}
            className="flex flex-col items-center gap-1 p-2 rounded-xl bg-[#111b21] hover:bg-[#2a3942] text-[#e9edef] cursor-pointer"
          >
            <MapPin className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <span className="text-[11px]">Location</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAttachSheet(false);
              setContactShareOpen(true);
            }}
            className="flex flex-col items-center gap-1 p-2 rounded-xl bg-[#111b21] hover:bg-[#2a3942] text-[#e9edef] cursor-pointer"
          >
            <Contact className="w-4 h-4 text-[#53bdeb]" aria-hidden="true" />
            <span className="text-[11px]">Contact</span>
          </button>
          <button
            type="button"
            data-testid="wa-attach-poll-btn"
            onClick={() => {
              setShowAttachSheet(false);
              setPollBuilderOpen(true);
            }}
            className="flex flex-col items-center gap-1 p-2 rounded-xl bg-[#111b21] hover:bg-[#2a3942] text-[#e9edef] cursor-pointer"
          >
            <BarChart2 className="w-4 h-4 text-[#22d3ee]" aria-hidden="true" />
            <span className="text-[11px]">Poll</span>
          </button>
        </div>
      )}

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

      {/* ── Bottom Thread Composer (Auto-Grow + Dual-Mode Mic + Safe Area) ── */}
      <form
        onSubmit={handleSubmit}
        className="flex items-end gap-2 px-2.5 pt-2 pb-[max(2.35rem,calc(env(safe-area-inset-bottom)+1.5rem))] sm:pb-[max(1.75rem,calc(env(safe-area-inset-bottom)+1.15rem))] bg-[#111b21] border-t border-[#2a3942] shrink-0"
      >
        <div className="flex-1 min-w-0 flex items-end gap-0.5 bg-[#2a3942] rounded-2xl px-1.5 py-1">
          <button
            type="button"
            onClick={() => {
              setShowAttachSheet(false);
              setShowEmojis((v) => !v);
            }}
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
            data-testid="wa-thread-attach-btn"
            onClick={() => {
              setShowEmojis(false);
              setShowAttachSheet((v) => !v);
            }}
            aria-label="Attach poll, file, or media"
            aria-expanded={showAttachSheet}
            className={`w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer mb-0.5 ${
              showAttachSheet ? 'text-[#22d3ee]' : 'text-[#8696a0] hover:text-[#e9edef]'
            }`}
          >
            <Paperclip className="w-4.5 h-4.5" aria-hidden="true" />
          </button>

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

      {/* ── Portaled Modals (Poll Builder, Forward, Edit Draft, Message Info, Contact Picker, Lightbox) ── */}
      {pollBuilderOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Create Poll"
            data-testid="wa-poll-builder-modal"
            className="fixed inset-0 z-[110] bg-black/75 flex items-end sm:items-center justify-center p-4"
            onClick={() => setPollBuilderOpen(false)}
          >
            <form
              onSubmit={handleCreatePollSubmit}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[min(26rem,calc(100vw-2rem))] rounded-2xl bg-[#202c33] border border-[#2a3942] p-4 space-y-3 text-[#e9edef] shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Create Poll (Local Draft Hub)</h3>
                <button
                  type="button"
                  onClick={() => setPollBuilderOpen(false)}
                  aria-label="Close poll builder"
                  className="text-[#8696a0] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <input
                type="text"
                data-testid="wa-poll-question-input"
                value={pollQuestion}
                onChange={(e) => setPollQuestion(e.target.value)}
                placeholder="Ask a question…"
                aria-label="Poll question"
                className="w-full px-3 py-2 rounded-xl bg-[#111b21] border border-[#2a3942] focus:border-[#00a884] text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
              />
              <div className="space-y-2">
                {pollOptions.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      data-testid={`wa-poll-option-input-${idx}`}
                      value={opt}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPollOptions((prev) => prev.map((o, i) => (i === idx ? val : o)));
                      }}
                      placeholder={`Option ${idx + 1}`}
                      aria-label={`Poll option ${idx + 1}`}
                      className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[#111b21] border border-[#2a3942] focus:border-[#00a884] text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
                    />
                    {pollOptions.length > 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPollOptions((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Remove option ${idx + 1}`}
                        className="text-[#8696a0] hover:text-rose-400 cursor-pointer p-1"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
                {pollOptions.length < 4 && (
                  <button
                    type="button"
                    onClick={() => setPollOptions((prev) => [...prev, ''])}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#22d3ee] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add option</span>
                  </button>
                )}
              </div>
              <label className="flex items-center gap-2 text-xs text-[#d1d7db] cursor-pointer">
                <input
                  type="checkbox"
                  checked={pollMulti}
                  onChange={(e) => setPollMulti(e.target.checked)}
                  className="accent-[#00a884]"
                />
                <span>Allow multiple answers</span>
              </label>
              <button
                type="submit"
                data-testid="wa-poll-submit-btn"
                disabled={
                  !pollQuestion.trim() ||
                  pollOptions.map((o) => o.trim()).filter(Boolean).length < 2
                }
                className="w-full py-2.5 rounded-xl bg-[#00a884] hover:bg-[#25d366] disabled:bg-[#111b21] disabled:text-[#8696a0] text-[#0b141a] text-xs font-semibold cursor-pointer"
              >
                Create Poll
              </button>
            </form>
          </div>,
          document.body,
        )}

      {forwardMsg &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Forward message"
            data-testid="wa-forward-modal"
            className="fixed inset-0 z-[110] bg-black/75 flex items-end sm:items-center justify-center p-4"
            onClick={() => setForwardMsg(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[min(24rem,calc(100vw-2rem))] rounded-2xl bg-[#202c33] border border-[#2a3942] p-4 space-y-3 text-[#e9edef] shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Forward via 3s Undo Queue</h3>
                <button
                  type="button"
                  onClick={() => setForwardMsg(null)}
                  aria-label="Close forward modal"
                  className="text-[#8696a0] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <p className="text-xs text-[#8696a0] truncate bg-[#111b21] px-2.5 py-1.5 rounded-lg">
                {formatMessagePreview(forwardMsg)}
              </p>
              <ul className="max-h-56 overflow-y-auto space-y-1">
                {forwardTargets.map((target) => (
                  <li key={target.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onForwardMessage?.(target.id, forwardMsg);
                        setForwardMsg(null);
                      }}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-[#2a3942] text-left cursor-pointer"
                    >
                      <span
                        className="w-8 h-8 rounded-full text-xs font-bold text-white flex items-center justify-center shrink-0"
                        style={{ backgroundColor: target.avatarBg }}
                      >
                        {target.initials}
                      </span>
                      <span className="text-xs font-medium truncate">{target.contactName}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>,
          document.body,
        )}

      {editingMsg &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Edit local draft"
            data-testid="wa-edit-draft-modal"
            className="fixed inset-0 z-[110] bg-black/75 flex items-end sm:items-center justify-center p-4"
            onClick={() => setEditingMsg(null)}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!editDraftText.trim()) return;
                onEditLocalMessage?.(editingMsg.id, editDraftText);
                setEditingMsg(null);
              }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[min(24rem,calc(100vw-2rem))] rounded-2xl bg-[#202c33] border border-[#2a3942] p-4 space-y-3 text-[#e9edef] shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Edit Local Draft</h3>
                <button
                  type="button"
                  onClick={() => setEditingMsg(null)}
                  aria-label="Close edit modal"
                  className="text-[#8696a0] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <textarea
                rows={3}
                value={editDraftText}
                onChange={(e) => setEditDraftText(e.target.value)}
                aria-label="Edited message text"
                className="w-full px-3 py-2 rounded-xl bg-[#111b21] border border-[#2a3942] focus:border-[#00a884] text-xs text-[#e9edef] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!editDraftText.trim()}
                className="w-full py-2 rounded-xl bg-[#00a884] hover:bg-[#25d366] text-[#0b141a] text-xs font-semibold cursor-pointer"
              >
                Save Local Edit
              </button>
            </form>
          </div>,
          document.body,
        )}

      {infoMsg &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Message info"
            data-testid="wa-msg-info-modal"
            className="fixed inset-0 z-[110] bg-black/75 flex items-end sm:items-center justify-center p-4"
            onClick={() => setInfoMsg(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[min(22rem,calc(100vw-2rem))] rounded-2xl bg-[#202c33] border border-[#2a3942] p-4 space-y-2.5 text-[#e9edef] shadow-2xl text-xs"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Message Info</h3>
                <button
                  type="button"
                  onClick={() => setInfoMsg(null)}
                  aria-label="Close message info"
                  className="text-[#8696a0] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="space-y-1.5 text-[#d1d7db] bg-[#111b21] rounded-xl p-3">
                <p>
                  <span className="text-[#8696a0]">Local timestamp:</span>{' '}
                  {new Date(infoMsg.timestampMs).toLocaleString()}
                </p>
                <p>
                  <span className="text-[#8696a0]">Status:</span>{' '}
                  {getStatusTickMeta(infoMsg.status).label}
                </p>
                <p>
                  <span className="text-[#8696a0]">Delivery mode:</span>{' '}
                  {infoMsg.deliveryMode || (infoMsg.type === 'poll' ? 'local_poll' : 'local_draft')}
                </p>
                {infoMsg.editedLocally && (
                  <p className="text-[#22d3ee]">
                    Edited locally{infoMsg.editedAtLabel ? ` (${infoMsg.editedAtLabel})` : ''}
                  </p>
                )}
              </div>
              <p className="text-[11px] text-[#8696a0] leading-relaxed">
                Status reflects local JARVIS queue and Android handoff honestly — WhatsApp server read receipts are never spoofed.
              </p>
            </div>
          </div>,
          document.body,
        )}

      {contactShareOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Share saved contact"
            className="fixed inset-0 z-[110] bg-black/75 flex items-end sm:items-center justify-center p-4"
            onClick={() => setContactShareOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[min(22rem,calc(100vw-2rem))] rounded-2xl bg-[#202c33] border border-[#2a3942] p-4 space-y-2.5 text-[#e9edef] shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Share Contact Card</h3>
                <button
                  type="button"
                  onClick={() => setContactShareOpen(false)}
                  aria-label="Close contact picker"
                  className="text-[#8696a0] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              {savedContacts.length === 0 ? (
                <p className="text-xs text-[#8696a0] py-3">
                  No matching contacts saved yet.
                </p>
              ) : (
                <ul className="max-h-56 overflow-y-auto space-y-1">
                  {savedContacts.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setDraft(`👤 *${c.name}*\n📞 ${c.phone}`);
                          setContactShareOpen(false);
                          textareaRef.current?.focus();
                        }}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-[#2a3942] text-left cursor-pointer"
                      >
                        <span className="text-xs font-medium truncate">{c.name}</span>
                        <span className="text-[11px] font-mono text-[#8696a0] shrink-0">
                          {c.phone}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>,
          document.body,
        )}

      {/* ── Portaled Fullscreen Media Lightbox ─────────────────────── */}
      {lightboxMedia &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Media preview"
            onClick={() => setLightboxMedia(null)}
            className="fixed inset-0 z-[115] bg-black/92 flex flex-col items-center justify-center gap-3 p-4"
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
          </div>,
          document.body,
        )}
    </div>
  );
}
