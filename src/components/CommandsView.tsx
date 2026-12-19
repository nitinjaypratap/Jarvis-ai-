import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  CheckCircle2,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  XCircle,
} from 'lucide-react';
import { resolveApiUrl } from '../lib/api';
import {
  STEP_ACTION_OPTIONS,
  decomposeGoalLocally,
  loadCommandRoutines,
  moveStep,
  requiresStepConfirmation,
  saveCommandRoutines,
  type ExecutableCommandStep,
  type ExecutableStepActionType,
  type SavedCommandRoutine,
} from '../utils/commandRoutines';

export interface CommandStepExecutionResult {
  ok: boolean;
  message: string;
  needsConfirmation?: boolean;
}

interface CommandsViewProps {
  onExecuteCommandStep: (step: ExecutableCommandStep) => Promise<CommandStepExecutionResult>;
  onSpeakConfirmation: (text: string) => void;
}

function createEmptyStep(): ExecutableCommandStep {
  return {
    id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    action: 'open_app',
    label: 'Open YouTube',
    param: 'YouTube',
    status: 'pending',
  };
}

export function CommandsView({
  onExecuteCommandStep,
  onSpeakConfirmation,
}: CommandsViewProps) {
  const [goalInput, setGoalInput] = useState('');
  const [routineTitle, setRoutineTitle] = useState('');
  const [steps, setSteps] = useState<ExecutableCommandStep[]>([]);
  const [routines, setRoutines] = useState<SavedCommandRoutine[]>(() => loadCommandRoutines());
  const [isDecomposing, setIsDecomposing] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [usingFallback, setUsingFallback] = useState(false);
  const stopRef = useRef(false);

  useEffect(() => {
    saveCommandRoutines(routines);
  }, [routines]);

  const progress = useMemo(() => {
    if (steps.length === 0) return { done: 0, total: 0, pct: 0 };
    const done = steps.filter((s) => s.status === 'done').length;
    return {
      done,
      total: steps.length,
      pct: Math.round((done / steps.length) * 100),
    };
  }, [steps]);

  const handleDecompose = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const goal = goalInput.trim();
    if (!goal || isDecomposing) return;

    setIsDecomposing(true);
    setStatusNote(null);
    setUsingFallback(false);

    try {
      const res = await fetch(resolveApiUrl('/api/jarvis/commands/decompose'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal }),
      });
      if (!res.ok) throw new Error('Server decompose unavailable');
      const data = (await res.json()) as {
        title?: string;
        fallback?: boolean;
        steps?: Array<{ action?: string; label?: string; param?: string }>;
      };
      const validActions = new Set<ExecutableStepActionType>(
        STEP_ACTION_OPTIONS.map((o) => o.value),
      );
      const parsedSteps: ExecutableCommandStep[] = Array.isArray(data.steps)
        ? data.steps
            .filter((s) => s && typeof s.label === 'string')
            .map((s, idx) => {
              const action = validActions.has(s.action as ExecutableStepActionType)
                ? (s.action as ExecutableStepActionType)
                : 'search';
              return {
                id: `step_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
                action,
                label: (s.label || action).trim(),
                param: typeof s.param === 'string' ? s.param.trim() : '',
                status: 'pending',
              };
            })
        : [];

      if (parsedSteps.length === 0) {
        const local = decomposeGoalLocally(goal);
        setRoutineTitle(local.title);
        setSteps(local.steps);
        setUsingFallback(true);
        setStatusNote('Generated locally. You can edit, reorder, or run steps below.');
      } else {
        setRoutineTitle(data.title?.trim() || goal.slice(0, 48));
        setSteps(parsedSteps);
        setUsingFallback(Boolean(data.fallback));
        setStatusNote(
          data.fallback
            ? 'Prepared using local planner. Configure GEMINI_API_KEY in AI Studio Secrets for AI breakdown.'
            : `Broke goal into ${parsedSteps.length} executable steps.`,
        );
      }
    } catch {
      const local = decomposeGoalLocally(goal);
      setRoutineTitle(local.title);
      setSteps(local.steps);
      setUsingFallback(true);
      setStatusNote('Server unreachable — broke down goal using local planner.');
    } finally {
      setIsDecomposing(false);
    }
  };

  const handleUpdateStep = (id: string, patch: Partial<ExecutableCommandStep>) => {
    setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const handleDeleteStep = (id: string) => {
    setSteps((prev) => prev.filter((s) => s.id !== id));
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    setSteps((prev) => moveStep(prev, index, index + delta));
  };

  const handleAddStep = () => {
    setSteps((prev) => [...prev, createEmptyStep()]);
  };

  const handleResetStatuses = () => {
    setSteps((prev) => prev.map((s) => ({ ...s, status: 'pending', resultNote: undefined })));
    setStatusNote('Step statuses reset to Pending.');
  };

  const handleSaveRoutine = () => {
    if (steps.length === 0) return;
    const title = (routineTitle.trim() || goalInput.trim() || 'Saved Routine').slice(0, 60);
    const saved: SavedCommandRoutine = {
      id: `routine_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      goal: goalInput.trim() || title,
      steps: steps.map((s) => ({ ...s, status: 'pending', resultNote: undefined })),
      createdAt: new Date().toISOString(),
    };
    setRoutines((prev) => [saved, ...prev]);
    setStatusNote(`Saved routine "${title}".`);
  };

  const handleLoadRoutine = (routine: SavedCommandRoutine) => {
    setGoalInput(routine.goal);
    setRoutineTitle(routine.title);
    setSteps(routine.steps.map((s) => ({ ...s, status: 'pending', resultNote: undefined })));
    setUsingFallback(false);
    setStatusNote(`Loaded routine "${routine.title}".`);
  };

  const handleDeleteRoutine = (id: string) => {
    setRoutines((prev) => prev.filter((r) => r.id !== id));
  };

  const handleRunRoutine = async () => {
    if (steps.length === 0 || isRunning) return;
    stopRef.current = false;
    setIsRunning(true);
    setStatusNote('Running steps sequentially…');
    setSteps((prev) => prev.map((s) => ({ ...s, status: 'pending', resultNote: undefined })));

    const snapshot = steps.map((s) => ({ ...s }));
    let completed = 0;

    for (let i = 0; i < snapshot.length; i += 1) {
      if (stopRef.current) {
        setStatusNote(`Stopped after ${completed} of ${snapshot.length} steps.`);
        break;
      }

      const currentStep = snapshot[i];
      setSteps((prev) =>
        prev.map((s) => (s.id === currentStep.id ? { ...s, status: 'running' } : s)),
      );

      try {
        const result = await onExecuteCommandStep(currentStep);
        setSteps((prev) =>
          prev.map((s) =>
            s.id === currentStep.id
              ? {
                  ...s,
                  status: result.ok ? 'done' : 'error',
                  resultNote: result.message,
                }
              : s,
          ),
        );
        if (result.ok) {
          completed += 1;
        }
        onSpeakConfirmation(
          result.needsConfirmation
            ? `Step ${i + 1} queued for confirmation: ${currentStep.label}.`
            : result.ok
              ? `Done step ${i + 1}: ${currentStep.label}.`
              : `Step ${i + 1} issue: ${result.message}`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Execution failed.';
        setSteps((prev) =>
          prev.map((s) =>
            s.id === currentStep.id ? { ...s, status: 'error', resultNote: msg } : s,
          ),
        );
        onSpeakConfirmation(`Step ${i + 1} failed.`);
      }

      if (i < snapshot.length - 1 && !stopRef.current) {
        await new Promise((r) => setTimeout(r, 450));
      }
    }

    setIsRunning(false);
    if (!stopRef.current) {
      setStatusNote(`Finished ${completed} of ${snapshot.length} steps.`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Commands &amp; Step-by-Step Runner</h1>
          <p className="text-sm text-slate-400">
            Turn any goal into numbered executable steps, customize or save routines, and run them one by one through JARVIS.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {steps.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleSaveRoutine}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
              >
                <Bookmark className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                Save Routine
              </button>
              <button
                type="button"
                onClick={handleResetStatuses}
                disabled={isRunning}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Reset
              </button>
            </>
          )}
          {isRunning ? (
            <button
              type="button"
              onClick={() => {
                stopRef.current = true;
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-lg cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" aria-hidden="true" />
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleRunRoutine()}
              disabled={steps.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-800 disabled:text-slate-500 rounded-lg cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              Run
            </button>
          )}
        </div>
      </div>

      {/* Goal Input */}
      <form onSubmit={(e) => void handleDecompose(e)} className="glass-panel rounded-xl p-5 space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="commands-goal-input" className="block text-xs font-medium text-slate-300">
            Describe your goal (e.g., &ldquo;Set alarm for 6:30 AM, set brightness 70%, search YouTube lofi focus music&rdquo;)
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              id="commands-goal-input"
              type="text"
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              placeholder="Enter any multi-step goal in English or Hinglish..."
              className="flex-1 min-w-0 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
            />
            <button
              type="submit"
              disabled={isDecomposing || !goalInput.trim()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-800 disabled:text-slate-500 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isDecomposing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Breaking Down…
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  Break into Steps
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            'Set alarm 6:30 AM, volume 40%, open YouTube morning workout',
            'Turn on WiFi, search Web latest tech news, create note daily plan',
            'Set timer 25 minutes, brightness 65%, search YouTube study music',
          ].map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => setGoalInput(sample)}
              className="px-2.5 py-1 text-xs text-slate-300 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-md cursor-pointer"
            >
              {sample}
            </button>
          ))}
        </div>

        {statusNote && (
          <p className={`text-xs ${usingFallback ? 'text-amber-300' : 'text-sky-300'}`}>
            {statusNote}
          </p>
        )}
      </form>

      {/* Progress Bar */}
      {steps.length > 0 && (
        <section className="glass-panel rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex-1 min-w-0">
              <label htmlFor="routine-title-input" className="sr-only">
                Routine title
              </label>
              <input
                id="routine-title-input"
                type="text"
                value={routineTitle}
                onChange={(e) => setRoutineTitle(e.target.value)}
                placeholder="Routine Title"
                className="w-full max-w-md bg-transparent text-sm font-semibold text-slate-100 border-b border-transparent focus:border-sky-400 focus:outline-none pb-0.5"
              />
            </div>
            <div className="flex items-center gap-3 shrink-0 text-xs font-mono tabular-nums text-slate-300">
              <span>
                {progress.done} / {progress.total} done ({progress.pct}%)
              </span>
              <button
                type="button"
                onClick={handleAddStep}
                disabled={isRunning}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-sans font-medium text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 rounded-lg cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add Step
              </button>
            </div>
          </div>

          <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-sky-400 transition-all duration-300"
              style={{ width: `${progress.pct}%` }}
            />
          </div>

          <ol className="space-y-2.5">
            {steps.map((step, idx) => {
              const actionOpt = STEP_ACTION_OPTIONS.find((o) => o.value === step.action);
              const needsGate = requiresStepConfirmation(step.action);
              return (
                <li
                  key={step.id}
                  className={`p-3.5 rounded-xl border transition-colors ${
                    step.status === 'running'
                      ? 'bg-sky-500/10 border-sky-400/50'
                      : step.status === 'done'
                        ? 'bg-emerald-500/10 border-emerald-500/30'
                        : step.status === 'error'
                          ? 'bg-rose-500/10 border-rose-500/30'
                          : 'bg-slate-950/70 border-slate-800'
                  }`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="w-6 h-6 rounded-full bg-slate-800 text-slate-200 text-xs font-mono font-bold flex items-center justify-center">
                        {idx + 1}
                      </span>
                      <select
                        aria-label={`Step ${idx + 1} action`}
                        value={step.action}
                        disabled={isRunning}
                        onChange={(e) =>
                          handleUpdateStep(step.id, {
                            action: e.target.value as ExecutableStepActionType,
                          })
                        }
                        className="px-2.5 py-1.5 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                      >
                        {STEP_ACTION_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                      <input
                        type="text"
                        aria-label={`Step ${idx + 1} label`}
                        value={step.label}
                        disabled={isRunning}
                        onChange={(e) => handleUpdateStep(step.id, { label: e.target.value })}
                        placeholder="Step description"
                        className="px-2.5 py-1.5 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                      />
                      <input
                        type="text"
                        aria-label={`Step ${idx + 1} parameter`}
                        value={step.param}
                        disabled={isRunning}
                        onChange={(e) => handleUpdateStep(step.id, { param: e.target.value })}
                        placeholder={actionOpt?.placeholder || 'Parameter'}
                        className="px-2.5 py-1.5 text-xs font-mono text-slate-200 bg-slate-900 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                      />
                    </div>

                    <div className="flex items-center justify-between lg:justify-end gap-2 shrink-0">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md capitalize ${
                          step.status === 'done'
                            ? 'text-emerald-300 bg-emerald-500/15'
                            : step.status === 'running'
                              ? 'text-sky-300 bg-sky-500/15'
                              : step.status === 'error'
                                ? 'text-rose-300 bg-rose-500/15'
                                : 'text-slate-400 bg-slate-800'
                        }`}
                      >
                        {step.status === 'done' && (
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {step.status === 'running' && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        )}
                        {step.status === 'error' && (
                          <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {step.status}
                      </span>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleMove(idx, -1)}
                          disabled={isRunning || idx === 0}
                          aria-label={`Move step ${idx + 1} up`}
                          className="p-1.5 text-slate-400 hover:text-slate-100 disabled:opacity-30 rounded-md hover:bg-slate-800 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMove(idx, 1)}
                          disabled={isRunning || idx === steps.length - 1}
                          aria-label={`Move step ${idx + 1} down`}
                          className="p-1.5 text-slate-400 hover:text-slate-100 disabled:opacity-30 rounded-md hover:bg-slate-800 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteStep(step.id)}
                          disabled={isRunning}
                          aria-label={`Delete step ${idx + 1}`}
                          className="p-1.5 text-slate-400 hover:text-rose-300 disabled:opacity-30 rounded-md hover:bg-slate-800 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {(needsGate || step.resultNote) && (
                    <div className="mt-2 pl-8 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                      {needsGate && (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                          Requires confirmation gate before dialing/sending
                        </span>
                      )}
                      {step.resultNote && (
                        <span className={step.status === 'error' ? 'text-rose-300' : 'text-slate-400'}>
                          {step.resultNote}
                        </span>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {/* Saved Routines */}
      <section className="glass-panel rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">Saved Routines</h2>
          <span className="text-xs font-mono text-slate-400 tabular-nums">{routines.length}</span>
        </div>

        {routines.length === 0 ? (
          <p className="text-xs text-slate-400">
            No saved routines yet. Break down a goal above and click &ldquo;Save Routine&rdquo; to reuse it anytime.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {routines.map((routine) => (
              <div
                key={routine.id}
                className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-semibold text-slate-100 truncate">{routine.title}</p>
                  <p className="text-xs text-slate-400">
                    {routine.steps.length} {routine.steps.length === 1 ? 'step' : 'steps'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleLoadRoutine(routine)}
                    className="px-2.5 py-1.5 text-xs font-medium text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 rounded-lg cursor-pointer"
                  >
                    Load
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteRoutine(routine.id)}
                    aria-label={`Delete routine ${routine.title}`}
                    className="p-1.5 text-slate-400 hover:text-rose-300 rounded-lg hover:bg-slate-800 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
