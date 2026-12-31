import type { JarvisContact } from '../types/jarvis';
import type { WaStorageLike } from './whatsappAutomation';

export const WA_THEME = {
  bg: '#0b141a',
  panel: '#111b21',
  elevated: '#202c33',
  border: '#2a3942',
  green: '#00a884',
  greenBright: '#25d366',
  outgoing: '#005c4b',
  incoming: '#202c33',
  readTick: '#53bdeb',
  cyan: '#22d3ee',
  textPrimary: '#e9edef',
  textSecondary: '#8696a0',
} as const;

export const WA_THREADS_STORAGE_KEY = 'jarvis_wa_mode_threads_v1';
export const WA_NOTIFS_STORAGE_KEY = 'jarvis_wa_mode_notifications_v1';
export const WA_MEDIA_STORAGE_KEY = 'jarvis_wa_mode_media_v1';
export const WA_USER_CONTACTS_STORAGE_KEY = 'jarvis_wa_contacts_v1';
export const WA_DEMO_CLEARED_KEY = 'jarvis_wa_demo_cleared_v1';

export const SEED_DEMO_THREAD_IDS: ReadonlySet<string> = new Set([
  'wa-rohit',
  'wa-rahul',
  'wa-mom',
  'wa-group-squad',
  'wa-priya',
]);

export const SEED_DEMO_CONTACT_IDS: ReadonlySet<string> = new Set([
  'contact-rohit',
  'contact-rahul',
  'contact-mom',
  'contact-priya',
]);

export const WA_HUD_ACCENT_KEY = 'jarvis_wa_hud_accent_v1';
export const MAX_PINNED_CHATS = 3;

export type WaChatKind = 'direct' | 'group';
export type WaTickStatus = 'queued' | 'sent' | 'delivered' | 'read';
export type WaChatFilter = 'all' | 'unread' | 'favorites' | 'groups' | 'scheduled' | 'starred';
export type WaMediaFolder = 'All' | 'Camera' | 'AR Captures' | 'Screenshots';
export type WaMuteDuration = '8h' | '1w' | 'always' | 'off';
export type WaDeliveryMode =
  | 'local_draft'
  | 'queued'
  | 'accessibility_sent'
  | 'remote_input'
  | 'file_provider'
  | 'local_poll';

export interface WaMediaItem {
  id: string;
  title: string;
  url: string;
  folder: Exclude<WaMediaFolder, 'All'>;
  kind: 'photo' | 'video';
  isArCapture?: boolean;
  durationSec?: number;
  createdAtMs: number;
  timeLabel: string;
}

export interface WaMessageMedia {
  id: string;
  url: string;
  title: string;
  kind: 'photo' | 'video';
  isArCapture?: boolean;
  durationSec?: number;
}

export interface WaMessageReplyRef {
  id: string;
  senderName: string;
  snippet: string;
}

export interface WaPollOption {
  id: string;
  text: string;
  votes: string[];
}

export interface WaPollData {
  id: string;
  question: string;
  options: WaPollOption[];
  allowMultiple?: boolean;
  createdBy?: string;
}

export interface WaDocumentMeta {
  name: string;
  sizeLabel: string;
  ext: string;
  mime?: string;
}

export interface WaMessage {
  id: string;
  threadId: string;
  sender: 'me' | 'them';
  senderName?: string;
  type: 'text' | 'voice' | 'media' | 'system' | 'poll' | 'document';
  text?: string;
  mediaItems?: WaMessageMedia[];
  document?: WaDocumentMeta;
  caption?: string;
  isHd?: boolean;
  viewOnce?: boolean;
  viewed?: boolean;
  voiceDurationSec?: number;
  waveform?: number[];
  audioUrl?: string;
  timestampMs: number;
  timeLabel: string;
  status?: WaTickStatus;
  replyTo?: WaMessageReplyRef;
  reactions?: Record<string, string[]>;
  starred?: boolean;
  editedLocally?: boolean;
  editedAtLabel?: string;
  deliveryMode?: WaDeliveryMode;
  poll?: WaPollData;
}

export interface WaThreadRecord {
  id: string;
  contactId?: string;
  contactName: string;
  phone: string;
  kind: WaChatKind;
  initials: string;
  avatarBg: string;
  photoUri?: string;
  onlineStatus: string;
  lastMessage: string;
  lastMessageFromMe?: boolean;
  lastMessageStatus?: WaTickStatus;
  timeLabel: string;
  timestampMs: number;
  unreadCount: number;
  pinned?: boolean;
  favorite?: boolean;
  archived?: boolean;
  mutedUntilMs?: number | null;
  markedUnread?: boolean;
  groupMembers?: string[];
  messages: WaMessage[];
}

export interface WaNotificationItem {
  id: string;
  threadId: string;
  contactId?: string;
  sender: string;
  phone: string;
  preview: string;
  timeLabel: string;
  unread: boolean;
  isGroup?: boolean;
  notificationKey?: string;
  hasQuickReply?: boolean;
}

export const SMART_QUICK_REPLIES = [
  'On my way',
  'Ok done',
  'Call karta hoon',
] as const;

export const WA_EMOJIS = [
  '👍', '❤️', '😂', '🙏', '🔥', '✅',
  '👌', '😊', '🎉', '💯', '🚀', '⚡',
  '😅', '😎', '🤝', '📞', '📍', '⏰',
  '🙌', '🥳', '💪', '✨', '📸', '🎧',
] as const;

export const DEFAULT_WA_MEDIA_GALLERY: WaMediaItem[] = [
  {
    id: 'media-ar-1',
    title: 'City Balcony AR',
    url: '/wa-media/wa_media_ar_reticle_1798543520812.jpg',
    folder: 'AR Captures',
    kind: 'photo',
    isArCapture: true,
    createdAtMs: Date.now() - 12 * 60_000,
    timeLabel: '12m ago',
  },
  {
    id: 'media-cam-1',
    title: 'Evening Drive',
    url: '/wa-media/wa_media_sunset_drive_1798543520104.jpg',
    folder: 'Camera',
    kind: 'photo',
    createdAtMs: Date.now() - 55 * 60_000,
    timeLabel: '55m ago',
  },
  {
    id: 'media-cam-2',
    title: 'Workspace Desk',
    url: '/wa-media/wa_media_coffee_desk_1798543520164.jpg',
    folder: 'Camera',
    kind: 'photo',
    createdAtMs: Date.now() - 3 * 3600_000,
    timeLabel: '3h ago',
  },
  {
    id: 'media-scr-1',
    title: 'Route Map Shot',
    url: '/wa-media/wa_media_screenshot_hud_1798543521218.jpg',
    folder: 'Screenshots',
    kind: 'photo',
    createdAtMs: Date.now() - 6 * 3600_000,
    timeLabel: '6h ago',
  },
  {
    id: 'media-cam-3',
    title: 'Rooftop Cafe',
    url: '/wa-media/wa_media_rooftop_friends_1798543521642.jpg',
    folder: 'Camera',
    kind: 'video',
    durationSec: 18,
    createdAtMs: Date.now() - 22 * 3600_000,
    timeLabel: 'Yesterday',
  },
];

export function formatTimeLabel(date: Date = new Date()): string {
  const hours = date.getHours();
  const mins = String(date.getMinutes()).padStart(2, '0');
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${h12}:${mins} ${suffix}`;
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = String(safe % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'WA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function generateWaveformBars(seed: number, count = 24): number[] {
  const bars: number[] = [];
  let state = Math.abs(Math.floor(seed)) || 1337;
  for (let i = 0; i < count; i += 1) {
    state = (state * 1664525 + 1013904223) % 4294967296;
    const norm = state / 4294967296;
    const envelope = 0.45 + 0.55 * Math.sin(((i + 1) / (count + 1)) * Math.PI);
    bars.push(Math.round((0.18 + norm * 0.82) * envelope * 100) / 100);
  }
  return bars;
}

const AVATAR_COLORS = [
  '#00a884',
  '#0284c7',
  '#7c3aed',
  '#d97706',
  '#0f766e',
  '#be185d',
];

export function pickAvatarBg(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function buildSeedWhatsAppThreads(nowMs: number = Date.now()): WaThreadRecord[] {
  return [
    {
      id: 'wa-rohit',
      contactId: 'contact-rohit',
      contactName: 'Rohit Verma',
      phone: '+919876501234',
      kind: 'direct',
      initials: 'RV',
      avatarBg: '#00a884',
      onlineStatus: 'online',
      lastMessage: 'Bhai kitni der mein pahunch raha hai?',
      lastMessageFromMe: false,
      timeLabel: '9:42 AM',
      timestampMs: nowMs - 4 * 60_000,
      unreadCount: 2,
      pinned: true,
      messages: [
        {
          id: 'm-rohit-1',
          threadId: 'wa-rohit',
          sender: 'them',
          type: 'text',
          text: 'Morning! Meet cafe pe rakhi hai 10 baje.',
          timestampMs: nowMs - 24 * 60_000,
          timeLabel: '9:22 AM',
        },
        {
          id: 'm-rohit-2',
          threadId: 'wa-rohit',
          sender: 'me',
          type: 'text',
          text: 'Haan bhai, nikal raha hoon abhi.',
          timestampMs: nowMs - 20 * 60_000,
          timeLabel: '9:26 AM',
          status: 'read',
        },
        {
          id: 'm-rohit-3',
          threadId: 'wa-rohit',
          sender: 'me',
          type: 'media',
          mediaItems: [
            {
              id: 'media-cam-1',
              url: '/wa-media/wa_media_sunset_drive_1798543520104.jpg',
              title: 'Evening Drive',
              kind: 'photo',
            },
          ],
          caption: 'Highway traffic thoda clear hai ab.',
          isHd: true,
          timestampMs: nowMs - 14 * 60_000,
          timeLabel: '9:32 AM',
          status: 'read',
        },
        {
          id: 'm-rohit-4',
          threadId: 'wa-rohit',
          sender: 'them',
          type: 'voice',
          voiceDurationSec: 11,
          waveform: generateWaveformBars(104),
          timestampMs: nowMs - 8 * 60_000,
          timeLabel: '9:38 AM',
        },
        {
          id: 'm-rohit-5',
          threadId: 'wa-rohit',
          sender: 'them',
          type: 'text',
          text: 'Bhai kitni der mein pahunch raha hai?',
          timestampMs: nowMs - 4 * 60_000,
          timeLabel: '9:42 AM',
        },
      ],
    },
    {
      id: 'wa-rahul',
      contactId: 'contact-rahul',
      contactName: 'Rahul Sharma',
      phone: '+919876543210',
      kind: 'direct',
      initials: 'RS',
      avatarBg: '#0284c7',
      onlineStatus: 'last seen today at 9:15 AM',
      lastMessage: 'Can you confirm the deployment window for tonight?',
      lastMessageFromMe: false,
      timeLabel: '9:15 AM',
      timestampMs: nowMs - 28 * 60_000,
      unreadCount: 1,
      pinned: true,
      messages: [
        {
          id: 'm-rahul-1',
          threadId: 'wa-rahul',
          sender: 'me',
          type: 'text',
          text: 'Staging build is green on my end.',
          timestampMs: nowMs - 48 * 60_000,
          timeLabel: '8:55 AM',
          status: 'read',
        },
        {
          id: 'm-rahul-2',
          threadId: 'wa-rahul',
          sender: 'them',
          type: 'text',
          text: 'Can you confirm the deployment window for tonight?',
          timestampMs: nowMs - 28 * 60_000,
          timeLabel: '9:15 AM',
        },
      ],
    },
    {
      id: 'wa-mom',
      contactId: 'contact-mom',
      contactName: 'Mom',
      phone: '+919811223344',
      kind: 'direct',
      initials: 'M',
      avatarBg: '#be185d',
      onlineStatus: 'last seen today at 8:40 AM',
      lastMessage: 'Call me once you finish your evening session.',
      lastMessageFromMe: false,
      timeLabel: 'Yesterday',
      timestampMs: nowMs - 14 * 3600_000,
      unreadCount: 1,
      messages: [
        {
          id: 'm-mom-1',
          threadId: 'wa-mom',
          sender: 'them',
          type: 'text',
          text: 'Khana time pe kha lena beta.',
          timestampMs: nowMs - 15 * 3600_000,
          timeLabel: 'Yesterday',
        },
        {
          id: 'm-mom-2',
          threadId: 'wa-mom',
          sender: 'me',
          type: 'text',
          text: 'Sure Mom, 8 baje call karta hoon.',
          timestampMs: nowMs - 14.5 * 3600_000,
          timeLabel: 'Yesterday',
          status: 'read',
        },
        {
          id: 'm-mom-3',
          threadId: 'wa-mom',
          sender: 'them',
          type: 'text',
          text: 'Call me once you finish your evening session.',
          timestampMs: nowMs - 14 * 3600_000,
          timeLabel: 'Yesterday',
        },
      ],
    },
    {
      id: 'wa-group-squad',
      contactName: 'Stark Labs Squad',
      phone: '',
      kind: 'group',
      initials: 'SL',
      avatarBg: '#0f766e',
      onlineStatus: 'Rohit, Rahul, Priya, You',
      groupMembers: ['Rohit Verma', 'Rahul Sharma', 'Priya Nair', 'You'],
      lastMessage: 'Priya: AR reticle preview looks super clean!',
      lastMessageFromMe: false,
      timeLabel: 'Yesterday',
      timestampMs: nowMs - 19 * 3600_000,
      unreadCount: 0,
      messages: [
        {
          id: 'm-grp-1',
          threadId: 'wa-group-squad',
          sender: 'them',
          senderName: 'Priya Nair',
          type: 'media',
          mediaItems: [
            {
              id: 'media-ar-1',
              url: '/wa-media/wa_media_ar_reticle_1798543520812.jpg',
              title: 'City Balcony AR',
              kind: 'photo',
              isArCapture: true,
            },
          ],
          caption: 'AR reticle preview looks super clean!',
          timestampMs: nowMs - 19 * 3600_000,
          timeLabel: 'Yesterday',
        },
      ],
    },
    {
      id: 'wa-priya',
      contactId: 'contact-priya',
      contactName: 'Priya Nair',
      phone: '+919822334455',
      kind: 'direct',
      initials: 'PN',
      avatarBg: '#7c3aed',
      onlineStatus: 'last seen yesterday',
      lastMessage: 'Looks good, pushing the build now.',
      lastMessageFromMe: true,
      lastMessageStatus: 'read',
      timeLabel: 'Yesterday',
      timestampMs: nowMs - 26 * 3600_000,
      unreadCount: 0,
      messages: [
        {
          id: 'm-priya-1',
          threadId: 'wa-priya',
          sender: 'them',
          type: 'text',
          text: 'Updated WhatsApp dark theme palette tokens pushed.',
          timestampMs: nowMs - 27 * 3600_000,
          timeLabel: 'Yesterday',
        },
        {
          id: 'm-priya-2',
          threadId: 'wa-priya',
          sender: 'me',
          type: 'text',
          text: 'Looks good, pushing the build now.',
          timestampMs: nowMs - 26 * 3600_000,
          timeLabel: 'Yesterday',
          status: 'read',
        },
      ],
    },
  ];
}

export function buildSeedWaNotifications(): WaNotificationItem[] {
  return [
    {
      id: 'wn-1',
      threadId: 'wa-rohit',
      contactId: 'contact-rohit',
      sender: 'Rohit Verma',
      phone: '+919876501234',
      preview: 'Bhai kitni der mein pahunch raha hai?',
      timeLabel: '4m ago',
      unread: true,
    },
    {
      id: 'wn-2',
      threadId: 'wa-rahul',
      contactId: 'contact-rahul',
      sender: 'Rahul Sharma',
      phone: '+919876543210',
      preview: 'Can you confirm the deployment window for tonight?',
      timeLabel: '28m ago',
      unread: true,
    },
    {
      id: 'wn-3',
      threadId: 'wa-mom',
      contactId: 'contact-mom',
      sender: 'Mom',
      phone: '+919811223344',
      preview: 'Call me once you finish your evening session.',
      timeLabel: 'Yesterday',
      unread: true,
    },
  ];
}

export function filterWaThreads(
  threads: readonly WaThreadRecord[],
  filter: WaChatFilter,
  searchQuery: string,
): WaThreadRecord[] {
  const q = searchQuery.trim().toLowerCase();
  return [...threads]
    .filter((t) => {
      if (t.archived) return false;
      if (filter === 'unread' && t.unreadCount <= 0 && !t.markedUnread) return false;
      if (filter === 'favorites' && !t.favorite) return false;
      if (filter === 'groups' && t.kind !== 'group') return false;
      if (filter === 'scheduled') return false;
      if (filter === 'starred' && !t.messages.some((m) => m.starred)) return false;
      if (!q) return true;
      return (
        t.contactName.toLowerCase().includes(q) ||
        t.lastMessage.toLowerCase().includes(q) ||
        t.phone.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (pinDiff !== 0) return pinDiff;
      return b.timestampMs - a.timestampMs;
    });
}

export function formatMessagePreview(msg: WaMessage): string {
  if (msg.type === 'document' && msg.document) {
    return `${msg.document.ext.toUpperCase()}: ${msg.document.name}`;
  }
  if (msg.type === 'poll' && msg.poll) {
    return `Poll: ${msg.poll.question}`;
  }
  if (msg.type === 'voice') {
    return `Voice note (${formatDuration(msg.voiceDurationSec ?? 0)})`;
  }
  if (msg.type === 'media') {
    const count = msg.mediaItems?.length ?? 1;
    const isVideo = msg.mediaItems?.some((m) => m.kind === 'video');
    if (msg.viewOnce) {
      return isVideo ? 'View once video' : 'View once photo';
    }
    const label =
      count > 1 ? `${count} items` : isVideo ? 'Video' : 'Photo';
    return msg.caption?.trim() ? `${label}: ${msg.caption.trim()}` : label;
  }
  return msg.text?.trim() || '';
}

export function toggleMessageReaction(
  threads: readonly WaThreadRecord[],
  threadId: string,
  messageId: string,
  emoji: string,
  actorId = 'me',
): WaThreadRecord[] {
  return threads.map((t) => {
    if (t.id !== threadId) return t;
    return {
      ...t,
      messages: t.messages.map((m) => {
        if (m.id !== messageId) return m;
        const curr = { ...(m.reactions || {}) };
        const existing = curr[emoji] || [];
        if (existing.includes(actorId)) {
          const filtered = existing.filter((id) => id !== actorId);
          if (filtered.length === 0) delete curr[emoji];
          else curr[emoji] = filtered;
        } else {
          curr[emoji] = [...existing, actorId];
        }
        return { ...m, reactions: curr };
      }),
    };
  });
}

export function toggleMessageStar(
  threads: readonly WaThreadRecord[],
  threadId: string,
  messageId: string,
): WaThreadRecord[] {
  return threads.map((t) => {
    if (t.id !== threadId) return t;
    return {
      ...t,
      messages: t.messages.map((m) =>
        m.id === messageId ? { ...m, starred: !m.starred } : m,
      ),
    };
  });
}

export function editLocalDraftMessage(
  threads: readonly WaThreadRecord[],
  threadId: string,
  messageId: string,
  newText: string,
  now: Date = new Date(),
): WaThreadRecord[] {
  const clean = newText.trim();
  if (!clean) return [...threads];
  const editedAt = formatTimeLabel(now);
  return threads.map((t) => {
    if (t.id !== threadId) return t;
    const nextMessages = t.messages.map((m) =>
      m.id === messageId
        ? { ...m, text: clean, editedLocally: true, editedAtLabel: editedAt }
        : m,
    );
    const last = nextMessages[nextMessages.length - 1];
    return {
      ...t,
      lastMessage: last ? formatMessagePreview(last) : t.lastMessage,
      messages: nextMessages,
    };
  });
}

export function deleteMessageForMe(
  threads: readonly WaThreadRecord[],
  threadId: string,
  messageId: string,
): WaThreadRecord[] {
  return threads.map((t) => {
    if (t.id !== threadId) return t;
    const nextMessages = t.messages.filter((m) => m.id !== messageId);
    const last = nextMessages[nextMessages.length - 1];
    return {
      ...t,
      lastMessage: last ? formatMessagePreview(last) : 'No messages yet',
      lastMessageFromMe: last ? last.sender === 'me' : undefined,
      lastMessageStatus: last && last.sender === 'me' ? last.status ?? 'sent' : undefined,
      timeLabel: last ? last.timeLabel : t.timeLabel,
      messages: nextMessages,
    };
  });
}

export function voteInPoll(
  threads: readonly WaThreadRecord[],
  threadId: string,
  messageId: string,
  optionId: string,
  actorId = 'me',
): WaThreadRecord[] {
  return threads.map((t) => {
    if (t.id !== threadId) return t;
    return {
      ...t,
      messages: t.messages.map((m) => {
        if (m.id !== messageId || !m.poll) return m;
        const allowMulti = Boolean(m.poll.allowMultiple);
        const options = m.poll.options.map((opt) => {
          const voted = opt.votes.includes(actorId);
          if (opt.id === optionId) {
            return {
              ...opt,
              votes: voted
                ? opt.votes.filter((v) => v !== actorId)
                : [...opt.votes, actorId],
            };
          }
          if (!allowMulti && voted) {
            return { ...opt, votes: opt.votes.filter((v) => v !== actorId) };
          }
          return opt;
        });
        return { ...m, poll: { ...m.poll, options } };
      }),
    };
  });
}

export function formatPollAsShareText(poll: WaPollData): string {
  const totalVotes = poll.options.reduce((sum, opt) => sum + opt.votes.length, 0);
  const lines = [`📊 *Poll:* ${poll.question}`];
  poll.options.forEach((opt, idx) => {
    const pct = totalVotes > 0 ? Math.round((opt.votes.length / totalVotes) * 100) : 0;
    lines.push(`${idx + 1}. ${opt.text} (${opt.votes.length} vote${opt.votes.length === 1 ? '' : 's'} · ${pct}%)`);
  });
  return lines.join('\n');
}

export function toggleThreadPin(
  threads: readonly WaThreadRecord[],
  threadId: string,
  maxPinned: number = MAX_PINNED_CHATS,
): { threads: WaThreadRecord[]; changed: boolean; reason?: string } {
  const target = threads.find((t) => t.id === threadId);
  if (!target) return { threads: [...threads], changed: false, reason: 'Chat not found.' };
  const currentlyPinned = Boolean(target.pinned);
  if (!currentlyPinned) {
    const currentPinnedCount = threads.filter((t) => Boolean(t.pinned) && !t.archived).length;
    if (currentPinnedCount >= maxPinned) {
      return {
        threads: [...threads],
        changed: false,
        reason: `You can pin at most ${maxPinned} chats.`,
      };
    }
  }
  return {
    changed: true,
    threads: threads.map((t) =>
      t.id === threadId ? { ...t, pinned: !currentlyPinned } : t,
    ),
  };
}

export function toggleThreadUnread(
  threads: readonly WaThreadRecord[],
  threadId: string,
): WaThreadRecord[] {
  return threads.map((t) => {
    if (t.id !== threadId) return t;
    const hasUnread = t.unreadCount > 0 || Boolean(t.markedUnread);
    if (hasUnread) {
      return { ...t, unreadCount: 0, markedUnread: false };
    }
    return { ...t, unreadCount: 1, markedUnread: true };
  });
}

export function setThreadMute(
  threads: readonly WaThreadRecord[],
  threadId: string,
  duration: WaMuteDuration,
  nowMs: number = Date.now(),
): WaThreadRecord[] {
  let mutedUntilMs: number | null = null;
  if (duration === '8h') mutedUntilMs = nowMs + 8 * 3600_000;
  else if (duration === '1w') mutedUntilMs = nowMs + 7 * 24 * 3600_000;
  else if (duration === 'always') mutedUntilMs = -1;

  return threads.map((t) =>
    t.id === threadId ? { ...t, mutedUntilMs } : t,
  );
}

export function isThreadMuted(
  thread: Pick<WaThreadRecord, 'mutedUntilMs'>,
  nowMs: number = Date.now(),
): boolean {
  if (thread.mutedUntilMs === undefined || thread.mutedUntilMs === null) return false;
  if (thread.mutedUntilMs === -1) return true;
  return thread.mutedUntilMs > nowMs;
}

export function toggleThreadArchive(
  threads: readonly WaThreadRecord[],
  threadId: string,
): WaThreadRecord[] {
  return threads.map((t) =>
    t.id === threadId
      ? { ...t, archived: !t.archived, pinned: t.archived ? t.pinned : false }
      : t,
  );
}

export function getStarredMessages(
  threads: readonly WaThreadRecord[],
): Array<{ threadId: string; contactName: string; message: WaMessage }> {
  const out: Array<{ threadId: string; contactName: string; message: WaMessage }> = [];
  for (const t of threads) {
    for (const m of t.messages) {
      if (m.starred) {
        out.push({ threadId: t.id, contactName: t.contactName, message: m });
      }
    }
  }
  return out.sort((a, b) => b.message.timestampMs - a.message.timestampMs);
}

export function toggleThreadFavorite(
  threads: readonly WaThreadRecord[],
  threadId: string,
): WaThreadRecord[] {
  return threads.map((t) =>
    t.id === threadId ? { ...t, favorite: !t.favorite } : t,
  );
}

export function clearThreadMessages(
  threads: readonly WaThreadRecord[],
  threadId: string,
): WaThreadRecord[] {
  return threads.map((t) =>
    t.id === threadId
      ? {
          ...t,
          messages: [],
          lastMessage: 'No messages yet',
          lastMessageFromMe: undefined,
          lastMessageStatus: undefined,
          unreadCount: 0,
          markedUnread: false,
        }
      : t,
  );
}

export function formatThreadAsExportText(thread: WaThreadRecord): string {
  const header = [
    `WhatsApp Chat Export (Local) — ${thread.contactName}`,
    thread.phone ? `Phone: ${thread.phone}` : 'Group chat',
    `Messages: ${thread.messages.length}`,
    '----------------------------------------',
  ];
  const lines = thread.messages.map((m) => {
    const sender = m.sender === 'me' ? 'You' : m.senderName || thread.contactName;
    const body = m.text?.trim() || formatMessagePreview(m);
    return `[${m.timeLabel}] ${sender}: ${body}`;
  });
  return [...header, ...lines].join('\n');
}

export function extractUrlsFromText(text: string): Array<{ url: string; domain: string }> {
  if (!text) return [];
  const matches = text.match(/https?:\/\/[^\s<>()"']+/gi) || [];
  const seen = new Set<string>();
  const out: Array<{ url: string; domain: string }> = [];
  for (const raw of matches) {
    const clean = raw.replace(/[.,!?;:]+$/, '');
    if (seen.has(clean)) continue;
    try {
      const parsed = new URL(clean);
      seen.add(clean);
      out.push({ url: clean, domain: parsed.hostname.replace(/^www\./i, '') });
    } catch {
      // Ignore malformed URLs
    }
  }
  return out;
}

export function parseDocumentFromText(text?: string): WaDocumentMeta | null {
  if (!text) return null;
  const m = text.match(/Document:\s*([^\n(]+?)\s*\(([^)]+)\)/i);
  if (!m?.[1]) return null;
  const name = m[1].trim();
  const extMatch = name.match(/\.([a-z0-9]{1,6})$/i);
  return {
    name,
    sizeLabel: (m[2] || 'File').trim(),
    ext: (extMatch?.[1] || 'FILE').toUpperCase(),
  };
}

export function extractThreadMediaLinksDocs(thread: WaThreadRecord): {
  media: WaMessageMedia[];
  links: Array<{ url: string; domain: string; timeLabel: string }>;
  docs: Array<WaDocumentMeta & { timeLabel: string }>;
} {
  const media: WaMessageMedia[] = [];
  const links: Array<{ url: string; domain: string; timeLabel: string }> = [];
  const docs: Array<WaDocumentMeta & { timeLabel: string }> = [];

  for (const m of thread.messages) {
    if (m.type === 'media' && m.mediaItems && !m.viewOnce) {
      media.push(...m.mediaItems);
    }
    if (m.type === 'document' && m.document) {
      docs.push({ ...m.document, timeLabel: m.timeLabel });
    } else if (m.text) {
      const parsedDoc = parseDocumentFromText(m.text);
      if (parsedDoc) docs.push({ ...parsedDoc, timeLabel: m.timeLabel });
    }
    if (m.text) {
      for (const u of extractUrlsFromText(m.text)) {
        links.push({ ...u, timeLabel: m.timeLabel });
      }
    }
  }
  return { media, links, docs };
}

export function appendMessageAndBumpThread(
  threads: readonly WaThreadRecord[],
  threadId: string,
  message: WaMessage,
): WaThreadRecord[] {
  const preview = formatMessagePreview(message);
  const idx = threads.findIndex((t) => t.id === threadId);
  if (idx < 0) return [...threads];
  const target = threads[idx];
  const updated: WaThreadRecord = {
    ...target,
    lastMessage: preview,
    lastMessageFromMe: message.sender === 'me',
    lastMessageStatus: message.sender === 'me' ? message.status ?? 'sent' : undefined,
    timeLabel: message.timeLabel,
    timestampMs: message.timestampMs,
    unreadCount: message.sender === 'me' ? 0 : target.unreadCount + 1,
    messages: [...target.messages, message],
  };
  const rest = threads.filter((t) => t.id !== threadId);
  return [updated, ...rest];
}

export function ensureThreadForContact(
  threads: readonly WaThreadRecord[],
  contactName: string,
  phone: string,
  contactId?: string,
): { threads: WaThreadRecord[]; threadId: string } {
  const normDigits = phone.replace(/[^\d]/g, '');
  const existing = threads.find((t) => {
    if (contactId && t.contactId === contactId) return true;
    if (normDigits && t.phone.replace(/[^\d]/g, '') === normDigits) return true;
    return false;
  });
  if (existing) {
    return { threads: [...threads], threadId: existing.id };
  }
  return { threads: [...threads], threadId: '' };
}

export type ParsedJarvisWaCommand =
  | {
      kind: 'OPEN_CAMERA';
      mode: 'ar' | 'standard';
      raw: string;
    }
  | {
      kind: 'SEND_LAST_PHOTO';
      contactQuery: string;
      matchedThreadId?: string;
      matchedName?: string;
      matchedPhone?: string;
      raw: string;
    }
  | {
      kind: 'SEND_MESSAGE';
      contactQuery: string;
      messageBody: string;
      matchedThreadId?: string;
      matchedName?: string;
      matchedPhone?: string;
      raw: string;
    }
  | {
      kind: 'CALL';
      contactQuery: string;
      video: boolean;
      matchedThreadId?: string;
      matchedName?: string;
      matchedPhone?: string;
      raw: string;
    }
  | {
      kind: 'OPEN_CHAT';
      contactQuery: string;
      matchedThreadId?: string;
      matchedName?: string;
      matchedPhone?: string;
      raw: string;
    }
  | {
      kind: 'UNKNOWN';
      raw: string;
    };

function findBestRecipientMatch(
  query: string,
  threads: readonly WaThreadRecord[],
  contacts: readonly JarvisContact[],
): { threadId?: string; name?: string; phone?: string } {
  const clean = query.trim().toLowerCase();
  if (!clean) return {};

  const exactThread = threads.find(
    (t) =>
      t.contactName.toLowerCase() === clean ||
      t.contactName.toLowerCase().split(/\s+/)[0] === clean,
  );
  if (exactThread) {
    return {
      threadId: exactThread.id,
      name: exactThread.contactName,
      phone: exactThread.phone,
    };
  }

  const partialThread = threads.find((t) =>
    t.contactName.toLowerCase().includes(clean),
  );
  if (partialThread) {
    return {
      threadId: partialThread.id,
      name: partialThread.contactName,
      phone: partialThread.phone,
    };
  }

  const contactMatch = contacts.find(
    (c) =>
      c.name.toLowerCase() === clean ||
      c.name.toLowerCase().split(/\s+/)[0] === clean ||
      c.name.toLowerCase().includes(clean),
  );
  if (contactMatch) {
    return { name: contactMatch.name, phone: contactMatch.phone };
  }

  return { name: query.trim() };
}

/**
 * Deterministic Hinglish + English parser for the Floating JARVIS Voice Command Orb.
 */
export function parseJarvisWaCommand(
  rawInput: string,
  threads: readonly WaThreadRecord[],
  contacts: readonly JarvisContact[] = [],
): ParsedJarvisWaCommand {
  const raw = rawInput.trim();
  if (!raw) return { kind: 'UNKNOWN', raw };
  const lower = raw.toLowerCase();

  // 1. AR / Standard Camera
  if (
    /\b(ar\s+camera|ar\s+hud|hud\s+camera|iron\s*man\s+camera)\b/i.test(lower)
  ) {
    return { kind: 'OPEN_CAMERA', mode: 'ar', raw };
  }
  if (/\b(camera\s+kholo|open\s+camera|launch\s+camera|photo\s+lo)\b/i.test(lower)) {
    return { kind: 'OPEN_CAMERA', mode: 'standard', raw };
  }

  // 2. Last photo <name> ko bhejo / Send last photo to <name>
  const lastPhotoHi = raw.match(
    /(?:last|latest|recent|aakhri)\s+(?:photo|pic|image)\s+(.+?)\s+ko\s+(?:bhejo|send|bhej)/i,
  );
  if (lastPhotoHi?.[1]) {
    const q = lastPhotoHi[1].trim();
    const m = findBestRecipientMatch(q, threads, contacts);
    return {
      kind: 'SEND_LAST_PHOTO',
      contactQuery: q,
      matchedThreadId: m.threadId,
      matchedName: m.name,
      matchedPhone: m.phone,
      raw,
    };
  }
  const lastPhotoEn = raw.match(
    /send\s+(?:the\s+)?(?:last|latest|recent)\s+(?:photo|pic|image)(?:\s+to\s+(.+))?$/i,
  );
  if (lastPhotoEn) {
    const q = (lastPhotoEn[1] || '').trim();
    const m = q ? findBestRecipientMatch(q, threads, contacts) : {};
    return {
      kind: 'SEND_LAST_PHOTO',
      contactQuery: q,
      matchedThreadId: m.threadId,
      matchedName: m.name,
      matchedPhone: m.phone,
      raw,
    };
  }

  // 3. Voice / Video Call
  const callHi = raw.match(/(.+?)\s+ko\s+(video\s+)?call\s*(?:karo|lagao|bhejo)?$/i);
  if (callHi?.[1]) {
    const q = callHi[1].trim();
    const m = findBestRecipientMatch(q, threads, contacts);
    return {
      kind: 'CALL',
      contactQuery: q,
      video: Boolean(callHi[2]),
      matchedThreadId: m.threadId,
      matchedName: m.name,
      matchedPhone: m.phone,
      raw,
    };
  }
  const callEn = raw.match(/^(video\s+)?call\s+(.+)$/i);
  if (callEn?.[2]) {
    const q = callEn[2].trim();
    const m = findBestRecipientMatch(q, threads, contacts);
    return {
      kind: 'CALL',
      contactQuery: q,
      video: Boolean(callEn[1]),
      matchedThreadId: m.threadId,
      matchedName: m.name,
      matchedPhone: m.phone,
      raw,
    };
  }

  // 4. Open chat
  const openHi = raw.match(/(.+?)\s+(?:ki\s+)?chat\s+kholo/i);
  if (openHi?.[1]) {
    const q = openHi[1].trim();
    const m = findBestRecipientMatch(q, threads, contacts);
    return {
      kind: 'OPEN_CHAT',
      contactQuery: q,
      matchedThreadId: m.threadId,
      matchedName: m.name,
      matchedPhone: m.phone,
      raw,
    };
  }

  // 5. Send message Hinglish: "Rohit ko bhejo main 10 minute mein aa raha hoon"
  const sendHi = raw.match(
    /(.+?)\s+ko\s+(?:whatsapp\s+)?(?:msg|message|bhejo|bhej\s+do|send\s+karo)\s*(?:ki\s+|that\s+|saying\s+)?(.+)$/i,
  );
  if (sendHi?.[1] && sendHi?.[2]) {
    const q = sendHi[1].replace(/^(?:jarvis\s+|send\s+)/i, '').trim();
    const body = sendHi[2].trim();
    const m = findBestRecipientMatch(q, threads, contacts);
    return {
      kind: 'SEND_MESSAGE',
      contactQuery: q,
      messageBody: body,
      matchedThreadId: m.threadId,
      matchedName: m.name,
      matchedPhone: m.phone,
      raw,
    };
  }

  // 6. Send message English: "send message to Rohit saying I am coming"
  const sendEn = raw.match(
    /^(?:send|message|msg|text|whatsapp)\s+(?:(?:a\s+)?(?:message|msg|text|whatsapp)\s+to\s+|to\s+)?([a-zA-Z0-9\s]+?)\s+(?:saying|that|:|-)\s+(.+)$/i,
  );
  if (sendEn?.[1] && sendEn?.[2]) {
    const q = sendEn[1].trim();
    const body = sendEn[2].trim();
    const m = findBestRecipientMatch(q, threads, contacts);
    return {
      kind: 'SEND_MESSAGE',
      contactQuery: q,
      messageBody: body,
      matchedThreadId: m.threadId,
      matchedName: m.name,
      matchedPhone: m.phone,
      raw,
    };
  }

  return { kind: 'UNKNOWN', raw };
}

function resolveStore(storage?: WaStorageLike): WaStorageLike | null {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function isWaDemoContactsCleared(storage?: WaStorageLike): boolean {
  const store = resolveStore(storage);
  if (!store) return false;
  try {
    return store.getItem(WA_DEMO_CLEARED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function loadWaThreads(
  fallback?: WaThreadRecord[],
  storage?: WaStorageLike,
): WaThreadRecord[] {
  const store = resolveStore(storage);
  if (!store) return fallback ?? [];
  try {
    const raw = store.getItem(WA_THREADS_STORAGE_KEY);
    if (raw === null) {
      if (isWaDemoContactsCleared(store)) return [];
      return fallback ?? [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return isWaDemoContactsCleared(store) ? [] : (fallback ?? []);
    }
    // Remove legacy samples and timestamp-generated recipient placeholders on migration.
    const threads = (parsed as WaThreadRecord[]).filter(
      (thread) =>
        !SEED_DEMO_THREAD_IDS.has(thread.id) &&
        !/^wa-\d{10,}-[a-z0-9]{1,8}$/i.test(thread.id),
    );
    if (threads.length !== parsed.length) {
      try {
        store.setItem(WA_THREADS_STORAGE_KEY, JSON.stringify(threads));
      } catch {
        // Keep the filtered in-memory view if migration storage is unavailable.
      }
    }
    return threads;
  } catch {
    return isWaDemoContactsCleared(store) ? [] : (fallback ?? []);
  }
}

export function saveWaThreads(threads: WaThreadRecord[], storage?: WaStorageLike): void {
  const store = resolveStore(storage);
  if (!store) return;
  try {
    store.setItem(WA_THREADS_STORAGE_KEY, JSON.stringify(threads));
  } catch {
    // Ignore storage quota errors
  }
}

export function normalizeIndianPhone(rawInput: string): {
  isPhone: boolean;
  e164: string;
  digits: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) return { isPhone: false, e164: '', digits: '' };
  // Must consist solely of phone characters (+, digits, spaces, dashes, parens) and contain >= 8 digits
  if (!/^[+\d\s\-()]+$/.test(trimmed)) {
    return { isPhone: false, e164: '', digits: '' };
  }
  const digitsOnly = trimmed.replace(/[^\d]/g, '');
  if (digitsOnly.length < 8 || digitsOnly.length > 15) {
    return { isPhone: false, e164: '', digits: '' };
  }

  let finalDigits = digitsOnly;
  if (!trimmed.startsWith('+')) {
    if (digitsOnly.length === 10) {
      finalDigits = `91${digitsOnly}`;
    } else if (digitsOnly.length === 11 && digitsOnly.startsWith('0')) {
      finalDigits = `91${digitsOnly.slice(1)}`;
    }
  }
  return {
    isPhone: true,
    e164: `+${finalDigits}`,
    digits: finalDigits,
  };
}

export function buildWhatsAppDirectUrl(phoneOrDigits?: string, text = ''): string {
  const cleanDigits = (phoneOrDigits || '').replace(/[^\d]/g, '');
  const cleanText = text.trim();
  if (cleanDigits.length >= 8) {
    return cleanText
      ? `https://api.whatsapp.com/send?phone=${cleanDigits}&text=${encodeURIComponent(cleanText)}`
      : `https://api.whatsapp.com/send?phone=${cleanDigits}`;
  }
  return cleanText
    ? `https://api.whatsapp.com/send?text=${encodeURIComponent(cleanText)}`
    : 'https://api.whatsapp.com/send';
}

export type DirectRecipientResolution =
  | {
      kind: 'phone';
      displayLabel: string;
      phone: string;
      digits: string;
    }
  | {
      kind: 'saved';
      threadId?: string;
      contactId?: string;
      contactName: string;
      phone: string;
    }
  | {
      kind: 'unsaved_name';
      contactName: string;
      phone: '';
    };

export function resolveDirectRecipientInput(
  rawInput: string,
  threads: readonly WaThreadRecord[],
  contacts: readonly JarvisContact[] = [],
): DirectRecipientResolution | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const phoneInfo = normalizeIndianPhone(trimmed);
  if (phoneInfo.isPhone) {
    return {
      kind: 'phone',
      displayLabel: phoneInfo.e164,
      phone: phoneInfo.e164,
      digits: phoneInfo.digits,
    };
  }

  const q = trimmed.toLowerCase();
  const threadMatches = threads.filter((t) => t.contactName.toLowerCase() === q);
  if (threadMatches.length === 1) {
    const threadMatch = threadMatches[0];
    return {
      kind: 'saved',
      threadId: threadMatch.id,
      contactId: threadMatch.contactId,
      contactName: threadMatch.contactName,
      phone: threadMatch.phone,
    };
  }
  if (threadMatches.length > 1) {
    return { kind: 'unsaved_name', contactName: trimmed, phone: '' };
  }

  const contactMatches = contacts.filter((c) => c.name.toLowerCase() === q);
  if (contactMatches.length === 1) {
    const contactMatch = contactMatches[0];
    if (contactMatch.phones && contactMatch.phones.length > 1) {
      return { kind: 'unsaved_name', contactName: trimmed, phone: '' };
    }
    return {
      kind: 'saved',
      contactId: contactMatch.id,
      contactName: contactMatch.name,
      phone: contactMatch.phone,
    };
  }
  if (contactMatches.length > 1) {
    return { kind: 'unsaved_name', contactName: trimmed, phone: '' };
  }

  return {
    kind: 'unsaved_name',
    contactName: trimmed,
    phone: '',
  };
}

export function loadPersistentWaContacts(
  seedContacts: readonly JarvisContact[],
  storage?: WaStorageLike,
): JarvisContact[] {
  const store = resolveStore(storage);
  if (!store) return [...seedContacts];
  try {
    const raw = store.getItem(WA_USER_CONTACTS_STORAGE_KEY);
    if (raw === null) {
      if (isWaDemoContactsCleared(store)) return [];
      return [...seedContacts];
    }
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? (parsed as JarvisContact[]).filter(
          (contact) =>
            !SEED_DEMO_CONTACT_IDS.has(contact.id) &&
            !/^wa-contact-\d{10,}-[a-z0-9]{1,8}$/i.test(contact.id),
        )
      : [...seedContacts];
  } catch {
    return isWaDemoContactsCleared(store) ? [] : [...seedContacts];
  }
}

export function savePersistentWaContacts(
  contacts: readonly JarvisContact[],
  storage?: WaStorageLike,
): void {
  const store = resolveStore(storage);
  if (!store) return;
  try {
    store.setItem(WA_USER_CONTACTS_STORAGE_KEY, JSON.stringify(contacts));
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeSyncedWaContacts(
  existing: readonly JarvisContact[],
  synced: readonly JarvisContact[],
  storage?: WaStorageLike,
): { contacts: JarvisContact[]; addedCount: number; updatedCount: number } {
  const byDigits = new Map<string, JarvisContact>();
  const ordered: JarvisContact[] = [];

  for (const c of existing) {
    for (const phone of c.phones?.length ? c.phones.map((entry) => entry.number) : [c.phone]) {
      const digits = normalizeIndianPhone(phone).digits || phone.replace(/[^\d]/g, '');
      if (digits) byDigits.set(digits, c);
    }
    ordered.push(c);
  }

  let addedCount = 0;
  let updatedCount = 0;
  for (const incoming of synced) {
    const incomingPhones = incoming.phones?.length
      ? incoming.phones
      : [{ number: incoming.phone, label: incoming.label }];
    const matched = incomingPhones
      .map((phone) => {
        const digits = normalizeIndianPhone(phone.number).digits || phone.number.replace(/[^\d]/g, '');
        return digits ? byDigits.get(digits) : undefined;
      })
      .find((contact): contact is JarvisContact => Boolean(contact));
    const match = matched;
    if (match) {
      const allPhones = [...(match.phones?.length ? match.phones : [{ number: match.phone }])];
      for (const phone of incomingPhones) {
        const digits = normalizeIndianPhone(phone.number).digits || phone.number.replace(/[^\d]/g, '');
        if (digits && !allPhones.some((entry) =>
          (normalizeIndianPhone(entry.number).digits || entry.number.replace(/[^\d]/g, '')) === digits,
        )) allPhones.push(phone);
      }
      const idx = ordered.findIndex((item) => item.id === match.id);
      if (idx >= 0) {
        const updated: JarvisContact = {
          ...match,
          name: match.name === match.phone ? incoming.name : match.name,
          phones: allPhones,
          whatsappAvailable: incoming.whatsappAvailable,
          whatsappAvailability: incoming.whatsappAvailability,
        };
        ordered[idx] = updated;
        for (const phone of allPhones) {
          const digits = normalizeIndianPhone(phone.number).digits || phone.number.replace(/[^\d]/g, '');
          if (digits) byDigits.set(digits, updated);
        }
      }
      updatedCount += 1;
      continue;
    }
    const normalizedPhone = normalizeIndianPhone(incoming.phone);
    const normalizedContact: JarvisContact = {
      ...incoming,
      phone: normalizedPhone.isPhone ? normalizedPhone.e164 : incoming.phone,
    };
    for (const phone of incomingPhones) {
      const digits = normalizeIndianPhone(phone.number).digits || phone.number.replace(/[^\d]/g, '');
      if (digits) byDigits.set(digits, normalizedContact);
    }
    ordered.push(normalizedContact);
    addedCount += 1;
  }

  savePersistentWaContacts(ordered, storage);
  return { contacts: ordered, addedCount, updatedCount };
}

export function deletePersistentWaContact(
  existing: readonly JarvisContact[],
  contactId: string,
  storage?: WaStorageLike,
): JarvisContact[] {
  const next = existing.filter((c) => c.id !== contactId);
  savePersistentWaContacts(next, storage);
  if (SEED_DEMO_CONTACT_IDS.has(contactId) && next.every((c) => !SEED_DEMO_CONTACT_IDS.has(c.id))) {
    resolveStore(storage)?.setItem(WA_DEMO_CLEARED_KEY, 'true');
  }
  return next;
}

export const SEED_DEMO_NOTIF_IDS: ReadonlySet<string> = new Set(['wn-1', 'wn-2', 'wn-3']);

export function clearDemoWaContactsAndThreads(
  existingContacts: readonly JarvisContact[],
  existingThreads: readonly WaThreadRecord[],
  storage?: WaStorageLike,
): { contacts: JarvisContact[]; threads: WaThreadRecord[] } {
  const store = resolveStore(storage);
  try {
    store?.setItem(WA_DEMO_CLEARED_KEY, 'true');
  } catch {
    // Ignore storage errors
  }
  const contacts = existingContacts.filter((c) => !SEED_DEMO_CONTACT_IDS.has(c.id));
  const threads = existingThreads.filter((t) => !SEED_DEMO_THREAD_IDS.has(t.id));
  savePersistentWaContacts(contacts, store ?? undefined);
  saveWaThreads(threads, store ?? undefined);
  if (store) {
    try {
      const rawNotifs = store.getItem(WA_NOTIFS_STORAGE_KEY);
      if (rawNotifs) {
        const parsed = JSON.parse(rawNotifs) as WaNotificationItem[];
        if (Array.isArray(parsed)) {
          store.setItem(
            WA_NOTIFS_STORAGE_KEY,
            JSON.stringify(parsed.filter((n) => !SEED_DEMO_NOTIF_IDS.has(n.id))),
          );
        }
      } else {
        store.setItem(WA_NOTIFS_STORAGE_KEY, '[]');
      }
    } catch {
      // Ignore storage errors
    }
  } else if (typeof window !== 'undefined') {
    const filteredNotifs = loadWaNotifications().filter((n) => !SEED_DEMO_NOTIF_IDS.has(n.id));
    saveWaNotifications(filteredNotifs);
  }
  return { contacts, threads };
}

export function loadWaNotifications(): WaNotificationItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(WA_NOTIFS_STORAGE_KEY);
    if (raw === null) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? (parsed as WaNotificationItem[]).filter(
          (notification) => !SEED_DEMO_NOTIF_IDS.has(notification.id),
        )
      : [];
  } catch {
    return [];
  }
}

export function saveWaNotifications(notifs: WaNotificationItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WA_NOTIFS_STORAGE_KEY, JSON.stringify(notifs));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadWaMediaGallery(): WaMediaItem[] {
  if (typeof window === 'undefined') return DEFAULT_WA_MEDIA_GALLERY;
  try {
    const raw = window.localStorage.getItem(WA_MEDIA_STORAGE_KEY);
    if (!raw) return DEFAULT_WA_MEDIA_GALLERY;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_WA_MEDIA_GALLERY;
    return parsed as WaMediaItem[];
  } catch {
    return DEFAULT_WA_MEDIA_GALLERY;
  }
}

export function saveWaMediaGallery(items: WaMediaItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    // Avoid exceeding localStorage quota with huge data URLs: keep up to 40 items
    window.localStorage.setItem(WA_MEDIA_STORAGE_KEY, JSON.stringify(items.slice(0, 40)));
  } catch {
    // Ignore quota errors
  }
}
