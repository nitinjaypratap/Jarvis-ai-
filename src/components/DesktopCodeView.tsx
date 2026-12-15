import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import {
  JARVIS_PYTHON_CODE,
  PYTHON_INSTALL_COMMANDS,
} from '../data/jarvisPythonCode';

export function DesktopCodeView() {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedInstall, setCopiedInstall] = useState(false);

  const handleCopyCode = async () => {
    await navigator.clipboard.writeText(JARVIS_PYTHON_CODE);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleCopyInstall = async () => {
    await navigator.clipboard.writeText(PYTHON_INSTALL_COMMANDS);
    setCopiedInstall(true);
    setTimeout(() => setCopiedInstall(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([JARVIS_PYTHON_CODE], { type: 'text/x-python' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'jarvis_desktop.py';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">
            Desktop Python Companion
          </h1>
          <p className="text-sm text-slate-400">
            Offline-first desktop runtime with Vosk / Whisper STT, Edge-TTS / pyttsx3 voice output, preference memory, confirmation gates, and Coding Mode.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopyCode()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-900 border border-slate-700 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedCode ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                Copy Python Code
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Download jarvis_desktop.py
          </button>
        </div>
      </div>

      {/* Dependencies Setup */}
      <section className="glass-panel rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-100">
            1. Install Dependencies
          </h2>
          <button
            type="button"
            onClick={() => void handleCopyInstall()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md transition-colors cursor-pointer"
          >
            {copiedInstall ? 'Copied' : 'Copy'}
          </button>
        </div>
        <pre className="p-3.5 bg-slate-950 border border-slate-800 text-sky-200 rounded-lg text-xs font-mono overflow-x-auto leading-relaxed">
          {PYTHON_INSTALL_COMMANDS}
        </pre>
      </section>

      {/* Complete Python Script */}
      <section className="glass-panel rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between gap-4">
          <span className="font-mono text-xs font-medium text-slate-200">
            jarvis_desktop.py
          </span>
          <span className="text-xs text-slate-400 tabular-nums">
            {JARVIS_PYTHON_CODE.split('\n').length} lines · Python 3.10+
          </span>
        </div>
        <pre className="p-5 bg-slate-950/95 text-slate-200 text-xs font-mono overflow-x-auto max-h-[540px] leading-relaxed">
          <code>{JARVIS_PYTHON_CODE}</code>
        </pre>
      </section>
    </div>
  );
}
