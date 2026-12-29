import { useEffect, useState } from 'react';
import {
  Play,
  Zap,
  BookmarkPlus,
  Copy,
  Check,
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Mic,
  MicOff,
  Volume2,
} from 'lucide-react';
import type {
  AltoActionPlan,
  AltoInputPayload,
  PredefinedMacro,
  UiNodeSummary,
} from '../types/alto';
import { UI_TREE_PRESETS } from '../data/uiTreePresets';
import {
  matchPredefinedMacro,
  validateAltoOutputSchema,
  type SchemaValidationResult,
} from '../utils/altoEngine';
import { DeviceViewport } from './DeviceViewport';

interface ActionEngineViewProps {
  payload: AltoInputPayload;
  onChangePayload: (next: AltoInputPayload) => void;
  actionPlan: AltoActionPlan | null;
  onChangePlan: (
    plan: AltoActionPlan | null,
    meta: { modelUsed: string; latencyMs: number } | null,
  ) => void;
  planMeta: { modelUsed: string; latencyMs: number } | null;
  allMacros: PredefinedMacro[];
  isSignedIn: boolean;
  onSaveRun: () => Promise<void>;
  savingRun: boolean;
  saveSuccessMessage: string | null;
  onRequireSignIn: () => void;
}

export function ActionEngineView({
  payload,
  onChangePayload,
  actionPlan,
  onChangePlan,
  planMeta,
  allMacros,
  isSignedIn,
  onSaveRun,
  savingRun,
  saveSuccessMessage,
  onRequireSignIn,
}: ActionEngineViewProps) {
  const [runningAi, setRunningAi] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [activeStepIndex, setActiveStepIndex] = useState<number | null>(null);
  const [showUiTreeJson, setShowUiTreeJson] = useState(false);
  const [uiTreeDraft, setUiTreeDraft] = useState(() =>
    JSON.stringify(payload.ui_tree_summary, null, 2),
  );
  const [uiTreeParseError, setUiTreeParseError] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [liveVoiceTts, setLiveVoiceTts] = useState(true);
  const [isSimulating, setIsSimulating] = useState(false);

  const QUICK_COMMANDS = [
    'Bhai Gloo wall daal jaldi!',
    'Capture Chess.com board state',
    'Next Instagram reel chalao',
    'Phone lock kar do',
  ];

  useEffect(() => {
    setUiTreeDraft(JSON.stringify(payload.ui_tree_summary, null, 2));
    setUiTreeParseError(null);
  }, [payload.ui_tree_summary]);

  useEffect(() => {
    if (!isSimulating || !actionPlan || actionPlan.action_sequence.length === 0) return;
    let cancelled = false;
    const runPlayback = async () => {
      for (let i = 0; i < actionPlan.action_sequence.length; i++) {
        if (cancelled) return;
        setActiveStepIndex(i);
        const stepDelay = Math.min(1100, Math.max(450, actionPlan.action_sequence[i].delay_after_ms || 550));
        await new Promise((r) => setTimeout(r, stepDelay));
      }
      if (!cancelled) {
        setIsSimulating(false);
        setActiveStepIndex(null);
      }
    };
    runPlayback();
    return () => {
      cancelled = true;
    };
  }, [isSimulating, actionPlan]);

  const selectedNode =
    payload.ui_tree_summary.find((n) => n.id === selectedNodeId) ?? null;

  const validation: SchemaValidationResult | null = actionPlan
    ? validateAltoOutputSchema(actionPlan)
    : null;

  const handleSelectPreset = (presetId: string) => {
    const found = UI_TREE_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    const cloned: AltoInputPayload = JSON.parse(JSON.stringify(found.payload));
    onChangePayload(cloned);
    setUiTreeDraft(JSON.stringify(cloned.ui_tree_summary, null, 2));
    setUiTreeParseError(null);
    setSelectedNodeId(null);
    setErrorMsg(null);
  };

  const handleApplyUiTreeJson = () => {
    try {
      const parsed = JSON.parse(uiTreeDraft);
      if (!Array.isArray(parsed)) {
        setUiTreeParseError('UI tree must be a JSON array of node objects.');
        return;
      }
      onChangePayload({ ...payload, ui_tree_summary: parsed as UiNodeSummary[] });
      setUiTreeParseError(null);
    } catch {
      setUiTreeParseError('Invalid JSON syntax in UI tree editor.');
    }
  };

  const handleRunNeuralReasoning = async () => {
    if (!payload.user_command.trim()) {
      setErrorMsg('Enter a user command before running reasoning.');
      return;
    }
    setRunningAi(true);
    setErrorMsg(null);
    setActiveStepIndex(null);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 45000);

    try {
      const response = await fetch('/api/alto/reason', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || `Request failed with status ${response.status}`);
      }
      onChangePlan(data.plan as AltoActionPlan, {
        modelUsed: String(data.modelUsed ?? 'gemini-4-hydrogen'),
        latencyMs: Number(data.latencyMs ?? 0),
      });
      if (liveVoiceTts && data.plan?.spoken_response) {
        speakHudResponse(String(data.plan.spoken_response));
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        setErrorMsg('Neural reasoning timed out after 45s. Try again or use Match Offline Macro.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to execute neural reasoning.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      setRunningAi(false);
    }
  };

  const speakHudResponse = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-IN';
    utterance.rate = 1.05;
    window.speechSynthesis.speak(utterance);
  };

  const handleVoiceCommand = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setErrorMsg('Voice recognition is not supported in this browser. Type your command instead.');
      return;
    }
    setErrorMsg(null);
    const recognition = new SpeechRec();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    setIsListening(true);
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) {
        onChangePayload({ ...payload, user_command: transcript });
      }
    };
    recognition.onerror = () => {
      setIsListening(false);
    };
    recognition.onend = () => {
      setIsListening(false);
    };
    recognition.start();
  };

  const handleMatchOfflineMacro = () => {
    if (!payload.user_command.trim()) {
      setErrorMsg('Enter a user command to match against the 1,000-macro catalog.');
      return;
    }
    setErrorMsg(null);
    setActiveStepIndex(null);
    const t0 = performance.now();
    const match = matchPredefinedMacro(
      payload.user_command,
      payload.current_app_package,
      allMacros,
    );
    const elapsed = Math.max(1, Math.round(performance.now() - t0));

    if (!match) {
      setErrorMsg(
        'No deterministic offline macro matched directly. Use Neural Reasoning for UI tree synthesis.',
      );
      return;
    }

    onChangePlan(match.plan, {
      modelUsed: `Offline Macro #${match.macro.id}`,
      latencyMs: elapsed,
    });
    if (liveVoiceTts && match.plan.spoken_response) {
      speakHudResponse(match.plan.spoken_response);
    }
  };

  const handleCopyJson = async () => {
    if (!actionPlan) return;
    await navigator.clipboard.writeText(JSON.stringify(actionPlan, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Neural Action Engine
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Convert voice commands and Android accessibility trees into deterministic 1080×2408 execution plans.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span>Target: Vivo T3x 5G</span>
          <span aria-hidden="true">·</span>
          <span>Android 14 (Funtouch OS 14)</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">1080 × 2408 px</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Command Composer & Context */}
        <section aria-label="Input payload composer" className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="space-y-2">
            <label htmlFor="preset-select" className="block text-xs font-semibold text-slate-700">
              Screen Layout Preset
            </label>
            <select
              id="preset-select"
              value={
                UI_TREE_PRESETS.find(
                  (p) => p.payload.current_app_package === payload.current_app_package &&
                    p.payload.focused_activity === payload.focused_activity,
                )?.id ?? ''
              }
              onChange={(e) => handleSelectPreset(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="" disabled>
                Choose an Android screen preset...
              </option>
              {UI_TREE_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="user-command-input" className="block text-xs font-semibold text-slate-700">
                User Voice / Text Command
              </label>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={liveVoiceTts}
                    onChange={(e) => setLiveVoiceTts(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                  />
                  Live TTS HUD
                </label>
                <button
                  type="button"
                  onClick={handleVoiceCommand}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                    isListening
                      ? 'bg-red-50 border-red-200 text-red-700'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {isListening ? (
                    <MicOff className="w-3 h-3" aria-hidden="true" />
                  ) : (
                    <Mic className="w-3 h-3 text-blue-600" aria-hidden="true" />
                  )}
                  {isListening ? 'Listening...' : 'Voice Mic'}
                </button>
              </div>
            </div>
            <textarea
              id="user-command-input"
              rows={3}
              value={payload.user_command}
              onChange={(e) =>
                onChangePayload({ ...payload, user_command: e.target.value })
              }
              placeholder="e.g., Bhai Gloo wall daal jaldi, or Send WhatsApp message to Mom saying Reached safely"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {QUICK_COMMANDS.map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  onClick={() => onChangePayload({ ...payload, user_command: cmd })}
                  className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                >
                  {cmd}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="app-package-input" className="block text-xs font-medium text-slate-700">
                App Package
              </label>
              <input
                id="app-package-input"
                type="text"
                value={payload.current_app_package}
                onChange={(e) =>
                  onChangePayload({ ...payload, current_app_package: e.target.value })
                }
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="focused-activity-input" className="block text-xs font-medium text-slate-700">
                Focused Activity
              </label>
              <input
                id="focused-activity-input"
                type="text"
                value={payload.focused_activity}
                onChange={(e) =>
                  onChangePayload({ ...payload, focused_activity: e.target.value })
                }
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-1">
            <div className="space-y-1">
              <label htmlFor="battery-pct-input" className="block text-xs font-medium text-slate-600">
                Battery (%)
              </label>
              <input
                id="battery-pct-input"
                type="number"
                min={0}
                max={100}
                value={payload.device_context.battery_pct}
                onChange={(e) =>
                  onChangePayload({
                    ...payload,
                    device_context: {
                      ...payload.device_context,
                      battery_pct: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                    },
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="network-input" className="block text-xs font-medium text-slate-600">
                Network
              </label>
              <select
                id="network-input"
                value={payload.device_context.network}
                onChange={(e) =>
                  onChangePayload({
                    ...payload,
                    device_context: { ...payload.device_context, network: e.target.value },
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
              >
                <option value="5G_WIFI">5G_WIFI</option>
                <option value="5G_VOLTE">5G_VOLTE</option>
                <option value="4G_LTE">4G_LTE</option>
                <option value="OFFLINE">OFFLINE</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="device-time-input" className="block text-xs font-medium text-slate-600">
                Device Time
              </label>
              <input
                id="device-time-input"
                type="text"
                value={payload.device_context.time}
                onChange={(e) =>
                  onChangePayload({
                    ...payload,
                    device_context: { ...payload.device_context, time: e.target.value },
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
              />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 space-y-2">
            <button
              type="button"
              aria-expanded={showUiTreeJson}
              onClick={() => setShowUiTreeJson((v) => !v)}
              className="w-full flex items-center justify-between text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
            >
              <span>
                Accessibility UI Tree ({payload.ui_tree_summary.length} nodes)
              </span>
              {showUiTreeJson ? (
                <ChevronUp className="w-4 h-4 text-slate-500" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500" aria-hidden="true" />
              )}
            </button>

            {showUiTreeJson && (
              <div className="space-y-2 pt-1">
                <label htmlFor="ui-tree-json" className="sr-only">
                  UI Tree Summary JSON
                </label>
                <textarea
                  id="ui-tree-json"
                  rows={8}
                  value={uiTreeDraft}
                  onChange={(e) => setUiTreeDraft(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {uiTreeParseError && (
                  <p className="text-xs text-red-600">{uiTreeParseError}</p>
                )}
                <button
                  type="button"
                  onClick={handleApplyUiTreeJson}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  Apply UI Tree JSON
                </button>
              </div>
            )}
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600 mt-0.5" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleRunNeuralReasoning}
              disabled={runningAi}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              {runningAi ? 'Generating Plan...' : 'Run Neural Reasoning'}
            </button>
            <button
              type="button"
              onClick={handleMatchOfflineMacro}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Zap className="w-4 h-4 text-slate-600" aria-hidden="true" />
              Match Offline Macro
            </button>
          </div>
        </section>

        {/* Center Column: Proportional Vivo T3x 5G Viewport */}
        <section aria-label="Vivo T3x 5G coordinate simulator" className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <DeviceViewport
            currentAppPackage={payload.current_app_package}
            focusedActivity={payload.focused_activity}
            uiNodes={payload.ui_tree_summary}
            actionPlan={actionPlan}
            selectedNodeId={selectedNodeId}
            onSelectNode={(node) =>
              setSelectedNodeId((prev) => (prev === node.id ? null : node.id))
            }
            activeStepIndex={activeStepIndex}
          />

          {selectedNode && (
            <div className="border-t border-slate-200 pt-3 space-y-1 text-xs">
              <div className="font-medium text-slate-900 truncate">
                {selectedNode.text ?? selectedNode.content_desc ?? 'Unnamed Node'}
              </div>
              <div className="font-mono text-[11px] text-slate-500 truncate">{selectedNode.id}</div>
              <div className="font-mono tabular-nums text-[11px] text-slate-700">
                Center: ({selectedNode.center.x}, {selectedNode.center.y}) ·{' '}
                {selectedNode.clickable ? 'Clickable' : 'Static'}
              </div>
            </div>
          )}
        </section>

        {/* Right Column: Deterministic Action Plan & Strict JSON */}
        <section aria-label="Generated execution plan" className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Execution Plan</h2>
              {planMeta ? (
                <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                  {planMeta.modelUsed} · {planMeta.latencyMs} ms
                </p>
              ) : (
                <p className="text-xs text-slate-500 mt-0.5">
                  Run reasoning or match a macro to inspect output
                </p>
              )}
            </div>

            {actionPlan && (
              <div className="flex items-center gap-2 shrink-0">
                {actionPlan.spoken_response && (
                  <button
                    type="button"
                    onClick={() => speakHudResponse(actionPlan.spoken_response!)}
                    aria-label="Speak HUD response"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Speak
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopyJson}
                  aria-label="Copy output JSON"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  {copiedJson ? (
                    <Check className="w-3.5 h-3.5 text-green-600" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {copiedJson ? 'Copied' : 'Copy JSON'}
                </button>
              </div>
            )}
          </div>

          {!actionPlan ? (
            <div className="py-14 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700">No execution plan generated yet</p>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">
                Click Run Neural Reasoning for live Gemini UI-tree planning, or Match Offline Macro for instant lookup.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Schema Validation Status */}
              {validation && (
                <div
                  className={`flex items-start gap-2 px-3 py-2 rounded-lg text-xs border ${
                    !validation.valid
                      ? 'bg-red-50 border-red-200 text-red-800'
                      : validation.insetWarnings.length > 0
                        ? 'bg-amber-50 border-amber-200 text-amber-800'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  }`}
                >
                  {!validation.valid ? (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : validation.insetWarnings.length > 0 ? (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div className="space-y-0.5">
                    <div className="font-medium">
                      {!validation.valid
                        ? 'Schema validation failed'
                        : validation.insetWarnings.length > 0
                          ? 'Schema valid with safe inset notice'
                          : 'Strict JSON schema & coordinate bounds verified'}
                    </div>
                    {validation.errors.map((err, i) => (
                      <div key={i}>{err}</div>
                    ))}
                    {validation.insetWarnings.map((warn, i) => (
                      <div key={i}>{warn}</div>
                    ))}
                  </div>
                </div>
              )}

              {/* Reasoning Summary */}
              <div className="space-y-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-slate-500">
                  <span className="font-mono font-medium text-slate-900">
                    {actionPlan.intent_category}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{actionPlan.is_terminal_step ? 'Terminal step' : 'Awaiting next UI state'}</span>
                </div>
                <p className="text-sm text-slate-700 leading-relaxed">
                  {actionPlan.thought_process}
                </p>
              </div>

              {/* Action Steps List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-700">
                    Action Sequence ({actionPlan.action_sequence.length})
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsSimulating((prev) => !prev)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                      isSimulating
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                    }`}
                  >
                    <Play className="w-3 h-3" aria-hidden="true" />
                    {isSimulating ? 'Simulating...' : 'Simulate Execution'}
                  </button>
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {actionPlan.action_sequence.map((step, idx) => {
                    const isFocused = activeStepIndex === idx;
                    return (
                      <button
                        key={`${step.step}-${idx}`}
                        type="button"
                        onClick={() =>
                          setActiveStepIndex((prev) => (prev === idx ? null : idx))
                        }
                        className={`w-full text-left px-3 py-2.5 flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                          isFocused ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono tabular-nums font-semibold text-blue-600">
                              #{step.step}
                            </span>
                            <span className="font-mono font-medium text-slate-900">
                              {step.action}
                            </span>
                            {step.predefined_id && (
                              <span className="font-mono tabular-nums text-slate-500">
                                ID {step.predefined_id}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 truncate">
                            {step.coordinates
                              ? `(${step.coordinates.x}, ${step.coordinates.y})`
                              : step.swipe_path
                                ? `(${step.swipe_path.start.x},${step.swipe_path.start.y}) → (${step.swipe_path.end.x},${step.swipe_path.end.y})`
                                : step.global_action ??
                                  step.text_payload ??
                                  step.target_node_id ??
                                  step.package_name ??
                                  'Macro dispatch'}
                          </div>
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                          {step.delay_after_ms}ms
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Save to Cloud Action */}
              <div className="flex items-center justify-between gap-3 pt-1">
                {isSignedIn ? (
                  <button
                    type="button"
                    onClick={onSaveRun}
                    disabled={savingRun}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    {savingRun ? 'Saving...' : 'Save Run to History'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onRequireSignIn}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    Sign in to Save Run
                  </button>
                )}

                {saveSuccessMessage && (
                  <span className="text-xs text-emerald-700 font-medium">
                    {saveSuccessMessage}
                  </span>
                )}
              </div>

              {/* Strict JSON Inspector */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-700">Strict JSON Output</div>
                <pre className="p-3 bg-slate-900 text-slate-100 rounded-lg text-[11px] leading-relaxed max-w-full overflow-x-auto max-h-60">
                  {JSON.stringify(actionPlan, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
