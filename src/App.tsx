import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { AlertCircle, BellRing, ExternalLink, X } from 'lucide-react';
import {
  clearGoogleAccessToken,
  completeGoogleRedirectSignIn,
  connectGoogleWorkspace,
  formatGoogleAuthError,
  getAuthEnvironment,
  getExternalWebLoginUrl,
  getGoogleAccessToken,
  isWebViewBlockedAuthError,
  logOut,
  signInWithGoogle,
  subscribeGoogleAuth,
} from './lib/firebase';
import {
  pushAlarmToGoogleCalendar,
  pushEventToGoogleCalendar,
  pushTaskToGoogleTasks,
  syncGoogleCalendarAndTasks,
} from './lib/googleWorkspace';
import { isDirectClientMode, resolveApiUrl } from './lib/api';
import {
  generateDirectGeminiText,
  getSavedGeminiKeyStatus,
} from './lib/directGemini';
import {
  adjustNativeVolume,
  answerNativeCall,
  cancelNativeAlarm,
  collectHardwareSnapshot,
  endNativeCall,
  getIncomingNativeNotifications,
  hasNativeContactsPermission,
  isNativeAndroid,
  launchInstalledApp,
  markIncomingNativeNotificationRead,
  openExternalUrl,
  openNativeSystemPanel,
  placeNativePhoneCall,
  requestNativeContactsPermission,
  scheduleNativeAlarm,
  searchNativeContacts,
  setNativeArenaActive,
  setNativeFlashlight,
  setNativeMicrophoneMute,
  setNativeSpeakerphone,
  speakNativeOrWeb,
  startNativeAlarmSound,
  stopNativeAlarmSound,
} from './lib/nativeBridge';
import {
  deleteCloudContact,
  deleteCloudItem,
  loadCloudSettings,
  loadCloudWorkspace,
  saveCloudContact,
  saveCloudItem,
  saveCloudSettings,
  upsertJarvisUserProfile,
} from './lib/jarvisStore';
import {
  DEFAULT_JARVIS_SETTINGS,
  INITIAL_HOTSPOT_DEVICES,
  INITIAL_WIFI_NETWORKS,
  INITIAL_WORKSPACE_STATE,
} from './data/jarvisSeed';
import type {
  ActiveCallSession,
  ActivityCategory,
  ActivityLogEntry,
  AgentCollaborationStep,
  AgentRole,
  AppMode,
  BrainTelemetry,
  ChatMessage,
  ConsoleActivityEvent,
  ContactMatch,
  ContactProfile,
  DeviceHardwareSnapshot,
  GoogleSyncStatus,
  HotspotDevice,
  JarvisActionPlan,
  JarvisAlarm,
  JarvisCalendarEvent,
  JarvisContact,
  JarvisFeelPhase,
  JarvisSettingsState,
  JarvisWorkspaceState,
  MemoryCategory,
  MemoryLayer,
  OrbState,
  PendingConfirmation,
  RoutinePeriod,
  SpeedTestResult,
  TaskPriority,
  VoiceTelemetry,
  WifiNetworkEntry,
  WorkspaceTab,
} from './types/jarvis';
import {
  ALARM_MIN_DURATION_MS,
  ALARM_RING_INTERVAL_MS,
  advanceWorkflowStep,
  buildOfflineFallbackPlan,
  findMatchingAlarm,
  formatAlarmTime,
  formatJarvisResponse,
  formatTimerCountdown,
  mergeIncomingNotifications,
  normalizeInternationalPhone,
  parseAlarmTime,
  parseLocalCommand,
  parseTimerDurationSeconds,
  parseVoiceConfirmationCommand,
} from './utils/jarvisCommands';
import {
  DEFAULT_PHONE_APPS,
  buildWaMeUrl,
  getDueScheduledMessages,
  loadCustomApps,
  loadScheduledMessages,
  saveScheduledMessages,
  type ScheduledWhatsAppMessage,
} from './utils/appCentre';
import {
  extractYouTubeQuery,
  type ExecutableCommandStep,
} from './utils/commandRoutines';
import {
  buildYouTubePlaybackUrls,
  executeYouTubeCommand,
  parseYouTubeVoiceIntent,
} from './utils/youtubeAutomation';
import {
  clampSettingPercent,
  executeSettingsCommand,
  parseSettingsIntent,
  type SettingsExecutionReport,
  type SettingsParsedIntent,
} from './utils/settingsAutomation';
import {
  executeMultiAppWorkflow,
  loadMultiAppPresets,
  parseMultiAppWorkflow,
  type MultiAppExecutionResult,
  type MultiAppWorkflowPlan,
  type MultiAppWorkflowPreset,
} from './utils/multiAppWorkflow';
import {
  executeUniversalAppAction,
  parseUniversalAppCommand,
} from './utils/universalAutomation';
import {
  createWhatsAppPendingQueue,
  WA_UNDO_WINDOW_MS,
  type PendingWhatsAppItem,
} from './utils/whatsappAutomation';
import {
  createTerminalLog,
  parseJarvisCli,
  type TerminalLogEntry,
} from './utils/terminalCli';
import {
  buildAiContextMemoryDigest,
  clearMemoriesForLayer,
  contactToMatch,
  createActivityEntry,
  isChatExcluded,
  isMemoryLayerEnabled,
  loadExcludedChats,
  loadMemoryLayerSettings,
  saveMemoryLayerSettings,
  searchJarvisContacts,
  shouldRequireSecurityConfirmation,
  upsertThreeLayerMemory,
  type MemoryLayerSettings,
} from './utils/jarvisV2Engine';
import { buildAgentCollaborationTrace } from './utils/multiAgentEngine';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TopBar } from './components/TopBar';
import { SidebarNav } from './components/SidebarNav';
import { CommandCenterView } from './components/CommandCenterView';
import {
  loadVfxSfxMuted,
  saveVfxSfxMuted,
} from './utils/holographicTimeline';
import { BrainCenterView } from './components/BrainCenterView';
import { VoiceCenterView } from './components/VoiceCenterView';
import { ProductivityView } from './components/ProductivityView';
import { ContactsCenterView } from './components/ContactsCenterView';
import { AppCentreView } from './components/AppCentreView';
import { CommandsView, type CommandStepExecutionResult } from './components/CommandsView';
import { ConnectivityCenterView } from './components/ConnectivityCenterView';
import { HardwareCenterView } from './components/HardwareCenterView';
import { MemoryCenterView } from './components/MemoryCenterView';
import { ActivityCenterView } from './components/ActivityCenterView';
import { SettingsCenterView } from './components/SettingsCenterView';
import { ScreencastingGuideView } from './components/ScreencastingGuideView';
import { DesktopCodeView } from './components/DesktopCodeView';
import { ConfirmationDialog } from './components/ConfirmationDialog';
import { HorizontalModeDeck } from './components/HorizontalModeDeck';
import { JarvisAiShell } from './components/ai/JarvisAiShell';
import { JarvisTerminalDrawer } from './components/JarvisTerminalDrawer';
import { AppAwareChatScreen } from './appAware/ui/AppAwareChatScreen';
import { WhatsAppModeWorkspace } from './components/whatsapp/WhatsAppModeWorkspace';
import { GlobalGestureShell } from './components/shell/GlobalGestureShell';
import { HomeStudioView } from './components/HomeStudioView';
import { ChronosQuantumSuite } from './chronos/ChronosQuantumSuite';
import type { ChronosTabId, SuiteModuleId } from './chronos/types';
import type { GlobalDeckPage } from './utils/globalGestures';
import { SEED_DEMO_CONTACT_IDS, isWaDemoContactsCleared } from './utils/whatsappMode';
import {
  SCHEDULE_UPDATED_EVENT,
  evaluateFocusGuardState,
  loadScheduleTasks,
} from './utils/chronosSchedule';
import {
  applyHomeThemeCssVars,
  loadHomeStudioConfig,
  saveHomeStudioConfig,
  type HomeStudioConfig,
} from './utils/homeStudio';
import {
  loadNameAnimationConfig,
  type NameAnimationConfig,
} from './utils/decryptText';
import {
  loadSharedAnimationSettings,
  type SharedAnimationSettings,
} from './utils/animationTagRegistry';
import {
  loadOperatorVideoBlob,
  loadOperatorVideoSettings,
  saveOperatorVideoSettings,
  type OperatorVideoSettings,
} from './utils/videoBannerEngine';
import {
  WALLPAPER_HUD_VIGNETTE,
  hydrateCustomBannerWallpaper,
  loadCustomBannerWallpaperSync,
  type CustomBannerWallpaperConfig,
} from './utils/wallpaperEngine';
import {
  JARVIS_TASKS_STORAGE_KEY,
  getActivePersonaPayload,
} from './utils/voicePersona';
import {
  buildOnDevicePromptWithPersona,
  emitHybridFallbackToast,
  generateLocalOnDeviceResponse,
  getRoutingDecisionForCurrentState,
  subscribeHybridFallbackToast,
} from './utils/localLlmEngine';
import { startScreenCoachControl } from './utils/screenCoach';
import { loadLocalAgentContext } from './utils/localAgentMemory';

const STORAGE_KEY = 'jarvis_workspace_state_v2';
const LEGACY_STORAGE_KEY = 'jarvis_workspace_state_v1';
const SETTINGS_STORAGE_KEY = 'jarvis_settings_v2';
const CHAT_HISTORY_STORAGE_KEY = 'jarvis_chat_history_v1';
const LAST_ALARM_MINUTE_KEY = 'jarvis_last_alarm_minute_v1';

function loadSavedChatHistory(): JarvisWorkspaceState['messages'] {
  try {
    const raw = localStorage.getItem(CHAT_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadLocalWorkspace(): JarvisWorkspaceState {
  try {
    const savedHistory = loadSavedChatHistory();
    const raw =
      localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) {
      return savedHistory.length > 0
        ? { ...INITIAL_WORKSPACE_STATE, messages: savedHistory }
        : INITIAL_WORKSPACE_STATE;
    }
    const parsed = JSON.parse(raw) as Partial<JarvisWorkspaceState>;
    const hydratedMessages =
      Array.isArray(parsed.messages) && parsed.messages.length > 0
        ? parsed.messages
        : savedHistory.length > 0
          ? savedHistory
          : INITIAL_WORKSPACE_STATE.messages;
    const demoCleared = isWaDemoContactsCleared();
    const rawContacts = Array.isArray(parsed.contacts)
      ? parsed.contacts
      : INITIAL_WORKSPACE_STATE.contacts;
    return {
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : INITIAL_WORKSPACE_STATE.tasks,
      routines: Array.isArray(parsed.routines)
        ? parsed.routines
        : INITIAL_WORKSPACE_STATE.routines,
      notes: Array.isArray(parsed.notes) ? parsed.notes : INITIAL_WORKSPACE_STATE.notes,
      alarms: Array.isArray(parsed.alarms) ? parsed.alarms : INITIAL_WORKSPACE_STATE.alarms,
      timers: Array.isArray(parsed.timers) ? parsed.timers : INITIAL_WORKSPACE_STATE.timers,
      events: Array.isArray(parsed.events) ? parsed.events : INITIAL_WORKSPACE_STATE.events,
      preferences: Array.isArray(parsed.preferences)
        ? parsed.preferences
        : INITIAL_WORKSPACE_STATE.preferences,
      memories: Array.isArray(parsed.memories)
        ? parsed.memories
        : INITIAL_WORKSPACE_STATE.memories,
      contacts: demoCleared
        ? rawContacts.filter((c) => !SEED_DEMO_CONTACT_IDS.has(c.id))
        : rawContacts,
      whatsappThreads: demoCleared
        ? []
        : Array.isArray(parsed.whatsappThreads)
          ? parsed.whatsappThreads
          : INITIAL_WORKSPACE_STATE.whatsappThreads,
      workflows: Array.isArray(parsed.workflows)
        ? parsed.workflows
        : INITIAL_WORKSPACE_STATE.workflows,
      notifications: Array.isArray(parsed.notifications)
        ? parsed.notifications
        : INITIAL_WORKSPACE_STATE.notifications,
      activities: Array.isArray(parsed.activities)
        ? parsed.activities
        : INITIAL_WORKSPACE_STATE.activities,
      messages: hydratedMessages,
    };
  } catch {
    return INITIAL_WORKSPACE_STATE;
  }
}

function loadLocalSettings(): JarvisSettingsState {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_JARVIS_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<JarvisSettingsState>;
    const rawGeminiModel = parsed.brain?.selectedModels?.gemini;
    const unsupportedModelPattern =
      /(?:carbon|neon|argon|imagen|veo|nano-banana|genie|lyria|^gemini-pro$)/i;
    const normalizedGeminiModel =
      rawGeminiModel && !unsupportedModelPattern.test(rawGeminiModel)
        ? rawGeminiModel
        : DEFAULT_JARVIS_SETTINGS.brain.selectedModels.gemini;
    const rawPrimary = String(parsed.brain?.primaryBrain || 'gemini');
    const normalizedPrimary =
      rawPrimary === 'ollama' || rawPrimary === 'lmstudio' || rawPrimary === 'custom'
        ? rawPrimary
        : 'gemini';
    const rawFallback = String(parsed.brain?.fallbackBrain || 'custom');
    const normalizedFallback =
      rawFallback === 'gemini' ||
      rawFallback === 'ollama' ||
      rawFallback === 'lmstudio' ||
      rawFallback === 'custom'
        ? rawFallback
        : 'custom';

    return {
      ...DEFAULT_JARVIS_SETTINGS,
      ...parsed,
      securityGates: {
        ...DEFAULT_JARVIS_SETTINGS.securityGates,
        ...(parsed.securityGates ?? {}),
      },
      brain: {
        ...DEFAULT_JARVIS_SETTINGS.brain,
        ...(parsed.brain ?? {}),
        primaryBrain: normalizedPrimary,
        fallbackBrain: normalizedFallback,
        selectedModels: {
          ...DEFAULT_JARVIS_SETTINGS.brain.selectedModels,
          gemini: normalizedGeminiModel,
          ollama:
            parsed.brain?.selectedModels?.ollama ||
            DEFAULT_JARVIS_SETTINGS.brain.selectedModels.ollama,
          lmstudio:
            parsed.brain?.selectedModels?.lmstudio ||
            DEFAULT_JARVIS_SETTINGS.brain.selectedModels.lmstudio,
          custom:
            parsed.brain?.selectedModels?.custom ||
            DEFAULT_JARVIS_SETTINGS.brain.selectedModels.custom,
        },
      },
      voice: {
        ...DEFAULT_JARVIS_SETTINGS.voice,
        ...(parsed.voice ?? {}),
      },
    };
  } catch {
    return DEFAULT_JARVIS_SETTINGS;
  }
}

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function playGentleChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const tones = [
      { freq: 587.33, start: 0, duration: 0.35 },
      { freq: 783.99, start: 0.38, duration: 0.45 },
    ];
    for (const tone of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(tone.freq, ctx.currentTime + tone.start);
      gain.gain.setValueAtTime(0.18, ctx.currentTime + tone.start);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + tone.start + tone.duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + tone.start);
      osc.stop(ctx.currentTime + tone.start + tone.duration);
    }
    setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 1000);
  } catch {
    // Audio playback blocked or unavailable
  }
}

export function AppContent() {
  const [showChronosQuantum, setShowChronosQuantum] = useState(false);
  const [sfxMuted, setSfxMuted] = useState<boolean>(() => loadVfxSfxMuted());
  const toggleSfxMute = useCallback(() => {
    setSfxMuted((prev) => {
      const next = !prev;
      saveVfxSfxMuted(next);
      return next;
    });
  }, []);
  const [cqLaunchTarget, setCqLaunchTarget] = useState<{
    module: SuiteModuleId;
    tab: ChronosTabId;
    nonce: number;
    openLockNonce: number;
  }>({ module: 'chronos', tab: 'clock', nonce: 0, openLockNonce: 0 });
  const [focusGuardSnapshot, setFocusGuardSnapshot] = useState(() =>
    evaluateFocusGuardState(loadScheduleTasks()),
  );
  const openChronosSuite = (module: SuiteModuleId, tab: ChronosTabId = 'clock', openLock = false) => {
    setCqLaunchTarget((prev) => ({
      module,
      tab,
      nonce: prev.nonce + 1,
      openLockNonce: openLock ? prev.openLockNonce + 1 : prev.openLockNonce,
    }));
    setShowChronosQuantum(true);
  };
  useEffect(() => {
    const refresh = () => setFocusGuardSnapshot(evaluateFocusGuardState(loadScheduleTasks()));
    refresh();
    window.addEventListener(SCHEDULE_UPDATED_EVENT, refresh);
    window.addEventListener('storage', refresh);
    const id = window.setInterval(refresh, 10_000);
    return () => {
      window.removeEventListener(SCHEDULE_UPDATED_EVENT, refresh);
      window.removeEventListener('storage', refresh);
      window.clearInterval(id);
    };
  }, []);
  const [appMode, setAppMode] = useState<AppMode>('home');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('whatsapp');
  const [showAppCentreGrid, setShowAppCentreGrid] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [workspace, setWorkspace] = useState<JarvisWorkspaceState>(loadLocalWorkspace);
  const [memoryLayerSettings, setMemoryLayerSettings] = useState<MemoryLayerSettings>(() =>
    loadMemoryLayerSettings(),
  );
  const [settings, setSettings] = useState<JarvisSettingsState>(loadLocalSettings);
  const [homeConfig, setHomeConfig] = useState<HomeStudioConfig>(() => loadHomeStudioConfig());
  const [bannerWallpaper, setBannerWallpaper] = useState<CustomBannerWallpaperConfig>(() =>
    loadCustomBannerWallpaperSync(),
  );
  const [nameAnimationConfig, setNameAnimationConfig] = useState<NameAnimationConfig>(() =>
    loadNameAnimationConfig(),
  );
  const [sharedAnimationSettings, setSharedAnimationSettings] = useState<SharedAnimationSettings>(() =>
    loadSharedAnimationSettings(),
  );
  const [videoSettings, setVideoSettings] = useState<OperatorVideoSettings>(() =>
    loadOperatorVideoSettings(),
  );
  const [videoObjectUrl, setVideoObjectUrl] = useState<string | null>(null);
  const [videoPlaybackCommand, setVideoPlaybackCommand] = useState<{
    state: 'playing' | 'paused';
    replayKey: number;
  }>({ state: 'playing', replayKey: 0 });
  const [headerWordmarkReplayKey, setHeaderWordmarkReplayKey] = useState(0);
  const videoObjectUrlRef = useRef<string | null>(null);
  const authEnv = useMemo(() => getAuthEnvironment(), []);
  const isGuestMode = authEnv.isAndroidWebView;
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(() => authEnv.isAndroidWebView);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [googleSyncStatus, setGoogleSyncStatus] = useState<GoogleSyncStatus>({
    state: 'idle',
    message: null,
    lastSyncedAt: null,
    calendarPermission: 'unknown',
    tasksPermission: 'unknown',
  });

  const [isProcessing, setIsProcessing] = useState(false);
  const [orbState, setOrbState] = useState<OrbState>('idle');
  const [feelPhase, setFeelPhase] = useState<JarvisFeelPhase>('Monitoring');
  const [agentTrace, setAgentTrace] = useState<AgentCollaborationStep[]>([]);
  const [selectedWhatsAppContact, setSelectedWhatsAppContact] = useState<JarvisContact | null>(null);
  const [scheduledMessages, setScheduledMessages] = useState<ScheduledWhatsAppMessage[]>(() =>
    loadScheduledMessages(),
  );
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [launchAction, setLaunchAction] = useState<{ label: string; url: string } | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null);
  const [autoListenForConfirmation, setAutoListenForConfirmation] = useState(false);
  const [ringingAlarm, setRingingAlarm] = useState<JarvisAlarm | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [consoleEvents, setConsoleEvents] = useState<ConsoleActivityEvent[]>([]);
  const [externalWaCameraReq, setExternalWaCameraReq] = useState<{
    mode: 'ar' | 'standard';
    nonce: number;
  } | null>(null);
  const [multiAppPendingUndo, setMultiAppPendingUndo] = useState<PendingWhatsAppItem | null>(null);
  const multiAppPauseRef = useRef<{
    confId: string;
    plan: MultiAppWorkflowPlan;
    priorResult: MultiAppExecutionResult;
  } | null>(null);
  const multiAppWaQueueRef = useRef<ReturnType<typeof createWhatsAppPendingQueue> | null>(null);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [terminalLogs, setTerminalLogs] = useState<TerminalLogEntry[]>(() => [
    createTerminalLog('agent', 'Coordinator', 'JARVIS OS v2 Kernel online. CLI mode ready.'),
  ]);

  const pushTerminalLog = useCallback(
    (
      level: TerminalLogEntry['level'],
      source: string,
      message: string,
      extra?: { httpStatus?: number; jsonPayload?: Record<string, unknown> | unknown[] },
    ) => {
      setTerminalLogs((prev) => [...prev.slice(-149), createTerminalLog(level, source, message, extra)]);
    },
    [],
  );

  // Connectivity Center state
  const [wifiNetworks, setWifiNetworks] = useState<WifiNetworkEntry[]>(INITIAL_WIFI_NETWORKS);
  const [hotspotEnabled, setHotspotEnabled] = useState(true);
  const [hotspotDevices, setHotspotDevices] = useState<HotspotDevice[]>(INITIAL_HOTSPOT_DEVICES);
  const [lastSpeedTest, setLastSpeedTest] = useState<SpeedTestResult | null>(null);

  // Brain & Voice telemetry
  const [brainTelemetry, setBrainTelemetry] = useState<BrainTelemetry>({
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    lastLatencyMs: null,
    avgLatencyMs: null,
    requestCount: 0,
    activeProviderUsed: DEFAULT_JARVIS_SETTINGS.brain.primaryBrain,
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  });

  const [voiceTelemetry, setVoiceTelemetry] = useState<VoiceTelemetry>({
    state: 'idle',
    lastCommand: '',
    confidenceScore: null,
    voiceLatencyMs: null,
    availableMicrophones: [{ id: 'default', label: 'System Default Microphone' }],
  });

  const [hardware, setHardware] = useState<DeviceHardwareSnapshot>(() => ({
    platform: typeof navigator !== 'undefined' ? navigator.platform : 'Web',
    cpuModel: 'Host CPU',
    cpuCores: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4,
    cpuUsageLabel: 'Checking...',
    gpuRenderer: 'Detecting...',
    ramTotalMb: null,
    ramFreeMb: null,
    storageTotalGb: null,
    storageFreeGb: null,
    storageHealthLabel: 'Healthy',
    batteryLevel: null,
    batteryCharging: false,
    batteryTempC: null,
    cpuTempC: null,
    camerasCount: 0,
    microphonesCount: 0,
    usbDevices: [],
    bluetoothEnabled: null,
    bluetoothDevices: [],
    wifiEnabled: typeof navigator !== 'undefined' ? navigator.onLine : null,
    wifiSsid: INITIAL_WIFI_NETWORKS.find((n) => n.connected)?.ssid ?? null,
    wifiSignalDbm: INITIAL_WIFI_NETWORKS.find((n) => n.connected)?.signalDbm ?? null,
    hotspotEnabled: true,
    networkInterfaces: [],
    flashlightOn: false,
    volumePercent: 60,
    brightnessPercent: 80,
    notificationsPaused: false,
    focusModeEnabled: false,
  }));

  const lastTriggeredMinuteRef = useRef<string>(
    (() => {
      try {
        return localStorage.getItem(LAST_ALARM_MINUTE_KEY) || '';
      } catch {
        return '';
      }
    })(),
  );
  const scheduledMessagesRef = useRef(scheduledMessages);
  scheduledMessagesRef.current = scheduledMessages;
  const alarmsRef = useRef(workspace.alarms);
  alarmsRef.current = workspace.alarms;
  const hardwareRef = useRef(hardware);
  hardwareRef.current = hardware;
  const pendingConfirmationRef = useRef<PendingConfirmation | null>(null);
  pendingConfirmationRef.current = pendingConfirmation;
  const activeCallRef = useRef<ActiveCallSession | null>(null);
  activeCallRef.current = activeCall;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const contactsRef = useRef(workspace.contacts);
  contactsRef.current = workspace.contacts;

  useEffect(() => {
    saveScheduledMessages(scheduledMessages);
  }, [scheduledMessages]);

  const [hybridFallbackToast, setHybridFallbackToast] = useState<string | null>(null);
  useEffect(() => {
    let timer: number | null = null;
    const unsubscribe = subscribeHybridFallbackToast((msg) => {
      setHybridFallbackToast(msg);
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setHybridFallbackToast(null);
      }, 4500);
    });
    return () => {
      unsubscribe();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);

  // Persist workspace and dedicated chat/search history locally
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
      localStorage.setItem(JARVIS_TASKS_STORAGE_KEY, JSON.stringify(workspace.tasks));
      localStorage.setItem(CHAT_HISTORY_STORAGE_KEY, JSON.stringify(workspace.messages));
    } catch {
      // Storage quota error ignored
    }
  }, [workspace]);

  // Persist settings locally
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Storage quota error ignored
    }
  }, [settings]);

  // Persist Home Studio V3 config & apply live CSS theme variables
  useEffect(() => {
    saveHomeStudioConfig(homeConfig);
  }, [homeConfig]);

  useEffect(() => {
    applyHomeThemeCssVars(homeConfig.themeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hydrate full-res custom wallpaper & operator video from IndexedDB on launch & sync custom events
  useEffect(() => {
    let active = true;
    void hydrateCustomBannerWallpaper().then((hydrated) => {
      if (active) setBannerWallpaper(hydrated);
    });
    void loadOperatorVideoBlob()
      .then((record) => {
        if (!active) return;
        if (record?.blob) {
          const nextUrl = URL.createObjectURL(record.blob);
          const prevUrl = videoObjectUrlRef.current;
          videoObjectUrlRef.current = nextUrl;
          setVideoObjectUrl(nextUrl);
          if (prevUrl && prevUrl !== nextUrl) {
            URL.revokeObjectURL(prevUrl);
          }
        } else {
          const current = loadOperatorVideoSettings();
          if (current.hasStoredVideo && current.sourceType === 'upload') {
            const recovered = saveOperatorVideoSettings({
              ...current,
              sourceType: 'none',
              hasStoredVideo: false,
            });
            setVideoSettings(recovered);
          }
        }
      })
      .catch(() => {
        // Gracefully ignore IndexedDB availability failures without altering saved name
      });
    const onWallpaperChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<CustomBannerWallpaperConfig>).detail;
      if (detail) setBannerWallpaper(detail);
    };
    const onAnimChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<NameAnimationConfig>).detail;
      if (detail) setNameAnimationConfig(detail);
    };
    const onSharedAnimChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<SharedAnimationSettings>).detail;
      if (detail) setSharedAnimationSettings(detail);
    };
    const onVideoCfgChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<OperatorVideoSettings>).detail;
      if (detail) setVideoSettings(detail);
    };
    const onRetriggerDecrypt = () => {
      setHeaderWordmarkReplayKey((k) => k + 1);
    };
    window.addEventListener('jarvis-wallpaper-changed', onWallpaperChanged);
    window.addEventListener('jarvis-name-animation-changed', onAnimChanged);
    window.addEventListener('jarvis-animation-tag-changed', onSharedAnimChanged);
    window.addEventListener('jarvis-operator-video-changed', onVideoCfgChanged);
    window.addEventListener('jarvis-retrigger-decrypt', onRetriggerDecrypt);
    return () => {
      active = false;
      window.removeEventListener('jarvis-wallpaper-changed', onWallpaperChanged);
      window.removeEventListener('jarvis-name-animation-changed', onAnimChanged);
      window.removeEventListener('jarvis-animation-tag-changed', onSharedAnimChanged);
      window.removeEventListener('jarvis-operator-video-changed', onVideoCfgChanged);
      window.removeEventListener('jarvis-retrigger-decrypt', onRetriggerDecrypt);
      if (videoObjectUrlRef.current) {
        URL.revokeObjectURL(videoObjectUrlRef.current);
        videoObjectUrlRef.current = null;
      }
    };
  }, []);

  const handleVideoBlobUpdated = useCallback(
    (blob: Blob | null, nextSettings: OperatorVideoSettings) => {
      const prevUrl = videoObjectUrlRef.current;
      let nextUrl: string | null = null;
      if (blob) {
        nextUrl = URL.createObjectURL(blob);
      }
      videoObjectUrlRef.current = nextUrl;
      setVideoObjectUrl(nextUrl);
      setVideoSettings(nextSettings);
      if (blob || nextSettings.sourceType === 'web_url') {
        setVideoPlaybackCommand((prev) => ({
          state: 'playing',
          replayKey: prev.replayKey + 1,
        }));
      }
      if (prevUrl && prevUrl !== nextUrl) {
        URL.revokeObjectURL(prevUrl);
      }
    },
    [],
  );

  const effectiveVideoUrl =
    videoSettings.sourceType === 'web_url' && videoSettings.webVideoUrl
      ? videoSettings.webVideoUrl
      : videoObjectUrl;

  // Sync enabled alarms to Android AlarmManager
  useEffect(() => {
    if (!isNativeAndroid()) return;
    for (const alarm of workspace.alarms) {
      if (alarm.enabled) {
        scheduleNativeAlarm(alarm.id, alarm.label, alarm.hour, alarm.minute, alarm.daysLabel);
      } else {
        cancelNativeAlarm(alarm.id);
      }
    }
  }, [workspace.alarms]);

  // Track online/offline state for AI Brain telemetry
  useEffect(() => {
    const syncOnline = () =>
      setBrainTelemetry((prev) => ({
        ...prev,
        online: !settingsRef.current.offlineModeForced && navigator.onLine,
      }));
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    syncOnline();
    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
    };
  }, [settings.offlineModeForced]);

  const logActivity = useCallback(
    (
      title: string,
      detail: string,
      category: ActivityCategory,
      status: ActivityLogEntry['status'] = 'success',
    ) => {
      const entry = createActivityEntry(title, detail, category, status);
      setWorkspace((prev) => ({
        ...prev,
        activities: [entry, ...prev.activities].slice(0, 120),
      }));
    },
    [],
  );

  const runGoogleWorkspaceSync = useCallback(async (accessToken: string) => {
    setGoogleSyncStatus((prev) => ({
      ...prev,
      state: 'syncing',
      message: 'Syncing Google Calendar events & Google Tasks...',
    }));

    try {
      const result = await syncGoogleCalendarAndTasks(accessToken);
      setWorkspace((prev) => {
        const existingGoogleEventIds = new Set(
          prev.events.map((ev) => ev.googleEventId).filter(Boolean),
        );
        const newCalEvents = result.calendarEvents.filter(
          (ev) => !ev.googleEventId || !existingGoogleEventIds.has(ev.googleEventId),
        );

        const existingTaskIds = new Set(prev.tasks.map((t) => t.id));
        const newGoogleTasks = result.googleTasks.filter((t) => !existingTaskIds.has(t.id));

        return {
          ...prev,
          events: newCalEvents.length > 0 ? [...newCalEvents, ...prev.events] : prev.events,
          tasks: newGoogleTasks.length > 0 ? [...newGoogleTasks, ...prev.tasks] : prev.tasks,
        };
      });

      if (!result.ok) {
        if (result.needsReauth) {
          clearGoogleAccessToken();
        }
        const errMsg =
          result.error || 'Google Calendar or Tasks permission is missing. Reconnect to grant access.';
        setGoogleSyncStatus({
          state: 'error',
          message: errMsg,
          lastSyncedAt: null,
          calendarPermission: result.calendarPermission,
          tasksPermission: result.tasksPermission,
          needsReauth: result.needsReauth,
        });
        setBannerError(errMsg);
        return;
      }

      setGoogleSyncStatus({
        state: 'synced',
        message: `Synced ${result.calendarEvents.length} Calendar events and ${result.googleTasks.length} Google Tasks.`,
        lastSyncedAt: nowTimeLabel(),
        calendarPermission: result.calendarPermission,
        tasksPermission: result.tasksPermission,
        needsReauth: false,
      });
    } catch (err: unknown) {
      const errMsg =
        err instanceof Error
          ? err.message
          : 'Google Calendar & Tasks sync failed due to a network or permission error.';
      setGoogleSyncStatus({
        state: 'error',
        message: errMsg,
        lastSyncedAt: null,
        calendarPermission: 'denied',
        tasksPermission: 'denied',
        needsReauth: true,
      });
      setBannerError(errMsg);
    }
  }, []);

  // Auth listener + Redirect completion + Cloud Sync
  useEffect(() => {
    if (isGuestMode) {
      setUser(null);
      setAuthReady(true);
      setBannerError(null);
      return;
    }

    let active = true;
    const readyTimer = window.setTimeout(() => {
      if (active) setAuthReady(true);
    }, 4000);

    void completeGoogleRedirectSignIn()
      .then((redirectResult) => {
        if (!active || !redirectResult) return;
        if (redirectResult.user) {
          setUser(redirectResult.user);
          setAuthReady(true);
          setBannerError(null);
        }
        if (redirectResult.accessToken) {
          void runGoogleWorkspaceSync(redirectResult.accessToken);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (!isWebViewBlockedAuthError(err)) {
          setBannerError(formatGoogleAuthError(err));
        }
        setAuthReady(true);
      });

    const unsubscribe = subscribeGoogleAuth(
      async (nextUser, token) => {
        window.clearTimeout(readyTimer);
        if (!active) return;
        setUser(nextUser);
        setAuthReady(true);

        try {
          await upsertJarvisUserProfile(nextUser);
          const [cloud, cloudSettings] = await Promise.all([
            loadCloudWorkspace(nextUser.uid),
            loadCloudSettings(nextUser.uid),
          ]);
          if (!active) return;
          if (
            cloud.tasks.length > 0 ||
            cloud.routines.length > 0 ||
            cloud.notes.length > 0 ||
            cloud.alarms.length > 0 ||
            cloud.events.length > 0 ||
            cloud.preferences.length > 0 ||
            cloud.contacts.length > 0 ||
            cloud.memories.length > 0
          ) {
            setWorkspace((prev) => ({
              ...prev,
              tasks: cloud.tasks.length > 0 ? cloud.tasks : prev.tasks,
              routines: cloud.routines.length > 0 ? cloud.routines : prev.routines,
              notes: cloud.notes.length > 0 ? cloud.notes : prev.notes,
              alarms: cloud.alarms.length > 0 ? cloud.alarms : prev.alarms,
              events: cloud.events.length > 0 ? cloud.events : prev.events,
              preferences: cloud.preferences.length > 0 ? cloud.preferences : prev.preferences,
              memories: cloud.memories.length > 0 ? cloud.memories : prev.memories,
              contacts: cloud.contacts.length > 0 ? cloud.contacts : prev.contacts,
            }));
          }
          if (cloudSettings) {
            setSettings((prev) => ({
              ...prev,
              operatorName: cloudSettings.operatorName || prev.operatorName,
              developerMode:
                typeof cloudSettings.developerMode === 'boolean'
                  ? cloudSettings.developerMode
                  : prev.developerMode,
            }));
          }

          if (token) {
            await runGoogleWorkspaceSync(token);
          } else {
            setGoogleSyncStatus((prev) =>
              prev.state === 'synced'
                ? prev
                : {
                    ...prev,
                    state: 'idle',
                    message:
                      'Signed in to JARVIS. Optional Calendar & Tasks sync can be connected anytime from Productivity.',
                    needsReauth: true,
                  },
            );
          }
        } catch (err: unknown) {
          if (!active) return;
          // Keep user signed in even if Firestore sync hits a transient or permission error.
          const msg = formatGoogleAuthError(err);
          setGoogleSyncStatus((prev) => ({
            ...prev,
            state: 'error',
            message: msg,
          }));
        }
      },
      () => {
        window.clearTimeout(readyTimer);
        if (!active) return;
        setUser(null);
        setAuthReady(true);
        setGoogleSyncStatus({
          state: 'idle',
          message: null,
          lastSyncedAt: null,
          calendarPermission: 'unknown',
          tasksPermission: 'unknown',
        });
      },
    );
    return () => {
      active = false;
      window.clearTimeout(readyTimer);
      unsubscribe();
    };
  }, [isGuestMode, runGoogleWorkspaceSync]);

  const handleOpenWebLogin = useCallback(() => {
    const targetUrl = getExternalWebLoginUrl();
    if (!targetUrl) return;
    openExternalUrl(targetUrl);
  }, []);

  const handleSignIn = useCallback(async () => {
    if (isGuestMode) return;
    setBannerError(null);
    setIsSigningIn(true);
    try {
      const result = await signInWithGoogle();
      if (result.redirected) return;
      if (result.user) {
        setUser(result.user);
        setAuthReady(true);
        setGoogleSyncStatus((prev) => ({
          ...prev,
          state: 'idle',
          message: 'Signed in with Google. Tap "Sync Calendar & Tasks" anytime to connect Workspace.',
          needsReauth: !result.accessToken,
        }));
      }
    } catch (err: unknown) {
      if (!isWebViewBlockedAuthError(err)) {
        setBannerError(formatGoogleAuthError(err));
      }
    } finally {
      setIsSigningIn(false);
    }
  }, [isGuestMode]);

  const handleSyncGoogle = useCallback(async () => {
    if (isGuestMode) return;
    setBannerError(null);
    setGoogleSyncStatus((prev) => ({
      ...prev,
      state: 'syncing',
      message: 'Checking Google Sign-In, Calendar API, and Tasks API permissions...',
    }));
    try {
      const existingToken = getGoogleAccessToken();
      if (existingToken && !googleSyncStatus.needsReauth) {
        await runGoogleWorkspaceSync(existingToken);
        return;
      }
      const result = await connectGoogleWorkspace();
      if (result.redirected) return;
      if (result.user) {
        setUser(result.user);
        setAuthReady(true);
      }
      if (result.accessToken) {
        await runGoogleWorkspaceSync(result.accessToken);
      } else {
        setGoogleSyncStatus({
          state: 'idle',
          message:
            result.workspaceNotice ||
            'Signed in to JARVIS. Optional Calendar & Tasks access was not granted.',
          lastSyncedAt: null,
          calendarPermission: 'denied',
          tasksPermission: 'denied',
          needsReauth: true,
        });
      }
    } catch (err: unknown) {
      const msg = formatGoogleAuthError(err);
      if (!isWebViewBlockedAuthError(err)) {
        setBannerError(msg);
      }
      setGoogleSyncStatus({
        state: 'error',
        message: msg,
        lastSyncedAt: null,
        calendarPermission: 'denied',
        tasksPermission: 'denied',
        needsReauth: true,
      });
    }
  }, [googleSyncStatus.needsReauth, runGoogleWorkspaceSync]);

  // Live incoming Android WhatsApp notifications sync (filtered through Per-Chat Privacy Shield)
  useEffect(() => {
    const syncExclusionsToNative = () => {
      if (!isNativeAndroid()) return;
      const cfg = loadExcludedChats();
      try {
        window.JarvisNative?.setExcludedChats?.(
          JSON.stringify(cfg.excludedChatSenders),
          JSON.stringify(cfg.excludedChatIds),
        );
      } catch {
        // Ignore native sync errors
      }
    };

    const syncFromNative = () => {
      if (!isNativeAndroid()) return;
      syncExclusionsToNative();
      const cfg = loadExcludedChats();
      const incoming = getIncomingNativeNotifications().filter(
        (n) => !isChatExcluded({ sender: n.sender, chatId: n.id }, cfg),
      );
      if (incoming.length > 0) {
        setWorkspace((prev) => ({
          ...prev,
          notifications: mergeIncomingNotifications(prev.notifications, incoming),
        }));
      }
    };

    const handleLiveNotification = (event: Event) => {
      const detail = (event as CustomEvent<JarvisWorkspaceState['notifications'][number] & { chatKey?: string }>).detail;
      if (
        detail &&
        detail.sender &&
        detail.preview &&
        !isChatExcluded({ sender: detail.sender, chatId: detail.id, chatKey: detail.chatKey })
      ) {
        setWorkspace((prev) => ({
          ...prev,
          notifications: mergeIncomingNotifications(prev.notifications, [detail]),
        }));
      }
    };

    syncFromNative();
    window.addEventListener('jarvis-whatsapp-notification', handleLiveNotification);
    window.addEventListener('focus', syncFromNative);
    document.addEventListener('visibilitychange', syncFromNative);
    return () => {
      window.removeEventListener('jarvis-whatsapp-notification', handleLiveNotification);
      window.removeEventListener('focus', syncFromNative);
      document.removeEventListener('visibilitychange', syncFromNative);
    };
  }, []);

  const speakText = useCallback(
    (text: string) => {
      speakNativeOrWeb(text, settings.voice.voiceOutputEnabled);
    },
    [settings.voice.voiceOutputEnabled],
  );

  const refreshHardwareSnapshot = useCallback(async () => {
    const snap = await collectHardwareSnapshot({
      flashlightOn: hardwareRef.current.flashlightOn,
      volumePercent: hardwareRef.current.volumePercent,
      notificationsPaused: hardwareRef.current.notificationsPaused,
    });
    setHardware((prev) => ({
      ...snap,
      wifiSsid: snap.wifiSsid ?? prev.wifiSsid,
      wifiSignalDbm: snap.wifiSignalDbm ?? prev.wifiSignalDbm,
      hotspotEnabled: snap.hotspotEnabled ?? prev.hotspotEnabled,
      brightnessPercent: prev.brightnessPercent ?? snap.brightnessPercent ?? 80,
      focusModeEnabled: prev.focusModeEnabled ?? false,
    }));
    return snap;
  }, []);

  useEffect(() => {
    void refreshHardwareSnapshot();
  }, [refreshHardwareSnapshot]);

  // Auto-refresh hardware telemetry according to Settings -> autoRefreshHardwareSec
  useEffect(() => {
    if (settings.autoRefreshHardwareSec <= 0) return;
    const id = setInterval(() => {
      void refreshHardwareSnapshot();
    }, settings.autoRefreshHardwareSec * 1000);
    return () => clearInterval(id);
  }, [settings.autoRefreshHardwareSec, refreshHardwareSnapshot]);

  // Reliable 15s Alarm checker (also runs on mount, focus, and visibilitychange) + auto-disables Once alarms
  useEffect(() => {
    const checkAlarmsNow = () => {
      const result = findMatchingAlarm(
        alarmsRef.current,
        new Date(),
        lastTriggeredMinuteRef.current,
      );
      if (!result) return;
      lastTriggeredMinuteRef.current = result.minuteKey;
      try {
        localStorage.setItem(LAST_ALARM_MINUTE_KEY, result.minuteKey);
      } catch {
        // Ignore storage error
      }
      setRingingAlarm(result.alarm);
      logActivity('Alarm Triggered', result.alarm.label, 'system', 'info');
      speakText(
        `Alarm. ${result.alarm.label}. It is ${formatAlarmTime(result.alarm.hour, result.alarm.minute)}.`,
      );
      if (/^once$/i.test(result.alarm.daysLabel.trim())) {
        setWorkspace((prev) => ({
          ...prev,
          alarms: prev.alarms.map((a) =>
            a.id === result.alarm.id ? { ...a, enabled: false } : a,
          ),
        }));
      }
    };

    checkAlarmsNow();
    const alarmInterval = setInterval(checkAlarmsNow, 15_000);
    const onFocusOrVisible = () => {
      if (!document.hidden) checkAlarmsNow();
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      clearInterval(alarmInterval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [speakText, logActivity]);

  // Global 30s WhatsApp scheduled message checker
  useEffect(() => {
    const checkScheduled = () => {
      const due = getDueScheduledMessages(scheduledMessagesRef.current, new Date());
      if (due.length === 0) return;
      const dueIds = new Set(due.map((m) => m.id));
      const nowIso = new Date().toISOString();
      setScheduledMessages((prev) =>
        prev.map((m) =>
          dueIds.has(m.id) ? { ...m, status: 'sent', sentAtIso: nowIso } : m,
        ),
      );
      for (const msg of due) {
        const waUrl = buildWaMeUrl(msg.phone, msg.message);
        speakText(`Sending scheduled message to ${msg.contactName}`);
        logActivity('Scheduled WhatsApp Due', `${msg.contactName}: ${msg.message.slice(0, 48)}`, 'comms', 'info');
        openExternalUrl(waUrl);
      }
    };
    checkScheduled();
    const schedInterval = setInterval(checkScheduled, 30_000);
    return () => clearInterval(schedInterval);
  }, [speakText, logActivity]);

  // Live 1s Countdown Timer checker
  useEffect(() => {
    const interval = setInterval(() => {
      setWorkspace((prev) => {
        const hasRunning = prev.timers.some((t) => t.running && !t.completed);
        if (!hasRunning) return prev;
        let finishedLabel: string | null = null;
        const nowMs = Date.now();
        const nextTimers = prev.timers.map((t) => {
          if (!t.running || t.completed) return t;
          // Derive from the deadline: OS timer throttling can no longer stall a countdown.
          const nextRem = t.endsAtMs
            ? Math.max(0, Math.ceil((t.endsAtMs - nowMs) / 1000))
            : Math.max(0, t.remainingSeconds - 1);
          if (nextRem === 0) {
            finishedLabel = t.label;
            return { ...t, remainingSeconds: 0, endsAtMs: null, running: false, completed: true };
          }
          return { ...t, remainingSeconds: nextRem };
        });
        if (finishedLabel) {
          playGentleChime();
          speakText(`Timer completed: ${finishedLabel}.`);
        }
        return { ...prev, timers: nextTimers };
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [speakText]);

  // Continuous alarm sound for at least 1 minute until dismissed
  useEffect(() => {
    if (!ringingAlarm) {
      stopNativeAlarmSound();
      return;
    }

    const startedNative = startNativeAlarmSound();
    if (!startedNative) {
      playGentleChime();
    }

    const chimeInterval = !startedNative
      ? setInterval(() => {
          playGentleChime();
        }, ALARM_RING_INTERVAL_MS)
      : null;

    const autoStopTimer = setTimeout(() => {
      if (chimeInterval) {
        clearInterval(chimeInterval);
      }
      stopNativeAlarmSound();
      setRingingAlarm(null);
    }, ALARM_MIN_DURATION_MS);

    return () => {
      if (chimeInterval) {
        clearInterval(chimeInterval);
      }
      clearTimeout(autoStopTimer);
      stopNativeAlarmSound();
    };
  }, [ringingAlarm]);

  const appendMessage = useCallback((msg: Omit<ChatMessage, 'id' | 'timestamp'>) => {
    const fullMsg: ChatMessage = {
      ...msg,
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: nowTimeLabel(),
    };
    setWorkspace((prev) => ({
      ...prev,
      messages: [...prev.messages, fullMsg],
    }));
  }, []);

  const recordConsoleEvent = useCallback(
    (
      kind: ConsoleActivityEvent['kind'],
      title: string,
      detail: string,
      statusLabel: string,
    ) => {
      const event: ConsoleActivityEvent = {
        id: `cev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind,
        title,
        detail,
        statusLabel,
        timestamp: nowTimeLabel(),
      };
      setConsoleEvents((prev) => [event, ...prev].slice(0, 20));
    },
    [],
  );

  useEffect(() => {
    const handleIncomingCall = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          sender?: string;
          detail?: string;
          app?: string;
          channel?: 'phone' | 'whatsapp_voice' | 'whatsapp_video';
          timeLabel?: string;
        }>
      ).detail;
      if (!detail?.sender) return;

      const ch = detail.channel || 'phone';
      setActiveCall({
        contactName: detail.sender,
        phoneNumber: detail.detail || 'Incoming call',
        channel: ch,
        status: 'incoming',
        muted: false,
        onHold: false,
        speakerOn: false,
        startedAt: detail.timeLabel || nowTimeLabel(),
        note: 'Say "Answer the call", "Speaker on", "Mute", or "End call".',
      });
      recordConsoleEvent(
        'incoming_call',
        `Incoming ${detail.app || 'Phone'} Call`,
        detail.sender,
        'Ringing',
      );
      logActivity('Incoming Call', `${detail.sender} (${detail.app || 'Phone'})`, 'comms', 'info');
      const announce = `Incoming ${detail.app || 'phone'} call from ${detail.sender}.`;
      appendMessage({ role: 'jarvis', text: announce, actionSummary: 'incoming call', source: 'system' });
      speakText(announce);
    };

    window.addEventListener('jarvis-incoming-call', handleIncomingCall);
    return () => window.removeEventListener('jarvis-incoming-call', handleIncomingCall);
  }, [appendMessage, logActivity, recordConsoleEvent, speakText]);

  const syncItemIfSignedIn = useCallback(
    async (
      id: string,
      kind: 'task' | 'note' | 'alarm' | 'event' | 'preference' | 'memory' | 'activity' | 'workflow',
      fields: Parameters<typeof saveCloudItem>[3],
    ) => {
      if (!user) return;
      try {
        await saveCloudItem(user.uid, id, kind, fields);
      } catch (err: unknown) {
        setBannerError(err instanceof Error ? err.message : 'Cloud sync error.');
      }
    },
    [user],
  );

  const deleteItemIfSignedIn = useCallback(
    async (id: string) => {
      if (!user) return;
      try {
        await deleteCloudItem(user.uid, id);
      } catch (err: unknown) {
        setBannerError(err instanceof Error ? err.message : 'Cloud delete error.');
      }
    },
    [user],
  );

  const updateSettings = useCallback(
    (patch: Partial<JarvisSettingsState>) => {
      setSettings((prev) => {
        const next: JarvisSettingsState = {
          ...prev,
          ...patch,
          brain: patch.brain ? { ...prev.brain, ...patch.brain } : prev.brain,
          voice: patch.voice ? { ...prev.voice, ...patch.voice } : prev.voice,
          securityGates: patch.securityGates
            ? { ...prev.securityGates, ...patch.securityGates }
            : prev.securityGates,
        };
        if (user) {
          void saveCloudSettings(user.uid, next).catch(() => undefined);
        }
        return next;
      });
    },
    [user],
  );

  // Contacts lookup combining local Contacts Database + Android Contacts
  const resolveContactMatches = useCallback((query: string, directPhone?: string): ContactMatch[] => {
    if (directPhone) {
      return [
        {
          name: query || directPhone,
          label: 'Direct Number',
          phone: directPhone,
          phones: [{ number: directPhone, label: 'Mobile' }],
          whatsappAvailable: true,
        },
      ];
    }
    const localMatches = query
      ? searchJarvisContacts(contactsRef.current, query).map(contactToMatch)
      : [];

    let nativeMatches: ContactMatch[] = [];
    if (query && isNativeAndroid()) {
      if (!hasNativeContactsPermission()) {
        requestNativeContactsPermission();
      }
      nativeMatches = searchNativeContacts(query);
    }

    const merged: ContactMatch[] = [...localMatches];
    for (const nm of nativeMatches) {
      if (!merged.some((m) => m.phone && nm.phone && m.phone === nm.phone)) {
        merged.push(nm);
      }
    }

    if (merged.length === 0 && query) {
      merged.push({
        name: query,
        label: query.toUpperCase() === 'MOM' ? 'MOM' : 'Contact',
        phone: '',
        phones: [],
        whatsappAvailable: true,
      });
    }
    return merged;
  }, []);

  // Direct CRUD handlers
  const handleAddTask = useCallback(
    (
      text: string,
      priority: TaskPriority = 'medium',
      dueLabel = 'Today',
      syncToGoogle = false,
    ) => {
      const id = `task_${Date.now()}`;
      const newTask = {
        id,
        text,
        completed: false,
        priority,
        dueLabel,
        createdAt: new Date().toISOString(),
      };
      setWorkspace((prev) => ({ ...prev, tasks: [newTask, ...prev.tasks] }));
      logActivity('Added Task', text, 'system');
      void syncItemIfSignedIn(id, 'task', {
        title: text,
        completed: false,
        priority,
        scheduleLabel: dueLabel,
      });

      if (syncToGoogle) {
        const token = getGoogleAccessToken();
        if (!token) {
          const msg = 'Google Tasks token expired. Click "Sync Calendar & Tasks" to reconnect.';
          setBannerError(msg);
          setGoogleSyncStatus((prev) => ({ ...prev, state: 'error', message: msg, needsReauth: true }));
          return;
        }
        void pushTaskToGoogleTasks(token, text).catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : 'Failed to push task to Google Tasks.';
          setBannerError(msg);
          setGoogleSyncStatus((prev) => ({ ...prev, state: 'error', message: msg, needsReauth: true }));
        });
      }
    },
    [logActivity, syncItemIfSignedIn],
  );

  const handleToggleTask = useCallback(
    (id: string) => {
      setWorkspace((prev) => {
        const updated = prev.tasks.map((t) =>
          t.id === id ? { ...t, completed: !t.completed } : t,
        );
        const target = updated.find((t) => t.id === id);
        if (target) {
          void syncItemIfSignedIn(id, 'task', {
            title: target.text,
            completed: target.completed,
            priority: target.priority,
            scheduleLabel: target.dueLabel,
          });
        }
        return { ...prev, tasks: updated };
      });
    },
    [syncItemIfSignedIn],
  );

  const handleDeleteTask = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        tasks: prev.tasks.filter((t) => t.id !== id),
      }));
      void deleteItemIfSignedIn(id);
    },
    [deleteItemIfSignedIn],
  );

  const handleAddRoutine = useCallback(
    (text: string, period: RoutinePeriod) => {
      const id = `routine_${Date.now()}`;
      const newRoutine = {
        id,
        text,
        period,
        completed: false,
        createdAt: new Date().toISOString(),
      };
      setWorkspace((prev) => ({ ...prev, routines: [...prev.routines, newRoutine] }));
      void syncItemIfSignedIn(id, 'task', {
        title: text,
        completed: false,
        category: `routine:${period}`,
        scheduleLabel: period,
      });
    },
    [syncItemIfSignedIn],
  );

  const handleToggleRoutine = useCallback(
    (id: string) => {
      setWorkspace((prev) => {
        const updated = prev.routines.map((r) =>
          r.id === id ? { ...r, completed: !r.completed } : r,
        );
        const target = updated.find((r) => r.id === id);
        if (target) {
          void syncItemIfSignedIn(id, 'task', {
            title: target.text,
            completed: target.completed,
            category: `routine:${target.period}`,
            scheduleLabel: target.period,
          });
        }
        return { ...prev, routines: updated };
      });
    },
    [syncItemIfSignedIn],
  );

  const handleDeleteRoutine = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        routines: prev.routines.filter((r) => r.id !== id),
      }));
      void deleteItemIfSignedIn(id);
    },
    [deleteItemIfSignedIn],
  );

  const handleResetRoutines = useCallback(() => {
    setWorkspace((prev) => {
      const reset = prev.routines.map((r) => ({ ...r, completed: false }));
      reset.forEach((r) => {
        void syncItemIfSignedIn(r.id, 'task', {
          title: r.text,
          completed: false,
          category: `routine:${r.period}`,
          scheduleLabel: r.period,
        });
      });
      return { ...prev, routines: reset };
    });
  }, [syncItemIfSignedIn]);

  const handleAddNote = useCallback(
    (title: string, text: string, category = 'General') => {
      const id = `note_${Date.now()}`;
      const newNote = {
        id,
        title,
        text,
        category,
        createdAt: new Date().toISOString(),
      };
      setWorkspace((prev) => ({ ...prev, notes: [newNote, ...prev.notes] }));
      logActivity('Saved Note', title, 'system');
      void syncItemIfSignedIn(id, 'note', {
        title,
        body: text,
        category,
      });
    },
    [logActivity, syncItemIfSignedIn],
  );

  const handleDeleteNote = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        notes: prev.notes.filter((n) => n.id !== id),
      }));
      void deleteItemIfSignedIn(id);
    },
    [deleteItemIfSignedIn],
  );

  const handleSyncAlarmToGoogle = useCallback(async (alarm: JarvisAlarm) => {
    let token = getGoogleAccessToken();
    if (!token) {
      try {
        const res = await connectGoogleWorkspace();
        if (res.redirected) return;
        token = res.accessToken;
        if (!token) {
          const msg =
            res.workspaceNotice ||
            'Google Calendar permission was not granted. Accept Calendar access to sync alarms.';
          setBannerError(msg);
          setGoogleSyncStatus((prev) => ({ ...prev, state: 'idle', message: msg, needsReauth: true }));
          return;
        }
      } catch (err: unknown) {
        const msg = formatGoogleAuthError(err);
        if (!isWebViewBlockedAuthError(err)) {
          setBannerError(msg);
        }
        setGoogleSyncStatus((prev) => ({ ...prev, state: 'error', message: msg, needsReauth: true }));
        return;
      }
    }
    try {
      const { googleEventId } = await pushAlarmToGoogleCalendar(token, alarm);
      setWorkspace((prev) => ({
        ...prev,
        alarms: prev.alarms.map((a) =>
          a.id === alarm.id ? { ...a, syncToGoogle: true, googleEventId } : a,
        ),
      }));
      setGoogleSyncStatus((prev) => ({
        ...prev,
        state: 'synced',
        message: `Alarm "${alarm.label}" synced to Google Calendar.`,
        lastSyncedAt: nowTimeLabel(),
        calendarPermission: 'granted',
      }));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to sync alarm to Google Calendar.';
      setBannerError(msg);
      setGoogleSyncStatus((prev) => ({ ...prev, state: 'error', message: msg, needsReauth: true }));
    }
  }, []);

  const handleAddAlarm = useCallback(
    (
      label: string,
      hour: number,
      minute: number,
      daysLabel = 'Daily',
      syncToGoogle = false,
    ) => {
      const id = `alarm_${Date.now()}`;
      const newAlarm: JarvisAlarm = {
        id,
        label,
        hour,
        minute,
        enabled: true,
        daysLabel,
        syncToGoogle,
        createdAt: new Date().toISOString(),
      };
      setWorkspace((prev) => ({ ...prev, alarms: [newAlarm, ...prev.alarms] }));
      scheduleNativeAlarm(id, label, hour, minute, daysLabel);
      logActivity('Set Alarm', `${formatAlarmTime(hour, minute)} (${label})`, 'system');
      void syncItemIfSignedIn(id, 'alarm', {
        title: label,
        hour,
        minute,
        completed: true,
        scheduleLabel: daysLabel,
      });
      if (syncToGoogle) {
        void handleSyncAlarmToGoogle(newAlarm);
      }
    },
    [handleSyncAlarmToGoogle, logActivity, syncItemIfSignedIn],
  );

  const handleToggleAlarm = useCallback(
    (id: string) => {
      setWorkspace((prev) => {
        const updated = prev.alarms.map((a) =>
          a.id === id ? { ...a, enabled: !a.enabled } : a,
        );
        const target = updated.find((a) => a.id === id);
        if (target) {
          if (target.enabled) {
            scheduleNativeAlarm(target.id, target.label, target.hour, target.minute, target.daysLabel);
          } else {
            cancelNativeAlarm(target.id);
          }
          void syncItemIfSignedIn(id, 'alarm', {
            title: target.label,
            hour: target.hour,
            minute: target.minute,
            completed: target.enabled,
            scheduleLabel: target.daysLabel,
          });
        }
        return { ...prev, alarms: updated };
      });
    },
    [syncItemIfSignedIn],
  );

  const handleDeleteAlarm = useCallback(
    (id: string) => {
      cancelNativeAlarm(id);
      setWorkspace((prev) => ({
        ...prev,
        alarms: prev.alarms.filter((a) => a.id !== id),
      }));
      void deleteItemIfSignedIn(id);
    },
    [deleteItemIfSignedIn],
  );

  const handleSyncEventToGoogle = useCallback(async (ev: JarvisCalendarEvent) => {
    let token = getGoogleAccessToken();
    if (!token) {
      try {
        const res = await connectGoogleWorkspace();
        if (res.redirected) return;
        token = res.accessToken;
        if (!token) {
          const msg =
            res.workspaceNotice ||
            'Google Calendar permission was not granted. Accept Calendar access to sync events.';
          setBannerError(msg);
          setGoogleSyncStatus((prev) => ({ ...prev, state: 'idle', message: msg, needsReauth: true }));
          return;
        }
      } catch (err: unknown) {
        const msg = formatGoogleAuthError(err);
        if (!isWebViewBlockedAuthError(err)) {
          setBannerError(msg);
        }
        setGoogleSyncStatus((prev) => ({ ...prev, state: 'error', message: msg, needsReauth: true }));
        return;
      }
    }
    try {
      const { googleEventId } = await pushEventToGoogleCalendar(token, ev);
      setWorkspace((prev) => ({
        ...prev,
        events: prev.events.map((item) =>
          item.id === ev.id ? { ...item, googleEventId } : item,
        ),
      }));
      setGoogleSyncStatus((prev) => ({
        ...prev,
        state: 'synced',
        message: `Event "${ev.title}" synced to Google Calendar.`,
        lastSyncedAt: nowTimeLabel(),
        calendarPermission: 'granted',
      }));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to sync event to Google Calendar.';
      setBannerError(msg);
      setGoogleSyncStatus((prev) => ({ ...prev, state: 'error', message: msg, needsReauth: true }));
    }
  }, []);

  const handleAddEvent = useCallback(
    (
      title: string,
      timeRange: string,
      dateLabel: string,
      location: string,
      notes: string,
      dateIso?: string,
      syncToGoogle = false,
    ) => {
      const id = `event_${Date.now()}`;
      const newEvent: JarvisCalendarEvent = {
        id,
        title,
        timeRange,
        dateLabel,
        dateIso,
        location,
        notes,
      };
      setWorkspace((prev) => ({
        ...prev,
        events: [newEvent, ...prev.events],
      }));
      logActivity('Scheduled Event', `${title} · ${dateLabel}`, 'system');
      void syncItemIfSignedIn(id, 'event', {
        title,
        body: notes,
        category: dateIso || dateLabel,
        scheduleLabel: timeRange,
      });
      if (syncToGoogle) {
        void handleSyncEventToGoogle(newEvent);
      }
    },
    [handleSyncEventToGoogle, logActivity, syncItemIfSignedIn],
  );

  const handleDeleteEvent = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        events: prev.events.filter((e) => e.id !== id),
      }));
      void deleteItemIfSignedIn(id);
    },
    [deleteItemIfSignedIn],
  );

  const handleAddPreference = useCallback(
    (key: string, value: string) => {
      const id = `pref_${Date.now()}`;
      setWorkspace((prev) => ({
        ...prev,
        preferences: [{ id, key, value, createdAt: new Date().toISOString() }, ...prev.preferences],
        memories: upsertThreeLayerMemory(prev.memories, {
          layer: 'long_term',
          key,
          value,
        }),
      }));
      logActivity('Saved Long-Term Memory', `${key}: ${value}`, 'system');
      void syncItemIfSignedIn(id, 'preference', {
        title: key,
        body: value,
      });
    },
    [logActivity, syncItemIfSignedIn],
  );

  const handleDeletePreference = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        preferences: prev.preferences.filter((p) => p.id !== id),
      }));
      void deleteItemIfSignedIn(id);
    },
    [deleteItemIfSignedIn],
  );

  const handleToggleMemoryLayer = useCallback(
    (layer: MemoryLayer, enabled: boolean) => {
      setMemoryLayerSettings((prev) => {
        const next: MemoryLayerSettings =
          layer === 'short_term'
            ? { ...prev, shortTermEnabled: enabled }
            : layer === 'long_term'
              ? { ...prev, longTermEnabled: enabled }
              : { ...prev, aiContextEnabled: enabled };
        saveMemoryLayerSettings(next);
        return next;
      });
      logActivity(
        'Memory Layer Updated',
        `${layer.replace(/_/g, ' ')} turned ${enabled ? 'ON' : 'OFF'}`,
        'system',
      );
    },
    [logActivity],
  );

  const handleClearMemoryLayer = useCallback(
    (layer: MemoryLayer) => {
      setWorkspace((prev) => ({
        ...prev,
        memories: clearMemoriesForLayer(prev.memories, layer),
      }));
      logActivity('Cleared Memory Layer', `Removed ${layer.replace(/_/g, ' ')} entries`, 'system');
    },
    [logActivity],
  );

  const handleAddMemory = useCallback(
    (input: { layer: MemoryLayer; category: MemoryCategory; key: string; value: string }) => {
      if (!isMemoryLayerEnabled(input.layer, memoryLayerSettings)) {
        logActivity(
          'Memory Layer Paused',
          `Skipped saving to ${input.layer.replace(/_/g, ' ')} (paused)`,
          'system',
        );
        return;
      }
      setWorkspace((prev) => ({
        ...prev,
        memories: upsertThreeLayerMemory(prev.memories, input),
      }));
      logActivity('Updated 3-Layer Memory', `${input.layer}: ${input.key}`, 'system');
    },
    [logActivity, memoryLayerSettings],
  );

  const handlePromoteMemory = useCallback((id: string) => {
    setWorkspace((prev) => {
      const target = prev.memories.find((m) => m.id === id);
      if (!target) return prev;
      return {
        ...prev,
        memories: upsertThreeLayerMemory(prev.memories, {
          layer: 'long_term',
          category: target.category,
          key: target.key,
          value: target.value,
        }),
      };
    });
  }, []);

  const handleDeleteMemory = useCallback((id: string) => {
    setWorkspace((prev) => ({
      ...prev,
      memories: prev.memories.filter((m) => m.id !== id),
    }));
  }, []);

  const handleEditMemory = useCallback(
    (id: string, patch: { key: string; value: string; category: MemoryCategory }) => {
      setWorkspace((prev) => ({
        ...prev,
        memories: prev.memories.map((m) =>
          m.id === id
            ? {
                ...m,
                key: patch.key,
                value: patch.value,
                category: patch.category,
                updatedAt: new Date().toISOString(),
              }
            : m,
        ),
      }));
      logActivity('Edited Personal Memory', `${patch.key}: ${patch.value}`, 'system');
    },
    [logActivity],
  );

  const handleClearAllMemories = useCallback(() => {
    setWorkspace((prev) => ({
      ...prev,
      memories: [],
    }));
    logActivity('Cleared Personal Memory', 'All stored memory entries removed', 'system');
  }, [logActivity]);

  const handleAddContact = useCallback(
    (input: {
      name: string;
      phone: string;
      label?: string;
      email?: string;
      telegramHandle?: string;
      whatsappAvailable: boolean;
    }) => {
      const newContact: JarvisContact = {
        id: `contact-${Date.now()}`,
        name: input.name,
        phone: input.phone,
        label: input.label,
        email: input.email,
        telegramHandle: input.telegramHandle,
        whatsappAvailable: input.whatsappAvailable,
        favorite: false,
        createdAt: new Date().toISOString(),
      };
      setWorkspace((prev) => ({
        ...prev,
        contacts: [newContact, ...prev.contacts],
      }));
      logActivity('Added Contact', `${input.name} (${input.phone})`, 'comms');
      if (user) {
        void saveCloudContact(user.uid, newContact).catch(() => undefined);
      }
    },
    [logActivity, user],
  );

  const handleToggleContactFavorite = useCallback(
    (id: string) => {
      setWorkspace((prev) => {
        const next = prev.contacts.map((c) =>
          c.id === id ? { ...c, favorite: !c.favorite } : c,
        );
        const updated = next.find((c) => c.id === id);
        if (updated && user) {
          void saveCloudContact(user.uid, updated).catch(() => undefined);
        }
        return { ...prev, contacts: next };
      });
    },
    [user],
  );

  const handleDeleteContact = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        contacts: prev.contacts.filter((c) => c.id !== id),
      }));
      if (user) {
        void deleteCloudContact(user.uid, id).catch(() => undefined);
      }
    },
    [user],
  );

  const handleClearDemoContacts = useCallback(() => {
    setWorkspace((prev) => ({
      ...prev,
      contacts: prev.contacts.filter((c) => !SEED_DEMO_CONTACT_IDS.has(c.id)),
      whatsappThreads: [],
    }));
    logActivity('Cleared Demo Contacts', 'Removed sample demo WhatsApp contacts', 'comms');
  }, [logActivity]);

  const handleCreateWorkflow = useCallback(
    (
      title: string,
      goal: string,
      steps: Array<{ title: string; detail: string; agent?: AgentRole }>,
    ) => {
      const newWorkflow = {
        id: `wf_${Date.now()}`,
        title,
        goal,
        status: 'idle' as const,
        aiGenerated: true,
        createdAt: new Date().toISOString(),
        steps: steps.map((s, idx) => ({
          id: `step_${Date.now()}_${idx}`,
          title: s.title,
          detail: s.detail,
          agent: s.agent,
          status: (idx === 0 ? 'running' : 'pending') as 'running' | 'pending',
        })),
      };
      setWorkspace((prev) => ({
        ...prev,
        workflows: [newWorkflow, ...prev.workflows],
      }));
      logActivity('Created Workflow', title, 'automation');
    },
    [logActivity],
  );

  const handleAddTimer = useCallback(
    (label: string, durationSeconds: number) => {
      const id = `timer_${Date.now()}`;
      setWorkspace((prev) => ({
        ...prev,
        timers: [
          {
            id,
            label,
            durationSeconds,
            remainingSeconds: durationSeconds,
            endsAtMs: Date.now() + durationSeconds * 1000,
            running: true,
            completed: false,
            createdAt: new Date().toISOString(),
          },
          ...prev.timers,
        ],
      }));
      logActivity('Started Timer', `${label} (${formatTimerCountdown(durationSeconds)})`, 'system');
    },
    [logActivity],
  );

  const handleToggleTimer = useCallback((id: string) => {
    setWorkspace((prev) => ({
      ...prev,
      timers: prev.timers.map((t) => {
        if (t.id !== id || t.completed) return t;
        // Resuming re-anchors to the wall clock; pausing parks the remainder.
        return t.running
          ? { ...t, running: false, endsAtMs: null }
          : { ...t, running: true, endsAtMs: Date.now() + t.remainingSeconds * 1000 };
      }),
    }));
  }, []);

  const handleDeleteTimer = useCallback((id: string) => {
    setWorkspace((prev) => ({
      ...prev,
      timers: prev.timers.filter((t) => t.id !== id),
    }));
  }, []);

  const handleToggleFlashlight = useCallback(
    (nextOn: boolean) => {
      const ok = setNativeFlashlight(nextOn);
      if (ok || !isNativeAndroid()) {
        setHardware((prev) => ({ ...prev, flashlightOn: nextOn }));
      }
      logActivity('Flashlight', nextOn ? 'Enabled' : 'Disabled', 'system');
      return ok;
    },
    [logActivity],
  );

  const handleSetVolumePercent = useCallback((percent: number) => {
    const clamped = Math.max(0, Math.min(100, percent));
    const nativeRes = adjustNativeVolume('set', clamped);
    setHardware((prev) => ({
      ...prev,
      volumePercent: nativeRes !== null ? nativeRes : clamped,
    }));
  }, []);

  const handleOpenDevicePanel = useCallback(
    (panel: 'wifi' | 'bluetooth' | 'hotspot' | 'brightness' | 'mobile_data') => {
      if (isNativeAndroid()) {
        openNativeSystemPanel(panel);
      } else if (panel === 'wifi' || panel === 'hotspot') {
        setActiveTab('connectivity');
      } else {
        setActiveTab('hardware');
      }
    },
    [],
  );

  const runSettingsIntent = useCallback(
    (intent: SettingsParsedIntent): SettingsExecutionReport => {
      return executeSettingsCommand(intent, {
        currentVolumePercent: hardwareRef.current.volumePercent,
        currentBrightnessPercent: hardwareRef.current.brightnessPercent,
        applyWebHardwareState: ({ target, valuePercent }) => {
          if (target === 'volume' && typeof valuePercent === 'number') {
            setHardware((prev) => ({ ...prev, volumePercent: valuePercent }));
            return valuePercent;
          }
          if (target === 'brightness' && typeof valuePercent === 'number') {
            setHardware((prev) => ({ ...prev, brightnessPercent: valuePercent }));
            return valuePercent;
          }
          if (target === 'hotspot' && (intent.direction === 'on' || intent.direction === 'off')) {
            const nextHotspot = intent.direction === 'on';
            setHotspotEnabled(nextHotspot);
            setHardware((prev) => ({ ...prev, hotspotEnabled: nextHotspot }));
          }
          if (!isNativeAndroid() && intent.intentKind === 'open_panel') {
            if (target === 'wifi' || target === 'hotspot' || target === 'wireless' || target === 'airplane') {
              setActiveTab('connectivity');
            } else if (target === 'bluetooth' || target === 'battery' || target === 'brightness' || target === 'volume' || target === 'dnd') {
              setActiveTab('hardware');
            }
          }
          return typeof valuePercent === 'number' ? valuePercent : null;
        },
      });
    },
    [],
  );

  if (!multiAppWaQueueRef.current) {
    multiAppWaQueueRef.current = createWhatsAppPendingQueue({
      undoWindowMs: WA_UNDO_WINDOW_MS,
      onUpdate: (items) => {
        const latestPending = [...items].reverse().find((item) => item.status === 'pending') ?? null;
        setMultiAppPendingUndo(latestPending);
      },
      onFlushed: (item, dispatchRes) => {
        logActivity(
          'Multi-App WhatsApp Draft',
          `${item.recipientName}: ${dispatchRes.message}`,
          'comms',
        );
      },
    });
  }

  useEffect(() => {
    return () => {
      multiAppWaQueueRef.current?.dispose();
    };
  }, []);

  const handleExternalCameraConsumed = useCallback(() => {
    setExternalWaCameraReq(null);
  }, []);

  const runMultiAppWorkflowCommand = useCallback(
    async (
      rawCommandOrPreset: string,
      presetOverride?: MultiAppWorkflowPreset,
      preParsedPlan?: MultiAppWorkflowPlan,
      resumeOpts?: {
        startFromIndex: number;
        priorSummaries: MultiAppExecutionResult['stepSummaries'];
        disambiguationChoice?: {
          stepIndex: number;
          candidate: { id: string; name: string; phone: string; threadId?: string; source: 'contact' | 'thread' | 'direct_phone' };
        };
      },
    ): Promise<MultiAppExecutionResult> => {
      const presets = presetOverride ? [presetOverride] : loadMultiAppPresets();
      const plan =
        preParsedPlan ??
        parseMultiAppWorkflow(rawCommandOrPreset, workspace.contacts, [], presets) ?? {
          rawCommand: rawCommandOrPreset,
          title: presetOverride?.title || rawCommandOrPreset,
          presetId: presetOverride?.id,
          steps: [],
        };

      const res = executeMultiAppWorkflow(plan, {
        contacts: workspace.contacts,
        whatsappQueue: multiAppWaQueueRef.current ?? undefined,
        startFromIndex: resumeOpts?.startFromIndex,
        priorSummaries: resumeOpts?.priorSummaries,
        disambiguationChoice: resumeOpts?.disambiguationChoice,
        settingsDeps: {
          currentVolumePercent: hardwareRef.current.volumePercent,
          currentBrightnessPercent: hardwareRef.current.brightnessPercent,
          applyWebHardwareState: ({ target, valuePercent, direction }) => {
            if (target === 'volume' && typeof valuePercent === 'number') {
              setHardware((prev) => ({ ...prev, volumePercent: valuePercent }));
              return valuePercent;
            }
            if (target === 'brightness' && typeof valuePercent === 'number') {
              setHardware((prev) => ({ ...prev, brightnessPercent: valuePercent }));
              return valuePercent;
            }
            if (target === 'hotspot' && (direction === 'on' || direction === 'off')) {
              const nextHotspot = direction === 'on';
              setHotspotEnabled(nextHotspot);
              setHardware((prev) => ({ ...prev, hotspotEnabled: nextHotspot }));
            }
            return typeof valuePercent === 'number' ? valuePercent : null;
          },
        },
        onOpenCamera: ({ mode }) => {
          setShowAppCentreGrid(false);
          setActiveTab('whatsapp');
          setExternalWaCameraReq({ mode, nonce: Date.now() });
          return {
            ok: true,
            statusLabel: 'Opened',
            message: `Opened Dual-Mode Camera in ${mode === 'ar' ? 'AR HUD' : 'Standard'} mode inside WhatsApp Hub.`,
          };
        },
      });

      const ytStepWithUrl = [...res.stepSummaries].reverse().find((s) => Boolean(s.url));
      if (ytStepWithUrl?.url) {
        setLaunchAction({
          label: `${ytStepWithUrl.statusLabel}: ${ytStepWithUrl.label}`,
          url: ytStepWithUrl.url,
        });
      }

      if (res.paused && res.gate?.type === 'NEEDS_DISAMBIGUATION') {
        const confId = `conf_multiapp_${Date.now()}`;
        const matches: ContactMatch[] = res.gate.candidates.map((cand) => {
          const full = workspace.contacts.find((c) => c.id === cand.id);
          return (
            full
              ? contactToMatch(full)
              : {
                  id: cand.id,
                  name: cand.name,
                  phone: cand.phone,
                  phones: cand.phone ? [{ number: cand.phone }] : [],
                  whatsappAvailable: true,
                }
          );
        });
        multiAppPauseRef.current = { confId, plan, priorResult: res };
        setPendingConfirmation({
          id: confId,
          title: `Select WhatsApp Contact for "${res.gate.query}"`,
          description: res.gate.messageBody
            ? `Workflow paused at Step ${res.gate.stepIndex + 1}. Choose which "${res.gate.query}" should receive "${res.gate.messageBody}".`
            : `Workflow paused at Step ${res.gate.stepIndex + 1}. Choose which "${res.gate.query}" contact to use.`,
          actionType: 'LAUNCH_EXTERNAL_MESSAGE',
          contacts: matches,
          selectedContactIndex: 0,
          selectedPhoneIndex: 0,
          metadata: {
            label: 'Confirm Recipient & Queue (3s Undo)',
            contactName: matches[0]?.name || res.gate.query,
            phoneNumber: matches[0]?.phone,
            channel: 'whatsapp',
            messageBody: res.gate.messageBody,
          },
        });
      }

      logActivity(
        `Multi-App Workflow (${res.paused ? 'Paused' : res.ok ? 'Done' : 'Partial'})`,
        `${plan.title} [${res.stepSummaries.map((s) => s.statusLabel).join(' · ')}]`,
        'automation',
      );
      return res;
    },
    [logActivity, workspace.contacts],
  );

  const handleCallControl = useCallback(
    (
      action: 'answer' | 'mute' | 'unmute' | 'hold' | 'resume' | 'speaker_on' | 'speaker_off' | 'end',
    ): { ok: boolean; message: string; limitation?: string } => {
      const current = activeCallRef.current;
      const who = current?.contactName || 'Call Audio';

      if (action === 'answer') {
        const res = answerNativeCall();
        setActiveCall((prev) =>
          prev
            ? {
                ...prev,
                status: res.ok ? 'active' : prev.status,
                note: res.limitation || res.message,
              }
            : {
                contactName: 'Incoming Call',
                phoneNumber: 'TelecomManager',
                channel: 'phone',
                status: res.ok ? 'active' : 'incoming',
                muted: false,
                onHold: false,
                speakerOn: false,
                startedAt: nowTimeLabel(),
                note: res.limitation || res.message,
              },
        );
        recordConsoleEvent(
          'call_answered',
          res.ok ? 'Call Answered' : 'Answer Call Dispatched',
          who,
          res.ok ? 'Active' : 'OS Restricted',
        );
        return res;
      }

      if (action === 'mute') {
        setNativeMicrophoneMute(true);
        setActiveCall((prev) =>
          prev
            ? { ...prev, muted: true }
            : {
                contactName: 'Call Audio',
                phoneNumber: 'Microphone',
                channel: 'phone',
                status: 'active',
                muted: true,
                onHold: false,
                speakerOn: false,
                startedAt: nowTimeLabel(),
              },
        );
        recordConsoleEvent('mute', 'Microphone Muted', who, 'Muted');
        return { ok: true, message: 'Microphone muted.' };
      }

      if (action === 'unmute') {
        setNativeMicrophoneMute(false);
        setActiveCall((prev) => (prev ? { ...prev, muted: false } : null));
        recordConsoleEvent('mute', 'Microphone Unmuted', who, 'Live');
        return { ok: true, message: 'Microphone unmuted.' };
      }

      if (action === 'hold') {
        setActiveCall((prev) => (prev ? { ...prev, onHold: true } : null));
        return { ok: true, message: 'Call placed on hold.' };
      }

      if (action === 'resume') {
        setActiveCall((prev) => (prev ? { ...prev, onHold: false } : null));
        return { ok: true, message: 'Call resumed.' };
      }

      if (action === 'speaker_on') {
        setNativeSpeakerphone(true);
        setActiveCall((prev) =>
          prev
            ? { ...prev, speakerOn: true }
            : {
                contactName: 'Call Audio',
                phoneNumber: 'Speakerphone',
                channel: 'phone',
                status: 'active',
                muted: false,
                onHold: false,
                speakerOn: true,
                startedAt: nowTimeLabel(),
              },
        );
        recordConsoleEvent('speaker', 'Speakerphone Enabled', who, 'Speaker On');
        return { ok: true, message: 'Speakerphone turned on.' };
      }

      if (action === 'speaker_off') {
        setNativeSpeakerphone(false);
        setActiveCall((prev) => (prev ? { ...prev, speakerOn: false } : null));
        recordConsoleEvent('speaker', 'Speakerphone Disabled', who, 'Speaker Off');
        return { ok: true, message: 'Speakerphone turned off.' };
      }

      const endRes = endNativeCall();
      setNativeMicrophoneMute(false);
      setNativeSpeakerphone(false);
      setActiveCall((prev) =>
        prev
          ? {
              ...prev,
              status: 'ended',
              muted: false,
              speakerOn: false,
              onHold: false,
              note: endRes.limitation || endRes.message,
            }
          : null,
      );
      recordConsoleEvent(
        'call_ended',
        'Call Ended',
        who,
        endRes.ok ? 'Ended via Telecom' : 'Ended in Console',
      );
      return endRes;
    },
    [recordConsoleEvent],
  );

  const executeDirectPhoneCall = useCallback(
    (phone: string, profile?: ContactProfile | null) => {
      const normalized = normalizeInternationalPhone(phone) || phone;
      const contactName = profile?.name || normalized;
      setActiveCall({
        contactName,
        contactLabel: profile?.label,
        phoneNumber: normalized,
        email: profile?.email,
        photoUri: profile?.photoUri,
        channel: 'phone',
        status: 'dialing',
        muted: false,
        onHold: false,
        speakerOn: false,
        startedAt: nowTimeLabel(),
        note: 'Say "Speaker on", "Speaker off", "Mute", or "End call".',
      });
      if (!placeNativePhoneCall(normalized)) {
        openExternalUrl(`tel:${normalized}`);
      }
      recordConsoleEvent(
        'outgoing_call',
        'Outgoing Phone Call',
        `${contactName} (${normalized})`,
        'Dialing',
      );
      logActivity('Placed Phone Call', `${contactName} (${normalized})`, 'comms');
      const msg = `Placing phone call to ${contactName} (${normalized}).`;
      appendMessage({
        role: 'jarvis',
        text: msg,
        actionSummary: 'outgoing call',
        source: 'system',
      });
      speakText(msg);
    },
    [appendMessage, logActivity, recordConsoleEvent, speakText],
  );

  const executeDirectWhatsAppCall = useCallback(
    (phone: string, profile?: ContactProfile | null) => {
      const normalized = normalizeInternationalPhone(phone) || phone;
      const digits = normalized.replace(/[^\d]/g, '');
      const contactName = profile?.name || normalized;
      const url = digits ? `https://wa.me/${digits}` : 'https://web.whatsapp.com';
      setActiveCall({
        contactName,
        contactLabel: profile?.label,
        phoneNumber: normalized,
        email: profile?.email,
        photoUri: profile?.photoUri,
        channel: 'whatsapp_voice',
        status: 'dialing',
        muted: false,
        onHold: false,
        speakerOn: false,
        startedAt: nowTimeLabel(),
      });
      setLaunchAction({ label: `Open WhatsApp (${contactName})`, url });
      openExternalUrl(url);
      recordConsoleEvent(
        'outgoing_call',
        'WhatsApp Voice Call',
        `${contactName} (${normalized})`,
        'WhatsApp Opened',
      );
      logActivity('WhatsApp Call', `${contactName} (${normalized})`, 'comms');
      const msg = `Opening WhatsApp voice call with ${contactName}.`;
      appendMessage({
        role: 'jarvis',
        text: msg,
        actionSummary: 'whatsapp call',
        source: 'system',
      });
      speakText(msg);
    },
    [appendMessage, logActivity, recordConsoleEvent, speakText],
  );

  const executeDirectWhatsAppVideo = useCallback(
    (phone: string, profile?: ContactProfile | null) => {
      const normalized = normalizeInternationalPhone(phone) || phone;
      const digits = normalized.replace(/[^\d]/g, '');
      const contactName = profile?.name || normalized;
      const url = digits ? `https://wa.me/${digits}` : 'https://web.whatsapp.com';
      setActiveCall({
        contactName,
        contactLabel: profile?.label,
        phoneNumber: normalized,
        email: profile?.email,
        photoUri: profile?.photoUri,
        channel: 'whatsapp_video',
        status: 'dialing',
        muted: false,
        onHold: false,
        speakerOn: false,
        startedAt: nowTimeLabel(),
      });
      setLaunchAction({ label: `Open WhatsApp (${contactName})`, url });
      openExternalUrl(url);
      recordConsoleEvent(
        'outgoing_call',
        'WhatsApp Video Handoff',
        `${contactName} (${normalized})`,
        'WhatsApp Opened',
      );
      logActivity('WhatsApp Video Call', `${contactName} (${normalized})`, 'comms');
      const msg = `Opening WhatsApp for video call with ${contactName}.`;
      appendMessage({
        role: 'jarvis',
        text: msg,
        actionSummary: 'whatsapp video call',
        source: 'system',
      });
      speakText(msg);
    },
    [appendMessage, logActivity, recordConsoleEvent, speakText],
  );

  const executeDirectWhatsAppMessage = useCallback(
    (
      label: string,
      url: string,
      profile?: ContactProfile | null,
      messageBody?: string,
    ) => {
      setLaunchAction({ label, url });
      openExternalUrl(url);
      const who = profile?.name || profile?.phones[0]?.number || 'Recipient';
      const detail = messageBody ? `${who}: "${messageBody}"` : who;
      recordConsoleEvent('whatsapp_sent', 'WhatsApp Message Opened', detail, 'Ready in WhatsApp');
      logActivity('Opened WhatsApp Message', detail, 'comms');
      const msg = messageBody
        ? `Opening WhatsApp to ${who} with "${messageBody}".`
        : `Opening WhatsApp chat with ${who}.`;
      appendMessage({
        role: 'jarvis',
        text: msg,
        actionSummary: 'whatsapp message',
        source: 'system',
      });
      speakText(msg);
    },
    [appendMessage, logActivity, recordConsoleEvent, speakText],
  );

  const handleStartCodingMode = useCallback(() => {
    const codingSteps = [
      { title: 'Open VS Code', detail: 'Launch VS Code workspace', agent: 'automation' as const },
      { title: 'Open Chrome', detail: 'Launch browser docs & dev console', agent: 'device' as const },
      { title: 'Open GitHub', detail: 'Open repositories and pull requests', agent: 'productivity' as const },
      { title: 'Enable Focus Mode', detail: 'Pause distracting workspace notifications', agent: 'device' as const },
      { title: 'Play Coding Playlist', detail: 'Queue instrumental focus audio', agent: 'automation' as const },
      { title: 'Set Brightness (75%)', detail: 'Calibrate display luminance to 75%', agent: 'device' as const },
      { title: 'Set Volume (35%)', detail: 'Calibrate audio level to 35%', agent: 'device' as const },
    ];
    const id = `wf_coding_${Date.now()}`;
    setWorkspace((prev) => ({
      ...prev,
      memories: memoryLayerSettings.shortTermEnabled
        ? upsertThreeLayerMemory(prev.memories, {
            layer: 'short_term',
            category: 'workflow',
            key: 'Active Workspace Mode',
            value: 'Coding Mode (VS Code, Chrome, GitHub, Focus Mode, Brightness 75%, Volume 35%)',
          })
        : prev.memories,
      workflows: [
        {
          id,
          title: 'Coding Mode Sequence',
          goal: 'Open VS Code, Chrome, GitHub, Focus Mode, Coding Playlist, Brightness 75%, Volume 35%',
          status: 'completed',
          aiGenerated: true,
          createdAt: new Date().toISOString(),
          steps: codingSteps.map((s, idx) => ({
            id: `cs_${Date.now()}_${idx}`,
            title: s.title,
            detail: s.detail,
            agent: s.agent,
            status: 'completed',
          })),
        },
        ...prev.workflows,
      ],
    }));

    const nativeVol = adjustNativeVolume('set', 35);
    setHardware((prev) => ({
      ...prev,
      notificationsPaused: true,
      focusModeEnabled: true,
      brightnessPercent: 75,
      volumePercent: nativeVol !== null ? nativeVol : 35,
    }));

    if (isNativeAndroid()) {
      launchInstalledApp('vscode');
      launchInstalledApp('chrome');
      launchInstalledApp('github');
    } else {
      setLaunchAction({ label: 'Open GitHub', url: 'https://github.com' });
    }
    setAgentTrace(buildAgentCollaborationTrace('START_CODING_MODE', 'Start Coding Mode'));
    logActivity(
      'Started Coding Mode',
      'VS Code, Chrome, GitHub queued · Focus Mode ON · Brightness 75% · Volume 35%',
      'automation',
    );
  }, [logActivity]);

  const handleStartWorkMode = useCallback(() => {
    const workSteps = [
      { title: 'Open Outlook', detail: 'Launch Outlook mail and calendar workspace', agent: 'productivity' as const },
      { title: 'Open Microsoft Teams', detail: 'Launch Teams communication hub', agent: 'communication' as const },
      { title: 'Open Google / Chrome', detail: 'Launch primary web workspace', agent: 'device' as const },
      { title: 'Disable notifications', detail: 'Pause non-critical notifications in JARVIS', agent: 'device' as const },
      { title: 'Set volume to 20%', detail: 'Lower media volume for focused work', agent: 'device' as const },
    ];
    const id = `wf_${Date.now()}`;
    setWorkspace((prev) => ({
      ...prev,
      workflows: [
        {
          id,
          title: 'Work Mode Sequence',
          goal: 'Prepare Outlook, Teams, Chrome, quiet notifications, and 20% volume',
          status: 'completed',
          createdAt: new Date().toISOString(),
          steps: workSteps.map((s, idx) => ({
            id: `work_${Date.now()}_${idx}`,
            title: s.title,
            detail: s.detail,
            agent: s.agent,
            status: 'completed',
          })),
        },
        ...prev.workflows,
      ],
    }));

    const nativeVol = adjustNativeVolume('set', 20);
    setHardware((prev) => ({
      ...prev,
      notificationsPaused: true,
      volumePercent: nativeVol !== null ? nativeVol : 20,
    }));

    if (isNativeAndroid()) {
      launchInstalledApp('outlook');
      launchInstalledApp('teams');
      launchInstalledApp('chrome');
    } else {
      setLaunchAction({ label: 'Open Outlook', url: 'https://outlook.live.com' });
    }
    logActivity('Started Work Mode', 'Outlook, Teams, Chrome queued · Volume 20%', 'automation');
  }, [logActivity]);

  const handleStartStudyMode = useCallback(() => {
    const studySteps = [
      { title: 'Open study apps', detail: 'Open saved notes and browser study workspace', agent: 'productivity' as const },
      { title: 'Set volume to 25%', detail: 'Lower device volume for focus', agent: 'device' as const },
      { title: "Show today's tasks", detail: 'Surface pending study tasks', agent: 'productivity' as const },
      { title: 'Open saved study materials', detail: 'Surface pinned study notes', agent: 'memory' as const },
    ];
    const id = `wf_study_${Date.now()}`;
    setWorkspace((prev) => ({
      ...prev,
      workflows: [
        {
          id,
          title: 'Study Mode Sequence',
          goal: 'Open study apps, set 25% volume, show tasks, open study notes',
          status: 'completed',
          createdAt: new Date().toISOString(),
          steps: studySteps.map((s, idx) => ({
            id: `study_${Date.now()}_${idx}`,
            title: s.title,
            detail: s.detail,
            agent: s.agent,
            status: 'completed',
          })),
        },
        ...prev.workflows,
      ],
    }));

    const nativeVol = adjustNativeVolume('set', 25);
    setHardware((prev) => ({
      ...prev,
      notificationsPaused: true,
      focusModeEnabled: true,
      volumePercent: nativeVol !== null ? nativeVol : 25,
    }));

    if (isNativeAndroid()) {
      launchInstalledApp('chrome');
    }
    setActiveTab('productivity');
    logActivity('Started Study Mode', 'Study workspace active · Focus Mode ON · Volume 25%', 'automation');
  }, [logActivity]);

  const executePlan = useCallback(
    (plan: JarvisActionPlan, source: 'local' | 'gemini', rawCommand = '') => {
      let spoken = formatJarvisResponse(plan);
      const p = plan.payload;
      const gates = settingsRef.current.securityGates;

      setAgentTrace(buildAgentCollaborationTrace(plan.actionType, rawCommand || plan.intendedAction));

      // Enforce Security Gates dynamically from Settings
      let effectiveConfirm = plan.requiresConfirmation;
      if (plan.actionType === 'CALL_CONTACT') {
        effectiveConfirm = shouldRequireSecurityConfirmation('confirmCalls', gates);
      } else if (plan.actionType === 'WHATSAPP_CALL') {
        effectiveConfirm = shouldRequireSecurityConfirmation('confirmCalls', gates);
      } else if (plan.actionType === 'WHATSAPP_VIDEO_CALL') {
        effectiveConfirm = shouldRequireSecurityConfirmation('confirmVideoCalls', gates);
      } else if (plan.actionType === 'DRAFT_MESSAGE') {
        effectiveConfirm = shouldRequireSecurityConfirmation('confirmMessages', gates);
      } else if (plan.actionType === 'CONFIRM_SHUTDOWN') {
        effectiveConfirm = shouldRequireSecurityConfirmation('confirmShutdown', gates);
      } else if (
        plan.actionType === 'CONFIRM_CLEAR_TASKS' ||
        plan.actionType === 'CONFIRM_CLEAR_NOTES' ||
        plan.actionType === 'CONFIRM_DANGEROUS_ACTION'
      ) {
        effectiveConfirm = shouldRequireSecurityConfirmation('confirmFileDeletes', gates);
      }

      if (effectiveConfirm) {
        if (plan.actionType === 'CONFIRM_SHUTDOWN') {
          setPendingConfirmation({
            id: `conf_${Date.now()}`,
            title: 'Confirm Power Action',
            description:
              plan.confirmationPrompt ||
              'Power actions end the active session. Confirm to continue or cancel.',
            actionType: 'CONFIRM_SHUTDOWN',
          });
        } else if (plan.actionType === 'CONFIRM_CLEAR_TASKS') {
          setPendingConfirmation({
            id: `conf_${Date.now()}`,
            title: 'Clear All Tasks',
            description:
              plan.confirmationPrompt ||
              'This will permanently delete all tasks in your list. Confirm to continue.',
            actionType: 'CONFIRM_CLEAR_TASKS',
          });
        } else if (plan.actionType === 'CONFIRM_CLEAR_NOTES') {
          setPendingConfirmation({
            id: `conf_${Date.now()}`,
            title: 'Clear All Notes',
            description:
              plan.confirmationPrompt ||
              'This will permanently delete all saved notes. Confirm to continue.',
            actionType: 'CONFIRM_CLEAR_NOTES',
          });
        } else if (plan.actionType === 'CONFIRM_DANGEROUS_ACTION') {
          setPendingConfirmation({
            id: `conf_${Date.now()}`,
            title: 'Confirm Protected Operation',
            description:
              plan.confirmationPrompt ||
              'Deleting files, formatting storage, removing contacts, or financial transfers require explicit confirmation.',
            actionType: 'CONFIRM_DANGEROUS_ACTION',
          });
        } else if (
          plan.actionType === 'CALL_CONTACT' ||
          plan.actionType === 'WHATSAPP_CALL' ||
          plan.actionType === 'WHATSAPP_VIDEO_CALL'
        ) {
          const query = p?.contactQuery?.trim() || p?.recipient?.trim() || '';
          const directPhone = p?.phoneNumber ? normalizeInternationalPhone(p.phoneNumber) : '';
          const matches = resolveContactMatches(query, directPhone);
          const first = matches[0];
          if (first) {
            recordConsoleEvent(
              'contact_selected',
              'Contact Selected',
              `${first.name}${first.phone ? ` (${first.phone})` : ''}`,
              'Awaiting Confirmation',
            );
          }

          const isVideo = plan.actionType === 'WHATSAPP_VIDEO_CALL';
          const isWhatsApp = plan.actionType === 'WHATSAPP_CALL' || isVideo;
          const actionLabel = isVideo
            ? 'WhatsApp Video Call'
            : isWhatsApp
              ? 'WhatsApp Call'
              : 'Phone Call';

          setPendingConfirmation({
            id: `conf_${Date.now()}`,
            title: `Confirm ${actionLabel}`,
            description:
              first?.phone?.startsWith('+')
                ? `Profile ready for ${first.name}. Confirm call? Say "Yes", "Call", or "Confirm" — or "Cancel".`
                : plan.confirmationPrompt || `Review contact profile for ${query || 'contact'}.`,
            actionType: isVideo
              ? 'CONFIRM_WHATSAPP_VIDEO_CALL'
              : isWhatsApp
                ? 'CONFIRM_WHATSAPP_CALL'
                : 'CONFIRM_CALL',
            contacts: matches,
            selectedContactIndex: 0,
            selectedPhoneIndex: 0,
            metadata: {
              contactName: first?.name || query,
              contactLabel: first?.label,
              email: first?.email,
              photoUri: first?.photoUri,
              phoneNumber: first?.phone,
              whatsappAvailable: first?.whatsappAvailable ?? true,
              channel: isVideo ? 'whatsapp_video' : isWhatsApp ? 'whatsapp_voice' : 'phone',
            },
          });
        } else if (plan.actionType === 'DRAFT_MESSAGE') {
          const body = p?.messageBody?.trim() || '';
          const query = p?.contactQuery?.trim() || p?.recipient?.trim() || '';
          const directPhone = p?.phoneNumber ? normalizeInternationalPhone(p.phoneNumber) : '';
          const matches = resolveContactMatches(query, directPhone);
          const first = matches[0];
          if (first) {
            recordConsoleEvent(
              'contact_selected',
              'Contact Selected',
              `${first.name}${first.phone ? ` (${first.phone})` : ''}`,
              'Awaiting Confirmation',
            );
          }
          const resolvedPhone = first?.phone || '';
          const digits = resolvedPhone.replace(/[^\d]/g, '');
          const platform = p?.platform || 'whatsapp';
          const url =
            platform === 'whatsapp'
              ? digits
                ? body
                  ? `https://wa.me/${digits}?text=${encodeURIComponent(body)}`
                  : `https://wa.me/${digits}`
                : `https://wa.me/?text=${encodeURIComponent(body)}`
              : platform === 'telegram'
                ? `https://t.me/share/url?url=&text=${encodeURIComponent(body)}`
                : `mailto:${encodeURIComponent(first?.email || query)}?body=${encodeURIComponent(body)}`;

          setPendingConfirmation({
            id: `conf_${Date.now()}`,
            title: `Confirm: ${platform.toUpperCase()} Message`,
            description: body
              ? `Message to ${first?.name || query}: "${body}"`
              : `Ready to open ${platform.toUpperCase()} chat with ${first?.name || query}.`,
            actionType: 'LAUNCH_EXTERNAL_MESSAGE',
            contacts: matches,
            selectedContactIndex: 0,
            selectedPhoneIndex: 0,
            metadata: {
              label: `Open ${platform === 'email' ? 'Email Client' : platform === 'telegram' ? 'Telegram' : 'WhatsApp'}`,
              url,
              contactName: first?.name || query,
              contactLabel: first?.label,
              email: first?.email,
              photoUri: first?.photoUri,
              phoneNumber: resolvedPhone || undefined,
              whatsappAvailable: first?.whatsappAvailable ?? true,
              messageBody: body,
            },
          });
        }
      } else {
        switch (plan.actionType) {
          case 'CALL_CONTACT': {
            const query = p?.contactQuery?.trim() || p?.recipient?.trim() || '';
            const directPhone = p?.phoneNumber ? normalizeInternationalPhone(p.phoneNumber) : '';
            const first = resolveContactMatches(query, directPhone)[0];
            if (first?.phone) {
              executeDirectPhoneCall(first.phone, {
                name: first.name,
                label: first.label,
                phones: first.phones ?? [{ number: first.phone }],
                email: first.email,
                whatsappAvailable: first.whatsappAvailable,
              });
            }
            break;
          }
          case 'WHATSAPP_CALL': {
            const query = p?.contactQuery?.trim() || p?.recipient?.trim() || '';
            const first = resolveContactMatches(query, p?.phoneNumber)[0];
            if (first?.phone) {
              executeDirectWhatsAppCall(first.phone, {
                name: first.name,
                label: first.label,
                phones: first.phones ?? [{ number: first.phone }],
                email: first.email,
                whatsappAvailable: first.whatsappAvailable,
              });
            }
            break;
          }
          case 'WHATSAPP_VIDEO_CALL': {
            const query = p?.contactQuery?.trim() || p?.recipient?.trim() || '';
            const first = resolveContactMatches(query, p?.phoneNumber)[0];
            if (first?.phone) {
              executeDirectWhatsAppVideo(first.phone, {
                name: first.name,
                label: first.label,
                phones: first.phones ?? [{ number: first.phone }],
                email: first.email,
                whatsappAvailable: first.whatsappAvailable,
              });
            }
            break;
          }
          case 'NAVIGATE_TAB':
            if (p?.targetTab) {
              setActiveTab(p.targetTab);
              logActivity('Opened Center', p.targetTab, 'system');
            }
            break;
          case 'ADD_TASK':
            if (p?.taskText) handleAddTask(p.taskText);
            break;
          case 'COMPLETE_TASK':
            if (typeof p?.taskNumber === 'number') {
              const pending = workspace.tasks.filter((t) => !t.completed);
              const target = pending[p.taskNumber - 1];
              if (target) handleToggleTask(target.id);
            }
            break;
          case 'ADD_NOTE':
            if (p?.noteText) handleAddNote(p.noteTitle || p.noteText.slice(0, 36), p.noteText);
            break;
          case 'SET_ALARM':
            if (typeof p?.alarmHour === 'number' && typeof p?.alarmMinute === 'number') {
              handleAddAlarm(
                p.alarmLabel || `Alarm · ${formatAlarmTime(p.alarmHour, p.alarmMinute)}`,
                p.alarmHour,
                p.alarmMinute,
                p.alarmDaysLabel || 'Daily',
              );
            }
            break;
          case 'READ_ALARMS': {
            const active = workspace.alarms.filter((a) => a.enabled);
            spoken = active.length
              ? `Certainly. You have ${active.length} active ${
                  active.length === 1 ? 'alarm' : 'alarms'
                }: ${active
                  .map((a) => `${a.label} at ${formatAlarmTime(a.hour, a.minute)}`)
                  .join(', ')}.`
              : 'Certainly. No active alarms are scheduled.';
            logActivity('Alarms read', `${active.length} active`, 'system');
            break;
          }
          case 'REMOVE_ALARM': {
            const labelQuery = (p?.alarmLabelQuery ?? '').trim().toLowerCase();
            const byLabel = labelQuery
              ? workspace.alarms.filter((a) => a.label.toLowerCase().includes(labelQuery))
              : [];
            const byTime =
              typeof p?.alarmHour === 'number' && typeof p?.alarmMinute === 'number'
                ? workspace.alarms.filter(
                    (a) => a.hour === p.alarmHour && a.minute === p.alarmMinute,
                  )
                : [];
            const candidates = byLabel.length ? byLabel : byTime;
            if (candidates.length === 1) {
              handleDeleteAlarm(candidates[0].id);
              spoken = `Certainly. Removed ${candidates[0].label} at ${formatAlarmTime(
                candidates[0].hour,
                candidates[0].minute,
              )}.`;
              logActivity('Alarm removed', candidates[0].label, 'system');
            } else if (candidates.length === 0 && workspace.alarms.length === 1) {
              const only = workspace.alarms[0];
              handleDeleteAlarm(only.id);
              spoken = `Certainly. Removed ${only.label} at ${formatAlarmTime(
                only.hour,
                only.minute,
              )}.`;
              logActivity('Alarm removed', only.label, 'system');
            } else if (workspace.alarms.length === 0) {
              spoken = 'Certainly. There are no alarms to remove.';
            } else {
              // Never guess which alarm to delete — report honestly instead.
              spoken = `Which alarm should I remove? You have ${candidates.length} matches: ${candidates
                .map((a) => `${a.label} at ${formatAlarmTime(a.hour, a.minute)}`)
                .join(', ')}.`;
              logActivity('Alarm removal ambiguous', labelQuery || 'time match', 'system');
            }
            break;
          }
          case 'SET_TIMER':
            if (typeof p?.timerSeconds === 'number' && p.timerSeconds > 0) {
              handleAddTimer(
                p.timerLabel || `Timer · ${formatTimerCountdown(p.timerSeconds)}`,
                p.timerSeconds,
              );
            }
            break;
          case 'ADD_EVENT':
            if (p?.eventTitle) {
              handleAddEvent(p.eventTitle, p.eventTime || 'Today', 'Today', 'Workspace', '');
            }
            break;
          case 'SAVE_PREFERENCE':
            if (p?.preferenceKey && p?.preferenceValue) {
              handleAddPreference(p.preferenceKey, p.preferenceValue);
            }
            break;
          case 'FORGET_MEMORY': {
            const target = p?.forgetTarget?.trim().toLowerCase();
            if (workspace.preferences.length === 0) {
              spoken = 'Understood. Memory check complete. There are no saved memory entries to remove.';
              break;
            }
            const toRemove = target
              ? workspace.preferences.filter(
                  (pref) =>
                    pref.key.toLowerCase().includes(target) ||
                    pref.value.toLowerCase().includes(target),
                )
              : [workspace.preferences[0]];
            if (toRemove.length === 0) {
              spoken = `Checked. I could not find a saved memory matching "${p?.forgetTarget}".`;
              break;
            }
            toRemove.forEach((item) => handleDeletePreference(item.id));
            spoken = `Understood. Safely removed ${toRemove.length} memory ${toRemove.length === 1 ? 'entry' : 'entries'} (${toRemove.map((i) => i.key).join(', ')}).`;
            break;
          }
          case 'START_CODING_MODE':
            handleStartCodingMode();
            spoken =
              'Certainly. Executing Coding Mode: VS Code, Chrome, GitHub queued, Focus Mode enabled, Coding Playlist ready, Brightness 75%, Volume 35%.';
            break;
          case 'START_STUDY_MODE':
            handleStartStudyMode();
            spoken =
              'Study Mode activated: study tools prepared, notifications paused, volume set to 25%, and today’s tasks surfaced.';
            break;
          case 'START_WORK_MODE':
            handleStartWorkMode();
            spoken =
              'Certainly. Executing Work Mode sequence: Outlook, Teams, and Chrome queued, notifications paused, and volume set to 20%.';
            break;
          case 'CREATE_WORKFLOW':
            if (Array.isArray(p?.workflowSteps) && p.workflowSteps.length > 0) {
              handleCreateWorkflow(
                (p.workflowGoal || 'Custom Automation').slice(0, 52),
                p.workflowGoal || 'AI-generated multi-step workflow',
                p.workflowSteps,
              );
            }
            break;
          case 'DEVICE_CONTROL': {
            const target = p?.deviceControlTarget;
            const action = p?.deviceControlAction;
            if (target === 'flashlight') {
              const enable = action === 'on';
              const ok = handleToggleFlashlight(enable);
              spoken = ok
                ? `Certainly. ${enable ? 'Turning on' : 'Turning off'} the flashlight. Flashlight ${enable ? 'enabled' : 'disabled'} successfully.`
                : `Certainly. Toggled flashlight state to ${enable ? 'On' : 'Off'}. Hardware torch requires running the JARVIS Android APK on a physical phone.`;
            } else if (target === 'volume') {
              const parsedPct = p?.deviceControlValue
                ? clampSettingPercent(Number.parseInt(p.deviceControlValue, 10))
                : undefined;
              const direction =
                action === 'mute' || action === 'unmute' || action === 'up' || action === 'down' || action === 'set'
                  ? action
                  : 'open';
              const report = runSettingsIntent({
                target: 'volume',
                action: 'volume',
                intentKind: direction === 'open' ? 'open_panel' : direction === 'set' || direction === 'mute' ? 'set_value' : 'adjust',
                riskTier: direction === 'open' ? 'LOW' : 'MEDIUM',
                direction,
                valuePercent: direction === 'mute' ? 0 : parsedPct,
                volumeStream: 'media',
                requestedLabel: 'Device Volume',
                rawCommand: `${action || ''} ${p?.deviceControlValue || ''}`.trim(),
              });
              logActivity(`Settings: ${report.statusLabel}`, `${report.message} [${report.mode}]`, 'system');
              spoken = `[${report.statusLabel}] ${report.message}`;
            } else if (target === 'notifications') {
              const paused = action === 'off';
              setHardware((prev) => ({ ...prev, notificationsPaused: paused }));
              spoken = `Certainly. ${paused ? 'Pausing' : 'Resuming'} JARVIS workspace notifications. Notifications are now ${paused ? 'paused' : 'active'}.`;
            } else if (
              target === 'wifi' ||
              target === 'bluetooth' ||
              target === 'hotspot' ||
              target === 'brightness' ||
              target === 'mobile_data'
            ) {
              const mappedTarget = target === 'mobile_data' ? 'wireless' : target;
              const dir =
                action === 'on' || action === 'connect'
                  ? 'on'
                  : action === 'off' || action === 'disconnect'
                    ? 'off'
                    : action === 'up' || action === 'down'
                      ? action
                      : 'open';
              const report = runSettingsIntent({
                target: mappedTarget,
                action: mappedTarget,
                intentKind: dir === 'open' ? 'open_panel' : dir === 'up' || dir === 'down' ? 'adjust' : 'toggle_attempt',
                riskTier: dir === 'open' ? 'LOW' : 'MEDIUM',
                direction: dir,
                requestedLabel: mappedTarget.replace('_', ' '),
                rawCommand: `${mappedTarget} ${action || ''}`.trim(),
              });
              logActivity(
                `Settings: ${report.statusLabel}`,
                `${target} [${report.mode}]`,
                'system',
              );
              spoken = `[${report.statusLabel}] ${report.message}`;
            }
            break;
          }
          case 'HARDWARE_STATUS': {
            const hw = hardwareRef.current;
            const topic = p?.hardwareTopic ?? 'all';
            if (topic === 'battery') {
              spoken =
                hw.batteryLevel !== null
                  ? `Checking battery telemetry. Battery is at ${hw.batteryLevel}%${hw.batteryCharging ? ' (charging)' : ''}${hw.batteryTempC ? `, temperature ${hw.batteryTempC}°C` : ''}.`
                  : 'Checking battery telemetry. Running on AC / browser runtime without a battery sensor.';
            } else if (topic === 'wifi') {
              spoken = hw.wifiSsid
                ? `WiFi diagnostics: Connected to "${hw.wifiSsid}"${hw.wifiSignalDbm ? ` (${hw.wifiSignalDbm} dBm)` : ''}.`
                : `WiFi status: ${hw.wifiEnabled ? 'Online' : 'Offline'}.`;
            } else if (topic === 'hotspot') {
              spoken = `Hotspot diagnostics: ${hotspotEnabled ? 'Active' : 'Inactive'}. ${hotspotDevices.filter((d) => !d.blocked).length} connected devices.`;
            } else if (topic === 'bluetooth') {
              spoken = `Bluetooth status: ${hw.bluetoothEnabled === null ? 'Unavailable in browser sandbox' : hw.bluetoothEnabled ? 'Enabled' : 'Disabled'}.`;
            } else if (topic === 'usb') {
              spoken = `USB peripherals detected: ${hw.usbDevices.length > 0 ? hw.usbDevices.join(', ') : 'None authorized in current browser session'}.`;
            } else {
              const ramStr = hw.ramTotalMb
                ? `${Math.round((hw.ramTotalMb / 1024) * 10) / 10} GB RAM`
                : 'Browser RAM';
              const batStr = hw.batteryLevel !== null ? `${hw.batteryLevel}%` : 'AC/Browser';
              const storageStr =
                hw.storageFreeGb !== null ? `${hw.storageFreeGb}/${hw.storageTotalGb} GB free` : 'Browser quota';
              spoken = `Hardware diagnostics (${hw.platform}): ${hw.cpuCores} CPU cores (${hw.cpuUsageLabel}), GPU: ${hw.gpuRenderer}, Memory: ${ramStr}, Storage: ${storageStr}, Battery: ${batStr}.`;
            }
            void refreshHardwareSnapshot();
            break;
          }
          case 'CALL_CONTROL': {
            const act = p?.callControlAction;
            if (act && act !== 'dial') {
              const res = handleCallControl(act);
              if (act === 'answer' || act === 'end') {
                spoken = res.limitation ? `${res.message} Note: ${res.limitation}` : res.message;
              }
            }
            break;
          }
          case 'OPEN_APP': {
            const appName = p?.appName?.trim();
            if (isNativeAndroid() && appName) {
              const nativeLaunch = launchInstalledApp(appName);
              if (nativeLaunch.launched) {
                const label = nativeLaunch.appLabel || appName;
                spoken = `Right away. Opening ${label} on your phone now.`;
                logActivity(`Opened ${label}`, 'Android App Launcher', 'system');
                setLaunchAction(null);
                break;
              }
            }
            if (p?.url) {
              const label = appName ? `Launch ${appName}` : 'Open Link';
              setLaunchAction({ label, url: p.url });
              logActivity(`Opened ${appName || 'App'}`, p.url, 'system');
              if (isNativeAndroid()) {
                openExternalUrl(p.url);
              }
            } else if (appName) {
              const universalOpen = parseUniversalAppCommand(rawCommand);
              if (universalOpen) {
                const uRes = executeUniversalAppAction({
                  ...universalOpen,
                  action: 'open',
                });
                if (uRes.url) {
                  setLaunchAction({ label: `Launch ${uRes.appName}`, url: uRes.url });
                }
                logActivity(
                  `Universal App: ${uRes.statusLabel}`,
                  `${uRes.appName} [${uRes.tier}]`,
                  'automation',
                );
                spoken = `[${uRes.statusLabel}] ${uRes.message}`;
              } else {
                spoken = isNativeAndroid()
                  ? `I could not find "${appName}" installed on this phone. Please check the app name.`
                  : `Browser sandboxes cannot launch installed phone apps like "${appName}" directly. Use the JARVIS Android APK on your phone or open Google, YouTube, Gmail, WhatsApp, Telegram, Teams, Outlook, or GitHub.`;
              }
            }
            break;
          }
          case 'SEARCH_WEB':
            if (p?.url) {
              const label = p.appName
                ? `Launch ${p.appName}`
                : p.searchQuery
                  ? `Open "${p.searchQuery}"`
                  : 'Open Link';
              setLaunchAction({ label, url: p.url });
              logActivity('Web Search', label, 'system');
              if (isNativeAndroid()) {
                openExternalUrl(p.url);
              }
            }
            break;
          case 'PLAY_MUSIC': {
            const query = p?.searchQuery || extractYouTubeQuery(rawCommand) || 'focus instrumental music';
            const report = executeYouTubeCommand({ action: 'youtube.autoplay', query });
            const fallbackUrl = report.url || buildYouTubePlaybackUrls(query).searchUrl;
            setLaunchAction({
              label: report.statusLabel === 'Playing' ? `Playing "${query}"` : `Open "${query}"`,
              url: fallbackUrl,
            });
            logActivity(
              `YouTube: ${report.statusLabel}`,
              `${query} [${report.mode}]`,
              'automation',
            );
            spoken = `[${report.statusLabel}] ${report.message}`;
            break;
          }
          default:
            break;
        }
      }

      appendMessage({
        role: 'jarvis',
        text: spoken,
        actionSummary:
          plan.actionType !== 'SPEAK_ONLY' && plan.actionType !== 'NONE'
            ? plan.actionType.replace(/_/g, ' ').toLowerCase()
            : undefined,
        source,
      });
      speakText(spoken);
      return spoken;
    },
    [
      appendMessage,
      executeDirectPhoneCall,
      executeDirectWhatsAppCall,
      executeDirectWhatsAppVideo,
      handleAddAlarm,
      handleAddEvent,
      handleAddNote,
      handleAddPreference,
      handleAddTask,
      handleAddTimer,
      handleCallControl,
      handleCreateWorkflow,
      handleDeletePreference,
      handleDeleteAlarm,
      handleSetVolumePercent,
      handleStartCodingMode,
      handleStartStudyMode,
      handleStartWorkMode,
      handleToggleFlashlight,
      handleToggleTask,
      hotspotDevices,
      hotspotEnabled,
      logActivity,
      recordConsoleEvent,
      refreshHardwareSnapshot,
      resolveContactMatches,
      speakText,
      workspace.alarms,
      workspace.preferences,
      workspace.tasks,
    ],
  );

  const handleConfirmPending = useCallback(() => {
    const currentConf = pendingConfirmationRef.current;
    if (!currentConf) return;

    if (currentConf.actionType === 'CONFIRM_CLEAR_TASKS') {
      const ids = workspace.tasks.map((t) => t.id);
      setWorkspace((prev) => ({ ...prev, tasks: [] }));
      ids.forEach((id) => void deleteItemIfSignedIn(id));
      logActivity('Cleared All Tasks', `${ids.length} tasks removed`, 'system', 'warning');
      appendMessage({
        role: 'jarvis',
        text: 'Confirmed. All tasks have been cleared from your workspace.',
        source: 'system',
      });
    } else if (currentConf.actionType === 'CONFIRM_CLEAR_NOTES') {
      const ids = workspace.notes.map((n) => n.id);
      setWorkspace((prev) => ({ ...prev, notes: [] }));
      ids.forEach((id) => void deleteItemIfSignedIn(id));
      logActivity('Cleared All Notes', `${ids.length} notes removed`, 'system', 'warning');
      appendMessage({
        role: 'jarvis',
        text: 'Confirmed. All saved notes have been removed.',
        source: 'system',
      });
    } else if (currentConf.actionType === 'CONFIRM_SHUTDOWN') {
      logActivity('Power Action Confirmed', 'Logged OS shutdown gate', 'system', 'warning');
      appendMessage({
        role: 'jarvis',
        text: 'Confirmed. Browser and mobile sandboxes restrict OS power-off; use the Desktop Python Companion on PC or physical power controls on Android.',
        source: 'system',
      });
    } else if (currentConf.actionType === 'CONFIRM_DANGEROUS_ACTION') {
      logActivity('Protected Operation Confirmed', currentConf.description, 'system', 'warning');
      appendMessage({
        role: 'jarvis',
        text: 'Confirmed request logged. Destructive file deletion, storage formatting, removing contacts, or financial transfers must be executed manually or via authorized Desktop Companion scripts.',
        source: 'system',
      });
    } else if (currentConf.actionType === 'CONFIRM_UNIVERSAL_ACTION') {
      const uReq = currentConf.metadata?.universalRequest;
      if (uReq) {
        const uRes = executeUniversalAppAction({
          ...uReq,
          confirmedByUser: true,
        });
        if (uRes.url) {
          setLaunchAction({ label: uRes.appName, url: uRes.url });
        }
        logActivity(
          `Universal App: ${uRes.statusLabel}`,
          `${uRes.appName} · ${uRes.action} [${uRes.tier}]`,
          'automation',
        );
        appendMessage({
          role: 'jarvis',
          text: `[${uRes.statusLabel}] ${uRes.message}`,
          actionSummary: uRes.statusLabel.toLowerCase(),
          source: 'local',
        });
        speakText(uRes.message);
      }
    } else if (currentConf.actionType === 'CONFIRM_CALL') {
      const selected = currentConf.contacts?.[currentConf.selectedContactIndex ?? 0];
      const phoneEntry = selected?.phones?.[currentConf.selectedPhoneIndex ?? 0];
      const phone =
        phoneEntry?.number ||
        (selected?.phone?.startsWith('+') ? selected.phone : currentConf.metadata?.phoneNumber);
      const contactName = selected?.name || currentConf.metadata?.contactName || 'Contact';
      if (phone && phone.startsWith('+')) {
        executeDirectPhoneCall(phone, {
          name: contactName,
          label: phoneEntry?.label || selected?.label || currentConf.metadata?.contactLabel,
          phones: selected?.phones ?? [{ number: phone, label: selected?.label }],
          email: selected?.email || currentConf.metadata?.email,
          photoUri: selected?.photoUri || currentConf.metadata?.photoUri,
          whatsappAvailable: selected?.whatsappAvailable ?? currentConf.metadata?.whatsappAvailable,
        });
      } else {
        setActiveTab('whatsapp');
        appendMessage({
          role: 'jarvis',
          text: `Could not find a saved phone number for ${contactName}. Pick the contact or enter the number in WhatsApp Center.`,
          source: 'system',
        });
      }
    } else if (
      currentConf.actionType === 'CONFIRM_WHATSAPP_CALL' ||
      currentConf.actionType === 'CONFIRM_WHATSAPP_VIDEO_CALL'
    ) {
      const selected = currentConf.contacts?.[currentConf.selectedContactIndex ?? 0];
      const phoneEntry = selected?.phones?.[currentConf.selectedPhoneIndex ?? 0];
      const phone =
        phoneEntry?.number ||
        (selected?.phone?.startsWith('+') ? selected.phone : currentConf.metadata?.phoneNumber);
      const contactName = selected?.name || currentConf.metadata?.contactName || 'Contact';
      const profile: ContactProfile = {
        name: contactName,
        label: phoneEntry?.label || selected?.label || currentConf.metadata?.contactLabel,
        phones: phone ? [{ number: phone }] : [],
        email: selected?.email || currentConf.metadata?.email,
        photoUri: selected?.photoUri || currentConf.metadata?.photoUri,
        whatsappAvailable: true,
      };
      if (currentConf.actionType === 'CONFIRM_WHATSAPP_VIDEO_CALL') {
        executeDirectWhatsAppVideo(phone || '', profile);
      } else {
        executeDirectWhatsAppCall(phone || '', profile);
      }
    } else if (currentConf.actionType === 'LAUNCH_EXTERNAL_MESSAGE') {
      if (multiAppPauseRef.current?.confId === currentConf.id) {
        const pausedCtx = multiAppPauseRef.current;
        multiAppPauseRef.current = null;
        const selected = currentConf.contacts?.[currentConf.selectedContactIndex ?? 0];
        const phoneEntry = selected?.phones?.[currentConf.selectedPhoneIndex ?? 0];
        const chosenPhone =
          phoneEntry?.number || selected?.phone || currentConf.metadata?.phoneNumber || '';
        const chosenName =
          selected?.name || currentConf.metadata?.contactName || 'Recipient';
        const stepIdx = pausedCtx.priorResult.gate?.stepIndex ?? 0;
        const priorBeforeGate = pausedCtx.priorResult.stepSummaries.filter(
          (s) => s.stepIndex < stepIdx,
        );
        void runMultiAppWorkflowCommand(
          pausedCtx.plan.rawCommand,
          undefined,
          pausedCtx.plan,
          {
            startFromIndex: stepIdx,
            priorSummaries: priorBeforeGate,
            disambiguationChoice: {
              stepIndex: stepIdx,
              candidate: {
                id:
                  workspace.contacts.find(
                    (c) =>
                      c.phone === chosenPhone ||
                      c.name.toLowerCase() === chosenName.toLowerCase(),
                  )?.id || `sel_${Date.now()}`,
                name: chosenName,
                phone: chosenPhone,
                source: 'contact',
              },
            },
          },
        ).then((resumed) => {
          appendMessage({
            role: 'jarvis',
            text: resumed.summaryText,
            actionSummary: resumed.paused ? 'workflow paused' : 'multi-app workflow',
            source: 'local',
          });
        });
        setPendingConfirmation(null);
        setAutoListenForConfirmation(false);
        return;
      }

      const selected = currentConf.contacts?.[currentConf.selectedContactIndex ?? 0];
      const phoneEntry = selected?.phones?.[currentConf.selectedPhoneIndex ?? 0];
      const chosenPhone =
        phoneEntry?.number || selected?.phone || currentConf.metadata?.phoneNumber || '';
      const body = currentConf.metadata?.messageBody || '';
      let targetUrl = currentConf.metadata?.url || '';
      if (chosenPhone.startsWith('+')) {
        const digits = chosenPhone.replace(/[^\d]/g, '');
        targetUrl = body
          ? `https://wa.me/${digits}?text=${encodeURIComponent(body)}`
          : `https://wa.me/${digits}`;
      }
      if (targetUrl) {
        executeDirectWhatsAppMessage(
          currentConf.metadata?.label || 'Open Messaging App',
          targetUrl,
          {
            name: selected?.name || currentConf.metadata?.contactName || chosenPhone || 'Recipient',
            label: phoneEntry?.label || selected?.label || currentConf.metadata?.contactLabel,
            phones: chosenPhone ? [{ number: chosenPhone }] : [],
            email: selected?.email || currentConf.metadata?.email,
            photoUri: selected?.photoUri || currentConf.metadata?.photoUri,
            whatsappAvailable: true,
          },
          body,
        );
      }
    }
    setPendingConfirmation(null);
    setAutoListenForConfirmation(false);
  }, [
    appendMessage,
    deleteItemIfSignedIn,
    executeDirectPhoneCall,
    executeDirectWhatsAppCall,
    executeDirectWhatsAppMessage,
    executeDirectWhatsAppVideo,
    logActivity,
    workspace.notes,
    workspace.tasks,
  ]);

  const handleCancelPending = useCallback(() => {
    setPendingConfirmation(null);
    setAutoListenForConfirmation(false);
    appendMessage({
      role: 'jarvis',
      text: 'Action cancelled. No changes were made.',
      source: 'system',
    });
    speakText('Action cancelled.');
  }, [appendMessage, speakText]);

  const handleSendCommand = useCallback(
    async (rawCommand: string, options?: { fromVoice?: boolean }) => {
      const startedAt = performance.now();
      setBannerError(null);
      setLaunchAction(null);
      setAutoListenForConfirmation(Boolean(options?.fromVoice));
      setOrbState('processing');
      setFeelPhase('Thinking');

      setVoiceTelemetry((prev) => ({
        ...prev,
        lastCommand: rawCommand,
        confidenceScore: options?.fromVoice ? 0.94 : 1.0,
      }));

      if (options?.fromVoice) {
        logActivity('Voice Command', rawCommand, 'voice');
      }

      // Record in Short-Term Memory only when Short-Term Memory is enabled
      if (memoryLayerSettings.shortTermEnabled) {
        setWorkspace((prev) => ({
          ...prev,
          memories: upsertThreeLayerMemory(prev.memories, {
            layer: 'short_term',
            category: 'frequent_command',
            key: 'Last Command',
            value: rawCommand.slice(0, 120),
          }),
        }));
      }

      appendMessage({
        role: 'user',
        text: rawCommand,
        source: 'local',
      });

      const activeConf = pendingConfirmationRef.current;
      if (activeConf) {
        const voiceDecision = parseVoiceConfirmationCommand(rawCommand);
        if (voiceDecision === 'confirm') {
          handleConfirmPending();
          setOrbState('idle');
          setFeelPhase('Monitoring');
          return;
        }
        if (voiceDecision === 'cancel') {
          handleCancelPending();
          setOrbState('idle');
          setFeelPhase('Monitoring');
          return;
        }
      }

      const multiPlan = parseMultiAppWorkflow(
        rawCommand,
        workspace.contacts,
        [],
        loadMultiAppPresets(),
      );
      if (multiPlan) {
        setFeelPhase('Executing');
        const res = await runMultiAppWorkflowCommand(rawCommand, undefined, multiPlan);
        appendMessage({
          role: 'jarvis',
          text: res.summaryText,
          actionSummary: res.paused ? 'workflow paused' : 'multi-app workflow',
          source: 'local',
        });
        const spokenSummary =
          res.paused && res.gate?.type === 'NEEDS_DISAMBIGUATION'
            ? `Paused on step ${res.gate.stepIndex + 1}. Multiple contacts matched ${res.gate.query}. Please choose one.`
            : res.paused && res.gate?.type === 'PENDING_QUEUE'
              ? `Queued WhatsApp draft for ${res.gate.queueItem.recipientName} with a 3-second undo window.`
              : res.stepSummaries.map((s) => `${s.statusLabel}: ${s.message}`).join(' ');
        speakText(spokenSummary);
        const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
        setVoiceTelemetry((prev) => ({ ...prev, voiceLatencyMs: latencyMs }));
        setOrbState('idle');
        setFeelPhase('Monitoring');
        return;
      }

      const ytIntent = parseYouTubeVoiceIntent(rawCommand);
      if (ytIntent && ytIntent.action !== 'youtube.volume') {
        setFeelPhase('Executing');
        const report = executeYouTubeCommand(ytIntent);
        const targetUrl =
          report.url ||
          (ytIntent.query ? buildYouTubePlaybackUrls(ytIntent.query).searchUrl : undefined);
        if (targetUrl) {
          setLaunchAction({
            label:
              report.statusLabel === 'Playing'
                ? `Playing "${ytIntent.query}"`
                : `Open "${ytIntent.query || 'YouTube'}"`,
            url: targetUrl,
          });
        }
        logActivity(
          `YouTube: ${report.statusLabel}`,
          `${ytIntent.query || ytIntent.action} [${report.mode}]`,
          'automation',
        );
        const spokenMsg = `[${report.statusLabel}] ${report.message}`;
        appendMessage({
          role: 'jarvis',
          text: spokenMsg,
          actionSummary: report.statusLabel.toLowerCase(),
          source: 'local',
        });
        speakText(report.message);
        const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
        setVoiceTelemetry((prev) => ({ ...prev, voiceLatencyMs: latencyMs }));
        setOrbState('idle');
        setFeelPhase('Monitoring');
        return;
      }

      const settingsIntent = parseSettingsIntent(rawCommand);
      if (settingsIntent) {
        setFeelPhase('Executing');
        const report = runSettingsIntent(settingsIntent);
        logActivity(
          `Settings: ${report.statusLabel}`,
          `${settingsIntent.requestedLabel} [${report.mode}]`,
          'system',
        );
        appendMessage({
          role: 'jarvis',
          text: `[${report.statusLabel}] ${report.message}`,
          actionSummary: report.statusLabel.toLowerCase(),
          source: 'local',
        });
        speakText(report.message);
        const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
        setVoiceTelemetry((prev) => ({ ...prev, voiceLatencyMs: latencyMs }));
        setOrbState('idle');
        setFeelPhase('Monitoring');
        return;
      }

      const localPlan = parseLocalCommand(rawCommand, {
        tasks: workspace.tasks,
        notes: workspace.notes,
        alarms: workspace.alarms,
        notifications: workspace.notifications,
      });

      if (localPlan) {
        setFeelPhase('Executing');
        executePlan(localPlan, 'local', rawCommand);
        const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
        setVoiceTelemetry((prev) => ({ ...prev, voiceLatencyMs: latencyMs }));
        setOrbState('idle');
        setFeelPhase('Monitoring');
        return;
      }

      if (ytIntent && ytIntent.action === 'youtube.volume') {
        setFeelPhase('Executing');
        const report = executeYouTubeCommand(ytIntent, {
          adjustLocalVolume: (direction, percent) => {
            const cur = hardwareRef.current.volumePercent;
            const next =
              direction === 'set' && typeof percent === 'number'
                ? percent
                : direction === 'mute'
                  ? 0
                  : direction === 'unmute'
                    ? 50
                    : direction === 'up'
                      ? Math.min(100, cur + 15)
                      : Math.max(0, cur - 15);
            handleSetVolumePercent(next);
            return next;
          },
        });
        logActivity(
          `Volume: ${report.statusLabel}`,
          `${report.message} [${report.mode}]`,
          'system',
        );
        appendMessage({
          role: 'jarvis',
          text: `[${report.statusLabel}] ${report.message}`,
          actionSummary: report.statusLabel.toLowerCase(),
          source: 'local',
        });
        speakText(report.message);
        const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
        setVoiceTelemetry((prev) => ({ ...prev, voiceLatencyMs: latencyMs }));
        setOrbState('idle');
        setFeelPhase('Monitoring');
        return;
      }

      const universalReq = parseUniversalAppCommand(rawCommand);
      if (universalReq) {
        setFeelPhase('Executing');
        const uRes = executeUniversalAppAction(universalReq);
        if (uRes.tier === 'needs_confirmation' && uRes.pendingRequest) {
          setPendingConfirmation({
            id: `universal_${Date.now()}`,
            title: `Confirm ${uRes.appName} action`,
            description: uRes.confirmationReason || uRes.message,
            actionType: 'CONFIRM_UNIVERSAL_ACTION',
            metadata: {
              label: uRes.appName,
              universalRequest: uRes.pendingRequest,
            },
          });
        }
        if (uRes.url) {
          setLaunchAction({
            label: `${uRes.appName}`,
            url: uRes.url,
          });
        }
        logActivity(
          `Universal App: ${uRes.statusLabel}`,
          `${uRes.appName} · ${uRes.action} [${uRes.tier}]`,
          uRes.tier === 'security_blocked' ? 'system' : 'automation',
          uRes.tier === 'security_blocked' ? 'warning' : 'info',
        );
        appendMessage({
          role: 'jarvis',
          text: `[${uRes.statusLabel}] ${uRes.message}`,
          actionSummary: uRes.statusLabel.toLowerCase(),
          source: 'local',
        });
        speakText(uRes.message);
        const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
        setVoiceTelemetry((prev) => ({ ...prev, voiceLatencyMs: latencyMs }));
        setOrbState('idle');
        setFeelPhase('Monitoring');
        return;
      }

      const { config: onDeviceCfg, decision: onDeviceDecision } =
        getRoutingDecisionForCurrentState(settings.offlineModeForced);

      if (onDeviceDecision.target === 'local_on_device') {
        setIsProcessing(true);
        setOrbState('reasoning');
        setFeelPhase('Thinking');
        try {
          const promptText = buildOnDevicePromptWithPersona(
            rawCommand,
            buildAiContextMemoryDigest(workspace.memories, 6, memoryLayerSettings),
            workspace.messages.slice(-4).map((m) => ({ role: m.role, text: m.text })),
          );
          const localRes = await generateLocalOnDeviceResponse(promptText);
          const onDevicePlan: JarvisActionPlan = {
            acknowledgement: 'On-device MediaPipe response ready.',
            intendedAction: `Respond locally using ${onDeviceCfg.modelName || 'Gemma'}`,
            resultText: localRes.text || 'Done.',
            actionType: 'SPEAK_ONLY',
            requiresConfirmation: false,
          };
          setFeelPhase('Executing');
          executePlan(onDevicePlan, 'local', rawCommand);
          setBrainTelemetry((prev) => {
            const nextCount = prev.requestCount + 1;
            const avgLatencyMs =
              prev.avgLatencyMs === null
                ? localRes.latencyMs
                : Math.round((prev.avgLatencyMs * prev.requestCount + localRes.latencyMs) / nextCount);
            return {
              ...prev,
              lastLatencyMs: localRes.latencyMs,
              avgLatencyMs,
              requestCount: nextCount,
              activeProviderUsed: `mediapipe (${localRes.modelName})`,
            };
          });
          setVoiceTelemetry((prev) => ({ ...prev, voiceLatencyMs: localRes.latencyMs }));
          setOrbState('idle');
          setFeelPhase('Monitoring');
          setIsProcessing(false);
          return;
        } catch {
          if (!settings.offlineModeForced && navigator.onLine) {
            emitHybridFallbackToast();
          } else {
            const fallback = buildOfflineFallbackPlan(rawCommand, {
              tasks: workspace.tasks,
              notes: workspace.notes,
              alarms: workspace.alarms,
              notifications: workspace.notifications,
            });
            setFeelPhase('Executing');
            executePlan(fallback, 'local', rawCommand);
            setOrbState('idle');
            setFeelPhase('Monitoring');
            setIsProcessing(false);
            return;
          }
        }
      } else if (onDeviceDecision.fallbackToCloud && onDeviceDecision.toastMessage) {
        emitHybridFallbackToast(onDeviceDecision.toastMessage);
      }

      if (settings.offlineModeForced || !navigator.onLine) {
        const fallback = buildOfflineFallbackPlan(rawCommand, {
          tasks: workspace.tasks,
          notes: workspace.notes,
          alarms: workspace.alarms,
          notifications: workspace.notifications,
        });
        setFeelPhase('Executing');
        executePlan(fallback, 'local', rawCommand);
        const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
        setVoiceTelemetry((prev) => ({ ...prev, voiceLatencyMs: latencyMs }));
        setOrbState('idle');
        setFeelPhase('Monitoring');
        return;
      }

      setIsProcessing(true);
      setOrbState('reasoning');
      setFeelPhase('Thinking');
      try {
        const memoryDigest = memoryLayerSettings.aiContextEnabled
          ? buildAiContextMemoryDigest(workspace.memories, 8, memoryLayerSettings)
          : '';
        const keyStatus = getSavedGeminiKeyStatus();
        const useDirectGemini = keyStatus.hasKey || isDirectClientMode();

        if (useDirectGemini) {
          const personaPayload = getActivePersonaPayload();
          const historyContext = workspace.messages
            .slice(-10)
            .filter((m) => m.text && !/Operating in local device mode/i.test(m.text))
            .map((m) => `${m.role === 'user' ? 'Boss' : 'JARVIS'}: ${m.text}`)
            .join('\n');
          const pendingTasksList = workspace.tasks
            .filter((t) => !t.completed)
            .slice(0, 6)
            .map((t) => `- ${t.text}`)
            .join('\n');
          const systemInstruction = [
            'You are JARVIS, a sharp, concise Tony Stark-style voice assistant.',
            'Reply in 1 to 3 short, clear sentences suitable for speaking aloud via TTS. Never use markdown symbols.',
            personaPayload?.personaDirective
              ? `Active persona (${personaPayload.personaLabel}): ${personaPayload.personaDirective}`
              : '',
            memoryDigest ? `Remembered context:\n${memoryDigest}` : '',
            pendingTasksList ? `Pending tasks:\n${pendingTasksList}` : '',
          ]
            .filter(Boolean)
            .join('\n\n');
          const fullPrompt = historyContext
            ? `Recent conversation:\n${historyContext}\n\nBoss: ${rawCommand}`
            : rawCommand;

          try {
            const gemRes = await generateDirectGeminiText({
              requestId: `jarvis_home_${Date.now()}`,
              prompt: fullPrompt,
              systemInstruction,
              model: settings.brain.selectedModels.gemini || keyStatus.model,
            });
            setFeelPhase('Executing');
            executePlan(
              {
                acknowledgement: '',
                intendedAction: '',
                resultText: gemRes.text,
                actionType: 'SPEAK_ONLY',
                requiresConfirmation: false,
              },
              'gemini',
              rawCommand,
            );
            const latencyMs =
              gemRes.latencyMs > 0
                ? gemRes.latencyMs
                : Math.max(1, Math.round(performance.now() - startedAt));
            setBrainTelemetry((prev) => {
              const nextCount = prev.requestCount + 1;
              const avgLatencyMs =
                prev.avgLatencyMs === null
                  ? latencyMs
                  : Math.round((prev.avgLatencyMs * prev.requestCount + latencyMs) / nextCount);
              return {
                ...prev,
                lastLatencyMs: latencyMs,
                avgLatencyMs,
                requestCount: nextCount,
                activeProviderUsed: `gemini (${gemRes.modelUsed})`,
                online: true,
              };
            });
            setVoiceTelemetry((prev) => ({ ...prev, voiceLatencyMs: latencyMs }));
            setOrbState('idle');
            setFeelPhase('Monitoring');
            return;
          } catch (directErr) {
            const errMsg =
              directErr instanceof Error && directErr.message
                ? directErr.message
                : 'Could not reach Cloud Gemini. Check your API key in Settings → AI Brain.';
            setBannerError(errMsg);
            appendMessage({
              role: 'jarvis',
              text: errMsg,
              source: 'system',
            });
            speakText(errMsg);
            setOrbState('error');
            setFeelPhase('Monitoring');
            return;
          }
        }

        const res = await fetch(resolveApiUrl('/api/jarvis/chat'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            command: rawCommand,
            brainSettings: settings.brain,
            memoryDigest,
            history: workspace.messages.slice(-8).map((m) => ({
              role: m.role,
              text: m.text,
            })),
            context: {
              pendingTasks: workspace.tasks.filter((t) => !t.completed).map((t) => t.text),
              notesCount: workspace.notes.length,
              alarms: workspace.alarms.map((a) => ({
                label: a.label,
                time: formatAlarmTime(a.hour, a.minute),
                enabled: a.enabled,
              })),
              events: workspace.events.map((e) => `${e.title} (${e.timeRange})`),
              preferences: workspace.preferences.map((p) => `${p.key}: ${p.value}`),
            },
            ...getActivePersonaPayload(),
          }),
        });
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          throw new Error('Cloud AI endpoint returned a non-JSON response.');
        }
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'JARVIS AI brain failed to respond.');
        }
        setFeelPhase('Executing');
        executePlan(data.plan as JarvisActionPlan, 'gemini', rawCommand);

        const latencyMs =
          typeof data.telemetry?.latencyMs === 'number'
            ? data.telemetry.latencyMs
            : Math.round(performance.now() - startedAt);
        const pTok = Number(data.telemetry?.promptTokens ?? 0);
        const cTok = Number(data.telemetry?.completionTokens ?? 0);
        const tTok = Number(data.telemetry?.totalTokens ?? pTok + cTok);
        setBrainTelemetry((prev) => {
          const nextCount = prev.requestCount + 1;
          const avgLatencyMs =
            prev.avgLatencyMs === null
              ? latencyMs
              : Math.round((prev.avgLatencyMs * prev.requestCount + latencyMs) / nextCount);
          return {
            promptTokens: prev.promptTokens + pTok,
            completionTokens: prev.completionTokens + cTok,
            totalTokens: prev.totalTokens + tTok,
            lastLatencyMs: latencyMs,
            avgLatencyMs,
            requestCount: nextCount,
            activeProviderUsed: String(data.telemetry?.providerUsed || settings.brain.primaryBrain),
            online: true,
          };
        });
        setVoiceTelemetry((prev) => ({ ...prev, voiceLatencyMs: latencyMs }));
        setOrbState('idle');
        setFeelPhase('Monitoring');
      } catch {
        const fallback = buildOfflineFallbackPlan(rawCommand, {
          tasks: workspace.tasks,
          notes: workspace.notes,
          alarms: workspace.alarms,
          notifications: workspace.notifications,
        });
        setFeelPhase('Executing');
        executePlan(fallback, 'local', rawCommand);
        setOrbState('idle');
        setFeelPhase('Monitoring');
      } finally {
        setIsProcessing(false);
      }
    },
    [
      appendMessage,
      executePlan,
      handleCancelPending,
      handleConfirmPending,
      handleSetVolumePercent,
      logActivity,
      memoryLayerSettings,
      settings.brain,
      settings.offlineModeForced,
      speakText,
      workspace.alarms,
      workspace.events,
      workspace.memories,
      workspace.messages,
      workspace.notes,
      workspace.notifications,
      workspace.preferences,
      workspace.tasks,
    ],
  );

  const isInlineConsoleConfirmation = Boolean(
    activeTab === 'command' &&
      pendingConfirmation &&
      (pendingConfirmation.actionType === 'CONFIRM_CALL' ||
        pendingConfirmation.actionType === 'CONFIRM_WHATSAPP_CALL' ||
        pendingConfirmation.actionType === 'CONFIRM_WHATSAPP_VIDEO_CALL' ||
        pendingConfirmation.actionType === 'LAUNCH_EXTERNAL_MESSAGE'),
  );

  const unreadWhatsappCount = workspace.whatsappThreads.reduce((sum, t) => sum + t.unreadCount, 0);
  const unreadNotifCount = workspace.notifications.filter((n) => n.unread).length;
  const memoryDigest = useMemo(
    () => buildAiContextMemoryDigest(workspace.memories, 8, memoryLayerSettings),
    [workspace.memories, memoryLayerSettings],
  );
  const activeProviderLabel = `${settings.brain.primaryBrain.toUpperCase()} (${settings.brain.reasoningMode})`;

  const handleListeningChange = useCallback((listening: boolean) => {
    setOrbState(listening ? 'listening' : 'idle');
    setFeelPhase(listening ? 'Listening' : 'Monitoring');
    setVoiceTelemetry((prev) => {
      const nextState = listening ? 'listening' : 'idle';
      return prev.state === nextState ? prev : { ...prev, state: nextState };
    });
  }, []);

  const handleUpdateVoiceTelemetry = useCallback((patch: Partial<VoiceTelemetry>) => {
    setVoiceTelemetry((prev) => ({ ...prev, ...patch }));
  }, []);

  const appModeRef = useRef(appMode);
  appModeRef.current = appMode;
  const pushedAiHistoryRef = useRef(false);
  const [clearAiHistoryToken, setClearAiHistoryToken] = useState(0);

  const navigateAppMode = useCallback(
    (nextMode: AppMode, opts?: { fromHistory?: boolean }) => {
      if (nextMode === appModeRef.current) return;

      setAppMode(nextMode);
      setNativeArenaActive(nextMode === 'ai');

      if (typeof window !== 'undefined' && !opts?.fromHistory) {
        try {
          if (nextMode === 'ai') {
            window.history.pushState({ jarvisMode: 'ai' }, '');
            pushedAiHistoryRef.current = true;
          } else if (pushedAiHistoryRef.current) {
            pushedAiHistoryRef.current = false;
            if (window.history.state?.jarvisMode === 'ai') {
              window.history.back();
            }
          }
        } catch {
          // Ignore browser history restrictions
        }
      }
    },
    [],
  );

  // Browser history + Android Back navigation: return from JARVIS AI to Home Page
  useEffect(() => {
    const handlePopState = () => {
      if (appModeRef.current === 'ai') {
        pushedAiHistoryRef.current = false;
        navigateAppMode('home', { fromHistory: true });
      }
    };

    const handleAndroidBack = () => {
      if (appModeRef.current === 'ai') {
        pushedAiHistoryRef.current = false;
        navigateAppMode('home', { fromHistory: true });
      }
    };

    const handleOpenAiChat = () => {
      navigateAppMode('ai');
    };

    const handleOperatorChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ title?: string; name?: string }>).detail;
      if (!detail) return;
      setHomeConfig((prev) => ({
        ...prev,
        preferredTitle: typeof detail.title === 'string' ? detail.title : prev.preferredTitle,
        displayName:
          typeof detail.name === 'string' && detail.name.trim()
            ? detail.name.trim()
            : prev.displayName,
      }));
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('jarvis-android-back', handleAndroidBack);
    window.addEventListener('jarvis-open-ai-chat', handleOpenAiChat);
    window.addEventListener('jarvis-operator-changed', handleOperatorChanged);
    document.addEventListener('backbutton', handleAndroidBack);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('jarvis-android-back', handleAndroidBack);
      window.removeEventListener('jarvis-open-ai-chat', handleOpenAiChat);
      window.removeEventListener('jarvis-operator-changed', handleOperatorChanged);
      document.removeEventListener('backbutton', handleAndroidBack);
    };
  }, [navigateAppMode]);

  const hasFullscreenCustomWallpaper =
    bannerWallpaper.sourceType !== 'default' &&
    Boolean(bannerWallpaper.imageUrl) &&
    bannerWallpaper.scope === 'fullscreen';

  const isAppChatScreen = activeTab === 'app_chat';
  const isDirectWhatsAppMode = activeTab === 'whatsapp' && !showAppCentreGrid;
  const isCompactHomeHud = activeTab === 'command';

  const handleSelectNavTab = useCallback((tab: WorkspaceTab) => {
    // The sidebar's WhatsApp shortcut is gone, so 'whatsapp' from the top bar means
    // App Centre: land on the grid, where WhatsApp is opened as a tile.
    setShowAppCentreGrid(tab === 'whatsapp');
    setActiveTab(tab);
  }, []);

  const homeScreen = (
    <div
      className={`text-slate-100 w-full max-w-full overflow-x-hidden flex flex-col relative ${
        isAppChatScreen || isDirectWhatsAppMode || isCompactHomeHud ? 'h-[100dvh] overflow-hidden' : 'min-h-full'
      }`}
    >
      {hasFullscreenCustomWallpaper && !isAppChatScreen && !isDirectWhatsAppMode && (
        <div
          aria-hidden="true"
          data-testid="fullscreen-wallpaper-layer"
          className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-[#030712]"
        >
          <img
            src={bannerWallpaper.imageUrl}
            alt="Full screen custom background"
            data-testid="fullscreen-custom-wallpaper-img"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover scale-105 transition-[opacity,filter] duration-300"
            style={{
              opacity: bannerWallpaper.opacity / 100,
              filter: bannerWallpaper.blurPx > 0 ? `blur(${bannerWallpaper.blurPx}px)` : undefined,
            }}
          />
          <div
            aria-hidden="true"
            data-testid="fullscreen-wallpaper-vignette"
            className="absolute inset-0"
            style={{ background: WALLPAPER_HUD_VIGNETTE }}
          />
        </div>
      )}

      {isDirectWhatsAppMode ? (
        <>
          <SidebarNav
            activeTab={activeTab}
            onSelectTab={handleSelectNavTab}
            mobileOpen={mobileMenuOpen}
            onCloseMobile={() => setMobileMenuOpen(false)}
            drawerOnly
            isAppCentreView={false}
            onOpenWhatsAppDirect={() => {
              setShowAppCentreGrid(false);
              setActiveTab('whatsapp');
            }}
            onOpenAppCentreGrid={() => {
              setShowAppCentreGrid(true);
              setActiveTab('whatsapp');
            }}
            onOpenAi={() => navigateAppMode('ai')}
            onOpenTerminal={() => setTerminalOpen(true)}
            fxEnabled={homeConfig.animationsEnabled}
            onToggleFx={() => {
              setHomeConfig((prev) => {
                const next = { ...prev, animationsEnabled: !prev.animationsEnabled };
                saveHomeStudioConfig(next);
                return next;
              });
            }}
            sfxMuted={sfxMuted}
            onToggleSfxMute={toggleSfxMute}
            unreadNotifications={unreadNotifCount}
            unreadWhatsapp={unreadWhatsappCount}
            offlineMode={settings.offlineModeForced || !brainTelemetry.online}
          />
          {ringingAlarm && (
            <div
              role="alert"
              className="relative z-20 shrink-0 flex items-center justify-between gap-4 px-4 py-2.5 bg-sky-500/20 border-b border-sky-400/40"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <BellRing className="w-4 h-4 text-sky-300 shrink-0" aria-hidden="true" />
                <p className="text-xs font-semibold text-slate-100 truncate">
                  Alarm: {ringingAlarm.label} · {formatAlarmTime(ringingAlarm.hour, ringingAlarm.minute)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopNativeAlarmSound();
                  setRingingAlarm(null);
                }}
                className="px-3 py-1 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
          <div className="relative z-10 flex-1 min-h-0">
            <WhatsAppModeWorkspace
              standalone
              contacts={workspace.contacts}
              studyNotes={workspace.notes}
              scheduledMessages={scheduledMessages}
              onSaveScheduledMessage={(msg) => {
                setScheduledMessages((prev) => {
                  const exists = prev.some((m) => m.id === msg.id);
                  if (exists) return prev.map((m) => (m.id === msg.id ? msg : m));
                  return [msg, ...prev];
                });
                logActivity('Scheduled WhatsApp Saved', `${msg.contactName}`, 'comms');
              }}
              onCancelScheduledMessage={(id) => {
                setScheduledMessages((prev) =>
                  prev.map((m) => (m.id === id ? { ...m, status: 'cancelled' } : m)),
                );
              }}
              onSendScheduledNow={(msg) => {
                const nowIso = new Date().toISOString();
                setScheduledMessages((prev) =>
                  prev.map((m) =>
                    m.id === msg.id ? { ...m, status: 'sent', sentAtIso: nowIso } : m,
                  ),
                );
                speakText(`Sending scheduled message to ${msg.contactName}`);
              }}
              onAddContact={handleAddContact}
              onDeleteContact={handleDeleteContact}
              onClearDemoContacts={handleClearDemoContacts}
              onOpenMenu={() => setMobileMenuOpen(true)}
              onOpenAppCentre={() => setShowAppCentreGrid(true)}
              externalCameraRequest={externalWaCameraReq}
              onExternalCameraConsumed={handleExternalCameraConsumed}
              onSpeakFeedback={speakText}
            />
          </div>
        </>
      ) : isAppChatScreen ? (
        <>
          <SidebarNav
            activeTab={activeTab}
            onSelectTab={handleSelectNavTab}
            mobileOpen={mobileMenuOpen}
            onCloseMobile={() => setMobileMenuOpen(false)}
            drawerOnly
            isAppCentreView={showAppCentreGrid}
            onOpenWhatsAppDirect={() => {
              setShowAppCentreGrid(false);
              setActiveTab('whatsapp');
            }}
            onOpenAppCentreGrid={() => {
              setShowAppCentreGrid(true);
              setActiveTab('whatsapp');
            }}
            onOpenAi={() => navigateAppMode('ai')}
            onOpenTerminal={() => setTerminalOpen(true)}
            fxEnabled={homeConfig.animationsEnabled}
            onToggleFx={() => {
              setHomeConfig((prev) => {
                const next = { ...prev, animationsEnabled: !prev.animationsEnabled };
                saveHomeStudioConfig(next);
                return next;
              });
            }}
            sfxMuted={sfxMuted}
            onToggleSfxMute={toggleSfxMute}
            unreadNotifications={unreadNotifCount}
            unreadWhatsapp={unreadWhatsappCount}
            offlineMode={settings.offlineModeForced || !brainTelemetry.online}
          />
          {ringingAlarm && (
            <div
              role="alert"
              className="relative z-20 shrink-0 flex items-center justify-between gap-4 px-4 py-2.5 bg-sky-500/20 border-b border-sky-400/40"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <BellRing className="w-4 h-4 text-sky-300 shrink-0" aria-hidden="true" />
                <p className="text-xs font-semibold text-slate-100 truncate">
                  Alarm: {ringingAlarm.label} · {formatAlarmTime(ringingAlarm.hour, ringingAlarm.minute)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopNativeAlarmSound();
                  setRingingAlarm(null);
                }}
                className="px-3 py-1 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
          <div className="relative z-10 flex-1 min-h-0">
            <AppAwareChatScreen
              onOpenMenu={() => setMobileMenuOpen(true)}
              onOpenHomeDashboard={() => setActiveTab('command')}
              onOpenLegacyAi={() => navigateAppMode('ai')}
              voiceLanguage={settings.voice.language}
            />
          </div>
        </>
      ) : (
      <>
      <div className="relative z-10 shrink-0">
        <TopBar
          activeTab={activeTab}
          onSelectTab={handleSelectNavTab}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenAi={() => navigateAppMode('ai')}
          onOpenStudy={() => openChronosSuite('chronos', 'schedule')}
          onOpenTerminal={() => setTerminalOpen((o) => !o)}
          onOpenChronos={() => openChronosSuite('chronos', 'clock')}
          sfxMuted={sfxMuted}
          onToggleSfxMute={toggleSfxMute}
          user={user}
          authReady={authReady}
          isSigningIn={isSigningIn}
          isSyncing={googleSyncStatus.state === 'syncing'}
          onSignIn={() => void handleSignIn()}
          onSyncGoogle={() => void handleSyncGoogle()}
          onSignOut={() =>
            void logOut().catch((e: unknown) =>
              setBannerError(e instanceof Error ? e.message : 'Sign-out failed.'),
            )
          }
          isGuestMode={isGuestMode}
          animationSettings={sharedAnimationSettings}
          replayKey={headerWordmarkReplayKey}
        />
      </div>

      <div
        className={`relative z-10 flex-1 max-w-[1440px] w-full mx-auto flex gap-6 ${
          isCompactHomeHud
            ? 'min-h-0 overflow-hidden px-2.5 sm:px-6 py-2 sm:py-3 items-stretch'
            : 'px-4 sm:px-6 py-6 items-start'
        }`}
      >
        <SidebarNav
          activeTab={activeTab}
          onSelectTab={handleSelectNavTab}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          isAppCentreView={showAppCentreGrid}
          onOpenWhatsAppDirect={() => {
            setShowAppCentreGrid(false);
            setActiveTab('whatsapp');
          }}
          onOpenAppCentreGrid={() => {
            setShowAppCentreGrid(true);
            setActiveTab('whatsapp');
          }}
          onOpenAi={() => navigateAppMode('ai')}
          onOpenTerminal={() => setTerminalOpen(true)}
          fxEnabled={homeConfig.animationsEnabled}
          onToggleFx={() => {
            setHomeConfig((prev) => {
              const next = { ...prev, animationsEnabled: !prev.animationsEnabled };
              saveHomeStudioConfig(next);
              return next;
            });
          }}
          sfxMuted={sfxMuted}
          onToggleSfxMute={toggleSfxMute}
          unreadNotifications={unreadNotifCount}
          unreadWhatsapp={unreadWhatsappCount}
          offlineMode={settings.offlineModeForced || !brainTelemetry.online}
        />

        <main
          className={`flex-1 min-w-0 ${
            isCompactHomeHud ? 'min-h-0 flex flex-col gap-2' : 'space-y-4'
          }`}
        >
          {/* Active Ringing Alarm Banner */}
          {ringingAlarm && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 p-3.5 sm:p-4 bg-sky-500/15 border border-sky-400/40 rounded-xl min-w-0"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <BellRing className="w-5 h-5 text-sky-300 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-100 break-words">
                    Alarm: {ringingAlarm.label}
                  </p>
                  <p className="text-xs text-slate-300 font-mono tabular-nums">
                    {formatAlarmTime(ringingAlarm.hour, ringingAlarm.minute)} · Ringing for 1 min
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopNativeAlarmSound();
                  setRingingAlarm(null);
                }}
                className="px-4 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors shrink-0 cursor-pointer"
              >
                Dismiss Alarm
              </button>
            </div>
          )}

          {/* Quick External Launch Banner */}
          {launchAction && (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 glass-panel rounded-xl border border-sky-400/30 min-w-0">
              <p className="text-sm text-slate-300 min-w-0 flex-1 break-words">
                Ready to open external destination:{' '}
                <span className="font-medium text-slate-100 break-words">{launchAction.label}</span>
              </p>
              <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
                <a
                  href={launchAction.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    if (isNativeAndroid()) {
                      e.preventDefault();
                      openExternalUrl(launchAction.url);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors max-w-full break-words"
                >
                  <span className="truncate max-w-[200px] sm:max-w-none">{launchAction.label}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </a>
                <button
                  type="button"
                  onClick={() => setLaunchAction(null)}
                  aria-label="Dismiss launch bar"
                  className="p-1 text-slate-400 hover:text-slate-100 shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {bannerError &&
            !(
              activeTab === 'productivity' &&
              googleSyncStatus.state === 'error' &&
              googleSyncStatus.message === bannerError
            ) && (
              <div
                role="alert"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-rose-500/15 border border-rose-400/30 rounded-xl text-xs text-rose-200"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{bannerError}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => {
                      setBannerError(null);
                    }}
                    aria-label="Dismiss error banner"
                    className="p-0.5 text-rose-300 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

          {activeTab === 'command' && (
            <CommandCenterView
              messages={workspace.messages}
              tasks={workspace.tasks}
              alarms={workspace.alarms}
              events={workspace.events}
              notes={workspace.notes}
              notifications={workspace.notifications}
              preferences={workspace.preferences}
              contacts={workspace.contacts}
              hardware={hardware}
              activeCall={activeCall}
              consoleEvents={consoleEvents}
              inlineConfirmation={isInlineConsoleConfirmation ? pendingConfirmation : null}
              autoListenForConfirmation={autoListenForConfirmation}
              isProcessing={isProcessing}
              voiceOutputEnabled={settings.voice.voiceOutputEnabled}
              orbState={orbState}
              feelPhase={feelPhase}
              activeProviderLabel={activeProviderLabel}
              agentTrace={agentTrace}
              launchAction={launchAction}
              online={brainTelemetry.online}
              homeConfig={homeConfig}
              bannerWallpaper={bannerWallpaper}
              nameAnimationConfig={nameAnimationConfig}
              sfxMuted={sfxMuted}
              sharedAnimationSettings={sharedAnimationSettings}
              videoSettings={videoSettings}
              videoObjectUrl={effectiveVideoUrl}
              videoPlaybackCommand={videoPlaybackCommand}
              onUpdateHomeConfig={setHomeConfig}
              onOpenHomeStudio={() => setActiveTab('home_studio')}
              onOpenVoiceStudio={() => setActiveTab('voice')}
              onStopSpeaking={() => {
                if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                  window.speechSynthesis.cancel();
                }
                setOrbState('idle');
                setFeelPhase('Idle');
              }}
              onDismissLaunchAction={() => setLaunchAction(null)}
              onToggleVoiceOutput={() =>
                updateSettings({
                  voice: {
                    ...settings.voice,
                    voiceOutputEnabled: !settings.voice.voiceOutputEnabled,
                  },
                })
              }
              onListeningChange={handleListeningChange}
              onNavigateTab={setActiveTab}
              onSendCommand={handleSendCommand}
              onAddTask={handleAddTask}
              offlineModeForced={settings.offlineModeForced}
              onSelectConfirmContact={(idx) =>
                setPendingConfirmation((prev) =>
                  prev ? { ...prev, selectedContactIndex: idx, selectedPhoneIndex: 0 } : null,
                )
              }
              onSelectConfirmPhone={(idx) =>
                setPendingConfirmation((prev) =>
                  prev ? { ...prev, selectedPhoneIndex: idx } : null,
                )
              }
              onConfirmInlineAction={handleConfirmPending}
              onCancelInlineAction={handleCancelPending}
              onDirectCallFromCard={(phone, profile) => {
                setPendingConfirmation(null);
                setAutoListenForConfirmation(false);
                executeDirectPhoneCall(phone, profile);
              }}
              onDirectWhatsAppCallFromCard={(phone, profile) => {
                setPendingConfirmation(null);
                setAutoListenForConfirmation(false);
                executeDirectWhatsAppCall(phone, profile);
              }}
              onDirectVideoFromCard={(phone, profile) => {
                setPendingConfirmation(null);
                setAutoListenForConfirmation(false);
                executeDirectWhatsAppVideo(phone, profile);
              }}
              onDirectMessageFromCard={(phone, profile) => {
                const digits = phone.replace(/[^\d]/g, '');
                const url = digits ? `https://wa.me/${digits}` : 'https://web.whatsapp.com';
                setPendingConfirmation(null);
                setAutoListenForConfirmation(false);
                executeDirectWhatsAppMessage(`Open WhatsApp (${profile.name})`, url, profile);
              }}
              onAddPreference={handleAddPreference}
              onDeletePreference={handleDeletePreference}
              onRefreshHardware={() => void refreshHardwareSnapshot()}
              onToggleFlashlight={(nextOn) => {
                const ok = handleToggleFlashlight(nextOn);
                appendMessage({
                  role: 'jarvis',
                  text: ok
                    ? `Certainly. ${nextOn ? 'Turning on' : 'Turning off'} the flashlight. Flashlight ${nextOn ? 'enabled' : 'disabled'} successfully.`
                    : `Certainly. Flashlight set to ${nextOn ? 'On' : 'Off'}. Physical torch control activates on Android phone APK.`,
                  source: 'system',
                });
              }}
              onSetVolumePercent={handleSetVolumePercent}
              onOpenDevicePanel={handleOpenDevicePanel}
              onCallControl={(action) => {
                handleCallControl(action);
              }}
            />
          )}

          {activeTab === 'brain' && (
            <BrainCenterView
              brain={settings.brain}
              telemetry={brainTelemetry}
              offlineModeForced={settings.offlineModeForced}
              memoryDigest={memoryDigest}
              onUpdateBrain={(patch) =>
                updateSettings({ brain: { ...settings.brain, ...patch } })
              }
              onRecordBrainRun={(info) => {
                setBrainTelemetry((prev) => {
                  const nextCount = prev.requestCount + 1;
                  const avgLatencyMs =
                    prev.avgLatencyMs === null
                      ? info.latencyMs
                      : Math.round(
                          (prev.avgLatencyMs * prev.requestCount + info.latencyMs) / nextCount,
                        );
                  return {
                    ...prev,
                    promptTokens: prev.promptTokens + info.promptTokens,
                    completionTokens: prev.completionTokens + info.completionTokens,
                    totalTokens: prev.totalTokens + info.totalTokens,
                    lastLatencyMs: info.latencyMs,
                    avgLatencyMs,
                    requestCount: nextCount,
                    activeProviderUsed: info.providerUsed,
                  };
                });
                logActivity('AI Brain Diagnostic', `${info.providerUsed} · ${info.latencyMs} ms`, 'brain');
              }}
            />
          )}

          {activeTab === 'voice' && (
            <VoiceCenterView
              voice={settings.voice}
              telemetry={voiceTelemetry}
              onUpdateVoice={(patch) =>
                updateSettings({ voice: { ...settings.voice, ...patch } })
              }
              onUpdateTelemetry={handleUpdateVoiceTelemetry}
              onTestVoiceCommand={async (cmd) => {
                setActiveTab('command');
                await handleSendCommand(cmd, { fromVoice: true });
              }}
            />
          )}

          {activeTab === 'productivity' && (
            <ProductivityView
              tasks={workspace.tasks}
              routines={workspace.routines}
              notes={workspace.notes}
              alarms={workspace.alarms}
              timers={workspace.timers}
              events={workspace.events}
              googleSignedIn={Boolean(user)}
              googleSyncStatus={googleSyncStatus}
              onSyncGoogle={() => void handleSyncGoogle()}
              onAddTask={handleAddTask}
              onToggleTask={handleToggleTask}
              onDeleteTask={handleDeleteTask}
              onRequestClearTasks={() =>
                setPendingConfirmation({
                  id: `conf_${Date.now()}`,
                  title: 'Clear All Tasks',
                  description:
                    'This will permanently remove every task from your list. Confirm to proceed.',
                  actionType: 'CONFIRM_CLEAR_TASKS',
                })
              }
              onAddRoutine={handleAddRoutine}
              onToggleRoutine={handleToggleRoutine}
              onDeleteRoutine={handleDeleteRoutine}
              onResetRoutines={handleResetRoutines}
              onAddNote={handleAddNote}
              onDeleteNote={handleDeleteNote}
              onAddAlarm={handleAddAlarm}
              onToggleAlarm={handleToggleAlarm}
              onDeleteAlarm={handleDeleteAlarm}
              onSyncAlarmToGoogle={(alarm) => void handleSyncAlarmToGoogle(alarm)}
              onAddTimer={handleAddTimer}
              onToggleTimer={handleToggleTimer}
              onDeleteTimer={handleDeleteTimer}
              onAddEvent={handleAddEvent}
              onDeleteEvent={handleDeleteEvent}
              onSyncEventToGoogle={(ev) => void handleSyncEventToGoogle(ev)}
            />
          )}

          {activeTab === 'contacts' && (
            <ContactsCenterView
              contacts={workspace.contacts}
              onAddContact={handleAddContact}
              onToggleFavorite={handleToggleContactFavorite}
              onDeleteContact={handleDeleteContact}
              onRequestCall={(profile, channel) => {
                const phone = profile.phones[0]?.number || '';
                const needConfirm =
                  channel === 'whatsapp_video'
                    ? shouldRequireSecurityConfirmation('confirmVideoCalls', settings.securityGates)
                    : shouldRequireSecurityConfirmation('confirmCalls', settings.securityGates);

                if (!needConfirm && phone) {
                  if (channel === 'whatsapp_video') executeDirectWhatsAppVideo(phone, profile);
                  else if (channel === 'whatsapp_voice') executeDirectWhatsAppCall(phone, profile);
                  else executeDirectPhoneCall(phone, profile);
                  return;
                }

                setPendingConfirmation({
                  id: `conf_${Date.now()}`,
                  title: 'Confirm call?',
                  description: `Confirm call? Select Call, WhatsApp Call, or Video Call for ${profile.name}.`,
                  actionType:
                    channel === 'whatsapp_video'
                      ? 'CONFIRM_WHATSAPP_VIDEO_CALL'
                      : channel === 'whatsapp_voice'
                        ? 'CONFIRM_WHATSAPP_CALL'
                        : 'CONFIRM_CALL',
                  contacts: [
                    {
                      name: profile.name,
                      phone,
                      label: profile.label,
                      phones: profile.phones,
                      email: profile.email,
                      photoUri: profile.photoUri,
                      whatsappAvailable: profile.whatsappAvailable ?? true,
                    },
                  ],
                  selectedContactIndex: 0,
                  selectedPhoneIndex: 0,
                  metadata: {
                    contactName: profile.name,
                    contactLabel: profile.label,
                    phoneNumber: phone,
                    email: profile.email,
                    photoUri: profile.photoUri,
                    whatsappAvailable: profile.whatsappAvailable ?? true,
                    channel,
                  },
                });
              }}
              onOpenWhatsAppChat={(contact) => {
                setSelectedWhatsAppContact(contact);
                setActiveTab('whatsapp');
              }}
            />
          )}

          {activeTab === 'whatsapp' && (
            <AppCentreView
              contacts={workspace.contacts}
              threads={workspace.whatsappThreads}
              notifications={workspace.notifications}
              offlineModeForced={settings.offlineModeForced}
              initialSelectedContact={selectedWhatsAppContact}
              scheduledMessages={scheduledMessages}
              onSaveScheduledMessage={(msg) => {
                setScheduledMessages((prev) => {
                  const exists = prev.some((m) => m.id === msg.id);
                  if (exists) return prev.map((m) => (m.id === msg.id ? msg : m));
                  return [msg, ...prev];
                });
                logActivity('Scheduled WhatsApp Saved', `${msg.contactName}`, 'comms');
              }}
              onCancelScheduledMessage={(id) => {
                setScheduledMessages((prev) =>
                  prev.map((m) => (m.id === id ? { ...m, status: 'cancelled' } : m)),
                );
              }}
              onSendScheduledNow={(msg) => {
                const nowIso = new Date().toISOString();
                setScheduledMessages((prev) =>
                  prev.map((m) =>
                    m.id === msg.id ? { ...m, status: 'sent', sentAtIso: nowIso } : m,
                  ),
                );
                speakText(`Sending scheduled message to ${msg.contactName}`);
                openExternalUrl(buildWaMeUrl(msg.phone, msg.message));
              }}
              onSelectThread={(threadId) => {
                setWorkspace((prev) => ({
                  ...prev,
                  whatsappThreads: prev.whatsappThreads.map((t) =>
                    t.id === threadId ? { ...t, unreadCount: 0 } : t,
                  ),
                }));
              }}
              onMarkNotificationRead={(id) => {
                markIncomingNativeNotificationRead(id);
                setWorkspace((prev) => ({
                  ...prev,
                  notifications: prev.notifications.map((n) =>
                    n.id === id ? { ...n, unread: false } : n,
                  ),
                }));
              }}
              onReadNotificationsAloud={() => {
                void handleSendCommand('Jarvis, read notifications');
                setActiveTab('command');
              }}
              onOpenWhatsAppDirect={executeDirectWhatsAppMessage}
              onRequestExternalLaunch={(label, url, profile, messageBody) => {
                if (!shouldRequireSecurityConfirmation('confirmMessages', settings.securityGates)) {
                  executeDirectWhatsAppMessage(label, url, profile, messageBody);
                  return;
                }
                setPendingConfirmation({
                  id: `conf_${Date.now()}`,
                  title: `Confirm: ${label}`,
                  description:
                    'Review your composed message before opening WhatsApp with your draft pre-filled.',
                  actionType: 'LAUNCH_EXTERNAL_MESSAGE',
                  contacts: profile
                    ? [
                        {
                          name: profile.name,
                          label: profile.label,
                          phone: profile.phones[0]?.number || '',
                          phones: profile.phones,
                          email: profile.email,
                          photoUri: profile.photoUri,
                          whatsappAvailable: profile.whatsappAvailable ?? true,
                        },
                      ]
                    : undefined,
                  selectedContactIndex: 0,
                  selectedPhoneIndex: 0,
                  metadata: {
                    label,
                    url,
                    contactName: profile?.name,
                    contactLabel: profile?.label,
                    email: profile?.email,
                    photoUri: profile?.photoUri,
                    phoneNumber: profile?.phones[0]?.number,
                    whatsappAvailable: profile?.whatsappAvailable ?? true,
                    messageBody,
                  },
                });
              }}
              onPlacePhoneCall={executeDirectPhoneCall}
              onOpenWhatsAppCall={executeDirectWhatsAppCall}
              onOpenWhatsAppVideo={executeDirectWhatsAppVideo}
              onDelegateCommand={async (cmd) => {
                await handleSendCommand(cmd);
              }}
              onOpenDevicePanel={handleOpenDevicePanel}
              onSpeakFeedback={speakText}
              onOpenChronos={(tab) => openChronosSuite('chronos', tab ?? 'clock')}
              onOpenQuantum={() => openChronosSuite('quantum', 'clock')}
              blockedAppCentreIds={focusGuardSnapshot.blockedAppCentreIds}
              activeLockTaskTitle={focusGuardSnapshot.primaryLockedTask?.title ?? null}
              onOpenFocusLock={() => openChronosSuite('chronos', 'schedule', true)}
            />
          )}

          {(activeTab === 'commands' || activeTab === 'automation') && (
            <CommandsView
              onSpeakConfirmation={speakText}
              onRunMultiAppWorkflow={(rawCmd, preset) =>
                runMultiAppWorkflowCommand(rawCmd, preset)
              }
              onLogTerminal={(level, source, message, extra) =>
                pushTerminalLog(level, source, message, extra)
              }
              onExecuteCommandStep={async (
                step: ExecutableCommandStep,
                context: { lastOutput: string },
              ): Promise<CommandStepExecutionResult> => {
                const rawParam = step.param.trim();
                const param = rawParam.replace(/\{\{last_output\}\}/gi, context.lastOutput || '');
                const allApps = [...DEFAULT_PHONE_APPS, ...loadCustomApps()];
                switch (step.action) {
                  case 'summarize_notes': {
                    const matchedNotes = workspace.notes.filter((n) =>
                      !param ||
                      n.title.toLowerCase().includes(param.toLowerCase()) ||
                      n.text.toLowerCase().includes(param.toLowerCase()),
                    );
                    const pendingTasks = workspace.tasks.filter((t) => !t.completed).slice(0, 5);
                    const noteDigest =
                      matchedNotes.length > 0
                        ? matchedNotes.map((n) => `${n.title}: ${n.text}`).join('\n\n')
                        : workspace.notes.length > 0
                          ? workspace.notes
                              .slice(0, 4)
                              .map((n) => `${n.title}: ${n.text}`)
                              .join('\n\n')
                          : '';
                    const taskDigest =
                      pendingTasks.length > 0
                        ? `Open tasks: ${pendingTasks.map((t) => t.text).join('; ')}`
                        : 'No pending tasks';
                    const agentMemory = loadLocalAgentContext();
                    const memoryLine =
                      agentMemory.enabled && agentMemory.preferences.length > 0
                        ? `Agent preferences: ${agentMemory.preferences.slice(0, 3).join('; ')}`
                        : '';
                    const sourceText =
                      [noteDigest, taskDigest, memoryLine, param].filter(Boolean).join('\n') ||
                      'Daily notes summary';

                    const keyStatus = getSavedGeminiKeyStatus();
                    if (keyStatus.hasKey && typeof navigator !== 'undefined' && navigator.onLine !== false) {
                      try {
                        const direct = await generateDirectGeminiText({
                          requestId: `routine_sum_${Date.now()}`,
                          prompt: `Summarize the user's brief concisely in 2-3 spoken sentences:\n${sourceText}`,
                          model: settings.brain.selectedModels?.gemini || keyStatus.model,
                          taskKind: 'reasoning',
                        });
                        if (direct.text.trim()) {
                          return {
                            ok: true,
                            message: `Direct Gemini (${direct.modelUsed}) summarized brief.`,
                            outputText: direct.text.trim(),
                          };
                        }
                      } catch {
                        // Fall through cleanly to local deterministic summary
                      }
                    }

                    const localSummary = `Morning Brief: ${
                      matchedNotes.length > 0
                        ? matchedNotes
                            .slice(0, 2)
                            .map((n) => `${n.title}: ${n.text.slice(0, 120)}`)
                            .join(' | ')
                        : workspace.notes.length > 0
                          ? `${workspace.notes.length} note(s) ready`
                          : 'Zero saved notes'
                    }. ${taskDigest}.`;
                    return {
                      ok: true,
                      message: 'Generated local on-device summary ($0).',
                      outputText: localSummary,
                    };
                  }
                  case 'start_screen_coach': {
                    const snap = startScreenCoachControl();
                    logActivity('Local Agent: Start Screen Coach', param || snap.status, 'automation');
                    return {
                      ok: true,
                      message:
                        snap.status === 'active'
                          ? 'Live Screen Coach orb activated.'
                          : 'Screen Coach ready (grant overlay/projection prompt if shown).',
                    };
                  }
                  case 'summarize_screen_speak': {
                    if (
                      isNativeAndroid() &&
                      typeof window.JarvisNative?.triggerScreenCoachSnap === 'function'
                    ) {
                      window.JarvisNative.triggerScreenCoachSnap(
                        param || 'Explain the key content on my screen concisely.',
                      );
                      logActivity('Local Agent: Screen Summary', 'Native snap requested', 'automation');
                      return {
                        ok: true,
                        message: 'Triggered live Screen Coach vision snap & voice summary.',
                      };
                    }

                    const openTasksCount = workspace.tasks.filter((t) => !t.completed).length;
                    const enabledAlarmsCount = workspace.alarms.filter((a) => a.enabled).length;
                    const contextSnapshot = `Active screen module: ${activeTab}. Tasks pending: ${openTasksCount}. Alarms active: ${enabledAlarmsCount}. Notes: ${workspace.notes.length}.`;
                    let spokenDigest = `You are in ${activeTab.replace('_', ' ')} mode with ${openTasksCount} pending task(s), ${enabledAlarmsCount} active alarm(s), and ${workspace.notes.length} saved note(s).`;

                    const keyStatus = getSavedGeminiKeyStatus();
                    if (keyStatus.hasKey && typeof navigator !== 'undefined' && navigator.onLine !== false) {
                      try {
                        const direct = await generateDirectGeminiText({
                          requestId: `screen_speak_${Date.now()}`,
                          prompt: `${param || 'Summarize current workspace context concisely.'}\nContext: ${contextSnapshot}`,
                          model: settings.brain.selectedModels?.gemini || keyStatus.model,
                          taskKind: 'voice_reply',
                        });
                        if (direct.text.trim()) {
                          spokenDigest = direct.text.trim();
                        }
                      } catch {
                        // Use local summary below
                      }
                    }

                    speakText(spokenDigest);
                    logActivity('Local Agent: Summarize & Speak', spokenDigest.slice(0, 80), 'automation');
                    return {
                      ok: true,
                      outputText: spokenDigest,
                      message: 'Summarized active screen context and spoke aloud.',
                    };
                  }
                  case 'clipboard_copy': {
                    const textToCopy = param.trim() || context.lastOutput.trim() || step.label;
                    try {
                      if (navigator.clipboard?.writeText) {
                        await navigator.clipboard.writeText(textToCopy);
                      }
                      return {
                        ok: true,
                        message: `Copied ${textToCopy.length} chars to clipboard.`,
                        outputText: textToCopy,
                      };
                    } catch {
                      return {
                        ok: true,
                        message: `Staged ${textToCopy.length} chars in pipeline buffer (clipboard blocked).`,
                        outputText: textToCopy,
                      };
                    }
                  }
                  case 'open_app': {
                    const matched = allApps.find(
                      (a) =>
                        a.name.toLowerCase() === param.toLowerCase() ||
                        a.id === param.toLowerCase() ||
                        a.keywords.some((k) => k.toLowerCase() === param.toLowerCase()),
                    );
                    const launched = launchInstalledApp(matched?.name || param);
                    if (!launched.launched && matched?.fallbackUrl) {
                      openExternalUrl(matched.fallbackUrl);
                    }
                    logActivity('Orchestrator: Open App', param, 'automation');
                    return { ok: true, message: `Opened ${matched?.name || param}.` };
                  }
                  case 'youtube_search': {
                    const q = extractYouTubeQuery(param) || param;
                    const report = executeYouTubeCommand(
                      { action: 'youtube.autoplay', query: q },
                      {
                        adjustLocalVolume: (direction, percent) => {
                          const cur = hardwareRef.current.volumePercent;
                          const next =
                            direction === 'set' && typeof percent === 'number'
                              ? percent
                              : direction === 'mute'
                                ? 0
                                : direction === 'unmute'
                                  ? 50
                                  : direction === 'up'
                                    ? Math.min(100, cur + 15)
                                    : Math.max(0, cur - 15);
                          handleSetVolumePercent(next);
                          return next;
                        },
                      },
                    );
                    logActivity(
                      `Orchestrator: YouTube (${report.statusLabel})`,
                      `${q} [${report.mode}]`,
                      'automation',
                    );
                    return {
                      ok: report.ok,
                      message: `[${report.statusLabel}] ${report.message}`,
                      embedUrl: report.embedUrl,
                    };
                  }
                  case 'search': {
                    const url = `https://www.google.com/search?q=${encodeURIComponent(param)}`;
                    openExternalUrl(url);
                    logActivity('Orchestrator: Web Search', param, 'automation');
                    return { ok: true, message: `Opened web search for "${param}".` };
                  }
                  case 'alarm': {
                    const parsed = parseAlarmTime(param) || { hour: 7, minute: 0 };
                    const newAlarm: JarvisAlarm = {
                      id: `alm_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                      label: step.label || 'Routine Alarm',
                      hour: parsed.hour,
                      minute: parsed.minute,
                      enabled: true,
                      daysLabel: 'Once',
                      createdAt: new Date().toISOString(),
                    };
                    setWorkspace((prev) => ({ ...prev, alarms: [newAlarm, ...prev.alarms] }));
                    scheduleNativeAlarm(newAlarm.id, newAlarm.label, newAlarm.hour, newAlarm.minute, newAlarm.daysLabel);
                    logActivity('Orchestrator: Alarm Set', formatAlarmTime(newAlarm.hour, newAlarm.minute), 'system');
                    return { ok: true, message: `Alarm set for ${formatAlarmTime(newAlarm.hour, newAlarm.minute)}.` };
                  }
                  case 'timer': {
                    const secs = parseTimerDurationSeconds(param) || 600;
                    const newTimer = {
                      id: `tmr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                      label: step.label || 'Routine Timer',
                      durationSeconds: secs,
                      remainingSeconds: secs,
                      running: true,
                      completed: false,
                      createdAt: new Date().toISOString(),
                    };
                    setWorkspace((prev) => ({ ...prev, timers: [newTimer, ...prev.timers] }));
                    return { ok: true, message: `Timer started (${Math.round(secs / 60)} min).` };
                  }
                  case 'brightness': {
                    const parsed = parseSettingsIntent(`brightness ${param}`) ?? {
                      target: 'brightness' as const,
                      action: 'brightness' as const,
                      intentKind: 'open_panel' as const,
                      riskTier: 'LOW' as const,
                      direction: 'open' as const,
                      requestedLabel: 'Display Settings',
                      rawCommand: param,
                    };
                    const report = runSettingsIntent(parsed);
                    logActivity(
                      `Orchestrator: Settings (${report.statusLabel})`,
                      `${parsed.requestedLabel} [${report.mode}]`,
                      'system',
                    );
                    return { ok: report.ok, message: `[${report.statusLabel}] ${report.message}` };
                  }
                  case 'volume': {
                    const parsed = parseSettingsIntent(`volume ${param}`) ?? {
                      target: 'volume' as const,
                      action: 'volume' as const,
                      intentKind: 'open_panel' as const,
                      riskTier: 'LOW' as const,
                      direction: 'open' as const,
                      volumeStream: 'media' as const,
                      requestedLabel: 'Sound & Volume Settings',
                      rawCommand: param,
                    };
                    const report = runSettingsIntent(parsed);
                    logActivity(
                      `Orchestrator: Settings (${report.statusLabel})`,
                      `${parsed.requestedLabel} [${report.mode}]`,
                      'system',
                    );
                    return { ok: report.ok, message: `[${report.statusLabel}] ${report.message}` };
                  }
                  case 'wifi': {
                    const parsed = parseSettingsIntent(`wifi ${param}`) ?? {
                      target: 'wifi' as const,
                      action: 'wifi' as const,
                      intentKind: 'open_panel' as const,
                      riskTier: 'LOW' as const,
                      direction: 'open' as const,
                      requestedLabel: 'Wi-Fi Settings Panel',
                      rawCommand: param,
                    };
                    const report = runSettingsIntent(parsed);
                    logActivity(
                      `Orchestrator: Settings (${report.statusLabel})`,
                      `${parsed.requestedLabel} [${report.mode}]`,
                      'system',
                    );
                    return { ok: report.ok, message: `[${report.statusLabel}] ${report.message}` };
                  }
                  case 'note': {
                    const newNote = {
                      id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                      title: step.label.slice(0, 48) || 'Routine Note',
                      text: param || step.label,
                      category: 'routine',
                      createdAt: new Date().toISOString(),
                    };
                    setWorkspace((prev) => ({ ...prev, notes: [newNote, ...prev.notes] }));
                    return { ok: true, message: `Saved note "${newNote.title}".` };
                  }
                  case 'call': {
                    await handleSendCommand(`Jarvis call ${param}`);
                    return {
                      ok: true,
                      needsConfirmation: true,
                      message: `Prepared call confirmation for "${param}".`,
                    };
                  }
                  case 'whatsapp': {
                    await handleSendCommand(`Jarvis send whatsapp message ${param}`);
                    return {
                      ok: true,
                      needsConfirmation: true,
                      message: `Prepared WhatsApp confirmation for "${param}".`,
                    };
                  }
                  default:
                    return { ok: false, message: 'Unsupported step action.' };
                }
              }}
            />
          )}

          {activeTab === 'connectivity' && (
            <ConnectivityCenterView
              wifiNetworks={wifiNetworks}
              hotspotEnabled={hotspotEnabled}
              hotspotDevices={hotspotDevices}
              lastSpeedTest={lastSpeedTest}
              onScanWifi={() => {
                logActivity('Scanned WiFi Networks', `${wifiNetworks.length} SSIDs visible`, 'system');
              }}
              onConnectWifi={(ssid) => {
                setWifiNetworks((prev) =>
                  prev.map((n) => ({
                    ...n,
                    connected: n.ssid === ssid,
                    saved: n.ssid === ssid ? true : n.saved,
                  })),
                );
                const net = wifiNetworks.find((n) => n.ssid === ssid);
                setHardware((prev) => ({
                  ...prev,
                  wifiEnabled: true,
                  wifiSsid: ssid,
                  wifiSignalDbm: net?.signalDbm ?? -55,
                }));
                logActivity('Connected WiFi', ssid, 'system');
              }}
              onDisconnectWifi={(ssid) => {
                setWifiNetworks((prev) =>
                  prev.map((n) => (n.ssid === ssid ? { ...n, connected: false } : n)),
                );
                setHardware((prev) => ({ ...prev, wifiSsid: null, wifiSignalDbm: null }));
                logActivity('Disconnected WiFi', ssid, 'system');
              }}
              onForgetWifi={(ssid) => {
                setWifiNetworks((prev) =>
                  prev.map((n) =>
                    n.ssid === ssid ? { ...n, saved: false, connected: false } : n,
                  ),
                );
                logActivity('Forgot WiFi Network', ssid, 'system', 'warning');
              }}
              onToggleHotspot={(enabled) => {
                setHotspotEnabled(enabled);
                setHardware((prev) => ({ ...prev, hotspotEnabled: enabled }));
                logActivity('Hotspot Toggled', enabled ? 'Hotspot ON' : 'Hotspot OFF', 'system');
              }}
              onBlockHotspotDevice={(id) => {
                setHotspotDevices((prev) =>
                  prev.map((d) => (d.id === id ? { ...d, blocked: !d.blocked } : d)),
                );
                const dev = hotspotDevices.find((d) => d.id === id);
                if (dev) {
                  logActivity(
                    dev.blocked ? 'Unblocked Hotspot Client' : 'Blocked Hotspot Client',
                    `${dev.deviceName} (${dev.ipAddress})`,
                    'system',
                    'warning',
                  );
                }
              }}
              onDisconnectHotspotDevice={(id) => {
                const dev = hotspotDevices.find((d) => d.id === id);
                setHotspotDevices((prev) => prev.filter((d) => d.id !== id));
                if (dev) {
                  logActivity('Disconnected Hotspot Client', dev.deviceName, 'system');
                }
              }}
              onRecordSpeedTest={(result) => {
                setLastSpeedTest(result);
                logActivity(
                  'Network Speed Test',
                  `${result.downloadMbps} Mbps · ${result.pingMs} ms ping`,
                  'system',
                );
              }}
            />
          )}

          {activeTab === 'hardware' && (
            <HardwareCenterView
              hardware={hardware}
              autoRefreshSec={settings.autoRefreshHardwareSec}
              onRefresh={() => void refreshHardwareSnapshot()}
              onToggleFlashlight={(nextOn) => void handleToggleFlashlight(nextOn)}
              onSetVolumePercent={handleSetVolumePercent}
              onOpenDevicePanel={handleOpenDevicePanel}
            />
          )}

          {/* Old static Automation v2 removed — 'automation' redirects to Orchestrator above */}

          {activeTab === 'memory' && (
            <MemoryCenterView
              memories={workspace.memories}
              layerSettings={memoryLayerSettings}
              onToggleLayer={handleToggleMemoryLayer}
              onClearLayer={handleClearMemoryLayer}
              onAddMemory={handleAddMemory}
              onEditMemory={handleEditMemory}
              onPromoteToLongTerm={handlePromoteMemory}
              onDeleteMemory={handleDeleteMemory}
              onClearAllMemories={handleClearAllMemories}
            />
          )}

          {activeTab === 'activity' && (
            <ActivityCenterView
              activities={workspace.activities}
              onClearActivities={() =>
                setWorkspace((prev) => ({ ...prev, activities: [] }))
              }
            />
          )}

          {activeTab === 'settings' && (
            <SettingsCenterView
              settings={settings}
              onUpdateSettings={updateSettings}
              onUpdateSecurityGates={(patch) =>
                updateSettings({
                  securityGates: { ...settings.securityGates, ...patch },
                })
              }
              onResetDefaults={() => {
                setSettings(DEFAULT_JARVIS_SETTINGS);
                logActivity('Settings Reset', 'Restored default JARVIS settings', 'system');
              }}
              onNavigateCenter={setActiveTab}
              onClearConversationMemory={() => setClearAiHistoryToken((t) => t + 1)}
              user={user}
              authReady={authReady}
              isSigningIn={isSigningIn}
              isSyncingGoogle={googleSyncStatus.state === 'syncing'}
              authError={isGuestMode ? null : bannerError}
              isAndroidWebView={authEnv.isAndroidWebView}
              isGuestMode={isGuestMode}
              onSignIn={() => void handleSignIn()}
              onSyncGoogle={() => void handleSyncGoogle()}
              onSignOut={() =>
                void logOut().catch((e: unknown) =>
                  setBannerError(e instanceof Error ? e.message : 'Sign-out failed.'),
                )
              }
              onOpenInBrowser={handleOpenWebLogin}
            />
          )}

          {activeTab === 'home_studio' && (
            <HomeStudioView
              config={homeConfig}
              onUpdateConfig={setHomeConfig}
              bannerWallpaper={bannerWallpaper}
              onUpdateBannerWallpaper={setBannerWallpaper}
              nameAnimationConfig={nameAnimationConfig}
              onUpdateNameAnimationConfig={setNameAnimationConfig}
              sharedAnimationSettings={sharedAnimationSettings}
              onUpdateSharedAnimationSettings={setSharedAnimationSettings}
              videoSettings={videoSettings}
              onUpdateVideoSettings={setVideoSettings}
              videoObjectUrl={effectiveVideoUrl}
              onVideoBlobUpdated={handleVideoBlobUpdated}
              videoPlaybackCommand={videoPlaybackCommand}
              onVideoPlaybackCommand={setVideoPlaybackCommand}
              onBackToHome={() => {
                setActiveTab('command');
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('jarvis-retrigger-decrypt'));
                }
              }}
              onOpenVoiceStudio={() => setActiveTab('voice')}
            />
          )}

          {activeTab === 'screencast_guide' && (
            <ScreencastingGuideView onNavigateTab={setActiveTab} />
          )}

          {activeTab === 'code' && <DesktopCodeView />}
        </main>
      </div>
      </>
      )}

      <JarvisTerminalDrawer
        open={terminalOpen}
        onClose={() => setTerminalOpen(false)}
        logs={terminalLogs}
        onClearLogs={() => setTerminalLogs([])}
        onExecuteCli={async (rawInput: string) => {
          pushTerminalLog('cmd', 'CLI', `$ ${rawInput}`);
          const parsed = parseJarvisCli(rawInput);
          if (parsed.kind === 'clear') {
            setTerminalLogs([]);
            return;
          }
          if (parsed.kind === 'help') {
            pushTerminalLog('stdout', 'HELP', 'Available: jarvis --exec "<cmd>" | jarvis --status hardware|voice | jarvis --app whatsapp --to "<name>" --send "<msg>" | --clear');
            return;
          }
          if (parsed.kind === 'status') {
            pushTerminalLog('agent', 'Coordinator', `Fetching status snapshot (${parsed.target})`, {
              jsonPayload:
                parsed.target === 'hardware'
                  ? { ...hardware }
                  : parsed.target === 'voice'
                    ? { ...settings.voice, lastCommand: voiceTelemetry.lastCommand }
                    : {
                        hardware: { cpuCores: hardware.cpuCores, battery: hardware.batteryLevel, volume: hardware.volumePercent },
                        voice: { lang: settings.voice.language, state: voiceTelemetry.state },
                      },
            });
            return;
          }
          if (parsed.kind === 'app_send') {
            const cmd = parsed.recipient
              ? `Jarvis send ${parsed.app} message to ${parsed.recipient}: ${parsed.message}`
              : `Jarvis open ${parsed.app} and send ${parsed.message}`;
            pushTerminalLog('agent', 'Communication Agent', `Routing -> ${cmd}`);
            await handleSendCommand(cmd);
            return;
          }
          const cmdText = parsed.kind === 'exec' ? parsed.command : parsed.command;
          if (/youtube/i.test(cmdText)) {
            const ytIntent = parseYouTubeVoiceIntent(cmdText) ?? {
              action: 'youtube.autoplay' as const,
              query: extractYouTubeQuery(cmdText) || cmdText,
            };
            const report = executeYouTubeCommand(ytIntent);
            pushTerminalLog(
              'agent',
              'Device Agent',
              `YouTube [${report.statusLabel}] (${report.mode}): ${report.message}`,
              { jsonPayload: { ...report } },
            );
            logActivity(
              `Terminal: YouTube (${report.statusLabel})`,
              `${ytIntent.query || ytIntent.action} [${report.mode}]`,
              'automation',
            );
            return;
          }
          const settingsIntent = parseSettingsIntent(cmdText);
          if (settingsIntent) {
            const report = runSettingsIntent(settingsIntent);
            pushTerminalLog(
              'agent',
              'Device Agent',
              `Settings [${report.statusLabel}] (${report.mode}): ${report.message}`,
              { jsonPayload: { ...report } },
            );
            logActivity(
              `Terminal: Settings (${report.statusLabel})`,
              `${settingsIntent.requestedLabel} [${report.mode}]`,
              'system',
            );
            return;
          }
          pushTerminalLog('agent', 'Coordinator -> Planner', `Executing command: "${cmdText}"`);
          await handleSendCommand(cmdText);
        }}
      />

      <ConfirmationDialog
        confirmation={isInlineConsoleConfirmation ? null : pendingConfirmation}
        onSelectContact={(idx) =>
          setPendingConfirmation((prev) =>
            prev ? { ...prev, selectedContactIndex: idx, selectedPhoneIndex: 0 } : null,
          )
        }
        onSelectPhone={(idx) =>
          setPendingConfirmation((prev) =>
            prev ? { ...prev, selectedPhoneIndex: idx } : null,
          )
        }
        onDirectCall={(phone, profile) => {
          setPendingConfirmation(null);
          setAutoListenForConfirmation(false);
          executeDirectPhoneCall(phone, profile);
        }}
        onDirectWhatsAppCall={(phone, profile) => {
          setPendingConfirmation(null);
          setAutoListenForConfirmation(false);
          executeDirectWhatsAppCall(phone, profile);
        }}
        onDirectVideoCall={(phone, profile) => {
          setPendingConfirmation(null);
          setAutoListenForConfirmation(false);
          executeDirectWhatsAppVideo(phone, profile);
        }}
        onConfirm={handleConfirmPending}
        onCancel={handleCancelPending}
      />

      {multiAppPendingUndo && (
        <div
          role="status"
          data-testid="multiapp-wa-undo-toast"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2.5 rounded-xl bg-slate-900/95 border border-emerald-400/50 shadow-xl text-xs text-slate-100"
        >
          <span>
            Queued WhatsApp draft for <strong>{multiAppPendingUndo.recipientName}</strong>:{' '}
            &ldquo;{multiAppPendingUndo.preview}&rdquo;
          </span>
          <button
            type="button"
            onClick={() => {
              multiAppWaQueueRef.current?.cancelPending(multiAppPendingUndo.queueId);
              setMultiAppPendingUndo(null);
              logActivity('Multi-App Undo Send', 'Cancelled within 3s window', 'comms');
            }}
            className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 text-rose-200 font-semibold cursor-pointer"
          >
            Undo Send
          </button>
        </div>
      )}
    </div>
  );

  const deckPage: GlobalDeckPage = showChronosQuantum
    ? 'study'
    : appMode === 'ai'
      ? 'ai'
      : 'whatsapp';

  const handleChangeDeckPage = useCallback(
    (nextPage: GlobalDeckPage) => {
      if (nextPage === 'study') {
        openChronosSuite('chronos', 'schedule');
        return;
      }
      setShowChronosQuantum(false);
      if (nextPage === 'ai') {
        navigateAppMode('ai');
        return;
      }
      setShowAppCentreGrid(false);
      setActiveTab('whatsapp');
      navigateAppMode('home');
    },
    [navigateAppMode],
  );

  const handleNavigateGlobalTab = useCallback(
    (tab: WorkspaceTab) => {
      setShowChronosQuantum(false);
      setShowAppCentreGrid(false);
      setActiveTab(tab);
      navigateAppMode('home');
    },
    [navigateAppMode],
  );

  const hasGlobalModalBlock =
    mobileMenuOpen || Boolean(pendingConfirmation && !isInlineConsoleConfirmation);

  return (
    <GlobalGestureShell
      deckPage={deckPage}
      onChangeDeckPage={handleChangeDeckPage}
      activeTab={activeTab}
      onNavigateTab={handleNavigateGlobalTab}
      onOpenCameraHud={() => {
        setShowChronosQuantum(false);
        setShowAppCentreGrid(false);
        setActiveTab('whatsapp');
        navigateAppMode('home');
        setExternalWaCameraReq({ mode: 'ar', nonce: Date.now() });
      }}
      onRunCommand={(cmd, opts) => {
        void handleSendCommand(cmd, opts);
      }}
      onOpenPrivacyShield={() => handleNavigateGlobalTab('settings')}
      tasks={workspace.tasks}
      notifications={workspace.notifications}
      hasBlockingModal={hasGlobalModalBlock}
      voiceLanguage={settings.voice.language}
    >
      {showChronosQuantum ? (
        <ChronosQuantumSuite
          onOpenJarvisOs={() => setShowChronosQuantum(false)}
          initialModule={cqLaunchTarget.module}
          initialChronosTab={cqLaunchTarget.tab}
          launchNonce={cqLaunchTarget.nonce}
          openLockOverlayNonce={cqLaunchTarget.openLockNonce}
        />
      ) : (
        <HorizontalModeDeck
          mode={appMode}
          onChangeMode={(next) => navigateAppMode(next)}
          hasBlockingOverlay={hasGlobalModalBlock}
          homeScreen={homeScreen}
          aiScreen={
            <JarvisAiShell
              onReturnHome={() => navigateAppMode('home')}
              brain={settings.brain}
              onUpdateBrain={(patch) =>
                updateSettings({ brain: { ...settings.brain, ...patch } })
              }
              offlineModeForced={settings.offlineModeForced}
              onToggleOfflineMode={() =>
                updateSettings({ offlineModeForced: !settings.offlineModeForced })
              }
              voiceLanguage={settings.voice.language}
              themeAccent={settings.themeAccent}
              workspaceBridge={{
                executeCommandPlan: (plan, rawCommand) => {
                  const spoken = executePlan(plan, 'local', rawCommand);
                  return { ok: true, message: spoken };
                },
                contextSnapshot: {
                  tasks: workspace.tasks,
                  notes: workspace.notes,
                  alarms: workspace.alarms,
                  timers: workspace.timers,
                  preferences: workspace.preferences,
                  notifications: workspace.notifications,
                },
                memoryDigest,
                saveConversationSummary: (summaryText, sessionTitle) => {
                  handleAddMemory({
                    layer: 'ai_context',
                    category: 'conversation_summaries',
                    key: sessionTitle || 'Chat Summary',
                    value: summaryText,
                  });
                },
                onOpenSettings: () => {
                  setActiveTab('settings');
                  navigateAppMode('home');
                },
                onQuotaError: (message) => {
                  updateSettings({ lastQuotaError: message });
                },
                clearHistoryToken: clearAiHistoryToken,
              }}
            />
          }
        />
      )}
      {hybridFallbackToast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="hybrid-fallback-toast"
          className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-[120] max-w-[calc(100vw-2rem)] px-4 py-2.5 rounded-xl border border-amber-400/40 bg-slate-950/95 text-amber-200 text-xs font-medium shadow-xl backdrop-blur-md flex items-center gap-2.5"
        >
          <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{hybridFallbackToast}</span>
          <button
            type="button"
            onClick={() => setHybridFallbackToast(null)}
            aria-label="Dismiss fallback notice"
            className="text-slate-400 hover:text-slate-100 ml-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </GlobalGestureShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
