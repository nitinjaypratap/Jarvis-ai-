import type {
  ArenaAttachment,
  ArenaChatMessage,
  ArenaChatSession,
} from '../types/arena';

export const ARENA_CHAT_STORAGE_KEY = 'jarvis_arena_chat_sessions_v1';
export const MAX_SAVED_CHAT_SESSIONS = 30;

export function createChatId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function deriveChatTitle(prompt: string): string {
  const clean = prompt.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New AI Chat';
  return clean.length > 46 ? `${clean.slice(0, 43).trimEnd()}...` : clean;
}

export function createEmptyChatSession(isTemporary = false): ArenaChatSession {
  const now = new Date().toISOString();
  return {
    id: createChatId('chat'),
    title: isTemporary ? 'Temporary Chat' : 'New AI Chat',
    isTemporary,
    createdAt: now,
    updatedAt: now,
    activeLeafId: null,
    messages: [],
  };
}

/**
 * Walks backwards from activeLeafId via parentId to reconstruct the active
 * conversation branch from root to leaf.
 */
export function getActiveBranchThread(
  messages: ArenaChatMessage[],
  activeLeafId: string | null,
): ArenaChatMessage[] {
  if (messages.length === 0) return [];
  const byId = new Map(messages.map((m) => [m.id, m]));
  let cursor: ArenaChatMessage | undefined = activeLeafId
    ? byId.get(activeLeafId)
    : messages[messages.length - 1];

  if (!cursor) {
    cursor = messages[messages.length - 1];
  }

  const visited = new Set<string>();
  const reversed: ArenaChatMessage[] = [];
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    reversed.push(cursor);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }

  return reversed.reverse();
}

/**
 * Returns sibling messages sharing the same parentId and role, plus the
 * 0-based index of targetMessageId within that sibling group.
 */
export function getSiblingBranchInfo(
  messages: ArenaChatMessage[],
  targetMessageId: string,
): { siblings: ArenaChatMessage[]; index: number; total: number } {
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

/**
 * Finds the latest leaf descendant beneath a selected branch message so switching
 * branches opens the deepest reply in that branch.
 */
export function findDeepestLeafForBranch(
  messages: ArenaChatMessage[],
  branchMessageId: string,
): string {
  const childrenByParent = new Map<string, ArenaChatMessage[]>();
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
 * Builds a bounded multi-turn context string for the active branch while
 * keeping the total prompt compact enough for backend validation.
 */
export function buildMultiTurnPrompt(
  priorThread: ArenaChatMessage[],
  currentPrompt: string,
): string {
  const usable = priorThread
    .filter((m) => m.content.trim().length > 0 && m.status !== 'error')
    .slice(-8);

  if (usable.length === 0) return currentPrompt;

  const historyText = usable
    .map((m) => {
      const tag = m.role === 'user' ? 'User' : `Assistant (${m.modelUsed || m.providerId || 'AI'})`;
      const snippet = m.content.length > 1400 ? `${m.content.slice(0, 1400)}...` : m.content;
      return `${tag}: ${snippet}`;
    })
    .join('\n\n');

  const combined = `Conversation History (Active Branch):\n${historyText}\n\nCurrent User Prompt:\n${currentPrompt}`;
  return combined.length > 20000 ? currentPrompt : combined;
}

function stripHeavyAttachmentFields(att: ArenaAttachment): ArenaAttachment {
  return {
    ...att,
    base64Data: undefined,
    previewUrl: att.previewUrl?.startsWith('blob:') ? undefined : att.previewUrl,
  };
}

export function sanitizeSessionsForStorage(sessions: ArenaChatSession[]): ArenaChatSession[] {
  return sessions
    .filter((s) => !s.isTemporary && s.messages.length > 0)
    .slice(0, MAX_SAVED_CHAT_SESSIONS)
    .map((s) => ({
      ...s,
      messages: s.messages.map((m) => ({
        ...m,
        status: m.status === 'streaming' ? 'stopped' : m.status,
        attachments: m.attachments?.map(stripHeavyAttachmentFields),
      })),
    }));
}

export function loadPersistedChatSessions(): ArenaChatSession[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(ARENA_CHAT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ArenaChatSession =>
        Boolean(item && typeof item === 'object' && typeof (item as ArenaChatSession).id === 'string' && Array.isArray((item as ArenaChatSession).messages)),
    );
  } catch {
    return [];
  }
}

export function savePersistedChatSessions(sessions: ArenaChatSession[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const sanitized = sanitizeSessionsForStorage(sessions);
    window.localStorage.setItem(ARENA_CHAT_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors cleanly
  }
}
