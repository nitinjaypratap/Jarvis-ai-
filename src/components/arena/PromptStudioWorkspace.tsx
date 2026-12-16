import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Pin,
  Play,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import type {
  ArenaPromptConstraintFormat,
  ArenaPromptStudioTemplate,
  ArenaQueuedSubmission,
} from '../../types/arena';
import {
  PROMPT_CONSTRAINT_FORMATS,
  buildPromptStudioInstruction,
  extractPromptVariables,
  renderTemplateWithVariables,
} from '../../utils/arenaResearchAndArchive';
import { MarkdownMessage } from './MarkdownMessage';

interface PromptStudioWorkspaceProps {
  templates: ArenaPromptStudioTemplate[];
  submissions: ArenaQueuedSubmission[];
  adminMode: boolean;
  isGenerating: boolean;
  onSaveTemplate: (
    template: Omit<ArenaPromptStudioTemplate, 'id' | 'createdAt'> & { id?: string },
  ) => string;
  onTogglePinTemplate: (id: string) => void;
  onDeleteTemplate: (id: string) => void;
  onLoadIntoComposer: (compiledPrompt: string) => void;
  onRunPromptTest: (compiledPrompt: string) => void;
}

const CATEGORIES: Array<{ id: ArenaPromptStudioTemplate['category']; label: string }> = [
  { id: 'architecture', label: 'Architecture' },
  { id: 'coding', label: 'Coding' },
  { id: 'research', label: 'Research' },
  { id: 'multilingual', label: 'Multilingual' },
  { id: 'custom', label: 'Custom' },
];

export function PromptStudioWorkspace({
  templates,
  submissions,
  adminMode,
  isGenerating,
  onSaveTemplate,
  onTogglePinTemplate,
  onDeleteTemplate,
  onLoadIntoComposer,
  onRunPromptTest,
}: PromptStudioWorkspaceProps) {
  const sortedTemplates = useMemo(
    () =>
      [...templates].sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return 0;
      }),
    [templates],
  );

  const initial = sortedTemplates[0];
  const [selectedId, setSelectedId] = useState<string | undefined>(initial?.id);
  const [title, setTitle] = useState(initial?.title || 'Custom Prompt Template');
  const [category, setCategory] = useState<ArenaPromptStudioTemplate['category']>(
    initial?.category || 'custom',
  );
  const [outputFormat, setOutputFormat] = useState<ArenaPromptConstraintFormat>(
    initial?.outputFormat || 'markdown',
  );
  const [systemConstraint, setSystemConstraint] = useState(initial?.systemConstraint || '');
  const [templateBody, setTemplateBody] = useState(
    initial?.templateBody || 'Analyze {{topic}} for {{audience}} with clear next steps.',
  );
  const [varValues, setVarValues] = useState<Record<string, string>>({});
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const variables = useMemo(() => extractPromptVariables(templateBody), [templateBody]);
  const renderedBody = useMemo(
    () => renderTemplateWithVariables(templateBody, varValues),
    [templateBody, varValues],
  );
  const compiledInstruction = useMemo(
    () =>
      buildPromptStudioInstruction({
        renderedBody,
        systemConstraint,
        outputFormat,
      }),
    [outputFormat, renderedBody, systemConstraint],
  );

  const handleSelectTemplate = (tpl: ArenaPromptStudioTemplate) => {
    setSelectedId(tpl.id);
    setTitle(tpl.title);
    setCategory(tpl.category);
    setOutputFormat(tpl.outputFormat);
    setSystemConstraint(tpl.systemConstraint);
    setTemplateBody(tpl.templateBody);
  };

  const handleNewBlank = () => {
    setSelectedId(undefined);
    setTitle('New Custom Prompt');
    setCategory('custom');
    setOutputFormat('markdown');
    setSystemConstraint('Be concise, precise, and state assumptions explicitly.');
    setTemplateBody('Solve {{task}} under {{constraint}} and verify edge cases.');
    setVarValues({});
  };

  const handleSave = () => {
    const cleanTitle = title.trim() || 'Untitled Template';
    const nextId = onSaveTemplate({
      id: selectedId,
      title: cleanTitle,
      category,
      systemConstraint: systemConstraint.trim(),
      templateBody: templateBody.trim(),
      outputFormat,
      pinned: templates.find((t) => t.id === selectedId)?.pinned ?? false,
    });
    setSelectedId(nextId);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1600);
  };

  const handleCopyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="space-y-4 min-w-0" data-testid="prompt-studio-workspace">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-w-0">
        {/* Template Library Column */}
        <div className="lg:col-span-4 rounded-lg border border-slate-800 bg-slate-950/80 p-3 space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Wand2 className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span>Template Library ({sortedTemplates.length})</span>
            </div>
            <button
              type="button"
              data-testid="prompt-new-template-btn"
              onClick={handleNewBlank}
              className="inline-flex items-center gap-1 px-2 py-1 min-h-[30px] text-[11px] font-medium text-sky-200 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 rounded-md cursor-pointer"
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
              <span>New</span>
            </button>
          </div>

          <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-0.5">
            {sortedTemplates.map((tpl) => {
              const active = tpl.id === selectedId;
              return (
                <div
                  key={tpl.id}
                  className={`rounded-lg border p-2.5 transition-colors ${
                    active
                      ? 'border-sky-400/50 bg-sky-500/10'
                      : 'border-slate-800/90 bg-slate-900/50 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      data-testid={`prompt-template-${tpl.id}`}
                      onClick={() => handleSelectTemplate(tpl)}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {tpl.title}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                        {tpl.category} · {tpl.outputFormat}
                        {tpl.isBuiltin ? ' · Built-in' : ' · Custom'}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={tpl.pinned ? `Unpin ${tpl.title}` : `Pin ${tpl.title}`}
                        onClick={() => onTogglePinTemplate(tpl.id)}
                        className={`p-1 rounded cursor-pointer ${
                          tpl.pinned
                            ? 'text-amber-300 bg-amber-500/15'
                            : 'text-slate-500 hover:text-slate-200'
                        }`}
                      >
                        <Pin className="w-3 h-3" aria-hidden="true" />
                      </button>
                      {!tpl.isBuiltin && (
                        <button
                          type="button"
                          aria-label={`Delete ${tpl.title}`}
                          onClick={() => {
                            onDeleteTemplate(tpl.id);
                            if (selectedId === tpl.id) {
                              const fallback = sortedTemplates.find((t) => t.id !== tpl.id);
                              if (fallback) handleSelectTemplate(fallback);
                              else handleNewBlank();
                            }
                          }}
                          className="p-1 text-slate-500 hover:text-rose-300 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Prompt Builder & Variable Engine */}
        <div className="lg:col-span-8 rounded-lg border border-slate-800 bg-slate-950/80 p-3.5 space-y-3.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-100">
              {adminMode ? 'Admin Prompt Engineering Studio' : 'Prompt Template Builder'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="prompt-save-btn"
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[32px] text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
              >
                {savedNotice ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    <span className="text-emerald-300">Saved</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                    <span>Save Template</span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="prompt-load-composer-btn"
                onClick={() => onLoadIntoComposer(compiledInstruction)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[32px] text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
              >
                <Send className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                <span>Load in Composer</span>
              </button>

              <button
                type="button"
                data-testid="prompt-run-test-btn"
                disabled={isGenerating || !templateBody.trim()}
                onClick={() => onRunPromptTest(compiledInstruction)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[32px] text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isGenerating ? 'Running...' : 'Run Test'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="block space-y-1 sm:col-span-1">
              <span className="block text-[11px] font-medium text-slate-400">Title</span>
              <input
                type="text"
                data-testid="prompt-title-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full min-h-[34px] rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs text-slate-100 focus:outline-none focus:border-sky-400"
              />
            </label>

            <label className="block space-y-1">
              <span className="block text-[11px] font-medium text-slate-400">Category</span>
              <select
                data-testid="prompt-category-select"
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as ArenaPromptStudioTemplate['category'])
                }
                className="w-full min-h-[34px] rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-sky-400 cursor-pointer"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="block text-[11px] font-medium text-slate-400">Output Format</span>
              <select
                data-testid="prompt-format-select"
                value={outputFormat}
                onChange={(e) =>
                  setOutputFormat(e.target.value as ArenaPromptConstraintFormat)
                }
                className="w-full min-h-[34px] rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-sky-400 cursor-pointer"
              >
                {PROMPT_CONSTRAINT_FORMATS.map((fmt) => (
                  <option key={fmt.id} value={fmt.id}>
                    {fmt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="block text-[11px] font-medium text-slate-400">
              System Constraints
            </span>
            <input
              type="text"
              data-testid="prompt-system-input"
              value={systemConstraint}
              onChange={(e) => setSystemConstraint(e.target.value)}
              placeholder="Define guardrails, tone, or verification rules..."
              className="w-full min-h-[34px] rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </label>

          <label className="block space-y-1">
            <span className="block text-[11px] font-medium text-slate-400">
              Template Body (use {'{{variable}}'} placeholders)
            </span>
            <textarea
              rows={3}
              data-no-swipe="true"
              data-testid="prompt-body-textarea"
              value={templateBody}
              onChange={(e) => setTemplateBody(e.target.value)}
              className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400 resize-y font-mono"
            />
          </label>

          {/* Dynamic Variable Substitution Inputs */}
          {variables.length > 0 && (
            <div
              data-testid="prompt-variables-grid"
              className="rounded-lg border border-slate-800/90 bg-slate-900/50 p-3 space-y-2"
            >
              <span className="block text-[11px] font-semibold text-sky-300">
                Template Variables ({variables.length})
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {variables.map((v) => (
                  <label key={v} className="block space-y-1">
                    <span className="block text-[11px] font-mono text-slate-400">
                      {`{{${v}}}`}
                    </span>
                    <input
                      type="text"
                      data-testid={`prompt-var-${v}`}
                      value={varValues[v] ?? ''}
                      onChange={(e) =>
                        setVarValues((prev) => ({ ...prev, [v]: e.target.value }))
                      }
                      placeholder={`Value for ${v}...`}
                      className="w-full min-h-[32px] rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-400"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Compiled Preview */}
          <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="font-medium text-slate-300">Live Compiled Prompt Preview</span>
              <button
                type="button"
                onClick={() => void handleCopyText('preview', compiledInstruction)}
                className="inline-flex items-center gap-1 hover:text-sky-300 cursor-pointer"
              >
                {copiedId === 'preview' ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                    <span className="text-emerald-300">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" aria-hidden="true" />
                    <span>Copy Compiled</span>
                  </>
                )}
              </button>
            </div>
            <pre
              data-testid="prompt-compiled-preview"
              className="text-xs text-slate-200 whitespace-pre-wrap break-words font-mono bg-slate-950/90 border border-slate-800/80 rounded-md p-2.5 max-h-[160px] overflow-y-auto"
            >
              {compiledInstruction}
            </pre>
          </div>
        </div>
      </div>

      {/* Prompt Studio Test Run Outputs */}
      {submissions.length > 0 && (
        <div className="space-y-3" data-testid="prompt-response-list">
          <h4 className="text-xs font-semibold text-slate-200">
            Prompt Test Runs ({submissions.length})
          </h4>
          {submissions.map((sub) => (
            <article
              key={sub.id}
              data-testid="prompt-response-card"
              className="rounded-lg border border-slate-800 bg-slate-950/85 p-4 space-y-3 min-w-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
                <span className="font-medium text-slate-200">
                  {sub.providerUsed ? sub.providerUsed.toUpperCase() : 'PROMPT TEST'} ·{' '}
                  {sub.modelUsed || sub.selectedModels[0]}
                </span>
                <span>
                  {sub.status === 'streaming'
                    ? 'Streaming...'
                    : sub.status === 'error'
                      ? 'Provider error'
                      : `${sub.latencyMs ? `${sub.latencyMs} ms · ` : ''}${sub.createdAt}`}
                </span>
              </div>

              {sub.responseText && (
                <MarkdownMessage content={sub.responseText} testId="prompt-response-text" />
              )}

              {sub.status === 'error' && sub.errorMessage && (
                <div className="rounded-md border border-rose-500/35 bg-rose-950/30 p-2.5 text-xs text-rose-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="break-words">{sub.errorMessage}</span>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
