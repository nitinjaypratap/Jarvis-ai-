import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  Pause,
  Play,
  Plus,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import type { JarvisContact } from '../../types/jarvis';
import type {
  AndroidDispatchCapabilities,
  ChatPermissionOverride,
  FriendModeActivityLog,
  FriendModeLanguagePreference,
  FriendModePersonality,
  FriendModeReplyBehavior,
  FriendModeRuntimeStatus,
  GreetingExecutionStatus,
  GreetingRecipientExecutionResult,
  NewYearGreetingSchedule,
  OwnerApprovalItem,
  SelectedChatConfig,
  SelectedChatRegistryState,
} from '../../types/whatsappFriendMode';
import {
  openNativeExactAlarmSettings,
} from '../../lib/nativeBridge';
import type { ExcludedChatsConfig } from '../../utils/jarvisV2Engine';
import {
  discoverWhatsAppContacts,
  searchWhatsAppConversations,
  type WaDiscoveredContact,
} from '../../utils/whatsappDiscovery';
import {
  createDefaultGreetingMessage,
  evaluateProfanityPrecedence,
  NEW_YEAR_2027_ISO,
  NEW_YEAR_2027_TIMEZONE,
} from '../../utils/whatsappFriendMode';
import type { WaThreadRecord } from '../../utils/whatsappMode';

export type FriendModeTab = 'overview' | 'chats' | 'approvals' | 'newyear' | 'log';

export interface WhatsAppFriendModeSheetProps {
  readonly state: SelectedChatRegistryState;
  readonly runtimeStatus: FriendModeRuntimeStatus;
  readonly activeConversationCount: number;
  readonly approvals: readonly OwnerApprovalItem[];
  readonly greetingSchedule: NewYearGreetingSchedule;
  readonly exactAlarmPermitted: boolean;
  readonly isNativeRuntime: boolean;
  readonly androidCapabilities: AndroidDispatchCapabilities;
  readonly greetingExecutionResults?: readonly GreetingRecipientExecutionResult[];
  readonly threads: readonly WaThreadRecord[];
  readonly contacts: readonly JarvisContact[];
  readonly excludedChats: ExcludedChatsConfig;
  readonly statusBanner?: string | null;
  readonly onEnableGlobal: () => { ok: boolean; reason?: string };
  readonly onDisableGlobal: () => void;
  readonly onPauseGlobal: () => void;
  readonly onResumeFromPause: () => void;
  readonly onTriggerEmergencyStop: () => void;
  readonly onResumeFromEmergencyStop: () => void;
  readonly onSetGlobalProfanity: (allowed: boolean) => void;
  readonly onSetGlobalDefaults: (patch: {
    defaultPersonality?: FriendModePersonality;
    defaultLanguage?: FriendModeLanguagePreference;
    maxContextTurnsPerChat?: number;
  }) => void;
  readonly onAddChat: (input: {
    chatId: string;
    kind: 'contact' | 'group';
    displayName: string;
    phone?: string;
    enabled?: boolean;
  }) => { ok: boolean; reason?: string };
  readonly onUpdateChat: (
    chatId: string,
    patch: Partial<
      Pick<
        SelectedChatConfig,
        | 'enabled'
        | 'funModeEnabled'
        | 'profanityOverride'
        | 'personality'
        | 'languagePreference'
        | 'replyBehavior'
        | 'customRateLimitPerHour'
      >
    >,
  ) => { ok: boolean; reason?: string };
  readonly onRemoveChat: (chatId: string) => void;
  readonly onApproveItem: (id: string, editedReply?: string) => void;
  readonly onEditApproval: (id: string, nextText: string) => void;
  readonly onDismissApproval: (id: string) => void;
  readonly onClearPendingApprovals: () => void;
  readonly onUpsertGreeting: (chat: SelectedChatConfig, message: string, confirmed: boolean) => void;
  readonly onCancelGreeting: (chatId: string) => void;
  readonly onRemoveGreetingRecipient: (chatId: string) => void;
  readonly onCancelAllGreetings: () => void;
  readonly onConfirmGreetingSchedule: () => { ok: boolean; reason?: string };
  readonly onScheduleGreetingAlarm: () => { ok: boolean; scheduled: boolean; reason: string };
  readonly onCancelGreetingAlarm: () => void;
  readonly onGenerateAiGreetingDraft: (
    chat: SelectedChatConfig,
    language: 'hindi' | 'hinglish' | 'english',
    style: 'friendly' | 'personal' | 'funny',
  ) => Promise<{ ok: boolean; text: string; generatedByAi: boolean; message: string }>;
  readonly onRunGreetingNowManual: () => void;
}

const STATUS_META: Record<
  FriendModeRuntimeStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  off: {
    label: 'OFF',
    badgeClass: 'bg-[#202c33] text-[#8696a0] border-[#2a3942]',
    dotClass: 'bg-[#8696a0]',
  },
  active: {
    label: 'ACTIVE',
    badgeClass: 'bg-[#00a884]/15 text-[#25d366] border-[#00a884]/40',
    dotClass: 'bg-[#25d366]',
  },
  paused: {
    label: 'PAUSED',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    dotClass: 'bg-amber-400',
  },
  emergency_stopped: {
    label: 'EMERGENCY STOPPED',
    badgeClass: 'bg-red-500/15 text-red-300 border-red-500/40',
    dotClass: 'bg-red-400',
  },
  waiting_for_approval: {
    label: 'WAITING FOR APPROVAL',
    badgeClass: 'bg-[#22d3ee]/15 text-[#22d3ee] border-[#22d3ee]/40',
    dotClass: 'bg-[#22d3ee]',
  },
};

function formatTimeShort(tsMs: number): string {
  try {
    return new Date(tsMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function getExecutionStatusBadge(status: GreetingExecutionStatus): string {
  switch (status) {
    case 'COMPLETED_WITH_EVIDENCE':
    case 'REMOTE_INPUT_AVAILABLE':
    case 'ACCESSIBILITY_AVAILABLE':
    case 'READY':
      return 'bg-[#00a884]/15 text-[#25d366] border-[#00a884]/40';
    case 'DELIVERY_UNVERIFIED':
    case 'SEND_ATTEMPTED':
    case 'WAITING_FOR_UNLOCK':
    case 'WAITING_FOR_NOTIFICATION_ACTION':
    case 'WAITING_FOR_USER':
    case 'SCHEDULED':
    case 'EXECUTING':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/40';
    case 'FAILED':
    case 'CANCELLED':
      return 'bg-red-500/15 text-red-300 border-red-500/40';
    case 'SKIPPED':
    default:
      return 'bg-[#202c33] text-[#8696a0] border-[#2a3942]';
  }
}

export function WhatsAppFriendModeSheet(props: WhatsAppFriendModeSheetProps) {
  const [activeTab, setActiveTab] = useState<FriendModeTab>('overview');
  const [chatQuery, setChatQuery] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});
  const [greetingLang, setGreetingLang] = useState<'hindi' | 'hinglish' | 'english'>('hinglish');
  const [greetingStyle, setGreetingStyle] = useState<'friendly' | 'personal' | 'funny'>('friendly');
  const [greetingPersonalized, setGreetingPersonalized] = useState(true);
  const [greetingDrafts, setGreetingDrafts] = useState<Record<string, string>>({});
  const [aiDraftBusyChatId, setAiDraftBusyChatId] = useState<string | null>(null);

  const settings = props.state.settings;
  const selectedContactsCount = useMemo(
    () => props.state.selectedChats.filter((c) => c.kind === 'contact').length,
    [props.state.selectedChats],
  );
  const selectedGroupsCount = useMemo(
    () => props.state.selectedChats.filter((c) => c.kind === 'group').length,
    [props.state.selectedChats],
  );
  const enabledChatsCount = useMemo(
    () => props.state.selectedChats.filter((c) => c.enabled).length,
    [props.state.selectedChats],
  );
  const pendingApprovals = useMemo(
    () => props.approvals.filter((a) => a.status === 'pending'),
    [props.approvals],
  );
  const scheduledGreetingsCount = useMemo(
    () => props.greetingSchedule.entries.filter((e) => e.state === 'scheduled').length,
    [props.greetingSchedule.entries],
  );
  const executionResultsByChatId = useMemo(() => {
    const map = new Map<string, GreetingRecipientExecutionResult>();
    for (const r of props.greetingExecutionResults ?? []) {
      map.set(r.chatId.toLowerCase(), r);
    }
    return map;
  }, [props.greetingExecutionResults]);

  // Discover real contacts & groups using Phase 03.2 whatsappDiscovery.ts
  const discoveryCandidates = useMemo(() => {
    const q = chatQuery.trim();
    const chatResults = searchWhatsAppConversations(q, [...props.threads], {
      filter: 'all',
      excludedChats: props.excludedChats,
    });
    const contactResults = q
      ? discoverWhatsAppContacts(q, [...props.contacts], [...props.threads], {
          excludedChats: props.excludedChats,
        }).matches
      : [];

    const byId = new Map<string, WaDiscoveredContact>();
    for (const c of [...chatResults.conversations, ...contactResults]) {
      const stableId = (c.threadId || c.canonicalPhoneDigits || c.id || '').trim();
      if (!stableId || /\s/.test(stableId)) continue;
      if (!byId.has(stableId.toLowerCase())) {
        byId.set(stableId.toLowerCase(), c);
      }
    }
    return [...byId.values()].slice(0, 20);
  }, [chatQuery, props.threads, props.contacts, props.excludedChats]);

  // Duplicate name detector for honest disambiguation UI
  const duplicateNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of discoveryCandidates) {
      const key = c.name.trim().toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [discoveryCandidates]);

  const statusInfo = STATUS_META[props.runtimeStatus];

  const handleToggleMaster = () => {
    setFeedback(null);
    if (settings.masterEnabled) {
      props.onDisableGlobal();
      setFeedback({
        kind: 'ok',
        text: 'Friend Mode switched OFF. Pending operations invalidated (already-dispatched intents cannot be recalled).',
      });
    } else {
      const res = props.onEnableGlobal();
      if (!res.ok) {
        setFeedback({ kind: 'err', text: res.reason || 'Could not enable Friend Mode.' });
      } else {
        setFeedback({
          kind: 'ok',
          text: 'Friend Mode ACTIVE. Only explicitly enabled contacts & groups qualify.',
        });
      }
    }
  };

  const handleAddCandidate = (c: WaDiscoveredContact) => {
    const stableId = (c.threadId || c.canonicalPhoneDigits || c.id || '').trim();
    const res = props.onAddChat({
      chatId: stableId,
      kind: c.kind === 'group' ? 'group' : 'contact',
      displayName: c.name,
      phone: c.phone || undefined,
      enabled: false,
    });
    if (res.ok) {
      setFeedback({
        kind: 'ok',
        text: `Added "${c.name}" (starts OFF — toggle individually when ready).`,
      });
    } else {
      setFeedback({ kind: 'err', text: res.reason || 'Unable to add chat.' });
    }
  };

  return (
    <div
      data-testid="wa-friend-mode-sheet"
      className="rounded-xl bg-[#111b21] border border-[#2a3942] overflow-hidden text-[#e9edef]"
    >
      {/* ── Header & Master Controls ─────────────────────────────────────── */}
      <div className="p-3.5 bg-[#202c33] border-b border-[#2a3942] space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#0b141a] border border-[#22d3ee]/45 text-[#22d3ee] flex items-center justify-center shrink-0">
              <Bot className="w-4.5 h-4.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-xs font-bold tracking-wider text-[#22d3ee]">
                JARVIS AI FRIEND MODE
              </h2>
              <p className="text-[11px] text-[#8696a0] leading-snug mt-0.5">
                Controlled Hindi, Hinglish &amp; English replies for explicitly selected chats only.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={settings.masterEnabled}
            data-testid="fm-master-switch"
            onClick={handleToggleMaster}
            className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-colors cursor-pointer shrink-0 ${
              settings.masterEnabled
                ? 'bg-[#00a884] text-[#0b141a] border-[#25d366]'
                : 'bg-[#0b141a] text-[#8696a0] border-[#2a3942] hover:text-[#e9edef]'
            }`}
          >
            {settings.masterEnabled ? 'MASTER ON' : 'MASTER OFF'}
          </button>
        </div>

        {/* Status badge & live counters */}
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="fm-runtime-status"
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${statusInfo.badgeClass}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${statusInfo.dotClass}`} aria-hidden="true" />
            {statusInfo.label}
          </span>
          <span className="text-[10px] text-[#8696a0]">
            Contacts: <strong className="text-[#e9edef]">{selectedContactsCount}</strong>
          </span>
          <span className="text-[10px] text-[#8696a0]">
            Groups: <strong className="text-[#e9edef]">{selectedGroupsCount}</strong>
          </span>
          <span className="text-[10px] text-[#8696a0]">
            Active: <strong className="text-[#e9edef]">{props.activeConversationCount}</strong>
          </span>
          <span className="text-[10px] text-[#8696a0]">
            Approvals: <strong className="text-[#22d3ee]">{pendingApprovals.length}</strong>
          </span>
          <span className="text-[10px] text-[#8696a0]">
            Greetings: <strong className="text-[#e9edef]">{scheduledGreetingsCount}</strong>
          </span>
        </div>

        {/* Pause / Resume & Prominent Emergency Stop */}
        <div className="flex flex-wrap gap-2">
          {!settings.emergencyStopActive ? (
            <button
              type="button"
              data-testid="fm-emergency-stop-btn"
              onClick={() => {
                props.onTriggerEmergencyStop();
                setFeedback({
                  kind: 'err',
                  text: 'Emergency Stop activated. All pending work invalidated. Already-dispatched Android intents cannot be recalled.',
                });
              }}
              className="flex-1 min-w-[140px] py-2 px-3 rounded-lg bg-red-600/90 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
              EMERGENCY STOP
            </button>
          ) : (
            <button
              type="button"
              data-testid="fm-emergency-resume-btn"
              onClick={() => {
                props.onResumeFromEmergencyStop();
                setFeedback({
                  kind: 'ok',
                  text: 'Emergency Stop cleared. Master Switch stays OFF until you explicitly enable it again.',
                });
              }}
              className="flex-1 min-w-[140px] py-2 px-3 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-200 hover:bg-amber-500/30 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Clear Emergency Stop (Keep OFF)
            </button>
          )}

          {settings.paused ? (
            <button
              type="button"
              data-testid="fm-resume-btn"
              onClick={() => {
                props.onResumeFromPause();
                setFeedback({ kind: 'ok', text: 'Friend Mode unpaused.' });
              }}
              disabled={settings.emergencyStopActive}
              className="py-2 px-3 rounded-lg bg-[#0b141a] border border-[#22d3ee]/40 text-[#22d3ee] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              Resume
            </button>
          ) : (
            <button
              type="button"
              data-testid="fm-pause-btn"
              onClick={() => {
                props.onPauseGlobal();
                setFeedback({ kind: 'ok', text: 'Friend Mode paused safely.' });
              }}
              disabled={settings.emergencyStopActive}
              className="py-2 px-3 rounded-lg bg-[#0b141a] border border-[#2a3942] text-[#e9edef] hover:border-[#8696a0] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Pause className="w-3.5 h-3.5" aria-hidden="true" />
              Pause
            </button>
          )}
        </div>

        <p className="text-[10px] text-[#8696a0] leading-snug">
          Safety note: Stopping or pausing invalidates queued replies immediately, but already-dispatched Android WhatsApp intents cannot be recalled.
        </p>

        {(feedback || props.statusBanner) && (
          <div
            data-testid="fm-feedback-banner"
            className={`rounded-lg px-2.5 py-2 text-[11px] border ${
              feedback?.kind === 'err'
                ? 'bg-red-500/10 border-red-500/40 text-red-200'
                : 'bg-[#0b141a] border-[#22d3ee]/35 text-[#e9edef]'
            }`}
          >
            {feedback?.text || props.statusBanner}
          </div>
        )}
      </div>

      {/* ── Sub-navigation Tabs ──────────────────────────────────────────── */}
      <div
        role="tablist"
        aria-label="Friend Mode sections"
        className="flex overflow-x-auto gap-1 p-1.5 bg-[#0b141a] border-b border-[#2a3942]"
      >
        {(
          [
            { id: 'overview', label: 'Overview', icon: Settings2 },
            { id: 'chats', label: `Chats (${props.state.selectedChats.length})`, icon: Users },
            { id: 'approvals', label: `Approvals (${pendingApprovals.length})`, icon: UserCheck },
            { id: 'newyear', label: 'New Year 2027', icon: CalendarClock },
            { id: 'log', label: 'Activity Log', icon: ClipboardList },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`fm-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#22d3ee] text-[#0b141a]'
                  : 'text-[#8696a0] hover:text-[#e9edef] hover:bg-[#202c33]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ── Tab Panels ───────────────────────────────────────────────────── */}
      <div className="p-3 space-y-3 max-h-[540px] overflow-y-auto">
        {activeTab === 'overview' && (
          <div data-testid="fm-panel-overview" className="space-y-3">
            <div className="rounded-lg bg-[#202c33] p-3 space-y-2.5">
              <h3 className="text-xs font-semibold text-[#e9edef] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#22d3ee]" aria-hidden="true" />
                Default AI Style &amp; Language
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[10px] text-[#8696a0] block">Personality</span>
                  <select
                    data-testid="fm-default-personality"
                    value={settings.defaultPersonality ?? 'funny'}
                    onChange={(e) =>
                      props.onSetGlobalDefaults({
                        defaultPersonality: e.target.value as FriendModePersonality,
                      })
                    }
                    className="w-full rounded-lg bg-[#0b141a] border border-[#2a3942] px-2 py-1.5 text-xs text-[#e9edef]"
                  >
                    <option value="funny">Friendly + Funny</option>
                    <option value="friendly">Warm &amp; Friendly</option>
                    <option value="playful">Playful Banter</option>
                    <option value="calm">Calm &amp; Supportive</option>
                    <option value="balanced">Balanced</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-[#8696a0] block">Language</span>
                  <select
                    data-testid="fm-default-language"
                    value={settings.defaultLanguage ?? 'auto'}
                    onChange={(e) =>
                      props.onSetGlobalDefaults({
                        defaultLanguage: e.target.value as FriendModeLanguagePreference,
                      })
                    }
                    className="w-full rounded-lg bg-[#0b141a] border border-[#2a3942] px-2 py-1.5 text-xs text-[#e9edef]"
                  >
                    <option value="auto">Auto (Match Sender)</option>
                    <option value="hinglish">Hinglish</option>
                    <option value="hindi">Hindi</option>
                    <option value="english">English</option>
                  </select>
                </label>
              </div>
              <label className="flex items-center justify-between gap-2 pt-1 cursor-pointer">
                <div>
                  <span className="text-xs text-[#e9edef] block">
                    Global Casual Slang / Profanity Permission
                  </span>
                  <span className="text-[10px] text-[#8696a0] block">
                    Default OFF. Hate speech, threats, harassment &amp; slurs stay permanently blocked.
                  </span>
                </div>
                <input
                  type="checkbox"
                  data-testid="fm-global-profanity-toggle"
                  checked={settings.vulgarLanguageAllowed}
                  onChange={(e) => props.onSetGlobalProfanity(e.target.checked)}
                  className="accent-[#22d3ee] w-4 h-4 shrink-0"
                />
              </label>
            </div>

            <div data-testid="fm-android-readiness-panel" className="rounded-lg bg-[#202c33] p-3 space-y-2 text-[11px] text-[#8696a0]">
              <h3 className="text-xs font-semibold text-[#e9edef]">Android &amp; Background Readiness</h3>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px]">
                <span>
                  Runtime:{' '}
                  <strong className="text-[#e9edef]">
                    {props.androidCapabilities.isNativeAndroid ? 'Android APK' : 'Web Preview'}
                  </strong>
                </span>
                <span>
                  WhatsApp:{' '}
                  <strong className={props.androidCapabilities.whatsappInstalled ? 'text-[#25d366]' : 'text-amber-300'}>
                    {props.androidCapabilities.whatsappInstalled ? 'Installed' : 'Not detected'}
                  </strong>
                </span>
                <span>
                  Notif Access:{' '}
                  <strong className={props.androidCapabilities.notificationAccessEnabled ? 'text-[#25d366]' : 'text-amber-300'}>
                    {props.androidCapabilities.notificationAccessEnabled ? 'Enabled' : 'Disabled'}
                  </strong>
                </span>
                <span>
                  Accessibility:{' '}
                  <strong className={props.androidCapabilities.accessibilityEnabled ? 'text-[#25d366]' : 'text-amber-300'}>
                    {props.androidCapabilities.accessibilityEnabled ? 'Enabled' : 'Disabled'}
                  </strong>
                </span>
                <span>
                  Screen Lock:{' '}
                  <strong className={props.androidCapabilities.deviceLocked ? 'text-amber-300' : 'text-[#25d366]'}>
                    {props.androidCapabilities.deviceLocked ? 'Locked' : 'Unlocked'}
                  </strong>
                </span>
                <span>
                  Exact Alarm:{' '}
                  <strong className={props.exactAlarmPermitted ? 'text-[#25d366]' : 'text-amber-300'}>
                    {props.exactAlarmPermitted ? 'Permitted' : 'Not permitted'}
                  </strong>
                </span>
                <span>
                  Enabled Chats:{' '}
                  <strong className="text-[#e9edef]">{enabledChatsCount} / {props.state.selectedChats.length}</strong>
                </span>
                <span>
                  Next Greeting:{' '}
                  <strong className={props.greetingSchedule.armed ? 'text-[#22d3ee]' : 'text-[#8696a0]'}>
                    {props.greetingSchedule.armed && scheduledGreetingsCount > 0
                      ? `2027-01-01 00:00 IST (${scheduledGreetingsCount})`
                      : 'Unarmed'}
                  </strong>
                </span>
              </div>
              <div className="pt-1 space-y-1 text-[10px]">
                <p>• Reply Priority: Path A (Android RemoteInput) → Path B only when unlocked &amp; explicitly allowed.</p>
                <p>• High-stakes messages (medical, bereavement, money, legal, distress) always defer to Owner Approval.</p>
                <p>• Delivery Honesty: RemoteInput acceptance is reported as <em>DELIVERY_UNVERIFIED</em>.</p>
              </div>
              <div className="flex flex-wrap gap-2 pt-1.5">
                <button
                  type="button"
                  data-testid="fm-overview-clear-approvals-btn"
                  disabled={pendingApprovals.length === 0}
                  onClick={() => {
                    props.onClearPendingApprovals();
                    setFeedback({ kind: 'ok', text: 'Cleared all pending approval items.' });
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0b141a] border border-[#2a3942] text-[#e9edef] text-[10px] font-semibold cursor-pointer disabled:opacity-40"
                >
                  Clear Pending Approvals ({pendingApprovals.length})
                </button>
                <button
                  type="button"
                  data-testid="fm-overview-cancel-ny-btn"
                  disabled={!props.greetingSchedule.armed && props.greetingSchedule.entries.length === 0}
                  onClick={() => {
                    props.onCancelAllGreetings();
                    setFeedback({ kind: 'ok', text: 'Cancelled New Year 2027 schedule and disarmed alarm.' });
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0b141a] border border-red-500/40 text-red-300 text-[10px] font-semibold cursor-pointer disabled:opacity-40"
                >
                  Cancel New Year Schedule
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'chats' && (
          <div data-testid="fm-panel-chats" className="space-y-3">
            {/* Search & Add from real WhatsApp discovery */}
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8696a0] absolute left-2.5 top-2.5" aria-hidden="true" />
                <input
                  type="text"
                  data-testid="fm-chat-search"
                  value={chatQuery}
                  onChange={(e) => setChatQuery(e.target.value)}
                  placeholder="Search contacts or WhatsApp groups..."
                  className="w-full rounded-lg bg-[#0b141a] border border-[#2a3942] pl-8 pr-3 py-2 text-xs text-[#e9edef] placeholder:text-[#8696a0]"
                />
              </div>

              {discoveryCandidates.length > 0 && (
                <div className="rounded-lg bg-[#0b141a] border border-[#2a3942] divide-y divide-[#202c33] max-h-44 overflow-y-auto">
                  {discoveryCandidates.map((c) => {
                    const stableId = (c.threadId || c.canonicalPhoneDigits || c.id || '').trim();
                    const alreadyAdded = props.state.selectedChats.some(
                      (s) => s.chatId.toLowerCase() === stableId.toLowerCase(),
                    );
                    const hasDuplicate = (duplicateNames.get(c.name.trim().toLowerCase()) ?? 0) > 1;
                    return (
                      <div key={stableId} className="px-2.5 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-medium text-[#e9edef] truncate">{c.name}</span>
                            <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-[#202c33] text-[#8696a0]">
                              {c.kind === 'group' ? 'Group' : 'Contact'}
                            </span>
                            {hasDuplicate && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                                Duplicate name
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-[#8696a0] block truncate">
                            {c.phone ? `${c.phone} · ` : ''}ID: {stableId}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={alreadyAdded}
                          onClick={() => handleAddCandidate(c)}
                          className="px-2 py-1 rounded-md bg-[#22d3ee]/15 border border-[#22d3ee]/40 text-[#22d3ee] text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                        >
                          <Plus className="w-3 h-3" aria-hidden="true" />
                          {alreadyAdded ? 'Added' : 'Add'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Selected Whitelist */}
            <div className="space-y-2">
              <h3 className="text-[11px] font-semibold text-[#8696a0] uppercase tracking-wider">
                Selected Chats ({props.state.selectedChats.length})
              </h3>
              {props.state.selectedChats.length === 0 ? (
                <div className="rounded-lg bg-[#202c33] p-4 text-center text-xs text-[#8696a0]">
                  No contacts or groups selected yet. Friend Mode never replies to unselected chats.
                </div>
              ) : (
                props.state.selectedChats.map((chat) => {
                  const profanityEval = evaluateProfanityPrecedence({
                    emergencyStopActive: settings.emergencyStopActive,
                    globalFriendModeEnabled: settings.masterEnabled,
                    chatEnabled: chat.enabled,
                    privacyShieldBlocked: false,
                    chatKind: chat.kind,
                    chatOverride: chat.profanityOverride,
                    globalVulgarLanguageAllowed: settings.vulgarLanguageAllowed,
                  });
                  const greetingEntry = props.greetingSchedule.entries.find(
                    (e) => e.chatId.toLowerCase() === chat.chatId.toLowerCase(),
                  );
                  const profanityLabel =
                    chat.profanityOverride === 'inherit'
                      ? `Inherited ${settings.vulgarLanguageAllowed ? 'ON' : 'OFF'}`
                      : `Override ${chat.profanityOverride.toUpperCase()}`;
                  return (
                  <div
                    key={chat.chatId}
                    data-testid={`fm-selected-chat-${chat.chatId}`}
                    className="rounded-lg bg-[#202c33] p-2.5 space-y-2 border border-[#2a3942]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-[#e9edef] truncate">
                            {chat.displayName}
                          </span>
                          <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-[#0b141a] text-[#22d3ee]">
                            {chat.kind}
                          </span>
                          <span
                            data-testid={`fm-profanity-badge-${chat.chatId}`}
                            className={`text-[9px] px-1.5 py-0.5 rounded border ${
                              profanityEval.casualProfanityAllowed
                                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                                : 'bg-[#0b141a] border-[#2a3942] text-[#8696a0]'
                            }`}
                          >
                            Slang: {profanityLabel}
                          </span>
                          {greetingEntry && greetingEntry.state !== 'cancelled' && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#00a884]/15 border border-[#00a884]/40 text-[#25d366]">
                              NY2027: {greetingEntry.state === 'scheduled' ? 'Scheduled' : greetingEntry.state}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-[#8696a0] block truncate">
                          {chat.phone ? `${chat.phone} · ` : ''}ID: {chat.chatId}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => props.onUpdateChat(chat.chatId, { enabled: !chat.enabled })}
                          className={`px-2 py-1 rounded-md text-[10px] font-bold cursor-pointer ${
                            chat.enabled
                              ? 'bg-[#00a884] text-[#0b141a]'
                              : 'bg-[#0b141a] text-[#8696a0] border border-[#2a3942]'
                          }`}
                        >
                          {chat.enabled ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${chat.displayName}`}
                          onClick={() => props.onRemoveChat(chat.chatId)}
                          className="p-1.5 rounded-md text-[#8696a0] hover:text-red-300 hover:bg-[#0b141a] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px]">
                      <label className="space-y-0.5">
                        <span className="text-[#8696a0] block">Profanity</span>
                        <select
                          value={chat.profanityOverride}
                          onChange={(e) =>
                            props.onUpdateChat(chat.chatId, {
                              profanityOverride: e.target.value as ChatPermissionOverride,
                            })
                          }
                          className="w-full rounded bg-[#0b141a] border border-[#2a3942] px-1.5 py-1 text-[#e9edef]"
                        >
                          <option value="inherit">Inherit</option>
                          <option value="off">OFF</option>
                          <option value="on">ON</option>
                        </select>
                      </label>

                      <label className="space-y-0.5">
                        <span className="text-[#8696a0] block">Style</span>
                        <select
                          value={chat.personality ?? ''}
                          onChange={(e) =>
                            props.onUpdateChat(chat.chatId, {
                              personality: (e.target.value || undefined) as FriendModePersonality | undefined,
                            })
                          }
                          className="w-full rounded bg-[#0b141a] border border-[#2a3942] px-1.5 py-1 text-[#e9edef]"
                        >
                          <option value="">Default</option>
                          <option value="funny">Funny</option>
                          <option value="friendly">Friendly</option>
                          <option value="playful">Playful</option>
                          <option value="calm">Calm</option>
                          <option value="balanced">Balanced</option>
                        </select>
                      </label>

                      <label className="space-y-0.5">
                        <span className="text-[#8696a0] block">Language</span>
                        <select
                          value={chat.languagePreference ?? 'auto'}
                          onChange={(e) =>
                            props.onUpdateChat(chat.chatId, {
                              languagePreference: e.target.value as FriendModeLanguagePreference,
                            })
                          }
                          className="w-full rounded bg-[#0b141a] border border-[#2a3942] px-1.5 py-1 text-[#e9edef]"
                        >
                          <option value="auto">Auto</option>
                          <option value="hinglish">Hinglish</option>
                          <option value="hindi">Hindi</option>
                          <option value="english">English</option>
                        </select>
                      </label>

                      <label className="space-y-0.5">
                        <span className="text-[#8696a0] block">Behavior</span>
                        <select
                          value={chat.replyBehavior ?? 'auto_ordinary'}
                          onChange={(e) =>
                            props.onUpdateChat(chat.chatId, {
                              replyBehavior: e.target.value as FriendModeReplyBehavior,
                            })
                          }
                          className="w-full rounded bg-[#0b141a] border border-[#2a3942] px-1.5 py-1 text-[#e9edef]"
                        >
                          <option value="auto_ordinary">Auto (Ordinary)</option>
                          <option value="always_owner_approval">Always Approve</option>
                        </select>
                      </label>
                    </div>

                    {chat.kind === 'group' && (
                      <>
                        <label className="flex items-center justify-between gap-2 text-[10px] text-[#8696a0] pt-1">
                          <span>
                            Group Fun Mode
                            <span className="block text-[9px]">Only playful messages; sampled replies prevent flooding.</span>
                          </span>
                          <input
                            type="checkbox"
                            aria-label={`Enable Fun Mode for ${chat.displayName}`}
                            checked={chat.funModeEnabled === true}
                            onChange={(e) =>
                              props.onUpdateChat(chat.chatId, { funModeEnabled: e.target.checked })
                            }
                            className="accent-[#22d3ee] w-4 h-4 shrink-0"
                          />
                        </label>
                        <label className="flex items-center justify-between gap-2 text-[10px] text-[#8696a0] pt-1">
                          <span>Group hourly reply limit (1–20)</span>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={chat.customRateLimitPerHour ?? settings.rateLimits.maxRepliesPerWindow}
                            onChange={(e) =>
                              props.onUpdateChat(chat.chatId, {
                                customRateLimitPerHour: Math.max(1, Math.min(20, Number(e.target.value) || 5)),
                              })
                            }
                            className="w-16 rounded bg-[#0b141a] border border-[#2a3942] px-1.5 py-0.5 text-[#e9edef] text-right"
                          />
                        </label>
                      </>
                    )}
                  </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {activeTab === 'approvals' && (
          <div data-testid="fm-panel-approvals" className="space-y-2.5">
            {pendingApprovals.length > 0 && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-[#8696a0] uppercase font-semibold">
                  {pendingApprovals.length} pending approval{pendingApprovals.length === 1 ? '' : 's'}
                </span>
                <button
                  type="button"
                  data-testid="fm-clear-all-approvals-btn"
                  onClick={() => {
                    props.onClearPendingApprovals();
                    setFeedback({ kind: 'ok', text: 'Cleared all pending approval items.' });
                  }}
                  className="px-2.5 py-1 rounded-md bg-[#0b141a] border border-red-500/40 text-red-300 text-[10px] font-semibold cursor-pointer"
                >
                  Clear All Pending
                </button>
              </div>
            )}
            {pendingApprovals.length === 0 ? (
              <div className="rounded-lg bg-[#202c33] p-4 text-center text-xs text-[#8696a0]">
                No pending approvals. Serious, sensitive, or ambiguous messages will appear here before sending.
              </div>
            ) : (
              pendingApprovals.map((item) => {
                const draftVal = draftEdits[item.id] ?? item.suggestedReply;
                return (
                  <div
                    key={item.id}
                    data-testid={`fm-approval-${item.id}`}
                    className="rounded-lg bg-[#202c33] border border-[#22d3ee]/35 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[#e9edef]">{item.senderName}</p>
                        <p className="text-[10px] text-[#22d3ee] uppercase">{item.category.replace(/_/g, ' ')}</p>
                      </div>
                      <span className="text-[10px] text-[#8696a0]">{formatTimeShort(item.createdAtMs)}</span>
                    </div>
                    <p className="text-[11px] text-[#8696a0]">{item.reason}</p>
                    <div className="rounded bg-[#0b141a] px-2.5 py-1.5 text-[11px] text-[#e9edef]">
                      {item.incomingSnippet}
                    </div>
                    <textarea
                      rows={2}
                      value={draftVal}
                      onChange={(e) =>
                        setDraftEdits((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      className="w-full rounded-lg bg-[#0b141a] border border-[#2a3942] px-2.5 py-1.5 text-xs text-[#e9edef]"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => props.onApproveItem(item.id, draftVal)}
                        className="flex-1 py-1.5 px-2.5 rounded-lg bg-[#00a884] text-[#0b141a] text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Approve &amp; Send
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          props.onEditApproval(item.id, draftVal);
                          setFeedback({ kind: 'ok', text: 'Updated draft reply.' });
                        }}
                        className="py-1.5 px-2.5 rounded-lg bg-[#0b141a] border border-[#2a3942] text-[#e9edef] text-[11px] cursor-pointer"
                      >
                        Save Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onDismissApproval(item.id)}
                        className="py-1.5 px-2.5 rounded-lg bg-[#0b141a] border border-red-500/40 text-red-300 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        Dismiss
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {activeTab === 'newyear' && (
          <div data-testid="fm-panel-newyear" className="space-y-3">
            <div className="rounded-lg bg-[#202c33] p-3 space-y-2 border border-[#22d3ee]/30">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-[#e9edef] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#22d3ee]" aria-hidden="true" />
                    New Year 2027 — Asia/Kolkata (IST)
                  </h3>
                  <p className="text-[10px] text-[#8696a0] mt-0.5">
                    Target: <strong>2027-01-01 12:00 AM IST</strong> ({NEW_YEAR_2027_ISO} · {NEW_YEAR_2027_TIMEZONE})
                  </p>
                </div>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                    props.greetingSchedule.armed
                      ? 'bg-[#00a884]/15 border-[#00a884]/40 text-[#25d366]'
                      : 'bg-[#0b141a] border-[#2a3942] text-[#8696a0]'
                  }`}
                >
                  {props.greetingSchedule.armed ? 'ARMED' : 'UNARMED'}
                </span>
              </div>

              {!props.exactAlarmPermitted && (
                <div className="rounded-lg bg-amber-500/10 border border-amber-500/35 px-2.5 py-2 text-[10px] text-amber-200 flex items-start justify-between gap-2">
                  <div className="flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      {props.isNativeRuntime
                        ? 'Exact alarm permission is not enabled on Android. Enable it to schedule midnight triggers.'
                        : 'Running in web preview: exact Android alarms cannot be armed until installed as Android APK.'}
                    </span>
                  </div>
                  {props.isNativeRuntime && (
                    <button
                      type="button"
                      onClick={() => openNativeExactAlarmSettings()}
                      className="underline font-semibold shrink-0 cursor-pointer"
                    >
                      Settings
                    </button>
                  )}
                </div>
              )}

              <div className="rounded-lg bg-[#0b141a] border border-[#2a3942] px-2.5 py-2 text-[10px] text-[#8696a0] space-y-1">
                <p className="text-[#e9edef] font-semibold">Android Dispatch Readiness</p>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                  <span>
                    WhatsApp:{' '}
                    <strong className={props.androidCapabilities.whatsappInstalled ? 'text-[#25d366]' : 'text-amber-300'}>
                      {props.androidCapabilities.whatsappInstalled ? 'OK' : 'Missing/Web'}
                    </strong>
                  </span>
                  <span>
                    RemoteInput:{' '}
                    <strong className={props.androidCapabilities.notificationAccessEnabled ? 'text-[#22d3ee]' : 'text-amber-300'}>
                      {props.androidCapabilities.notificationAccessEnabled ? 'Requires active chat notif' : 'Off'}
                    </strong>
                  </span>
                  <span>
                    Screen:{' '}
                    <strong className={props.androidCapabilities.deviceLocked ? 'text-amber-300' : 'text-[#25d366]'}>
                      {props.androidCapabilities.deviceLocked ? 'Locked' : 'Unlocked'}
                    </strong>
                  </span>
                  <span>
                    Accessibility:{' '}
                    <strong className={props.androidCapabilities.accessibilityEnabled ? 'text-[#25d366]' : 'text-[#8696a0]'}>
                      {props.androidCapabilities.accessibilityEnabled ? 'Enabled' : 'Off'}
                    </strong>
                  </span>
                </div>
                <p className="leading-snug">
                  Android cannot create a silent midnight RemoteInput handle without an active WhatsApp notification. Unsendable recipients stay queued honestly as <em>WAITING_FOR_NOTIFICATION_ACTION</em> or <em>WAITING_FOR_UNLOCK</em>.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px]">
                <label className="flex items-center gap-1.5">
                  <span className="text-[#8696a0]">Language:</span>
                  <select
                    value={greetingLang}
                    onChange={(e) => setGreetingLang(e.target.value as 'hindi' | 'hinglish' | 'english')}
                    className="rounded bg-[#0b141a] border border-[#2a3942] px-2 py-1 text-[#e9edef]"
                  >
                    <option value="hinglish">Hinglish</option>
                    <option value="hindi">Hindi</option>
                    <option value="english">English</option>
                  </select>
                </label>
                <label className="flex items-center gap-1.5">
                  <span className="text-[#8696a0]">Style:</span>
                  <select
                    data-testid="fm-ny-style-select"
                    value={greetingStyle}
                    onChange={(e) => setGreetingStyle(e.target.value as 'friendly' | 'personal' | 'funny')}
                    className="rounded bg-[#0b141a] border border-[#2a3942] px-2 py-1 text-[#e9edef]"
                  >
                    <option value="friendly">Friendly</option>
                    <option value="personal">Personal</option>
                    <option value="funny">Funny</option>
                  </select>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={greetingPersonalized}
                    onChange={(e) => setGreetingPersonalized(e.target.checked)}
                    className="accent-[#22d3ee]"
                  />
                  <span className="text-[#e9edef]">Personalize</span>
                </label>
              </div>
            </div>

            {/* Add recipients from enabled selected chats */}
            <div className="space-y-2">
              <h4 className="text-[10px] font-semibold uppercase tracking-wider text-[#8696a0]">
                Prepare Greeting Drafts (Enabled Selected Chats Only)
              </h4>
              {props.state.selectedChats.filter((c) => c.enabled).length === 0 ? (
                <div className="rounded-lg bg-[#202c33] p-3 text-xs text-[#8696a0]">
                  Enable at least one contact or group in the Chats tab first.
                </div>
              ) : (
                props.state.selectedChats
                  .filter((c) => c.enabled)
                  .map((chat) => {
                    const existingEntry = props.greetingSchedule.entries.find(
                      (e) => e.chatId.toLowerCase() === chat.chatId.toLowerCase(),
                    );
                    const execResult = executionResultsByChatId.get(chat.chatId.toLowerCase());
                    const defaultMsg = createDefaultGreetingMessage({
                      displayName: chat.displayName,
                      kind: chat.kind,
                      language: greetingLang,
                      personalized: greetingPersonalized,
                    });
                    const msgVal =
                      greetingDrafts[chat.chatId] ?? existingEntry?.messageTemplate ?? defaultMsg;
                    return (
                      <div key={chat.chatId} className="rounded-lg bg-[#202c33] p-2.5 space-y-2 border border-[#2a3942]">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="text-xs font-semibold text-[#e9edef] truncate">{chat.displayName}</span>
                            <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-[#0b141a] text-[#8696a0]">
                              {existingEntry?.state ?? 'idle'}
                            </span>
                            {execResult && (
                              <span
                                data-testid={`fm-ny-exec-status-${chat.chatId}`}
                                className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${getExecutionStatusBadge(execResult.status)}`}
                              >
                                {execResult.status.replace(/_/g, ' ')}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {existingEntry && existingEntry.state !== 'cancelled' && existingEntry.state !== 'delivered' && (
                              <button
                                type="button"
                                onClick={() => props.onCancelGreeting(chat.chatId)}
                                className="text-[10px] text-amber-300 hover:underline cursor-pointer"
                              >
                                Cancel
                              </button>
                            )}
                            {existingEntry && (
                              <button
                                type="button"
                                data-testid={`fm-ny-remove-${chat.chatId}`}
                                onClick={() => {
                                  props.onRemoveGreetingRecipient(chat.chatId);
                                  setFeedback({ kind: 'ok', text: `Removed "${chat.displayName}" from greeting list.` });
                                }}
                                className="text-[10px] text-red-300 hover:underline cursor-pointer"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>
                        {execResult && (
                          <div className="rounded bg-[#0b141a] px-2 py-1.5 text-[10px] text-[#8696a0] space-y-1">
                            <p>{execResult.message}</p>
                            {execResult.fallbackUrl && (
                              <a
                                href={execResult.fallbackUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[#22d3ee] underline font-semibold inline-block"
                              >
                                Continue in WhatsApp →
                              </a>
                            )}
                          </div>
                        )}
                        <textarea
                          rows={2}
                          value={msgVal}
                          onChange={(e) =>
                            setGreetingDrafts((prev) => ({ ...prev, [chat.chatId]: e.target.value }))
                          }
                          className="w-full rounded bg-[#0b141a] border border-[#2a3942] px-2 py-1.5 text-[11px] text-[#e9edef]"
                        />
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              props.onUpsertGreeting(chat, msgVal, true);
                              setFeedback({
                                kind: 'ok',
                                text: `Confirmed greeting draft for "${chat.displayName}".`,
                              });
                            }}
                            className="px-2.5 py-1 rounded bg-[#0b141a] border border-[#22d3ee]/40 text-[#22d3ee] text-[10px] font-semibold cursor-pointer"
                          >
                            {existingEntry?.recipientConfirmed ? 'Update Confirmed Draft' : 'Confirm Recipient & Draft'}
                          </button>
                          <button
                            type="button"
                            data-testid={`fm-ny-ai-draft-${chat.chatId}`}
                            disabled={aiDraftBusyChatId === chat.chatId}
                            onClick={async () => {
                              setAiDraftBusyChatId(chat.chatId);
                              try {
                                const res = await props.onGenerateAiGreetingDraft(chat, greetingLang, greetingStyle);
                                setGreetingDrafts((prev) => ({ ...prev, [chat.chatId]: res.text }));
                                setFeedback({
                                  kind: res.ok ? 'ok' : 'err',
                                  text: res.message,
                                });
                              } finally {
                                setAiDraftBusyChatId(null);
                              }
                            }}
                            className="px-2.5 py-1 rounded bg-[#0b141a] border border-[#2a3942] text-[#e9edef] text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <Sparkles className="w-3 h-3 text-[#22d3ee]" aria-hidden="true" />
                            {aiDraftBusyChatId === chat.chatId ? 'Drafting...' : 'AI Draft'}
                          </button>
                        </div>
                      </div>
                    );
                  })
              )}
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                data-testid="fm-confirm-ny-schedule-btn"
                onClick={() => {
                  const res = props.onConfirmGreetingSchedule();
                  if (!res.ok) {
                    setFeedback({ kind: 'err', text: res.reason || 'Could not confirm greeting schedule.' });
                  } else {
                    setFeedback({
                      kind: 'ok',
                      text: 'New Year 2027 preview confirmed and scheduled in local state.',
                    });
                  }
                }}
                className="flex-1 min-w-[140px] py-2 px-3 rounded-lg bg-[#00a884] text-[#0b141a] text-xs font-bold cursor-pointer"
              >
                Confirm Preview &amp; Arm
              </button>
              <button
                type="button"
                data-testid="fm-schedule-alarm-btn"
                onClick={() => {
                  const res = props.onScheduleGreetingAlarm();
                  setFeedback({
                    kind: res.scheduled ? 'ok' : 'err',
                    text: res.reason,
                  });
                }}
                className="py-2 px-3 rounded-lg bg-[#0b141a] border border-[#22d3ee]/40 text-[#22d3ee] text-xs font-semibold cursor-pointer"
              >
                Schedule Android Alarm
              </button>
              <button
                type="button"
                data-testid="fm-ny-run-manual-btn"
                onClick={() => {
                  props.onRunGreetingNowManual();
                  setFeedback({
                    kind: 'ok',
                    text: 'Evaluated live Android dispatch capabilities for pending greeting recipients.',
                  });
                }}
                className="py-2 px-3 rounded-lg bg-[#0b141a] border border-[#2a3942] text-[#e9edef] text-xs font-semibold cursor-pointer"
              >
                Run / Continue in WhatsApp
              </button>
              {props.greetingSchedule.nativeAlarmScheduled && (
                <button
                  type="button"
                  onClick={() => {
                    props.onCancelGreetingAlarm();
                    setFeedback({ kind: 'ok', text: 'Cancelled Android one-shot alarm.' });
                  }}
                  className="py-2 px-3 rounded-lg bg-[#0b141a] border border-red-500/40 text-red-300 text-xs font-semibold cursor-pointer"
                >
                  Cancel Alarm
                </button>
              )}
              {(props.greetingSchedule.armed || props.greetingSchedule.entries.length > 0) && (
                <button
                  type="button"
                  data-testid="fm-ny-cancel-all-btn"
                  onClick={() => {
                    props.onCancelAllGreetings();
                    setFeedback({ kind: 'ok', text: 'Cancelled all scheduled greetings and disarmed alarm.' });
                  }}
                  className="py-2 px-3 rounded-lg bg-[#0b141a] border border-red-500/40 text-red-300 text-xs font-semibold cursor-pointer"
                >
                  Cancel All Scheduled
                </button>
              )}
            </div>
          </div>
        )}

        {activeTab === 'log' && (
          <div data-testid="fm-panel-log" className="space-y-1.5">
            {props.state.activityLog.length === 0 ? (
              <div className="rounded-lg bg-[#202c33] p-4 text-center text-xs text-[#8696a0]">
                No Friend Mode activity recorded yet.
              </div>
            ) : (
              props.state.activityLog.map((entry: FriendModeActivityLog) => (
                <div key={entry.id} className="rounded-lg bg-[#202c33] px-2.5 py-2 border border-[#2a3942]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase text-[#22d3ee]">
                      {entry.action.replace(/_/g, ' ')}
                    </span>
                    <span className="text-[10px] text-[#8696a0]">{formatTimeShort(entry.timestampMs)}</span>
                  </div>
                  <p className="text-[11px] text-[#e9edef] mt-0.5 leading-snug">{entry.detail}</p>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
