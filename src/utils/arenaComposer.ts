import type {
  ArenaAttachment,
  ArenaAttachmentKind,
  ArenaLanguage,
  ArenaModeId,
  ArenaModeNavItem,
  ArenaModelOption,
  ArenaOutputMode,
  ArenaPromptTemplate,
} from '../types/arena';
import type { BrainSettings } from '../types/jarvis';

export const MAX_COMPOSER_ATTACHMENTS = 8;
export const MAX_ATTACHMENT_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB per file
export const MAX_TEXT_PREVIEW_CHARS = 6000;

export const DEFAULT_GEMINI_MODEL = 'gemini-1.5-flash';
export const SUPPORTED_GEMINI_MODELS = [
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-2.0-flash',
  'gemini-2.0-flash-exp',
] as const;

export const ARENA_NAV_ITEMS: ArenaModeNavItem[] = [
  {
    id: 'chat',
    label: 'AI Chat',
    shortLabel: 'Chat',
    description: 'Single-model streaming conversation with attachments, voice & branch controls.',
    stepTarget: 'Active',
  },
  {
    id: 'battle',
    label: 'AI Battle',
    shortLabel: 'Battle',
    description: 'Side-by-side multi-model comparison with blind mode & winner evaluation.',
    stepTarget: 'Active',
  },
  {
    id: 'image',
    label: 'Image Studio',
    shortLabel: 'Image',
    description: 'Capability-gated image creation, art-direction briefs, presets & asset gallery.',
    stepTarget: 'Active',
  },
  {
    id: 'code',
    label: 'Code Studio',
    shortLabel: 'Code',
    description: 'Generate, debug, refactor, review diffs & confirm patches safely.',
    stepTarget: 'Active',
  },
  {
    id: 'video',
    label: 'Video Studio',
    shortLabel: 'Video',
    description: 'Capability-checked video synthesis & storyboard breakdown.',
    stepTarget: 'Active',
  },
  {
    id: 'prompt',
    label: 'Prompt Studio',
    shortLabel: 'Prompt',
    description: 'Reusable templates, system constraints & structured prompt testing.',
    stepTarget: 'Active',
  },
  {
    id: 'research',
    label: 'Research Mode',
    shortLabel: 'Research',
    description: 'Source-cited synthesis with explicit honesty when citations are absent.',
    stepTarget: 'Active',
  },
  {
    id: 'rankings',
    label: 'Model Rankings',
    shortLabel: 'Rankings',
    description: 'App-local leaderboard tracking user wins, blind votes & latency.',
    stepTarget: 'Active',
  },
  {
    id: 'history',
    label: 'History & Assets',
    shortLabel: 'History',
    description: 'Unified archive across chats, battles, code snippets & generated assets.',
    stepTarget: 'Active',
  },
  {
    id: 'providers',
    label: 'AI Providers',
    shortLabel: 'Settings',
    description: 'Live provider proxy status, capability matrix, local runtimes & connection tests.',
    stepTarget: 'Active',
  },
];

export const ADMIN_AI_STARTERS: Array<{
  id: string;
  label: string;
  prompt: string;
}> = [
  {
    id: 'admin-arch',
    label: 'Design multi-model AI router',
    prompt:
      'As Admin, design an optimal AI routing architecture balancing latency, reasoning quality, cost, and local Ollama fallback.',
  },
  {
    id: 'admin-llm',
    label: 'Explain KV cache & attention',
    prompt:
      'Explain how Transformer KV caching, FlashAttention, and speculative decoding speed up LLM token streaming.',
  },
  {
    id: 'admin-compare',
    label: 'Compare frontier AI strengths',
    prompt:
      'Compare Gemini, ChatGPT, Claude, Grok, DeepSeek, and local open-weights models across coding, reasoning, vision, and privacy.',
  },
  {
    id: 'admin-hinglish',
    label: 'Ask in Hinglish about AI Agents',
    prompt:
      'Simple Hinglish mein samjhao ki multi-agent AI systems aur tool-calling loops production mein kaise reliably kaam karte hain.',
  },
];

export const ARENA_OUTPUT_MODES: Array<{
  id: ArenaOutputMode;
  label: string;
  description: string;
}> = [
  { id: 'balanced', label: 'Balanced', description: 'Clear structured answer with practical detail' },
  { id: 'concise', label: 'Concise', description: 'Brief, direct response without filler' },
  { id: 'deep_reasoning', label: 'Deep Reasoning', description: 'Step-by-step analysis and edge cases' },
  { id: 'code_first', label: 'Code-First', description: 'Production code & diffs ahead of prose' },
  { id: 'structured_json', label: 'Structured JSON', description: 'Clean typed schema output' },
  { id: 'bilingual', label: 'EN / HI Mix', description: 'Easy Hinglish / bilingual explanation' },
];

export const ARENA_LANGUAGES: Array<{
  id: ArenaLanguage;
  label: string;
  speechLocale: string;
}> = [
  { id: 'en', label: 'English', speechLocale: 'en-IN' },
  { id: 'hi', label: 'हिन्दी (Hindi)', speechLocale: 'hi-IN' },
  { id: 'hinglish', label: 'Hinglish', speechLocale: 'en-IN' },
];

export const ARENA_PROMPT_TEMPLATES: ArenaPromptTemplate[] = [
  {
    id: 'tpl-debug-patch',
    title: 'Debug & Safe Patch',
    category: 'code',
    targetMode: 'code',
    recommendedOutputMode: 'code_first',
    language: 'en',
    prompt:
      'Analyze the attached code or error trace. Identify the root cause, explain the fix concisely, and output a minimal safe patch without breaking existing APIs.',
  },
  {
    id: 'tpl-battle-arch',
    title: 'Architecture Trade-off Battle',
    category: 'battle',
    targetMode: 'battle',
    recommendedOutputMode: 'deep_reasoning',
    language: 'en',
    prompt:
      'Compare two architectural approaches for this requirement across latency, security, offline resilience, and maintenance cost. Give a concrete recommendation.',
  },
  {
    id: 'tpl-hinglish-explain',
    title: 'Hinglish Concept Breakdown',
    category: 'multilingual',
    targetMode: 'chat',
    recommendedOutputMode: 'bilingual',
    language: 'hinglish',
    prompt:
      'Is topic ko simple Hinglish mein samjhao with a practical real-world example and 3 action steps:',
  },
  {
    id: 'tpl-image-concept',
    title: 'Product Visual Brief',
    category: 'image',
    targetMode: 'image',
    recommendedOutputMode: 'balanced',
    language: 'en',
    prompt:
      'Clean studio photography composition on matte dark slate, dramatic directional rim light, crisp industrial detail, 16:9 widescreen framing:',
  },
  {
    id: 'tpl-research-sources',
    title: 'Source-Verified Brief',
    category: 'research',
    targetMode: 'research',
    recommendedOutputMode: 'deep_reasoning',
    language: 'en',
    prompt:
      'Summarize verified findings on this topic, highlight conflicting claims, and list explicit citations. If sources are unavailable, state that clearly.',
  },
  {
    id: 'tpl-hindi-draft',
    title: 'हिन्दी प्रोफेशनल ड्राफ्ट',
    category: 'multilingual',
    targetMode: 'chat',
    recommendedOutputMode: 'concise',
    language: 'hi',
    prompt:
      'कृपया इस विषय पर स्पष्ट, विनम्र और संक्षिप्त हिंदी में उत्तर तैयार करें:',
  },
];

export function buildArenaCatalog(
  brain: BrainSettings,
  serverProviders?: Array<{ id: string; label: string; defaultModel: string; isLocal: boolean; configured: boolean }>,
): ArenaModelOption[] {
  const configuredMap = new Map(
    (serverProviders || []).map((p) => [p.id, p]),
  );

  const preferredGeminiModel = (SUPPORTED_GEMINI_MODELS as readonly string[]).includes(
    brain.selectedModels.gemini,
  )
    ? brain.selectedModels.gemini
    : DEFAULT_GEMINI_MODEL;

  const orderedGeminiModels = [
    preferredGeminiModel,
    ...SUPPORTED_GEMINI_MODELS.filter((m) => m !== preferredGeminiModel),
  ];

  const geminiEntries: ArenaModelOption[] = orderedGeminiModels.map((modelName) => ({
    id: `gemini:${modelName}`,
    providerId: 'gemini',
    providerLabel: 'Google Gemini',
    modelName,
    isLocal: false,
    configured: configuredMap.get('gemini')?.configured,
    capabilities: ['text', 'vision', 'code', 'image', 'research'],
  }));

  const base: ArenaModelOption[] = [
    ...geminiEntries,
    {
      id: `chatgpt:${brain.selectedModels.chatgpt || 'gpt-4o-mini'}`,
      providerId: 'chatgpt',
      providerLabel: 'ChatGPT / OpenAI',
      modelName: brain.selectedModels.chatgpt || 'gpt-4o-mini',
      isLocal: false,
      configured: configuredMap.get('chatgpt')?.configured,
      capabilities: ['text', 'vision', 'code', 'image'],
    },
    {
      id: 'claude:claude-sonnet-4-20250514',
      providerId: 'claude',
      providerLabel: 'Anthropic Claude',
      modelName: 'claude-sonnet-4-20250514',
      isLocal: false,
      configured: configuredMap.get('claude')?.configured,
      capabilities: ['text', 'vision', 'code', 'research'],
    },
    {
      id: `grok:${brain.selectedModels.grok || 'grok-2-latest'}`,
      providerId: 'grok',
      providerLabel: 'xAI Grok',
      modelName: brain.selectedModels.grok || 'grok-2-latest',
      isLocal: false,
      configured: configuredMap.get('grok')?.configured,
      capabilities: ['text', 'code', 'research'],
    },
    {
      id: 'deepseek:deepseek-chat',
      providerId: 'deepseek',
      providerLabel: 'DeepSeek',
      modelName: 'deepseek-chat',
      isLocal: false,
      configured: configuredMap.get('deepseek')?.configured,
      capabilities: ['text', 'code'],
    },
    {
      id: `copilot:${brain.selectedModels.copilot || 'copilot-gpt-4'}`,
      providerId: 'copilot',
      providerLabel: 'Microsoft Copilot',
      modelName: brain.selectedModels.copilot || 'copilot-gpt-4',
      isLocal: false,
      configured: configuredMap.get('copilot')?.configured,
      capabilities: ['text', 'code', 'research'],
    },
    {
      id: `ollama:${brain.selectedModels.ollama || 'llama3.2:latest'}`,
      providerId: 'ollama',
      providerLabel: 'Ollama (Local)',
      modelName: brain.selectedModels.ollama || 'llama3.2:latest',
      isLocal: true,
      configured: configuredMap.get('ollama')?.configured,
      capabilities: ['text', 'code'],
    },
    {
      id: 'lmstudio:local-model',
      providerId: 'lmstudio',
      providerLabel: 'LM Studio (Local)',
      modelName: 'local-model',
      isLocal: true,
      configured: configuredMap.get('lmstudio')?.configured,
      capabilities: ['text', 'code'],
    },
    {
      id: `custom:${configuredMap.get('custom')?.defaultModel || 'custom-model'}`,
      providerId: 'custom',
      providerLabel: 'Custom OpenAI Endpoint',
      modelName: configuredMap.get('custom')?.defaultModel || 'custom-model',
      isLocal: false,
      configured: configuredMap.get('custom')?.configured,
      capabilities: ['text', 'code'],
    },
  ];

  return base;
}

const CODE_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'java',
  'kt',
  'kts',
  'go',
  'rs',
  'cpp',
  'c',
  'h',
  'css',
  'scss',
  'html',
  'xml',
  'json',
  'yaml',
  'yml',
  'toml',
  'sql',
  'sh',
  'gradle',
]);

export function classifyAttachmentKind(fileName: string, mimeType: string): ArenaAttachmentKind {
  const mime = (mimeType || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';

  const ext = fileName.includes('.') ? fileName.split('.').pop()?.toLowerCase() || '' : '';
  if (CODE_EXTENSIONS.has(ext)) return 'code';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'heic'].includes(ext)) return 'image';
  if (['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac'].includes(ext)) return 'audio';
  if (['mp4', 'webm', 'mov', 'mkv', 'avi'].includes(ext)) return 'video';

  return 'document';
}

export function isTextReadableFile(fileName: string, mimeType: string): boolean {
  const kind = classifyAttachmentKind(fileName, mimeType);
  if (kind === 'code') return true;
  const mime = (mimeType || '').toLowerCase();
  if (mime.startsWith('text/') || mime === 'application/json' || mime === 'application/xml') {
    return true;
  }
  const ext = fileName.includes('.') ? fileName.split('.').pop()?.toLowerCase() || '' : '';
  return ['txt', 'md', 'markdown', 'csv', 'log', 'env'].includes(ext);
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function validateAttachmentBatch(
  existingCount: number,
  candidates: Array<{ name: string; sizeBytes: number }>,
): { acceptedCount: number; errors: string[] } {
  const errors: string[] = [];
  let slotsLeft = Math.max(0, MAX_COMPOSER_ATTACHMENTS - existingCount);
  let acceptedCount = 0;

  for (const file of candidates) {
    if (file.sizeBytes > MAX_ATTACHMENT_SIZE_BYTES) {
      errors.push(
        `"${file.name}" exceeds the ${formatFileSize(MAX_ATTACHMENT_SIZE_BYTES)} limit.`,
      );
      continue;
    }
    if (slotsLeft <= 0) {
      errors.push(`Maximum ${MAX_COMPOSER_ATTACHMENTS} attachments allowed per prompt.`);
      break;
    }
    slotsLeft -= 1;
    acceptedCount += 1;
  }

  return { acceptedCount, errors };
}

export function toggleArenaModelSelection(
  currentSelected: string[],
  targetModelId: string,
  activeMode: ArenaModeId,
): string[] {
  const exists = currentSelected.includes(targetModelId);

  if (activeMode !== 'battle') {
    // Single-model selection in non-battle studios
    return [targetModelId];
  }

  // Battle mode allows multi-model selection (preserve at least 1 selected, recommend 2+)
  if (exists) {
    if (currentSelected.length <= 1) return currentSelected;
    return currentSelected.filter((id) => id !== targetModelId);
  }

  return [...currentSelected, targetModelId];
}

export function normalizeSelectedModelsForMode(
  currentSelected: string[],
  activeMode: ArenaModeId,
  catalog: ArenaModelOption[],
): string[] {
  const validIds = new Set(catalog.map((m) => m.id));
  const filtered = currentSelected.filter((id) => validIds.has(id));
  const prioritized = [
    ...catalog.filter((m) => m.configured === true),
    ...catalog.filter((m) => m.configured !== true),
  ];

  if (activeMode === 'battle') {
    if (filtered.length >= 2) return filtered;
    const next = [...filtered];
    const selectedProviders = new Set(
      next
        .map((id) => catalog.find((m) => m.id === id)?.providerId)
        .filter((pid): pid is ArenaModelOption['providerId'] => Boolean(pid)),
    );

    for (const model of prioritized) {
      if (!next.includes(model.id) && !selectedProviders.has(model.providerId)) {
        next.push(model.id);
        selectedProviders.add(model.providerId);
      }
      if (next.length >= 2) break;
    }

    if (next.length < 2) {
      for (const model of prioritized) {
        if (!next.includes(model.id)) {
          next.push(model.id);
        }
        if (next.length >= 2) break;
      }
    }
    return next;
  }

  if (filtered.length >= 1) return [filtered[0]];
  return prioritized[0] ? [prioritized[0].id] : [];
}

export function applyPromptTemplate(
  currentPrompt: string,
  template: ArenaPromptTemplate,
): string {
  const trimmed = currentPrompt.trim();
  if (!trimmed) return template.prompt;
  if (trimmed.includes(template.prompt)) return currentPrompt;
  return `${template.prompt}\n\n${trimmed}`;
}

export function filterCatalogForPrivacy(
  catalog: ArenaModelOption[],
  localOnly: boolean,
): ArenaModelOption[] {
  if (!localOnly) return catalog;
  return catalog.filter((m) => m.isLocal);
}
