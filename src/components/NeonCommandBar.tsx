import { useEffect, useRef, useState } from 'react';
import {
  ClipboardList,
  GraduationCap,
  Lightbulb,
  Maximize2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { VoiceDictationButton } from './VoiceDictationButton';
import type { SearchVfxPhase } from '../utils/holographicTimeline';

export type CommandBarVisualState =
  | 'idle'
  | 'focus'
  | 'typing'
  | 'sending'
  | 'response'
  | 'expanded';

interface NeonCommandBarProps {
  value: string;
  onChangeValue: (next: string) => void;
  onSubmit: (text?: string) => Promise<void> | void;
  onStopProcessing?: () => void;
  isProcessing: boolean;
  isResponseRevealing?: boolean;
  latestReplyPreview?: string | null;
  voiceOutputEnabled: boolean;
  onToggleVoiceOutput: () => void;
  isListening?: boolean;
  onToggleMic?: () => void;
  vfxPhase?: SearchVfxPhase;
  animationsEnabled?: boolean;
  lang?: string;
  placeholder?: string;
}

const FOCUS_QUICK_ACTIONS = [
  { id: 'tips', label: 'Give me tips', icon: Lightbulb, prefix: 'Give me practical tips for: ' },
  { id: 'explain', label: 'Explain this', icon: GraduationCap, prefix: 'Explain this simply: ' },
  { id: 'summarize', label: 'Summarize', icon: ClipboardList, prefix: 'Summarize clearly: ' },
];

/** Obsidian Microchip PCB Circuit Board SVG overlay rendered cleanly behind the input text */
function PcbCircuitInterior({
  energized,
  animationsEnabled,
}: {
  energized: boolean;
  animationsEnabled: boolean;
}) {
  const cyanClass = animationsEnabled ? (energized ? 'jarvis-trace-fast' : 'jarvis-trace-cyan') : '';
  const goldClass = animationsEnabled ? (energized ? 'jarvis-trace-fast' : 'jarvis-trace-gold') : '';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] z-0"
    >
      {/* Subtle Microchip Die Silhouette in Center */}
      <div
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-24 sm:w-36 h-8 rounded border border-[#00f0ff]/25 bg-[#051024]/70"
        style={{
          boxShadow: energized
            ? 'inset 0 0 18px rgba(0, 240, 255, 0.32), 0 0 14px rgba(255, 215, 0, 0.25)'
            : 'inset 0 0 10px rgba(0, 240, 255, 0.14)',
        }}
      />
      <svg
        viewBox="0 0 640 72"
        preserveAspectRatio="none"
        className="w-full h-full opacity-90"
      >
        {/* Static PCB Copper/Cyan Track Skeleton */}
        <g fill="none" stroke="rgba(0, 240, 255, 0.18)" strokeWidth="1.2">
          <path d="M0 18 H90 L114 30 H240 L264 18 H376 L400 30 H526 L550 18 H640" />
          <path d="M0 54 H104 L128 42 H224 L248 54 H392 L416 42 H512 L536 54 H640" />
          <path d="M46 0 V14 L64 26 H166" />
          <path d="M594 0 V14 L576 26 H474" />
          <path d="M84 72 V58 L108 46 H204" />
          <path d="M556 72 V58 L532 46 H436" />
        </g>

        {/* Animated Glowing Cyan Electricity Traces */}
        <g
          fill="none"
          stroke={energized ? '#e0fbff' : '#00f0ff'}
          strokeWidth={energized ? '2.2' : '1.5'}
          strokeLinecap="round"
          className={cyanClass}
          style={{ filter: 'drop-shadow(0 0 4px rgba(0,240,255,0.85))' }}
        >
          <path d="M0 18 H90 L114 30 H240 L264 18 H376 L400 30 H526 L550 18 H640" />
          <path d="M46 0 V14 L64 26 H166" />
          <path d="M556 72 V58 L532 46 H436" />
        </g>

        {/* Animated Glowing Gold Electricity Traces */}
        <g
          fill="none"
          stroke="#ffd700"
          strokeWidth={energized ? '2' : '1.35'}
          strokeLinecap="round"
          className={goldClass}
          style={{ filter: 'drop-shadow(0 0 4px rgba(255,215,0,0.82))' }}
        >
          <path d="M0 54 H104 L128 42 H224 L248 54 H392 L416 42 H512 L536 54 H640" />
          <path d="M594 0 V14 L576 26 H474" />
          <path d="M84 72 V58 L108 46 H204" />
        </g>

        {/* Glowing Via Nodes */}
        {[
          [90, 18, '#00f0ff'],
          [240, 30, '#ffd700'],
          [400, 30, '#00f0ff'],
          [550, 18, '#ffd700'],
          [128, 42, '#ffd700'],
          [512, 42, '#00f0ff'],
        ].map(([cx, cy, color], idx) => (
          <circle
            key={idx}
            cx={cx as number}
            cy={cy as number}
            r={energized ? 2.8 : 2}
            fill={color as string}
            opacity={energized ? 1 : 0.72}
          />
        ))}
      </svg>
      {/* Subtle Dark Center Readability Scrim so input text stays crisp */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg, rgba(2,8,20,0.42) 0%, rgba(2,8,20,0.72) 22%, rgba(2,8,20,0.72) 78%, rgba(2,8,20,0.42) 100%)',
        }}
      />
    </div>
  );
}

export function NeonCommandBar({
  value,
  onChangeValue,
  onSubmit,
  onStopProcessing,
  isProcessing,
  isResponseRevealing = false,
  latestReplyPreview = null,
  voiceOutputEnabled,
  onToggleVoiceOutput,
  isListening = false,
  onToggleMic,
  vfxPhase = 'idle',
  animationsEnabled = true,
  lang = 'en-IN',
  placeholder = 'Ask JARVIS...',
}: NeonCommandBarProps) {
  const [focused, setFocused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!isProcessing) {
      submittingRef.current = false;
    }
  }, [isProcessing]);

  useEffect(() => {
    if (expanded) {
      textareaRef.current?.focus();
    }
  }, [expanded]);

  const barState: CommandBarVisualState =
    isProcessing || vfxPhase === 'charging'
      ? 'sending'
      : expanded
        ? 'expanded'
        : isResponseRevealing && !value.trim()
          ? 'response'
          : value.trim().length > 0 && focused
            ? 'typing'
            : focused
              ? 'focus'
              : 'idle';

  const triggerSubmit = async (override?: string) => {
    const clean = (override ?? value).trim();
    if (!clean || isProcessing || submittingRef.current) return;
    submittingRef.current = true;
    try {
      await onSubmit(clean);
      if (expanded) setExpanded(false);
    } finally {
      submittingRef.current = false;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void triggerSubmit();
    } else if (e.key === 'Escape' && expanded) {
      setExpanded(false);
    }
  };

  const energized = barState === 'sending' || barState === 'typing' || vfxPhase === 'charging' || vfxPhase === 'reassembling';

  const borderGlowClass =
    barState === 'sending'
      ? 'border-[#00f0ff] shadow-[0_0_28px_rgba(0,240,255,0.62),0_0_48px_rgba(255,215,0,0.32)]'
      : barState === 'typing' || barState === 'expanded'
        ? 'border-[#00f0ff]/95 shadow-[0_0_28px_rgba(0,112,243,0.48),0_0_38px_rgba(255,215,0,0.22)]'
        : barState === 'focus'
          ? 'border-[#00f0ff]/90 shadow-[0_0_24px_rgba(0,240,255,0.45)]'
          : barState === 'response'
            ? 'border-[#00f0ff]/90 shadow-[0_0_28px_rgba(0,240,255,0.42),0_0_36px_rgba(255,215,0,0.2)]'
            : 'border-[#00f0ff]/60 hover:border-[#00f0ff]/95 shadow-[0_0_20px_rgba(0,240,255,0.24),inset_0_0_16px_rgba(0,240,255,0.1)]';

  const sweepActive =
    barState === 'focus' || barState === 'typing' || barState === 'sending' || barState === 'response';

  const vfxTransitionClass =
    vfxPhase === 'shattering'
      ? 'jarvis-bar-shattering'
      : vfxPhase === 'result_docked'
        ? 'opacity-0 scale-90 pointer-events-none select-none'
        : vfxPhase === 'reassembling'
          ? 'jarvis-bar-reassembling'
          : 'opacity-100 scale-100';

  return (
    <div
      data-testid="neon-command-bar"
      data-bar-state={barState}
      data-vfx-phase={vfxPhase}
      className={`relative w-full max-w-2xl mx-auto transition-all duration-300 ${vfxTransitionClass}`}
    >
      {/* Brief Cyan Shatter Flash Ripple (2.5s - 4.0s) */}
      {vfxPhase === 'shattering' && (
        <div
          aria-hidden="true"
          data-testid="command-bar-shatter-ripple"
          className="pointer-events-none absolute -inset-4 rounded-full bg-[radial-gradient(circle,rgba(224,251,255,0.92)_0%,rgba(0,240,255,0.55)_42%,transparent_72%)] jarvis-shatter-ripple z-30"
        />
      )}

      {/* STATE 5: Glowing Soundwave Crest emerging along the top border */}
      {barState === 'response' && vfxPhase === 'idle' && (
        <div
          aria-hidden="true"
          className="flex items-end justify-center gap-1 h-6 mb-1 animate-response-wave pointer-events-none"
        >
          {[0.24, 0.42, 0.68, 0.94, 0.66, 1, 0.78, 0.92, 0.6, 0.84, 0.48, 0.7, 0.36, 0.24].map(
            (v, i) => (
              <span
                key={i}
                className="w-[3.5px] rounded-full animate-wave-bar"
                style={{
                  height: `${Math.round(v * 22)}px`,
                  background: 'linear-gradient(180deg, #00f0ff 0%, #38bdf8 52%, #ffd700 100%)',
                  boxShadow: '0 0 8px rgba(0, 240, 255, 0.72)',
                  animationDelay: `${i * 0.06}s`,
                  animationDuration: '0.82s',
                }}
              />
            ),
          )}
        </div>
      )}

      {/* STATE 6: Focus / Expanded Mode */}
      {expanded ? (
        <div
          data-sweep-active="true"
          className={`neon-bar-sweep relative overflow-hidden rounded-2xl border bg-[#030916]/95 backdrop-blur-xl p-4 transition-all duration-200 ${borderGlowClass}`}
        >
          <PcbCircuitInterior energized={energized} animationsEnabled={animationsEnabled} />
          <span
            aria-hidden="true"
            className="hazard-stripes pointer-events-none absolute top-0 right-14 h-[4px] w-20 rounded-b-sm opacity-90 z-10"
          />

          <div className="relative z-10 flex items-start gap-3">
            <Sparkles className="w-5 h-5 text-[#00f0ff] mt-1 shrink-0 drop-shadow-[0_0_8px_#00f0ff]" aria-hidden="true" />
            <label htmlFor="neon-focus-textarea" className="sr-only">
              Ask JARVIS extended prompt
            </label>
            <textarea
              ref={textareaRef}
              id="neon-focus-textarea"
              rows={3}
              value={value}
              onChange={(e) => onChangeValue(e.target.value)}
              onKeyDown={handleKeyDown}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder="Ask JARVIS a detailed question… (Shift+Enter for new line)"
              className="flex-1 min-w-0 bg-transparent text-sm sm:text-base text-slate-100 placeholder:text-slate-300/80 focus:outline-none resize-none leading-relaxed caret-[#00f0ff]"
            />
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="Collapse focus mode"
              className="p-1.5 text-slate-300 hover:text-white rounded-lg hover:bg-slate-800/80 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="relative z-10 mt-3.5 pt-3 border-t border-[#00f0ff]/22 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {FOCUS_QUICK_ACTIONS.map((qa) => {
                const Icon = qa.icon;
                return (
                  <button
                    key={qa.id}
                    type="button"
                    onClick={() => {
                      const next = value.trim() ? `${qa.prefix}${value.trim()}` : qa.prefix;
                      onChangeValue(next);
                      textareaRef.current?.focus();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-100 bg-[#07132c]/90 hover:bg-[#0d1f46] border border-[#00f0ff]/45 hover:border-[#ffd700] rounded-full cursor-pointer transition-all"
                  >
                    <Icon className="w-3.5 h-3.5 text-[#00f0ff]" aria-hidden="true" />
                    {qa.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 ml-auto">
              <VoiceDictationButton
                value={value}
                onChangeValue={onChangeValue}
                inputRef={textareaRef}
                lang={lang}
                label="Dictate extended command"
              />
              <button
                type="button"
                onClick={onToggleVoiceOutput}
                aria-label={voiceOutputEnabled ? 'Disable speech output' : 'Enable speech output'}
                aria-pressed={voiceOutputEnabled}
                className="p-2.5 text-slate-200 bg-[#08152f]/90 hover:bg-slate-800 border border-[#00f0ff]/35 rounded-xl cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center"
              >
                {voiceOutputEnabled ? (
                  <Volume2 className="w-4 h-4 text-[#00f0ff]" aria-hidden="true" />
                ) : (
                  <VolumeX className="w-4 h-4 text-slate-400" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void triggerSubmit()}
                disabled={isProcessing || !value.trim()}
                aria-label="Send extended command"
                className="p-2.5 text-slate-950 bg-gradient-to-br from-[#00f0ff] to-[#0ea5e9] hover:from-[#e0fbff] hover:to-[#00f0ff] disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-500 rounded-xl cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shadow-[0_0_18px_rgba(0,240,255,0.52)]"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Obsidian Microchip PCB Circuit-Board Command Bar */
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void triggerSubmit();
          }}
          data-sweep-active={sweepActive ? 'true' : 'false'}
          className={`neon-bar-sweep relative overflow-hidden flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-2xl border bg-[#030a18]/92 backdrop-blur-xl transition-all duration-200 ${borderGlowClass}`}
        >
          {/* Animated Cyan & Gold PCB Circuit Interior */}
          <PcbCircuitInterior energized={energized} animationsEnabled={animationsEnabled} />

          {/* Top-right tech hazard stripes (///) while typing */}
          {barState === 'typing' && (
            <span
              aria-hidden="true"
              data-testid="typing-hazard-stripes"
              className="hazard-stripes pointer-events-none absolute -top-[2px] right-16 h-[4px] w-24 rounded-full z-10"
            />
          )}

          {/* Animated Typing / Sending light-flow bar */}
          {(barState === 'typing' || barState === 'sending') && (
            <div className="pointer-events-none absolute inset-x-4 top-0 h-[2px] overflow-hidden rounded-full z-10">
              <div className="h-full w-1/2 bg-gradient-to-r from-transparent via-[#00f0ff] to-[#ffd700] animate-neon-flow" />
            </div>
          )}

          {/* Left: 4-point Sparkle OR Spinning Neon Ring Loader */}
          <span className="relative z-10 shrink-0 pl-0.5 flex items-center justify-center w-6 h-6">
            {barState === 'sending' ? (
              <svg aria-hidden="true" viewBox="0 0 28 28" className="w-5 h-5 animate-orb-spin-fast">
                <defs>
                  <linearGradient id="cmdSpinRing" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#00f0ff" />
                    <stop offset="100%" stopColor="#ffd700" />
                  </linearGradient>
                </defs>
                <circle cx="14" cy="14" r="10.5" fill="none" stroke="rgba(0,240,255,0.2)" strokeWidth="2.8" />
                <circle
                  cx="14"
                  cy="14"
                  r="10.5"
                  fill="none"
                  stroke="url(#cmdSpinRing)"
                  strokeWidth="2.8"
                  strokeDasharray="36 32"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <Sparkles
                className="w-5 h-5 text-[#00f0ff] drop-shadow-[0_0_8px_rgba(0,240,255,0.75)]"
                aria-hidden="true"
              />
            )}
          </span>

          {/* Center Input */}
          <label htmlFor="neon-command-input" className="sr-only">
            Ask JARVIS
          </label>
          <div className="relative z-10 flex-1 min-w-0 flex items-center">
            <input
              ref={inputRef}
              id="neon-command-input"
              type="text"
              value={isProcessing || vfxPhase === 'charging' ? '' : value}
              readOnly={isProcessing || vfxPhase === 'charging'}
              onChange={(e) => onChangeValue(e.target.value)}
              onKeyDown={handleKeyDown}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder={
                vfxPhase === 'charging'
                  ? 'TRANSMITTING...'
                  : barState === 'sending'
                    ? 'Processing...'
                    : barState === 'response'
                      ? 'Result ready • Ask follow-up...'
                      : placeholder
              }
              className={`w-full min-w-0 bg-transparent px-1 py-2 text-sm sm:text-[15px] font-medium focus:outline-none min-h-[40px] caret-[#00f0ff] ${
                vfxPhase === 'charging' || barState === 'sending'
                  ? 'text-cyan-100 placeholder:text-[#00f0ff] placeholder:font-mono placeholder:tracking-widest animate-pulse'
                  : 'text-slate-50 placeholder:text-slate-200/80'
              }`}
              style={{ textShadow: '0 1px 6px rgba(2, 6, 23, 0.95)' }}
            />
          </div>

          {/* Right Controls: Expand Focus, Mic, Speaker, Send */}
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label="Expand focus mode"
            title="Expand for long questions"
            className="relative z-10 hidden sm:flex p-2 text-slate-300 hover:text-[#00f0ff] hover:bg-slate-800/70 rounded-xl cursor-pointer min-h-[40px] min-w-[40px] items-center justify-center shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          {onToggleMic ? (
            <button
              type="button"
              onClick={onToggleMic}
              aria-label={isListening ? 'Stop voice listening' : 'Start voice listening'}
              aria-pressed={isListening}
              className={`relative z-10 p-2 rounded-xl border cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0 transition-all ${
                isListening
                  ? 'text-[#e0fbff] bg-[#00f0ff]/25 border-[#00f0ff] shadow-[0_0_16px_rgba(0,240,255,0.68)]'
                  : 'text-[#e0fbff] bg-[#061329]/85 hover:bg-[#0b2345] border-[#00f0ff]/45'
              }`}
            >
              {isListening ? (
                <MicOff className="w-4 h-4 text-[#00f0ff]" aria-hidden="true" />
              ) : (
                <Mic className="w-4 h-4 text-[#cbd5e1]" aria-hidden="true" />
              )}
            </button>
          ) : (
            <div className="relative z-10">
              <VoiceDictationButton
                value={value}
                onChangeValue={onChangeValue}
                inputRef={inputRef}
                lang={lang}
                label="Dictate command"
              />
            </div>
          )}

          <button
            type="button"
            onClick={onToggleVoiceOutput}
            aria-label={voiceOutputEnabled ? 'Disable speech output' : 'Enable speech output'}
            aria-pressed={voiceOutputEnabled}
            className="relative z-10 p-2 text-slate-200 bg-[#061329]/85 hover:bg-[#0b2345] border border-[#00f0ff]/45 rounded-xl cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
          >
            {voiceOutputEnabled ? (
              <Volume2 className="w-4 h-4 text-[#00f0ff]" aria-hidden="true" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-400" aria-hidden="true" />
            )}
          </button>

          {isProcessing ? (
            <button
              type="button"
              onClick={onStopProcessing}
              aria-label="Stop processing"
              title="Stop active request"
              className="relative z-10 p-1.5 rounded-xl border border-[#00f0ff]/80 bg-[#08152f]/95 text-[#00f0ff] cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0 shadow-[0_0_20px_rgba(0,240,255,0.52)]"
            >
              <svg aria-hidden="true" viewBox="0 0 36 36" className="absolute inset-0.5 w-[calc(100%-4px)] h-[calc(100%-4px)] animate-orb-spin-fast">
                <circle cx="18" cy="18" r="15" fill="none" stroke="#00f0ff" strokeWidth="2.2" strokeDasharray="34 28" strokeLinecap="round" />
              </svg>
              <svg aria-hidden="true" viewBox="0 0 36 36" className="absolute inset-1.5 w-[calc(100%-12px)] h-[calc(100%-12px)] animate-orb-spin-reverse-fast">
                <circle cx="18" cy="18" r="13" fill="none" stroke="#ffd700" strokeWidth="2" strokeDasharray="18 22" strokeLinecap="round" />
              </svg>
              <Square className="relative w-2.5 h-2.5 fill-current" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!value.trim()}
              aria-label="Send command"
              className={`relative z-10 p-2 rounded-xl border cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0 transition-all ${
                value.trim()
                  ? 'text-slate-950 bg-gradient-to-br from-[#00f0ff] to-[#0ea5e9] border-[#e0fbff]/90 shadow-[0_0_20px_rgba(0,240,255,0.72)] hover:brightness-110'
                  : 'text-slate-950 bg-[#00f0ff]/85 border-[#00f0ff]/75 shadow-[0_0_16px_rgba(0,240,255,0.45)] opacity-85 hover:opacity-100 disabled:cursor-not-allowed'
              }`}
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </form>
      )}

      {barState === 'response' && latestReplyPreview && !expanded && vfxPhase === 'idle' && (
        <p
          data-testid="response-wipe-preview"
          className="mt-2 px-3 text-center text-xs sm:text-sm text-cyan-100/95 line-clamp-2 animate-neon-wipe"
        >
          {latestReplyPreview}
        </p>
      )}
    </div>
  );
}

