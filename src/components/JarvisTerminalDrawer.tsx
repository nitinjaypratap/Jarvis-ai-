import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  RotateCcw,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import {
  type TerminalLogEntry,
  loadTerminalHistory,
  saveTerminalHistory,
} from '../utils/terminalCli';
import { VoiceDictationButton } from './VoiceDictationButton';

interface JarvisTerminalDrawerProps {
  open: boolean;
  onClose: () => void;
  logs: TerminalLogEntry[];
  onClearLogs: () => void;
  onExecuteCli: (input: string) => Promise<void>;
}

export function JarvisTerminalDrawer({
  open,
  onClose,
  logs,
  onClearLogs,
  onExecuteCli,
}: JarvisTerminalDrawerProps) {
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>(() => loadTerminalHistory());
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [expandedJsonId, setExpandedJsonId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const cliInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    saveTerminalHistory(history);
  }, [history]);

  useEffect(() => {
    if (open && endRef.current) {
      endRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [logs.length, open]);

  if (!open) return null;

  const runCommand = async (raw: string) => {
    const cmd = raw.trim();
    if (!cmd) return;
    setHistory((prev) => [...prev.filter((h) => h !== cmd), cmd].slice(-50));
    setHistoryIdx(-1);
    setInput('');
    await onExecuteCli(cmd);
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      commandHistory: history,
      logs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jarvis-terminal-session-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const lastCmd = history[history.length - 1] || '';

  const terminalNode = (
    <div
      data-testid="jarvis-terminal-drawer"
      role="region"
      aria-label="JARVIS Developer Terminal"
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-3 right-3 sm:left-auto sm:right-4 z-50 sm:w-[min(680px,calc(100vw-2rem))] max-w-[calc(100vw-1.5rem)] h-[min(460px,70dvh)] rounded-2xl bg-slate-950/95 backdrop-blur-xl border border-cyan-400/40 shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-3 sm:px-4 py-2.5 bg-slate-900/90 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="w-4 h-4 text-cyan-300 shrink-0" aria-hidden="true" />
          <span className="font-mono text-xs font-bold text-slate-100 truncate">
            JARVIS Terminal / CLI Console
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!lastCmd}
            onClick={() => void runCommand(lastCmd)}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono text-sky-300 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 rounded cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            Replay
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono text-emerald-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
          >
            <Download className="w-3 h-3" aria-hidden="true" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={onClearLogs}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono text-slate-300 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
          >
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            Clear
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close JARVIS Terminal"
            className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Log Stream */}
      <div className="flex-1 p-3 overflow-y-auto font-mono text-xs space-y-1.5 bg-[#020617]">
        {logs.length === 0 ? (
          <div className="text-slate-500 space-y-1 p-2">
            <p>JARVIS OS CLI Ready. Try:</p>
            <p className="text-cyan-400/90">  jarvis --exec &quot;play lo-fi on youtube&quot;</p>
            <p className="text-cyan-400/90">  jarvis --status hardware</p>
            <p className="text-cyan-400/90">  jarvis --app whatsapp --to &quot;Mom&quot; --send &quot;Hello&quot;</p>
            <p className="text-cyan-400/90">  jarvis --help</p>
          </div>
        ) : (
          logs.map((entry) => (
            <div key={entry.id} className="leading-relaxed">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-slate-500 tabular-nums">{entry.timestamp}</span>
                <span
                  className={
                    entry.level === 'error'
                      ? 'text-rose-400 font-bold'
                      : entry.level === 'http'
                        ? 'text-amber-300 font-bold'
                        : entry.level === 'agent'
                          ? 'text-cyan-300 font-bold'
                          : entry.level === 'cmd'
                            ? 'text-emerald-300 font-bold'
                            : 'text-slate-300'
                  }
                >
                  [{entry.source}]
                </span>
                {entry.httpStatus && (
                  <span className="px-1.5 py-0.2 bg-slate-800 text-amber-200 rounded text-[10px]">
                    HTTP {entry.httpStatus}
                  </span>
                )}
                <span className="text-slate-200 break-all">{entry.message}</span>
                {entry.jsonPayload && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedJsonId((prev) => (prev === entry.id ? null : entry.id))
                    }
                    className="text-[10px] text-sky-400 hover:underline cursor-pointer"
                  >
                    {expandedJsonId === entry.id ? 'hide JSON' : 'view JSON'}
                  </button>
                )}
              </div>
              {entry.jsonPayload && expandedJsonId === entry.id && (
                <pre className="mt-1 sm:ml-10 p-2 rounded bg-slate-900/90 border border-slate-800 text-[11px] text-sky-200 max-w-full overflow-x-auto">
                  {JSON.stringify(entry.jsonPayload, null, 2)}
                </pre>
              )}
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      {/* CLI Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runCommand(input);
        }}
        className="px-3 py-2.5 bg-slate-900/90 border-t border-slate-800 flex items-center gap-2"
      >
        <span className="font-mono text-xs font-bold text-cyan-400 shrink-0">&gt;</span>
        <input
          ref={cliInputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' && history.length > 0) {
              e.preventDefault();
              const nextIdx = historyIdx < history.length - 1 ? historyIdx + 1 : history.length - 1;
              setHistoryIdx(nextIdx);
              setInput(history[history.length - 1 - nextIdx] || '');
            } else if (e.key === 'ArrowDown' && historyIdx >= 0) {
              e.preventDefault();
              const nextIdx = historyIdx - 1;
              setHistoryIdx(nextIdx);
              setInput(nextIdx >= 0 ? history[history.length - 1 - nextIdx] || '' : '');
            }
          }}
          placeholder='jarvis --exec "play lo-fi on youtube"  (↑/↓ history)'
          className="flex-1 min-w-0 bg-transparent font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
        />
        <VoiceDictationButton
          value={input}
          onChangeValue={setInput}
          inputRef={cliInputRef}
          size="xs"
          label="Dictate terminal command"
        />
        <button
          type="submit"
          disabled={!input.trim()}
          className="px-3 py-1.5 text-xs font-mono font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 disabled:bg-slate-800 disabled:text-slate-500 rounded cursor-pointer"
        >
          Run
        </button>
      </form>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(terminalNode, document.body);
  }
  return terminalNode;
}
