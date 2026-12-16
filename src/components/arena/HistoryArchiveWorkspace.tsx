import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Download,
  History,
  Search,
  Send,
} from 'lucide-react';
import type {
  ArenaArchiveCategory,
  ArenaBattleRun,
  ArenaChatSession,
  ArenaCodeSnippet,
  ArenaImageAsset,
  ArenaPromptStudioTemplate,
  ArenaQueuedSubmission,
  ArenaVideoShot,
} from '../../types/arena';
import { buildUnifiedArchiveEntries } from '../../utils/arenaResearchAndArchive';

interface HistoryArchiveWorkspaceProps {
  chatSessions: ArenaChatSession[];
  battleRuns: ArenaBattleRun[];
  imageAssets: ArenaImageAsset[];
  codeSnippets: ArenaCodeSnippet[];
  videoShots: ArenaVideoShot[];
  promptTemplates: ArenaPromptStudioTemplate[];
  submissions: ArenaQueuedSubmission[];
  onNavigateToRecord: (
    category: Exclude<ArenaArchiveCategory, 'all'>,
    sourceId: string,
  ) => void;
  onLoadTextIntoComposer: (text: string) => void;
}

const FILTER_CATEGORIES: Array<{ id: ArenaArchiveCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'chat', label: 'Chats' },
  { id: 'battle', label: 'Battles' },
  { id: 'image', label: 'Images' },
  { id: 'code', label: 'Code' },
  { id: 'video', label: 'Video' },
  { id: 'prompt', label: 'Prompts & Runs' },
];

export function HistoryArchiveWorkspace({
  chatSessions,
  battleRuns,
  imageAssets,
  codeSnippets,
  videoShots,
  promptTemplates,
  submissions,
  onNavigateToRecord,
  onLoadTextIntoComposer,
}: HistoryArchiveWorkspaceProps) {
  const [category, setCategory] = useState<ArenaArchiveCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const allEntries = useMemo(
    () =>
      buildUnifiedArchiveEntries({
        chatSessions,
        battleRuns,
        imageAssets,
        codeSnippets,
        videoShots,
        promptTemplates,
        submissions,
      }),
    [
      battleRuns,
      chatSessions,
      codeSnippets,
      imageAssets,
      promptTemplates,
      submissions,
      videoShots,
    ],
  );

  const filteredEntries = useMemo(
    () =>
      buildUnifiedArchiveEntries({
        chatSessions,
        battleRuns,
        imageAssets,
        codeSnippets,
        videoShots,
        promptTemplates,
        submissions,
        category,
        searchQuery,
      }),
    [
      battleRuns,
      category,
      chatSessions,
      codeSnippets,
      imageAssets,
      promptTemplates,
      searchQuery,
      submissions,
      videoShots,
    ],
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<ArenaArchiveCategory, number> = {
      all: allEntries.length,
      chat: 0,
      battle: 0,
      image: 0,
      code: 0,
      video: 0,
      prompt: 0,
    };
    for (const e of allEntries) {
      counts[e.category] += 1;
    }
    return counts;
  }, [allEntries]);

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      totalRecords: allEntries.length,
      entries: filteredEntries.map(({ thumbnailUrl: _thumb, ...rest }) => rest),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'jarvis_arena_archive.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 min-w-0" data-testid="history-archive-workspace">
      {/* Header Controls: Search + Export */}
      <div className="rounded-lg border border-slate-800 bg-slate-950/85 p-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              data-testid="history-search-input"
              aria-label="Search unified archive"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search across chats, battles, images, code, video shots, and templates..."
              className="w-full min-h-[36px] rounded-lg border border-slate-800 bg-slate-900 pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>

          <button
            type="button"
            data-testid="history-export-json-btn"
            onClick={handleExportJson}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>Export Archive JSON</span>
          </button>
        </div>

        {/* Category Filters */}
        <div className="flex flex-wrap gap-1.5">
          {FILTER_CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                data-testid={`history-filter-${cat.id}`}
                aria-pressed={active}
                onClick={() => setCategory(cat.id)}
                className={`px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                  active
                    ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                    : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                {cat.label} ({categoryCounts[cat.id]})
              </button>
            );
          })}
        </div>
      </div>

      {/* Unified Entries Feed */}
      {filteredEntries.length === 0 ? (
        <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 py-10 px-4 text-center space-y-2">
          <History className="w-6 h-6 text-slate-500 mx-auto" aria-hidden="true" />
          <p className="text-xs font-medium text-slate-300">No matching archive records</p>
          <p className="text-[11px] text-slate-500">
            Try clearing your search query or switching to All categories.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="history-entry-list">
          {filteredEntries.map((entry, idx) => (
            <article
              key={entry.id}
              data-testid={`history-entry-card-${idx}`}
              className="rounded-lg border border-slate-800 bg-slate-950/85 p-3.5 flex flex-col justify-between gap-3 min-w-0"
            >
              <div className="flex items-start gap-3 min-w-0">
                {entry.thumbnailUrl && (
                  <img
                    src={entry.thumbnailUrl}
                    alt={entry.title}
                    className="w-14 h-14 rounded-md object-cover border border-slate-800 shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 tabular-nums">
                    <span className="uppercase font-mono text-sky-300">{entry.category}</span>
                    <span className="truncate">{entry.timestamp}</span>
                  </div>
                  <h4 className="text-xs font-semibold text-slate-100 truncate">{entry.title}</h4>
                  <p className="text-[11px] text-slate-400 truncate">{entry.subtitle}</p>
                  {entry.previewText && (
                    <p className="text-xs text-slate-300/90 line-clamp-2 break-words pt-0.5">
                      {entry.previewText}
                    </p>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-900 flex flex-wrap items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  data-testid={`history-open-${idx}`}
                  onClick={() => onNavigateToRecord(entry.category, entry.sourceId)}
                  className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open Studio</span>
                </button>

                {entry.previewText && entry.category !== 'image' && (
                  <button
                    type="button"
                    onClick={() => onLoadTextIntoComposer(entry.previewText || entry.title)}
                    className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    <Send className="w-3 h-3" aria-hidden="true" />
                    <span>Load in Composer</span>
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
