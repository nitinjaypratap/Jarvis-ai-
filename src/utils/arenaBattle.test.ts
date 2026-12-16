import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBattleVote,
  BATTLE_EVAL_CRITERIA,
  buildBattleContenders,
  computeBattleStandings,
  createBattleRun,
  getBattleContenderComparison,
  getContenderDisplayTitle,
  revealBattleIdentities,
  sanitizeBattleRunsForStorage,
  updateBattleVoteCriteria,
} from './arenaBattle';

test('buildBattleContenders hides identities in blind mode until revealed', () => {
  const run = createBattleRun({
    prompt: 'Compare TypeScript vs Rust',
    attachments: [],
    modelIds: ['gemini:gemini-4-hydrogen', 'grok:grok-2-latest'],
    outputMode: 'balanced',
    language: 'en',
    privacyMode: 'standard',
    adminMode: true,
    blindMode: true,
    shuffleRng: () => 0.1,
  });

  assert.equal(run.blindMode, true);
  assert.equal(run.revealed, false);
  assert.equal(run.contenders.length, 2);
  assert.equal(getContenderDisplayTitle(run.contenders[0], run.revealed), 'Contender A (Blind)');
  assert.equal(getContenderDisplayTitle(run.contenders[1], run.revealed), 'Contender B (Blind)');

  const revealed = revealBattleIdentities(run);
  assert.equal(revealed.revealed, true);
  assert.ok(getContenderDisplayTitle(revealed.contenders[0], revealed.revealed).includes('·'));
});

test('buildBattleContenders shuffles slot order in blind mode when rng varies', () => {
  const contenders = buildBattleContenders(
    ['gemini:gemini-4-hydrogen', 'grok:grok-2-latest'],
    true,
    () => 0,
  );
  assert.equal(contenders[0].slotLabel, 'Contender A');
  assert.equal(contenders[1].slotLabel, 'Contender B');
  assert.equal(contenders[0].modelId, 'grok:grok-2-latest');
  assert.equal(contenders[1].modelId, 'gemini:gemini-4-hydrogen');
});

test('applyBattleVote records winner, tie, both_bad, and deduplicated voteCriteria', () => {
  const run = createBattleRun({
    prompt: 'Explain attention',
    attachments: [],
    modelIds: ['gemini:gemini-4-hydrogen', 'grok:grok-2-latest'],
    outputMode: 'balanced',
    language: 'en',
    privacyMode: 'standard',
    adminMode: true,
    blindMode: true,
    shuffleRng: () => 0.9,
  });

  assert.equal(BATTLE_EVAL_CRITERIA.length, 5);
  const target = run.contenders[0];
  const voted = applyBattleVote(run, 'winner', target.id, ['accuracy', 'speed', 'accuracy']);
  assert.equal(voted.vote, 'winner');
  assert.equal(voted.winnerContenderId, target.id);
  assert.equal(voted.winnerModelId, target.modelId);
  assert.equal(voted.revealed, true);
  assert.deepEqual(voted.voteCriteria, ['accuracy', 'speed']);

  const updated = updateBattleVoteCriteria(voted, ['clarity', 'reasoning']);
  assert.deepEqual(updated.voteCriteria, ['clarity', 'reasoning']);

  const tied = applyBattleVote(updated, 'tie', undefined, []);
  assert.equal(tied.vote, 'tie');
  assert.equal(tied.winnerContenderId, undefined);
  assert.equal(tied.voteCriteria, undefined);
});

test('getBattleContenderComparison identifies fastest completed contender and longest response', () => {
  const run = createBattleRun({
    prompt: 'Compare latency and depth',
    attachments: [],
    modelIds: ['gemini:gemini-4-hydrogen', 'grok:grok-2-latest'],
    outputMode: 'balanced',
    language: 'en',
    privacyMode: 'standard',
    adminMode: false,
    blindMode: false,
  });

  run.contenders[0].status = 'completed';
  run.contenders[0].latencyMs = 420;
  run.contenders[0].responseText = 'Short answer';

  run.contenders[1].status = 'completed';
  run.contenders[1].latencyMs = 280;
  run.contenders[1].responseText = 'Much more detailed comparison response';

  const summary = getBattleContenderComparison(run);
  assert.equal(summary.completedCount, 2);
  assert.equal(summary.totalContenders, 2);
  assert.equal(summary.fastestContenderId, run.contenders[1].id);
  assert.equal(summary.fastestLatencyMs, 280);
  assert.equal(summary.longestContenderId, run.contenders[1].id);
  assert.equal(summary.longestCharCount, 'Much more detailed comparison response'.length);
});

test('computeBattleStandings aggregates wins, ties, losses, and avg latency', () => {
  const run1 = createBattleRun({
    prompt: 'P1',
    attachments: [],
    modelIds: ['gemini:gemini-4-hydrogen', 'grok:grok-2-latest'],
    outputMode: 'balanced',
    language: 'en',
    privacyMode: 'standard',
    adminMode: false,
    blindMode: false,
  });
  run1.contenders[0].latencyMs = 400;
  run1.contenders[1].latencyMs = 600;
  const voted1 = applyBattleVote(run1, 'winner', run1.contenders[0].id);

  const run2 = createBattleRun({
    prompt: 'P2',
    attachments: [],
    modelIds: ['gemini:gemini-4-hydrogen', 'grok:grok-2-latest'],
    outputMode: 'balanced',
    language: 'en',
    privacyMode: 'standard',
    adminMode: false,
    blindMode: false,
  });
  run2.contenders[0].latencyMs = 500;
  run2.contenders[1].latencyMs = 500;
  const voted2 = applyBattleVote(run2, 'tie');

  const standings = computeBattleStandings([voted1, voted2]);
  assert.equal(standings.length, 2);
  assert.equal(standings[0].modelId, 'gemini:gemini-4-hydrogen');
  assert.equal(standings[0].wins, 1);
  assert.equal(standings[0].ties, 1);
  assert.equal(standings[0].losses, 0);
  assert.equal(standings[0].winRatePct, 75);
  assert.equal(standings[0].avgLatencyMs, 450);

  assert.equal(standings[1].modelId, 'grok:grok-2-latest');
  assert.equal(standings[1].losses, 1);
  assert.equal(standings[1].ties, 1);
  assert.equal(standings[1].winRatePct, 25);
});

test('sanitizeBattleRunsForStorage strips heavy attachment blobs and stops streaming status', () => {
  const run = createBattleRun({
    prompt: 'With image',
    attachments: [
      {
        id: 'att1',
        name: 'img.png',
        mimeType: 'image/png',
        sizeBytes: 1234,
        kind: 'image',
        previewUrl: 'blob:http://localhost/1',
        base64Data: 'AAAA',
        source: 'paste',
        addedAt: '12:00 PM',
      },
    ],
    modelIds: ['gemini:gemini-4-hydrogen', 'grok:grok-2-latest'],
    outputMode: 'balanced',
    language: 'en',
    privacyMode: 'standard',
    adminMode: true,
    blindMode: false,
  });

  const sanitized = sanitizeBattleRunsForStorage([run]);
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].attachments[0].base64Data, undefined);
  assert.equal(sanitized[0].attachments[0].previewUrl, undefined);
  assert.equal(sanitized[0].contenders[0].status, 'stopped');
});
