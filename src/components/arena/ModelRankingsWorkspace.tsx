import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  EyeOff,
  Search,
  Swords,
  Trash2,
  Trophy,
} from 'lucide-react';
import type { ArenaBattleRun } from '../../types/arena';
import { BATTLE_EVAL_CRITERIA, deriveBattleTitle } from '../../utils/arenaBattle';
import { computeAppLocalRankings, type RankingsSortKey } from '../../utils/arenaRankings';

interface ModelRankingsWorkspaceProps {
  runs: ArenaBattleRun[];
  onOpenBattle: () => void;
  onSelectBattleRun: (runId: string) => void;
  onClearAllBattles: () => void;
}

const CRITERION_LABELS = new Map(BATTLE_EVAL_CRITERIA.map((c) => [c.id, c.label]));

export function ModelRankingsWorkspace({
  runs,
  onOpenBattle,
  onSelectBattleRun,
  onClearAllBattles,
}: ModelRankingsWorkspaceProps) {
  const [blindOnly, setBlindOnly] = useState(false);
  const [sortBy, setSortBy] = useState<RankingsSortKey>('elo');
  const [search, setSearch] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const { summary, rows, recentVotedRuns } = useMemo(
    () =>
      computeAppLocalRankings(runs, {
        blindOnly,
        sortBy,
        search,
      }),
    [runs, blindOnly, sortBy, search],
  );

  return (
    <div className="space-y-4 min-w-0" data-testid="model-rankings-workspace">
      {/* Top Metric Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3">
          <div className="text-[11px] font-medium text-slate-400">Total Battles</div>
          <div
            data-testid="rankings-metric-total"
            className="text-lg font-bold text-slate-100 tabular-nums mt-0.5"
          >
            {summary.totalBattles}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3">
          <div className="text-[11px] font-medium text-slate-400">
            {blindOnly ? 'Blind Votes' : 'Decided Votes'}
          </div>
          <div
            data-testid="rankings-metric-voted"
            className="text-lg font-bold text-sky-300 tabular-nums mt-0.5"
          >
            {summary.votedBattles}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3">
          <div className="text-[11px] font-medium text-slate-400">Blind Battles</div>
          <div
            data-testid="rankings-metric-blind"
            className="text-lg font-bold text-slate-100 tabular-nums mt-0.5"
          >
            {summary.blindBattles}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3">
          <div className="text-[11px] font-medium text-slate-400">Ranked Models</div>
          <div
            data-testid="rankings-metric-models"
            className="text-lg font-bold text-emerald-300 tabular-nums mt-0.5"
          >
            {summary.rankedModelsCount}
          </div>
        </div>
      </div>

      {/* Filter & Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-800/80">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div
            role="group"
            aria-label="Ranking scope filter"
            className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5"
          >
            <button
              type="button"
              data-testid="rankings-scope-all"
              aria-pressed={!blindOnly}
              onClick={() => setBlindOnly(false)}
              className={`px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                !blindOnly
                  ? 'bg-sky-500/20 text-sky-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All Battles
            </button>
            <button
              type="button"
              data-testid="rankings-scope-blind"
              aria-pressed={blindOnly}
              onClick={() => setBlindOnly(true)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                blindOnly
                  ? 'bg-sky-500/20 text-sky-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <EyeOff className="w-3 h-3" aria-hidden="true" />
              <span>Blind Only</span>
            </button>
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-400">
            <span className="sr-only">Sort rankings by</span>
            <select
              data-testid="rankings-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as RankingsSortKey)}
              className="min-h-[34px] rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-sky-400 cursor-pointer"
            >
              <option value="elo">Sort: Elo Rating</option>
              <option value="winRate">Sort: Win Rate</option>
              <option value="wins">Sort: Total Wins</option>
              <option value="latency">Sort: Fastest Latency</option>
            </select>
          </label>

          <div className="relative min-w-[160px] flex-1 sm:flex-initial">
            <Search
              className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              data-testid="rankings-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter model or criteria..."
              aria-label="Filter ranked models"
              className="w-full sm:w-48 min-h-[34px] rounded-lg border border-slate-700 bg-slate-950 pl-8 pr-2.5 py-1 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="rankings-go-battle-btn"
            onClick={onOpenBattle}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Swords className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Go to AI Battle</span>
          </button>

          {runs.length > 0 &&
            (!confirmReset ? (
              <button
                type="button"
                data-testid="rankings-reset-btn"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-medium text-slate-300 hover:text-rose-300 bg-slate-950 border border-slate-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset Data</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="rankings-reset-confirm"
                  onClick={() => {
                    onClearAllBattles();
                    setConfirmReset(false);
                  }}
                  className="px-2.5 py-1.5 min-h-[34px] text-xs font-semibold text-rose-100 bg-rose-600 hover:bg-rose-500 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  data-testid="rankings-reset-cancel"
                  onClick={() => setConfirmReset(false)}
                  className="px-2.5 py-1.5 min-h-[34px] text-xs font-medium text-slate-300 bg-slate-900 border border-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            ))}
        </div>
      </div>

      {/* Leaderboard Table vs Empty State */}
      {rows.length === 0 ? (
        <div
          data-testid="rankings-empty-state"
          className="min-h-[210px] flex flex-col items-center justify-center text-center px-3 py-8 space-y-3 rounded-lg border border-slate-800/80 bg-slate-950/60"
        >
          <Trophy className="w-7 h-7 text-sky-400/80" aria-hidden="true" />
          {summary.votedBattles === 0 && !blindOnly && !search.trim() ? (
            <>
              <div className="space-y-1">
                <h3 className="text-sm sm:text-base font-semibold text-slate-100">
                  No voted AI Battles recorded yet
                </h3>
                <p className="text-xs text-slate-400 max-w-md leading-relaxed">
                  Rankings are calculated strictly from your real side-by-side battle votes—no pre-seeded or synthetic scores. Run an AI Battle and cast a vote to populate your Elo leaderboard.
                </p>
              </div>
              <button
                type="button"
                data-testid="rankings-empty-cta"
                onClick={onOpenBattle}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[36px] text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                <Swords className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Start AI Battle</span>
              </button>
            </>
          ) : (
            <>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-100">
                  No models match the active filters
                </h3>
                <p className="text-xs text-slate-400">
                  Try clearing your search query or switching back to All Battles.
                </p>
              </div>
              <button
                type="button"
                data-testid="rankings-clear-filters-btn"
                onClick={() => {
                  setBlindOnly(false);
                  setSearch('');
                }}
                className="px-3 py-1.5 text-xs font-medium text-sky-300 bg-slate-900 border border-slate-700 rounded-lg cursor-pointer"
              >
                Clear Filters
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="rounded-lg border border-slate-800 bg-slate-950/80 overflow-hidden">
          <div className="overflow-x-auto">
            <table
              data-testid="rankings-leaderboard-table"
              className="w-full text-left text-xs tabular-nums"
            >
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 bg-slate-900/60 whitespace-nowrap">
                  <th className="py-2.5 pl-3 pr-2 font-medium w-10">#</th>
                  <th className="py-2.5 px-2 font-medium">Model</th>
                  <th className="py-2.5 px-2 font-medium text-right">Elo</th>
                  <th className="py-2.5 px-2 font-medium text-right">W-T-L</th>
                  <th className="py-2.5 px-2 font-medium text-right">Win %</th>
                  <th className="py-2.5 px-2 font-medium text-right">Blind</th>
                  <th className="py-2.5 px-2 font-medium text-right">Latency</th>
                  <th className="py-2.5 px-2 font-medium text-right">Tokens</th>
                  <th className="py-2.5 pl-2 pr-3 font-medium">Top Criteria</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900">
                {rows.map((row) => (
                  <tr
                    key={row.modelId}
                    data-testid={`rankings-row-${row.rank}`}
                    className="text-slate-200 hover:bg-slate-900/40"
                  >
                    <td className="py-2.5 pl-3 pr-2 font-semibold text-slate-400">
                      {row.rank}
                    </td>
                    <td className="py-2.5 px-2 font-medium text-slate-100 whitespace-nowrap">
                      {row.providerId.toUpperCase()} · {row.modelName}
                    </td>
                    <td className="py-2.5 px-2 text-right font-semibold text-sky-300">
                      {row.elo}
                    </td>
                    <td className="py-2.5 px-2 text-right whitespace-nowrap">
                      <span className="text-emerald-300">{row.wins}</span>
                      <span className="text-slate-500">-</span>
                      <span className="text-slate-300">{row.ties}</span>
                      <span className="text-slate-500">-</span>
                      <span className="text-slate-400">{row.losses}</span>
                      {row.bothBad > 0 && (
                        <span className="text-rose-300/80 ml-1">({row.bothBad}w)</span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-200">
                      {row.winRatePct}%
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-300">
                      {row.blindWins}/{row.blindMatches}
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-300 whitespace-nowrap">
                      {row.avgLatencyMs > 0 ? `${row.avgLatencyMs} ms` : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-400">
                      {row.avgTokens > 0 ? row.avgTokens : '—'}
                    </td>
                    <td className="py-2.5 pl-2 pr-3 text-slate-300 whitespace-nowrap">
                      {row.topCriteria.length > 0
                        ? row.topCriteria
                            .map((c) => CRITERION_LABELS.get(c) ?? c)
                            .join(' · ')
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Recent Voted Battles Audit Trail */}
      {recentVotedRuns.length > 0 && (
        <div
          data-testid="rankings-recent-votes"
          className="rounded-lg border border-slate-800 bg-slate-950/75 p-3.5 space-y-2"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <h4 className="font-semibold text-slate-200">Recent Voted Battles</h4>
            <span className="tabular-nums">Base Elo 1200 · K = 32</span>
          </div>
          <ul className="divide-y divide-slate-900">
            {recentVotedRuns.map((run) => {
              const outcomeText =
                run.vote === 'tie'
                  ? 'Tie'
                  : run.vote === 'both_bad'
                    ? 'Both Weak'
                    : `Winner: ${run.winnerModelId?.split(':')[1] || run.winnerModelId || 'Selected'}`;
              const criteriaText =
                run.voteCriteria && run.voteCriteria.length > 0
                  ? run.voteCriteria.map((c) => CRITERION_LABELS.get(c) ?? c).join(', ')
                  : null;
              return (
                <li key={run.id} className="py-2">
                  <button
                    type="button"
                    data-testid={`rankings-recent-item-${run.id}`}
                    onClick={() => onSelectBattleRun(run.id)}
                    className="w-full flex items-center justify-between gap-3 text-left text-xs hover:bg-slate-900/60 px-2 py-1.5 rounded-md transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-slate-200 truncate">
                        {deriveBattleTitle(run.prompt)}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate tabular-nums">
                        {outcomeText}
                        {run.blindMode ? ' · Blind' : ''}
                        {criteriaText ? ` · ${criteriaText}` : ''}
                        {` · ${run.createdAt}`}
                      </div>
                    </div>
                    <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
