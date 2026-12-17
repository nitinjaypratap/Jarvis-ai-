import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import {
  AlarmClock,
  AlertTriangle,
  ArrowLeft,
  BookmarkPlus,
  Check,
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
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AiAttachment,
  AiDiscoveryResponse,
  AiLanguage,
  AiOutputMode,
  AiProviderId,
  PersonalAiMessage,
  PersonalAiSession,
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
} from '../../lib/aiApi';
import { speakNativeOrWeb } from '../../lib/nativeBridge';
import {
  buildContextWindowHistory,
  createAiId,
  createEmptyAiSession,
  deleteAiSession,
  deriveAiChatTitle,
  findDeepestAiLeaf,
  formatFileSize,
  getActiveAiBranchThread,
  getAiSiblingBranchInfo,
  loadPersistedAiSessions,
  readAttachmentFile,
  renameAiSession,
  savePersistedAiSessions,
  searchAiSessions,
} from '../../utils/jarvisAiChat';
import {
  parseLocalCommand,
  type LocalContextSnapshot,
} from '../../utils/jarvisCommands';
import { JarvisOrb } from '../JarvisOrb';
import { MarkdownMessage } from './MarkdownMessage';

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
  const [pendingSafety, setPendingSafety] = useState<PendingSafetyAction | null>(null);
  const [summarySavedToast, setSummarySavedToast] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  // Persist sessions to localStorage cleanly
  useEffect(() => {
    savePersistedAiSessions(sessions);
  }, [sessions]);

  // Clear history signal triggered from Settings -> Memory -> Clear Conversation Memory
  useEffect(() => {
    if (workspaceBridge.clearHistoryToken <= 0) return;
    const fresh = createEmptyAiSession(false);
    setSessions([fresh]);
    setActiveSessionId(fresh.id);
    savePersistedAiSessions([]);
  }, [workspaceBridge.clearHistoryToken]);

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

  // Map live activity to exact 5 Orb states
  const orbDisplay: { state: OrbState; phase: JarvisFeelPhase; subtext: string } = useMemo(() => {
    if (errorBanner || quotaBanner) {
      return {
        state: 'error',
        phase: 'Error',
        subtext: quotaBanner ? 'Free AI limit reached.' : 'Check configuration or connection',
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
    return {
      state: 'idle',
      phase: 'Idle',
      subtext: offlineModeForced
        ? 'Offline Mode · Local commands & local AI ready'
        : discovery?.gemini.configured
          ? `Ready · ${selectedModel} (Free Tier)`
          : discovery?.local.ollamaReachable || discovery?.local.lmStudioReachable
            ? 'Ready · Local AI detected'
            : 'Ready · Local JARVIS tools active',
    };
  }, [
    errorBanner,
    quotaBanner,
    isListeningMic,
    isStreaming,
    hasReceivedToken,
    selectedModel,
    offlineModeForced,
    discovery,
  ]);

  // Available models dropdown choices strictly zero-budget
  const availableModelOptions = useMemo(() => {
    const items: Array<{ providerId: AiProviderId; modelId: string; label: string }> = [];
    const geminiModels = discovery?.gemini.models ?? [
      {
        id: 'gemini-4-hydrogen',
        displayName: 'Gemini 4 Hydrogen (Free Tier)',
        providerId: 'gemini' as const,
        isFreeTier: true,
        supportsVision: true,
        supportsCode: true,
      },
      {
        id: 'gemini-3.5-flash-lite',
        displayName: 'Gemini 3.5 Flash Lite (Free Tier)',
        providerId: 'gemini' as const,
        isFreeTier: true,
        supportsVision: true,
        supportsCode: true,
      },
    ];
    for (const m of geminiModels) {
      items.push({
        providerId: 'gemini',
        modelId: m.id,
        label: `Gemini Free · ${m.id}`,
      });
    }
    for (const localModel of discovery?.local.models ?? []) {
      items.push({
        providerId: localModel.providerId,
        modelId: localModel.id,
        label: `${localModel.providerId === 'ollama' ? 'Ollama' : 'LM Studio'} · ${localModel.id}`,
      });
    }
    return items;
  }, [discovery]);

  const localFallbackAvailable = useMemo(
    () => Boolean(discovery?.local.ollamaReachable || discovery?.local.lmStudioReachable),
    [discovery],
  );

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

  const handleSelectModelChoice = (combinedValue: string) => {
    const [pid, ...rest] = combinedValue.split('::');
    const modelId = rest.join('::');
    const providerId = (pid as AiProviderId) || 'gemini';
    setActiveProvider(providerId);
    setSelectedModel(modelId);
    setErrorBanner(null);
    setQuotaBanner(false);
    onUpdateBrain({
      primaryBrain: providerId === 'custom' ? 'gemini' : providerId,
      selectedModels: {
        ...brain.selectedModels,
        [providerId === 'custom' ? 'gemini' : providerId]: modelId,
      },
    });
  };

  const handleSwitchToLocalAi = () => {
    const firstLocal = discovery?.local.models[0];
    if (!firstLocal) return;
    setActiveProvider(firstLocal.providerId);
    setSelectedModel(firstLocal.id);
    setQuotaBanner(false);
    setErrorBanner(null);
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
    const parentId =
      options?.parentId !== undefined
        ? options.parentId
        : activeThread.length > 0
          ? activeThread[activeThread.length - 1].id
          : null;

    const userMsg: PersonalAiMessage = {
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
          messages: [...s.messages, userMsg, confirmMsg],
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
        messages: [...s.messages, userMsg, toolMsg],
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
        messages: [...s.messages, userMsg, honestNoticeMsg],
        activeLeafId: honestNoticeMsg.id,
      }));
      return;
    }

    // 3. Enforce Strict Offline Mode Guard when user forced offline mode with cloud Gemini selected
    if (offlineModeForced && activeProvider === 'gemini') {
      const offlineNoticeMsg: PersonalAiMessage = {
        id: createAiId('a'),
        parentId: userMsg.id,
        role: 'assistant',
        content:
          'Offline Mode is enabled, so cloud Gemini requests are paused. Switch to a local AI model (Ollama / LM Studio) in the model selector above, or run local JARVIS commands (alarms, notes, tasks, device controls, Study Mode).',
        createdAt: new Date().toISOString(),
        providerId: 'jarvis_local',
        modelUsed: 'Offline Guard',
        status: 'completed',
      };
      updateSessionMessages(targetSessionId, (s) => ({
        ...s,
        title: nextTitle,
        updatedAt: new Date().toISOString(),
        messages: [...s.messages, userMsg, offlineNoticeMsg],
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
      messages: [...s.messages, userMsg, streamingAssistantMsg],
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

    try {
      await streamPersonalAiResponse(
        {
          requestId,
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
            const msg = errPayload.message || 'AI request failed.';
            const isQuota = Boolean(
              errPayload.quotaExhausted || /Free AI limit reached/i.test(msg),
            );
            setErrorBanner(msg);
            if (isQuota) {
              setQuotaBanner(true);
              workspaceBridge.onQuotaError('Free AI limit reached.');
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
          },
        },
        controller.signal,
      );
    } catch (err) {
      const errMsg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Generation stopped.'
          : err instanceof Error
            ? err.message
            : 'Connection error while contacting AI service.';
      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (!isAbort) {
        setErrorBanner(errMsg);
        if (/Free AI limit reached/i.test(errMsg)) {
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
      parentId: parentUser.parentId,
      reuseAttachments: parentUser.attachments,
      skipInputReset: true,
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

          {/* Compact Language / Mode / Context Controls */}
          <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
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

        {/* Status / Quota Exhausted / Error Banners */}
        {(quotaBanner || errorBanner) && (
          <div
            role="alert"
            className="shrink-0 mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-200"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
              <span>{quotaBanner ? 'Free AI limit reached.' : errorBanner}</span>
            </span>
            <div className="flex items-center gap-2">
              {quotaBanner && localFallbackAvailable && (
                <button
                  type="button"
                  onClick={handleSwitchToLocalAi}
                  className="px-2.5 py-1 font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-md cursor-pointer"
                >
                  Use Local AI
                </button>
              )}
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

                      {/* Attachments Preview */}
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {msg.attachments.map((att) =>
                            att.kind === 'image' && att.previewUrl ? (
                              <img
                                key={att.id}
                                src={att.previewUrl}
                                alt={att.name}
                                className="max-h-40 rounded-lg border border-slate-700 object-contain"
                              />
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

                      {/* Body or Inline Edit */}
                      {isEditing ? (
                        <div className="space-y-2">
                          <textarea
                            rows={3}
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-700 rounded-lg text-slate-100"
                          />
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
                        <p className="text-sm whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                      ) : msg.status === 'streaming' && !msg.content ? (
                        <p className="text-xs text-violet-300 animate-pulse">
                          Thinking on {msg.modelUsed || selectedModel}...
                        </p>
                      ) : (
                        <MarkdownMessage content={msg.content} />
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

          {/* Composer Bar: + Attachment | Microphone | Message Input | Send / Stop */}
          <div className="glass-panel rounded-2xl p-1.5 sm:p-2 flex items-end gap-1 sm:gap-2 border border-sky-500/25">
            <button
              type="button"
              data-testid="ai-attach-btn"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach image, code, or document"
              title="Attach image or document"
              className="p-2 sm:p-2.5 text-slate-300 hover:text-cyan-300 hover:bg-slate-800/80 rounded-xl shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="ai-mic-btn"
              onClick={handleMicToggle}
              aria-label={isListeningMic ? 'Stop voice input' : 'Start voice input'}
              title="Voice input (English, Hindi, Hinglish)"
              className={`p-2 sm:p-2.5 rounded-xl shrink-0 cursor-pointer transition-colors ${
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
      {historyOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Conversation History"
          className="absolute inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex"
        >
          <div className="w-80 max-w-[88vw] h-full bg-[#070d1d] border-r border-slate-800 p-4 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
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

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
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
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          className="flex-1 min-w-0 px-2 py-1 text-xs bg-slate-950 border border-slate-700 rounded text-slate-100"
                        />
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
            className="flex-1 cursor-pointer"
          />
        </div>
      )}
    </div>
  );
}
