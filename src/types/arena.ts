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

export type ArenaBattleVoteType = 'winner' | 'tie' | 'both_bad';

export type ArenaBattleCriterion =
  | 'accuracy'
  | 'clarity'
  | 'speed'
  | 'code_quality'
  | 'reasoning';

export interface ArenaBattleContender {
  id: string;
  slotLabel: string; // e.g. 'Contender A', 'Contender B'
  modelId: string;
  providerId: ArenaProviderId;
  modelName: string;
  status: 'streaming' | 'completed' | 'stopped' | 'error';
  responseText: string;
  latencyMs?: number;
  usageTokens?: number;
  errorMessage?: string;
  fallbackSuggestionProviderId?: ArenaProviderId;
}

export interface ArenaBattleRun {
  id: string;
  prompt: string;
  attachments: ArenaAttachment[];
  outputMode: ArenaOutputMode;
  language: ArenaLanguage;
  privacyMode: ArenaPrivacyMode;
  adminMode: boolean;
  blindMode: boolean;
  revealed: boolean;
  vote?: ArenaBattleVoteType;
  voteCriteria?: ArenaBattleCriterion[];
  winnerContenderId?: string;
  winnerModelId?: string;
  createdAt: string;
  updatedAt: string;
  contenders: ArenaBattleContender[];
}

export interface ArenaBattleStanding {
  modelId: string;
  providerId: ArenaProviderId;
  modelName: string;
  wins: number;
  ties: number;
  losses: number;
  bothBad: number;
  matches: number;
  winRatePct: number;
  avgLatencyMs: number;
}

export interface ArenaRankedModelRow extends ArenaBattleStanding {
  rank: number;
  elo: number;
  blindWins: number;
  blindMatches: number;
  avgTokens: number;
  topCriteria: ArenaBattleCriterion[];
}

export interface ArenaRankingsSummary {
  totalBattles: number;
  votedBattles: number;
  blindBattles: number;
  rankedModelsCount: number;
}

export type ArenaImageAspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4';

export type ArenaImageStylePreset =
  | 'photorealistic'
  | 'cybernetic_hud'
  | 'product_studio'
  | 'architectural'
  | 'concept_art'
  | 'minimal_vector';

export type ArenaImageResolution = '1K' | '2K' | '4K';

export interface ArenaImageAsset {
  id: string;
  title: string;
  prompt: string;
  negativePrompt?: string;
  aspectRatio: ArenaImageAspectRatio;
  stylePreset: ArenaImageStylePreset;
  resolution: ArenaImageResolution;
  providerId: ArenaProviderId | 'local_upload';
  modelUsed: string;
  mimeType: string;
  dataUrl: string;
  source: 'generated' | 'uploaded';
  revisedPrompt?: string;
  latencyMs?: number;
  createdAt: string;
}

export type ArenaCodeTaskMode =
  | 'generate'
  | 'debug'
  | 'refactor'
  | 'explain'
  | 'review'
  | 'tests';

export type ArenaCodeLanguage =
  | 'typescript'
  | 'python'
  | 'javascript'
  | 'kotlin'
  | 'sql'
  | 'bash';

export interface ArenaCodeDiffLine {
  type: 'unchanged' | 'added' | 'removed';
  oldLineNo: number | null;
  newLineNo: number | null;
  text: string;
}

export interface ArenaCodeDiffSummary {
  added: number;
  removed: number;
  unchanged: number;
  lines: ArenaCodeDiffLine[];
}

export interface ArenaCodeSnippet {
  id: string;
  title: string;
  language: ArenaCodeLanguage;
  taskMode: ArenaCodeTaskMode;
  code: string;
  createdAt: string;
}

export interface ArenaCodeWorkspaceState {
  language: ArenaCodeLanguage;
  taskMode: ArenaCodeTaskMode;
  workingCode: string;
  proposedCode: string;
  snippets: ArenaCodeSnippet[];
}

export type ArenaVideoAspectRatio = '16:9' | '9:16' | '1:1' | '21:9';

export type ArenaVideoDuration = '4s' | '8s' | '12s' | '15s';

export type ArenaVideoResolution = '720p' | '1080p' | '4K';

export type ArenaVideoFps = '24fps' | '30fps' | '60fps';

export type ArenaVideoCameraPreset =
  | 'cinematic_dolly'
  | 'fpv_drone'
  | 'orbital_track'
  | 'static_tripod'
  | 'handheld_doc'
  | 'macro_push';

export interface ArenaVideoShot {
  id: string;
  title: string;
  durationSec: number;
  cameraMove: ArenaVideoCameraPreset;
  visualPrompt: string;
  audioCue?: string;
}

export interface ArenaVideoStudioState {
  actionMode: 'storyboard' | 'generate';
  aspectRatio: ArenaVideoAspectRatio;
  duration: ArenaVideoDuration;
  resolution: ArenaVideoResolution;
  fps: ArenaVideoFps;
  cameraPreset: ArenaVideoCameraPreset;
  audioDirection: string;
  referenceImageTitle?: string;
  referenceImageDataUrl?: string;
  shots: ArenaVideoShot[];
}

export type ArenaPromptConstraintFormat = 'markdown' | 'json' | 'checklist' | 'concise_bullets';

export interface ArenaPromptStudioTemplate {
  id: string;
  title: string;
  category: 'architecture' | 'coding' | 'research' | 'multilingual' | 'custom';
  systemConstraint: string;
  templateBody: string;
  outputFormat: ArenaPromptConstraintFormat;
  pinned?: boolean;
  isBuiltin?: boolean;
  createdAt: string;
}

export type ArenaResearchDepth = 'quick_brief' | 'deep_synthesis' | 'fact_check';

export type ArenaResearchCitationPolicy = 'strict_sources' | 'open_with_flags';

export interface ArenaResearchSource {
  id: string;
  title: string;
  url?: string;
  excerpt: string;
}

export type ArenaArchiveCategory =
  | 'all'
  | 'chat'
  | 'battle'
  | 'image'
  | 'code'
  | 'video'
  | 'prompt';

export interface ArenaArchiveEntry {
  id: string;
  category: Exclude<ArenaArchiveCategory, 'all'>;
  title: string;
  subtitle: string;
  timestamp: string;
  previewText?: string;
  thumbnailUrl?: string;
  sourceId: string;
}
