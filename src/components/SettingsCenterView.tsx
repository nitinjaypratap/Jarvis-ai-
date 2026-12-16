import { useEffect, useState } from 'react';
import {
  Bell,
  Brain,
  Code2,
  Cpu,
  Database,
  Lock,
  Mic,
  Settings,
  Shield,
  Wifi,
  Workflow,
} from 'lucide-react';
import { resolveApiUrl } from '../lib/api';
import type {
  JarvisSettingsState,
  SecurityGates,
  WorkspaceTab,
} from '../types/jarvis';

type SettingsSectionId =
  | 'general'
  | 'voice'
  | 'brain'
  | 'memory'
  | 'notifications'
  | 'automation'
  | 'privacy'
  | 'security'
  | 'developer'
  | 'hardware'
  | 'connectivity';

interface SettingsCenterViewProps {
  settings: JarvisSettingsState;
  onUpdateSettings: (patch: Partial<JarvisSettingsState>) => void;
  onUpdateSecurityGates: (patch: Partial<SecurityGates>) => void;
  onResetDefaults: () => void;
  onNavigateCenter: (tab: WorkspaceTab) => void;
}

const SECTIONS: Array<{ id: SettingsSectionId; label: string; icon: typeof Settings }> = [
  { id: 'general', label: 'General', icon: Settings },
  { id: 'voice', label: 'Voice', icon: Mic },
  { id: 'brain', label: 'Brain', icon: Brain },
  { id: 'memory', label: 'Memory', icon: Database },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'automation', label: 'Automation', icon: Workflow },
  { id: 'privacy', label: 'Privacy', icon: Lock },
  { id: 'security', label: 'Security', icon: Shield },
  { id: 'developer', label: 'Developer Mode', icon: Code2 },
  { id: 'hardware', label: 'Hardware', icon: Cpu },
  { id: 'connectivity', label: 'Connectivity', icon: Wifi },
];

export function SettingsCenterView({
  settings,
  onUpdateSettings,
  onUpdateSecurityGates,
  onResetDefaults,
  onNavigateCenter,
}: SettingsCenterViewProps) {
  const [section, setSection] = useState<SettingsSectionId>('general');
  const [providerStatus, setProviderStatus] = useState<{
    gemini: boolean;
    grok: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch(resolveApiUrl('/api/health'))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.providers) {
          setProviderStatus({
            gemini: Boolean(data.providers.gemini),
            grok: Boolean(data.providers.grok),
          });
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const renderToggleRow = (
    title: string,
    description: string,
    checked: boolean,
    onToggle: () => void,
  ) => (
    <div className="flex items-center justify-between gap-4 py-3.5 border-b border-slate-800/70 last:border-b-0">
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-100">{title}</p>
        <p className="text-xs text-slate-400">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={onToggle}
        className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors shrink-0 cursor-pointer ${
          checked
            ? 'bg-sky-400 text-slate-950'
            : 'bg-slate-800 text-slate-300 border border-slate-700'
        }`}
      >
        {checked ? 'On' : 'Off'}
      </button>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Settings Center</h1>
          <p className="text-sm text-slate-400">
            Configure all 11 JARVIS OS subsystems, confirmation security gates, privacy, offline mode, and developer diagnostics.
          </p>
        </div>
        <button
          type="button"
          onClick={onResetDefaults}
          className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg self-start sm:self-auto cursor-pointer"
        >
          Reset Defaults
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* 11-Section Sidebar */}
        <nav
          aria-label="Settings sections"
          className="lg:col-span-4 glass-panel rounded-xl p-3 space-y-1"
        >
          {SECTIONS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                    : 'text-slate-300 hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Section Panel */}
        <section className="lg:col-span-8 glass-panel rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-100">
            {SECTIONS.find((s) => s.id === section)?.label} Settings
          </h2>

          {section === 'general' && (
            <div className="space-y-4">
              <div>
                <label htmlFor="operator-name-input" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Operator Address Name
                </label>
                <input
                  id="operator-name-input"
                  type="text"
                  value={settings.operatorName}
                  onChange={(e) => onUpdateSettings({ operatorName: e.target.value })}
                  className="w-full max-w-sm px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </div>
              {renderToggleRow(
                'Force Offline Mode',
                'Route all commands, AI rewrites, and workflow plans through local engines without cloud calls.',
                settings.offlineModeForced,
                () => onUpdateSettings({ offlineModeForced: !settings.offlineModeForced }),
              )}
            </div>
          )}

          {section === 'voice' && (
            <div className="space-y-3">
              {renderToggleRow(
                'Wake Word Listening',
                'Arm "Jarvis" and "Hey Jarvis" hands-free voice triggers.',
                settings.voice.wakeWordsEnabled,
                () =>
                  onUpdateSettings({
                    voice: {
                      ...settings.voice,
                      wakeWordsEnabled: !settings.voice.wakeWordsEnabled,
                    },
                  }),
              )}
              {renderToggleRow(
                'Offline-First STT Engine',
                `Currently using ${settings.voice.sttEngine} before cloud fallback.`,
                settings.voice.offlineFirst,
                () =>
                  onUpdateSettings({
                    voice: { ...settings.voice, offlineFirst: !settings.voice.offlineFirst },
                  }),
              )}
              <button
                type="button"
                onClick={() => onNavigateCenter('voice')}
                className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                Open Voice Center
              </button>
            </div>
          )}

          {section === 'brain' && (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                Primary Brain: <span className="text-sky-300 font-medium">{settings.brain.primaryBrain}</span> ·
                Fallback: <span className="text-slate-100">{settings.brain.fallbackBrain}</span> ·
                Mode: <span className="text-slate-100">{settings.brain.reasoningMode}</span>
              </p>
              <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-4 space-y-2.5">
                <p className="text-xs font-semibold text-slate-200">
                  AI Provider Settings (Starts with either GEMINI_API_KEY or XAI_API_KEY)
                </p>
                <div className="flex flex-wrap gap-4 text-xs">
                  <span className={providerStatus?.gemini ? 'text-emerald-300 font-medium' : 'text-rose-300 font-medium'}>
                    Gemini (GEMINI_API_KEY): {providerStatus ? (providerStatus.gemini ? '✅ Connected' : '❌ Not Connected') : 'Checking...'}
                  </span>
                  <span className={providerStatus?.grok ? 'text-emerald-300 font-medium' : 'text-rose-300 font-medium'}>
                    Grok (XAI_API_KEY): {providerStatus ? (providerStatus.grok ? '✅ Connected' : '❌ Not Connected') : 'Checking...'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  OpenAI, Claude, DeepSeek, Copilot, and other providers are optional and not required.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateCenter('brain')}
                className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                Configure in AI Brain Center
              </button>
            </div>
          )}

          {section === 'memory' && (
            <div className="space-y-3">
              <p className="text-sm text-slate-300">
                3-Layer Memory automatically promotes recurring commands and preferences into AI Context Memory ({settings.brain.memorySizeTokens.toLocaleString()} tokens).
              </p>
              <button
                type="button"
                onClick={() => onNavigateCenter('memory')}
                className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                Manage 3-Layer Memory
              </button>
            </div>
          )}

          {section === 'notifications' && (
            <div>
              {renderToggleRow(
                'Workspace & WhatsApp Notifications',
                'Surface incoming alerts in JARVIS Console and WhatsApp Center.',
                settings.notificationsEnabled,
                () => onUpdateSettings({ notificationsEnabled: !settings.notificationsEnabled }),
              )}
              {renderToggleRow(
                'Notification Audio Chimes',
                'Speak high-priority alerts aloud when voice output is active.',
                settings.notificationsSound,
                () => onUpdateSettings({ notificationsSound: !settings.notificationsSound }),
              )}
            </div>
          )}

          {section === 'automation' && (
            <div className="space-y-3">
              {renderToggleRow(
                'Auto-Execute Non-Critical Routines',
                'Allow safe workflows like Coding Mode to launch immediately while gated actions still ask confirmation.',
                settings.automationAutoRunSafe,
                () => onUpdateSettings({ automationAutoRunSafe: !settings.automationAutoRunSafe }),
              )}
              <button
                type="button"
                onClick={() => onNavigateCenter('automation')}
                className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                Open Automation Engine v2
              </button>
            </div>
          )}

          {section === 'privacy' && (
            <div>
              {renderToggleRow(
                'Strict PII Redaction in AI Prompts',
                'Avoid forwarding raw contact phone numbers or emails to cloud LLM brains unless explicitly approved.',
                settings.privacyStrictPii,
                () => onUpdateSettings({ privacyStrictPii: !settings.privacyStrictPii }),
              )}
              {renderToggleRow(
                'Local-Only Offline Processing',
                'Prevent outbound AI network calls across Brain, Rewrite, and Workflow modules.',
                settings.offlineModeForced,
                () => onUpdateSettings({ offlineModeForced: !settings.offlineModeForced }),
              )}
            </div>
          )}

          {section === 'security' && (
            <div>
              {renderToggleRow(
                'Confirm Outbound Phone Calls',
                'Show contact profile card and ask confirmation before placing phone calls.',
                settings.securityGates.confirmCalls,
                () => onUpdateSecurityGates({ confirmCalls: !settings.securityGates.confirmCalls }),
              )}
              {renderToggleRow(
                'Confirm Video Calls',
                'Require explicit confirmation before launching WhatsApp video calls.',
                settings.securityGates.confirmVideoCalls,
                () =>
                  onUpdateSecurityGates({
                    confirmVideoCalls: !settings.securityGates.confirmVideoCalls,
                  }),
              )}
              {renderToggleRow(
                'Confirm WhatsApp / Email Messages',
                'Review drafted recipient and text before opening WhatsApp or Mail.',
                settings.securityGates.confirmMessages,
                () =>
                  onUpdateSecurityGates({
                    confirmMessages: !settings.securityGates.confirmMessages,
                  }),
              )}
              {renderToggleRow(
                'Confirm File Deletes & Storage Wipes',
                'Always prompt confirmation for file deletion, clearing tasks, or notes.',
                settings.securityGates.confirmFileDeletes,
                () =>
                  onUpdateSecurityGates({
                    confirmFileDeletes: !settings.securityGates.confirmFileDeletes,
                  }),
              )}
              {renderToggleRow(
                'Confirm System Shutdown',
                'Require explicit confirmation before power-off or restart sequences.',
                settings.securityGates.confirmShutdown,
                () =>
                  onUpdateSecurityGates({
                    confirmShutdown: !settings.securityGates.confirmShutdown,
                  }),
              )}
              {renderToggleRow(
                'Confirm Payments & Financial Actions',
                'Block unconfirmed payment or transfer commands.',
                settings.securityGates.confirmPayments,
                () =>
                  onUpdateSecurityGates({
                    confirmPayments: !settings.securityGates.confirmPayments,
                  }),
              )}
              {renderToggleRow(
                'Confirm Critical Automation',
                'Prompt confirmation before running high-impact system automations.',
                settings.securityGates.confirmCriticalAutomation,
                () =>
                  onUpdateSecurityGates({
                    confirmCriticalAutomation: !settings.securityGates.confirmCriticalAutomation,
                  }),
              )}
            </div>
          )}

          {section === 'developer' && (
            <div>
              {renderToggleRow(
                'Developer Multi-Agent Trace Mode',
                'Expose detailed 7-agent collaboration steps and token telemetry in Console.',
                settings.developerMode,
                () => onUpdateSettings({ developerMode: !settings.developerMode }),
              )}
            </div>
          )}

          {section === 'hardware' && (
            <div className="space-y-4">
              <div>
                <label htmlFor="hw-refresh-select" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Hardware Telemetry Refresh Interval
                </label>
                <select
                  id="hw-refresh-select"
                  value={settings.autoRefreshHardwareSec}
                  onChange={(e) =>
                    onUpdateSettings({
                      autoRefreshHardwareSec: Number.parseInt(e.target.value, 10),
                    })
                  }
                  className="w-full max-w-xs px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                >
                  <option value={0}>Manual only</option>
                  <option value={5}>Every 5 seconds</option>
                  <option value={15}>Every 15 seconds</option>
                  <option value={30}>Every 30 seconds</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => onNavigateCenter('hardware')}
                className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                Open Hardware Center
              </button>
            </div>
          )}

          {section === 'connectivity' && (
            <div className="space-y-3">
              <p className="text-sm text-slate-300">
                Manage saved WiFi profiles, run HTTP throughput speed tests, and inspect connected hotspot devices.
              </p>
              <button
                type="button"
                onClick={() => onNavigateCenter('connectivity')}
                className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                Open WiFi &amp; Hotspot Center
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
