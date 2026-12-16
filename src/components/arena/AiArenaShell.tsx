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
  ArenaAttachment,
  ArenaChatMessage,
  ArenaChatSession,
  ArenaLanguage,
  ArenaModeId,
  ArenaOutputMode,
  ArenaPrivacyMode,
  ArenaProviderId,
  ArenaProviderSummary,
  ArenaQueuedSubmission,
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
  cancelArenaRequest,
  fetchArenaProviders,
  streamArenaResponse,
  testArenaProviderConnection,
} from '../../lib/arenaApi';
import { JarvisOrb } from '../JarvisOrb';
import { AiChatWorkspace } from './AiChatWorkspace';
import { MarkdownMessage } from './MarkdownMessage';
import { ProvidersPanel } from './ProvidersPanel';
import { UnifiedPromptComposer } from './UnifiedPromptComposer';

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

  const [isGenerating, setIsGenerating] = useState(false);
  const [lastSubmittedConfig, setLastSubmittedConfig] = useState<{
    prompt: string;
    attachments: ArenaAttachment[];
    mode: ArenaModeId;
  } | null>(null);

  const activeAbortRef = useRef<{ requestId: string; controller: AbortController } | null>(null);

  const activeChatSession = useMemo(
    () => chatSessions.find((s) => s.id === activeChatId) ?? chatSessions[0],
    [chatSessions, activeChatId],
  );

  useEffect(() => {
    savePersistedChatSessions(chatSessions);
  }, [chatSessions]);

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
    };
  }, []);

  const activeNav = useMemo(
    () => ARENA_NAV_ITEMS.find((item) => item.id === activeMode) ?? ARENA_NAV_ITEMS[0],
    [activeMode],
  );

  const activeModeSubmissions = useMemo(
    () =>
      activeMode === 'history'
        ? submissions
        : submissions.filter((sub) => sub.mode === activeMode),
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
        'gemini:gemini-4-hydrogen';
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
            setIsGenerating(false);
            if (activeAbortRef.current?.requestId === requestId) {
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
            setIsGenerating(false);
            if (activeAbortRef.current?.requestId === requestId) {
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
            setIsGenerating(false);
            if (activeAbortRef.current?.requestId === requestId) {
              activeAbortRef.current = null;
            }
          },
        },
        controller.signal,
      );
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
        modelIdOverride || selectedModelIds[0] || availableCatalog[0]?.id || 'gemini:gemini-4-hydrogen';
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
            setIsGenerating(false);
            if (activeAbortRef.current?.requestId === requestId) {
              activeAbortRef.current = null;
            }
          },
          onCancelled: () => {
            setSubmissions((prev) =>
              prev.map((item) =>
                item.id === requestId ? { ...item, status: 'stopped' } : item,
              ),
            );
            setIsGenerating(false);
            if (activeAbortRef.current?.requestId === requestId) {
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
            setIsGenerating(false);
            if (activeAbortRef.current?.requestId === requestId) {
              activeAbortRef.current = null;
            }
          },
        },
        controller.signal,
      );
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

  const handleSubmit = useCallback(() => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt && attachments.length === 0) return;

    const primaryModelId =
      selectedModelIds[0] || availableCatalog[0]?.id || 'gemini:gemini-4-hydrogen';
    const primaryModelObj = availableCatalog.find((m) => m.id === primaryModelId);
    const targetMode = activeMode === 'providers' ? 'chat' : activeMode;

    if (privacyMode === 'ask_before_cloud' && primaryModelObj && !primaryModelObj.isLocal) {
      setPendingCloudConfirm({
        prompt: cleanPrompt || '[Attachment-only prompt]',
        attachments,
        mode: targetMode,
        modelId: primaryModelId,
      });
      return;
    }

    if (activeMode === 'providers') {
      setActiveMode('chat');
    }

    if (targetMode === 'chat' && activeChatSession) {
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
    executeChatStream,
    executeLiveStream,
    privacyMode,
    prompt,
    selectedModelIds,
  ]);

  const handleStop = useCallback(() => {
    const active = activeAbortRef.current;
    if (active) {
      active.controller.abort();
      void cancelArenaRequest(active.requestId);
      activeAbortRef.current = null;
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

  const handleRegenerate = useCallback(() => {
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
  }, [activeChatSession, activeMode, executeLiveStream, handleRegenerateBranch, lastSubmittedConfig]);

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
                    if (req.mode === 'chat' && activeChatSession) {
                      setActiveMode('chat');
                      void executeChatStream({
                        sessionId: activeChatSession.id,
                        prompt: req.prompt,
                        attachments: req.attachments,
                        modelIdOverride: req.modelId,
                        mode: 'append',
                      });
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
          ) : activeMode === 'chat' && activeChatSession ? (
            <section
              aria-label="AI Chat workspace"
              className="flex-1 rounded-xl border border-slate-800/90 bg-slate-900/40 p-4 sm:p-5 space-y-4 min-h-[280px]"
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
                      {activeMode === 'battle'
                        ? 'Multi-model side-by-side comparison cards activate in Step 5. Currently streaming primary selected model via secure backend proxy.'
                        : 'Live SSE streaming is active via secure backend proxy. Pick a starter below or ask anything using text, voice, images, or code files.'}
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
                        setSubmissions((prev) =>
                          activeMode === 'history'
                            ? []
                            : prev.filter((item) => item.mode !== activeMode),
                        )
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
                          <MarkdownMessage content={sub.responseText} testId="arena-response-text" />
                        ) : sub.status === 'streaming' ? (
                          <p className="text-xs text-sky-300">Waiting for first token...</p>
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
                                    'gemini:gemini-4-hydrogen',
                                  )
                                }
                                className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md cursor-pointer"
                              >
                                Retry with Gemini (gemini-4-hydrogen)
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
              activeMode === 'chat'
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
