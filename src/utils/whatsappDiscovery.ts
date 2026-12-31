/**
 * JARVIS Quantum — Phase 03.2
 * Contact Discovery, Smart Chat Search & Intelligent Navigation Engine
 * ---------------------------------------------------------------------------
 * Strictly builds on top of existing Phase 01–13.6 and Reliable Send Engine:
 *  - Reuses ContactsContract bridges from src/lib/nativeBridge.ts
 *  - Reuses Privacy Shield (isChatExcluded) from src/utils/jarvisV2Engine.ts
 *  - Reuses dispatchWhatsAppDraft & buildWhatsAppSafeUrl from src/utils/whatsappAutomation.ts
 *  - Reuses normalizeWaRecipientText from src/utils/whatsappNativeActions.ts
 *  - NEVER accesses private WhatsApp databases or bypasses OS permissions
 *  - NEVER assumes two contacts with identical names are the same person
 *  - NEVER sends or navigates to an uncertain recipient
 */

import {
  executeNativeAppAction,
  hasNativeAppActionExecutor,
  hasNativeContactsPermission,
  openAndroidAppInfoSettings,
  requestNativeContactsPermission,
  searchNativeContacts,
} from '../lib/nativeBridge';
import type { ContactMatch, JarvisContact } from '../types/jarvis';
import { isChatExcluded, type ExcludedChatsConfig } from './jarvisV2Engine';
import type { WaThreadRecord } from './whatsappMode';
import {
  dispatchWhatsAppDraft,
  type WaDispatchDeps,
  type WaDispatchResult,
} from './whatsappAutomation';
import { normalizeWaRecipientText } from './whatsappNativeActions';

export const WA_DISCOVERY_DEFAULT_TIMEOUT_MS = 6_000;
export const WA_DISCOVERY_MAX_RETRIES = 2;
export const WA_DISCOVERY_RETRY_DELAY_MS = 350;
export const WA_EXECUTION_LOG_MAX = 40;

const KINSHIP_ALIASES: Record<string, readonly string[]> = {
  maa: ['mom', 'mother', 'mummy', 'ammi', 'mata'],
  mummy: ['mom', 'mother', 'maa', 'ammi'],
  mom: ['maa', 'mother', 'mummy', 'ammi'],
  ammi: ['mom', 'mother', 'maa', 'mummy'],
  papa: ['dad', 'father', 'abbu', 'pita'],
  dad: ['papa', 'father', 'abbu', 'pita'],
  father: ['papa', 'dad', 'abbu'],
  abbu: ['papa', 'dad', 'father'],
  bhai: ['brother', 'bro'],
  didi: ['sister', 'sis'],
};

export type WaChatSearchFilter = 'all' | 'direct' | 'group' | 'unread';

export type WaDiscoveryStatus =
  | 'found'
  | 'multiple_matches'
  | 'duplicate_names'
  | 'not_found'
  | 'permission_denied'
  | 'whatsapp_unavailable'
  | 'timeout'
  | 'cancelled'
  | 'error';

export type WaNavEventStatus =
  | 'navigated'
  | 'search_opened'
  | 'results_found'
  | 'empty_results'
  | 'loading'
  | 'recipient_mismatch'
  | 'multiple_matches'
  | 'whatsapp_unavailable'
  | 'accessibility_disabled'
  | 'timeout'
  | 'aborted'
  | 'error';

export interface WaDiscoveredContact {
  readonly id: string;
  readonly contactId?: string;
  readonly name: string;
  readonly phone: string;
  readonly canonicalPhoneDigits: string;
  readonly label?: string;
  readonly source: 'native_device' | 'saved_contact' | 'thread' | 'direct_phone';
  readonly kind: 'direct' | 'group';
  readonly threadId?: string;
  readonly whatsappAvailable?: boolean;
  readonly matchScore: number;
  readonly lastMessagePreview?: string;
  readonly timeLabel?: string;
  readonly unreadCount?: number;
  readonly whatsappAvailability?: 'available' | 'unavailable' | 'unknown';
}

export interface WaDiscoveryResult {
  readonly status: WaDiscoveryStatus;
  readonly query: string;
  readonly normalizedQuery: string;
  readonly matches: readonly WaDiscoveredContact[];
  readonly selected?: WaDiscoveredContact;
  readonly hasDuplicateNames: boolean;
  readonly permissionState: 'granted' | 'denied' | 'not_applicable';
  readonly recoveryHint?: string;
  readonly message: string;
}

export interface WaChatSearchResult {
  readonly status: 'ok' | 'empty' | 'loading' | 'timeout' | 'cancelled' | 'error';
  readonly query: string;
  readonly filter: WaChatSearchFilter;
  readonly conversations: readonly WaDiscoveredContact[];
  readonly totalMatches: number;
  readonly groupCount: number;
  readonly excludedCount: number;
  readonly source: 'local_threads' | 'native_accessibility' | 'merged';
  readonly message: string;
}

export interface WaNativeNavEvent {
  readonly ok: boolean;
  readonly status: WaNavEventStatus;
  readonly query?: string;
  readonly recipient?: string;
  readonly message: string;
  readonly results?: readonly {
    title: string;
    subtitle?: string;
    isGroup?: boolean;
  }[];
  readonly timestampMs?: number;
}

export interface WaDiscoveryLogEntry {
  readonly id: string;
  readonly stage:
    | 'permission_check'
    | 'contact_discovery'
    | 'recipient_verification'
    | 'chat_search'
    | 'chat_navigation'
    | 'message_preparation'
    | 'reliable_send'
    | 'recovery'
    | 'cancelled';
  readonly status: string;
  readonly message: string;
  readonly timestampMs: number;
  readonly attempt?: number;
}

export interface WaDiscoveryDeps {
  readonly hasContactsPermission?: () => boolean;
  readonly requestContactsPermission?: () => void;
  readonly openPermissionSettings?: () => boolean;
  readonly searchDeviceContacts?: (query: string) => ContactMatch[];
  readonly isNativeAvailable?: () => boolean;
  readonly executeNative?: (payloadJson: string) => string | null;
  readonly isWhatsAppInstalled?: () => boolean;
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly now?: () => number;
  readonly maxRetries?: number;
  readonly timeoutMs?: number;
  readonly excludedChats?: ExcludedChatsConfig;
  readonly onLog?: (entry: WaDiscoveryLogEntry) => void;
  readonly dispatchDeps?: WaDispatchDeps;
}

export interface WaPipelineInput {
  readonly rawCommand: string;
  readonly query: string;
  readonly mode: 'open_chat' | 'search_chat' | 'prepare_send';
  readonly filter?: WaChatSearchFilter;
  readonly messageBody?: string;
  readonly contacts: readonly JarvisContact[];
  readonly threads: readonly WaThreadRecord[];
  readonly selectedCandidateId?: string;
  readonly autoSend?: boolean;
  readonly signal?: AbortSignal;
  readonly openThreadInHub?: (candidate: WaDiscoveredContact) => boolean;
}

export interface WaPipelineResult {
  readonly ok: boolean;
  readonly stage: WaDiscoveryLogEntry['stage'];
  readonly status:
    | WaDiscoveryStatus
    | WaNavEventStatus
    | 'recipient_verified'
    | 'navigation_dispatched'
    | 'send_handed_off'
    | 'prepared_for_confirm'
    | 'wrong_recipient_blocked';
  readonly message: string;
  readonly discovery?: WaDiscoveryResult;
  readonly search?: WaChatSearchResult;
  readonly verifiedRecipient?: WaDiscoveredContact;
  readonly dispatchResult?: WaDispatchResult;
  readonly logs: readonly WaDiscoveryLogEntry[];
  readonly recoveryAction?: 'request_permission' | 'open_app_settings' | 'select_recipient' | 'retry';
}

export interface WaDiscoveryFunctionSpec {
  readonly name: string;
  readonly description: string;
  readonly parameters: readonly string[];
  readonly riskTier: 'SAFE' | 'CONFIRM';
}

/**
 * Function Registry descriptors exposing Phase 03.2 capabilities
 * to the JARVIS AI Task Planner & Function Registry.
 */
export const WHATSAPP_DISCOVERY_FUNCTIONS: readonly WaDiscoveryFunctionSpec[] = [
  {
    name: 'whatsapp.discover_contact',
    description:
      'Discover WhatsApp contacts via supported Android Contacts APIs, saved contacts, and threads with duplicate-name disambiguation and permission recovery.',
    parameters: ['query', 'contacts', 'threads'],
    riskTier: 'SAFE',
  },
  {
    name: 'whatsapp.search_chats',
    description:
      'Search WhatsApp direct and group conversations by name, alias, or phone number without accessing private databases.',
    parameters: ['query', 'filter', 'threads'],
    riskTier: 'SAFE',
  },
  {
    name: 'whatsapp.open_conversation',
    description:
      'Verify the intended recipient and safely navigate to the matching WhatsApp direct or group chat.',
    parameters: ['query', 'selectedCandidateId', 'signal'],
    riskTier: 'SAFE',
  },
  {
    name: 'whatsapp.navigate_and_prepare',
    description:
      'Run the verified Phase 03.2 pipeline: Discovery -> Recipient Verification -> Chat Navigation -> Existing Reliable Send Engine handoff.',
    parameters: ['query', 'messageBody', 'selectedCandidateId', 'autoSend', 'signal'],
    riskTier: 'CONFIRM',
  },
];

// ---------------------------------------------------------------------------
// Normalization & Phone Helpers
// ---------------------------------------------------------------------------

export function canonicalizePhoneDigits(rawPhone: string): string {
  const digits = (rawPhone || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

export function phoneMatchesQuery(phone: string, query: string): boolean {
  const qDigits = (query || '').replace(/[^\d]/g, '');
  if (qDigits.length < 4) return false;
  const pDigits = canonicalizePhoneDigits(phone);
  if (!pDigits) return false;
  if (pDigits.includes(qDigits)) return true;
  if (qDigits.length >= 10 && pDigits.endsWith(qDigits.slice(-10))) return true;
  return false;
}

export function isLikelyPhoneNumberQuery(rawQuery: string): boolean {
  const trimmed = (rawQuery || '').trim();
  const digits = trimmed.replace(/[^\d]/g, '');
  return digits.length >= 7 && /^[+\d\s().-]+$/.test(trimmed);
}

/**
 * Strips possessive suffixes, trailing punctuation, and navigation noise words
 * from natural-language queries (e.g., "Papa's WhatsApp" -> "Papa", "Dev Team group." -> "Dev Team").
 */
export function cleanDiscoveryQuery(rawQuery: string): string {
  return (rawQuery || '')
    .trim()
    .replace(/[.!?]+$/g, '')
    .replace(/['’]s\b/gi, '')
    .replace(/\b(?:whatsapp|latest|recent|correct|existing)\b/gi, ' ')
    .replace(/\b(?:chat|conversation|convo|thread|messages?|msg)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function expandDiscoveryAliases(rawQuery: string): string[] {
  const clean = normalizeWaRecipientText(cleanDiscoveryQuery(rawQuery));
  if (!clean) return [];
  const terms = new Set<string>([clean]);
  const tokens = clean.split(' ').filter(Boolean);
  for (const token of tokens) {
    const aliases = KINSHIP_ALIASES[token];
    if (aliases) {
      for (const alias of aliases) {
        terms.add(alias);
      }
    }
  }
  const directAliases = KINSHIP_ALIASES[clean];
  if (directAliases) {
    for (const alias of directAliases) terms.add(alias);
  }
  return [...terms];
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('CANCELLED'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('CANCELLED'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function scoreNameMatch(candidateName: string, terms: readonly string[]): number {
  const norm = normalizeWaRecipientText(candidateName);
  if (!norm) return 0;
  const firstToken = norm.split(' ')[0] || '';
  let best = 0;

  for (const term of terms) {
    if (!term) continue;
    if (norm === term) {
      best = Math.max(best, 100);
    } else if (norm.startsWith(`${term} `) || firstToken === term) {
      best = Math.max(best, 88);
    } else if (norm.startsWith(term)) {
      best = Math.max(best, 82);
    } else if (norm.includes(term)) {
      best = Math.max(best, 68);
    }
  }
  return best;
}

function dedupeIdentityKey(item: Pick<WaDiscoveredContact, 'id' | 'name' | 'canonicalPhoneDigits' | 'kind' | 'threadId'>): string {
  // Groups always key by thread/id so two groups never collapse incorrectly
  if (item.kind === 'group') {
    return `g:${item.threadId || item.id}`;
  }
  // Distinct phone numbers are ALWAYS distinct people, even if display names are identical!
  if (item.canonicalPhoneDigits.length >= 8) {
    return `p:${item.canonicalPhoneDigits.slice(-10)}`;
  }
  // Missing phone: keep contactId/id distinct so two phone-less identically named records never silently merge
  return `n:${normalizeWaRecipientText(item.name)}:${item.threadId || item.id}`;
}

export function detectDuplicateDisplayNames(matches: readonly WaDiscoveredContact[]): boolean {
  const byName = new Map<string, Set<string>>();
  for (const m of matches) {
    const norm = normalizeWaRecipientText(m.name);
    if (!norm) continue;
    const set = byName.get(norm) ?? new Set<string>();
    set.add(m.canonicalPhoneDigits.slice(-10) || m.id);
    byName.set(norm, set);
  }
  for (const ids of byName.values()) {
    if (ids.size >= 2) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 1. Contact Discovery Engine
// ---------------------------------------------------------------------------

export function discoverWhatsAppContacts(
  rawQuery: string,
  contacts: readonly JarvisContact[] = [],
  threads: readonly WaThreadRecord[] = [],
  deps: WaDiscoveryDeps = {},
): WaDiscoveryResult {
  const query = rawQuery.trim();
  const isPhoneQuery = isLikelyPhoneNumberQuery(query);
  const cleanedForName = isPhoneQuery ? query : cleanDiscoveryQuery(query);
  const normalizedQuery = isPhoneQuery
    ? canonicalizePhoneDigits(query)
    : normalizeWaRecipientText(cleanedForName);

  if (!query || !normalizedQuery) {
    return {
      status: 'not_found',
      query,
      normalizedQuery: '',
      matches: [],
      hasDuplicateNames: false,
      permissionState: 'not_applicable',
      message: 'Please provide a contact name, group name, or phone number to search.',
    };
  }

  const isNative = deps.isNativeAvailable ?? hasNativeAppActionExecutor;
  const checkPerm = deps.hasContactsPermission ?? hasNativeContactsPermission;
  const searchDevice = deps.searchDeviceContacts ?? searchNativeContacts;
  const excluded = deps.excludedChats;

  let permissionState: WaDiscoveryResult['permissionState'] = 'not_applicable';
  const nativeMatches: ContactMatch[] = [];

  if (isNative()) {
    const granted = checkPerm();
    permissionState = granted ? 'granted' : 'denied';
    if (granted) {
      const deviceHits = searchDevice(isPhoneQuery ? normalizedQuery : cleanedForName);
      if (Array.isArray(deviceHits)) {
        nativeMatches.push(...deviceHits);
      }
    }
  }

  const terms = isPhoneQuery ? [] : expandDiscoveryAliases(cleanedForName);
  const byIdentity = new Map<string, WaDiscoveredContact>();

  const registerCandidate = (cand: WaDiscoveredContact) => {
    if (cand.matchScore <= 0) return;
    if (excluded && isChatExcluded({ sender: cand.name, chatId: cand.threadId || cand.id }, excluded)) {
      return;
    }
    const key = dedupeIdentityKey(cand);
    const existing = byIdentity.get(key);
    if (!existing) {
      byIdentity.set(key, cand);
      return;
    }
    // Merge ONLY when they represent the exact same person/phone identity
    byIdentity.set(key, {
      ...existing,
      threadId: existing.threadId || cand.threadId,
      contactId: existing.contactId || cand.contactId,
      label: existing.label || cand.label,
      lastMessagePreview: existing.lastMessagePreview || cand.lastMessagePreview,
      timeLabel: existing.timeLabel || cand.timeLabel,
      unreadCount: existing.unreadCount ?? cand.unreadCount,
      whatsappAvailable: existing.whatsappAvailable ?? cand.whatsappAvailable,
      matchScore: Math.max(existing.matchScore, cand.matchScore),
    });
  };

  // A. Existing WhatsApp threads (includes direct + group conversations)
  for (const t of threads) {
    const nameScore = isPhoneQuery ? 0 : scoreNameMatch(t.contactName, terms);
    const phoneScore =
      t.kind === 'direct' && phoneMatchesQuery(t.phone, query) ? 98 : 0;
    const score = Math.max(nameScore, phoneScore);
    if (score <= 0) continue;

    registerCandidate({
      id: t.id,
      contactId: t.contactId,
      name: t.contactName,
      phone: t.phone,
      canonicalPhoneDigits: t.kind === 'direct' ? canonicalizePhoneDigits(t.phone) : '',
      source: 'thread',
      kind: t.kind,
      threadId: t.id,
      whatsappAvailable: true,
      matchScore: score,
      lastMessagePreview: t.lastMessage,
      timeLabel: t.timeLabel,
      unreadCount: t.unreadCount,
    });
  }

  // B. Saved contacts (localStorage / synced phone contacts)
  for (const c of contacts) {
    const nameScore = isPhoneQuery ? 0 : scoreNameMatch(c.name, terms);
    const phones = c.phones?.length ? c.phones : [{ number: c.phone, label: c.label }];
    for (const entry of phones) {
      const phoneScore = phoneMatchesQuery(entry.number, query) ? 98 : 0;
      const score = Math.max(nameScore, phoneScore);
      if (score <= 0) continue;

      registerCandidate({
        id: `${c.id}:${canonicalizePhoneDigits(entry.number)}`,
        contactId: c.platformContactId || c.id,
        name: c.name,
        phone: entry.number,
        canonicalPhoneDigits: canonicalizePhoneDigits(entry.number),
        label: entry.label || c.label,
        source: 'saved_contact',
        kind: 'direct',
        whatsappAvailable: c.whatsappAvailable,
        whatsappAvailability: c.whatsappAvailability ?? 'unknown',
        matchScore: score,
      });
    }
  }

  // C. Live Android ContactsContract results (when READ_CONTACTS granted)
  for (const nm of nativeMatches) {
    const nameScore = isPhoneQuery ? 0 : scoreNameMatch(nm.name, terms);
    const phones = nm.phones?.length ? nm.phones : [{ number: nm.phone, label: nm.label }];
    for (const entry of phones) {
      const phoneScore = phoneMatchesQuery(entry.number, query) ? 98 : 0;
      const score = Math.max(nameScore, phoneScore, isPhoneQuery ? 0 : 65);
      const digits = canonicalizePhoneDigits(entry.number);
      registerCandidate({
        id: `native-${digits || nm.name.trim().toLowerCase()}`,
        contactId: nm.platformContactId,
        name: nm.name,
        phone: entry.number,
        canonicalPhoneDigits: digits,
        label: entry.label || nm.label,
        source: 'native_device',
        kind: 'direct',
        whatsappAvailable: nm.whatsappAvailable,
        whatsappAvailability:
          nm.whatsappAvailability ??
          (nm.whatsappAvailable ? 'available' : 'unknown'),
        matchScore: score,
      });
    }
  }

  const matches = [...byIdentity.values()].sort((a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    if (Boolean(b.threadId) !== Boolean(a.threadId)) return b.threadId ? 1 : -1;
    return a.name.localeCompare(b.name);
  });

  // D. Direct unsaved phone number support (never blocks valid E.164 / 10-digit Indian numbers)
  if (matches.length === 0 && isPhoneQuery && normalizedQuery.length >= 10) {
    const formatted = query.startsWith('+') ? query : `+${normalizedQuery}`;
    const direct: WaDiscoveredContact = {
      id: `phone_${normalizedQuery}`,
      name: formatted,
      phone: formatted,
      canonicalPhoneDigits: normalizedQuery,
      source: 'direct_phone',
      kind: 'direct',
      matchScore: 95,
    };
    return {
      status: 'found',
      query,
      normalizedQuery,
      matches: [direct],
      selected: direct,
      hasDuplicateNames: false,
      permissionState,
      message: `Prepared direct WhatsApp lookup for ${formatted}.`,
    };
  }

  // E. Permission denied with zero local hits -> honest recovery response
  if (matches.length === 0 && permissionState === 'denied') {
    return {
      status: 'permission_denied',
      query,
      normalizedQuery,
      matches: [],
      hasDuplicateNames: false,
      permissionState: 'denied',
      recoveryHint:
        'Grant Contacts permission (READ_CONTACTS) to discover phone contacts, or search by exact phone number.',
      message: `Contacts permission is denied — cannot search Android phone contacts for "${query}".`,
    };
  }

  if (matches.length === 0) {
    return {
      status: 'not_found',
      query,
      normalizedQuery,
      matches: [],
      hasDuplicateNames: false,
      permissionState,
      recoveryHint:
        permissionState === 'denied'
          ? 'Allow Contacts access to widen discovery.'
          : 'Try full name, group name, or a 10-digit phone number.',
      message: `No matching WhatsApp contact or conversation found for "${query}".`,
    };
  }

  const hasDuplicateNames = detectDuplicateDisplayNames(matches);

  // STRICT RULE: Never assume two contacts with identical names are the same person!
  if (hasDuplicateNames) {
    return {
      status: 'duplicate_names',
      query,
      normalizedQuery,
      matches,
      hasDuplicateNames: true,
      permissionState,
      recoveryHint: 'Select the exact phone number or label before opening or sending.',
      message: `Found ${matches.length} contacts with duplicate names matching "${query}". Choose the exact person first.`,
    };
  }

  if (matches.length === 1) {
    return {
      status: 'found',
      query,
      normalizedQuery,
      matches,
      selected: matches[0],
      hasDuplicateNames: false,
      permissionState,
      message: `Matched ${matches[0].name}${matches[0].phone ? ` (${matches[0].phone})` : ''}.`,
    };
  }

  // If exactly one contact is an exact full-name or exact phone match AND no duplicates share its name, select safely
  const topScore = matches[0].matchScore;
  const topTier = matches.filter((m) => m.matchScore === topScore);
  if (topScore >= 98 && topTier.length === 1) {
    return {
      status: 'found',
      query,
      normalizedQuery,
      matches,
      selected: topTier[0],
      hasDuplicateNames: false,
      permissionState,
      message: `Exact match found: ${topTier[0].name}${topTier[0].phone ? ` (${topTier[0].phone})` : ''}.`,
    };
  }

  return {
    status: 'multiple_matches',
    query,
    normalizedQuery,
    matches,
    hasDuplicateNames: false,
    permissionState,
    recoveryHint: 'Select the intended recipient before continuing.',
    message: `Multiple matches found for "${query}" (${matches.map((m) => m.name).slice(0, 4).join(', ')}). Choose one.`,
  };
}

/**
 * Verifies a user-chosen or auto-resolved recipient against the active discovery result.
 * Blocks uncertain/duplicate/unmatched targets before navigation or send handoff.
 */
export function verifySelectedRecipient(
  discovery: WaDiscoveryResult,
  selectedCandidateId?: string,
): { ok: boolean; recipient?: WaDiscoveredContact; reason: string } {
  if (discovery.status === 'permission_denied') {
    return { ok: false, reason: discovery.message };
  }
  if (discovery.matches.length === 0) {
    return { ok: false, reason: `No verified recipient available for "${discovery.query}".` };
  }

  if (selectedCandidateId) {
    const picked = discovery.matches.find(
      (m) => m.id === selectedCandidateId || m.threadId === selectedCandidateId || m.contactId === selectedCandidateId,
    );
    if (!picked) {
      return {
        ok: false,
        reason: 'Selected recipient does not match the verified discovery results — stopped safely.',
      };
    }
    return { ok: true, recipient: picked, reason: `Recipient verified: ${picked.name}.` };
  }

  if (discovery.status === 'duplicate_names') {
    return {
      ok: false,
      reason: 'Duplicate contact names detected — explicit user selection required.',
    };
  }

  if (discovery.status === 'multiple_matches') {
    return {
      ok: false,
      reason: 'Multiple contacts match — explicit user selection required.',
    };
  }

  if (discovery.status === 'found' && discovery.selected) {
    return {
      ok: true,
      recipient: discovery.selected,
      reason: `Recipient verified: ${discovery.selected.name}.`,
    };
  }

  return { ok: false, reason: 'Recipient could not be uniquely verified.' };
}

/**
 * Triggers Android READ_CONTACTS recovery request or opens App Info Settings.
 */
export function recoverContactsPermission(
  mode: 'request' | 'settings',
  deps: Pick<WaDiscoveryDeps, 'requestContactsPermission' | 'openPermissionSettings'> = {},
): { triggered: boolean; message: string } {
  if (mode === 'settings') {
    const openSettings = deps.openPermissionSettings ?? openAndroidAppInfoSettings;
    const ok = openSettings();
    return {
      triggered: ok,
      message: ok
        ? 'Opened Android App Info — enable Contacts permission and retry.'
        : 'Open Android Settings → Apps → JARVIS → Permissions → Contacts.',
    };
  }
  const req = deps.requestContactsPermission ?? requestNativeContactsPermission;
  req();
  return {
    triggered: true,
    message: 'Requested Contacts permission — allow access and search again.',
  };
}

// ---------------------------------------------------------------------------
// 2. Smart WhatsApp Chat Search
// ---------------------------------------------------------------------------

export function searchWhatsAppConversations(
  rawQuery: string,
  threads: readonly WaThreadRecord[] = [],
  options: {
    filter?: WaChatSearchFilter;
    excludedChats?: ExcludedChatsConfig;
    loading?: boolean;
  } = {},
): WaChatSearchResult {
  const filter = options.filter ?? 'all';
  const query = rawQuery.trim();
  const isPhone = isLikelyPhoneNumberQuery(query);
  const cleaned = isPhone ? query : cleanDiscoveryQuery(query);

  if (options.loading) {
    return {
      status: 'loading',
      query,
      filter,
      conversations: [],
      totalMatches: 0,
      groupCount: 0,
      excludedCount: 0,
      source: 'local_threads',
      message: 'Searching WhatsApp conversations…',
    };
  }

  const wantsGroupOnly =
    filter === 'group' || /\bgroup\b/i.test(query);
  const terms = isPhone ? [] : expandDiscoveryAliases(cleaned.replace(/\bgroup\b/gi, ' ').trim());

  let excludedCount = 0;
  const matched: WaDiscoveredContact[] = [];

  for (const t of threads) {
    if (options.excludedChats && isChatExcluded({ sender: t.contactName, chatId: t.id }, options.excludedChats)) {
      excludedCount += 1;
      continue;
    }
    if (filter === 'direct' && t.kind !== 'direct') continue;
    if (wantsGroupOnly && t.kind !== 'group') continue;
    if (filter === 'unread' && t.unreadCount <= 0) continue;

    let score = 0;
    if (!query || (terms.length === 0 && !isPhone)) {
      score = 60;
    } else if (isPhone) {
      score = t.kind === 'direct' && phoneMatchesQuery(t.phone, query) ? 100 : 0;
    } else {
      const nameScore = scoreNameMatch(t.contactName, terms);
      const memberScore =
        t.kind === 'group' &&
        (t.groupMembers || []).some((m) => scoreNameMatch(m, terms) > 0)
          ? 62
          : 0;
      const previewScore =
        t.lastMessage &&
        terms.some((term) => term.length >= 3 && t.lastMessage.toLowerCase().includes(term))
          ? 45
          : 0;
      score = Math.max(nameScore, memberScore, previewScore);
    }

    if (score <= 0) continue;

    matched.push({
      id: t.id,
      contactId: t.contactId,
      name: t.contactName,
      phone: t.phone,
      canonicalPhoneDigits: t.kind === 'direct' ? canonicalizePhoneDigits(t.phone) : '',
      source: 'thread',
      kind: t.kind,
      threadId: t.id,
      whatsappAvailable: true,
      matchScore: score,
      lastMessagePreview: t.lastMessage,
      timeLabel: t.timeLabel,
      unreadCount: t.unreadCount,
    });
  }

  matched.sort((a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    if ((b.unreadCount ?? 0) !== (a.unreadCount ?? 0)) {
      return (b.unreadCount ?? 0) - (a.unreadCount ?? 0);
    }
    return a.name.localeCompare(b.name);
  });

  const groupCount = matched.filter((m) => m.kind === 'group').length;

  if (matched.length === 0) {
    const shieldNote =
      excludedCount > 0 ? ` (${excludedCount} skipped by Privacy Shield.)` : '';
    return {
      status: 'empty',
      query,
      filter: wantsGroupOnly ? 'group' : filter,
      conversations: [],
      totalMatches: 0,
      groupCount: 0,
      excludedCount,
      source: 'local_threads',
      message: `No WhatsApp ${wantsGroupOnly ? 'group ' : ''}conversations matched "${query || 'filter'}".${shieldNote}`,
    };
  }

  return {
    status: 'ok',
    query,
    filter: wantsGroupOnly ? 'group' : filter,
    conversations: matched,
    totalMatches: matched.length,
    groupCount,
    excludedCount,
    source: 'local_threads',
    message: `Found ${matched.length} conversation(s)${groupCount > 0 ? ` (${groupCount} group)` : ''}.`,
  };
}

// ---------------------------------------------------------------------------
// 3. Native Event Parser (jarvis-whatsapp-nav-result)
// ---------------------------------------------------------------------------

const VALID_NAV_STATUSES: ReadonlySet<string> = new Set([
  'navigated',
  'search_opened',
  'results_found',
  'empty_results',
  'loading',
  'recipient_mismatch',
  'multiple_matches',
  'whatsapp_unavailable',
  'accessibility_disabled',
  'timeout',
  'aborted',
  'error',
]);

export function parseWaNavEventDetail(rawDetail: unknown): WaNativeNavEvent | null {
  if (!rawDetail || typeof rawDetail !== 'object') return null;
  const obj = rawDetail as Record<string, unknown>;
  const rawStatus = obj.status;
  if (typeof rawStatus !== 'string' || !VALID_NAV_STATUSES.has(rawStatus)) {
    return null;
  }
  const status = rawStatus as WaNavEventStatus;
  const results = Array.isArray(obj.results)
    ? obj.results
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object' && typeof (r as Record<string, unknown>).title === 'string'))
        .map((r) => ({
          title: String(r.title).trim(),
          subtitle: typeof r.subtitle === 'string' ? r.subtitle.trim() : undefined,
          isGroup: Boolean(r.isGroup),
        }))
    : undefined;

  return {
    ok: status === 'navigated' || status === 'search_opened' || status === 'results_found' ? Boolean(obj.ok) : false,
    status,
    query: typeof obj.query === 'string' ? obj.query.trim() : undefined,
    recipient: typeof obj.recipient === 'string' ? obj.recipient.trim() : undefined,
    message: typeof obj.message === 'string' && obj.message.trim()
      ? obj.message.trim()
      : `WhatsApp navigation status: ${status.replace(/_/g, ' ')}.`,
    results,
    timestampMs: typeof obj.timestampMs === 'number' && Number.isFinite(obj.timestampMs)
      ? obj.timestampMs
      : undefined,
  };
}

// ---------------------------------------------------------------------------
// 4. Unified Reliable Pipeline:
//    Command -> Discovery -> Verification -> Navigation -> Message Prep -> Reliable Send Engine
// ---------------------------------------------------------------------------

function sanitizeLogText(text: string): string {
  // Never log OTP/PIN/password-like tokens in execution logs
  if (/\b(otp|mpin|upi\s*pin|cvv|password)\b/i.test(text)) {
    return '[redacted sensitive text]';
  }
  return text.slice(0, 180);
}

export async function runWhatsAppDiscoveryNavigationPipeline(
  input: WaPipelineInput,
  deps: WaDiscoveryDeps = {},
): Promise<WaPipelineResult> {
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? defaultSleep;
  const maxRetries = Math.max(0, Math.min(deps.maxRetries ?? WA_DISCOVERY_MAX_RETRIES, 3));
  const timeoutMs = Math.max(500, deps.timeoutMs ?? WA_DISCOVERY_DEFAULT_TIMEOUT_MS);
  const startedAt = now();
  const logs: WaDiscoveryLogEntry[] = [];

  const log = (
    stage: WaDiscoveryLogEntry['stage'],
    status: string,
    message: string,
    attempt?: number,
  ) => {
    const entry: WaDiscoveryLogEntry = {
      id: `wadl_${now()}_${logs.length + 1}`,
      stage,
      status,
      message: sanitizeLogText(message),
      timestampMs: now(),
      ...(attempt !== undefined ? { attempt } : {}),
    };
    if (logs.length < WA_EXECUTION_LOG_MAX) {
      logs.push(entry);
    }
    deps.onLog?.(entry);
  };

  const checkAbortOrTimeout = (): WaPipelineResult | null => {
    if (input.signal?.aborted) {
      log('cancelled', 'cancelled', 'Navigation cancelled by user.');
      return {
        ok: false,
        stage: 'cancelled',
        status: 'cancelled',
        message: 'WhatsApp discovery/navigation cancelled.',
        logs,
      };
    }
    if (now() - startedAt > timeoutMs) {
      log('chat_navigation', 'timeout', `Timed out after ${timeoutMs}ms.`);
      return {
        ok: false,
        stage: 'chat_navigation',
        status: 'timeout',
        message: `Timed out waiting for WhatsApp (${Math.round(timeoutMs / 1000)}s) — please retry.`,
        logs,
        recoveryAction: 'retry',
      };
    }
    return null;
  };

  // Safe recovery if WhatsApp is known to be unavailable
  if (deps.isWhatsAppInstalled && !deps.isWhatsAppInstalled()) {
    log('recovery', 'whatsapp_unavailable', 'WhatsApp (or WhatsApp Business) is not installed.');
    return {
      ok: false,
      stage: 'recovery',
      status: 'whatsapp_unavailable',
      message: 'WhatsApp is not installed or unavailable on this device.',
      logs,
    };
  }

  // Mode: Smart Chat Search
  if (input.mode === 'search_chat') {
    const aborted = checkAbortOrTimeout();
    if (aborted) return aborted;

    const search = searchWhatsAppConversations(input.query, input.threads, {
      filter: input.filter,
      excludedChats: deps.excludedChats,
    });
    log('chat_search', search.status, search.message);

    // Optional native Accessibility search trigger when APK bridge is available
    const isNative = deps.isNativeAvailable ?? hasNativeAppActionExecutor;
    const execNative = deps.executeNative ?? executeNativeAppAction;
    if (isNative() && input.query.trim()) {
      for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
        const stopCheck = checkAbortOrTimeout();
        if (stopCheck) return stopCheck;

        const payload = JSON.stringify({
          appId: 'com.whatsapp',
          action: 'search_chats',
          safetyLevel: 'SAFE',
          params: {
            query: cleanDiscoveryQuery(input.query) || input.query.trim(),
            isGroup: input.filter === 'group' || /\bgroup\b/i.test(input.query),
          },
        });
        const raw = execNative(payload);
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as { ok?: boolean; status?: string; message?: string };
            if (parsed.status === 'APP_NOT_INSTALLED') {
              log('recovery', 'whatsapp_unavailable', parsed.message || 'WhatsApp not installed.');
              return {
                ok: false,
                stage: 'recovery',
                status: 'whatsapp_unavailable',
                message: parsed.message || 'WhatsApp is not installed.',
                search,
                logs,
              };
            }
            if (parsed.ok) {
              log('chat_navigation', 'search_opened', parsed.message || 'Triggered native WhatsApp search.', attempt);
              break;
            }
            if (parsed.status === 'loading' && attempt <= maxRetries) {
              log('chat_navigation', 'loading', 'WhatsApp is still loading — retrying search.', attempt);
              try {
                await sleep(WA_DISCOVERY_RETRY_DELAY_MS, input.signal);
              } catch {
                return checkAbortOrTimeout() ?? {
                  ok: false,
                  stage: 'cancelled',
                  status: 'cancelled',
                  message: 'Cancelled during WhatsApp loading retry.',
                  logs,
                };
              }
              continue;
            }
          } catch {
            // Fall back honestly to local conversation results
          }
        }
        break;
      }
    }

    return {
      ok: search.status === 'ok',
      stage: 'chat_search',
      status: search.status === 'ok' ? 'results_found' : search.status === 'empty' ? 'empty_results' : 'error',
      message: search.message,
      search,
      logs,
    };
  }

  // Step 1: Contact Discovery (bounded retries for loading states)
  let discovery: WaDiscoveryResult | null = null;
  for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
    const stopCheck = checkAbortOrTimeout();
    if (stopCheck) return stopCheck;

    discovery = discoverWhatsAppContacts(input.query, input.contacts, input.threads, deps);
    log('contact_discovery', discovery.status, discovery.message, attempt);

    if (discovery.status !== 'not_found' || attempt > maxRetries) {
      break;
    }
    try {
      await sleep(WA_DISCOVERY_RETRY_DELAY_MS, input.signal);
    } catch {
      log('cancelled', 'cancelled', 'Cancelled during contact discovery retry.');
      return {
        ok: false,
        stage: 'cancelled',
        status: 'cancelled',
        message: 'WhatsApp contact discovery cancelled.',
        logs,
      };
    }
  }

  if (!discovery) {
    return {
      ok: false,
      stage: 'contact_discovery',
      status: 'error',
      message: 'Contact discovery returned no result.',
      logs,
    };
  }

  if (discovery.status === 'permission_denied') {
    return {
      ok: false,
      stage: 'permission_check',
      status: 'permission_denied',
      message: discovery.message,
      discovery,
      logs,
      recoveryAction: 'request_permission',
    };
  }

  // Step 2: Recipient Verification (NEVER navigate/send to uncertain or duplicate recipient!)
  const verification = verifySelectedRecipient(discovery, input.selectedCandidateId);
  log(
    'recipient_verification',
    verification.ok ? 'recipient_verified' : discovery.status,
    verification.reason,
  );

  if (!verification.ok || !verification.recipient) {
    return {
      ok: false,
      stage: 'recipient_verification',
      status:
        discovery.status === 'duplicate_names'
          ? 'duplicate_names'
          : discovery.status === 'multiple_matches'
            ? 'multiple_matches'
            : discovery.status === 'not_found'
              ? 'not_found'
              : 'wrong_recipient_blocked',
      message: verification.reason,
      discovery,
      logs,
      recoveryAction:
        discovery.status === 'duplicate_names' || discovery.status === 'multiple_matches'
          ? 'select_recipient'
          : 'retry',
    };
  }

  const verified = verification.recipient;

  // Enforce Privacy Shield unconditionally before navigation or send preparation
  if (
    deps.excludedChats &&
    isChatExcluded({ sender: verified.name, chatId: verified.threadId || verified.id }, deps.excludedChats)
  ) {
    log('recipient_verification', 'blocked_privacy_shield', `Blocked by Privacy Shield for "${verified.name}".`);
    return {
      ok: false,
      stage: 'recipient_verification',
      status: 'wrong_recipient_blocked',
      message: `Skipped "${verified.name}" — blocked by Privacy Shield.`,
      discovery,
      logs,
    };
  }

  const stopBeforeNav = checkAbortOrTimeout();
  if (stopBeforeNav) return stopBeforeNav;

  // Step 3: Chat Navigation
  if (input.mode === 'open_chat') {
    const openedInHub = input.openThreadInHub?.(verified) ?? false;
    const isNative = deps.isNativeAvailable ?? hasNativeAppActionExecutor;
    const execNative = deps.executeNative ?? executeNativeAppAction;

    if (isNative()) {
      const payload = JSON.stringify({
        appId: 'com.whatsapp',
        action: 'open_chat',
        safetyLevel: 'SAFE',
        params: {
          recipient: verified.name,
          phone: verified.phone,
          isGroup: verified.kind === 'group',
        },
      });
      const raw = execNative(payload);
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as { ok?: boolean; status?: string; message?: string };
          if (parsed.status === 'APP_NOT_INSTALLED') {
            log('recovery', 'whatsapp_unavailable', parsed.message || 'WhatsApp not installed.');
            return {
              ok: false,
              stage: 'recovery',
              status: 'whatsapp_unavailable',
              message: parsed.message || 'WhatsApp is not installed.',
              discovery,
              verifiedRecipient: verified,
              logs,
            };
          }
          log('chat_navigation', parsed.ok ? 'navigation_dispatched' : 'error', parsed.message || 'Attempted WhatsApp chat navigation.');
          return {
            ok: Boolean(parsed.ok),
            stage: 'chat_navigation',
            status: parsed.ok ? 'navigation_dispatched' : 'error',
            message: parsed.message || `Opening WhatsApp chat for ${verified.name}.`,
            discovery,
            verifiedRecipient: verified,
            logs,
          };
        } catch {
          // Fall through to honest hub / draft fallback
        }
      }
    }

    if (openedInHub) {
      log('chat_navigation', 'navigated', `Opened ${verified.name} inside WhatsApp Hub.`);
      return {
        ok: true,
        stage: 'chat_navigation',
        status: 'navigated',
        message: `Opened conversation with ${verified.name}${verified.phone ? ` (${verified.phone})` : ''}.`,
        discovery,
        verifiedRecipient: verified,
        logs,
      };
    }

    const openRes = dispatchWhatsAppDraft(
      {
        recipientName: verified.name,
        recipientPhone: verified.phone,
        openOnly: true,
      },
      deps.dispatchDeps,
    );
    log('chat_navigation', openRes.ok ? 'navigation_dispatched' : 'error', openRes.message);
    return {
      ok: openRes.ok,
      stage: 'chat_navigation',
      status: openRes.ok ? 'navigation_dispatched' : 'error',
      message: openRes.message,
      discovery,
      verifiedRecipient: verified,
      dispatchResult: openRes,
      logs,
    };
  }

  // Step 4: Existing Message Preparation -> Step 5: Existing Reliable Send Engine (UNMODIFIED!)
  const body = (input.messageBody || '').trim();
  if (!body) {
    log('message_preparation', 'prepared_for_confirm', `Verified ${verified.name}; waiting for message text.`);
    return {
      ok: true,
      stage: 'message_preparation',
      status: 'prepared_for_confirm',
      message: `Verified ${verified.name}. Enter your message to continue to the 3-second undo queue.`,
      discovery,
      verifiedRecipient: verified,
      logs,
    };
  }

  log('message_preparation', 'prepared', `Prepared draft for verified recipient ${verified.name}.`);

  const stopBeforeSend = checkAbortOrTimeout();
  if (stopBeforeSend) return stopBeforeSend;

  const dispatchResult = dispatchWhatsAppDraft(
    {
      recipientName: verified.name,
      recipientPhone: verified.phone,
      text: body,
      autoSend: input.autoSend,
    },
    deps.dispatchDeps,
  );
  log('reliable_send', dispatchResult.mode || dispatchResult.status, dispatchResult.message);

  return {
    ok: dispatchResult.ok,
    stage: 'reliable_send',
    status: dispatchResult.ok ? 'send_handed_off' : 'error',
    message: dispatchResult.message,
    discovery,
    verifiedRecipient: verified,
    dispatchResult,
    logs,
  };
}
