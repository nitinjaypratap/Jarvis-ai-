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
  source: 'picker' | 'drop' | 'paste' | 'camera';
  addedAt: string;
}

export interface ArenaModelOption {
  id: string;
  providerId: ArenaProviderId;
  providerLabel: string;
  modelName: string;
  isLocal: boolean;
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

export interface ArenaQueuedSubmission {
  id: string;
  mode: ArenaModeId;
  prompt: string;
  selectedModels: string[];
  outputMode: ArenaOutputMode;
  language: ArenaLanguage;
  attachments: ArenaAttachment[];
  privacyMode: ArenaPrivacyMode;
  status: 'queued' | 'generating' | 'stopped' | 'ready_for_backend';
  createdAt: string;
}

export interface ArenaModeNavItem {
  id: ArenaModeId;
  label: string;
  shortLabel: string;
  description: string;
  stepTarget: string;
}
