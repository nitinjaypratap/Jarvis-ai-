import type {
  AiAttachment,
  AiAttachmentKind,
  AiDiscoveryResponse,
  AiProviderId,
  PersonalAiMessage,
  PersonalAiSession,
} from '../types/ai';
import type { AiConversationTurn } from '../lib/aiApi';

export const JARVIS_AI_STORAGE_KEY = 'jarvis_personal_ai_sessions_v2';
export const MAX_SAVED_AI_SESSIONS = 40;

export interface SupportedCodeLanguageMeta {
  id: string;
  label: string;
  extension: string;
  aliases: string[];
}

export const SUPPORTED_CODE_LANGUAGES: SupportedCodeLanguageMeta[] = [
  { id: 'python', label: 'Python', extension: 'py', aliases: ['py', 'python', 'python3'] },
  { id: 'javascript', label: 'JavaScript', extension: 'js', aliases: ['js', 'javascript', 'node'] },
  { id: 'typescript', label: 'TypeScript', extension: 'ts', aliases: ['ts', 'tsx', 'typescript'] },
  { id: 'html', label: 'HTML', extension: 'html', aliases: ['html', 'htm'] },
  { id: 'css', label: 'CSS', extension: 'css', aliases: ['css', 'scss'] },
  { id: 'java', label: 'Java', extension: 'java', aliases: ['java'] },
  { id: 'kotlin', label: 'Kotlin', extension: 'kt', aliases: ['kt', 'kotlin'] },
  { id: 'cpp', label: 'C++', extension: 'cpp', aliases: ['cpp', 'c++', 'cc', 'cxx', 'c'] },
  { id: 'sql', label: 'SQL', extension: 'sql', aliases: ['sql', 'postgres', 'sqlite', 'mysql'] },
  { id: 'json', label: 'JSON', extension: 'json', aliases: ['json'] },
  { id: 'bash', label: 'Shell', extension: 'sh', aliases: ['bash', 'sh', 'zsh', 'shell'] },
];

export function detectCodeLanguageMeta(langRaw: string | undefined): SupportedCodeLanguageMeta {
  const norm = (langRaw || '').trim().toLowerCase();
  const matched = SUPPORTED_CODE_LANGUAGES.find(
    (entry) => entry.id === norm || entry.aliases.includes(norm),
  );
  if (matched) return matched;
  return {
    id: norm || 'plaintext',
    label: norm ? norm.toUpperCase() : 'Code',
    extension: 'txt',
    aliases: [],
  };
}

export function createAiId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function deriveAiChatTitle(prompt: string): string {
  const clean = prompt.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New Conversation';
  return clean.length > 44 ? `${clean.slice(0, 41).trimEnd()}...` : clean;
}

export function createEmptyAiSession(isTemporary = false): PersonalAiSession {
  const now = new Date().toISOString();
  return {
    id: createAiId('jarvis_chat'),
    title: isTemporary ? 'Temporary Chat' : 'New Conversation',
    isTemporary,
    createdAt: now,
    updatedAt: now,
    activeLeafId: null,
    messages: [],
  };
}

export function renameAiSession(
  sessions: PersonalAiSession[],
  sessionId: string,
  newTitle: string,
): PersonalAiSession[] {
  const trimmed = newTitle.trim();
  if (!trimmed) return sessions;
  return sessions.map((s) =>
    s.id === sessionId ? { ...s, title: trimmed.slice(0, 80), updatedAt: new Date().toISOString() } : s,
  );
}

export function deleteAiSession(
  sessions: PersonalAiSession[],
  sessionId: string,
): PersonalAiSession[] {
  return sessions.filter((s) => s.id !== sessionId);
}

export function searchAiSessions(
  sessions: PersonalAiSession[],
  query: string,
): PersonalAiSession[] {
  const q = query.trim().toLowerCase();
  if (!q) return sessions;
  return sessions.filter((session) => {
    if (session.title.toLowerCase().includes(q)) return true;
    return session.messages.some((m) => m.content.toLowerCase().includes(q));
  });
}

export function getActiveAiBranchThread(
  messages: PersonalAiMessage[],
  activeLeafId: string | null,
): PersonalAiMessage[] {
  if (messages.length === 0) return [];
  const byId = new Map(messages.map((m) => [m.id, m]));
  let cursor: PersonalAiMessage | undefined = activeLeafId
    ? byId.get(activeLeafId)
    : messages[messages.length - 1];

  if (!cursor) {
    cursor = messages[messages.length - 1];
  }

  const visited = new Set<string>();
  const reversed: PersonalAiMessage[] = [];
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    reversed.push(cursor);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }

  return reversed.reverse();
}

export function getAiSiblingBranchInfo(
  messages: PersonalAiMessage[],
  targetMessageId: string,
): { siblings: PersonalAiMessage[]; index: number; total: number } {
  const target = messages.find((m) => m.id === targetMessageId);
  if (!target) return { siblings: [], index: 0, total: 0 };

  const siblings = messages.filter(
    (m) => (m.parentId ?? null) === (target.parentId ?? null) && m.role === target.role,
  );
  const index = Math.max(0, siblings.findIndex((s) => s.id === target.id));
  return {
    siblings,
    index,
    total: siblings.length,
  };
}

export function findDeepestAiLeaf(
  messages: PersonalAiMessage[],
  branchMessageId: string,
): string {
  const childrenByParent = new Map<string, PersonalAiMessage[]>();
  for (const msg of messages) {
    if (!msg.parentId) continue;
    const list = childrenByParent.get(msg.parentId) || [];
    list.push(msg);
    childrenByParent.set(msg.parentId, list);
  }

  let currentId = branchMessageId;
  const visited = new Set<string>([currentId]);
  while (true) {
    const children = childrenByParent.get(currentId);
    if (!children || children.length === 0) break;
    const next = children[children.length - 1];
    if (visited.has(next.id)) break;
    visited.add(next.id);
    currentId = next.id;
  }
  return currentId;
}

/**
 * Compacts long conversations cleanly: keeps the latest turns verbatim and
 * compresses older messages into a concise rolling summary so long sessions
 * stay coherent without overflowing token limits.
 */
export function buildContextWindowHistory(
  priorThread: PersonalAiMessage[],
  existingSummary = '',
  maxRecentTurns = 10,
  maxTotalChars = 16_000,
): { history: AiConversationTurn[]; compactedSummary: string } {
  const usable = priorThread.filter(
    (m) => m.content.trim().length > 0 && m.status !== 'error',
  );
  if (usable.length === 0) {
    return { history: [], compactedSummary: existingSummary };
  }

  const recentStart = Math.max(0, usable.length - maxRecentTurns);
  const older = usable.slice(0, recentStart);
  const recent = usable.slice(recentStart);

  let summary = existingSummary.trim();
  if (older.length > 0) {
    const olderBullets = older
      .slice(-10)
      .map((m) => `${m.role === 'user' ? 'User' : 'JARVIS'}: ${m.content.replace(/\s+/g, ' ').slice(0, 140)}`)
      .join(' | ');
    summary = summary ? `${summary.slice(0, 700)} | Earlier: ${olderBullets}` : `Earlier in chat: ${olderBullets}`;
  }

  let usedChars = summary.length;
  const keptReversed: AiConversationTurn[] = [];
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const msg = recent[i];
    const cleanText = msg.content.slice(0, 3200);
    if (usedChars + cleanText.length > maxTotalChars && keptReversed.length >= 2) {
      break;
    }
    usedChars += cleanText.length;
    keptReversed.push({ role: msg.role, content: cleanText });
  }

  return {
    history: keptReversed.reverse(),
    compactedSummary: summary.slice(0, 1800),
  };
}

export function classifyAttachmentFile(file: { name: string; type: string }): AiAttachmentKind {
  const mime = (file.type || '').toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(ext)) {
    return 'image';
  }
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'ogg'].includes(ext)) {
    return 'audio';
  }
  if (mime.startsWith('video/') || ['mp4', 'mov', 'webm'].includes(ext)) {
    return 'video';
  }
  if (['py', 'js', 'jsx', 'ts', 'tsx', 'html', 'css', 'java', 'kt', 'cpp', 'c', 'h', 'sql', 'json', 'sh', 'yaml', 'yml'].includes(ext)) {
    return 'code';
  }
  return 'document';
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function readAttachmentFile(
  file: File,
  source: AiAttachment['source'] = 'picker',
): Promise<AiAttachment> {
  const kind = classifyAttachmentFile(file);
  const base: AiAttachment = {
    id: createAiId('att'),
    name: file.name,
    mimeType: file.type || (kind === 'image' ? 'image/png' : 'text/plain'),
    sizeBytes: file.size,
    kind,
    source,
    addedAt: new Date().toISOString(),
  };

  if (kind === 'image') {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read image file'));
      reader.readAsDataURL(file);
    });
    const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    return {
      ...base,
      previewUrl: dataUrl,
      base64Data,
    };
  }

  if (kind === 'code' || kind === 'document') {
    try {
      const text = await file.text();
      return {
        ...base,
        textPreview: text.slice(0, 12_000),
      };
    } catch {
      return base;
    }
  }

  return base;
}

export function downloadCodeFile(code: string, langRaw?: string, customFilename?: string): string {
  const meta = detectCodeLanguageMeta(langRaw);
  const filename = customFilename || `jarvis-snippet.${meta.extension}`;
  if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return filename;
}

function stripHeavyAttachmentFields(att: AiAttachment): AiAttachment {
  return {
    ...att,
    base64Data: undefined,
    previewUrl: att.previewUrl?.startsWith('blob:') ? undefined : att.previewUrl,
  };
}

export function sanitizeAiSessionsForStorage(sessions: PersonalAiSession[]): PersonalAiSession[] {
  return sessions
    .filter((s) => !s.isTemporary && s.messages.length > 0)
    .slice(0, MAX_SAVED_AI_SESSIONS)
    .map((s) => ({
      ...s,
      messages: s.messages.map((m) => ({
        ...m,
        status: m.status === 'streaming' ? 'stopped' : m.status,
        attachments: m.attachments?.map(stripHeavyAttachmentFields),
        voiceMood: m.voiceMood
          ? {
              ...m.voiceMood,
              audioUrl: m.voiceMood.audioUrl?.startsWith('blob:') ? undefined : m.voiceMood.audioUrl,
            }
          : undefined,
        clipMeta: m.clipMeta
          ? {
              ...m.clipMeta,
              videoUrl: m.clipMeta.videoUrl?.startsWith('blob:') ? undefined : m.clipMeta.videoUrl,
              posterBase64: undefined,
            }
          : undefined,
      })),
    }));
}

export function loadPersistedAiSessions(): PersonalAiSession[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(JARVIS_AI_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PersonalAiSession =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as PersonalAiSession).id === 'string' &&
            Array.isArray((item as PersonalAiSession).messages),
        ),
    );
  } catch {
    return [];
  }
}

export function savePersistedAiSessions(sessions: PersonalAiSession[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const sanitized = sanitizeAiSessionsForStorage(sessions);
    window.localStorage.setItem(JARVIS_AI_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
}

export interface ModelSelectorOption {
  providerId: AiProviderId;
  modelId: string;
  label: string;
}

export function hasAnyConnectedLocalAi(discovery: AiDiscoveryResponse | null): boolean {
  return Boolean(
    discovery?.local.ollamaReachable ||
      discovery?.local.lmStudioReachable ||
      discovery?.local.localAiReachable,
  );
}

export const PC_ONLY_LOCAL_WARNING = 'Requires PC server — not for phone';

export function buildModelSelectorOptions(
  discovery: AiDiscoveryResponse | null,
): ModelSelectorOption[] {
  const defaultLocalModel = discovery?.local.defaultLocalModel || 'llama3';
  const items: ModelSelectorOption[] = [];
  const seen = new Set<string>();
  const pushUnique = (entry: ModelSelectorOption) => {
    const key = `${entry.providerId}::${entry.modelId}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push(entry);
  };

  const geminiModels = discovery?.gemini.models ?? [
    {
      id: 'gemini-4-hydrogen',
      displayName: 'Gemini 4 Hydrogen (Free Tier)',
      providerId: 'gemini' as const,
      isFreeTier: true,
      supportsVision: true,
      supportsCode: true,
    },
    {
      id: 'gemini-3.5-flash-lite',
      displayName: 'Gemini 3.5 Flash Lite (Free Tier)',
      providerId: 'gemini' as const,
      isFreeTier: true,
      supportsVision: true,
      supportsCode: true,
    },
    {
      id: 'gemini-helium',
      displayName: 'Gemini Helium (Free Tier)',
      providerId: 'gemini' as const,
      isFreeTier: true,
      supportsVision: true,
      supportsCode: true,
    },
    {
      id: 'gemini-2.5-flash',
      displayName: 'Gemini 2.5 Flash',
      providerId: 'gemini' as const,
      isFreeTier: true,
      supportsVision: true,
      supportsCode: true,
    },
    {
      id: 'gemini-2.5-flash-lite',
      displayName: 'Gemini 2.5 Flash Lite',
      providerId: 'gemini' as const,
      isFreeTier: true,
      supportsVision: true,
      supportsCode: true,
    },
    {
      id: 'gemini-flash-latest',
      displayName: 'Gemini Flash Latest',
      providerId: 'gemini' as const,
      isFreeTier: true,
      supportsVision: true,
      supportsCode: true,
    },
  ];
  for (const m of geminiModels) {
    pushUnique({
      providerId: 'gemini',
      modelId: m.id,
      label: `Gemini Free · ${m.id}`,
    });
  }

  // Only include Ollama / LM Studio / Local AI when genuinely connected
  if (!hasAnyConnectedLocalAi(discovery)) {
    return items;
  }

  const localModels = discovery?.local.models ?? [];
  for (const localModel of localModels) {
    if (localModel.providerId === 'ollama' && !discovery?.local.ollamaReachable) continue;
    if (localModel.providerId === 'lmstudio' && !discovery?.local.lmStudioReachable) continue;
    if (localModel.providerId === 'custom' && !discovery?.local.localAiReachable) continue;

    const prefix =
      localModel.providerId === 'ollama'
        ? 'Ollama'
        : localModel.providerId === 'lmstudio'
          ? 'LM Studio'
          : 'Local AI';
    pushUnique({
      providerId: localModel.providerId,
      modelId: localModel.id,
      label:
        localModel.providerId === 'custom'
          ? `Local AI (${localModel.id}) — ${PC_ONLY_LOCAL_WARNING}`
          : `${prefix} · ${localModel.id} — ${PC_ONLY_LOCAL_WARNING}`,
    });
  }

  if (
    discovery?.local.localAiReachable &&
    !items.some((i) => i.providerId === 'custom')
  ) {
    pushUnique({
      providerId: 'custom',
      modelId: defaultLocalModel,
      label: `Local AI (${defaultLocalModel}) — ${PC_ONLY_LOCAL_WARNING}`,
    });
  }

  return items;
}

export function resolveLocalSwitchTarget(discovery: AiDiscoveryResponse | null): {
  providerId: AiProviderId;
  modelId: string;
} | null {
  if (!hasAnyConnectedLocalAi(discovery)) {
    return null;
  }
  const reachableModels = (discovery?.local.models ?? []).filter((m) => {
    if (m.providerId === 'ollama') return Boolean(discovery?.local.ollamaReachable);
    if (m.providerId === 'lmstudio') return Boolean(discovery?.local.lmStudioReachable);
    if (m.providerId === 'custom') return Boolean(discovery?.local.localAiReachable);
    return false;
  });
  const liveLocal = reachableModels[0];
  if (liveLocal) {
    return {
      providerId: liveLocal.providerId,
      modelId: liveLocal.id,
    };
  }
  if (discovery?.local.ollamaReachable) {
    return { providerId: 'ollama', modelId: discovery.local.defaultLocalModel || 'llama3' };
  }
  if (discovery?.local.lmStudioReachable) {
    return { providerId: 'lmstudio', modelId: 'local-model' };
  }
  if (discovery?.local.localAiReachable) {
    return { providerId: 'custom', modelId: discovery.local.defaultLocalModel || 'llama3' };
  }
  return null;
}
