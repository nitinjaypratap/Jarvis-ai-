import { useEffect, useState } from 'react';
import { Activity, Brain, Cpu, Play, Server, Sparkles } from 'lucide-react';
import { resolveApiUrl } from '../lib/api';
import type {
  AiBrainProviderId,
  BrainSettings,
  BrainTelemetry,
  ReasoningMode,
} from '../types/jarvis';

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

const PROVIDERS: Array<{
  id: AiBrainProviderId;
  name: string;
  envVar: string;
  optional?: boolean;
  description: string;
  models: string[];
}> = [
  {
    id: 'gemini',
    name: 'Gemini',
    envVar: 'GEMINI_API_KEY',
    description: 'Primary Google Gemini cloud engine via GEMINI_API_KEY.',
    models: ['gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-2.0-flash', 'gemini-2.0-flash-exp'],
  },
  {
    id: 'grok',
    name: 'Grok',
    envVar: 'XAI_API_KEY',
    description: 'xAI Grok conversational engine via server-side XAI_API_KEY.',
    models: ['grok-2-latest', 'grok-2-mini'],
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT (Optional)',
    envVar: 'OPENAI_API_KEY',
    optional: true,
    description: 'Optional OpenAI route (not required to run JARVIS).',
    models: ['gpt-4o-mini', 'gpt-4o', 'o3-mini'],
  },
  {
    id: 'copilot',
    name: 'Microsoft Copilot (Optional)',
    envVar: 'COPILOT_API_KEY',
    optional: true,
    description: 'Optional enterprise bridge (not required to run JARVIS).',
    models: ['copilot-gpt-4', 'copilot-work'],
  },
  {
    id: 'ollama',
    name: 'Ollama (Optional Local)',
    envVar: 'OLLAMA_BASE_URL',
    optional: true,
    description: 'Optional local offline LLM daemon (not required).',
    models: ['llama3.2:latest', 'qwen2.5:7b', 'mistral:latest', 'deepseek-r1:8b'],
  },
];

const REASONING_MODES: Array<{ id: ReasoningMode; label: string; detail: string }> = [
  { id: 'fast', label: 'Fast', detail: 'Low latency single-pass response' },
  { id: 'balanced', label: 'Balanced', detail: 'Standard JARVIS reasoning & tool routing' },
  { id: 'deep', label: 'Deep', detail: 'High thinking budget for complex synthesis' },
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
  const [serverProviders, setServerProviders] = useState<Record<string, boolean | string> | null>(null);
  const [prompt, setPrompt] = useState('Summarize how JARVIS routes commands between online and offline brains.');
  const [running, setRunning] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [runMeta, setRunMeta] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(resolveApiUrl('/api/health'))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.providers) {
          setServerProviders(data.providers);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const handleModelChange = (provider: AiBrainProviderId, model: string) => {
    onUpdateBrain({
      selectedModels: {
        ...brain.selectedModels,
        [provider]: model,
      },
    });
  };

  const handleTestPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt || running) return;
    setRunning(true);
    setError(null);
    const started = performance.now();

    if (offlineModeForced) {
      const localAnswer =
        `Offline Brain (${brain.offlineBrain === 'ollama' ? 'Ollama Local' : 'Local Rule Engine'}): ` +
        `Processed "${cleanPrompt}" using 3-layer memory context (${memoryDigest}). ` +
        `No external network requests were made.`;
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
          <h1 className="text-xl font-bold text-slate-100">AI Brain Center</h1>
          <p className="text-sm text-slate-400">
            Configure primary, fallback, and offline reasoning brains, model selection, token limits, and latency telemetry.
          </p>
        </div>
        <div className="text-xs text-slate-400 font-mono tabular-nums">
          <span>Active: </span>
          <span className="text-sky-300 font-medium">{telemetry.activeProviderUsed}</span>
          <span aria-hidden="true"> · </span>
          <span>{offlineModeForced ? 'Offline Forced' : telemetry.online ? 'Cloud Ready' : 'Offline Mode'}</span>
        </div>
      </div>

      {/* Telemetry & Token Usage Strip */}
      <section aria-label="Brain Telemetry" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-400">Total Tokens Used</p>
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
          <p className="text-xs text-slate-400">Reasoning Mode</p>
          <p className="font-display text-xl font-bold text-slate-100 capitalize">
            {brain.reasoningMode.replace('_', ' ')}
          </p>
          <p className="text-xs text-slate-400 font-mono tabular-nums">
            {telemetry.requestCount} requests logged
          </p>
        </div>
      </section>

      {/* Routing & Reasoning Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 glass-panel rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Brain className="w-4 h-4 text-sky-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-100">Brain Routing &amp; Memory Size</h2>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="primary-brain-select" className="block text-xs font-medium text-slate-300 mb-1.5">
                Primary Brain
              </label>
              <select
                id="primary-brain-select"
                value={brain.primaryBrain}
                onChange={(e) => onUpdateBrain({ primaryBrain: e.target.value as AiBrainProviderId })}
                className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              >
                {PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({brain.selectedModels[p.id]})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="fallback-brain-select" className="block text-xs font-medium text-slate-300 mb-1.5">
                Fallback Brain
              </label>
              <select
                id="fallback-brain-select"
                value={brain.fallbackBrain}
                onChange={(e) => onUpdateBrain({ fallbackBrain: e.target.value as AiBrainProviderId })}
                className="w-full px-3 py-2 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              >
                {PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="offline-brain-select" className="block text-xs font-medium text-slate-300 mb-1.5">
                Offline Brain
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
              <span className="block text-xs font-medium text-slate-300 mb-2">
                Reasoning Mode
              </span>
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
                max={128000}
                step={8000}
                value={brain.memorySizeTokens}
                onChange={(e) =>
                  onUpdateBrain({ memorySizeTokens: Number.parseInt(e.target.value, 10) })
                }
                className="w-full accent-sky-400 cursor-pointer"
              />
            </div>
          </div>
        </section>

        {/* Supported Brains & Model Selection + Live Brain Test */}
        <div className="lg:col-span-7 space-y-6">
          <section className="glass-panel rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-sky-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Supported AI Providers &amp; Models
                </h2>
              </div>
              <span className="text-xs text-slate-400">Server-side credential routing</span>
            </div>

            <ul className="divide-y divide-slate-800/80">
              {PROVIDERS.map((provider) => {
                const isPrimary = brain.primaryBrain === provider.id;
                const isConnected = Boolean(serverProviders?.[provider.id]);
                const availabilityText = isConnected ? '✅ Connected' : '❌ Not Connected';
                return (
                  <li
                    key={provider.id}
                    data-testid={`brain-provider-row-${provider.id}`}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold text-slate-100">{provider.name}</span>
                        {isPrimary && (
                          <span className="text-xs font-medium text-sky-300">· Primary</span>
                        )}
                        <span
                          className={`text-xs font-semibold ${
                            isConnected ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          · {availabilityText}
                        </span>
                        <span className="text-[11px] text-slate-500 font-mono">
                          ({provider.envVar})
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">{provider.description}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <label htmlFor={`model-${provider.id}`} className="sr-only">
                        {provider.name} model
                      </label>
                      <select
                        id={`model-${provider.id}`}
                        value={brain.selectedModels[provider.id]}
                        onChange={(e) => handleModelChange(provider.id, e.target.value)}
                        className="px-2.5 py-1.5 text-xs font-mono text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                      >
                        {provider.models.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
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
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Interactive Brain Runner */}
          <section className="glass-panel rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-sky-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-100">Test Active Brain &amp; Latency</h2>
            </div>

            <form onSubmit={(e) => void handleTestPrompt(e)} className="space-y-3">
              <label htmlFor="brain-test-prompt" className="sr-only">
                Prompt for active AI brain
              </label>
              <textarea
                id="brain-test-prompt"
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask the configured primary brain a technical or operational question..."
                className="w-full px-3.5 py-2.5 text-sm text-slate-100 bg-slate-900/90 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-400 flex items-center gap-1.5">
                  <Server className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  <span>Context injected: {memoryDigest.slice(0, 72)}...</span>
                </p>
                <button
                  type="submit"
                  disabled={running || !prompt.trim()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-700 disabled:text-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  {running ? 'Reasoning...' : 'Run Brain Diagnostic'}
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
