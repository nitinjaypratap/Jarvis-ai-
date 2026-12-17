import type {
  AIProvider,
  AiConversationTurn,
  AiGenerateAttachmentInput,
  AiGenerateRequest,
  ProviderPublicInfo,
  ServerAiProviderId,
} from './types';

export const ALLOWED_SERVER_PROVIDERS = new Set<ServerAiProviderId>([
  'gemini',
  'ollama',
  'lmstudio',
  'custom',
]);

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

export const BASELINE_FREE_GEMINI_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
] as const;

export const PAID_ONLY_GEMINI_MODELS = new Set([
  'gemini-4-carbon',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-3-pro-image',
  'gemini-nano-banana-3',
  'gemini-3.1-flash-lite-image',
  'gemini-omni-1.2-flash',
  'genie-4',
]);

export function isPaidGeminiModel(modelName: string): boolean {
  const clean = (modelName || '').trim().toLowerCase().replace(/^models\//i, '');
  if (!clean) return false;
  if (PAID_ONLY_GEMINI_MODELS.has(clean)) return true;
  if (
    clean.includes('carbon') ||
    clean.includes('neon') ||
    clean.includes('argon') ||
    clean.includes('nano-banana') ||
    clean.includes('genie-') ||
    clean.includes('lyria-') ||
    clean.includes('imagen-') ||
    clean.includes('veo-') ||
    clean.endsWith('-image') ||
    clean.includes('-omni-') ||
    /\bpro\b/.test(clean.replace(/-/g, ' '))
  ) {
    return true;
  }
  return false;
}

export function isFreeTierGeminiTextModel(modelName: string): boolean {
  const clean = (modelName || '').trim().toLowerCase().replace(/^models\//i, '');
  if (!clean || !clean.startsWith('gemini-')) return false;
  if (isPaidGeminiModel(clean)) return false;
  if (
    clean.includes('embedding') ||
    clean.includes('aqa') ||
    clean.includes('bisect') ||
    clean.includes('tts') ||
    clean.includes('audio-only')
  ) {
    return false;
  }
  return true;
}

export function resolveGeminiModel(
  requested?: string,
  discoveredModels?: Set<string>,
): { ok: true; model: string } | { ok: false; isPaid?: boolean; error: string } {
  const cleaned = (requested || '').trim().replace(/^models\//i, '');
  if (!cleaned) {
    return { ok: true, model: DEFAULT_GEMINI_MODEL };
  }
  if (isPaidGeminiModel(cleaned)) {
    return {
      ok: false,
      isPaid: true,
      error: `Model "${cleaned}" requires a paid plan. Zero-budget free-tier mode is active. Try ${DEFAULT_GEMINI_MODEL}.`,
    };
  }
  if (
    (BASELINE_FREE_GEMINI_MODELS as readonly string[]).includes(cleaned) ||
    discoveredModels?.has(cleaned) ||
    isFreeTierGeminiTextModel(cleaned)
  ) {
    return { ok: true, model: cleaned };
  }
  return {
    ok: false,
    error: `Model not available. Try ${DEFAULT_GEMINI_MODEL}.`,
  };
}

const VALID_OUTPUT_MODES = new Set([
  'balanced',
  'concise',
  'deep_reasoning',
  'code_first',
  'structured_json',
  'bilingual',
]);

const VALID_LANGUAGES = new Set(['en', 'hi', 'hinglish']);
const VALID_PRIVACY_MODES = new Set(['standard', 'ask_before_cloud', 'local_only']);

export function parseProviderSelection(
  rawProviderOrModelId: string,
  explicitModel?: string,
): { providerId: ServerAiProviderId | null; model?: string } {
  const clean = (rawProviderOrModelId || '').trim();
  if (!clean) return { providerId: null };

  if (clean.includes(':')) {
    const colonIdx = clean.indexOf(':');
    const prefix = clean.slice(0, colonIdx).toLowerCase() as ServerAiProviderId;
    const suffix = clean.slice(colonIdx + 1).trim();
    if (ALLOWED_SERVER_PROVIDERS.has(prefix)) {
      return { providerId: prefix, model: explicitModel || suffix || undefined };
    }
  }

  const lower = clean.toLowerCase() as ServerAiProviderId;
  if (ALLOWED_SERVER_PROVIDERS.has(lower)) {
    return { providerId: lower, model: explicitModel };
  }

  return { providerId: null };
}

export function validateAiRequestBody(
  body: unknown,
  isLocalProvider: (providerId: ServerAiProviderId) => boolean,
  discoveredGeminiModels?: Set<string>,
): { ok: true; value: AiGenerateRequest } | { ok: false; status: number; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, status: 400, error: 'Request payload must be a JSON object.' };
  }

  const record = body as Record<string, unknown>;
  const rawProvider = String(record.providerId || record.modelId || '').trim();
  const explicitModel =
    typeof record.model === 'string' && record.model.trim() ? record.model.trim() : undefined;
  const parsedProvider = parseProviderSelection(rawProvider, explicitModel);

  if (!parsedProvider.providerId) {
    return {
      ok: false,
      status: 400,
      error: 'Only zero-budget free-tier Gemini or local AI providers (Ollama, LM Studio, local endpoint) are supported.',
    };
  }

  let validatedModel = parsedProvider.model;
  if (parsedProvider.providerId === 'gemini') {
    const geminiCheck = resolveGeminiModel(parsedProvider.model, discoveredGeminiModels);
    if (geminiCheck.ok === false) {
      return {
        ok: false,
        status: geminiCheck.isPaid ? 403 : 400,
        error: geminiCheck.error,
      };
    }
    validatedModel = geminiCheck.model;
  }

  const privacyMode = VALID_PRIVACY_MODES.has(String(record.privacyMode || ''))
    ? (String(record.privacyMode) as AiGenerateRequest['privacyMode'])
    : 'standard';

  if (privacyMode === 'local_only' && !isLocalProvider(parsedProvider.providerId)) {
    return {
      ok: false,
      status: 403,
      error: `Offline/Local-only mode is active. Switch to Local AI (Ollama or LM Studio) or disable Offline Mode.`,
    };
  }

  const prompt = typeof record.prompt === 'string' ? record.prompt.trim() : '';
  const rawAttachments = Array.isArray(record.attachments) ? record.attachments : [];

  const attachments: AiGenerateAttachmentInput[] = [];
  for (const item of rawAttachments.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const att = item as Record<string, unknown>;
    const name = String(att.name || 'attachment').slice(0, 160);
    const mimeType = String(att.mimeType || 'application/octet-stream').slice(0, 120);
    const kind = ['image', 'code', 'document', 'audio', 'video'].includes(String(att.kind))
      ? (String(att.kind) as AiGenerateAttachmentInput['kind'])
      : 'document';
    const textPreview =
      typeof att.textPreview === 'string' ? att.textPreview.slice(0, 12000) : undefined;
    const base64Data =
      typeof att.base64Data === 'string' && att.base64Data.length <= 3_500_000
        ? att.base64Data
        : undefined;
    attachments.push({ name, mimeType, kind, textPreview, base64Data });
  }

  if (!prompt && attachments.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'Please enter a message or attach a file.',
    };
  }

  if (prompt.length > 24000) {
    return { ok: false, status: 400, error: 'Prompt exceeds the 24,000 character limit.' };
  }

  const rawHistory = Array.isArray(record.conversationHistory) ? record.conversationHistory : [];
  const conversationHistory: AiConversationTurn[] = [];
  for (const item of rawHistory.slice(-20)) {
    if (!item || typeof item !== 'object') continue;
    const turn = item as Record<string, unknown>;
    const role = turn.role === 'assistant' ? 'assistant' : turn.role === 'user' ? 'user' : null;
    const content = typeof turn.content === 'string' ? turn.content.trim().slice(0, 8000) : '';
    if (role && content) {
      conversationHistory.push({ role, content });
    }
  }

  const outputMode = VALID_OUTPUT_MODES.has(String(record.outputMode || ''))
    ? (String(record.outputMode) as AiGenerateRequest['outputMode'])
    : 'balanced';

  const language = VALID_LANGUAGES.has(String(record.language || ''))
    ? (String(record.language) as AiGenerateRequest['language'])
    : 'en';

  const requestId =
    typeof record.requestId === 'string' && /^[a-zA-Z0-9_-]{4,80}$/.test(record.requestId)
      ? record.requestId
      : `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  return {
    ok: true,
    value: {
      requestId,
      providerId: parsedProvider.providerId,
      model: validatedModel,
      prompt: prompt || 'Analyze the attached image or document.',
      conversationHistory,
      memoryContext:
        typeof record.memoryContext === 'string'
          ? record.memoryContext.trim().slice(0, 2500)
          : undefined,
      outputMode,
      language,
      privacyMode,
      systemInstruction:
        typeof record.systemInstruction === 'string'
          ? record.systemInstruction.trim().slice(0, 2000)
          : undefined,
      attachments,
    },
  };
}

export function buildPersonalAiSystemInstruction(req: AiGenerateRequest): string {
  const parts: string[] = [
    'You are JARVIS, a helpful, intelligent, friendly, professional, proactive, and context-aware Personal AI Assistant.',
    'You fluently understand English, Hindi (Devanagari), and Hinglish (Hindi + English mix in Roman script). Reply naturally in the same language and tone the user uses.',
    'Help with coding (Python, JavaScript, TypeScript, HTML, CSS, Java, Kotlin, C++, SQL — generate, explain, debug, refactor, convert, and scaffold project files cleanly in markdown code blocks), research, image/screenshot/diagram analysis, notes, tasks, and everyday productivity.',
    'Never claim to have executed a device action, alarm, reminder, or system operation yourself unless a local JARVIS tool confirms execution. Never fabricate images, search results, or system statuses.',
    'Do not instruct the user to run dangerous or destructive code without an explicit warning and confirmation request.',
  ];

  if (req.memoryContext) {
    parts.push(`Personal Memory Context (user-approved facts & preferences):\n${req.memoryContext}`);
  }

  if (req.outputMode === 'concise') {
    parts.push('Keep the response concise and high-signal.');
  } else if (req.outputMode === 'deep_reasoning') {
    parts.push('Provide structured step-by-step analysis, trade-offs, and edge cases.');
  } else if (req.outputMode === 'code_first') {
    parts.push('Lead with clean, runnable code blocks with clear language tags before brief explanations.');
  } else if (req.outputMode === 'structured_json') {
    parts.push('Respond strictly as valid JSON.');
  } else if (req.outputMode === 'bilingual') {
    parts.push('Respond in natural Hinglish (Hindi + English mix) for clarity.');
  }

  if (req.language === 'hi') {
    parts.push('Prefer natural Hindi (Devanagari script) while keeping code and technical identifiers in English.');
  } else if (req.language === 'hinglish') {
    parts.push('Prefer natural Hinglish (conversational Hindi in Roman script mixed with English technical terms).');
  }

  if (req.systemInstruction) {
    parts.push(req.systemInstruction);
  }

  return parts.join('\n\n');
}

export function formatPromptWithAttachmentText(req: AiGenerateRequest): string {
  const textAttachments = (req.attachments || [])
    .filter((att) => att.textPreview && att.textPreview.trim().length > 0)
    .map(
      (att) =>
        `--- Attached ${att.kind}: ${att.name} (${att.mimeType}) ---\n${att.textPreview}`,
    );

  const nonTextNotes = (req.attachments || [])
    .filter((att) => !att.textPreview && !att.base64Data)
    .map((att) => `[Attached ${att.kind}: ${att.name} (${att.mimeType})]`);

  return [req.prompt, ...nonTextNotes, ...textAttachments].filter(Boolean).join('\n\n');
}

export function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Provider request failed.');
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]')
    .replace(/sk-[0-9A-Za-z_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/xai-[0-9A-Za-z_-]{12,}/g, '[REDACTED_KEY]')
    .slice(0, 400);
}

export function isQuotaExhaustedError(err: unknown): boolean {
  const lower = sanitizeErrorMessage(err).toLowerCase();
  return (
    lower.includes('free ai limit reached') ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  );
}

export function formatGeminiUserError(err: unknown): string {
  const clean = sanitizeErrorMessage(err);
  const lower = clean.toLowerCase();

  if (isQuotaExhaustedError(err)) {
    return 'Free AI limit reached.';
  }
  if (lower.includes('requires a paid plan') || lower.includes('paid-only')) {
    return clean;
  }
  if (lower.includes('model not available')) {
    return `Model not available. Try ${DEFAULT_GEMINI_MODEL}.`;
  }
  if (
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('unauthenticated') ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('access_token_type_unsupported') ||
    lower.includes('gemini_api_key is missing') ||
    lower.includes('gemini_api_key is not configured') ||
    lower.includes('gemini api key missing')
  ) {
    return 'Gemini API Key missing or invalid. Configure GEMINI_API_KEY on the server or switch to Local AI.';
  }
  if (
    lower.includes('404') ||
    lower.includes('not_found') ||
    lower.includes('is not found for api version')
  ) {
    return `Model not available. Try ${DEFAULT_GEMINI_MODEL}.`;
  }
  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('overloaded')) {
    return 'Gemini free tier is temporarily busy (503). Please retry or switch to Local AI.';
  }
  if (
    lower.includes('fetch failed') ||
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('etimedout') ||
    lower.includes('econnreset') ||
    lower.includes('network') ||
    lower.includes('socket')
  ) {
    return 'Network error contacting Gemini API. Check your internet connection or switch to Local AI.';
  }
  return clean;
}

export function hasPrimaryProviderConfigured(env: Record<string, string | undefined>): boolean {
  const geminiKey = (env.GEMINI_API_KEY || '').trim();
  return Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY');
}

export function buildProviderPublicInfo(provider: AIProvider): ProviderPublicInfo {
  const configured = provider.isConfigured();
  return {
    id: provider.id,
    label: provider.label,
    isLocal: provider.isLocal,
    configured,
    statusLabel: configured ? 'Configured' : 'Not Configured',
    envHint: provider.envHint,
    defaultModel: provider.defaultModel,
    models: provider.models,
    capabilities: provider.capabilities,
  };
}
