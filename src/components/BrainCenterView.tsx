import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  Cpu,
  Play,
  RefreshCw,
  Server,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { isDirectClientMode, resolveApiUrl } from '../lib/api';
import {
  discoverFreeAndLocalModels,
  testAiProviderConnection,
} from '../lib/aiApi';
import {
  DEFAULT_DIRECT_GEMINI_MODEL,
  DIRECT_GEMINI_MODELS,
  generateDirectGeminiText,
  getAutoSmartRoutingEnabled,
  getSavedGeminiKeyStatus,
  saveAutoSmartRoutingEnabled,
} from '../lib/directGemini';
import type { AiDiscoveryResponse, AiProviderTestResponse } from '../types/ai';
import type {
  AiBrainProviderId,
  BrainSettings,
  BrainTelemetry,
  ReasoningMode,
} from '../types/jarvis';
import { VoiceDictationButton } from './VoiceDictationButton';
import { getActivePersonaPayload } from '../utils/voicePersona';
import { OnDeviceModelLoaderCard } from './OnDeviceModelLoaderCard';
import {
  buildOnDevicePromptWithPersona,
  emitHybridFallbackToast,
  generateLocalOnDeviceResponse,
  getRoutingDecisionForCurrentState,
} from '../utils/localLlmEngine';

interface BrainCenterViewProps {
  brain: BrainSettings;
  telemetry: BrainTelemetry;
  offlineModeForced: boolean;
  memoryDigest: string;
  onUpdateBrain: (patch: Partial<BrainSettings>) => void;
  onRecordBrainRun: (info: {
    providerUsed: string;
    latencyMs: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  }) => void;
}

const ZERO_BUDGET_PROVIDERS: Array<{
  id: AiBrainProviderId;
  name: string;
  badge: string;
  envVar: string;
  description: string;
  fallbackModels: string[];
}> = [
  {
    id: 'gemini',
    name: 'Gemini Direct / Free Tier',
    badge: 'Primary · Free Tier',
    envVar: 'Settings → AI Brain API Key (or Server Env)',
    description:
      'Calls Google AI Studio Gemini API directly with smart tiered routing (gemini-3.5-flash-lite, gemini-3.8-flash, gemini-4-hydrogen, gemini-helium).',
    fallbackModels: [...DIRECT_GEMINI_MODELS],
  },
  {
    id: 'ollama',
    name: 'Ollama (Optional Desktop Only)',
    badge: 'Optional · Desktop Only',
    envVar: 'OLLAMA_BASE_URL (optional — not required on Android)',
    description: 'Optional desktop-only server. Not required on Android phones — use Direct Gemini API or MediaPipe On-Device instead.',
    fallbackModels: ['llama3.2:latest', 'qwen2.5:7b', 'mistral:latest', 'gemma2:9b'],
  },
  {
    id: 'lmstudio',
    name: 'LM Studio (Optional Desktop Only)',
    badge: 'Optional · Desktop Only',
    envVar: 'LMSTUDIO_BASE_URL (optional — not required on Android)',
    description: 'Optional desktop-only server. Not required on Android phones — use Direct Gemini API or MediaPipe On-Device instead.',
    fallbackModels: ['local-model'],
  },
  {
    id: 'custom',
    name: 'Local AI Server (Optional Desktop Only)',
    badge: 'Optional · Desktop Only',
    envVar: 'LOCAL_AI_BASE_URL (optional — not required on Android)',
    description: 'Optional desktop-only OpenAI-compatible server. Suppressed automatically on Android.',
    fallbackModels: ['llama3'],
  },
];

const REASONING_MODES: Array<{ id: ReasoningMode; label: string; detail: string }> = [
  { id: 'fast', label: 'Fast', detail: 'Low latency single-pass response' },
  { id: 'balanced', label: 'Balanced', detail: 'Standard JARVIS reasoning & tool routing' },
  { id: 'deep', label: 'Deep', detail: 'Extended reasoning steps on free/local brain' },
  { id: 'multi_agent', label: 'Multi-Agent', detail: '7-agent collaborative pipeline trace' },
];

export function BrainCenterView({
  brain,
  telemetry,
  offlineModeForced,
  memoryDigest,
  onUpdateBrain,
  onRecordBrainRun,
}: BrainCenterViewProps) {
  const [discovery, setDiscovery] = useState<AiDiscoveryResponse | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [probeResults, setProbeResults] = useState<Record<string, AiProviderTestResponse>>({});
  const [probingId, setProbingId] = useState<AiBrainProviderId | null>(null);
  const [prompt, setPrompt] = useState('Jarvis tum kya kar sakte ho? Summarize in 2 lines.');
  const [running, setRunning] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [runMeta, setRunMeta] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshModels = useCallback(async () => {
    setDiscovering(true);
    try {
      const data = await discoverFreeAndLocalModels();
      setDiscovery(data);
    } catch {
      // Honest unconfigured/offline handling — leave discovery null
    } finally {
      setDiscovering(false);
    }
  }, []);

  useEffect(() => {
    void refreshModels();
  }, [refreshModels]);

  const handleCheckConnection = async (providerId: AiBrainProviderId) => {
    setProbingId(providerId);
    try {
      const result = await testAiProviderConnection(providerId, brain.selectedModels[providerId]);
      setProbeResults((prev) => ({ ...prev, [providerId]: result }));
    } catch (err) {
      setProbeResults((prev) => ({
        ...prev,
        [providerId]: {
          ok: false,
          providerId,
          configured: false,
          reachable: false,
          latencyMs: 0,
          modelTested: brain.selectedModels[providerId],
          message: err instanceof Error ? err.message : 'Connection check failed.',
        },
      }));
    } finally {
      setProbingId(null);
    }
  };

  const handleModelChange = (provider: AiBrainProviderId, model: string) => {
    onUpdateBrain({
      selectedModels: {
        ...brain.selectedModels,
        [provider]: model,
      },
    });
  };

  const getDiscoveredModelIds = (providerId: AiBrainProviderId, defaults: string[]): string[] => {
    if (!discovery) return defaults;
    if (providerId === 'gemini' && discovery.gemini.models.length > 0) {
      return discovery.gemini.models.map((m) => m.id);
    }
    const localMatches = discovery.local.models
      .filter((m) => m.providerId === providerId)
      .map((m) => m.id);
    return localMatches.length > 0 ? localMatches : defaults;
  };

  const handleTestPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt || running) return;
    setRunning(true);
    setError(null);
    const started = performance.now();

    const { config: onDeviceCfg, decision: onDeviceDecision } =
      getRoutingDecisionForCurrentState(offlineModeForced);

    if (onDeviceDecision.target === 'local_on_device') {
      try {
        const localRes = await generateLocalOnDeviceResponse(
          buildOnDevicePromptWithPersona(cleanPrompt, memoryDigest),
        );
        setAnswer(localRes.text);
        setRunMeta(
          `Provider: MediaPipe Tasks GenAI · Model: ${localRes.modelName || onDeviceCfg.modelName} · ${localRes.latencyMs} ms`,
        );
        onRecordBrainRun({
          providerUsed: 'mediapipe_on_device',
          latencyMs: localRes.latencyMs,
          promptTokens: Math.ceil(cleanPrompt.length / 4),
          completionTokens: Math.ceil((localRes.text || '').length / 4),
          totalTokens: Math.ceil((cleanPrompt.length + (localRes.text || '').length) / 4),
        });
        setRunning(false);
        return;
      } catch {
        if (!offlineModeForced && (typeof navigator === 'undefined' || navigator.onLine)) {
          emitHybridFallbackToast();
        }
      }
    } else if (onDeviceDecision.fallbackToCloud && onDeviceDecision.toastMessage) {
      emitHybridFallbackToast(onDeviceDecision.toastMessage);
    }

    if (offlineModeForced) {
      const localAnswer =
        `Offline Brain (${brain.offlineBrain === 'ollama' ? 'Ollama Local' : 'Local Rule Engine'}): ` +
        `Processed "${cleanPrompt}" with personal memory (${memoryDigest}). ` +
        `Cloud network calls are disabled.`;
      const latency = Math.max(12, Math.round(performance.now() - started));
      setAnswer(localAnswer);
      setRunMeta(`Offline Engine · ${latency} ms`);
      onRecordBrainRun({
        providerUsed: brain.offlineBrain,
        latencyMs: latency,
        promptTokens: Math.ceil(cleanPrompt.length / 4),
        completionTokens: Math.ceil(localAnswer.length / 4),
        totalTokens: Math.ceil((cleanPrompt.length + localAnswer.length) / 4),
      });
      setRunning(false);
      return;
    }

    // Direct client-side Gemini REST path (Android APK or personal API key saved)
    if (isDirectClientMode() || getSavedGeminiKeyStatus().hasKey) {
      try {
        const directRes = await generateDirectGeminiText({
          requestId: `brain_direct_${Date.now()}`,
          prompt: cleanPrompt,
          systemInstruction: getActivePersonaPayload()?.personaDirective || 'You are JARVIS, a concise AI assistant.',
          model: getSavedGeminiKeyStatus().model || brain.selectedModels.gemini || DEFAULT_DIRECT_GEMINI_MODEL,
        });
        setAnswer(directRes.text);
        setRunMeta(`Provider: Gemini Direct API · Model: ${directRes.modelUsed} · ${directRes.latencyMs} ms`);
        onRecordBrainRun({
          providerUsed: 'gemini',
          latencyMs: directRes.latencyMs,
          promptTokens: Math.ceil(cleanPrompt.length / 4),
          completionTokens: Math.ceil(directRes.text.length / 4),
          totalTokens: Math.ceil((cleanPrompt.length + directRes.text.length) / 4),
        });
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Direct Gemini API request failed.');
      } finally {
        setRunning(false);
      }
      return;
    }

    try {
      const res = await fetch(resolveApiUrl('/api/jarvis/brain'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: cleanPrompt,
          primaryBrain: brain.primaryBrain,
          fallbackBrain: brain.fallbackBrain,
          model: brain.selectedModels[brain.primaryBrain],
          reasoningMode: brain.reasoningMode,
          memoryContext: memoryDigest,
          ...getActivePersonaPayload(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Brain test failed.');
      }
      setAnswer(data.answer);
      setRunMeta(
        `Provider: ${data.providerUsed} · Model: ${data.modelUsed} · ${data.latencyMs} ms${
          data.fallbackTriggered ? ' · Fallback routed' : ''
        }`,
      );
      onRecordBrainRun({
        providerUsed: data.providerUsed || brain.primaryBrain,
        latencyMs: Number(data.latencyMs || Math.round(performance.now() - started)),
        promptTokens: Number(data.usage?.promptTokens ?? 0),
        completionTokens: Number(data.usage?.completionTokens ?? 0),
        totalTokens: Number(data.usage?.totalTokens ?? 0),
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to reach AI Brain endpoint.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Zero-Budget AI Brain Center ($0 / ₹0)</h1>
          <p className="text-sm text-slate-400">
            Primary: Direct Google AI Studio Gemini API (default: gemini-1.5-flash) or Offline On-Device MediaPipe CPU. Localhost PC servers are optional.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void refreshModels()}
            disabled={discovering}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-cyan-200 bg-sky-500/15 hover:bg-sky-500/25 border border-cyan-400/30 rounded-lg cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${discovering ? 'animate-spin' : ''}`} aria-hidden="true" />
            {discovering ? 'Discovering...' : 'Discover Free Models'}
          </button>
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            {offlineModeForced ? 'Offline Mode' : 'Active: '}
            {!offlineModeForced && (
              <span className="text-sky-300 font-medium">{telemetry.activeProviderUsed}</span>
            )}
          </span>
        </div>
      </div>

      <OnDeviceModelLoaderCard compact />

      {/* Telemetry & Token Usage Strip */}
      <section aria-label="Brain Telemetry" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-400">Session Tokens</p>
          <p className="font-mono text-2xl font-bold text-slate-100 tabular-nums">
            {telemetry.totalTokens.toLocaleString()}
          </p>
          <p className="text-xs text-slate-400 font-mono tabular-nums">
            {telemetry.promptTokens} in / {telemetry.completionTokens} out
          </p>
        </div>
        <div className="glass-panel rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-400">Last Response Latency</p>
          <p className="font-mono text-2xl font-bold text-sky-300 tabular-nums">
            {telemetry.lastLatencyMs !== null ? `${telemetry.lastLatencyMs} ms` : '—'}
          </p>
          <p className="text-xs text-slate-400 font-mono tabular-nums">
            Avg: {telemetry.avgLatencyMs !== null ? `${telemetry.avgLatencyMs} ms` : '—'}
          </p>
        </div>
        <div className="glass-panel rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-400">Context Memory Window</p>
          <p className="font-mono text-2xl font-bold text-slate-100 tabular-nums">
            {Math.round(brain.memorySizeTokens / 1000)}k
          </p>
          <p className="text-xs text-slate-400 font-mono tabular-nums">
            {brain.memorySizeTokens.toLocaleString()} tokens
          </p>
        </div>
        <div className="glass-panel rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-400">Monthly AI Spend</p>
          <p className="font-display text-xl font-bold text-emerald-300">₹0 / $0 Free Tier</p>
          <p className="text-xs text-slate-400">No billing or paid keys required</p>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 glass-panel rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Brain className="w-4 h-4 text-sky-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-100">Brain Routing &amp; Context Size</h2>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="primary-brain-select" className="block text-xs font-medium text-slate-300 mb-1.5">
                Primary AI Brain
              </label>
              <select
                id="primary-brain-select"
                value={brain.primaryBrain}
                onChange={(e) => onUpdateBrain({ primaryBrain: e.target.value as AiBrainProviderId })}
                className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              >
                {ZERO_BUDGET_PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({brain.selectedModels[p.id]})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="fallback-brain-select" className="block text-xs font-medium text-slate-300 mb-1.5">
                Fallback AI Brain (Local AI)
              </label>
              <select
                id="fallback-brain-select"
                value={brain.fallbackBrain}
                onChange={(e) => onUpdateBrain({ fallbackBrain: e.target.value as AiBrainProviderId })}
                className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              >
                {ZERO_BUDGET_PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="offline-brain-select" className="block text-xs font-medium text-slate-300 mb-1.5">
                Offline Brain Mode
              </label>
              <select
                id="offline-brain-select"
                value={brain.offlineBrain}
                onChange={(e) =>
                  onUpdateBrain({ offlineBrain: e.target.value as 'ollama' | 'local_rules' })
                }
                className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              >
                <option value="local_rules">Local JARVIS Rule Engine (Zero-Dependency)</option>
                <option value="ollama">Ollama Local LLM Daemon</option>
              </select>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-300 mb-2">Reasoning Mode</span>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Reasoning mode">
                {REASONING_MODES.map((mode) => {
                  const active = brain.reasoningMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => onUpdateBrain({ reasoningMode: mode.id })}
                      className={`p-2.5 text-left rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                          : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <p className="text-xs font-semibold">{mode.label}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">{mode.detail}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs text-slate-300 mb-1.5">
                <label htmlFor="brain-memory-size">Memory Context Size</label>
                <span className="font-mono text-sky-300 tabular-nums">
                  {brain.memorySizeTokens.toLocaleString()} tokens
                </span>
              </div>
              <input
                id="brain-memory-size"
                type="range"
                min={8000}
                max={64000}
                step={8000}
                value={brain.memorySizeTokens}
                onChange={(e) =>
                  onUpdateBrain({ memorySizeTokens: Number.parseInt(e.target.value, 10) })
                }
                className="w-full accent-sky-400 cursor-pointer"
              />
            </div>

            <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-slate-200">Auto-Smart Routing</p>
                <p className="text-[11px] text-slate-400">
                  Routes fast voice/mood to 3.5-flash-lite and vision/reasoning to 4-hydrogen / helium.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={brain.autoSmartRouting ?? getAutoSmartRoutingEnabled()}
                onClick={() => {
                  const next = saveAutoSmartRoutingEnabled(
                    !(brain.autoSmartRouting ?? getAutoSmartRoutingEnabled()),
                  );
                  onUpdateBrain({ autoSmartRouting: next });
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg shrink-0 cursor-pointer ${
                  (brain.autoSmartRouting ?? getAutoSmartRoutingEnabled())
                    ? 'bg-sky-400 text-slate-950'
                    : 'bg-slate-800 text-slate-300 border border-slate-700'
                }`}
              >
                {(brain.autoSmartRouting ?? getAutoSmartRoutingEnabled()) ? 'On' : 'Off'}
              </button>
            </div>
          </div>
        </section>

        <div className="lg:col-span-7 space-y-6">
          <section className="glass-panel rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-sky-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Free-Tier &amp; Local AI Providers
                </h2>
              </div>
              <span className="text-xs text-emerald-300 font-medium">$0 / ₹0 Guaranteed</span>
            </div>

            <ul className="divide-y divide-slate-800/80">
              {ZERO_BUDGET_PROVIDERS.map((provider) => {
                const isPrimary = brain.primaryBrain === provider.id;
                const probe = probeResults[provider.id];
                const isConfigured =
                  provider.id === 'gemini'
                    ? Boolean(discovery?.gemini.configured)
                    : provider.id === 'ollama'
                      ? Boolean(discovery?.local.ollamaReachable)
                      : provider.id === 'lmstudio'
                        ? Boolean(discovery?.local.lmStudioReachable)
                        : Boolean(discovery?.local.localAiReachable);
                const modelList = getDiscoveredModelIds(provider.id, provider.fallbackModels);
                const currentModel = modelList.includes(brain.selectedModels[provider.id])
                  ? brain.selectedModels[provider.id]
                  : modelList[0];

                return (
                  <li
                    key={provider.id}
                    data-testid={`brain-provider-row-${provider.id}`}
                    className="py-4 space-y-2.5"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-semibold text-slate-100">{provider.name}</span>
                          <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-cyan-300">
                            {provider.badge}
                          </span>
                          {isPrimary && (
                            <span className="text-xs font-medium text-sky-300">· Primary</span>
                          )}
                          <span
                            className={`text-xs font-medium inline-flex items-center gap-1 ${
                              probe
                                ? probe.reachable
                                  ? 'text-emerald-300'
                                  : probe.quotaExhausted
                                    ? 'text-amber-300'
                                    : 'text-rose-300'
                                : isConfigured
                                  ? 'text-sky-300'
                                  : 'text-slate-400'
                            }`}
                          >
                            {probe ? (
                              probe.reachable ? (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  Verified ({probe.latencyMs} ms)
                                </>
                              ) : (
                                <>
                                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                                  {probe.quotaExhausted ? 'Free AI limit reached.' : 'Unreachable'}
                                </>
                              )
                            ) : isConfigured ? (
                              provider.id === 'gemini' ? 'Key Present (Click Check)' : 'Reachable'
                            ) : (
                              <>
                                <WifiOff className="w-3 h-3" aria-hidden="true" />
                                {provider.id === 'gemini'
                                  ? 'Add Key in Settings → AI Brain'
                                  : 'Optional (Desktop Only)'}
                              </>
                            )}
                          </span>
                        </div>
                        <p className="text-xs text-slate-400">{provider.description}</p>
                        <p className="text-[11px] font-mono text-slate-500">{provider.envVar}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <label htmlFor={`model-${provider.id}`} className="sr-only">
                          {provider.name} model
                        </label>
                        <select
                          id={`model-${provider.id}`}
                          value={currentModel}
                          onChange={(e) => handleModelChange(provider.id, e.target.value)}
                          className="px-2.5 py-1.5 text-xs font-mono text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                        >
                          {modelList.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => void handleCheckConnection(provider.id)}
                          disabled={probingId === provider.id}
                          className="px-2.5 py-1.5 text-xs font-medium text-cyan-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
                        >
                          {probingId === provider.id ? 'Checking...' : 'Check'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateBrain({ primaryBrain: provider.id })}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            isPrimary
                              ? 'bg-sky-400 text-slate-950'
                              : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                          }`}
                        >
                          {isPrimary ? 'Active' : 'Set Primary'}
                        </button>
                      </div>
                    </div>
                    {probe && !probe.ok && (
                      <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">
                        {probe.message}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="glass-panel rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-sky-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-100">Test Active Brain &amp; Latency</h2>
            </div>

            <form onSubmit={(e) => void handleTestPrompt(e)} className="space-y-3">
              <label htmlFor="brain-test-prompt" className="sr-only">
                Prompt for active AI brain
              </label>
              <div className="flex items-start gap-2">
                <textarea
                  id="brain-test-prompt"
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Test Gemini Free Tier or local Ollama..."
                  className="flex-1 min-w-0 px-3.5 py-2.5 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
                <VoiceDictationButton
                  value={prompt}
                  onChangeValue={setPrompt}
                  size="sm"
                  label="Dictate brain test prompt"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-400 flex items-center gap-1.5">
                  <Server className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  <span>Memory injected: {memoryDigest.slice(0, 68)}</span>
                </p>
                <button
                  type="submit"
                  disabled={running || !prompt.trim()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-700 disabled:text-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  {running ? 'Running...' : 'Run Brain Test'}
                </button>
              </div>
            </form>

            {error && (
              <p role="alert" className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-3">
                {error}
              </p>
            )}

            {answer && (
              <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2">
                {runMeta && (
                  <p className="text-xs font-mono text-sky-300 flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{runMeta}</span>
                  </p>
                )}
                <p className="text-sm text-slate-200 whitespace-pre-line leading-relaxed">{answer}</p>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
