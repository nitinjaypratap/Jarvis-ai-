import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  SkipForward,
  Sparkles,
  Square,
  Trash2,
  XCircle,
} from 'lucide-react';
import { resolveApiUrl } from '../lib/api';
import {
  PIPELINE_STAGES,
  STEP_ACTION_OPTIONS,
  decomposeGoalLocally,
  inferAgentForAction,
  inferStageForAction,
  loadCommandRoutines,
  moveStep,
  requiresStepConfirmation,
  saveCommandRoutines,
  type ExecutableCommandStep,
  type ExecutableStepActionType,
  type OrchestratorAgentName,
  type PipelineStage,
  type SavedCommandRoutine,
} from '../utils/commandRoutines';
import { VoiceDictationButton } from './VoiceDictationButton';

export interface CommandStepExecutionResult {
  ok: boolean;
  message: string;
  outputText?: string;
  needsConfirmation?: boolean;
  embedUrl?: string;
  httpStatus?: number;
}

interface CommandsViewProps {
  onExecuteCommandStep: (
    step: ExecutableCommandStep,
    context: { lastOutput: string },
  ) => Promise<CommandStepExecutionResult>;
  onSpeakConfirmation: (text: string) => void;
  onLogTerminal?: (
    level: 'agent' | 'http' | 'stdout' | 'error',
    source: string,
    message: string,
    extra?: { httpStatus?: number; jsonPayload?: Record<string, unknown> },
  ) => void;
}

function createEmptyStep(): ExecutableCommandStep {
  return {
    id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    action: 'open_app',
    label: 'Open YouTube',
    param: 'YouTube',
    stage: 'execute_native',
    agent: 'Device Agent',
    status: 'pending',
  };
}

export function CommandsView({
  onExecuteCommandStep,
  onSpeakConfirmation,
  onLogTerminal,
}: CommandsViewProps) {
  const [goalInput, setGoalInput] = useState('');
  const [routineTitle, setRoutineTitle] = useState('');
  const [steps, setSteps] = useState<ExecutableCommandStep[]>([]);
  const [routines, setRoutines] = useState<SavedCommandRoutine[]>(() => loadCommandRoutines());
  const [isDecomposing, setIsDecomposing] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(-1);
  const [lastOutputPreview, setLastOutputPreview] = useState<string>('');
  const [embedPreviewUrl, setEmbedPreviewUrl] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [usingFallback, setUsingFallback] = useState(false);

  const stopRef = useRef(false);
  const pausedRef = useRef(false);
  const skipSignalRef = useRef(false);
  const lastOutputRef = useRef('');
  const goalInputRef = useRef<HTMLInputElement | null>(null);
  const routineTitleRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    saveCommandRoutines(routines);
  }, [routines]);

  const progress = useMemo(() => {
    if (steps.length === 0) return { done: 0, total: 0, pct: 0 };
    const settled = steps.filter((s) => s.status === 'done' || s.status === 'skipped').length;
    return {
      done: settled,
      total: steps.length,
      pct: Math.round((settled / steps.length) * 100),
    };
  }, [steps]);

  const stageStatus = useMemo(() => {
    const map: Record<PipelineStage, 'idle' | 'active' | 'done' | 'error'> = {
      reason_fetch: 'idle',
      buffer_stage: 'idle',
      execute_native: 'idle',
    };
    for (const s of PIPELINE_STAGES) {
      const stageSteps = steps.filter(
        (st) => (st.stage || inferStageForAction(st.action)) === s.id,
      );
      if (stageSteps.length === 0) continue;
      if (stageSteps.some((st) => st.status === 'running')) map[s.id] = 'active';
      else if (stageSteps.some((st) => st.status === 'error')) map[s.id] = 'error';
      else if (stageSteps.every((st) => st.status === 'done' || st.status === 'skipped'))
        map[s.id] = 'done';
    }
    return map;
  }, [steps]);

  const handleDecompose = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const goal = goalInput.trim();
    if (!goal || isDecomposing) return;

    setIsDecomposing(true);
    setStatusNote(null);
    setUsingFallback(false);
    setEmbedPreviewUrl(null);
    onLogTerminal?.('agent', 'Coordinator', `Decomposing multi-intent goal: "${goal}"`);

    // Prefer deterministic multi-intent chaining for well-known composite patterns
    const localPlan = decomposeGoalLocally(goal);
    const isExplicitComposite =
      /(generate|create|make|write)\s+(?:a\s+)?(?:summary|notes|brief|draft)/i.test(goal) &&
      /whatsapp/i.test(goal);

    if (isExplicitComposite) {
      setRoutineTitle(localPlan.title);
      setSteps(localPlan.steps);
      setStatusNote('Multi-agent pipeline staged: Brain → Device Clipboard → WhatsApp.');
      onLogTerminal?.('agent', 'Planner', `Chained ${localPlan.steps.length} composite steps`, {
        jsonPayload: { steps: localPlan.steps.map((s) => ({ agent: s.agent, action: s.action, param: s.param })) },
      });
      setIsDecomposing(false);
      return;
    }

    try {
      const res = await fetch(resolveApiUrl('/api/jarvis/commands/decompose'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal }),
      });
      onLogTerminal?.('http', 'POST /api/jarvis/commands/decompose', `Status ${res.status}`, {
        httpStatus: res.status,
      });
      if (!res.ok) throw new Error('Server decompose unavailable');
      const data = (await res.json()) as {
        title?: string;
        fallback?: boolean;
        steps?: Array<{ action?: string; label?: string; param?: string; stage?: string; agent?: string }>;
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
                stage:
                  s.stage === 'reason_fetch' || s.stage === 'buffer_stage' || s.stage === 'execute_native'
                    ? s.stage
                    : inferStageForAction(action),
                agent:
                  s.agent === 'Brain Agent' ||
                  s.agent === 'Device Agent' ||
                  s.agent === 'Communication Agent' ||
                  s.agent === 'Coordinator'
                    ? (s.agent as OrchestratorAgentName)
                    : inferAgentForAction(action),
                status: 'pending',
              };
            })
        : [];

      if (parsedSteps.length === 0) {
        setRoutineTitle(localPlan.title);
        setSteps(localPlan.steps);
        setUsingFallback(true);
        setStatusNote('Generated with local multi-agent planner. Edit, reorder, or run below.');
      } else {
        setRoutineTitle(data.title?.trim() || goal.slice(0, 48));
        setSteps(parsedSteps);
        setUsingFallback(Boolean(data.fallback));
        setStatusNote(`Orchestrator prepared ${parsedSteps.length} chained steps.`);
      }
    } catch {
      setRoutineTitle(localPlan.title);
      setSteps(localPlan.steps);
      setUsingFallback(true);
      setStatusNote('Server unreachable — planned locally with Multi-Agent Engine.');
    } finally {
      setIsDecomposing(false);
    }
  };

  const handleUpdateStep = (id: string, patch: Partial<ExecutableCommandStep>) => {
    setSteps((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        const nextAction = patch.action || s.action;
        return {
          ...s,
          ...patch,
          stage: patch.stage ?? (patch.action ? inferStageForAction(nextAction) : s.stage),
          agent: patch.agent ?? (patch.action ? inferAgentForAction(nextAction) : s.agent),
        };
      }),
    );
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
    setCurrentStepIndex(-1);
    setEmbedPreviewUrl(null);
    setLastOutputPreview('');
    lastOutputRef.current = '';
    setStatusNote('Pipeline reset to Pending.');
  };

  const handleSaveRoutine = () => {
    if (steps.length === 0) return;
    const title = (routineTitle.trim() || goalInput.trim() || 'Saved Pipeline').slice(0, 60);
    const saved: SavedCommandRoutine = {
      id: `routine_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      goal: goalInput.trim() || title,
      steps: steps.map((s) => ({ ...s, status: 'pending', resultNote: undefined })),
      createdAt: new Date().toISOString(),
    };
    setRoutines((prev) => [saved, ...prev]);
    setStatusNote(`Saved pipeline "${title}".`);
  };

  const handleLoadRoutine = (routine: SavedCommandRoutine) => {
    setGoalInput(routine.goal);
    setRoutineTitle(routine.title);
    setSteps(routine.steps.map((s) => ({ ...s, status: 'pending', resultNote: undefined })));
    setEmbedPreviewUrl(null);
    setUsingFallback(false);
    setStatusNote(`Loaded pipeline "${routine.title}".`);
  };

  const handleDeleteRoutine = (id: string) => {
    setRoutines((prev) => prev.filter((r) => r.id !== id));
  };

  const waitWhilePaused = async () => {
    while (pausedRef.current && !stopRef.current && !skipSignalRef.current) {
      await new Promise((r) => setTimeout(r, 180));
    }
  };

  const executeSingleStepAt = async (index: number, list: ExecutableCommandStep[]) => {
    const currentStep = list[index];
    setCurrentStepIndex(index);
    setSteps((prev) =>
      prev.map((s) => (s.id === currentStep.id ? { ...s, status: 'running' } : s)),
    );
    const agent = currentStep.agent || inferAgentForAction(currentStep.action);
    onLogTerminal?.('agent', agent, `Executing Step ${index + 1}: ${currentStep.label}`, {
      jsonPayload: { action: currentStep.action, param: currentStep.param, stage: currentStep.stage },
    });

    try {
      const result = await onExecuteCommandStep(currentStep, {
        lastOutput: lastOutputRef.current,
      });
      if (skipSignalRef.current) {
        skipSignalRef.current = false;
        setSteps((prev) =>
          prev.map((s) =>
            s.id === currentStep.id
              ? { ...s, status: 'skipped', resultNote: 'Force skipped by operator.' }
              : s,
          ),
        );
        onLogTerminal?.('stdout', 'Coordinator', `Skipped Step ${index + 1}: ${currentStep.label}`);
        return true;
      }

      if (result.outputText) {
        lastOutputRef.current = result.outputText;
        setLastOutputPreview(result.outputText);
      }
      if (result.embedUrl) {
        setEmbedPreviewUrl(result.embedUrl);
      }
      if (result.httpStatus) {
        onLogTerminal?.('http', agent, result.message, { httpStatus: result.httpStatus });
      }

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
      onLogTerminal?.(
        result.ok ? 'stdout' : 'error',
        agent,
        `Step ${index + 1} ${result.ok ? 'OK' : 'ERR'}: ${result.message}`,
      );
      onSpeakConfirmation(
        result.needsConfirmation
          ? `Step ${index + 1} ready for confirmation: ${currentStep.label}.`
          : result.ok
            ? `Completed step ${index + 1}: ${currentStep.label}.`
            : `Step ${index + 1} issue: ${result.message}`,
      );
      return result.ok;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Execution failed.';
      setSteps((prev) =>
        prev.map((s) =>
          s.id === currentStep.id ? { ...s, status: 'error', resultNote: msg } : s,
        ),
      );
      onLogTerminal?.('error', agent, `Step ${index + 1} failed: ${msg}`);
      return false;
    }
  };

  const handleRunRoutine = async (startFrom = 0) => {
    if (steps.length === 0 || isRunning) return;
    stopRef.current = false;
    pausedRef.current = false;
    skipSignalRef.current = false;
    setIsPaused(false);
    setIsRunning(true);
    setStatusNote('Running Multi-Agent Orchestrator pipeline…');

    if (startFrom === 0) {
      lastOutputRef.current = '';
      setLastOutputPreview('');
      setEmbedPreviewUrl(null);
      setSteps((prev) => prev.map((s) => ({ ...s, status: 'pending', resultNote: undefined })));
    }

    const snapshot = steps.map((s) => ({ ...s }));
    let completed = 0;

    for (let i = startFrom; i < snapshot.length; i += 1) {
      if (stopRef.current) {
        setStatusNote(`Stopped at step ${i + 1} of ${snapshot.length}.`);
        break;
      }

      if (pausedRef.current) {
        setStatusNote(`Paused before step ${i + 1}. Resume or Force Skip.`);
        await waitWhilePaused();
        if (stopRef.current) break;
        if (skipSignalRef.current) {
          skipSignalRef.current = false;
          setSteps((prev) =>
            prev.map((s) =>
              s.id === snapshot[i].id
                ? { ...s, status: 'skipped', resultNote: 'Force skipped while paused.' }
                : s,
            ),
          );
          continue;
        }
      }

      const ok = await executeSingleStepAt(i, snapshot);
      if (ok) completed += 1;

      if (i < snapshot.length - 1 && !stopRef.current) {
        await new Promise((r) => setTimeout(r, 420));
      }
    }

    setIsRunning(false);
    setIsPaused(false);
    setCurrentStepIndex(-1);
    if (!stopRef.current) {
      setStatusNote(`Pipeline finished (${completed}/${snapshot.length} succeeded).`);
    }
  };

  const handleRetryStep = async (idx: number) => {
    if (isRunning || idx < 0 || idx >= steps.length) return;
    setIsRunning(true);
    setStatusNote(`Retrying Step ${idx + 1}…`);
    await executeSingleStepAt(idx, steps);
    setIsRunning(false);
    setCurrentStepIndex(-1);
  };

  const handleForceSkip = (idx?: number) => {
    if (isRunning) {
      skipSignalRef.current = true;
      pausedRef.current = false;
      setIsPaused(false);
      return;
    }
    if (typeof idx === 'number' && steps[idx]) {
      setSteps((prev) =>
        prev.map((s, i) =>
          i === idx ? { ...s, status: 'skipped', resultNote: 'Skipped manually.' } : s,
        ),
      );
    }
  };

  const togglePause = () => {
    const next = !isPaused;
    pausedRef.current = next;
    setIsPaused(next);
    setStatusNote(next ? 'Pipeline paused.' : 'Resuming pipeline…');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Automation Engine v2</h1>
          <p className="text-sm text-slate-400">
            Autonomous Multi-Agent Task Orchestrator — chains Brain reasoning, clipboard staging, YouTube auto-play, and confirmed native actions.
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
                Save Pipeline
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
            <>
              <button
                type="button"
                onClick={togglePause}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-200 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 rounded-lg cursor-pointer"
              >
                {isPaused ? <Play className="w-3.5 h-3.5" aria-hidden="true" /> : <Pause className="w-3.5 h-3.5" aria-hidden="true" />}
                {isPaused ? 'Resume' : 'Pause'}
              </button>
              <button
                type="button"
                onClick={() => handleForceSkip()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-cyan-200 bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 rounded-lg cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
                Force Skip
              </button>
              <button
                type="button"
                onClick={() => {
                  stopRef.current = true;
                  pausedRef.current = false;
                  setIsPaused(false);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-lg cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" aria-hidden="true" />
                Stop
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void handleRunRoutine(0)}
              disabled={steps.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-800 disabled:text-slate-500 rounded-lg cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              Run Pipeline
            </button>
          )}
        </div>
      </div>

      {/* Pipeline Stage Chips */}
      <section aria-label="Execution Pipeline Stages" className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {PIPELINE_STAGES.map((stage) => {
          const st = stageStatus[stage.id];
          return (
            <div
              key={stage.id}
              data-testid={`pipeline-stage-${stage.id}`}
              className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-2 text-xs font-semibold transition-colors ${
                st === 'active'
                  ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                  : st === 'done'
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                    : st === 'error'
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                      : 'bg-slate-950/70 border-slate-800 text-slate-400'
              }`}
            >
              <span>{stage.label}</span>
              <span className="font-mono text-[11px] uppercase">{st}</span>
            </div>
          );
        })}
      </section>

      {/* Goal Input */}
      <form onSubmit={(e) => void handleDecompose(e)} className="glass-panel rounded-xl p-5 space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="commands-goal-input" className="block text-xs font-medium text-slate-300">
            Multi-Intent Goal (chains Brain → Clipboard → WhatsApp / YouTube Auto-Play / Device Controls)
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <input
                ref={goalInputRef}
                id="commands-goal-input"
                type="text"
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value)}
                placeholder='e.g. "Generate summary of chapter notes and send it to Rahul on WhatsApp"'
                className="flex-1 min-w-0 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
              <VoiceDictationButton
                value={goalInput}
                onChangeValue={setGoalInput}
                inputRef={goalInputRef}
                label="Dictate multi-intent goal"
              />
            </div>
            <button
              type="submit"
              disabled={isDecomposing || !goalInput.trim()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-800 disabled:text-slate-500 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isDecomposing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Orchestrating…
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  Build Pipeline
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            'Generate summary of chapter notes and send it to Rahul on WhatsApp',
            'YouTube par lofi study beats search karke play karo',
            'Set alarm 6:30 AM, volume 40%, open YouTube morning workout',
            'Set timer 25 minutes, brightness 65%, search YouTube deep focus',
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

      {/* Buffered Brain Output Preview */}
      {lastOutputPreview && (
        <section className="glass-panel rounded-xl p-4 space-y-2 border border-cyan-500/30">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-cyan-300">Staged Buffer Output ({'{{last_output}}'})</span>
            <span className="text-slate-400 font-mono">{lastOutputPreview.length} chars</span>
          </div>
          <p className="text-xs text-slate-200 whitespace-pre-line max-h-40 overflow-y-auto">
            {lastOutputPreview}
          </p>
        </section>
      )}

      {/* Auto-Playing YouTube Preview Embed */}
      {embedPreviewUrl && (
        <section className="glass-panel rounded-xl p-4 space-y-3 border border-rose-500/30">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">YouTube Auto-Play Player</h2>
            <button
              type="button"
              onClick={() => setEmbedPreviewUrl(null)}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Close Player
            </button>
          </div>
          <div className="aspect-video w-full rounded-lg overflow-hidden bg-slate-950 border border-slate-800">
            <iframe
              src={embedPreviewUrl}
              title="YouTube Auto-Play"
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
              className="w-full h-full"
            />
          </div>
        </section>
      )}

      {/* Steps + Live Progress Bar */}
      {steps.length > 0 && (
        <section className="glass-panel rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex-1 min-w-0 flex items-center gap-2">
              <label htmlFor="routine-title-input" className="sr-only">
                Pipeline title
              </label>
              <input
                ref={routineTitleRef}
                id="routine-title-input"
                type="text"
                value={routineTitle}
                onChange={(e) => setRoutineTitle(e.target.value)}
                placeholder="Pipeline Title"
                className="flex-1 max-w-md bg-transparent text-sm font-semibold text-slate-100 border-b border-transparent focus:border-sky-400 focus:outline-none pb-0.5"
              />
              <VoiceDictationButton
                value={routineTitle}
                onChangeValue={setRoutineTitle}
                inputRef={routineTitleRef}
                size="xs"
                label="Dictate pipeline title"
              />
            </div>
            <div className="flex items-center gap-3 shrink-0 text-xs font-mono tabular-nums text-slate-300">
              <span>
                {progress.done} / {progress.total} ({progress.pct}%)
                {currentStepIndex >= 0 ? ` · Running #${currentStepIndex + 1}` : ''}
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

          <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-sky-400 to-cyan-300 transition-all duration-300"
              style={{ width: `${progress.pct}%` }}
            />
          </div>

          <ol className="space-y-2.5">
            {steps.map((step, idx) => {
              const actionOpt = STEP_ACTION_OPTIONS.find((o) => o.value === step.action);
              const needsGate = requiresStepConfirmation(step.action);
              const agentLabel = step.agent || inferAgentForAction(step.action);
              return (
                <li
                  key={step.id}
                  className={`p-3.5 rounded-xl border transition-colors ${
                    step.status === 'running'
                      ? 'bg-sky-500/10 border-sky-400/50'
                      : step.status === 'done'
                        ? 'bg-emerald-500/10 border-emerald-500/30'
                        : step.status === 'skipped'
                          ? 'bg-amber-500/10 border-amber-500/30'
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
                      <div className="flex items-center gap-1.5 min-w-0">
                        <input
                          type="text"
                          aria-label={`Step ${idx + 1} label`}
                          value={step.label}
                          disabled={isRunning}
                          onChange={(e) => handleUpdateStep(step.id, { label: e.target.value })}
                          placeholder="Step description"
                          className="flex-1 min-w-0 px-2.5 py-1.5 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                        />
                        <VoiceDictationButton
                          value={step.label}
                          onChangeValue={(next) => handleUpdateStep(step.id, { label: next })}
                          size="xs"
                          disabled={isRunning}
                          label={`Dictate step ${idx + 1} label`}
                        />
                      </div>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <input
                          type="text"
                          aria-label={`Step ${idx + 1} parameter`}
                          value={step.param}
                          disabled={isRunning}
                          onChange={(e) => handleUpdateStep(step.id, { param: e.target.value })}
                          placeholder={actionOpt?.placeholder || 'Parameter'}
                          className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono text-slate-200 bg-slate-900 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                        />
                        <VoiceDictationButton
                          value={step.param}
                          onChangeValue={(next) => handleUpdateStep(step.id, { param: next })}
                          size="xs"
                          disabled={isRunning}
                          label={`Dictate step ${idx + 1} parameter`}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between lg:justify-end gap-1.5 shrink-0">
                      <span className="text-[11px] font-mono text-cyan-300 mr-1">{agentLabel}</span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md capitalize ${
                          step.status === 'done'
                            ? 'text-emerald-300 bg-emerald-500/15'
                            : step.status === 'running'
                              ? 'text-sky-300 bg-sky-500/15'
                              : step.status === 'skipped'
                                ? 'text-amber-300 bg-amber-500/15'
                                : step.status === 'error'
                                  ? 'text-rose-300 bg-rose-500/15'
                                  : 'text-slate-400 bg-slate-800'
                        }`}
                      >
                        {step.status === 'done' && <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                        {step.status === 'running' && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                        {step.status === 'error' && <XCircle className="w-3.5 h-3.5" aria-hidden="true" />}
                        {step.status}
                      </span>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => void handleRetryStep(idx)}
                          disabled={isRunning}
                          title="Retry Step"
                          aria-label={`Retry step ${idx + 1}`}
                          className="p-1.5 text-slate-400 hover:text-sky-300 disabled:opacity-30 rounded-md hover:bg-slate-800 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleForceSkip(idx)}
                          disabled={isRunning}
                          title="Force Skip Step"
                          aria-label={`Force skip step ${idx + 1}`}
                          className="p-1.5 text-slate-400 hover:text-amber-300 disabled:opacity-30 rounded-md hover:bg-slate-800 cursor-pointer"
                        >
                          <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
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
                          Confirmation gate active before dialing/sending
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

      {/* Saved Pipelines */}
      <section className="glass-panel rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">Saved Orchestration Pipelines</h2>
          <span className="text-xs font-mono text-slate-400 tabular-nums">{routines.length}</span>
        </div>

        {routines.length === 0 ? (
          <p className="text-xs text-slate-400">
            No saved pipelines yet. Build a multi-agent workflow above and click &ldquo;Save Pipeline&rdquo; to reuse it anytime.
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
                    aria-label={`Delete pipeline ${routine.title}`}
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
