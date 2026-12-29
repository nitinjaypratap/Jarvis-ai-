import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  CalendarClock,
  Camera,
  ChevronDown,
  ChevronUp,
  Edit3,
  Image as ImageIcon,
  Menu,
  MessageCircle,
  Phone,
  Search,
  Send,
  Trash2,
  Undo2,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { JarvisContact } from '../../types/jarvis';
import {
  formatScheduledCountdown,
  type ScheduledWhatsAppMessage,
} from '../../utils/appCentre';
import { loadExcludedChats } from '../../utils/jarvisV2Engine';
import {
  createWhatsAppPendingQueue,
  normalizeIncomingWaNotification,
  parseWhatsAppAutomationCommand,
  summarizeWhatsAppIntelligence,
  type RawIncomingWaNotification,
} from '../../utils/whatsappAutomation';
import {
  SMART_QUICK_REPLIES,
  appendMessageAndBumpThread,
  buildSeedWhatsAppThreads,
  ensureThreadForContact,
  filterWaThreads,
  formatTimeLabel,
  loadWaMediaGallery,
  loadWaNotifications,
  loadWaThreads,
  parseJarvisWaCommand,
  saveWaMediaGallery,
  saveWaNotifications,
  saveWaThreads,
  type WaChatFilter,
  type WaMediaItem,
  type WaMessage,
  type WaNotificationItem,
  type WaThreadRecord,
} from '../../utils/whatsappMode';
import { DualModeCameraModal, type CameraHudMode } from './DualModeCameraModal';
import { DualModeMicButton } from './DualModeMicButton';
import { FloatingJarvisOrb } from './FloatingJarvisOrb';
import { MediaSendPreviewModal } from './MediaSendPreviewModal';
import { SmartAlbumSheet } from './SmartAlbumSheet';
import { WhatsAppCallModal, type ActiveWaCall } from './WhatsAppCallModal';
import { StatusTicks, WhatsAppThreadView } from './WhatsAppThreadView';

interface UndoToastState {
  queueId?: string;
  messageId: string;
  threadId: string;
  label: string;
  previousThreads: WaThreadRecord[];
}

interface WhatsAppModeWorkspaceProps {
  contacts: JarvisContact[];
  scheduledMessages: ScheduledWhatsAppMessage[];
  onSaveScheduledMessage: (msg: ScheduledWhatsAppMessage) => void;
  onCancelScheduledMessage: (id: string) => void;
  onSendScheduledNow: (msg: ScheduledWhatsAppMessage) => void;
  onOpenMenu?: () => void;
  onOpenAppCentre?: () => void;
  onSpeakFeedback?: (text: string) => void;
  standalone?: boolean;
}

function getDefaultScheduleInputs(): { date: string; time: string } {
  const future = new Date(Date.now() + 60 * 60_000);
  const y = future.getFullYear();
  const m = String(future.getMonth() + 1).padStart(2, '0');
  const d = String(future.getDate()).padStart(2, '0');
  const hh = String(future.getHours()).padStart(2, '0');
  const mm = String(future.getMinutes()).padStart(2, '0');
  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}` };
}

/**
 * Complete direct WhatsApp-mode interface (WhatsApp only — zero Telegram or Email).
 * Strict top-to-bottom layout: Notifications -> Quick Composer & Action Bar -> Recent Chats.
 * Desktop renders a native split-pane with the active conversation on the right.
 */
export function WhatsAppModeWorkspace({
  contacts,
  scheduledMessages,
  onSaveScheduledMessage,
  onCancelScheduledMessage,
  onSendScheduledNow,
  onOpenMenu,
  onSpeakFeedback,
  standalone = false,
}: WhatsAppModeWorkspaceProps) {
  const [threads, setThreads] = useState<WaThreadRecord[]>(() =>
    loadWaThreads(buildSeedWhatsAppThreads()),
  );
  const [notifications, setNotifications] = useState<WaNotificationItem[]>(() =>
    loadWaNotifications(),
  );
  const [mediaGallery, setMediaGallery] = useState<WaMediaItem[]>(() => loadWaMediaGallery());

  // On desktop we show split-pane with first thread active; on mobile user opens thread with slide-in
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [mobileThreadOpen, setMobileThreadOpen] = useState(false);

  // Top Notifications Panel state (compact by default so no massive list pops up on launch)
  const [notifExpanded, setNotifExpanded] = useState(true);
  const [showAllNotifs, setShowAllNotifs] = useState(false);
  const [notifReplyDrafts, setNotifReplyDrafts] = useState<Record<string, string>>({});

  // Middle Quick Composer state
  const [composerRecipientId, setComposerRecipientId] = useState<string>(
    () => threads[0]?.id || '',
  );
  const [composerText, setComposerText] = useState('');
  const [voiceConfirmHint, setVoiceConfirmHint] = useState<string | null>(null);
  const [showInlineSchedule, setShowInlineSchedule] = useState(false);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [schedDate, setSchedDate] = useState(() => getDefaultScheduleInputs().date);
  const [schedTime, setSchedTime] = useState(() => getDefaultScheduleInputs().time);
  const [schedNote, setSchedNote] = useState('');
  const [schedError, setSchedError] = useState<string | null>(null);

  // Bottom Recent Chats state
  const [chatSearch, setChatSearch] = useState('');
  const [chatFilter, setChatFilter] = useState<WaChatFilter>('all');

  // Overlays: Camera, Smart Album, Send Preview, Calling Modal, Undo Toast
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraHudMode>('standard');
  const [albumOpen, setAlbumOpen] = useState(false);
  const [previewItems, setPreviewItems] = useState<WaMediaItem[]>([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewTargetThreadId, setPreviewTargetThreadId] = useState<string | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveWaCall | null>(null);
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);

  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const schedNoteRef = useRef<HTMLInputElement | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingQueueRef = useRef<ReturnType<typeof createWhatsAppPendingQueue> | null>(null);
  const threadsRef = useRef<WaThreadRecord[]>(threads);
  threadsRef.current = threads;

  if (!pendingQueueRef.current) {
    pendingQueueRef.current = createWhatsAppPendingQueue({
      onFlushed: (_item, result) => {
        setUndoToast((curr) => (curr?.queueId === _item.queueId ? null : curr));
        setVoiceConfirmHint(`[${result.status}] ${result.message}`);
      },
    });
  }

  useEffect(() => {
    saveWaThreads(threads);
  }, [threads]);

  useEffect(() => {
    saveWaNotifications(notifications);
  }, [notifications]);

  useEffect(() => {
    saveWaMediaGallery(mediaGallery);
  }, [mediaGallery]);

  useEffect(() => {
    if (!composerRecipientId && threads[0]?.id) {
      setComposerRecipientId(threads[0].id);
    }
  }, [composerRecipientId, threads]);

  // Live native WhatsApp notification bridge (respects Privacy Shield exclusions)
  useEffect(() => {
    const onNativeWaNotif = (ev: Event) => {
      const detail = (ev as CustomEvent<RawIncomingWaNotification>).detail;
      if (!detail) return;
      const normalized = normalizeIncomingWaNotification(detail, loadExcludedChats());
      if (!normalized) return;
      setNotifications((prev) => [normalized, ...prev.filter((n) => n.id !== normalized.id)].slice(0, 40));
    };
    window.addEventListener('jarvis-whatsapp-notification', onNativeWaNotif);
    return () => {
      window.removeEventListener('jarvis-whatsapp-notification', onNativeWaNotif);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      pendingQueueRef.current?.dispose();
    };
  }, []);

  const showUndo = (toast: UndoToastState) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoToast(toast);
    undoTimerRef.current = setTimeout(() => {
      setUndoToast((curr) => (curr?.messageId === toast.messageId ? null : curr));
    }, 3000);
  };

  const handleUndoSend = () => {
    if (!undoToast) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    if (undoToast.queueId) {
      pendingQueueRef.current?.cancelPending(undoToast.queueId);
    }
    setThreads(undoToast.previousThreads);
    setVoiceConfirmHint('Send cancelled within 3-second undo window.');
    setUndoToast(null);
  };

  const openThread = (threadId: string) => {
    setSelectedThreadId(threadId);
    setComposerRecipientId(threadId);
    setMobileThreadOpen(true);
    setThreads((prev) =>
      prev.map((t) => (t.id === threadId ? { ...t, unreadCount: 0 } : t)),
    );
    setNotifications((prev) =>
      prev.map((n) => (n.threadId === threadId ? { ...n, unread: false } : n)),
    );
  };

  const sendTextToThread = (threadId: string, rawText: string) => {
    const text = rawText.trim();
    if (!text || !threadId) return;
    const target = threadsRef.current.find((t) => t.id === threadId);
    const queued = pendingQueueRef.current?.enqueue({
      recipientName: target?.contactName || 'WhatsApp Contact',
      recipientPhone: target?.phone || '',
      threadId,
      text,
    });
    const now = new Date();
    const msg: WaMessage = {
      id: `msg-${now.getTime()}-${Math.random().toString(36).slice(2, 5)}`,
      threadId,
      sender: 'me',
      type: 'text',
      text,
      timestampMs: now.getTime(),
      timeLabel: formatTimeLabel(now),
      status: 'sent',
    };
    setThreads((prev) => {
      const next = appendMessageAndBumpThread(prev, threadId, msg);
      showUndo({
        queueId: queued?.queueId,
        messageId: msg.id,
        threadId,
        label: 'Draft queued (3s undo)',
        previousThreads: prev,
      });
      return next;
    });
    setNotifications((prev) =>
      prev.map((n) => (n.threadId === threadId ? { ...n, unread: false } : n)),
    );
  };

  const sendVoiceToThread = (threadId: string, durationSec: number, waveform: number[]) => {
    if (!threadId) return;
    const now = new Date();
    const msg: WaMessage = {
      id: `voice-${now.getTime()}-${Math.random().toString(36).slice(2, 5)}`,
      threadId,
      sender: 'me',
      type: 'voice',
      voiceDurationSec: Math.max(1, durationSec),
      waveform,
      timestampMs: now.getTime(),
      timeLabel: formatTimeLabel(now),
      status: 'sent',
    };
    setThreads((prev) => {
      const next = appendMessageAndBumpThread(prev, threadId, msg);
      showUndo({
        messageId: msg.id,
        threadId,
        label: 'Voice note saved locally',
        previousThreads: prev,
      });
      return next;
    });
  };

  const handleSendMedia = (payload: {
    threadId: string;
    items: WaMediaItem[];
    caption: string;
    isHd: boolean;
    viewOnce: boolean;
  }) => {
    const now = new Date();
    const msg: WaMessage = {
      id: `media-${now.getTime()}-${Math.random().toString(36).slice(2, 5)}`,
      threadId: payload.threadId,
      sender: 'me',
      type: 'media',
      mediaItems: payload.items.map((m) => ({
        id: m.id,
        url: m.url,
        title: m.title,
        kind: m.kind,
        isArCapture: m.isArCapture,
        durationSec: m.durationSec,
      })),
      caption: payload.caption || undefined,
      isHd: payload.isHd,
      viewOnce: payload.viewOnce,
      timestampMs: now.getTime(),
      timeLabel: formatTimeLabel(now),
      status: 'sent',
    };
    setThreads((prev) => appendMessageAndBumpThread(prev, payload.threadId, msg));
    setPreviewOpen(false);
    setPreviewItems([]);
    openThread(payload.threadId);
  };

  const handleCameraCaptured = (item: WaMediaItem) => {
    setMediaGallery((prev) => [item, ...prev]);
    setCameraOpen(false);
    setPreviewItems([item]);
    setPreviewTargetThreadId(selectedThreadId || composerRecipientId || threads[0]?.id || null);
    setPreviewOpen(true);
  };

  const handleOpenAlbumPreview = (selected: WaMediaItem[]) => {
    setAlbumOpen(false);
    setPreviewItems(selected);
    setPreviewTargetThreadId(selectedThreadId || composerRecipientId || threads[0]?.id || null);
    setPreviewOpen(true);
  };

  const startCallForThread = (threadId: string, mode: 'voice' | 'video') => {
    const target = threads.find((t) => t.id === threadId) || threads[0];
    if (!target) return;
    setActiveCall({
      contactName: target.contactName,
      phone: target.phone,
      initials: target.initials,
      avatarBg: target.avatarBg,
      mode,
    });
  };

  const handleInlineScheduleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSchedError(null);
    const target = threads.find((t) => t.id === composerRecipientId) || threads[0];
    const body = (schedNote.trim() || composerText.trim());
    if (!target) {
      setSchedError('Pick a recipient first.');
      return;
    }
    if (!body) {
      setSchedError('Type or dictate a message to schedule.');
      return;
    }
    const when = new Date(`${schedDate}T${schedTime}:00`);
    if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) {
      setSchedError('Choose a future date and time.');
      return;
    }
    const record: ScheduledWhatsAppMessage = {
      id: editingScheduleId || `sched_wa_${Date.now()}`,
      contactName: target.contactName,
      phone: target.phone,
      message: body,
      scheduledAtIso: when.toISOString(),
      status: 'scheduled',
      createdAtIso: new Date().toISOString(),
    };
    onSaveScheduledMessage(record);
    setEditingScheduleId(null);
    setSchedNote('');
    setComposerText('');
    setShowInlineSchedule(false);
    setChatFilter('scheduled');
    onSpeakFeedback?.(`Scheduled WhatsApp message for ${target.contactName}.`);
  };

  const handleJarvisVoiceCommand = (rawCommand: string) => {
    const autoIntent = parseWhatsAppAutomationCommand(rawCommand, contacts, threads);

    if (autoIntent.kind === 'UNREAD_SUMMARY') {
      const intel = summarizeWhatsAppIntelligence({
        mode: 'unread',
        threads,
        notifications,
        excludedChats: loadExcludedChats(),
      });
      setVoiceConfirmHint(intel.summaryText);
      onSpeakFeedback?.(intel.summaryText);
      return;
    }

    if (autoIntent.kind === 'CONTACT_CONTEXT') {
      const intel = summarizeWhatsAppIntelligence({
        mode: 'contact',
        contactQuery: autoIntent.contactQuery,
        threads,
        notifications,
        excludedChats: loadExcludedChats(),
      });
      setVoiceConfirmHint(intel.summaryText);
      onSpeakFeedback?.(intel.summaryText);
      return;
    }

    if (
      (autoIntent.kind === 'SEND_MESSAGE' || autoIntent.kind === 'OPEN_CHAT' || autoIntent.kind === 'SEND_LAST_PHOTO') &&
      autoIntent.resolution.status === 'NEEDS_DISAMBIGUATION'
    ) {
      const names = autoIntent.resolution.candidates.map((c) => c.name).join(', ');
      const prompt = `Multiple contacts match "${autoIntent.contactQuery}": ${names}. Choose one before sending.`;
      setVoiceConfirmHint(prompt);
      onSpeakFeedback?.(prompt);
      return;
    }

    const parsed = parseJarvisWaCommand(rawCommand, threads, contacts);

    if (parsed.kind === 'OPEN_CAMERA') {
      setCameraMode(parsed.mode);
      setCameraOpen(true);
      onSpeakFeedback?.(parsed.mode === 'ar' ? 'Opening AR HUD camera.' : 'Opening camera.');
      return;
    }

    if (parsed.kind === 'SEND_LAST_PHOTO') {
      const latest = mediaGallery[0];
      if (!latest) return;
      let targetId = parsed.matchedThreadId || selectedThreadId || composerRecipientId;
      if (!parsed.matchedThreadId && parsed.matchedName) {
        const ensured = ensureThreadForContact(threads, parsed.matchedName, parsed.matchedPhone || '');
        setThreads(ensured.threads);
        targetId = ensured.threadId;
      }
      setPreviewItems([latest]);
      setPreviewTargetThreadId(targetId || threads[0]?.id || null);
      setPreviewOpen(true);
      onSpeakFeedback?.(`Ready to send latest photo to ${parsed.matchedName || 'recipient'}.`);
      return;
    }

    if (parsed.kind === 'SEND_MESSAGE') {
      let targetId = parsed.matchedThreadId;
      if (!targetId) {
        const ensured = ensureThreadForContact(
          threads,
          parsed.matchedName || parsed.contactQuery,
          parsed.matchedPhone || '',
        );
        setThreads(ensured.threads);
        targetId = ensured.threadId;
      }
      setComposerRecipientId(targetId);
      setComposerText(parsed.messageBody);
      setVoiceConfirmHint(
        `Ready for ${parsed.matchedName || parsed.contactQuery} — tap Send to confirm`,
      );
      setMobileThreadOpen(false);
      onSpeakFeedback?.(`Draft ready for ${parsed.matchedName || parsed.contactQuery}. Tap Send to confirm.`);
      return;
    }

    if (parsed.kind === 'CALL') {
      const targetId = parsed.matchedThreadId || composerRecipientId || threads[0]?.id;
      if (targetId) {
        startCallForThread(targetId, parsed.video ? 'video' : 'voice');
      }
      return;
    }

    if (parsed.kind === 'OPEN_CHAT' && parsed.matchedThreadId) {
      openThread(parsed.matchedThreadId);
      return;
    }

    // Fallback: populate quick composer for easy edit & 1-tap send
    setComposerText(rawCommand);
    setVoiceConfirmHint('Drafted into composer — pick a contact and tap Send');
  };

  const unreadNotifsCount = notifications.filter((n) => n.unread).length;
  const totalUnreadChats = threads.reduce((acc, t) => acc + t.unreadCount, 0);
  const scheduledPending = useMemo(
    () =>
      scheduledMessages
        .filter((m) => m.status === 'scheduled')
        .sort(
          (a, b) =>
            new Date(a.scheduledAtIso).getTime() - new Date(b.scheduledAtIso).getTime(),
        ),
    [scheduledMessages],
  );

  const visibleNotifs = showAllNotifs ? notifications : notifications.slice(0, 2);
  const filteredChats = useMemo(
    () => filterWaThreads(threads, chatFilter, chatSearch),
    [threads, chatFilter, chatSearch],
  );
  const activeRecipient =
    threads.find((t) => t.id === composerRecipientId) || threads[0] || null;
  const desktopActiveThread =
    threads.find((t) => t.id === selectedThreadId) || threads[0] || null;

  const undoToastNode =
    undoToast &&
    (() => {
      const node = (
        <div
          role="status"
          aria-live="polite"
          data-testid="wa-undo-toast"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[105] flex items-center gap-3 px-4 py-2.5 rounded-full bg-[#202c33] border border-[#2a3942] shadow-2xl text-[#e9edef] text-xs font-medium wa-slide-up max-w-[calc(100vw-2rem)]"
        >
          <span className="truncate">{undoToast.label}</span>
          <button
            type="button"
            data-testid="wa-undo-btn"
            onClick={handleUndoSend}
            className="inline-flex items-center gap-1 text-[#25d366] hover:text-[#53bdeb] font-semibold cursor-pointer shrink-0"
          >
            <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Undo</span>
          </button>
        </div>
      );
      return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
    })();

  return (
    <div
      data-testid="wa-mode-workspace"
      className={`w-full max-w-full min-w-0 bg-[#0b141a] text-[#e9edef] overflow-hidden flex flex-col ${
        standalone ? 'h-[100dvh]' : 'rounded-2xl border border-[#2a3942] min-h-[76dvh]'
      }`}
    >
      {/* Clean Authentic WhatsApp Top Bar */}
      <header
        className={`items-center justify-between gap-2 px-3 sm:px-4 h-14 bg-[#202c33] border-b border-[#2a3942] shrink-0 ${
          mobileThreadOpen ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {onOpenMenu && (
            <button
              type="button"
              onClick={onOpenMenu}
              aria-label="Open JARVIS menu"
              className="w-9 h-9 rounded-full hover:bg-[#2a3942] text-[#e9edef] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
          <span className="text-base font-bold tracking-tight text-[#e9edef] whitespace-nowrap">
            WhatsApp
          </span>
          <span className="text-xs font-medium text-[#22d3ee]/90 whitespace-nowrap">
            JARVIS
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="wa-header-camera-btn"
            onClick={() => {
              setCameraMode('standard');
              setCameraOpen(true);
            }}
            aria-label="Open camera"
            className="w-9 h-9 rounded-full hover:bg-[#2a3942] text-[#e9edef] flex items-center justify-center cursor-pointer"
          >
            <Camera className="w-4.5 h-4.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="wa-header-ar-camera-btn"
            onClick={() => {
              setCameraMode('ar');
              setCameraOpen(true);
            }}
            aria-label="Open AR HUD camera"
            title="AR HUD Camera"
            className="px-2.5 py-1.5 rounded-full bg-[#0b141a] border border-[#22d3ee]/45 text-[11px] font-semibold text-[#22d3ee] hover:bg-[#22d3ee]/10 cursor-pointer whitespace-nowrap"
          >
            AR Cam
          </button>
        </div>
      </header>

      {/* Main Split-Pane Layout (Desktop side-by-side, Mobile slide-in thread) */}
      <div className="relative flex-1 min-h-0 flex w-full overflow-hidden">
        {/* LEFT / PRIMARY PANE — Strict Top-to-Bottom: Notifications → Quick Composer → Recent Chats */}
        <div
          className={`flex flex-col w-full lg:w-[440px] xl:w-[470px] lg:shrink-0 lg:border-r lg:border-[#2a3942] bg-[#0b141a] overflow-y-auto overflow-x-hidden min-w-0 pb-20 ${
            mobileThreadOpen ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* ── 1. TOP: NOTIFICATIONS PANEL ───────────────────────────── */}
          <section
            aria-label="WhatsApp Notifications"
            data-testid="wa-notifications-panel"
            className="bg-[#111b21] border-b border-[#2a3942] px-3 py-2.5 space-y-2 shrink-0"
          >
            <div className="flex items-center justify-between gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setNotifExpanded((v) => !v)}
                aria-expanded={notifExpanded}
                className="flex items-center gap-2 min-w-0 cursor-pointer"
              >
                <Bell className="w-4 h-4 text-[#00a884] shrink-0" aria-hidden="true" />
                <span className="text-xs font-semibold text-[#e9edef] whitespace-nowrap">
                  Notifications
                </span>
                {unreadNotifsCount > 0 && (
                  <span
                    data-testid="wa-notif-unread-badge"
                    className="px-1.5 py-0.5 rounded-full bg-[#25d366] text-[#0b141a] text-[10px] font-bold tabular-nums"
                  >
                    {unreadNotifsCount}
                  </span>
                )}
                {notifExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5 text-[#8696a0]" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-[#8696a0]" aria-hidden="true" />
                )}
              </button>

              {notifications.length > 0 && (
                <div className="flex items-center gap-2 shrink-0">
                  {notifExpanded && notifications.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setShowAllNotifs((v) => !v)}
                      className="text-[11px] font-medium text-[#00a884] hover:text-[#25d366] cursor-pointer whitespace-nowrap"
                    >
                      {showAllNotifs ? 'Show less' : `Show all (${notifications.length})`}
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="wa-notif-clear-all-btn"
                    onClick={() => setNotifications([])}
                    className="text-[11px] text-[#8696a0] hover:text-[#e9edef] cursor-pointer whitespace-nowrap"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            {notifExpanded && (
              <>
                {notifications.length === 0 ? (
                  <p className="text-xs text-[#8696a0] py-1">No new WhatsApp notifications.</p>
                ) : (
                  <div className="space-y-2">
                    {visibleNotifs.map((notif) => {
                      const replyVal = notifReplyDrafts[notif.id] || '';
                      return (
                        <div
                          key={notif.id}
                          data-testid={`wa-notif-card-${notif.id}`}
                          className="rounded-xl bg-[#202c33] px-3 py-2 space-y-2 min-w-0"
                        >
                          <div className="flex items-start justify-between gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => openThread(notif.threadId)}
                              className="text-left min-w-0 flex-1 cursor-pointer"
                            >
                              <div className="flex items-center gap-1.5 text-xs">
                                <span className="font-semibold text-[#e9edef] truncate">
                                  {notif.sender}
                                </span>
                                <span className="text-[#8696a0] shrink-0">· {notif.timeLabel}</span>
                              </div>
                              <p className="text-xs text-[#d1d7db]/85 truncate">
                                {notif.preview}
                              </p>
                            </button>

                            <button
                              type="button"
                              aria-label={`Dismiss notification from ${notif.sender}`}
                              onClick={() =>
                                setNotifications((prev) =>
                                  prev.filter((item) => item.id !== notif.id),
                                )
                              }
                              className="w-6 h-6 rounded-full hover:bg-[#2a3942] text-[#8696a0] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>

                          {/* Inline Quick Reply (Type + Dual-Mode Mic) */}
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const clean = replyVal.trim();
                              if (!clean) return;
                              sendTextToThread(notif.threadId, clean);
                              setNotifReplyDrafts((prev) => ({ ...prev, [notif.id]: '' }));
                              setNotifications((prev) =>
                                prev.filter((item) => item.id !== notif.id),
                              );
                            }}
                            className="flex items-center gap-1.5 min-w-0"
                          >
                            <input
                              type="text"
                              data-testid={`wa-notif-reply-input-${notif.id}`}
                              value={replyVal}
                              onChange={(e) =>
                                setNotifReplyDrafts((prev) => ({
                                  ...prev,
                                  [notif.id]: e.target.value,
                                }))
                              }
                              placeholder={`Quick reply to ${notif.sender.split(' ')[0]}…`}
                              aria-label={`Quick reply to ${notif.sender}`}
                              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#111b21] border border-[#2a3942] focus:border-[#00a884] text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
                            />
                            <DualModeMicButton
                              value={replyVal}
                              onChangeValue={(next) =>
                                setNotifReplyDrafts((prev) => ({
                                  ...prev,
                                  [notif.id]: next,
                                }))
                              }
                              onVoiceNoteReady={(sec, wf) => {
                                sendVoiceToThread(notif.threadId, sec, wf);
                                setNotifications((prev) =>
                                  prev.filter((item) => item.id !== notif.id),
                                );
                              }}
                              size="xs"
                              variant="subtle"
                              label={`Voice reply to ${notif.sender}`}
                            />
                            <button
                              type="submit"
                              data-testid={`wa-notif-reply-send-${notif.id}`}
                              disabled={!replyVal.trim()}
                              aria-label={`Send reply to ${notif.sender}`}
                              className="w-8 h-8 rounded-lg bg-[#00a884] hover:bg-[#25d366] disabled:bg-[#111b21] disabled:text-[#8696a0] text-[#0b141a] flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </form>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </section>

          {/* ── 2. MIDDLE: QUICK MESSAGE COMPOSER & ACTION BAR ────────── */}
          <section
            aria-label="Quick Message Composer"
            data-testid="wa-quick-composer"
            className="bg-[#111b21] border-b border-[#2a3942] px-3 py-3 space-y-2.5 shrink-0"
          >
            {/* Quick-Contact Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {threads.slice(0, 5).map((t) => {
                const selected = t.id === composerRecipientId;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setComposerRecipientId(t.id);
                      setVoiceConfirmHint(null);
                    }}
                    className={`inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[#005c4b] text-[#e9edef] ring-1 ring-[#00a884]'
                        : 'bg-[#202c33] text-[#d1d7db] hover:bg-[#2a3942]'
                    }`}
                  >
                    <span
                      className="w-5 h-5 rounded-full text-[9px] font-bold text-white flex items-center justify-center"
                      style={{ backgroundColor: t.avatarBg }}
                    >
                      {t.initials}
                    </span>
                    <span>{t.contactName.split(' ')[0]}</span>
                  </button>
                );
              })}
            </div>

            {/* Recipient Dropdown + Voice Confirm Banner */}
            <div className="flex items-center gap-2 min-w-0">
              <label htmlFor="wa-composer-recipient" className="text-[11px] text-[#8696a0] shrink-0">
                To
              </label>
              <div className="relative flex-1 min-w-0">
                <select
                  id="wa-composer-recipient"
                  data-testid="wa-composer-recipient-select"
                  value={composerRecipientId}
                  onChange={(e) => setComposerRecipientId(e.target.value)}
                  className="w-full appearance-none pl-2.5 pr-8 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs font-medium text-[#e9edef] focus:outline-none focus:border-[#00a884] cursor-pointer"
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

            {voiceConfirmHint && (
              <div
                data-testid="wa-voice-confirm-banner"
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0b141a] border border-[#22d3ee]/45 text-[11px] text-[#22d3ee]"
              >
                <span className="truncate">{voiceConfirmHint}</span>
                <button
                  type="button"
                  onClick={() => setVoiceConfirmHint(null)}
                  aria-label="Dismiss voice hint"
                  className="text-[#8696a0] hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* 3 Smart Quick-Reply Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto">
              {SMART_QUICK_REPLIES.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setComposerText(chip)}
                  className="px-2.5 py-1 rounded-full bg-[#202c33] hover:bg-[#005c4b] text-[11px] font-medium text-[#e9edef] border border-[#2a3942] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  {chip}
                </button>
              ))}
            </div>

            {/* Message Input + Dual-Mode Mic + Send */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!composerText.trim() || !activeRecipient) return;
                sendTextToThread(activeRecipient.id, composerText);
                setComposerText('');
                setVoiceConfirmHint(null);
              }}
              className="flex items-center gap-1.5 min-w-0"
            >
              <input
                ref={composerInputRef}
                type="text"
                data-testid="wa-composer-input"
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                placeholder={
                  activeRecipient
                    ? `Message ${activeRecipient.contactName.split(' ')[0]}…`
                    : 'Type a WhatsApp message…'
                }
                aria-label="Quick WhatsApp message input"
                className="flex-1 min-w-0 px-3 py-2.5 rounded-full bg-[#202c33] border border-[#2a3942] focus:border-[#00a884] text-sm text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
              />
              <DualModeMicButton
                value={composerText}
                onChangeValue={setComposerText}
                onVoiceNoteReady={(sec, wf) => {
                  if (activeRecipient) sendVoiceToThread(activeRecipient.id, sec, wf);
                }}
                inputRef={composerInputRef}
                size="sm"
                variant="subtle"
                label="Tap to dictate or hold for voice note"
                testId="wa-composer-mic-btn"
              />
              <button
                type="submit"
                data-testid="wa-composer-send-btn"
                disabled={!composerText.trim() || !activeRecipient}
                aria-label="Send WhatsApp message"
                className="w-9 h-9 rounded-full bg-[#00a884] hover:bg-[#25d366] disabled:bg-[#202c33] disabled:text-[#8696a0] text-[#0b141a] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>

            {/* Quick Action Bar: Voice Call | Video Call | Schedule | Camera | Album */}
            <div className="grid grid-cols-5 gap-1.5 pt-0.5">
              <button
                type="button"
                data-testid="wa-action-voice-call"
                onClick={() => activeRecipient && startCallForThread(activeRecipient.id, 'voice')}
                className="flex flex-col items-center justify-center gap-0.5 py-2 rounded-xl bg-[#202c33] hover:bg-[#2a3942] text-[10px] font-medium text-[#e9edef] cursor-pointer"
              >
                <Phone className="w-4 h-4 text-[#25d366]" aria-hidden="true" />
                <span>Call</span>
              </button>
              <button
                type="button"
                data-testid="wa-action-video-call"
                onClick={() => activeRecipient && startCallForThread(activeRecipient.id, 'video')}
                className="flex flex-col items-center justify-center gap-0.5 py-2 rounded-xl bg-[#202c33] hover:bg-[#2a3942] text-[10px] font-medium text-[#e9edef] cursor-pointer"
              >
                <Video className="w-4 h-4 text-[#53bdeb]" aria-hidden="true" />
                <span>Video</span>
              </button>
              <button
                type="button"
                data-testid="wa-action-schedule"
                onClick={() => setShowInlineSchedule((v) => !v)}
                aria-expanded={showInlineSchedule}
                className={`flex flex-col items-center justify-center gap-0.5 py-2 rounded-xl text-[10px] font-medium cursor-pointer ${
                  showInlineSchedule
                    ? 'bg-[#005c4b] text-[#e9edef]'
                    : 'bg-[#202c33] hover:bg-[#2a3942] text-[#e9edef]'
                }`}
              >
                <CalendarClock className="w-4 h-4 text-[#00a884]" aria-hidden="true" />
                <span>Schedule</span>
              </button>
              <button
                type="button"
                data-testid="wa-action-camera"
                onClick={() => {
                  setCameraMode('standard');
                  setCameraOpen(true);
                }}
                className="flex flex-col items-center justify-center gap-0.5 py-2 rounded-xl bg-[#202c33] hover:bg-[#2a3942] text-[10px] font-medium text-[#e9edef] cursor-pointer"
              >
                <Camera className="w-4 h-4 text-[#22d3ee]" aria-hidden="true" />
                <span>Camera</span>
              </button>
              <button
                type="button"
                data-testid="wa-action-album"
                onClick={() => setAlbumOpen(true)}
                className="flex flex-col items-center justify-center gap-0.5 py-2 rounded-xl bg-[#202c33] hover:bg-[#2a3942] text-[10px] font-medium text-[#e9edef] cursor-pointer"
              >
                <ImageIcon className="w-4 h-4 text-[#25d366]" aria-hidden="true" />
                <span>Album</span>
              </button>
            </div>

            {/* Inline Date/Time Schedule Picker (Type + Mic Note) */}
            {showInlineSchedule && (
              <form
                onSubmit={handleInlineScheduleSubmit}
                data-testid="wa-inline-schedule-form"
                className="rounded-xl bg-[#0b141a] border border-[#2a3942] p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#e9edef]">
                    {editingScheduleId ? 'Edit Scheduled Message' : 'Schedule WhatsApp Message'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowInlineSchedule(false);
                      setEditingScheduleId(null);
                      setSchedError(null);
                    }}
                    aria-label="Close schedule picker"
                    className="text-[#8696a0] hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    ref={schedNoteRef}
                    type="text"
                    value={schedNote}
                    onChange={(e) => setSchedNote(e.target.value)}
                    placeholder="Scheduled message / note…"
                    aria-label="Scheduled message note"
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none focus:border-[#00a884]"
                  />
                  <DualModeMicButton
                    value={schedNote}
                    onChangeValue={setSchedNote}
                    inputRef={schedNoteRef}
                    size="xs"
                    variant="subtle"
                    label="Dictate schedule note"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={schedDate}
                    onChange={(e) => setSchedDate(e.target.value)}
                    aria-label="Schedule date"
                    className="px-2.5 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef] focus:outline-none focus:border-[#00a884]"
                  />
                  <input
                    type="time"
                    value={schedTime}
                    onChange={(e) => setSchedTime(e.target.value)}
                    aria-label="Schedule time"
                    className="px-2.5 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef] focus:outline-none focus:border-[#00a884]"
                  />
                </div>

                {schedError && (
                  <p role="alert" className="text-[11px] text-rose-400">
                    {schedError}
                  </p>
                )}

                <button
                  type="submit"
                  className="w-full py-2 rounded-lg bg-[#00a884] hover:bg-[#25d366] text-[#0b141a] text-xs font-semibold cursor-pointer"
                >
                  {editingScheduleId ? 'Update Schedule' : 'Save Schedule'}
                </button>
              </form>
            )}
          </section>

          {/* ── 3. BOTTOM: RECENT CHATS LIST + SEARCH + FILTERS ───────── */}
          <section
            aria-label="Recent WhatsApp Chats"
            data-testid="wa-recent-chats"
            className="flex-1 bg-[#111b21] px-3 py-3 space-y-2.5 min-w-0"
          >
            {/* Search Bar (Type + Dual-Mode Mic) */}
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#202c33]">
              <Search className="w-4 h-4 text-[#8696a0] shrink-0" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="text"
                data-testid="wa-search-input"
                value={chatSearch}
                onChange={(e) => setChatSearch(e.target.value)}
                placeholder="Search chats…"
                aria-label="Search WhatsApp chats"
                className="flex-1 min-w-0 bg-transparent text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none py-1"
              />
              {chatSearch && (
                <button
                  type="button"
                  onClick={() => setChatSearch('')}
                  aria-label="Clear search"
                  className="text-[#8696a0] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
              <DualModeMicButton
                value={chatSearch}
                onChangeValue={setChatSearch}
                inputRef={searchInputRef}
                size="xs"
                variant="subtle"
                label="Dictate chat search"
              />
            </div>

            {/* Filter Pills: All | Unread | Groups | Scheduled */}
            <div
              role="tablist"
              aria-label="Filter chats"
              className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'unread', label: totalUnreadChats > 0 ? `Unread (${totalUnreadChats})` : 'Unread' },
                  { id: 'groups', label: 'Groups' },
                  {
                    id: 'scheduled',
                    label:
                      scheduledPending.length > 0
                        ? `Scheduled (${scheduledPending.length})`
                        : 'Scheduled',
                  },
                ] as const
              ).map((pill) => {
                const active = chatFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`wa-filter-${pill.id}`}
                    onClick={() => setChatFilter(pill.id)}
                    className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#00a884]/20 text-[#25d366]'
                        : 'bg-[#202c33] text-[#8696a0] hover:text-[#e9edef]'
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            {/* Scheduled Tab View */}
            {chatFilter === 'scheduled' ? (
              <div data-testid="wa-scheduled-list" className="space-y-2 pb-16">
                {scheduledPending.length === 0 ? (
                  <p className="text-xs text-[#8696a0] text-center py-8">
                    No scheduled messages. Tap <strong>Schedule</strong> above to queue one.
                  </p>
                ) : (
                  scheduledPending.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl bg-[#202c33] p-3 space-y-1.5 min-w-0"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#e9edef] truncate">
                          {item.contactName}
                        </span>
                        <span className="text-[11px] text-[#25d366] shrink-0">
                          {formatScheduledCountdown(item.scheduledAtIso)}
                        </span>
                      </div>
                      <p className="text-xs text-[#d1d7db] break-words">{item.message}</p>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[10px] text-[#8696a0] tabular-nums">
                          {new Date(item.scheduledAtIso).toLocaleString('en-US', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onSendScheduledNow(item)}
                            className="px-2.5 py-1 rounded-lg bg-[#00a884] text-[#0b141a] text-[11px] font-semibold cursor-pointer"
                          >
                            Send Now
                          </button>
                          <button
                            type="button"
                            aria-label={`Edit scheduled message to ${item.contactName}`}
                            onClick={() => {
                              const dt = new Date(item.scheduledAtIso);
                              setEditingScheduleId(item.id);
                              setSchedNote(item.message);
                              setSchedDate(
                                `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`,
                              );
                              setSchedTime(
                                `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`,
                              );
                              const matched = threads.find(
                                (t) => t.contactName === item.contactName || t.phone === item.phone,
                              );
                              if (matched) setComposerRecipientId(matched.id);
                              setShowInlineSchedule(true);
                            }}
                            className="p-1.5 rounded-lg bg-[#111b21] text-[#8696a0] hover:text-[#e9edef] cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Cancel scheduled message to ${item.contactName}`}
                            onClick={() => onCancelScheduledMessage(item.id)}
                            className="p-1.5 rounded-lg bg-[#111b21] text-[#8696a0] hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : (
              /* Recent Chat Rows */
              <ul className="divide-y divide-[#202c33] pb-16">
                {filteredChats.length === 0 ? (
                  <li className="text-xs text-[#8696a0] text-center py-8">
                    No matching chats found.
                  </li>
                ) : (
                  filteredChats.map((thread) => {
                    const isSelected = desktopActiveThread?.id === thread.id;
                    return (
                      <li key={thread.id}>
                        <button
                          type="button"
                          data-testid={`wa-chat-row-${thread.id}`}
                          onClick={() => openThread(thread.id)}
                          className={`w-full flex items-center gap-3 px-2 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                            isSelected
                              ? 'lg:bg-[#2a3942]'
                              : 'hover:bg-[#202c33]'
                          }`}
                        >
                          <div
                            className="w-11 h-11 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0"
                            style={{ backgroundColor: thread.avatarBg }}
                          >
                            {thread.kind === 'group' ? (
                              <Users className="w-5 h-5" aria-hidden="true" />
                            ) : (
                              thread.initials
                            )}
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-[#e9edef] truncate">
                                {thread.contactName}
                              </span>
                              <span
                                className={`text-[11px] tabular-nums shrink-0 ${
                                  thread.unreadCount > 0
                                    ? 'text-[#25d366] font-medium'
                                    : 'text-[#8696a0]'
                                }`}
                              >
                                {thread.timeLabel}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2 mt-0.5">
                              <div className="flex items-center gap-1 min-w-0 flex-1">
                                {thread.lastMessageFromMe && (
                                  <StatusTicks status={thread.lastMessageStatus ?? 'read'} />
                                )}
                                <p className="text-xs text-[#8696a0] truncate">
                                  {thread.lastMessage}
                                </p>
                              </div>
                              {thread.unreadCount > 0 && (
                                <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#25d366] text-[#0b141a] text-[10px] font-bold flex items-center justify-center tabular-nums shrink-0">
                                  {thread.unreadCount}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            )}
          </section>
        </div>

        {/* RIGHT / SLIDE-IN PANE — Native WhatsApp Thread View */}
        <div
          className={`flex-1 min-w-0 h-full overflow-hidden bg-[#0b141a] ${
            mobileThreadOpen ? 'flex w-full' : 'hidden lg:flex'
          }`}
        >
          {desktopActiveThread ? (
            <WhatsAppThreadView
              thread={desktopActiveThread}
              onBack={() => setMobileThreadOpen(false)}
              onSendText={(txt) => sendTextToThread(desktopActiveThread.id, txt)}
              onSendVoiceNote={(sec, wf) =>
                sendVoiceToThread(desktopActiveThread.id, sec, wf)
              }
              onOpenCamera={(mode) => {
                setCameraMode(mode ?? 'standard');
                setCameraOpen(true);
              }}
              onOpenAlbum={() => setAlbumOpen(true)}
              onStartCall={(mode) => startCallForThread(desktopActiveThread.id, mode)}
              onMarkViewOnceOpened={(messageId) => {
                setThreads((prev) =>
                  prev.map((t) =>
                    t.id === desktopActiveThread.id
                      ? {
                          ...t,
                          messages: t.messages.map((m) =>
                            m.id === messageId ? { ...m, viewed: true } : m,
                          ),
                        }
                      : t,
                  ),
                );
              }}
            />
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 gap-3">
              <MessageCircle className="w-12 h-12 text-[#00a884]/60" aria-hidden="true" />
              <p className="text-sm text-[#8696a0]">
                Select a chat or notification to start messaging on WhatsApp.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Portaled Interactive Overlays */}
      <DualModeCameraModal
        open={cameraOpen}
        initialMode={cameraMode}
        onClose={() => setCameraOpen(false)}
        onCaptured={handleCameraCaptured}
      />

      <SmartAlbumSheet
        open={albumOpen}
        items={mediaGallery}
        onClose={() => setAlbumOpen(false)}
        onAddDeviceMedia={(added) => setMediaGallery((prev) => [...added, ...prev])}
        onProceedToPreview={handleOpenAlbumPreview}
      />

      <MediaSendPreviewModal
        open={previewOpen}
        items={previewItems}
        threads={threads}
        initialThreadId={previewTargetThreadId}
        onClose={() => {
          setPreviewOpen(false);
          setPreviewItems([]);
        }}
        onSend={handleSendMedia}
      />

      <WhatsAppCallModal call={activeCall} onEndCall={() => setActiveCall(null)} />

      <FloatingJarvisOrb
        onRunCommand={handleJarvisVoiceCommand}
        liftAboveComposer={mobileThreadOpen}
      />

      {undoToastNode}
    </div>
  );
}
