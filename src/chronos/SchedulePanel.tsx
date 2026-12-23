import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Flame,
  HelpCircle,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { generateDirectGeminiText, getSavedGeminiKeyStatus } from '../lib/directGemini';
import {
  BLOCKED_APP_OPTIONS,
  DEFAULT_BLOCKED_APPS,
  buildAiTaskPlanPrompt,
  buildProofVerificationPrompt,
  computeEndTimeHHMM,
  estimateTaskPlanOffline,
  evaluateFocusGuardState,
  evaluateProofOfflineFallback,
  evaluateTaskShieldStatus,
  formatOverdueDuration,
  formatTime12Hour,
  generateOfflineTaskHelp,
  getBlockedAppOption,
  getDailyTimetableStats,
  getTaskOverdueSeconds,
  getTaskProgressPercent,
  getTodayDateKey,
  minutesToHHMM,
  parseAiTaskPlanJson,
  parseProofVerificationResponse,
  sortTasksChronologically,
  timeHHMMToMinutes,
  type BlockedAppId,
  type ProofVerificationRecord,
  type ScheduleStreakState,
  type ScheduledTask,
  type TaskDifficulty,
} from '../utils/chronosSchedule';
import { soundEngine } from './soundEngine';
import type { SuiteThemeDef } from './types';

interface SchedulePanelProps {
  theme: SuiteThemeDef;
  use24Hour: boolean;
  tasks: ScheduledTask[];
  streak: ScheduleStreakState;
  now: Date;
  proofModalTaskId: string | null;
  onChangeProofModalTaskId: (id: string | null) => void;
  onAddTask: (task: ScheduledTask) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onToggleFocusLock: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onPreviewLockTask: (taskId: string) => void;
  onRecordProofResult: (taskId: string, result: ProofVerificationRecord) => void;
  onOpenLockOverlay: () => void;
  onToast: (msg: string) => void;
}

const CONFETTI_VECTORS = [
  { dx: -68, dy: -56, c: '#00f0ff' },
  { dx: -40, dy: -82, c: '#ffb703' },
  { dx: 0, dy: -92, c: '#00f59b' },
  { dx: 42, dy: -80, c: '#e040fb' },
  { dx: 70, dy: -52, c: '#00f0ff' },
  { dx: -76, dy: -10, c: '#00f59b' },
  { dx: 78, dy: -14, c: '#ffb703' },
  { dx: -52, dy: 44, c: '#e040fb' },
  { dx: 54, dy: 42, c: '#00f0ff' },
  { dx: 12, dy: -66, c: '#00f59b' },
  { dx: -20, dy: -64, c: '#ffb703' },
  { dx: 24, dy: 50, c: '#00f59b' },
];

function ProgressRing({ percent, color }: { percent: number; color: string }) {
  const r = 17;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ - (Math.max(0, Math.min(100, percent)) / 100) * circ;
  return (
    <div className="relative w-11 h-11 shrink-0 flex items-center justify-center">
      <svg viewBox="0 0 42 42" className="w-11 h-11 -rotate-90" aria-hidden="true">
        <circle cx="21" cy="21" r={r} fill="none" stroke="rgba(148,163,184,0.18)" strokeWidth="3.2" />
        <circle
          cx="21"
          cy="21"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={dashOffset}
          style={{ transition: 'stroke-dashoffset 320ms ease' }}
        />
      </svg>
      <span className="absolute text-[10px] font-mono font-bold text-slate-100 tabular-nums">
        {percent}%
      </span>
    </div>
  );
}

function readFileAsDataUrl(file: File): Promise<{ dataUrl: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image file.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        // Compress gently to keep Gemini payload fast on 6 GB phones
        const maxSide = 1024;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round((img.width || 1) * scale));
        const h = Math.max(1, Math.round((img.height || 1) * scale));
        try {
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve({ dataUrl, width: img.width, height: img.height });
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const compressed = canvas.toDataURL('image/jpeg', 0.78);
          resolve({ dataUrl: compressed, width: img.width, height: img.height });
        } catch {
          resolve({ dataUrl, width: img.width, height: img.height });
        }
      };
      img.onerror = () => resolve({ dataUrl, width: 0, height: 0 });
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function SchedulePanel({
  theme,
  use24Hour,
  tasks,
  streak,
  now,
  proofModalTaskId,
  onChangeProofModalTaskId,
  onAddTask,
  onToggleSubtask,
  onToggleFocusLock,
  onDeleteTask,
  onPreviewLockTask,
  onRecordProofResult,
  onOpenLockOverlay,
  onToast,
}: SchedulePanelProps) {
  const [title, setTitle] = useState('');
  const [difficulty, setDifficulty] = useState<TaskDifficulty>('medium');
  const [startTime, setStartTime] = useState(() =>
    minutesToHHMM(Math.floor((now.getHours() * 60 + now.getMinutes() + 10) / 15) * 15),
  );
  const [focusLockEnabled, setFocusLockEnabled] = useState(true);
  const [selectedBlockedApps, setSelectedBlockedApps] = useState<BlockedAppId[]>(
    () => [...DEFAULT_BLOCKED_APPS],
  );
  const [planning, setPlanning] = useState(false);

  // Per-task Ask AI Help panel state
  const [openHelpTaskId, setOpenHelpTaskId] = useState<string | null>(null);
  const [helpLoadingId, setHelpLoadingId] = useState<string | null>(null);
  const [helpAnswers, setHelpAnswers] = useState<Record<string, { text: string; source: string }>>({});

  // Proof Photo Verification modal state
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [proofScanning, setProofScanning] = useState(false);
  const [proofResult, setProofResult] = useState<ProofVerificationRecord | null>(null);
  const [showConfetti, setShowConfetti] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const todayKey = getTodayDateKey(now);
  const guard = useMemo(() => evaluateFocusGuardState(tasks, now), [tasks, now]);
  const stats = useMemo(
    () => getDailyTimetableStats(tasks, streak, todayKey, now),
    [tasks, streak, todayKey, now],
  );
  const sortedTasks = useMemo(() => sortTasksChronologically(tasks), [tasks]);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const proofTask = useMemo(
    () => (proofModalTaskId ? tasks.find((t) => t.id === proofModalTaskId) || null : null),
    [tasks, proofModalTaskId],
  );

  // Reset modal preview when opening for a new task
  useEffect(() => {
    setProofPreviewUrl(null);
    setProofScanning(false);
    setProofResult(null);
    setShowConfetti(false);
  }, [proofModalTaskId]);

  const formatSlot = (hhmm: string) => (use24Hour ? hhmm : formatTime12Hour(hhmm));

  const toggleBlockedAppChip = (id: BlockedAppId) => {
    soundEngine.playClick();
    setSelectedBlockedApps((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handlePlanTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      onToast('Enter a task name first');
      return;
    }

    setPlanning(true);
    soundEngine.playToggle(true);

    let plan = estimateTaskPlanOffline(cleanTitle, difficulty);
    let usedGemini = false;
    try {
      const keyStatus = getSavedGeminiKeyStatus();
      if (keyStatus.hasKey && navigator.onLine) {
        const res = await generateDirectGeminiText({
          requestId: `cq_plan_${Date.now()}`,
          prompt: buildAiTaskPlanPrompt(cleanTitle, difficulty),
          taskKind: 'routine',
        });
        plan = parseAiTaskPlanJson(res.text, cleanTitle, difficulty);
        usedGemini = true;
      }
    } catch {
      // Seamless offline fallback on ₹0 / quota / offline
    }

    const newTask: ScheduledTask = {
      id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      difficulty,
      estimatedMinutes: plan.estimatedMinutes,
      startTimeHHMM: startTime,
      endTimeHHMM: computeEndTimeHHMM(startTime, plan.estimatedMinutes),
      dateKey: todayKey,
      subtasks: plan.subtasks,
      focusLockEnabled,
      blockedApps: focusLockEnabled ? selectedBlockedApps : [],
      status: 'planned',
      proofStatus: 'none',
      aiTip: plan.aiTip,
      createdAtIso: new Date().toISOString(),
    };

    onAddTask(newTask);
    setTitle('');
    setStartTime(computeEndTimeHHMM(startTime, plan.estimatedMinutes + 10));
    setPlanning(false);
    onToast(
      usedGemini
        ? `AI planned "${cleanTitle}" (${plan.estimatedMinutes}m)`
        : `Planned "${cleanTitle}" (${plan.estimatedMinutes}m · Offline AI)`,
    );
  };

  const handleAskAiHelp = async (task: ScheduledTask) => {
    if (openHelpTaskId === task.id && helpAnswers[task.id]) {
      setOpenHelpTaskId(null);
      return;
    }
    soundEngine.playClick();
    setOpenHelpTaskId(task.id);
    setHelpLoadingId(task.id);

    let text = generateOfflineTaskHelp(task);
    let source = 'Offline Coach';

    try {
      const keyStatus = getSavedGeminiKeyStatus();
      if (keyStatus.hasKey && navigator.onLine) {
        const remaining = task.subtasks
          .filter((s) => !s.done)
          .map((s) => `- ${s.title}`)
          .join('\n');
        const res = await generateDirectGeminiText({
          requestId: `cq_help_${Date.now()}`,
          prompt: `Task: "${task.title}" (${task.estimatedMinutes} min, ${task.difficulty}).\nRemaining steps:\n${remaining || 'Final check & proof photo'}\nGive ONE short, practical focus hint + quick summary in 2 concise sentences. Match the language of the task (English/Hinglish).`,
          taskKind: 'voice_reply',
        });
        if (res.text.trim()) {
          text = res.text.trim().slice(0, 360);
          source = `Gemini (${res.modelUsed})`;
        }
      }
    } catch {
      // Fall back cleanly to offline coach tip
    }

    setHelpAnswers((prev) => ({ ...prev, [task.id]: { text, source } }));
    setHelpLoadingId(null);
  };

  const handleProofFileSelected = async (file: File | null) => {
    if (!file || !proofTask) return;
    soundEngine.playLaserSweep();
    setProofResult(null);
    setShowConfetti(false);
    setProofScanning(true);

    try {
      const { dataUrl, width, height } = await readFileAsDataUrl(file);
      setProofPreviewUrl(dataUrl);

      // Brief dramatic scan beat so the laser animation reads crisply
      const scanDelay = new Promise((r) => window.setTimeout(r, 1200));

      let verification: ProofVerificationRecord | null = null;
      const keyStatus = getSavedGeminiKeyStatus();

      if (keyStatus.hasKey && navigator.onLine && dataUrl.startsWith('data:image/')) {
        try {
          const geminiPromise = generateDirectGeminiText({
            requestId: `cq_proof_${Date.now()}`,
            prompt: buildProofVerificationPrompt(proofTask),
            taskKind: 'screen_vision',
            imageParts: [{ mimeType: 'image/jpeg', base64Data: dataUrl }],
          });
          const [res] = await Promise.all([geminiPromise, scanDelay]);
          const parsed = parseProofVerificationResponse(res.text);
          verification = {
            ...parsed,
            source: 'gemini_vision',
            modelUsed: res.modelUsed,
            checkedAtIso: new Date().toISOString(),
          };
        } catch {
          await scanDelay;
          verification = evaluateProofOfflineFallback({
            width,
            height,
            byteSize: file.size,
            taskTitle: proofTask.title,
            allSubtasksDone: proofTask.subtasks.every((s) => s.done),
          });
        }
      } else {
        await scanDelay;
        verification = evaluateProofOfflineFallback({
          width,
          height,
          byteSize: file.size,
          taskTitle: proofTask.title,
          allSubtasksDone: proofTask.subtasks.every((s) => s.done),
        });
      }

      setProofScanning(false);
      setProofResult(verification);
      onRecordProofResult(proofTask.id, verification);

      if (verification.verified) {
        soundEngine.playProofSuccess();
        setShowConfetti(true);
        onToast('Proof verified! Focus shield unlocked (+1 Streak)');
        window.setTimeout(() => setShowConfetti(false), 1200);
      } else {
        soundEngine.playError();
        onToast('Proof not clear enough — apps stay locked');
      }
    } catch {
      setProofScanning(false);
      const failRec: ProofVerificationRecord = {
        verified: false,
        confidence: 0,
        feedback: 'Unable to read this photo file.',
        missing: 'Please try taking a fresh photo or uploading a valid JPEG/PNG image.',
        source: 'offline_heuristic',
        checkedAtIso: new Date().toISOString(),
      };
      setProofResult(failRec);
      soundEngine.playError();
    }
  };

  // Compute where to place the live "NOW" divider in the sorted timetable
  const nowInsertIndex = useMemo(() => {
    let idx = sortedTasks.length;
    for (let i = 0; i < sortedTasks.length; i += 1) {
      if (timeHHMMToMinutes(sortedTasks[i].startTimeHHMM) > nowMinutes) {
        idx = i;
        break;
      }
    }
    return idx;
  }, [sortedTasks, nowMinutes]);

  const nowTimeLabel = formatSlot(minutesToHHMM(nowMinutes));

  return (
    <div className="cq-panel-enter space-y-5" data-testid="chronos-schedule-panel">
      {/* Daily Timetable Summary Card */}
      <section className="cq-glass-accent rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 shrink-0" style={{ color: theme.hex }} aria-hidden="true" />
            <h2 className="text-sm sm:text-base font-bold text-slate-100 truncate">
              AI Timetable &amp; Proof-Lock
            </h2>
          </div>

          <button
            type="button"
            data-testid="schedule-shield-badge"
            onClick={() => {
              if (guard.shieldStatus === 'ACTIVE LOCK') {
                onOpenLockOverlay();
              } else {
                onToast(
                  guard.shieldStatus === 'LOCK ARMED'
                    ? `${guard.armedTasks.length} task(s) armed with Focus Lock`
                    : 'No active Focus Locks right now',
                );
              }
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider border cursor-pointer shrink-0 ${
              guard.shieldStatus === 'ACTIVE LOCK'
                ? 'bg-rose-500/20 text-rose-200 border-rose-400/70 cq-focus-lock-pulse'
                : guard.shieldStatus === 'LOCK ARMED'
                  ? 'bg-amber-500/15 text-amber-200 border-amber-400/50'
                  : 'bg-emerald-500/15 text-emerald-200 border-emerald-400/40'
            }`}
          >
            {guard.shieldStatus === 'ACTIVE LOCK' ? (
              <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
            ) : guard.shieldStatus === 'LOCK ARMED' ? (
              <Shield className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{guard.shieldStatus}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-2xl bg-slate-950/70 border border-slate-800/80 px-3 py-2.5">
            <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
              Total Planned
            </p>
            <p className="mt-1 font-mono tabular-nums text-lg font-bold text-slate-100">
              {stats.totalPlanned}
              <span className="text-xs font-normal text-slate-400 ml-1">
                ({stats.plannedMinutes}m)
              </span>
            </p>
          </div>
          <div className="rounded-2xl bg-slate-950/70 border border-slate-800/80 px-3 py-2.5">
            <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
              Completed
            </p>
            <p
              className="mt-1 font-mono tabular-nums text-lg font-bold"
              style={{ color: theme.hex }}
            >
              {stats.completed}
              <span className="text-xs font-normal text-slate-400 ml-1">
                / {stats.totalPlanned}
              </span>
            </p>
          </div>
          <div className="rounded-2xl bg-slate-950/70 border border-slate-800/80 px-3 py-2.5">
            <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1">
              <Flame className="w-3 h-3 text-amber-400" aria-hidden="true" />
              Streak Days
            </p>
            <p className="mt-1 font-mono tabular-nums text-lg font-bold text-amber-300">
              {stats.streakDays}
            </p>
          </div>
          <div className="rounded-2xl bg-slate-950/70 border border-slate-800/80 px-3 py-2.5">
            <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
              Blocked Saved
            </p>
            <p className="mt-1 font-mono tabular-nums text-lg font-bold text-emerald-300">
              {stats.blockedMinutesSaved}m
            </p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* AI Task Planner Form */}
        <form
          onSubmit={(e) => void handlePlanTask(e)}
          className="lg:col-span-5 cq-glass-accent rounded-3xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Plus className="w-4 h-4" style={{ color: theme.hex }} aria-hidden="true" />
              AI Task Planner
            </h3>
            <span className="text-[10px] font-mono text-slate-400">Auto-estimates duration</span>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs text-slate-400">Task</span>
            <input
              type="text"
              data-testid="schedule-task-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder='e.g. "Math Chapter 5 practice" or "Room clean karna"'
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950/80 border border-slate-700/75 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/70"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs text-slate-400">Start Time</span>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950/80 border border-slate-700/75 font-mono tabular-nums text-sm text-slate-100 focus:outline-none focus:border-cyan-400/70"
              />
            </label>
            <div className="space-y-1.5">
              <span className="text-xs text-slate-400 block">Difficulty</span>
              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-slate-950/80 border border-slate-700/75">
                {(['easy', 'medium', 'hard'] as TaskDifficulty[]).map((d) => {
                  const active = difficulty === d;
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        setDifficulty(d);
                      }}
                      className={`py-1.5 rounded-lg text-[10px] font-semibold capitalize cursor-pointer transition-all ${
                        active ? 'text-slate-950' : 'text-slate-400 hover:text-white'
                      }`}
                      style={active ? { background: theme.hex } : undefined}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Focus Lock Toggle & App Selector */}
          <div className="rounded-2xl bg-slate-950/65 border border-slate-800/80 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Lock
                  className="w-3.5 h-3.5 shrink-0"
                  style={{ color: focusLockEnabled ? '#fbbf24' : '#64748b' }}
                  aria-hidden="true"
                />
                <span className="text-xs font-semibold text-slate-200 truncate">
                  Strict Focus Lock
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={focusLockEnabled}
                onClick={() => {
                  soundEngine.playToggle(!focusLockEnabled);
                  setFocusLockEnabled((v) => !v);
                }}
                className={`relative w-10 h-5 rounded-full transition-colors cursor-pointer shrink-0 ${
                  focusLockEnabled ? 'bg-amber-400' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`absolute top-0.5 w-4 h-4 rounded-full bg-slate-950 transition-transform ${
                    focusLockEnabled ? 'left-5.5' : 'left-0.5'
                  }`}
                />
              </button>
            </div>

            {focusLockEnabled && (
              <div className="space-y-2">
                <p className="text-[11px] text-slate-400">
                  Block if overdue until photo proof is verified:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {BLOCKED_APP_OPTIONS.map((opt) => {
                    const active = selectedBlockedApps.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => toggleBlockedAppChip(opt.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-all ${
                          active
                            ? 'bg-rose-500/20 text-rose-200 border-rose-400/60'
                            : 'bg-slate-900/70 text-slate-400 border-slate-700/70 hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={planning || !title.trim()}
            data-testid="schedule-plan-submit-btn"
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold text-slate-950 disabled:opacity-50 cursor-pointer transition-all"
            style={{
              background: theme.hex,
              boxShadow: `0 0 22px rgba(${theme.rgb}, 0.36)`,
            }}
          >
            {planning ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                Planning…
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                Plan with AI &amp; Add to Timetable
              </>
            )}
          </button>
        </form>

        {/* Visual Daily Timetable Timeline */}
        <div className="lg:col-span-7 space-y-3">
          {sortedTasks.length === 0 ? (
            <div className="cq-glass rounded-3xl p-8 text-center space-y-2">
              <Clock className="w-8 h-8 mx-auto text-slate-500" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-300">No tasks scheduled yet</p>
              <p className="text-xs text-slate-500">
                Add a task on the left to generate steps, duration, and Focus-Lock protection.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {sortedTasks.map((task, idx) => {
                const progress = getTaskProgressPercent(task);
                const shield = evaluateTaskShieldStatus(task, now);
                const isDone = task.status === 'completed' || task.proofStatus === 'verified';
                const overdueSec = shield === 'ACTIVE LOCK' ? getTaskOverdueSeconds(task, now) : 0;
                const showNowLineBefore = idx === nowInsertIndex;
                const helpOpen = openHelpTaskId === task.id;
                const helpData = helpAnswers[task.id];

                return (
                  <div key={task.id} className="space-y-3">
                    {showNowLineBefore && (
                      <div
                        data-testid="schedule-now-line"
                        className="flex items-center gap-2 py-0.5"
                      >
                        <span
                          className="px-2 py-0.5 rounded text-[10px] font-mono font-bold text-slate-950 shrink-0"
                          style={{ background: theme.hex }}
                        >
                          NOW · {nowTimeLabel}
                        </span>
                        <div
                          className="flex-1 h-0.5 rounded-full"
                          style={{
                            background: `linear-gradient(90deg, ${theme.hex}, rgba(${theme.rgb}, 0.08))`,
                            boxShadow: `0 0 12px rgba(${theme.rgb}, 0.6)`,
                          }}
                        />
                      </div>
                    )}

                    <article
                      data-testid={`schedule-task-card-${task.id}`}
                      className={`cq-glass rounded-3xl p-4 sm:p-5 space-y-3.5 transition-all ${
                        shield === 'ACTIVE LOCK'
                          ? 'border-rose-500/65 shadow-[0_0_24px_rgba(244,63,94,0.2)]'
                          : isDone
                            ? 'border-emerald-400/35 opacity-90'
                            : 'border-slate-700/60'
                      }`}
                    >
                      {/* Top Row: Progress Ring + Title + Shield */}
                      <div className="flex items-start gap-3">
                        <ProgressRing
                          percent={progress}
                          color={
                            shield === 'ACTIVE LOCK'
                              ? '#fb7185'
                              : isDone
                                ? '#34d399'
                                : theme.hex
                          }
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 justify-between">
                            <h4
                              className={`text-sm sm:text-base font-semibold leading-snug ${
                                isDone ? 'text-slate-400 line-through' : 'text-slate-100'
                              }`}
                            >
                              {task.title}
                            </h4>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-mono font-bold uppercase border shrink-0 ${
                                shield === 'ACTIVE LOCK'
                                  ? 'text-rose-200 bg-rose-500/20 border-rose-400/60'
                                  : shield === 'LOCK ARMED'
                                    ? 'text-amber-200 bg-amber-500/15 border-amber-400/45'
                                    : 'text-emerald-200 bg-emerald-500/15 border-emerald-400/40'
                              }`}
                            >
                              {shield === 'ACTIVE LOCK' ? (
                                <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                              ) : shield === 'LOCK ARMED' ? (
                                <Shield className="w-2.5 h-2.5" aria-hidden="true" />
                              ) : (
                                <ShieldCheck className="w-2.5 h-2.5" aria-hidden="true" />
                              )}
                              {shield}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-mono text-slate-400">
                            <span>
                              {formatSlot(task.startTimeHHMM)} – {formatSlot(task.endTimeHHMM)}
                            </span>
                            <span>· {task.estimatedMinutes} min</span>
                            <span className="capitalize">· {task.difficulty}</span>
                            {shield === 'ACTIVE LOCK' && (
                              <span className="text-rose-300 font-bold">
                                · Overdue +{formatOverdueDuration(overdueSec)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Blocked App Tags */}
                      {task.focusLockEnabled && task.blockedApps.length > 0 && !isDone && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-mono uppercase text-slate-500 mr-0.5">
                            Blocks:
                          </span>
                          {task.blockedApps.map((bid) => {
                            const opt = getBlockedAppOption(bid);
                            if (!opt) return null;
                            return (
                              <span
                                key={bid}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] bg-slate-950/75 border border-slate-700/80 text-slate-300"
                              >
                                <Lock className="w-2.5 h-2.5 text-amber-400" aria-hidden="true" />
                                {opt.shortLabel}
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {/* Subtasks Checklist */}
                      <div className="space-y-1.5">
                        {task.subtasks.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => {
                              soundEngine.playToggle(!st.done);
                              onToggleSubtask(task.id, st.id);
                            }}
                            className="w-full flex items-start gap-2.5 px-2.5 py-2 rounded-xl bg-slate-950/55 hover:bg-slate-900/80 border border-slate-800/70 text-left cursor-pointer transition-colors"
                          >
                            <span
                              className={`mt-0.5 w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                st.done
                                  ? 'border-transparent text-slate-950'
                                  : 'border-slate-600 bg-transparent'
                              }`}
                              style={st.done ? { background: theme.hex } : undefined}
                            >
                              {st.done && <Check className="w-3 h-3" aria-hidden="true" />}
                            </span>
                            <span
                              className={`text-xs leading-snug flex-1 ${
                                st.done ? 'text-slate-500 line-through' : 'text-slate-200'
                              }`}
                            >
                              {st.title}
                            </span>
                            {st.estMinutes && (
                              <span className="text-[10px] font-mono text-slate-500 shrink-0 tabular-nums">
                                {st.estMinutes}m
                              </span>
                            )}
                          </button>
                        ))}
                      </div>

                      {/* Inline Ask AI Help Panel */}
                      {helpOpen && (
                        <div className="rounded-2xl bg-slate-950/85 border border-slate-700/80 p-3 text-xs space-y-1">
                          {helpLoadingId === task.id ? (
                            <p className="flex items-center gap-2 text-slate-400">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              Getting focus hint…
                            </p>
                          ) : (
                            <>
                              <p className="text-slate-200 leading-relaxed">{helpData?.text}</p>
                              <p className="text-[10px] font-mono text-slate-500">
                                {helpData?.source}
                              </p>
                            </>
                          )}
                        </div>
                      )}

                      {/* Last Proof Result Strip */}
                      {task.lastProof && (
                        <div
                          className={`rounded-xl px-3 py-2 text-[11px] flex items-start gap-2 border ${
                            task.lastProof.verified
                              ? 'bg-emerald-500/10 border-emerald-400/35 text-emerald-200'
                              : 'bg-rose-500/10 border-rose-400/40 text-rose-200'
                          }`}
                        >
                          {task.lastProof.verified ? (
                            <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <ShieldAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                          )}
                          <div className="min-w-0">
                            <p className="leading-snug">{task.lastProof.feedback}</p>
                            {task.lastProof.missing && (
                              <p className="text-rose-300/90 mt-0.5">{task.lastProof.missing}</p>
                            )}
                            <p className="text-[10px] font-mono opacity-75 mt-0.5">
                              {task.lastProof.source === 'gemini_vision'
                                ? `AI Vision (${task.lastProof.modelUsed || 'Gemini'})`
                                : 'Offline Check'}{' '}
                              · {task.lastProof.confidence}% conf
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Action Footer */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {!isDone && (
                          <button
                            type="button"
                            data-testid={`submit-proof-btn-${task.id}`}
                            onClick={() => {
                              soundEngine.playClick();
                              onChangeProofModalTaskId(task.id);
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-slate-950 cursor-pointer transition-all"
                            style={{
                              background: shield === 'ACTIVE LOCK' ? '#fbbf24' : theme.hex,
                            }}
                          >
                            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                            Submit Proof Photo
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void handleAskAiHelp(task)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-200 bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 cursor-pointer"
                        >
                          <HelpCircle className="w-3.5 h-3.5" style={{ color: theme.hex }} aria-hidden="true" />
                          Ask AI Help
                        </button>

                        {!isDone && (
                          <button
                            type="button"
                            onClick={() => {
                              soundEngine.playToggle(!task.focusLockEnabled);
                              onToggleFocusLock(task.id);
                            }}
                            title="Toggle Focus Lock"
                            className={`px-2.5 py-2 rounded-xl text-[11px] font-medium border cursor-pointer ${
                              task.focusLockEnabled
                                ? 'text-amber-200 bg-amber-500/15 border-amber-400/40'
                                : 'text-slate-400 bg-slate-900/60 border-slate-700/70'
                            }`}
                          >
                            {task.focusLockEnabled ? 'Lock On' : 'Lock Off'}
                          </button>
                        )}

                        {!isDone && task.focusLockEnabled && shield === 'LOCK ARMED' && (
                          <button
                            type="button"
                            data-testid={`preview-lock-btn-${task.id}`}
                            onClick={() => onPreviewLockTask(task.id)}
                            className="px-2.5 py-2 rounded-xl text-[11px] font-medium text-rose-200 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/35 cursor-pointer"
                          >
                            Test Lock
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            soundEngine.playClick();
                            onDeleteTask(task.id);
                          }}
                          aria-label={`Delete task ${task.title}`}
                          className="ml-auto p-2 rounded-xl text-slate-500 hover:text-rose-300 bg-slate-900/50 border border-slate-800/70 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  </div>
                );
              })}

              {nowInsertIndex === sortedTasks.length && (
                <div
                  data-testid="schedule-now-line"
                  className="flex items-center gap-2 py-0.5"
                >
                  <span
                    className="px-2 py-0.5 rounded text-[10px] font-mono font-bold text-slate-950 shrink-0"
                    style={{ background: theme.hex }}
                  >
                    NOW · {nowTimeLabel}
                  </span>
                  <div
                    className="flex-1 h-0.5 rounded-full"
                    style={{
                      background: `linear-gradient(90deg, ${theme.hex}, rgba(${theme.rgb}, 0.08))`,
                      boxShadow: `0 0 12px rgba(${theme.rgb}, 0.6)`,
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Photo Proof Verification Modal */}
      {proofTask && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="proof-modal-title"
          data-testid="proof-verification-modal"
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-[#02050c]/90 backdrop-blur-xl"
        >
          <div className="relative w-full max-w-md cq-glass-accent rounded-3xl p-5 sm:p-6 space-y-4 overflow-hidden">
            {/* Subtle neon confetti burst on PASS */}
            {showConfetti && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center z-20"
              >
                {CONFETTI_VECTORS.map((v, i) => (
                  <span
                    key={i}
                    className="cq-confetti-dot absolute w-2.5 h-2.5 rounded-sm"
                    style={
                      {
                        background: v.c,
                        boxShadow: `0 0 10px ${v.c}`,
                        '--cq-dx': `${v.dx}px`,
                        '--cq-dy': `${v.dy}px`,
                      } as React.CSSProperties
                    }
                  />
                ))}
              </div>
            )}

            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p
                  className="text-[10px] font-mono font-bold uppercase tracking-widest"
                  style={{ color: theme.hex }}
                >
                  Photo Proof Verification
                </p>
                <h3 id="proof-modal-title" className="text-base font-bold text-slate-100 truncate">
                  {proofTask.title}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close proof modal"
                onClick={() => onChangeProofModalTaskId(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white bg-slate-900/70 border border-slate-700/70 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Hidden File Inputs */}
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                e.target.value = '';
                void handleProofFileSelected(file);
              }}
            />
            <input
              ref={uploadInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                e.target.value = '';
                void handleProofFileSelected(file);
              }}
            />

            {/* Preview + Holographic Laser Scan */}
            <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-slate-950/90 border border-slate-700/80 flex items-center justify-center">
              {proofPreviewUrl ? (
                <>
                  <img
                    src={proofPreviewUrl}
                    alt="Submitted task proof"
                    className="w-full h-full object-cover"
                  />
                  {proofScanning && (
                    <>
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-cyan-500/12 pointer-events-none"
                      />
                      <div
                        aria-hidden="true"
                        className="cq-proof-laser absolute left-0 right-0 h-1 pointer-events-none"
                        style={{
                          background: `linear-gradient(90deg, transparent, ${theme.hex}, #ffffff, ${theme.hex}, transparent)`,
                          boxShadow: `0 0 22px ${theme.hex}`,
                        }}
                      />
                      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-lg bg-slate-950/90 border border-cyan-400/60 text-[11px] font-mono text-cyan-200 flex items-center gap-1.5 whitespace-nowrap">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        Scanning proof photo…
                      </div>
                    </>
                  )}
                </>
              ) : (
                <div className="p-6 text-center space-y-2">
                  <Camera className="w-9 h-9 mx-auto text-slate-500" aria-hidden="true" />
                  <p className="text-xs text-slate-300">
                    Snap or upload proof of your finished work to unlock blocked apps.
                  </p>
                  <p className="text-[10px] font-mono text-slate-500">
                    {getSavedGeminiKeyStatus().hasKey
                      ? 'AI Vision ready (Gemini)'
                      : 'Offline check active (add Gemini key in Settings for AI Vision)'}
                  </p>
                </div>
              )}
            </div>

            {/* Result Banner */}
            {proofResult && (
              <div
                data-testid="proof-verification-result"
                className={`rounded-2xl p-3.5 text-xs space-y-1 border ${
                  proofResult.verified
                    ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-100'
                    : 'bg-rose-500/15 border-rose-400/60 text-rose-100'
                }`}
              >
                <p className="font-bold flex items-center gap-1.5">
                  {proofResult.verified ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-300" aria-hidden="true" />
                      PASS · Verified ({proofResult.confidence}%)
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-4 h-4 text-rose-300" aria-hidden="true" />
                      FAIL · Apps Remain Locked
                    </>
                  )}
                </p>
                <p className="leading-snug">{proofResult.feedback}</p>
                {proofResult.missing && (
                  <p className="text-amber-200 leading-snug">{proofResult.missing}</p>
                )}
              </div>
            )}

            {/* Modal Buttons */}
            {proofResult?.verified ? (
              <button
                type="button"
                onClick={() => onChangeProofModalTaskId(null)}
                className="w-full py-2.5 rounded-xl text-sm font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 cursor-pointer"
              >
                Done · Back to Timetable
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={proofScanning}
                  onClick={() => cameraInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold text-slate-950 disabled:opacity-50 cursor-pointer"
                  style={{ background: theme.hex }}
                >
                  {proofResult && !proofResult.verified ? (
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  Take Photo
                </button>
                <button
                  type="button"
                  disabled={proofScanning}
                  onClick={() => uploadInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-100 bg-slate-900 hover:bg-slate-800 border border-slate-700 disabled:opacity-50 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  Upload Image
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
