import { LogIn, Play, Trash2, ArrowRight } from 'lucide-react';
import type { ExecutionRunRecord } from '../types/alto';

interface HistoryViewProps {
  isSignedIn: boolean;
  authReady: boolean;
  loading: boolean;
  runs: ExecutionRunRecord[];
  onSignIn: () => void;
  onLoadRun: (run: ExecutionRunRecord) => void;
  onDeleteRun: (runId: string) => Promise<void>;
  onGoToEngine: () => void;
}

export function HistoryView({
  isSignedIn,
  authReady,
  loading,
  runs,
  onSignIn,
  onLoadRun,
  onDeleteRun,
  onGoToEngine,
}: HistoryViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Execution History
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Cloud-synced action plans and reasoning traces stored in your operator workspace.
          </p>
        </div>
        <div className="text-xs text-slate-500 tabular-nums">
          {isSignedIn ? `${runs.length} saved runs` : 'Sign in to sync across devices'}
        </div>
      </div>

      {!authReady || loading ? (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {[1, 2, 3].map((row) => (
            <div key={row} className="p-4 animate-pulse flex items-center justify-between gap-4">
              <div className="space-y-2 flex-1">
                <div className="h-4 bg-slate-200 rounded w-1/3" />
                <div className="h-3 bg-slate-100 rounded w-2/3" />
              </div>
              <div className="h-8 w-24 bg-slate-100 rounded-lg" />
            </div>
          ))}
        </div>
      ) : !isSignedIn ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            Sign in to access saved execution runs
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Saved neural action plans, UI tree evaluations, and custom macros are synced securely to your Google account.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4" aria-hidden="true" />
            Sign in with Google
          </button>
        </div>
      ) : runs.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-4">
          <h2 className="text-base font-semibold text-slate-900">No saved runs yet</h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Run a command in the Action Engine and click Save Run to History to persist it here.
          </p>
          <button
            type="button"
            onClick={onGoToEngine}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors cursor-pointer"
          >
            Open Action Engine
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Command & Reasoning</th>
                  <th className="py-2.5 px-4">Package</th>
                  <th className="py-2.5 px-4">Intent</th>
                  <th className="py-2.5 px-4 text-right">Steps</th>
                  <th className="py-2.5 px-4 text-right">Latency</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {runs.map((run) => (
                  <tr key={run.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4 max-w-md">
                      <div className="font-medium text-slate-900 truncate">{run.userCommand}</div>
                      <div className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                        {run.thoughtProcess}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
                        {new Date(run.createdAtMs).toLocaleString()} · {run.modelUsed}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">
                      {run.currentAppPackage}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700">
                      {run.intentCategory}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 text-right">
                      {run.actionSequence.length}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 text-right">
                      {run.latencyMs}ms
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onLoadRun(run)}
                          aria-label={`Load saved run ${run.userCommand}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Play className="w-3 h-3" aria-hidden="true" />
                          Load
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRun(run.id)}
                          aria-label={`Delete saved run ${run.userCommand}`}
                          className="p-1.5 text-slate-500 hover:text-red-600 rounded-md hover:bg-red-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
