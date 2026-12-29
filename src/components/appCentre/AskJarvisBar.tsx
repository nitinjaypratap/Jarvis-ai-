import { useRef } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  ExecutedStepResult,
  ExecutionMode,
  RouteDecision,
} from '../../appAware/automation/types';
import { VoiceDictationButton } from '../VoiceDictationButton';

export interface AskJarvisFeedback {
  readonly id: string;
  readonly commandText: string;
  readonly routeDecision: RouteDecision;
  readonly message: string;
  readonly mode?: ExecutionMode;
  readonly steps?: readonly ExecutedStepResult[];
  readonly fallbackNeeded?: boolean;
}

interface AskJarvisBarProps {
  appLabel: string;
  value: string;
  onChangeValue: (next: string) => void;
  onSubmit: (command: string) => void;
  executionMode: ExecutionMode;
  liveBridgeAvailable: boolean;
  onToggleMode: () => void;
  feedback?: AskJarvisFeedback | null;
  onDismissFeedback?: () => void;
  placeholder?: string;
  testIdPrefix: string;
}

function getRouteStyle(route: RouteDecision): string {
  switch (route) {
    case 'FAST_INTENT':
      return 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300';
    case 'SKILL_DOC':
      return 'border-sky-400/40 bg-sky-500/10 text-sky-300';
    case 'NEEDS_CONFIRMATION':
      return 'border-amber-400/50 bg-amber-500/12 text-amber-200';
    case 'BLOCKED':
      return 'border-rose-400/50 bg-rose-500/12 text-rose-300';
    default:
      return 'border-amber-400/35 bg-amber-500/10 text-amber-200';
  }
}

function getStepStyle(status: ExecutedStepResult['status']): string {
  switch (status) {
    case 'OK':
      return 'border-emerald-400/40 bg-emerald-500/12 text-emerald-300';
    case 'FAILED':
      return 'border-rose-400/45 bg-rose-500/12 text-rose-300';
    case 'HANDOFF_VISUAL':
      return 'border-amber-400/45 bg-amber-500/12 text-amber-200';
    default:
      return 'border-slate-600/60 bg-slate-800/80 text-slate-300';
  }
}

/**
 * Shared mobile-safe bottom "Ask JARVIS" command bar for App Center workspaces.
 * Strictly clamped to viewport width (`w-full max-w-full min-w-0 overflow-x-hidden`).
 */
export function AskJarvisBar({
  appLabel,
  value,
  onChangeValue,
  onSubmit,
  executionMode,
  liveBridgeAvailable,
  onToggleMode,
  feedback,
  onDismissFeedback,
  placeholder,
  testIdPrefix,
}: AskJarvisBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const canSend = value.trim().length > 0;

  return (
    <div
      data-testid={`${testIdPrefix}-ask-jarvis-bar`}
      className="sticky bottom-0 z-20 w-full max-w-full min-w-0 overflow-x-hidden rounded-2xl border border-cyan-500/30 bg-[#050c1d]/95 backdrop-blur-xl shadow-[0_-8px_28px_rgba(2,6,23,0.75)] pb-[max(0.5rem,env(safe-area-inset-bottom))]"
    >
      {feedback && (
        <div
          role="status"
          data-testid={`${testIdPrefix}-ask-jarvis-feedback`}
          className="px-3 pt-2.5 pb-1.5 border-b border-slate-800/80 space-y-1.5 min-w-0"
        >
          <div className="flex items-start justify-between gap-2 min-w-0">
            <div className="flex items-start gap-1.5 min-w-0 flex-1">
              {feedback.routeDecision === 'BLOCKED' ? (
                <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              ) : feedback.routeDecision === 'NEEDS_CONFIRMATION' || feedback.fallbackNeeded ? (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border ${getRouteStyle(
                      feedback.routeDecision,
                    )}`}
                  >
                    {feedback.routeDecision}
                  </span>
                  {feedback.mode && (
                    <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border border-slate-700 bg-slate-900 text-slate-300">
                      {feedback.mode}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-200 leading-snug break-words">
                  {feedback.message}
                </p>
              </div>
            </div>
            {onDismissFeedback && (
              <button
                type="button"
                onClick={onDismissFeedback}
                aria-label="Dismiss command feedback"
                className="p-1 text-slate-400 hover:text-white rounded shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {feedback.steps && feedback.steps.length > 0 && (
            <ul className="space-y-1 max-w-full overflow-x-auto">
              {feedback.steps.map((step) => (
                <li
                  key={step.stepIndex}
                  className="flex items-start justify-between gap-2 text-[10px] font-mono min-w-0"
                >
                  <span className="text-slate-300 min-w-0 break-words">
                    {step.stepIndex}. {step.stepType}: {step.target}
                  </span>
                  <span
                    className={`shrink-0 px-1.5 py-0.5 rounded border text-[9px] ${getStepStyle(
                      step.status,
                    )}`}
                  >
                    {step.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const cmd = value.trim();
          if (!cmd) return;
          onSubmit(cmd);
        }}
        className="w-full max-w-full min-w-0 p-2 sm:p-2.5 flex items-center gap-1.5 sm:gap-2"
      >
        <button
          type="button"
          data-testid={`${testIdPrefix}-mode-toggle`}
          onClick={onToggleMode}
          title={
            liveBridgeAvailable
              ? 'Toggle between native LIVE and simulated DRY_RUN execution'
              : 'Browser preview runs DRY_RUN safely; native Android enables LIVE'
          }
          className={`px-2 py-1.5 rounded-lg border text-[10px] font-mono font-semibold shrink-0 cursor-pointer transition-colors ${
            executionMode === 'LIVE'
              ? liveBridgeAvailable
                ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-400/45 bg-amber-500/12 text-amber-200'
              : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-400/45'
          }`}
        >
          {executionMode}
        </button>

        <div className="relative flex-1 min-w-0 flex items-center">
          <Sparkles
            className="w-3.5 h-3.5 text-cyan-400 absolute left-2.5 pointer-events-none"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            data-testid={`${testIdPrefix}-ask-jarvis-input`}
            value={value}
            onChange={(e) => onChangeValue(e.target.value)}
            placeholder={placeholder || `Ask JARVIS for ${appLabel}…`}
            aria-label={`Ask JARVIS command for ${appLabel}`}
            className="w-full flex-1 min-w-0 h-10 pl-8 pr-2.5 rounded-xl bg-slate-950/90 border border-slate-700/90 focus:border-cyan-400 focus:outline-none text-xs sm:text-sm text-slate-100 placeholder:text-slate-500"
          />
        </div>

        <VoiceDictationButton
          value={value}
          onChangeValue={onChangeValue}
          inputRef={inputRef}
          size="xs"
          label={`Voice command for ${appLabel}`}
        />

        <button
          type="submit"
          data-testid={`${testIdPrefix}-ask-jarvis-send`}
          disabled={!canSend}
          aria-label={`Send command for ${appLabel}`}
          className="h-10 px-3 sm:px-3.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:cursor-not-allowed transition-colors"
        >
          <Send className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </div>
  );
}
