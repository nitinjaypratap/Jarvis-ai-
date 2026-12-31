import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  ArchiveRestore,
  Bell,
  BellOff,
  Bot,
  CalendarClock,
  Camera,
  ChevronDown,
  ChevronUp,
  CircleDashed,
  Edit3,
  Image as ImageIcon,
  Info,
  MailOpen,
  Menu,
  MessageCircle,
  Phone,
  PhoneCall,
  PhoneIncoming,
  Pin,
  PinOff,
  Plus,
  Search,
  Send,
  Settings,
  Shield,
  Sparkles,
  Star,
  Trash2,
  Undo2,
  Users,
  Video,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import type { JarvisContact, JarvisNote } from '../../types/jarvis';
import {
  formatScheduledCountdown,
  type ScheduledWhatsAppMessage,
} from '../../utils/appCentre';
import {
  addExcludedChatId,
  addExcludedChatSender,
  isChatExcluded,
  loadExcludedChats,
  removeExcludedChatId,
  removeExcludedChatSender,
  type ExcludedChatsConfig,
} from '../../utils/jarvisV2Engine';
import {
  getAccessibilityServiceStatus,
  getIncomingNativeNotifications,
  isAccessibilityAutoSendEnabled,
  isFriendModeEmergencyStopActiveNative,
  isNativeAndroid,
  openAccessibilitySettings,
  openAndroidAppInfoSettings,
  openExternalUrl,
  openNativeNotificationAccessSettings,
  type AccessibilityServiceStatus,
} from '../../lib/nativeBridge';
import {
  WA_UNDO_WINDOW_MS,
  cancelScheduledWaItem,
  clearWaNotifications,
  createScheduledWaItem,
  createWhatsAppPendingQueue,
  dispatchWhatsAppDraft,
  dismissWaNotification,
  editScheduledWaItem,
  listScheduledWaItems,
  loadScheduledWaQueue,
  normalizeIncomingWaNotification,
  parseWhatsAppAutomationCommand,
  saveScheduledWaQueue,
  summarizeWhatsAppIntelligence,
  triggerDueScheduledWaItem,
  type RawIncomingWaNotification,
  type ScheduledWaQueueItem,
  type WaIntelligenceSummary,
  type WaRecipientCandidate,
} from '../../utils/whatsappAutomation';
import {
  discoverWhatsAppContacts,
  parseWaNavEventDetail,
  searchWhatsAppConversations,
} from '../../utils/whatsappDiscovery';
import {
  SEED_DEMO_CONTACT_IDS,
  SMART_QUICK_REPLIES,
  WA_HUD_ACCENT_KEY,
  addPersistentWaContact,
  appendMessageAndBumpThread,
  buildSeedWhatsAppThreads,
  buildWhatsAppDirectUrl,
  clearDemoWaContactsAndThreads,
  clearThreadMessages,
  deleteMessageForMe,
  deletePersistentWaContact,
  editLocalDraftMessage,
  ensureThreadForContact,
  filterWaThreads,
  formatMessagePreview,
  formatPollAsShareText,
  formatThreadAsExportText,
  formatTimeLabel,
  getInitials,
  getStarredMessages,
  isThreadMuted,
  isWaDemoContactsCleared,
  loadPersistentWaContacts,
  loadWaMediaGallery,
  loadWaNotifications,
  loadWaThreads,
  mergeSyncedWaContacts,
  normalizeIndianPhone,
  parseJarvisWaCommand,
  resolveDirectRecipientInput,
  saveWaMediaGallery,
  saveWaNotifications,
  saveWaThreads,
  setThreadMute,
  toggleMessageReaction,
  toggleMessageStar,
  toggleThreadArchive,
  toggleThreadFavorite,
  toggleThreadPin,
  toggleThreadUnread,
  voteInPoll,
  type WaChatFilter,
  type WaDocumentMeta,
  type WaMediaItem,
  type WaMessage,
  type WaMessageReplyRef,
  type WaMuteDuration,
  type WaNotificationItem,
  type WaThreadRecord,
} from '../../utils/whatsappMode';
import {
  appendAutoPilotLog,
  buildQuickTemplateRules,
  clearAutoPilotLog,
  deleteAutoPilotRule,
  evaluateIncomingForAutoPilot,
  getContactTone,
  loadAutoPilotEnabled,
  loadAutoPilotLog,
  loadAutoPilotRules,
  loadContactToneProfiles,
  loadCooldownHistory,
  saveAutoPilotEnabled,
  saveCooldownHistory,
  setContactToneProfile,
  toggleAutoPilotRule,
  upsertAutoPilotRule,
  type AutoPilotActivityEntry,
  type AutoPilotCooldownRecord,
  type AutoPilotRule,
  type AutoPilotTone,
  type ContactToneProfile,
} from '../../utils/whatsappAutoPilot';
import {
  isWaSfxMuted,
  setWaSfxMuted,
  triggerWaSfx,
} from '../../utils/waSoundEffects';
import { buildMediaMessagePayload } from '../../utils/whatsappMedia';
import {
  getMediaShareCapabilities,
  parseMediaShareEventDetail,
  parseWhatsAppMediaCommand,
} from '../../utils/whatsappMediaShare';
import {
  loadMediaIndex,
  parseSmartMediaQuery,
  prepareMediaSearchForWhatsAppShare,
} from '../../utils/whatsappMediaIntelligence';
import {
  evaluateDualSendToggleReadiness,
  executeNativeWhatsAppContactSync,
  executeWhatsAppMediaShare,
  executeWhatsAppNativeCall,
  executeWhatsAppRemoteInputReply,
  parseReliableSendEventDetail,
  type WaReliableSendEvent,
} from '../../utils/whatsappNativeActions';
import { AutoPilotPanel } from './AutoPilotPanel';
import { ContactInfoModal } from './ContactInfoModal';
import { DualModeCameraModal, type CameraHudMode } from './DualModeCameraModal';
import { DualModeMicButton } from './DualModeMicButton';
import { FloatingJarvisOrb } from './FloatingJarvisOrb';
import { MediaSendPreviewModal } from './MediaSendPreviewModal';
import { SmartAlbumSheet } from './SmartAlbumSheet';
import { WhatsAppFriendModeSheet } from './WhatsAppFriendModeSheet';
import { StatusTicks, WhatsAppThreadView } from './WhatsAppThreadView';
import {
  ConversationContextManager,
  FriendModeRateLimiter,
  NewYearGreetingScheduler,
  SelectedChatRegistry,
} from '../../utils/whatsappFriendMode';
import {
  acknowledgePendingGreetingRequest,
  acknowledgePendingIncomingEvent,
  createNativeAlarmSchedulerAdapter,
  createNativeFriendModeStorageAdapter,
  createNativeGreetingStorageAdapter,
  deriveFriendModeRuntimeStatus,
  getNewYearAlarmMetadata,
  loadDurableRuntimeSnapshot,
  loadPendingGreetingRequests,
  loadPendingIncomingEvents,
  OwnerApprovalQueue,
  processIncomingNotificationPipeline,
  resolveStableIncomingEvent,
  saveDurableRuntimeSnapshot,
} from '../../utils/whatsappFriendModeAI';
import {
  collectLiveAndroidCapabilities,
  executeScheduledGreetingBatch,
  generatePersonalizedGreetingDraft,
} from '../../utils/whatsappFriendModeGreetingExecutor';
import type {
  AndroidDispatchCapabilities,
  FriendModeLanguagePreference,
  FriendModePersonality,
  GreetingRecipientExecutionResult,
  NewYearGreetingSchedule,
  OwnerApprovalItem,
  SelectedChatConfig,
  SelectedChatRegistryState,
} from '../../types/whatsappFriendMode';

type WaNavTab = 'chats' | 'updates' | 'communities' | 'calls' | 'settings';

interface CallLogEntry {
  id: string;
  threadId: string;
  contactName: string;
  phone: string;
  initials: string;
  avatarBg: string;
  mode: 'voice' | 'video';
  timeLabel: string;
  timestampMs: number;
}

interface DisambiguationPrompt {
  contactQuery: string;
  actionKind: 'SEND_MESSAGE' | 'OPEN_CHAT' | 'SEND_LAST_PHOTO';
  messageBody?: string;
  mediaItems?: WaMediaItem[];
  mediaCaption?: string;
  candidates: WaRecipientCandidate[];
}

interface UndoToastState {
  queueId?: string;
  messageId: string;
  threadId: string;
  label: string;
  expiresAtMs: number;
  previousThreads: WaThreadRecord[];
}

interface WhatsAppModeWorkspaceProps {
  contacts: JarvisContact[];
  studyNotes?: JarvisNote[];
  scheduledMessages: ScheduledWhatsAppMessage[];
  onSaveScheduledMessage: (msg: ScheduledWhatsAppMessage) => void;
  onCancelScheduledMessage: (id: string) => void;
  onSendScheduledNow: (msg: ScheduledWhatsAppMessage) => void;
  onAddContact?: (input: {
    name: string;
    phone: string;
    label?: string;
    whatsappAvailable: boolean;
  }) => void;
  onDeleteContact?: (contactId: string) => void;
  onClearDemoContacts?: () => void;
  onOpenMenu?: () => void;
  onOpenAppCentre?: () => void;
  onOpenCameraMode?: (mode: CameraHudMode) => void;
  externalCameraRequest?: { mode: CameraHudMode; nonce: number } | null;
  onExternalCameraConsumed?: () => void;
  onSpeakFeedback?: (text: string) => void;
  standalone?: boolean;
}

const CALL_LOG_STORAGE_KEY = 'jarvis_wa_call_log_v1';
const AVATAR_COLORS = ['#00a884', '#2563eb', '#7c3aed', '#db2777', '#d97706', '#0891b2'];

function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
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

function loadCallLog(): CallLogEntry[] {
  try {
    const raw = localStorage.getItem(CALL_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CallLogEntry[]).slice(0, 30) : [];
  } catch {
    return [];
  }
}

function saveCallLog(entries: CallLogEntry[]) {
  try {
    localStorage.setItem(CALL_LOG_STORAGE_KEY, JSON.stringify(entries.slice(0, 30)));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Phase 05 — JARVIS WhatsApp Hub UI.
 * Locked dark-theme WhatsApp aesthetic (#0b141a / #111b21 / #202c33 / #00a884 / #25d366 / #22d3ee).
 * WhatsApp-only with strict top-to-bottom layout:
 * Header -> Notifications Panel -> Quick Send & Action Bar -> Recent Chats -> 5-Item Bottom Nav.
 */
export function WhatsAppModeWorkspace({
  contacts,
  studyNotes = [],
  scheduledMessages,
  onSaveScheduledMessage,
  onCancelScheduledMessage,
  onSendScheduledNow,
  onAddContact,
  onDeleteContact,
  onClearDemoContacts,
  onOpenMenu,
  onOpenCameraMode,
  externalCameraRequest,
  onExternalCameraConsumed,
  onSpeakFeedback,
  standalone = false,
}: WhatsAppModeWorkspaceProps) {
  const [localContacts, setLocalContacts] = useState<JarvisContact[]>(() => {
    const initialSeeds: JarvisContact[] = isWaDemoContactsCleared()
      ? []
      : [
          ...contacts,
          ...(contacts.some((c) => c.id === 'contact-rohit')
            ? []
            : [
                {
                  id: 'contact-rohit',
                  name: 'Rohit Verma',
                  phone: '+919876501234',
                  label: 'Friend',
                  whatsappAvailable: true,
                  favorite: true,
                  createdAt: new Date().toISOString(),
                },
              ]),
        ];
    return loadPersistentWaContacts(initialSeeds);
  });
  const [threads, setThreads] = useState<WaThreadRecord[]>(() =>
    loadWaThreads(buildSeedWhatsAppThreads()),
  );
  const [notifications, setNotifications] = useState<WaNotificationItem[]>(() =>
    loadWaNotifications(),
  );
  const [mediaGallery, setMediaGallery] = useState<WaMediaItem[]>(() => loadWaMediaGallery());
  const [excludedChats, setExcludedChats] = useState<ExcludedChatsConfig>(() =>
    loadExcludedChats(),
  );
  const [localScheduledQueue, setLocalScheduledQueue] = useState<ScheduledWaQueueItem[]>(() =>
    loadScheduledWaQueue(),
  );
  const [callLog, setCallLog] = useState<CallLogEntry[]>(() => loadCallLog());

  // Navigation & layout state
  const [activeNavTab, setActiveNavTab] = useState<WaNavTab>('chats');
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [mobileThreadOpen, setMobileThreadOpen] = useState(false);

  // Top Notifications Panel state (calm & compact: max 2 cards by default)
  const [notifExpanded, setNotifExpanded] = useState(true);
  const [showAllNotifs, setShowAllNotifs] = useState(false);
  const [notifReplyDrafts, setNotifReplyDrafts] = useState<Record<string, string>>({});

  // Middle Quick Send & Action Bar state
  const [composerRecipientId, setComposerRecipientId] = useState<string>(
    () => threads[0]?.id || '',
  );
  const [directRecipientInput, setDirectRecipientInput] = useState('');
  const [composerText, setComposerText] = useState('');
  const [voiceConfirmHint, setVoiceConfirmHint] = useState<string | null>(null);
  const [disambiguation, setDisambiguation] = useState<DisambiguationPrompt | null>(null);
  const [intelligenceCard, setIntelligenceCard] = useState<WaIntelligenceSummary | null>(null);
  const [showInlineSchedule, setShowInlineSchedule] = useState(false);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [editingScheduleSource, setEditingScheduleSource] = useState<'prop' | 'queue'>('prop');
  const [schedDate, setSchedDate] = useState(() => getDefaultScheduleInputs().date);
  const [schedTime, setSchedTime] = useState(() => getDefaultScheduleInputs().time);
  const [schedNote, setSchedNote] = useState('');
  const [schedError, setSchedError] = useState<string | null>(null);

  // Bottom Recent Chats state
  const [chatSearch, setChatSearch] = useState('');
  const [chatFilter, setChatFilter] = useState<WaChatFilter>('all');

  // Privacy Shield & Contacts inputs inside Settings tab
  const [newExcludedSender, setNewExcludedSender] = useState('');
  const [newExcludedChatId, setNewExcludedChatId] = useState('');
  const [newContactName, setNewContactName] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [contactsNotice, setContactsNotice] = useState<string | null>(null);

  // Overlays: Camera, Smart Album, Send Preview, 3s Undo Toast, Auto-Send Opt-In
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraHudMode>('standard');
  const [albumOpen, setAlbumOpen] = useState(false);
  const [albumSearchQuery, setAlbumSearchQuery] = useState('');
  const [previewItems, setPreviewItems] = useState<WaMediaItem[]>([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewTargetThreadId, setPreviewTargetThreadId] = useState<string | null>(null);
  const [previewInitialCaption, setPreviewInitialCaption] = useState('');
  const [accessibilityAutoSendOptIn, setAccessibilityAutoSendOptIn] = useState<boolean>(() => {
    try {
      return localStorage.getItem('jarvis_wa_accessibility_autosend') === 'true';
    } catch {
      return false;
    }
  });
  const [systemAccessibilityStatus, setSystemAccessibilityStatus] =
    useState<AccessibilityServiceStatus>(() => getAccessibilityServiceStatus());
  const [reliableSendBanner, setReliableSendBanner] = useState<WaReliableSendEvent | null>(null);
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const [undoRemainingMs, setUndoRemainingMs] = useState(0);

  // Phase 13.5 UX, Audio SFX, HUD Accent, Connectivity, Swipe & Mute states
  const [sfxMuted, setSfxMuted] = useState<boolean>(() => isWaSfxMuted());
  const [hudAccentMode, setHudAccentMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(WA_HUD_ACCENT_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [isJarvisPreparing, setIsJarvisPreparing] = useState(false);
  const [mobileQuickSendExpanded, setMobileQuickSendExpanded] = useState(false);
  const [archivedExpanded, setArchivedExpanded] = useState(false);
  const [mutePickerThreadId, setMutePickerThreadId] = useState<string | null>(null);
  const [swipeRowOffset, setSwipeRowOffset] = useState<{ threadId: string; offsetX: number } | null>(null);

  // Phase 13.6 Auto-Pilot AI & Quick Video Polish states
  const [settingsSubTab, setSettingsSubTab] = useState<'general' | 'autopilot' | 'friendmode'>('general');
  const [autoPilotEnabled, setAutoPilotEnabled] = useState<boolean>(() => loadAutoPilotEnabled());
  const [autoPilotRules, setAutoPilotRules] = useState<AutoPilotRule[]>(() => loadAutoPilotRules());
  const [autoPilotLog, setAutoPilotLog] = useState<AutoPilotActivityEntry[]>(() => loadAutoPilotLog());
  const [autoPilotTones, setAutoPilotTones] = useState<ContactToneProfile[]>(() => loadContactToneProfiles());
  const [autoPilotCooldowns, setAutoPilotCooldowns] = useState<AutoPilotCooldownRecord[]>(() => loadCooldownHistory());
  const [avatarQuickCardThreadId, setAvatarQuickCardThreadId] = useState<string | null>(null);
  const [contactInfoThreadId, setContactInfoThreadId] = useState<string | null>(null);
  const [deleteUndoState, setDeleteUndoState] = useState<{
    messageId: string;
    threadId: string;
    previousThreads: WaThreadRecord[];
  } | null>(null);

  const deleteUndoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoPilotEnabledRef = useRef(autoPilotEnabled);
  autoPilotEnabledRef.current = autoPilotEnabled;
  const autoPilotRulesRef = useRef(autoPilotRules);
  autoPilotRulesRef.current = autoPilotRules;
  const autoPilotTonesRef = useRef(autoPilotTones);
  autoPilotTonesRef.current = autoPilotTones;
  const autoPilotCooldownsRef = useRef(autoPilotCooldowns);
  autoPilotCooldownsRef.current = autoPilotCooldowns;
  const studyNotesRef = useRef(studyNotes);
  studyNotesRef.current = studyNotes;
  const rowSwipeStartRef = useRef<{ threadId: string; x: number; y: number } | null>(null);
  const suppressRowClickRef = useRef(false);
  const sfxMutedRef = useRef(sfxMuted);
  sfxMutedRef.current = sfxMuted;
  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;
  const notificationsSectionRef = useRef<HTMLElement | null>(null);

  // Friend Mode Phase 03/04 runtime instances (strictly OFF & unarmed by default)
  const friendRegistryRef = useRef<SelectedChatRegistry | null>(null);
  if (!friendRegistryRef.current) {
    friendRegistryRef.current = new SelectedChatRegistry({
      storage: createNativeFriendModeStorageAdapter(),
    });
    if (
      isFriendModeEmergencyStopActiveNative() &&
      !friendRegistryRef.current.getSettings().emergencyStopActive
    ) {
      friendRegistryRef.current.triggerEmergencyStop('Persisted native Emergency Stop.');
    }
  }
  const friendRateLimiterRef = useRef<FriendModeRateLimiter | null>(null);
  const friendIdempotencyKeysRef = useRef<Set<string>>(new Set());
  if (!friendRateLimiterRef.current) {
    friendRateLimiterRef.current = new FriendModeRateLimiter();
    const durableSnap = loadDurableRuntimeSnapshot();
    friendRateLimiterRef.current.restoreSnapshot({
      rateLimitRecords: durableSnap.rateLimitRecords,
      duplicateRecords: durableSnap.duplicateRecords,
    });
    for (const k of durableSnap.completedGreetingKeys) {
      if (k) friendIdempotencyKeysRef.current.add(k);
    }
  }
  const friendContextRef = useRef<ConversationContextManager | null>(null);
  if (!friendContextRef.current) {
    friendContextRef.current = new ConversationContextManager();
  }
  const friendApprovalsRef = useRef<OwnerApprovalQueue | null>(null);
  if (!friendApprovalsRef.current) {
    friendApprovalsRef.current = new OwnerApprovalQueue();
  }
  const friendAlarmAdapterRef = useRef(createNativeAlarmSchedulerAdapter());
  const friendGreetingSchedulerRef = useRef<NewYearGreetingScheduler | null>(null);
  if (!friendGreetingSchedulerRef.current) {
    friendGreetingSchedulerRef.current = new NewYearGreetingScheduler({
      storageAdapter: createNativeGreetingStorageAdapter(),
      alarmAdapter: friendAlarmAdapterRef.current,
    });
    friendGreetingSchedulerRef.current.recoverStaleDeliveringStates();
  }

  const [friendModeState, setFriendModeState] = useState<SelectedChatRegistryState>(() =>
    friendRegistryRef.current!.getState(),
  );
  const [friendApprovals, setFriendApprovals] = useState<readonly OwnerApprovalItem[]>(() =>
    friendApprovalsRef.current!.list(),
  );
  const [friendGreetingSchedule, setFriendGreetingSchedule] = useState<NewYearGreetingSchedule>(() =>
    friendGreetingSchedulerRef.current!.getSchedule(),
  );
  const [friendGreetingExecResults, setFriendGreetingExecResults] = useState<
    readonly GreetingRecipientExecutionResult[]
  >([]);
  const [friendAndroidCapabilities, setFriendAndroidCapabilities] =
    useState<AndroidDispatchCapabilities>(() => collectLiveAndroidCapabilities());
  const [friendModeBanner, setFriendModeBanner] = useState<string | null>(null);

  const persistFriendModeRuntime = () => {
    const rlSnap = friendRateLimiterRef.current?.exportSnapshot();
    saveDurableRuntimeSnapshot({
      rateLimitRecords: rlSnap?.rateLimitRecords ?? [],
      duplicateRecords: rlSnap?.duplicateRecords ?? [],
      completedGreetingKeys: [...friendIdempotencyKeysRef.current],
    });
  };

  const syncFriendModeSnapshot = () => {
    setFriendModeState(friendRegistryRef.current!.getState());
    setFriendApprovals([...friendApprovalsRef.current!.list()]);
    setFriendGreetingSchedule(friendGreetingSchedulerRef.current!.getSchedule());
    setFriendAndroidCapabilities(collectLiveAndroidCapabilities());
  };
  const directRecipientRef = useRef<HTMLInputElement | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingQueueRef = useRef<ReturnType<typeof createWhatsAppPendingQueue> | null>(null);
  const queueMessageMapRef = useRef<Map<string, { threadId: string; messageId: string }>>(new Map());
  const queueMediaItemsMapRef = useRef<Map<string, WaMediaItem[]>>(new Map());
  const autoSendOptInRef = useRef<boolean>(accessibilityAutoSendOptIn);
  autoSendOptInRef.current = accessibilityAutoSendOptIn;
  const threadsRef = useRef<WaThreadRecord[]>(threads);
  threadsRef.current = threads;

  const markMessageAsSent = (threadId: string, messageId: string) => {
    setThreads((prev) =>
      prev.map((t) => {
        if (t.id !== threadId) return t;
        const updatedMsgs = t.messages.map((m) =>
          m.id === messageId && m.status === 'queued' ? { ...m, status: 'sent' as const } : m,
        );
        const lastMsg = updatedMsgs[updatedMsgs.length - 1];
        return {
          ...t,
          messages: updatedMsgs,
          lastMessageStatus:
            lastMsg && lastMsg.id === messageId && lastMsg.status === 'sent'
              ? 'sent'
              : t.lastMessageStatus,
        };
      }),
    );
  };

  if (!pendingQueueRef.current) {
    pendingQueueRef.current = createWhatsAppPendingQueue({
      undoWindowMs: WA_UNDO_WINDOW_MS,
      dispatch: (req) =>
        dispatchWhatsAppDraft(
          {
            ...req,
            autoSend: autoSendOptInRef.current,
          },
          {
            isAccessibilityEnabled: isAccessibilityAutoSendEnabled,
            openExternal: () => {
              const body = [req.text?.trim(), req.caption?.trim()].filter(Boolean).join('\n').trim();
              return openExternalUrl(buildWhatsAppDirectUrl(req.recipientPhone, body));
            },
          },
        ),
      onFlushed: (item, result) => {
        const mapped = queueMessageMapRef.current.get(item.queueId);
        if (mapped) {
          queueMessageMapRef.current.delete(item.queueId);
          // Only mark as sent immediately when NOT awaiting verified Accessibility post-send result
          if (result.mode !== 'accessibility_armed' && result.mode !== 'duplicate_blocked') {
            markMessageAsSent(mapped.threadId, mapped.messageId);
          }
        }
        const mediaPayload = queueMediaItemsMapRef.current.get(item.queueId);
        if (mediaPayload) {
          queueMediaItemsMapRef.current.delete(item.queueId);
          const shareRes = executeWhatsAppMediaShare({
            items: mediaPayload,
            caption: item.caption || item.text,
            recipientName: item.recipientName,
            recipientPhone: item.recipientPhone,
          });
          setUndoToast((curr) => (curr?.queueId === item.queueId ? null : curr));
          setVoiceConfirmHint(shareRes.message);
          return;
        }
        setUndoToast((curr) => (curr?.queueId === item.queueId ? null : curr));
        setVoiceConfirmHint(result.message);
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
    saveScheduledWaQueue(localScheduledQueue);
  }, [localScheduledQueue]);

  useEffect(() => {
    saveCallLog(callLog);
  }, [callLog]);

  useEffect(() => {
    if (!composerRecipientId && threads[0]?.id) {
      setComposerRecipientId(threads[0].id);
    }
  }, [composerRecipientId, threads]);

  // Live countdown ticker for the 3-second Undo Send toast
  useEffect(() => {
    if (!undoToast) {
      setUndoRemainingMs(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, undoToast.expiresAtMs - Date.now());
      setUndoRemainingMs(rem);
    };
    tick();
    const id = setInterval(tick, 100);
    return () => clearInterval(id);
  }, [undoToast]);

  // Live native WhatsApp notification bridge (strictly enforces Phase 01 Privacy Shield)
  useEffect(() => {
    const mergeIncomingList = (rawList: RawIncomingWaNotification[]) => {
      if (rawList.length === 0) return;
      const latestShield = loadExcludedChats();
      setExcludedChats(latestShield);
      const valid = rawList
        .map((item) => normalizeIncomingWaNotification(item, latestShield))
        .filter((item): item is NonNullable<typeof item> => Boolean(item));
      if (valid.length === 0) return;
      const anyUnmutedAlert = valid.some((item) => {
        const t = threadsRef.current.find(
          (th) =>
            th.id === item.threadId ||
            th.contactName.toLowerCase() === item.sender.toLowerCase(),
        );
        return !t || !isThreadMuted(t);
      });
      if (anyUnmutedAlert) {
        triggerWaSfx('alert_ping', { mutedOverride: sfxMutedRef.current });
      }
      setNotifications((prev) => {
        const merged = new Map<string, (typeof valid)[number]>();
        for (const item of valid) {
          merged.set(item.id, item);
        }
        for (const existing of prev) {
          if (!merged.has(existing.id)) {
            merged.set(existing.id, existing);
          }
        }
        return [...merged.values()].slice(0, 40);
      });

      // Phase 13.6 Auto-Pilot evaluation on incoming live notifications (always respects Privacy Shield & cooldown)
      if (autoPilotEnabledRef.current && autoPilotRulesRef.current.length > 0) {
        let nextHistory = autoPilotCooldownsRef.current;
        for (const item of valid) {
          const matchedThread = threadsRef.current.find(
            (th) =>
              th.id === item.threadId ||
              th.contactName.toLowerCase() === item.sender.toLowerCase(),
          );
          const evalRes = evaluateIncomingForAutoPilot({
            enabled: autoPilotEnabledRef.current,
            messageText: item.preview,
            sender: item.sender,
            threadId: matchedThread?.id || item.threadId,
            phone: matchedThread?.phone,
            isGroup: matchedThread?.kind === 'group',
            notificationKey: item.notificationKey,
            hasQuickReply: item.hasQuickReply,
            recentAllowedMessages: matchedThread?.messages,
            rules: autoPilotRulesRef.current,
            toneProfiles: autoPilotTonesRef.current,
            studyNotes: studyNotesRef.current,
            excludedChats: latestShield,
            cooldownHistory: nextHistory,
            dispatchRemoteInput: (payload) => {
              const r = executeWhatsAppRemoteInputReply(
                {
                  notificationKey: payload.notificationKey,
                  sender: payload.sender,
                  threadId: payload.threadId,
                  phone: payload.phone,
                  replyText: payload.replyText,
                },
                {
                  excludedChats: latestShield,
                  openDraftFallback: () => false,
                },
              );
              return { ok: r.ok, mode: r.mode, message: r.message };
            },
          });
          nextHistory = evalRes.nextCooldownHistory;
          if (evalRes.logEntry) {
            const logEntry = evalRes.logEntry;
            setAutoPilotLog((prev) => appendAutoPilotLog(prev, logEntry));
          }
        }
        saveCooldownHistory(nextHistory);
        setAutoPilotCooldowns(nextHistory);
      }

      // Friend Mode Phase 03 runtime hook (strictly inactive when OFF / paused / emergency stopped)
      const fmRegistry = friendRegistryRef.current;
      if (fmRegistry) {
        const fmSettings = fmRegistry.getSettings();
        if (fmSettings.masterEnabled && !fmSettings.paused && !fmSettings.emergencyStopActive) {
          for (const rawItem of rawList) {
            const resolved = resolveStableIncomingEvent(
              rawItem,
              threadsRef.current,
              fmRegistry.getSelectedChats(),
            );
            if (!resolved.ok) continue;
            void processIncomingNotificationPipeline(resolved.event, {
              registry: fmRegistry,
              excludedChats: latestShield,
              rateLimiter: friendRateLimiterRef.current!,
              contextManager: friendContextRef.current!,
              approvalQueue: friendApprovalsRef.current!,
              dispatchDeps: {
                seenIdempotencyKeys: friendIdempotencyKeysRef.current,
                allowPathBFallback: false,
              },
            }).then(() => {
              persistFriendModeRuntime();
              syncFriendModeSnapshot();
            });
          }
        }
      }
    };

    const syncFromNative = () => {
      if (!isNativeAndroid()) return;
      const incoming = getIncomingNativeNotifications();
      mergeIncomingList(
        incoming.map((n) => ({
          id: n.id,
          sender: n.sender,
          preview: n.preview,
          time: n.timeLabel,
          unread: n.unread,
          notificationKey: n.notificationKey,
          hasQuickReply: n.hasQuickReply,
          chatKey: n.chatKey,
          timestamp: n.timestamp,
          isGroup: n.isGroup,
        })),
      );
    };

    const onNativeWaNotif = (ev: Event) => {
      const detail = (ev as CustomEvent<RawIncomingWaNotification>).detail;
      if (!detail) return;
      mergeIncomingList([detail]);
    };

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    const refreshAccessibilityStatus = () => {
      setSystemAccessibilityStatus(getAccessibilityServiceStatus());
    };

    const onReliableSendResult = (ev: Event) => {
      const parsed = parseReliableSendEventDetail((ev as CustomEvent<unknown>).detail);
      if (!parsed) return;
      setReliableSendBanner(parsed);
      setVoiceConfirmHint(null);
    };

    const onNavResult = (ev: Event) => {
      const parsed = parseWaNavEventDetail((ev as CustomEvent<unknown>).detail);
      if (!parsed) return;
      setVoiceConfirmHint(parsed.message);
    };

    const onMediaResult = (ev: Event) => {
      const parsed = parseMediaShareEventDetail((ev as CustomEvent<unknown>).detail);
      if (!parsed) return;
      setVoiceConfirmHint(parsed.message);
    };

    const runPendingGreetingRequests = (source: 'android_alarm' | 'process_recovery') => {
      const fmRegistry = friendRegistryRef.current;
      const fmScheduler = friendGreetingSchedulerRef.current;
      if (!fmRegistry || !fmScheduler) return;
      const pendingRequests = loadPendingGreetingRequests().filter((r) => r.status === 'pending');
      if (pendingRequests.length === 0) return;

      const latestShield = loadExcludedChats();
      for (const req of pendingRequests) {
        const batch = executeScheduledGreetingBatch(
          {
            scheduleId: req.scheduleId,
            alarmId: req.alarmId,
            targetTimestampMs: req.triggerAtMs,
            timeZone: req.timeZone,
            triggeredAtMs: Date.now(),
            source,
          },
          {
            registry: fmRegistry,
            scheduler: fmScheduler,
            excludedChats: latestShield,
            storageAdapter: createNativeGreetingStorageAdapter(),
            allowPathBAccessibility: false,
            completedIdempotencyKeys: friendIdempotencyKeysRef.current,
          },
        );
        acknowledgePendingGreetingRequest(
          req.requestId,
          batch.overallStatus === 'CANCELLED' ? 'cancelled' : 'done',
        );
        setFriendGreetingExecResults(batch.results);
        setFriendModeBanner(batch.message);
        persistFriendModeRuntime();
        syncFriendModeSnapshot();
      }
    };

    const drainPendingNativeQueues = () => {
      const fmRegistry = friendRegistryRef.current;
      if (!fmRegistry) return;

      if (
        isFriendModeEmergencyStopActiveNative() &&
        !fmRegistry.getSettings().emergencyStopActive
      ) {
        fmRegistry.triggerEmergencyStop('Persisted native Emergency Stop.');
      }

      runPendingGreetingRequests('process_recovery');

      const pendingEvents = loadPendingIncomingEvents().filter((e) => e.status === 'persisted');
      if (pendingEvents.length === 0) return;

      const latestShield = loadExcludedChats();
      const fmSettings = fmRegistry.getSettings();
      for (const ev of pendingEvents) {
        if (fmSettings.emergencyStopActive) {
          acknowledgePendingIncomingEvent(ev.eventId, 'cancelled', 'Emergency Stop active.');
          continue;
        }
        if (!fmSettings.masterEnabled || fmSettings.paused) {
          acknowledgePendingIncomingEvent(
            ev.eventId,
            'ignored',
            fmSettings.paused ? 'Friend Mode paused.' : 'Friend Mode global switch is OFF.',
          );
          continue;
        }
        const resolved = resolveStableIncomingEvent(
          {
            id: ev.eventId,
            packageName: ev.packageName,
            sender: ev.sender,
            preview: ev.preview,
            notificationKey: ev.notificationKey,
            chatKey: ev.chatKey,
            timestamp: ev.timestampMs,
            hasQuickReply: ev.hasQuickReply,
          },
          threadsRef.current,
          fmRegistry.getSelectedChats(),
        );
        if (!resolved.ok) {
          acknowledgePendingIncomingEvent(ev.eventId, 'ignored', resolved.reason);
          continue;
        }
        void processIncomingNotificationPipeline(resolved.event, {
          registry: fmRegistry,
          excludedChats: latestShield,
          rateLimiter: friendRateLimiterRef.current!,
          contextManager: friendContextRef.current!,
          approvalQueue: friendApprovalsRef.current!,
          dispatchDeps: {
            seenIdempotencyKeys: friendIdempotencyKeysRef.current,
            allowPathBFallback: false,
          },
        })
          .then((res) => {
            acknowledgePendingIncomingEvent(
              ev.eventId,
              res.deliveryState === 'cancelled'
                ? 'cancelled'
                : res.deliveryState === 'dispatched' || res.deliveryState === 'awaiting_approval'
                  ? 'processed'
                  : 'ignored',
              res.message,
            );
            persistFriendModeRuntime();
            syncFriendModeSnapshot();
          })
          .catch(() => {
            acknowledgePendingIncomingEvent(ev.eventId, 'failed', 'Pipeline error.');
          });
      }
    };

    const onFriendModeGreetingDue = () => {
      friendGreetingSchedulerRef.current?.recoverStaleDeliveringStates();
      runPendingGreetingRequests('android_alarm');
      drainPendingNativeQueues();
      syncFriendModeSnapshot();
    };

    const refreshFriendModeCapabilities = () => {
      setFriendAndroidCapabilities(collectLiveAndroidCapabilities());
      drainPendingNativeQueues();
    };

    syncFromNative();
    refreshAccessibilityStatus();
    drainPendingNativeQueues();
    window.addEventListener('jarvis-whatsapp-notification', onNativeWaNotif);
    window.addEventListener('jarvis-whatsapp-send-result', onReliableSendResult);
    window.addEventListener('jarvis-whatsapp-nav-result', onNavResult);
    window.addEventListener('jarvis-whatsapp-media-result', onMediaResult);
    window.addEventListener('jarvis-friend-mode-greeting-due', onFriendModeGreetingDue);
    window.addEventListener('focus', syncFromNative);
    window.addEventListener('focus', refreshAccessibilityStatus);
    window.addEventListener('focus', refreshFriendModeCapabilities);
    document.addEventListener('visibilitychange', syncFromNative);
    document.addEventListener('visibilitychange', refreshAccessibilityStatus);
    document.addEventListener('visibilitychange', refreshFriendModeCapabilities);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('jarvis-whatsapp-notification', onNativeWaNotif);
      window.removeEventListener('jarvis-whatsapp-send-result', onReliableSendResult);
      window.removeEventListener('jarvis-whatsapp-nav-result', onNavResult);
      window.removeEventListener('jarvis-whatsapp-media-result', onMediaResult);
      window.removeEventListener('jarvis-friend-mode-greeting-due', onFriendModeGreetingDue);
      window.removeEventListener('focus', syncFromNative);
      window.removeEventListener('focus', refreshAccessibilityStatus);
      window.removeEventListener('focus', refreshFriendModeCapabilities);
      document.removeEventListener('visibilitychange', syncFromNative);
      document.removeEventListener('visibilitychange', refreshAccessibilityStatus);
      document.removeEventListener('visibilitychange', refreshFriendModeCapabilities);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      if (deleteUndoTimerRef.current) clearTimeout(deleteUndoTimerRef.current);
      pendingQueueRef.current?.dispose();
    };
  }, []);

  const launchCamera = (mode: CameraHudMode) => {
    setCameraMode(mode);
    setCameraOpen(true);
    onOpenCameraMode?.(mode);
  };

  useEffect(() => {
    if (!externalCameraRequest) return;
    setCameraMode(externalCameraRequest.mode);
    setCameraOpen(true);
    onExternalCameraConsumed?.();
  }, [externalCameraRequest, onExternalCameraConsumed]);

  const showUndo = (toast: UndoToastState) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoToast(toast);
    setUndoRemainingMs(Math.max(0, toast.expiresAtMs - Date.now()));
    undoTimerRef.current = setTimeout(() => {
      setUndoToast((curr) => (curr?.messageId === toast.messageId ? null : curr));
    }, WA_UNDO_WINDOW_MS);
  };

  const handleUndoSend = () => {
    if (!undoToast) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    if (undoToast.queueId) {
      queueMediaItemsMapRef.current.delete(undoToast.queueId);
      pendingQueueRef.current?.cancelPending(undoToast.queueId);
    }
    triggerWaSfx('undo_chime', { mutedOverride: sfxMuted });
    setThreads(undoToast.previousThreads);
    setUndoToast(null);
    setUndoRemainingMs(0);
    setVoiceConfirmHint('Send cancelled inside 3-second undo window.');
  };

  const openThread = (threadId: string) => {
    setSelectedThreadId(threadId);
    setComposerRecipientId(threadId);
    setActiveNavTab('chats');
    setMobileThreadOpen(true);
    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId ? { ...t, unreadCount: 0, markedUnread: false } : t,
      ),
    );
    setNotifications((prev) =>
      prev.map((n) => (n.threadId === threadId ? { ...n, unread: false } : n)),
    );
  };

  const sendTextToThread = (
    threadId: string,
    rawText: string,
    explicitTarget?: { contactName: string; phone: string },
    replyTo?: WaMessageReplyRef,
  ) => {
    const text = rawText.trim();
    if (!text || !threadId) return;
    const target = threadsRef.current.find((t) => t.id === threadId);
    const recipientName = explicitTarget?.contactName || target?.contactName || 'WhatsApp Contact';
    const recipientPhone = explicitTarget?.phone ?? target?.phone ?? '';
    const queued = pendingQueueRef.current?.enqueue({
      recipientName,
      recipientPhone,
      threadId,
      text,
    });
    const now = new Date();
    const msgId = `msg-${now.getTime()}-${Math.random().toString(36).slice(2, 5)}`;
    if (queued?.queueId) {
      queueMessageMapRef.current.set(queued.queueId, { threadId, messageId: msgId });
    }
    const expiresAtMs = queued?.expiresAtMs ?? now.getTime() + WA_UNDO_WINDOW_MS;
    const msg: WaMessage = {
      id: msgId,
      threadId,
      sender: 'me',
      type: 'text',
      text,
      replyTo,
      deliveryMode: isOnlineRef.current ? 'local_draft' : 'queued',
      timestampMs: now.getTime(),
      timeLabel: formatTimeLabel(now),
      status: queued?.queueId ? 'queued' : 'sent',
    };
    triggerWaSfx('send_tick', { mutedOverride: sfxMuted });
    setThreads((prev) => {
      const next = appendMessageAndBumpThread(prev, threadId, msg);
      showUndo({
        queueId: queued?.queueId,
        messageId: msg.id,
        threadId,
        label: isOnlineRef.current
          ? `Draft to ${recipientName.split(' ')[0]} queued`
          : `Offline — queued locally for ${recipientName.split(' ')[0]}`,
        expiresAtMs,
        previousThreads: prev,
      });
      return next;
    });
    setNotifications((prev) =>
      prev.map((n) => (n.threadId === threadId ? { ...n, unread: false } : n)),
    );
  };

  const sendVoiceToThread = (
    threadId: string,
    durationSec: number,
    waveform: number[],
    audioUrl?: string,
  ) => {
    if (!threadId) return;
    const target = threadsRef.current.find((t) => t.id === threadId);
    const now = new Date();
    const msgId = `voice-${now.getTime()}-${Math.random().toString(36).slice(2, 5)}`;
    const queued = pendingQueueRef.current?.enqueue({
      recipientName: target?.contactName || 'WhatsApp Contact',
      recipientPhone: target?.phone || '',
      threadId,
      text: `Voice note (${Math.max(1, durationSec)}s)`,
    });
    if (queued?.queueId) {
      queueMessageMapRef.current.set(queued.queueId, { threadId, messageId: msgId });
    }
    const msg: WaMessage = {
      id: msgId,
      threadId,
      sender: 'me',
      type: 'voice',
      voiceDurationSec: Math.max(1, durationSec),
      waveform,
      audioUrl,
      deliveryMode: isOnlineRef.current ? 'local_draft' : 'queued',
      timestampMs: now.getTime(),
      timeLabel: formatTimeLabel(now),
      status: queued?.queueId ? 'queued' : 'sent',
    };
    triggerWaSfx('send_tick', { mutedOverride: sfxMuted });
    setThreads((prev) => {
      const next = appendMessageAndBumpThread(prev, threadId, msg);
      showUndo({
        queueId: queued?.queueId,
        messageId: msg.id,
        threadId,
        label: 'Voice note queued',
        expiresAtMs: queued?.expiresAtMs ?? now.getTime() + WA_UNDO_WINDOW_MS,
        previousThreads: prev,
      });
      return next;
    });
  };

  const handleCreatePollInThread = (
    threadId: string,
    payload: { question: string; options: string[]; allowMultiple: boolean },
  ) => {
    const cleanQ = payload.question.trim();
    const cleanOpts = payload.options.map((o) => o.trim()).filter(Boolean);
    if (!threadId || !cleanQ || cleanOpts.length < 2) return;
    const target = threadsRef.current.find((t) => t.id === threadId);
    const now = new Date();
    const pollData = {
      id: `poll-${now.getTime()}`,
      question: cleanQ,
      allowMultiple: payload.allowMultiple,
      options: cleanOpts.map((optText, i) => ({
        id: `opt-${i}-${now.getTime()}`,
        text: optText,
        votes: [] as string[],
      })),
    };
    const msgId = `msg-poll-${now.getTime()}-${Math.random().toString(36).slice(2, 5)}`;
    const shareText = formatPollAsShareText(pollData);
    const queued = pendingQueueRef.current?.enqueue({
      recipientName: target?.contactName || 'WhatsApp Contact',
      recipientPhone: target?.phone || '',
      threadId,
      text: shareText,
    });
    if (queued?.queueId) {
      queueMessageMapRef.current.set(queued.queueId, { threadId, messageId: msgId });
    }
    const msg: WaMessage = {
      id: msgId,
      threadId,
      sender: 'me',
      type: 'poll',
      text: shareText,
      poll: pollData,
      deliveryMode: isOnlineRef.current ? 'local_poll' : 'queued',
      timestampMs: now.getTime(),
      timeLabel: formatTimeLabel(now),
      status: queued?.queueId ? 'queued' : 'sent',
    };
    triggerWaSfx('send_tick', { mutedOverride: sfxMuted });
    setThreads((prev) => {
      const next = appendMessageAndBumpThread(prev, threadId, msg);
      showUndo({
        queueId: queued?.queueId,
        messageId: msg.id,
        threadId,
        label: `Poll to ${target?.contactName.split(' ')[0] || 'chat'} queued`,
        expiresAtMs: queued?.expiresAtMs ?? now.getTime() + WA_UNDO_WINDOW_MS,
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
    const target = threadsRef.current.find((t) => t.id === payload.threadId);
    const now = new Date();
    const msgId = `media-${now.getTime()}-${Math.random().toString(36).slice(2, 5)}`;
    const labelText =
      payload.caption.trim() ||
      (payload.items.length > 1
        ? `${payload.items.length} media items`
        : payload.items[0]?.title || 'Media attachment');
    const queued = pendingQueueRef.current?.enqueue({
      recipientName: target?.contactName || 'WhatsApp Contact',
      recipientPhone: target?.phone || '',
      threadId: payload.threadId,
      text: labelText,
      caption: payload.caption.trim() || undefined,
    });
    if (queued?.queueId) {
      queueMessageMapRef.current.set(queued.queueId, {
        threadId: payload.threadId,
        messageId: msgId,
      });
      queueMediaItemsMapRef.current.set(queued.queueId, payload.items);
    }
    const msg = buildMediaMessagePayload({
      messageId: msgId,
      threadId: payload.threadId,
      items: payload.items,
      caption: payload.caption,
      isHd: payload.isHd,
      viewOnce: payload.viewOnce,
      nowMs: now.getTime(),
      timeLabel: formatTimeLabel(now),
      status: queued?.queueId ? 'queued' : 'sent',
    });
    triggerWaSfx('send_tick', { mutedOverride: sfxMuted });
    setThreads((prev) => {
      const next = appendMessageAndBumpThread(prev, payload.threadId, msg);
      showUndo({
        queueId: queued?.queueId,
        messageId: msg.id,
        threadId: payload.threadId,
        label: 'Media share queued',
        expiresAtMs: queued?.expiresAtMs ?? now.getTime() + WA_UNDO_WINDOW_MS,
        previousThreads: prev,
      });
      return next;
    });
    setPreviewOpen(false);
    setPreviewItems([]);
    setPreviewInitialCaption('');
    openThread(payload.threadId);
  };

  const handleCameraCaptured = (item: WaMediaItem) => {
    setMediaGallery((prev) => [item, ...prev]);
    setCameraOpen(false);
    setPreviewItems([item]);
    setPreviewInitialCaption('');
    setPreviewTargetThreadId(selectedThreadId || composerRecipientId || threads[0]?.id || null);
    setPreviewOpen(true);
  };

  const handleOpenAlbumPreview = (selected: WaMediaItem[]) => {
    setAlbumOpen(false);
    setPreviewItems(selected);
    setPreviewInitialCaption('');
    setPreviewTargetThreadId(selectedThreadId || composerRecipientId || threads[0]?.id || null);
    setPreviewOpen(true);
  };

  const startCallForThread = (threadId: string, mode: 'voice' | 'video') => {
    const target = threadsRef.current.find((t) => t.id === threadId) || threadsRef.current[0];
    if (!target) return;
    const now = new Date();
    setCallLog((prev) =>
      [
        {
          id: `call-${now.getTime()}`,
          threadId: target.id,
          contactName: target.contactName,
          phone: target.phone,
          initials: target.initials,
          avatarBg: target.avatarBg,
          mode,
          timeLabel: formatTimeLabel(now),
          timestampMs: now.getTime(),
        },
        ...prev,
      ].slice(0, 30),
    );
    const callRes = executeWhatsAppNativeCall({
      contactName: target.contactName,
      phone: target.phone,
      callType: mode,
    });
    setVoiceConfirmHint(callRes.message);
    onSpeakFeedback?.(callRes.message);
  };

  const handleInlineScheduleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSchedError(null);
    const resolved = resolveOrEnsureQuickRecipientThread();
    const target = resolved
      ? { id: resolved.threadId, contactName: resolved.contactName, phone: resolved.phone }
      : threadsRef.current.find((t) => t.id === composerRecipientId) || threadsRef.current[0];
    const body = schedNote.trim() || composerText.trim();
    if (!target) {
      setSchedError('Enter a name/phone or pick a recipient first.');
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

    if (editingScheduleId && editingScheduleSource === 'queue') {
      setLocalScheduledQueue((prev) =>
        editScheduledWaItem(prev, editingScheduleId, {
          recipientName: target.contactName,
          recipientPhone: target.phone,
          message: body,
          scheduledAtMs: when.getTime(),
        }),
      );
    } else if (editingScheduleId) {
      const record: ScheduledWhatsAppMessage = {
        id: editingScheduleId,
        contactName: target.contactName,
        phone: target.phone,
        message: body,
        scheduledAtIso: when.toISOString(),
        status: 'scheduled',
        createdAtIso: new Date().toISOString(),
      };
      onSaveScheduledMessage(record);
    } else {
      const created = createScheduledWaItem(localScheduledQueue, {
        recipientName: target.contactName,
        recipientPhone: target.phone,
        threadId: target.id,
        message: body,
        scheduledAtMs: when.getTime(),
      });
      setLocalScheduledQueue(created.items);
      onSaveScheduledMessage({
        id: created.created.id,
        contactName: target.contactName,
        phone: target.phone,
        message: body,
        scheduledAtIso: when.toISOString(),
        status: 'scheduled',
        createdAtIso: new Date().toISOString(),
      });
    }

    setEditingScheduleId(null);
    setEditingScheduleSource('prop');
    setSchedNote('');
    setComposerText('');
    setShowInlineSchedule(false);
    setActiveNavTab('chats');
    setChatFilter('scheduled');
    onSpeakFeedback?.(`Scheduled WhatsApp message for ${target.contactName}.`);
  };

  const handleSelectDisambiguatedCandidate = (candidate: WaRecipientCandidate) => {
    const prompt = disambiguation;
    setDisambiguation(null);
    if (!prompt) return;

    const ensured = ensureThreadForContact(threadsRef.current, candidate.name, candidate.phone);
    setThreads(ensured.threads);

    if (prompt.actionKind === 'OPEN_CHAT') {
      openThread(ensured.threadId);
      return;
    }

    if (prompt.actionKind === 'SEND_LAST_PHOTO') {
      const staged =
        prompt.mediaItems && prompt.mediaItems.length > 0
          ? prompt.mediaItems
          : mediaGallery[0]
            ? [mediaGallery[0]]
            : [];
      if (staged.length > 0) {
        setPreviewItems(staged);
        setPreviewInitialCaption(prompt.mediaCaption || '');
        setPreviewTargetThreadId(ensured.threadId);
        setPreviewOpen(true);
        const msg = `Media ready for ${candidate.name} — tap Send to confirm.`;
        setVoiceConfirmHint(msg);
        onSpeakFeedback?.(msg);
      } else {
        setVoiceConfirmHint('No saved photo yet — open Camera or Album first.');
      }
      return;
    }

    setComposerRecipientId(ensured.threadId);
    setComposerText(prompt.messageBody || '');
    setVoiceConfirmHint(`Selected ${candidate.name} — tap Send to confirm.`);
    setActiveNavTab('chats');
    setMobileThreadOpen(false);
    composerInputRef.current?.focus();
  };

  const handleJarvisVoiceCommand = (rawCommand: string) => {
    setIsJarvisPreparing(true);
    setTimeout(() => setIsJarvisPreparing(false), 750);
    const liveShield = loadExcludedChats();
    setExcludedChats(liveShield);
    setDisambiguation(null);
    setIntelligenceCard(null);
    setMobileQuickSendExpanded(true);

    // Phase 03.3: Natural-language media commands (never auto-send silently; always route via preview gate)
    const mediaCmd = parseWhatsAppMediaCommand(rawCommand);
    if (mediaCmd.kind === 'OPEN_CAMERA') {
      launchCamera(mediaCmd.mode);
      const msg =
        mediaCmd.mediaKind === 'video'
          ? 'Opening camera to record a video.'
          : mediaCmd.mode === 'ar'
            ? 'Opening AR HUD camera.'
            : 'Opening camera for photo capture.';
      setVoiceConfirmHint(msg);
      onSpeakFeedback?.(msg);
      return;
    }
    if (mediaCmd.kind === 'OPEN_ALBUM') {
      setAlbumOpen(true);
      const msg = 'Opening Smart Album & device gallery picker.';
      setVoiceConfirmHint(msg);
      onSpeakFeedback?.(msg);
      return;
    }
    if (mediaCmd.kind === 'ATTACH_CAPTION') {
      const staged = previewItems.length > 0 ? previewItems : mediaGallery[0] ? [mediaGallery[0]] : [];
      if (staged.length === 0) {
        const msg = 'No media selected yet — open Camera or Album first.';
        setVoiceConfirmHint(msg);
        onSpeakFeedback?.(msg);
        return;
      }
      setPreviewItems(staged);
      setPreviewInitialCaption(mediaCmd.caption);
      setPreviewTargetThreadId(
        previewTargetThreadId || selectedThreadId || composerRecipientId || threads[0]?.id || null,
      );
      setPreviewOpen(true);
      const msg = `Caption attached in preview: "${mediaCmd.caption}". Confirm recipient and tap Send.`;
      setVoiceConfirmHint(msg);
      onSpeakFeedback?.(msg);
      return;
    }
    if (mediaCmd.kind === 'SHARE_MEDIA') {
      const mediaItem =
        mediaCmd.mediaRef === 'current_video'
          ? mediaGallery.find((m) => m.kind === 'video')
          : mediaCmd.mediaRef === 'last_photo'
            ? mediaGallery.find((m) => m.kind === 'photo') || mediaGallery[0]
            : previewItems[0] || mediaGallery[0];
      if (!mediaItem) {
        const msg =
          mediaCmd.mediaRef === 'current_video'
            ? 'No saved video yet — record a video or select one from Gallery.'
            : 'No saved photo yet — open Camera or Album first.';
        setVoiceConfirmHint(msg);
        onSpeakFeedback?.(msg);
        return;
      }

      const rawQuery = mediaCmd.recipientQuery.trim();
      let discovery = discoverWhatsAppContacts(rawQuery, localContacts, threads, {
        excludedChats: liveShield,
      });
      if (discovery.status === 'not_found' && mediaCmd.isGroupHint) {
        const stripped = rawQuery.replace(/\s+group$/i, '').trim();
        if (stripped) {
          discovery = discoverWhatsAppContacts(stripped, localContacts, threads, {
            excludedChats: liveShield,
          });
        }
      }

      if (discovery.status === 'permission_denied') {
        setActiveNavTab('chats');
        setMobileThreadOpen(false);
        setVoiceConfirmHint(discovery.message);
        onSpeakFeedback?.(discovery.message);
        return;
      }
      if (discovery.status === 'duplicate_names' || discovery.status === 'multiple_matches') {
        setDisambiguation({
          contactQuery: rawQuery,
          actionKind: 'SEND_LAST_PHOTO',
          mediaItems: [mediaItem],
          mediaCaption: mediaCmd.caption,
          candidates: discovery.matches.map((m) => ({
            id: m.id,
            name: m.name,
            phone: m.phone,
            threadId: m.threadId,
            source:
              m.source === 'thread'
                ? 'thread'
                : m.source === 'direct_phone'
                  ? 'direct_phone'
                  : 'contact',
          })),
        });
        setActiveNavTab('chats');
        setMobileThreadOpen(false);
        const names = discovery.matches
          .map((c) => `${c.name}${c.phone ? ` (${c.phone})` : ''}`)
          .slice(0, 3)
          .join(' or ');
        setVoiceConfirmHint(discovery.message);
        onSpeakFeedback?.(`Multiple matches found for ${rawQuery}: ${names}. Choose one.`);
        return;
      }
      if (discovery.status === 'not_found' || discovery.matches.length === 0) {
        const msg = `No WhatsApp contact or group found for "${rawQuery}".`;
        setVoiceConfirmHint(msg);
        onSpeakFeedback?.(msg);
        return;
      }

      const targetMatch = discovery.matches[0];
      if (
        isChatExcluded(
          { sender: targetMatch.name, chatId: targetMatch.threadId || targetMatch.id },
          liveShield,
        )
      ) {
        const msg = `Blocked by Privacy Shield for "${targetMatch.name}" — media not staged.`;
        setVoiceConfirmHint(msg);
        onSpeakFeedback?.(msg);
        return;
      }

      let targetThreadId = targetMatch.threadId;
      if (!targetThreadId) {
        const ensured = ensureThreadForContact(threads, targetMatch.name, targetMatch.phone);
        setThreads(ensured.threads);
        targetThreadId = ensured.threadId;
      }
      setPreviewItems([mediaItem]);
      setPreviewInitialCaption(mediaCmd.caption || '');
      setPreviewTargetThreadId(targetThreadId);
      setPreviewOpen(true);
      const hint = `Preview ready for ${targetMatch.name} — tap Send to confirm. ${getMediaShareCapabilities().note}`;
      setVoiceConfirmHint(hint);
      onSpeakFeedback?.(`Preview ready for ${targetMatch.name}. Confirm Send to share.`);
      return;
    }

    // Phase 03.4: Smart Media Search & Intelligence commands (strictly separates finding from sharing)
    const smartMediaCmd = parseSmartMediaQuery(rawCommand);
    if (smartMediaCmd.kind === 'SEARCH_MEDIA') {
      setAlbumSearchQuery(rawCommand.trim());
      setAlbumOpen(true);
      const msg = `Opening Smart Media Search for "${rawCommand.trim()}".`;
      setVoiceConfirmHint(msg);
      onSpeakFeedback?.(msg);
      return;
    }
    if (
      smartMediaCmd.kind === 'DESCRIBE_IMAGE' ||
      smartMediaCmd.kind === 'CHECK_DOCUMENT' ||
      smartMediaCmd.kind === 'EXTRACT_TEXT'
    ) {
      setAlbumOpen(true);
      const msg =
        'Open Smart Media Search and tap the sparkle button on any photo to ask JARVIS honestly (metadata-only when pixel vision/OCR is unavailable).';
      setVoiceConfirmHint(msg);
      onSpeakFeedback?.(msg);
      return;
    }
    if (smartMediaCmd.kind === 'SEARCH_AND_PREPARE_SHARE') {
      void prepareMediaSearchForWhatsAppShare(
        {
          rawCommand,
          items: mediaGallery,
          contacts: localContacts,
          threads,
          userConfirmed: false,
        },
        loadMediaIndex(),
        { excludedChats: liveShield },
      ).then((res) => {
        if (res.status === 'ambiguous_media' || res.status === 'empty') {
          setAlbumSearchQuery(smartMediaCmd.searchCriteria.raw);
          setAlbumOpen(true);
          setVoiceConfirmHint(res.message);
          onSpeakFeedback?.(res.message);
          return;
        }
        if (res.status === 'recipient_ambiguous' && res.discovery && res.selectedMedia) {
          setDisambiguation({
            contactQuery: smartMediaCmd.recipientQuery,
            actionKind: 'SEND_LAST_PHOTO',
            mediaItems: [res.selectedMedia],
            mediaCaption: res.caption,
            candidates: res.discovery.matches.map((m) => ({
              id: m.id,
              name: m.name,
              phone: m.phone,
              threadId: m.threadId,
              source:
                m.source === 'thread'
                  ? 'thread'
                  : m.source === 'direct_phone'
                    ? 'direct_phone'
                    : 'contact',
            })),
          });
          setActiveNavTab('chats');
          setMobileThreadOpen(false);
          setVoiceConfirmHint(res.message);
          onSpeakFeedback?.(res.message);
          return;
        }
        if (res.status === 'preview_required' && res.selectedMedia && res.verifiedRecipient) {
          let targetThreadId = res.verifiedRecipient.threadId;
          if (!targetThreadId) {
            const ensured = ensureThreadForContact(
              threadsRef.current,
              res.verifiedRecipient.name,
              res.verifiedRecipient.phone,
            );
            setThreads(ensured.threads);
            targetThreadId = ensured.threadId;
          }
          setPreviewItems([res.selectedMedia]);
          setPreviewInitialCaption(res.caption || '');
          setPreviewTargetThreadId(targetThreadId);
          setPreviewOpen(true);
          setVoiceConfirmHint(res.message);
          onSpeakFeedback?.(
            `Preview ready for ${res.verifiedRecipient.name}. Confirm Send to share.`,
          );
          return;
        }
        setVoiceConfirmHint(res.message);
        onSpeakFeedback?.(res.message);
      });
      return;
    }

    const autoIntent = parseWhatsAppAutomationCommand(rawCommand, localContacts, threads);

    if (autoIntent.kind === 'UNREAD_SUMMARY') {
      const intel = summarizeWhatsAppIntelligence({
        mode: 'unread',
        threads,
        notifications: shieldedNotifications,
        excludedChats: liveShield,
      });
      setIntelligenceCard(intel);
      setActiveNavTab('chats');
      setMobileThreadOpen(false);
      onSpeakFeedback?.(intel.summaryText);
      return;
    }

    if (autoIntent.kind === 'CONTACT_CONTEXT') {
      const intel = summarizeWhatsAppIntelligence({
        mode: 'contact',
        contactQuery: autoIntent.contactQuery,
        threads,
        notifications: shieldedNotifications,
        excludedChats: liveShield,
      });
      setIntelligenceCard(intel);
      setActiveNavTab('chats');
      setMobileThreadOpen(false);
      onSpeakFeedback?.(intel.summaryText);
      return;
    }

    if (autoIntent.kind === 'SEARCH_CHAT') {
      const searchRes = searchWhatsAppConversations(autoIntent.contactQuery, threads, {
        filter: autoIntent.filter,
        excludedChats: liveShield,
      });
      setActiveNavTab('chats');
      setMobileThreadOpen(false);
      setChatSearch(autoIntent.contactQuery);
      if (autoIntent.filter === 'group') {
        setChatFilter('groups');
      } else {
        setChatFilter('all');
      }
      if (searchRes.conversations.length === 1 && searchRes.conversations[0].threadId) {
        setSelectedThreadId(searchRes.conversations[0].threadId);
      }
      setVoiceConfirmHint(searchRes.message);
      onSpeakFeedback?.(searchRes.message);
      return;
    }

    if (autoIntent.kind === 'OPEN_CHAT') {
      const discovery = discoverWhatsAppContacts(autoIntent.contactQuery, localContacts, threads, {
        excludedChats: liveShield,
      });
      if (discovery.status === 'permission_denied') {
        setActiveNavTab('chats');
        setMobileThreadOpen(false);
        setVoiceConfirmHint(discovery.message);
        onSpeakFeedback?.(discovery.message);
        return;
      }
      if (discovery.status === 'duplicate_names' || discovery.status === 'multiple_matches') {
        setDisambiguation({
          contactQuery: autoIntent.contactQuery,
          actionKind: 'OPEN_CHAT',
          candidates: discovery.matches.map((m) => ({
            id: m.id,
            name: m.name,
            phone: m.phone,
            threadId: m.threadId,
            source: m.source === 'thread' ? 'thread' : m.source === 'direct_phone' ? 'direct_phone' : 'contact',
          })),
        });
        setActiveNavTab('chats');
        setMobileThreadOpen(false);
        const names = discovery.matches.map((c) => `${c.name}${c.phone ? ` (${c.phone})` : ''}`).slice(0, 3).join(' or ');
        setVoiceConfirmHint(discovery.message);
        onSpeakFeedback?.(`Multiple matches found for ${autoIntent.contactQuery}: ${names}. Choose one.`);
        return;
      }
    }

    if (
      (autoIntent.kind === 'SEND_MESSAGE' ||
        autoIntent.kind === 'OPEN_CHAT' ||
        autoIntent.kind === 'SEND_LAST_PHOTO') &&
      autoIntent.resolution.status === 'NEEDS_DISAMBIGUATION'
    ) {
      setDisambiguation({
        contactQuery: autoIntent.contactQuery,
        actionKind: autoIntent.kind,
        messageBody: autoIntent.kind === 'SEND_MESSAGE' ? autoIntent.messageBody : undefined,
        candidates: autoIntent.resolution.candidates,
      });
      setActiveNavTab('chats');
      setMobileThreadOpen(false);
      const names = autoIntent.resolution.candidates.map((c) => c.name).join(' or ');
      onSpeakFeedback?.(`Multiple matches found for ${autoIntent.contactQuery}: ${names}. Choose one.`);
      return;
    }

    const parsed = parseJarvisWaCommand(rawCommand, threads, localContacts);

    if (parsed.kind === 'OPEN_CAMERA') {
      launchCamera(parsed.mode);
      onSpeakFeedback?.(parsed.mode === 'ar' ? 'Opening AR HUD camera.' : 'Opening camera.');
      return;
    }

    if (parsed.kind === 'SEND_LAST_PHOTO') {
      const latest = mediaGallery[0];
      if (!latest) {
        setVoiceConfirmHint('No saved photo yet — open Camera or Album first.');
        return;
      }
      let targetId = parsed.matchedThreadId || selectedThreadId || composerRecipientId;
      if (!parsed.matchedThreadId && parsed.matchedName) {
        const ensured = ensureThreadForContact(
          threads,
          parsed.matchedName,
          parsed.matchedPhone || '',
        );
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
        `Draft ready for ${parsed.matchedName || parsed.contactQuery} — tap Send to confirm`,
      );
      setActiveNavTab('chats');
      setMobileThreadOpen(false);
      onSpeakFeedback?.(
        `Draft ready for ${parsed.matchedName || parsed.contactQuery}. Tap Send to confirm.`,
      );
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

    setComposerText(rawCommand);
    setActiveNavTab('chats');
    setMobileThreadOpen(false);
    setVoiceConfirmHint('Drafted into composer — pick a contact and tap Send');
  };

  // Phase 01 Privacy Shield filtering applied uniformly to notifications
  const shieldedNotifications = useMemo(
    () =>
      notifications.filter(
        (n) => !isChatExcluded({ sender: n.sender, chatId: n.threadId }, excludedChats),
      ),
    [notifications, excludedChats],
  );
  const hiddenByShieldCount = notifications.length - shieldedNotifications.length;
  const unreadNotifsCount = shieldedNotifications.filter((n) => n.unread).length;
  const visibleNotifs = showAllNotifs
    ? shieldedNotifications
    : shieldedNotifications.slice(0, 2);

  // Phase 13.6 Auto-Pilot & Video-Requested Quick Polish handlers
  const syncScheduledRuleToQueue = (rule: AutoPilotRule): AutoPilotRule => {
    if (rule.triggerType !== 'scheduled_event' || !rule.scheduledAtIso) return rule;
    const recipientName = rule.targetName?.trim() || 'Stark Labs Squad';
    const messageBody =
      rule.replyTemplate?.trim() ||
      `Scheduled message for ${recipientName} via JARVIS Auto-Pilot.`;
    const matchedThread = threadsRef.current.find(
      (t) =>
        t.id === rule.targetThreadId ||
        t.contactName.toLowerCase() === recipientName.toLowerCase(),
    );
    const scheduledAtMs = new Date(rule.scheduledAtIso).getTime();
    if (!Number.isFinite(scheduledAtMs)) return rule;
    const res = createScheduledWaItem(localScheduledQueue, {
      recipientName: matchedThread?.contactName || recipientName,
      recipientPhone: matchedThread?.phone || rule.targetPhone || '',
      threadId: matchedThread?.id || rule.targetThreadId,
      message: messageBody,
      scheduledAtMs,
    });
    if (res.created) {
      setLocalScheduledQueue(res.items);
      onSaveScheduledMessage({
        id: res.created.id,
        contactName: res.created.recipientName,
        phone: res.created.recipientPhone,
        message: res.created.message,
        scheduledAtIso: res.created.scheduledAtIso,
        status: 'scheduled',
        createdAtIso: res.created.createdAtIso,
      });
      return { ...rule, linkedScheduledId: res.created.id };
    }
    return rule;
  };

  const handleToggleAutoPilotEnabled = () => {
    setAutoPilotEnabled((prev) => saveAutoPilotEnabled(!prev));
  };

  const handleUpsertAutoPilotRule = (rule: AutoPilotRule) => {
    const synced =
      rule.triggerType === 'scheduled_event' && !rule.linkedScheduledId
        ? syncScheduledRuleToQueue(rule)
        : rule;
    setAutoPilotRules((prev) => upsertAutoPilotRule(prev, synced));
    setVoiceConfirmHint(
      synced.triggerType === 'scheduled_event'
        ? `Saved "${synced.name}" & synced into Send Later (JARVIS).`
        : `Saved Auto-Pilot rule "${synced.name}".`,
    );
  };

  const handleDeleteAutoPilotRule = (ruleId: string) => {
    setAutoPilotRules((prev) => deleteAutoPilotRule(prev, ruleId));
  };

  const handleToggleAutoPilotRule = (ruleId: string) => {
    setAutoPilotRules((prev) => toggleAutoPilotRule(prev, ruleId));
  };

  const handleApplyQuickTemplate = (templateId: string) => {
    const tpl = buildQuickTemplateRules().find((t) => t.id === templateId);
    if (!tpl) return;
    const synced = syncScheduledRuleToQueue(tpl);
    setAutoPilotRules((prev) => upsertAutoPilotRule(prev, synced));
    setVoiceConfirmHint(
      synced.triggerType === 'scheduled_event'
        ? `Added "${synced.name}" and synced to Send Later (JARVIS).`
        : `Added Quick Template "${synced.name}".`,
    );
  };

  const handleTestAutoPilotRule = (
    rule: AutoPilotRule,
    sampleText: string,
    sampleSender: string,
  ) => {
    const matchedThread = threadsRef.current.find(
      (t) => t.contactName.toLowerCase() === sampleSender.trim().toLowerCase(),
    );
    const evalRes = evaluateIncomingForAutoPilot({
      enabled: true, // Dry-run test evaluates rule regardless of master kill-switch
      messageText: sampleText,
      sender: sampleSender || 'Ankit',
      threadId: matchedThread?.id,
      phone: matchedThread?.phone,
      isGroup: matchedThread?.kind === 'group',
      recentAllowedMessages: matchedThread?.messages,
      rules: [{ ...rule, enabled: true }],
      toneProfiles: autoPilotTones,
      studyNotes,
      excludedChats,
      cooldownHistory: autoPilotCooldowns,
    });
    if (evalRes.logEntry) {
      const testEntry: AutoPilotActivityEntry = {
        ...evalRes.logEntry,
        ruleName: `${evalRes.logEntry.ruleName} (Test)`,
      };
      setAutoPilotLog((prev) => appendAutoPilotLog(prev, testEntry));
      setVoiceConfirmHint(
        evalRes.replyText
          ? `Test result (${evalRes.status}): "${evalRes.replyText.slice(0, 80)}"`
          : `Test result: ${evalRes.status} — ${evalRes.reason}`,
      );
    } else {
      const noHitEntry: AutoPilotActivityEntry = {
        id: `ap-test-${Date.now()}`,
        timestampMs: Date.now(),
        timeLabel: formatTimeLabel(new Date()),
        contact: sampleSender || 'Test',
        ruleId: rule.id,
        ruleName: `${rule.name} (Test)`,
        triggerType: rule.triggerType,
        status: 'Draft Suggested',
        noteMatchSummary: evalRes.reason,
      };
      setAutoPilotLog((prev) => appendAutoPilotLog(prev, noHitEntry));
      setVoiceConfirmHint(evalRes.reason);
    }
  };

  const handleSetContactTone = (contactName: string, tone: AutoPilotTone) => {
    setAutoPilotTones((prev) => setContactToneProfile(prev, contactName, tone));
  };

  const handleClearAutoPilotLog = () => {
    setAutoPilotLog(clearAutoPilotLog());
  };

  const handleToggleFavoriteThread = (threadId: string) => {
    setThreads((prev) => toggleThreadFavorite(prev, threadId));
  };

  const handleExportThreadTxt = (thread: WaThreadRecord) => {
    const content = formatThreadAsExportText(thread);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = thread.contactName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'chat';
    a.href = url;
    a.download = `whatsapp-${safeName}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setVoiceConfirmHint(`Exported local chat "${thread.contactName}" as .txt.`);
  };

  const handleClearThreadLocal = (threadId: string) => {
    setThreads((prev) => clearThreadMessages(prev, threadId));
    setVoiceConfirmHint('Cleared local thread messages (WhatsApp app history untouched).');
  };

  const handleSendDocumentToThread = (threadId: string, doc: WaDocumentMeta) => {
    const now = new Date();
    const msg: WaMessage = {
      id: `msg-doc-${now.getTime()}-${Math.random().toString(36).slice(2, 5)}`,
      threadId,
      sender: 'me',
      type: 'document',
      text: `Document: ${doc.name} (${doc.sizeLabel})`,
      document: doc,
      timeLabel: formatTimeLabel(now),
      timestampMs: now.getTime(),
      status: isOnlineRef.current ? 'sent' : 'queued',
      deliveryMode: 'local_draft',
    };
    setThreads((prev) => appendMessageAndBumpThread(prev, threadId, msg));
    setVoiceConfirmHint(`Added "${doc.name}" preview card (attach actual file in WhatsApp if sending externally).`);
  };

  const handleDeleteMessageWithUndo = (threadId: string, messageId: string) => {
    const snapshot = threadsRef.current;
    if (deleteUndoTimerRef.current) clearTimeout(deleteUndoTimerRef.current);
    setThreads((prev) => deleteMessageForMe(prev, threadId, messageId));
    setDeleteUndoState({ messageId, threadId, previousThreads: snapshot });
    deleteUndoTimerRef.current = setTimeout(() => {
      setDeleteUndoState(null);
      deleteUndoTimerRef.current = null;
    }, 5000);
  };

  const handleUndoDeleteMessage = () => {
    if (!deleteUndoState) return;
    if (deleteUndoTimerRef.current) {
      clearTimeout(deleteUndoTimerRef.current);
      deleteUndoTimerRef.current = null;
    }
    setThreads(deleteUndoState.previousThreads);
    setDeleteUndoState(null);
    setVoiceConfirmHint('Restored deleted message.');
  };

  const totalUnreadChats = threads.reduce((acc, t) => acc + t.unreadCount, 0);
  const favoriteCount = threads.filter((t) => Boolean(t.favorite) && !t.archived).length;
  const groupThreads = useMemo(() => threads.filter((t) => t.kind === 'group'), [threads]);

  // Unified scheduled list combining parent scheduledMessages + Phase 04 queue without duplicates
  const scheduledUnified = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        contactName: string;
        phone: string;
        message: string;
        scheduledAtIso: string;
        source: 'prop' | 'queue';
        rawProp?: ScheduledWhatsAppMessage;
      }
    >();
    for (const item of listScheduledWaItems(localScheduledQueue)) {
      map.set(item.id, {
        id: item.id,
        contactName: item.recipientName,
        phone: item.recipientPhone,
        message: item.message,
        scheduledAtIso: new Date(item.scheduledAtMs).toISOString(),
        source: 'queue',
      });
    }
    for (const item of scheduledMessages) {
      if (item.status !== 'scheduled') continue;
      map.set(item.id, {
        id: item.id,
        contactName: item.contactName,
        phone: item.phone,
        message: item.message,
        scheduledAtIso: item.scheduledAtIso,
        source: 'prop',
        rawProp: item,
      });
    }
    return [...map.values()].sort(
      (a, b) => new Date(a.scheduledAtIso).getTime() - new Date(b.scheduledAtIso).getTime(),
    );
  }, [localScheduledQueue, scheduledMessages]);

  const filteredChats = useMemo(
    () => filterWaThreads(threads, chatFilter, chatSearch),
    [threads, chatFilter, chatSearch],
  );
  const archivedThreads = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    return threads.filter(
      (t) =>
        Boolean(t.archived) &&
        (!q ||
          t.contactName.toLowerCase().includes(q) ||
          t.lastMessage.toLowerCase().includes(q)),
    );
  }, [threads, chatSearch]);
  const starredMessages = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    const list = getStarredMessages(threads);
    if (!q) return list;
    return list.filter(
      (item) =>
        item.contactName.toLowerCase().includes(q) ||
        (item.message.text || '').toLowerCase().includes(q) ||
        formatMessagePreview(item.message).toLowerCase().includes(q),
    );
  }, [threads, chatSearch]);
  const forwardTargetThreads = useMemo(
    () =>
      threads
        .filter((t) => !t.archived)
        .map((t) => ({
          id: t.id,
          contactName: t.contactName,
          phone: t.phone,
          initials: t.initials,
          avatarBg: t.avatarBg,
        })),
    [threads],
  );
  const activeRecipient =
    threads.find((t) => t.id === composerRecipientId) || threads[0] || null;
  const desktopActiveThread =
    threads.find((t) => t.id === selectedThreadId) || threads[0] || null;

  const handleHeaderBellClick = () => {
    setActiveNavTab('chats');
    setMobileThreadOpen(false);
    setNotifExpanded(true);
    setTimeout(() => {
      notificationsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const handleHeaderSearchClick = () => {
    setActiveNavTab('chats');
    setMobileThreadOpen(false);
    setTimeout(() => searchInputRef.current?.focus(), 60);
  };

  const directResolution = useMemo(
    () => resolveDirectRecipientInput(directRecipientInput, threads, localContacts),
    [directRecipientInput, threads, localContacts],
  );

  const canSendQuickComposer =
    composerText.trim().length > 0 &&
    (Boolean(directRecipientInput.trim()) || Boolean(activeRecipient));

  const handleHeaderComposeClick = () => {
    setActiveNavTab('chats');
    setMobileThreadOpen(false);
    setMobileQuickSendExpanded(true);
    setTimeout(() => directRecipientRef.current?.focus(), 80);
  };

  const handleTogglePinRow = (threadId: string) => {
    const res = toggleThreadPin(threadsRef.current, threadId);
    if (!res.changed && res.reason) {
      triggerWaSfx('alert_ping', { mutedOverride: sfxMuted });
      setVoiceConfirmHint(res.reason);
      return;
    }
    setThreads(res.threads);
    const target = res.threads.find((t) => t.id === threadId);
    if (target) {
      setVoiceConfirmHint(target.pinned ? `Pinned ${target.contactName}` : `Unpinned ${target.contactName}`);
    }
  };

  const handleToggleUnreadRow = (threadId: string) => {
    setThreads((prev) => toggleThreadUnread(prev, threadId));
  };

  const handleArchiveRow = (threadId: string) => {
    const target = threadsRef.current.find((t) => t.id === threadId);
    setThreads((prev) => toggleThreadArchive(prev, threadId));
    if (target) {
      setVoiceConfirmHint(
        target.archived ? `Unarchived ${target.contactName}` : `Archived ${target.contactName}`,
      );
    }
  };

  const handleApplyMuteDuration = (threadId: string, duration: WaMuteDuration) => {
    setThreads((prev) => setThreadMute(prev, threadId, duration));
    setMutePickerThreadId(null);
    const target = threadsRef.current.find((t) => t.id === threadId);
    const label =
      duration === 'off'
        ? `Unmuted ${target?.contactName || 'chat'}`
        : `Muted ${target?.contactName || 'chat'} (${duration})`;
    setVoiceConfirmHint(label);
  };

  const handleRowPointerDown = (threadId: string, e: ReactPointerEvent<HTMLDivElement>) => {
    rowSwipeStartRef.current = { threadId, x: e.clientX, y: e.clientY };
    suppressRowClickRef.current = false;
  };

  const handleRowPointerMove = (threadId: string, e: ReactPointerEvent<HTMLDivElement>) => {
    const start = rowSwipeStartRef.current;
    if (!start || start.threadId !== threadId) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dy) > 16 && Math.abs(dy) > Math.abs(dx)) {
      rowSwipeStartRef.current = null;
      setSwipeRowOffset(null);
      return;
    }
    if (Math.abs(dx) > 12) {
      const clamped = Math.max(-96, Math.min(96, dx));
      setSwipeRowOffset({ threadId, offsetX: clamped });
    }
  };

  const handleRowPointerUp = (threadId: string, e: ReactPointerEvent<HTMLDivElement>) => {
    const start = rowSwipeStartRef.current;
    rowSwipeStartRef.current = null;
    if (!start || start.threadId !== threadId) {
      setSwipeRowOffset(null);
      return;
    }
    const dx = e.clientX - start.x;
    if (dx > 64) {
      suppressRowClickRef.current = true;
      handleTogglePinRow(threadId);
    } else if (dx < -64) {
      suppressRowClickRef.current = true;
      handleArchiveRow(threadId);
    }
    setSwipeRowOffset(null);
  };

  const undoSecondsLeft = Math.max(1, Math.ceil(undoRemainingMs / 1000));
  const undoProgressPct = Math.max(
    0,
    Math.min(100, (undoRemainingMs / WA_UNDO_WINDOW_MS) * 100),
  );

  const undoToastNode =
    undoToast &&
    (() => {
      const node = (
        <div
          role="status"
          aria-live="polite"
          data-testid="wa-undo-toast"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[105] w-[min(22rem,calc(100vw-2rem))] rounded-2xl bg-[#202c33] border border-[#2a3942] shadow-2xl overflow-hidden wa-slide-up"
        >
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-[#e9edef] text-xs font-medium">
            <div className="flex items-center gap-2 min-w-0">
              <span
                data-testid="wa-undo-countdown"
                className="w-5 h-5 rounded-full bg-[#0b141a] border border-[#22d3ee]/50 text-[#22d3ee] text-[10px] font-bold flex items-center justify-center tabular-nums shrink-0"
              >
                {undoSecondsLeft}
              </span>
              <span className="truncate">{undoToast.label}</span>
            </div>
            <button
              type="button"
              data-testid="wa-undo-btn"
              onClick={handleUndoSend}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0b141a] hover:bg-[#005c4b] text-[#25d366] font-semibold cursor-pointer shrink-0 transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Undo</span>
            </button>
          </div>
          <div className="h-0.5 w-full bg-[#0b141a]">
            <div
              className="h-full bg-[#25d366] transition-[width] duration-100 ease-linear"
              style={{ width: `${undoProgressPct}%` }}
            />
          </div>
        </div>
      );
      return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
    })();

  const handleAddExcludedSender = (e: FormEvent) => {
    e.preventDefault();
    const clean = newExcludedSender.trim();
    if (!clean) return;
    setExcludedChats((prev) => addExcludedChatSender(prev, clean));
    setNewExcludedSender('');
  };

  const handleAddExcludedChatId = (e: FormEvent) => {
    e.preventDefault();
    const clean = newExcludedChatId.trim();
    if (!clean) return;
    setExcludedChats((prev) => addExcludedChatId(prev, clean));
    setNewExcludedChatId('');
  };

  const handleAddWaContactSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanName = newContactName.trim();
    const cleanPhone = newContactPhone.trim();
    if (!cleanName && !cleanPhone) {
      setContactsNotice('Enter a contact name and phone number.');
      return;
    }
    const phoneInfo = normalizeIndianPhone(cleanPhone);
    const { contacts: nextContacts, created } = addPersistentWaContact(localContacts, {
      name: cleanName || (phoneInfo.isPhone ? phoneInfo.e164 : cleanPhone),
      phone: phoneInfo.isPhone ? phoneInfo.e164 : cleanPhone,
    });
    setLocalContacts(nextContacts);
    const ensured = ensureThreadForContact(
      threadsRef.current,
      created.name,
      created.phone,
      created.id,
    );
    setThreads(ensured.threads);
    threadsRef.current = ensured.threads;
    setComposerRecipientId(ensured.threadId);
    onAddContact?.({
      name: created.name,
      phone: created.phone,
      label: created.label,
      whatsappAvailable: true,
    });
    setNewContactName('');
    setNewContactPhone('');
    setContactsNotice(`Added ${created.name} (${created.phone || 'no number'})`);
  };

  const handleDeleteWaContact = (contact: JarvisContact) => {
    const nextContacts = deletePersistentWaContact(localContacts, contact.id);
    setLocalContacts(nextContacts);
    const cleanDigits = contact.phone.replace(/[^\d]/g, '');
    const filteredThreads = threadsRef.current.filter((t) => {
      if (t.contactId === contact.id) return false;
      if (cleanDigits && t.phone.replace(/[^\d]/g, '') === cleanDigits) return false;
      return true;
    });
    setThreads(filteredThreads);
    threadsRef.current = filteredThreads;
    setNotifications((prev) =>
      prev.filter(
        (n) =>
          n.contactId !== contact.id &&
          n.sender.toLowerCase() !== contact.name.toLowerCase() &&
          (!cleanDigits || n.phone.replace(/[^\d]/g, '') !== cleanDigits),
      ),
    );
    if (selectedThreadId && !filteredThreads.some((t) => t.id === selectedThreadId)) {
      setSelectedThreadId(null);
      setMobileThreadOpen(false);
    }
    if (composerRecipientId && !filteredThreads.some((t) => t.id === composerRecipientId)) {
      setComposerRecipientId(filteredThreads[0]?.id || '');
    }
    onDeleteContact?.(contact.id);
    setContactsNotice(`Deleted ${contact.name}.`);
  };

  const handleSyncPhoneContacts = () => {
    const synced = executeNativeWhatsAppContactSync();
    if (!synced.ok) {
      setContactsNotice(synced.message);
      return;
    }
    const merged = mergeSyncedWaContacts(localContacts, synced.contacts);
    setLocalContacts(merged.contacts);
    let nextThreads = [...threadsRef.current];
    for (const c of synced.contacts.slice(0, 30)) {
      const ensured = ensureThreadForContact(nextThreads, c.name, c.phone, c.id);
      nextThreads = ensured.threads;
    }
    setThreads(nextThreads);
    threadsRef.current = nextThreads;
    setContactsNotice(
      `Synced ${synced.contacts.length} device contact(s) (${merged.addedCount} added, ${merged.updatedCount} updated).`,
    );
  };

  const handleClearDemoWaContacts = () => {
    const cleared = clearDemoWaContactsAndThreads(localContacts, threadsRef.current);
    setLocalContacts(cleared.contacts);
    setThreads(cleared.threads);
    threadsRef.current = cleared.threads;
    setNotifications((prev) =>
      prev.filter(
        (n) =>
          !(n.id === 'wn-1' || n.id === 'wn-2' || n.id === 'wn-3') &&
          (!n.contactId || !SEED_DEMO_CONTACT_IDS.has(n.contactId)),
      ),
    );
    if (selectedThreadId && !cleared.threads.some((t) => t.id === selectedThreadId)) {
      setSelectedThreadId(null);
      setMobileThreadOpen(false);
    }
    if (composerRecipientId && !cleared.threads.some((t) => t.id === composerRecipientId)) {
      setComposerRecipientId(cleared.threads[0]?.id || '');
    }
    onClearDemoContacts?.();
    setContactsNotice('Cleared all demo contacts and sample threads.');
  };

  const resolveOrEnsureQuickRecipientThread = (): {
    threadId: string;
    contactName: string;
    phone: string;
    hint?: string;
  } | null => {
    if (directResolution) {
      if (directResolution.kind === 'phone') {
        const ensured = ensureThreadForContact(
          threadsRef.current,
          directResolution.phone,
          directResolution.phone,
        );
        setThreads(ensured.threads);
        threadsRef.current = ensured.threads;
        setComposerRecipientId(ensured.threadId);
        return {
          threadId: ensured.threadId,
          contactName: directResolution.phone,
          phone: directResolution.phone,
          hint: `Queued direct WhatsApp to ${directResolution.phone} (3s Undo)`,
        };
      }
      if (directResolution.kind === 'saved') {
        let targetId = directResolution.threadId;
        if (!targetId) {
          const ensured = ensureThreadForContact(
            threadsRef.current,
            directResolution.contactName,
            directResolution.phone,
            directResolution.contactId,
          );
          setThreads(ensured.threads);
          threadsRef.current = ensured.threads;
          targetId = ensured.threadId;
        }
        setComposerRecipientId(targetId);
        return {
          threadId: targetId,
          contactName: directResolution.contactName,
          phone: directResolution.phone,
        };
      }
      const ensured = ensureThreadForContact(
        threadsRef.current,
        directResolution.contactName,
        '',
      );
      setThreads(ensured.threads);
      threadsRef.current = ensured.threads;
      setComposerRecipientId(ensured.threadId);
      return {
        threadId: ensured.threadId,
        contactName: directResolution.contactName,
        phone: '',
        hint: `Queued WhatsApp draft for "${directResolution.contactName}" (opens WhatsApp contact picker after 3s Undo)`,
      };
    }

    if (!activeRecipient) return null;
    return {
      threadId: activeRecipient.id,
      contactName: activeRecipient.contactName,
      phone: activeRecipient.phone,
    };
  };

  return (
    <div
      data-testid="wa-mode-workspace"
      className={`w-full max-w-full min-w-0 bg-[#0b141a] text-[#e9edef] overflow-hidden flex flex-col ${
        standalone ? 'h-[100dvh]' : 'rounded-2xl border border-[#2a3942] min-h-[78dvh]'
      } ${hudAccentMode ? 'ring-1 ring-[#22d3ee]/40 shadow-[0_0_24px_-8px_rgba(34,211,238,0.28)]' : ''}`}
    >
      {/* ── 1. HEADER ─────────────────────────────────────────────────── */}
      <header
        className={`items-center justify-between gap-2 px-3 sm:px-4 h-14 bg-[#202c33] border-b border-[#2a3942] shrink-0 ${
          mobileThreadOpen ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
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
          <span
            className="w-8 h-8 rounded-full bg-[#25d366] text-[#0b141a] flex items-center justify-center shrink-0"
            aria-hidden="true"
          >
            <MessageCircle className="w-4.5 h-4.5 fill-current" />
          </span>
          <span className="text-base font-bold tracking-tight text-[#e9edef] whitespace-nowrap">
            WhatsApp
          </span>
          <span
            data-testid="wa-jarvis-pill"
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold tracking-wide whitespace-nowrap shrink-0 ${
              isOnline
                ? 'bg-[#22d3ee]/12 border-[#22d3ee]/45 text-[#22d3ee]'
                : 'bg-amber-500/15 border-amber-400/50 text-amber-300'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isOnline ? 'bg-[#25d366]' : 'bg-amber-400'
              }`}
              aria-hidden="true"
            />
            <span>{isOnline ? 'AI: Live' : 'AI: Offline'}</span>
          </span>
          {!isOnline && (
            <span
              data-testid="wa-offline-badge"
              className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-[10px] text-amber-300 whitespace-nowrap"
            >
              <WifiOff className="w-3 h-3" aria-hidden="true" />
              <span>Offline — queued locally</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            data-testid="wa-header-bell-btn"
            onClick={handleHeaderBellClick}
            aria-label={`Notifications (${unreadNotifsCount} unread)`}
            className="relative w-9 h-9 rounded-full hover:bg-[#2a3942] text-[#e9edef] flex items-center justify-center cursor-pointer"
          >
            <Bell className="w-4.5 h-4.5" aria-hidden="true" />
            {unreadNotifsCount > 0 && (
              <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#25d366] text-[#0b141a] text-[9px] font-bold flex items-center justify-center tabular-nums">
                {unreadNotifsCount > 9 ? '9+' : unreadNotifsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            data-testid="wa-header-search-btn"
            onClick={handleHeaderSearchClick}
            aria-label="Search chats"
            className="w-9 h-9 rounded-full hover:bg-[#2a3942] text-[#e9edef] flex items-center justify-center cursor-pointer"
          >
            <Search className="w-4.5 h-4.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="wa-header-compose-btn"
            onClick={handleHeaderComposeClick}
            aria-label="Quick compose message"
            className="w-9 h-9 rounded-full hover:bg-[#2a3942] text-[#00a884] flex items-center justify-center cursor-pointer"
          >
            <Edit3 className="w-4.5 h-4.5" aria-hidden="true" />
          </button>
        </div>
      </header>

      {reliableSendBanner && (
        <div
          role="status"
          aria-live="polite"
          data-testid="wa-reliable-send-banner"
          className={`flex items-center justify-between gap-2 px-3 py-2 border-b text-xs shrink-0 ${
            reliableSendBanner.ok
              ? 'bg-[#062b22] border-[#00a884]/45 text-[#25d366]'
              : 'bg-[#2a1f16] border-amber-500/45 text-amber-200'
          }`}
        >
          <span className="min-w-0 flex-1 leading-snug">
            <strong className="uppercase text-[10px] tracking-wide mr-1.5 opacity-80">
              {reliableSendBanner.status.replace(/_/g, ' ')}
            </strong>
            {reliableSendBanner.message}
          </span>
          <button
            type="button"
            onClick={() => setReliableSendBanner(null)}
            aria-label="Dismiss send status"
            className="text-current opacity-75 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {voiceConfirmHint && (
        <div
          role="status"
          aria-live="polite"
          data-testid="wa-voice-confirm-banner"
          className="flex items-center justify-between gap-2 px-3 py-2 bg-[#111b21] border-b border-[#22d3ee]/40 text-xs text-[#22d3ee] shrink-0"
        >
          <span className="min-w-0 flex-1 leading-snug">{voiceConfirmHint}</span>
          <button
            type="button"
            onClick={() => setVoiceConfirmHint(null)}
            aria-label="Dismiss status notice"
            className="text-[#8696a0] hover:text-white cursor-pointer shrink-0 p-0.5"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Main Split-Pane Layout (Desktop side-by-side, Mobile single pane + slide-in thread) */}
      <div className="relative flex-1 min-h-0 flex w-full overflow-hidden">
        {/* LEFT / PRIMARY HUB PANE */}
        <div
          className={`flex flex-col w-full lg:w-[440px] xl:w-[470px] lg:shrink-0 lg:border-r lg:border-[#2a3942] bg-[#0b141a] min-w-0 min-h-0 ${
            mobileThreadOpen ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
            {activeNavTab === 'chats' && (
              <>
                {/* ── 2. TOP ZONE: COMPACT NOTIFICATIONS PANEL ───────────── */}
                <section
                  ref={notificationsSectionRef}
                  aria-label="WhatsApp Notifications"
                  data-testid="wa-notifications-panel"
                  className="bg-[#111b21] border-b border-[#2a3942] px-3 py-2.5 space-y-2"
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
                          className="px-2 py-0.5 rounded-full bg-[#25d366] text-[#0b141a] text-[10px] font-bold tabular-nums whitespace-nowrap"
                        >
                          {unreadNotifsCount} new
                        </span>
                      )}
                      {notifExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5 text-[#8696a0]" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-[#8696a0]" aria-hidden="true" />
                      )}
                    </button>

                    {shieldedNotifications.length > 0 && (
                      <div className="flex items-center gap-2.5 shrink-0">
                        {notifExpanded && shieldedNotifications.length > 2 && (
                          <button
                            type="button"
                            data-testid="wa-notif-toggle-all-btn"
                            onClick={() => setShowAllNotifs((v) => !v)}
                            className="text-[11px] font-medium text-[#00a884] hover:text-[#25d366] cursor-pointer whitespace-nowrap"
                          >
                            {showAllNotifs
                              ? 'Show less'
                              : `Show all (${shieldedNotifications.length})`}
                          </button>
                        )}
                        <button
                          type="button"
                          data-testid="wa-notif-clear-all-btn"
                          onClick={() => setNotifications(clearWaNotifications())}
                          className="text-[11px] text-[#8696a0] hover:text-[#e9edef] cursor-pointer whitespace-nowrap"
                        >
                          Clear
                        </button>
                      </div>
                    )}
                  </div>

                  {notifExpanded && (
                    <>
                      {shieldedNotifications.length === 0 ? (
                        <p className="text-xs text-[#8696a0] py-1">
                          All caught up on WhatsApp.
                          {hiddenByShieldCount > 0
                            ? ` (${hiddenByShieldCount} shielded)`
                            : ''}
                        </p>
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
                                <div className="flex items-start gap-2.5 min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => openThread(notif.threadId)}
                                    className="w-8 h-8 rounded-full text-[11px] font-bold text-white flex items-center justify-center shrink-0 cursor-pointer"
                                    style={{ backgroundColor: pickAvatarColor(notif.sender) }}
                                    aria-label={`Open chat with ${notif.sender}`}
                                  >
                                    {getInitials(notif.sender)}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => openThread(notif.threadId)}
                                    className="text-left min-w-0 flex-1 cursor-pointer"
                                  >
                                      <div className="flex items-center justify-between gap-2 text-xs">
                                        <span className="font-semibold text-[#e9edef] truncate inline-flex items-center gap-1.5">
                                          <span className="truncate">{notif.sender}</span>
                                          {notif.hasQuickReply && (
                                            <span className="px-1.5 py-0.2 rounded bg-[#00a884]/20 text-[#25d366] text-[9px] font-semibold shrink-0">
                                              Quick Reply
                                            </span>
                                          )}
                                        </span>
                                        <span className="text-[10px] text-[#8696a0] shrink-0 tabular-nums">
                                          {notif.timeLabel}
                                        </span>
                                      </div>
                                      <p className="text-xs text-[#d1d7db]/85 truncate mt-0.5">
                                        {notif.preview}
                                      </p>
                                    </button>

                                  <button
                                    type="button"
                                    aria-label={`Dismiss notification from ${notif.sender}`}
                                    onClick={() =>
                                      setNotifications((prev) =>
                                        dismissWaNotification(prev, notif.id),
                                      )
                                    }
                                    className="w-6 h-6 rounded-full hover:bg-[#2a3942] text-[#8696a0] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                </div>

                                {/* Inline Quick Reply (Native RemoteInput when live, or honest Chat Draft fallback) */}
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    const clean = replyVal.trim();
                                    if (!clean) return;
                                    const matchedThread = threadsRef.current.find(
                                      (t) =>
                                        t.id === notif.threadId ||
                                        t.contactName.toLowerCase() === notif.sender.toLowerCase(),
                                    );
                                    const resolvedPhone = notif.phone || matchedThread?.phone || '';
                                    const replyRes = executeWhatsAppRemoteInputReply(
                                      {
                                        notificationKey: notif.notificationKey,
                                        sender: notif.sender,
                                        threadId: notif.threadId,
                                        phone: resolvedPhone,
                                        replyText: clean,
                                      },
                                      {
                                        excludedChats,
                                        openDraftFallback: () => {
                                          if (matchedThread) {
                                            sendTextToThread(matchedThread.id, clean, {
                                              contactName: matchedThread.contactName,
                                              phone: resolvedPhone,
                                            });
                                            return true;
                                          }
                                          const ensured = ensureThreadForContact(
                                            threadsRef.current,
                                            notif.sender,
                                            resolvedPhone,
                                            notif.contactId,
                                          );
                                          setThreads(ensured.threads);
                                          threadsRef.current = ensured.threads;
                                          sendTextToThread(ensured.threadId, clean, {
                                            contactName: notif.sender,
                                            phone: resolvedPhone,
                                          });
                                          return true;
                                        },
                                      },
                                    );
                                    if (replyRes.mode === 'native_remote_input_reply') {
                                      const now = new Date();
                                      const tid = matchedThread?.id || notif.threadId;
                                      setThreads((prev) =>
                                        appendMessageAndBumpThread(prev, tid, {
                                          id: `msg-${now.getTime()}`,
                                          threadId: tid,
                                          sender: 'me',
                                          type: 'text',
                                          text: clean,
                                          timestampMs: now.getTime(),
                                          timeLabel: formatTimeLabel(now),
                                          status: 'sent',
                                        }),
                                      );
                                    }
                                    setVoiceConfirmHint(replyRes.message);
                                    setNotifReplyDrafts((prev) => ({
                                      ...prev,
                                      [notif.id]: '',
                                    }));
                                    setNotifications((prev) =>
                                      dismissWaNotification(prev, notif.id),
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
                                  <button
                                    type="submit"
                                    data-testid={`wa-notif-reply-send-${notif.id}`}
                                    disabled={!replyVal.trim()}
                                    aria-label={`Send reply to ${notif.sender}`}
                                    className="w-8 h-8 rounded-lg bg-[#00a884] hover:bg-[#25d366] disabled:bg-[#111b21] disabled:text-[#8696a0] text-[#0b141a] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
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

                {/* ── 3. MIDDLE ZONE: QUICK SEND & ACTION BAR (Collapsible on mobile) ── */}
                <section
                  aria-label="Quick Message Composer"
                  data-testid="wa-quick-composer"
                  className="bg-[#111b21] border-b border-[#2a3942] px-3 py-2.5 space-y-2.5"
                >
                  <button
                    type="button"
                    data-testid="wa-mobile-quicksend-toggle"
                    onClick={() => setMobileQuickSendExpanded((v) => !v)}
                    aria-expanded={mobileQuickSendExpanded}
                    className="lg:hidden w-full flex items-center justify-between gap-2 py-1 text-left cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#e9edef] min-w-0">
                      <Edit3 className="w-3.5 h-3.5 text-[#00a884] shrink-0" aria-hidden="true" />
                      <span>Quick Send &amp; Call</span>
                      {activeRecipient && (
                        <span className="text-[11px] font-normal text-[#8696a0] truncate">
                          · {activeRecipient.contactName.split(' ')[0]}
                        </span>
                      )}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#25d366] shrink-0">
                      <span>{mobileQuickSendExpanded ? 'Hide' : 'Compose'}</span>
                      {mobileQuickSendExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </span>
                  </button>

                  <div className={mobileQuickSendExpanded ? 'space-y-2.5' : 'hidden lg:block space-y-2.5'}>
                    {/* Favorite / Recent Quick-Contact Chips */}
                    {threads.length > 0 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                      {threads.slice(0, 6).map((t) => {
                        const selected = !directRecipientInput.trim() && t.id === composerRecipientId;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setDirectRecipientInput('');
                              setComposerRecipientId(t.id);
                              setVoiceConfirmHint(null);
                              setDisambiguation(null);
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
                  )}

                  {/* Free-Form Direct Recipient (Name OR Phone) + Saved Chat Selector */}
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <label
                        htmlFor="wa-direct-recipient-input"
                        className="text-[11px] font-medium text-[#8696a0] shrink-0"
                      >
                        To:
                      </label>
                      <div className="flex-1 min-w-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] focus-within:border-[#00a884]">
                        <input
                          ref={directRecipientRef}
                          id="wa-direct-recipient-input"
                          data-testid="wa-direct-recipient-input"
                          type="text"
                          value={directRecipientInput}
                          onChange={(e) => setDirectRecipientInput(e.target.value)}
                          placeholder="Name or phone (+91…)"
                          aria-label="Direct recipient phone number or name"
                          className="flex-1 min-w-0 bg-transparent text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
                        />
                        {directRecipientInput && (
                          <button
                            type="button"
                            onClick={() => setDirectRecipientInput('')}
                            aria-label="Clear direct recipient"
                            className="text-[#8696a0] hover:text-white cursor-pointer shrink-0"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      {threads.length > 0 && (
                        <div className="relative w-32 sm:w-40 shrink-0">
                          <select
                            id="wa-composer-recipient"
                            data-testid="wa-composer-recipient-select"
                            aria-label="Saved chats quick selector"
                            value={composerRecipientId}
                            onChange={(e) => {
                              setDirectRecipientInput('');
                              setComposerRecipientId(e.target.value);
                            }}
                            className="w-full appearance-none pl-2 pr-6 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs font-medium text-[#e9edef] focus:outline-none focus:border-[#00a884] cursor-pointer truncate"
                          >
                            {threads.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.contactName}
                                {t.kind === 'group' ? ' (Group)' : ''}
                              </option>
                            ))}
                          </select>
                          <ChevronDown
                            className="w-3.5 h-3.5 text-[#8696a0] pointer-events-none absolute right-2 top-1/2 -translate-y-1/2"
                            aria-hidden="true"
                          />
                        </div>
                      )}
                    </div>
                    {directResolution && (
                      <p
                        data-testid="wa-direct-resolution-hint"
                        className="text-[10px] text-[#22d3ee] pl-6 truncate"
                      >
                        {directResolution.kind === 'phone'
                          ? `Direct WhatsApp -> ${directResolution.phone}`
                          : directResolution.kind === 'saved'
                            ? `Matched contact: ${directResolution.contactName}`
                            : `No matching contacts for "${directResolution.contactName}" — opens WhatsApp share picker`}
                      </p>
                    )}
                  </div>

                  {/* Disambiguation Chips (shown when voice command matches multiple contacts) */}
                  {disambiguation && (
                    <div
                      data-testid="wa-disambiguation-card"
                      className="rounded-xl bg-[#0b141a] border border-[#22d3ee]/50 p-2.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[#22d3ee]">
                          Choose which “{disambiguation.contactQuery}”:
                        </span>
                        <button
                          type="button"
                          onClick={() => setDisambiguation(null)}
                          aria-label="Dismiss disambiguation"
                          className="text-[#8696a0] hover:text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {disambiguation.candidates.map((cand) => (
                          <button
                            key={`${cand.name}-${cand.phone}`}
                            type="button"
                            data-testid={`wa-disambiguate-${cand.name.toLowerCase().replace(/\s+/g, '-')}`}
                            onClick={() => handleSelectDisambiguatedCandidate(cand)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#202c33] hover:bg-[#005c4b] border border-[#22d3ee]/40 text-xs font-medium text-[#e9edef] cursor-pointer"
                          >
                            <span>{cand.name}</span>
                            {cand.phone && (
                              <span className="text-[10px] text-[#8696a0]">{cand.phone.slice(-4)}</span>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Privacy-Shielded Conversation Intelligence Card */}
                  {intelligenceCard && (
                    <div
                      data-testid="wa-intelligence-card"
                      className="rounded-xl bg-[#0b141a] border border-[#22d3ee]/45 p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#22d3ee]">
                          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {intelligenceCard.mode === 'unread'
                              ? 'Unread Summary'
                              : 'Recent Message Context'}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setIntelligenceCard(null)}
                          aria-label="Close summary"
                          className="text-[#8696a0] hover:text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <p className="text-xs text-[#e9edef] leading-relaxed">
                        {intelligenceCard.summaryText}
                      </p>
                      {intelligenceCard.excludedCount > 0 && (
                        <p className="inline-flex items-center gap-1 text-[10px] text-[#00a884]">
                          <Shield className="w-3 h-3" aria-hidden="true" />
                          <span>
                            Privacy Shield skipped {intelligenceCard.excludedCount} excluded chat(s)
                          </span>
                        </p>
                      )}
                    </div>
                  )}

                  {/* 3 Smart Quick-Reply Chips */}
                  <div className="flex items-center gap-1.5 overflow-x-auto">
                    {SMART_QUICK_REPLIES.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => {
                          setComposerText(chip);
                          composerInputRef.current?.focus();
                        }}
                        className="px-2.5 py-1 rounded-full bg-[#202c33] hover:bg-[#005c4b] text-[11px] font-medium text-[#e9edef] border border-[#2a3942] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>

                  {/* WhatsApp Composer Box (Input with Camera + Album + Dual-Mode Mic + Send) */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!composerText.trim()) return;
                      const resolved = resolveOrEnsureQuickRecipientThread();
                      if (!resolved) return;
                      sendTextToThread(resolved.threadId, composerText, {
                        contactName: resolved.contactName,
                        phone: resolved.phone,
                      });
                      setComposerText('');
                      setDirectRecipientInput('');
                      setVoiceConfirmHint(resolved.hint || null);
                    }}
                    className="flex items-center gap-1.5 min-w-0"
                  >
                    <div className="flex-1 min-w-0 flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full bg-[#202c33] border border-[#2a3942] focus-within:border-[#00a884]">
                      <input
                        ref={composerInputRef}
                        type="text"
                        data-testid="wa-composer-input"
                        value={composerText}
                        onChange={(e) => setComposerText(e.target.value)}
                        placeholder={
                          directRecipientInput.trim()
                            ? `Message ${directRecipientInput.trim()}…`
                            : activeRecipient
                              ? `Message ${activeRecipient.contactName.split(' ')[0]}…`
                              : 'Type a WhatsApp message…'
                        }
                        aria-label="Quick WhatsApp message input"
                        className="flex-1 min-w-0 bg-transparent py-1.5 text-sm text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
                      />
                      <button
                        type="button"
                        data-testid="wa-action-camera"
                        onClick={() => launchCamera('standard')}
                        aria-label="Open camera"
                        title="Camera"
                        className="w-7 h-7 rounded-full hover:bg-[#2a3942] text-[#8696a0] hover:text-[#22d3ee] flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <Camera className="w-4 h-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        data-testid="wa-action-album"
                        onClick={() => setAlbumOpen(true)}
                        aria-label="Open album"
                        title="Album"
                        className="w-7 h-7 rounded-full hover:bg-[#2a3942] text-[#8696a0] hover:text-[#25d366] flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <ImageIcon className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                    <DualModeMicButton
                      value={composerText}
                      onChangeValue={setComposerText}
                      onVoiceNoteReady={(sec, wf) => {
                        const resolved = resolveOrEnsureQuickRecipientThread();
                        if (resolved) sendVoiceToThread(resolved.threadId, sec, wf);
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
                      disabled={!canSendQuickComposer}
                      aria-label="Send WhatsApp message"
                      className="w-9 h-9 rounded-full bg-[#00a884] hover:bg-[#25d366] disabled:bg-[#202c33] disabled:text-[#8696a0] text-[#0b141a] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                    >
                      <Send className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </form>

                  {/* Compact 3-Button Action Bar: Voice Call | Video Call | Schedule */}
                  <div className="grid grid-cols-3 gap-2 pt-0.5">
                    <button
                      type="button"
                      data-testid="wa-action-voice-call"
                      onClick={() => {
                        const resolved = resolveOrEnsureQuickRecipientThread();
                        if (resolved) startCallForThread(resolved.threadId, 'voice');
                      }}
                      className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[#202c33] hover:bg-[#2a3942] text-xs font-medium text-[#e9edef] cursor-pointer transition-colors"
                    >
                      <Phone className="w-3.5 h-3.5 text-[#25d366]" aria-hidden="true" />
                      <span>Voice Call</span>
                    </button>
                    <button
                      type="button"
                      data-testid="wa-action-video-call"
                      onClick={() => {
                        const resolved = resolveOrEnsureQuickRecipientThread();
                        if (resolved) startCallForThread(resolved.threadId, 'video');
                      }}
                      className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[#202c33] hover:bg-[#2a3942] text-xs font-medium text-[#e9edef] cursor-pointer transition-colors"
                    >
                      <Video className="w-3.5 h-3.5 text-[#53bdeb]" aria-hidden="true" />
                      <span>Video Call</span>
                    </button>
                    <button
                      type="button"
                      data-testid="wa-action-schedule"
                      onClick={() => setShowInlineSchedule((v) => !v)}
                      aria-expanded={showInlineSchedule}
                      className={`flex items-center justify-center gap-1.5 py-2 px-1.5 rounded-xl text-[11px] font-medium cursor-pointer transition-colors ${
                        showInlineSchedule
                          ? 'bg-[#005c4b] text-[#e9edef] ring-1 ring-[#00a884]'
                          : 'bg-[#202c33] hover:bg-[#2a3942] text-[#e9edef]'
                      }`}
                    >
                      <CalendarClock className="w-3.5 h-3.5 text-[#00a884] shrink-0" aria-hidden="true" />
                      <span className="truncate">Send Later (JARVIS)</span>
                    </button>
                  </div>

                  {/* Inline Date/Time Schedule Picker (Connected to Phase 04 Scheduled Queue) */}
                  {showInlineSchedule && (
                    <form
                      onSubmit={handleInlineScheduleSubmit}
                      data-testid="wa-inline-schedule-form"
                      className="rounded-xl bg-[#0b141a] border border-[#2a3942] p-3 space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#e9edef]">
                          {editingScheduleId ? 'Edit Send Later Draft' : 'Send Later (JARVIS)'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setShowInlineSchedule(false);
                            setEditingScheduleId(null);
                            setSchedError(null);
                          }}
                          aria-label="Close Send Later picker"
                          className="text-[#8696a0] hover:text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      <input
                        type="text"
                        value={schedNote}
                        onChange={(e) => setSchedNote(e.target.value)}
                        placeholder="Message to queue for later…"
                        aria-label="Send Later message text"
                        className="w-full min-w-0 px-2.5 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none focus:border-[#00a884]"
                      />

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
                        {editingScheduleId ? 'Update Send Later' : 'Queue Send Later'}
                      </button>
                    </form>
                  )}
                  </div>
                </section>

                {/* ── 4. BOTTOM ZONE: RECENT CHATS LIST ──────────────────── */}
                <section
                  aria-label="Recent WhatsApp Chats"
                  data-testid="wa-recent-chats"
                  className="bg-[#111b21] px-3 py-3 space-y-2.5 min-w-0"
                >
                  {/* Search Bar (Typing + Dual-Mode Mic) */}
                  <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#202c33]">
                    <Search className="w-4 h-4 text-[#8696a0] shrink-0" aria-hidden="true" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      data-testid="wa-search-input"
                      value={chatSearch}
                      onChange={(e) => setChatSearch(e.target.value)}
                      placeholder="Search contacts or messages…"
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
                      label="Voice search chats"
                    />
                  </div>

                  {/* Filter Pills: All | Unread | Groups | Starred | Send Later */}
                  <div
                    role="tablist"
                    aria-label="Filter chats"
                    className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
                  >
                    {(
                      [
                        { id: 'all', label: 'All' },
                        {
                          id: 'unread',
                          label: totalUnreadChats > 0 ? `Unread (${totalUnreadChats})` : 'Unread',
                        },
                        {
                          id: 'favorites',
                          label: favoriteCount > 0 ? `Favorites (${favoriteCount})` : 'Favorites',
                        },
                        { id: 'groups', label: 'Groups' },
                        {
                          id: 'starred',
                          label: starredMessages.length > 0 ? `Starred (${starredMessages.length})` : 'Starred',
                        },
                        {
                          id: 'scheduled',
                          label:
                            scheduledUnified.length > 0
                              ? `Send Later (${scheduledUnified.length})`
                              : 'Send Later',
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

                  {/* Send Later Queue Tab View */}
                  {chatFilter === 'scheduled' ? (
                    <div data-testid="wa-scheduled-list" className="space-y-2 pb-16">
                      {scheduledUnified.length === 0 ? (
                        <p className="text-xs text-[#8696a0] text-center py-8">
                          No queued Send Later drafts. Tap <strong>Send Later (JARVIS)</strong> above to queue one.
                        </p>
                      ) : (
                        scheduledUnified.map((item) => (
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
                                  onClick={() => {
                                    if (item.rawProp) {
                                      onSendScheduledNow(item.rawProp);
                                    } else {
                                      const triggered = triggerDueScheduledWaItem(
                                        localScheduledQueue,
                                        item.id,
                                      );
                                      setLocalScheduledQueue(triggered.items);
                                      if (triggered.result) {
                                        setVoiceConfirmHint(triggered.result.message);
                                      }
                                    }
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-[#00a884] text-[#0b141a] text-[11px] font-semibold cursor-pointer"
                                >
                                  Send Draft
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Edit scheduled message to ${item.contactName}`}
                                  onClick={() => {
                                    const dt = new Date(item.scheduledAtIso);
                                    setEditingScheduleId(item.id);
                                    setEditingScheduleSource(item.source);
                                    setSchedNote(item.message);
                                    setSchedDate(
                                      `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`,
                                    );
                                    setSchedTime(
                                      `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`,
                                    );
                                    const matched = threads.find(
                                      (t) =>
                                        t.contactName === item.contactName ||
                                        t.phone === item.phone,
                                    );
                                    if (matched) setComposerRecipientId(matched.id);
                                    setShowInlineSchedule(true);
                                    setMobileQuickSendExpanded(true);
                                  }}
                                  className="p-1.5 rounded-lg bg-[#111b21] text-[#8696a0] hover:text-[#e9edef] cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Cancel scheduled message to ${item.contactName}`}
                                  onClick={() => {
                                    if (item.source === 'queue') {
                                      setLocalScheduledQueue((prev) =>
                                        cancelScheduledWaItem(prev, item.id),
                                      );
                                    }
                                    onCancelScheduledMessage(item.id);
                                  }}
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
                    <div className="space-y-2 pb-16">
                      {/* Starred Messages Jump List (when Starred filter is active) */}
                      {chatFilter === 'starred' && (
                        <div data-testid="wa-starred-list" className="space-y-1.5">
                          {starredMessages.length === 0 ? (
                            <p className="text-xs text-[#8696a0] text-center py-6">
                              No starred messages yet. Long-press or tap menu on any message to star it.
                            </p>
                          ) : (
                            starredMessages.map((entry) => (
                              <button
                                key={`star-${entry.message.id}`}
                                type="button"
                                onClick={() => openThread(entry.threadId)}
                                className="w-full rounded-xl bg-[#202c33] hover:bg-[#2a3942] px-3 py-2 text-left space-y-0.5 cursor-pointer"
                              >
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                  <span className="font-semibold text-[#25d366] inline-flex items-center gap-1 truncate">
                                    <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" aria-hidden="true" />
                                    <span className="truncate">{entry.contactName}</span>
                                  </span>
                                  <span className="text-[#8696a0] tabular-nums shrink-0">
                                    {entry.message.timeLabel}
                                  </span>
                                </div>
                                <p className="text-xs text-[#e9edef] truncate">
                                  {entry.message.text || formatMessagePreview(entry.message)}
                                </p>
                              </button>
                            ))
                          )}
                        </div>
                      )}

                      {/* Collapsible Archived Drawer */}
                      {archivedThreads.length > 0 && (
                        <div data-testid="wa-archived-drawer" className="rounded-xl bg-[#111b21] border border-[#202c33] overflow-hidden">
                          <button
                            type="button"
                            data-testid="wa-archived-toggle"
                            onClick={() => setArchivedExpanded((v) => !v)}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[#e9edef] hover:bg-[#202c33] cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-2">
                              <Archive className="w-4 h-4 text-[#00a884]" aria-hidden="true" />
                              <span>Archived</span>
                            </span>
                            <span className="text-[11px] font-semibold text-[#00a884] tabular-nums">
                              {archivedThreads.length}
                            </span>
                          </button>
                          {archivedExpanded && (
                            <ul className="divide-y divide-[#202c33] border-t border-[#202c33]">
                              {archivedThreads.map((arch) => (
                                <li
                                  key={`arch-${arch.id}`}
                                  data-testid={`wa-archived-row-${arch.id}`}
                                  className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0b141a]/60"
                                >
                                  <button
                                    type="button"
                                    onClick={() => openThread(arch.id)}
                                    className="flex-1 min-w-0 text-left cursor-pointer"
                                  >
                                    <p className="text-xs font-semibold text-[#e9edef] truncate">
                                      {arch.contactName}
                                    </p>
                                    <p className="text-[11px] text-[#8696a0] truncate">
                                      {arch.lastMessage}
                                    </p>
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`wa-unarchive-${arch.id}`}
                                    aria-label={`Unarchive ${arch.contactName}`}
                                    onClick={() => handleArchiveRow(arch.id)}
                                    className="px-2 py-1 rounded-lg bg-[#202c33] hover:bg-[#005c4b] text-[10px] font-semibold text-[#25d366] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                                  >
                                    <ArchiveRestore className="w-3 h-3" aria-hidden="true" />
                                    <span>Unarchive</span>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}

                      {/* Recent Chat Rows (Swipe-right Pin/Unread, Swipe-left Mute/Archive + Desktop Buttons) */}
                      <ul className="divide-y divide-[#202c33]">
                        {filteredChats.length === 0 ? (
                          chatFilter !== 'starred' && (
                            <li className="text-xs text-[#8696a0] text-center py-8">
                              {chatSearch.trim() ? 'No matching contacts or chats.' : 'No messages yet.'}
                            </li>
                          )
                        ) : (
                          filteredChats.map((thread) => {
                            const isSelected = desktopActiveThread?.id === thread.id;
                            const muted = isThreadMuted(thread);
                            const rowShift =
                              swipeRowOffset?.threadId === thread.id ? swipeRowOffset.offsetX : 0;
                            return (
                              <li
                                key={thread.id}
                                className="relative overflow-hidden rounded-xl"
                              >
                                {/* Behind-row Swipe Hints */}
                                {rowShift !== 0 && (
                                  <div
                                    aria-hidden="true"
                                    className={`absolute inset-0 flex items-center px-4 text-xs font-semibold pointer-events-none ${
                                      rowShift > 0
                                        ? 'justify-start bg-[#005c4b] text-[#25d366]'
                                        : 'justify-end bg-amber-900/50 text-amber-200'
                                    }`}
                                  >
                                    {rowShift > 0
                                      ? thread.pinned
                                        ? 'Release to Unpin'
                                        : 'Release to Pin'
                                      : 'Release to Archive'}
                                  </div>
                                )}

                                <div
                                  onPointerDown={(e) => handleRowPointerDown(thread.id, e)}
                                  onPointerMove={(e) => handleRowPointerMove(thread.id, e)}
                                  onPointerUp={(e) => handleRowPointerUp(thread.id, e)}
                                  onPointerCancel={() => {
                                    rowSwipeStartRef.current = null;
                                    setSwipeRowOffset(null);
                                  }}
                                  style={
                                    rowShift !== 0
                                      ? { transform: `translateX(${rowShift}px)` }
                                      : undefined
                                  }
                                  className={`group relative flex items-center gap-2 px-2 py-2 rounded-xl transition-transform touch-pan-y ${
                                    isSelected ? 'lg:bg-[#2a3942] bg-[#111b21]' : 'bg-[#111b21] hover:bg-[#202c33]'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    data-testid={`wa-row-avatar-${thread.id}`}
                                    aria-label={`Quick actions for ${thread.contactName}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setAvatarQuickCardThreadId(thread.id);
                                    }}
                                    className="w-11 h-11 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0 cursor-pointer hover:ring-2 hover:ring-[#22d3ee]/60 transition-shadow"
                                    style={{ backgroundColor: thread.avatarBg }}
                                  >
                                    {thread.kind === 'group' ? (
                                      <Users className="w-5 h-5" aria-hidden="true" />
                                    ) : (
                                      thread.initials
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    data-testid={`wa-chat-row-${thread.id}`}
                                    onClick={() => {
                                      if (suppressRowClickRef.current) {
                                        suppressRowClickRef.current = false;
                                        return;
                                      }
                                      openThread(thread.id);
                                    }}
                                    className="flex-1 flex items-center gap-3 min-w-0 text-left cursor-pointer py-0.5"
                                  >
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-sm font-semibold text-[#e9edef] truncate inline-flex items-center gap-1.5">
                                          <span className="truncate">{thread.contactName}</span>
                                          {thread.pinned && (
                                            <Pin
                                              className="w-3 h-3 text-[#25d366] shrink-0"
                                              aria-label="Pinned chat"
                                            />
                                          )}
                                          {muted && (
                                            <BellOff
                                              className="w-3 h-3 text-[#8696a0] shrink-0"
                                              aria-label="Muted notifications"
                                            />
                                          )}
                                        </span>
                                        <span
                                          className={`text-[11px] tabular-nums shrink-0 ${
                                            thread.unreadCount > 0 || thread.markedUnread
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
                                            <StatusTicks status={thread.lastMessageStatus ?? 'sent'} />
                                          )}
                                          <p className="text-xs text-[#8696a0] truncate">
                                            {thread.lastMessage}
                                          </p>
                                        </div>
                                        {(thread.unreadCount > 0 || thread.markedUnread) && (
                                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#25d366] text-[#0b141a] text-[10px] font-bold flex items-center justify-center tabular-nums shrink-0">
                                            {thread.unreadCount > 0 ? thread.unreadCount : '•'}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </button>

                                  {/* Quick Row Action Strip (Pin / Mark Unread / Mute / Archive — desktop hover/focus; mobile uses swipe) */}
                                  <div className="hidden sm:flex items-center gap-0.5 shrink-0 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                                    <button
                                      type="button"
                                      data-testid={`wa-row-pin-${thread.id}`}
                                      aria-label={thread.pinned ? `Unpin ${thread.contactName}` : `Pin ${thread.contactName}`}
                                      title={thread.pinned ? 'Unpin' : 'Pin'}
                                      onClick={() => handleTogglePinRow(thread.id)}
                                      className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${
                                        thread.pinned
                                          ? 'text-[#25d366] bg-[#0b141a]'
                                          : 'text-[#8696a0] hover:text-[#e9edef] hover:bg-[#0b141a]'
                                      }`}
                                    >
                                      {thread.pinned ? (
                                        <PinOff className="w-3.5 h-3.5" aria-hidden="true" />
                                      ) : (
                                        <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      data-testid={`wa-row-unread-${thread.id}`}
                                      aria-label={`Toggle unread for ${thread.contactName}`}
                                      title="Mark unread / read"
                                      onClick={() => handleToggleUnreadRow(thread.id)}
                                      className="w-7 h-7 rounded-full text-[#8696a0] hover:text-[#25d366] hover:bg-[#0b141a] flex items-center justify-center cursor-pointer"
                                    >
                                      <MailOpen className="w-3.5 h-3.5" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      data-testid={`wa-row-mute-${thread.id}`}
                                      aria-label={`Mute ${thread.contactName}`}
                                      title={muted ? 'Muted' : 'Mute'}
                                      onClick={() => setMutePickerThreadId(thread.id)}
                                      className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${
                                        muted
                                          ? 'text-amber-300 bg-[#0b141a]'
                                          : 'text-[#8696a0] hover:text-[#e9edef] hover:bg-[#0b141a]'
                                      }`}
                                    >
                                      <BellOff className="w-3.5 h-3.5" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      data-testid={`wa-row-archive-${thread.id}`}
                                      aria-label={`Archive ${thread.contactName}`}
                                      title="Archive"
                                      onClick={() => handleArchiveRow(thread.id)}
                                      className="w-7 h-7 rounded-full text-[#8696a0] hover:text-[#e9edef] hover:bg-[#0b141a] flex items-center justify-center cursor-pointer"
                                    >
                                      <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                                    </button>
                                  </div>
                                </div>
                              </li>
                            );
                          })
                        )}
                      </ul>
                    </div>
                  )}
                </section>
              </>
            )}

            {/* ── UPDATES TAB (Media & AR HUD Captures) ───────────────── */}
            {activeNavTab === 'updates' && (
              <section
                data-testid="wa-tab-updates"
                className="p-3 space-y-3 pb-20"
                aria-label="Updates and Status Media"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#e9edef]">Updates &amp; AR Captures</h2>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => launchCamera('standard')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#202c33] hover:bg-[#2a3942] text-[11px] font-medium text-[#e9edef] cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 text-[#00a884]" aria-hidden="true" />
                      <span>Capture</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => launchCamera('ar')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0b141a] border border-[#22d3ee]/45 text-[11px] font-semibold text-[#22d3ee] hover:bg-[#22d3ee]/10 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>AR HUD</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {mediaGallery.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleOpenAlbumPreview([item])}
                      className="group rounded-xl overflow-hidden bg-[#202c33] border border-[#2a3942] text-left cursor-pointer hover:border-[#00a884]"
                    >
                      <div className="aspect-square bg-[#111b21] overflow-hidden relative">
                        <img
                          src={item.url}
                          alt={item.title}
                          className="w-full h-full object-cover"
                        />
                        {item.isArCapture && (
                          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#0b141a]/85 border border-[#22d3ee]/50 text-[9px] font-semibold text-[#22d3ee]">
                            AR
                          </span>
                        )}
                      </div>
                      <div className="px-2.5 py-2">
                        <p className="text-xs font-medium text-[#e9edef] truncate">{item.title}</p>
                        <p className="text-[10px] text-[#8696a0]">Tap to send on WhatsApp</p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* ── COMMUNITIES TAB (Group Threads) ─────────────────────── */}
            {activeNavTab === 'communities' && (
              <section
                data-testid="wa-tab-communities"
                className="p-3 space-y-3 pb-20"
                aria-label="Communities and Groups"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#e9edef]">Communities &amp; Groups</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveNavTab('chats');
                      setChatFilter('groups');
                    }}
                    className="text-[11px] font-medium text-[#00a884] hover:text-[#25d366] cursor-pointer"
                  >
                    Filter in Chats
                  </button>
                </div>

                {groupThreads.length === 0 ? (
                  <p className="text-xs text-[#8696a0] py-6 text-center">
                    No WhatsApp groups yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {groupThreads.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => openThread(g.id)}
                        className="w-full rounded-xl bg-[#202c33] hover:bg-[#2a3942] p-3 flex items-center gap-3 text-left cursor-pointer"
                      >
                        <span
                          className="w-11 h-11 rounded-xl flex items-center justify-center text-white shrink-0"
                          style={{ backgroundColor: g.avatarBg }}
                        >
                          <Users className="w-5 h-5" aria-hidden="true" />
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-[#e9edef] truncate">
                              {g.contactName}
                            </span>
                            <span className="text-[10px] text-[#8696a0] shrink-0">
                              {g.timeLabel}
                            </span>
                          </div>
                          <p className="text-xs text-[#8696a0] truncate mt-0.5">{g.lastMessage}</p>
                        </div>
                        {g.unreadCount > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#25d366] text-[#0b141a] text-[10px] font-bold flex items-center justify-center tabular-nums shrink-0">
                            {g.unreadCount}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* ── CALLS TAB (Session Call Log + Quick Dial) ───────────── */}
            {activeNavTab === 'calls' && (
              <section
                data-testid="wa-tab-calls"
                className="p-3 space-y-3 pb-20"
                aria-label="WhatsApp Calls"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#e9edef]">Calls</h2>
                  {callLog.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCallLog([])}
                      className="text-[11px] text-[#8696a0] hover:text-[#e9edef] cursor-pointer"
                    >
                      Clear log
                    </button>
                  )}
                </div>

                {callLog.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium text-[#8696a0]">Recent</p>
                    {callLog.map((entry) => (
                      <div
                        key={entry.id}
                        className="rounded-xl bg-[#202c33] px-3 py-2 flex items-center gap-3"
                      >
                        <span
                          className="w-9 h-9 rounded-full text-xs font-bold text-white flex items-center justify-center shrink-0"
                          style={{ backgroundColor: entry.avatarBg }}
                        >
                          {entry.initials}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-[#e9edef] truncate">
                            {entry.contactName}
                          </p>
                          <p className="text-[10px] text-[#8696a0] inline-flex items-center gap-1">
                            <PhoneIncoming className="w-3 h-3 text-[#25d366]" aria-hidden="true" />
                            <span>
                              {entry.mode === 'video' ? 'Video' : 'Voice'} · {entry.timeLabel}
                            </span>
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label={`Redial ${entry.contactName}`}
                          onClick={() => startCallForThread(entry.threadId, entry.mode)}
                          className="w-8 h-8 rounded-full bg-[#111b21] hover:bg-[#005c4b] text-[#25d366] flex items-center justify-center cursor-pointer"
                        >
                          {entry.mode === 'video' ? (
                            <Video className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Phone className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-[#8696a0]">Quick Call Contacts</p>
                  {threads
                    .filter((t) => t.kind !== 'group')
                    .map((t) => (
                      <div
                        key={t.id}
                        className="rounded-xl bg-[#111b21] border border-[#202c33] px-3 py-2 flex items-center gap-3"
                      >
                        <span
                          className="w-9 h-9 rounded-full text-xs font-bold text-white flex items-center justify-center shrink-0"
                          style={{ backgroundColor: t.avatarBg }}
                        >
                          {t.initials}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-[#e9edef] truncate">
                            {t.contactName}
                          </p>
                          <p className="text-[10px] text-[#8696a0] truncate">{t.phone}</p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startCallForThread(t.id, 'voice')}
                            aria-label={`Voice call ${t.contactName}`}
                            className="w-8 h-8 rounded-full bg-[#202c33] hover:bg-[#005c4b] text-[#25d366] flex items-center justify-center cursor-pointer"
                          >
                            <Phone className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startCallForThread(t.id, 'video')}
                            aria-label={`Video call ${t.contactName}`}
                            className="w-8 h-8 rounded-full bg-[#202c33] hover:bg-[#005c4b] text-[#53bdeb] flex items-center justify-center cursor-pointer"
                          >
                            <Video className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              </section>
            )}

            {/* ── SETTINGS TAB (Phase 01 Privacy Shield & Hub Shortcuts) ─ */}
            {activeNavTab === 'settings' && (
              <section
                data-testid="wa-tab-settings"
                className="p-3 space-y-3 pb-20"
                aria-label="WhatsApp Hub Settings"
              >
                {/* Sub-tabs: General | Auto-Pilot AI | Friend Mode */}
                <div
                  role="tablist"
                  aria-label="Settings sections"
                  className="grid grid-cols-3 gap-1 rounded-xl bg-[#202c33] p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={settingsSubTab === 'general'}
                    data-testid="wa-settings-tab-general"
                    onClick={() => setSettingsSubTab('general')}
                    className={`py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                      settingsSubTab === 'general'
                        ? 'bg-[#00a884] text-[#0b141a]'
                        : 'text-[#8696a0] hover:text-[#e9edef]'
                    }`}
                  >
                    <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Shield</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={settingsSubTab === 'autopilot'}
                    data-testid="wa-settings-tab-autopilot"
                    onClick={() => setSettingsSubTab('autopilot')}
                    className={`py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                      settingsSubTab === 'autopilot'
                        ? 'bg-[#22d3ee] text-[#0b141a]'
                        : 'text-[#8696a0] hover:text-[#e9edef]'
                    }`}
                  >
                    <Bot className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Auto-Pilot</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={settingsSubTab === 'friendmode'}
                    data-testid="wa-settings-tab-friendmode"
                    onClick={() => setSettingsSubTab('friendmode')}
                    className={`py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                      settingsSubTab === 'friendmode'
                        ? 'bg-[#22d3ee] text-[#0b141a]'
                        : 'text-[#8696a0] hover:text-[#e9edef]'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Friend Mode</span>
                  </button>
                </div>

                {settingsSubTab === 'friendmode' && (
                  <WhatsAppFriendModeSheet
                    state={friendModeState}
                    runtimeStatus={deriveFriendModeRuntimeStatus({
                      registry: friendRegistryRef.current!,
                      pendingApprovalCount: friendApprovalsRef.current!.getPendingCount(),
                    })}
                    activeConversationCount={friendContextRef.current!.getTrackedChatIds().length}
                    approvals={friendApprovals}
                    greetingSchedule={friendGreetingSchedule}
                    exactAlarmPermitted={friendAlarmAdapterRef.current.isExactAlarmPermitted()}
                    isNativeRuntime={isNativeAndroid()}
                    androidCapabilities={friendAndroidCapabilities}
                    greetingExecutionResults={friendGreetingExecResults}
                    threads={threads}
                    contacts={localContacts}
                    excludedChats={excludedChats}
                    statusBanner={friendModeBanner}
                    onEnableGlobal={() => {
                      const res = friendRegistryRef.current!.enableGlobal();
                      syncFriendModeSnapshot();
                      return res;
                    }}
                    onDisableGlobal={() => {
                      friendRegistryRef.current!.disableGlobal();
                      syncFriendModeSnapshot();
                    }}
                    onPauseGlobal={() => {
                      friendRegistryRef.current!.pauseGlobal();
                      syncFriendModeSnapshot();
                    }}
                    onResumeFromPause={() => {
                      friendRegistryRef.current!.resumeFromPause();
                      syncFriendModeSnapshot();
                    }}
                    onTriggerEmergencyStop={() => {
                      friendRegistryRef.current!.triggerEmergencyStop();
                      syncFriendModeSnapshot();
                    }}
                    onResumeFromEmergencyStop={() => {
                      friendRegistryRef.current!.resumeFromEmergencyStop();
                      syncFriendModeSnapshot();
                    }}
                    onSetGlobalProfanity={(allowed) => {
                      friendRegistryRef.current!.setGlobalProfanityAllowed(allowed);
                      syncFriendModeSnapshot();
                    }}
                    onSetGlobalDefaults={(patch: {
                      defaultPersonality?: FriendModePersonality;
                      defaultLanguage?: FriendModeLanguagePreference;
                      maxContextTurnsPerChat?: number;
                    }) => {
                      friendRegistryRef.current!.setGlobalDefaults(patch);
                      syncFriendModeSnapshot();
                    }}
                    onAddChat={(input) => {
                      const res = friendRegistryRef.current!.addChat(input);
                      syncFriendModeSnapshot();
                      return res;
                    }}
                    onUpdateChat={(chatId, patch) => {
                      const res = friendRegistryRef.current!.updateChat(chatId, patch);
                      syncFriendModeSnapshot();
                      return res;
                    }}
                    onRemoveChat={(chatId) => {
                      friendRegistryRef.current!.removeChat(chatId);
                      friendContextRef.current!.clearChat(chatId);
                      syncFriendModeSnapshot();
                    }}
                    onApproveItem={(id, editedReply) => {
                      friendApprovalsRef.current!.approveAndDispatch({
                        id,
                        editedReply,
                        registry: friendRegistryRef.current!,
                        excludedChats,
                        dispatchDeps: {
                          seenIdempotencyKeys: friendIdempotencyKeysRef.current,
                          allowPathBFallback: false,
                        },
                      });
                      syncFriendModeSnapshot();
                    }}
                    onEditApproval={(id, nextText) => {
                      friendApprovalsRef.current!.editSuggestedReply(id, nextText);
                      syncFriendModeSnapshot();
                    }}
                    onDismissApproval={(id) => {
                      friendApprovalsRef.current!.dismiss(id);
                      syncFriendModeSnapshot();
                    }}
                    onClearPendingApprovals={() => {
                      friendApprovalsRef.current!.clearPending();
                      syncFriendModeSnapshot();
                    }}
                    onUpsertGreeting={(chat: SelectedChatConfig, message: string, confirmed: boolean) => {
                      friendGreetingSchedulerRef.current!.upsertEntry({
                        chat,
                        messageTemplate: message,
                        recipientConfirmed: confirmed,
                      });
                      syncFriendModeSnapshot();
                    }}
                    onCancelGreeting={(chatId) => {
                      friendGreetingSchedulerRef.current!.cancelGreeting(chatId);
                      syncFriendModeSnapshot();
                    }}
                    onRemoveGreetingRecipient={(chatId) => {
                      friendGreetingSchedulerRef.current!.removeEntry(chatId);
                      syncFriendModeSnapshot();
                    }}
                    onCancelAllGreetings={() => {
                      const meta = getNewYearAlarmMetadata();
                      friendAlarmAdapterRef.current.cancelAlarm(meta.alarmId);
                      friendGreetingSchedulerRef.current!.cancelAllGreetings();
                      setFriendGreetingExecResults([]);
                      syncFriendModeSnapshot();
                    }}
                    onConfirmGreetingSchedule={() => {
                      const res = friendGreetingSchedulerRef.current!.confirmPreviewAndSchedule({
                        registry: friendRegistryRef.current!,
                        excludedChats,
                      });
                      syncFriendModeSnapshot();
                      return res;
                    }}
                    onScheduleGreetingAlarm={() => {
                      const meta = getNewYearAlarmMetadata();
                      const sched = friendGreetingSchedulerRef.current!.getSchedule();
                      const res = friendAlarmAdapterRef.current.scheduleExactAlarm({
                        alarmId: meta.alarmId,
                        label: meta.label,
                        triggerAtMs: sched.targetTimestampMs,
                        timeZone: meta.timeZone,
                        payloadJson: JSON.stringify({ scheduleId: sched.scheduleId }),
                      });
                      if (res.scheduled) {
                        const updated: NewYearGreetingSchedule = {
                          ...sched,
                          nativeAlarmScheduled: true,
                          updatedAtIso: new Date().toISOString(),
                        };
                        createNativeGreetingStorageAdapter().saveSchedule(updated);
                        setFriendGreetingSchedule(updated);
                      }
                      return res;
                    }}
                    onCancelGreetingAlarm={() => {
                      const meta = getNewYearAlarmMetadata();
                      friendAlarmAdapterRef.current.cancelAlarm(meta.alarmId);
                      const sched = friendGreetingSchedulerRef.current!.getSchedule();
                      const updated: NewYearGreetingSchedule = {
                        ...sched,
                        nativeAlarmScheduled: false,
                        updatedAtIso: new Date().toISOString(),
                      };
                      createNativeGreetingStorageAdapter().saveSchedule(updated);
                      setFriendGreetingSchedule(updated);
                    }}
                    onGenerateAiGreetingDraft={(chat, language, style) =>
                      generatePersonalizedGreetingDraft({ chat, language, style })
                    }
                    onRunGreetingNowManual={() => {
                      const sched = friendGreetingSchedulerRef.current!.getSchedule();
                      const meta = getNewYearAlarmMetadata();
                      const batch = executeScheduledGreetingBatch(
                        {
                          scheduleId: sched.scheduleId,
                          alarmId: meta.alarmId,
                          targetTimestampMs: sched.targetTimestampMs,
                          timeZone: sched.timeZone,
                          triggeredAtMs: Date.now(),
                          source: 'manual_user_trigger',
                        },
                        {
                          registry: friendRegistryRef.current!,
                          scheduler: friendGreetingSchedulerRef.current!,
                          excludedChats,
                          storageAdapter: createNativeGreetingStorageAdapter(),
                          allowPathBAccessibility: false,
                          completedIdempotencyKeys: friendIdempotencyKeysRef.current,
                        },
                      );
                      setFriendGreetingExecResults(batch.results);
                      setFriendModeBanner(batch.message);
                      persistFriendModeRuntime();
                      syncFriendModeSnapshot();
                    }}
                  />
                )}

                {settingsSubTab === 'autopilot' && (
                  <AutoPilotPanel
                    enabled={autoPilotEnabled}
                    rules={autoPilotRules}
                    toneProfiles={autoPilotTones}
                    activityLog={autoPilotLog}
                    threads={threads}
                    contacts={localContacts}
                    studyNotes={studyNotes}
                    excludedChats={excludedChats}
                    onToggleEnabled={handleToggleAutoPilotEnabled}
                    onUpsertRule={handleUpsertAutoPilotRule}
                    onDeleteRule={handleDeleteAutoPilotRule}
                    onToggleRule={handleToggleAutoPilotRule}
                    onApplyQuickTemplate={handleApplyQuickTemplate}
                    onTestRule={handleTestAutoPilotRule}
                    onSetContactTone={handleSetContactTone}
                    onClearLog={handleClearAutoPilotLog}
                    onJumpToSendLater={() => {
                      setActiveNavTab('chats');
                      setChatFilter('scheduled');
                    }}
                  />
                )}

                {settingsSubTab === 'general' && (
                  <div className="space-y-3">
                <div className="rounded-xl bg-[#202c33] p-3.5 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <span className="w-9 h-9 rounded-xl bg-[#0b141a] border border-[#00a884]/45 text-[#00a884] flex items-center justify-center shrink-0">
                      <Shield className="w-4.5 h-4.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-[#e9edef]">
                        Privacy Shield — Excluded Chats
                      </h2>
                      <p className="text-[11px] text-[#8696a0] leading-relaxed">
                        Blocked senders and chat IDs are hidden from WhatsApp notifications,
                        unread summaries, and native Android capture.
                      </p>
                    </div>
                  </div>

                  {/* Add Excluded Sender */}
                  <form onSubmit={handleAddExcludedSender} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      data-testid="wa-shield-sender-input"
                      value={newExcludedSender}
                      onChange={(e) => setNewExcludedSender(e.target.value)}
                      placeholder="Block sender (e.g., Bank OTP, HDFC)…"
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#111b21] border border-[#2a3942] focus:border-[#00a884] text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
                    />
                    <button
                      type="submit"
                      data-testid="wa-shield-add-sender-btn"
                      className="px-2.5 py-1.5 rounded-lg bg-[#00a884] hover:bg-[#25d366] text-[#0b141a] text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Block</span>
                    </button>
                  </form>

                  {/* Add Excluded Chat ID */}
                  <form onSubmit={handleAddExcludedChatId} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newExcludedChatId}
                      onChange={(e) => setNewExcludedChatId(e.target.value)}
                      placeholder="Block chat ID (e.g., wa-secret)…"
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#111b21] border border-[#2a3942] focus:border-[#00a884] text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1.5 rounded-lg bg-[#111b21] hover:bg-[#2a3942] border border-[#2a3942] text-xs font-medium text-[#e9edef] shrink-0 cursor-pointer"
                    >
                      Add ID
                    </button>
                  </form>

                  {hiddenByShieldCount > 0 && (
                    <p className="text-[11px] text-[#25d366]">
                      Currently hiding {hiddenByShieldCount} notification(s) via Privacy Shield.
                    </p>
                  )}

                  <div className="space-y-1.5 pt-1">
                    {excludedChats.excludedChatSenders.length === 0 &&
                    excludedChats.excludedChatIds.length === 0 ? (
                      <p className="text-[11px] text-[#8696a0]">
                        No excluded senders or chat IDs yet.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {excludedChats.excludedChatSenders.map((sender) => (
                          <span
                            key={`s-${sender}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#0b141a] border border-[#2a3942] text-[11px] text-[#e9edef]"
                          >
                            <span>{sender}</span>
                            <button
                              type="button"
                              aria-label={`Remove blocked sender ${sender}`}
                              onClick={() =>
                                setExcludedChats((prev) => removeExcludedChatSender(prev, sender))
                              }
                              className="text-[#8696a0] hover:text-rose-400 cursor-pointer"
                            >
                              <X className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </span>
                        ))}
                        {excludedChats.excludedChatIds.map((cid) => (
                          <span
                            key={`id-${cid}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#0b141a] border border-[#00a884]/40 text-[11px] text-[#25d366]"
                          >
                            <span>id:{cid}</span>
                            <button
                              type="button"
                              aria-label={`Remove blocked chat ID ${cid}`}
                              onClick={() =>
                                setExcludedChats((prev) => removeExcludedChatId(prev, cid))
                              }
                              className="text-[#8696a0] hover:text-rose-400 cursor-pointer"
                            >
                              <X className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* WhatsApp Contacts Management (Add / Delete Any / Clear Demo) */}
                <div
                  data-testid="wa-contacts-settings-card"
                  className="rounded-xl bg-[#202c33] p-3.5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[#e9edef]">WhatsApp Contacts</h3>
                      <p className="text-[11px] text-[#8696a0]">
                        Sync real phone contacts (READ_CONTACTS), add custom numbers (+91 auto), or clear demos.
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        data-testid="wa-sync-contacts-btn"
                        onClick={handleSyncPhoneContacts}
                        className="px-2.5 py-1 rounded-lg bg-[#0b141a] hover:bg-[#005c4b] border border-[#00a884]/50 text-[11px] font-medium text-[#25d366] shrink-0 cursor-pointer"
                      >
                        Sync Phone Contacts
                      </button>
                      {localContacts.some((c) => SEED_DEMO_CONTACT_IDS.has(c.id)) && (
                        <button
                          type="button"
                          data-testid="wa-clear-demo-contacts-btn"
                          onClick={handleClearDemoWaContacts}
                          className="px-2.5 py-1 rounded-lg bg-[#111b21] hover:bg-rose-500/15 border border-[#2a3942] hover:border-rose-400/40 text-[11px] font-medium text-rose-300 shrink-0 cursor-pointer"
                        >
                          Clear Demo Contacts
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Add Contact Form */}
                  <form onSubmit={handleAddWaContactSubmit} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-1.5">
                    <input
                      type="text"
                      data-testid="wa-add-contact-name"
                      value={newContactName}
                      onChange={(e) => setNewContactName(e.target.value)}
                      placeholder="Name (e.g., Kabir)"
                      aria-label="New contact name"
                      className="min-w-0 px-2.5 py-1.5 rounded-lg bg-[#111b21] border border-[#2a3942] focus:border-[#00a884] text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
                    />
                    <input
                      type="tel"
                      data-testid="wa-add-contact-phone"
                      value={newContactPhone}
                      onChange={(e) => setNewContactPhone(e.target.value)}
                      placeholder="Phone (+91 or 10 digits)"
                      aria-label="New contact phone"
                      className="min-w-0 px-2.5 py-1.5 rounded-lg bg-[#111b21] border border-[#2a3942] focus:border-[#00a884] text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
                    />
                    <button
                      type="submit"
                      data-testid="wa-add-contact-submit"
                      className="px-3 py-1.5 rounded-lg bg-[#00a884] hover:bg-[#25d366] text-[#0b141a] text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Add Contact</span>
                    </button>
                  </form>

                  {contactsNotice && (
                    <p
                      role="status"
                      data-testid="wa-contacts-notice"
                      className="text-[11px] text-[#22d3ee]"
                    >
                      {contactsNotice}
                    </p>
                  )}

                  {localContacts.length === 0 ? (
                    <p className="text-[11px] text-[#8696a0] py-1">
                      No saved contacts. Add a contact above or enter any phone number / name directly in Quick Send.
                    </p>
                  ) : (
                    <ul className="space-y-1.5 max-h-56 overflow-y-auto">
                      {localContacts.map((contact) => {
                        const isDemo = SEED_DEMO_CONTACT_IDS.has(contact.id);
                        return (
                          <li
                            key={contact.id}
                            data-testid={`wa-saved-contact-${contact.id}`}
                            className="flex items-center justify-between gap-2 rounded-lg bg-[#111b21] border border-[#2a3942] px-2.5 py-1.5"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#e9edef] truncate flex items-center gap-1.5">
                                <span>{contact.name}</span>
                                {isDemo && (
                                  <span className="px-1.5 py-0.2 rounded bg-[#202c33] text-[9px] font-medium text-[#8696a0]">
                                    Demo
                                  </span>
                                )}
                              </p>
                              <p className="text-[10px] text-[#8696a0] truncate">
                                {contact.phone || 'No phone number'}
                              </p>
                            </div>
                            <button
                              type="button"
                              data-testid={`wa-delete-contact-${contact.id}`}
                              aria-label={`Delete contact ${contact.name}`}
                              onClick={() => handleDeleteWaContact(contact)}
                              className="w-7 h-7 rounded-lg hover:bg-rose-500/15 text-[#8696a0] hover:text-rose-400 flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Native Execution & Dual-Toggle Reliable Auto-Send Control */}
                {(() => {
                  const dualReadiness = evaluateDualSendToggleReadiness({
                    systemAccessibilityEnabled: systemAccessibilityStatus.enabledInSettings,
                    systemAccessibilityConnected: systemAccessibilityStatus.connected,
                    inAppAutoSendArmed: accessibilityAutoSendOptIn,
                  });
                  return (
                    <div
                      data-testid="wa-reliable-send-settings-card"
                      className="rounded-xl bg-[#202c33] p-3.5 space-y-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold text-[#e9edef]">
                            Reliable Send Engine &amp; Permissions
                          </h3>
                          <span
                            data-testid="wa-dual-readiness-pill"
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                              dualReadiness.ready
                                ? 'bg-[#00a884]/20 text-[#25d366] border border-[#00a884]/40'
                                : 'bg-[#111b21] text-amber-300 border border-amber-500/35'
                            }`}
                          >
                            {dualReadiness.label}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#8696a0] leading-relaxed">
                          {dualReadiness.reason}
                        </p>
                      </div>

                      {/* Toggle 1: System Accessibility Service (read-only live status + Settings link) */}
                      <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#111b21] border border-[#2a3942]">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-[#e9edef]">
                            System Accessibility Service
                          </p>
                          <p className="text-[10px] text-[#8696a0]">
                            Android OS permission (required for Path B outgoing auto-send)
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            data-testid="wa-sys-accessibility-status"
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              systemAccessibilityStatus.enabledInSettings &&
                              systemAccessibilityStatus.connected
                                ? 'bg-[#00a884] text-[#0b141a]'
                                : 'bg-[#202c33] text-[#8696a0] border border-[#2a3942]'
                            }`}
                          >
                            {systemAccessibilityStatus.enabledInSettings &&
                            systemAccessibilityStatus.connected
                              ? 'ON'
                              : 'OFF'}
                          </span>
                          <button
                            type="button"
                            data-testid="wa-open-accessibility-settings-btn"
                            onClick={() => openAccessibilitySettings()}
                            className="px-2 py-1 rounded-md bg-[#202c33] hover:bg-[#2a3942] border border-[#2a3942] text-[10px] font-medium text-[#22d3ee] cursor-pointer"
                          >
                            Settings
                          </button>
                        </div>
                      </div>

                      {/* Toggle 2: In-App Auto-Send Armed opt-in */}
                      <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#111b21] border border-[#2a3942]">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-[#e9edef]">
                            In-App Auto-Send Armed
                          </p>
                          <p className="text-[10px] text-[#8696a0]">
                            Verifies recipient, message text &amp; cleared composer (blocked on OTP/PIN/UPI)
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={accessibilityAutoSendOptIn}
                          data-testid="wa-autosend-optin-toggle"
                          onClick={() => {
                            const next = !accessibilityAutoSendOptIn;
                            setAccessibilityAutoSendOptIn(next);
                            try {
                              localStorage.setItem('jarvis_wa_accessibility_autosend', String(next));
                            } catch {
                              // Ignore storage errors
                            }
                          }}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer ${
                            accessibilityAutoSendOptIn
                              ? 'bg-[#00a884] text-[#0b141a]'
                              : 'bg-[#202c33] text-[#8696a0] border border-[#2a3942]'
                          }`}
                        >
                          {accessibilityAutoSendOptIn ? 'ON' : 'OFF'}
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => openNativeNotificationAccessSettings()}
                          className="py-1.5 px-2 rounded-lg bg-[#111b21] hover:bg-[#2a3942] border border-[#2a3942] text-[11px] font-medium text-[#e9edef] cursor-pointer"
                        >
                          Notification Access
                        </button>
                        <button
                          type="button"
                          onClick={() => openAndroidAppInfoSettings()}
                          className="py-1.5 px-2 rounded-lg bg-[#111b21] hover:bg-[#2a3942] border border-[#2a3942] text-[11px] font-medium text-[#e9edef] cursor-pointer"
                        >
                          App Permissions
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {/* Sound Effects & HUD Accent Preferences */}
                <div className="rounded-xl bg-[#202c33] p-3.5 space-y-3">
                  <h3 className="text-xs font-semibold text-[#e9edef]">
                    Sound &amp; Visual Experience
                  </h3>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {sfxMuted ? (
                        <VolumeX className="w-4 h-4 text-[#8696a0] shrink-0" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-4 h-4 text-[#25d366] shrink-0" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#e9edef]">
                          Web Audio SFX
                        </p>
                        <p className="text-[11px] text-[#8696a0]">
                          Subtle tactile cues on send, reaction, undo &amp; alerts.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!sfxMuted}
                      data-testid="wa-sfx-toggle"
                      onClick={() => {
                        const nextMuted = !sfxMuted;
                        setSfxMuted(nextMuted);
                        setWaSfxMuted(nextMuted);
                        if (!nextMuted) {
                          triggerWaSfx('reaction_pop', { mutedOverride: false });
                        }
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer ${
                        !sfxMuted
                          ? 'bg-[#00a884] text-[#0b141a]'
                          : 'bg-[#111b21] text-[#8696a0] border border-[#2a3942]'
                      }`}
                    >
                      {sfxMuted ? 'Muted' : 'On'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#2a3942]/70">
                    <div className="flex items-center gap-2 min-w-0">
                      <Sparkles className="w-4 h-4 text-[#22d3ee] shrink-0" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#e9edef]">
                          HUD Accent Mode
                        </p>
                        <p className="text-[11px] text-[#8696a0]">
                          Subtle cyan JARVIS edge glow around active hub &amp; composer.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={hudAccentMode}
                      data-testid="wa-hud-accent-toggle"
                      onClick={() => {
                        const next = !hudAccentMode;
                        setHudAccentMode(next);
                        try {
                          localStorage.setItem(WA_HUD_ACCENT_KEY, String(next));
                        } catch {
                          // Ignore storage errors
                        }
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer ${
                        hudAccentMode
                          ? 'bg-[#22d3ee] text-[#0b141a]'
                          : 'bg-[#111b21] text-[#8696a0] border border-[#2a3942]'
                      }`}
                    >
                      {hudAccentMode ? 'HUD On' : 'Standard'}
                    </button>
                  </div>
                </div>

                {/* Camera / AR HUD Quick Controls */}
                <div className="rounded-xl bg-[#202c33] p-3.5 space-y-2.5">
                  <h3 className="text-xs font-semibold text-[#e9edef]">Camera &amp; AR HUD</h3>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => launchCamera('standard')}
                      className="py-2 rounded-lg bg-[#111b21] hover:bg-[#2a3942] text-xs font-medium text-[#e9edef] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-4 h-4 text-[#00a884]" aria-hidden="true" />
                      <span>Standard Cam</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => launchCamera('ar')}
                      className="py-2 rounded-lg bg-[#0b141a] border border-[#22d3ee]/45 hover:bg-[#22d3ee]/10 text-xs font-semibold text-[#22d3ee] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4" aria-hidden="true" />
                      <span>AR HUD Cam</span>
                    </button>
                  </div>
                </div>
                  </div>
                )}
              </section>
            )}
          </div>

          {/* ── 5. BOTTOM NAVIGATION BAR (5 WhatsApp-style items + safe-area) ── */}
          <nav
            aria-label="WhatsApp navigation"
            data-testid="wa-bottom-nav"
            className="grid grid-cols-5 bg-[#202c33] border-t border-[#2a3942] shrink-0 pb-[max(2.35rem,calc(env(safe-area-inset-bottom)+1.5rem))] sm:pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          >
            {(
              [
                {
                  id: 'chats',
                  label: 'Chats',
                  icon: MessageCircle,
                  badge: totalUnreadChats > 0 ? totalUnreadChats : 0,
                },
                { id: 'updates', label: 'Updates', icon: CircleDashed, badge: 0 },
                { id: 'communities', label: 'Communities', icon: Users, badge: 0 },
                { id: 'calls', label: 'Calls', icon: PhoneCall, badge: 0 },
                {
                  id: 'settings',
                  label: 'Settings',
                  icon: Settings,
                  badge:
                    excludedChats.excludedChatSenders.length +
                    excludedChats.excludedChatIds.length,
                },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = activeNavTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`wa-nav-${item.id}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    setActiveNavTab(item.id);
                    setMobileThreadOpen(false);
                  }}
                  className="relative flex flex-col items-center justify-center gap-0.5 py-2 cursor-pointer transition-colors min-w-0"
                >
                  <span
                    className={`relative px-3.5 py-0.5 rounded-full transition-colors ${
                      active ? 'bg-[#00a884]/25 text-[#25d366]' : 'text-[#8696a0]'
                    }`}
                  >
                    <Icon className="w-4.5 h-4.5" aria-hidden="true" />
                    {item.badge > 0 && item.id === 'chats' && (
                      <span className="absolute -top-1 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[#25d366] text-[#0b141a] text-[9px] font-bold flex items-center justify-center tabular-nums">
                        {item.badge > 9 ? '9+' : item.badge}
                      </span>
                    )}
                  </span>
                  <span
                    className={`text-[10px] font-medium truncate max-w-full px-0.5 ${
                      active ? 'text-[#e9edef]' : 'text-[#8696a0]'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </nav>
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
              isExcludedFromMemory={isChatExcluded(
                {
                  sender: desktopActiveThread.contactName,
                  chatId: desktopActiveThread.id,
                },
                excludedChats,
              )}
              friendModeEnabled={
                friendModeState.settings.masterEnabled &&
                !friendModeState.settings.paused &&
                !friendModeState.settings.emergencyStopActive &&
                Boolean(
                  friendModeState.selectedChats.find(
                    (c) => c.chatId.toLowerCase() === desktopActiveThread.id.toLowerCase() && c.enabled,
                  ),
                )
              }
              isJarvisPreparing={isJarvisPreparing}
              hudAccentMode={hudAccentMode}
              sfxMuted={sfxMuted}
              forwardTargets={forwardTargetThreads}
              savedContacts={localContacts}
              onToggleExcludeFromMemory={() => {
                const currentlyBlocked = isChatExcluded(
                  {
                    sender: desktopActiveThread.contactName,
                    chatId: desktopActiveThread.id,
                  },
                  excludedChats,
                );
                if (currentlyBlocked) {
                  setExcludedChats((prev) =>
                    removeExcludedChatId(
                      removeExcludedChatSender(prev, desktopActiveThread.contactName),
                      desktopActiveThread.id,
                    ),
                  );
                } else {
                  setExcludedChats((prev) =>
                    addExcludedChatId(
                      addExcludedChatSender(prev, desktopActiveThread.contactName),
                      desktopActiveThread.id,
                    ),
                  );
                }
              }}
              onBack={() => setMobileThreadOpen(false)}
              onSendText={(txt, replyTo) =>
                sendTextToThread(desktopActiveThread.id, txt, undefined, replyTo)
              }
              onSendVoiceNote={(sec, wf, audioUrl) =>
                sendVoiceToThread(desktopActiveThread.id, sec, wf, audioUrl)
              }
              onOpenCamera={(mode) => launchCamera(mode ?? 'standard')}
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
              onToggleReaction={(messageId, emoji) =>
                setThreads((prev) =>
                  toggleMessageReaction(prev, desktopActiveThread.id, messageId, emoji),
                )
              }
              onToggleStar={(messageId) =>
                setThreads((prev) => toggleMessageStar(prev, desktopActiveThread.id, messageId))
              }
              onForwardMessage={(targetThreadId, msg) => {
                const textToSend = msg.poll
                  ? formatPollAsShareText(msg.poll)
                  : msg.text?.trim() || formatMessagePreview(msg);
                sendTextToThread(targetThreadId, textToSend);
              }}
              onEditLocalMessage={(messageId, newText) =>
                setThreads((prev) =>
                  editLocalDraftMessage(prev, desktopActiveThread.id, messageId, newText),
                )
              }
              onDeleteMessageForMe={(messageId) =>
                handleDeleteMessageWithUndo(desktopActiveThread.id, messageId)
              }
              onCreatePoll={(payload) =>
                handleCreatePollInThread(desktopActiveThread.id, payload)
              }
              onVotePoll={(messageId, optionId) =>
                setThreads((prev) =>
                  voteInPoll(prev, desktopActiveThread.id, messageId, optionId),
                )
              }
              onSendDocument={(doc) => handleSendDocumentToThread(desktopActiveThread.id, doc)}
              onOpenContactInfo={() => setContactInfoThreadId(desktopActiveThread.id)}
              onExportChat={() => handleExportThreadTxt(desktopActiveThread)}
              onClearChat={() => handleClearThreadLocal(desktopActiveThread.id)}
              onStatusNotice={(msg) => setVoiceConfirmHint(msg)}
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

      {/* Portaled Mute Duration Picker */}
      {mutePickerThreadId &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Mute chat notifications"
            data-testid="wa-mute-picker-modal"
            className="fixed inset-0 z-[120] bg-black/65 flex items-center justify-center p-4"
            onClick={() => setMutePickerThreadId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-[min(22rem,calc(100vw-2rem))] rounded-2xl bg-[#202c33] border border-[#2a3942] p-4 space-y-3 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#e9edef]">Mute Notifications</h3>
                <button
                  type="button"
                  onClick={() => setMutePickerThreadId(null)}
                  aria-label="Close mute picker"
                  className="text-[#8696a0] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <p className="text-xs text-[#8696a0]">
                Silence JARVIS alert pings for this chat while keeping messages visible.
              </p>
              <div className="grid grid-cols-1 gap-1.5">
                {(
                  [
                    { id: '8h', label: '8 Hours' },
                    { id: '1w', label: '1 Week' },
                    { id: 'always', label: 'Always' },
                    { id: 'off', label: 'Unmute Alerts' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`wa-mute-opt-${opt.id}`}
                    onClick={() => handleApplyMuteDuration(mutePickerThreadId, opt.id)}
                    className="w-full py-2 px-3 rounded-xl bg-[#111b21] hover:bg-[#005c4b] text-xs font-medium text-[#e9edef] text-left cursor-pointer transition-colors"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Portaled Interactive Overlays */}
      <DualModeCameraModal
        open={cameraOpen}
        initialMode={cameraMode}
        onClose={() => setCameraOpen(false)}
        onCaptured={handleCameraCaptured}
        onSwitchToAlbum={() => {
          setCameraOpen(false);
          setAlbumOpen(true);
        }}
      />

      <SmartAlbumSheet
        open={albumOpen}
        items={mediaGallery}
        excludedChats={excludedChats}
        initialSearchQuery={albumSearchQuery}
        onInitialSearchConsumed={() => setAlbumSearchQuery('')}
        onClose={() => {
          setAlbumOpen(false);
          setAlbumSearchQuery('');
        }}
        onAddDeviceMedia={(added) => setMediaGallery((prev) => [...added, ...prev])}
        onProceedToPreview={handleOpenAlbumPreview}
      />

      <MediaSendPreviewModal
        open={previewOpen}
        items={previewItems}
        threads={threads}
        initialThreadId={previewTargetThreadId}
        initialCaption={previewInitialCaption}
        onReplaceMedia={() => {
          setPreviewOpen(false);
          setAlbumOpen(true);
        }}
        onClose={() => {
          setPreviewOpen(false);
          setPreviewItems([]);
          setPreviewInitialCaption('');
        }}
        onSend={handleSendMedia}
      />

      {/* Portaled Avatar Quick-Card Popup (Chat | Voice Call | Video Call | Info) */}
      {(() => {
        const quickThread = avatarQuickCardThreadId
          ? threads.find((t) => t.id === avatarQuickCardThreadId) || null
          : null;
        if (!quickThread || typeof document === 'undefined') return null;
        return createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${quickThread.contactName} quick actions`}
            data-testid="wa-avatar-quickcard"
            className="fixed inset-0 z-[125] bg-black/70 flex items-center justify-center p-4"
            onClick={() => setAvatarQuickCardThreadId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-[min(19rem,calc(100vw-2rem))] rounded-2xl bg-[#202c33] border border-[#2a3942] overflow-hidden shadow-2xl"
            >
              <div
                className="h-32 flex flex-col items-center justify-center gap-1.5 relative px-3"
                style={{ backgroundColor: quickThread.avatarBg }}
              >
                <span className="text-lg font-bold text-white drop-shadow truncate max-w-full">
                  {quickThread.contactName}
                </span>
                <span className="text-[11px] text-white/85">
                  {quickThread.kind === 'group' ? 'Group chat' : quickThread.phone || 'Contact'}
                </span>
                <button
                  type="button"
                  onClick={() => setAvatarQuickCardThreadId(null)}
                  aria-label="Close quick card"
                  className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/30 hover:bg-black/50 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-4 divide-x divide-[#2a3942] bg-[#111b21]">
                <button
                  type="button"
                  data-testid="wa-quickcard-chat-btn"
                  onClick={() => {
                    const id = quickThread.id;
                    setAvatarQuickCardThreadId(null);
                    openThread(id);
                  }}
                  className="py-3 flex flex-col items-center gap-1 text-[#00a884] hover:bg-[#202c33] text-[10px] font-medium cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" aria-hidden="true" />
                  <span>Chat</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const id = quickThread.id;
                    setAvatarQuickCardThreadId(null);
                    startCallForThread(id, 'voice');
                  }}
                  className="py-3 flex flex-col items-center gap-1 text-[#00a884] hover:bg-[#202c33] text-[10px] font-medium cursor-pointer"
                >
                  <Phone className="w-4 h-4" aria-hidden="true" />
                  <span>Voice</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const id = quickThread.id;
                    setAvatarQuickCardThreadId(null);
                    startCallForThread(id, 'video');
                  }}
                  className="py-3 flex flex-col items-center gap-1 text-[#00a884] hover:bg-[#202c33] text-[10px] font-medium cursor-pointer"
                >
                  <Video className="w-4 h-4" aria-hidden="true" />
                  <span>Video</span>
                </button>
                <button
                  type="button"
                  data-testid="wa-quickcard-info-btn"
                  onClick={() => {
                    const id = quickThread.id;
                    setAvatarQuickCardThreadId(null);
                    setContactInfoThreadId(id);
                  }}
                  className="py-3 flex flex-col items-center gap-1 text-[#22d3ee] hover:bg-[#202c33] text-[10px] font-medium cursor-pointer"
                >
                  <Info className="w-4 h-4" aria-hidden="true" />
                  <span>Info</span>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        );
      })()}

      {/* Portaled Contact / Group Info Modal */}
      {(() => {
        const infoThread = contactInfoThreadId
          ? threads.find((t) => t.id === contactInfoThreadId) || null
          : null;
        if (!infoThread) return null;
        const shielded = isChatExcluded(
          { sender: infoThread.contactName, chatId: infoThread.id },
          excludedChats,
        );
        return (
          <ContactInfoModal
            open
            thread={infoThread}
            isShielded={shielded}
            currentTone={getContactTone(autoPilotTones, infoThread.contactName, 'casual')}
            onClose={() => setContactInfoThreadId(null)}
            onStartCall={(mode) => startCallForThread(infoThread.id, mode)}
            onToggleFavorite={() => handleToggleFavoriteThread(infoThread.id)}
            onToggleShield={() => {
              if (shielded) {
                setExcludedChats((prev) =>
                  removeExcludedChatId(
                    removeExcludedChatSender(prev, infoThread.contactName),
                    infoThread.id,
                  ),
                );
              } else {
                setExcludedChats((prev) =>
                  addExcludedChatId(
                    addExcludedChatSender(prev, infoThread.contactName),
                    infoThread.id,
                  ),
                );
              }
            }}
            onOpenMutePicker={() => setMutePickerThreadId(infoThread.id)}
            onChangeTone={(tone) => handleSetContactTone(infoThread.contactName, tone)}
            onExportChat={() => handleExportThreadTxt(infoThread)}
            onClearChat={() => handleClearThreadLocal(infoThread.id)}
          />
        );
      })()}

      {/* Delete-for-me UNDO Snackbar */}
      {deleteUndoState &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="status"
            data-testid="wa-delete-undo-snackbar"
            className="fixed bottom-[max(6.5rem,calc(env(safe-area-inset-bottom)+5.5rem))] left-1/2 -translate-x-1/2 z-[140] max-w-[calc(100vw-2rem)] flex items-center gap-3 px-4 py-2.5 rounded-full bg-[#202c33] border border-[#2a3942] shadow-2xl text-xs text-[#e9edef]"
          >
            <span className="truncate">Message deleted for me</span>
            <button
              type="button"
              data-testid="wa-delete-undo-btn"
              onClick={handleUndoDeleteMessage}
              className="text-[#22d3ee] hover:text-[#67e8f9] font-bold uppercase tracking-wide shrink-0 cursor-pointer"
            >
              UNDO
            </button>
          </div>,
          document.body,
        )}

      {/* 6. Floating Cyan JARVIS Voice Orb */}
      <FloatingJarvisOrb
        onRunCommand={handleJarvisVoiceCommand}
        onOpenCameraMode={launchCamera}
        liftAboveComposer={mobileThreadOpen}
      />

      {/* 7. 3-Second Undo Send Toast with Live Countdown */}
      {undoToastNode}
    </div>
  );
}
