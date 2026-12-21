import type { VoiceMoodEffectId } from '../utils/voiceMoodMessages';

export type AiProviderId = 'gemini' | 'ollama' | 'lmstudio' | 'custom';

export type AiOutputMode =
  | 'balanced'
  | 'concise'
  | 'deep_reasoning'
  | 'code_first'
  | 'structured_json'
  | 'bilingual';

export type AiLanguage = 'en' | 'hi' | 'hinglish';

export type AiAttachmentKind = 'image' | 'code' | 'document' | 'audio' | 'video';

export type AiPrivacyMode = 'standard' | 'ask_before_cloud' | 'local_only';

export interface AiAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: AiAttachmentKind;
  previewUrl?: string;
  textPreview?: string;
  base64Data?: string;
  source: 'picker' | 'drop' | 'paste' | 'camera' | 'screen';
  addedAt: string;
}

export interface DiscoveredAiModel {
  id: string;
  displayName: string;
  providerId: AiProviderId;
  isFreeTier: boolean;
  supportsVision: boolean;
  supportsCode: boolean;
  description?: string;
}

export interface AiDiscoveryResponse {
  ok: boolean;
  zeroBudgetOnly: boolean;
  gemini: {
    configured: boolean;
    discoveredLive: boolean;
    models: DiscoveredAiModel[];
    error?: string;
  };
  local: {
    ollamaReachable: boolean;
    lmStudioReachable: boolean;
    localAiReachable?: boolean;
    defaultLocalModel?: string;
    localAiBaseUrl?: string;
    models: DiscoveredAiModel[];
  };
}

export interface AiProviderCapabilitiesDto {
  text: boolean;
  vision: boolean;
  code: boolean;
  embeddings: boolean;
  toolCalling: boolean;
  streaming: boolean;
  local: boolean;
}

export interface AiProviderSummary {
  id: AiProviderId;
  label: string;
  isLocal: boolean;
  configured: boolean;
  statusLabel: string;
  envHint: string;
  defaultModel: string;
  models: string[];
  capabilities: AiProviderCapabilitiesDto;
}

export interface AiProviderTestResponse {
  ok: boolean;
  providerId: AiProviderId;
  configured: boolean;
  reachable: boolean;
  statusCode?: number;
  latencyMs: number;
  modelTested: string;
  quotaExhausted?: boolean;
  message: string;
}

export interface VoiceMoodPayload {
  moodId: VoiceMoodEffectId;
  durationMs: number;
  waveform: number[];
  transcript?: string;
  autoDetected?: boolean;
  audioUrl?: string;
}

export interface RichMediaClipMeta {
  kind: 'screen_clip' | 'video_note';
  durationSec: number;
  videoUrl?: string;
  mimeType?: string;
  posterBase64?: string;
  circular?: boolean;
}

export interface PersonalAiMessage {
  id: string;
  parentId: string | null;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  providerId?: AiProviderId | 'jarvis_local';
  modelUsed?: string;
  outputMode?: AiOutputMode;
  language?: AiLanguage;
  attachments?: AiAttachment[];
  voiceMood?: VoiceMoodPayload;
  clipMeta?: RichMediaClipMeta;
  status?: 'streaming' | 'completed' | 'stopped' | 'error';
  errorMessage?: string;
  quotaExhausted?: boolean;
  toolExecutionLabel?: string;
  latencyMs?: number;
  usageTokens?: number;
}

export interface PersonalAiSession {
  id: string;
  title: string;
  isTemporary: boolean;
  createdAt: string;
  updatedAt: string;
  activeLeafId: string | null;
  summaryContext?: string;
  messages: PersonalAiMessage[];
}
