import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Code2,
  Cpu,
  FileSearch,
  History,
  Image as ImageIcon,
  Layers,
  Lock,
  MessageSquare,
  MoreHorizontal,
  Shield,
  ShieldAlert,
  Sparkles,
  Swords,
  Trash2,
  Trophy,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import type {
  ArenaArchiveCategory,
  ArenaAttachment,
  ArenaBattleContender,
  ArenaBattleCriterion,
  ArenaBattleRun,
  ArenaBattleVoteType,
  ArenaChatMessage,
  ArenaChatSession,
  ArenaCodeLanguage,
  ArenaCodeSnippet,
  ArenaCodeTaskMode,
  ArenaCodeWorkspaceState,
  ArenaImageAspectRatio,
  ArenaImageAsset,
  ArenaImageResolution,
  ArenaImageStylePreset,
  ArenaLanguage,
  ArenaModeId,
  ArenaOutputMode,
  ArenaPrivacyMode,
  ArenaPromptStudioTemplate,
  ArenaProviderId,
  ArenaProviderSummary,
  ArenaQueuedSubmission,
  ArenaResearchCitationPolicy,
  ArenaResearchDepth,
  ArenaResearchSource,
  ArenaVideoStudioState,
} from '../../types/arena';
import type { BrainSettings, JarvisFeelPhase, OrbState } from '../../types/jarvis';
import {
  ADMIN_AI_STARTERS,
  ARENA_LANGUAGES,
  ARENA_NAV_ITEMS,
  ARENA_OUTPUT_MODES,
  buildArenaCatalog,
  filterCatalogForPrivacy,
  formatFileSize,
  normalizeSelectedModelsForMode,
  toggleArenaModelSelection,
} from '../../utils/arenaComposer';
import {
  buildMultiTurnPrompt,
  createChatId,
  createEmptyChatSession,
  deriveChatTitle,
  findDeepestLeafForBranch,
  getActiveBranchThread,
  loadPersistedChatSessions,
  savePersistedChatSessions,
} from '../../utils/arenaChat';
import {
  applyBattleVote,
  createBattleId,
  createBattleRun,
  loadPersistedBattleRuns,
  revealBattleIdentities,
  savePersistedBattleRuns,
  updateBattleVoteCriteria,
} from '../../utils/arenaBattle';
import {
  buildImagePromptSpec,
  buildVisualBriefInstructionPrompt,
  createImageAssetId,
  deriveImageAssetTitle,
  imageAssetToComposerAttachment,
  loadPersistedImageAssets,
  savePersistedImageAssets,
} from '../../utils/arenaImage';
import {
  buildCodeStudioInstructionPrompt,
  codeSnippetToAttachment,
  createCodeSnippetId,
  deriveCodeSnippetTitle,
  inferLanguageFromFilename,
  loadPersistedCodeWorkspace,
  savePersistedCodeWorkspace,
} from '../../utils/arenaCode';
import {
  buildVideoStoryboardInstructionPrompt,
  loadPersistedVideoStudio,
  savePersistedVideoStudio,
} from '../../utils/arenaVideo';
import {
  buildResearchInstructionPrompt,
  loadPersistedPromptTemplates,
  loadPersistedResearchSources,
  savePersistedPromptTemplates,
  savePersistedResearchSources,
} from '../../utils/arenaResearchAndArchive';
import {
  cancelArenaRequest,
  fetchArenaProviders,
  generateArenaImage,
  generateArenaVideo,
  streamArenaResponse,
  testArenaProviderConnection,
} from '../../lib/arenaApi';
import { JarvisOrb } from '../JarvisOrb';
import { AiBattleWorkspace } from './AiBattleWorkspace';
import { AiChatWorkspace } from './AiChatWorkspace';
import { CodeStudioWorkspace } from './CodeStudioWorkspace';
import { HistoryArchiveWorkspace } from './HistoryArchiveWorkspace';
import { ImageStudioWorkspace } from './ImageStudioWorkspace';
import { MarkdownMessage } from './MarkdownMessage';
import { ModelRankingsWorkspace } from './ModelRankingsWorkspace';
import { PromptStudioWorkspace } from './PromptStudioWorkspace';
import { ProvidersPanel } from './ProvidersPanel';
import { ResearchModeWorkspace } from './ResearchModeWorkspace';
import { UnifiedPromptComposer } from './UnifiedPromptComposer';
import { VideoStudioWorkspace } from './VideoStudioWorkspace';

interface AiArenaShellProps {
  onReturnHome: () => void;
  orbState: OrbState;
  feelPhase: JarvisFeelPhase;
  brain: BrainSettings;
  offlineModeForced: boolean;
  onVoiceActivate?: () => void;
}

const MODE_ICONS: Record<ArenaModeId, typeof MessageSquare> = {
  chat: MessageSquare,
  battle: Swords,
  image: ImageIcon,
  code: Code2,
  video: Video,
  prompt: Wand2,
  research: FileSearch,
  rankings: Trophy,
  history: History,
  providers: Cpu,
};

const MOBILE_PRIMARY_MODES: ArenaModeId[] = ['chat', 'battle', 'image', 'code'];

export function AiArenaShell({
  onReturnHome,
  orbState,
  feelPhase,
  brain,
  offlineModeForced,
  onVoiceActivate,
}: AiArenaShellProps) {
  const [activeMode, setActiveMode] = useState<ArenaModeId>('chat');
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  // Admin "Ask Anything for AI" identity/mode
  const [adminMode, setAdminMode] = useState(true);

  // Live backend providers status
  const [serverProviders, setServerProviders] = useState<ArenaProviderSummary[]>([]);
  const [providersLoading, setProvidersLoading] = useState(true);

  // Unified Composer state (preserved across mode switches)
  const [prompt, setPrompt] = useState('');
  const [attachments, setAttachments] = useState<ArenaAttachment[]>([]);
  const [outputMode, setOutputMode] = useState<ArenaOutputMode>('balanced');
  const [language, setLanguage] = useState<ArenaLanguage>('en');
  const [privacyMode, setPrivacyMode] = useState<ArenaPrivacyMode>(
    offlineModeForced ? 'local_only' : 'standard',
  );

  // Pending cloud upload confirmation when privacyMode === 'ask_before_cloud'
  const [pendingCloudConfirm, setPendingCloudConfirm] = useState<{
    prompt: string;
    attachments: ArenaAttachment[];
    mode: ArenaModeId;
    modelId: string;
  } | null>(null);

  const loadProviders = useCallback(async () => {
    setProvidersLoading(true);
    try {
      const list = await fetchArenaProviders();
      setServerProviders(list);
    } catch {
      // Offline or unreachable backend; catalog still uses brain defaults
    } finally {
      setProvidersLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  const fullCatalog = useMemo(
    () => buildArenaCatalog(brain, serverProviders),
    [brain, serverProviders],
  );
  const availableCatalog = useMemo(
    () => filterCatalogForPrivacy(fullCatalog, offlineModeForced || privacyMode === 'local_only'),
    [fullCatalog, offlineModeForced, privacyMode],
  );

  const [selectedModelIds, setSelectedModelIds] = useState<string[]>(() =>
    normalizeSelectedModelsForMode([], 'chat', fullCatalog),
  );

  const [submissions, setSubmissions] = useState<ArenaQueuedSubmission[]>([]);
  const [chatSessions, setChatSessions] = useState<ArenaChatSession[]>(() => {
    const persisted = loadPersistedChatSessions();
    return persisted.length > 0 ? persisted : [createEmptyChatSession(false)];
  });
  const [activeChatId, setActiveChatId] = useState<string>(() => chatSessions[0]?.id || '');

  const [battleRuns, setBattleRuns] = useState<ArenaBattleRun[]>(() => loadPersistedBattleRuns());
  const [activeBattleId, setActiveBattleId] = useState<string | null>(
    () => battleRuns[0]?.id ?? null,
  );
  const [battleBlindMode, setBattleBlindMode] = useState<boolean>(false);

  // Image Studio state
  const [imageAssets, setImageAssets] = useState<ArenaImageAsset[]>(() => loadPersistedImageAssets());
  const [imageAspectRatio, setImageAspectRatio] = useState<ArenaImageAspectRatio>('16:9');
  const [imageStylePreset, setImageStylePreset] = useState<ArenaImageStylePreset>('cybernetic_hud');
  const [imageResolution, setImageResolution] = useState<ArenaImageResolution>('1K');
  const [imageNegativePrompt, setImageNegativePrompt] = useState('');
  const [imageStudioActionMode, setImageStudioActionMode] = useState<'brief' | 'generate'>('brief');
  const [imageError, setImageError] = useState<string | null>(null);

  // Code Studio state
  const [codeWorkspace, setCodeWorkspace] = useState<ArenaCodeWorkspaceState>(() =>
    loadPersistedCodeWorkspace(),
  );

  // Video Studio state
  const [videoState, setVideoState] = useState<ArenaVideoStudioState>(() =>
    loadPersistedVideoStudio(),
  );
  const [videoError, setVideoError] = useState<string | null>(null);
  const [renderedClips, setRenderedClips] = useState<
    Array<{
      id: string;
      prompt: string;
      videoUrl: string;
      modelUsed: string;
      latencyMs?: number;
      createdAt: string;
    }>
  >([]);

  // Prompt Studio & Research Mode state
  const [promptTemplates, setPromptTemplates] = useState<ArenaPromptStudioTemplate[]>(() =>
    loadPersistedPromptTemplates(),
  );
  const [researchSources, setResearchSources] = useState<ArenaResearchSource[]>(() =>
    loadPersistedResearchSources(),
  );
  const [researchDepth, setResearchDepth] = useState<ArenaResearchDepth>('deep_synthesis');
  const [researchCitationPolicy, setResearchCitationPolicy] =
    useState<ArenaResearchCitationPolicy>('open_with_flags');

  const [isGenerating, setIsGenerating] = useState(false);
  const [lastSubmittedConfig, setLastSubmittedConfig] = useState<{
    prompt: string;
    attachments: ArenaAttachment[];
    mode: ArenaModeId;
  } | null>(null);

  const activeAbortRef = useRef<{ requestId: string; controller: AbortController } | null>(null);
  const activeBattleAbortsRef = useRef<Map<string, AbortController>>(new Map());

  const activeChatSession = useMemo(
    () => chatSessions.find((s) => s.id === activeChatId) ?? chatSessions[0],
    [chatSessions, activeChatId],
  );

  const activeBattleRun = useMemo(
    () => (activeBattleId ? battleRuns.find((r) => r.id === activeBattleId) ?? null : null),
    [battleRuns, activeBattleId],
  );

  useEffect(() => {
    savePersistedChatSessions(chatSessions);
  }, [chatSessions]);

  useEffect(() => {
    savePersistedBattleRuns(battleRuns);
  }, [battleRuns]);

  useEffect(() => {
    savePersistedImageAssets(imageAssets);
  }, [imageAssets]);

  useEffect(() => {
    savePersistedCodeWorkspace(codeWorkspace);
  }, [codeWorkspace]);

  useEffect(() => {
    savePersistedVideoStudio(videoState);
  }, [videoState]);

  useEffect(() => {
    savePersistedPromptTemplates(promptTemplates);
  }, [promptTemplates]);

  useEffect(() => {
    savePersistedResearchSources(researchSources);
  }, [researchSources]);

  useEffect(() => {
    setSelectedModelIds((prev) =>
      normalizeSelectedModelsForMode(prev, activeMode, availableCatalog),
    );
  }, [activeMode, availableCatalog]);

  useEffect(() => {
    if (!mobileMoreOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMobileMoreOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMoreOpen]);

  useEffect(() => {
    return () => {
      activeAbortRef.current?.controller.abort();
      activeBattleAbortsRef.current.forEach((ctrl) => ctrl.abort());
      activeBattleAbortsRef.current.clear();
    };
  }, []);

  const activeNav = useMemo(
    () => ARENA_NAV_ITEMS.find((item) => item.id === activeMode) ?? ARENA_NAV_ITEMS[0],
    [activeMode],
  );

  const activeModeSubmissions = useMemo(
    () => submissions.filter((sub) => sub.mode === activeMode),
    [activeMode, submissions],
  );

  const handleSelectMode = useCallback((nextMode: ArenaModeId) => {
    setActiveMode(nextMode);
    setMobileMoreOpen(false);
  }, []);

  const handleToggleModel = useCallback(
    (modelId: string) => {
      setSelectedModelIds((prev) => toggleArenaModelSelection(prev, modelId, activeMode));
    },
    [activeMode],
  );

  const handleAddAttachments = useCallback((incoming: ArenaAttachment[]) => {
    setAttachments((prev) => [...prev, ...incoming].slice(0, 8));
  }, []);

  const handleRemoveAttachment = useCallback((id: string) => {
    setAttachments((prev) => {
      const target = prev.find((a) => a.id === id);
      if (target?.previewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((a) => a.id !== id);
    });
  }, []);

  const executeChatStream = useCallback(
    async (opts: {
      sessionId: string;
      prompt: string;
      attachments: ArenaAttachment[];
      modelIdOverride?: string;
      mode: 'append' | 'regenerate_branch' | 'edit_branch';
      targetParentUserId?: string;
      editOrigUserParentId?: string | null;
    }) => {
      if (activeAbortRef.current) {
        activeAbortRef.current.controller.abort();
        void cancelArenaRequest(activeAbortRef.current.requestId);
      }

      const targetModelId =
        opts.modelIdOverride ||
        selectedModelIds[0] ||
        availableCatalog[0]?.id ||
        'gemini:gemini-1.5-flash';
      const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const controller = new AbortController();
      activeAbortRef.current = { requestId, controller };

      const timeLabel = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const assistantMsgId = createChatId('msg_a');
      let promptWithContext = opts.prompt;

      setChatSessions((prev) =>
        prev.map((sess) => {
          if (sess.id !== opts.sessionId) return sess;
          const nowIso = new Date().toISOString();

          if (opts.mode === 'regenerate_branch' && opts.targetParentUserId) {
            const branchThread = getActiveBranchThread(sess.messages, opts.targetParentUserId);
            const priorWithoutCurrentUser = branchThread.slice(0, -1);
            promptWithContext = buildMultiTurnPrompt(priorWithoutCurrentUser, opts.prompt);
            const assistantMsg: ArenaChatMessage = {
              id: assistantMsgId,
              parentId: opts.targetParentUserId,
              role: 'assistant',
              content: '',
              createdAt: timeLabel,
              providerId: targetModelId.split(':')[0] as ArenaProviderId,
              modelUsed: targetModelId.split(':')[1] || targetModelId,
              outputMode,
              language,
              privacyMode,
              adminMode,
              status: 'streaming',
            };
            return {
              ...sess,
              updatedAt: nowIso,
              activeLeafId: assistantMsgId,
              messages: [...sess.messages, assistantMsg],
            };
          }

          const parentForUser =
            opts.mode === 'edit_branch'
              ? opts.editOrigUserParentId ?? null
              : sess.activeLeafId;
          const priorThread = parentForUser
            ? getActiveBranchThread(sess.messages, parentForUser)
            : [];
          promptWithContext = buildMultiTurnPrompt(priorThread, opts.prompt);

          const userMsgId = createChatId('msg_u');
          const userMsg: ArenaChatMessage = {
            id: userMsgId,
            parentId: parentForUser,
            role: 'user',
            content: opts.prompt,
            createdAt: timeLabel,
            attachments: opts.attachments,
          };
          const assistantMsg: ArenaChatMessage = {
            id: assistantMsgId,
            parentId: userMsgId,
            role: 'assistant',
            content: '',
            createdAt: timeLabel,
            providerId: targetModelId.split(':')[0] as ArenaProviderId,
            modelUsed: targetModelId.split(':')[1] || targetModelId,
            outputMode,
            language,
            privacyMode,
            adminMode,
            status: 'streaming',
          };

          const shouldRetitle = sess.messages.length === 0 && !sess.isTemporary;
          return {
            ...sess,
            title: shouldRetitle ? deriveChatTitle(opts.prompt) : sess.title,
            updatedAt: nowIso,
            activeLeafId: assistantMsgId,
            messages: [...sess.messages, userMsg, assistantMsg],
          };
        }),
      );

      setLastSubmittedConfig({
        prompt: opts.prompt,
        attachments: opts.attachments,
        mode: 'chat',
      });
      setIsGenerating(true);

      try {
        await streamArenaResponse(
          {
            requestId,
            modelId: targetModelId,
            prompt: promptWithContext,
            outputMode,
            language,
            privacyMode,
            adminMode,
            attachments: opts.attachments,
          },
          {
            onStart: (info) => {
              setChatSessions((prev) =>
                prev.map((sess) =>
                  sess.id !== opts.sessionId
                    ? sess
                    : {
                        ...sess,
                        messages: sess.messages.map((m) =>
                          m.id === assistantMsgId
                            ? { ...m, providerId: info.providerId, modelUsed: info.model }
                            : m,
                        ),
                      },
                ),
              );
            },
            onDelta: (chunk) => {
              setChatSessions((prev) =>
                prev.map((sess) =>
                  sess.id !== opts.sessionId
                    ? sess
                    : {
                        ...sess,
                        messages: sess.messages.map((m) =>
                          m.id === assistantMsgId ? { ...m, content: `${m.content}${chunk}` } : m,
                        ),
                      },
                ),
              );
            },
            onDone: (result) => {
              setChatSessions((prev) =>
                prev.map((sess) =>
                  sess.id !== opts.sessionId
                    ? sess
                    : {
                        ...sess,
                        updatedAt: new Date().toISOString(),
                        messages: sess.messages.map((m) =>
                          m.id === assistantMsgId
                            ? {
                                ...m,
                                status: 'completed',
                                content: result.text,
                                providerId: result.providerId,
                                modelUsed: result.modelUsed,
                                latencyMs: result.latencyMs,
                                usageTokens: result.usage?.totalTokens,
                              }
                            : m,
                        ),
                      },
                ),
              );
              if (!activeAbortRef.current || activeAbortRef.current.requestId === requestId) {
                setIsGenerating(false);
                activeAbortRef.current = null;
              }
            },
            onCancelled: () => {
              setChatSessions((prev) =>
                prev.map((sess) =>
                  sess.id !== opts.sessionId
                    ? sess
                    : {
                        ...sess,
                        messages: sess.messages.map((m) =>
                          m.id === assistantMsgId ? { ...m, status: 'stopped' } : m,
                        ),
                      },
                ),
              );
              if (!activeAbortRef.current || activeAbortRef.current.requestId === requestId) {
                setIsGenerating(false);
                activeAbortRef.current = null;
              }
            },
            onError: (err) => {
              const geminiConfigured = serverProviders.find((p) => p.id === 'gemini')?.configured;
              const grokConfigured = serverProviders.find((p) => p.id === 'grok')?.configured;
              const isGemini = targetModelId.startsWith('gemini:');
              const fallbackId: ArenaProviderId | undefined =
                privacyMode === 'local_only'
                  ? undefined
                  : isGemini
                    ? grokConfigured
                      ? 'grok'
                      : undefined
                    : geminiConfigured
                      ? 'gemini'
                      : undefined;

              setChatSessions((prev) =>
                prev.map((sess) =>
                  sess.id !== opts.sessionId
                    ? sess
                    : {
                        ...sess,
                        messages: sess.messages.map((m) =>
                          m.id === assistantMsgId
                            ? {
                                ...m,
                                status: 'error',
                                errorMessage: err.message,
                                fallbackSuggestionProviderId: fallbackId,
                              }
                            : m,
                        ),
                      },
                ),
              );
              if (!activeAbortRef.current || activeAbortRef.current.requestId === requestId) {
                setIsGenerating(false);
                activeAbortRef.current = null;
              }
            },
          },
          controller.signal,
        );
      } finally {
        if (!activeAbortRef.current || activeAbortRef.current.requestId === requestId) {
          setIsGenerating(false);
          activeAbortRef.current = null;
        }
      }
    },
    [
      adminMode,
      availableCatalog,
      language,
      outputMode,
      privacyMode,
      selectedModelIds,
      serverProviders,
    ],
  );

  const executeLiveStream = useCallback(
    async (
      dispatchPrompt: string,
      dispatchAttachments: ArenaAttachment[],
      targetMode: ArenaModeId,
      modelIdOverride?: string,
    ) => {
      if (activeAbortRef.current) {
        activeAbortRef.current.controller.abort();
        void cancelArenaRequest(activeAbortRef.current.requestId);
      }

      const targetModelId =
        modelIdOverride || selectedModelIds[0] || availableCatalog[0]?.id || 'gemini:gemini-1.5-flash';
      const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const controller = new AbortController();
      activeAbortRef.current = { requestId, controller };

      const entry: ArenaQueuedSubmission = {
        id: requestId,
        mode: targetMode,
        prompt: dispatchPrompt,
        selectedModels: modelIdOverride ? [modelIdOverride] : selectedModelIds,
        outputMode,
        language,
        attachments: dispatchAttachments,
        privacyMode,
        adminMode,
        status: 'streaming',
        responseText: '',
        createdAt: new Date().toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      };

      setSubmissions((prev) => [entry, ...prev].slice(0, 40));
      setLastSubmittedConfig({
        prompt: dispatchPrompt,
        attachments: dispatchAttachments,
        mode: targetMode,
      });
      setIsGenerating(true);

      try {
        await streamArenaResponse(
          {
            requestId,
            modelId: targetModelId,
            prompt: dispatchPrompt,
            outputMode,
            language,
            privacyMode,
            adminMode,
            attachments: dispatchAttachments,
          },
          {
            onStart: (info) => {
              setSubmissions((prev) =>
                prev.map((item) =>
                  item.id === requestId
                    ? { ...item, providerUsed: info.providerId, modelUsed: info.model }
                    : item,
                ),
              );
            },
            onDelta: (chunk) => {
              setSubmissions((prev) =>
                prev.map((item) =>
                  item.id === requestId
                    ? { ...item, responseText: `${item.responseText || ''}${chunk}` }
                    : item,
                ),
              );
            },
            onDone: (result) => {
              setSubmissions((prev) =>
                prev.map((item) =>
                  item.id === requestId
                    ? {
                        ...item,
                        status: 'completed',
                        responseText: result.text,
                        providerUsed: result.providerId,
                        modelUsed: result.modelUsed,
                        latencyMs: result.latencyMs,
                        usageTokens: result.usage?.totalTokens,
                      }
                    : item,
                ),
              );
              if (!activeAbortRef.current || activeAbortRef.current.requestId === requestId) {
                setIsGenerating(false);
                activeAbortRef.current = null;
              }
            },
            onCancelled: () => {
              setSubmissions((prev) =>
                prev.map((item) =>
                  item.id === requestId ? { ...item, status: 'stopped' } : item,
                ),
              );
              if (!activeAbortRef.current || activeAbortRef.current.requestId === requestId) {
                setIsGenerating(false);
                activeAbortRef.current = null;
              }
            },
            onError: (err) => {
              const geminiConfigured = serverProviders.find((p) => p.id === 'gemini')?.configured;
              const failedOnNonGemini = !targetModelId.startsWith('gemini:');
              setSubmissions((prev) =>
                prev.map((item) =>
                  item.id === requestId
                    ? {
                        ...item,
                        status: 'error',
                        errorMessage: err.message,
                        fallbackSuggestionProviderId:
                          failedOnNonGemini && geminiConfigured && privacyMode !== 'local_only'
                            ? 'gemini'
                            : undefined,
                      }
                    : item,
                ),
              );
              if (!activeAbortRef.current || activeAbortRef.current.requestId === requestId) {
                setIsGenerating(false);
                activeAbortRef.current = null;
              }
            },
          },
          controller.signal,
        );
      } finally {
        if (!activeAbortRef.current || activeAbortRef.current.requestId === requestId) {
          setIsGenerating(false);
          activeAbortRef.current = null;
        }
      }
    },
    [
      adminMode,
      availableCatalog,
      language,
      outputMode,
      privacyMode,
      selectedModelIds,
      serverProviders,
    ],
  );

  const streamBattleContender = useCallback(
    async (
      runId: string,
      contender: ArenaBattleContender,
      battlePrompt: string,
      battleAttachments: ArenaAttachment[],
      battleOutputMode: ArenaOutputMode,
      battleLanguage: ArenaLanguage,
      battlePrivacyMode: ArenaPrivacyMode,
      battleAdminMode: boolean,
    ) => {
      const requestId = createBattleId('breq');
      const controller = new AbortController();
      activeBattleAbortsRef.current.set(requestId, controller);

      const updateContender = (updater: (c: ArenaBattleContender) => ArenaBattleContender) => {
        setBattleRuns((prev) =>
          prev.map((run) =>
            run.id !== runId
              ? run
              : {
                  ...run,
                  updatedAt: new Date().toISOString(),
                  contenders: run.contenders.map((c) => (c.id === contender.id ? updater(c) : c)),
                },
          ),
        );
      };

      try {
        await streamArenaResponse(
          {
            requestId,
            modelId: contender.modelId,
            prompt: battlePrompt,
            outputMode: battleOutputMode,
            language: battleLanguage,
            privacyMode: battlePrivacyMode,
            adminMode: battleAdminMode,
            attachments: battleAttachments,
          },
          {
            onStart: (info) => {
              updateContender((c) => ({
                ...c,
                providerId: info.providerId,
                modelName: info.model || c.modelName,
                status: 'streaming',
                errorMessage: undefined,
              }));
            },
            onDelta: (chunk) => {
              updateContender((c) => ({
                ...c,
                responseText: `${c.responseText}${chunk}`,
              }));
            },
            onDone: (result) => {
              updateContender((c) => ({
                ...c,
                status: 'completed',
                responseText: result.text,
                providerId: result.providerId,
                modelName: result.modelUsed || c.modelName,
                latencyMs: result.latencyMs,
                usageTokens: result.usage?.totalTokens,
              }));
            },
            onCancelled: () => {
              updateContender((c) => ({
                ...c,
                status: 'stopped',
              }));
            },
            onError: (err) => {
              updateContender((c) => ({
                ...c,
                status: 'error',
                errorMessage: err.message,
              }));
            },
          },
          controller.signal,
        );
      } finally {
        activeBattleAbortsRef.current.delete(requestId);
        if (activeBattleAbortsRef.current.size === 0 && !activeAbortRef.current) {
          setIsGenerating(false);
        }
      }
    },
    [],
  );

  const executeBattleRun = useCallback(
    async (opts: {
      prompt: string;
      attachments: ArenaAttachment[];
      modelIds: string[];
      blindMode: boolean;
    }) => {
      if (activeAbortRef.current) {
        activeAbortRef.current.controller.abort();
        void cancelArenaRequest(activeAbortRef.current.requestId);
        activeAbortRef.current = null;
      }
      if (activeBattleAbortsRef.current.size > 0) {
        activeBattleAbortsRef.current.forEach((ctrl, reqId) => {
          ctrl.abort();
          void cancelArenaRequest(reqId);
        });
        activeBattleAbortsRef.current.clear();
      }

      const targetModels =
        opts.modelIds.length >= 2
          ? opts.modelIds
          : normalizeSelectedModelsForMode(opts.modelIds, 'battle', availableCatalog);

      const newRun = createBattleRun({
        prompt: opts.prompt,
        attachments: opts.attachments,
        modelIds: targetModels,
        outputMode,
        language,
        privacyMode,
        adminMode,
        blindMode: opts.blindMode,
      });

      setBattleRuns((prev) => [newRun, ...prev].slice(0, 25));
      setActiveBattleId(newRun.id);
      setLastSubmittedConfig({
        prompt: opts.prompt,
        attachments: opts.attachments,
        mode: 'battle',
      });
      setIsGenerating(true);

      await Promise.allSettled(
        newRun.contenders.map((contender) =>
          streamBattleContender(
            newRun.id,
            contender,
            opts.prompt,
            opts.attachments,
            outputMode,
            language,
            privacyMode,
            adminMode,
          ),
        ),
      );
      setIsGenerating(false);
    },
    [adminMode, availableCatalog, language, outputMode, privacyMode, streamBattleContender],
  );

  const executeImageGeneration = useCallback(
    async (rawPrompt: string, modelIdOverride: string) => {
      const providerId = (modelIdOverride.split(':')[0] || 'chatgpt') as ArenaProviderId;
      setImageError(null);
      setIsGenerating(true);

      const fullPrompt = buildImagePromptSpec({
        prompt: rawPrompt,
        aspectRatio: imageAspectRatio,
        stylePreset: imageStylePreset,
        resolution: imageResolution,
        negativePrompt: imageNegativePrompt,
      });

      try {
        const resp = await generateArenaImage({
          providerId,
          prompt: fullPrompt,
          aspectRatio: imageAspectRatio,
          privacyMode,
        });

        if (!resp.ok || !resp.dataUrl) {
          setImageError(
            resp.error || 'Image synthesis could not complete with the selected provider.',
          );
          return false;
        }

        const timeLabel = new Date().toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });

        const asset: ArenaImageAsset = {
          id: createImageAssetId('gen'),
          title: deriveImageAssetTitle(rawPrompt),
          prompt: rawPrompt,
          negativePrompt: imageNegativePrompt.trim() || undefined,
          aspectRatio: imageAspectRatio,
          stylePreset: imageStylePreset,
          resolution: imageResolution,
          providerId: resp.providerId ?? providerId,
          modelUsed: resp.modelUsed ?? 'dall-e-3',
          mimeType: resp.mimeType ?? 'image/png',
          dataUrl: resp.dataUrl,
          source: 'generated',
          revisedPrompt: resp.revisedPrompt,
          latencyMs: resp.latencyMs,
          createdAt: timeLabel,
        };
        setImageAssets((prev) => [asset, ...prev].slice(0, 18));
        return true;
      } catch (err) {
        setImageError(err instanceof Error ? err.message : 'Image generation request failed.');
        return false;
      } finally {
        setIsGenerating(false);
      }
    },
    [
      imageAspectRatio,
      imageNegativePrompt,
      imageResolution,
      imageStylePreset,
      privacyMode,
    ],
  );

  const handleImportLocalImages = useCallback(
    (files: FileList | File[]) => {
      const incoming = Array.from(files).filter((f) => f.type.startsWith('image/'));
      if (incoming.length === 0) {
        setImageError('Please choose valid PNG, JPEG, or WebP image files.');
        return;
      }

      setImageError(null);
      incoming.slice(0, 6).forEach((file) => {
        if (file.size > 650_000) {
          setImageError(`"${file.name}" exceeds 650 KB local gallery storage limit.`);
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          if (!dataUrl) return;
          const timeLabel = new Date().toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          });
          const asset: ArenaImageAsset = {
            id: createImageAssetId('ref'),
            title: file.name.replace(/\.[^.]+$/, ''),
            prompt: `Imported local reference (${file.name})`,
            aspectRatio: imageAspectRatio,
            stylePreset: imageStylePreset,
            resolution: imageResolution,
            providerId: 'local_upload',
            modelUsed: 'local-upload',
            mimeType: file.type || 'image/png',
            dataUrl,
            source: 'uploaded',
            createdAt: timeLabel,
          };
          setImageAssets((prev) => [asset, ...prev].slice(0, 18));
        };
        reader.readAsDataURL(file);
      });
    },
    [imageAspectRatio, imageResolution, imageStylePreset],
  );

  const handleDeleteImageAsset = useCallback((id: string) => {
    setImageAssets((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const handleSendImageAssetToChat = useCallback((asset: ArenaImageAsset) => {
    const attachment = imageAssetToComposerAttachment(asset);
    setAttachments((prev) => [attachment, ...prev.filter((a) => a.id !== attachment.id)].slice(0, 8));
    setPrompt((prev) => prev.trim() || `Analyze this visual asset (${asset.title}) and suggest refinements.`);
    setActiveMode('chat');
  }, []);

  const handleApplyCodePatch = useCallback(() => {
    setCodeWorkspace((prev) => {
      if (!prev.proposedCode.trim() || prev.proposedCode === prev.workingCode) return prev;
      return {
        ...prev,
        workingCode: prev.proposedCode,
        proposedCode: '',
      };
    });
  }, []);

  const handleDiscardCodePatch = useCallback(() => {
    setCodeWorkspace((prev) => ({ ...prev, proposedCode: '' }));
  }, []);

  const handleSaveCodeSnippet = useCallback((customTitle?: string) => {
    setCodeWorkspace((prev) => {
      if (!prev.workingCode.trim()) return prev;
      const snippet: ArenaCodeSnippet = {
        id: createCodeSnippetId(),
        title: customTitle?.trim() || deriveCodeSnippetTitle(prev.workingCode, prev.language),
        language: prev.language,
        taskMode: prev.taskMode,
        code: prev.workingCode,
        createdAt: new Date().toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      };
      return {
        ...prev,
        snippets: [snippet, ...prev.snippets].slice(0, 30),
      };
    });
  }, []);

  const handleLoadCodeSnippet = useCallback((snippet: ArenaCodeSnippet) => {
    setCodeWorkspace((prev) => ({
      ...prev,
      language: snippet.language,
      taskMode: snippet.taskMode,
      workingCode: snippet.code,
    }));
  }, []);

  const handleDeleteCodeSnippet = useCallback((id: string) => {
    setCodeWorkspace((prev) => ({
      ...prev,
      snippets: prev.snippets.filter((s) => s.id !== id),
    }));
  }, []);

  const handleSendCodeSnippetToChat = useCallback((snippet: ArenaCodeSnippet) => {
    const attachment = codeSnippetToAttachment(snippet);
    setAttachments((prev) => [attachment, ...prev.filter((a) => a.id !== attachment.id)].slice(0, 8));
    setPrompt(
      (prev) => prev.trim() || `Review this ${snippet.language} snippet (${snippet.title}) and suggest edge-case improvements.`,
    );
    setActiveMode('chat');
  }, []);

  const handleImportCodeFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const inferredLang = inferLanguageFromFilename(file.name);
      setCodeWorkspace((prev) => ({
        ...prev,
        language: inferredLang ?? prev.language,
        workingCode: content.slice(0, 40_000),
      }));
    };
    reader.readAsText(file);
  }, []);

  const executeVideoSynthesis = useCallback(
    async (rawPrompt: string, modelIdOverride: string) => {
      const providerId = (modelIdOverride.split(':')[0] || 'gemini') as ArenaProviderId;
      setVideoError(null);
      setIsGenerating(true);

      try {
        const resp = await generateArenaVideo({
          providerId,
          prompt: rawPrompt,
          aspectRatio: videoState.aspectRatio,
          duration: videoState.duration,
          resolution: videoState.resolution,
          privacyMode,
        });
        if (!resp.ok || !resp.videoUrl) {
          setVideoError(
            resp.error || 'Direct video synthesis could not complete with the selected provider.',
          );
          return false;
        }

        const createdAt = new Date().toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });
        setRenderedClips((prev) => [
          {
            id: `vclip_${Date.now()}`,
            prompt: rawPrompt,
            videoUrl: resp.videoUrl!,
            modelUsed: resp.modelUsed || modelIdOverride,
            latencyMs: resp.latencyMs,
            createdAt,
          },
          ...prev,
        ]);
        return true;
      } catch (err) {
        setVideoError(err instanceof Error ? err.message : 'Video synthesis request failed.');
        return false;
      } finally {
        setIsGenerating(false);
      }
    },
    [privacyMode, videoState.aspectRatio, videoState.duration, videoState.resolution],
  );

  const handleImportVideoFrame = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) {
      setVideoError('Please choose a valid PNG, JPEG, or WebP reference frame.');
      return;
    }
    if (file.size > 650_000) {
      setVideoError(`"${file.name}" exceeds 650 KB local reference frame limit.`);
      return;
    }
    setVideoError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      setVideoState((prev) => ({
        ...prev,
        referenceImageTitle: file.name.replace(/\.[^.]+$/, ''),
        referenceImageDataUrl: dataUrl,
      }));
    };
    reader.readAsDataURL(file);
  }, []);

  const handleSendShotSheetToChat = useCallback((markdown: string) => {
    setPrompt(
      `Refine pacing, camera transitions, and sound design for this JARVIS Video Studio shot sheet:\n\n${markdown}`,
    );
    setActiveMode('chat');
  }, []);

  const handleSavePromptTemplate = useCallback(
    (
      tpl: Omit<ArenaPromptStudioTemplate, 'id' | 'createdAt'> & { id?: string },
    ): string => {
      const existing = tpl.id ? promptTemplates.find((t) => t.id === tpl.id) : undefined;
      if (existing && !existing.isBuiltin) {
        setPromptTemplates((prev) =>
          prev.map((item) =>
            item.id === existing.id
              ? {
                  ...item,
                  title: tpl.title,
                  category: tpl.category,
                  systemConstraint: tpl.systemConstraint,
                  templateBody: tpl.templateBody,
                  outputFormat: tpl.outputFormat,
                  pinned: tpl.pinned ?? item.pinned,
                }
              : item,
          ),
        );
        return existing.id;
      }

      const newId = `pt_custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const created: ArenaPromptStudioTemplate = {
        id: newId,
        title: tpl.title,
        category: tpl.category,
        systemConstraint: tpl.systemConstraint,
        templateBody: tpl.templateBody,
        outputFormat: tpl.outputFormat,
        pinned: tpl.pinned ?? false,
        isBuiltin: false,
        createdAt: new Date().toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      };
      setPromptTemplates((prev) => [created, ...prev].slice(0, 40));
      return newId;
    },
    [promptTemplates],
  );

  const handleTogglePinPromptTemplate = useCallback((id: string) => {
    setPromptTemplates((prev) =>
      prev.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t)),
    );
  }, []);

  const handleDeletePromptTemplate = useCallback((id: string) => {
    setPromptTemplates((prev) => prev.filter((t) => t.id !== id || t.isBuiltin));
  }, []);

  const handleRunPromptTest = useCallback(
    (compiledPrompt: string) => {
      const primaryModelId =
        selectedModelIds[0] || availableCatalog[0]?.id || 'gemini:gemini-1.5-flash';
      const selectedModelObj = availableCatalog.find((m) => m.id === primaryModelId);
      const isCloud = Boolean(selectedModelObj && !selectedModelObj.isLocal);

      if (privacyMode === 'ask_before_cloud' && isCloud) {
        setPendingCloudConfirm({
          prompt: compiledPrompt,
          attachments: [],
          mode: 'prompt',
          modelId: primaryModelId,
        });
        return;
      }

      void executeLiveStream(compiledPrompt, [], 'prompt', primaryModelId);
    },
    [availableCatalog, executeLiveStream, privacyMode, selectedModelIds],
  );

  const handleAddResearchSource = useCallback((src: Omit<ArenaResearchSource, 'id'>) => {
    const newSrc: ArenaResearchSource = {
      ...src,
      id: `src_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    };
    setResearchSources((prev) => [newSrc, ...prev].slice(0, 20));
  }, []);

  const handleRemoveResearchSource = useCallback((id: string) => {
    setResearchSources((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const handleContinueResearchInChat = useCallback(
    (
      queryPrompt: string,
      responseText: string,
      modelUsed?: string,
      providerId?: ArenaProviderId,
    ) => {
      const freshSession = createEmptyChatSession(false);
      const timeLabel = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const userMsgId = createChatId('msg_u');
      const assistantMsgId = createChatId('msg_a');

      const seeded: ArenaChatSession = {
        ...freshSession,
        title: deriveChatTitle(queryPrompt),
        activeLeafId: assistantMsgId,
        messages: [
          {
            id: userMsgId,
            parentId: null,
            role: 'user',
            content: queryPrompt,
            createdAt: timeLabel,
          },
          {
            id: assistantMsgId,
            parentId: userMsgId,
            role: 'assistant',
            content: responseText,
            createdAt: timeLabel,
            providerId,
            modelUsed,
            outputMode,
            language,
            privacyMode,
            adminMode,
            status: 'completed',
          },
        ],
      };

      setChatSessions((prev) => [seeded, ...prev]);
      setActiveChatId(seeded.id);
      setActiveMode('chat');
    },
    [adminMode, language, outputMode, privacyMode],
  );

  const handleNavigateFromArchive = useCallback(
    (category: Exclude<ArenaArchiveCategory, 'all'>, sourceId: string) => {
      if (category === 'chat') {
        if (chatSessions.some((s) => s.id === sourceId)) {
          setActiveChatId(sourceId);
        }
        setActiveMode('chat');
        return;
      }
      if (category === 'battle') {
        if (battleRuns.some((r) => r.id === sourceId)) {
          setActiveBattleId(sourceId);
        }
        setActiveMode('battle');
        return;
      }
      if (category === 'image') {
        setActiveMode('image');
        return;
      }
      if (category === 'code') {
        const snippet = codeWorkspace.snippets.find((s) => s.id === sourceId);
        if (snippet) {
          setCodeWorkspace((prev) => ({
            ...prev,
            language: snippet.language,
            taskMode: snippet.taskMode,
            workingCode: snippet.code,
          }));
        }
        setActiveMode('code');
        return;
      }
      if (category === 'video') {
        setActiveMode('video');
        return;
      }
      const matchedSub = submissions.find((s) => s.id === sourceId);
      if (matchedSub && matchedSub.mode === 'research') {
        setActiveMode('research');
        return;
      }
      setActiveMode('prompt');
    },
    [battleRuns, chatSessions, codeWorkspace.snippets, submissions],
  );

  const handleSubmit = useCallback(() => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt && attachments.length === 0) return;

    const primaryModelId =
      selectedModelIds[0] || availableCatalog[0]?.id || 'gemini:gemini-1.5-flash';
    const targetMode =
      activeMode === 'providers' || activeMode === 'rankings' || activeMode === 'history'
        ? 'chat'
        : activeMode;

    const selectedObjects = availableCatalog.filter((m) => selectedModelIds.includes(m.id));
    const hasCloudSelected =
      targetMode === 'battle'
        ? selectedObjects.some((m) => !m.isLocal)
        : Boolean(selectedObjects.find((m) => m.id === primaryModelId && !m.isLocal));

    if (privacyMode === 'ask_before_cloud' && hasCloudSelected) {
      setPendingCloudConfirm({
        prompt: cleanPrompt || '[Attachment-only prompt]',
        attachments,
        mode: targetMode,
        modelId: targetMode === 'battle' ? selectedModelIds.join(', ') : primaryModelId,
      });
      return;
    }

    if (activeMode === 'providers' || activeMode === 'rankings') {
      setActiveMode('chat');
    }

    if (targetMode === 'image') {
      if (imageStudioActionMode === 'generate') {
        void executeImageGeneration(cleanPrompt || 'Studio visual concept', primaryModelId).then(
          (ok) => {
            if (ok) {
              setPrompt('');
              setAttachments([]);
            }
          },
        );
        return;
      }

      const briefPrompt = buildVisualBriefInstructionPrompt({
        prompt: cleanPrompt || '[Attachment-only visual brief]',
        aspectRatio: imageAspectRatio,
        stylePreset: imageStylePreset,
        resolution: imageResolution,
        negativePrompt: imageNegativePrompt,
      });
      setImageError(null);
      void executeLiveStream(briefPrompt, attachments, 'image', primaryModelId);
      setPrompt('');
      setAttachments([]);
      return;
    }

    if (targetMode === 'code') {
      const codePrompt = buildCodeStudioInstructionPrompt({
        prompt: cleanPrompt || 'Review and improve the active code buffer.',
        taskMode: codeWorkspace.taskMode,
        language: codeWorkspace.language,
        workingCode: codeWorkspace.workingCode,
        proposedCode: codeWorkspace.proposedCode,
      });
      void executeLiveStream(codePrompt, attachments, 'code', primaryModelId);
      setPrompt('');
      setAttachments([]);
      return;
    }

    if (targetMode === 'video') {
      if (videoState.actionMode === 'generate') {
        void executeVideoSynthesis(cleanPrompt || 'Studio motion clip', primaryModelId).then(
          (ok) => {
            if (ok) {
              setPrompt('');
              setAttachments([]);
            }
          },
        );
        return;
      }

      const storyboardPrompt = buildVideoStoryboardInstructionPrompt({
        prompt: cleanPrompt || '[Attachment-only storyboard brief]',
        aspectRatio: videoState.aspectRatio,
        duration: videoState.duration,
        resolution: videoState.resolution,
        fps: videoState.fps,
        cameraPreset: videoState.cameraPreset,
        audioDirection: videoState.audioDirection,
        referenceImageTitle: videoState.referenceImageTitle,
      });
      setVideoError(null);
      void executeLiveStream(storyboardPrompt, attachments, 'video', primaryModelId);
      setPrompt('');
      setAttachments([]);
      return;
    }

    if (targetMode === 'research') {
      const researchPrompt = buildResearchInstructionPrompt({
        prompt: cleanPrompt || '[Attachment-only research query]',
        depth: researchDepth,
        citationPolicy: researchCitationPolicy,
        sources: researchSources,
      });
      void executeLiveStream(researchPrompt, attachments, 'research', primaryModelId);
      setPrompt('');
      setAttachments([]);
      return;
    }

    if (targetMode === 'battle') {
      void executeBattleRun({
        prompt: cleanPrompt || '[Attachment-only prompt]',
        attachments,
        modelIds: selectedModelIds,
        blindMode: battleBlindMode,
      });
    } else if (targetMode === 'chat' && activeChatSession) {
      void executeChatStream({
        sessionId: activeChatSession.id,
        prompt: cleanPrompt || '[Attachment-only prompt]',
        attachments,
        modelIdOverride: primaryModelId,
        mode: 'append',
      });
    } else {
      void executeLiveStream(
        cleanPrompt || '[Attachment-only prompt]',
        attachments,
        targetMode,
        primaryModelId,
      );
    }
    setPrompt('');
    setAttachments([]);
  }, [
    activeChatSession,
    activeMode,
    attachments,
    availableCatalog,
    battleBlindMode,
    codeWorkspace.language,
    codeWorkspace.proposedCode,
    codeWorkspace.taskMode,
    codeWorkspace.workingCode,
    executeBattleRun,
    executeChatStream,
    executeImageGeneration,
    executeLiveStream,
    executeVideoSynthesis,
    imageAspectRatio,
    imageNegativePrompt,
    imageResolution,
    imageStudioActionMode,
    imageStylePreset,
    privacyMode,
    prompt,
    researchCitationPolicy,
    researchDepth,
    researchSources,
    selectedModelIds,
    videoState.actionMode,
    videoState.aspectRatio,
    videoState.audioDirection,
    videoState.cameraPreset,
    videoState.duration,
    videoState.fps,
    videoState.referenceImageTitle,
    videoState.resolution,
  ]);

  const handleStop = useCallback(() => {
    const active = activeAbortRef.current;
    if (active) {
      active.controller.abort();
      void cancelArenaRequest(active.requestId);
      activeAbortRef.current = null;
    }
    if (activeBattleAbortsRef.current.size > 0) {
      activeBattleAbortsRef.current.forEach((ctrl, reqId) => {
        ctrl.abort();
        void cancelArenaRequest(reqId);
      });
      activeBattleAbortsRef.current.clear();
    }
    setIsGenerating(false);
    setSubmissions((prev) =>
      prev.map((item, idx) =>
        idx === 0 && item.status === 'streaming' ? { ...item, status: 'stopped' } : item,
      ),
    );
    setChatSessions((prev) =>
      prev.map((sess) => ({
        ...sess,
        messages: sess.messages.map((m) =>
          m.status === 'streaming' ? { ...m, status: 'stopped' } : m,
        ),
      })),
    );
    setBattleRuns((prev) =>
      prev.map((run) => ({
        ...run,
        contenders: run.contenders.map((c) =>
          c.status === 'streaming' ? { ...c, status: 'stopped' } : c,
        ),
      })),
    );
  }, []);

  const handleNewChat = useCallback((isTemporary = false) => {
    const fresh = createEmptyChatSession(isTemporary);
    setChatSessions((prev) => [fresh, ...prev]);
    setActiveChatId(fresh.id);
    setActiveMode('chat');
  }, []);

  const handleToggleTemporaryChat = useCallback(() => {
    if (!activeChatSession) return;
    if (activeChatSession.messages.length === 0) {
      setChatSessions((prev) =>
        prev.map((s) =>
          s.id === activeChatSession.id
            ? {
                ...s,
                isTemporary: !s.isTemporary,
                title: !s.isTemporary ? 'Temporary Chat' : 'New AI Chat',
              }
            : s,
        ),
      );
      return;
    }
    handleNewChat(!activeChatSession.isTemporary);
  }, [activeChatSession, handleNewChat]);

  const handleDeleteChatSession = useCallback(
    (sessionId: string) => {
      setChatSessions((prev) => {
        const remaining = prev.filter((s) => s.id !== sessionId);
        if (remaining.length === 0) {
          const fresh = createEmptyChatSession(false);
          setActiveChatId(fresh.id);
          return [fresh];
        }
        if (activeChatId === sessionId) {
          setActiveChatId(remaining[0].id);
        }
        return remaining;
      });
    },
    [activeChatId],
  );

  const handleSwitchBranch = useCallback(
    (targetMessageId: string) => {
      if (!activeChatSession) return;
      const nextLeafId = findDeepestLeafForBranch(activeChatSession.messages, targetMessageId);
      setChatSessions((prev) =>
        prev.map((s) => (s.id === activeChatSession.id ? { ...s, activeLeafId: nextLeafId } : s)),
      );
    },
    [activeChatSession],
  );

  const handleRegenerateBranch = useCallback(
    (assistantMessageId: string, modelIdOverride?: string) => {
      if (!activeChatSession) return;
      const assistantMsg = activeChatSession.messages.find((m) => m.id === assistantMessageId);
      const parentUser = assistantMsg?.parentId
        ? activeChatSession.messages.find((m) => m.id === assistantMsg.parentId)
        : undefined;
      if (!parentUser) return;

      void executeChatStream({
        sessionId: activeChatSession.id,
        prompt: parentUser.content,
        attachments: parentUser.attachments || [],
        modelIdOverride,
        mode: 'regenerate_branch',
        targetParentUserId: parentUser.id,
      });
    },
    [activeChatSession, executeChatStream],
  );

  const handleEditAndBranchPrompt = useCallback(
    (userMessageId: string, updatedPrompt: string) => {
      if (!activeChatSession) return;
      const origUser = activeChatSession.messages.find((m) => m.id === userMessageId);
      if (!origUser) return;

      void executeChatStream({
        sessionId: activeChatSession.id,
        prompt: updatedPrompt,
        attachments: origUser.attachments || [],
        mode: 'edit_branch',
        editOrigUserParentId: origUser.parentId,
      });
    },
    [activeChatSession, executeChatStream],
  );

  const handleVoteBattle = useCallback(
    (
      runId: string,
      vote: ArenaBattleVoteType,
      winnerContenderId?: string,
      criteria?: ArenaBattleCriterion[],
    ) => {
      setBattleRuns((prev) =>
        prev.map((run) =>
          run.id === runId ? applyBattleVote(run, vote, winnerContenderId, criteria) : run,
        ),
      );
    },
    [],
  );

  const handleUpdateBattleCriteria = useCallback(
    (runId: string, criteria: ArenaBattleCriterion[]) => {
      setBattleRuns((prev) =>
        prev.map((run) => (run.id === runId ? updateBattleVoteCriteria(run, criteria) : run)),
      );
    },
    [],
  );

  const handleClearAllBattles = useCallback(() => {
    setBattleRuns([]);
    setActiveBattleId(null);
  }, []);

  const handleRevealBattle = useCallback((runId: string) => {
    setBattleRuns((prev) =>
      prev.map((run) => (run.id === runId ? revealBattleIdentities(run) : run)),
    );
  }, []);

  const handleDeleteBattle = useCallback(
    (runId: string) => {
      setBattleRuns((prev) => {
        const remaining = prev.filter((r) => r.id !== runId);
        if (activeBattleId === runId) {
          setActiveBattleId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
    },
    [activeBattleId],
  );

  const handleRematchBattle = useCallback(
    (run: ArenaBattleRun) => {
      void executeBattleRun({
        prompt: run.prompt,
        attachments: run.attachments,
        modelIds: run.contenders.map((c) => c.modelId),
        blindMode: run.blindMode,
      });
    },
    [executeBattleRun],
  );

  const handleRetryBattleContender = useCallback(
    (runId: string, contenderId: string) => {
      const targetRun = battleRuns.find((r) => r.id === runId);
      const targetContender = targetRun?.contenders.find((c) => c.id === contenderId);
      if (!targetRun || !targetContender) return;

      setBattleRuns((prev) =>
        prev.map((run) =>
          run.id !== runId
            ? run
            : {
                ...run,
                contenders: run.contenders.map((c) =>
                  c.id === contenderId
                    ? { ...c, status: 'streaming', responseText: '', errorMessage: undefined }
                    : c,
                ),
              },
        ),
      );
      setIsGenerating(true);

      void streamBattleContender(
        runId,
        targetContender,
        targetRun.prompt,
        targetRun.attachments,
        targetRun.outputMode,
        targetRun.language,
        targetRun.privacyMode,
        targetRun.adminMode,
      ).finally(() => {
        if (activeBattleAbortsRef.current.size === 0 && !activeAbortRef.current) {
          setIsGenerating(false);
        }
      });
    },
    [battleRuns, streamBattleContender],
  );

  const handleContinueBattleInChat = useCallback(
    (battlePrompt: string, contender: ArenaBattleContender) => {
      const freshSession = createEmptyChatSession(false);
      const timeLabel = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const userMsgId = createChatId('msg_u');
      const assistantMsgId = createChatId('msg_a');

      const seededSession: ArenaChatSession = {
        ...freshSession,
        title: deriveChatTitle(battlePrompt),
        activeLeafId: assistantMsgId,
        messages: [
          {
            id: userMsgId,
            parentId: null,
            role: 'user',
            content: battlePrompt,
            createdAt: timeLabel,
          },
          {
            id: assistantMsgId,
            parentId: userMsgId,
            role: 'assistant',
            content: contender.responseText,
            createdAt: timeLabel,
            providerId: contender.providerId,
            modelUsed: contender.modelName,
            outputMode,
            language,
            privacyMode,
            adminMode,
            status: 'completed',
            latencyMs: contender.latencyMs,
            usageTokens: contender.usageTokens,
          },
        ],
      };

      setChatSessions((prev) => [seededSession, ...prev]);
      setActiveChatId(seededSession.id);
      setActiveMode('chat');
    },
    [adminMode, language, outputMode, privacyMode],
  );

  const handleRegenerate = useCallback(() => {
    if (activeMode === 'battle' && activeBattleRun) {
      handleRematchBattle(activeBattleRun);
      return;
    }
    if (activeMode === 'chat' && activeChatSession) {
      const thread = getActiveBranchThread(
        activeChatSession.messages,
        activeChatSession.activeLeafId,
      );
      const lastAssistant = [...thread].reverse().find((m) => m.role === 'assistant');
      if (lastAssistant) {
        handleRegenerateBranch(lastAssistant.id);
        return;
      }
    }
    if (!lastSubmittedConfig) return;
    void executeLiveStream(
      lastSubmittedConfig.prompt,
      lastSubmittedConfig.attachments,
      lastSubmittedConfig.mode,
    );
  }, [
    activeBattleRun,
    activeChatSession,
    activeMode,
    executeLiveStream,
    handleRegenerateBranch,
    handleRematchBattle,
    lastSubmittedConfig,
  ]);

  const handleClear = useCallback(() => {
    setPrompt('');
    setAttachments((prev) => {
      prev.forEach((a) => {
        if (a.previewUrl?.startsWith('blob:')) {
          URL.revokeObjectURL(a.previewUrl);
        }
      });
      return [];
    });
  }, []);

  const cyclePrivacyMode = () => {
    if (offlineModeForced) return;
    setPrivacyMode((prev) =>
      prev === 'standard'
        ? 'ask_before_cloud'
        : prev === 'ask_before_cloud'
          ? 'local_only'
          : 'standard',
    );
  };

  const privacyLabel =
    offlineModeForced || privacyMode === 'local_only'
      ? 'Local Only'
      : privacyMode === 'ask_before_cloud'
        ? 'Ask Cloud'
        : 'Standard';

  const outputLabel =
    ARENA_OUTPUT_MODES.find((o) => o.id === outputMode)?.label ?? 'Balanced';
  const langLabel = ARENA_LANGUAGES.find((l) => l.id === language)?.label ?? 'English';

  const coreProviders = serverProviders.filter(
    (p) => p.id === 'gemini' || p.id === 'grok',
  );
  const coreConnectedCount = coreProviders.filter((p) => p.configured).length;
  const geminiReady = coreProviders.find((p) => p.id === 'gemini')?.configured ?? false;
  const grokReady = coreProviders.find((p) => p.id === 'grok')?.configured ?? false;

  return (
    <div className="min-h-full flex flex-col">
      {/* Compact Sticky Top Header (<= 56px) */}
      <header className="bg-slate-950/90 backdrop-blur-xl border-b border-slate-800 sticky top-0 z-30 pt-[env(safe-area-inset-top)]">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-[52px] flex items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              data-testid="arena-back-home-btn"
              onClick={onReturnHome}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-100 bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-sky-400/50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span className="sm:hidden">Home</span>
              <span className="hidden sm:inline">Back to Home</span>
            </button>

            <span className="font-display text-sm sm:text-base font-bold tracking-tight text-slate-100 whitespace-nowrap truncate">
              <span className="sm:hidden">AI Arena</span>
              <span className="hidden sm:inline">JARVIS AI Arena</span>
            </span>
          </div>

          <div className="hidden md:flex items-center gap-2 text-xs text-slate-400 whitespace-nowrap">
            <span>Workspace</span>
            <span aria-hidden="true">/</span>
            <span className="text-slate-100 font-semibold">{activeNav.label}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="arena-admin-mode-toggle"
              aria-pressed={adminMode}
              onClick={() => setAdminMode((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                adminMode
                  ? 'bg-sky-500/15 border-sky-400/40 text-sky-200'
                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span className="sm:hidden">Admin AI</span>
              <span className="hidden sm:inline">Admin · Ask Anything</span>
            </button>

            <button
              type="button"
              data-testid="arena-privacy-toggle-btn"
              onClick={cyclePrivacyMode}
              disabled={offlineModeForced}
              aria-label={`Privacy mode: ${privacyLabel}. Click to cycle.`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed"
            >
              {privacyMode === 'local_only' || offlineModeForced ? (
                <Lock className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
              ) : (
                <Shield className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{privacyLabel}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Arena Body */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto flex gap-6 px-3 sm:px-6 py-4 sm:py-6">
        {/* Desktop Navigation Sidebar */}
        <aside
          aria-label="AI Arena sections"
          className="hidden md:flex flex-col justify-between w-60 shrink-0 rounded-xl border border-slate-800/90 bg-slate-900/55 p-3 self-start sticky top-[72px]"
        >
          <nav className="space-y-1">
            {ARENA_NAV_ITEMS.map((item) => {
              const Icon = MODE_ICONS[item.id];
              const isActive = item.id === activeMode;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`arena-nav-${item.id}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => handleSelectMode(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-sky-500/15 text-slate-100 border border-sky-400/35'
                      : 'text-slate-300 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-sky-400' : 'text-slate-400'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="text-[11px] text-slate-500 font-mono shrink-0">
                    {item.id === 'providers'
                      ? `${coreConnectedCount}/2`
                      : item.stepTarget}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center gap-3 px-1">
            <JarvisOrb
              orbState={orbState}
              phaseLabel={feelPhase}
              compact
              activeProviderLabel={brain.primaryBrain.toUpperCase()}
              onActivateVoice={onVoiceActivate}
            />
            <div className="min-w-0 text-xs">
              <div className="font-semibold text-slate-200 truncate">
                {adminMode ? 'Admin Session' : 'JARVIS Core'}
              </div>
              <div className="text-[11px] text-slate-400 truncate tabular-nums">
                Gemini {geminiReady ? '✅' : '❌'} · Grok {grokReady ? '✅' : '❌'}
              </div>
            </div>
          </div>
        </aside>

        {/* Active Studio Column */}
        <main className="flex-1 min-w-0 flex flex-col gap-5">
          {/* Mode Summary Card */}
          <section className="rounded-xl border border-slate-800 bg-slate-900/65 p-4 sm:p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h1
                  data-testid="arena-active-mode-title"
                  className="font-display text-xl sm:text-2xl font-bold text-slate-100"
                >
                  {activeNav.label}
                </h1>
                <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                  {activeNav.description}
                </p>
              </div>
              <div className="text-xs text-slate-400 whitespace-nowrap tabular-nums">
                {selectedModelIds.length} active model{selectedModelIds.length === 1 ? '' : 's'} ·{' '}
                {outputLabel} · {langLabel}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-2 border-t border-slate-800/80 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5 text-slate-200 font-medium">
                <Bot className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                {adminMode ? 'Admin Access · Ask Anything for AI' : 'Standard AI Arena Proxy'}
              </span>
              <span className="hidden sm:inline" aria-hidden="true">·</span>
              <span>Backend Proxy: Active</span>
              <span aria-hidden="true">·</span>
              <span>Privacy: {privacyLabel}</span>
            </div>
          </section>

          {/* Cloud Upload Confirmation Banner (when Privacy Mode is Ask Before Cloud) */}
          {pendingCloudConfirm && (
            <div
              role="alert"
              data-testid="cloud-upload-confirm-banner"
              className="rounded-xl border border-amber-400/40 bg-amber-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 text-xs text-amber-100">
                <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Cloud Transmission Confirmation</p>
                  <p className="text-amber-200/90 mt-0.5">
                    Privacy Mode is set to Ask Before Cloud. Allow sending this prompt
                    {pendingCloudConfirm.attachments.length > 0
                      ? ` and ${pendingCloudConfirm.attachments.length} attachment(s)`
                      : ''}{' '}
                    to {pendingCloudConfirm.modelId}?
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPendingCloudConfirm(null)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const req = pendingCloudConfirm;
                    setPendingCloudConfirm(null);
                    if (req.mode === 'battle') {
                      setActiveMode('battle');
                      void executeBattleRun({
                        prompt: req.prompt,
                        attachments: req.attachments,
                        modelIds: req.modelId.split(',').map((s) => s.trim()).filter(Boolean),
                        blindMode: battleBlindMode,
                      });
                    } else if (req.mode === 'chat' && activeChatSession) {
                      setActiveMode('chat');
                      void executeChatStream({
                        sessionId: activeChatSession.id,
                        prompt: req.prompt,
                        attachments: req.attachments,
                        modelIdOverride: req.modelId,
                        mode: 'append',
                      });
                    } else if (req.mode === 'image') {
                      if (imageStudioActionMode === 'generate') {
                        void executeImageGeneration(req.prompt, req.modelId).then((ok) => {
                          if (ok) {
                            setPrompt('');
                            setAttachments([]);
                          }
                        });
                        return;
                      }
                      const briefPrompt = buildVisualBriefInstructionPrompt({
                        prompt: req.prompt,
                        aspectRatio: imageAspectRatio,
                        stylePreset: imageStylePreset,
                        resolution: imageResolution,
                        negativePrompt: imageNegativePrompt,
                      });
                      setImageError(null);
                      void executeLiveStream(briefPrompt, req.attachments, 'image', req.modelId);
                    } else if (req.mode === 'code') {
                      const codePrompt = buildCodeStudioInstructionPrompt({
                        prompt: req.prompt,
                        taskMode: codeWorkspace.taskMode,
                        language: codeWorkspace.language,
                        workingCode: codeWorkspace.workingCode,
                        proposedCode: codeWorkspace.proposedCode,
                      });
                      void executeLiveStream(codePrompt, req.attachments, 'code', req.modelId);
                    } else if (req.mode === 'video') {
                      if (videoState.actionMode === 'generate') {
                        void executeVideoSynthesis(req.prompt, req.modelId).then((ok) => {
                          if (ok) {
                            setPrompt('');
                            setAttachments([]);
                          }
                        });
                        return;
                      }
                      const storyboardPrompt = buildVideoStoryboardInstructionPrompt({
                        prompt: req.prompt,
                        aspectRatio: videoState.aspectRatio,
                        duration: videoState.duration,
                        resolution: videoState.resolution,
                        fps: videoState.fps,
                        cameraPreset: videoState.cameraPreset,
                        audioDirection: videoState.audioDirection,
                        referenceImageTitle: videoState.referenceImageTitle,
                      });
                      setVideoError(null);
                      void executeLiveStream(storyboardPrompt, req.attachments, 'video', req.modelId);
                    } else if (req.mode === 'research') {
                      const researchPrompt = buildResearchInstructionPrompt({
                        prompt: req.prompt,
                        depth: researchDepth,
                        citationPolicy: researchCitationPolicy,
                        sources: researchSources,
                      });
                      void executeLiveStream(researchPrompt, req.attachments, 'research', req.modelId);
                    } else {
                      void executeLiveStream(req.prompt, req.attachments, req.mode, req.modelId);
                    }
                    setPrompt('');
                    setAttachments([]);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-amber-300 hover:bg-amber-200 rounded-lg cursor-pointer"
                >
                  Allow &amp; Send
                </button>
              </div>
            </div>
          )}

          {/* Mode Viewport Content */}
          {activeMode === 'providers' ? (
            <section className="flex-1 rounded-xl border border-slate-800/90 bg-slate-900/40 p-4 sm:p-5">
              <ProvidersPanel
                providers={serverProviders}
                loading={providersLoading}
                onRefresh={() => void loadProviders()}
                onTestProvider={testArenaProviderConnection}
              />
            </section>
          ) : activeMode === 'battle' ? (
            <section
              aria-label="AI Battle workspace"
              className="flex-1 rounded-xl border border-slate-800/90 bg-slate-900/40 p-4 sm:p-5 space-y-4 min-h-[280px] min-w-0"
            >
              <AiBattleWorkspace
                runs={battleRuns}
                activeRun={activeBattleRun}
                blindMode={battleBlindMode}
                adminMode={adminMode}
                isGenerating={isGenerating}
                selectedModelCount={selectedModelIds.length}
                onToggleBlindMode={() => setBattleBlindMode((prev) => !prev)}
                onSelectRun={(runId) => setActiveBattleId(runId)}
                onDeleteRun={handleDeleteBattle}
                onNewBattle={() => setActiveBattleId(null)}
                onRevealIdentities={handleRevealBattle}
                onVote={handleVoteBattle}
                onUpdateCriteria={handleUpdateBattleCriteria}
                onOpenRankings={() => setActiveMode('rankings')}
                onRematch={handleRematchBattle}
                onRetryContender={handleRetryBattleContender}
                onContinueInChat={handleContinueBattleInChat}
                onFillPrompt={(text) => setPrompt(text)}
              />
            </section>
          ) : activeMode === 'rankings' ? (
            <section
              aria-label="Model Rankings workspace"
              className="flex-1 rounded-xl border border-slate-800/90 bg-slate-900/40 p-4 sm:p-5 space-y-4 min-h-[280px] min-w-0"
            >
              <ModelRankingsWorkspace
                runs={battleRuns}
                onOpenBattle={() => setActiveMode('battle')}
                onSelectBattleRun={(runId) => {
                  setActiveBattleId(runId);
                  setActiveMode('battle');
                }}
                onClearAllBattles={handleClearAllBattles}
              />
            </section>
          ) : activeMode === 'image' ? (
            <section
              aria-label="Image Studio workspace"
              className="flex-1 rounded-xl border border-slate-800/90 bg-slate-900/40 p-4 sm:p-5 space-y-4 min-h-[280px] min-w-0"
            >
              <ImageStudioWorkspace
                assets={imageAssets}
                briefSubmissions={activeModeSubmissions}
                serverProviders={serverProviders}
                localOnly={offlineModeForced || privacyMode === 'local_only'}
                adminMode={adminMode}
                isGenerating={isGenerating}
                aspectRatio={imageAspectRatio}
                onAspectRatioChange={setImageAspectRatio}
                stylePreset={imageStylePreset}
                onStylePresetChange={setImageStylePreset}
                resolution={imageResolution}
                onResolutionChange={setImageResolution}
                negativePrompt={imageNegativePrompt}
                onNegativePromptChange={setImageNegativePrompt}
                studioActionMode={imageStudioActionMode}
                onStudioActionModeChange={setImageStudioActionMode}
                imageError={imageError}
                onDismissError={() => setImageError(null)}
                onImportLocalFiles={handleImportLocalImages}
                onDeleteAsset={handleDeleteImageAsset}
                onSendAssetToChat={handleSendImageAssetToChat}
                onFillPrompt={(text, ratio, style) => {
                  setPrompt(text);
                  if (ratio) setImageAspectRatio(ratio);
                  if (style) setImageStylePreset(style);
                }}
              />
            </section>
          ) : activeMode === 'code' ? (
            <section
              aria-label="Code Studio workspace"
              className="flex-1 rounded-xl border border-slate-800/90 bg-slate-900/40 p-4 sm:p-5 space-y-4 min-h-[280px] min-w-0"
            >
              <CodeStudioWorkspace
                codeWorkspace={codeWorkspace}
                codeSubmissions={activeModeSubmissions}
                adminMode={adminMode}
                isGenerating={isGenerating}
                onTaskModeChange={(taskMode: ArenaCodeTaskMode) =>
                  setCodeWorkspace((prev) => ({ ...prev, taskMode }))
                }
                onLanguageChange={(language: ArenaCodeLanguage) =>
                  setCodeWorkspace((prev) => ({ ...prev, language }))
                }
                onWorkingCodeChange={(workingCode) =>
                  setCodeWorkspace((prev) => ({ ...prev, workingCode }))
                }
                onProposedCodeChange={(proposedCode) =>
                  setCodeWorkspace((prev) => ({ ...prev, proposedCode }))
                }
                onApplyPatch={handleApplyCodePatch}
                onDiscardPatch={handleDiscardCodePatch}
                onSaveSnippet={handleSaveCodeSnippet}
                onLoadSnippet={handleLoadCodeSnippet}
                onDeleteSnippet={handleDeleteCodeSnippet}
                onSendSnippetToChat={handleSendCodeSnippetToChat}
                onImportCodeFile={handleImportCodeFile}
                onFillPrompt={(nextPrompt, lang, task, working, proposed) => {
                  setPrompt(nextPrompt);
                  setCodeWorkspace((prev) => ({
                    ...prev,
                    language: lang ?? prev.language,
                    taskMode: task ?? prev.taskMode,
                    workingCode: working !== undefined ? working : prev.workingCode,
                    proposedCode: proposed !== undefined ? proposed : prev.proposedCode,
                  }));
                }}
              />
            </section>
          ) : activeMode === 'video' ? (
            <section
              aria-label="Video Studio workspace"
              className="flex-1 rounded-xl border border-slate-800/90 bg-slate-900/40 p-4 sm:p-5 space-y-4 min-h-[280px] min-w-0"
            >
              <VideoStudioWorkspace
                videoState={videoState}
                videoSubmissions={activeModeSubmissions}
                renderedClips={renderedClips}
                imageAssets={imageAssets}
                serverProviders={serverProviders}
                localOnly={offlineModeForced || privacyMode === 'local_only'}
                adminMode={adminMode}
                isGenerating={isGenerating}
                videoError={videoError}
                onDismissError={() => setVideoError(null)}
                onUpdateState={(patch) => setVideoState((prev) => ({ ...prev, ...patch }))}
                onImportReferenceFrame={handleImportVideoFrame}
                onSendShotSheetToChat={handleSendShotSheetToChat}
                onFillPrompt={(nextPrompt, opts) => {
                  setPrompt(nextPrompt);
                  if (opts) {
                    setVideoState((prev) => ({
                      ...prev,
                      aspectRatio: opts.aspectRatio ?? prev.aspectRatio,
                      duration: opts.duration ?? prev.duration,
                      cameraPreset: opts.cameraPreset ?? prev.cameraPreset,
                      audioDirection: opts.audioDirection ?? prev.audioDirection,
                      shots: opts.seedShots ?? prev.shots,
                    }));
                  }
                }}
              />
            </section>
          ) : activeMode === 'chat' && activeChatSession ? (
            <section
              aria-label="AI Chat workspace"
              className="flex-1 rounded-xl border border-slate-800/90 bg-slate-900/40 p-4 sm:p-5 space-y-4 min-h-[280px] min-w-0"
            >
              <AiChatWorkspace
                sessions={chatSessions}
                activeSession={activeChatSession}
                adminMode={adminMode}
                isGenerating={isGenerating}
                onSelectSession={(sessionId) => setActiveChatId(sessionId)}
                onNewChat={handleNewChat}
                onToggleTemporaryChat={handleToggleTemporaryChat}
                onDeleteSession={handleDeleteChatSession}
                onSwitchBranch={handleSwitchBranch}
                onRegenerateBranch={(assistantId) => handleRegenerateBranch(assistantId)}
                onEditAndBranchPrompt={handleEditAndBranchPrompt}
                onRetryWithProvider={(assistantId, modelId) =>
                  handleRegenerateBranch(assistantId, modelId)
                }
                onFillPrompt={(text) => setPrompt(text)}
              />
            </section>
          ) : activeMode === 'prompt' ? (
            <section
              aria-label="Prompt Studio workspace"
              className="flex-1 rounded-xl border border-slate-800/90 bg-slate-900/40 p-4 sm:p-5 space-y-4 min-h-[280px] min-w-0"
            >
              <PromptStudioWorkspace
                templates={promptTemplates}
                submissions={activeModeSubmissions}
                adminMode={adminMode}
                isGenerating={isGenerating}
                onSaveTemplate={handleSavePromptTemplate}
                onTogglePinTemplate={handleTogglePinPromptTemplate}
                onDeleteTemplate={handleDeletePromptTemplate}
                onLoadIntoComposer={(compiled) => setPrompt(compiled)}
                onRunPromptTest={handleRunPromptTest}
              />
            </section>
          ) : activeMode === 'research' ? (
            <section
              aria-label="Research Mode workspace"
              className="flex-1 rounded-xl border border-slate-800/90 bg-slate-900/40 p-4 sm:p-5 space-y-4 min-h-[280px] min-w-0"
            >
              <ResearchModeWorkspace
                sources={researchSources}
                submissions={activeModeSubmissions}
                depth={researchDepth}
                citationPolicy={researchCitationPolicy}
                adminMode={adminMode}
                onAddSource={handleAddResearchSource}
                onRemoveSource={handleRemoveResearchSource}
                onDepthChange={setResearchDepth}
                onPolicyChange={setResearchCitationPolicy}
                onFillPrompt={(text, nextDepth, nextPolicy) => {
                  setPrompt(text);
                  if (nextDepth) setResearchDepth(nextDepth);
                  if (nextPolicy) setResearchCitationPolicy(nextPolicy);
                }}
                onContinueInChat={handleContinueResearchInChat}
              />
            </section>
          ) : activeMode === 'history' ? (
            <section
              aria-label="History and Assets workspace"
              className="flex-1 rounded-xl border border-slate-800/90 bg-slate-900/40 p-4 sm:p-5 space-y-4 min-h-[280px] min-w-0"
            >
              <HistoryArchiveWorkspace
                chatSessions={chatSessions}
                battleRuns={battleRuns}
                imageAssets={imageAssets}
                codeSnippets={codeWorkspace.snippets}
                videoShots={videoState.shots}
                promptTemplates={promptTemplates}
                submissions={submissions}
                onNavigateToRecord={handleNavigateFromArchive}
                onLoadTextIntoComposer={(text) => setPrompt(text)}
              />
            </section>
          ) : (
            <section
              aria-label={`${activeNav.label} workspace feed`}
              className="flex-1 rounded-xl border border-slate-800/90 bg-slate-900/40 p-4 sm:p-5 space-y-4 min-h-[260px]"
            >
              {activeModeSubmissions.length === 0 ? (
                <div className="h-full min-h-[210px] flex flex-col items-center justify-center text-center px-3 py-6 space-y-4">
                  <div className="space-y-1.5">
                    <Layers className="w-7 h-7 text-sky-400/80 mx-auto" aria-hidden="true" />
                    <h2 className="text-sm sm:text-base font-semibold text-slate-100">
                      {adminMode
                        ? 'Admin AI Workspace — Ask anything about AI'
                        : `${activeNav.label} is ready`}
                    </h2>
                    <p className="text-xs text-slate-400 max-w-lg leading-relaxed">
                      Live SSE streaming is active via secure backend proxy. Pick a starter below or ask anything using text, voice, images, or code files.
                    </p>
                  </div>

                  {adminMode && (
                    <div className="flex flex-wrap items-center justify-center gap-2 max-w-2xl">
                      {ADMIN_AI_STARTERS.map((starter) => (
                        <button
                          key={starter.id}
                          type="button"
                          data-testid={`admin-starter-${starter.id}`}
                          onClick={() => {
                            setPrompt(starter.prompt);
                          }}
                          className="px-3 py-1.5 min-h-[36px] rounded-lg border border-slate-700/80 bg-slate-950/80 hover:border-sky-400/50 hover:text-sky-200 text-xs text-slate-300 transition-colors cursor-pointer"
                        >
                          {starter.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3" data-testid="arena-submission-list">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="font-medium text-slate-300 tabular-nums">
                      Responses ({activeModeSubmissions.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSubmissions((prev) => prev.filter((item) => item.mode !== activeMode))
                      }
                      className="inline-flex items-center gap-1 text-slate-400 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Clear list</span>
                    </button>
                  </div>

                  {activeModeSubmissions.map((sub) => {
                    const subOutputLabel =
                      ARENA_OUTPUT_MODES.find((o) => o.id === sub.outputMode)?.label ?? sub.outputMode;
                    const subLangLabel =
                      ARENA_LANGUAGES.find((l) => l.id === sub.language)?.label ?? sub.language;
                    const subPrivacyLabel =
                      sub.privacyMode === 'local_only'
                        ? 'Local Only'
                        : sub.privacyMode === 'ask_before_cloud'
                          ? 'Ask Cloud'
                          : 'Standard';

                    return (
                      <article
                        key={sub.id}
                        data-testid="arena-submission-card"
                        className="rounded-lg border border-slate-800 bg-slate-950/80 p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
                          <span className="font-medium text-slate-200">
                            {sub.providerUsed ? sub.providerUsed.toUpperCase() : sub.mode.toUpperCase()}
                            {' · '}
                            {sub.modelUsed || sub.selectedModels[0]}
                            {sub.adminMode ? ' · Admin AI' : ''}
                          </span>
                          <span>
                            {sub.status === 'streaming'
                              ? 'Streaming live...'
                              : sub.status === 'stopped'
                                ? 'Stopped by user'
                                : sub.status === 'error'
                                  ? 'Provider error'
                                  : `Completed${sub.latencyMs ? ` · ${sub.latencyMs} ms` : ''}`}
                            {' · '}
                            {sub.createdAt}
                          </span>
                        </div>

                        <div className="text-xs text-slate-300 bg-slate-900/70 border border-slate-800/80 rounded-md px-3 py-2 whitespace-pre-wrap">
                          <span className="text-slate-400 font-medium">Prompt: </span>
                          {sub.prompt}
                        </div>

                        {sub.attachments.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 tabular-nums">
                            {sub.attachments.map((att, idx) => (
                              <span key={att.id}>
                                {idx > 0 ? '· ' : ''}
                                {att.name} ({formatFileSize(att.sizeBytes)})
                              </span>
                            ))}
                          </div>
                        )}

                        {sub.responseText ? (
                          <div className="space-y-2">
                            <MarkdownMessage content={sub.responseText} testId="arena-response-text" />
                            {sub.status === 'streaming' && (
                              <div
                                data-testid="arena-streaming-indicator"
                                role="status"
                                aria-live="polite"
                                className="inline-flex items-center gap-2 text-xs text-sky-300 tabular-nums"
                              >
                                <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse" aria-hidden="true" />
                                <span>Streaming tokens live... · {sub.responseText.length} chars</span>
                              </div>
                            )}
                          </div>
                        ) : sub.status === 'streaming' ? (
                          <div
                            data-testid="arena-streaming-indicator"
                            role="status"
                            aria-live="polite"
                            className="inline-flex items-center gap-2 text-xs text-sky-300"
                          >
                            <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse" aria-hidden="true" />
                            <span>Streaming live... Waiting for response...</span>
                          </div>
                        ) : null}

                        {sub.status === 'error' && sub.errorMessage && (
                          <div
                            data-testid="arena-response-error"
                            className="rounded-md border border-rose-500/35 bg-rose-950/30 p-3 text-xs text-rose-200 space-y-2"
                          >
                            <div className="flex items-start gap-2">
                              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                              <span>{sub.errorMessage}</span>
                            </div>
                            {sub.fallbackSuggestionProviderId && (
                              <button
                                type="button"
                                data-testid="arena-explicit-fallback-btn"
                                onClick={() =>
                                  void executeLiveStream(
                                    sub.prompt,
                                    sub.attachments,
                                    sub.mode,
                                    'gemini:gemini-1.5-flash',
                                  )
                                }
                                className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md cursor-pointer"
                              >
                                Retry with Gemini (gemini-1.5-flash)
                              </button>
                            )}
                          </div>
                        )}

                        <div className="text-[11px] text-slate-400 pt-2 border-t border-slate-900 flex flex-wrap items-center justify-between gap-2 tabular-nums">
                          <span>
                            Output: {subOutputLabel} · Language: {subLangLabel} · Privacy: {subPrivacyLabel}
                            {sub.usageTokens ? ` · ~${sub.usageTokens} tokens` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => setPrompt(sub.prompt)}
                            className="text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
                          >
                            Load into composer
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* Unified Multimodal Prompt Composer */}
          <UnifiedPromptComposer
            activeMode={activeMode}
            prompt={prompt}
            onPromptChange={setPrompt}
            attachments={attachments}
            onAddAttachments={handleAddAttachments}
            onRemoveAttachment={handleRemoveAttachment}
            catalog={availableCatalog}
            selectedModelIds={selectedModelIds}
            onToggleModel={handleToggleModel}
            outputMode={outputMode}
            onOutputModeChange={setOutputMode}
            language={language}
            onLanguageChange={setLanguage}
            isGenerating={isGenerating}
            canRegenerate={
              activeMode === 'battle'
                ? Boolean(activeBattleRun)
                : activeMode === 'chat'
                  ? Boolean(
                      activeChatSession &&
                        getActiveBranchThread(
                          activeChatSession.messages,
                          activeChatSession.activeLeafId,
                        ).some((m) => m.role === 'assistant'),
                    )
                  : Boolean(lastSubmittedConfig)
            }
            onSubmit={handleSubmit}
            onStop={handleStop}
            onRegenerate={handleRegenerate}
            onClear={handleClear}
            onTemplateModeHint={(hintMode) => handleSelectMode(hintMode)}
          />
        </main>
      </div>

      {/* Mobile Sticky Bottom Quick-Navigation Bar */}
      <nav
        aria-label="Mobile AI Arena navigation"
        data-no-swipe="true"
        className="md:hidden sticky bottom-0 left-0 right-0 z-30 mt-auto h-[56px] bg-slate-950/95 backdrop-blur-md border-t border-slate-800 grid grid-cols-5 items-center pb-[env(safe-area-inset-bottom)]"
      >
        {MOBILE_PRIMARY_MODES.map((modeId) => {
          const item = ARENA_NAV_ITEMS.find((n) => n.id === modeId)!;
          const Icon = MODE_ICONS[modeId];
          const active = activeMode === modeId;
          return (
            <button
              key={modeId}
              type="button"
              data-testid={`mobile-arena-nav-${modeId}`}
              aria-current={active ? 'page' : undefined}
              onClick={() => handleSelectMode(modeId)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                active ? 'text-sky-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}

        <button
          type="button"
          data-testid="mobile-arena-more-btn"
          aria-expanded={mobileMoreOpen}
          onClick={() => setMobileMoreOpen(true)}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium whitespace-nowrap cursor-pointer ${
            !MOBILE_PRIMARY_MODES.includes(activeMode)
              ? 'text-sky-400'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <MoreHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>

      {/* Mobile All-Modes Sheet */}
      {mobileMoreOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="All AI Arena workspaces"
            data-no-swipe="true"
            className="md:hidden fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end"
            onClick={() => setMobileMoreOpen(false)}
          >
            <div
              className="w-full rounded-t-2xl bg-slate-900 border-t border-slate-700 p-4 space-y-3 max-h-[80dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">All AI Arena Workspaces</h2>
                <button
                  type="button"
                  aria-label="Close AI Arena workspace menu"
                  onClick={() => setMobileMoreOpen(false)}
                  className="p-2 text-slate-400 hover:text-slate-100 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {ARENA_NAV_ITEMS.map((item) => {
                  const Icon = MODE_ICONS[item.id];
                  const active = activeMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`mobile-sheet-nav-${item.id}`}
                      onClick={() => handleSelectMode(item.id)}
                      className={`flex items-center gap-2.5 p-3 min-h-[48px] rounded-xl text-left text-xs font-medium border transition-colors cursor-pointer ${
                        active
                          ? 'bg-sky-500/15 border-sky-400/40 text-slate-100'
                          : 'bg-slate-950/80 border-slate-800 text-slate-300'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${active ? 'text-sky-400' : 'text-slate-400'}`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
