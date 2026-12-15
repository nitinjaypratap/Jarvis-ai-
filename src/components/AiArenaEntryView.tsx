import {
  ArrowLeft,
  Bot,
  Code2,
  Cpu,
  FileSearch,
  History,
  Image,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Swords,
  Trophy,
  Video,
  Wand2,
} from 'lucide-react';
import { JarvisOrb } from './JarvisOrb';
import type { BrainSettings, JarvisFeelPhase, OrbState } from '../types/jarvis';

interface AiArenaEntryViewProps {
  onReturnHome: () => void;
  orbState: OrbState;
  feelPhase: JarvisFeelPhase;
  brain: BrainSettings;
  offlineModeForced: boolean;
  onVoiceActivate?: () => void;
}

const ARENA_WORKSPACE_ROADMAP = [
  {
    id: 'chat',
    title: 'AI Chat',
    description: 'Streaming Markdown, code blocks, temporary chat, branching & read aloud.',
    icon: MessageSquare,
    accent: 'text-sky-300',
  },
  {
    id: 'battle',
    title: 'AI Battle',
    description: 'Side-by-side multi-model comparisons, blind voting & AI-evaluated winner.',
    icon: Swords,
    accent: 'text-violet-300',
  },
  {
    id: 'image',
    title: 'Image Studio',
    description: 'Capability-gated text-to-image, style presets, aspect ratio & history.',
    icon: Image,
    accent: 'text-cyan-300',
  },
  {
    id: 'code',
    title: 'Code Studio',
    description: 'Multi-file generation, diffs, patch confirmation & sandbox safety rules.',
    icon: Code2,
    accent: 'text-emerald-300',
  },
  {
    id: 'video',
    title: 'Video Studio',
    description: 'Text/image-to-video, storyboards & provider capability checks.',
    icon: Video,
    accent: 'text-amber-300',
  },
  {
    id: 'prompt',
    title: 'Prompt Studio',
    description: 'Reusable prompt templates, constraints & cross-model testing.',
    icon: Wand2,
    accent: 'text-sky-300',
  },
  {
    id: 'research',
    title: 'Research Mode',
    description: 'Source-grounded citations, conflict checks & honest no-source labels.',
    icon: FileSearch,
    accent: 'text-violet-300',
  },
  {
    id: 'rankings',
    title: 'Model Rankings',
    description: 'App-local user wins, blind battle stats & latency leaderboards.',
    icon: Trophy,
    accent: 'text-amber-300',
  },
  {
    id: 'history',
    title: 'History & Assets',
    description: 'Unified searchable archive across chats, battles, code & media.',
    icon: History,
    accent: 'text-slate-300',
  },
  {
    id: 'providers',
    title: 'AI Provider Settings',
    description: 'Cloud & local endpoints (Ollama, LM Studio) with secure backend proxy.',
    icon: Cpu,
    accent: 'text-cyan-300',
  },
] as const;

export function AiArenaEntryView({
  onReturnHome,
  orbState,
  feelPhase,
  brain,
  offlineModeForced,
  onVoiceActivate,
}: AiArenaEntryViewProps) {
  const activeModel = brain.selectedModels[brain.primaryBrain] || 'Default';

  return (
    <div className="min-h-full flex flex-col">
      {/* Sticky AI Arena Header */}
      <header className="bg-slate-950/85 backdrop-blur-xl border-b border-violet-500/25 sticky top-0 z-30 pt-[env(safe-area-inset-top)]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              data-testid="arena-back-home-btn"
              onClick={onReturnHome}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-100 bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-sky-400/50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span className="sm:hidden">Home</span>
              <span className="hidden sm:inline">Back to Home</span>
            </button>

            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-violet-400 shrink-0" aria-hidden="true" />
              <span className="font-display text-sm sm:text-base font-bold tracking-tight text-slate-100 truncate">
                <span className="sm:hidden">AI Arena</span>
                <span className="hidden sm:inline">JARVIS AI Arena</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 text-xs">
            <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-violet-500/15 border border-violet-400/30 text-violet-200 font-medium">
              <Bot className="w-3.5 h-3.5 text-violet-300" aria-hidden="true" />
              {brain.primaryBrain.toUpperCase()} · {activeModel}
            </span>
            <span
              className={`px-2.5 py-1 rounded-md border font-medium whitespace-nowrap ${
                offlineModeForced
                  ? 'bg-amber-500/15 border-amber-400/30 text-amber-200'
                  : 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
              }`}
            >
              {offlineModeForced ? 'Local' : (
                <>
                  <span className="sm:hidden">Cloud + Local</span>
                  <span className="hidden sm:inline">Cloud + Local Ready</span>
                </>
              )}
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Step 1 Operational Banner & Orb */}
        <section className="glass-panel rounded-xl p-6 border border-violet-400/25 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-5 min-w-0">
              <JarvisOrb
                orbState={orbState}
                phaseLabel={feelPhase}
                activeProviderLabel={`${brain.primaryBrain.toUpperCase()} (${brain.reasoningMode})`}
                onActivateVoice={onVoiceActivate}
              />
              <div className="space-y-1.5 min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-violet-300">
                  Operational Mode · Step 1 Shell Active
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-100">
                  JARVIS AI Arena
                </h1>
                <p className="text-sm text-slate-300 leading-relaxed max-w-2xl">
                  Dedicated multi-model AI workspace running side-by-side with your JARVIS Device Assistant.
                  Your Home Page tabs, active drafts, timers, and console state remain live in memory.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onReturnHome}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                Return to Device Assistant
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-slate-800/80 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              Home State Preserved
            </span>
            <span aria-hidden="true">·</span>
            <span>Gesture: Swipe Left to return Home</span>
            <span aria-hidden="true">·</span>
            <span>Keyboard: Alt + ← or Esc</span>
            <span aria-hidden="true">·</span>
            <span>Android: System Back returns Home</span>
          </div>
        </section>

        {/* Step 2-12 Module Directory Preview (Transparently labeled until implemented) */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-200">
              AI Arena Workspace Architecture (Steps 2–12 Queued)
            </h2>
            <span className="text-xs text-slate-400">
              Step 1 Navigation &amp; Gesture Shell Verified
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
            {ARENA_WORKSPACE_ROADMAP.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.id}
                  className="glass-panel-muted rounded-xl p-4 space-y-2 border border-slate-800/80"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Icon className={`w-4 h-4 ${item.accent}`} aria-hidden="true" />
                    <span className="text-[11px] font-mono text-slate-500">Queued</span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-100">{item.title}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{item.description}</p>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
