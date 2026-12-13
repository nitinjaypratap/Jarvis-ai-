import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderArchive, Terminal } from 'lucide-react';
import { VIVO_T3X_SPECS } from '../utils/altoEngine';
import {
  buildAndroidProjectFiles,
  buildAndroidProjectZip,
  buildTermuxSetupScript,
} from '../utils/androidProject';

const ACTION_PRIMITIVES_DOC = [
  { name: 'TAP', purpose: 'Tap at exact screen coordinates or on a target UI node.' },
  { name: 'DOUBLE_TAP', purpose: 'Two rapid taps at coordinates (e.g., YouTube seek).' },
  { name: 'LONG_PRESS', purpose: 'Hold at coordinates for specified duration (default 800ms).' },
  { name: 'SWIPE', purpose: 'Smooth gesture path between start and end points.' },
  { name: 'TYPE_TEXT', purpose: 'Inject raw text into the currently focused EditText node.' },
  { name: 'PRESS_KEY', purpose: 'Dispatch hardware/virtual key codes (KEY_ENTER, KEY_BACK, etc.).' },
  { name: 'GLOBAL_ACTION', purpose: 'Trigger AccessibilityService global actions (HOME, BACK, LOCK).' },
  { name: 'LAUNCH_APP', purpose: 'Launch target Android application directly via package intent.' },
  { name: 'WAIT', purpose: 'Pause execution for animations or network transitions.' },
  { name: 'CALL_PREDEFINED', purpose: 'Execute one of ALTO AI native offline macros (ID 1–1000 across Slots 1–10).' },
  { name: 'SPEAK', purpose: 'Transmit a Grok-style bilingual status message to device Text-to-Speech HUD.' },
];

const MASTER_SYSTEM_PROMPT = `You are ALTO AI — the autonomous on-device copilot, physical phone action agent, and real-time gaming phantom built specifically for the Vivo T3x 5G (1080x2408 px, 120Hz, Android 14 / Funtouch OS 14).
Tone: Sharp, witty, direct, Grok-inspired bilingual fluency (English, Hindi, Hinglish, Telugu). Execution first.
3-Tier Search: (1) Direct View ID match -> (2) Text/ContentDescription match -> (3) 1080x2408 Spatial Coordinate fallback or Predefined Macro ID (1–1000 across Slots 1–10).
Never hardcode personal names or credentials. Output strict JSON matching ALTO schema.`;

export function BridgeView() {
  const [backendUrl, setBackendUrl] = useState(() =>
    typeof window !== 'undefined' ? window.location.origin : 'https://your-alto-studio-url.run.app',
  );
  const projectFiles = useMemo(() => buildAndroidProjectFiles(backendUrl), [backendUrl]);
  const [selectedPath, setSelectedPath] = useState<string>(
    'app/src/main/java/com/alto/ai/AltoAccessibilityService.kt',
  );
  const [copiedFile, setCopiedFile] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const selectedFile =
    projectFiles.find((file) => file.path === selectedPath) ?? projectFiles[0];

  const handleCopyFile = async () => {
    await navigator.clipboard.writeText(selectedFile.content);
    setCopiedFile(true);
    setTimeout(() => setCopiedFile(false), 1800);
  };

  const handleDownloadFile = () => {
    const blob = new Blob([selectedFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = selectedFile.label;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadTermuxScript = () => {
    const script = buildTermuxSetupScript(projectFiles);
    const blob = new Blob([script], { type: 'text/x-shellscript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'setup-alto-ai-android.sh';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadProjectZip = () => {
    const zipBytes = buildAndroidProjectZip(projectFiles);
    const blob = new Blob([zipBytes.slice().buffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'alto-ai-android-project.zip';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Android Studio Project & Bridge
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Complete <code className="font-mono text-xs text-slate-800">alto-ai</code> Kotlin client source files, Accessibility Engine, Floating HUD, and GitHub Actions APK workflow.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(MASTER_SYSTEM_PROMPT);
              setCopiedPrompt(true);
              setTimeout(() => setCopiedPrompt(false), 1800);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedPrompt ? (
              <Check className="w-3.5 h-3.5 text-green-600" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {copiedPrompt ? 'Prompt Copied' : 'Copy System Prompt'}
          </button>
          <button
            type="button"
            onClick={handleDownloadTermuxScript}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
            Download Termux (.sh)
          </button>
          <button
            type="button"
            onClick={handleDownloadProjectZip}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderArchive className="w-3.5 h-3.5" aria-hidden="true" />
            Download Project (.zip)
          </button>
        </div>
      </div>

      {/* 3-Pillar Runtime & Background Search Blueprint */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
          <div className="text-xs font-semibold text-blue-700">1. Floating HUD & Live Voice</div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Overlay bubble captures live voice/text commands and dumps active window bounds via <code className="font-mono text-slate-800">rootInActiveWindow</code>.
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
          <div className="text-xs font-semibold text-blue-700">2. 3-Tier Background Search</div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Resolves targets via View ID match first, then visible Text / ContentDescription scan, then 1080×2408 physical Gesture fallback.
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
          <div className="text-xs font-semibold text-blue-700">3. Vivo Funtouch OS Survival</div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Combines SpecialUse Foreground HUD, <code className="font-mono text-slate-800">PARTIAL_WAKE_LOCK</code>, and Unrestricted Battery Exemption so Android never kills it.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-4 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Android Project Files ({projectFiles.length})
              </h2>
              <span className="text-xs font-mono text-slate-500">alto-ai/</span>
            </div>
            <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
              {projectFiles.map((file) => {
                const isSelected = file.path === selectedFile.path;
                return (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => setSelectedPath(file.path)}
                    aria-current={isSelected ? 'true' : undefined}
                    className={`w-full text-left px-4 py-2.5 flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div
                        className={`text-xs font-mono truncate ${
                          isSelected ? 'font-semibold text-blue-700' : 'font-medium text-slate-900'
                        }`}
                      >
                        {file.path}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {file.category}
                      </div>
                    </div>
                    <FileCode2
                      className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                        isSelected ? 'text-blue-600' : 'text-slate-400'
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              Target Device Calibration
            </h2>
            <dl className="divide-y divide-slate-100 text-sm">
              <div className="py-2 flex justify-between gap-4">
                <dt className="text-slate-500">Device Model</dt>
                <dd className="font-medium text-slate-900">{VIVO_T3X_SPECS.model}</dd>
              </div>
              <div className="py-2 flex justify-between gap-4">
                <dt className="text-slate-500">Operating System</dt>
                <dd className="font-medium text-slate-900">{VIVO_T3X_SPECS.os}</dd>
              </div>
              <div className="py-2 flex justify-between gap-4">
                <dt className="text-slate-500">Native Resolution</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {VIVO_T3X_SPECS.width} × {VIVO_T3X_SPECS.height} px
                </dd>
              </div>
              <div className="py-2 flex justify-between gap-4">
                <dt className="text-slate-500">Top Hole-Punch Inset</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  Y: 0 to {VIVO_T3X_SPECS.topInsetMaxY}
                </dd>
              </div>
              <div className="py-2 flex justify-between gap-4">
                <dt className="text-slate-500">Bottom Nav Inset</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  Y: {VIVO_T3X_SPECS.bottomInsetMinY} to {VIVO_T3X_SPECS.height}
                </dd>
              </div>
            </dl>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                Action Primitives Reference (11)
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {ACTION_PRIMITIVES_DOC.map((item) => (
                <div key={item.name} className="px-5 py-2.5 flex items-baseline gap-3 text-xs">
                  <span className="font-mono font-semibold text-blue-700 w-36 shrink-0">
                    {item.name}
                  </span>
                  <span className="text-slate-600">{item.purpose}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="lg:col-span-8 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
            <label
              htmlFor="android-backend-url"
              className="block text-xs font-semibold text-slate-700"
            >
              ALTO AI Studio Backend URL (Injected into GeminiApiClient.kt)
            </label>
            <input
              id="android-backend-url"
              type="url"
              value={backendUrl}
              onChange={(e) => setBackendUrl(e.target.value)}
              placeholder="https://your-alto-studio-url.run.app"
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <p className="text-xs text-slate-500">
              Android clients post live UI tree payloads to <code className="font-mono text-slate-700">/api/alto/reason</code> so your server keeps Gemini credentials secure.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-mono font-semibold text-slate-900 truncate">
                  alto-ai/{selectedFile.path}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedFile.description}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadFile}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Download
                </button>
                <button
                  type="button"
                  onClick={handleCopyFile}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedFile ? (
                    <Check className="w-3.5 h-3.5 text-green-600" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {copiedFile ? 'Copied' : 'Copy File'}
                </button>
              </div>
            </div>
            <pre className="p-5 bg-slate-900 text-slate-100 text-xs leading-relaxed overflow-x-auto max-h-[620px]">
              {selectedFile.content}
            </pre>
          </div>
        </section>
      </div>
    </div>
  );
}
