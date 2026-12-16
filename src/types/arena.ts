export type ArenaModeId =
  | 'chat'
  | 'battle'
  | 'image'
  | 'code'
  | 'video'
  | 'prompt'
  | 'research'
  | 'rankings'
  | 'history'
  | 'providers';

export type ArenaProviderId =
  | 'gemini'
  | 'chatgpt'
  | 'claude'
  | 'grok'
  | 'deepseek'
  | 'copilot'
  | 'ollama'
  | 'lmstudio'
  | 'custom';

export type ArenaOutputMode =
  | 'balanced'
  | 'concise'
  | 'deep_reasoning'
  | 'code_first'
  | 'structured_json'
  | 'bilingual';

export type ArenaLanguage = 'en' | 'hi' | 'hinglish';

export type ArenaAttachmentKind = 'image' | 'code' | 'document' | 'audio' | 'video';

export type ArenaPrivacyMode = 'standard' | 'ask_before_cloud' | 'local_only';

export interface ArenaAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: ArenaAttachmentKind;
  previewUrl?: string;
  textPreview?: string;
  base64Data?: string;
  source: 'picker' | 'drop' | 'paste' | 'camera';
  addedAt: string;
}

export interface ArenaModelOption {
  id: string;
  providerId: ArenaProviderId;
  providerLabel: string;
  modelName: string;
  isLocal: boolean;
  configured?: boolean;
  capabilities: Array<'text' | 'vision' | 'code' | 'image' | 'video' | 'research'>;
}

export interface ArenaPromptTemplate {
  id: string;
  title: string;
  category: 'general' | 'battle' | 'code' | 'image' | 'research' | 'multilingual';
  targetMode?: ArenaModeId;
  recommendedOutputMode?: ArenaOutputMode;
  language?: ArenaLanguage;
  prompt: string;
}

export interface ArenaProviderCapabilitiesDto {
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

export interface ArenaProviderSummary {
  id: ArenaProviderId;
  label: string;
  isLocal: boolean;
  configured: boolean;
  statusLabel: string;
  envHint: string;
  defaultModel: string;
  models: string[];
  capabilities: ArenaProviderCapabilitiesDto;
}

export interface ArenaProviderTestResponse {
  ok: boolean;
  providerId: ArenaProviderId;
  configured: boolean;
  reachable: boolean;
  latencyMs: number;
  modelTested: string;
  message: string;
}

export interface ArenaQueuedSubmission {
  id: string;
  mode: ArenaModeId;
  prompt: string;
  selectedModels: string[];
  outputMode: ArenaOutputMode;
  language: ArenaLanguage;
  attachments: ArenaAttachment[];
  privacyMode: ArenaPrivacyMode;
  adminMode: boolean;
  status: 'streaming' | 'completed' | 'stopped' | 'error';
  responseText?: string;
  providerUsed?: ArenaProviderId;
  modelUsed?: string;
  latencyMs?: number;
  usageTokens?: number;
  errorMessage?: string;
  fallbackSuggestionProviderId?: ArenaProviderId;
  createdAt: string;
}

export interface ArenaModeNavItem {
  id: ArenaModeId;
  label: string;
  shortLabel: string;
  description: string;
  stepTarget: string;
}

export interface ArenaChatMessage {
  id: string;
  parentId: string | null;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  providerId?: ArenaProviderId;
  modelUsed?: string;
  outputMode?: ArenaOutputMode;
  language?: ArenaLanguage;
  privacyMode?: ArenaPrivacyMode;
  adminMode?: boolean;
  attachments?: ArenaAttachment[];
  status?: 'streaming' | 'completed' | 'stopped' | 'error';
  errorMessage?: string;
  fallbackSuggestionProviderId?: ArenaProviderId;
  latencyMs?: number;
  usageTokens?: number;
}

export interface ArenaChatSession {
  id: string;
  title: string;
  isTemporary: boolean;
  createdAt: string;
  updatedAt: string;
  activeLeafId: string | null;
  messages: ArenaChatMessage[];
}
