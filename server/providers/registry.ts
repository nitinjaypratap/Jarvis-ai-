import {
  GeminiFreeProvider,
  OllamaLocalProvider,
  createLocalCompatibleProviders,
} from './adapters';
import type { AIProvider, DiscoveredModelInfo, ProviderPublicInfo, ServerAiProviderId } from './types';
import { buildProviderPublicInfo } from './validation';

const geminiProvider = new GeminiFreeProvider();
const ollamaProvider = new OllamaLocalProvider();

const PROVIDER_LIST: AIProvider[] = [
  geminiProvider,
  ollamaProvider,
  ...createLocalCompatibleProviders(),
];

export const CORE_SUPPORTED_PROVIDERS: ServerAiProviderId[] = ['gemini', 'ollama', 'lmstudio'];

const PROVIDER_MAP = new Map<ServerAiProviderId, AIProvider>(
  PROVIDER_LIST.map((provider) => [provider.id, provider]),
);

export function getAiProvider(id: ServerAiProviderId): AIProvider | undefined {
  return PROVIDER_MAP.get(id);
}

export function getDiscoveredGeminiModelSet(): Set<string> {
  return geminiProvider.getKnownFreeModels();
}

export function listAiProviders(): AIProvider[] {
  return PROVIDER_LIST;
}

export function listAiProviderSummaries(): ProviderPublicInfo[] {
  return PROVIDER_LIST.map(buildProviderPublicInfo);
}

export function isLocalAiProvider(id: ServerAiProviderId): boolean {
  return Boolean(PROVIDER_MAP.get(id)?.isLocal);
}

export async function discoverAllFreeAndLocalModels(signal?: AbortSignal): Promise<{
  gemini: { configured: boolean; discoveredLive: boolean; models: DiscoveredModelInfo[]; error?: string };
  local: { ollamaReachable: boolean; lmStudioReachable: boolean; models: DiscoveredModelInfo[] };
}> {
  const [gemRes, ollamaRes, lmRes] = await Promise.all([
    geminiProvider.discoverModels(signal),
    ollamaProvider.discoverModels(signal),
    PROVIDER_MAP.get('lmstudio')?.discoverModels?.(signal) ??
      Promise.resolve({ discoveredLive: false, models: [] as DiscoveredModelInfo[] }),
  ]);

  return {
    gemini: {
      configured: geminiProvider.isConfigured(),
      discoveredLive: gemRes.discoveredLive,
      models: gemRes.models,
      error: gemRes.error,
    },
    local: {
      ollamaReachable: ollamaRes.discoveredLive,
      lmStudioReachable: lmRes.discoveredLive,
      models: [...ollamaRes.models, ...lmRes.models],
    },
  };
}
