import { useMemo, useState, type FormEvent } from 'react';
import {
  Bot,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Play,
  Plus,
  Shield,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { JarvisContact, JarvisNote } from '../../types/jarvis';
import type { ExcludedChatsConfig } from '../../utils/jarvisV2Engine';
import {
  buildQuickTemplateRules,
  getContactTone,
  type AutoPilotActivityEntry,
  type AutoPilotExecutionMode,
  type AutoPilotRule,
  type AutoPilotTone,
  type AutoPilotTriggerType,
  type ContactToneProfile,
} from '../../utils/whatsappAutoPilot';
import type { WaThreadRecord } from '../../utils/whatsappMode';

interface AutoPilotPanelProps {
  enabled: boolean;
  rules: AutoPilotRule[];
  toneProfiles: ContactToneProfile[];
  activityLog: AutoPilotActivityEntry[];
  threads: WaThreadRecord[];
  contacts: JarvisContact[];
  studyNotes: JarvisNote[];
  excludedChats: ExcludedChatsConfig;
  onToggleEnabled: () => void;
  onUpsertRule: (rule: AutoPilotRule) => void;
  onDeleteRule: (ruleId: string) => void;
  onToggleRule: (ruleId: string) => void;
  onApplyQuickTemplate: (templateId: string) => void;
  onTestRule: (rule: AutoPilotRule, sampleText: string, sampleSender: string) => void;
  onSetContactTone: (contactName: string, tone: AutoPilotTone) => void;
  onClearLog: () => void;
  onJumpToSendLater?: () => void;
}

const TRIGGER_LABELS: Record<AutoPilotTriggerType, string> = {
  greeting: 'Greeting',
  notes_request: 'Notes Request',
  custom_keyword: 'Keyword',
  scheduled_event: 'Scheduled Event',
};

const TONE_LABELS: Record<AutoPilotTone, string> = {
  formal: 'Formal / Respectful',
  casual: 'Casual Friend',
  playful_banter: 'Playful Banter',
};

function toLocalDateTimeInput(iso?: string): string {
  const dt = iso ? new Date(iso) : new Date(Date.now() + 60 * 60_000);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

function defaultSampleForRule(rule: AutoPilotRule): string {
  if (rule.triggerType === 'greeting') return 'Good morning bhai!';
  if (rule.triggerType === 'notes_request') return 'Bhai light chapter ke notes bhej do';
  if (rule.triggerType === 'scheduled_event') return rule.replyTemplate || 'Happy New Year!';
  return rule.keywords[0] || 'kahan hai?';
}

function statusPillClasses(status: AutoPilotActivityEntry['status']): string {
  switch (status) {
    case 'Sent via RemoteInput':
      return 'bg-[#00a884]/20 text-[#25d366] border border-[#00a884]/40';
    case 'Draft Suggested':
      return 'bg-[#22d3ee]/15 text-[#22d3ee] border border-[#22d3ee]/35';
    case 'Blocked by Privacy Shield':
      return 'bg-emerald-950/70 text-emerald-300 border border-emerald-500/40';
    case 'Cooldown Skipped':
      return 'bg-amber-950/60 text-amber-300 border border-amber-500/35';
  }
}

/**
 * Phase 13.6 — JARVIS WhatsApp Auto-Pilot Panel.
 * Features Master Kill-Switch, Quick Templates, Rule Builder CRUD + inline test,
 * Digital Twin per-contact tone selector, and honest Activity Log.
 */
export function AutoPilotPanel({
  enabled,
  rules,
  toneProfiles,
  activityLog,
  threads,
  contacts,
  studyNotes,
  excludedChats,
  onToggleEnabled,
  onUpsertRule,
  onDeleteRule,
  onToggleRule,
  onApplyQuickTemplate,
  onTestRule,
  onSetContactTone,
  onClearLog,
  onJumpToSendLater,
}: AutoPilotPanelProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleName, setRuleName] = useState('');
  const [triggerType, setTriggerType] = useState<AutoPilotTriggerType>('greeting');
  const [keywordsCsv, setKeywordsCsv] = useState('good morning, gm, namaste');
  const [scope, setScope] = useState<'all' | 'contact'>('all');
  const [targetName, setTargetName] = useState('');
  const [executionMode, setExecutionMode] = useState<AutoPilotExecutionMode>('suggest');
  const [tone, setTone] = useState<AutoPilotTone>('casual');
  const [replyTemplate, setReplyTemplate] = useState('');
  const [scheduledLocal, setScheduledLocal] = useState(() => toLocalDateTimeInput());
  const [formError, setFormError] = useState<string | null>(null);

  const [testingRuleId, setTestingRuleId] = useState<string | null>(null);
  const [testMessage, setTestMessage] = useState('');
  const [testSender, setTestSender] = useState('');
  const [toneContactName, setToneContactName] = useState('');

  const quickTemplates = useMemo(() => buildQuickTemplateRules(), []);

  const contactChoices = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ name: string; threadId?: string; isGroup?: boolean }> = [];
    for (const t of threads) {
      const key = t.contactName.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      list.push({ name: t.contactName, threadId: t.id, isGroup: t.kind === 'group' });
    }
    for (const c of contacts) {
      const key = c.name.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      list.push({ name: c.name });
    }
    return list;
  }, [threads, contacts]);

  const resetForm = () => {
    setEditingRuleId(null);
    setRuleName('');
    setTriggerType('greeting');
    setKeywordsCsv('good morning, gm, namaste');
    setScope('all');
    setTargetName('');
    setExecutionMode('suggest');
    setTone('casual');
    setReplyTemplate('');
    setScheduledLocal(toLocalDateTimeInput());
    setFormError(null);
  };

  const openEditForm = (rule: AutoPilotRule) => {
    setEditingRuleId(rule.id);
    setRuleName(rule.name);
    setTriggerType(rule.triggerType);
    setKeywordsCsv(rule.keywords.join(', '));
    setScope(rule.scope);
    setTargetName(rule.targetName || '');
    setExecutionMode(rule.executionMode);
    setTone(rule.tone || 'casual');
    setReplyTemplate(rule.replyTemplate || '');
    setScheduledLocal(toLocalDateTimeInput(rule.scheduledAtIso));
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveRule = (e: FormEvent) => {
    e.preventDefault();
    const cleanName = ruleName.trim();
    if (!cleanName) {
      setFormError('Enter a rule name.');
      return;
    }
    if ((scope === 'contact' || triggerType === 'scheduled_event') && !targetName.trim()) {
      setFormError('Select or enter a target contact or group.');
      return;
    }
    let scheduledAtIso: string | undefined;
    if (triggerType === 'scheduled_event') {
      const parsed = new Date(scheduledLocal);
      if (Number.isNaN(parsed.getTime())) {
        setFormError('Pick a valid date and time.');
        return;
      }
      scheduledAtIso = parsed.toISOString();
    }
    const keywords = keywordsCsv
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
    const matchedChoice = contactChoices.find(
      (c) => c.name.toLowerCase() === targetName.trim().toLowerCase(),
    );
    const nowIso = new Date().toISOString();
    const existing = editingRuleId ? rules.find((r) => r.id === editingRuleId) : undefined;

    onUpsertRule({
      id: editingRuleId || `ap-rule-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: cleanName,
      enabled: existing ? existing.enabled : true,
      triggerType,
      keywords,
      scope: triggerType === 'scheduled_event' ? 'contact' : scope,
      targetName: scope === 'contact' || triggerType === 'scheduled_event' ? targetName.trim() : undefined,
      targetThreadId:
        scope === 'contact' || triggerType === 'scheduled_event' ? matchedChoice?.threadId : undefined,
      executionMode,
      tone,
      replyTemplate: replyTemplate.trim() || undefined,
      scheduledAtIso,
      linkedScheduledId: existing?.linkedScheduledId,
      createdAtIso: existing?.createdAtIso || nowIso,
      updatedAtIso: nowIso,
    });
    resetForm();
    setFormOpen(false);
  };

  return (
    <div data-testid="wa-autopilot-panel" className="space-y-3">
      {/* Master Kill-Switch Card */}
      <div className="rounded-xl bg-[#202c33] border border-[#2a3942] p-3.5 space-y-2.5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                enabled
                  ? 'bg-[#22d3ee]/15 border-[#22d3ee]/45 text-[#22d3ee]'
                  : 'bg-[#0b141a] border-[#2a3942] text-[#8696a0]'
              }`}
            >
              <Bot className="w-4.5 h-4.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#e9edef]">
                JARVIS Auto-Pilot: {enabled ? 'ON' : 'OFF'}
              </h2>
              <p className="text-[11px] text-[#8696a0] leading-relaxed">
                Smart reply rules &amp; Digital Twin tone. Privacy Shield excluded chats are
                always blocked. Anti-spam cooldown: max 1 greeting/5m, 3 auto-replies/hr per contact.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            data-testid="wa-autopilot-master-toggle"
            onClick={onToggleEnabled}
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer transition-colors ${
              enabled
                ? 'bg-[#22d3ee] text-[#0b141a]'
                : 'bg-[#111b21] text-[#8696a0] border border-[#2a3942]'
            }`}
          >
            {enabled ? 'ON' : 'OFF'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10px] text-[#8696a0]">
          <span className="inline-flex items-center gap-1 text-[#25d366]">
            <Shield className="w-3 h-3" aria-hidden="true" />
            {excludedChats.excludedChatSenders.length + excludedChats.excludedChatIds.length} shielded
          </span>
          <span>•</span>
          <span>{studyNotes.length} local study note(s) indexed</span>
          <span>•</span>
          <span>{rules.filter((r) => r.enabled).length} active rule(s)</span>
        </div>
      </div>

      {/* Quick Templates */}
      <div className="rounded-xl bg-[#202c33] p-3.5 space-y-2.5">
        <div className="flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[#22d3ee]" aria-hidden="true" />
          <h3 className="text-xs font-semibold text-[#e9edef]">Quick Templates</h3>
        </div>
        <div className="grid grid-cols-1 gap-1.5">
          {quickTemplates.map((tpl) => {
            const installed = rules.some((r) => r.id === tpl.id);
            return (
              <button
                key={tpl.id}
                type="button"
                data-testid={`wa-ap-tpl-${tpl.id}`}
                onClick={() => onApplyQuickTemplate(tpl.id)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#111b21] hover:bg-[#2a3942] border border-[#2a3942] text-left cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#e9edef] truncate">{tpl.name}</p>
                  <p className="text-[10px] text-[#8696a0] truncate">
                    {TRIGGER_LABELS[tpl.triggerType]} ·{' '}
                    {tpl.triggerType === 'scheduled_event'
                      ? 'Syncs to Send Later (JARVIS)'
                      : tpl.keywords.slice(0, 3).join(', ')}
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 inline-flex items-center gap-1 ${
                    installed
                      ? 'bg-[#00a884]/20 text-[#25d366]'
                      : 'bg-[#22d3ee]/15 text-[#22d3ee]'
                  }`}
                >
                  {installed ? (
                    <>
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                      <span>Added</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3 h-3" aria-hidden="true" />
                      <span>Add</span>
                    </>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Rules List & Builder CRUD */}
      <div className="rounded-xl bg-[#202c33] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-[#e9edef]">
            Automation Rules ({rules.length})
          </h3>
          <button
            type="button"
            data-testid="wa-ap-new-rule-btn"
            onClick={() => {
              if (formOpen && !editingRuleId) {
                setFormOpen(false);
              } else {
                resetForm();
                setFormOpen(true);
              }
            }}
            className="px-2.5 py-1 rounded-lg bg-[#00a884] hover:bg-[#25d366] text-[#0b141a] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            {formOpen && !editingRuleId ? (
              <>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Close</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>New Rule</span>
              </>
            )}
          </button>
        </div>

        {formOpen && (
          <form
            onSubmit={handleSaveRule}
            data-testid="wa-ap-rule-form"
            className="rounded-xl bg-[#111b21] border border-[#2a3942] p-3 space-y-2"
          >
            <p className="text-[11px] font-semibold text-[#22d3ee]">
              {editingRuleId ? 'Edit Auto-Pilot Rule' : 'Create Auto-Pilot Rule'}
            </p>
            <input
              type="text"
              data-testid="wa-ap-name-input"
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              placeholder="Rule name (e.g., Morning Reply)"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none focus:border-[#00a884]"
            />

            <div className="grid grid-cols-2 gap-2">
              <label className="text-[10px] text-[#8696a0] space-y-1">
                <span>Trigger Type</span>
                <select
                  value={triggerType}
                  onChange={(e) => {
                    const next = e.target.value as AutoPilotTriggerType;
                    setTriggerType(next);
                    if (next === 'notes_request' && !keywordsCsv.trim()) {
                      setKeywordsCsv('notes, chapter, pdf, summary');
                    } else if (next === 'scheduled_event') {
                      setScope('contact');
                    }
                  }}
                  className="w-full px-2 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef]"
                >
                  <option value="greeting">Greeting</option>
                  <option value="notes_request">Notes Request</option>
                  <option value="custom_keyword">Custom Keyword</option>
                  <option value="scheduled_event">Scheduled Event</option>
                </select>
              </label>

              <label className="text-[10px] text-[#8696a0] space-y-1">
                <span>Execution Mode</span>
                <select
                  value={executionMode}
                  onChange={(e) => setExecutionMode(e.target.value as AutoPilotExecutionMode)}
                  className="w-full px-2 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef]"
                >
                  <option value="suggest">Suggest Draft (Safe)</option>
                  <option value="auto_reply">Auto-Reply (RemoteInput)</option>
                </select>
              </label>
            </div>

            {triggerType !== 'scheduled_event' ? (
              <input
                type="text"
                value={keywordsCsv}
                onChange={(e) => setKeywordsCsv(e.target.value)}
                placeholder="Keywords comma-separated (e.g., good morning, gm)"
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none focus:border-[#00a884]"
              />
            ) : (
              <label className="block text-[10px] text-[#8696a0] space-y-1">
                <span>Schedule Date &amp; Time</span>
                <input
                  type="datetime-local"
                  value={scheduledLocal}
                  onChange={(e) => setScheduledLocal(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef]"
                />
              </label>
            )}

            <div className="grid grid-cols-2 gap-2">
              <label className="text-[10px] text-[#8696a0] space-y-1">
                <span>Scope</span>
                <select
                  value={triggerType === 'scheduled_event' ? 'contact' : scope}
                  disabled={triggerType === 'scheduled_event'}
                  onChange={(e) => setScope(e.target.value as 'all' | 'contact')}
                  className="w-full px-2 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef] disabled:opacity-60"
                >
                  <option value="all">All Allowed Chats</option>
                  <option value="contact">Specific Contact / Group</option>
                </select>
              </label>

              <label className="text-[10px] text-[#8696a0] space-y-1">
                <span>Default Tone</span>
                <select
                  value={tone}
                  onChange={(e) => setTone(e.target.value as AutoPilotTone)}
                  className="w-full px-2 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef]"
                >
                  <option value="formal">Formal / Respectful</option>
                  <option value="casual">Casual Friend</option>
                  <option value="playful_banter">Playful Banter</option>
                </select>
              </label>
            </div>

            {(scope === 'contact' || triggerType === 'scheduled_event') && (
              <input
                type="text"
                list="wa-ap-contact-list"
                value={targetName}
                onChange={(e) => setTargetName(e.target.value)}
                placeholder="Contact or group name (e.g., Ankit, Stark Labs Squad)"
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none focus:border-[#00a884]"
              />
            )}
            <datalist id="wa-ap-contact-list">
              {contactChoices.map((c) => (
                <option key={c.name} value={c.name} />
              ))}
            </datalist>

            <textarea
              rows={2}
              value={replyTemplate}
              onChange={(e) => setReplyTemplate(e.target.value)}
              placeholder="Optional custom reply template (supports {name}). Leave blank for smart Digital Twin reply."
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none focus:border-[#00a884] resize-none"
            />

            {formError && <p className="text-[11px] text-rose-400">{formError}</p>}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setFormOpen(false);
                }}
                className="px-2.5 py-1 rounded-lg bg-[#202c33] text-[11px] text-[#8696a0] hover:text-[#e9edef] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="wa-ap-save-rule-btn"
                className="px-3 py-1 rounded-lg bg-[#00a884] hover:bg-[#25d366] text-[#0b141a] text-[11px] font-semibold cursor-pointer"
              >
                {editingRuleId ? 'Save Changes' : 'Save Rule'}
              </button>
            </div>
          </form>
        )}

        {rules.length === 0 ? (
          <p className="text-[11px] text-[#8696a0]">
            No rules yet. Tap a Quick Template above or create your own rule.
          </p>
        ) : (
          <ul className="space-y-2">
            {rules.map((rule) => {
              const isTesting = testingRuleId === rule.id;
              return (
                <li
                  key={rule.id}
                  data-testid={`wa-ap-rule-card-${rule.id}`}
                  className="rounded-xl bg-[#111b21] border border-[#2a3942] p-2.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#e9edef] truncate">{rule.name}</p>
                      <p className="text-[10px] text-[#8696a0]">
                        {TRIGGER_LABELS[rule.triggerType]} ·{' '}
                        {rule.executionMode === 'auto_reply' ? 'Auto-Reply' : 'Suggest Draft'} ·{' '}
                        {TONE_LABELS[rule.tone || 'casual']}
                      </p>
                      {rule.targetName && (
                        <p className="text-[10px] text-[#22d3ee] truncate">
                          Target: {rule.targetName}
                        </p>
                      )}
                      {rule.scheduledAtIso && (
                        <button
                          type="button"
                          onClick={onJumpToSendLater}
                          className="mt-1 inline-flex items-center gap-1 text-[10px] text-[#25d366] hover:underline cursor-pointer"
                        >
                          <CalendarClock className="w-3 h-3" aria-hidden="true" />
                          <span>
                            {new Date(rule.scheduledAtIso).toLocaleString('en-US', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })}{' '}
                            (View in Send Later)
                          </span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={rule.enabled}
                      data-testid={`wa-ap-toggle-${rule.id}`}
                      onClick={() => onToggleRule(rule.id)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 cursor-pointer ${
                        rule.enabled
                          ? 'bg-[#00a884] text-[#0b141a]'
                          : 'bg-[#202c33] text-[#8696a0]'
                      }`}
                    >
                      {rule.enabled ? 'On' : 'Off'}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      data-testid={`wa-ap-test-btn-${rule.id}`}
                      onClick={() => {
                        if (isTesting) {
                          setTestingRuleId(null);
                        } else {
                          setTestingRuleId(rule.id);
                          setTestMessage(defaultSampleForRule(rule));
                          setTestSender(rule.targetName || 'Ankit');
                        }
                      }}
                      className="px-2 py-1 rounded-lg bg-[#202c33] hover:bg-[#2a3942] text-[10px] font-medium text-[#22d3ee] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Play className="w-3 h-3" aria-hidden="true" />
                      <span>Test</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(rule)}
                      className="px-2 py-1 rounded-lg bg-[#202c33] hover:bg-[#2a3942] text-[10px] text-[#e9edef] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRule(rule.id)}
                      className="px-2 py-1 rounded-lg bg-[#202c33] hover:bg-rose-950/60 text-[10px] text-[#8696a0] hover:text-rose-300 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                  </div>

                  {isTesting && (
                    <div className="rounded-lg bg-[#0b141a] border border-[#22d3ee]/30 p-2 space-y-1.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={testSender}
                          onChange={(e) => setTestSender(e.target.value)}
                          placeholder="Sender name (e.g., Ankit)"
                          className="px-2 py-1 rounded bg-[#202c33] text-[11px] text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={testMessage}
                          onChange={(e) => setTestMessage(e.target.value)}
                          placeholder="Sample incoming message"
                          className="px-2 py-1 rounded bg-[#202c33] text-[11px] text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        data-testid={`wa-ap-run-test-${rule.id}`}
                        onClick={() => {
                          onTestRule(rule, testMessage, testSender || 'Ankit');
                        }}
                        className="w-full py-1.5 rounded-lg bg-[#22d3ee] hover:bg-[#06b6d4] text-[#0b141a] text-[11px] font-semibold cursor-pointer"
                      >
                        Run Dry-Run Evaluation
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Digital Twin — "Reply Like Me" Per-Contact Tone */}
      <div className="rounded-xl bg-[#202c33] p-3.5 space-y-2.5">
        <div>
          <h3 className="text-xs font-semibold text-[#e9edef]">
            Reply Like Me — Digital Twin Tone
          </h3>
          <p className="text-[10px] text-[#8696a0]">
            Match your vibe per contact or group. Playful banter always stays friendly and safe.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            list="wa-ap-contact-list"
            value={toneContactName}
            onChange={(e) => setToneContactName(e.target.value)}
            placeholder="Pick contact/group…"
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#111b21] border border-[#2a3942] text-xs text-[#e9edef] placeholder:text-[#8696a0] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              if (!toneContactName.trim()) return;
              onSetContactTone(toneContactName.trim(), 'casual');
              setToneContactName('');
            }}
            className="px-2.5 py-1.5 rounded-lg bg-[#111b21] hover:bg-[#2a3942] border border-[#2a3942] text-[11px] text-[#e9edef] shrink-0 cursor-pointer"
          >
            Add
          </button>
        </div>

        <div className="space-y-1.5">
          {Array.from(
            new Set([
              ...toneProfiles.map((p) => p.contactName),
              ...threads.slice(0, 4).map((t) => t.contactName),
            ]),
          ).map((name) => {
            const currentTone = getContactTone(toneProfiles, name, 'casual');
            return (
              <div
                key={`tone-${name}`}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#111b21]"
              >
                <span className="text-xs text-[#e9edef] truncate">{name}</span>
                <select
                  aria-label={`Tone profile for ${name}`}
                  value={currentTone}
                  onChange={(e) => onSetContactTone(name, e.target.value as AutoPilotTone)}
                  className="px-2 py-1 rounded bg-[#202c33] border border-[#2a3942] text-[10px] text-[#22d3ee] shrink-0"
                >
                  <option value="formal">Formal</option>
                  <option value="casual">Casual</option>
                  <option value="playful_banter">Playful Banter</option>
                </select>
              </div>
            );
          })}
        </div>
      </div>

      {/* Activity Log */}
      <div className="rounded-xl bg-[#202c33] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-[#e9edef]">
            Auto-Pilot Activity Log ({activityLog.length})
          </h3>
          {activityLog.length > 0 && (
            <button
              type="button"
              onClick={onClearLog}
              className="text-[10px] text-[#8696a0] hover:text-rose-300 cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        {activityLog.length === 0 ? (
          <p className="text-[11px] text-[#8696a0]">
            No activity yet. Turn Auto-Pilot ON or run a rule Test to preview decisions.
          </p>
        ) : (
          <ul data-testid="wa-ap-activity-log" className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
            {activityLog.slice(0, 20).map((entry) => (
              <li
                key={entry.id}
                className="rounded-lg bg-[#111b21] border border-[#2a3942] p-2 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#e9edef] truncate">
                    {entry.contact} · {entry.ruleName}
                  </span>
                  <span className="text-[10px] text-[#8696a0] tabular-nums shrink-0">
                    {entry.timeLabel}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-semibold ${statusPillClasses(entry.status)}`}
                  >
                    {entry.status}
                  </span>
                  {entry.noteMatchSummary && (
                    <span className="text-[9.5px] text-[#8696a0]">{entry.noteMatchSummary}</span>
                  )}
                </div>
                {entry.replyPreview && (
                  <p className="text-[11px] text-[#d1d7db] leading-snug break-words">
                    “{entry.replyPreview}”
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
