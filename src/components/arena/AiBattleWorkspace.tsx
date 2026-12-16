import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  Copy,
  Eye,
  EyeOff,
  History,
  MessageSquare,
  RefreshCw,
  Scale,
  Swords,
  ThumbsDown,
  Trash2,
  Trophy,
} from 'lucide-react';
import type {
  ArenaBattleContender,
  ArenaBattleCriterion,
  ArenaBattleRun,
  ArenaBattleVoteType,
} from '../../types/arena';
import {
  ARENA_LANGUAGES,
  ARENA_OUTPUT_MODES,
  formatFileSize,
} from '../../utils/arenaComposer';
import {
  ADMIN_BATTLE_STARTERS,
  BATTLE_EVAL_CRITERIA,
  computeBattleStandings,
  deriveBattleTitle,
  getBattleContenderComparison,
  getContenderDisplayTitle,
} from '../../utils/arenaBattle';
import { MarkdownMessage } from './MarkdownMessage';

interface AiBattleWorkspaceProps {
  runs: ArenaBattleRun[];
  activeRun: ArenaBattleRun | null;
  blindMode: boolean;
  adminMode: boolean;
  isGenerating: boolean;
  selectedModelCount: number;
  onToggleBlindMode: () => void;
  onSelectRun: (runId: string) => void;
  onDeleteRun: (runId: string) => void;
  onNewBattle: () => void;
  onRevealIdentities: (runId: string) => void;
  onVote: (
    runId: string,
    vote: ArenaBattleVoteType,
    winnerContenderId?: string,
    criteria?: ArenaBattleCriterion[],
  ) => void;
  onUpdateCriteria: (runId: string, criteria: ArenaBattleCriterion[]) => void;
  onOpenRankings?: () => void;
  onRematch: (run: ArenaBattleRun) => void;
  onRetryContender: (runId: string, contenderId: string) => void;
  onContinueInChat: (prompt: string, contender: ArenaBattleContender) => void;
  onFillPrompt: (text: string) => void;
}

export function AiBattleWorkspace({
  runs,
  activeRun,
  blindMode,
  adminMode,
  isGenerating,
  selectedModelCount,
  onToggleBlindMode,
  onSelectRun,
  onDeleteRun,
  onNewBattle,
  onRevealIdentities,
  onVote,
  onUpdateCriteria,
  onOpenRankings,
  onRematch,
  onRetryContender,
  onContinueInChat,
  onFillPrompt,
}: AiBattleWorkspaceProps) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [draftCriteria, setDraftCriteria] = useState<ArenaBattleCriterion[]>(
    () => activeRun?.voteCriteria ?? [],
  );

  useEffect(() => {
    setDraftCriteria(activeRun?.voteCriteria ?? []);
  }, [activeRun?.id, activeRun?.voteCriteria]);

  const standings = useMemo(() => computeBattleStandings(runs), [runs]);
  const hasVotedRuns = useMemo(() => runs.some((r) => Boolean(r.vote)), [runs]);
  const comparison = useMemo(
    () => (activeRun ? getBattleContenderComparison(activeRun) : null),
    [activeRun],
  );

  const handleToggleCriterion = (criterionId: ArenaBattleCriterion) => {
    if (!activeRun) return;
    const next = draftCriteria.includes(criterionId)
      ? draftCriteria.filter((id) => id !== criterionId)
      : [...draftCriteria, criterionId];
    setDraftCriteria(next);
    if (activeRun.vote) {
      onUpdateCriteria(activeRun.id, next);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const activeTitle = activeRun ? deriveBattleTitle(activeRun.prompt) : 'New AI Battle';

  const outputLabel = activeRun
    ? ARENA_OUTPUT_MODES.find((o) => o.id === activeRun.outputMode)?.label ?? activeRun.outputMode
    : null;
  const langLabel = activeRun
    ? ARENA_LANGUAGES.find((l) => l.id === activeRun.language)?.label ?? activeRun.language
    : null;

  return (
    <div className="space-y-4 min-w-0" data-testid="ai-battle-workspace">
      {/* Battle Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800/80">
        <div className="flex items-center gap-2 min-w-0">
          <h2
            data-testid="battle-active-title"
            className="text-sm font-semibold text-slate-100 truncate max-w-[240px] sm:max-w-sm"
          >
            {activeTitle}
          </h2>
          <span className="text-xs text-slate-400 whitespace-nowrap tabular-nums">
            · {selectedModelCount} selected
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="battle-history-toggle"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-medium text-slate-200 bg-slate-950 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <History className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <span>Battles ({runs.length})</span>
          </button>

          <button
            type="button"
            data-testid="battle-blind-toggle"
            aria-pressed={blindMode}
            onClick={onToggleBlindMode}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-medium border rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              blindMode
                ? 'bg-sky-500/15 border-sky-400/45 text-sky-200'
                : 'bg-slate-950 border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {blindMode ? (
              <EyeOff className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            ) : (
              <Eye className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            )}
            <span>{blindMode ? 'Blind Mode: On' : 'Blind Mode: Off'}</span>
          </button>

          {activeRun && !activeRun.revealed && (
            <button
              type="button"
              data-testid="battle-reveal-btn"
              onClick={() => onRevealIdentities(activeRun.id)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-medium text-amber-200 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reveal Models</span>
            </button>
          )}

          <button
            type="button"
            data-testid="battle-new-btn"
            onClick={onNewBattle}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Swords className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New Battle</span>
          </button>
        </div>
      </div>

      {/* Saved Battles History Drawer */}
      {historyOpen && (
        <div
          data-testid="battle-history-drawer"
          className="rounded-lg border border-slate-800 bg-slate-950/90 p-3 space-y-2"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium text-slate-200">
              Saved Battles ({runs.length})
            </span>
            <span>Votes update app-local model standings</span>
          </div>

          {runs.length === 0 ? (
            <p className="text-xs text-slate-400 py-2">
              No battles yet. Pick 2 or more models in the composer below and queue your first battle.
            </p>
          ) : (
            <ul className="divide-y divide-slate-800/70 max-h-52 overflow-y-auto">
              {runs.map((run) => {
                const isCurrent = activeRun?.id === run.id;
                const winnerName =
                  run.vote === 'tie'
                    ? 'Tie'
                    : run.vote === 'both_bad'
                      ? 'Both Weak'
                      : run.winnerModelId
                        ? `Winner: ${run.winnerModelId.split(':')[1] || run.winnerModelId}`
                        : 'Not voted';
                return (
                  <li
                    key={run.id}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <button
                      type="button"
                      data-testid={`battle-history-item-${run.id}`}
                      onClick={() => {
                        onSelectRun(run.id);
                        setHistoryOpen(false);
                      }}
                      className={`flex-1 min-w-0 text-left px-2 py-1 rounded-md transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-sky-500/15 text-sky-200 font-semibold'
                          : 'text-slate-300 hover:bg-slate-900'
                      }`}
                    >
                      <span className="block truncate">{deriveBattleTitle(run.prompt)}</span>
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {run.contenders.length} models · {winnerName} · {run.createdAt}
                      </span>
                    </button>
                    <button
                      type="button"
                      data-testid={`battle-history-delete-${run.id}`}
                      aria-label={`Delete battle ${deriveBattleTitle(run.prompt)}`}
                      onClick={() => onDeleteRun(run.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-300 rounded-md cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Empty State vs Active Side-by-Side Battle */}
      {!activeRun ? (
        <div className="space-y-5">
          <div className="min-h-[200px] flex flex-col items-center justify-center text-center px-3 py-6 space-y-4">
            <div className="space-y-1.5">
              <Swords className="w-7 h-7 text-sky-400 mx-auto" aria-hidden="true" />
              <h3 className="text-sm sm:text-base font-semibold text-slate-100">
                {adminMode
                  ? 'Admin AI Battle — Side-by-Side Multi-Model Arena'
                  : 'AI Battle — Side-by-Side Comparison & Blind Evaluation'}
              </h3>
              <p className="text-xs text-slate-400 max-w-xl leading-relaxed">
                Select 2 or more models in the composer below and submit once to stream responses simultaneously. Turn on Blind Mode to hide model names until you cast a vote.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 max-w-2xl">
              {ADMIN_BATTLE_STARTERS.map((starter) => (
                <button
                  key={starter.id}
                  type="button"
                  data-testid={`battle-starter-${starter.id}`}
                  onClick={() => onFillPrompt(starter.prompt)}
                  className="px-3 py-1.5 min-h-[36px] rounded-lg border border-slate-700/80 bg-slate-950/80 hover:border-sky-400/50 hover:text-sky-200 text-xs text-slate-300 transition-colors cursor-pointer"
                >
                  {starter.label}
                </button>
              ))}
            </div>
          </div>

          {hasVotedRuns && standings.length > 0 && (
            <div
              data-testid="battle-standings-panel"
              className="rounded-lg border border-slate-800 bg-slate-950/75 p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <h4 className="font-semibold text-slate-200">Local Battle Standings</h4>
                  <span className="text-slate-400 tabular-nums">
                    · {runs.filter((r) => Boolean(r.vote)).length} voted battle(s)
                  </span>
                </div>
                {onOpenRankings && (
                  <button
                    type="button"
                    data-testid="battle-open-rankings-btn"
                    onClick={onOpenRankings}
                    className="inline-flex items-center gap-1.5 text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
                  >
                    <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Full Leaderboard</span>
                  </button>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 whitespace-nowrap">
                      <th className="py-1.5 pr-3 font-medium">Model</th>
                      <th className="py-1.5 px-2 font-medium text-right">Wins</th>
                      <th className="py-1.5 px-2 font-medium text-right">Ties</th>
                      <th className="py-1.5 px-2 font-medium text-right">Losses</th>
                      <th className="py-1.5 px-2 font-medium text-right">Win Rate</th>
                      <th className="py-1.5 pl-2 font-medium text-right">Avg Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900">
                    {standings.map((row) => (
                      <tr key={row.modelId} className="text-slate-200">
                        <td className="py-2 pr-3 font-medium">
                          {row.providerId.toUpperCase()} · {row.modelName}
                        </td>
                        <td className="py-2 px-2 text-right text-emerald-300">{row.wins}</td>
                        <td className="py-2 px-2 text-right text-slate-300">{row.ties}</td>
                        <td className="py-2 px-2 text-right text-slate-400">{row.losses}</td>
                        <td className="py-2 px-2 text-right text-sky-300">{row.winRatePct}%</td>
                        <td className="py-2 pl-2 text-right text-slate-400">
                          {row.avgLatencyMs > 0 ? `${row.avgLatencyMs} ms` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4 min-w-0">
          {/* Battle Prompt Context Banner */}
          <div
            data-testid="battle-prompt-summary"
            className="rounded-lg border border-slate-800 bg-slate-900/75 p-3.5 space-y-2 min-w-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
              <span className="font-semibold text-sky-300">
                Battle Prompt · {activeRun.contenders.length} Contenders
              </span>
              <span>
                {outputLabel} · {langLabel} · {activeRun.blindMode ? (activeRun.revealed ? 'Blind (Revealed)' : 'Blind (Hidden)') : 'Open Comparison'} · {activeRun.createdAt}
              </span>
            </div>
            <p className="text-sm text-slate-100 whitespace-pre-wrap break-words leading-relaxed">
              {activeRun.prompt}
            </p>
            {activeRun.attachments.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 tabular-nums">
                {activeRun.attachments.map((att, idx) => (
                  <span key={att.id}>
                    {idx > 0 ? '· ' : ''}
                    {att.name} ({formatFileSize(att.sizeBytes)})
                  </span>
                ))}
              </div>
            )}
          </div>

          {comparison && (
            <div
              data-testid="battle-comparison-strip"
              className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs text-slate-400 tabular-nums"
            >
              <span>
                Completed: {comparison.completedCount}/{comparison.totalContenders}
              </span>
              {comparison.fastestContenderId && comparison.fastestLatencyMs && (() => {
                const fastest = activeRun.contenders.find(
                  (c) => c.id === comparison.fastestContenderId,
                );
                if (!fastest) return null;
                const label = activeRun.revealed
                  ? fastest.providerId.toUpperCase()
                  : fastest.slotLabel;
                return (
                  <span>
                    · Fastest: {label} ({comparison.fastestLatencyMs} ms)
                  </span>
                );
              })()}
              {comparison.longestCharCount > 0 && (
                <span>· Max length: {comparison.longestCharCount} chars</span>
              )}
            </div>
          )}

          {/* Side-by-Side Contender Columns */}
          <div
            data-testid="battle-arena-grid"
            className={`grid gap-4 min-w-0 ${
              activeRun.contenders.length >= 3
                ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
                : 'grid-cols-1 lg:grid-cols-2'
            }`}
          >
            {activeRun.contenders.map((contender, idx) => {
              const isWinner =
                activeRun.vote === 'winner' && activeRun.winnerContenderId === contender.id;
              const displayTitle = getContenderDisplayTitle(contender, activeRun.revealed);

              return (
                <article
                  key={contender.id}
                  data-testid={`battle-contender-${idx}`}
                  data-contender-id={contender.id}
                  className={`rounded-lg border bg-slate-950/85 p-4 flex flex-col justify-between gap-3 min-w-0 ${
                    isWinner
                      ? 'border-emerald-400/60 bg-emerald-950/15'
                      : 'border-slate-800'
                  }`}
                >
                  <div className="space-y-3 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums border-b border-slate-800/80 pb-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          data-testid={`battle-contender-title-${idx}`}
                          className="font-semibold text-slate-100 break-words"
                        >
                          {displayTitle}
                        </span>
                        {isWinner && (
                          <span
                            data-testid={`battle-winner-label-${idx}`}
                            className="inline-flex items-center gap-1 text-emerald-300 font-semibold whitespace-nowrap"
                          >
                            <Award className="w-3.5 h-3.5" aria-hidden="true" />
                            Winner
                          </span>
                        )}
                      </div>
                      <span className="text-slate-400 whitespace-nowrap">
                        {contender.status === 'streaming'
                          ? 'Streaming live...'
                          : contender.status === 'stopped'
                            ? 'Stopped'
                            : contender.status === 'error'
                              ? 'Provider error'
                              : `${contender.latencyMs ? `${contender.latencyMs} ms` : 'Completed'}`}
                      </span>
                    </div>

                    {contender.responseText ? (
                      <MarkdownMessage
                        content={contender.responseText}
                        testId={`battle-contender-text-${idx}`}
                      />
                    ) : contender.status === 'streaming' ? (
                      <p className="text-xs text-sky-300 py-4">
                        Waiting for parallel response tokens...
                      </p>
                    ) : null}

                    {contender.status === 'error' && contender.errorMessage && (
                      <div
                        data-testid={`battle-contender-error-${idx}`}
                        className="rounded-md border border-rose-500/35 bg-rose-950/30 p-3 text-xs text-rose-200 space-y-2 min-w-0"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <AlertTriangle
                            className="w-4 h-4 text-rose-400 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1 break-words">
                            {contender.errorMessage}
                          </span>
                        </div>
                        <button
                          type="button"
                          data-testid={`battle-contender-retry-${idx}`}
                          disabled={isGenerating}
                          onClick={() => onRetryContender(activeRun.id, contender.id)}
                          className="px-2.5 py-1 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md cursor-pointer disabled:opacity-50"
                        >
                          Retry Contender
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Contender Action Footer */}
                  <div className="pt-2.5 border-t border-slate-900 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 tabular-nums">
                    <span>
                      {contender.usageTokens ? `~${contender.usageTokens} tokens` : contender.slotLabel}
                    </span>

                    <div className="flex flex-wrap items-center gap-2.5">
                      {contender.responseText && (
                        <>
                          <button
                            type="button"
                            data-testid={`battle-copy-btn-${idx}`}
                            onClick={() => void handleCopy(contender.id, contender.responseText)}
                            className="inline-flex items-center gap-1 text-slate-300 hover:text-sky-300 cursor-pointer"
                          >
                            {copiedId === contender.id ? (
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

                          <button
                            type="button"
                            data-testid={`battle-continue-chat-${idx}`}
                            disabled={isGenerating}
                            onClick={() => onContinueInChat(activeRun.prompt, contender)}
                            className="inline-flex items-center gap-1 text-slate-300 hover:text-sky-300 cursor-pointer disabled:opacity-40"
                          >
                            <MessageSquare className="w-3 h-3" aria-hidden="true" />
                            <span>Continue in Chat</span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        data-testid={`battle-vote-contender-${idx}`}
                        disabled={isGenerating}
                        onClick={() => onVote(activeRun.id, 'winner', contender.id, draftCriteria)}
                        className={`inline-flex items-center gap-1 font-medium cursor-pointer disabled:opacity-40 ${
                          isWinner ? 'text-emerald-300' : 'text-sky-400 hover:text-sky-300'
                        }`}
                      >
                        <Award className="w-3 h-3" aria-hidden="true" />
                        <span>{isWinner ? 'Voted Winner' : 'Pick Winner'}</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Judgment & Rematch Bar */}
          <div
            data-testid="battle-judgment-bar"
            className="rounded-lg border border-slate-800 bg-slate-900/65 p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-400 mr-1">
                Criteria (optional):
              </span>
              {BATTLE_EVAL_CRITERIA.map((criterion) => {
                const selected = draftCriteria.includes(criterion.id);
                return (
                  <button
                    key={criterion.id}
                    type="button"
                    data-testid={`battle-criterion-${criterion.id}`}
                    aria-pressed={selected}
                    disabled={isGenerating}
                    onClick={() => handleToggleCriterion(criterion.id)}
                    className={`px-2.5 py-1 min-h-[28px] text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                      selected
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    {criterion.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/70">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-300 mr-1">Judge Result:</span>
                {activeRun.contenders.map((contender, idx) => {
                  const isWinner =
                    activeRun.vote === 'winner' && activeRun.winnerContenderId === contender.id;
                  const shortTitle = activeRun.revealed
                    ? `${contender.providerId.toUpperCase()} Wins`
                    : `${contender.slotLabel} Wins`;
                  return (
                    <button
                      key={contender.id}
                      type="button"
                      data-testid={`battle-judge-winner-${idx}`}
                      disabled={isGenerating}
                      onClick={() => onVote(activeRun.id, 'winner', contender.id, draftCriteria)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                        isWinner
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                          : 'bg-slate-950 border-slate-700 text-slate-200 hover:border-sky-400/50 hover:text-sky-200'
                      }`}
                    >
                      <Award className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{shortTitle}</span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  data-testid="battle-judge-tie"
                  disabled={isGenerating}
                  onClick={() => onVote(activeRun.id, 'tie', undefined, draftCriteria)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                    activeRun.vote === 'tie'
                      ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                      : 'bg-slate-950 border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Scale className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tie</span>
                </button>

                <button
                  type="button"
                  data-testid="battle-judge-both-bad"
                  disabled={isGenerating}
                  onClick={() => onVote(activeRun.id, 'both_bad', undefined, draftCriteria)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                    activeRun.vote === 'both_bad'
                      ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                      : 'bg-slate-950 border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <ThumbsDown className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Both Weak</span>
                </button>
              </div>

              <button
                type="button"
                data-testid="battle-rematch-btn"
                disabled={isGenerating}
                onClick={() => onRematch(activeRun)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-medium text-slate-200 bg-slate-950 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40"
              >
                <RefreshCw className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                <span>Rematch</span>
              </button>
            </div>
          </div>

          {activeRun.vote && (
            <div
              data-testid="battle-vote-summary"
              role="status"
              className="text-xs text-slate-300 px-1 flex flex-wrap items-center gap-2"
            >
              <span className="font-semibold text-emerald-300">Vote recorded:</span>
              <span>
                {activeRun.vote === 'tie'
                  ? 'Tie — models rated evenly.'
                  : activeRun.vote === 'both_bad'
                    ? 'Both Weak — neither response selected.'
                    : `Winner: ${activeRun.winnerModelId || 'Selected contender'}.`}
              </span>
              {activeRun.voteCriteria && activeRun.voteCriteria.length > 0 && (
                <span className="text-sky-300">
                  · Criteria:{' '}
                  {activeRun.voteCriteria
                    .map(
                      (id) =>
                        BATTLE_EVAL_CRITERIA.find((c) => c.id === id)?.label ?? id,
                    )
                    .join(', ')}
                </span>
              )}
              {activeRun.blindMode && (
                <span className="text-slate-400">· Blind identities revealed.</span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
