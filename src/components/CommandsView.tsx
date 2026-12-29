import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Brain,
  CheckCircle2,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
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
  applyStepActionUpdate,
  createStepForAction,
  decomposeGoalLocally,
  getDefaultLabelForAction,
  inferAgentForAction,
  inferStageForAction,
  loadActivePipeline,
  loadCommandRoutines,
  moveStep,
  requiresStepConfirmation,
  saveActivePipeline,
  saveCommandRoutines,
  upsertSavedRoutine,
  type ExecutableCommandStep,
  type ExecutableStepActionType,
  type OrchestratorAgentName,
  type PipelineStage,
  type SavedCommandRoutine,
} from '../utils/commandRoutines';
import {
  addAgentPreference,
  clearAgentContextMemory,
  evaluateSkillApproval,
  loadLocalAgentContext,
  matchPresetSkillByVoice,
  PRESET_LOCAL_AGENT_SKILLS,
  recordAgentSkillExecution,
  setLocalAgentMemoryActive,
  type LocalAgentContextMemory,
  type LocalAgentSkillPreset,
} from '../utils/localAgentMemory';
import {
  createMultiAppPreset,
  deleteMultiAppPreset,
  executeMultiAppWorkflow,
  loadMultiAppPresets,
  parseMultiAppWorkflow,
  updateMultiAppPreset,
  type MultiAppDomain,
  type MultiAppExecutionResult,
  type MultiAppPresetStepSpec,
  type MultiAppWorkflowPreset,
} from '../utils/multiAppWorkflow';
import {
  AutonomousAgentController,
  clearExecutionHistory,
  createAutonomousRoutine,
  deleteAutonomousRoutine,
  filterExecutionHistory,
  loadAutonomousRoutines,
  loadExecutionHistory,
  toggleAutonomousRoutineEnabled,
  updateAutonomousRoutine,
  type AutonomousHistoryEntry,
  type AutonomousRoutine,
  type AutonomousRunStatus,
  type AutonomousStepSpec,
  type AutonomousTrigger,
} from '../utils/autonomousAgent';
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
  onRunMultiAppWorkflow?: (
    rawCommandOrPreset: string,
    preset?: MultiAppWorkflowPreset,
  ) => Promise<MultiAppExecutionResult>;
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
  onRunMultiAppWorkflow,
  onLogTerminal,
}: CommandsViewProps) {
  const initialDraft = useMemo(() => loadActivePipeline(), []);
  const [activeRoutineId, setActiveRoutineId] = useState<string | null>(
    () => initialDraft?.routineId ?? null,
  );
  const [goalInput, setGoalInput] = useState(() => initialDraft?.goal ?? '');
  const [routineTitle, setRoutineTitle] = useState(() => initialDraft?.title ?? '');
  const [steps, setSteps] = useState<ExecutableCommandStep[]>(() => initialDraft?.steps ?? []);
  const [routines, setRoutines] = useState<SavedCommandRoutine[]>(() => loadCommandRoutines());
  const [multiAppPresets, setMultiAppPresets] = useState<MultiAppWorkflowPreset[]>(() =>
    loadMultiAppPresets(),
  );
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [presetFormOpen, setPresetFormOpen] = useState(false);
  const [presetTitleInput, setPresetTitleInput] = useState('');
  const [presetTriggerInput, setPresetTriggerInput] = useState('');
  const [presetStepsInput, setPresetStepsInput] = useState('');
  const [lastMultiAppResult, setLastMultiAppResult] = useState<MultiAppExecutionResult | null>(
    null,
  );
  const [isDecomposing, setIsDecomposing] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(-1);
  const [lastOutputPreview, setLastOutputPreview] = useState<string>('');
  const [embedPreviewUrl, setEmbedPreviewUrl] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [usingFallback, setUsingFallback] = useState(false);
  const [agentMemory, setAgentMemory] = useState<LocalAgentContextMemory>(() =>
    loadLocalAgentContext(),
  );
  const [newPreferenceInput, setNewPreferenceInput] = useState('');
  const [pendingApproval, setPendingApproval] = useState<{
    id: string;
    title: string;
    reason: string;
    risks: string[];
    onApprove: () => void;
  } | null>(null);
  const [autonomousRoutines, setAutonomousRoutines] = useState<AutonomousRoutine[]>(() =>
    loadAutonomousRoutines(),
  );
  const [executionHistory, setExecutionHistory] = useState<AutonomousHistoryEntry[]>(() =>
    loadExecutionHistory(),
  );
  const [autonomousRunning, setAutonomousRunning] = useState(false);
  const [autonomousActiveTitle, setAutonomousActiveTitle] = useState<string | null>(null);
  const [routineFormOpen, setRoutineFormOpen] = useState(false);
  const [editingRoutineId, setEditingRoutineId] = useState<string | null>(null);
  const [routineNameInput, setRoutineNameInput] = useState('');
  const [routineTriggerType, setRoutineTriggerType] = useState<AutonomousTrigger['type']>('manual');
  const [routineTriggerValue, setRoutineTriggerValue] = useState('');
  const [routineStepsInput, setRoutineStepsInput] = useState('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<AutonomousRunStatus | 'ALL'>('ALL');
  const [historySearch, setHistorySearch] = useState('');
  const [expandedRunIds, setExpandedRunIds] = useState<Record<string, boolean>>({});

  const stopRef = useRef(false);
  const pausedRef = useRef(false);
  const skipSignalRef = useRef(false);
  const lastOutputRef = useRef('');
  const autonomousControllerRef = useRef<AutonomousAgentController | null>(null);
  if (!autonomousControllerRef.current) {
    autonomousControllerRef.current = new AutonomousAgentController();
  }
  const goalInputRef = useRef<HTMLInputElement | null>(null);
  const routineTitleRef = useRef<HTMLInputElement | null>(null);

  const persistActiveDraft = (
    nextSteps: ExecutableCommandStep[],
    nextTitle = routineTitle,
    nextGoal = goalInput,
    nextRoutineId = activeRoutineId,
  ) => {
    saveActivePipeline({
      routineId: nextRoutineId,
      title: nextTitle,
      goal: nextGoal,
      steps: nextSteps,
      updatedAt: new Date().toISOString(),
    });
  };

  useEffect(() => {
    saveCommandRoutines(routines);
  }, [routines]);

  useEffect(() => {
    saveActivePipeline({
      routineId: activeRoutineId,
      title: routineTitle,
      goal: goalInput,
      steps,
      updatedAt: new Date().toISOString(),
    });
  }, [activeRoutineId, routineTitle, goalInput, steps]);

  const activeNextStepInfo = useMemo(() => {
    if (steps.length === 0) return null;
    if (currentStepIndex >= 0 && steps[currentStepIndex]) {
      return {
        index: currentStepIndex,
        step: steps[currentStepIndex],
        state: 'running' as const,
      };
    }
    const nextPendingIdx = steps.findIndex((s) => s.status === 'pending');
    const idx = nextPendingIdx >= 0 ? nextPendingIdx : 0;
    return {
      index: idx,
      step: steps[idx],
      state: 'ready' as const,
    };
  }, [steps, currentStepIndex]);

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

    const hasSavedPrimaryAction = steps.length > 0 && steps[0].action !== 'summarize_screen_speak';
    const matchedPreset = matchPresetSkillByVoice(goal, {
      allowScreenSummary: !hasSavedPrimaryAction && /^summarize\s+screen\b/i.test(goal),
    });
    if (matchedPreset) {
      const nextSteps = matchedPreset.steps.map((s) => ({
        ...s,
        status: 'pending' as const,
        resultNote: undefined,
      }));
      setActiveRoutineId(null);
      setRoutineTitle(matchedPreset.title);
      setSteps(nextSteps);
      persistActiveDraft(nextSteps, matchedPreset.title, goal, null);
      setStatusNote(`Matched preset Skill "${matchedPreset.title}". Review or run below.`);
      setIsDecomposing(false);
      return;
    }

    // Prefer deterministic multi-intent chaining for well-known composite patterns
    const localPlan = decomposeGoalLocally(goal);
    const isExplicitComposite =
      /(generate|create|make|write)\s+(?:a\s+)?(?:summary|notes|brief|draft)/i.test(goal) &&
      /whatsapp/i.test(goal);

    if (isExplicitComposite) {
      setActiveRoutineId(null);
      setRoutineTitle(localPlan.title);
      setSteps(localPlan.steps);
      persistActiveDraft(localPlan.steps, localPlan.title, goal, null);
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
        setActiveRoutineId(null);
        setRoutineTitle(localPlan.title);
        setSteps(localPlan.steps);
        persistActiveDraft(localPlan.steps, localPlan.title, goal, null);
        setUsingFallback(true);
        setStatusNote('Generated with local multi-agent planner. Edit, reorder, or run below.');
      } else {
        const nextTitle = data.title?.trim() || goal.slice(0, 48);
        setActiveRoutineId(null);
        setRoutineTitle(nextTitle);
        setSteps(parsedSteps);
        persistActiveDraft(parsedSteps, nextTitle, goal, null);
        setUsingFallback(Boolean(data.fallback));
        setStatusNote(`Orchestrator prepared ${parsedSteps.length} chained steps.`);
      }
    } catch {
      setActiveRoutineId(null);
      setRoutineTitle(localPlan.title);
      setSteps(localPlan.steps);
      persistActiveDraft(localPlan.steps, localPlan.title, goal, null);
      setUsingFallback(true);
      setStatusNote('Server unreachable — planned locally with Multi-Agent Engine.');
    } finally {
      setIsDecomposing(false);
    }
  };

  const handleUpdateStep = (id: string, patch: Partial<ExecutableCommandStep>) => {
    let nextTitle = routineTitle;
    const nextSteps = steps.map((s, idx) => {
      if (s.id !== id) return s;
      if (patch.action && patch.action !== s.action) {
        const replaced = applyStepActionUpdate(s, patch.action);
        if (idx === 0 && /summarize\s+screen/i.test(routineTitle)) {
          nextTitle = getDefaultLabelForAction(patch.action);
        }
        return {
          ...replaced,
          ...(patch.label !== undefined ? { label: patch.label } : {}),
          ...(patch.param !== undefined ? { param: patch.param } : {}),
          ...(patch.stage !== undefined ? { stage: patch.stage } : {}),
          ...(patch.agent !== undefined ? { agent: patch.agent } : {}),
        };
      }
      const nextAction = patch.action || s.action;
      return {
        ...s,
        ...patch,
        stage: patch.stage ?? (patch.action ? inferStageForAction(nextAction) : s.stage),
        agent: patch.agent ?? (patch.action ? inferAgentForAction(nextAction) : s.agent),
      };
    });
    setSteps(nextSteps);
    if (nextTitle !== routineTitle) setRoutineTitle(nextTitle);
    persistActiveDraft(nextSteps, nextTitle, goalInput, activeRoutineId);
    if (patch.action) {
      setEmbedPreviewUrl(null);
      setLastOutputPreview('');
      lastOutputRef.current = '';
      setStatusNote(`Updated step action to "${getDefaultLabelForAction(patch.action)}" and saved.`);
    }
  };

  const handleSetPrimaryAction = (action: ExecutableStepActionType, paramOverride?: string) => {
    const replacement = createStepForAction(action, paramOverride);
    const nextSteps =
      steps.length === 0
        ? [replacement]
        : [
            replacement,
            ...steps
              .slice(1)
              .filter((s) => s.action !== 'summarize_screen_speak' || action === 'summarize_screen_speak'),
          ];
    const nextTitle =
      action === 'youtube_search'
        ? `YouTube Auto-Play${replacement.param ? `: ${replacement.param}` : ''}`
        : getDefaultLabelForAction(action);
    const nextGoal =
      action === 'youtube_search'
        ? `YouTube Auto-Play ${replacement.param || 'lofi focus music'}`
        : nextTitle;
    setSteps(nextSteps);
    setRoutineTitle(nextTitle);
    setGoalInput(nextGoal);
    setEmbedPreviewUrl(null);
    setLastOutputPreview('');
    lastOutputRef.current = '';
    setCurrentStepIndex(-1);
    persistActiveDraft(nextSteps, nextTitle, nextGoal, activeRoutineId);
    if (activeRoutineId) {
      const updatedRoutine: SavedCommandRoutine = {
        id: activeRoutineId,
        title: nextTitle,
        goal: nextGoal,
        steps: nextSteps.map((s) => ({ ...s, status: 'pending', resultNote: undefined })),
        createdAt: new Date().toISOString(),
      };
      setRoutines((prev) => {
        const nextList = upsertSavedRoutine(prev, updatedRoutine);
        saveCommandRoutines(nextList);
        return nextList;
      });
    }
    setStatusNote(
      `Primary action set to "${replacement.label}" — old "Summarize Screen" step replaced & saved.`,
    );
  };

  const handleDeleteStep = (id: string) => {
    const nextSteps = steps.filter((s) => s.id !== id);
    setSteps(nextSteps);
    persistActiveDraft(nextSteps, routineTitle, goalInput, activeRoutineId);
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const nextSteps = moveStep(steps, index, index + delta);
    setSteps(nextSteps);
    persistActiveDraft(nextSteps, routineTitle, goalInput, activeRoutineId);
  };

  const handleAddStep = () => {
    const nextStep = createEmptyStep();
    const nextSteps = [...steps, nextStep];
    setSteps(nextSteps);
    persistActiveDraft(nextSteps, routineTitle, goalInput, activeRoutineId);
    setStatusNote(`Added Step ${nextSteps.length} (${nextStep.label}) and saved.`);
  };

  const handleResetStatuses = () => {
    const nextSteps = steps.map((s) => ({ ...s, status: 'pending' as const, resultNote: undefined }));
    setSteps(nextSteps);
    setCurrentStepIndex(-1);
    setEmbedPreviewUrl(null);
    setLastOutputPreview('');
    lastOutputRef.current = '';
    persistActiveDraft(nextSteps, routineTitle, goalInput, activeRoutineId);
    setStatusNote('Pipeline reset to Pending.');
  };

  const handleSaveRoutine = () => {
    if (steps.length === 0) return;
    const title = (routineTitle.trim() || steps[0]?.label || goalInput.trim() || 'Saved Pipeline').slice(0, 60);
    const id = activeRoutineId || `routine_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const cleanSteps = steps.map((s) => ({ ...s, status: 'pending' as const, resultNote: undefined }));
    const saved: SavedCommandRoutine = {
      id,
      title,
      goal: goalInput.trim() || title,
      steps: cleanSteps,
      createdAt: new Date().toISOString(),
    };
    setActiveRoutineId(id);
    setSteps(cleanSteps);
    const nextList = upsertSavedRoutine(routines, saved);
    setRoutines(nextList);
    saveCommandRoutines(nextList);
    persistActiveDraft(cleanSteps, title, saved.goal, id);
    setStatusNote(`Saved pipeline "${title}". Next run starts with Step #1: ${cleanSteps[0].label}.`);
  };

  const handleLoadRoutine = (routine: SavedCommandRoutine) => {
    const cleanSteps = routine.steps.map((s) => ({ ...s, status: 'pending' as const, resultNote: undefined }));
    setActiveRoutineId(routine.id);
    setGoalInput(routine.goal);
    setRoutineTitle(routine.title);
    setSteps(cleanSteps);
    setCurrentStepIndex(-1);
    setLastOutputPreview('');
    lastOutputRef.current = '';
    setEmbedPreviewUrl(null);
    setUsingFallback(false);
    persistActiveDraft(cleanSteps, routine.title, routine.goal, routine.id);
    setStatusNote(`Loaded pipeline "${routine.title}". Next step: ${cleanSteps[0]?.label || 'None'}.`);
  };

  const handleDeleteRoutine = (routine: SavedCommandRoutine) => {
    const evalRes = evaluateSkillApproval({ title: routine.title, kind: 'delete_skill' });
    setPendingApproval({
      id: `del_${routine.id}`,
      title: `Delete Skill: ${routine.title}`,
      reason: evalRes.reason,
      risks: evalRes.risks,
      onApprove: () => {
        setRoutines((prev) => prev.filter((r) => r.id !== routine.id));
        if (activeRoutineId === routine.id) {
          setActiveRoutineId(null);
          persistActiveDraft(steps, routineTitle, goalInput, null);
        }
        setPendingApproval(null);
        setStatusNote(`Deleted saved skill "${routine.title}".`);
      },
    });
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

  const executeStepsList = async (
    stepList: ExecutableCommandStep[],
    skillIdForMemory: string,
    skillTitleForMemory: string,
    startFrom = 0,
  ) => {
    if (stepList.length === 0 || isRunning) return;
    stopRef.current = false;
    pausedRef.current = false;
    skipSignalRef.current = false;
    setIsPaused(false);
    setIsRunning(true);
    setStatusNote(`Running "${skillTitleForMemory}" locally…`);

    if (startFrom === 0) {
      lastOutputRef.current = '';
      setLastOutputPreview('');
      setEmbedPreviewUrl(null);
      setSteps(stepList.map((s) => ({ ...s, status: 'pending', resultNote: undefined })));
    }

    const snapshot = stepList.map((s) => ({ ...s }));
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
      setStatusNote(`Skill finished (${completed}/${snapshot.length} succeeded).`);
      setAgentMemory((prev) =>
        recordAgentSkillExecution(prev, skillIdForMemory, skillTitleForMemory),
      );
    }
  };

  const requestGuardedRun = (
    stepList: ExecutableCommandStep[],
    skillId: string,
    title: string,
    startFrom = 0,
  ) => {
    if (stepList.length === 0 || isRunning) return;
    const approval = evaluateSkillApproval({ title, steps: stepList, kind: 'routine' });
    if (approval.requiresApproval && startFrom === 0) {
      setPendingApproval({
        id: `run_${skillId}_${Date.now()}`,
        title,
        reason: approval.reason,
        risks: approval.risks,
        onApprove: () => {
          setPendingApproval(null);
          void executeStepsList(stepList, skillId, title, 0);
        },
      });
      return;
    }
    void executeStepsList(stepList, skillId, title, startFrom);
  };

  const handleRunRoutine = (startFrom = 0) => {
    const resolvedSkillId =
      activeRoutineId ||
      `custom_${(routineTitle || 'pipeline').toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    requestGuardedRun(
      steps,
      resolvedSkillId,
      routineTitle.trim() || goalInput.trim() || 'Active Routine',
      startFrom,
    );
  };

  const handleRunPresetSkill = (preset: LocalAgentSkillPreset) => {
    const clonedSteps = preset.steps.map((s) => ({
      ...s,
      id: `${s.id}_${Date.now()}`,
      status: 'pending' as const,
      resultNote: undefined,
    }));
    setActiveRoutineId(null);
    setGoalInput(preset.voicePhrase);
    setRoutineTitle(preset.title);
    setSteps(clonedSteps);
    persistActiveDraft(clonedSteps, preset.title, preset.voicePhrase, null);
    requestGuardedRun(clonedSteps, preset.id, preset.title, 0);
  };

  const inferPresetStepSpec = (rawLine: string): MultiAppPresetStepSpec => {
    const cmd = rawLine.trim();
    const lower = cmd.toLowerCase();
    let domain: MultiAppDomain = 'settings';
    if (/\b(ar\s+camera|ar\s+hud|camera)\b/i.test(lower)) domain = 'camera';
    else if (/\b(whatsapp|bhejo|send\s+preview|chat)\b/i.test(lower)) domain = 'whatsapp';
    else if (/\b(youtube|yt|chalao|bajao|lofi|music)\b/i.test(lower)) domain = 'youtube';
    return { domain, commandText: cmd, label: cmd.slice(0, 48) };
  };

  const handleOpenNewPresetForm = () => {
    setEditingPresetId(null);
    setPresetTitleInput('');
    setPresetTriggerInput('');
    setPresetStepsInput('DND on karo\nYouTube pe lofi focus music chalao');
    setPresetFormOpen(true);
  };

  const handleEditMultiAppPreset = (preset: MultiAppWorkflowPreset) => {
    setEditingPresetId(preset.id);
    setPresetTitleInput(preset.title);
    setPresetTriggerInput(preset.triggerPhrases[0] || preset.title.toLowerCase());
    setPresetStepsInput(preset.stepsSpec.map((s) => s.commandText).join('\n'));
    setPresetFormOpen(true);
  };

  const handleSaveMultiAppPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const lines = presetStepsInput
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!presetTitleInput.trim() || lines.length === 0) return;
    const stepsSpec = lines.map(inferPresetStepSpec);
    const triggers = presetTriggerInput
      .split(/[,;]/)
      .map((t) => t.trim())
      .filter(Boolean);

    if (editingPresetId) {
      const next = updateMultiAppPreset(multiAppPresets, editingPresetId, {
        title: presetTitleInput.trim(),
        triggerPhrases: triggers.length > 0 ? triggers : [presetTitleInput.trim().toLowerCase()],
        stepsSpec,
      });
      setMultiAppPresets(next);
      setStatusNote(`Updated multi-app workflow "${presetTitleInput.trim()}".`);
    } else {
      const { presets: next, created } = createMultiAppPreset(multiAppPresets, {
        title: presetTitleInput.trim(),
        triggerPhrases: triggers.length > 0 ? triggers : [presetTitleInput.trim().toLowerCase()],
        stepsSpec,
      });
      setMultiAppPresets(next);
      setStatusNote(`Created multi-app workflow "${created.title}".`);
    }
    setPresetFormOpen(false);
    setEditingPresetId(null);
  };

  const handleDeleteMultiAppPreset = (preset: MultiAppWorkflowPreset) => {
    const next = deleteMultiAppPreset(multiAppPresets, preset.id);
    setMultiAppPresets(next);
    setStatusNote(`Deleted multi-app workflow "${preset.title}".`);
  };

  const handleRunMultiAppPreset = async (preset: MultiAppWorkflowPreset) => {
    setStatusNote(`Running multi-app workflow "${preset.title}"…`);
    let result: MultiAppExecutionResult;
    if (onRunMultiAppWorkflow) {
      result = await onRunMultiAppWorkflow(preset.triggerPhrases[0] || preset.title, preset);
    } else {
      const plan =
        parseMultiAppWorkflow(preset.triggerPhrases[0] || preset.title, [], [], [preset]) ?? {
          rawCommand: preset.title,
          title: preset.title,
          presetId: preset.id,
          steps: [],
        };
      result = executeMultiAppWorkflow(plan);
    }
    setLastMultiAppResult(result);
    const embedStep = result.stepSummaries.find((s) => Boolean(s.embedUrl));
    if (embedStep?.embedUrl) {
      setEmbedPreviewUrl(embedStep.embedUrl);
    }
    setStatusNote(
      result.paused
        ? `Workflow "${preset.title}" paused cleanly for user action.`
        : `Workflow "${preset.title}" finished (${result.stepSummaries.length} steps).`,
    );
    onLogTerminal?.('agent', 'Multi-App Coordinator', result.summaryText);
  };

  const filteredExecutionHistory = useMemo(
    () =>
      filterExecutionHistory(executionHistory, {
        status: historyStatusFilter,
        searchText: historySearch,
      }),
    [executionHistory, historyStatusFilter, historySearch],
  );

  const parseRoutineTrigger = (): AutonomousTrigger => {
    if (routineTriggerType === 'time_of_day') {
      return { type: 'time_of_day', time24: routineTriggerValue.trim() || '08:00' };
    }
    if (routineTriggerType === 'context_tag') {
      return { type: 'context_tag', tag: routineTriggerValue.trim() || 'focus' };
    }
    return { type: 'manual' };
  };

  const handleOpenNewAutonomousRoutine = () => {
    setEditingRoutineId(null);
    setRoutineNameInput('');
    setRoutineTriggerType('manual');
    setRoutineTriggerValue('');
    setRoutineStepsInput('DND on karo\nYouTube pe lofi focus music chalao');
    setRoutineFormOpen(true);
  };

  const handleEditAutonomousRoutine = (routine: AutonomousRoutine) => {
    setEditingRoutineId(routine.id);
    setRoutineNameInput(routine.title);
    setRoutineTriggerType(routine.trigger.type);
    setRoutineTriggerValue(
      routine.trigger.type === 'time_of_day'
        ? routine.trigger.time24
        : routine.trigger.type === 'context_tag'
          ? routine.trigger.tag
          : '',
    );
    setRoutineStepsInput(routine.steps.map((s) => s.commandText).join('\n'));
    setRoutineFormOpen(true);
  };

  const handleSaveAutonomousRoutine = (e: React.FormEvent) => {
    e.preventDefault();
    const lines = routineStepsInput
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!routineNameInput.trim() || lines.length === 0) return;
    const trigger = parseRoutineTrigger();
    const nextSteps: AutonomousStepSpec[] = lines.map((line, idx) => {
      const spec = inferPresetStepSpec(line);
      const isUniversal = /\b(chrome|maps|clock|alarm|notes|calculator|spotify|notion|swiggy)\b/i.test(
        line,
      );
      return {
        id: `ar_step_${Date.now()}_${idx}`,
        appDomain: isUniversal ? 'universal' : spec.domain,
        commandText: line,
        label: line.slice(0, 48),
      };
    });

    if (editingRoutineId) {
      const next = updateAutonomousRoutine(autonomousRoutines, editingRoutineId, {
        title: routineNameInput.trim(),
        trigger,
        steps: nextSteps,
      });
      setAutonomousRoutines(next);
      setStatusNote(`Updated autonomous routine "${routineNameInput.trim()}".`);
    } else {
      const { routines: next, created } = createAutonomousRoutine(autonomousRoutines, {
        title: routineNameInput.trim(),
        trigger,
        steps: nextSteps,
      });
      setAutonomousRoutines(next);
      setStatusNote(`Saved autonomous routine "${created.title}".`);
    }
    setRoutineFormOpen(false);
    setEditingRoutineId(null);
  };

  const handleRunAutonomousRoutine = async (routine: AutonomousRoutine) => {
    if (!autonomousControllerRef.current || autonomousRunning) return;
    setAutonomousRunning(true);
    setAutonomousActiveTitle(routine.title);
    setStatusNote(`Autonomous Agent running "${routine.title}" (maxSteps 8)…`);
    try {
      const { entry } = await autonomousControllerRef.current.startRun(routine.steps, {
        routineId: routine.id,
        routineTitle: routine.title,
        trigger: routine.trigger,
        source:
          routine.trigger.type === 'time_of_day'
            ? 'time_of_day'
            : routine.trigger.type === 'context_tag'
              ? 'context_tag'
              : 'manual',
      });
      setExecutionHistory(loadExecutionHistory());
      setStatusNote(
        entry.finalStatus === 'CANCELLED'
          ? `Emergency Stop halted "${routine.title}".`
          : `Routine "${routine.title}" finished with status ${entry.finalStatus}.`,
      );
      onLogTerminal?.('agent', 'Autonomous Agent', `${routine.title}: ${entry.finalStatus}`);
      onSpeakConfirmation(
        entry.finalStatus === 'COMPLETED'
          ? `${routine.title} completed.`
          : `${routine.title} ${entry.finalStatus.toLowerCase().replace(/_/g, ' ')}.`,
      );
    } finally {
      setAutonomousRunning(false);
      setAutonomousActiveTitle(null);
    }
  };

  const handleEmergencyStopAutonomous = () => {
    const aborted = autonomousControllerRef.current?.stopRun() ?? false;
    if (aborted) {
      setStatusNote('Emergency Stop triggered — halting remaining autonomous steps…');
    }
  };

  const handleClearMemoryGuarded = () => {
    const approval = evaluateSkillApproval({
      title: 'Persistent Context Memory',
      kind: 'clear_memory',
    });
    setPendingApproval({
      id: `clear_mem_${Date.now()}`,
      title: 'Clear Context Memory',
      reason: approval.reason,
      risks: approval.risks,
      onApprove: () => {
        setAgentMemory((prev) => clearAgentContextMemory(prev));
        setPendingApproval(null);
        setStatusNote('Local agent context memory cleared.');
      },
    });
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
    <div className="space-y-6" data-testid="local-agent-mode-view">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-100">JARVIS Local Agent Mode</h1>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-emerald-500/15 border border-emerald-400/35 text-emerald-200">
              $0 On-Device
            </span>
          </div>
          <p className="text-sm text-slate-400">
            Routines &amp; Skills orchestrator with guarded Action Approval Cards and persistent local context memory.
          </p>
          <p
            data-testid="local-agent-zero-budget-note"
            className="text-xs text-cyan-200/85 bg-cyan-500/10 border border-cyan-500/25 rounded-lg px-3 py-1.5"
          >
            100% free ($0) on-device routines &amp; local memory; 24/7 cloud-computer automation is optional and requires an external backend server.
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
                Save Skill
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
              onClick={() => handleRunRoutine(0)}
              disabled={steps.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-800 disabled:text-slate-500 rounded-lg cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              Run Pipeline
            </button>
          )}
        </div>
      </div>
      {/* Active Saved Next-Step Indicator */}
      <section
        data-testid="active-next-step-indicator"
        className="glass-panel rounded-xl px-4 py-3 border border-cyan-500/35 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
      >
        <div className="min-w-0 space-y-0.5">
          <p className="text-[11px] font-mono uppercase tracking-wide text-cyan-300">
            {activeNextStepInfo?.state === 'running'
              ? 'Running Now'
              : 'Saved Next Step to Run'}
          </p>
          {activeNextStepInfo ? (
            <p className="text-xs sm:text-sm font-semibold text-slate-100 truncate">
              #{activeNextStepInfo.index + 1} · {activeNextStepInfo.step.label}
              {activeNextStepInfo.step.param ? ` (${activeNextStepInfo.step.param})` : ''}
            </p>
          ) : (
            <p className="text-xs text-slate-400">
              No active step queued yet. Pick a primary action or build a pipeline below.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isRunning}
            data-testid="quick-set-youtube-autoplay-btn"
            onClick={() => handleSetPrimaryAction('youtube_search', 'lofi focus music')}
            className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 text-rose-200 cursor-pointer disabled:opacity-50"
          >
            Set Primary: YouTube Auto-Play
          </button>
        </div>
      </section>
      {/* Inline Action Approval Card */}
      {pendingApproval && (
        <section
          role="alertdialog"
          aria-label={pendingApproval.title}
          data-testid="agent-approval-card"
          className="glass-panel rounded-2xl p-4 sm:p-5 border border-amber-400/50 bg-amber-500/10 space-y-3"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-amber-100">
                  Action Approval Required · {pendingApproval.title}
                </h2>
              </div>
              <p className="text-xs text-slate-200">{pendingApproval.reason}</p>
              {pendingApproval.risks.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {pendingApproval.risks.map((risk) => (
                    <span
                      key={risk}
                      className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-slate-950/70 border border-amber-400/35 text-amber-200"
                    >
                      {risk}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              data-testid="agent-approval-cancel-btn"
              onClick={() => setPendingApproval(null)}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="agent-approval-approve-btn"
              onClick={pendingApproval.onApprove}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Approve &amp; Execute
            </button>
          </div>
        </section>
      )}

      {/* 1-Tap & Voice-Triggerable Preset Skills */}
      <section className="space-y-3" aria-label="Preset Local Agent Skills">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">
            Routines / Skills (1-Tap &amp; Voice Trigger)
          </h2>
          <span className="text-[11px] font-mono text-cyan-300">
            Say skill name or tap Run
          </span>
        </div>
        <div
          data-testid="local-agent-skills-grid"
          className="grid grid-cols-1 md:grid-cols-3 gap-3"
        >
          {PRESET_LOCAL_AGENT_SKILLS.map((preset) => (
            <article
              key={preset.id}
              data-testid={preset.id}
              className="glass-panel rounded-xl p-4 border border-cyan-500/25 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-100">{preset.title}</h3>
                  <span className="text-[10px] font-mono text-cyan-300 bg-cyan-500/10 border border-cyan-400/25 px-1.5 py-0.5 rounded">
                    {preset.steps.length} {preset.steps.length === 1 ? 'step' : 'steps'}
                  </span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{preset.description}</p>
                <p className="inline-flex items-center gap-1 text-[11px] font-mono text-sky-300">
                  <Mic className="w-3 h-3" aria-hidden="true" />
                  &ldquo;{preset.voicePhrase}&rdquo;
                </p>
              </div>
              <button
                type="button"
                data-testid={`run-${preset.id}-btn`}
                disabled={isRunning}
                onClick={() => handleRunPresetSkill(preset)}
                className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-45 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                Run Skill
              </button>
            </article>
          ))}
        </div>
      </section>

      {/* Phase 09 — Multi-App Workflows & Presets */}
      <section
        data-testid="multi-app-presets-section"
        className="space-y-3"
        aria-label="Multi-App Workflows and Presets"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Multi-App Intelligence Workflows (YouTube · WhatsApp · Camera/AR · Settings)
            </h2>
            <p className="text-xs text-slate-400">
              Chains native resolvers sequentially and pauses cleanly on disambiguation or 3s Undo Queue.
            </p>
          </div>
          <button
            type="button"
            data-testid="new-multiapp-preset-btn"
            onClick={handleOpenNewPresetForm}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-cyan-200 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            New Multi-App Preset
          </button>
        </div>

        {presetFormOpen && (
          <form
            onSubmit={handleSaveMultiAppPreset}
            className="glass-panel rounded-xl p-4 border border-cyan-400/35 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="multiapp-preset-title"
                  className="block text-[11px] font-medium text-slate-300 mb-1"
                >
                  Preset Name
                </label>
                <input
                  id="multiapp-preset-title"
                  type="text"
                  value={presetTitleInput}
                  onChange={(e) => setPresetTitleInput(e.target.value)}
                  placeholder="e.g. Evening Chill"
                  className="w-full px-3 py-2 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label
                  htmlFor="multiapp-preset-trigger"
                  className="block text-[11px] font-medium text-slate-300 mb-1"
                >
                  Voice Trigger Phrase
                </label>
                <input
                  id="multiapp-preset-trigger"
                  type="text"
                  value={presetTriggerInput}
                  onChange={(e) => setPresetTriggerInput(e.target.value)}
                  placeholder="e.g. evening chill lagao"
                  className="w-full px-3 py-2 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="multiapp-preset-steps"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Ordered Steps (one command per line)
              </label>
              <textarea
                id="multiapp-preset-steps"
                rows={3}
                value={presetStepsInput}
                onChange={(e) => setPresetStepsInput(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPresetFormOpen(false);
                  setEditingPresetId(null);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 bg-slate-900 border border-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 cursor-pointer"
              >
                {editingPresetId ? 'Save Changes' : 'Create Preset'}
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {multiAppPresets.map((preset) => (
            <article
              key={preset.id}
              data-testid={`multiapp-preset-${preset.id}`}
              className="glass-panel rounded-xl p-4 border border-slate-800 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-100">{preset.title}</h3>
                  <span className="text-[10px] font-mono text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-1.5 py-0.5 rounded shrink-0">
                    {preset.stepsSpec.length} steps
                  </span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{preset.description}</p>
                <div className="flex flex-wrap gap-1.5">
                  {preset.stepsSpec.map((st, sIdx) => (
                    <span
                      key={`${preset.id}-st-${sIdx}`}
                      className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-cyan-200"
                    >
                      {sIdx + 1}. {st.domain}
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleRunMultiAppPreset(preset)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  Run Mode
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleEditMultiAppPreset(preset)}
                    className="px-2 py-1 rounded text-[11px] font-medium text-slate-300 hover:text-white bg-slate-900 border border-slate-700 cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete workflow ${preset.title}`}
                    onClick={() => handleDeleteMultiAppPreset(preset)}
                    className="p-1.5 text-slate-400 hover:text-rose-300 rounded hover:bg-slate-800 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>

        {lastMultiAppResult && (
          <div
            data-testid="multi-app-summary-panel"
            className="glass-panel rounded-xl p-4 border border-cyan-500/35 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-cyan-200">
                Last Multi-App Workflow Summary ({lastMultiAppResult.paused ? 'Paused on Gate' : 'Finished'})
              </h3>
              <button
                type="button"
                onClick={() => setLastMultiAppResult(null)}
                className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
              >
                Dismiss
              </button>
            </div>
            <ol className="space-y-1.5">
              {lastMultiAppResult.stepSummaries.map((item) => (
                <li
                  key={item.stepId}
                  className="flex flex-wrap items-center justify-between gap-2 text-xs px-3 py-2 rounded-lg bg-slate-950/70 border border-slate-800"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-mono text-cyan-300 mr-2">
                      #{item.stepIndex + 1} [{item.domain} · {item.action}]
                    </span>
                    <span className="text-slate-200">{item.message}</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold shrink-0 ${
                      item.statusLabel === 'Applied' || item.statusLabel === 'Playing' || item.statusLabel === 'Opened'
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : item.statusLabel === 'Failed' || item.statusLabel === 'Permission Required'
                          ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                          : 'bg-amber-500/15 text-amber-200 border border-amber-500/30'
                    }`}
                  >
                    {item.statusLabel}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>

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

      {/* Saved Custom Skills */}
      <section className="glass-panel rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">Saved Custom Skills &amp; Pipelines</h2>
          <span className="text-xs font-mono text-slate-400 tabular-nums">{routines.length}</span>
        </div>

        {routines.length === 0 ? (
          <p className="text-xs text-slate-400">
            No saved skills yet. Build a multi-agent workflow above and click &ldquo;Save Skill&rdquo; to reuse it anytime.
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
                    onClick={() => handleDeleteRoutine(routine)}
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

      {/* Persistent Context Memory Panel */}
      <section
        data-testid="local-agent-memory-panel"
        className="glass-panel rounded-2xl p-5 border border-cyan-500/25 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Brain className="w-5 h-5 text-cyan-300 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Persistent Context Memory
              </h2>
              <p className="text-xs text-slate-400">
                Remembers preferences &amp; recent skill habits locally on your device.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={agentMemory.enabled}
              data-testid="local-agent-memory-toggle"
              onClick={() =>
                setAgentMemory((prev) => setLocalAgentMemoryActive(prev, !prev.enabled))
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                agentMemory.enabled
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              {agentMemory.enabled ? 'Memory Active' : 'Memory Paused'}
            </button>

            <button
              type="button"
              data-testid="clear-agent-memory-btn"
              onClick={handleClearMemoryGuarded}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-rose-200 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 cursor-pointer"
            >
              Clear Memory
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-3.5 space-y-2.5">
            <p className="text-xs font-semibold text-cyan-300">Saved Preferences</p>
            {agentMemory.preferences.length === 0 ? (
              <p className="text-xs text-slate-500">No saved preferences yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {agentMemory.preferences.map((pref) => (
                  <li key={pref} className="text-xs text-slate-200">
                    • {pref}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-center gap-1.5 pt-1">
              <label htmlFor="agent-pref-input" className="sr-only">
                Add preference to local agent memory
              </label>
              <input
                id="agent-pref-input"
                type="text"
                value={newPreferenceInput}
                onChange={(e) => setNewPreferenceInput(e.target.value)}
                placeholder="Add rule (e.g. Prefer Gemini Hydrogen for chess)"
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newPreferenceInput.trim()) return;
                  setAgentMemory((prev) => addAgentPreference(prev, newPreferenceInput));
                  setNewPreferenceInput('');
                }}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 cursor-pointer shrink-0"
              >
                Save
              </button>
            </div>
          </div>

          <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-3.5 space-y-2.5">
            <p className="text-xs font-semibold text-sky-300">Recent Skill Habits</p>
            {agentMemory.recentHabits.length === 0 ? (
              <p className="text-xs text-slate-500">
                Run any Skill above to record local frequency &amp; timestamps here.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {agentMemory.recentHabits.map((habit) => (
                  <li
                    key={habit.skillId}
                    className="flex items-center justify-between gap-2 text-xs text-slate-200"
                  >
                    <span className="truncate">{habit.title}</span>
                    <span className="font-mono text-[11px] text-cyan-300 shrink-0">
                      {habit.count}×
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Phase 11 — Autonomous Routines & Privacy-Shielded Execution History */}
      <section
        data-testid="autonomous-agent-section"
        aria-label="Autonomous Routines and Execution History"
        className="glass-panel rounded-2xl p-4 sm:p-5 border border-cyan-500/25 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Autonomous Routines &amp; Audit History
            </h2>
            <p className="text-xs text-slate-400">
              Bounded multi-step automation (max 8 steps, 1 retry + safe fallback, Privacy-Shield redacted logs).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {autonomousRunning && (
              <button
                type="button"
                data-testid="autonomous-emergency-stop-btn"
                onClick={handleEmergencyStopAutonomous}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" aria-hidden="true" />
                Emergency Stop ({autonomousActiveTitle || 'Running'})
              </button>
            )}
            <button
              type="button"
              data-testid="new-autonomous-routine-btn"
              onClick={handleOpenNewAutonomousRoutine}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-cyan-200 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              New Routine
            </button>
          </div>
        </div>

        {routineFormOpen && (
          <form
            onSubmit={handleSaveAutonomousRoutine}
            className="rounded-xl p-3.5 bg-slate-950/75 border border-cyan-400/35 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                aria-label="Routine title"
                value={routineNameInput}
                onChange={(e) => setRoutineNameInput(e.target.value)}
                placeholder="Routine name (e.g. Evening Focus)"
                className="px-3 py-1.5 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
              />
              <select
                aria-label="Trigger type"
                value={routineTriggerType}
                onChange={(e) =>
                  setRoutineTriggerType(e.target.value as AutonomousTrigger['type'])
                }
                className="px-3 py-1.5 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
              >
                <option value="manual">Manual Trigger</option>
                <option value="time_of_day">Time of Day (HH:MM)</option>
                <option value="context_tag">Context Tag (study / driving / night)</option>
              </select>
              {routineTriggerType !== 'manual' && (
                <input
                  type="text"
                  aria-label="Trigger value"
                  value={routineTriggerValue}
                  onChange={(e) => setRoutineTriggerValue(e.target.value)}
                  placeholder={routineTriggerType === 'time_of_day' ? '08:00' : 'study'}
                  className="px-3 py-1.5 text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
                />
              )}
            </div>
            <textarea
              rows={3}
              aria-label="Routine steps"
              value={routineStepsInput}
              onChange={(e) => setRoutineStepsInput(e.target.value)}
              placeholder="One command per line"
              className="w-full px-3 py-2 text-xs font-mono text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setRoutineFormOpen(false);
                  setEditingRoutineId(null);
                }}
                className="px-3 py-1 rounded-lg text-xs text-slate-300 bg-slate-900 border border-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1 rounded-lg text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 cursor-pointer"
              >
                {editingRoutineId ? 'Update Routine' : 'Save Routine'}
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {autonomousRoutines.map((routine) => (
            <article
              key={routine.id}
              data-testid={`autonomous-routine-${routine.id}`}
              className="rounded-xl p-3.5 bg-slate-950/75 border border-slate-800 flex flex-col justify-between gap-2.5"
            >
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-100">{routine.title}</h3>
                  <span className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-slate-900 border border-slate-700 text-cyan-300 shrink-0">
                    {routine.trigger.type === 'time_of_day'
                      ? routine.trigger.time24
                      : routine.trigger.type === 'context_tag'
                        ? `#${routine.trigger.tag}`
                        : 'manual'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">{routine.description}</p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={autonomousRunning || !routine.enabled}
                  onClick={() => void handleRunAutonomousRoutine(routine)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-45 cursor-pointer"
                >
                  <Play className="w-3 h-3" aria-hidden="true" />
                  Run Now
                </button>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setAutonomousRoutines((prev) =>
                        toggleAutonomousRoutineEnabled(prev, routine.id),
                      )
                    }
                    className={`px-2 py-0.5 rounded text-[10px] font-mono border cursor-pointer ${
                      routine.enabled
                        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                        : 'bg-slate-900 border-slate-700 text-slate-400'
                    }`}
                  >
                    {routine.enabled ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleEditAutonomousRoutine(routine)}
                    className="px-2 py-0.5 rounded text-[10px] text-slate-300 bg-slate-900 border border-slate-700 cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete autonomous routine ${routine.title}`}
                    onClick={() =>
                      setAutonomousRoutines((prev) =>
                        deleteAutonomousRoutine(prev, routine.id),
                      )
                    }
                    className="p-1 text-slate-400 hover:text-rose-300 rounded cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>

        {/* Execution History & Audit Trail */}
        <div className="pt-2 border-t border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-200">
              Execution History ({filteredExecutionHistory.length})
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                aria-label="Search execution history"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search runs or apps..."
                className="px-2.5 py-1 text-[11px] text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
              />
              <select
                aria-label="Filter execution history status"
                value={historyStatusFilter}
                onChange={(e) =>
                  setHistoryStatusFilter(e.target.value as AutonomousRunStatus | 'ALL')
                }
                className="px-2 py-1 text-[11px] text-slate-100 bg-slate-900 border border-slate-700 rounded-lg"
              >
                <option value="ALL">All Statuses</option>
                <option value="COMPLETED">Completed</option>
                <option value="NEEDS_USER_ACTION">Needs User Action</option>
                <option value="CANCELLED">Cancelled</option>
                <option value="FAILED">Failed</option>
              </select>
              {executionHistory.length > 0 && (
                <button
                  type="button"
                  data-testid="clear-execution-history-btn"
                  onClick={() => {
                    clearExecutionHistory();
                    setExecutionHistory([]);
                  }}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-rose-200 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 cursor-pointer"
                >
                  Clear History
                </button>
              )}
            </div>
          </div>

          {filteredExecutionHistory.length === 0 ? (
            <p className="text-xs text-slate-500">
              No execution runs recorded yet. Run any autonomous routine above to view step outcomes.
            </p>
          ) : (
            <ul className="space-y-2">
              {filteredExecutionHistory.slice(0, 15).map((run) => {
                const expanded = Boolean(expandedRunIds[run.runId]);
                return (
                  <li
                    key={run.runId}
                    className="rounded-xl bg-slate-950/75 border border-slate-800 px-3 py-2.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-xs font-semibold text-slate-100 mr-2">
                          {run.routineTitle}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                          {run.steps.length} steps
                          {run.recoveryAttempts > 0
                            ? ` · ${run.recoveryAttempts} recovery`
                            : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold border ${
                            run.finalStatus === 'COMPLETED'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                              : run.finalStatus === 'CANCELLED'
                                ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                                : 'bg-amber-500/15 text-amber-200 border-amber-500/35'
                          }`}
                        >
                          {run.finalStatus}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedRunIds((prev) => ({
                              ...prev,
                              [run.runId]: !prev[run.runId],
                            }))
                          }
                          className="text-[11px] text-cyan-300 hover:text-cyan-200 cursor-pointer"
                        >
                          {expanded ? 'Hide Steps' : 'Inspect'}
                        </button>
                      </div>
                    </div>
                    {expanded && (
                      <ol className="space-y-1 pt-1 border-t border-slate-800/80">
                        {run.steps.map((st) => (
                          <li
                            key={`${run.runId}-${st.stepId}-${st.stepIndex}`}
                            className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300"
                          >
                            <span className="min-w-0 flex-1 truncate">
                              #{st.stepIndex + 1} [{st.app}] {st.label} — {st.message}
                            </span>
                            <span className="font-mono text-[10px] text-cyan-300 shrink-0">
                              {st.status}
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
