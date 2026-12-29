import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlarmClock,
  AlertTriangle,
  ArrowLeft,
  BookmarkPlus,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Cpu,
  ExternalLink,
  FileCode2,
  FileText,
  History,
  Image as ImageIcon,
  Menu,
  MessageSquarePlus,
  Mic,
  MicOff,
  MonitorPlay,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  ShieldAlert,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AiAttachment,
  AiDiscoveryResponse,
  AiLanguage,
  AiOutputMode,
  AiProviderId,
  AiProviderTestResponse,
  PersonalAiMessage,
  PersonalAiSession,
  RichMediaClipMeta,
  VoiceMoodPayload,
} from '../../types/ai';
import type {
  BrainSettings,
  JarvisActionPlan,
  JarvisFeelPhase,
  OrbState,
} from '../../types/jarvis';
import {
  cancelAiRequest,
  discoverFreeAndLocalModels,
  streamPersonalAiResponse,
  testAiProviderConnection,
} from '../../lib/aiApi';
import { isNativeAndroid, speakNativeOrWeb } from '../../lib/nativeBridge';
import { VoiceDictationButton } from '../VoiceDictationButton';
import {
  buildOnDevicePromptWithPersona,
  emitHybridFallbackToast,
  generateLocalOnDeviceResponse,
  getRoutingDecisionForCurrentState,
} from '../../utils/localLlmEngine';
import {
  buildContextWindowHistory,
  buildModelSelectorOptions,
  createAiId,
  createEmptyAiSession,
  deleteAiSession,
  deriveAiChatTitle,
  findDeepestAiLeaf,
  formatFileSize,
  getActiveAiBranchThread,
  getAiSiblingBranchInfo,
  hasAnyConnectedLocalAi,
  loadPersistedAiSessions,
  readAttachmentFile,
  renameAiSession,
  resolveLocalSwitchTarget,
  savePersistedAiSessions,
  searchAiSessions,
} from '../../utils/jarvisAiChat';
import {
  parseLocalCommand,
  type LocalContextSnapshot,
} from '../../utils/jarvisCommands';
import { JarvisOrb } from '../JarvisOrb';
import { MarkdownMessage } from './MarkdownMessage';
import { VoiceMoodBubble } from './VoiceMoodBubble';
import { VoiceMoodRecorderBar } from './VoiceMoodRecorderBar';
import { CameraCaptureModal } from './CameraCaptureModal';
import { getActivePersonaPayload } from '../../utils/voicePersona';
import {
  clampClipDurationSec,
  extractVideoUrlKeyframeJpeg,
  pickSupportedVideoMimeType,
  SCREEN_CLIP_MAX_SEC,
  VIDEO_TARGET_BITRATE,
} from '../../utils/mediaCapture';

export interface JarvisAiWorkspaceBridge {
  executeCommandPlan: (
    plan: JarvisActionPlan,
    rawCommand: string,
  ) => { ok: boolean; message: string };
  contextSnapshot: LocalContextSnapshot;
  memoryDigest: string;
  saveConversationSummary: (summaryText: string, sessionTitle: string) => void;
  onOpenSettings: () => void;
  onQuotaError: (message: string) => void;
  clearHistoryToken: number;
}

interface JarvisAiShellProps {
  onReturnHome: () => void;
  brain: BrainSettings;
  onUpdateBrain: (patch: Partial<BrainSettings>) => void;
  offlineModeForced: boolean;
  onToggleOfflineMode?: () => void;
  voiceLanguage: 'en-IN' | 'hi-IN';
  themeAccent?: 'electric_blue' | 'cyan' | 'purple';
  workspaceBridge: JarvisAiWorkspaceBridge;
}

interface PendingSafetyAction {
  id: string;
  plan: JarvisActionPlan;
  rawCommand: string;
}

const CODE_STARTER_LANGUAGES = [
  'Python',
  'JavaScript',
  'TypeScript',
  'HTML',
  'CSS',
  'Java',
  'Kotlin',
  'C++',
  'SQL',
];

const QUICK_APP_OPTIONS = [
  { label: 'YouTube', command: 'Jarvis YouTube kholo' },
  { label: 'WhatsApp', command: 'Jarvis WhatsApp kholo' },
  { label: 'GitHub', command: 'Jarvis open GitHub' },
  { label: 'Gmail', command: 'Jarvis open Gmail' },
];

function isImageGenerationPrompt(prompt: string, hasImageAttachment: boolean): boolean {
  if (hasImageAttachment) return false;
  return /\b(?:generate|create|draw|make|render|paint)\s+(?:an?\s+|me\s+|some\s+)?(?:image|picture|photo|artwork|illustration|logo|wallpaper|avatar|video|animation)\b/i.test(
    prompt,
  );
}

export function JarvisAiShell({
  onReturnHome,
  brain,
  onUpdateBrain,
  offlineModeForced,
  onToggleOfflineMode,
  voiceLanguage,
  themeAccent = 'electric_blue',
  workspaceBridge,
}: JarvisAiShellProps) {
  const [sessions, setSessions] = useState<PersonalAiSession[]>(() => {
    const loaded = loadPersistedAiSessions();
    return loaded.length > 0 ? loaded : [createEmptyAiSession(false)];
  });
  const [activeSessionId, setActiveSessionId] = useState<string>(
    () => sessions[0]?.id || '',
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [discovery, setDiscovery] = useState<AiDiscoveryResponse | null>(null);
  const [activeProvider, setActiveProvider] = useState<AiProviderId>(
    brain.primaryBrain || 'gemini',
  );
  const [selectedModel, setSelectedModel] = useState<string>(
    brain.selectedModels?.[brain.primaryBrain] || 'gemini-4-hydrogen',
  );
  const [outputMode, setOutputMode] = useState<AiOutputMode>('balanced');
  const [aiLanguage, setAiLanguage] = useState<AiLanguage>('hinglish');

  const [inputText, setInputText] = useState('');
  const [attachments, setAttachments] = useState<AiAttachment[]>([]);
  const [showCodeHelper, setShowCodeHelper] = useState(false);
  const [showAppHelper, setShowAppHelper] = useState(false);

  const [isStreaming, setIsStreaming] = useState(false);
  const [hasReceivedToken, setHasReceivedToken] = useState(false);
  const [isListeningMic, setIsListeningMic] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [quotaBanner, setQuotaBanner] = useState(false);
  const [connectionProbe, setConnectionProbe] = useState<AiProviderTestResponse | null>(null);
  const [testingConnection, setTestingConnection] = useState(false);
  const [geminiStartupChip, setGeminiStartupChip] = useState<{
    status: 'checking' | 'connected' | 'invalid' | 'offline';
    model: string;
    reasonLabel?: string;
    detail?: string;
  }>({ status: 'checking', model: brain.selectedModels?.gemini || 'gemini-4-hydrogen' });
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [retryCountdownSec, setRetryCountdownSec] = useState<number | null>(null);
  const [pendingSafety, setPendingSafety] = useState<PendingSafetyAction | null>(null);
  const [summarySavedToast, setSummarySavedToast] = useState<string | null>(null);
  const [showVoiceMoodBar, setShowVoiceMoodBar] = useState(false);
  const [cameraModalMode, setCameraModalMode] = useState<'photo' | 'video' | null>(null);
  const [screenClipRecording, setScreenClipRecording] = useState(false);
  const [screenClipElapsedSec, setScreenClipElapsedSec] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);
  const didAutoPingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const screenRecorderRef = useRef<MediaRecorder | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenTimerRef = useRef<number | null>(null);
  const screenChunksRef = useRef<Blob[]>([]);
  const createdBlobUrlsRef = useRef<string[]>([]);

  const isOffline = offlineModeForced || !browserOnline;

  // Track real browser connectivity (Offline Guard activates only when offline or forced)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setBrowserOnline(true);
    const handleOffline = () => setBrowserOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Persist sessions to localStorage cleanly
  useEffect(() => {
    savePersistedAiSessions(sessions);
  }, [sessions]);

  // Clear history signal triggered from Settings -> Memory -> Clear Conversation Memory
  useEffect(() => {
    if (workspaceBridge.clearHistoryToken <= 0) return;
    createdBlobUrlsRef.current.forEach((u) => {
      if (u.startsWith('blob:')) URL.revokeObjectURL(u);
    });
    createdBlobUrlsRef.current = [];
    const fresh = createEmptyAiSession(false);
    setSessions([fresh]);
    setActiveSessionId(fresh.id);
    savePersistedAiSessions([]);
  }, [workspaceBridge.clearHistoryToken]);

  const registerBlobUrl = useCallback((url?: string) => {
    if (url && url.startsWith('blob:')) {
      createdBlobUrlsRef.current.push(url);
    }
  }, []);

  // Cleanup any blob URLs and active screen recorder streams on unmount
  useEffect(() => {
    return () => {
      if (screenTimerRef.current !== null) {
        window.clearInterval(screenTimerRef.current);
        screenTimerRef.current = null;
      }
      if (screenRecorderRef.current && screenRecorderRef.current.state !== 'inactive') {
        try {
          screenRecorderRef.current.stop();
        } catch {
          // Ignore recorder teardown error
        }
      }
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
      createdBlobUrlsRef.current.forEach((u) => {
        if (u.startsWith('blob:')) URL.revokeObjectURL(u);
      });
      createdBlobUrlsRef.current = [];
    };
  }, []);

  // Sync active provider/model from Home AI Brain when updated
  useEffect(() => {
    setActiveProvider(brain.primaryBrain || 'gemini');
    setSelectedModel(brain.selectedModels?.[brain.primaryBrain] || 'gemini-4-hydrogen');
  }, [brain.primaryBrain, brain.selectedModels]);

  // Discover available zero-budget Gemini + local models on mount
  const refreshModelDiscovery = useCallback(async () => {
    try {
      const data = await discoverFreeAndLocalModels();
      setDiscovery(data);
    } catch {
      // Honest unconfigured state
    }
  }, []);

  useEffect(() => {
    void refreshModelDiscovery();
  }, [refreshModelDiscovery]);

  const runStartupGeminiPing = useCallback(() => {
    if (isOffline) {
      setGeminiStartupChip({
        status: 'offline',
        model: brain.selectedModels?.gemini || 'gemini-4-hydrogen',
      });
      return;
    }
    const targetGeminiModel = brain.selectedModels?.gemini || 'gemini-1.5-flash';
    setGeminiStartupChip({ status: 'checking', model: targetGeminiModel });
    void testAiProviderConnection('gemini', targetGeminiModel)
      .then((res) => {
        if (res.ok && res.reachable) {
          setGeminiStartupChip({
            status: 'connected',
            model: res.modelTested || targetGeminiModel,
          });
        } else {
          const msgLower = (res.message || '').toLowerCase();
          const reasonLabel =
            res.quotaExhausted || res.statusCode === 429 || msgLower.includes('quota') || msgLower.includes('rate limit')
              ? 'Gemini Quota Limit'
              : !res.configured || msgLower.includes('no gemini api key')
                ? 'Add Key in Settings → AI Brain'
                : res.statusCode === 401 || res.statusCode === 403 || msgLower.includes('invalid') || msgLower.includes('api key')
                  ? 'Invalid Gemini Key • Settings → AI Brain'
                  : res.statusCode === 503 || msgLower.includes('network') || msgLower.includes('fetch') || msgLower.includes('timeout')
                    ? 'Gemini Network Error'
                    : 'Gemini Connection Error';
          setGeminiStartupChip({
            status: 'invalid',
            model: res.modelTested || targetGeminiModel,
            reasonLabel,
            detail: res.message,
          });
        }
      })
      .catch(() => {
        setGeminiStartupChip({
          status: 'invalid',
          model: targetGeminiModel,
          reasonLabel: 'Add Key in Settings → AI Brain',
          detail: 'Add your Google AI Studio Gemini API key under Settings → AI Brain.',
        });
      });
  }, [isOffline, brain.selectedModels?.gemini]);

  useEffect(() => {
    if (isOffline) {
      setGeminiStartupChip({
        status: 'offline',
        model: brain.selectedModels?.gemini || 'gemini-4-hydrogen',
      });
      return;
    }
    if (didAutoPingRef.current) return;
    didAutoPingRef.current = true;
    runStartupGeminiPing();
  }, [isOffline, brain.selectedModels?.gemini, runStartupGeminiPing]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? sessions[0] ?? createEmptyAiSession(false),
    [sessions, activeSessionId],
  );

  const activeThread = useMemo(
    () => getActiveAiBranchThread(activeSession.messages, activeSession.activeLeafId),
    [activeSession.messages, activeSession.activeLeafId],
  );

  const filteredSessions = useMemo(
    () => searchAiSessions(sessions, historySearch),
    [sessions, historySearch],
  );

  // Auto-scroll to latest message during conversation
  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeThread.length, isStreaming]);

  const localConnected = useMemo(() => hasAnyConnectedLocalAi(discovery), [discovery]);
  const localSwitchTarget = useMemo(() => resolveLocalSwitchTarget(discovery), [discovery]);

  // Map live activity to exact 5 Orb states
  const orbDisplay: { state: OrbState; phase: JarvisFeelPhase; subtext: string } = useMemo(() => {
    if (errorBanner || quotaBanner) {
      return {
        state: 'error',
        phase: 'Error',
        subtext: quotaBanner ? '429 Rate Limit Exceeded · Free AI limit reached.' : 'Check configuration or connection',
      };
    }
    if (isListeningMic) {
      return {
        state: 'listening',
        phase: 'Listening',
        subtext: 'Listening for English, Hindi, or Hinglish...',
      };
    }
    if (isStreaming && !hasReceivedToken) {
      return {
        state: 'thinking',
        phase: 'Thinking',
        subtext: `Thinking with ${selectedModel}...`,
      };
    }
    if (isStreaming && hasReceivedToken) {
      return {
        state: 'responding',
        phase: 'Responding',
        subtext: `Streaming response from ${selectedModel}...`,
      };
    }

    const localLabel = localConnected ? 'Local AI Ready' : 'Local AI Not Connected';

    if (isOffline) {
      return {
        state: 'idle',
        phase: 'Idle',
        subtext: offlineModeForced
          ? `Force Offline Mode · Cloud paused · ${localLabel}`
          : `Device Offline · Check internet connection · ${localLabel}`,
      };
    }

    if (connectionProbe && connectionProbe.providerId === activeProvider) {
      if (connectionProbe.ok && connectionProbe.reachable) {
        return {
          state: 'idle',
          phase: 'Idle',
          subtext: `Connected · ${connectionProbe.modelTested} (${connectionProbe.latencyMs} ms) · ${localLabel}`,
        };
      }
      return {
        state: 'idle',
        phase: 'Idle',
        subtext: `${activeProvider === 'gemini' ? 'Gemini attention needed' : 'Local AI Not Connected'} · ${localLabel}`,
      };
    }

    return {
      state: 'idle',
      phase: 'Idle',
      subtext:
        activeProvider !== 'gemini'
          ? localConnected
            ? `Ready · ${selectedModel} (Local AI Ready)`
            : `${localLabel} · Switch to Gemini or start local server`
          : discovery?.gemini.discoveredLive
            ? `Connected · ${selectedModel} (Free Tier) · ${localLabel}`
            : discovery?.gemini.configured
              ? `Gemini configured (${selectedModel}) · ${localLabel}`
              : discovery?.gemini.error
                ? `Gemini key needs attention · ${localLabel}`
                : `Ready · ${localLabel}`,
    };
  }, [
    errorBanner,
    quotaBanner,
    isListeningMic,
    isStreaming,
    hasReceivedToken,
    selectedModel,
    activeProvider,
    offlineModeForced,
    isOffline,
    discovery,
    localConnected,
    connectionProbe,
  ]);

  // Available models dropdown choices strictly zero-budget (Gemini Free Tier + Connected Local AI only)
  const availableModelOptions = useMemo(
    () => buildModelSelectorOptions(discovery),
    [discovery],
  );

  // Default to Gemini when configured and usable if stored local provider is disconnected
  useEffect(() => {
    if (!discovery) return;
    const isActiveInOptions = availableModelOptions.some(
      (opt) => opt.providerId === activeProvider && opt.modelId === selectedModel,
    );
    if (!isActiveInOptions) {
      const sameProvider = availableModelOptions.find((opt) => opt.providerId === activeProvider);
      if (sameProvider) {
        setSelectedModel(sameProvider.modelId);
        return;
      }
      if (availableModelOptions.length > 0) {
        const fallbackOpt =
          availableModelOptions.find((opt) => opt.providerId === 'gemini') ||
          availableModelOptions[0];
        setActiveProvider(fallbackOpt.providerId);
        setSelectedModel(fallbackOpt.modelId);
        onUpdateBrain({
          primaryBrain: fallbackOpt.providerId,
          selectedModels: {
            ...brain.selectedModels,
            [fallbackOpt.providerId]: fallbackOpt.modelId,
          },
        });
      }
    }
  }, [discovery, availableModelOptions, activeProvider, selectedModel, brain.selectedModels, onUpdateBrain]);

  const updateSessionMessages = useCallback(
    (
      sessionId: string,
      updater: (prev: PersonalAiSession) => PersonalAiSession,
    ) => {
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? updater(s) : s)),
      );
    },
    [],
  );

  const handleNewChat = () => {
    const next = createEmptyAiSession(false);
    setSessions((prev) => [next, ...prev]);
    setActiveSessionId(next.id);
    setErrorBanner(null);
    setQuotaBanner(false);
    setPendingSafety(null);
    setHistoryOpen(false);
  };

  const handleDeleteCurrentChat = () => {
    if (isStreaming) return;
    const remaining = deleteAiSession(sessions, activeSession.id);
    if (remaining.length === 0) {
      const fresh = createEmptyAiSession(false);
      setSessions([fresh]);
      setActiveSessionId(fresh.id);
    } else {
      setSessions(remaining);
      setActiveSessionId(remaining[0].id);
    }
    setErrorBanner(null);
    setQuotaBanner(false);
    setPendingSafety(null);
  };

  const handleSelectModelChoice = (combinedValue: string) => {
    const [pid, ...rest] = combinedValue.split('::');
    const modelId = rest.join('::');
    const providerId = (pid as AiProviderId) || 'gemini';
    setActiveProvider(providerId);
    setSelectedModel(modelId);
    setErrorBanner(null);
    setQuotaBanner(false);
    setConnectionProbe(null);
    onUpdateBrain({
      primaryBrain: providerId,
      selectedModels: {
        ...brain.selectedModels,
        [providerId]: modelId,
      },
    });
  };

  const handleSwitchToLocalAi = () => {
    const target = resolveLocalSwitchTarget(discovery);
    if (!target) {
      setErrorBanner('Local AI Not Connected: Local AI server not running. Start Ollama or LM Studio first.');
      return;
    }
    setActiveProvider(target.providerId);
    setSelectedModel(target.modelId);
    setQuotaBanner(false);
    setErrorBanner(null);
    setConnectionProbe(null);
    onUpdateBrain({
      primaryBrain: target.providerId,
      selectedModels: {
        ...brain.selectedModels,
        [target.providerId]: target.modelId,
      },
    });
  };

  const handleSwitchToGemini = () => {
    const geminiModel =
      availableModelOptions.find((opt) => opt.providerId === 'gemini')?.modelId ||
      brain.selectedModels?.gemini ||
      'gemini-4-hydrogen';
    setActiveProvider('gemini');
    setSelectedModel(geminiModel);
    setQuotaBanner(false);
    setErrorBanner(null);
    setConnectionProbe(null);
    onUpdateBrain({
      primaryBrain: 'gemini',
      selectedModels: {
        ...brain.selectedModels,
        gemini: geminiModel,
      },
    });
  };

  const handleTestConnection = async () => {
    if (testingConnection) return;
    setTestingConnection(true);
    try {
      const [probeRes] = await Promise.all([
        testAiProviderConnection(activeProvider, selectedModel),
        refreshModelDiscovery(),
      ]);
      setConnectionProbe(probeRes);
      if (activeProvider === 'gemini') {
        setGeminiStartupChip(
          probeRes.ok && probeRes.reachable
            ? { status: 'connected', model: probeRes.modelTested || selectedModel }
            : {
                status: 'invalid',
                model: probeRes.modelTested || selectedModel,
                detail: probeRes.message,
              },
        );
      }
      if (probeRes.ok && probeRes.reachable) {
        setErrorBanner(null);
        setQuotaBanner(false);
      } else if (probeRes.quotaExhausted) {
        setQuotaBanner(true);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : '503 Service Unavailable: Network issue hai. Internet connection check karo.';
      setConnectionProbe({
        ok: false,
        providerId: activeProvider,
        configured: false,
        reachable: false,
        statusCode: 503,
        latencyMs: 0,
        modelTested: selectedModel,
        message: msg,
      });
      if (activeProvider === 'gemini') {
        setGeminiStartupChip({
          status: 'invalid',
          model: selectedModel,
          detail: msg,
        });
      }
    } finally {
      setTestingConnection(false);
    }
  };

  const handleFilesSelected = async (
    e: ChangeEvent<HTMLInputElement>,
    source: AiAttachment['source'] = 'picker',
  ) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    const loaded: AiAttachment[] = [];
    for (const file of files.slice(0, 4)) {
      try {
        loaded.push(await readAttachmentFile(file, source));
      } catch {
        setErrorBanner(`Could not read attachment "${file.name}".`);
      }
    }
    setAttachments((prev) => [...prev, ...loaded].slice(0, 4));
  };

  const handleStopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (activeRequestIdRef.current) {
      void cancelAiRequest(activeRequestIdRef.current);
      activeRequestIdRef.current = null;
    }
    setRetryCountdownSec(null);
    setIsStreaming(false);
    setHasReceivedToken(false);
  };

  const handleSpeakMessage = (msgId: string, text: string) => {
    if (speakingMessageId === msgId) {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setSpeakingMessageId(null);
      return;
    }
    setSpeakingMessageId(msgId);
    speakNativeOrWeb(text, true);
    window.setTimeout(() => {
      setSpeakingMessageId((curr) => (curr === msgId ? null : curr));
    }, Math.min(18_000, Math.max(3000, text.length * 55)));
  };

  const handleCopyMessage = async (msgId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMessageId(msgId);
      window.setTimeout(() => {
        setCopiedMessageId((curr) => (curr === msgId ? null : curr));
      }, 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleSubmitPrompt = async (
    rawPrompt: string,
    options?: {
      parentId?: string | null;
      reuseAttachments?: AiAttachment[];
      skipInputReset?: boolean;
      existingUserMessage?: PersonalAiMessage;
    },
  ) => {
    const promptText = rawPrompt.trim();
    const activeAttachments = options?.reuseAttachments ?? attachments;
    if ((!promptText && activeAttachments.length === 0) || isStreaming) return;

    setErrorBanner(null);
    setQuotaBanner(false);
    setShowCodeHelper(false);
    setShowAppHelper(false);

    const effectivePrompt =
      promptText ||
      (activeAttachments.some((a) => a.kind === 'image')
        ? 'Describe this image, extract any visible text, and explain key details.'
        : 'Analyze the attached file.');

    const targetSessionId = activeSession.id;
    const existingUser = options?.existingUserMessage;
    const parentId =
      existingUser !== undefined
        ? existingUser.parentId
        : options?.parentId !== undefined
          ? options.parentId
          : activeThread.length > 0
            ? activeThread[activeThread.length - 1].id
            : null;

    const userMsg: PersonalAiMessage = existingUser ?? {
      id: createAiId('u'),
      parentId,
      role: 'user',
      content: effectivePrompt,
      createdAt: new Date().toISOString(),
      attachments: activeAttachments.length > 0 ? activeAttachments : undefined,
      status: 'completed',
    };

    const nextTitle =
      activeSession.messages.length === 0 ? deriveAiChatTitle(effectivePrompt) : activeSession.title;

    if (!options?.skipInputReset) {
      setInputText('');
      setAttachments([]);
    }

    const appendUserIfNew = existingUser ? [] : [userMsg];

    // 1. Check JARVIS Local Tools / Commands (only when no image is attached so image Q&A goes to Vision)
    const hasImage = activeAttachments.some((a) => a.kind === 'image');
    const localPlan = !hasImage
      ? parseLocalCommand(effectivePrompt, workspaceBridge.contextSnapshot)
      : null;

    if (localPlan) {
      if (localPlan.requiresConfirmation) {
        const confirmMsg: PersonalAiMessage = {
          id: createAiId('a'),
          parentId: userMsg.id,
          role: 'assistant',
          content:
            localPlan.confirmationPrompt ||
            'Please confirm this action before I execute it.',
          createdAt: new Date().toISOString(),
          providerId: 'jarvis_local',
          modelUsed: 'JARVIS Safety Gate',
          toolExecutionLabel: 'Confirmation Required',
          status: 'completed',
        };
        updateSessionMessages(targetSessionId, (s) => ({
          ...s,
          title: nextTitle,
          updatedAt: new Date().toISOString(),
          messages: [...s.messages, ...appendUserIfNew, confirmMsg],
          activeLeafId: confirmMsg.id,
        }));
        setPendingSafety({ id: confirmMsg.id, plan: localPlan, rawCommand: effectivePrompt });
        return;
      }

      const execResult = workspaceBridge.executeCommandPlan(localPlan, effectivePrompt);
      const replyText = execResult.message;
      const toolMsg: PersonalAiMessage = {
        id: createAiId('a'),
        parentId: userMsg.id,
        role: 'assistant',
        content: replyText,
        createdAt: new Date().toISOString(),
        providerId: 'jarvis_local',
        modelUsed: 'JARVIS Command Engine',
        toolExecutionLabel: localPlan.actionType.replace(/_/g, ' '),
        status: execResult.ok ? 'completed' : 'error',
        errorMessage: execResult.ok ? undefined : execResult.message,
      };
      updateSessionMessages(targetSessionId, (s) => ({
        ...s,
        title: nextTitle,
        updatedAt: new Date().toISOString(),
        messages: [...s.messages, ...appendUserIfNew, toolMsg],
        activeLeafId: toolMsg.id,
      }));
      return;
    }

    // 2. Enforce Zero-Budget Honest Image/Video Generation Guard (Never simulate generated images)
    if (isImageGenerationPrompt(effectivePrompt, hasImage)) {
      const honestNoticeMsg: PersonalAiMessage = {
        id: createAiId('a'),
        parentId: userMsg.id,
        role: 'assistant',
        content:
          'Image and video generation require a paid cloud API or a local Stable Diffusion / ComfyUI server, so they are disabled under the ₹0 / $0 zero-budget rule (JARVIS never simulates generated images).\n\nHowever, **Image Understanding (Vision)** is active: tap `+` or **Analyze Image** to upload a photo, screenshot, or diagram for description, OCR text extraction, and Q&A.',
        createdAt: new Date().toISOString(),
        providerId: 'jarvis_local',
        modelUsed: 'Zero-Budget Guard',
        status: 'completed',
      };
      updateSessionMessages(targetSessionId, (s) => ({
        ...s,
        title: nextTitle,
        updatedAt: new Date().toISOString(),
        messages: [...s.messages, ...appendUserIfNew, honestNoticeMsg],
        activeLeafId: honestNoticeMsg.id,
      }));
      return;
    }

    const { config: onDeviceCfg, decision: onDeviceDecision } =
      getRoutingDecisionForCurrentState(offlineModeForced);

    // 3. Enforce Offline Guard ONLY when navigator.onLine === false OR Force Offline Mode,
    // unless On-Device MediaPipe model is ready for local execution.
    if (
      onDeviceDecision.target !== 'local_on_device' &&
      isOffline &&
      activeProvider === 'gemini'
    ) {
      const offlineMsg = offlineModeForced
        ? 'Force Offline Mode is enabled, so cloud Gemini requests are paused. Click Go Online to allow Gemini requests.'
        : 'Device is offline. Internet connection check karo.';
      setErrorBanner(offlineMsg);
      const offlineNoticeMsg: PersonalAiMessage = {
        id: createAiId('a'),
        parentId: userMsg.id,
        role: 'assistant',
        content: offlineMsg,
        createdAt: new Date().toISOString(),
        providerId: 'jarvis_local',
        modelUsed: 'Offline Guard',
        status: 'completed',
      };
      updateSessionMessages(targetSessionId, (s) => ({
        ...s,
        title: nextTitle,
        updatedAt: new Date().toISOString(),
        messages: [...s.messages, ...appendUserIfNew, offlineNoticeMsg],
        activeLeafId: offlineNoticeMsg.id,
      }));
      return;
    }

    // 4. Stream AI response from zero-budget backend (/api/ai/stream)
    const assistantMsgId = createAiId('a');
    const requestId = createAiId('req');
    activeRequestIdRef.current = requestId;

    const streamingAssistantMsg: PersonalAiMessage = {
      id: assistantMsgId,
      parentId: userMsg.id,
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
      providerId: activeProvider,
      modelUsed: selectedModel,
      outputMode,
      language: aiLanguage,
      status: 'streaming',
    };

    const priorMessages =
      parentId === null
        ? []
        : getActiveAiBranchThread(activeSession.messages, parentId);
    const { history, compactedSummary } = buildContextWindowHistory(
      priorMessages,
      activeSession.summaryContext || '',
    );

    updateSessionMessages(targetSessionId, (s) => ({
      ...s,
      title: nextTitle,
      summaryContext: compactedSummary || s.summaryContext,
      updatedAt: new Date().toISOString(),
      messages: [...s.messages, ...appendUserIfNew, streamingAssistantMsg],
      activeLeafId: assistantMsgId,
    }));

    const controller = new AbortController();
    abortRef.current = controller;
    setIsStreaming(true);
    setHasReceivedToken(false);

    const startedAt = performance.now();
    let streamedText = '';

    // Append text file contents into prompt cleanly if documents/code attached
    const textAttachments = activeAttachments
      .filter((a) => a.textPreview)
      .map((a) => `\n\n--- Attached File: ${a.name} ---\n${a.textPreview}`)
      .join('');
    const promptWithDocs = `${effectivePrompt}${textAttachments}`;

    const waitWithCountdown = async (seconds: number, label: string, signal: AbortSignal) => {
      for (let remaining = seconds; remaining > 0; remaining -= 1) {
        if (signal.aborted) return false;
        setRetryCountdownSec(remaining);
        setErrorBanner(label.replace('{s}', String(remaining)));
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, 1000);
          signal.addEventListener(
            'abort',
            () => {
              window.clearTimeout(timer);
              resolve();
            },
            { once: true },
          );
        });
      }
      setRetryCountdownSec(null);
      return !signal.aborted;
    };

    type StreamAttemptError = {
      message: string;
      statusCode?: number;
      quotaExhausted?: boolean;
    };

    const runStreamAttempt = async (
      attemptRequestId: string,
    ): Promise<StreamAttemptError | null> => {
      const captured: { error: StreamAttemptError | null } = { error: null };
      await streamPersonalAiResponse(
        {
          requestId: attemptRequestId,
          providerId: activeProvider,
          model: selectedModel,
          prompt: promptWithDocs,
          outputMode,
          language: aiLanguage,
          privacyMode: 'standard',
          conversationHistory: history,
          memoryContext: compactedSummary
            ? `${workspaceBridge.memoryDigest} | ${compactedSummary}`
            : workspaceBridge.memoryDigest,
          attachments: activeAttachments.filter((a) => a.kind === 'image' && a.base64Data),
          ...getActivePersonaPayload(),
        },
        {
          onStart: (meta) => {
            updateSessionMessages(targetSessionId, (s) => ({
              ...s,
              messages: s.messages.map((m) =>
                m.id === assistantMsgId ? { ...m, modelUsed: meta.model || selectedModel } : m,
              ),
            }));
          },
          onDelta: (delta) => {
            streamedText += delta;
            setHasReceivedToken(true);
            setRetryCountdownSec(null);
            updateSessionMessages(targetSessionId, (s) => ({
              ...s,
              messages: s.messages.map((m) =>
                m.id === assistantMsgId ? { ...m, content: streamedText } : m,
              ),
            }));
          },
          onDone: (done) => {
            const elapsed = Math.round(performance.now() - startedAt);
            const finalText = streamedText || done.text || '';
            setErrorBanner(null);
            setQuotaBanner(false);
            setRetryCountdownSec(null);
            if (activeProvider === 'gemini') {
              setGeminiStartupChip({
                status: 'connected',
                model: done.modelUsed || selectedModel,
              });
            }
            updateSessionMessages(targetSessionId, (s) => ({
              ...s,
              updatedAt: new Date().toISOString(),
              messages: s.messages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content: finalText,
                      modelUsed: done.modelUsed || selectedModel,
                      status: 'completed',
                      latencyMs: done.latencyMs || elapsed,
                      usageTokens: done.usage?.totalTokens,
                    }
                  : m,
              ),
            }));
          },
          onCancelled: () => {
            setRetryCountdownSec(null);
            updateSessionMessages(targetSessionId, (s) => ({
              ...s,
              messages: s.messages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content: streamedText || '[Generation stopped]',
                      status: 'stopped',
                    }
                  : m,
              ),
            }));
          },
          onError: (errPayload) => {
            captured.error = {
              message: errPayload.message || 'AI request failed.',
              statusCode: errPayload.statusCode,
              quotaExhausted: errPayload.quotaExhausted,
            };
          },
        },
        controller.signal,
      );
      return captured.error;
    };

    try {
      if (onDeviceDecision.target === 'local_on_device') {
        try {
          const localPrompt = buildOnDevicePromptWithPersona(
            promptWithDocs,
            compactedSummary
              ? `${workspaceBridge.memoryDigest} | ${compactedSummary}`
              : workspaceBridge.memoryDigest,
            history.map((m) => ({ role: m.role, text: m.content })),
          );
          const localResult = await generateLocalOnDeviceResponse(
            localPrompt,
            {
              onDelta: (delta) => {
                streamedText += delta;
                setHasReceivedToken(true);
                updateSessionMessages(targetSessionId, (s) => ({
                  ...s,
                  messages: s.messages.map((m) =>
                    m.id === assistantMsgId
                      ? {
                          ...m,
                          content: streamedText,
                          modelUsed: `${onDeviceCfg.modelName || 'gemma-2b'} (MediaPipe)`,
                        }
                      : m,
                  ),
                }));
              },
            },
            controller.signal,
          );
          const finalLocalText = streamedText || localResult.text || '';
          setErrorBanner(null);
          setQuotaBanner(false);
          updateSessionMessages(targetSessionId, (s) => ({
            ...s,
            updatedAt: new Date().toISOString(),
            messages: s.messages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: finalLocalText,
                    providerId: 'jarvis_local',
                    modelUsed: `${localResult.modelName || onDeviceCfg.modelName} (MediaPipe)`,
                    status: 'completed',
                    latencyMs: localResult.latencyMs,
                  }
                : m,
            ),
          }));
          return;
        } catch (localErr) {
          if (controller.signal.aborted) {
            throw localErr;
          }
          if (isOffline) {
            throw localErr;
          }
          streamedText = '';
          emitHybridFallbackToast();
        }
      } else if (onDeviceDecision.fallbackToCloud && onDeviceDecision.toastMessage) {
        emitHybridFallbackToast(onDeviceDecision.toastMessage);
      }

      let attemptErr = await runStreamAttempt(requestId);

      // 1 automatic retry for HTTP 429 (10s countdown) or transient network error (4s countdown)
      if (attemptErr && !streamedText && !controller.signal.aborted && activeProvider === 'gemini') {
        const isQuota = Boolean(
          attemptErr.quotaExhausted ||
            attemptErr.statusCode === 429 ||
            /429|Free AI limit reached|Free limit hit/i.test(attemptErr.message),
        );
        const isNet =
          !isQuota &&
          (attemptErr.statusCode === 503 ||
            /Network issue|fetch failed|ECONN|ENOTFOUND|timed out/i.test(attemptErr.message));
        if (isQuota) {
          setQuotaBanner(true);
          const okToRetry = await waitWithCountdown(
            10,
            'Free limit hit (15 requests/min). {s} second me auto-retry ho raha hai…',
            controller.signal,
          );
          if (okToRetry) {
            const retryId = createAiId('req');
            activeRequestIdRef.current = retryId;
            attemptErr = await runStreamAttempt(retryId);
          }
        } else if (isNet) {
          const okToRetry = await waitWithCountdown(
            4,
            'Network issue hai. {s} second me auto-retry ho raha hai…',
            controller.signal,
          );
          if (okToRetry) {
            const retryId = createAiId('req');
            activeRequestIdRef.current = retryId;
            attemptErr = await runStreamAttempt(retryId);
          }
        }
      }

      if (controller.signal.aborted) {
        setRetryCountdownSec(null);
        updateSessionMessages(targetSessionId, (s) => ({
          ...s,
          messages: s.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: streamedText || '[Generation stopped]',
                  status: 'stopped',
                }
              : m,
          ),
        }));
      } else if (attemptErr) {
        const msg =
          /fetch failed|NetworkError|Failed to fetch/i.test(attemptErr.message)
            ? 'Network issue hai. Internet connection check karo.'
            : attemptErr.message;
        const isQuota = Boolean(
          attemptErr.quotaExhausted ||
            attemptErr.statusCode === 429 ||
            /429|Free AI limit reached|Free limit hit/i.test(msg),
        );
        setRetryCountdownSec(null);
        setErrorBanner(msg);
        if (isQuota) {
          setQuotaBanner(true);
          workspaceBridge.onQuotaError('Free AI limit reached.');
        }
        if (activeProvider === 'gemini' && (attemptErr.statusCode === 401 || /401|API key galat/i.test(msg))) {
          setGeminiStartupChip({ status: 'invalid', model: selectedModel, detail: msg });
        }
        updateSessionMessages(targetSessionId, (s) => ({
          ...s,
          messages: s.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: streamedText || msg,
                  status: 'error',
                  errorMessage: msg,
                  quotaExhausted: isQuota,
                }
              : m,
          ),
        }));
      }
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const rawMsg = err instanceof Error ? err.message : 'Network issue hai. Internet connection check karo.';
      const isNetCatch = /fetch failed|NetworkError|Failed to fetch|network/i.test(rawMsg);
      const errMsg = isAbort
        ? 'Generation stopped.'
        : isNetCatch
          ? 'Network issue hai. Internet connection check karo.'
          : rawMsg;
      if (!isAbort) {
        setErrorBanner(errMsg);
        if (/Free AI limit reached|429/i.test(errMsg)) {
          setQuotaBanner(true);
          workspaceBridge.onQuotaError('Free AI limit reached.');
        }
      }
      updateSessionMessages(targetSessionId, (s) => ({
        ...s,
        messages: s.messages.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                content: streamedText || (isAbort ? '[Generation stopped]' : errMsg),
                status: isAbort ? 'stopped' : 'error',
                errorMessage: isAbort ? undefined : errMsg,
              }
            : m,
        ),
      }));
    } finally {
      abortRef.current = null;
      activeRequestIdRef.current = null;
      setRetryCountdownSec(null);
      setIsStreaming(false);
      setHasReceivedToken(false);
    }
  };

  const handleConfirmPendingSafety = () => {
    if (!pendingSafety) return;
    const { plan, rawCommand } = pendingSafety;
    const approvedPlan: JarvisActionPlan = {
      ...plan,
      requiresConfirmation: false,
    };
    const result = workspaceBridge.executeCommandPlan(approvedPlan, rawCommand);
    setPendingSafety(null);
    const confirmOutcome: PersonalAiMessage = {
      id: createAiId('a'),
      parentId: activeThread[activeThread.length - 1]?.id ?? null,
      role: 'assistant',
      content: result.message,
      createdAt: new Date().toISOString(),
      providerId: 'jarvis_local',
      modelUsed: 'Confirmed Action',
      status: result.ok ? 'completed' : 'error',
    };
    updateSessionMessages(activeSession.id, (s) => ({
      ...s,
      messages: [...s.messages, confirmOutcome],
      activeLeafId: confirmOutcome.id,
    }));
  };

  const handleCancelPendingSafety = () => {
    if (!pendingSafety) return;
    setPendingSafety(null);
    const cancelMsg: PersonalAiMessage = {
      id: createAiId('a'),
      parentId: activeThread[activeThread.length - 1]?.id ?? null,
      role: 'assistant',
      content: 'Cancelled. No changes were made.',
      createdAt: new Date().toISOString(),
      providerId: 'jarvis_local',
      modelUsed: 'JARVIS Safety Gate',
      status: 'completed',
    };
    updateSessionMessages(activeSession.id, (s) => ({
      ...s,
      messages: [...s.messages, cancelMsg],
      activeLeafId: cancelMsg.id,
    }));
  };

  const handleMicToggle = () => {
    if (isListeningMic) {
      setIsListeningMic(false);
      return;
    }
    const SpeechCtor =
      typeof window !== 'undefined'
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : undefined;
    if (!SpeechCtor) {
      setErrorBanner(
        'Voice input is unavailable in this browser. Offline wake-word ("Jarvis" / "Hey Jarvis") requires the Android APK or Desktop Python runtime.',
      );
      return;
    }
    const recognition = new SpeechCtor();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = voiceLanguage || 'en-IN';
    setIsListeningMic(true);
    setErrorBanner(null);

    recognition.onresult = (event) => {
      const transcript = event.results[event.results.length - 1]?.[0]?.transcript?.trim() ?? '';
      setIsListeningMic(false);
      if (transcript) {
        void handleSubmitPrompt(transcript);
      }
    };
    recognition.onerror = (ev) => {
      setIsListeningMic(false);
      setErrorBanner(`Voice recognition error (${ev.error}). Check microphone permissions.`);
    };
    recognition.onend = () => {
      setIsListeningMic(false);
    };
    try {
      recognition.start();
    } catch {
      setIsListeningMic(false);
      setErrorBanner('Unable to start microphone capture.');
    }
  };

  const handleRegenerateMessage = (assistantMsg: PersonalAiMessage) => {
    if (!assistantMsg.parentId || isStreaming) return;
    const parentUser = activeSession.messages.find((m) => m.id === assistantMsg.parentId);
    if (!parentUser) return;
    void handleSubmitPrompt(parentUser.content, {
      reuseAttachments: parentUser.attachments,
      skipInputReset: true,
      existingUserMessage: parentUser,
    });
  };

  const handleSaveEditAndResend = (userMsg: PersonalAiMessage) => {
    const trimmed = editDraft.trim();
    if (!trimmed || isStreaming) return;
    setEditingMessageId(null);
    setEditDraft('');
    void handleSubmitPrompt(trimmed, {
      parentId: userMsg.parentId,
      reuseAttachments: userMsg.attachments,
      skipInputReset: true,
    });
  };

  const handleSaveSummaryToMemory = () => {
    if (activeThread.length === 0) return;
    const bullets = activeThread
      .slice(-6)
      .map((m) => `${m.role === 'user' ? 'User' : 'JARVIS'}: ${m.content.replace(/\s+/g, ' ').slice(0, 90)}`)
      .join(' | ');
    workspaceBridge.saveConversationSummary(bullets, activeSession.title);
    setSummarySavedToast('Conversation summary saved to Personal Memory.');
    window.setTimeout(() => setSummarySavedToast(null), 2600);
  };

  const appendUserRichMessage = useCallback(
    (msgPatch: Omit<PersonalAiMessage, 'id' | 'parentId' | 'role' | 'createdAt' | 'status'>) => {
      const parentId =
        activeThread.length > 0 ? activeThread[activeThread.length - 1].id : null;
      const newMsg: PersonalAiMessage = {
        id: createAiId('u'),
        parentId,
        role: 'user',
        createdAt: new Date().toISOString(),
        status: 'completed',
        ...msgPatch,
      };
      const nextTitle =
        activeSession.messages.length === 0
          ? deriveAiChatTitle(msgPatch.content)
          : activeSession.title;
      updateSessionMessages(activeSession.id, (s) => ({
        ...s,
        title: nextTitle,
        updatedAt: new Date().toISOString(),
        messages: [...s.messages, newMsg],
        activeLeafId: newMsg.id,
      }));
      return newMsg;
    },
    [activeSession.id, activeSession.messages.length, activeSession.title, activeThread, updateSessionMessages],
  );

  const handleSendVoiceMood = useCallback(
    (payload: VoiceMoodPayload) => {
      registerBlobUrl(payload.audioUrl);
      const labelText = payload.transcript
        ? `Voice Mood (${payload.moodId}): ${payload.transcript}`
        : `Voice Mood (${payload.moodId})`;
      appendUserRichMessage({
        content: labelText,
        voiceMood: payload,
      });
      setShowVoiceMoodBar(false);
    },
    [appendUserRichMessage, registerBlobUrl],
  );

  const handleAskAiOnVoiceMood = (voiceMood: VoiceMoodPayload) => {
    const prompt = voiceMood.transcript
      ? `Respond to this ${voiceMood.moodId} voice message: "${voiceMood.transcript}"`
      : `The user sent a ${voiceMood.moodId} voice note (${Math.max(1, Math.round(voiceMood.durationMs / 1000))}s). Reply warmly matching the ${voiceMood.moodId} context and ask how you can help.`;
    void handleSubmitPrompt(prompt);
  };

  const handleCameraPhotoCaptured = useCallback(
    (attachment: AiAttachment) => {
      setCameraModalMode(null);
      appendUserRichMessage({
        content: 'Instant Photo',
        attachments: [attachment],
      });
    },
    [appendUserRichMessage],
  );

  const handleCameraVideoNoteCaptured = useCallback(
    (clipMeta: RichMediaClipMeta) => {
      registerBlobUrl(clipMeta.videoUrl);
      setCameraModalMode(null);
      appendUserRichMessage({
        content: `Circular Video Note (${clipMeta.durationSec}s)`,
        clipMeta,
      });
    },
    [appendUserRichMessage, registerBlobUrl],
  );

  const stopScreenClipRecording = useCallback(() => {
    if (screenTimerRef.current !== null) {
      window.clearInterval(screenTimerRef.current);
      screenTimerRef.current = null;
    }
    if (isNativeAndroid() && typeof window.JarvisNative?.stopScreenClipRecording === 'function') {
      window.JarvisNative.stopScreenClipRecording();
      setScreenClipRecording(false);
      return;
    }
    if (screenRecorderRef.current && screenRecorderRef.current.state !== 'inactive') {
      try {
        screenRecorderRef.current.stop();
      } catch {
        setScreenClipRecording(false);
      }
    } else {
      setScreenClipRecording(false);
    }
  }, []);

  const handleStartScreenClipRecording = useCallback(async () => {
    if (screenClipRecording) {
      stopScreenClipRecording();
      return;
    }
    setErrorBanner(null);

    if (isNativeAndroid() && typeof window.JarvisNative?.startScreenClipRecording === 'function') {
      const started = window.JarvisNative.startScreenClipRecording(SCREEN_CLIP_MAX_SEC);
      if (started) {
        setScreenClipRecording(true);
        setScreenClipElapsedSec(0);
      } else {
        setErrorBanner('Could not start native Screen Clip recording.');
      }
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      setErrorBanner('Screen recording is unavailable in this browser.');
      return;
    }

    let displayStream: MediaStream | null = null;
    let micStream: MediaStream | null = null;
    try {
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: 1280, max: 1280 },
          height: { ideal: 720, max: 720 },
          frameRate: { ideal: 24, max: 30 },
        },
        audio: false,
      });

      if (navigator.mediaDevices.getUserMedia) {
        try {
          micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } catch {
          micStream = null;
        }
      }

      const combinedTracks = [
        ...displayStream.getVideoTracks(),
        ...(micStream ? micStream.getAudioTracks() : []),
      ];
      const combinedStream = new MediaStream(combinedTracks);
      screenStreamRef.current = combinedStream;
      screenChunksRef.current = [];

      const mimeType = pickSupportedVideoMimeType();
      const recorder = mimeType
        ? new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond: VIDEO_TARGET_BITRATE })
        : new MediaRecorder(combinedStream);
      screenRecorderRef.current = recorder;

      const startedAt = Date.now();
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          screenChunksRef.current.push(ev.data);
        }
      };

      const finishRecording = async () => {
        if (screenTimerRef.current !== null) {
          window.clearInterval(screenTimerRef.current);
          screenTimerRef.current = null;
        }
        setScreenClipRecording(false);
        combinedStream.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
        screenRecorderRef.current = null;

        const durationSec = clampClipDurationSec((Date.now() - startedAt) / 1000);
        const blob = new Blob(screenChunksRef.current, { type: mimeType || 'video/webm' });
        screenChunksRef.current = [];
        if (blob.size === 0) return;

        const videoUrl = URL.createObjectURL(blob);
        registerBlobUrl(videoUrl);
        const posterBase64 = await extractVideoUrlKeyframeJpeg(videoUrl);
        appendUserRichMessage({
          content: `Screen Clip + Voice Note (${durationSec}s)`,
          clipMeta: {
            kind: 'screen_clip',
            durationSec,
            videoUrl,
            mimeType: mimeType || 'video/webm',
            posterBase64: posterBase64 || undefined,
            circular: false,
          },
        });
      };

      recorder.onstop = () => {
        void finishRecording();
      };

      // Stop automatically if user clicks browser "Stop sharing"
      displayStream.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      });

      recorder.start(250);
      setScreenClipRecording(true);
      setScreenClipElapsedSec(0);
      screenTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        setScreenClipElapsedSec(elapsed);
        if (elapsed >= SCREEN_CLIP_MAX_SEC && recorder.state !== 'inactive') {
          recorder.stop();
        }
      }, 250);
    } catch {
      displayStream?.getTracks().forEach((t) => t.stop());
      micStream?.getTracks().forEach((t) => t.stop());
      setScreenClipRecording(false);
      setErrorBanner('Screen Clip recording was cancelled or permission was denied.');
    }
  }, [appendUserRichMessage, registerBlobUrl, screenClipRecording, stopScreenClipRecording]);

  // Listen for native Android CameraX and MediaProjection Screen Clip callbacks
  useEffect(() => {
    const onNativeCamera = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          mode?: 'photo' | 'video';
          error?: string;
          base64Data?: string;
          posterBase64?: string;
          videoUri?: string;
          durationSec?: number;
          mimeType?: string;
        }>
      ).detail;
      if (!detail) return;
      if (detail.error) {
        setErrorBanner(detail.error);
        return;
      }
      if (detail.mode === 'photo' && detail.base64Data) {
        const att: AiAttachment = {
          id: createAiId('cam'),
          name: `camera_${Date.now()}.jpg`,
          mimeType: detail.mimeType || 'image/jpeg',
          sizeBytes: Math.round((detail.base64Data.length * 3) / 4),
          kind: 'image',
          base64Data: detail.base64Data,
          previewUrl: `data:image/jpeg;base64,${detail.base64Data}`,
          source: 'camera',
          addedAt: new Date().toISOString(),
        };
        handleCameraPhotoCaptured(att);
      } else if (detail.mode === 'video') {
        handleCameraVideoNoteCaptured({
          kind: 'video_note',
          durationSec: clampClipDurationSec(detail.durationSec ?? 5),
          videoUrl: detail.videoUri,
          mimeType: detail.mimeType || 'video/mp4',
          posterBase64: detail.posterBase64,
          circular: true,
        });
      }
    };

    const onNativeScreenClip = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          error?: string;
          videoUri?: string;
          posterBase64?: string;
          durationSec?: number;
          mimeType?: string;
        }>
      ).detail;
      setScreenClipRecording(false);
      if (!detail) return;
      if (detail.error) {
        setErrorBanner(detail.error);
        return;
      }
      appendUserRichMessage({
        content: `Screen Clip + Voice Note (${clampClipDurationSec(detail.durationSec ?? 5)}s)`,
        clipMeta: {
          kind: 'screen_clip',
          durationSec: clampClipDurationSec(detail.durationSec ?? 5),
          videoUrl: detail.videoUri,
          mimeType: detail.mimeType || 'video/mp4',
          posterBase64: detail.posterBase64,
          circular: false,
        },
      });
    };

    window.addEventListener('jarvis-camera-captured', onNativeCamera);
    window.addEventListener('jarvis-screen-clip-captured', onNativeScreenClip);
    return () => {
      window.removeEventListener('jarvis-camera-captured', onNativeCamera);
      window.removeEventListener('jarvis-screen-clip-captured', onNativeScreenClip);
    };
  }, [appendUserRichMessage, handleCameraPhotoCaptured, handleCameraVideoNoteCaptured]);

  const handleOpenCamera = (mode: 'photo' | 'video') => {
    if (isNativeAndroid() && typeof window.JarvisNative?.openCameraCapture === 'function') {
      const ok = window.JarvisNative.openCameraCapture(mode);
      if (ok) return;
    }
    setCameraModalMode(mode);
  };

  const handleAskAiAboutClip = (clip: RichMediaClipMeta) => {
    if (isStreaming) return;
    const prompt =
      clip.kind === 'screen_clip'
        ? 'Analyze this recorded screen clip keyframe and explain what is happening or what I should do next.'
        : 'Analyze this video note keyframe and respond naturally.';
    const reuseAttachments: AiAttachment[] = clip.posterBase64
      ? [
          {
            id: createAiId('keyframe'),
            name: `${clip.kind}_keyframe.jpg`,
            mimeType: 'image/jpeg',
            sizeBytes: Math.round((clip.posterBase64.length * 3) / 4),
            kind: 'image',
            base64Data: clip.posterBase64,
            previewUrl: `data:image/jpeg;base64,${clip.posterBase64}`,
            source: 'screen',
            addedAt: new Date().toISOString(),
          },
        ]
      : [];
    void handleSubmitPrompt(prompt, {
      reuseAttachments,
      skipInputReset: true,
    });
  };

  const handleAskAiAboutImageAttachment = (att: AiAttachment) => {
    if (isStreaming) return;
    void handleSubmitPrompt(
      'Analyze this image, extract any visible text, and answer what stands out.',
      {
        reuseAttachments: [att],
        skipInputReset: true,
      },
    );
  };

  const handleKeyDownComposer = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (isStreaming) return;
      void handleSubmitPrompt(inputText);
    }
  };

  const accentGradientClass =
    themeAccent === 'cyan'
      ? 'from-cyan-500/15 via-slate-950 to-sky-950/30'
      : themeAccent === 'purple'
        ? 'from-violet-500/15 via-slate-950 to-indigo-950/30'
        : 'from-sky-500/15 via-slate-950 to-indigo-950/30';

  return (
    <div
      data-testid="jarvis-ai-shell"
      className={`min-h-dvh h-dvh flex flex-col bg-[#060b18] bg-gradient-to-b ${accentGradientClass} text-slate-100 relative overflow-hidden`}
    >
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,.txt,.md,.json,.csv,.py,.js,.jsx,.ts,.tsx,.html,.css,.java,.kt,.cpp,.c,.sql"
        onChange={(e) => void handleFilesSelected(e, 'picker')}
        className="hidden"
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handleFilesSelected(e, 'picker')}
        className="hidden"
      />

      {/* Top Header */}
      <header className="shrink-0 bg-slate-950/80 backdrop-blur-xl border-b border-slate-800/80 px-2.5 sm:px-5 h-14 flex items-center justify-between gap-1 sm:gap-2 z-20 pt-[env(safe-area-inset-top)]">
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <button
            type="button"
            data-testid="ai-return-home-btn"
            onClick={onReturnHome}
            title="Return Home (or swipe left / Alt+←)"
            className="inline-flex items-center gap-1.5 p-1.5 sm:px-2.5 sm:py-1.5 text-xs font-medium text-slate-200 bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 rounded-lg cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
            <span className="hidden sm:inline">Home</span>
          </button>
          <button
            type="button"
            data-testid="ai-history-drawer-btn"
            onClick={() => setHistoryOpen(true)}
            aria-label="Open conversation history"
            className="inline-flex items-center gap-1.5 p-1.5 sm:px-2.5 sm:py-1.5 text-xs font-medium text-slate-200 bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 rounded-lg cursor-pointer"
          >
            <History className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
            <span className="hidden md:inline">History ({sessions.length})</span>
          </button>
          <button
            type="button"
            data-testid="ai-new-chat-btn"
            onClick={handleNewChat}
            title="Start New Chat"
            className="inline-flex items-center gap-1 p-1.5 sm:px-2.5 sm:py-1.5 text-xs font-medium text-cyan-200 bg-sky-500/15 hover:bg-sky-500/25 border border-cyan-400/35 rounded-lg cursor-pointer"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">New Chat</span>
          </button>
          {activeThread.length > 0 && (
            <button
              type="button"
              data-testid="ai-delete-chat-btn"
              onClick={handleDeleteCurrentChat}
              disabled={isStreaming}
              title="Delete current chat"
              aria-label="Delete current chat"
              className="hidden sm:inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-rose-300 bg-slate-900/80 hover:bg-rose-500/15 border border-slate-700/80 hover:border-rose-400/40 rounded-lg disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <h1 className="font-display text-xs sm:text-base font-bold tracking-wide sm:tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-sky-300 via-cyan-200 to-violet-300 whitespace-nowrap shrink-0">
          JARVIS AI
        </h1>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <label htmlFor="ai-model-selector" className="sr-only">
            Select free-tier or local model
          </label>
          <select
            id="ai-model-selector"
            value={`${activeProvider}::${selectedModel}`}
            onChange={(e) => handleSelectModelChoice(e.target.value)}
            className="max-w-[96px] sm:max-w-[210px] px-1.5 sm:px-2 py-1 sm:py-1.5 text-[11px] font-mono text-cyan-200 bg-slate-900/90 border border-slate-700/80 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-400 truncate"
          >
            {availableModelOptions.map((opt) => (
              <option
                key={`${opt.providerId}::${opt.modelId}`}
                value={`${opt.providerId}::${opt.modelId}`}
              >
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            data-testid="ai-settings-btn"
            onClick={workspaceBridge.onOpenSettings}
            aria-label="Open JARVIS AI Settings"
            title="AI Settings"
            className="p-1.5 sm:p-2 text-slate-300 hover:text-white bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 rounded-lg cursor-pointer shrink-0"
          >
            <Settings className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 flex flex-col max-w-4xl w-full mx-auto px-3 sm:px-6 overflow-hidden">
        {/* Animated JARVIS Orb right below Top Header */}
        <div className="shrink-0 py-3 sm:py-4 flex flex-col items-center border-b border-slate-800/50">
          <JarvisOrb
            centered
            compact={activeThread.length > 0}
            orbState={orbDisplay.state}
            phaseLabel={orbDisplay.phase}
            statusSubtext={orbDisplay.subtext}
            onActivateVoice={handleMicToggle}
          />

          {/* Compact Online/Offline, Local AI Status, Language, Mode & Test Connection Controls */}
          <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
            <button
              type="button"
              data-testid="ai-offline-toggle-btn"
              onClick={() => {
                onToggleOfflineMode?.();
                setErrorBanner(null);
              }}
              aria-pressed={offlineModeForced}
              title={
                offlineModeForced
                  ? 'Offline Mode is ON (click to go Online)'
                  : 'Online (click to enable Offline Mode)'
              }
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border font-medium cursor-pointer transition-colors ${
                offlineModeForced
                  ? 'bg-amber-500/15 border-amber-400/40 text-amber-200 hover:bg-amber-500/25'
                  : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/25'
              }`}
            >
              {offlineModeForced ? (
                <>
                  <WifiOff className="w-3 h-3" aria-hidden="true" />
                  <span>Offline Mode</span>
                </>
              ) : (
                <>
                  <Wifi className="w-3 h-3" aria-hidden="true" />
                  <span>Online</span>
                </>
              )}
            </button>

            <span
              data-testid="gemini-status-chip"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border font-medium ${
                geminiStartupChip.status === 'connected'
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : geminiStartupChip.status === 'invalid'
                    ? 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                    : 'bg-slate-900/80 border-slate-800 text-slate-400'
              }`}
              title={
                geminiStartupChip.detail ||
                (geminiStartupChip.status === 'connected'
                  ? `Connected to ${geminiStartupChip.model}`
                  : 'Set GEMINI_API_KEY in AI Studio top-right ⚙️ (Settings) > Secrets')
              }
            >
              {geminiStartupChip.status === 'connected' ? (
                <>
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                  <span>Gemini Connected • {geminiStartupChip.model}</span>
                </>
              ) : geminiStartupChip.status === 'invalid' ? (
                <button
                  type="button"
                  onClick={runStartupGeminiPing}
                  className="inline-flex items-center gap-1 cursor-pointer hover:underline"
                  title="Tap to re-test Gemini connection"
                >
                  <AlertTriangle className="w-3 h-3 text-rose-400" aria-hidden="true" />
                  <span>{geminiStartupChip.reasonLabel || 'Gemini Invalid Key • AI Studio ⚙️ > Secrets'}</span>
                </button>
              ) : geminiStartupChip.status === 'offline' ? (
                <span>Gemini Paused (Offline)</span>
              ) : (
                <span>Checking Gemini...</span>
              )}
            </span>

            <span
              data-testid="ai-local-status-badge"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border ${
                localConnected
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-slate-900/80 border-slate-800 text-slate-400'
              }`}
            >
              <Cpu className="w-3 h-3" aria-hidden="true" />
              <span>{localConnected ? 'Local AI Ready' : 'Local AI Not Connected'}</span>
            </span>

            <button
              type="button"
              data-testid="ai-test-connection-btn"
              onClick={() => void handleTestConnection()}
              disabled={testingConnection}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-cyan-200 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3 h-3 ${testingConnection ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{testingConnection ? 'Testing...' : 'Test Connection'}</span>
            </button>

            <select
              aria-label="Response language"
              value={aiLanguage}
              onChange={(e) => setAiLanguage(e.target.value as AiLanguage)}
              className="px-2 py-1 rounded-md bg-slate-900/80 border border-slate-800 text-slate-300"
            >
              <option value="hinglish">EN / HI / Hinglish</option>
              <option value="en">English</option>
              <option value="hi">Hindi (हिन्दी)</option>
            </select>
            <select
              aria-label="Assistant mode"
              value={outputMode}
              onChange={(e) => setOutputMode(e.target.value as AiOutputMode)}
              className="px-2 py-1 rounded-md bg-slate-900/80 border border-slate-800 text-slate-300"
            >
              <option value="balanced">Balanced Assistant</option>
              <option value="code_first">Coding Assistant</option>
              <option value="deep_reasoning">Deep Reasoning</option>
              <option value="concise">Concise Answers</option>
            </select>
            {activeThread.length > 1 && (
              <button
                type="button"
                onClick={handleSaveSummaryToMemory}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900/80 hover:bg-slate-800 border border-slate-800 text-cyan-300 cursor-pointer"
              >
                <BookmarkPlus className="w-3 h-3" aria-hidden="true" />
                Save Summary to Memory
              </button>
            )}
          </div>
          {summarySavedToast && (
            <p className="mt-1.5 text-xs text-emerald-300">{summarySavedToast}</p>
          )}
        </div>

        {/* Live Connection Test Result Banner */}
        {connectionProbe && (
          <div
            data-testid="ai-connection-test-result"
            className={`shrink-0 mt-3 p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
              connectionProbe.ok && connectionProbe.reachable
                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
            }`}
          >
            <span className="flex items-center gap-2">
              {connectionProbe.ok && connectionProbe.reachable ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
              )}
              <span>
                <strong>
                  {connectionProbe.providerId} ({connectionProbe.modelTested})
                </strong>
                {typeof connectionProbe.statusCode === 'number'
                  ? ` · HTTP ${connectionProbe.statusCode}`
                  : ''}
                {`: ${connectionProbe.message}`}
                {connectionProbe.ok ? ` (${connectionProbe.latencyMs} ms)` : ''}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setConnectionProbe(null)}
              aria-label="Dismiss connection test result"
              className="p-1 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Status / Quota Exhausted / Error Banners */}
        {(quotaBanner || errorBanner) && (
          <div
            role="alert"
            className="shrink-0 mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-200"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
              <span>
                {retryCountdownSec !== null && errorBanner
                  ? errorBanner
                  : quotaBanner
                    ? errorBanner && /429|Free limit/i.test(errorBanner)
                      ? errorBanner
                      : '429 Rate Limit Exceeded: Free AI limit reached. Free limit hit (15 requests/min).'
                    : errorBanner}
              </span>
            </span>
            <div className="flex items-center gap-2">
              {activeProvider !== 'gemini' && (
                <button
                  type="button"
                  data-testid="switch-to-gemini-btn"
                  onClick={handleSwitchToGemini}
                  className="px-2.5 py-1 font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md cursor-pointer"
                >
                  Switch to Gemini
                </button>
              )}
              {offlineModeForced && onToggleOfflineMode && (
                <button
                  type="button"
                  data-testid="ai-go-online-btn"
                  onClick={onToggleOfflineMode}
                  className="px-2.5 py-1 font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md cursor-pointer"
                >
                  Go Online
                </button>
              )}
              {localSwitchTarget && activeProvider === 'gemini' && (
                <button
                  type="button"
                  data-testid="switch-to-local-ai-btn"
                  onClick={handleSwitchToLocalAi}
                  className="px-2.5 py-1 font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-md cursor-pointer"
                >
                  Switch to Local AI
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleTestConnection()}
                disabled={testingConnection}
                className="px-2.5 py-1 font-medium text-cyan-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-md cursor-pointer"
              >
                {testingConnection ? 'Testing...' : 'Test Connection'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuotaBanner(false);
                  setErrorBanner(null);
                }}
                aria-label="Dismiss error"
                className="p-1 text-rose-300 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Chat Feed or Welcome Screen */}
        <div className="flex-1 min-h-0 overflow-y-auto py-4 space-y-4">
          {activeThread.length === 0 ? (
            <div className="py-4 sm:py-8 flex flex-col items-center text-center space-y-6">
              <div className="max-w-lg space-y-2 glass-panel rounded-2xl p-5 sm:p-6 border border-cyan-500/20">
                <p
                  data-testid="jarvis-ai-welcome"
                  className="text-base sm:text-lg font-semibold text-slate-100 leading-relaxed whitespace-pre-line"
                >
                  {"Hello. I'm JARVIS.\nYour Personal AI Assistant.\nHow can I help you today?"}
                </p>
                <p className="text-xs text-slate-400">
                  Understands English, Hindi &amp; Hinglish · Connected to your tasks, notes, alarms, memory, and device controls
                </p>
              </div>

              {/* 6 Exact Quick Actions */}
              <div
                data-testid="jarvis-ai-quick-actions"
                className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 w-full max-w-xl"
              >
                <button
                  type="button"
                  onClick={() => {
                    setOutputMode('balanced');
                    textareaRef.current?.focus();
                  }}
                  className="flex items-center gap-2.5 p-3 rounded-xl glass-panel hover:border-sky-400/50 text-left transition-colors cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                  <span className="text-xs font-semibold text-slate-100">Ask Anything</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOutputMode('code_first');
                    setShowCodeHelper((v) => !v);
                    setShowAppHelper(false);
                    textareaRef.current?.focus();
                  }}
                  className="flex items-center gap-2.5 p-3 rounded-xl glass-panel hover:border-cyan-400/50 text-left transition-colors cursor-pointer"
                >
                  <Code2 className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
                  <span className="text-xs font-semibold text-slate-100">Write Code</span>
                </button>

                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="flex items-center gap-2.5 p-3 rounded-xl glass-panel hover:border-violet-400/50 text-left transition-colors cursor-pointer"
                >
                  <ImageIcon className="w-4 h-4 text-violet-400 shrink-0" aria-hidden="true" />
                  <span className="text-xs font-semibold text-slate-100">Analyze Image</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setInputText('Jarvis note likho ');
                    textareaRef.current?.focus();
                  }}
                  className="flex items-center gap-2.5 p-3 rounded-xl glass-panel hover:border-emerald-400/50 text-left transition-colors cursor-pointer"
                >
                  <StickyNote className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span className="text-xs font-semibold text-slate-100">Create Note</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setInputText('Jarvis kal subah 7 baje alarm laga do');
                    textareaRef.current?.focus();
                  }}
                  className="flex items-center gap-2.5 p-3 rounded-xl glass-panel hover:border-amber-400/50 text-left transition-colors cursor-pointer"
                >
                  <AlarmClock className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                  <span className="text-xs font-semibold text-slate-100">Set Alarm</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowAppHelper((v) => !v);
                    setShowCodeHelper(false);
                  }}
                  className="flex items-center gap-2.5 p-3 rounded-xl glass-panel hover:border-sky-400/50 text-left transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-4 h-4 text-sky-300 shrink-0" aria-hidden="true" />
                  <span className="text-xs font-semibold text-slate-100">Open App</span>
                </button>
              </div>

              {showCodeHelper && (
                <div className="w-full max-w-xl glass-panel rounded-xl p-3.5 text-left space-y-2 border border-cyan-500/30">
                  <p className="text-xs font-semibold text-cyan-300">
                    AI Coding Assistant (Generate, Explain, Debug, Refactor, Convert)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {CODE_STARTER_LANGUAGES.map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => {
                          setInputText(`Write clean ${lang} code for `);
                          textareaRef.current?.focus();
                        }}
                        className="px-2.5 py-1 text-[11px] font-mono text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-md cursor-pointer"
                      >
                        {lang}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {showAppHelper && (
                <div className="w-full max-w-xl glass-panel rounded-xl p-3.5 text-left space-y-2 border border-sky-500/30">
                  <p className="text-xs font-semibold text-sky-300">Launch App / Website</p>
                  <div className="flex flex-wrap gap-2">
                    {QUICK_APP_OPTIONS.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => void handleSubmitPrompt(item.command)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-100 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
                      >
                        Open {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {activeThread.map((msg) => {
                const isUser = msg.role === 'user';
                const siblingInfo = getAiSiblingBranchInfo(activeSession.messages, msg.id);
                const isEditing = editingMessageId === msg.id;

                return (
                  <div
                    key={msg.id}
                    data-testid={`ai-msg-${msg.role}`}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[92%] sm:max-w-[82%] rounded-2xl p-3.5 sm:p-4 space-y-2.5 ${
                        isUser
                          ? 'bg-sky-500/20 border border-sky-400/35 text-slate-100'
                          : 'glass-panel border border-slate-800/90 text-slate-100'
                      }`}
                    >
                      {/* Header metadata */}
                      <div className="flex items-center justify-between gap-3 text-[11px] text-slate-400">
                        <span className="font-semibold text-cyan-300">
                          {isUser ? 'You' : 'JARVIS'}
                          {!isUser && msg.modelUsed ? ` · ${msg.modelUsed}` : ''}
                        </span>
                        {siblingInfo.total > 1 && (
                          <div className="flex items-center gap-1 font-mono">
                            <button
                              type="button"
                              disabled={siblingInfo.index <= 0}
                              onClick={() => {
                                const prevSibling = siblingInfo.siblings[siblingInfo.index - 1];
                                if (!prevSibling) return;
                                const leaf = findDeepestAiLeaf(activeSession.messages, prevSibling.id);
                                updateSessionMessages(activeSession.id, (s) => ({
                                  ...s,
                                  activeLeafId: leaf,
                                }));
                              }}
                              aria-label="Previous version"
                              className="p-0.5 disabled:opacity-40 cursor-pointer"
                            >
                              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <span>
                              {siblingInfo.index + 1}/{siblingInfo.total}
                            </span>
                            <button
                              type="button"
                              disabled={siblingInfo.index >= siblingInfo.total - 1}
                              onClick={() => {
                                const nextSibling = siblingInfo.siblings[siblingInfo.index + 1];
                                if (!nextSibling) return;
                                const leaf = findDeepestAiLeaf(activeSession.messages, nextSibling.id);
                                updateSessionMessages(activeSession.id, (s) => ({
                                  ...s,
                                  activeLeafId: leaf,
                                }));
                              }}
                              aria-label="Next version"
                              className="p-0.5 disabled:opacity-40 cursor-pointer"
                            >
                              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Attachments Preview + 1-Tap Ask AI Chip */}
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-2.5">
                          {msg.attachments.map((att) =>
                            att.kind === 'image' && att.previewUrl ? (
                              <div key={att.id} className="space-y-1.5">
                                <img
                                  src={att.previewUrl}
                                  alt={att.name}
                                  className="max-h-48 rounded-lg border border-slate-700 object-contain"
                                />
                                {isUser && (
                                  <button
                                    type="button"
                                    data-testid="img-ask-ai-btn"
                                    disabled={isStreaming}
                                    onClick={() => handleAskAiAboutImageAttachment(att)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-[11px] font-semibold text-cyan-200 disabled:opacity-40 cursor-pointer"
                                  >
                                    <Sparkles className="w-3 h-3" aria-hidden="true" />
                                    Ask AI
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span
                                key={att.id}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900/90 border border-slate-700 text-xs text-slate-200"
                              >
                                <FileText className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
                                {att.name}
                              </span>
                            ),
                          )}
                        </div>
                      )}

                      {/* Live Mood Voice Message Card */}
                      {msg.voiceMood && (
                        <VoiceMoodBubble
                          voiceMood={msg.voiceMood}
                          onAskAi={
                            isUser
                              ? () => handleAskAiOnVoiceMood(msg.voiceMood!)
                              : undefined
                          }
                        />
                      )}

                      {/* Rich Video Note (Circular) or Screen Clip + Voice Note */}
                      {msg.clipMeta && (
                        <div
                          data-testid={`clip-card-${msg.clipMeta.kind}`}
                          className="space-y-2"
                        >
                          {msg.clipMeta.circular ? (
                            <div className="flex flex-col items-center gap-2">
                              <div className="w-44 h-44 sm:w-52 sm:h-52 rounded-full overflow-hidden border-2 border-cyan-400/70 bg-slate-950 relative">
                                {msg.clipMeta.videoUrl ? (
                                  <video
                                    src={msg.clipMeta.videoUrl}
                                    poster={
                                      msg.clipMeta.posterBase64
                                        ? `data:image/jpeg;base64,${msg.clipMeta.posterBase64}`
                                        : undefined
                                    }
                                    controls
                                    playsInline
                                    className="w-full h-full object-cover"
                                  />
                                ) : msg.clipMeta.posterBase64 ? (
                                  <img
                                    src={`data:image/jpeg;base64,${msg.clipMeta.posterBase64}`}
                                    alt="Video note preview"
                                    className="w-full h-full object-cover"
                                  />
                                ) : null}
                                <span className="absolute bottom-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-slate-950/80 border border-cyan-400/40 text-[10px] font-mono text-cyan-200 pointer-events-none">
                                  {msg.clipMeta.durationSec}s
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div className="rounded-xl overflow-hidden border border-sky-400/35 bg-slate-950 max-w-sm">
                              {msg.clipMeta.videoUrl ? (
                                <video
                                  src={msg.clipMeta.videoUrl}
                                  poster={
                                    msg.clipMeta.posterBase64
                                      ? `data:image/jpeg;base64,${msg.clipMeta.posterBase64}`
                                      : undefined
                                  }
                                  controls
                                  playsInline
                                  className="w-full max-h-56 object-contain"
                                />
                              ) : msg.clipMeta.posterBase64 ? (
                                <img
                                  src={`data:image/jpeg;base64,${msg.clipMeta.posterBase64}`}
                                  alt="Screen clip keyframe"
                                  className="w-full max-h-56 object-contain"
                                />
                              ) : null}
                              <div className="px-3 py-1.5 flex items-center justify-between text-[11px] font-mono text-slate-300 border-t border-slate-800">
                                <span>Screen Clip + Voice</span>
                                <span>{msg.clipMeta.durationSec}s</span>
                              </div>
                            </div>
                          )}

                          {isUser && msg.clipMeta.posterBase64 && (
                            <button
                              type="button"
                              data-testid="clip-ask-ai-btn"
                              disabled={isStreaming}
                              onClick={() => handleAskAiAboutClip(msg.clipMeta!)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-[11px] font-semibold text-cyan-200 disabled:opacity-40 cursor-pointer"
                            >
                              <Sparkles className="w-3 h-3" aria-hidden="true" />
                              {msg.clipMeta.kind === 'screen_clip'
                                ? 'Ask AI about this clip'
                                : 'Ask AI'}
                            </button>
                          )}
                        </div>
                      )}

                      {/* Body or Inline Edit */}
                      {isEditing ? (
                        <div className="space-y-2">
                          <div className="flex items-start gap-1.5">
                            <textarea
                              rows={3}
                              value={editDraft}
                              onChange={(e) => setEditDraft(e.target.value)}
                              className="flex-1 min-w-0 px-3 py-2 text-sm bg-slate-950 border border-slate-700 rounded-lg text-slate-100"
                            />
                            <VoiceDictationButton value={editDraft} onChangeValue={setEditDraft} size="xs" label="Dictate edited message" />
                          </div>
                          <div className="flex items-center gap-2 justify-end">
                            <button
                              type="button"
                              onClick={() => handleSaveEditAndResend(msg)}
                              className="px-3 py-1 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md cursor-pointer"
                            >
                              Save &amp; Send
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingMessageId(null)}
                              className="px-3 py-1 text-xs text-slate-300 bg-slate-800 rounded-md cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : isUser ? (
                        !msg.voiceMood && (
                          <p className="text-sm whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                        )
                      ) : msg.status === 'streaming' && !msg.content ? (
                        <p className="text-xs text-violet-300 animate-pulse">
                          Thinking on {msg.modelUsed || selectedModel}...
                        </p>
                      ) : (
                        <>
                          <MarkdownMessage content={msg.content} />
                          {!isUser && msg.status === 'error' && (
                            <div className="pt-1 flex flex-wrap items-center gap-2">
                              {msg.providerId &&
                                msg.providerId !== 'gemini' &&
                                msg.providerId !== 'jarvis_local' && (
                                  <button
                                    type="button"
                                    data-testid="msg-switch-to-gemini-btn"
                                    onClick={handleSwitchToGemini}
                                    className="px-2.5 py-1 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md cursor-pointer"
                                  >
                                    Switch to Gemini
                                  </button>
                                )}
                              {(msg.providerId === 'gemini' || msg.quotaExhausted) &&
                                (localSwitchTarget ? (
                                  <button
                                    type="button"
                                    data-testid="msg-switch-to-local-ai-btn"
                                    onClick={handleSwitchToLocalAi}
                                    className="px-2.5 py-1 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-md cursor-pointer"
                                  >
                                    Switch to Local AI
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-slate-400">
                                    Local AI Not Connected
                                  </span>
                                ))}
                              <button
                                type="button"
                                onClick={() => void handleTestConnection()}
                                className="px-2.5 py-1 text-xs font-medium text-cyan-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-md cursor-pointer"
                              >
                                Test Connection
                              </button>
                            </div>
                          )}
                        </>
                      )}

                      {/* Inline Safety Confirmation Actions */}
                      {!isUser && pendingSafety?.id === msg.id && (
                        <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-xs text-amber-300 mr-auto">
                            <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                            Explicit confirmation required
                          </span>
                          <button
                            type="button"
                            onClick={handleConfirmPendingSafety}
                            className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={handleCancelPendingSafety}
                            className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      )}

                      {/* Message Action Toolbar */}
                      {!isEditing && msg.status !== 'streaming' && (
                        <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-400">
                          <button
                            type="button"
                            onClick={() => void handleCopyMessage(msg.id, msg.content)}
                            className="inline-flex items-center gap-1 hover:text-cyan-300 cursor-pointer"
                          >
                            {copiedMessageId === msg.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                                <span className="text-emerald-300">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" aria-hidden="true" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>

                          {isUser ? (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMessageId(msg.id);
                                setEditDraft(msg.content);
                              }}
                              className="inline-flex items-center gap-1 hover:text-sky-300 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                          ) : (
                            <>
                              {msg.parentId && (
                                <button
                                  type="button"
                                  disabled={isStreaming}
                                  onClick={() => handleRegenerateMessage(msg)}
                                  className="inline-flex items-center gap-1 hover:text-cyan-300 disabled:opacity-40 cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                  <span>Regenerate</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleSpeakMessage(msg.id, msg.content)}
                                className="inline-flex items-center gap-1 hover:text-cyan-300 cursor-pointer"
                              >
                                {speakingMessageId === msg.id ? (
                                  <>
                                    <VolumeX className="w-3 h-3 text-amber-300" aria-hidden="true" />
                                    <span className="text-amber-300">Stop</span>
                                  </>
                                ) : (
                                  <>
                                    <Volume2 className="w-3 h-3" aria-hidden="true" />
                                    <span>Read Aloud</span>
                                  </>
                                )}
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={feedEndRef} />
            </div>
          )}
        </div>

        {/* Bottom Composer */}
        <footer className="shrink-0 pb-3 sm:pb-4 pt-2 border-t border-slate-800/70 space-y-2">
          {/* Active Screen Clip Recording Bar */}
          {screenClipRecording && (
            <div
              data-testid="screen-clip-recording-bar"
              className="rounded-xl border border-rose-400/45 bg-rose-500/10 px-3 py-2 flex items-center justify-between gap-2 text-xs text-rose-100"
            >
              <span className="inline-flex items-center gap-2 font-mono">
                <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse" aria-hidden="true" />
                Recording Screen Clip + Voice · {screenClipElapsedSec}s / {SCREEN_CLIP_MAX_SEC}s
              </span>
              <button
                type="button"
                data-testid="stop-screen-clip-btn"
                onClick={stopScreenClipRecording}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-semibold cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                Stop Clip
              </button>
            </div>
          )}

          {/* Live Mood Voice Recorder Bar */}
          {showVoiceMoodBar && (
            <VoiceMoodRecorderBar
              voiceLanguage={voiceLanguage}
              onSendVoiceMood={handleSendVoiceMood}
              onClose={() => setShowVoiceMoodBar(false)}
            />
          )}

          {/* Staged Attachments Preview + Vision Quick Helpers */}
          {attachments.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap gap-2">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200"
                  >
                    {att.kind === 'image' && att.previewUrl ? (
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="w-7 h-7 rounded object-cover"
                      />
                    ) : (
                      <FileCode2 className="w-4 h-4 text-cyan-300" aria-hidden="true" />
                    )}
                    <span className="max-w-[140px] truncate">{att.name}</span>
                    <span className="text-[10px] text-slate-400">
                      {formatFileSize(att.sizeBytes)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                      }
                      aria-label={`Remove ${att.name}`}
                      className="text-slate-400 hover:text-rose-300 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
              {attachments.some((a) => a.kind === 'image') && (
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Describe this image',
                    'Extract all text (OCR)',
                    'Analyze this screenshot',
                    'Explain this diagram',
                  ].map((visionPrompt) => (
                    <button
                      key={visionPrompt}
                      type="button"
                      onClick={() => setInputText(visionPrompt)}
                      className="px-2 py-1 text-[11px] text-violet-200 bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/30 rounded-md cursor-pointer"
                    >
                      {visionPrompt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Composer Bar: + Attachment | Camera | Screen Clip | Voice Mood | Microphone | Input | Send */}
          <div className="glass-panel rounded-2xl p-1.5 sm:p-2 flex items-end gap-1 sm:gap-1.5 border border-sky-500/25">
            <button
              type="button"
              data-testid="ai-attach-btn"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach image, code, or document"
              title="Attach image or document"
              className="p-2 text-slate-300 hover:text-cyan-300 hover:bg-slate-800/80 rounded-xl shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="ai-camera-btn"
              onClick={() => handleOpenCamera('photo')}
              aria-label="Open camera photo or video note"
              title="Camera: Instant Photo & Circular Video Note"
              className="p-2 text-slate-300 hover:text-cyan-300 hover:bg-slate-800/80 rounded-xl shrink-0 cursor-pointer"
            >
              <Camera className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="ai-screen-clip-btn"
              onClick={() => void handleStartScreenClipRecording()}
              aria-label={screenClipRecording ? 'Stop screen clip recording' : 'Record screen clip with voice note'}
              title="Record Screen Clip + Voice Note (up to 60s)"
              className={`p-2 rounded-xl shrink-0 cursor-pointer transition-colors ${
                screenClipRecording
                  ? 'bg-rose-500 text-white'
                  : 'text-slate-300 hover:text-sky-300 hover:bg-slate-800/80'
              }`}
            >
              <MonitorPlay className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="ai-voice-mood-btn"
              onClick={() => setShowVoiceMoodBar((v) => !v)}
              aria-pressed={showVoiceMoodBar}
              aria-label="Record Live Mood voice message"
              title="Live Mood Voice Message (9 animated moods)"
              className={`p-2 rounded-xl shrink-0 cursor-pointer transition-colors ${
                showVoiceMoodBar
                  ? 'bg-cyan-400 text-slate-950'
                  : 'text-slate-300 hover:text-cyan-300 hover:bg-slate-800/80'
              }`}
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="ai-mic-btn"
              onClick={handleMicToggle}
              aria-label={isListeningMic ? 'Stop voice input' : 'Start voice input'}
              title="Voice input (English, Hindi, Hinglish)"
              className={`p-2 rounded-xl shrink-0 cursor-pointer transition-colors ${
                isListeningMic
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:text-emerald-300 hover:bg-slate-800/80'
              }`}
            >
              {isListeningMic ? (
                <MicOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Mic className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <label htmlFor="jarvis-ai-input" className="sr-only">
              Message JARVIS AI
            </label>
            <textarea
              ref={textareaRef}
              id="jarvis-ai-input"
              data-testid="jarvis-ai-input"
              rows={1}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={handleKeyDownComposer}
              placeholder="Message JARVIS..."
              className="flex-1 min-w-0 min-h-[36px] max-h-32 py-2 px-1.5 text-sm leading-5 text-slate-100 bg-transparent placeholder:text-slate-500 resize-none focus:outline-none"
            />

            {isStreaming ? (
              <button
                type="button"
                data-testid="ai-stop-btn"
                onClick={handleStopGeneration}
                aria-label="Stop generation"
                className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 sm:py-2.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-xl shrink-0 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                <span className="hidden sm:inline">Stop</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="ai-send-btn"
                disabled={!inputText.trim() && attachments.length === 0}
                onClick={() => void handleSubmitPrompt(inputText)}
                aria-label="Send message"
                className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 sm:py-2.5 text-xs font-semibold text-slate-950 bg-gradient-to-r from-sky-400 to-cyan-400 hover:from-sky-300 hover:to-cyan-300 disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-500 rounded-xl shrink-0 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Send</span>
              </button>
            )}
          </div>
        </footer>
      </div>

      {/* Conversation History Drawer */}
      {historyOpen && (() => {
        const drawerNode = (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Conversation History"
            className="fixed inset-0 z-50 w-full max-w-[100vw] h-[100dvh] bg-slate-950/80 backdrop-blur-sm flex overflow-hidden"
          >
            <div className="jarvis-drawer max-w-[min(20rem,88vw)] bg-[#070d1d] border-r border-slate-800 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800 min-w-0">
              <h2 className="text-sm font-bold text-slate-100">Conversations</h2>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close history drawer"
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="search"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Search chats..."
                  aria-label="Search conversations"
                  className="w-full pl-8 pr-3 py-1.5 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-400"
                />
              </div>
              <VoiceDictationButton value={historySearch} onChangeValue={setHistorySearch} size="xs" label="Search chats by voice" />
              <button
                type="button"
                onClick={handleNewChat}
                className="px-2.5 py-1.5 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-lg cursor-pointer shrink-0"
              >
                + New
              </button>
            </div>

            <ul className="flex-1 overflow-y-auto space-y-1.5">
              {filteredSessions.map((sess) => {
                const isSelected = sess.id === activeSession.id;
                const isRenaming = renamingId === sess.id;
                return (
                  <li
                    key={sess.id}
                    className={`rounded-lg border p-2.5 space-y-1 ${
                      isSelected
                        ? 'bg-sky-500/15 border-sky-400/40'
                        : 'bg-slate-900/60 border-slate-800/80 hover:border-slate-700'
                    }`}
                  >
                    {isRenaming ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          aria-label="Rename conversation"
                          className="flex-1 min-w-0 px-2 py-1 text-xs bg-slate-950 border border-slate-700 rounded text-slate-100"
                        />
                        <VoiceDictationButton value={renameDraft} onChangeValue={setRenameDraft} size="xs" label="Dictate conversation name" />
                        <button
                          type="button"
                          onClick={() => {
                            setSessions((prev) => renameAiSession(prev, sess.id, renameDraft));
                            setRenamingId(null);
                          }}
                          aria-label="Confirm rename"
                          className="p-1 text-emerald-300 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingId(null)}
                          aria-label="Cancel rename"
                          className="p-1 text-slate-400 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSessionId(sess.id);
                            setHistoryOpen(false);
                          }}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <p className="text-xs font-semibold text-slate-100 truncate">
                            {sess.title}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {sess.messages.length} messages
                          </p>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(sess.id);
                              setRenameDraft(sess.title);
                            }}
                            aria-label={`Rename ${sess.title}`}
                            className="p-1 text-slate-400 hover:text-cyan-300 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const remaining = deleteAiSession(sessions, sess.id);
                              if (remaining.length === 0) {
                                const fresh = createEmptyAiSession(false);
                                setSessions([fresh]);
                                setActiveSessionId(fresh.id);
                              } else {
                                setSessions(remaining);
                                if (sess.id === activeSession.id) {
                                  setActiveSessionId(remaining[0].id);
                                }
                              }
                            }}
                            aria-label={`Delete ${sess.title}`}
                            className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
          <button
            type="button"
            aria-label="Close drawer overlay"
            onClick={() => setHistoryOpen(false)}
            className="flex-1 min-w-0 cursor-pointer"
          />
        </div>
        );
        return typeof document !== 'undefined'
          ? createPortal(drawerNode, document.body)
          : drawerNode;
      })()}

      {/* Instant Camera Photo & Circular Video Note Modal */}
      {cameraModalMode && (
        <CameraCaptureModal
          initialMode={cameraModalMode}
          onCapturePhoto={handleCameraPhotoCaptured}
          onCaptureVideoNote={handleCameraVideoNoteCaptured}
          onClose={() => setCameraModalMode(null)}
        />
      )}
    </div>
  );
}
