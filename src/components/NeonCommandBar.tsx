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
  lang?: string;
  placeholder?: string;
}

const FOCUS_QUICK_ACTIONS = [
  { id: 'tips', label: 'Give me tips', icon: Lightbulb, prefix: 'Give me practical tips for: ' },
  { id: 'explain', label: 'Explain this', icon: GraduationCap, prefix: 'Explain this simply: ' },
  { id: 'summarize', label: 'Summarize', icon: ClipboardList, prefix: 'Summarize clearly: ' },
];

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

  const barState: CommandBarVisualState = isProcessing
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

  const borderGlowClass =
    barState === 'sending'
      ? 'border-[#00f0ff]/95 shadow-[0_0_28px_rgba(0,240,255,0.48),0_0_52px_rgba(168,85,247,0.28)]'
      : barState === 'typing' || barState === 'expanded'
        ? 'border-[#00f0ff]/90 shadow-[0_0_30px_rgba(0,112,243,0.48),0_0_48px_rgba(168,85,247,0.3)]'
        : barState === 'focus'
          ? 'border-[#00f0ff]/85 shadow-[0_0_26px_rgba(0,240,255,0.4),0_0_42px_rgba(168,85,247,0.24)]'
          : barState === 'response'
            ? 'border-[#a855f7]/90 shadow-[0_0_30px_rgba(168,85,247,0.44),0_0_50px_rgba(0,240,255,0.36)]'
            : 'border-[#0070f3]/60 hover:border-[#00f0ff]/90 shadow-[0_0_20px_rgba(0,112,243,0.22)] hover:shadow-[0_0_32px_rgba(0,240,255,0.4),0_0_48px_rgba(168,85,247,0.26)]';

  const sweepActive =
    barState === 'focus' || barState === 'typing' || barState === 'sending' || barState === 'response';

  return (
    <div
      data-testid="neon-command-bar"
      data-bar-state={barState}
      className="relative w-full max-w-2xl mx-auto"
    >
      {/* STATE 5: Glowing Soundwave Crest emerging along the top border */}
      {barState === 'response' && (
        <div
          aria-hidden="true"
          className="flex items-end justify-center gap-1 h-7 mb-1.5 animate-response-wave pointer-events-none"
        >
          {[0.24, 0.42, 0.68, 0.94, 0.66, 1, 0.78, 0.92, 0.6, 0.84, 0.48, 0.7, 0.36, 0.24].map(
            (v, i) => (
              <span
                key={i}
                className="w-[4px] rounded-full animate-wave-bar"
                style={{
                  height: `${Math.round(v * 26)}px`,
                  background: 'linear-gradient(180deg, #00f0ff 0%, #0070f3 52%, #a855f7 100%)',
                  boxShadow: '0 0 10px rgba(0, 240, 255, 0.75)',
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
          className={`neon-bar-sweep relative rounded-2xl border bg-[rgba(10,20,40,0.92)] backdrop-blur-xl p-4 transition-all duration-200 ${borderGlowClass}`}
        >
          {/* Top-right tech hazard stripes accent */}
          <span
            aria-hidden="true"
            className="hazard-stripes pointer-events-none absolute top-0 right-14 h-[4px] w-20 rounded-b-sm opacity-90"
          />

          <div className="flex items-start gap-3">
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
              className="flex-1 min-w-0 bg-transparent text-sm sm:text-base text-slate-100 placeholder:text-slate-400 focus:outline-none resize-none leading-relaxed caret-[#00f0ff]"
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

          <div className="mt-3.5 pt-3 border-t border-[#00f0ff]/18 flex flex-wrap items-center justify-between gap-2">
            {/* 3 Glowing Suggestion Chips */}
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
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-100 bg-[#07132c]/90 hover:bg-[#0d1f46] border border-[#00f0ff]/40 hover:border-[#00f0ff] rounded-full cursor-pointer transition-all shadow-[0_0_12px_rgba(0,112,243,0.18)] hover:shadow-[0_0_16px_rgba(0,240,255,0.35)]"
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
                className="p-2.5 text-slate-200 bg-[#08152f]/90 hover:bg-slate-800 border border-[#0070f3]/35 rounded-xl cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center"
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
                className="p-2.5 text-white bg-gradient-to-br from-[#0070f3] to-[#a855f7] hover:from-[#00f0ff] hover:to-[#a855f7] disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-500 rounded-xl cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shadow-[0_0_18px_rgba(168,85,247,0.52)]"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* STATES 1–5: Glassmorphic Pill Command Bar */
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void triggerSubmit();
          }}
          data-sweep-active={sweepActive ? 'true' : 'false'}
          className={`neon-bar-sweep relative flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-2 rounded-2xl border bg-[rgba(10,20,40,0.75)] backdrop-blur-xl transition-all duration-200 ${borderGlowClass}`}
        >
          {/* STATE 3: Top-right animated tech hazard stripes (///) */}
          {barState === 'typing' && (
            <span
              aria-hidden="true"
              data-testid="typing-hazard-stripes"
              className="hazard-stripes pointer-events-none absolute -top-[2px] right-16 h-[4px] w-24 rounded-full"
            />
          )}

          {/* Animated Typing / Sending light-flow bar */}
          {(barState === 'typing' || barState === 'sending') && (
            <div className="pointer-events-none absolute inset-x-4 top-0 h-[2px] overflow-hidden rounded-full">
              <div className="h-full w-1/2 bg-gradient-to-r from-transparent via-[#00f0ff] to-[#a855f7] animate-neon-flow" />
            </div>
          )}

          {/* Left: 4-point Sparkle OR Spinning Neon Ring Loader (State 4) */}
          <span className="shrink-0 pl-0.5 flex items-center justify-center w-6 h-6">
            {barState === 'sending' ? (
              <svg
                aria-hidden="true"
                viewBox="0 0 28 28"
                className="w-5 h-5 animate-orb-spin-fast"
              >
                <defs>
                  <linearGradient id="cmdSpinRing" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#00f0ff" />
                    <stop offset="100%" stopColor="#a855f7" />
                  </linearGradient>
                </defs>
                <circle
                  cx="14"
                  cy="14"
                  r="10.5"
                  fill="none"
                  stroke="rgba(0,112,243,0.22)"
                  strokeWidth="2.8"
                />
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
                className={`w-5 h-5 transition-colors drop-shadow-[0_0_8px_rgba(0,240,255,0.65)] ${
                  barState === 'response' ? 'text-[#e0fbff]' : 'text-[#00f0ff]'
                }`}
                aria-hidden="true"
              />
            )}
          </span>

          {/* Center Input / Response Neon Light-Wipe */}
          <label htmlFor="neon-command-input" className="sr-only">
            Ask JARVIS
          </label>
          <div className="relative flex-1 min-w-0 flex items-center">
            <input
              ref={inputRef}
              id="neon-command-input"
              type="text"
              value={isProcessing ? '' : value}
              readOnly={isProcessing}
              onChange={(e) => onChangeValue(e.target.value)}
              onKeyDown={handleKeyDown}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder={
                barState === 'sending'
                  ? 'Processing...'
                  : barState === 'response'
                    ? "Here's your answer..."
                    : placeholder
              }
              className={`w-full min-w-0 bg-transparent px-1 py-2 text-sm sm:text-[15px] focus:outline-none min-h-[40px] caret-[#00f0ff] ${
                barState === 'response'
                  ? 'text-cyan-100 placeholder:text-[#00f0ff] font-medium animate-neon-wipe'
                  : barState === 'sending'
                    ? 'text-cyan-100 placeholder:text-cyan-200 animate-pulse'
                    : 'text-slate-100 placeholder:text-slate-400'
              }`}
            />
            {/* Glowing vertical cursor accent while typing */}
            {barState === 'focus' && !value && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-[106px] top-1/2 -translate-y-1/2 w-[2px] h-5 rounded-full bg-[#00f0ff] shadow-[0_0_8px_#00f0ff] animate-cursor-blink"
              />
            )}
          </div>

          {/* Right Controls: Expand Focus, Mic, Speaker, Send / Dual-Ring HUD Spinner */}
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label="Expand focus mode"
            title="Expand for long questions"
            className="hidden sm:flex p-2 text-slate-400 hover:text-[#00f0ff] hover:bg-slate-800/70 rounded-xl cursor-pointer min-h-[40px] min-w-[40px] items-center justify-center shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          {onToggleMic ? (
            <button
              type="button"
              onClick={onToggleMic}
              aria-label={isListening ? 'Stop voice listening' : 'Start voice listening'}
              aria-pressed={isListening}
              className={`p-2 rounded-xl border cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0 transition-all ${
                isListening
                  ? 'text-[#e0fbff] bg-[#00f0ff]/20 border-[#00f0ff] shadow-[0_0_16px_rgba(0,240,255,0.62)]'
                  : 'text-[#00f0ff] bg-[#08152f]/80 hover:bg-slate-800 border-[#0070f3]/45'
              }`}
            >
              {isListening ? (
                <MicOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Mic className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          ) : (
            <VoiceDictationButton
              value={value}
              onChangeValue={onChangeValue}
              inputRef={inputRef}
              lang={lang}
              label="Dictate command"
            />
          )}

          <button
            type="button"
            onClick={onToggleVoiceOutput}
            aria-label={voiceOutputEnabled ? 'Disable speech output' : 'Enable speech output'}
            aria-pressed={voiceOutputEnabled}
            className="p-2 text-[#00f0ff] bg-[#08152f]/80 hover:bg-slate-800 border border-[#0070f3]/45 rounded-xl cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
          >
            {voiceOutputEnabled ? (
              <Volume2 className="w-4 h-4 text-[#00f0ff]" aria-hidden="true" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-400" aria-hidden="true" />
            )}
          </button>

          {/* STATE 4: Dual-Ring HUD Circular Progress Spinner (Stoppable) */}
          {isProcessing ? (
            <button
              type="button"
              onClick={onStopProcessing}
              aria-label="Stop processing"
              title="Stop active request"
              className="relative p-1.5 rounded-xl border border-[#00f0ff]/75 bg-[#08152f]/95 text-[#00f0ff] cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0 shadow-[0_0_20px_rgba(0,240,255,0.52)]"
            >
              <svg aria-hidden="true" viewBox="0 0 36 36" className="absolute inset-0.5 w-[calc(100%-4px)] h-[calc(100%-4px)] animate-orb-spin-fast">
                <circle cx="18" cy="18" r="15" fill="none" stroke="#00f0ff" strokeWidth="2.2" strokeDasharray="34 28" strokeLinecap="round" />
              </svg>
              <svg aria-hidden="true" viewBox="0 0 36 36" className="absolute inset-1.5 w-[calc(100%-12px)] h-[calc(100%-12px)] animate-orb-spin-reverse-fast">
                <circle cx="18" cy="18" r="13" fill="none" stroke="#a855f7" strokeWidth="2" strokeDasharray="18 22" strokeLinecap="round" />
              </svg>
              <Square className="relative w-2.5 h-2.5 fill-current" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!value.trim()}
              aria-label="Send command"
              className={`p-2 rounded-xl border cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0 transition-all ${
                value.trim()
                  ? 'text-white bg-gradient-to-br from-[#0070f3] to-[#a855f7] border-[#a855f7]/80 shadow-[0_0_22px_rgba(168,85,247,0.62)] hover:from-[#00f0ff] hover:to-[#a855f7]'
                  : 'text-slate-400 bg-[#08152f]/80 border-[#0070f3]/35 disabled:cursor-not-allowed'
              }`}
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </form>
      )}

      {/* Optional Response Reveal preview line with Neon Blue Light-Wipe */}
      {barState === 'response' && latestReplyPreview && !expanded && (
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
