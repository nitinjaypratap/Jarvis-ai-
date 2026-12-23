import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProofVerificationPrompt,
  computeEndTimeHHMM,
  estimateTaskPlanOffline,
  evaluateFocusGuardState,
  evaluateProofOfflineFallback,
  evaluateTaskShieldStatus,
  formatOverdueDuration,
  getDailyTimetableStats,
  getTaskProgressPercent,
  parseAiTaskPlanJson,
  parseProofVerificationResponse,
  recordTaskCompletionStreak,
  type ScheduledTask,
} from './chronosSchedule';

test('estimateTaskPlanOffline creates realistic durations & steps for English and Hinglish tasks', () => {
  const mathPlan = estimateTaskPlanOffline('Math Chapter 5 practice', 'medium');
  assert.equal(mathPlan.estimatedMinutes, 45);
  assert.ok(mathPlan.subtasks.length >= 3);
  assert.ok(mathPlan.subtasks.every((s) => !s.done && s.title.length > 0));

  const cleanPlan = estimateTaskPlanOffline('Room clean karna', 'easy');
  assert.ok(cleanPlan.estimatedMinutes >= 15 && cleanPlan.estimatedMinutes <= 35);
  assert.ok(cleanPlan.subtasks.some((s) => /desk|room|trash/i.test(s.title)));
});

test('parseAiTaskPlanJson parses fenced JSON and falls back cleanly on malformed output', () => {
  const parsed = parseAiTaskPlanJson(
    '```json\n{"estimatedMinutes": 52, "subtasks": ["Read ch 5", "Solve ex 5.1", "Check answers"], "aiTip": "Stay focused"}\n```',
    'Math',
    'medium',
  );
  assert.equal(parsed.estimatedMinutes, 50);
  assert.equal(parsed.subtasks.length, 3);
  assert.equal(parsed.aiTip, 'Stay focused');

  const fallback = parseAiTaskPlanJson('not json at all', 'Room clean karna', 'medium');
  assert.ok(fallback.subtasks.length >= 3);
  assert.ok(fallback.estimatedMinutes >= 10);
});

test('evaluateFocusGuardState arms upcoming tasks and actively locks overdue tasks', () => {
  const now = new Date(2026, 11, 22, 17, 0, 0, 0);
  const baseTask: ScheduledTask = {
    id: 't1',
    title: 'Math Chapter 5 practice',
    difficulty: 'medium',
    estimatedMinutes: 45,
    startTimeHHMM: '16:00',
    endTimeHHMM: '16:45',
    dateKey: '2026-12-22',
    subtasks: [
      { id: 's1', title: 'Read notes', done: true },
      { id: 's2', title: 'Solve problems', done: false },
    ],
    focusLockEnabled: true,
    blockedApps: ['youtube_shorts', 'games', 'instagram_reels'],
    status: 'planned',
    proofStatus: 'none',
    createdAtIso: now.toISOString(),
  };

  assert.equal(evaluateTaskShieldStatus(baseTask, now), 'ACTIVE LOCK');
  assert.equal(getTaskProgressPercent(baseTask), 50);

  const guard = evaluateFocusGuardState([baseTask], now);
  assert.equal(guard.shieldStatus, 'ACTIVE LOCK');
  assert.equal(guard.activeLockedTasks.length, 1);
  assert.ok(guard.blockedAppCentreIds.includes('youtube'));
  assert.ok(guard.blockedAppCentreIds.includes('instagram'));
  assert.ok(guard.blockedAppCentreIds.includes('playstore'));
  assert.equal(guard.overdueSeconds, 15 * 60);
  assert.equal(formatOverdueDuration(guard.overdueSeconds), '15:00');

  const upcomingTask: ScheduledTask = {
    ...baseTask,
    id: 't2',
    startTimeHHMM: '18:00',
    endTimeHHMM: '18:45',
  };
  assert.equal(evaluateTaskShieldStatus(upcomingTask, now), 'LOCK ARMED');
  assert.equal(evaluateFocusGuardState([upcomingTask], now).shieldStatus, 'LOCK ARMED');

  const doneTask: ScheduledTask = {
    ...baseTask,
    status: 'completed',
    proofStatus: 'verified',
  };
  assert.equal(evaluateTaskShieldStatus(doneTask, now), 'UNLOCKED');
  assert.equal(getTaskProgressPercent(doneTask), 100);
});

test('computeEndTimeHHMM wraps cleanly past midnight', () => {
  assert.equal(computeEndTimeHHMM('16:15', 45), '17:00');
  assert.equal(computeEndTimeHHMM('23:30', 60), '00:30');
});

test('proof verification prompt, response parser, and offline fallback handle PASS and FAIL', () => {
  const task: ScheduledTask = {
    id: 't1',
    title: 'Room clean karna',
    difficulty: 'easy',
    estimatedMinutes: 30,
    startTimeHHMM: '10:00',
    endTimeHHMM: '10:30',
    dateKey: '2026-12-22',
    subtasks: [{ id: 's1', title: 'Tidy desk', done: true }],
    focusLockEnabled: true,
    blockedApps: ['youtube_shorts'],
    status: 'planned',
    proofStatus: 'none',
    createdAtIso: new Date().toISOString(),
  };

  assert.match(buildProofVerificationPrompt(task), /Room clean karna/);

  const pass = parseProofVerificationResponse(
    '{"verified": true, "confidence": 92, "feedback": "Desk and floor look clean."}',
  );
  assert.equal(pass.verified, true);
  assert.equal(pass.confidence, 92);

  const fail = parseProofVerificationResponse(
    '{"verified": false, "confidence": 20, "feedback": "Image is blurry.", "missing": "Clear shot of tidy desk"}',
  );
  assert.equal(fail.verified, false);
  assert.equal(fail.missing, 'Clear shot of tidy desk');

  const offlineFail = evaluateProofOfflineFallback({
    width: 60,
    height: 60,
    byteSize: 900,
    taskTitle: task.title,
  });
  assert.equal(offlineFail.verified, false);
  assert.equal(offlineFail.source, 'offline_heuristic');

  const offlinePass = evaluateProofOfflineFallback({
    width: 800,
    height: 600,
    byteSize: 95_000,
    taskTitle: task.title,
    allSubtasksDone: true,
  });
  assert.equal(offlinePass.verified, true);
  assert.equal(offlinePass.source, 'offline_heuristic');
});

test('streak & daily timetable stats update consecutively and reset after gap', () => {
  const s1 = recordTaskCompletionStreak(
    { streakDays: 0, lastCompletedDateKey: null, totalBlockedMinutesSaved: 0, totalVerifiedTasks: 0 },
    '2026-12-20',
    45,
  );
  assert.equal(s1.streakDays, 1);
  assert.equal(s1.totalBlockedMinutesSaved, 45);

  const s2 = recordTaskCompletionStreak(s1, '2026-12-21', 30);
  assert.equal(s2.streakDays, 2);
  assert.equal(s2.totalBlockedMinutesSaved, 75);

  const s3 = recordTaskCompletionStreak(s2, '2026-12-25', 20);
  assert.equal(s3.streakDays, 1);
  assert.equal(s3.totalBlockedMinutesSaved, 95);

  const stats = getDailyTimetableStats(
    [
      {
        id: 'a',
        title: 'Task A',
        difficulty: 'easy',
        estimatedMinutes: 30,
        startTimeHHMM: '09:00',
        endTimeHHMM: '09:30',
        dateKey: '2026-12-25',
        subtasks: [],
        focusLockEnabled: false,
        blockedApps: [],
        status: 'completed',
        proofStatus: 'verified',
        createdAtIso: '',
      },
      {
        id: 'b',
        title: 'Task B',
        difficulty: 'medium',
        estimatedMinutes: 45,
        startTimeHHMM: '10:00',
        endTimeHHMM: '10:45',
        dateKey: '2026-12-25',
        subtasks: [],
        focusLockEnabled: true,
        blockedApps: ['games'],
        status: 'planned',
        proofStatus: 'none',
        createdAtIso: '',
      },
    ],
    s3,
    '2026-12-25',
    new Date(2026, 11, 25, 11, 0, 0, 0),
  );
  assert.equal(stats.totalPlanned, 2);
  assert.equal(stats.completed, 1);
  assert.equal(stats.activeLockedCount, 1);
  assert.equal(stats.blockedMinutesSaved, 95);
});
