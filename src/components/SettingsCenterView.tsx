import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Bell,
  Brain,
  Cast,
  Code2,
  Cpu,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Mic,
  Palette,
  RefreshCw,
  Settings,
  Shield,
  Trash2,
  Wifi,
  WifiOff,
  Workflow,
} from 'lucide-react';
import {
  discoverFreeAndLocalModels,
  testAiProviderConnection,
} from '../lib/aiApi';
import {
  clearPersonalGeminiKey,
  DEFAULT_DIRECT_GEMINI_MODEL,
  DEFAULT_DIRECT_GEMINI_VISION_MODEL,
  DIRECT_GEMINI_MODELS,
  fetchAvailableGeminiModels,
  formatGeminiModelLabel,
  getAutoSmartRoutingEnabled,
  getSavedGeminiKeyStatus,
  getSavedGeminiVisionModel,
  saveAutoSmartRoutingEnabled,
  savePersonalGeminiKey,
  savePersonalGeminiModel,
  savePersonalGeminiVisionModel,
  SMART_GEMINI_TIERS,
  testDirectGeminiKey,
  type GeminiKeyStatus,
} from '../lib/directGemini';
import {
  loadScreenCoachSnapshot,
  openAndroidAppInfoControl,
  SCREEN_COACH_DURATION_OPTIONS,
  SCREEN_COACH_EVENT,
  setScreenCoachControlModeControl,
  setScreenCoachOverlayDurationControl,
  setScreenCoachPrivacyPausedControl,
  startScreenCoachControl,
  stopScreenCoachControl,
  triggerScreenCoachPermission,
  type ScreenCoachOverlayDurationSec,
  type ScreenCoachSnapshot,
} from '../utils/screenCoach';
import { isDirectClientMode } from '../lib/api';
import type { AiDiscoveryResponse, AiProviderTestResponse } from '../types/ai';
import type {
  AiBrainProviderId,
  JarvisSettingsState,
  SecurityGates,
  WorkspaceTab,
} from '../types/jarvis';
import {
  loadOwnerAuthConfig,
  saveOwnerAuthConfig,
  type OwnerVoiceAuthConfig,
} from '../utils/voicePersona';
import { VoiceDictationButton } from './VoiceDictationButton';
import { OnDeviceModelLoaderCard } from './OnDeviceModelLoaderCard';

type SettingsSectionId =
  | 'general'
  | 'brain'
  | 'screen_coach'
  | 'voice'
  | 'memory'
  | 'privacy'
  | 'security'
  | 'appearance'
  | 'offline_ai'
  | 'notifications'
  | 'automation'
  | 'hardware'
  | 'connectivity'
  | 'developer';

interface SettingsCenterViewProps {
  settings: JarvisSettingsState;
  onUpdateSettings: (patch: Partial<JarvisSettingsState>) => void;
  onUpdateSecurityGates: (patch: Partial<SecurityGates>) => void;
  onResetDefaults: () => void;
  onNavigateCenter: (tab: WorkspaceTab) => void;
  onClearConversationMemory?: () => void;
  user?: User | null;
  authReady?: boolean;
  isSigningIn?: boolean;
  isSyncingGoogle?: boolean;
  authError?: string | null;
  isAndroidWebView?: boolean;
  isGuestMode?: boolean;
  onSignIn?: () => void;
  onSyncGoogle?: () => void;
  onSignOut?: () => void;
  onOpenInBrowser?: () => void;
}

const SECTIONS: Array<{ id: SettingsSectionId; label: string; icon: typeof Settings }> = [
  { id: 'general', label: 'General', icon: Settings },
  { id: 'brain', label: 'AI Brain', icon: Brain },
  { id: 'screen_coach', label: 'Screen Coach', icon: Cast },
  { id: 'voice', label: 'Voice', icon: Mic },
  { id: 'memory', label: 'Memory', icon: Database },
  { id: 'privacy', label: 'Privacy', icon: Lock },
  { id: 'security', label: 'Security', icon: Shield },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'offline_ai', label: 'Offline AI', icon: WifiOff },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'automation', label: 'Automation', icon: Workflow },
  { id: 'hardware', label: 'Hardware', icon: Cpu },
  { id: 'connectivity', label: 'Connectivity', icon: Wifi },
  { id: 'developer', label: 'Developer Mode', icon: Code2 },
];

export function SettingsCenterView({
  settings,
  onUpdateSettings,
  onUpdateSecurityGates,
  onResetDefaults,
  onNavigateCenter,
  onClearConversationMemory,
  user = null,
  authReady = true,
  isSigningIn = false,
  isSyncingGoogle = false,
  authError = null,
  isAndroidWebView = false,
  isGuestMode = false,
  onSignIn,
  onSyncGoogle,
  onSignOut,
}: SettingsCenterViewProps) {
  const guestOnly = isGuestMode || isAndroidWebView;
  const [section, setSection] = useState<SettingsSectionId>('general');
  const [discovery, setDiscovery] = useState<AiDiscoveryResponse | null>(null);
  const [probe, setProbe] = useState<AiProviderTestResponse | null>(null);
  const [checking, setChecking] = useState(false);
  const [clearedBanner, setClearedBanner] = useState(false);
  const [ownerAuth, setOwnerAuth] = useState<OwnerVoiceAuthConfig>(() => loadOwnerAuthConfig());
  const [keyStatus, setKeyStatus] = useState<GeminiKeyStatus>(() => getSavedGeminiKeyStatus());
  const [visionModel, setVisionModel] = useState<string>(() => getSavedGeminiVisionModel());
  const [autoSmartRouting, setAutoSmartRouting] = useState<boolean>(() =>
    settings.brain.autoSmartRouting ?? getAutoSmartRoutingEnabled(),
  );
  const [liveModels, setLiveModels] = useState<string[]>([]);
  const [refreshingModels, setRefreshingModels] = useState(false);
  const [screenCoach, setScreenCoach] = useState<ScreenCoachSnapshot>(() => loadScreenCoachSnapshot());
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [keyNotice, setKeyNotice] = useState<string | null>(null);
  const [testingKey, setTestingKey] = useState(false);
  const operatorInputRef = useRef<HTMLInputElement | null>(null);
  const authPassRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    saveOwnerAuthConfig(ownerAuth);
  }, [ownerAuth]);

  useEffect(() => {
    const syncCoach = () => setScreenCoach(loadScreenCoachSnapshot());
    const onNativeCoach = (ev: Event) => {
      const detail = (ev as CustomEvent<Partial<ScreenCoachSnapshot>>).detail;
      if (detail) {
        setScreenCoach((prev) => ({
          ...prev,
          ...detail,
          permissions: { ...prev.permissions, ...(detail.permissions || {}) },
        }));
      } else {
        syncCoach();
      }
    };
    window.addEventListener(SCREEN_COACH_EVENT, syncCoach);
    window.addEventListener('jarvis-screen-coach-event', onNativeCoach);
    return () => {
      window.removeEventListener(SCREEN_COACH_EVENT, syncCoach);
      window.removeEventListener('jarvis-screen-coach-event', onNativeCoach);
    };
  }, []);

  const handleRefreshLiveModels = useCallback(async () => {
    setRefreshingModels(true);
    try {
      const models = await fetchAvailableGeminiModels(apiKeyDraft.trim() || undefined);
      setLiveModels(models);
    } finally {
      setRefreshingModels(false);
    }
  }, [apiKeyDraft]);

  const loadDiscovery = useCallback(async () => {
    try {
      const data = await discoverFreeAndLocalModels();
      setDiscovery(data);
    } catch {
      // Leave discovery null on network error
    }
  }, []);

  useEffect(() => {
    void loadDiscovery();
  }, [loadDiscovery]);

  const handleCheckConnection = async (providerId: AiBrainProviderId) => {
    setChecking(true);
    try {
      const res = await testAiProviderConnection(
        providerId,
        settings.brain.selectedModels[providerId],
      );
      setProbe(res);
      if (res.ok && res.providerId === 'gemini') {
        const refreshed = getSavedGeminiKeyStatus();
        setKeyStatus(refreshed);
        if (res.modelTested && res.modelTested !== settings.brain.selectedModels.gemini) {
          onUpdateSettings({
            brain: {
              ...settings.brain,
              selectedModels: {
                ...settings.brain.selectedModels,
                gemini: res.modelTested,
              },
            },
          });
        }
      }
      if (res.quotaExhausted) {
        onUpdateSettings({ lastQuotaError: 'Free AI limit reached.' });
      }
    } catch (err) {
      setProbe({
        ok: false,
        providerId,
        configured: false,
        reachable: false,
        latencyMs: 0,
        modelTested: settings.brain.selectedModels[providerId],
        message: err instanceof Error ? err.message : 'Unable to test connection.',
      });
    } finally {
      setChecking(false);
    }
  };

  const handleSaveGeminiKey = () => {
    const clean = apiKeyDraft.trim();
    if (!clean) {
      setKeyNotice('Paste your Google AI Studio Gemini API key before saving.');
      return;
    }
    const targetModel = keyStatus.model || DEFAULT_DIRECT_GEMINI_MODEL;
    const updated = savePersonalGeminiKey(clean, targetModel);
    setKeyStatus(updated);
    setApiKeyDraft('');
    setShowApiKey(false);
    setKeyNotice(
      updated.source === 'android_keystore'
        ? 'API key saved securely in Android EncryptedSharedPreferences (AES-256).'
        : 'API key saved locally for direct browser requests.',
    );
    onUpdateSettings({
      brain: {
        ...settings.brain,
        primaryBrain: 'gemini',
        selectedModels: {
          ...settings.brain.selectedModels,
          gemini: updated.model || DEFAULT_DIRECT_GEMINI_MODEL,
        },
      },
    });
    void loadDiscovery();
  };

  const handleTestDirectKey = async () => {
    setTestingKey(true);
    setKeyNotice(null);
    try {
      const res = await testDirectGeminiKey(
        apiKeyDraft.trim() || undefined,
        keyStatus.model || DEFAULT_DIRECT_GEMINI_MODEL,
      );
      setProbe(res);
      if (res.ok) {
        const refreshed = getSavedGeminiKeyStatus();
        setKeyStatus(refreshed);
        if (res.modelTested && res.modelTested !== settings.brain.selectedModels.gemini) {
          onUpdateSettings({
            brain: {
              ...settings.brain,
              primaryBrain: 'gemini',
              selectedModels: {
                ...settings.brain.selectedModels,
                gemini: res.modelTested,
              },
            },
          });
        }
        setKeyNotice('Connection Successful: JARVIS Brain Online');
      } else {
        setKeyNotice(res.message);
      }
    } finally {
      setTestingKey(false);
    }
  };

  const handleClearGeminiKey = () => {
    const updated = clearPersonalGeminiKey();
    setKeyStatus(updated);
    setApiKeyDraft('');
    setKeyNotice('Saved Gemini API key cleared.');
    void loadDiscovery();
  };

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

  const geminiModels = Array.from(
    new Set([
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-4-hydrogen',
      'gemini-helium',
      DEFAULT_DIRECT_GEMINI_MODEL,
      ...DIRECT_GEMINI_MODELS,
      ...liveModels,
      ...(discovery?.gemini.models.map((m) => m.id) || []),
    ]),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">JARVIS Settings</h1>
          <p className="text-sm text-slate-400">
            General, Zero-Budget AI Brain, Voice, Memory, Privacy, Security, Appearance, and Offline AI settings ($0 / ₹0).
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

        <section className="lg:col-span-8 glass-panel rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-100">
            {SECTIONS.find((s) => s.id === section)?.label} Settings
          </h2>

          {section === 'general' && (
            <div className="space-y-4">
              <div
                data-testid="settings-account-card"
                className="rounded-xl border border-slate-800 bg-slate-900/75 p-4 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-semibold text-sky-300">
                        {guestOnly ? 'Local Guest Mode' : 'Google Account & Cloud Sync'}
                      </p>
                      {guestOnly && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono border border-emerald-500/40 bg-emerald-500/15 text-emerald-200">
                          Active
                        </span>
                      )}
                    </div>
                    {guestOnly ? (
                      <p className="text-xs text-slate-300 mt-0.5">
                        All AI (Direct Gemini API &amp; Offline CPU), Voice, and Settings features work with just your Gemini API key — no Google account required.
                      </p>
                    ) : !authReady ? (
                      <p className="text-xs text-slate-400 mt-0.5">Checking sign-in status...</p>
                    ) : user ? (
                      <p className="text-xs text-slate-200 mt-0.5 truncate">
                        Signed in as <span className="font-semibold text-white">{user.displayName || user.email}</span>
                        {user.email ? <span className="text-slate-400"> · {user.email}</span> : null}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-400 mt-0.5">
                        Local Guest mode active. Sign in with Google optionally to sync tasks, notes, alarms, and contacts across devices.
                      </p>
                    )}
                  </div>
                  {!guestOnly && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {user ? (
                        <>
                          {onSyncGoogle && (
                            <button
                              type="button"
                              onClick={onSyncGoogle}
                              disabled={isSyncingGoogle}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingGoogle ? 'animate-spin' : ''}`} aria-hidden="true" />
                              <span>{isSyncingGoogle ? 'Syncing...' : 'Sync Calendar & Tasks'}</span>
                            </button>
                          )}
                          {onSignOut && (
                            <button
                              type="button"
                              onClick={onSignOut}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors cursor-pointer"
                            >
                              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Sign Out</span>
                            </button>
                          )}
                        </>
                      ) : (
                        onSignIn && (
                          <button
                            type="button"
                            onClick={onSignIn}
                            disabled={isSigningIn}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-700 disabled:text-slate-400 rounded-lg transition-colors cursor-pointer"
                          >
                            <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{isSigningIn ? 'Signing in...' : 'Sign In with Google'}</span>
                          </button>
                        )
                      )}
                    </div>
                  )}
                </div>
                {!guestOnly && authError && (
                  <p role="alert" className="text-xs text-rose-300 flex items-start gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{authError}</span>
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="operator-name-input" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Operator Address Name
                </label>
                <div className="flex items-center gap-2 max-w-sm">
                  <input
                    ref={operatorInputRef}
                    id="operator-name-input"
                    type="text"
                    value={settings.operatorName}
                    onChange={(e) => onUpdateSettings({ operatorName: e.target.value })}
                    placeholder="e.g. Sir, Boss, or your name"
                    className="flex-1 min-w-0 px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                  <VoiceDictationButton
                    value={settings.operatorName}
                    onChangeValue={(next) => onUpdateSettings({ operatorName: next })}
                    inputRef={operatorInputRef}
                    size="xs"
                    label="Dictate operator name"
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400">
                  Your display name for JARVIS greetings only. Do not paste API keys here.
                </p>
              </div>
              {renderToggleRow(
                'Zero-Budget Strict Mode ($0 / ₹0)',
                'Paid AI calls, paid image/video generation, and hidden subscriptions are permanently disabled.',
                true,
                () => undefined,
              )}
              {renderToggleRow(
                'Force Offline Mode',
                'Manually pause outbound cloud Gemini calls even when the device is online.',
                settings.offlineModeForced,
                () => onUpdateSettings({ offlineModeForced: !settings.offlineModeForced }),
              )}
            </div>
          )}

          {section === 'brain' && (
            <div className="space-y-4">
              <OnDeviceModelLoaderCard />

              <div
                data-testid="direct-gemini-key-card"
                className="rounded-xl border border-sky-500/35 bg-slate-900/85 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-sky-400" aria-hidden="true" />
                    <p className="text-xs font-semibold text-sky-200">
                      Direct Google AI Studio Gemini API Key
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                      keyStatus.hasKey
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                        : 'border-amber-400/35 bg-amber-500/10 text-amber-200'
                    }`}
                  >
                    {keyStatus.hasKey
                      ? keyStatus.source === 'android_keystore'
                        ? `Saved · AES-256 (${keyStatus.maskedKey})`
                        : `Saved · Local (${keyStatus.maskedKey})`
                      : 'No Personal Key Saved'}
                  </span>
                </div>

                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Works directly from your device without any backend proxy or login. On Android APK, your key is stored in hardware-backed <span className="font-mono text-slate-300">EncryptedSharedPreferences</span>.
                </p>

                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1 min-w-0">
                    <input
                      type={showApiKey ? 'text' : 'password'}
                      value={apiKeyDraft}
                      onChange={(e) => setApiKeyDraft(e.target.value)}
                      placeholder={
                        keyStatus.hasKey
                          ? 'Paste new AQ... or AIza... key to replace'
                          : 'Paste Google AI Studio key (AQ... or AIza...)'
                      }
                      aria-label="Personal Gemini API key"
                      data-testid="gemini-api-key-input"
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full pl-3 pr-9 py-2 text-xs font-mono text-slate-100 bg-slate-950 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey((v) => !v)}
                      aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <button
                    type="button"
                    data-testid="save-gemini-key-btn"
                    onClick={handleSaveGeminiKey}
                    className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg shrink-0 cursor-pointer"
                  >
                    Save Key
                  </button>
                  <button
                    type="button"
                    data-testid="test-gemini-key-btn"
                    onClick={() => void handleTestDirectKey()}
                    disabled={testingKey}
                    className="px-3 py-2 text-xs font-medium text-cyan-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-60 rounded-lg shrink-0 cursor-pointer"
                  >
                    {testingKey ? 'Testing...' : 'Test Key'}
                  </button>
                  {keyStatus.hasKey && (
                    <button
                      type="button"
                      data-testid="clear-gemini-key-btn"
                      onClick={handleClearGeminiKey}
                      className="px-3 py-2 text-xs font-medium text-rose-200 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 rounded-lg shrink-0 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {keyNotice && (
                  <p
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium ${
                      keyNotice.startsWith('Connection Successful') || keyNotice.startsWith('API key saved')
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                        : 'border-rose-500/35 bg-rose-500/10 text-rose-200'
                    }`}
                  >
                    {keyNotice}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3.5 space-y-2">
                  <p className="text-xs font-semibold text-cyan-300">Primary: Gemini Direct / Free Tier</p>
                  <p className="text-xs text-slate-300">
                    Status:{' '}
                    {keyStatus.hasKey ? (
                      <span className="text-emerald-300 font-medium">Personal Key Ready (Direct API)</span>
                    ) : discovery?.gemini.configured ? (
                      <span className="text-emerald-300 font-medium">Server Key Present</span>
                    ) : (
                      <span className="text-amber-300 font-medium">
                        {isDirectClientMode()
                          ? 'Add your Gemini API key above'
                          : 'Unconfigured — add a key above or configure server env'}
                      </span>
                    )}
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="settings-gemini-model" className="block text-[11px] text-slate-400">
                      Default Gemini Model (Text Chat)
                    </label>
                    <button
                      type="button"
                      data-testid="refresh-gemini-models-btn"
                      onClick={() => void handleRefreshLiveModels()}
                      disabled={refreshingModels}
                      className="inline-flex items-center gap-1 text-[10px] font-medium text-sky-300 hover:text-sky-200 disabled:opacity-60 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${refreshingModels ? 'animate-spin' : ''}`} aria-hidden="true" />
                      {refreshingModels ? 'Fetching...' : 'Refresh Models'}
                    </button>
                  </div>
                  <select
                    id="settings-gemini-model"
                    data-testid="settings-gemini-model-select"
                    value={
                      geminiModels.includes(keyStatus.model || settings.brain.selectedModels.gemini)
                        ? keyStatus.model || settings.brain.selectedModels.gemini
                        : DEFAULT_DIRECT_GEMINI_MODEL
                    }
                    onChange={(e) => {
                      const nextModel = e.target.value;
                      savePersonalGeminiModel(nextModel);
                      setKeyStatus(getSavedGeminiKeyStatus());
                      onUpdateSettings({
                        brain: {
                          ...settings.brain,
                          primaryBrain: 'gemini',
                          selectedModels: {
                            ...settings.brain.selectedModels,
                            gemini: nextModel,
                          },
                        },
                      });
                    }}
                    className="w-full px-2.5 py-1.5 text-xs font-mono text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                  >
                    {geminiModels.map((m) => (
                      <option key={m} value={m}>
                        {formatGeminiModelLabel(m)}
                      </option>
                    ))}
                  </select>

                  <label htmlFor="settings-gemini-vision-model" className="block text-[11px] text-slate-400 pt-1">
                    Screen Vision Model (Visual Coach &amp; Camera)
                  </label>
                  <select
                    id="settings-gemini-vision-model"
                    data-testid="settings-gemini-vision-model-select"
                    value={
                      geminiModels.includes(visionModel)
                        ? visionModel
                        : DEFAULT_DIRECT_GEMINI_VISION_MODEL
                    }
                    onChange={(e) => {
                      const nextVision = e.target.value;
                      savePersonalGeminiVisionModel(nextVision);
                      setVisionModel(nextVision);
                      setKeyStatus(getSavedGeminiKeyStatus());
                    }}
                    className="w-full px-2.5 py-1.5 text-xs font-mono text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                  >
                    {geminiModels.map((m) => (
                      <option key={m} value={m}>
                        {formatGeminiModelLabel(m)}
                      </option>
                    ))}
                  </select>

                  <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-sky-200">Auto-Smart Routing</p>
                      <p className="text-[11px] text-slate-400">
                        Use <span className="font-mono text-cyan-300">gemini-3.5-flash-lite</span> for voice/mood &amp; <span className="font-mono text-violet-300">gemini-4-hydrogen / gemini-helium</span> for vision &amp; reasoning.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoSmartRouting}
                      data-testid="auto-smart-routing-toggle"
                      onClick={() => {
                        const next = saveAutoSmartRoutingEnabled(!autoSmartRouting);
                        setAutoSmartRouting(next);
                        setKeyStatus(getSavedGeminiKeyStatus());
                        onUpdateSettings({
                          brain: {
                            ...settings.brain,
                            autoSmartRouting: next,
                          },
                        });
                      }}
                      className={`px-3 py-1 text-xs font-semibold rounded-lg shrink-0 cursor-pointer ${
                        autoSmartRouting
                          ? 'bg-sky-400 text-slate-950'
                          : 'bg-slate-800 text-slate-300 border border-slate-700'
                      }`}
                    >
                      {autoSmartRouting ? 'On' : 'Off'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 pt-1" data-testid="smart-gemini-tiers-grid">
                    {SMART_GEMINI_TIERS.map((tier) => {
                      const active = (keyStatus.model || settings.brain.selectedModels.gemini) === tier.id;
                      return (
                        <button
                          key={tier.id}
                          type="button"
                          onClick={() => {
                            savePersonalGeminiModel(tier.id);
                            setKeyStatus(getSavedGeminiKeyStatus());
                            onUpdateSettings({
                              brain: {
                                ...settings.brain,
                                primaryBrain: 'gemini',
                                selectedModels: {
                                  ...settings.brain.selectedModels,
                                  gemini: tier.id,
                                },
                              },
                            });
                          }}
                          className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-sky-500/20 border-sky-400/50 text-sky-100'
                              : 'bg-slate-950/80 border-slate-800 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          <p className="text-[11px] font-semibold truncate">{tier.tierLabel}</p>
                          <p className="text-[10px] font-mono text-cyan-300 truncate">{tier.id}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3.5 space-y-2">
                  <p className="text-xs font-semibold text-violet-300">Fallback: On-Device CPU &amp; Rules</p>
                  <p className="text-xs text-slate-300">
                    MediaPipe LiteRT executes offline queries strictly on <span className="font-mono text-emerald-300">CPU</span> (no OpenCL/GPU driver dependency).
                  </p>
                  <label htmlFor="settings-fallback-brain" className="block text-[11px] text-slate-400">
                    Offline / Fallback Strategy
                  </label>
                  <select
                    id="settings-fallback-brain"
                    value={settings.brain.fallbackBrain === 'gemini' ? 'gemini' : 'custom'}
                    onChange={(e) =>
                      onUpdateSettings({
                        brain: {
                          ...settings.brain,
                          fallbackBrain: e.target.value as AiBrainProviderId,
                        },
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                  >
                    <option value="gemini">Cloud Gemini Free Tier (When Online)</option>
                    <option value="custom">On-Device CPU Model + Local Rule Engine</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleCheckConnection(settings.brain.primaryBrain)}
                  disabled={checking}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {checking ? 'Checking...' : 'Check Connection'}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateCenter('brain')}
                  className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
                >
                  Open AI Brain Center
                </button>
              </div>

              {probe && (
                <div
                  data-testid="gemini-probe-result"
                  className={`p-3 rounded-lg border text-xs break-words ${
                    probe.ok
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                      : 'bg-rose-500/10 border-rose-500/35 text-rose-200'
                  }`}
                >
                  <strong>{probe.providerId}</strong> ({probe.modelTested}): {probe.message}
                  {probe.ok ? ` (${probe.latencyMs} ms)` : ''}
                </div>
              )}

              {settings.lastQuotaError && (
                <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-200 flex items-center justify-between gap-2">
                  <span>Last Quota Notice: {settings.lastQuotaError}</span>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ lastQuotaError: null })}
                    className="text-rose-300 underline cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              <p className="text-[11px] text-slate-400">
                On Android APK, your personal Gemini API key is stored encrypted inside <span className="font-mono text-slate-300">EncryptedSharedPreferences</span> and sent directly to Google AI Studio (<span className="font-mono text-slate-300">generativelanguage.googleapis.com</span>) with zero intermediary backend.
              </p>
            </div>
          )}

          {section === 'screen_coach' && (
            <div className="space-y-4" data-testid="settings-screen-coach-panel">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-500/30 bg-slate-900/75 p-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-100">
                      Screen Coach Status
                    </span>
                    <span
                      data-testid="settings-screen-coach-status"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                        screenCoach.status === 'active'
                          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                          : screenCoach.status === 'paused'
                            ? 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                            : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`w-1.5 h-1.5 rounded-full ${
                          screenCoach.status === 'active'
                            ? 'bg-emerald-400'
                            : screenCoach.status === 'paused'
                              ? 'bg-amber-400'
                              : 'bg-slate-500'
                        }`}
                      />
                      {screenCoach.status === 'active'
                        ? 'Active'
                        : screenCoach.status === 'paused'
                          ? 'Paused'
                          : 'Off'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Synced with the Screencasting Guide screen and Android notification shade.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="settings-screen-coach-toggle-btn"
                  onClick={() => {
                    const running = screenCoach.status === 'active' || screenCoach.status === 'paused';
                    setScreenCoach(running ? stopScreenCoachControl() : startScreenCoachControl());
                  }}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                    screenCoach.status === 'active' || screenCoach.status === 'paused'
                      ? 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/40'
                      : 'bg-sky-400 hover:bg-sky-300 text-slate-950'
                  }`}
                >
                  {screenCoach.status === 'active' || screenCoach.status === 'paused'
                    ? 'Stop Screen Coach'
                    : 'Start Screen Coach'}
                </button>
              </div>

              {renderToggleRow(
                'Privacy Pause',
                'Temporarily block all on-demand screen captures for banking, UPI, or password apps.',
                screenCoach.privacyPaused,
                () => setScreenCoach(setScreenCoachPrivacyPausedControl(!screenCoach.privacyPaused)),
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-slate-800/70">
                <div>
                  <p className="text-sm font-medium text-slate-100">Floating Dock Control Mode</p>
                  <p className="text-xs text-slate-400">
                    Choose whether JARVIS highlights targets only or runs guarded taps, typing &amp; navigation.
                  </p>
                </div>
                <div className="inline-flex rounded-lg bg-slate-950 border border-slate-700 p-0.5 shrink-0">
                  <button
                    type="button"
                    data-testid="settings-screen-coach-mode-guide"
                    onClick={() => setScreenCoach(setScreenCoachControlModeControl('guide'))}
                    className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                      screenCoach.controlMode === 'guide'
                        ? 'bg-sky-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Guide Only
                  </button>
                  <button
                    type="button"
                    data-testid="settings-screen-coach-mode-auto"
                    onClick={() => setScreenCoach(setScreenCoachControlModeControl('auto'))}
                    className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                      screenCoach.controlMode === 'auto'
                        ? 'bg-cyan-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Auto-Control
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-slate-800/70">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium text-slate-100">Screen Control (Accessibility)</p>
                    <span
                      data-testid="settings-accessibility-status"
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                        screenCoach.permissions.accessibility
                          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                          : 'bg-amber-500/10 border-amber-400/35 text-amber-200'
                      }`}
                    >
                      {screenCoach.permissions.accessibility ? 'Granted' : 'Missing'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    For sideloaded APKs (Android 13+), allow restricted settings in App Info → ⋮ menu if Accessibility is greyed out.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    data-testid="settings-open-app-info-btn"
                    onClick={() => openAndroidAppInfoControl()}
                    className="px-3 py-1.5 text-xs font-medium text-amber-200 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/35 rounded-lg cursor-pointer"
                  >
                    App Info
                  </button>
                  <button
                    type="button"
                    data-testid="settings-enable-accessibility-btn"
                    onClick={() => setScreenCoach(triggerScreenCoachPermission('accessibility'))}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
                  >
                    {screenCoach.permissions.accessibility ? 'Manage Accessibility' : 'Enable Accessibility'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-slate-800/70">
                <div>
                  <p className="text-sm font-medium text-slate-100">Overlay Auto-Hide Duration</p>
                  <p className="text-xs text-slate-400">
                    How long pulsing rings, arrows, and hint pills stay visible after each snap.
                  </p>
                </div>
                <select
                  aria-label="Overlay auto-hide duration"
                  value={screenCoach.overlayDurationSec}
                  onChange={(e) =>
                    setScreenCoach(
                      setScreenCoachOverlayDurationControl(
                        Number.parseInt(e.target.value, 10) as ScreenCoachOverlayDurationSec,
                      ),
                    )
                  }
                  className="px-3 py-1.5 text-xs font-mono text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                >
                  {SCREEN_COACH_DURATION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 py-2">
                <div>
                  <p className="text-xs text-slate-400">Active Screen Vision Model</p>
                  <p className="text-xs font-mono text-cyan-300">{visionModel}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSection('brain')}
                    className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
                  >
                    Change Model
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateCenter('screencast_guide')}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
                  >
                    Open Screencasting Guide
                  </button>
                </div>
              </div>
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
                'Read Aloud Responses (TTS)',
                'Automatically speak JARVIS replies using free system TTS.',
                settings.voice.voiceOutputEnabled,
                () =>
                  onUpdateSettings({
                    voice: { ...settings.voice, voiceOutputEnabled: !settings.voice.voiceOutputEnabled },
                  }),
              )}
              <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                Voice screen-unlock works only in native APK build, not in browser.
              </p>
              <button
                type="button"
                onClick={() => onNavigateCenter('voice')}
                className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                Open Voice Center
              </button>
            </div>
          )}

          {section === 'memory' && (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                Personal Memory stores preferences, favorite apps, important notes, and conversation summaries locally ({settings.brain.memorySizeTokens.toLocaleString()} token context window). Sensitive credentials require explicit confirmation.
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigateCenter('memory')}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
                >
                  Open Personal Memory
                </button>
                {onClearConversationMemory && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearConversationMemory();
                      setClearedBanner(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Clear Conversation Memory
                  </button>
                )}
              </div>
              {clearedBanner && (
                <p className="text-xs text-emerald-300">Saved conversation history cleared.</p>
              )}
            </div>
          )}

          {section === 'privacy' && (
            <div>
              {renderToggleRow(
                'Strict PII Redaction in Cloud Prompts',
                'Avoid forwarding phone numbers, emails, or sensitive fields to cloud AI without permission.',
                settings.privacyStrictPii,
                () => onUpdateSettings({ privacyStrictPii: !settings.privacyStrictPii }),
              )}
              {renderToggleRow(
                'Local-Only Offline Mode',
                'Keep all chats on your on-device CPU model or local command engine with zero cloud traffic.',
                settings.offlineModeForced,
                () => onUpdateSettings({ offlineModeForced: !settings.offlineModeForced }),
              )}
            </div>
          )}

          {section === 'security' && (
            <div>
              {renderToggleRow(
                'Confirm Outbound Phone Calls',
                'Ask explicit confirmation before dialing contacts.',
                settings.securityGates.confirmCalls,
                () => onUpdateSecurityGates({ confirmCalls: !settings.securityGates.confirmCalls }),
              )}
              {renderToggleRow(
                'Confirm Video Calls',
                'Ask explicit confirmation before launching WhatsApp video calls.',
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
                'Confirm File Deletes & Memory Wipes',
                'Always confirm destructive storage, task, note, or code execution actions.',
                settings.securityGates.confirmFileDeletes,
                () =>
                  onUpdateSecurityGates({
                    confirmFileDeletes: !settings.securityGates.confirmFileDeletes,
                  }),
              )}
              {renderToggleRow(
                'Confirm System Shutdown',
                'Require confirmation before power-off or restart sequences.',
                settings.securityGates.confirmShutdown,
                () =>
                  onUpdateSecurityGates({
                    confirmShutdown: !settings.securityGates.confirmShutdown,
                  }),
              )}
              {renderToggleRow(
                'Confirm Critical Automation',
                'Prompt confirmation before running system-wide automation modes.',
                settings.securityGates.confirmCriticalAutomation,
                () =>
                  onUpdateSecurityGates({
                    confirmCriticalAutomation: !settings.securityGates.confirmCriticalAutomation,
                  }),
              )}

              <div className="mt-5 pt-5 border-t border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-100">Owner Voice Authorization</p>
                    <p className="text-xs text-slate-400">
                      Require a personal passphrase or PIN fallback before sensitive confirmations.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={ownerAuth.enabled}
                    onClick={() => setOwnerAuth((prev) => ({ ...prev, enabled: !prev.enabled }))}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg shrink-0 cursor-pointer ${
                      ownerAuth.enabled
                        ? 'bg-emerald-400 text-slate-950'
                        : 'bg-slate-800 text-slate-300 border border-slate-700'
                    }`}
                  >
                    {ownerAuth.enabled ? 'On' : 'Off'}
                  </button>
                </div>

                <p className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
                  Local voice-passphrase convenience only — NOT secure biometric speaker verification. Pitch comparison is not used, and browser apps cannot unlock a locked phone.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="settings-owner-pass" className="block text-xs text-slate-300">
                      Passphrase
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        ref={authPassRef}
                        id="settings-owner-pass"
                        type="text"
                        value={ownerAuth.passphrase}
                        onChange={(e) => setOwnerAuth((prev) => ({ ...prev, passphrase: e.target.value }))}
                        placeholder="e.g. alpha shield"
                        className="flex-1 min-w-0 px-3 py-2 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
                      />
                      <VoiceDictationButton
                        value={ownerAuth.passphrase}
                        onChangeValue={(next) => setOwnerAuth((prev) => ({ ...prev, passphrase: next }))}
                        inputRef={authPassRef}
                        size="xs"
                        label="Dictate passphrase"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="settings-owner-pin" className="block text-xs text-slate-300">
                      PIN Fallback
                    </label>
                    <input
                      id="settings-owner-pin"
                      type="password"
                      inputMode="numeric"
                      value={ownerAuth.pin}
                      onChange={(e) => setOwnerAuth((prev) => ({ ...prev, pin: e.target.value }))}
                      placeholder="4–8 digit PIN"
                      className="w-full px-3 py-2 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {section === 'appearance' && (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                Dark Navy glassmorphism theme with customizable Electric Blue, Cyan, or Subtle Purple glow accents.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  { id: 'electric_blue' as const, label: 'Electric Blue', swatch: 'bg-sky-400' },
                  { id: 'cyan' as const, label: 'Cyber Cyan', swatch: 'bg-cyan-400' },
                  { id: 'purple' as const, label: 'Subtle Purple', swatch: 'bg-violet-400' },
                ].map((opt) => {
                  const selected = (settings.themeAccent || 'electric_blue') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ themeAccent: opt.id })}
                      className={`p-3 rounded-xl border text-left flex items-center gap-3 cursor-pointer ${
                        selected
                          ? 'bg-sky-500/20 border-sky-400/50 text-slate-100'
                          : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <span className={`w-4 h-4 rounded-full ${opt.swatch} shrink-0`} aria-hidden="true" />
                      <span className="text-xs font-semibold">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {section === 'offline_ai' && (
            <div className="space-y-4">
              <OnDeviceModelLoaderCard compact />

              {renderToggleRow(
                'Force Offline Mode',
                'Manually pause cloud Gemini calls and use the on-device MediaPipe CPU model + local rule engine.',
                settings.offlineModeForced,
                () => onUpdateSettings({ offlineModeForced: !settings.offlineModeForced }),
              )}
              <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-4 space-y-2">
                <p className="text-xs font-semibold text-slate-200">6GB RAM On-Device CPU Profile</p>
                <p className="text-xs text-slate-400">
                  Backend: <span className="font-mono text-emerald-300">LlmInference.Backend.CPU</span> (OpenCL/GPU bypassed for Qualcomm Adreno compatibility)
                </p>
                <p className="text-xs text-slate-400">
                  Token &amp; Sampling Limits: <span className="font-mono text-cyan-300">maxTokens: 512 · topK: 40 · temp: 0.7</span>
                </p>
                <p className="text-xs text-slate-400">
                  Storage Access: Android SAF (<span className="font-mono text-slate-300">ACTION_OPEN_DOCUMENT</span>) copied once into private sandbox (<span className="font-mono text-slate-300">files/models/</span>).
                </p>
              </div>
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
                'Allow safe workflows like Study Mode or Coding Mode to launch immediately while sensitive actions ask confirmation.',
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
