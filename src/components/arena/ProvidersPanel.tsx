import { useState } from 'react';
import { CheckCircle2, Cpu, HardDrive, Loader2, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import type {
  ArenaProviderId,
  ArenaProviderSummary,
  ArenaProviderTestResponse,
} from '../../types/arena';

interface ProvidersPanelProps {
  providers: ArenaProviderSummary[];
  loading: boolean;
  onRefresh: () => void;
  onTestProvider: (providerId: ArenaProviderId) => Promise<ArenaProviderTestResponse>;
}

const CAPABILITY_LABELS: Array<{
  key: keyof ArenaProviderSummary['capabilities'];
  label: string;
}> = [
  { key: 'text', label: 'Text' },
  { key: 'vision', label: 'Vision' },
  { key: 'code', label: 'Code' },
  { key: 'imageGeneration', label: 'Image' },
  { key: 'videoGeneration', label: 'Video' },
  { key: 'embeddings', label: 'Embeddings' },
  { key: 'toolCalling', label: 'Tools' },
  { key: 'streaming', label: 'Streaming' },
  { key: 'citations', label: 'Citations' },
];

export function ProvidersPanel({
  providers,
  loading,
  onRefresh,
  onTestProvider,
}: ProvidersPanelProps) {
  const [testingId, setTestingId] = useState<ArenaProviderId | null>(null);
  const [testResults, setTestResults] = useState<
    Partial<Record<ArenaProviderId, ArenaProviderTestResponse>>
  >({});

  const handleTest = async (id: ArenaProviderId) => {
    setTestingId(id);
    try {
      const result = await onTestProvider(id);
      setTestResults((prev) => ({ ...prev, [id]: result }));
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="space-y-4" data-testid="arena-providers-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-300">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>
            Server-managed credentials: API keys live only in server environment secrets and never touch browser storage.
          </span>
        </div>

        <button
          type="button"
          data-testid="refresh-providers-btn"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium text-slate-200 bg-slate-950 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh Status</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {providers.map((provider) => {
          const lastTest = testResults[provider.id];
          const isTesting = testingId === provider.id;
          const activeCapabilities = CAPABILITY_LABELS.filter(
            (cap) => provider.capabilities[cap.key],
          ).map((cap) => cap.label);

          return (
            <article
              key={provider.id}
              data-testid={`provider-card-${provider.id}`}
              className="rounded-lg border border-slate-800 bg-slate-950/75 p-4 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {provider.isLocal ? (
                      <HardDrive className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
                    ) : (
                      <Cpu className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                    )}
                    <h3 className="text-sm font-semibold text-slate-100 truncate">
                      {provider.label}
                    </h3>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5 font-mono truncate">
                    Default: {provider.defaultModel} · {provider.isLocal ? 'Local Runtime' : 'Cloud Proxy'}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid={`test-provider-btn-${provider.id}`}
                  onClick={() => void handleTest(provider.id)}
                  disabled={isTesting}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-medium text-slate-100 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  {isTesting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" aria-hidden="true" />
                  ) : null}
                  <span>{isTesting ? 'Testing...' : 'Test Connection'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span
                  className={
                    provider.configured
                      ? 'text-emerald-300 font-medium'
                      : 'text-amber-300 font-medium'
                  }
                >
                  {provider.statusLabel}
                </span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="text-slate-400 font-mono text-[11px]">{provider.envHint}</span>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                Capabilities: {activeCapabilities.join(' · ')}
              </p>

              {lastTest && (
                <div
                  data-testid={`provider-test-result-${provider.id}`}
                  className={`flex items-start gap-2 rounded-md border px-2.5 py-2 text-xs ${
                    lastTest.ok
                      ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-200'
                      : 'bg-rose-950/30 border-rose-500/30 text-rose-200'
                  }`}
                >
                  {lastTest.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{lastTest.message}</div>
                    <div className="text-[11px] opacity-80 tabular-nums mt-0.5">
                      Model: {lastTest.modelTested} · {lastTest.latencyMs} ms
                    </div>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
