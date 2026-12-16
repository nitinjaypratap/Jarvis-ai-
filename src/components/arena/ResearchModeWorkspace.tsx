import { useState } from 'react';
import {
  AlertTriangle,
  Download,
  ExternalLink,
  FileSearch,
  MessageSquare,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  ArenaProviderId,
  ArenaQueuedSubmission,
  ArenaResearchCitationPolicy,
  ArenaResearchDepth,
  ArenaResearchSource,
} from '../../types/arena';
import {
  RESEARCH_STARTERS,
  assessResearchGrounding,
} from '../../utils/arenaResearchAndArchive';
import { isSafeHttpUrl } from '../../utils/markdownBlocks';
import { MarkdownMessage } from './MarkdownMessage';

interface ResearchModeWorkspaceProps {
  sources: ArenaResearchSource[];
  submissions: ArenaQueuedSubmission[];
  depth: ArenaResearchDepth;
  citationPolicy: ArenaResearchCitationPolicy;
  adminMode: boolean;
  onAddSource: (source: Omit<ArenaResearchSource, 'id'>) => void;
  onRemoveSource: (id: string) => void;
  onDepthChange: (depth: ArenaResearchDepth) => void;
  onPolicyChange: (policy: ArenaResearchCitationPolicy) => void;
  onFillPrompt: (
    prompt: string,
    depth?: ArenaResearchDepth,
    policy?: ArenaResearchCitationPolicy,
  ) => void;
  onContinueInChat: (
    prompt: string,
    responseText: string,
    modelUsed?: string,
    providerId?: ArenaProviderId,
  ) => void;
}

const DEPTH_OPTIONS: Array<{ id: ArenaResearchDepth; label: string }> = [
  { id: 'quick_brief', label: 'Quick Brief' },
  { id: 'deep_synthesis', label: 'Deep Synthesis' },
  { id: 'fact_check', label: 'Fact-Check Matrix' },
];

const POLICY_OPTIONS: Array<{ id: ArenaResearchCitationPolicy; label: string }> = [
  { id: 'strict_sources', label: 'Strict Sources Only' },
  { id: 'open_with_flags', label: 'Open + Unverified Flags' },
];

export function ResearchModeWorkspace({
  sources,
  submissions,
  depth,
  citationPolicy,
  adminMode,
  onAddSource,
  onRemoveSource,
  onDepthChange,
  onPolicyChange,
  onFillPrompt,
  onContinueInChat,
}: ResearchModeWorkspaceProps) {
  const [sourceTitle, setSourceTitle] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceExcerpt, setSourceExcerpt] = useState('');
  const [sourceError, setSourceError] = useState<string | null>(null);

  const handleCreateSource = () => {
    const cleanTitle = sourceTitle.trim();
    const cleanUrl = sourceUrl.trim();
    const cleanExcerpt = sourceExcerpt.trim();

    if (!cleanTitle || !cleanExcerpt) {
      setSourceError('Provide both a source title and excerpt so citations stay verifiable.');
      return;
    }
    if (cleanUrl && !isSafeHttpUrl(cleanUrl)) {
      setSourceError('Source URL must start with http:// or https://.');
      return;
    }

    setSourceError(null);
    onAddSource({
      title: cleanTitle,
      url: cleanUrl || undefined,
      excerpt: cleanExcerpt,
    });
    setSourceTitle('');
    setSourceUrl('');
    setSourceExcerpt('');
  };

  const handleExportMarkdown = (promptText: string, responseText: string) => {
    const doc = `# JARVIS Research Synthesis\n\n## Query\n${promptText}\n\n## Findings\n${responseText}\n`;
    const blob = new Blob([doc], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'jarvis_research_report.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 min-w-0" data-testid="research-mode-workspace">
      {/* Honest Citation Grounding Banner */}
      <div
        data-testid="research-honesty-banner"
        className="rounded-lg border border-slate-800 bg-slate-950/85 p-3.5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
            <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
            <span>
              {adminMode ? 'Admin Research Mode · Citation Honesty Guard' : 'Research Mode · Source-Cited Synthesis'}
            </span>
          </div>
          <span className="text-[11px] text-slate-400 tabular-nums">
            {sources.length} verified source{sources.length === 1 ? '' : 's'} attached
          </span>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          {sources.length > 0
            ? 'Attached operator excerpts are injected into the prompt with explicit [S1..Sn] citation rules. Any model claim outside your sources is marked honestly.'
            : 'No live web search engine is attached. Without operator sources below, the model explicitly flags responses as unverified recall and never fabricates citations.'}
        </p>

        {/* Depth & Citation Policy Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-slate-400">Research Depth</span>
            <div className="flex flex-wrap gap-1.5">
              {DEPTH_OPTIONS.map((opt) => {
                const active = depth === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`research-depth-${opt.id}`}
                    aria-pressed={active}
                    onClick={() => onDepthChange(opt.id)}
                    className={`px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                        : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-slate-400">Citation Policy</span>
            <div className="flex flex-wrap gap-1.5">
              {POLICY_OPTIONS.map((opt) => {
                const active = citationPolicy === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`research-policy-${opt.id}`}
                    aria-pressed={active}
                    onClick={() => onPolicyChange(opt.id)}
                    className={`px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                        : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Add Verified Source Context */}
      <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-200">
            Verified Source Context (Optional)
          </span>
          <button
            type="button"
            data-testid="research-add-source-btn"
            onClick={handleCreateSource}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[30px] text-xs font-medium text-sky-200 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 rounded-md cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Attach Source</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            data-testid="research-source-title-input"
            aria-label="Source title"
            value={sourceTitle}
            onChange={(e) => setSourceTitle(e.target.value)}
            placeholder="Source title (e.g., Q4 Architecture RFC)"
            className="w-full min-h-[34px] rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
          <input
            type="url"
            data-testid="research-source-url-input"
            aria-label="Source URL optional"
            value={sourceUrl}
            onChange={(e) => setSourceUrl(e.target.value)}
            placeholder="Optional https://... reference URL"
            className="w-full min-h-[34px] rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
        </div>

        <textarea
          rows={2}
          data-no-swipe="true"
          data-testid="research-source-excerpt-input"
          aria-label="Source excerpt or notes"
          value={sourceExcerpt}
          onChange={(e) => setSourceExcerpt(e.target.value)}
          placeholder="Paste verified excerpt, metrics, or notes to ground the synthesis..."
          className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400 resize-y"
        />

        {sourceError && (
          <p role="alert" className="text-xs text-rose-300">
            {sourceError}
          </p>
        )}

        {sources.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
            {sources.map((src, idx) => (
              <div
                key={src.id}
                data-testid={`research-source-card-${src.id}`}
                className="rounded-lg border border-slate-800 bg-slate-950/90 p-2.5 space-y-1.5 min-w-0"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      <span className="text-sky-400 font-mono mr-1.5">[S{idx + 1}]</span>
                      {src.title}
                    </div>
                    {src.url && isSafeHttpUrl(src.url) && (
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-sky-400 hover:text-sky-300 truncate max-w-full"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{src.url}</span>
                      </a>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove source ${src.title}`}
                    onClick={() => onRemoveSource(src.id)}
                    className="p-1 text-slate-500 hover:text-rose-300 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
                <p className="text-[11px] text-slate-400 line-clamp-2 break-words">{src.excerpt}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Research Starters */}
      {submissions.length === 0 && (
        <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 px-3.5 py-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs text-slate-300 font-medium">
            <FileSearch className="w-4 h-4 text-sky-400" aria-hidden="true" />
            <span>Research Synthesis Starters</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {RESEARCH_STARTERS.map((starter) => (
              <button
                key={starter.id}
                type="button"
                data-testid={`research-starter-${starter.id}`}
                onClick={() => onFillPrompt(starter.prompt, starter.depth, starter.policy)}
                className="px-3 py-1.5 min-h-[32px] rounded-lg border border-slate-700/80 bg-slate-900/90 hover:border-sky-400/50 hover:text-sky-200 text-xs text-slate-300 transition-colors cursor-pointer"
              >
                {starter.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Research Outputs */}
      {submissions.length > 0 && (
        <div className="space-y-3" data-testid="research-response-list">
          <h4 className="text-xs font-semibold text-slate-200">
            Research Briefs ({submissions.length})
          </h4>
          {submissions.map((sub) => {
            const grounding = assessResearchGrounding(sub.responseText || '', sources.length);
            return (
              <article
                key={sub.id}
                data-testid="research-response-card"
                className="rounded-lg border border-slate-800 bg-slate-950/85 p-4 space-y-3 min-w-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
                  <span className="font-medium text-slate-200">
                    {sub.providerUsed ? sub.providerUsed.toUpperCase() : 'RESEARCH'} ·{' '}
                    {sub.modelUsed || sub.selectedModels[0]}
                  </span>
                  <span>
                    {sub.status === 'streaming'
                      ? 'Synthesizing...'
                      : sub.status === 'error'
                        ? 'Provider error'
                        : `${sub.latencyMs ? `${sub.latencyMs} ms · ` : ''}${sub.createdAt}`}
                  </span>
                </div>

                {sub.responseText && (
                  <>
                    <div className="rounded-md border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-[11px] text-slate-300">
                      {grounding.label}
                    </div>
                    <MarkdownMessage content={sub.responseText} testId="research-response-text" />
                    <div className="pt-2 border-t border-slate-900 flex flex-wrap items-center gap-3 text-xs">
                      <button
                        type="button"
                        onClick={() => handleExportMarkdown(sub.prompt, sub.responseText || '')}
                        className="inline-flex items-center gap-1 text-slate-300 hover:text-sky-300 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Export .md</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onContinueInChat(
                            sub.prompt,
                            sub.responseText || '',
                            sub.modelUsed,
                            sub.providerUsed,
                          )
                        }
                        className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Continue in Chat</span>
                      </button>
                    </div>
                  </>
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
