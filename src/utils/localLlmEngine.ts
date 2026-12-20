import { getActivePersonaPayload } from './voicePersona';

export type AiExecutionMode = 'cloud' | 'offline_on_device';
export type LocalLlmLoadState = 'unloaded' | 'loading' | 'ready' | 'error';

export type LocalLlmPhase = 'unloaded' | 'copying' | 'initializing' | 'ready' | 'error';

export interface OnDeviceModelConfig {
  mode: AiExecutionMode;
  modelUri: string;
  modelName: string;
  modelPath?: string;
  modelSizeBytes: number;
  loadState: LocalLlmLoadState;
  phase?: LocalLlmPhase;
  copyProgress?: number;
  copiedBytes?: number;
  totalBytes?: number;
  backend: 'cpu';
  availableRamMb?: number;
  totalRamMb?: number;
  errorCode?: string;
  errorMessage?: string;
  diagnostics?: string;
  updatedAt: string;
}

export interface LocalLlmRoutingInput {
  mode: AiExecutionMode;
  loadState: LocalLlmLoadState;
  hasModel: boolean;
  hasNativeRuntime: boolean;
  isOnline: boolean;
  offlineModeForced: boolean;
}

export interface LocalLlmRoutingDecision {
  target: 'local_on_device' | 'cloud_gemini' | 'offline_rules';
  fallbackToCloud: boolean;
  toastMessage: string | null;
  reason: string;
}

export interface OnDeviceStatusChip {
  tone: 'neutral' | 'loading' | 'ready' | 'error';
  text: string;
}

export interface FreeRamBadge {
  tone: 'healthy' | 'warning' | 'neutral';
  text: string;
}

export interface OnDeviceStreamCallbacks {
  onDelta?: (delta: string) => void;
  onDone?: (result: { text: string; latencyMs: number; modelName: string }) => void;
  onError?: (err: { errorCode: string; message: string }) => void;
}

export const ON_DEVICE_LLM_STORAGE_KEY = 'jarvis_on_device_llm_v1';
export const HYBRID_FALLBACK_TOAST_MESSAGE = 'Local model unavailable, using Cloud Gemini';
export const REQUIRED_CPU_MODEL_FILENAME = 'gemma-2b-it-cpu-int4.bin';
export const ERR_LOW_RAM_MESSAGE =
  '⚠️ Low RAM Error: Close background apps to free 1.5 GB RAM, then tap retry.';
export const ERR_INVALID_MODEL_MESSAGE =
  "⚠️ Invalid Model: Please select 'gemma-2b-it-cpu-int4.bin' (or .task / .litertlm CPU model only).";

const CONFIG_CHANGED_EVENT = 'jarvis-local-llm-config-changed';
const FALLBACK_TOAST_EVENT = 'jarvis-ai-fallback-toast';

export const DEFAULT_ON_DEVICE_CONFIG: OnDeviceModelConfig = {
  mode: 'cloud',
  modelUri: '',
  modelName: '',
  modelSizeBytes: 0,
  loadState: 'unloaded',
  backend: 'cpu',
  updatedAt: '2026-12-19T00:00:00.000Z',
};

export function validateLocalModelFileName(fileName: string): {
  valid: boolean;
  extension: string;
  reason?: string;
} {
  const trimmed = String(fileName || '').trim();
  if (!trimmed) {
    return { valid: false, extension: '', reason: ERR_INVALID_MODEL_MESSAGE };
  }
  const lower = trimmed.toLowerCase();
  const isGpuVariant =
    lower.includes('-gpu-') || lower.includes('_gpu_') || lower.includes('gpu-int');
  if (isGpuVariant) {
    return { valid: false, extension: '', reason: ERR_INVALID_MODEL_MESSAGE };
  }
  if (lower.endsWith('.bin')) {
    return { valid: true, extension: '.bin' };
  }
  if (lower.endsWith('.task')) {
    return { valid: true, extension: '.task' };
  }
  if (lower.endsWith('.litertlm')) {
    return { valid: true, extension: '.litertlm' };
  }
  return {
    valid: false,
    extension: '',
    reason: ERR_INVALID_MODEL_MESSAGE,
  };
}

export function formatModelSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${Math.round(mb)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function formatFreeRamBadge(
  availableRamMb?: number | null,
  browserDeviceMemoryGb?: number | null,
): FreeRamBadge {
  if (typeof availableRamMb === 'number' && Number.isFinite(availableRamMb) && availableRamMb > 0) {
    const gb = (availableRamMb / 1024).toFixed(1);
    return {
      tone: availableRamMb >= 1536 ? 'healthy' : 'warning',
      text: `Available RAM: ${gb} GB (Recommend ≥ 1.5 GB)`,
    };
  }
  if (
    typeof browserDeviceMemoryGb === 'number' &&
    Number.isFinite(browserDeviceMemoryGb) &&
    browserDeviceMemoryGb > 0
  ) {
    return {
      tone: browserDeviceMemoryGb >= 6 ? 'healthy' : 'warning',
      text: `Device RAM: ~${browserDeviceMemoryGb} GB (Recommend ≥ 1.5 GB free on APK)`,
    };
  }
  return {
    tone: 'neutral',
    text: 'Available RAM: Checked on Android APK (Recommend ≥ 1.5 GB)',
  };
}

export function readLiveFreeRamMb(): number | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    if (window.JarvisNative?.getLocalLlmStatus) {
      const parsed = JSON.parse(window.JarvisNative.getLocalLlmStatus()) as {
        availableRamMb?: number;
      };
      if (typeof parsed.availableRamMb === 'number' && parsed.availableRamMb > 0) {
        return parsed.availableRamMb;
      }
    }
    if (window.JarvisNative?.getDeviceHardwareSnapshot) {
      const snap = JSON.parse(window.JarvisNative.getDeviceHardwareSnapshot()) as {
        ramFreeMb?: number;
      };
      if (typeof snap.ramFreeMb === 'number' && snap.ramFreeMb > 0) {
        return snap.ramFreeMb;
      }
    }
  } catch {
    // Ignore native RAM read errors
  }
  return undefined;
}

export function formatOnDeviceStatusChip(config: OnDeviceModelConfig): OnDeviceStatusChip {
  if (config.loadState === 'loading') {
    if (config.phase === 'copying') {
      const pct = Math.max(0, Math.min(100, Math.round(config.copyProgress || 0)));
      const copied = config.copiedBytes ? formatModelSizeLabel(config.copiedBytes) : '';
      const total = config.totalBytes ? formatModelSizeLabel(config.totalBytes) : '';
      const detail = copied && total ? `${copied} / ${total}` : copied || `${pct}%`;
      return {
        tone: 'loading',
        text: `🟡 Copying model to private storage (${pct}% • ${detail})...`,
      };
    }
    const sizeText = config.modelSizeBytes > 0 ? formatModelSizeLabel(config.modelSizeBytes) : 'approx. 1.2 GB';
    return {
      tone: 'loading',
      text: `🟡 Loading CPU model into memory (${sizeText})...`,
    };
  }
  if (config.loadState === 'ready' && config.modelName) {
    return {
      tone: 'ready',
      text: `🟢 Model Active: ${config.modelName} • CPU Engine Ready (Offline Safe)`,
    };
  }
  if (config.loadState === 'error') {
    if (config.errorCode === 'OOM') {
      return { tone: 'error', text: ERR_LOW_RAM_MESSAGE };
    }
    if (config.errorCode === 'INVALID_MODEL' || config.errorCode === 'UNSUPPORTED_FORMAT') {
      return { tone: 'error', text: ERR_INVALID_MODEL_MESSAGE };
    }
    return {
      tone: 'error',
      text: config.errorMessage || ERR_INVALID_MODEL_MESSAGE,
    };
  }
  return {
    tone: 'neutral',
    text: `⚪ No offline model loaded (Select ${REQUIRED_CPU_MODEL_FILENAME})`,
  };
}

export function resolveAiExecutionDecision(
  input: LocalLlmRoutingInput,
): LocalLlmRoutingDecision {
  if (input.mode === 'cloud') {
    if (input.offlineModeForced || !input.isOnline) {
      return {
        target: 'offline_rules',
        fallbackToCloud: false,
        toastMessage: null,
        reason: 'cloud_mode_offline',
      };
    }
    return {
      target: 'cloud_gemini',
      fallbackToCloud: false,
      toastMessage: null,
      reason: 'cloud_mode_active',
    };
  }

  // Offline (On-Device) mode selected
  if (input.hasNativeRuntime && input.hasModel && input.loadState === 'ready') {
    return {
      target: 'local_on_device',
      fallbackToCloud: false,
      toastMessage: null,
      reason: 'on_device_model_ready',
    };
  }

  if (input.isOnline && !input.offlineModeForced) {
    return {
      target: 'cloud_gemini',
      fallbackToCloud: true,
      toastMessage: HYBRID_FALLBACK_TOAST_MESSAGE,
      reason: input.hasNativeRuntime ? 'local_model_not_ready' : 'native_runtime_unavailable',
    };
  }

  return {
    target: 'offline_rules',
    fallbackToCloud: false,
    toastMessage: null,
    reason: 'offline_no_local_model',
  };
}

export function buildOnDevicePromptWithPersona(
  prompt: string,
  memoryDigest?: string,
  history?: Array<{ role: string; text: string }>,
): string {
  const persona = getActivePersonaPayload();
  const lines: string[] = [];
  if (persona?.personaDirective) {
    lines.push(`[System Persona: ${persona.personaLabel}]\n${persona.personaDirective.trim()}`);
  } else {
    lines.push('[System]\nYou are JARVIS, a concise, accurate on-device personal AI assistant.');
  }
  if (memoryDigest && memoryDigest.trim()) {
    lines.push(`[Memory Context]\n${memoryDigest.trim()}`);
  }
  if (history && history.length > 0) {
    const recent = history.slice(-4).map((m) => `${m.role === 'user' ? 'User' : 'JARVIS'}: ${m.text}`);
    lines.push(`[Recent Conversation]\n${recent.join('\n')}`);
  }
  lines.push(`[User]\n${prompt.trim()}\n[JARVIS]`);
  return lines.join('\n\n');
}

export function loadOnDeviceLlmConfig(): OnDeviceModelConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_ON_DEVICE_CONFIG };
  try {
    const raw = window.localStorage.getItem(ON_DEVICE_LLM_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ON_DEVICE_CONFIG };
    const parsed = JSON.parse(raw) as Partial<OnDeviceModelConfig>;
    const mode: AiExecutionMode = parsed.mode === 'offline_on_device' ? 'offline_on_device' : 'cloud';
    const validLoadStates: LocalLlmLoadState[] = ['unloaded', 'loading', 'ready', 'error'];
    const loadState: LocalLlmLoadState = validLoadStates.includes(parsed.loadState as LocalLlmLoadState)
      ? (parsed.loadState as LocalLlmLoadState)
      : 'unloaded';
    return {
      mode,
      modelUri: typeof parsed.modelUri === 'string' ? parsed.modelUri : '',
      modelName: typeof parsed.modelName === 'string' ? parsed.modelName : '',
      modelPath: typeof parsed.modelPath === 'string' ? parsed.modelPath : undefined,
      modelSizeBytes: typeof parsed.modelSizeBytes === 'number' ? parsed.modelSizeBytes : 0,
      loadState,
      phase: typeof parsed.phase === 'string' ? (parsed.phase as LocalLlmPhase) : undefined,
      copyProgress: typeof parsed.copyProgress === 'number' ? parsed.copyProgress : undefined,
      copiedBytes: typeof parsed.copiedBytes === 'number' ? parsed.copiedBytes : undefined,
      totalBytes: typeof parsed.totalBytes === 'number' ? parsed.totalBytes : undefined,
      backend: 'cpu',
      availableRamMb: typeof parsed.availableRamMb === 'number' ? parsed.availableRamMb : undefined,
      totalRamMb: typeof parsed.totalRamMb === 'number' ? parsed.totalRamMb : undefined,
      errorCode: typeof parsed.errorCode === 'string' ? parsed.errorCode : undefined,
      errorMessage: typeof parsed.errorMessage === 'string' ? parsed.errorMessage : undefined,
      diagnostics: typeof parsed.diagnostics === 'string' ? parsed.diagnostics : undefined,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : DEFAULT_ON_DEVICE_CONFIG.updatedAt,
    };
  } catch {
    return { ...DEFAULT_ON_DEVICE_CONFIG };
  }
}

export function saveOnDeviceLlmConfig(
  patchOrNext: Partial<OnDeviceModelConfig>,
): OnDeviceModelConfig {
  const prev = loadOnDeviceLlmConfig();
  const next: OnDeviceModelConfig = {
    ...prev,
    ...patchOrNext,
    backend: 'cpu',
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ON_DEVICE_LLM_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(CONFIG_CHANGED_EVENT, { detail: next }));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function subscribeOnDeviceLlmConfig(
  listener: (config: OnDeviceModelConfig) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined;

  const handleChanged = (event: Event) => {
    const custom = event as CustomEvent<OnDeviceModelConfig>;
    listener(custom.detail || loadOnDeviceLlmConfig());
  };

  const handleNativeStatus = (event: Event) => {
    const detail = (event as CustomEvent<{
      status?: string;
      phase?: string;
      ready?: boolean;
      copyProgress?: number;
      copiedBytes?: number;
      totalBytes?: number;
      modelUri?: string;
      modelName?: string;
      modelPath?: string;
      modelSizeBytes?: number;
      availableRamMb?: number;
      totalRamMb?: number;
      errorCode?: string;
      errorMessage?: string;
      diagnostics?: string;
    }>).detail;
    if (!detail) return;
    const statusMap: Record<string, LocalLlmLoadState> = {
      unloaded: 'unloaded',
      loading: 'loading',
      ready: 'ready',
      error: 'error',
    };
    const nextState = statusMap[detail.status || ''] || (detail.ready ? 'ready' : 'unloaded');
    const prev = loadOnDeviceLlmConfig();
    const updated = saveOnDeviceLlmConfig({
      loadState: nextState,
      phase: (detail.phase as LocalLlmPhase) || (nextState === 'ready' ? 'ready' : nextState === 'error' ? 'error' : nextState === 'loading' ? 'initializing' : 'unloaded'),
      copyProgress: typeof detail.copyProgress === 'number' ? detail.copyProgress : prev.copyProgress,
      copiedBytes: typeof detail.copiedBytes === 'number' ? detail.copiedBytes : prev.copiedBytes,
      totalBytes: typeof detail.totalBytes === 'number' ? detail.totalBytes : prev.totalBytes,
      modelUri: detail.modelUri ?? prev.modelUri,
      modelName: detail.modelName ?? prev.modelName,
      modelPath: detail.modelPath ?? prev.modelPath,
      modelSizeBytes:
        typeof detail.modelSizeBytes === 'number' ? detail.modelSizeBytes : prev.modelSizeBytes,
      availableRamMb:
        typeof detail.availableRamMb === 'number' ? detail.availableRamMb : prev.availableRamMb,
      totalRamMb:
        typeof detail.totalRamMb === 'number' ? detail.totalRamMb : prev.totalRamMb,
      backend: 'cpu',
      errorCode: detail.errorCode || undefined,
      errorMessage: detail.errorMessage || undefined,
      diagnostics: detail.diagnostics || undefined,
    });
    listener(updated);
  };

  const handleNativePicked = (event: Event) => {
    const detail = (event as CustomEvent<{
      uri?: string;
      name?: string;
      sizeBytes?: number;
      error?: string;
    }>).detail;
    if (!detail || detail.error) return;
    const updated = saveOnDeviceLlmConfig({
      modelUri: detail.uri || '',
      modelName: detail.name || REQUIRED_CPU_MODEL_FILENAME,
      modelSizeBytes: typeof detail.sizeBytes === 'number' ? detail.sizeBytes : 0,
      loadState: 'loading',
      errorCode: undefined,
      errorMessage: undefined,
    });
    listener(updated);
  };

  const handleStorage = (e: StorageEvent) => {
    if (e.key === ON_DEVICE_LLM_STORAGE_KEY) {
      listener(loadOnDeviceLlmConfig());
    }
  };

  window.addEventListener(CONFIG_CHANGED_EVENT, handleChanged);
  window.addEventListener('jarvis-local-llm-status', handleNativeStatus);
  window.addEventListener('jarvis-local-llm-picked', handleNativePicked);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(CONFIG_CHANGED_EVENT, handleChanged);
    window.removeEventListener('jarvis-local-llm-status', handleNativeStatus);
    window.removeEventListener('jarvis-local-llm-picked', handleNativePicked);
    window.removeEventListener('storage', handleStorage);
  };
}

export function emitHybridFallbackToast(message: string = HYBRID_FALLBACK_TOAST_MESSAGE): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(FALLBACK_TOAST_EVENT, { detail: { message } }),
    );
  } catch {
    // Ignore event dispatch failure
  }
}

export function subscribeHybridFallbackToast(
  listener: (message: string) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<{ message?: string }>).detail;
    listener(detail?.message || HYBRID_FALLBACK_TOAST_MESSAGE);
  };
  window.addEventListener(FALLBACK_TOAST_EVENT, handler);
  return () => window.removeEventListener(FALLBACK_TOAST_EVENT, handler);
}

export function hasNativeLocalLlmRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.JarvisNative &&
      typeof window.JarvisNative.generateLocalLlmResponse === 'function' &&
      typeof window.JarvisNative.loadLocalLlmModel === 'function',
  );
}

export function syncNativeLocalLlmStatus(): OnDeviceModelConfig {
  const current = loadOnDeviceLlmConfig();
  if (typeof window === 'undefined' || !window.JarvisNative?.getLocalLlmStatus) {
    return current;
  }
  try {
    const raw = window.JarvisNative.getLocalLlmStatus();
    const parsed = JSON.parse(raw) as {
      status?: string;
      phase?: string;
      ready?: boolean;
      copyProgress?: number;
      copiedBytes?: number;
      totalBytes?: number;
      modelUri?: string;
      modelName?: string;
      modelPath?: string;
      modelSizeBytes?: number;
      availableRamMb?: number;
      totalRamMb?: number;
      errorCode?: string;
      errorMessage?: string;
      diagnostics?: string;
    };
    const nextState: LocalLlmLoadState =
      parsed.status === 'ready' || parsed.ready
        ? 'ready'
        : parsed.status === 'loading'
          ? 'loading'
          : parsed.status === 'error'
            ? 'error'
            : 'unloaded';
    return saveOnDeviceLlmConfig({
      loadState: nextState,
      phase: (parsed.phase as LocalLlmPhase) || undefined,
      copyProgress: typeof parsed.copyProgress === 'number' ? parsed.copyProgress : current.copyProgress,
      copiedBytes: typeof parsed.copiedBytes === 'number' ? parsed.copiedBytes : current.copiedBytes,
      totalBytes: typeof parsed.totalBytes === 'number' ? parsed.totalBytes : current.totalBytes,
      modelUri: parsed.modelUri || current.modelUri,
      modelName: parsed.modelName || current.modelName,
      modelPath: parsed.modelPath || current.modelPath,
      modelSizeBytes:
        typeof parsed.modelSizeBytes === 'number' && parsed.modelSizeBytes > 0
          ? parsed.modelSizeBytes
          : current.modelSizeBytes,
      availableRamMb:
        typeof parsed.availableRamMb === 'number' ? parsed.availableRamMb : current.availableRamMb,
      totalRamMb:
        typeof parsed.totalRamMb === 'number' ? parsed.totalRamMb : current.totalRamMb,
      backend: 'cpu',
      errorCode: parsed.errorCode || undefined,
      errorMessage: parsed.errorMessage || undefined,
      diagnostics: parsed.diagnostics || undefined,
    });
  } catch {
    return current;
  }
}

export function triggerNativeModelPicker(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.pickLocalLlmModel === 'function') {
    try {
      return Boolean(window.JarvisNative.pickLocalLlmModel());
    } catch {
      return false;
    }
  }
  return false;
}

export function retryLoadLocalOnDeviceModel(): OnDeviceModelConfig {
  const current = loadOnDeviceLlmConfig();
  if (
    typeof window !== 'undefined' &&
    current.modelUri &&
    window.JarvisNative?.loadLocalLlmModel
  ) {
    try {
      window.JarvisNative.loadLocalLlmModel(current.modelUri, current.modelName);
      return saveOnDeviceLlmConfig({
        loadState: 'loading',
        errorCode: undefined,
        errorMessage: undefined,
      });
    } catch {
      // Ignore bridge error
    }
  }
  return current;
}

export function unloadLocalOnDeviceModel(): OnDeviceModelConfig {
  if (typeof window !== 'undefined' && window.JarvisNative?.unloadLocalLlmModel) {
    try {
      window.JarvisNative.unloadLocalLlmModel();
    } catch {
      // Ignore native unload errors
    }
  }
  return saveOnDeviceLlmConfig({
    modelUri: '',
    modelName: '',
    modelPath: undefined,
    modelSizeBytes: 0,
    loadState: 'unloaded',
    phase: 'unloaded',
    copyProgress: 0,
    copiedBytes: 0,
    totalBytes: 0,
    backend: 'cpu',
    errorCode: undefined,
    errorMessage: undefined,
    diagnostics: undefined,
  });
}

export function registerBrowserSelectedModelFile(file: File): OnDeviceModelConfig {
  const check = validateLocalModelFileName(file.name);
  if (!check.valid) {
    return saveOnDeviceLlmConfig({
      modelUri: '',
      modelName: file.name,
      modelSizeBytes: file.size || 0,
      loadState: 'error',
      errorCode: 'INVALID_MODEL',
      errorMessage: check.reason || ERR_INVALID_MODEL_MESSAGE,
    });
  }

  return saveOnDeviceLlmConfig({
    modelUri: `browser-file://${encodeURIComponent(file.name)}`,
    modelName: file.name,
    modelSizeBytes: file.size || 0,
    loadState: 'error',
    backend: 'cpu',
    errorCode: 'APK_RUNTIME_REQUIRED',
    errorMessage: `Selected ${file.name} (${formatModelSizeLabel(file.size)}) — MediaPipe CPU inference runs in the Android APK; web preview uses Cloud Gemini fallback.`,
  });
}

export function getRoutingDecisionForCurrentState(offlineModeForced: boolean): {
  config: OnDeviceModelConfig;
  decision: LocalLlmRoutingDecision;
} {
  const synced = hasNativeLocalLlmRuntime() ? syncNativeLocalLlmStatus() : loadOnDeviceLlmConfig();
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  const decision = resolveAiExecutionDecision({
    mode: synced.mode,
    loadState: synced.loadState,
    hasModel: Boolean(synced.modelName && synced.modelUri),
    hasNativeRuntime: hasNativeLocalLlmRuntime(),
    isOnline,
    offlineModeForced,
  });
  return { config: synced, decision };
}

export function generateLocalOnDeviceResponse(
  prompt: string,
  callbacks: OnDeviceStreamCallbacks = {},
  signal?: AbortSignal,
): Promise<{ text: string; latencyMs: number; modelName: string }> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !hasNativeLocalLlmRuntime()) {
      const err = { errorCode: 'NO_RUNTIME', message: 'Native MediaPipe runtime unavailable.' };
      callbacks.onError?.(err);
      reject(new Error(err.message));
      return;
    }

    const requestId = `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    let settled = false;
    let accumulated = '';
    const startedAt = performance.now();

    const cleanup = () => {
      window.removeEventListener('jarvis-local-llm-delta', handleDelta);
      window.removeEventListener('jarvis-local-llm-done', handleDone);
      window.removeEventListener('jarvis-local-llm-error', handleError);
      signal?.removeEventListener('abort', handleAbort);
    };

    const handleAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        window.JarvisNative?.cancelLocalLlmGeneration?.();
      } catch {
        // Ignore cancel failure
      }
      reject(new DOMException('Local generation aborted', 'AbortError'));
    };

    const handleDelta = (event: Event) => {
      const detail = (event as CustomEvent<{ requestId?: string; delta?: string }>).detail;
      if (!detail || detail.requestId !== requestId || !detail.delta) return;
      accumulated += detail.delta;
      callbacks.onDelta?.(detail.delta);
    };

    const handleDone = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          requestId?: string;
          text?: string;
          latencyMs?: number;
          modelName?: string;
        }>
      ).detail;
      if (!detail || detail.requestId !== requestId || settled) return;
      settled = true;
      cleanup();
      const result = {
        text: (detail.text || accumulated).trim(),
        latencyMs:
          typeof detail.latencyMs === 'number'
            ? detail.latencyMs
            : Math.max(1, Math.round(performance.now() - startedAt)),
        modelName: detail.modelName || loadOnDeviceLlmConfig().modelName || REQUIRED_CPU_MODEL_FILENAME,
      };
      callbacks.onDone?.(result);
      resolve(result);
    };

    const handleError = (event: Event) => {
      const detail = (
        event as CustomEvent<{ requestId?: string; errorCode?: string; message?: string }>
      ).detail;
      if (!detail || detail.requestId !== requestId || settled) return;
      settled = true;
      cleanup();
      const errObj = {
        errorCode: detail.errorCode || 'INFERENCE_FAILED',
        message: detail.message || 'Local on-device inference failed.',
      };
      callbacks.onError?.(errObj);
      reject(new Error(errObj.message));
    };

    if (signal?.aborted) {
      handleAbort();
      return;
    }

    window.addEventListener('jarvis-local-llm-delta', handleDelta);
    window.addEventListener('jarvis-local-llm-done', handleDone);
    window.addEventListener('jarvis-local-llm-error', handleError);
    signal?.addEventListener('abort', handleAbort, { once: true });

    try {
      const started = window.JarvisNative?.generateLocalLlmResponse?.(requestId, prompt);
      if (!started) {
        settled = true;
        cleanup();
        const errObj = { errorCode: 'BRIDGE_FAILED', message: 'Native inference failed to start.' };
        callbacks.onError?.(errObj);
        reject(new Error(errObj.message));
      }
    } catch (err) {
      settled = true;
      cleanup();
      const msg = err instanceof Error ? err.message : 'Native inference call threw.';
      callbacks.onError?.({ errorCode: 'BRIDGE_THREW', message: msg });
      reject(new Error(msg));
    }
  });
}
