import {
  ClaudeArenaProvider,
  GeminiArenaProvider,
  OllamaArenaProvider,
  createOpenAICompatibleProviders,
} from './adapters';
import type { AIProvider, ProviderPublicInfo, ServerArenaProviderId } from './types';
import { buildProviderPublicInfo } from './validation';

const PROVIDER_LIST: AIProvider[] = [
  new GeminiArenaProvider(),
  ...createOpenAICompatibleProviders().filter((p) => p.id === 'grok'),
  ...createOpenAICompatibleProviders().filter((p) => p.id === 'chatgpt'),
  new ClaudeArenaProvider(),
  ...createOpenAICompatibleProviders().filter((p) => p.id === 'deepseek' || p.id === 'copilot'),
  new OllamaArenaProvider(),
  ...createOpenAICompatibleProviders().filter((p) => p.id === 'lmstudio' || p.id === 'custom'),
];

export const CORE_SUPPORTED_PROVIDERS: ServerArenaProviderId[] = ['gemini', 'grok'];

const PROVIDER_MAP = new Map<ServerArenaProviderId, AIProvider>(
  PROVIDER_LIST.map((provider) => [provider.id, provider]),
);

export function getArenaProvider(id: ServerArenaProviderId): AIProvider | undefined {
  return PROVIDER_MAP.get(id);
}

export function listArenaProviders(): AIProvider[] {
  return PROVIDER_LIST;
}

export function listArenaProviderSummaries(): ProviderPublicInfo[] {
  return PROVIDER_LIST.map(buildProviderPublicInfo);
}

export function isLocalArenaProvider(id: ServerArenaProviderId): boolean {
  return Boolean(PROVIDER_MAP.get(id)?.isLocal);
}

export function getArenaCapabilityMatrix() {
  return {
    supportedCoreProviders: CORE_SUPPORTED_PROVIDERS,
    providers: PROVIDER_LIST.map((p) => ({
      id: p.id,
      label: p.label,
      isLocal: p.isLocal,
      configured: p.isConfigured(),
      capabilities: p.capabilities,
      models: p.models,
    })),
    supportedOutputModes: [
      'balanced',
      'concise',
      'deep_reasoning',
      'code_first',
      'structured_json',
      'bilingual',
    ],
    supportedLanguages: ['en', 'hi', 'hinglish'],
    maxAttachments: 8,
  };
}
