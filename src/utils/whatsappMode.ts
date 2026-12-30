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

export type WaChatKind = 'direct' | 'group';
export type WaTickStatus = 'queued' | 'sent' | 'delivered' | 'read';
export type WaChatFilter = 'all' | 'unread' | 'groups' | 'scheduled';
export type WaMediaFolder = 'All' | 'Camera' | 'AR Captures' | 'Screenshots';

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

export interface WaMessage {
  id: string;
  threadId: string;
  sender: 'me' | 'them';
  senderName?: string;
  type: 'text' | 'voice' | 'media' | 'system';
  text?: string;
  mediaItems?: WaMessageMedia[];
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
      if (filter === 'unread' && t.unreadCount <= 0) return false;
      if (filter === 'groups' && t.kind !== 'group') return false;
      if (filter === 'scheduled') return false;
      if (!q) return true;
      return (
        t.contactName.toLowerCase().includes(q) ||
        t.lastMessage.toLowerCase().includes(q) ||
        t.phone.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (b.timestampMs !== a.timestampMs) return b.timestampMs - a.timestampMs;
      return Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    });
}

export function formatMessagePreview(msg: WaMessage): string {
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
  const normName = contactName.trim().toLowerCase();
  const normDigits = phone.replace(/[^\d]/g, '');
  const existing = threads.find((t) => {
    if (contactId && t.contactId === contactId) return true;
    if (normDigits && t.phone.replace(/[^\d]/g, '') === normDigits) return true;
    if (normName && t.contactName.toLowerCase() === normName) return true;
    return false;
  });
  if (existing) {
    return { threads: [...threads], threadId: existing.id };
  }
  const cleanName = contactName.trim() || phone.trim() || 'WhatsApp Contact';
  const id = `wa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const created: WaThreadRecord = {
    id,
    contactId,
    contactName: cleanName,
    phone: phone.trim(),
    kind: 'direct',
    initials: getInitials(cleanName),
    avatarBg: pickAvatarBg(cleanName),
    onlineStatus: 'tap to call or message',
    lastMessage: 'Start a WhatsApp conversation',
    timeLabel: 'Now',
    timestampMs: Date.now(),
    unreadCount: 0,
    messages: [],
  };
  return { threads: [created, ...threads], threadId: id };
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
  if (!store) return fallback ?? buildSeedWhatsAppThreads();
  try {
    const raw = store.getItem(WA_THREADS_STORAGE_KEY);
    if (raw === null) {
      if (isWaDemoContactsCleared(store)) return [];
      return fallback ?? buildSeedWhatsAppThreads();
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return isWaDemoContactsCleared(store) ? [] : (fallback ?? buildSeedWhatsAppThreads());
    }
    // Preserve empty array [] so deleted threads/demo contacts never reappear on reload
    return parsed as WaThreadRecord[];
  } catch {
    return isWaDemoContactsCleared(store) ? [] : (fallback ?? buildSeedWhatsAppThreads());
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
  const threadMatch =
    threads.find((t) => t.contactName.toLowerCase() === q) ||
    threads.find((t) => t.contactName.toLowerCase().includes(q));
  if (threadMatch) {
    return {
      kind: 'saved',
      threadId: threadMatch.id,
      contactId: threadMatch.contactId,
      contactName: threadMatch.contactName,
      phone: threadMatch.phone,
    };
  }

  const contactMatch =
    contacts.find((c) => c.name.toLowerCase() === q) ||
    contacts.find((c) => c.name.toLowerCase().includes(q));
  if (contactMatch) {
    return {
      kind: 'saved',
      contactId: contactMatch.id,
      contactName: contactMatch.name,
      phone: contactMatch.phone,
    };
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
    return Array.isArray(parsed) ? (parsed as JarvisContact[]) : [...seedContacts];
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

export function addPersistentWaContact(
  existing: readonly JarvisContact[],
  input: { name: string; phone: string; label?: string },
  storage?: WaStorageLike,
): { contacts: JarvisContact[]; created: JarvisContact } {
  const phoneInfo = normalizeIndianPhone(input.phone);
  const formattedPhone = phoneInfo.isPhone ? phoneInfo.e164 : input.phone.trim();
  const created: JarvisContact = {
    id: `wa-contact-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: input.name.trim() || formattedPhone || 'WhatsApp Contact',
    phone: formattedPhone,
    label: input.label?.trim() || 'WhatsApp',
    whatsappAvailable: true,
    favorite: false,
    createdAt: new Date().toISOString(),
  };
  const next = [created, ...existing];
  savePersistentWaContacts(next, storage);
  return { contacts: next, created };
}

export function mergeSyncedWaContacts(
  existing: readonly JarvisContact[],
  synced: readonly JarvisContact[],
  storage?: WaStorageLike,
): { contacts: JarvisContact[]; addedCount: number; updatedCount: number } {
  const byDigits = new Map<string, JarvisContact>();
  const ordered: JarvisContact[] = [];

  for (const c of existing) {
    const digits = normalizeIndianPhone(c.phone).digits || c.phone.replace(/[^\d]/g, '');
    if (digits) byDigits.set(digits, c);
    ordered.push(c);
  }

  let addedCount = 0;
  let updatedCount = 0;
  for (const incoming of synced) {
    const norm = normalizeIndianPhone(incoming.phone);
    const digits = norm.digits || incoming.phone.replace(/[^\d]/g, '');
    if (!digits) continue;
    const match = byDigits.get(digits);
    if (match) {
      if (match.name === match.phone && incoming.name && incoming.name !== match.name) {
        const idx = ordered.findIndex((item) => item.id === match.id);
        if (idx >= 0) {
          ordered[idx] = { ...match, name: incoming.name, whatsappAvailable: true };
          updatedCount += 1;
        }
      }
      continue;
    }
    const normalizedContact: JarvisContact = {
      ...incoming,
      phone: norm.isPhone ? norm.e164 : incoming.phone,
      whatsappAvailable: incoming.whatsappAvailable ?? true,
    };
    byDigits.set(digits, normalizedContact);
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
  if (typeof window === 'undefined') return buildSeedWaNotifications();
  try {
    const raw = window.localStorage.getItem(WA_NOTIFS_STORAGE_KEY);
    if (raw === null) {
      return isWaDemoContactsCleared() ? [] : buildSeedWaNotifications();
    }
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? (parsed as WaNotificationItem[])
      : isWaDemoContactsCleared()
        ? []
        : buildSeedWaNotifications();
  } catch {
    return isWaDemoContactsCleared() ? [] : buildSeedWaNotifications();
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
