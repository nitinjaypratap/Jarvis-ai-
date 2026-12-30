/**
 * Pure Thread Helpers for Phase 06 — Native WhatsApp Chat Experience.
 * Decoupled for deterministic node:test verification.
 */

import type { WaMessage, WaTickStatus } from './whatsappMode';

export type VoicePlaybackSpeed = 1 | 1.5 | 2;

export interface GroupedThreadMessage {
  message: WaMessage;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
}

export interface ThreadDateSection {
  key: string;
  label: string;
  items: GroupedThreadMessage[];
}

export interface StatusTickMeta {
  status: WaTickStatus;
  label: string;
  colorClass: string;
  kind: 'clock' | 'single' | 'double_grey' | 'double_blue';
}

const GROUP_SENDER_COLORS = [
  '#25d366',
  '#53bdeb',
  '#fbbf24',
  '#f472b6',
  '#a78bfa',
  '#fb923c',
  '#2dd4bf',
] as const;

function startOfLocalDayMs(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function getLocalDateKey(timestampMs: number): string {
  const d = new Date(timestampMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDateSeparatorLabel(
  timestampMs: number,
  nowMs: number = Date.now(),
): string {
  if (!Number.isFinite(timestampMs)) return 'Today';
  const msgDay = startOfLocalDayMs(timestampMs);
  const todayDay = startOfLocalDayMs(nowMs);
  const diffDays = Math.round((todayDay - msgDay) / 86_400_000);

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';

  const msgDate = new Date(timestampMs);
  const nowYear = new Date(nowMs).getFullYear();
  return msgDate.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(msgDate.getFullYear() !== nowYear ? { year: 'numeric' } : {}),
  });
}

/**
 * Groups messages chronologically into date separator sections and annotates
 * consecutive-sender runs so speech-bubble tails and spacing look authentic.
 */
export function groupMessagesByDate(
  messages: readonly WaMessage[],
  nowMs: number = Date.now(),
): ThreadDateSection[] {
  const sorted = [...messages].sort((a, b) => a.timestampMs - b.timestampMs);
  const sections: ThreadDateSection[] = [];
  const sectionMap = new Map<string, ThreadDateSection>();

  for (const msg of sorted) {
    const key = getLocalDateKey(msg.timestampMs);
    let section = sectionMap.get(key);
    if (!section) {
      section = {
        key,
        label: formatDateSeparatorLabel(msg.timestampMs, nowMs),
        items: [],
      };
      sectionMap.set(key, section);
      sections.push(section);
    }
    section.items.push({
      message: msg,
      isFirstInGroup: true,
      isLastInGroup: true,
    });
  }

  // Mark consecutive runs within the same date section
  for (const section of sections) {
    for (let i = 0; i < section.items.length; i += 1) {
      const curr = section.items[i].message;
      const prev = i > 0 ? section.items[i - 1].message : null;
      const next = i + 1 < section.items.length ? section.items[i + 1].message : null;

      const sameAsPrev =
        prev !== null &&
        prev.type !== 'system' &&
        curr.type !== 'system' &&
        prev.sender === curr.sender &&
        (prev.senderName || '') === (curr.senderName || '') &&
        curr.timestampMs - prev.timestampMs <= 5 * 60_000;

      const sameAsNext =
        next !== null &&
        next.type !== 'system' &&
        curr.type !== 'system' &&
        next.sender === curr.sender &&
        (next.senderName || '') === (curr.senderName || '') &&
        next.timestampMs - curr.timestampMs <= 5 * 60_000;

      section.items[i].isFirstInGroup = !sameAsPrev;
      section.items[i].isLastInGroup = !sameAsNext;
    }
  }

  return sections;
}

/**
 * Honest outgoing message status indicator metadata.
 * Defaults missing status to 'sent' — NEVER fakes 'read'.
 */
export function getStatusTickMeta(status?: WaTickStatus): StatusTickMeta {
  switch (status) {
    case 'queued':
      return {
        status: 'queued',
        label: 'Queued (3s undo window)',
        colorClass: 'text-[#22d3ee]',
        kind: 'clock',
      };
    case 'delivered':
      return {
        status: 'delivered',
        label: 'Delivered',
        colorClass: 'text-[#8696a0]',
        kind: 'double_grey',
      };
    case 'read':
      return {
        status: 'read',
        label: 'Read',
        colorClass: 'text-[#53bdeb]',
        kind: 'double_blue',
      };
    case 'sent':
    default:
      return {
        status: 'sent',
        label: 'Sent (draft)',
        colorClass: 'text-[#8696a0]',
        kind: 'single',
      };
  }
}

export function getGroupSenderColor(senderName: string): string {
  const clean = senderName.trim().toLowerCase();
  if (!clean) return GROUP_SENDER_COLORS[0];
  let hash = 0;
  for (let i = 0; i < clean.length; i += 1) {
    hash = (hash * 31 + clean.charCodeAt(i)) | 0;
  }
  return GROUP_SENDER_COLORS[Math.abs(hash) % GROUP_SENDER_COLORS.length];
}

export function getNextPlaybackSpeed(current: VoicePlaybackSpeed): VoicePlaybackSpeed {
  if (current === 1) return 1.5;
  if (current === 1.5) return 2;
  return 1;
}

/**
 * Matches a message inside the open chat by text, caption, sender name,
 * media type keywords (photo/video/voice/audio/hd/ar/view once), or date label.
 */
export function matchesInThreadQuery(
  msg: WaMessage,
  rawQuery: string,
  nowMs: number = Date.now(),
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return false;

  const dateLabel = formatDateSeparatorLabel(msg.timestampMs, nowMs).toLowerCase();
  const haystacks: string[] = [
    msg.text || '',
    msg.caption || '',
    msg.senderName || '',
    msg.timeLabel || '',
    dateLabel,
    msg.type,
  ];

  if (msg.type === 'poll' && msg.poll) {
    haystacks.push('poll', msg.poll.question, ...msg.poll.options.map((o) => o.text));
  }
  if (msg.type === 'voice') {
    haystacks.push('voice', 'voice note', 'audio');
  }
  if (msg.type === 'media') {
    haystacks.push('media', 'image', 'photo', 'pic');
    if (msg.isHd) haystacks.push('hd');
    if (msg.viewOnce) haystacks.push('view once', 'once');
    for (const item of msg.mediaItems || []) {
      haystacks.push(item.title, item.kind);
      if (item.isArCapture) haystacks.push('ar', 'hud');
    }
  }

  return haystacks.some((part) => part.toLowerCase().includes(q));
}

export function findInThreadMatchIds(
  messages: readonly WaMessage[],
  rawQuery: string,
  nowMs: number = Date.now(),
): string[] {
  const q = rawQuery.trim();
  if (!q) return [];
  return [...messages]
    .sort((a, b) => a.timestampMs - b.timestampMs)
    .filter((m) => matchesInThreadQuery(m, q, nowMs))
    .map((m) => m.id);
}

export function stepSearchMatchIndex(
  currentIndex: number,
  totalMatches: number,
  direction: 'prev' | 'next',
): number {
  if (totalMatches <= 0) return -1;
  const safe = currentIndex < 0 || currentIndex >= totalMatches ? 0 : currentIndex;
  if (direction === 'next') {
    return (safe + 1) % totalMatches;
  }
  return (safe - 1 + totalMatches) % totalMatches;
}

/**
 * Generates 2–3 context-aware compact quick-reply suggestions from the latest
 * incoming message (English, Hindi, and Hinglish friendly).
 */
export function suggestContextQuickReplies(messages: readonly WaMessage[]): string[] {
  const latestIncoming = [...messages]
    .sort((a, b) => b.timestampMs - a.timestampMs)
    .find((m) => m.sender === 'them');

  if (!latestIncoming) {
    return ['Hey!', 'On my way', 'Call karta hoon'];
  }

  const text = (latestIncoming.text || latestIncoming.caption || '').trim().toLowerCase();
  if (latestIncoming.type === 'voice') {
    return ['Listening now', 'Ok done', 'Call karta hoon'];
  }
  if (latestIncoming.type === 'media' && !text) {
    return ['Nice!', 'Got it', 'Looks good'];
  }

  if (/\b(pahunch|kitni\s+der|where\s+are\s+you|eta|reaching|on\s+the\s+way|late|nikle)\b/i.test(text)) {
    return ['On my way', '5 min mein', 'Call karta hoon'];
  }
  if (/\b(thanks|thank\s+you|thx|shukriya|dhanyawad)\b/i.test(text)) {
    return ['Anytime!', 'No problem', 'Ok done'];
  }
  if (
    text.includes('?') ||
    /\b(kya|kab|kaha|confirm|ready|free|when|where|can\s+you|could\s+you|available|join)\b/i.test(
      text,
    )
  ) {
    return ['Yes', 'Call karta hoon', 'Checking'];
  }
  if (/\b(hi|hello|hey|namaste|good\s+morning|good\s+evening|gm|yo|kaise\s+ho)\b/i.test(text)) {
    return ['Hey!', 'All good', 'Call karta hoon'];
  }

  return ['On my way', 'Ok done', 'Call karta hoon'];
}
