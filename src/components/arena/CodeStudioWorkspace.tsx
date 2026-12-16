import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  Code2,
  Copy,
  Download,
  FileCode2,
  GitCompare,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ArenaCodeLanguage,
  ArenaCodeSnippet,
  ArenaCodeTaskMode,
  ArenaCodeWorkspaceState,
  ArenaQueuedSubmission,
} from '../../types/arena';
import {
  CODE_LANGUAGES,
  CODE_STUDIO_STARTERS,
  CODE_TASK_MODES,
  computeLineDiff,
  extractPrimaryCodeBlock,
  getExtensionForLanguage,
} from '../../utils/arenaCode';
import { MarkdownMessage } from './MarkdownMessage';

interface CodeStudioWorkspaceProps {
  codeWorkspace: ArenaCodeWorkspaceState;
  codeSubmissions: ArenaQueuedSubmission[];
  adminMode: boolean;
  isGenerating: boolean;
  onTaskModeChange: (mode: ArenaCodeTaskMode) => void;
  onLanguageChange: (language: ArenaCodeLanguage) => void;
  onWorkingCodeChange: (code: string) => void;
  onProposedCodeChange: (code: string) => void;
  onApplyPatch: () => void;
  onDiscardPatch: () => void;
  onSaveSnippet: (customTitle?: string) => void;
  onLoadSnippet: (snippet: ArenaCodeSnippet) => void;
  onDeleteSnippet: (id: string) => void;
  onSendSnippetToChat: (snippet: ArenaCodeSnippet) => void;
  onImportCodeFile: (file: File) => void;
  onFillPrompt: (
    prompt: string,
    language?: ArenaCodeLanguage,
    taskMode?: ArenaCodeTaskMode,
    workingCode?: string,
    proposedCode?: string,
  ) => void;
}

export function CodeStudioWorkspace({
  codeWorkspace,
  codeSubmissions,
  adminMode,
  isGenerating,
  onTaskModeChange,
  onLanguageChange,
  onWorkingCodeChange,
  onProposedCodeChange,
  onApplyPatch,
  onDiscardPatch,
  onSaveSnippet,
  onLoadSnippet,
  onDeleteSnippet,
  onSendSnippetToChat,
  onImportCodeFile,
  onFillPrompt,
}: CodeStudioWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<'editor' | 'diff' | 'snippets'>('editor');
  const [copiedWorking, setCopiedWorking] = useState(false);
  const [patchAppliedNotice, setPatchAppliedNotice] = useState<string | null>(null);

  const hasPendingPatch =
    codeWorkspace.proposedCode.trim().length > 0 &&
    codeWorkspace.proposedCode !== codeWorkspace.workingCode;

  const diffSummary = useMemo(
    () => computeLineDiff(codeWorkspace.workingCode, codeWorkspace.proposedCode),
    [codeWorkspace.workingCode, codeWorkspace.proposedCode],
  );

  const ext = getExtensionForLanguage(codeWorkspace.language);

  const handleCopyWorking = async () => {
    if (!codeWorkspace.workingCode.trim()) return;
    try {
      await navigator.clipboard.writeText(codeWorkspace.workingCode);
      setCopiedWorking(true);
      window.setTimeout(() => setCopiedWorking(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadWorking = () => {
    if (!codeWorkspace.workingCode.trim()) return;
    const blob = new Blob([codeWorkspace.workingCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jarvis_code.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmApplyPatch = () => {
    onApplyPatch();
    setPatchAppliedNotice('Patch applied to Working Buffer.');
    setActiveTab('editor');
    window.setTimeout(() => setPatchAppliedNotice(null), 2600);
  };

  const handleStageAiBlock = (code: string) => {
    onProposedCodeChange(code);
    setPatchAppliedNotice(null);
    setActiveTab('diff');
  };

  return (
    <div className="space-y-4 min-w-0" data-testid="code-studio-workspace">
      <input
        ref={fileInputRef}
        type="file"
        accept=".ts,.tsx,.js,.jsx,.mjs,.cjs,.py,.kt,.kts,.java,.sql,.sh,.bash,.json,.yaml,.yml,.html,.css,.txt,.md"
        data-testid="code-import-file-input"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            onImportCodeFile(file);
            e.target.value = '';
          }
        }}
      />

      {/* Code Studio Header Controls */}
      <div className="rounded-lg border border-slate-800 bg-slate-950/85 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Task Mode Buttons */}
          <div
            role="group"
            aria-label="Code engineering task"
            className="flex flex-wrap gap-1.5"
          >
            {CODE_TASK_MODES.map((mode) => {
              const active = codeWorkspace.taskMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  data-testid={`code-task-${mode.id}`}
                  aria-pressed={active}
                  onClick={() => onTaskModeChange(mode.id)}
                  className={`px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              <span className="sr-only">Target language</span>
              <select
                aria-label="Target language"
                data-testid="code-language-select"
                value={codeWorkspace.language}
                onChange={(e) => onLanguageChange(e.target.value as ArenaCodeLanguage)}
                className="min-h-[32px] rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-sky-400 cursor-pointer"
              >
                {CODE_LANGUAGES.map((lang) => (
                  <option key={lang.id} value={lang.id}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              data-testid="code-import-btn"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[32px] text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span>Import File</span>
            </button>
          </div>
        </div>

        {/* Workspace View Switcher & Snippet Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
          <div
            role="tablist"
            aria-label="Code Studio workspace view"
            className="inline-flex rounded-lg border border-slate-800 bg-slate-900 p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'editor'}
              data-testid="code-tab-editor"
              onClick={() => setActiveTab('editor')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'editor'
                  ? 'bg-sky-500/20 text-sky-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Buffers</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'diff'}
              data-testid="code-tab-diff"
              onClick={() => setActiveTab('diff')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                activeTab === 'diff'
                  ? 'bg-sky-500/20 text-sky-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                Diff Review{hasPendingPatch ? ` (+${diffSummary.added}/-${diffSummary.removed})` : ''}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'snippets'}
              data-testid="code-tab-snippets"
              onClick={() => setActiveTab('snippets')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                activeTab === 'snippets'
                  ? 'bg-sky-500/20 text-sky-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Snippets ({codeWorkspace.snippets.length})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="code-save-snippet-btn"
              disabled={!codeWorkspace.workingCode.trim()}
              onClick={() => {
                onSaveSnippet();
                setActiveTab('snippets');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[32px] text-xs font-medium text-sky-200 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Save Snippet</span>
            </button>
          </div>
        </div>
      </div>

      {/* Confirmation Notice after Patch Apply */}
      {patchAppliedNotice && (
        <div
          role="status"
          data-testid="code-patch-applied-notice"
          className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-3.5 py-2.5 flex items-center gap-2 text-xs text-emerald-200"
        >
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>{patchAppliedNotice}</span>
        </div>
      )}

      {/* Starter Chips when both buffers & submissions are empty */}
      {!codeWorkspace.workingCode.trim() &&
        !codeWorkspace.proposedCode.trim() &&
        codeSubmissions.length === 0 && (
          <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 px-3.5 py-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs text-slate-300 font-medium">
              <Code2 className="w-4 h-4 text-sky-400" aria-hidden="true" />
              <span>
                {adminMode
                  ? 'Admin Code Studio — Quick Engineering Starters'
                  : 'Quick Engineering Starters'}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {CODE_STUDIO_STARTERS.map((starter) => (
                <button
                  key={starter.id}
                  type="button"
                  data-testid={`code-starter-${starter.id}`}
                  onClick={() =>
                    onFillPrompt(
                      starter.prompt,
                      starter.language,
                      starter.taskMode,
                      starter.workingCode,
                      starter.proposedCode || '',
                    )
                  }
                  className="px-3 py-1.5 min-h-[32px] rounded-lg border border-slate-700/80 bg-slate-900/90 hover:border-sky-400/50 hover:text-sky-200 text-xs text-slate-300 transition-colors cursor-pointer"
                >
                  {starter.label}
                </button>
              ))}
            </div>
          </div>
        )}

      {/* TAB 1: Side-by-Side Working Buffer & Proposed Patch */}
      {activeTab === 'editor' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {/* Working Buffer */}
          <div className="rounded-lg border border-slate-800 bg-slate-950/85 overflow-hidden flex flex-col">
            <div className="px-3 py-2 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-200">
                Working Buffer <span className="text-slate-500 font-mono">(.{ext})</span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyWorking()}
                  disabled={!codeWorkspace.workingCode.trim()}
                  className="inline-flex items-center gap-1 text-slate-300 hover:text-sky-300 disabled:opacity-40 cursor-pointer"
                >
                  {copiedWorking ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      <span className="text-emerald-300">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadWorking}
                  disabled={!codeWorkspace.workingCode.trim()}
                  className="inline-flex items-center gap-1 text-slate-300 hover:text-sky-300 disabled:opacity-40 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Export</span>
                </button>
              </div>
            </div>
            <textarea
              aria-label="Working code buffer"
              data-testid="code-working-textarea"
              data-no-swipe="true"
              value={codeWorkspace.workingCode}
              onChange={(e) => onWorkingCodeChange(e.target.value)}
              rows={10}
              spellCheck={false}
              placeholder="Paste existing code, load a starter, or import a source file..."
              className="w-full p-3 bg-slate-950 text-xs font-mono text-slate-100 leading-relaxed placeholder:text-slate-600 focus:outline-none resize-y min-h-[210px]"
            />
          </div>

          {/* Proposed / Staged Patch Buffer */}
          <div className="rounded-lg border border-slate-800 bg-slate-950/85 overflow-hidden flex flex-col">
            <div className="px-3 py-2 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-200">
                Proposed Patch <span className="text-slate-500">(Staged)</span>
              </span>
              <div className="flex items-center gap-2">
                {hasPendingPatch && (
                  <button
                    type="button"
                    data-testid="code-review-diff-btn"
                    onClick={() => setActiveTab('diff')}
                    className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
                  >
                    <GitCompare className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Review Diff</span>
                  </button>
                )}
                {codeWorkspace.proposedCode && (
                  <button
                    type="button"
                    onClick={onDiscardPatch}
                    className="inline-flex items-center gap-1 text-slate-400 hover:text-rose-300 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
            </div>
            <textarea
              aria-label="Proposed patch code buffer"
              data-testid="code-proposed-textarea"
              data-no-swipe="true"
              value={codeWorkspace.proposedCode}
              onChange={(e) => onProposedCodeChange(e.target.value)}
              rows={10}
              spellCheck={false}
              placeholder="Stage an AI code block or edit a candidate patch here to review line diffs before applying..."
              className="w-full p-3 bg-slate-950 text-xs font-mono text-slate-100 leading-relaxed placeholder:text-slate-600 focus:outline-none resize-y min-h-[210px]"
            />
          </div>
        </div>
      )}

      {/* TAB 2: Unified Line Diff Review & Explicit Confirmation */}
      {activeTab === 'diff' && (
        <div
          data-testid="code-diff-panel"
          className="rounded-lg border border-slate-800 bg-slate-950/90 overflow-hidden"
        >
          <div className="px-3.5 py-2.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
              <span className="font-semibold text-slate-100">Patch Diff Preview</span>
              <span className="text-emerald-300 font-mono">+{diffSummary.added} added</span>
              <span className="text-rose-300 font-mono">-{diffSummary.removed} removed</span>
              <span className="text-slate-400 font-mono">{diffSummary.unchanged} unchanged</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="code-discard-patch-btn"
                disabled={!codeWorkspace.proposedCode}
                onClick={() => {
                  onDiscardPatch();
                  setActiveTab('editor');
                }}
                className="px-2.5 py-1.5 min-h-[32px] text-xs font-medium text-slate-300 bg-slate-950 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40"
              >
                Discard Patch
              </button>
              <button
                type="button"
                data-testid="code-apply-patch-btn"
                disabled={!hasPendingPatch}
                onClick={handleConfirmApplyPatch}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[32px] text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Confirm &amp; Apply Patch</span>
              </button>
            </div>
          </div>

          {!hasPendingPatch ? (
            <div className="p-6 text-center text-xs text-slate-400">
              Working Buffer and Proposed Patch currently match. Edit the Proposed Patch buffer or stage a code block from an AI response below to inspect line changes.
            </div>
          ) : (
            <div
              data-no-swipe="true"
              className="overflow-x-auto max-h-[360px] overflow-y-auto font-mono text-xs leading-6"
            >
              {diffSummary.lines.map((line, idx) => {
                const rowClass =
                  line.type === 'added'
                    ? 'bg-emerald-950/45 text-emerald-200'
                    : line.type === 'removed'
                      ? 'bg-rose-950/45 text-rose-200'
                      : 'text-slate-300';
                const marker = line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' ';
                return (
                  <div
                    key={idx}
                    data-testid={`code-diff-line-${line.type}`}
                    className={`flex items-start px-3 py-0.5 min-w-max ${rowClass}`}
                  >
                    <span className="w-8 shrink-0 text-right pr-2 text-slate-500 select-none tabular-nums">
                      {line.oldLineNo ?? ''}
                    </span>
                    <span className="w-8 shrink-0 text-right pr-2 text-slate-500 select-none tabular-nums">
                      {line.newLineNo ?? ''}
                    </span>
                    <span className="w-4 shrink-0 select-none font-bold">{marker}</span>
                    <span className="whitespace-pre">{line.text || ' '}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Saved Code Snippets */}
      {activeTab === 'snippets' && (
        <div className="space-y-2.5" data-testid="code-snippets-panel">
          {codeWorkspace.snippets.length === 0 ? (
            <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-6 text-center text-xs text-slate-400">
              No saved snippets yet. Write or load code in the Working Buffer and click Save Snippet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {codeWorkspace.snippets.map((snippet) => (
                <article
                  key={snippet.id}
                  data-testid={`code-snippet-card-${snippet.id}`}
                  className="rounded-lg border border-slate-800 bg-slate-950/85 p-3.5 flex flex-col justify-between gap-2.5 min-w-0"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h5 className="text-xs font-semibold text-slate-100 truncate">
                        {snippet.title}
                      </h5>
                      <span className="text-[11px] font-mono text-sky-300 shrink-0">
                        {snippet.language}
                      </span>
                    </div>
                    <pre className="rounded bg-slate-900/90 border border-slate-800 p-2 text-[11px] font-mono text-slate-300 overflow-hidden max-h-[84px] whitespace-pre-wrap break-all">
                      {snippet.code.slice(0, 240)}
                    </pre>
                  </div>

                  <div className="pt-2 border-t border-slate-900 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        data-testid={`code-snippet-load-${snippet.id}`}
                        onClick={() => {
                          onLoadSnippet(snippet);
                          setActiveTab('editor');
                        }}
                        className="text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
                      >
                        Load Buffer
                      </button>
                      <button
                        type="button"
                        data-testid={`code-snippet-chat-${snippet.id}`}
                        onClick={() => onSendSnippetToChat(snippet)}
                        className="inline-flex items-center gap-1 text-slate-300 hover:text-sky-200 cursor-pointer"
                      >
                        <MessageSquare className="w-3 h-3" aria-hidden="true" />
                        <span>Send to Chat</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      data-testid={`code-snippet-delete-${snippet.id}`}
                      aria-label={`Delete snippet ${snippet.title}`}
                      onClick={() => onDeleteSnippet(snippet.id)}
                      className="text-slate-400 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* AI Code Studio Responses */}
      {codeSubmissions.length > 0 && (
        <div className="space-y-3" data-testid="code-response-list">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <h4 className="font-semibold text-slate-200">
              Code Studio Runs ({codeSubmissions.length})
            </h4>
            {isGenerating && <span className="text-sky-300">Generating code...</span>}
          </div>

          {codeSubmissions.map((sub) => {
            const extracted = sub.responseText
              ? extractPrimaryCodeBlock(sub.responseText)
              : null;

            return (
              <article
                key={sub.id}
                data-testid="code-response-card"
                className="rounded-lg border border-slate-800 bg-slate-950/85 p-4 space-y-3 min-w-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
                  <span className="font-medium text-slate-200">
                    {sub.providerUsed ? sub.providerUsed.toUpperCase() : 'AI'} ·{' '}
                    {sub.modelUsed || sub.selectedModels[0]}
                  </span>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {extracted && (
                      <button
                        type="button"
                        data-testid={`code-stage-patch-${sub.id}`}
                        onClick={() => handleStageAiBlock(extracted.code)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-sky-200 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 rounded-md cursor-pointer"
                      >
                        <GitCompare className="w-3 h-3" aria-hidden="true" />
                        <span>Stage Block as Patch</span>
                      </button>
                    )}
                    <span>
                      {sub.status === 'streaming'
                        ? 'Streaming...'
                        : sub.status === 'error'
                          ? 'Provider error'
                          : `${sub.latencyMs ? `${sub.latencyMs} ms · ` : ''}${sub.createdAt}`}
                    </span>
                  </div>
                </div>

                {sub.responseText && (
                  <MarkdownMessage content={sub.responseText} testId="code-response-text" />
                )}

                {sub.status === 'error' && sub.errorMessage && (
                  <div className="rounded-md border border-rose-500/35 bg-rose-950/30 p-2.5 text-xs text-rose-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="break-words">{sub.errorMessage}</span>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
