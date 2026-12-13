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
          <h1 className="text-xl font-bold text-slate-900">
            Desktop Python Companion
          </h1>
          <p className="text-sm text-slate-600">
            Corrected, ready-to-run Python implementation with fixed class indentation, deduplicated methods, preference memory, and confirmation gates.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopyCode()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedCode ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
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
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Download jarvis_desktop.py
          </button>
        </div>
      </div>

      {/* Dependencies Setup */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900">
            1. Install Dependencies
          </h2>
          <button
            type="button"
            onClick={() => void handleCopyInstall()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
          >
            {copiedInstall ? 'Copied' : 'Copy'}
          </button>
        </div>
        <pre className="p-3.5 bg-slate-900 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto leading-relaxed">
          {PYTHON_INSTALL_COMMANDS}
        </pre>
      </section>

      {/* Complete Python Script */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-4">
          <span className="font-mono text-xs font-medium text-slate-700">
            jarvis_desktop.py
          </span>
          <span className="text-xs text-slate-500 tabular-nums">
            {JARVIS_PYTHON_CODE.split('\n').length} lines · Python 3.10+
          </span>
        </div>
        <pre className="p-5 bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto max-h-[540px] leading-relaxed">
          <code>{JARVIS_PYTHON_CODE}</code>
        </pre>
      </section>
    </div>
  );
}
