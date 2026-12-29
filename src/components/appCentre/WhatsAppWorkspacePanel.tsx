import { useMemo, useRef, useState, type TouchEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CalendarClock,
  MessageSquare,
  Phone,
  PhoneCall,
  Video,
  X,
} from 'lucide-react';
import type {
  ContactProfile,
  JarvisContact,
  JarvisNotification,
  WhatsAppChatThread,
} from '../../types/jarvis';
import type { ScheduledWhatsAppMessage } from '../../utils/appCentre';
import { ActionExecutor } from '../../appAware/automation/actionExecutor';
import { HybridCommandRouter } from '../../appAware/automation/hybridRouter';
import { defaultScreenControlAdapter } from '../../appAware/automation/screenControlAdapter';
import type {
  ExecutionMode,
  PendingConfirmationAction,
} from '../../appAware/automation/types';
import { defaultSkillLibraryStore, type SkillLibraryStore } from '../../appAware/skills/skillStore';
import { WhatsAppCenterView } from '../WhatsAppCenterView';
import { WhatsAppScheduledSection } from '../WhatsAppScheduledSection';
import { AskJarvisBar, type AskJarvisFeedback } from './AskJarvisBar';

export type WhatsAppWorkspaceTab = 'chat' | 'scheduled' | 'calls';

const WHATSAPP_TABS: readonly { id: WhatsAppWorkspaceTab; label: string }[] = [
  { id: 'chat', label: 'Current Chat' },
  { id: 'scheduled', label: 'Scheduled Messages' },
  { id: 'calls', label: 'Calls' },
];

export const WHATSAPP_PACKAGE = 'com.whatsapp';

interface WhatsAppWorkspacePanelProps {
  contacts: JarvisContact[];
  threads: WhatsAppChatThread[];
  notifications: JarvisNotification[];
  offlineModeForced: boolean;
  initialSelectedContact?: JarvisContact | null;
  scheduledMessages: ScheduledWhatsAppMessage[];
  skillStore?: SkillLibraryStore;
  skillsVersion?: number;
  onSaveScheduledMessage: (msg: ScheduledWhatsAppMessage) => void;
  onCancelScheduledMessage: (id: string) => void;
  onSendScheduledNow: (msg: ScheduledWhatsAppMessage) => void;
  onSelectThread: (threadId: string) => void;
  onMarkNotificationRead: (id: string) => void;
  onReadNotificationsAloud: () => void;
  onOpenWhatsAppDirect: (
    label: string,
    url: string,
    profile?: ContactProfile | null,
    messageBody?: string,
  ) => void;
  onRequestExternalLaunch: (
    label: string,
    url: string,
    profile?: ContactProfile | null,
    messageBody?: string,
  ) => void;
  onPlacePhoneCall: (phone: string, profile?: ContactProfile | null) => void;
  onOpenWhatsAppCall: (phone: string, profile?: ContactProfile | null) => void;
  onOpenWhatsAppVideo: (phone: string, profile?: ContactProfile | null) => void;
  onSpeakFeedback: (text: string) => void;
}

/**
 * Tabbed / swipeable WhatsApp Workspace powered by HybridCommandRouter + ActionExecutor
 * with a centered, portaled Confirm/Cancel safety gate (never auto-sends silently).
 */
export function WhatsAppWorkspacePanel({
  contacts,
  threads,
  notifications,
  offlineModeForced,
  initialSelectedContact,
  scheduledMessages,
  skillStore = defaultSkillLibraryStore,
  skillsVersion = 0,
  onSaveScheduledMessage,
  onCancelScheduledMessage,
  onSendScheduledNow,
  onSelectThread,
  onMarkNotificationRead,
  onReadNotificationsAloud,
  onOpenWhatsAppDirect,
  onRequestExternalLaunch,
  onPlacePhoneCall,
  onOpenWhatsAppCall,
  onOpenWhatsAppVideo,
  onSpeakFeedback,
}: WhatsAppWorkspacePanelProps) {
  const [activeTab, setActiveTab] = useState<WhatsAppWorkspaceTab>('chat');
  const [askInput, setAskInput] = useState('');
  const [feedback, setFeedback] = useState<AskJarvisFeedback | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmationAction | null>(null);

  const router = useMemo(
    () => new HybridCommandRouter({ skillStore, screenControl: defaultScreenControlAdapter }),
    [skillStore],
  );
  const executor = useMemo(
    () => new ActionExecutor({ screenControl: defaultScreenControlAdapter }),
    [],
  );
  const liveBridgeAvailable = executor.isLiveBridgeAvailable();
  const [executionMode, setExecutionMode] = useState<ExecutionMode>(() =>
    liveBridgeAvailable ? 'LIVE' : 'DRY_RUN',
  );

  // Axis-locked horizontal touch swipe between Current Chat | Scheduled Messages | Calls
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, button, a')) {
      touchStartRef.current = null;
      return;
    }
    if (e.touches.length !== 1) return;
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
    const idx = WHATSAPP_TABS.findIndex((t) => t.id === activeTab);
    if (dx < 0 && idx < WHATSAPP_TABS.length - 1) {
      setActiveTab(WHATSAPP_TABS[idx + 1].id);
    } else if (dx > 0 && idx > 0) {
      setActiveTab(WHATSAPP_TABS[idx - 1].id);
    }
  };

  const handleAskJarvis = (rawCommand: string) => {
    const clean = rawCommand.trim();
    if (!clean) return;
    setAskInput('');
    void skillsVersion;

    const lower = clean.toLowerCase();
    // Friendly workspace tab switch hints when asking about schedule or calls
    if (/schedule|scheduled|later/i.test(lower) && !/\bdelete\b/i.test(lower)) {
      setActiveTab('scheduled');
    } else if (/\b(call history|calls tab|video call|voice call)\b/i.test(lower)) {
      setActiveTab('calls');
    }

    const routed = router.route({
      appId: WHATSAPP_PACKAGE,
      packageName: WHATSAPP_PACKAGE,
      inputText: clean,
      source: 'TEXT',
      history: [],
    });

    // BLOCKED actions (e.g., delete chat) stop immediately with zero execution
    if (routed.routeDecision === 'BLOCKED') {
      setFeedback({
        id: `fb_${Date.now()}`,
        commandText: clean,
        routeDecision: 'BLOCKED',
        message: routed.replyText,
      });
      onSpeakFeedback('That action is blocked for safety.');
      return;
    }

    // CONFIRM actions (e.g., send message) open the centered mobile-safe safety gate
    if (routed.routeDecision === 'NEEDS_CONFIRMATION' && routed.pendingAction) {
      setPendingConfirm(routed.pendingAction);
      setFeedback({
        id: `fb_${Date.now()}`,
        commandText: clean,
        routeDecision: 'NEEDS_CONFIRMATION',
        message: `Confirmation required before opening WhatsApp draft for "${routed.pendingAction.actionName}".`,
      });
      onSpeakFeedback(`Please confirm before I draft that WhatsApp action.`);
      return;
    }

    // SAFE skill-matched actions execute through ActionExecutor immediately
    if (
      (routed.routeDecision === 'FAST_INTENT' || routed.routeDecision === 'SKILL_DOC') &&
      routed.matchedSkillId &&
      routed.matchedActionId
    ) {
      const card = skillStore.getSkillById(routed.matchedSkillId);
      const action = card?.actions.find((a) => a.id === routed.matchedActionId);
      if (action && action.safetyLevel === 'SAFE') {
        const summary = executor.execute({
          appId: WHATSAPP_PACKAGE,
          action,
          inputText: clean,
          mode: executionMode,
          confirmedByUser: false,
        });
        setFeedback({
          id: `fb_${Date.now()}`,
          commandText: clean,
          routeDecision: routed.routeDecision,
          message: summary.summaryText,
          mode: summary.mode,
          steps: summary.steps,
          fallbackNeeded: summary.fallbackNeeded,
        });
        onSpeakFeedback(summary.summaryText);
        return;
      }
    }

    setFeedback({
      id: `fb_${Date.now()}`,
      commandText: clean,
      routeDecision: routed.routeDecision,
      message: routed.replyText,
    });
    onSpeakFeedback(routed.replyText);
  };

  const handleConfirmPending = () => {
    if (!pendingConfirm) return;
    const actionPending = pendingConfirm;
    setPendingConfirm(null);

    const card = skillStore.getSkillById(actionPending.skillId);
    const action = card?.actions.find((a) => a.id === actionPending.actionId);
    if (!action || action.safetyLevel === 'BLOCKED') {
      setFeedback({
        id: `fb_${Date.now()}`,
        commandText: actionPending.originalInputText || actionPending.actionName,
        routeDecision: 'BLOCKED',
        message: `Action "${actionPending.actionName}" is unavailable or blocked by safety policy.`,
      });
      return;
    }

    const summary = executor.execute({
      appId: WHATSAPP_PACKAGE,
      action,
      inputText: actionPending.originalInputText || actionPending.actionName,
      mode: executionMode,
      confirmedByUser: true,
    });

    setFeedback({
      id: `fb_${Date.now()}`,
      commandText: actionPending.originalInputText || actionPending.actionName,
      routeDecision: 'NEEDS_CONFIRMATION',
      message: `[Confirmed] ${summary.summaryText}`,
      mode: summary.mode,
      steps: summary.steps,
      fallbackNeeded: summary.fallbackNeeded,
    });
    onSpeakFeedback(summary.summaryText);
  };

  const handleCancelPending = () => {
    if (!pendingConfirm) return;
    const name = pendingConfirm.actionName;
    const orig = pendingConfirm.originalInputText || name;
    setPendingConfirm(null);
    setFeedback({
      id: `fb_${Date.now()}`,
      commandText: orig,
      routeDecision: 'NEEDS_CONFIRMATION',
      message: `[Cancelled] "${name}" was cancelled safely — zero steps executed.`,
    });
  };

  const waContacts = useMemo(
    () => contacts.filter((c) => c.whatsappAvailable),
    [contacts],
  );
  const unreadChats = threads.reduce((acc, t) => acc + t.unreadCount, 0);
  const pendingScheduledCount = scheduledMessages.filter((m) => m.status === 'scheduled').length;
  const activeTabIndex = WHATSAPP_TABS.findIndex((t) => t.id === activeTab);

  const confirmModal =
    pendingConfirm &&
    (() => {
      const node = (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="wa-confirm-title"
          data-testid="whatsapp-confirm-modal"
          className="jarvis-modal-backdrop z-[90] bg-slate-950/80 backdrop-blur-sm"
        >
          <div className="jarvis-modal-card glass-panel rounded-2xl border border-amber-400/50 p-4 sm:p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-2 min-w-0">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-300 shrink-0">
                  <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3
                    id="wa-confirm-title"
                    className="text-sm font-semibold text-white break-words"
                  >
                    Confirm: {pendingConfirm.actionName}
                  </h3>
                  <p className="text-xs text-slate-300 mt-0.5 break-words">
                    {pendingConfirm.riskReason}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCancelPending}
                aria-label="Cancel confirmation"
                className="p-1 text-slate-400 hover:text-white rounded shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {pendingConfirm.stepsPreview.length > 0 && (
              <ul className="rounded-lg border border-slate-800 bg-slate-950/85 px-3 py-2 space-y-1 max-w-full overflow-x-auto">
                {pendingConfirm.stepsPreview.map((step, i) => (
                  <li key={i} className="text-[11px] font-mono text-cyan-200/90 break-words">
                    {i + 1}. {step}
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                data-testid="whatsapp-confirm-cancel-btn"
                onClick={handleCancelPending}
                className="px-4 py-2 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="whatsapp-confirm-approve-btn"
                onClick={handleConfirmPending}
                className="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold cursor-pointer"
              >
                {executionMode === 'LIVE' && liveBridgeAvailable
                  ? 'Confirm & Open Draft'
                  : 'Confirm (Dry-Run)'}
              </button>
            </div>
          </div>
        </div>
      );
      return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
    })();

  return (
    <div
      data-testid="whatsapp-workspace-panel"
      className="w-full max-w-full min-w-0 overflow-x-hidden flex flex-col gap-3.5"
    >
      {/* WhatsApp-Style Segmented Top Tab Bar */}
      <nav
        aria-label="WhatsApp Workspace Tabs"
        className="w-full max-w-full min-w-0 overflow-x-hidden rounded-xl border border-emerald-500/25 bg-[#07161a]/90 p-1 grid grid-cols-3 gap-1"
      >
        {WHATSAPP_TABS.map((tab) => {
          const isSelected = activeTab === tab.id;
          const badge =
            tab.id === 'chat'
              ? unreadChats
              : tab.id === 'scheduled'
                ? pendingScheduledCount
                : 0;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              data-testid={`wa-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`min-w-0 px-2 py-2 rounded-lg text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 transition-all cursor-pointer ${
                isSelected
                  ? 'bg-emerald-400 text-slate-950 shadow-[0_0_14px_rgba(52,211,153,0.3)]'
                  : 'text-slate-300 hover:text-white hover:bg-slate-900/60'
              }`}
            >
              {tab.id === 'chat' && <MessageSquare className="w-3.5 h-3.5 shrink-0 hidden sm:inline" aria-hidden="true" />}
              {tab.id === 'scheduled' && <CalendarClock className="w-3.5 h-3.5 shrink-0 hidden sm:inline" aria-hidden="true" />}
              {tab.id === 'calls' && <PhoneCall className="w-3.5 h-3.5 shrink-0 hidden sm:inline" aria-hidden="true" />}
              <span className="truncate">{tab.label}</span>
              {badge > 0 && (
                <span
                  className={`px-1 py-0.2 rounded text-[9px] font-mono tabular-nums shrink-0 ${
                    isSelected
                      ? 'bg-slate-950/20 text-slate-950'
                      : 'bg-emerald-500/20 text-emerald-300'
                  }`}
                >
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Active Tab Content (swipe left/right without overflowing phone width) */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        data-active-tab-index={activeTabIndex}
        className="w-full max-w-full min-w-0 overflow-x-hidden space-y-4"
      >
        {activeTab === 'chat' && (
          <div data-testid="wa-panel-chat" className="w-full max-w-full min-w-0 overflow-x-hidden">
            <WhatsAppCenterView
              embedded
              contacts={contacts}
              threads={threads}
              notifications={notifications}
              offlineModeForced={offlineModeForced}
              initialSelectedContact={initialSelectedContact}
              onSelectThread={onSelectThread}
              onMarkNotificationRead={onMarkNotificationRead}
              onReadNotificationsAloud={onReadNotificationsAloud}
              onOpenWhatsAppDirect={onOpenWhatsAppDirect}
              onRequestExternalLaunch={onRequestExternalLaunch}
              onPlacePhoneCall={onPlacePhoneCall}
              onOpenWhatsAppCall={onOpenWhatsAppCall}
              onOpenWhatsAppVideo={onOpenWhatsAppVideo}
            />
          </div>
        )}

        {activeTab === 'scheduled' && (
          <div data-testid="wa-panel-scheduled" className="w-full max-w-full min-w-0 overflow-x-hidden">
            <WhatsAppScheduledSection
              contacts={contacts}
              scheduledMessages={scheduledMessages}
              onSaveScheduled={onSaveScheduledMessage}
              onCancelScheduled={onCancelScheduledMessage}
              onSendNow={onSendScheduledNow}
            />
          </div>
        )}

        {activeTab === 'calls' && (
          <section
            data-testid="wa-panel-calls"
            className="glass-panel rounded-xl p-4 sm:p-5 space-y-3 w-full max-w-full min-w-0 overflow-x-hidden"
          >
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-100">WhatsApp &amp; Phone Calls</h2>
                <p className="text-xs text-slate-400">
                  Quick one-tap voice, WhatsApp call, and video call actions (confirmation gates respected).
                </p>
              </div>
              <span className="text-[11px] font-mono text-emerald-300 shrink-0">
                {waContacts.length} ready
              </span>
            </div>

            {waContacts.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                No WhatsApp-enabled contacts saved yet. Add contacts in Contacts Database.
              </p>
            ) : (
              <ul className="divide-y divide-slate-800/80">
                {waContacts.map((c) => (
                  <li
                    key={c.id}
                    className="py-3 flex flex-wrap items-center justify-between gap-2 min-w-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-100 truncate">{c.name}</p>
                      <p className="text-xs font-mono text-slate-400 tabular-nums truncate">
                        {c.phone} {c.label ? `· ${c.label}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onPlacePhoneCall(c.phone, {
                            name: c.name,
                            label: c.label,
                            phones: [{ number: c.phone }],
                            whatsappAvailable: true,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 cursor-pointer"
                      >
                        <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Call</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenWhatsAppCall(c.phone, {
                            name: c.name,
                            label: c.label,
                            phones: [{ number: c.phone }],
                            whatsappAvailable: true,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-200 cursor-pointer"
                      >
                        <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>WA</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenWhatsAppVideo(c.phone, {
                            name: c.name,
                            label: c.label,
                            phones: [{ number: c.phone }],
                            whatsappAvailable: true,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 cursor-pointer"
                      >
                        <Video className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Video</span>
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      {/* Fixed/Sticky Bottom "Ask JARVIS" Bar scoped to com.whatsapp */}
      <AskJarvisBar
        appLabel="WhatsApp"
        testIdPrefix="wa"
        value={askInput}
        onChangeValue={setAskInput}
        onSubmit={handleAskJarvis}
        executionMode={executionMode}
        liveBridgeAvailable={liveBridgeAvailable}
        onToggleMode={() =>
          setExecutionMode((m) => (m === 'DRY_RUN' ? 'LIVE' : 'DRY_RUN'))
        }
        feedback={feedback}
        onDismissFeedback={() => setFeedback(null)}
        placeholder='Ask JARVIS: "open chat", "send message to Mom"…'
      />

      {confirmModal}
    </div>
  );
}
