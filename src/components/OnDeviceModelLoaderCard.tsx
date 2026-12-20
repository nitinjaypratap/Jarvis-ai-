import { useEffect, useRef, useState } from 'react';
import { Cpu, HardDrive, RefreshCw, Smartphone, Trash2 } from 'lucide-react';
import {
  REQUIRED_CPU_MODEL_FILENAME,
  formatFreeRamBadge,
  formatModelSizeLabel,
  formatOnDeviceStatusChip,
  hasNativeLocalLlmRuntime,
  loadOnDeviceLlmConfig,
  readLiveFreeRamMb,
  registerBrowserSelectedModelFile,
  retryLoadLocalOnDeviceModel,
  saveOnDeviceLlmConfig,
  subscribeOnDeviceLlmConfig,
  syncNativeLocalLlmStatus,
  triggerNativeModelPicker,
  unloadLocalOnDeviceModel,
  type AiExecutionMode,
  type OnDeviceModelConfig,
} from '../utils/localLlmEngine';

interface OnDeviceModelLoaderCardProps {
  compact?: boolean;
}

export function OnDeviceModelLoaderCard({ compact = false }: OnDeviceModelLoaderCardProps) {
  const [config, setConfig] = useState<OnDeviceModelConfig>(() =>
    hasNativeLocalLlmRuntime() ? syncNativeLocalLlmStatus() : loadOnDeviceLlmConfig(),
  );
  const [liveFreeRamMb, setLiveFreeRamMb] = useState<number | undefined>(() =>
    readLiveFreeRamMb(),
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const refreshRam = () => {
      const freeMb = readLiveFreeRamMb();
      if (typeof freeMb === 'number') {
        setLiveFreeRamMb(freeMb);
      }
    };

    const unsubscribe = subscribeOnDeviceLlmConfig((next) => {
      setConfig(next);
      if (typeof next.availableRamMb === 'number' && next.availableRamMb > 0) {
        setLiveFreeRamMb(next.availableRamMb);
      } else {
        refreshRam();
      }
    });

    if (hasNativeLocalLlmRuntime()) {
      const synced = syncNativeLocalLlmStatus();
      setConfig(synced);
      if (typeof synced.availableRamMb === 'number' && synced.availableRamMb > 0) {
        setLiveFreeRamMb(synced.availableRamMb);
      }
    }

    refreshRam();
    const timer = window.setInterval(refreshRam, 4000);
    window.addEventListener('focus', refreshRam);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshRam);
    };
  }, []);

  const statusChip = formatOnDeviceStatusChip(config);
  const browserDeviceMemoryGb =
    typeof navigator !== 'undefined' && 'deviceMemory' in navigator
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
      : undefined;
  const ramBadge = formatFreeRamBadge(
    liveFreeRamMb ?? config.availableRamMb,
    browserDeviceMemoryGb,
  );
  const isNative = hasNativeLocalLlmRuntime();
  const hasAnyModelMeta = Boolean(config.modelName || config.modelUri);
  const canRetry = config.loadState === 'error' && Boolean(config.modelUri) && isNative;

  const handleModeSelect = (nextMode: AiExecutionMode) => {
    const updated = saveOnDeviceLlmConfig({ mode: nextMode });
    setConfig(updated);
  };

  const handleSelectModelClick = () => {
    if (isNative && triggerNativeModelPicker()) {
      return;
    }
    fileInputRef.current?.click();
  };

  const handleWebFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const updated = registerBrowserSelectedModelFile(file);
    setConfig(updated);
  };

  const handleRetry = () => {
    const updated = retryLoadLocalOnDeviceModel();
    setConfig(updated);
  };

  const handleUnload = () => {
    const updated = unloadLocalOnDeviceModel();
    setConfig(updated);
  };

  const chipStyle =
    statusChip.tone === 'ready'
      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
      : statusChip.tone === 'loading'
        ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
        : statusChip.tone === 'error'
          ? 'border-rose-500/35 bg-rose-500/10 text-rose-200'
          : 'border-slate-700 bg-slate-900/90 text-slate-300';

  const ramBadgeStyle =
    ramBadge.tone === 'healthy'
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
      : ramBadge.tone === 'warning'
        ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
        : 'border-slate-700 bg-slate-900/80 text-slate-300';

  return (
    <div
      data-testid="on-device-llm-card"
      className="rounded-xl border border-cyan-500/30 bg-slate-900/80 p-4 space-y-4"
    >
      {/* Primary Mode Switch: Cloud (Gemini) vs Offline (On-Device) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
            Primary AI Execution Mode
          </span>
          <span className="text-[11px] font-mono text-slate-400">
            Hybrid Auto-Fallback enabled
          </span>
        </div>

        <div
          role="radiogroup"
          aria-label="Primary AI execution mode"
          className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
        >
          <button
            type="button"
            role="radio"
            aria-checked={config.mode === 'cloud'}
            data-testid="ai-mode-cloud-btn"
            onClick={() => handleModeSelect('cloud')}
            className={`px-3.5 py-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
              config.mode === 'cloud'
                ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                : 'border-slate-700 bg-slate-950/80 text-slate-300 hover:border-slate-600'
            }`}
          >
            <p className="text-xs font-semibold">☁️ Cloud (Gemini)</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Free-tier Google Gemini via server GEMINI_API_KEY
            </p>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={config.mode === 'offline_on_device'}
            data-testid="ai-mode-offline-btn"
            onClick={() => handleModeSelect('offline_on_device')}
            className={`px-3.5 py-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
              config.mode === 'offline_on_device'
                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                : 'border-slate-700 bg-slate-950/80 text-slate-300 hover:border-slate-600'
            }`}
          >
            <p className="text-xs font-semibold">📱 Offline (On-Device)</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              MediaPipe Tasks GenAI • Strict CPU Backend (Zero server)
            </p>
          </button>
        </div>
      </div>

      {/* On-Device Model Loader */}
      <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-emerald-300" aria-hidden="true" />
            <h3 className="text-xs font-semibold text-slate-100">On-Device Model Loader</h3>
          </div>
          <span
            data-testid="live-free-ram-badge"
            className={`px-2.5 py-1 rounded-md border text-[11px] font-mono ${ramBadgeStyle}`}
          >
            {ramBadge.text}
          </span>
        </div>

        {/* Status Chip */}
        <div
          data-testid="on-device-status-chip"
          role="status"
          aria-live="polite"
          className={`rounded-lg border px-3 py-2 text-xs font-medium break-words ${chipStyle}`}
        >
          {statusChip.text}
        </div>

        {/* Required CPU File Validation Helper */}
        <p
          data-testid="required-model-helper"
          className="text-[11px] font-mono text-cyan-300/90"
        >
          Required file: {REQUIRED_CPU_MODEL_FILENAME}
        </p>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".bin,.task"
            onChange={handleWebFileChange}
            aria-label="Select local .bin or .task model file"
            data-testid="on-device-file-input"
            className="sr-only"
          />
          <button
            type="button"
            data-testid="select-model-file-btn"
            onClick={handleSelectModelClick}
            disabled={config.loadState === 'loading'}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:bg-slate-700 disabled:text-slate-400 rounded-lg transition-colors cursor-pointer"
          >
            📂 Select Model File (.bin / .task)
          </button>

          {canRetry && (
            <button
              type="button"
              data-testid="retry-model-btn"
              onClick={handleRetry}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-100 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Retry Load
            </button>
          )}

          {hasAnyModelMeta && (
            <button
              type="button"
              data-testid="unload-model-btn"
              onClick={handleUnload}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-200 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 rounded-lg transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Unload / Clear Model
            </button>
          )}
        </div>

        {hasAnyModelMeta && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-400 pt-0.5">
            <span className="inline-flex items-center gap-1">
              <HardDrive className="w-3 h-3 text-cyan-400" aria-hidden="true" />
              File: {config.modelName}
            </span>
            {config.modelSizeBytes > 0 && (
              <span>Size: {formatModelSizeLabel(config.modelSizeBytes)}</span>
            )}
            <span>maxTokens: 512 · topK: 40 · temp: 0.7 · CPU Backend</span>
          </div>
        )}

        {!compact && (
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Runs 4-bit INT4 CPU models (<code className="text-cyan-300">{REQUIRED_CPU_MODEL_FILENAME}</code>) directly
            on Android via MediaPipe LiteRT (<code className="text-cyan-300">LlmInference.Backend.CPU</code>) without
            GPU/OpenCL initialization. Files stream directly via Android SAF file descriptors with zero storage
            duplication; when online, Cloud Gemini remains ready as automatic fallback.
          </p>
        )}
      </div>
    </div>
  );
}

