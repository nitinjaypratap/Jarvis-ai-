import type {
  ActivityCategory,
  ActivityLogEntry,
  AgentRole,
  ContactMatch,
  JarvisContact,
  JarvisWorkflow,
  MemoryCategory,
  MemoryEntry,
  MemoryLayer,
  RewriteTone,
  SecurityGates,
} from '../types/jarvis';

export type ActivityFilter = 'all' | 'today' | 'yesterday' | 'system' | 'voice' | 'automation';

export function filterActivityEntries(
  entries: ActivityLogEntry[],
  filter: ActivityFilter,
  now: Date = new Date(),
): ActivityLogEntry[] {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;

  return entries.filter((entry) => {
    const ts = new Date(entry.createdAt).getTime();
    if (filter === 'today') {
      return !Number.isNaN(ts) && ts >= startOfToday;
    }
    if (filter === 'yesterday') {
      return !Number.isNaN(ts) && ts >= startOfYesterday && ts < startOfToday;
    }
    if (filter === 'system') {
      return entry.category === 'system' || entry.category === 'brain';
    }
    if (filter === 'voice') {
      return entry.category === 'voice';
    }
    if (filter === 'automation') {
      return entry.category === 'automation';
    }
    return true;
  });
}

export function createActivityEntry(
  title: string,
  detail: string,
  category: ActivityCategory,
  status: ActivityLogEntry['status'] = 'success',
  now: Date = new Date(),
): ActivityLogEntry {
  const timeLabel = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return {
    id: `act-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    detail,
    category,
    status,
    timeLabel,
    createdAt: now.toISOString(),
  };
}

export function containsSensitiveMemoryContent(
  key: string,
  value: string,
): { sensitive: boolean; reason?: string } {
  const combined = `${key} ${value}`;
  if (/(?:AIza[0-9A-Za-z\-_]{20,}|sk-[0-9A-Za-z\-_]{16,}|ghp_[0-9A-Za-z]{20,})/i.test(combined)) {
    return { sensitive: true, reason: 'API keys or access tokens should never be saved in memory.' };
  }
  if (/\b(?:password|passcode|pin\s*(?:code|number)?|otp|cvv|secret\s*key|private\s*key|bank\s*account|credit\s*card|debit\s*card|aadhaar|aadhar|pan\s*card|ssn)\b/i.test(combined)) {
    return { sensitive: true, reason: 'Passwords, PINs, OTPs, financial details, and ID numbers require explicit permission.' };
  }
  if (/\b(?:\d[ -]*?){13,19}\b/.test(value)) {
    return { sensitive: true, reason: 'Possible card or bank account number detected.' };
  }
  return { sensitive: false };
}

export function inferMemoryCategory(key: string, value: string): MemoryCategory {
  const combined = `${key} ${value}`.toLowerCase();
  if (/(favorite app|favourite app|browser|chrome|vscode|editor|spotify|youtube|whatsapp)/i.test(combined)) {
    return 'favorite_apps';
  }
  if (/(song|music|playlist|track|album|artist)/i.test(combined)) return 'favorite_song';
  if (/(manager|mom|dad|brother|sister|friend|colleague|doctor|contact|number)/i.test(combined)) {
    return 'contact';
  }
  if (/(custom command|shortcut|alias|trigger)/i.test(combined)) return 'custom_commands';
  if (/(summary|conversation summary|recap)/i.test(combined)) return 'conversation_summaries';
  if (/(task|todo|deadline)/i.test(combined)) return 'tasks';
  if (/(note|memo)/i.test(combined)) return 'notes';
  if (/(workflow|mode|routine)/i.test(combined)) return 'workflow';
  if (/(important|remember|allergy|address|birthday|id\b|project)/i.test(combined)) return 'important_info';
  return 'preference';
}

export interface MemoryLayerSettings {
  shortTermEnabled: boolean;
  longTermEnabled: boolean;
  aiContextEnabled: boolean;
}

export const MEMORY_LAYER_SETTINGS_KEY = 'jarvis_memory_layer_settings_v1';

export const DEFAULT_MEMORY_LAYER_SETTINGS: MemoryLayerSettings = {
  shortTermEnabled: true,
  longTermEnabled: true,
  aiContextEnabled: true,
};

export function loadMemoryLayerSettings(): MemoryLayerSettings {
  try {
    const raw = localStorage.getItem(MEMORY_LAYER_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_MEMORY_LAYER_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<MemoryLayerSettings>;
    return {
      shortTermEnabled:
        typeof parsed.shortTermEnabled === 'boolean' ? parsed.shortTermEnabled : true,
      longTermEnabled:
        typeof parsed.longTermEnabled === 'boolean' ? parsed.longTermEnabled : true,
      aiContextEnabled:
        typeof parsed.aiContextEnabled === 'boolean' ? parsed.aiContextEnabled : true,
    };
  } catch {
    return { ...DEFAULT_MEMORY_LAYER_SETTINGS };
  }
}

export function saveMemoryLayerSettings(settings: MemoryLayerSettings): void {
  try {
    localStorage.setItem(MEMORY_LAYER_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

export interface ExcludedChatsConfig {
  excludedChatSenders: string[];
  excludedChatIds: string[];
}

export const EXCLUDED_CHATS_STORAGE_KEY = 'jarvis_excluded_chats_v1';
const MAX_EXCLUDED_CHATS = 100;

export const DEFAULT_EXCLUDED_CHATS_CONFIG: ExcludedChatsConfig = {
  excludedChatSenders: [],
  excludedChatIds: [],
};

function normalizeExclusionList(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of values) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 160);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= MAX_EXCLUDED_CHATS) break;
  }
  return out;
}

export function loadExcludedChats(): ExcludedChatsConfig {
  try {
    const raw = localStorage.getItem(EXCLUDED_CHATS_STORAGE_KEY);
    if (!raw) return { excludedChatSenders: [], excludedChatIds: [] };
    const parsed = JSON.parse(raw) as Partial<ExcludedChatsConfig>;
    return {
      excludedChatSenders: normalizeExclusionList(parsed.excludedChatSenders),
      excludedChatIds: normalizeExclusionList(parsed.excludedChatIds),
    };
  } catch {
    return { excludedChatSenders: [], excludedChatIds: [] };
  }
}

export function saveExcludedChats(config: ExcludedChatsConfig): ExcludedChatsConfig {
  const normalized: ExcludedChatsConfig = {
    excludedChatSenders: normalizeExclusionList(config.excludedChatSenders),
    excludedChatIds: normalizeExclusionList(config.excludedChatIds),
  };
  try {
    localStorage.setItem(EXCLUDED_CHATS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage errors
  }
  if (typeof window !== 'undefined') {
    const bridge = (
      window as unknown as {
        JarvisNative?: { setExcludedChats?: (sendersJson: string, idsJson: string) => void };
      }
    ).JarvisNative;
    if (bridge && typeof bridge.setExcludedChats === 'function') {
      try {
        bridge.setExcludedChats(
          JSON.stringify(normalized.excludedChatSenders),
          JSON.stringify(normalized.excludedChatIds),
        );
      } catch {
        // Ignore native sync errors
      }
    }
  }
  return normalized;
}

export function addExcludedChatSender(
  config: ExcludedChatsConfig,
  sender: string,
): ExcludedChatsConfig {
  const clean = sender.trim();
  if (!clean) return config;
  return saveExcludedChats({
    ...config,
    excludedChatSenders: [...config.excludedChatSenders, clean],
  });
}

export function removeExcludedChatSender(
  config: ExcludedChatsConfig,
  sender: string,
): ExcludedChatsConfig {
  const key = sender.trim().toLowerCase();
  return saveExcludedChats({
    ...config,
    excludedChatSenders: config.excludedChatSenders.filter((s) => s.toLowerCase() !== key),
  });
}

export function addExcludedChatId(
  config: ExcludedChatsConfig,
  chatId: string,
): ExcludedChatsConfig {
  const clean = chatId.trim();
  if (!clean) return config;
  return saveExcludedChats({
    ...config,
    excludedChatIds: [...config.excludedChatIds, clean],
  });
}

export function removeExcludedChatId(
  config: ExcludedChatsConfig,
  chatId: string,
): ExcludedChatsConfig {
  const key = chatId.trim().toLowerCase();
  return saveExcludedChats({
    ...config,
    excludedChatIds: config.excludedChatIds.filter((id) => id.toLowerCase() !== key),
  });
}

export function isChatExcluded(
  target: { sender?: string; chatId?: string; chatKey?: string },
  config?: ExcludedChatsConfig,
): boolean {
  const active = config ?? loadExcludedChats();
  const normSender = (target.sender || '').trim().toLowerCase();
  const normId = (target.chatId || '').trim().toLowerCase();
  const normKey = (target.chatKey || '').trim().toLowerCase();

  if (normId || normKey) {
    for (const entry of active.excludedChatIds) {
      const e = entry.trim().toLowerCase();
      if (!e) continue;
      if (e === normId || e === normKey) return true;
    }
  }
  if (normSender) {
    for (const entry of active.excludedChatSenders) {
      const e = entry.trim().toLowerCase();
      if (!e) continue;
      if (normSender === e || (e.length >= 3 && normSender.includes(e))) {
        return true;
      }
    }
  }
  return false;
}

export function isMemoryLayerEnabled(
  layer: MemoryLayer,
  settings: MemoryLayerSettings = DEFAULT_MEMORY_LAYER_SETTINGS,
): boolean {
  if (layer === 'short_term') return settings.shortTermEnabled;
  if (layer === 'long_term') return settings.longTermEnabled;
  return settings.aiContextEnabled;
}

export function clearMemoriesForLayer(
  memories: MemoryEntry[],
  layer: MemoryLayer,
): MemoryEntry[] {
  return memories.filter((m) => m.layer !== layer);
}

export function buildAiContextMemoryDigest(
  memories: MemoryEntry[],
  maxEntries = 8,
  settings?: MemoryLayerSettings,
): string {
  if (settings && !settings.aiContextEnabled) {
    return 'AI Context injection is paused.';
  }
  const eligible = settings
    ? memories.filter((m) => isMemoryLayerEnabled(m.layer, settings))
    : memories;
  const ranked = [...eligible]
    .sort((a, b) => {
      if (b.usageCount !== a.usageCount) return b.usageCount - a.usageCount;
      return b.updatedAt.localeCompare(a.updatedAt);
    })
    .slice(0, maxEntries);
  if (ranked.length === 0) return 'No stored memory context.';
  return ranked.map((m) => `[${m.category}] ${m.key}: ${m.value}`).join(' | ');
}

export function upsertThreeLayerMemory(
  memories: MemoryEntry[],
  input: {
    layer: MemoryLayer;
    category?: MemoryCategory;
    key: string;
    value: string;
  },
  now: Date = new Date(),
): MemoryEntry[] {
  const cleanKey = input.key.trim();
  const cleanVal = input.value.trim();
  if (!cleanKey || !cleanVal) return memories;

  const iso = now.toISOString();
  const category = input.category ?? inferMemoryCategory(cleanKey, cleanVal);
  const existingIdx = memories.findIndex(
    (m) => m.layer === input.layer && m.key.toLowerCase() === cleanKey.toLowerCase(),
  );

  let updated: MemoryEntry[];
  if (existingIdx >= 0) {
    const existing = memories[existingIdx];
    const refreshed: MemoryEntry = {
      ...existing,
      value: cleanVal,
      category,
      usageCount: existing.usageCount + 1,
      updatedAt: iso,
    };
    updated = [refreshed, ...memories.filter((_, idx) => idx !== existingIdx)];
  } else {
    const entry: MemoryEntry = {
      id: `mem-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
      layer: input.layer,
      category,
      key: cleanKey,
      value: cleanVal,
      usageCount: 1,
      createdAt: iso,
      updatedAt: iso,
    };
    updated = [entry, ...memories];
  }

  // Keep Short Term Memory bounded to latest 12 entries so context stays fast
  const shortTerm = updated.filter((m) => m.layer === 'short_term').slice(0, 12);
  const others = updated.filter((m) => m.layer !== 'short_term');
  return [...shortTerm, ...others];
}

export function searchJarvisContacts(
  contacts: JarvisContact[],
  rawQuery: string,
): JarvisContact[] {
  const q = rawQuery.trim().toLowerCase();
  const digitsQuery = q.replace(/[^\d]/g, '');

  const filtered = q
    ? contacts.filter((c) => {
        const nameMatch = c.name.toLowerCase().includes(q);
        const labelMatch = (c.label || '').toLowerCase().includes(q);
        const emailMatch = (c.email || '').toLowerCase().includes(q);
        const phoneDigits = c.phone.replace(/[^\d]/g, '');
        const phoneMatch =
          c.phone.toLowerCase().includes(q) || (digitsQuery.length >= 3 && phoneDigits.includes(digitsQuery));
        return nameMatch || labelMatch || emailMatch || phoneMatch;
      })
    : contacts;

  return [...filtered].sort((a, b) => {
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function contactToMatch(contact: JarvisContact): ContactMatch {
  return {
    name: contact.name,
    phone: contact.phone,
    label: contact.label,
    phones: [{ number: contact.phone, label: contact.label || 'Mobile' }],
    email: contact.email,
    photoUri: contact.photoUri,
    whatsappAvailable: contact.whatsappAvailable,
    telegramHandle: contact.telegramHandle,
  };
}

export function rewriteMessageOffline(
  draft: string,
  tone: RewriteTone,
  recipientName?: string,
): { rewritten: string; toneNote: string } {
  const clean = draft.trim().replace(/\s+/g, ' ');
  if (!clean) {
    return { rewritten: '', toneNote: 'Enter a draft first.' };
  }
  const capitalized = clean.charAt(0).toUpperCase() + clean.slice(1);
  const withPeriod = /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
  const greetingName = recipientName ? ` ${recipientName}` : '';

  switch (tone) {
    case 'formal':
      return {
        rewritten: `Dear${greetingName || ' Sir/Madam'}, I hope you are doing well. ${withPeriod} Please let me know your confirmation at your earliest convenience. Best regards.`,
        toneNote: 'Offline Formal rewrite applied.',
      };
    case 'friendly':
      return {
        rewritten: `Hey${greetingName}! Just a quick note — ${clean.charAt(0).toLowerCase() + clean.slice(1).replace(/[.!?]+$/, '')}. Catch up soon!`,
        toneNote: 'Offline Friendly rewrite applied.',
      };
    case 'short': {
      const words = clean.split(' ').slice(0, 14).join(' ');
      return {
        rewritten: /[.!?]$/.test(words) ? words : `${words}.`,
        toneNote: 'Offline Concise rewrite applied.',
      };
    }
    case 'professional':
    default:
      return {
        rewritten: `Hi${greetingName}, ${withPeriod} Thank you—please share any updates when available.`,
        toneNote: 'Offline Professional rewrite applied.',
      };
  }
}

export function generateOfflineWorkflowPlan(goal: string, now: Date = new Date()): JarvisWorkflow {
  const lower = goal.toLowerCase();
  if (/coding\s*mode|dev\s*mode|programming/i.test(lower)) {
    return {
      id: `wf-coding-${now.getTime()}`,
      title: 'Coding Mode Sequence',
      goal: 'Prepare VS Code, Chrome, GitHub, Focus Mode, Coding Playlist, Brightness 75%, Volume 35%',
      status: 'idle',
      aiGenerated: true,
      createdAt: now.toISOString(),
      steps: [
        { id: `cs-1-${now.getTime()}`, title: 'Open VS Code', detail: 'Launch primary code editor workspace', agent: 'automation', status: 'pending' },
        { id: `cs-2-${now.getTime()}`, title: 'Open Chrome', detail: 'Open developer docs & localhost preview', agent: 'device', status: 'pending' },
        { id: `cs-3-${now.getTime()}`, title: 'Open GitHub', detail: 'Sync repository issues and pull requests', agent: 'productivity', status: 'pending' },
        { id: `cs-4-${now.getTime()}`, title: 'Enable Focus Mode', detail: 'Silence non-essential alerts during sprint', agent: 'device', status: 'pending' },
        { id: `cs-5-${now.getTime()}`, title: 'Play Coding Playlist', detail: 'Queue instrumental focus audio stream', agent: 'automation', status: 'pending' },
        { id: `cs-6-${now.getTime()}`, title: 'Set Brightness (75%)', detail: 'Calibrate display luminance for code legibility', agent: 'device', status: 'pending' },
        { id: `cs-7-${now.getTime()}`, title: 'Set Volume (35%)', detail: 'Set non-intrusive background audio level', agent: 'device', status: 'pending' },
      ],
    };
  }

  const parts = goal
    .split(/\b(?:and|then|,)\b/i)
    .map((p) => p.trim())
    .filter(Boolean);

  const steps = (parts.length > 1 ? parts : [goal.trim(), 'Verify status & log completion']).map(
    (segment, idx) => {
      const role: AgentRole = /call|whatsapp|message|email/i.test(segment)
        ? 'communication'
        : /alarm|task|note|schedule/i.test(segment)
          ? 'productivity'
          : /wifi|hotspot|volume|brightness|flashlight/i.test(segment)
            ? 'device'
            : idx === 0
              ? 'planner'
              : 'automation';
      return {
        id: `wf-step-${now.getTime()}-${idx}`,
        title: segment.charAt(0).toUpperCase() + segment.slice(1, 56),
        detail: `Assigned to ${role} agent for execution`,
        agent: role,
        status: 'pending' as const,
      };
    },
  );

  return {
    id: `wf-custom-${now.getTime()}`,
    title: goal.trim().slice(0, 48) || 'AI Automation Workflow',
    goal: goal.trim(),
    status: 'idle',
    aiGenerated: true,
    createdAt: now.toISOString(),
    steps,
  };
}

export function shouldRequireSecurityConfirmation(
  category: keyof SecurityGates,
  gates: SecurityGates,
): boolean {
  return Boolean(gates[category]);
}
