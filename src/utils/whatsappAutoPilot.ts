/**
 * Phase 13.6 — JARVIS WhatsApp Auto-Pilot (Digital Twin & Smart Rules Engine)
 * ---------------------------------------------------------------------------
 * Deterministic, local-first rule engine with:
 * - Full CRUD for user-defined rules in localStorage
 * - Trigger types: greeting, notes_request, custom_keyword, scheduled_event
 * - Strict Privacy Shield unconditional blocking (NEVER reads/logs excluded chats)
 * - Strict anti-spam cooldown (max 1 greeting/5m per contact, max 3 auto-replies/hour)
 * - Honest study notes lookup (NEVER fabricates missing notes)
 * - Digital Twin tone profiles: formal, casual, playful_banter (safe wit, zero abuse)
 * - Real Notification RemoteInput execution hook for auto_reply mode
 */

import type { JarvisNote } from '../types/jarvis';
import { isChatExcluded, type ExcludedChatsConfig } from './jarvisV2Engine';
import type { WaStorageLike } from './whatsappAutomation';
import type { WaMessage } from './whatsappMode';

export const WA_AUTOPILOT_ENABLED_KEY = 'jarvis_wa_autopilot_enabled_v1';
export const WA_AUTOPILOT_RULES_KEY = 'jarvis_wa_autopilot_rules_v1';
export const WA_AUTOPILOT_LOG_KEY = 'jarvis_wa_autopilot_log_v1';
export const WA_AUTOPILOT_TONES_KEY = 'jarvis_wa_autopilot_tones_v1';
export const WA_AUTOPILOT_COOLDOWN_KEY = 'jarvis_wa_autopilot_cooldown_v1';

export const AUTOPILOT_GREETING_COOLDOWN_MS = 5 * 60_000;
export const AUTOPILOT_HOURLY_CAP = 3;
export const AUTOPILOT_HOUR_MS = 60 * 60_000;
export const AUTOPILOT_MAX_LOG_ENTRIES = 100;

export type AutoPilotTriggerType =
  | 'greeting'
  | 'notes_request'
  | 'custom_keyword'
  | 'scheduled_event';

export type AutoPilotExecutionMode = 'suggest' | 'auto_reply';

export type AutoPilotTone = 'formal' | 'casual' | 'playful_banter';

export type AutoPilotLogStatus =
  | 'Sent via RemoteInput'
  | 'Draft Suggested'
  | 'Blocked by Privacy Shield'
  | 'Cooldown Skipped';

export interface AutoPilotRule {
  id: string;
  name: string;
  enabled: boolean;
  triggerType: AutoPilotTriggerType;
  /** Comma-separated keywords/phrases matched case-insensitively (e.g. "good morning, gm, namaste") */
  keywords: string[];
  /** Scope: 'all' for all allowed contacts, or 'contact' for specific contact/group name */
  scope: 'all' | 'contact';
  /** Target contact or group name when scope === 'contact' or for scheduled_event */
  targetName?: string;
  targetPhone?: string;
  targetThreadId?: string;
  executionMode: AutoPilotExecutionMode;
  tone?: AutoPilotTone;
  /** Optional custom reply template (supports {name} placeholder) */
  replyTemplate?: string;
  /** Exact ISO timestamp string for triggerType === 'scheduled_event' */
  scheduledAtIso?: string;
  /** Linked Phase 04 scheduled queue item ID */
  linkedScheduledId?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ContactToneProfile {
  key: string;
  contactName: string;
  tone: AutoPilotTone;
}

export interface AutoPilotActivityEntry {
  id: string;
  timestampMs: number;
  timeLabel: string;
  contact: string;
  ruleId: string;
  ruleName: string;
  triggerType: AutoPilotTriggerType | 'privacy_shield';
  status: AutoPilotLogStatus;
  /** Suggested or sent reply preview. NEVER populated for Privacy Shield blocked events. */
  replyPreview?: string;
  noteMatchSummary?: string;
}

export interface AutoPilotCooldownRecord {
  contactKey: string;
  timestampMs: number;
  triggerType: AutoPilotTriggerType;
}

export interface NoteLookupResult {
  found: boolean;
  topicQuery: string;
  matches: JarvisNote[];
  formattedReply: string;
}

export interface AutoPilotRemoteInputResult {
  ok: boolean;
  mode: string;
  message: string;
}

export interface AutoPilotEvaluationResult {
  handled: boolean;
  status: AutoPilotLogStatus | 'Disabled' | 'No Match';
  matchedRule?: AutoPilotRule;
  replyText?: string;
  noteLookup?: NoteLookupResult;
  logEntry?: AutoPilotActivityEntry;
  nextCooldownHistory: AutoPilotCooldownRecord[];
  reason: string;
}

const DEFAULT_GREETING_KEYWORDS = [
  'good morning',
  'good night',
  'good evening',
  'gm',
  'gn',
  'namaste',
  'pranam',
  'morning bhai',
  'subah bakhair',
];

const DEFAULT_NOTES_KEYWORDS = [
  'notes',
  'note',
  'chapter',
  'pdf',
  'summary',
  'revision',
  'formula',
];

// Hard safety blocklist: keeps playful banter strictly friendly & non-abusive
const UNSAFE_BANTER_PATTERN =
  /\b(idiot|stupid|moron|loser|bastard|bitch|slut|whore|fuck|shit|asshole|cunt|kill\s+yourself|die|threat|hate|nigger|faggot|retard|chutiya|madarchod|behenchod|bc|mc|harami|kamina|kutta|gandu|randi|saala)\b/i;

function resolveStore(storage?: WaStorageLike): WaStorageLike | null {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

function formatShortTime(tsMs: number): string {
  try {
    return new Date(tsMs).toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return 'Now';
  }
}

export function normalizeContactKey(nameOrId: string): string {
  return nameOrId.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function getNextNewYearMidnightIso(now: Date = new Date()): string {
  const year = now.getFullYear() + 1;
  return new Date(year, 0, 1, 0, 0, 0, 0).toISOString();
}

export function buildQuickTemplateRules(now: Date = new Date()): AutoPilotRule[] {
  const nowIso = now.toISOString();
  const nextNyIso = getNextNewYearMidnightIso(now);
  return [
    {
      id: 'ap-tpl-good-morning',
      name: 'Auto Good Morning',
      enabled: true,
      triggerType: 'greeting',
      keywords: ['good morning', 'gm', 'namaste'],
      scope: 'all',
      executionMode: 'suggest',
      tone: 'casual',
      replyTemplate: '',
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    },
    {
      id: 'ap-tpl-study-notes',
      name: 'Share Study Notes on Request',
      enabled: true,
      triggerType: 'notes_request',
      keywords: ['light chapter', 'notes', 'chapter pdf', 'summary'],
      scope: 'all',
      executionMode: 'suggest',
      tone: 'casual',
      replyTemplate: '',
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    },
    {
      id: 'ap-tpl-new-year-banter',
      name: 'New Year Group Banter',
      enabled: true,
      triggerType: 'scheduled_event',
      keywords: ['new year'],
      scope: 'contact',
      targetName: 'Stark Labs Squad',
      targetThreadId: 'wa-group-squad',
      executionMode: 'suggest',
      tone: 'playful_banter',
      replyTemplate:
        'Happy New Year squad! Hope this year brings fewer bugs, faster builds, and zero 2 AM debugging emergencies.',
      scheduledAtIso: nextNyIso,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    },
  ];
}

export function loadAutoPilotEnabled(storage?: WaStorageLike): boolean {
  const store = resolveStore(storage);
  if (!store) return false;
  try {
    return store.getItem(WA_AUTOPILOT_ENABLED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveAutoPilotEnabled(enabled: boolean, storage?: WaStorageLike): boolean {
  const store = resolveStore(storage);
  if (store) {
    try {
      store.setItem(WA_AUTOPILOT_ENABLED_KEY, enabled ? 'true' : 'false');
    } catch {
      // Ignore storage quota errors
    }
  }
  return enabled;
}

export function loadAutoPilotRules(storage?: WaStorageLike): AutoPilotRule[] {
  const store = resolveStore(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(WA_AUTOPILOT_RULES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as AutoPilotRule[]) : [];
  } catch {
    return [];
  }
}

export function saveAutoPilotRules(rules: readonly AutoPilotRule[], storage?: WaStorageLike): void {
  const store = resolveStore(storage);
  if (!store) return;
  try {
    store.setItem(WA_AUTOPILOT_RULES_KEY, JSON.stringify(rules.slice(0, 50)));
  } catch {
    // Ignore storage errors
  }
}

export function upsertAutoPilotRule(
  rules: readonly AutoPilotRule[],
  rule: AutoPilotRule,
  storage?: WaStorageLike,
): AutoPilotRule[] {
  const exists = rules.some((r) => r.id === rule.id);
  const next = exists
    ? rules.map((r) => (r.id === rule.id ? { ...rule, updatedAtIso: new Date().toISOString() } : r))
    : [rule, ...rules];
  saveAutoPilotRules(next, storage);
  return next;
}

export function deleteAutoPilotRule(
  rules: readonly AutoPilotRule[],
  ruleId: string,
  storage?: WaStorageLike,
): AutoPilotRule[] {
  const next = rules.filter((r) => r.id !== ruleId);
  saveAutoPilotRules(next, storage);
  return next;
}

export function toggleAutoPilotRule(
  rules: readonly AutoPilotRule[],
  ruleId: string,
  storage?: WaStorageLike,
): AutoPilotRule[] {
  const next = rules.map((r) =>
    r.id === ruleId
      ? { ...r, enabled: !r.enabled, updatedAtIso: new Date().toISOString() }
      : r,
  );
  saveAutoPilotRules(next, storage);
  return next;
}

export function loadAutoPilotLog(storage?: WaStorageLike): AutoPilotActivityEntry[] {
  const store = resolveStore(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(WA_AUTOPILOT_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? (parsed as AutoPilotActivityEntry[]).slice(0, AUTOPILOT_MAX_LOG_ENTRIES)
      : [];
  } catch {
    return [];
  }
}

export function appendAutoPilotLog(
  existing: readonly AutoPilotActivityEntry[],
  entry: AutoPilotActivityEntry,
  storage?: WaStorageLike,
): AutoPilotActivityEntry[] {
  const next = [entry, ...existing].slice(0, AUTOPILOT_MAX_LOG_ENTRIES);
  const store = resolveStore(storage);
  if (store) {
    try {
      store.setItem(WA_AUTOPILOT_LOG_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export function clearAutoPilotLog(storage?: WaStorageLike): AutoPilotActivityEntry[] {
  const store = resolveStore(storage);
  if (store) {
    try {
      store.setItem(WA_AUTOPILOT_LOG_KEY, '[]');
    } catch {
      // Ignore storage errors
    }
  }
  return [];
}

export function loadContactToneProfiles(storage?: WaStorageLike): ContactToneProfile[] {
  const store = resolveStore(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(WA_AUTOPILOT_TONES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as ContactToneProfile[]) : [];
  } catch {
    return [];
  }
}

export function saveContactToneProfiles(
  profiles: readonly ContactToneProfile[],
  storage?: WaStorageLike,
): void {
  const store = resolveStore(storage);
  if (!store) return;
  try {
    store.setItem(WA_AUTOPILOT_TONES_KEY, JSON.stringify(profiles.slice(0, 100)));
  } catch {
    // Ignore storage errors
  }
}

export function setContactToneProfile(
  profiles: readonly ContactToneProfile[],
  contactName: string,
  tone: AutoPilotTone,
  storage?: WaStorageLike,
): ContactToneProfile[] {
  const key = normalizeContactKey(contactName);
  if (!key) return [...profiles];
  const exists = profiles.some((p) => p.key === key);
  const next = exists
    ? profiles.map((p) => (p.key === key ? { key, contactName: contactName.trim(), tone } : p))
    : [{ key, contactName: contactName.trim(), tone }, ...profiles];
  saveContactToneProfiles(next, storage);
  return next;
}

export function getContactTone(
  profiles: readonly ContactToneProfile[],
  contactName: string,
  fallbackTone: AutoPilotTone = 'casual',
): AutoPilotTone {
  const key = normalizeContactKey(contactName);
  return profiles.find((p) => p.key === key)?.tone ?? fallbackTone;
}

export function loadCooldownHistory(storage?: WaStorageLike): AutoPilotCooldownRecord[] {
  const store = resolveStore(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(WA_AUTOPILOT_COOLDOWN_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as AutoPilotCooldownRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveCooldownHistory(
  history: readonly AutoPilotCooldownRecord[],
  storage?: WaStorageLike,
): void {
  const store = resolveStore(storage);
  if (!store) return;
  try {
    const pruned = history.slice(-200);
    store.setItem(WA_AUTOPILOT_COOLDOWN_KEY, JSON.stringify(pruned));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Checks anti-spam cooldown before allowing an automatic reply:
 * - Greetings: max 1 auto-reply per contact per 5 minutes
 * - Global per-contact cap: max 3 auto-replies per contact per hour
 */
export function checkAutoPilotCooldown(
  history: readonly AutoPilotCooldownRecord[],
  contactNameOrId: string,
  triggerType: AutoPilotTriggerType,
  nowMs: number = Date.now(),
): { allowed: boolean; reason?: string } {
  const key = normalizeContactKey(contactNameOrId);
  if (!key) return { allowed: true };

  const recentHour = history.filter(
    (rec) => rec.contactKey === key && nowMs - rec.timestampMs < AUTOPILOT_HOUR_MS && nowMs >= rec.timestampMs,
  );

  if (triggerType === 'greeting') {
    const recentGreeting = recentHour.find(
      (rec) =>
        rec.triggerType === 'greeting' &&
        nowMs - rec.timestampMs < AUTOPILOT_GREETING_COOLDOWN_MS,
    );
    if (recentGreeting) {
      return {
        allowed: false,
        reason: 'Greeting cooldown active (max 1 per contact every 5 minutes).',
      };
    }
  }

  if (recentHour.length >= AUTOPILOT_HOURLY_CAP) {
    return {
      allowed: false,
      reason: `Hourly auto-reply cap reached (${AUTOPILOT_HOURLY_CAP}/hour for this contact).`,
    };
  }

  return { allowed: true };
}

export function recordAutoPilotCooldown(
  history: readonly AutoPilotCooldownRecord[],
  contactNameOrId: string,
  triggerType: AutoPilotTriggerType,
  nowMs: number = Date.now(),
): AutoPilotCooldownRecord[] {
  const key = normalizeContactKey(contactNameOrId);
  const pruned = history.filter((rec) => nowMs - rec.timestampMs < AUTOPILOT_HOUR_MS * 2);
  return [...pruned, { contactKey: key, timestampMs: nowMs, triggerType }].slice(-200);
}

/**
 * Extracts a clean topic query from a Hinglish/English notes request.
 * Example: "bhai light chapter ke notes bhej do" -> "light"
 */
export function extractNoteTopicQuery(messageText: string): string {
  const cleaned = messageText
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(
      /\b(bhai|bro|yaar|please|pls|can|you|send|share|bhej|bhejo|do|de|dena|mujhko|mujhe|me|ke|ka|ki|of|the|notes?|pdf|chapter|summary|revision|file|hai|kya|chahiye|need|have|got|for|on|about)\b/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
}

/**
 * Searches real local saved study notes honestly. NEVER fabricates missing notes.
 */
export function findMatchingStudyNotes(
  messageText: string,
  notes: readonly JarvisNote[],
): NoteLookupResult {
  const topicQuery = extractNoteTopicQuery(messageText);
  const tokens = topicQuery
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  if (notes.length === 0) {
    return {
      found: false,
      topicQuery,
      matches: [],
      formattedReply: topicQuery
        ? `Abhi mere paas "${topicQuery}" ke saved notes nahi hain. Main check karke bhejta hoon!`
        : 'Abhi local study notes library khali hai. Pehle notes save kar lo, phir main share kar dunga.',
    };
  }

  const scored = notes
    .map((note) => {
      const hay = `${note.title} ${note.text} ${note.category}`.toLowerCase();
      let score = 0;
      if (topicQuery && hay.includes(topicQuery)) score += 5;
      for (const tok of tokens) {
        if (note.title.toLowerCase().includes(tok)) score += 3;
        else if (note.category.toLowerCase().includes(tok)) score += 2;
        else if (hay.includes(tok)) score += 1;
      }
      return { note, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.note);

  if (scored.length === 0) {
    return {
      found: false,
      topicQuery,
      matches: [],
      formattedReply: topicQuery
        ? `Mere saved notes mein "${topicQuery}" wala note nahi mila. Jaise hi add karta hoon bhej dunga — ya aap specific topic bata do?`
        : 'Exact topic nahi samajh aaya — kaunse chapter ke notes chahiye?',
    };
  }

  const top = scored.slice(0, 2);
  const summaryLines = top.map((n) => {
    const snippet = n.text.trim().slice(0, 160);
    return `• *${n.title}* (${n.category}): ${snippet}${n.text.length > 160 ? '…' : ''}`;
  });
  return {
    found: true,
    topicQuery,
    matches: top,
    formattedReply: `Yeh rahe saved notes${topicQuery ? ` (*${topicQuery}*)` : ''}:\n${summaryLines.join('\n')}`,
  };
}

/**
 * Ensures playful banter stays strictly lighthearted, safe, and free of slurs/harassment.
 */
export function sanitizeBanterSafety(text: string): string {
  if (!text.trim()) return '';
  if (UNSAFE_BANTER_PATTERN.test(text)) {
    return 'All good vibes here! Let us keep the banter light and friendly.';
  }
  return text;
}

export function generateDigitalTwinReply(params: {
  tone: AutoPilotTone;
  triggerType: AutoPilotTriggerType;
  contactName: string;
  incomingText: string;
  recentAllowedMessages?: readonly WaMessage[];
  matchedNotes?: NoteLookupResult;
  replyTemplate?: string;
  isGroup?: boolean;
}): string {
  const firstName = params.contactName.trim().split(/\s+/)[0] || 'friend';
  const incomingLower = params.incomingText.toLowerCase();

  // If user configured an explicit custom template, respect it with safe filtering
  if (params.replyTemplate && params.replyTemplate.trim()) {
    const rendered = params.replyTemplate.replace(/\{name\}/gi, firstName).trim();
    return sanitizeBanterSafety(rendered);
  }

  // Notes request uses honest local lookup output adapted to tone
  if (params.triggerType === 'notes_request' && params.matchedNotes) {
    if (!params.matchedNotes.found) {
      if (params.tone === 'formal') {
        return params.matchedNotes.topicQuery
          ? `Hello ${firstName}, I could not find saved notes for "${params.matchedNotes.topicQuery}" right now. I will check and share them once available.`
          : `Hello ${firstName}, could you confirm which chapter's notes you need? I will check my saved files.`;
      }
      if (params.tone === 'playful_banter') {
        return params.matchedNotes.topicQuery
          ? `Plot twist ${firstName} — "${params.matchedNotes.topicQuery}" ke notes abhi library mein missing hain! Milte hi supply karta hoon.`
          : `Bhai topic toh bata, invisible chapter ke notes kaise bhejun?`;
      }
      return params.matchedNotes.formattedReply;
    }

    if (params.tone === 'formal') {
      return `Hello ${firstName}, here are my saved notes:\n${params.matchedNotes.formattedReply.replace(/^Yeh rahe[^\n]*\n/, '')}`;
    }
    if (params.tone === 'playful_banter') {
      return `Le ${firstName}, topper delivery service:\n${params.matchedNotes.formattedReply.replace(/^Yeh rahe[^\n]*\n/, '')}\n(Credits: caffeine + last-minute revision)`;
    }
    return params.matchedNotes.formattedReply;
  }

  // Detect greeting subtype (GM / GN / Namaste / Evening)
  if (params.triggerType === 'greeting') {
    const isNight = /\b(good night|gn|shubh ratri)\b/i.test(incomingLower);
    const isEvening = /\b(good evening|evening)\b/i.test(incomingLower);
    const isNamaste = /\b(namaste|pranam)\b/i.test(incomingLower);

    if (params.tone === 'formal') {
      if (isNight) return `Good night, ${firstName}. Have a restful evening.`;
      if (isEvening) return `Good evening, ${firstName}. Hope your day went well.`;
      if (isNamaste) return `Namaste ${firstName}. Hope you are doing well.`;
      return `Good morning, ${firstName}. Wishing you a productive day ahead.`;
    }
    if (params.tone === 'playful_banter') {
      if (isNight) return `Good night ${firstName}! Phone side mein rakh dena warna subah phir alarm snooze hoga.`;
      if (isEvening) return `Good evening ${firstName}! Chai break hua ya abhi bhi pending hai?`;
      return `GM ${firstName}! Neend khul gayi ya sirf auto-pilot mode mein message bheja?`;
    }
    // casual Hinglish
    if (isNight) return `Good night ${firstName}! Kal milte hain.`;
    if (isEvening) return `Good evening ${firstName}! Sab badhiya?`;
    if (isNamaste) return `Namaste ${firstName}! Kaise ho?`;
    return `Good morning ${firstName}! Hope aaj ka din mast jaaye.`;
  }

  // Custom keyword / context-aware Digital Twin reply (using only allowed recent context)
  const lastAllowedFromMe = params.recentAllowedMessages
    ?.slice()
    .reverse()
    .find((m) => m.sender === 'me' && m.text?.trim());
  const mirrorsHinglish = Boolean(
    /\b(bhai|kahan|hai|hoon|kar|nahi|haan|abhi|free|baje|kal|aaj)\b/i.test(
      `${params.incomingText} ${lastAllowedFromMe?.text || ''}`,
    ),
  );

  if (/\b(kahan hai|where are you)\b/i.test(incomingLower)) {
    if (params.tone === 'formal') {
      return `Hi ${firstName}, I am currently occupied and will update you shortly.`;
    }
    if (params.tone === 'playful_banter') {
      return `${firstName}, radar se bahar nahi hoon — bas zindagi ke traffic mein thoda stuck! Batata hoon 5 min mein.`;
    }
    return mirrorsHinglish
      ? `Abhi busy hoon ${firstName}, thodi der mein update karta hoon.`
      : `Hey ${firstName}, tied up for a bit — will update you shortly.`;
  }

  if (params.tone === 'formal') {
    return `Thank you for your message, ${firstName}. I will review and get back to you shortly.`;
  }
  if (params.tone === 'playful_banter') {
    return params.isGroup
      ? `Noted team! Jarvis ne mera attendance mark kar liya — real reply coming up after this coffee.`
      : `Message received ${firstName}! Brain abhi 1% battery pe chal raha hai, reply on the way.`;
  }
  return mirrorsHinglish
    ? `Dekh liya ${firstName}, bas thodi der mein proper reply karta hoon.`
    : `Got your message ${firstName}, will reply properly in a moment!`;
}

export function doesRuleMatchIncoming(
  rule: AutoPilotRule,
  sender: string,
  threadId: string | undefined,
  messageText: string,
): boolean {
  if (!rule.enabled) return false;
  if (rule.triggerType === 'scheduled_event') return false;

  // Scope check
  if (rule.scope === 'contact' && rule.targetName?.trim()) {
    const targetLower = rule.targetName.trim().toLowerCase();
    const senderLower = sender.trim().toLowerCase();
    const idMatch = Boolean(rule.targetThreadId && threadId && rule.targetThreadId === threadId);
    const nameMatch =
      senderLower === targetLower ||
      senderLower.includes(targetLower) ||
      targetLower.includes(senderLower);
    if (!idMatch && !nameMatch) return false;
  }

  const lower = messageText.trim().toLowerCase();
  if (!lower) return false;

  const customKeywords = rule.keywords
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);

  if (rule.triggerType === 'greeting') {
    const pool = customKeywords.length > 0 ? customKeywords : DEFAULT_GREETING_KEYWORDS;
    return pool.some((kw) => {
      if (kw.length <= 2) {
        const re = new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
        return re.test(lower);
      }
      return lower.includes(kw);
    });
  }

  if (rule.triggerType === 'notes_request') {
    const pool = customKeywords.length > 0 ? customKeywords : DEFAULT_NOTES_KEYWORDS;
    const hasCustomHit = pool.some((kw) => lower.includes(kw));
    const hasGenericNotesAsk = /\b(notes?|chapter|summary|pdf|formula|revision)\b/i.test(lower);
    return hasCustomHit || hasGenericNotesAsk;
  }

  // custom_keyword
  if (customKeywords.length === 0) return false;
  return customKeywords.some((kw) => lower.includes(kw));
}

/**
 * Evaluates an incoming WhatsApp message against Auto-Pilot rules.
 * Strictly obeys Master Kill-Switch, Privacy Shield, Anti-Spam Cooldown, and Honest Notes Lookup.
 */
export function evaluateIncomingForAutoPilot(params: {
  enabled: boolean;
  messageText: string;
  sender: string;
  threadId?: string;
  phone?: string;
  isGroup?: boolean;
  notificationKey?: string;
  hasQuickReply?: boolean;
  recentAllowedMessages?: readonly WaMessage[];
  rules: readonly AutoPilotRule[];
  toneProfiles: readonly ContactToneProfile[];
  studyNotes: readonly JarvisNote[];
  excludedChats: ExcludedChatsConfig;
  cooldownHistory: readonly AutoPilotCooldownRecord[];
  nowMs?: number;
  dispatchRemoteInput?: (payload: {
    notificationKey?: string;
    sender: string;
    threadId?: string;
    phone?: string;
    replyText: string;
  }) => AutoPilotRemoteInputResult;
}): AutoPilotEvaluationResult {
  const nowMs = params.nowMs ?? Date.now();
  const timeLabel = formatShortTime(nowMs);

  // 1. Master Kill-Switch stops everything immediately
  if (!params.enabled) {
    return {
      handled: false,
      status: 'Disabled',
      nextCooldownHistory: [...params.cooldownHistory],
      reason: 'JARVIS Auto-Pilot master switch is OFF.',
    };
  }

  // 2. Phase 01 Privacy Shield unconditionally blocks excluded chats BEFORE inspecting text
  if (
    isChatExcluded(
      { sender: params.sender, chatId: params.threadId || '' },
      params.excludedChats,
    )
  ) {
    const blockedEntry: AutoPilotActivityEntry = {
      id: `ap-log-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
      timestampMs: nowMs,
      timeLabel,
      contact: 'Shielded Chat',
      ruleId: 'privacy-shield',
      ruleName: 'Privacy Shield',
      triggerType: 'privacy_shield',
      status: 'Blocked by Privacy Shield',
    };
    return {
      handled: false,
      status: 'Blocked by Privacy Shield',
      logEntry: blockedEntry,
      nextCooldownHistory: [...params.cooldownHistory],
      reason: 'Skipped unconditionally by Phase 01 Privacy Shield.',
    };
  }

  // 3. Find first matching enabled rule
  const matchedRule = params.rules.find((rule) =>
    doesRuleMatchIncoming(rule, params.sender, params.threadId, params.messageText),
  );
  if (!matchedRule) {
    return {
      handled: false,
      status: 'No Match',
      nextCooldownHistory: [...params.cooldownHistory],
      reason: 'No active Auto-Pilot rule matched this message.',
    };
  }

  // 4. Notes lookup (honest, never fabricates)
  const noteLookup =
    matchedRule.triggerType === 'notes_request'
      ? findMatchingStudyNotes(params.messageText, params.studyNotes)
      : undefined;

  // 5. Resolve Digital Twin tone profile (contact override -> rule tone -> casual)
  const resolvedTone = getContactTone(
    params.toneProfiles,
    params.sender,
    matchedRule.tone ?? 'casual',
  );

  const replyText = sanitizeBanterSafety(
    generateDigitalTwinReply({
      tone: resolvedTone,
      triggerType: matchedRule.triggerType,
      contactName: params.sender,
      incomingText: params.messageText,
      recentAllowedMessages: params.recentAllowedMessages,
      matchedNotes: noteLookup,
      replyTemplate: matchedRule.replyTemplate,
      isGroup: params.isGroup,
    }),
  );

  // 6. Mode: suggest (default) -> generate draft card, never auto-send
  if (matchedRule.executionMode === 'suggest') {
    const entry: AutoPilotActivityEntry = {
      id: `ap-log-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
      timestampMs: nowMs,
      timeLabel,
      contact: params.sender,
      ruleId: matchedRule.id,
      ruleName: matchedRule.name,
      triggerType: matchedRule.triggerType,
      status: 'Draft Suggested',
      replyPreview: replyText.slice(0, 140),
      noteMatchSummary: noteLookup
        ? noteLookup.found
          ? `Matched ${noteLookup.matches.length} note(s)`
          : 'No matching local note found'
        : undefined,
    };
    return {
      handled: true,
      status: 'Draft Suggested',
      matchedRule,
      replyText,
      noteLookup,
      logEntry: entry,
      nextCooldownHistory: [...params.cooldownHistory],
      reason: 'Draft suggested for review.',
    };
  }

  // 7. Mode: auto_reply -> enforce anti-spam cooldown before any dispatch
  const cooldown = checkAutoPilotCooldown(
    params.cooldownHistory,
    params.threadId || params.sender,
    matchedRule.triggerType,
    nowMs,
  );
  if (!cooldown.allowed) {
    const entry: AutoPilotActivityEntry = {
      id: `ap-log-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
      timestampMs: nowMs,
      timeLabel,
      contact: params.sender,
      ruleId: matchedRule.id,
      ruleName: matchedRule.name,
      triggerType: matchedRule.triggerType,
      status: 'Cooldown Skipped',
      noteMatchSummary: cooldown.reason,
    };
    return {
      handled: false,
      status: 'Cooldown Skipped',
      matchedRule,
      replyText,
      noteLookup,
      logEntry: entry,
      nextCooldownHistory: [...params.cooldownHistory],
      reason: cooldown.reason || 'Skipped by anti-spam cooldown.',
    };
  }

  // 8. Execute real Notification RemoteInput when available; otherwise fall back honestly to Draft Suggested
  const canDispatch = Boolean(params.dispatchRemoteInput);
  if (canDispatch && params.dispatchRemoteInput) {
    const res = params.dispatchRemoteInput({
      notificationKey: params.notificationKey,
      sender: params.sender,
      threadId: params.threadId,
      phone: params.phone,
      replyText,
    });
    if (res.ok && res.mode === 'native_remote_input_reply') {
      const nextHistory = recordAutoPilotCooldown(
        params.cooldownHistory,
        params.threadId || params.sender,
        matchedRule.triggerType,
        nowMs,
      );
      const entry: AutoPilotActivityEntry = {
        id: `ap-log-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
        timestampMs: nowMs,
        timeLabel,
        contact: params.sender,
        ruleId: matchedRule.id,
        ruleName: matchedRule.name,
        triggerType: matchedRule.triggerType,
        status: 'Sent via RemoteInput',
        replyPreview: replyText.slice(0, 140),
      };
      return {
        handled: true,
        status: 'Sent via RemoteInput',
        matchedRule,
        replyText,
        noteLookup,
        logEntry: entry,
        nextCooldownHistory: nextHistory,
        reason: res.message,
      };
    }
  }

  // Honest fallback when RemoteInput is not live (web preview / missing notification key)
  const fallbackEntry: AutoPilotActivityEntry = {
    id: `ap-log-${nowMs}-${Math.random().toString(36).slice(2, 5)}`,
    timestampMs: nowMs,
    timeLabel,
    contact: params.sender,
    ruleId: matchedRule.id,
    ruleName: matchedRule.name,
    triggerType: matchedRule.triggerType,
    status: 'Draft Suggested',
    replyPreview: replyText.slice(0, 140),
    noteMatchSummary: 'RemoteInput unavailable — saved as draft',
  };
  return {
    handled: true,
    status: 'Draft Suggested',
    matchedRule,
    replyText,
    noteLookup,
    logEntry: fallbackEntry,
    nextCooldownHistory: [...params.cooldownHistory],
    reason: 'Live RemoteInput unavailable — suggested draft instead of faking send.',
  };
}
