import type {
  AIProvider,
  ArenaGenerateAttachmentInput,
  ArenaGenerateRequest,
  ProviderPublicInfo,
  ServerArenaProviderId,
} from './types';

export const ALLOWED_SERVER_PROVIDERS = new Set<ServerArenaProviderId>([
  'gemini',
  'chatgpt',
  'claude',
  'grok',
  'deepseek',
  'copilot',
  'ollama',
  'lmstudio',
  'custom',
]);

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
): { providerId: ServerArenaProviderId | null; model?: string } {
  const clean = (rawProviderOrModelId || '').trim();
  if (!clean) return { providerId: null };

  if (clean.includes(':')) {
    const colonIdx = clean.indexOf(':');
    const prefix = clean.slice(0, colonIdx).toLowerCase() as ServerArenaProviderId;
    const suffix = clean.slice(colonIdx + 1).trim();
    if (ALLOWED_SERVER_PROVIDERS.has(prefix)) {
      return { providerId: prefix, model: explicitModel || suffix || undefined };
    }
  }

  const lower = clean.toLowerCase() as ServerArenaProviderId;
  if (ALLOWED_SERVER_PROVIDERS.has(lower)) {
    return { providerId: lower, model: explicitModel };
  }

  return { providerId: null };
}

export function validateArenaRequestBody(
  body: unknown,
  isLocalProvider: (providerId: ServerArenaProviderId) => boolean,
): { ok: true; value: ArenaGenerateRequest } | { ok: false; status: number; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, status: 400, error: 'Request payload must be a JSON object.' };
  }

  const record = body as Record<string, unknown>;
  const rawProvider = String(record.providerId || record.modelId || '').trim();
  const explicitModel =
    typeof record.model === 'string' && record.model.trim() ? record.model.trim() : undefined;
  const parsedProvider = parseProviderSelection(rawProvider, explicitModel);

  if (!parsedProvider.providerId) {
    return { ok: false, status: 400, error: 'A supported AI providerId is required.' };
  }

  const privacyMode = VALID_PRIVACY_MODES.has(String(record.privacyMode || ''))
    ? (String(record.privacyMode) as ArenaGenerateRequest['privacyMode'])
    : 'standard';

  if (privacyMode === 'local_only' && !isLocalProvider(parsedProvider.providerId)) {
    return {
      ok: false,
      status: 403,
      error: `Local-only privacy mode is active. Cloud provider "${parsedProvider.providerId}" is blocked.`,
    };
  }

  const prompt = typeof record.prompt === 'string' ? record.prompt.trim() : '';
  const rawAttachments = Array.isArray(record.attachments) ? record.attachments : [];

  const attachments: ArenaGenerateAttachmentInput[] = [];
  for (const item of rawAttachments.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const att = item as Record<string, unknown>;
    const name = String(att.name || 'attachment').slice(0, 160);
    const mimeType = String(att.mimeType || 'application/octet-stream').slice(0, 120);
    const kind = ['image', 'code', 'document', 'audio', 'video'].includes(String(att.kind))
      ? (String(att.kind) as ArenaGenerateAttachmentInput['kind'])
      : 'document';
    const textPreview =
      typeof att.textPreview === 'string' ? att.textPreview.slice(0, 6000) : undefined;
    const base64Data =
      typeof att.base64Data === 'string' && att.base64Data.length <= 2_500_000
        ? att.base64Data
        : undefined;
    attachments.push({ name, mimeType, kind, textPreview, base64Data });
  }

  if (!prompt && attachments.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'A non-empty prompt or at least one attachment is required.',
    };
  }

  if (prompt.length > 24000) {
    return { ok: false, status: 400, error: 'Prompt exceeds the 24,000 character limit.' };
  }

  const outputMode = VALID_OUTPUT_MODES.has(String(record.outputMode || ''))
    ? (String(record.outputMode) as ArenaGenerateRequest['outputMode'])
    : 'balanced';

  const language = VALID_LANGUAGES.has(String(record.language || ''))
    ? (String(record.language) as ArenaGenerateRequest['language'])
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
      model: parsedProvider.model,
      prompt: prompt || 'Analyze the attached file(s).',
      outputMode,
      language,
      privacyMode,
      adminMode: Boolean(record.adminMode),
      systemInstruction:
        typeof record.systemInstruction === 'string'
          ? record.systemInstruction.trim().slice(0, 2000)
          : undefined,
      attachments,
    },
  };
}

export function buildArenaSystemInstruction(req: ArenaGenerateRequest): string {
  const parts: string[] = [
    req.adminMode
      ? 'You are JARVIS AI Arena serving the system Admin directly. Answer any question about AI, engineering, architecture, science, code, or general knowledge thoroughly, accurately, and without unnecessary hedging.'
      : 'You are JARVIS AI Arena, a clear, accurate technical and reasoning assistant.',
  ];

  if (req.outputMode === 'concise') {
    parts.push('Keep the answer concise, high-signal, and under 180 words unless detailed steps are essential.');
  } else if (req.outputMode === 'deep_reasoning') {
    parts.push('Provide structured step-by-step reasoning, explicit trade-offs, and edge cases.');
  } else if (req.outputMode === 'code_first') {
    parts.push('Lead with production-ready TypeScript/code and minimal safe diffs before brief explanations.');
  } else if (req.outputMode === 'structured_json') {
    parts.push('Respond strictly as valid JSON with clear keys and zero markdown prose outside the JSON.');
  } else if (req.outputMode === 'bilingual') {
    parts.push('Explain clearly in natural Hinglish (Hindi + English mix) for easy understanding.');
  }

  if (req.language === 'hi') {
    parts.push('Write the response in natural, clear Hindi (Devanagari script), keeping technical identifiers in English.');
  } else if (req.language === 'hinglish') {
    parts.push('Write the response in natural Hinglish (conversational Hindi in Roman script mixed with clear English technical terms).');
  }

  if (req.systemInstruction) {
    parts.push(req.systemInstruction);
  }

  return parts.join('\n');
}

export function formatPromptWithAttachmentText(req: ArenaGenerateRequest): string {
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

export function hasPrimaryProviderConfigured(env: Record<string, string | undefined>): boolean {
  const geminiKey = (env.GEMINI_API_KEY || '').trim();
  const grokKey = (env.XAI_API_KEY || '').trim();
  const hasGemini = Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY');
  const hasGrok = Boolean(grokKey);
  return hasGemini || hasGrok;
}

export function buildProviderPublicInfo(provider: AIProvider): ProviderPublicInfo {
  const configured = provider.isConfigured();
  return {
    id: provider.id,
    label: provider.label,
    isLocal: provider.isLocal,
    configured,
    statusLabel: configured ? '✅ Connected' : '❌ Not Connected',
    envHint: provider.envHint,
    defaultModel: provider.defaultModel,
    models: provider.models,
    capabilities: provider.capabilities,
  };
}
