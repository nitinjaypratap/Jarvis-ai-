import { Camera, CheckCircle2, Lock, ShieldAlert, X } from 'lucide-react';
import {
  formatOverdueDuration,
  getBlockedAppOption,
  type ScheduledTask,
} from '../utils/chronosSchedule';

interface FocusLockOverlayProps {
  task: ScheduledTask;
  overdueSeconds: number;
  onSubmitProof: (task: ScheduledTask) => void;
  onMinimize: () => void;
  onCancelForceLock?: (taskId: string) => void;
}

export function FocusLockOverlay({
  task,
  overdueSeconds,
  onSubmitProof,
  onMinimize,
  onCancelForceLock,
}: FocusLockOverlayProps) {
  const remainingSteps = task.subtasks.filter((s) => !s.done);
  const blockedOptions = task.blockedApps
    .map((id) => getBlockedAppOption(id))
    .filter((o): o is NonNullable<typeof o> => Boolean(o));

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="focus-lock-title"
      data-testid="focus-lock-overlay"
      className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-[#070204]/92 backdrop-blur-xl overflow-y-auto"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(244,63,94,0.22),transparent_55%),radial-gradient(circle_at_50%_90%,rgba(245,158,11,0.16),transparent_55%)]"
      />

      <div className="relative w-full max-w-md rounded-3xl bg-[#0c070c]/95 border border-rose-500/70 cq-focus-lock-pulse p-6 sm:p-7 space-y-5 text-center my-auto">
        <button
          type="button"
          onClick={onMinimize}
          aria-label="Minimize to Schedule"
          title="Minimize to Schedule (apps stay locked)"
          className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-white bg-slate-900/70 border border-slate-700/70 cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>

        {/* Shield Emblem */}
        <div className="mx-auto w-16 h-16 rounded-2xl bg-gradient-to-br from-rose-500/30 to-amber-500/20 border border-rose-400/70 flex items-center justify-center shadow-[0_0_32px_rgba(244,63,94,0.45)]">
          <ShieldAlert className="w-8 h-8 text-rose-300" aria-hidden="true" />
        </div>

        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10px] font-mono font-bold uppercase tracking-widest text-rose-200 bg-rose-500/20 border border-rose-400/50">
            <Lock className="w-3 h-3" aria-hidden="true" />
            ACTIVE LOCK · PROOF REQUIRED
          </span>
          <h2 id="focus-lock-title" className="text-xl font-bold text-slate-50 leading-snug">
            {task.title}
          </h2>
          <p className="text-xs text-amber-200/90">
            Allotted time expired without verified completion.
          </p>
        </div>

        {/* Overdue Counter */}
        <div className="rounded-2xl bg-slate-950/80 border border-rose-500/35 px-4 py-3 flex items-center justify-between gap-3">
          <span className="text-xs uppercase tracking-wider text-slate-400 font-mono">
            Overdue
          </span>
          <span
            data-testid="focus-lock-overdue-timer"
            className="font-mono tabular-nums text-2xl font-bold text-rose-300"
          >
            +{formatOverdueDuration(overdueSeconds)}
          </span>
        </div>

        {/* Blocked Apps List */}
        <div className="text-left space-y-2">
          <p className="text-[11px] font-mono uppercase tracking-wider text-rose-200/90">
            Blocked Apps ({blockedOptions.length})
          </p>
          <div className="grid grid-cols-2 gap-2">
            {blockedOptions.map((opt) => (
              <div
                key={opt.id}
                className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-100"
              >
                <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                <span className="truncate font-medium">{opt.label}</span>
              </div>
            ))}
          </div>
          <p className="text-[10px] text-slate-400 leading-relaxed">
            In-app Focus Guard blocks these apps inside App Centre on Web/PWA; Android APK system blocking requires Accessibility permission.
          </p>
        </div>

        {/* Remaining Steps */}
        {remainingSteps.length > 0 && (
          <div className="text-left space-y-1.5 rounded-2xl bg-slate-950/65 border border-slate-800/80 p-3.5 max-h-36 overflow-y-auto">
            <p className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Remaining Steps ({remainingSteps.length})
            </p>
            {remainingSteps.slice(0, 4).map((step) => (
              <div key={step.id} className="flex items-start gap-2 text-xs text-slate-200">
                <CheckCircle2 className="w-3.5 h-3.5 text-amber-400/70 mt-0.5 shrink-0" aria-hidden="true" />
                <span className="leading-snug">{step.title}</span>
              </div>
            ))}
            {remainingSteps.length > 4 && (
              <p className="text-[10px] text-slate-400 pl-5">
                +{remainingSteps.length - 4} more step(s) in Schedule
              </p>
            )}
          </div>
        )}

        {/* Primary Action CTAs */}
        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            data-testid="focus-lock-submit-proof-btn"
            onClick={() => onSubmitProof(task)}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-bold text-slate-950 bg-gradient-to-r from-amber-400 to-rose-400 hover:from-amber-300 hover:to-rose-300 shadow-[0_0_24px_rgba(245,158,11,0.45)] cursor-pointer transition-all"
          >
            <Camera className="w-4 h-4" aria-hidden="true" />
            Submit Proof Photo to Unlock
          </button>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={onMinimize}
              className="flex-1 px-4 py-2 rounded-xl text-xs font-medium text-slate-200 bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 cursor-pointer"
            >
              Open Schedule View
            </button>
            {task.forceLocked && onCancelForceLock && (
              <button
                type="button"
                onClick={() => onCancelForceLock(task.id)}
                className="px-3.5 py-2 rounded-xl text-xs font-medium text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/35 cursor-pointer"
              >
                Exit Test
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
