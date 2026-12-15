export type ProviderCapabilityKey =
  | 'text'
  | 'vision'
  | 'code'
  | 'imageGeneration'
  | 'videoGeneration'
  | 'embeddings'
  | 'toolCalling'
  | 'streaming'
  | 'citations'
  | 'local';

export type ServerArenaProviderId =
  | 'gemini'
  | 'chatgpt'
  | 'claude'
  | 'grok'
  | 'deepseek'
  | 'copilot'
  | 'ollama'
  | 'lmstudio'
  | 'custom';

export interface AIProviderCapabilities {
  text: boolean;
  vision: boolean;
  code: boolean;
  imageGeneration: boolean;
  videoGeneration: boolean;
  embeddings: boolean;
  toolCalling: boolean;
  streaming: boolean;
  citations: boolean;
  local: boolean;
}

export interface ArenaGenerateAttachmentInput {
  name: string;
  mimeType: string;
  kind: 'image' | 'code' | 'document' | 'audio' | 'video';
  textPreview?: string;
  base64Data?: string;
}

export interface ArenaGenerateRequest {
  requestId: string;
  providerId: ServerArenaProviderId;
  model?: string;
  prompt: string;
  outputMode?: 'balanced' | 'concise' | 'deep_reasoning' | 'code_first' | 'structured_json' | 'bilingual';
  language?: 'en' | 'hi' | 'hinglish';
  privacyMode?: 'standard' | 'ask_before_cloud' | 'local_only';
  adminMode?: boolean;
  systemInstruction?: string;
  attachments?: ArenaGenerateAttachmentInput[];
}

export interface ArenaUsageMetrics {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface ArenaCitation {
  title: string;
  url: string;
}

export interface ArenaGenerateResult {
  providerId: ServerArenaProviderId;
  modelUsed: string;
  text: string;
  latencyMs: number;
  usage: ArenaUsageMetrics;
  citations: ArenaCitation[];
}

export interface ProviderTestResult {
  ok: boolean;
  providerId: ServerArenaProviderId;
  configured: boolean;
  reachable: boolean;
  latencyMs: number;
  modelTested: string;
  message: string;
}

export interface TextGenerationProvider {
  generateText(req: ArenaGenerateRequest, signal: AbortSignal): Promise<ArenaGenerateResult>;
  streamText(
    req: ArenaGenerateRequest,
    onDelta: (chunk: string) => void,
    signal: AbortSignal,
  ): Promise<ArenaGenerateResult>;
}

export interface VisionProvider {
  readonly supportsVision: boolean;
}

export interface ImageGenerationProvider {
  readonly supportsImageGeneration: boolean;
}

export interface VideoGenerationProvider {
  readonly supportsVideoGeneration: boolean;
}

export interface EmbeddingProvider {
  readonly supportsEmbeddings: boolean;
}

export interface ToolCallingProvider {
  readonly supportsToolCalling: boolean;
}

export interface AIProvider
  extends TextGenerationProvider,
    VisionProvider,
    ImageGenerationProvider,
    VideoGenerationProvider,
    EmbeddingProvider,
    ToolCallingProvider {
  readonly id: ServerArenaProviderId;
  readonly label: string;
  readonly isLocal: boolean;
  readonly defaultModel: string;
  readonly models: string[];
  readonly envHint: string;
  readonly capabilities: AIProviderCapabilities;
  isConfigured(): boolean;
  testConnection(signal: AbortSignal): Promise<ProviderTestResult>;
}

export interface ProviderPublicInfo {
  id: ServerArenaProviderId;
  label: string;
  isLocal: boolean;
  configured: boolean;
  statusLabel: string;
  envHint: string;
  defaultModel: string;
  models: string[];
  capabilities: AIProviderCapabilities;
}
