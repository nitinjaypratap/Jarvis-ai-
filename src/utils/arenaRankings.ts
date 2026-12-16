import type {
  ArenaBattleContender,
  ArenaBattleCriterion,
  ArenaBattleRun,
  ArenaProviderId,
  ArenaRankedModelRow,
  ArenaRankingsSummary,
} from '../types/arena';
import { BATTLE_EVAL_CRITERIA, sanitizeBattleCriteria } from './arenaBattle';

export type RankingsSortKey = 'elo' | 'winRate' | 'wins' | 'latency';

export interface ComputeRankingsOptions {
  blindOnly?: boolean;
  sortBy?: RankingsSortKey;
  search?: string;
}

const BASE_ELO = 1200;
const ELO_K_FACTOR = 32;

const CRITERION_ORDER = new Map<ArenaBattleCriterion, number>(
  BATTLE_EVAL_CRITERIA.map((c, idx) => [c.id, idx]),
);

function getChronologicalRuns(runs: ArenaBattleRun[]): ArenaBattleRun[] {
  // Battle runs are stored newest-first in state; reverse first so equal timestamps preserve insertion chronology.
  return [...runs]
    .reverse()
    .map((run, idx) => ({ run, idx }))
    .sort((a, b) => {
      const ta = Date.parse(a.run.updatedAt || '');
      const tb = Date.parse(b.run.updatedAt || '');
      if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
        return ta - tb;
      }
      return a.idx - b.idx;
    })
    .map((entry) => entry.run);
}

function isWinnerContender(run: ArenaBattleRun, contender: ArenaBattleContender): boolean {
  return (
    run.vote === 'winner' &&
    (run.winnerContenderId === contender.id || run.winnerModelId === contender.modelId)
  );
}

export function computeAppLocalRankings(
  runs: ArenaBattleRun[],
  options: ComputeRankingsOptions = {},
): {
  summary: ArenaRankingsSummary;
  rows: ArenaRankedModelRow[];
  recentVotedRuns: ArenaBattleRun[];
} {
  const blindOnly = Boolean(options.blindOnly);
  const sortBy: RankingsSortKey = options.sortBy ?? 'elo';
  const searchQuery = (options.search || '').trim().toLowerCase();

  const scopedRuns = blindOnly ? runs.filter((r) => r.blindMode) : runs;
  const chronologicalVoted = getChronologicalRuns(scopedRuns).filter((r) => Boolean(r.vote));

  const recentVotedRuns = scopedRuns.filter((r) => Boolean(r.vote)).slice(0, 10);

  interface MutableModelStats {
    modelId: string;
    providerId: ArenaProviderId;
    modelName: string;
    elo: number;
    wins: number;
    ties: number;
    losses: number;
    bothBad: number;
    matches: number;
    blindWins: number;
    blindMatches: number;
    latencySum: number;
    latencyCount: number;
    tokenSum: number;
    tokenCount: number;
    criteriaCounts: Map<ArenaBattleCriterion, number>;
  }

  const statsMap = new Map<string, MutableModelStats>();

  const ensureModel = (c: ArenaBattleContender): MutableModelStats => {
    let entry = statsMap.get(c.modelId);
    if (!entry) {
      entry = {
        modelId: c.modelId,
        providerId: c.providerId,
        modelName: c.modelName,
        elo: BASE_ELO,
        wins: 0,
        ties: 0,
        losses: 0,
        bothBad: 0,
        matches: 0,
        blindWins: 0,
        blindMatches: 0,
        latencySum: 0,
        latencyCount: 0,
        tokenSum: 0,
        tokenCount: 0,
        criteriaCounts: new Map(),
      };
      statsMap.set(c.modelId, entry);
    }
    return entry;
  };

  for (const run of chronologicalVoted) {
    const cleanCriteria = sanitizeBattleCriteria(run.voteCriteria);

    for (const contender of run.contenders) {
      const entry = ensureModel(contender);
      entry.matches += 1;
      if (run.blindMode) {
        entry.blindMatches += 1;
      }

      if (typeof contender.latencyMs === 'number' && contender.latencyMs > 0) {
        entry.latencySum += contender.latencyMs;
        entry.latencyCount += 1;
      }
      if (typeof contender.usageTokens === 'number' && contender.usageTokens > 0) {
        entry.tokenSum += contender.usageTokens;
        entry.tokenCount += 1;
      }

      if (run.vote === 'tie') {
        entry.ties += 1;
      } else if (run.vote === 'both_bad') {
        entry.bothBad += 1;
      } else if (run.vote === 'winner') {
        if (isWinnerContender(run, contender)) {
          entry.wins += 1;
          if (run.blindMode) {
            entry.blindWins += 1;
          }
          for (const criterion of cleanCriteria) {
            entry.criteriaCounts.set(
              criterion,
              (entry.criteriaCounts.get(criterion) || 0) + 1,
            );
          }
        } else {
          entry.losses += 1;
        }
      }
    }

    // Elo pairwise updates
    if (run.contenders.length >= 2) {
      if (run.vote === 'winner') {
        const winners = run.contenders.filter((c) => isWinnerContender(run, c));
        const losers = run.contenders.filter((c) => !isWinnerContender(run, c));
        if (winners.length > 0 && losers.length > 0) {
          const deltas = new Map<string, number>();
          const pairScale = 1 / losers.length;
          for (const w of winners) {
            const wStats = ensureModel(w);
            for (const l of losers) {
              if (w.modelId === l.modelId) continue;
              const lStats = ensureModel(l);
              const expectedW = 1 / (1 + 10 ** ((lStats.elo - wStats.elo) / 400));
              const delta = ELO_K_FACTOR * (1 - expectedW) * pairScale;
              deltas.set(w.modelId, (deltas.get(w.modelId) || 0) + delta);
              deltas.set(l.modelId, (deltas.get(l.modelId) || 0) - delta);
            }
          }
          for (const [modelId, delta] of deltas.entries()) {
            const target = statsMap.get(modelId);
            if (target) target.elo += delta;
          }
        }
      } else if (run.vote === 'tie') {
        const deltas = new Map<string, number>();
        const pairScale = 1 / (run.contenders.length - 1);
        for (let i = 0; i < run.contenders.length; i += 1) {
          for (let j = i + 1; j < run.contenders.length; j += 1) {
            const a = run.contenders[i];
            const b = run.contenders[j];
            if (a.modelId === b.modelId) continue;
            const aStats = ensureModel(a);
            const bStats = ensureModel(b);
            const expectedA = 1 / (1 + 10 ** ((bStats.elo - aStats.elo) / 400));
            const deltaA = ELO_K_FACTOR * (0.5 - expectedA) * pairScale;
            deltas.set(a.modelId, (deltas.get(a.modelId) || 0) + deltaA);
            deltas.set(b.modelId, (deltas.get(b.modelId) || 0) - deltaA);
          }
        }
        for (const [modelId, delta] of deltas.entries()) {
          const target = statsMap.get(modelId);
          if (target) target.elo += delta;
        }
      }
    }
  }

  const allRowsUnsorted: Omit<ArenaRankedModelRow, 'rank'>[] = Array.from(statsMap.values())
    .filter((entry) => entry.matches > 0)
    .map((entry) => {
      const decidedMatches = entry.wins + entry.ties + entry.losses + entry.bothBad;
      const winRatePct =
        decidedMatches > 0
          ? Math.round(((entry.wins + entry.ties * 0.5) / decidedMatches) * 100)
          : 0;
      const avgLatencyMs =
        entry.latencyCount > 0 ? Math.round(entry.latencySum / entry.latencyCount) : 0;
      const avgTokens =
        entry.tokenCount > 0 ? Math.round(entry.tokenSum / entry.tokenCount) : 0;

      const topCriteria = Array.from(entry.criteriaCounts.entries())
        .sort((a, b) => {
          if (b[1] !== a[1]) return b[1] - a[1];
          return (CRITERION_ORDER.get(a[0]) ?? 99) - (CRITERION_ORDER.get(b[0]) ?? 99);
        })
        .slice(0, 3)
        .map(([criterion]) => criterion);

      return {
        modelId: entry.modelId,
        providerId: entry.providerId,
        modelName: entry.modelName,
        elo: Math.round(entry.elo),
        wins: entry.wins,
        ties: entry.ties,
        losses: entry.losses,
        bothBad: entry.bothBad,
        matches: entry.matches,
        winRatePct,
        avgLatencyMs,
        blindWins: entry.blindWins,
        blindMatches: entry.blindMatches,
        avgTokens,
        topCriteria,
      };
    });

  const sortedRows: ArenaRankedModelRow[] = [...allRowsUnsorted]
    .sort((a, b) => {
      if (sortBy === 'winRate') {
        return b.winRatePct - a.winRatePct || b.elo - a.elo || b.wins - a.wins;
      }
      if (sortBy === 'wins') {
        return b.wins - a.wins || b.elo - a.elo || b.winRatePct - a.winRatePct;
      }
      if (sortBy === 'latency') {
        const aLat = a.avgLatencyMs > 0 ? a.avgLatencyMs : Number.MAX_SAFE_INTEGER;
        const bLat = b.avgLatencyMs > 0 ? b.avgLatencyMs : Number.MAX_SAFE_INTEGER;
        return aLat - bLat || b.elo - a.elo;
      }
      return (
        b.elo - a.elo ||
        b.wins - a.wins ||
        b.winRatePct - a.winRatePct ||
        a.avgLatencyMs - b.avgLatencyMs
      );
    })
    .map((row, idx) => ({
      ...row,
      rank: idx + 1,
    }));

  const filteredRows = searchQuery
    ? sortedRows.filter((row) => {
        const haystack = [
          row.providerId,
          row.modelName,
          row.modelId,
          ...row.topCriteria,
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(searchQuery);
      })
    : sortedRows;

  return {
    summary: {
      totalBattles: runs.length,
      votedBattles: chronologicalVoted.length,
      blindBattles: runs.filter((r) => r.blindMode).length,
      rankedModelsCount: sortedRows.length,
    },
    rows: filteredRows,
    recentVotedRuns,
  };
}
