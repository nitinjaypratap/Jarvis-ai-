import { GENERAL_APP_ID } from '../automation/appRegistry';
import type { ChatMessage, InputSource, MessageRole, RouteDecision, SkillCardRef } from '../automation/types';

export const APP_AWARE_CHAT_STORAGE_KEY = 'jarvis_app_aware_chat_v1';
export const APP_AWARE_LAST_APP_KEY = 'jarvis_app_aware_last_app_v1';
const MAX_MESSAGES_PER_APP = 200;

export interface KeyValueStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

type ThreadsMap = Record<string, ChatMessage[]>;

const VALID_ROLES: readonly MessageRole[] = ['USER', 'ASSISTANT', 'SYSTEM'];
const VALID_SOURCES: readonly InputSource[] = ['TEXT', 'VOICE'];
const VALID_ROUTES: readonly RouteDecision[] = [
  'FAST_INTENT',
  'SKILL_DOC',
  'VISUAL_FALLBACK',
  'NEEDS_CONFIRMATION',
  'UNROUTED',
];

function getDefaultStorage(): KeyValueStorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function sanitizeSkillCardRef(raw: unknown): SkillCardRef | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.appId !== 'string' || typeof rec.version !== 'string') return undefined;
  const fmt =
    rec.sourceFormat === 'JSON' || rec.sourceFormat === 'MARKDOWN' || rec.sourceFormat === 'PDF_CONVERTED'
      ? rec.sourceFormat
      : 'MARKDOWN';
  return {
    appId: rec.appId,
    packageName: typeof rec.packageName === 'string' ? rec.packageName : null,
    version: rec.version,
    sourceFormat: fmt,
  };
}

function sanitizeMessage(raw: unknown): ChatMessage | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    typeof rec.id !== 'string' ||
    typeof rec.appId !== 'string' ||
    typeof rec.text !== 'string' ||
    typeof rec.timestamp !== 'number' ||
    !Number.isFinite(rec.timestamp)
  ) {
    return null;
  }
  if (typeof rec.role !== 'string' || !(VALID_ROLES as readonly string[]).includes(rec.role)) {
    return null;
  }
  if (typeof rec.source !== 'string' || !(VALID_SOURCES as readonly string[]).includes(rec.source)) {
    return null;
  }
  const routeHint =
    typeof rec.routeHint === 'string' && (VALID_ROUTES as readonly string[]).includes(rec.routeHint)
      ? (rec.routeHint as RouteDecision)
      : undefined;

  return {
    id: rec.id,
    appId: rec.appId,
    role: rec.role as MessageRole,
    text: rec.text,
    source: rec.source as InputSource,
    timestamp: rec.timestamp,
    routeHint,
    skillCardRef: sanitizeSkillCardRef(rec.skillCardRef),
  };
}

function normalizeAppKey(appId: string | null | undefined): string {
  const clean = typeof appId === 'string' ? appId.trim() : '';
  return clean || GENERAL_APP_ID;
}

export function createChatMessageId(prefix = 'msg'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

/**
 * Local per-app chat history repository keyed strictly by `appId` / `packageName`.
 * Uses localStorage in the Capacitor/Web runtime (no Room dependency exists in this project)
 * and accepts an injectable storage adapter for pure Node unit tests.
 */
export class AppChatRepository {
  private readonly storage: KeyValueStorageLike | null;

  constructor(storage?: KeyValueStorageLike | null) {
    this.storage = storage === undefined ? getDefaultStorage() : storage;
  }

  private readAllThreads(): ThreadsMap {
    if (!this.storage) return {};
    try {
      const raw = this.storage.getItem(APP_AWARE_CHAT_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const map: ThreadsMap = {};
      for (const [key, list] of Object.entries(parsed as Record<string, unknown>)) {
        if (!Array.isArray(list)) continue;
        const cleanList: ChatMessage[] = [];
        for (const item of list) {
          const valid = sanitizeMessage(item);
          if (valid) cleanList.push(valid);
        }
        map[key] = cleanList;
      }
      return map;
    } catch {
      return {};
    }
  }

  private writeAllThreads(map: ThreadsMap): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(APP_AWARE_CHAT_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }

  public getMessages(appId: string): ChatMessage[] {
    const key = normalizeAppKey(appId);
    const threads = this.readAllThreads();
    return threads[key] ? [...threads[key]] : [];
  }

  public getMessageCount(appId: string): number {
    return this.getMessages(appId).length;
  }

  public appendMessage(message: ChatMessage): ChatMessage[] {
    const key = normalizeAppKey(message.appId);
    const threads = this.readAllThreads();
    const existing = threads[key] ? [...threads[key]] : [];
    const next = [...existing, { ...message, appId: key }].slice(-MAX_MESSAGES_PER_APP);
    threads[key] = next;
    this.writeAllThreads(threads);
    return next;
  }

  public clearAppHistory(appId: string): void {
    const key = normalizeAppKey(appId);
    const threads = this.readAllThreads();
    if (!(key in threads)) return;
    delete threads[key];
    this.writeAllThreads(threads);
  }

  public loadLastActiveAppId(): string | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(APP_AWARE_LAST_APP_KEY);
      const clean = typeof raw === 'string' ? raw.trim() : '';
      return clean || null;
    } catch {
      return null;
    }
  }

  public saveLastActiveAppId(appId: string): void {
    if (!this.storage) return;
    const key = normalizeAppKey(appId);
    try {
      this.storage.setItem(APP_AWARE_LAST_APP_KEY, key);
    } catch {
      // Ignore storage errors
    }
  }
}

export const defaultAppChatRepository = new AppChatRepository();
