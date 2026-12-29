import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AUTONOMOUS_HISTORY_STORAGE_KEY,
  AutonomousAgentController,
  BUILTIN_AUTONOMOUS_ROUTINES,
  HISTORY_RING_BUFFER_MAX,
  appendExecutionHistory,
  clearExecutionHistory,
  createAutonomousRoutine,
  deleteAutonomousRoutine,
  filterExecutionHistory,
  loadAutonomousRoutines,
  loadExecutionHistory,
  matchRoutinesByTrigger,
  redactSensitiveHistoryText,
  runAutonomousWorkflow,
  toggleAutonomousRoutineEnabled,
  updateAutonomousRoutine,
  type AutonomousHistoryEntry,
  type AutonomousStepSpec,
} from './autonomousAgent';
import type { WaStorageLike } from './whatsappAutomation';

function createMemoryStorage(): WaStorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('runAutonomousWorkflow enforces configurable maxSteps cap cleanly', async () => {
  const storage = createMemoryStorage();
  const manySteps: AutonomousStepSpec[] = Array.from({ length: 12 }, (_, idx) => ({
    id: `step_${idx + 1}`,
    appDomain: 'settings',
    commandText: `volume ${Math.min(100, (idx + 1) * 8)}%`,
    label: `Step ${idx + 1}`,
  }));

  const executed: string[] = [];
  const res = await runAutonomousWorkflow(manySteps, {
    maxSteps: 8,
    storage,
    stepExecutor: (step) => {
      executed.push(step.id);
      return { ok: true, app: 'settings', message: `Executed ${step.label}` };
    },
  });

  assert.equal(executed.length, 8);
  assert.equal(res.entry.steps.length, 8);
  assert.equal(res.entry.truncatedByMaxSteps, true);
  assert.equal(res.entry.finalStatus, 'COMPLETED');
  assert.match(res.entry.note || '', /maxSteps cap \(8\)/i);
});

test('AutonomousAgentController.stopRun() aborts immediately and logs CANCELLED', async () => {
  const storage = createMemoryStorage();
  const controller = new AutonomousAgentController();
  const steps: AutonomousStepSpec[] = [
    { id: 's1', appDomain: 'settings', commandText: 'DND on karo', label: 'DND' },
    { id: 's2', appDomain: 'youtube', commandText: 'YouTube pe lofi chalao', label: 'Music' },
    { id: 's3', appDomain: 'universal', commandText: 'Clock kholo', label: 'Clock' },
  ];

  const executed: string[] = [];
  const { entry } = await controller.startRun(steps, {
    storage,
    stepExecutor: async (step) => {
      executed.push(step.id);
      if (step.id === 's1') {
        controller.stopRun();
      }
      return { ok: true, app: step.appDomain, message: `Ran ${step.label}` };
    },
  });

  assert.deepEqual(executed, ['s1']);
  assert.equal(entry.aborted, true);
  assert.equal(entry.finalStatus, 'CANCELLED');
  assert.equal(entry.steps.some((s) => s.status === 'CANCELLED'), true);
});

test('Bounded self-recovery retries transient failure, uses safe fallback, or pauses honestly', async () => {
  const storage = createMemoryStorage();

  // Case A: Retry succeeds on 2nd attempt
  let attemptsA = 0;
  const retrySuccess = await runAutonomousWorkflow(
    [{ id: 'r1', appDomain: 'youtube', commandText: 'YouTube pe lofi chalao', label: 'Play Music' }],
    {
      maxRetries: 1,
      storage,
      stepExecutor: () => {
        attemptsA += 1;
        if (attemptsA === 1) {
          return { ok: false, transientError: true, app: 'youtube', message: 'Temporary timeout' };
        }
        return { ok: true, app: 'youtube', message: 'Playback active' };
      },
    },
  );
  assert.equal(retrySuccess.entry.finalStatus, 'COMPLETED');
  assert.equal(retrySuccess.entry.recoveryAttempts, 1);
  assert.equal(retrySuccess.entry.steps[0].status, 'SUCCESS');
  assert.equal(retrySuccess.entry.steps[0].recoveryUsed, true);

  // Case B: Retries exhausted -> succeeds via safe fallback
  const fallbackSuccess = await runAutonomousWorkflow(
    [
      {
        id: 'fb1',
        appDomain: 'youtube',
        commandText: 'YouTube pe lofi chalao',
        label: 'Play Lo-Fi',
        fallbackCommandText: 'YouTube search lofi',
      },
    ],
    {
      maxRetries: 1,
      storage,
      stepExecutor: (_step, ctx) => {
        if (ctx.isFallback) {
          return { ok: true, app: 'youtube', message: 'Opened YouTube search fallback' };
        }
        return { ok: false, transientError: true, app: 'youtube', message: 'Autoplay failed' };
      },
    },
  );
  assert.equal(fallbackSuccess.entry.finalStatus, 'COMPLETED');
  assert.equal(fallbackSuccess.entry.steps[0].status, 'FALLBACK');
  assert.equal(fallbackSuccess.entry.steps[0].recoveryUsed, true);

  // Case C: Both retries and fallback fail -> pauses honestly with NEEDS_USER_ACTION
  const honestPause = await runAutonomousWorkflow(
    [{ id: 'fail1', appDomain: 'universal', commandText: 'Clock kholo', label: 'Clock' }],
    {
      maxRetries: 1,
      storage,
      stepExecutor: () => ({
        ok: false,
        transientError: true,
        app: 'universal',
        message: 'Native launch unavailable',
      }),
    },
  );
  assert.equal(honestPause.entry.finalStatus, 'NEEDS_USER_ACTION');
  assert.equal(honestPause.entry.steps[0].status, 'NEEDS_USER_ACTION');
});

test('Privacy Shield blocks excluded/sensitive targets and redacts secrets in execution history', async () => {
  const storage = createMemoryStorage();
  const excluded = {
    excludedChatSenders: ['HDFC Bank', 'Personal Secret Chat'],
    excludedChatIds: [],
  };

  const redacted = redactSensitiveHistoryText(
    'HDFC Bank OTP is 482910 and UPI PIN: 1947 and password=hunter2',
    excluded,
  );
  assert.equal(redacted.includes('482910'), false);
  assert.equal(redacted.includes('1947'), false);
  assert.equal(redacted.includes('hunter2'), false);
  assert.equal(redacted.includes('HDFC Bank'), false);

  const blockedRes = await runAutonomousWorkflow(
    [
      {
        id: 'sec1',
        appDomain: 'whatsapp',
        commandText: 'HDFC Bank ko bhejo OTP 482910',
        contactQuery: 'HDFC Bank',
        label: 'Bank Message',
      },
    ],
    {
      storage,
      excludedChats: excluded,
    },
  );

  assert.equal(blockedRes.entry.finalStatus, 'NEEDS_USER_ACTION');
  assert.equal(blockedRes.entry.steps[0].status, 'BLOCKED');

  const stored = loadExecutionHistory(storage);
  assert.equal(stored.length, 1);
  assert.equal(JSON.stringify(stored).includes('482910'), false);
  assert.equal(JSON.stringify(stored).includes('HDFC Bank'), false);
});

test('Routine CRUD, 3 starter routines, and time_of_day / context_tag triggers work cleanly', () => {
  const storage = createMemoryStorage();
  const initial = loadAutonomousRoutines(storage);
  assert.equal(initial.length, 3);
  assert.deepEqual(
    BUILTIN_AUTONOMOUS_ROUTINES.map((r) => r.title),
    ['Morning Setup', 'Study Focus', 'Night Wind-Down'],
  );

  assert.equal(
    matchRoutinesByTrigger(initial, { time24: '08:00' }).map((r) => r.title).includes('Morning Setup'),
    true,
  );
  assert.equal(
    matchRoutinesByTrigger(initial, { contextTag: 'study' }).map((r) => r.title).includes('Study Focus'),
    true,
  );
  assert.equal(
    matchRoutinesByTrigger(initial, { contextTag: 'NIGHT' }).map((r) => r.title).includes('Night Wind-Down'),
    true,
  );

  const { routines: afterCreate, created } = createAutonomousRoutine(
    initial,
    {
      title: 'Driving Mode',
      trigger: { type: 'context_tag', tag: 'driving' },
      steps: [{ id: 'd1', appDomain: 'settings', commandText: 'Bluetooth settings kholo', label: 'BT' }],
    },
    storage,
  );
  assert.equal(afterCreate.length, 4);
  assert.equal(
    matchRoutinesByTrigger(afterCreate, { contextTag: 'driving' })[0]?.id,
    created.id,
  );

  const afterToggle = toggleAutonomousRoutineEnabled(afterCreate, created.id, false, storage);
  assert.equal(matchRoutinesByTrigger(afterToggle, { contextTag: 'driving' }).length, 0);

  const afterEdit = updateAutonomousRoutine(
    afterToggle,
    created.id,
    { title: 'Highway Driving Mode', enabled: true },
    storage,
  );
  assert.equal(afterEdit.find((r) => r.id === created.id)?.title, 'Highway Driving Mode');

  const afterDelete = deleteAutonomousRoutine(afterEdit, created.id, storage);
  assert.equal(afterDelete.length, 3);
});

test('Execution history maintains 100-entry ring buffer, filters cleanly, and clears', () => {
  const storage = createMemoryStorage();
  for (let i = 0; i < 105; i += 1) {
    const entry: AutonomousHistoryEntry = {
      runId: `run_${i}`,
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:01.000Z',
      source: 'manual',
      routineTitle: i % 2 === 0 ? `Study Run ${i}` : `Cancel Run ${i}`,
      trigger: { type: 'manual' },
      steps: [
        {
          stepIndex: 0,
          stepId: 's1',
          app: i % 2 === 0 ? 'youtube' : 'settings',
          label: 'Step 1',
          status: i % 2 === 0 ? 'SUCCESS' : 'CANCELLED',
          attempts: 1,
          recoveryUsed: false,
          message: 'Done',
        },
      ],
      finalStatus: i % 2 === 0 ? 'COMPLETED' : 'CANCELLED',
      recoveryAttempts: 0,
      aborted: i % 2 !== 0,
    };
    appendExecutionHistory(entry, storage);
  }

  const all = loadExecutionHistory(storage);
  assert.equal(all.length, HISTORY_RING_BUFFER_MAX);
  assert.equal(all[0].runId, 'run_104');

  const onlyYouTube = filterExecutionHistory(all, { app: 'youtube', status: 'COMPLETED' });
  assert.ok(onlyYouTube.length > 0);
  assert.equal(
    onlyYouTube.every((r) => r.finalStatus === 'COMPLETED' && r.steps[0].app === 'youtube'),
    true,
  );

  const searchHits = filterExecutionHistory(all, { searchText: 'Cancel Run 103' });
  assert.equal(searchHits.length, 1);
  assert.equal(searchHits[0].runId, 'run_103');

  clearExecutionHistory(storage);
  assert.equal(storage.getItem(AUTONOMOUS_HISTORY_STORAGE_KEY), null);
  assert.equal(loadExecutionHistory(storage).length, 0);
});
