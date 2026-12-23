export type BlockedAppId =
  | 'youtube_shorts'
  | 'games'
  | 'instagram_reels'
  | 'social_chat'
  | 'streaming'
  | 'browser';

export type TaskDifficulty = 'easy' | 'medium' | 'hard';
export type TaskStatus = 'planned' | 'in_progress' | 'overdue_locked' | 'completed';
export type ShieldStatus = 'UNLOCKED' | 'LOCK ARMED' | 'ACTIVE LOCK';
export type ProofStatus = 'none' | 'pending' | 'verified' | 'rejected';

export interface BlockedAppOption {
  id: BlockedAppId;
  label: string;
  shortLabel: string;
  packageNames: string[];
  appCentreIds: string[];
}

export const BLOCKED_APP_OPTIONS: readonly BlockedAppOption[] = [
  {
    id: 'youtube_shorts',
    label: 'YouTube Shorts',
    shortLabel: 'YT Shorts',
    packageNames: ['com.google.android.youtube'],
    appCentreIds: ['youtube'],
  },
  {
    id: 'games',
    label: 'Games',
    shortLabel: 'Games',
    packageNames: ['com.android.vending'],
    appCentreIds: ['playstore'],
  },
  {
    id: 'instagram_reels',
    label: 'Instagram Reels',
    shortLabel: 'IG Reels',
    packageNames: ['com.instagram.android'],
    appCentreIds: ['instagram'],
  },
  {
    id: 'social_chat',
    label: 'Social Chat',
    shortLabel: 'Telegram',
    packageNames: ['org.telegram.messenger'],
    appCentreIds: ['telegram'],
  },
  {
    id: 'streaming',
    label: 'Streaming',
    shortLabel: 'Music',
    packageNames: ['com.spotify.music'],
    appCentreIds: ['spotify'],
  },
  {
    id: 'browser',
    label: 'Browser',
    shortLabel: 'Chrome',
    packageNames: ['com.android.chrome'],
    appCentreIds: ['chrome'],
  },
] as const;

export const DEFAULT_BLOCKED_APPS: BlockedAppId[] = ['youtube_shorts', 'games', 'instagram_reels'];

export interface ScheduleSubtask {
  id: string;
  title: string;
  done: boolean;
  estMinutes?: number;
}

export interface ProofVerificationRecord {
  verified: boolean;
  confidence: number;
  feedback: string;
  missing?: string;
  source: 'gemini_vision' | 'offline_heuristic';
  modelUsed?: string;
  checkedAtIso: string;
}

export interface ScheduledTask {
  id: string;
  title: string;
  difficulty: TaskDifficulty;
  estimatedMinutes: number;
  startTimeHHMM: string;
  endTimeHHMM: string;
  dateKey: string;
  subtasks: ScheduleSubtask[];
  focusLockEnabled: boolean;
  blockedApps: BlockedAppId[];
  status: TaskStatus;
  proofStatus: ProofStatus;
  lastProof?: ProofVerificationRecord;
  aiTip?: string;
  completedAtIso?: string;
  blockedMinutesSaved?: number;
  forceLocked?: boolean;
  createdAtIso: string;
}

export interface ScheduleStreakState {
  streakDays: number;
  lastCompletedDateKey: string | null;
  totalBlockedMinutesSaved: number;
  totalVerifiedTasks: number;
}

export interface DailyTimetableStats {
  totalPlanned: number;
  completed: number;
  activeLockedCount: number;
  streakDays: number;
  blockedMinutesSaved: number;
  plannedMinutes: number;
  completedMinutes: number;
}

export interface FocusGuardState {
  activeLockedTasks: ScheduledTask[];
  armedTasks: ScheduledTask[];
  primaryLockedTask: ScheduledTask | null;
  blockedAppIds: BlockedAppId[];
  blockedAppCentreIds: string[];
  blockedPackages: string[];
  overdueSeconds: number;
  shieldStatus: ShieldStatus;
}

export const SCHEDULE_TASKS_STORAGE_KEY = 'jarvis_cq_schedule_tasks_v1';
export const SCHEDULE_STREAK_STORAGE_KEY = 'jarvis_cq_schedule_streak_v1';
export const SCHEDULE_UPDATED_EVENT = 'jarvis-schedule-updated';

export const DEFAULT_STREAK_STATE: ScheduleStreakState = {
  streakDays: 0,
  lastCompletedDateKey: null,
  totalBlockedMinutesSaved: 0,
  totalVerifiedTasks: 0,
};

export function getBlockedAppOption(id: BlockedAppId): BlockedAppOption | undefined {
  return BLOCKED_APP_OPTIONS.find((opt) => opt.id === id);
}

export function getTodayDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function timeHHMMToMinutes(hhmm: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!match) return 0;
  const h = Math.min(23, Math.max(0, Number.parseInt(match[1], 10) || 0));
  const m = Math.min(59, Math.max(0, Number.parseInt(match[2], 10) || 0));
  return h * 60 + m;
}

export function minutesToHHMM(totalMins: number): string {
  const clamped = ((Math.round(totalMins) % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatTime12Hour(hhmm: string): string {
  const total = timeHHMMToMinutes(hhmm);
  const h24 = Math.floor(total / 60);
  const m = total % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function computeEndTimeHHMM(startHHMM: string, durationMinutes: number): string {
  const start = timeHHMMToMinutes(startHHMM);
  const dur = Math.max(5, Math.min(480, Math.round(durationMinutes || 30)));
  return minutesToHHMM(start + dur);
}

export function formatOverdueDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

function makeSubtaskId(idx: number): string {
  return `st_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
}

export function estimateTaskPlanOffline(
  title: string,
  difficulty: TaskDifficulty = 'medium',
): { estimatedMinutes: number; subtasks: ScheduleSubtask[]; aiTip: string } {
  const clean = title.trim() || 'Focus Task';
  const lower = clean.toLowerCase();
  const mult = difficulty === 'easy' ? 0.75 : difficulty === 'hard' ? 1.35 : 1;

  const isMathOrStudy =
    /\b(math|maths|chapter|ch\b|study|padhai|practice|homework|exam|test|revision|notes|science|physics|chemistry|english|reading|book|lecture|quiz)\b/i.test(
      lower,
    );
  const isClean =
    /\b(clean|cleaning|room|saaf|safai|desk|tidy|organize|arrange|wash|laundry|kitchen)\b/i.test(
      lower,
    );
  const isCoding =
    /\b(code|coding|program|app|build|bug|fix|project|design|github|api|script|website)\b/i.test(
      lower,
    );
  const isWorkout =
    /\b(workout|exercise|gym|run|walk|yoga|stretch|fitness|cardio|pushup)\b/i.test(lower);

  let baseMins = 30;
  let stepTitles: string[] = [];
  let aiTip = 'Silence notifications, work in one focused sprint, and snap a clear proof photo when finished.';

  if (isMathOrStudy) {
    baseMins = 45;
    stepTitles = [
      'Gather notebook, formulas & textbook page',
      'Review key concepts & solved examples (10m)',
      'Solve core practice questions without phone',
      'Double-check mistakes & highlight weak points',
    ];
    aiTip = 'Keep your phone face-down while solving problems; write steps clearly so your proof photo is easy to verify.';
  } else if (isClean) {
    baseMins = 35;
    stepTitles = [
      'Pick up trash, wrappers & loose clothes',
      'Clear and wipe desk / flat surfaces',
      'Organize books, cables & daily items',
      'Quick sweep & snap final tidy room photo',
    ];
    aiTip = 'Work corner-to-corner using a 10-minute speed timer—seeing one clear zone boosts momentum fast.';
  } else if (isCoding) {
    baseMins = 50;
    stepTitles = [
      'Define the exact goal & edge cases in 3 bullets',
      'Implement core logic in small clean steps',
      'Test edge cases & fix any errors',
      'Review output & capture completion screenshot/photo',
    ];
    aiTip = 'Ship one working slice first before optimizing. Keep Shorts & Reels locked until tests pass.';
  } else if (isWorkout) {
    baseMins = 30;
    stepTitles = [
      'Warm up joints & light mobility (5m)',
      'Complete main workout sets with steady pace',
      'Cool down stretching & hydration',
    ];
    aiTip = 'Focus on form over speed—log your finished timer or workout setup as proof.';
  } else {
    baseMins = 30;
    stepTitles = [
      `Prepare materials for "${clean}"`,
      'Complete the first focused 15-minute sprint',
      'Finish remaining details & verify quality',
      'Capture a clear completion proof photo',
    ];
  }

  const estimatedMinutes = Math.max(10, Math.min(180, Math.round((baseMins * mult) / 5) * 5));
  const perStep = Math.max(5, Math.round(estimatedMinutes / stepTitles.length));
  const subtasks: ScheduleSubtask[] = stepTitles.map((t, i) => ({
    id: makeSubtaskId(i),
    title: t,
    done: false,
    estMinutes: perStep,
  }));

  return { estimatedMinutes, subtasks, aiTip };
}

export function buildAiTaskPlanPrompt(title: string, difficulty: TaskDifficulty): string {
  return [
    `Create a realistic focus plan for the task: "${title.trim()}" (difficulty: ${difficulty}).`,
    'Reply ONLY with valid JSON (no markdown fences) matching this exact schema:',
    '{"estimatedMinutes": 45, "subtasks": ["step 1", "step 2", "step 3", "step 4"], "aiTip": "one concise motivating focus tip"}',
    'Rules: estimatedMinutes between 10 and 180 (multiple of 5); 3 to 5 concrete, short, actionable subtasks; match user language (English or Hinglish).',
  ].join('\n');
}

function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = String(rawText || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Try extracting embedded JSON object
  }
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(trimmed.slice(start, end + 1));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function parseAiTaskPlanJson(
  rawText: string,
  fallbackTitle: string,
  difficulty: TaskDifficulty,
): { estimatedMinutes: number; subtasks: ScheduleSubtask[]; aiTip: string } {
  const fallback = estimateTaskPlanOffline(fallbackTitle, difficulty);
  const obj = extractJsonObject(rawText);
  if (!obj) return fallback;

  const rawMins = Number(obj.estimatedMinutes);
  const estimatedMinutes = Number.isFinite(rawMins)
    ? Math.max(10, Math.min(180, Math.round(rawMins / 5) * 5))
    : fallback.estimatedMinutes;

  const rawSteps = Array.isArray(obj.subtasks)
    ? obj.subtasks
        .map((s) => (typeof s === 'string' ? s.trim() : ''))
        .filter((s) => s.length > 0)
        .slice(0, 6)
    : [];

  const subtasks: ScheduleSubtask[] =
    rawSteps.length >= 2
      ? rawSteps.map((s, i) => ({
          id: makeSubtaskId(i),
          title: s,
          done: false,
          estMinutes: Math.max(5, Math.round(estimatedMinutes / rawSteps.length)),
        }))
      : fallback.subtasks;

  const aiTip =
    typeof obj.aiTip === 'string' && obj.aiTip.trim().length > 4
      ? obj.aiTip.trim().slice(0, 220)
      : fallback.aiTip;

  return { estimatedMinutes, subtasks, aiTip };
}

export function getTaskProgressPercent(task: ScheduledTask): number {
  if (task.status === 'completed' || task.proofStatus === 'verified') return 100;
  if (!task.subtasks.length) return 0;
  const doneCount = task.subtasks.filter((s) => s.done).length;
  return Math.round((doneCount / task.subtasks.length) * 100);
}

export function getTaskEndEpochMs(task: ScheduledTask): number {
  const [y, m, d] = task.dateKey.split('-').map((n) => Number.parseInt(n, 10));
  const endMins = timeHHMMToMinutes(task.endTimeHHMM);
  const startMins = timeHHMMToMinutes(task.startTimeHHMM);
  const extraDay = endMins < startMins ? 1 : 0;
  return new Date(y, (m || 1) - 1, (d || 1) + extraDay, Math.floor(endMins / 60), endMins % 60, 0, 0).getTime();
}

export function isTaskOverdue(task: ScheduledTask, now: Date = new Date()): boolean {
  if (task.status === 'completed' || task.proofStatus === 'verified') return false;
  if (task.forceLocked) return true;
  const today = getTodayDateKey(now);
  if (task.dateKey < today) return true;
  if (task.dateKey > today) return false;
  return now.getTime() >= getTaskEndEpochMs(task);
}

export function getTaskOverdueSeconds(task: ScheduledTask, now: Date = new Date()): number {
  if (task.status === 'completed' || task.proofStatus === 'verified') return 0;
  const diffSec = Math.floor((now.getTime() - getTaskEndEpochMs(task)) / 1000);
  if (diffSec > 0) return diffSec;
  return task.forceLocked ? 1 : 0;
}

export function evaluateTaskShieldStatus(task: ScheduledTask, now: Date = new Date()): ShieldStatus {
  if (task.status === 'completed' || task.proofStatus === 'verified') return 'UNLOCKED';
  if (!task.focusLockEnabled || task.blockedApps.length === 0) return 'UNLOCKED';
  if (isTaskOverdue(task, now)) return 'ACTIVE LOCK';
  return 'LOCK ARMED';
}

export function evaluateFocusGuardState(
  tasks: ScheduledTask[],
  now: Date = new Date(),
): FocusGuardState {
  const activeLockedTasks = tasks.filter(
    (t) =>
      t.status !== 'completed' &&
      t.proofStatus !== 'verified' &&
      t.focusLockEnabled &&
      t.blockedApps.length > 0 &&
      isTaskOverdue(t, now),
  );
  const armedTasks = tasks.filter(
    (t) =>
      t.status !== 'completed' &&
      t.proofStatus !== 'verified' &&
      t.focusLockEnabled &&
      t.blockedApps.length > 0 &&
      !isTaskOverdue(t, now),
  );

  const blockedAppIdsSet = new Set<BlockedAppId>();
  const blockedCentreSet = new Set<string>();
  const blockedPkgSet = new Set<string>();

  for (const t of activeLockedTasks) {
    for (const appId of t.blockedApps) {
      blockedAppIdsSet.add(appId);
      const opt = getBlockedAppOption(appId);
      if (opt) {
        opt.appCentreIds.forEach((cid) => blockedCentreSet.add(cid));
        opt.packageNames.forEach((pkg) => blockedPkgSet.add(pkg));
      }
    }
  }

  const primaryLockedTask = activeLockedTasks[0] ?? null;
  const overdueSeconds = primaryLockedTask
    ? getTaskOverdueSeconds(primaryLockedTask, now)
    : 0;

  const shieldStatus: ShieldStatus =
    activeLockedTasks.length > 0
      ? 'ACTIVE LOCK'
      : armedTasks.length > 0
        ? 'LOCK ARMED'
        : 'UNLOCKED';

  return {
    activeLockedTasks,
    armedTasks,
    primaryLockedTask,
    blockedAppIds: Array.from(blockedAppIdsSet),
    blockedAppCentreIds: Array.from(blockedCentreSet),
    blockedPackages: Array.from(blockedPkgSet),
    overdueSeconds,
    shieldStatus,
  };
}

export function getDailyTimetableStats(
  tasks: ScheduledTask[],
  streak: ScheduleStreakState,
  dateKey: string = getTodayDateKey(),
  now: Date = new Date(),
): DailyTimetableStats {
  const todayTasks = tasks.filter((t) => t.dateKey === dateKey);
  const completed = todayTasks.filter((t) => t.status === 'completed' || t.proofStatus === 'verified');
  const activeLockedCount = todayTasks.filter(
    (t) => evaluateTaskShieldStatus(t, now) === 'ACTIVE LOCK',
  ).length;
  const plannedMinutes = todayTasks.reduce((sum, t) => sum + t.estimatedMinutes, 0);
  const completedMinutes = completed.reduce((sum, t) => sum + t.estimatedMinutes, 0);

  return {
    totalPlanned: todayTasks.length,
    completed: completed.length,
    activeLockedCount,
    streakDays: streak.streakDays,
    blockedMinutesSaved: streak.totalBlockedMinutesSaved,
    plannedMinutes,
    completedMinutes,
  };
}

export function buildProofVerificationPrompt(task: ScheduledTask): string {
  const stepsText = task.subtasks.map((s) => `- ${s.title}`).join('\n');
  return [
    'You are JARVIS Proof-Lock Verifier. Inspect this submitted photo honestly and strictly.',
    `Assigned task: "${task.title}"`,
    stepsText ? `Expected steps:\n${stepsText}` : '',
    'Does this image show real, plausible proof of work or completion for the assigned task (e.g., solved notebook pages for math, tidy room/desk for cleaning, code screen for coding, finished activity)?',
    'Reject blurry black screens, blank walls, unrelated selfies, memes, or random screenshots.',
    'Reply ONLY with valid JSON (no markdown):',
    '{"verified": true, "confidence": 85, "feedback": "short crisp verdict", "missing": "if rejected, explain what is missing"}',
  ]
    .filter(Boolean)
    .join('\n');
}

export function parseProofVerificationResponse(rawText: string): {
  verified: boolean;
  confidence: number;
  feedback: string;
  missing?: string;
} {
  const obj = extractJsonObject(rawText);
  if (!obj) {
    const lower = String(rawText || '').toLowerCase();
    const likelyPass = /\b(verified|approved|matches|valid proof|pass)\b/.test(lower) &&
      !/\b(not valid|reject|fail|unrelated|blurry|unclear|does not match)\b/.test(lower);
    return {
      verified: likelyPass,
      confidence: likelyPass ? 65 : 25,
      feedback: String(rawText || 'Could not verify photo clearly.').trim().slice(0, 220),
      missing: likelyPass ? undefined : 'Submit a clearer photo showing the completed work.',
    };
  }
  const verified = Boolean(obj.verified);
  const confRaw = Number(obj.confidence);
  const confidence = Number.isFinite(confRaw) ? Math.max(0, Math.min(100, Math.round(confRaw))) : verified ? 80 : 30;
  const feedback =
    typeof obj.feedback === 'string' && obj.feedback.trim()
      ? obj.feedback.trim().slice(0, 220)
      : verified
        ? 'Proof matches the assigned task. Unlocking focus shield.'
        : 'Photo does not clearly prove task completion.';
  const missing =
    !verified && typeof obj.missing === 'string' && obj.missing.trim()
      ? obj.missing.trim().slice(0, 200)
      : !verified
        ? 'Please upload a brighter, closer photo of the finished task.'
        : undefined;

  return { verified, confidence, feedback, missing };
}

export function evaluateProofOfflineFallback(meta: {
  width: number;
  height: number;
  byteSize: number;
  taskTitle: string;
  allSubtasksDone?: boolean;
}): ProofVerificationRecord {
  const checkedAtIso = new Date().toISOString();
  if (meta.byteSize < 4_000 || meta.width < 120 || meta.height < 120) {
    return {
      verified: false,
      confidence: 12,
      feedback: 'Photo resolution or file size is too low to verify.',
      missing: 'Capture a clear, well-lit photo (at least 120×120 px) showing your finished work.',
      source: 'offline_heuristic',
      checkedAtIso,
    };
  }

  return {
    verified: true,
    confidence: meta.allSubtasksDone ? 78 : 66,
    feedback: `Offline check accepted for "${meta.taskTitle}". Add a Gemini API key in Settings → AI Brain for AI Vision verification.`,
    source: 'offline_heuristic',
    checkedAtIso,
  };
}

export function generateOfflineTaskHelp(task: ScheduledTask): string {
  const remaining = task.subtasks.filter((s) => !s.done);
  const nextStep = remaining[0]?.title || 'Capture your final proof photo';
  const baseTip = task.aiTip || estimateTaskPlanOffline(task.title, task.difficulty).aiTip;
  return `Next best move: ${nextStep}. Tip: ${baseTip} (${remaining.length} step${remaining.length === 1 ? '' : 's'} left)`;
}

export function recordTaskCompletionStreak(
  streak: ScheduleStreakState,
  dateKey: string = getTodayDateKey(),
  minutesSaved = 0,
): ScheduleStreakState {
  let nextStreakDays = streak.streakDays;
  if (streak.lastCompletedDateKey !== dateKey) {
    if (!streak.lastCompletedDateKey) {
      nextStreakDays = 1;
    } else {
      const prev = new Date(`${streak.lastCompletedDateKey}T00:00:00`);
      const curr = new Date(`${dateKey}T00:00:00`);
      const diffDays = Math.round((curr.getTime() - prev.getTime()) / 86_400_000);
      nextStreakDays = diffDays === 1 ? streak.streakDays + 1 : diffDays > 1 ? 1 : streak.streakDays;
    }
  }
  return {
    streakDays: Math.max(1, nextStreakDays),
    lastCompletedDateKey: dateKey,
    totalBlockedMinutesSaved: streak.totalBlockedMinutesSaved + Math.max(0, Math.round(minutesSaved)),
    totalVerifiedTasks: streak.totalVerifiedTasks + 1,
  };
}

export function sortTasksChronologically(tasks: ScheduledTask[]): ScheduledTask[] {
  return [...tasks].sort((a, b) => {
    if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey);
    return timeHHMMToMinutes(a.startTimeHHMM) - timeHHMMToMinutes(b.startTimeHHMM);
  });
}

export function createStarterTasks(now: Date = new Date()): ScheduledTask[] {
  const dateKey = getTodayDateKey(now);
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const slot1Start = minutesToHHMM(Math.max(360, Math.min(1320, Math.floor((nowMins + 15) / 15) * 15)));
  const plan1 = estimateTaskPlanOffline('Math Chapter 5 practice', 'medium');
  const slot2Start = computeEndTimeHHMM(slot1Start, plan1.estimatedMinutes + 15);
  const plan2 = estimateTaskPlanOffline('Room clean karna', 'easy');

  return [
    {
      id: 'starter_math_ch5',
      title: 'Math Chapter 5 practice',
      difficulty: 'medium',
      estimatedMinutes: plan1.estimatedMinutes,
      startTimeHHMM: slot1Start,
      endTimeHHMM: computeEndTimeHHMM(slot1Start, plan1.estimatedMinutes),
      dateKey,
      subtasks: plan1.subtasks,
      focusLockEnabled: true,
      blockedApps: ['youtube_shorts', 'games', 'instagram_reels'],
      status: 'planned',
      proofStatus: 'none',
      aiTip: plan1.aiTip,
      createdAtIso: now.toISOString(),
    },
    {
      id: 'starter_room_clean',
      title: 'Room clean karna',
      difficulty: 'easy',
      estimatedMinutes: plan2.estimatedMinutes,
      startTimeHHMM: slot2Start,
      endTimeHHMM: computeEndTimeHHMM(slot2Start, plan2.estimatedMinutes),
      dateKey,
      subtasks: plan2.subtasks,
      focusLockEnabled: true,
      blockedApps: ['youtube_shorts', 'instagram_reels'],
      status: 'planned',
      proofStatus: 'none',
      aiTip: plan2.aiTip,
      createdAtIso: now.toISOString(),
    },
  ];
}

export function emitScheduleUpdated(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(SCHEDULE_UPDATED_EVENT));
  } catch {
    // Ignore event errors
  }
}

export function loadScheduleTasks(): ScheduledTask[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SCHEDULE_TASKS_STORAGE_KEY);
    if (raw === null) {
      const seeded = createStarterTasks();
      saveScheduleTasks(seeded);
      return seeded;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ScheduledTask =>
        Boolean(item) &&
        typeof (item as ScheduledTask).id === 'string' &&
        typeof (item as ScheduledTask).title === 'string' &&
        Array.isArray((item as ScheduledTask).subtasks),
    );
  } catch {
    return [];
  }
}

export function saveScheduleTasks(tasks: ScheduledTask[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SCHEDULE_TASKS_STORAGE_KEY, JSON.stringify(tasks.slice(0, 120)));
    emitScheduleUpdated();
  } catch {
    // Ignore storage quota errors
  }
}

export function loadScheduleStreak(): ScheduleStreakState {
  if (typeof window === 'undefined') return { ...DEFAULT_STREAK_STATE };
  try {
    const raw = window.localStorage.getItem(SCHEDULE_STREAK_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STREAK_STATE };
    const parsed = JSON.parse(raw) as Partial<ScheduleStreakState>;
    return {
      streakDays: typeof parsed.streakDays === 'number' && parsed.streakDays >= 0 ? parsed.streakDays : 0,
      lastCompletedDateKey: typeof parsed.lastCompletedDateKey === 'string' ? parsed.lastCompletedDateKey : null,
      totalBlockedMinutesSaved:
        typeof parsed.totalBlockedMinutesSaved === 'number' && parsed.totalBlockedMinutesSaved >= 0
          ? parsed.totalBlockedMinutesSaved
          : 0,
      totalVerifiedTasks:
        typeof parsed.totalVerifiedTasks === 'number' && parsed.totalVerifiedTasks >= 0
          ? parsed.totalVerifiedTasks
          : 0,
    };
  } catch {
    return { ...DEFAULT_STREAK_STATE };
  }
}

export function saveScheduleStreak(streak: ScheduleStreakState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SCHEDULE_STREAK_STORAGE_KEY, JSON.stringify(streak));
    emitScheduleUpdated();
  } catch {
    // Ignore storage errors
  }
}
