import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBattleVote, createBattleRun } from './arenaBattle';
import { computeAppLocalRankings } from './arenaRankings';

function makeVotedRun(opts: {
  prompt: string;
  blindMode: boolean;
  vote: 'winner' | 'tie' | 'both_bad';
  winnerIndex?: number;
  criteria?: Array<'accuracy' | 'clarity' | 'speed' | 'code_quality' | 'reasoning'>;
  latencies?: [number, number];
  tokens?: [number, number];
  updatedAt: string;
}) {
  const run = createBattleRun({
    prompt: opts.prompt,
    attachments: [],
    modelIds: ['gemini:gemini-4-hydrogen', 'grok:grok-2-latest'],
    outputMode: 'balanced',
    language: 'en',
    privacyMode: 'standard',
    adminMode: true,
    blindMode: opts.blindMode,
    shuffleRng: () => 0.9,
  });

  run.contenders[0].status = 'completed';
  run.contenders[1].status = 'completed';
  run.contenders[0].latencyMs = opts.latencies?.[0] ?? 400;
  run.contenders[1].latencyMs = opts.latencies?.[1] ?? 600;
  run.contenders[0].usageTokens = opts.tokens?.[0] ?? 200;
  run.contenders[1].usageTokens = opts.tokens?.[1] ?? 300;

  const winnerId =
    opts.vote === 'winner' ? run.contenders[opts.winnerIndex ?? 0].id : undefined;
  const voted = applyBattleVote(run, opts.vote, winnerId, opts.criteria);
  return {
    ...voted,
    updatedAt: opts.updatedAt,
  };
}

test('computeAppLocalRankings returns empty rows and zero summary when no votes exist', () => {
  const unvoted = createBattleRun({
    prompt: 'Draft battle',
    attachments: [],
    modelIds: ['gemini:gemini-4-hydrogen', 'grok:grok-2-latest'],
    outputMode: 'balanced',
    language: 'en',
    privacyMode: 'standard',
    adminMode: true,
    blindMode: false,
  });

  const result = computeAppLocalRankings([unvoted]);
  assert.equal(result.summary.totalBattles, 1);
  assert.equal(result.summary.votedBattles, 0);
  assert.equal(result.summary.rankedModelsCount, 0);
  assert.equal(result.rows.length, 0);
});

test('computeAppLocalRankings computes Elo, blind stats, criteria tags, and sorting', () => {
  const run1 = makeVotedRun({
    prompt: 'Compare TypeScript vs Go',
    blindMode: true,
    vote: 'winner',
    winnerIndex: 0,
    criteria: ['accuracy', 'code_quality'],
    latencies: [350, 500],
    tokens: [180, 260],
    updatedAt: '2026-12-16T01:00:00.000Z',
  });
  const run2 = makeVotedRun({
    prompt: 'Summarize attention paper',
    blindMode: false,
    vote: 'winner',
    winnerIndex: 0,
    criteria: ['accuracy', 'clarity'],
    latencies: [450, 300],
    tokens: [220, 200],
    updatedAt: '2026-12-16T02:00:00.000Z',
  });
  const run3 = makeVotedRun({
    prompt: 'Tie debate',
    blindMode: true,
    vote: 'tie',
    latencies: [400, 400],
    updatedAt: '2026-12-16T03:00:00.000Z',
  });

  const all = computeAppLocalRankings([run3, run2, run1]);
  assert.equal(all.summary.totalBattles, 3);
  assert.equal(all.summary.votedBattles, 3);
  assert.equal(all.summary.blindBattles, 2);
  assert.equal(all.summary.rankedModelsCount, 2);

  const top = all.rows[0];
  const second = all.rows[1];
  assert.equal(top.rank, 1);
  assert.equal(top.modelId, 'gemini:gemini-4-hydrogen');
  assert.ok(top.elo > 1200);
  assert.ok(second.elo < 1200);
  assert.equal(top.wins, 2);
  assert.equal(top.ties, 1);
  assert.equal(top.blindWins, 1);
  assert.equal(top.blindMatches, 2);
  assert.equal(top.avgLatencyMs, 400);
  assert.equal(top.topCriteria[0], 'accuracy');

  // Blind filter only includes run1 and run3
  const blindOnly = computeAppLocalRankings([run3, run2, run1], { blindOnly: true });
  assert.equal(blindOnly.summary.votedBattles, 2);
  assert.equal(blindOnly.rows[0].wins, 1);
  assert.equal(blindOnly.rows[0].ties, 1);

  // Latency sort places fastest avgLatencyMs first (both equal at 400 here; test different latencies)
  const fastSort = computeAppLocalRankings([run1], { sortBy: 'latency' });
  assert.equal(fastSort.rows[0].modelId, 'gemini:gemini-4-hydrogen');
  assert.equal(fastSort.rows[0].avgLatencyMs, 350);

  // Search filter narrows rows while preserving global rank
  const searchGrok = computeAppLocalRankings([run3, run2, run1], { search: 'grok' });
  assert.equal(searchGrok.rows.length, 1);
  assert.equal(searchGrok.rows[0].rank, 2);
});
