import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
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
  Swords,
  Trash2,
  Trophy,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import type {
  ArenaAttachment,
  ArenaLanguage,
  ArenaModeId,
  ArenaOutputMode,
  ArenaPrivacyMode,
  ArenaQueuedSubmission,
} from '../../types/arena';
import type { BrainSettings, JarvisFeelPhase, OrbState } from '../../types/jarvis';
import {
  ARENA_LANGUAGES,
  ARENA_NAV_ITEMS,
  ARENA_OUTPUT_MODES,
  buildArenaCatalog,
  filterCatalogForPrivacy,
  formatFileSize,
  normalizeSelectedModelsForMode,
  toggleArenaModelSelection,
} from '../../utils/arenaComposer';
import { JarvisOrb } from '../JarvisOrb';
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

  // Unified Composer state (preserved across mode switches)
  const [prompt, setPrompt] = useState('');
  const [attachments, setAttachments] = useState<ArenaAttachment[]>([]);
  const [outputMode, setOutputMode] = useState<ArenaOutputMode>('balanced');
  const [language, setLanguage] = useState<ArenaLanguage>('en');
  const [privacyMode, setPrivacyMode] = useState<ArenaPrivacyMode>(
    offlineModeForced ? 'local_only' : 'standard',
  );

  const fullCatalog = useMemo(() => buildArenaCatalog(brain), [brain]);
  const availableCatalog = useMemo(
    () => filterCatalogForPrivacy(fullCatalog, offlineModeForced || privacyMode === 'local_only'),
    [fullCatalog, offlineModeForced, privacyMode],
  );

  const [selectedModelIds, setSelectedModelIds] = useState<string[]>(() =>
    normalizeSelectedModelsForMode([], 'chat', fullCatalog),
  );

  const [submissions, setSubmissions] = useState<ArenaQueuedSubmission[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [lastSubmittedConfig, setLastSubmittedConfig] = useState<{
    prompt: string;
    attachments: ArenaAttachment[];
    mode: ArenaModeId;
  } | null>(null);

  const generationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Re-normalize model selection when activeMode or privacy restrictions change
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
      if (generationTimerRef.current) {
        clearTimeout(generationTimerRef.current);
      }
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

  const runDispatch = useCallback(
    (dispatchPrompt: string, dispatchAttachments: ArenaAttachment[], targetMode: ArenaModeId) => {
      if (generationTimerRef.current) {
        clearTimeout(generationTimerRef.current);
      }

      const id = `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const entry: ArenaQueuedSubmission = {
        id,
        mode: targetMode,
        prompt: dispatchPrompt,
        selectedModels: selectedModelIds,
        outputMode,
        language,
        attachments: dispatchAttachments,
        privacyMode,
        status: 'generating',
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

      generationTimerRef.current = setTimeout(() => {
        setSubmissions((prev) =>
          prev.map((item) =>
            item.id === id ? { ...item, status: 'ready_for_backend' } : item,
          ),
        );
        setIsGenerating(false);
        generationTimerRef.current = null;
      }, 450);
    },
    [language, outputMode, privacyMode, selectedModelIds],
  );

  const handleSubmit = useCallback(() => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt && attachments.length === 0) return;
    runDispatch(cleanPrompt || '[Attachment-only prompt]', attachments, activeMode);
    setPrompt('');
    setAttachments([]);
  }, [activeMode, attachments, prompt, runDispatch]);

  const handleStop = useCallback(() => {
    if (generationTimerRef.current) {
      clearTimeout(generationTimerRef.current);
      generationTimerRef.current = null;
    }
    setIsGenerating(false);
    setSubmissions((prev) =>
      prev.map((item, idx) =>
        idx === 0 && item.status === 'generating' ? { ...item, status: 'stopped' } : item,
      ),
    );
  }, []);

  const handleRegenerate = useCallback(() => {
    if (!lastSubmittedConfig) return;
    runDispatch(
      lastSubmittedConfig.prompt,
      lastSubmittedConfig.attachments,
      lastSubmittedConfig.mode,
    );
  }, [lastSubmittedConfig, runDispatch]);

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

  return (
    <div className="min-h-full flex flex-col">
      {/* Compact Sticky Top Header (<= 56px) */}
      <header className="bg-slate-950/90 backdrop-blur-xl border-b border-slate-800 sticky top-0 z-30 pt-[env(safe-area-inset-top)]">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-[52px] flex items-center justify-between gap-3">
          {/* Zone 1: Back to Home + Arena Wordmark */}
          <div className="flex items-center gap-2.5 min-w-0">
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

          {/* Zone 2: Active Studio Breadcrumb on Desktop */}
          <div className="hidden md:flex items-center gap-2 text-xs text-slate-400 whitespace-nowrap">
            <span>Workspace</span>
            <span aria-hidden="true">/</span>
            <span className="text-slate-100 font-semibold">{activeNav.label}</span>
          </div>

          {/* Zone 3: Privacy Mode Control */}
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
            <span>{privacyLabel}</span>
          </button>
        </div>
      </header>

      {/* Main Arena Body: Desktop Left Sidebar + Workspace Studio */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto flex gap-6 px-3 sm:px-6 py-4 sm:py-6">
        {/* Desktop Navigation Sidebar (240px) */}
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
                    {item.stepTarget}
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
              <div className="font-semibold text-slate-200 truncate">JARVIS Core</div>
              <div className="text-[11px] text-slate-400 truncate">
                {brain.primaryBrain.toUpperCase()} · {availableCatalog.length} models
              </div>
            </div>
          </div>
        </aside>

        {/* Active Studio Column */}
        <main className="flex-1 min-w-0 flex flex-col gap-5">
          {/* Active Mode Summary Surface */}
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
                Step 2 Shell &amp; Multimodal Composer Active
              </span>
              <span className="hidden sm:inline" aria-hidden="true">·</span>
              <span>Target integration: {activeNav.stepTarget}</span>
              <span aria-hidden="true">·</span>
              <span>Privacy: {privacyLabel}</span>
            </div>
          </section>

          {/* Studio Workspace Feed / Staged Prompt Packets */}
          <section
            aria-label={`${activeNav.label} workspace feed`}
            className="flex-1 rounded-xl border border-slate-800/90 bg-slate-900/40 p-4 sm:p-5 space-y-4 min-h-[240px]"
          >
            {activeModeSubmissions.length === 0 ? (
              <div className="h-full min-h-[190px] flex flex-col items-center justify-center text-center px-4 py-8 space-y-2">
                <Layers className="w-7 h-7 text-slate-500" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-200">
                  {activeNav.label} is ready for your prompt
                </h2>
                <p className="text-xs text-slate-400 max-w-md leading-relaxed">
                  {activeMode === 'battle'
                    ? 'Select 2 or more models in the composer below, attach files or voice input, and queue a side-by-side comparison.'
                    : activeMode === 'providers'
                      ? 'Cloud providers (Gemini, ChatGPT, Claude, Grok, DeepSeek, Copilot) and local runtimes (Ollama, LM Studio) wire via secure backend proxy in Step 3.'
                      : 'Compose text, voice (EN / हिन्दी / Hinglish), pasted images, camera photos, or code files below to stage a request.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3" data-testid="arena-submission-list">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="font-medium text-slate-300 tabular-nums">
                    Staged Requests ({activeModeSubmissions.length})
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
                      className="rounded-lg border border-slate-800 bg-slate-950/75 p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
                        <span className="font-medium text-slate-200">
                          {sub.mode.toUpperCase()} · {sub.selectedModels.join(', ')}
                        </span>
                        <span>
                          {sub.status === 'generating'
                            ? 'Preparing...'
                            : sub.status === 'stopped'
                              ? 'Stopped by user'
                              : 'Staged (Step 2)'}{' '}
                          · {sub.createdAt}
                        </span>
                      </div>

                      <p className="text-sm text-slate-100 whitespace-pre-wrap leading-relaxed">
                        {sub.prompt}
                      </p>

                      {sub.attachments.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-400 tabular-nums">
                          {sub.attachments.map((att, idx) => (
                            <span key={att.id}>
                              {idx > 0 ? '· ' : ''}
                              {att.name} ({formatFileSize(att.sizeBytes)})
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="text-[11px] text-slate-400 pt-1.5 border-t border-slate-900 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          Output: {subOutputLabel} · Language: {subLangLabel} · Privacy: {subPrivacyLabel}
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
            canRegenerate={Boolean(lastSubmittedConfig)}
            onSubmit={handleSubmit}
            onStop={handleStop}
            onRegenerate={handleRegenerate}
            onClear={handleClear}
            onTemplateModeHint={(hintMode) => handleSelectMode(hintMode)}
          />
        </main>
      </div>

      {/* Mobile Sticky Bottom Quick-Navigation Bar (h-[56px], paired with 52px header = 108px < 15% of 844px) */}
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
