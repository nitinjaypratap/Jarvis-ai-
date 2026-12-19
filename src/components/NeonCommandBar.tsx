import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Lightbulb,
  Loader2,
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
  voiceOutputEnabled: boolean;
  onToggleVoiceOutput: () => void;
  isListening?: boolean;
  onToggleMic?: () => void;
  lang?: string;
  placeholder?: string;
}

const FOCUS_QUICK_ACTIONS = [
  { id: 'tips', label: 'Give me tips', icon: Lightbulb, prefix: 'Give me practical tips for: ' },
  { id: 'explain', label: 'Explain this', icon: BookOpen, prefix: 'Explain this simply: ' },
  { id: 'summarize', label: 'Summarize', icon: Sparkles, prefix: 'Summarize clearly: ' },
];

export function NeonCommandBar({
  value,
  onChangeValue,
  onSubmit,
  onStopProcessing,
  isProcessing,
  isResponseRevealing = false,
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
      ? 'border-cyan-300/90 shadow-[0_0_26px_rgba(34,211,238,0.42),0_0_48px_rgba(139,92,246,0.22)]'
      : barState === 'typing' || barState === 'expanded'
        ? 'border-cyan-400/90 shadow-[0_0_28px_rgba(56,189,248,0.45),0_0_44px_rgba(168,85,247,0.28)]'
        : barState === 'focus'
          ? 'border-sky-400/85 shadow-[0_0_24px_rgba(56,189,248,0.38),0_0_40px_rgba(139,92,246,0.2)]'
          : barState === 'response'
            ? 'border-violet-400/85 shadow-[0_0_28px_rgba(139,92,246,0.42),0_0_46px_rgba(34,211,238,0.32)]'
            : 'border-sky-400/50 hover:border-cyan-300/80 shadow-[0_0_18px_rgba(14,165,233,0.18)] hover:shadow-[0_0_28px_rgba(56,189,248,0.34),0_0_44px_rgba(139,92,246,0.22)]';

  return (
    <div
      data-testid="neon-command-bar"
      data-bar-state={barState}
      className="relative w-full max-w-2xl mx-auto"
    >
      {/* Response Wave Crest (State 5) */}
      {barState === 'response' && (
        <div
          aria-hidden="true"
          className="flex items-end justify-center gap-1 h-6 mb-1.5 animate-response-wave pointer-events-none"
        >
          {[0.3, 0.5, 0.8, 1, 0.72, 0.92, 0.65, 0.85, 0.52, 0.75, 0.44, 0.3].map((v, i) => (
            <span
              key={i}
              className="w-1 rounded-full animate-wave-bar"
              style={{
                height: `${Math.round(v * 22)}px`,
                background: 'linear-gradient(180deg, #67e8f9 0%, #38bdf8 55%, #a855f7 100%)',
                animationDelay: `${i * 0.08}s`,
                animationDuration: '0.9s',
              }}
            />
          ))}
        </div>
      )}

      {/* Expanded Focus Mode (State 6) */}
      {expanded ? (
        <div
          className={`relative overflow-hidden rounded-2xl border bg-[#060d22]/95 p-3.5 sm:p-4 transition-all duration-200 ${borderGlowClass}`}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-cyan-400 via-blue-500 to-purple-500 opacity-90"
          />
          <div className="flex items-start gap-2.5">
            <Sparkles className="w-5 h-5 text-cyan-300 mt-1 shrink-0" aria-hidden="true" />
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
              className="flex-1 min-w-0 bg-transparent text-sm sm:text-base text-slate-100 placeholder:text-slate-400 focus:outline-none resize-none leading-relaxed"
            />
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="Collapse focus mode"
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800/70 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-800/90 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-900/80 hover:bg-slate-800 border border-sky-400/25 hover:border-cyan-300/60 rounded-full cursor-pointer transition-colors"
                  >
                    <Icon className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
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
                className="p-2.5 text-slate-200 bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 rounded-xl cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center"
              >
                {voiceOutputEnabled ? (
                  <Volume2 className="w-4 h-4 text-cyan-300" aria-hidden="true" />
                ) : (
                  <VolumeX className="w-4 h-4 text-slate-400" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void triggerSubmit()}
                disabled={isProcessing || !value.trim()}
                aria-label="Send extended command"
                className="p-2.5 text-white bg-gradient-to-br from-sky-500 to-violet-600 hover:from-sky-400 hover:to-violet-500 disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-500 rounded-xl cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shadow-[0_0_16px_rgba(139,92,246,0.45)]"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Single-Line Neon Command Bar (States 1-5) */
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void triggerSubmit();
          }}
          className={`relative overflow-hidden flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-2xl border bg-[#060d22]/92 backdrop-blur-xl transition-all duration-200 ${borderGlowClass}`}
        >
          {/* Animated Typing Light-Flow Sheen */}
          {(barState === 'typing' || barState === 'sending') && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 left-0 h-[2px] w-1/2 bg-gradient-to-r from-transparent via-cyan-300 to-purple-400 animate-neon-flow"
            />
          )}

          {/* Left: Sparkle or Circular Loader */}
          <span className="shrink-0 pl-0.5 flex items-center justify-center">
            {barState === 'sending' ? (
              <Loader2 className="w-5 h-5 text-cyan-300 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles
                className={`w-5 h-5 transition-colors ${
                  barState === 'response' ? 'text-cyan-200' : 'text-cyan-400'
                }`}
                aria-hidden="true"
              />
            )}
          </span>

          {/* Center Input */}
          <label htmlFor="neon-command-input" className="sr-only">
            Ask JARVIS
          </label>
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
            className={`flex-1 min-w-0 bg-transparent px-1 py-2 text-sm sm:text-[15px] focus:outline-none min-h-[40px] ${
              barState === 'response'
                ? 'text-cyan-100 placeholder:text-cyan-300 font-medium'
                : 'text-slate-100 placeholder:text-slate-400'
            }`}
          />

          {/* Right Controls: Focus Expand, Mic, Speaker, Send/Stop */}
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label="Expand focus mode"
            title="Expand for long questions"
            className="hidden sm:flex p-2 text-slate-400 hover:text-cyan-200 hover:bg-slate-800/70 rounded-xl cursor-pointer min-h-[40px] min-w-[40px] items-center justify-center shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          {onToggleMic ? (
            <button
              type="button"
              onClick={onToggleMic}
              aria-label={isListening ? 'Stop voice listening' : 'Start voice listening'}
              aria-pressed={isListening}
              className={`p-2 rounded-xl border cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0 transition-colors ${
                isListening
                  ? 'text-emerald-200 bg-emerald-500/20 border-emerald-400/60 shadow-[0_0_12px_rgba(16,185,129,0.45)]'
                  : 'text-cyan-300 bg-slate-900/75 hover:bg-slate-800 border-sky-400/30'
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
            className="p-2 text-cyan-300 bg-slate-900/75 hover:bg-slate-800 border border-sky-400/30 rounded-xl cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
          >
            {voiceOutputEnabled ? (
              <Volume2 className="w-4 h-4 text-cyan-300" aria-hidden="true" />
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
              className="p-2 rounded-xl border border-cyan-300/70 bg-slate-900/90 text-cyan-200 cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0 shadow-[0_0_16px_rgba(34,211,238,0.45)]"
            >
              <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!value.trim()}
              aria-label="Send command"
              className={`p-2 rounded-xl border cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0 transition-all ${
                value.trim()
                  ? 'text-white bg-gradient-to-br from-sky-500 to-violet-600 border-violet-300/70 shadow-[0_0_18px_rgba(139,92,246,0.55)] hover:from-sky-400 hover:to-violet-500'
                  : 'text-slate-400 bg-slate-900/75 border-sky-400/25 disabled:cursor-not-allowed'
              }`}
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </form>
      )}
    </div>
  );
}
