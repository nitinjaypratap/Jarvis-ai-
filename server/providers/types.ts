export type ProviderCapabilityKey =
  | 'text'
  | 'vision'
  | 'code'
  | 'embeddings'
  | 'toolCalling'
  | 'streaming'
  | 'local';

export type ServerAiProviderId = 'gemini' | 'ollama' | 'lmstudio' | 'custom';

export interface AIProviderCapabilities {
  text: boolean;
  vision: boolean;
  code: boolean;
  embeddings: boolean;
  toolCalling: boolean;
  streaming: boolean;
  local: boolean;
}

export interface DiscoveredModelInfo {
  id: string;
  displayName: string;
  providerId: ServerAiProviderId;
  isFreeTier: boolean;
  supportsVision: boolean;
  supportsCode: boolean;
  description?: string;
}

export interface AiGenerateAttachmentInput {
  name: string;
  mimeType: string;
  kind: 'image' | 'code' | 'document' | 'audio' | 'video';
  textPreview?: string;
  base64Data?: string;
}

export interface AiConversationTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiGenerateRequest {
  requestId: string;
  providerId: ServerAiProviderId;
  model?: string;
  prompt: string;
  conversationHistory?: AiConversationTurn[];
  memoryContext?: string;
  outputMode?: 'balanced' | 'concise' | 'deep_reasoning' | 'code_first' | 'structured_json' | 'bilingual';
  language?: 'en' | 'hi' | 'hinglish';
  privacyMode?: 'standard' | 'ask_before_cloud' | 'local_only';
  personaId?: string;
  personaDirective?: string;
  systemInstruction?: string;
  attachments?: AiGenerateAttachmentInput[];
}

export interface AiUsageMetrics {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface AiCitation {
  title: string;
  url: string;
}

export interface AiGenerateResult {
  providerId: ServerAiProviderId;
  modelUsed: string;
  text: string;
  latencyMs: number;
  usage: AiUsageMetrics;
  citations: AiCitation[];
}

export interface ProviderTestResult {
  ok: boolean;
  providerId: ServerAiProviderId;
  configured: boolean;
  reachable: boolean;
  statusCode?: number;
  latencyMs: number;
  modelTested: string;
  quotaExhausted?: boolean;
  message: string;
}

export interface AIProvider {
  readonly id: ServerAiProviderId;
  readonly label: string;
  readonly isLocal: boolean;
  readonly defaultModel: string;
  readonly models: string[];
  readonly envHint: string;
  readonly supportsVision: boolean;
  readonly supportsEmbeddings: boolean;
  readonly supportsToolCalling: boolean;
  readonly capabilities: AIProviderCapabilities;
  isConfigured(): boolean;
  discoverModels?(signal?: AbortSignal): Promise<{
    discoveredLive: boolean;
    models: DiscoveredModelInfo[];
    error?: string;
  }>;
  testConnection(signal: AbortSignal, model?: string): Promise<ProviderTestResult>;
  generateText(req: AiGenerateRequest, signal: AbortSignal): Promise<AiGenerateResult>;
  streamText(
    req: AiGenerateRequest,
    onDelta: (chunk: string) => void,
    signal: AbortSignal,
  ): Promise<AiGenerateResult>;
}

export interface ProviderPublicInfo {
  id: ServerAiProviderId;
  label: string;
  isLocal: boolean;
  configured: boolean;
  statusLabel: string;
  envHint: string;
  defaultModel: string;
  models: string[];
  capabilities: AIProviderCapabilities;
}
