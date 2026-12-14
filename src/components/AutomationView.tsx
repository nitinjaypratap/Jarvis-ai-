import { useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { JarvisWorkflow } from '../types/jarvis';

interface AutomationViewProps {
  workflows: JarvisWorkflow[];
  onStartWorkMode: () => void;
  onCreateWorkflow: (title: string, goal: string, steps: Array<{ title: string; detail: string }>) => void;
  onAdvanceWorkflow: (id: string) => void;
  onResetWorkflow: (id: string) => void;
  onDeleteWorkflow: (id: string) => void;
}

export function AutomationView({
  workflows,
  onStartWorkMode,
  onCreateWorkflow,
  onAdvanceWorkflow,
  onResetWorkflow,
  onDeleteWorkflow,
}: AutomationViewProps) {
  const [goalInput, setGoalInput] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGenerateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    const goal = goalInput.trim();
    if (!goal) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await fetch('/api/jarvis/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command: `Break this goal into an actionable 4-step workflow using CREATE_WORKFLOW: "${goal}"`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate workflow.');
      }
      const steps = data.plan?.payload?.workflowSteps;
      if (Array.isArray(steps) && steps.length > 0) {
        onCreateWorkflow(goal.slice(0, 56), goal, steps);
        setGoalInput('');
      } else {
        throw new Error('JARVIS did not return structured workflow steps. Try specifying a clearer goal.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Workflow generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Automation Engine</h1>
          <p className="text-sm text-slate-600">
            Break large goals into actionable multi-step workflows and execute chained OS routines.
          </p>
        </div>
        <button
          type="button"
          onClick={onStartWorkMode}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Play className="w-4 h-4" aria-hidden="true" />
          Start Work Mode
        </button>
      </div>

      {/* Goal Breakdown Generator */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">
          Create Multi-Step Workflow from Goal
        </h2>
        <form onSubmit={(e) => void handleGenerateWorkflow(e)} className="flex flex-col sm:flex-row gap-3">
          <label htmlFor="workflow-goal-input" className="sr-only">
            Goal description
          </label>
          <input
            id="workflow-goal-input"
            type="text"
            value={goalInput}
            onChange={(e) => setGoalInput(e.target.value)}
            placeholder="Describe a goal (e.g., Launch weekly newsletter and notify team)..."
            className="flex-1 min-w-0 px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
          />
          <button
            type="submit"
            disabled={generating || !goalInput.trim()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:bg-slate-200 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            {generating ? 'Breaking Down Goal...' : 'Generate Workflow'}
          </button>
        </form>
        {error && (
          <p role="alert" className="text-xs text-red-700">
            {error}
          </p>
        )}
      </section>

      {/* Active Workflows */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {workflows.map((wf) => {
          const completedCount = wf.steps.filter((s) => s.status === 'completed').length;
          const totalCount = wf.steps.length;
          const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

          return (
            <section
              key={wf.id}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <p className="text-xs text-slate-500 tabular-nums">
                    <span className="capitalize">{wf.status}</span>
                    <span aria-hidden="true"> · </span>
                    <span>
                      {completedCount}/{totalCount} steps ({pct}%)
                    </span>
                  </p>
                  <h3 className="text-base font-semibold text-slate-900">
                    {wf.title}
                  </h3>
                  <p className="text-xs text-slate-600">{wf.goal}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteWorkflow(wf.id)}
                  aria-label={`Delete workflow "${wf.title}"`}
                  className="p-1.5 text-slate-400 hover:text-red-600 transition-colors shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* Progress bar */}
              <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-sky-600 transition-all duration-200"
                  style={{ width: `${pct}%` }}
                />
              </div>

              <ol className="divide-y divide-slate-100">
                {wf.steps.map((step, index) => (
                  <li key={step.id} className="py-3 flex items-start gap-3">
                    <div className="mt-0.5 shrink-0">
                      {step.status === 'completed' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                      ) : step.status === 'running' ? (
                        <Loader2 className="w-4 h-4 text-sky-600 animate-spin" aria-hidden="true" />
                      ) : (
                        <Circle className="w-4 h-4 text-slate-300" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900">
                        {index + 1}. {step.title}
                      </p>
                      <p className="text-xs text-slate-600">{step.detail}</p>
                    </div>
                    <span className="text-xs text-slate-500 capitalize shrink-0">
                      {step.status}
                    </span>
                  </li>
                ))}
              </ol>

              <div className="flex items-center gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={wf.status === 'completed'}
                  onClick={() => onAdvanceWorkflow(wf.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:bg-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  {wf.status === 'completed' ? 'Completed' : 'Execute Next Step'}
                </button>
                <button
                  type="button"
                  onClick={() => onResetWorkflow(wf.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Reset
                </button>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
