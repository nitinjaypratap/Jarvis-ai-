export interface PhoneAppEntry {
  id: string;
  name: string;
  category: 'Communication' | 'Media' | 'Productivity' | 'Finance' | 'Utilities' | 'Social' | 'System';
  deepLink: string;
  fallbackUrl: string;
  packageName?: string;
  iconKey: string;
  accentColor: string;
  keywords: string[];
  isCustom?: boolean;
}

export interface AppChatMessage {
  id: string;
  role: 'user' | 'jarvis';
  text: string;
  timestamp: string;
  launchUrl?: string;
  launchLabel?: string;
}

export interface ScheduledWhatsAppMessage {
  id: string;
  contactName: string;
  phone: string;
  message: string;
  scheduledAtIso: string;
  status: 'scheduled' | 'sent' | 'cancelled';
  sentAtIso?: string;
  createdAtIso: string;
}

export interface RoutedAppCommandResult {
  appId: string;
  appName: string;
  actionLabel: string;
  replyText: string;
  launchUrl?: string;
  launchLabel?: string;
  requiresConfirmation?: boolean;
  delegateAction?:
    | 'call'
    | 'whatsapp_send'
    | 'whatsapp_call'
    | 'whatsapp_video'
    | 'settings_panel'
    | 'schedule_whatsapp'
    | 'open_chronos'
    | 'open_quantum'
    | 'general_command';
  delegateValue?: string;
}

export const CUSTOM_APPS_STORAGE_KEY = 'jarvis_custom_apps_v1';
export const APP_CHAT_STORAGE_PREFIX = 'jarvis_app_chat_v1_';
export const SCHEDULED_WA_STORAGE_KEY = 'jarvis_scheduled_whatsapp_v1';

export const DEFAULT_PHONE_APPS: PhoneAppEntry[] = [
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    category: 'Communication',
    deepLink: 'https://wa.me/',
    fallbackUrl: 'https://web.whatsapp.com',
    packageName: 'com.whatsapp',
    iconKey: 'whatsapp',
    accentColor: 'text-emerald-400',
    keywords: ['whatsapp', 'wa', 'whats app', 'msg', 'message', 'chat'],
  },
  {
    id: 'youtube',
    name: 'YouTube',
    category: 'Media',
    deepLink: 'https://www.youtube.com',
    fallbackUrl: 'https://www.youtube.com',
    packageName: 'com.google.android.youtube',
    iconKey: 'youtube',
    accentColor: 'text-rose-400',
    keywords: ['youtube', 'yt', 'video', 'gaana', 'song'],
  },
  {
    id: 'chrome',
    name: 'Chrome',
    category: 'Utilities',
    deepLink: 'https://www.google.com',
    fallbackUrl: 'https://www.google.com',
    packageName: 'com.android.chrome',
    iconKey: 'chrome',
    accentColor: 'text-sky-400',
    keywords: ['chrome', 'browser', 'google', 'web'],
  },
  {
    id: 'gmail',
    name: 'Gmail',
    category: 'Communication',
    deepLink: 'https://mail.google.com',
    fallbackUrl: 'https://mail.google.com',
    packageName: 'com.google.android.gm',
    iconKey: 'gmail',
    accentColor: 'text-red-400',
    keywords: ['gmail', 'mail', 'email', 'inbox'],
  },
  {
    id: 'maps',
    name: 'Google Maps',
    category: 'Utilities',
    deepLink: 'https://maps.google.com',
    fallbackUrl: 'https://maps.google.com',
    packageName: 'com.google.android.apps.maps',
    iconKey: 'maps',
    accentColor: 'text-emerald-300',
    keywords: ['maps', 'google maps', 'map', 'navigation', 'directions', 'rasta'],
  },
  {
    id: 'phone',
    name: 'Phone',
    category: 'Communication',
    deepLink: 'tel:',
    fallbackUrl: 'tel:',
    packageName: 'com.google.android.dialer',
    iconKey: 'phone',
    accentColor: 'text-cyan-400',
    keywords: ['phone', 'dialer', 'call', 'phone app'],
  },
  {
    id: 'camera',
    name: 'Camera',
    category: 'Media',
    deepLink: 'intent:#Intent;action=android.media.action.STILL_IMAGE_CAMERA;end',
    fallbackUrl: '',
    packageName: 'com.android.camera',
    iconKey: 'camera',
    accentColor: 'text-slate-200',
    keywords: ['camera', 'selfie', 'photo click'],
  },
  {
    id: 'settings',
    name: 'Settings',
    category: 'System',
    deepLink: 'intent:#Intent;action=android.settings.SETTINGS;end',
    fallbackUrl: '',
    packageName: 'com.android.settings',
    iconKey: 'settings',
    accentColor: 'text-slate-300',
    keywords: ['settings', 'setting', 'wifi', 'bluetooth', 'brightness', 'volume'],
  },
  {
    id: 'instagram',
    name: 'Instagram',
    category: 'Social',
    deepLink: 'https://www.instagram.com',
    fallbackUrl: 'https://www.instagram.com',
    packageName: 'com.instagram.android',
    iconKey: 'instagram',
    accentColor: 'text-pink-400',
    keywords: ['instagram', 'insta', 'ig', 'reels'],
  },
  {
    id: 'telegram',
    name: 'Telegram',
    category: 'Communication',
    deepLink: 'https://web.telegram.org',
    fallbackUrl: 'https://web.telegram.org',
    packageName: 'org.telegram.messenger',
    iconKey: 'telegram',
    accentColor: 'text-sky-300',
    keywords: ['telegram', 'tg'],
  },
  {
    id: 'spotify',
    name: 'Spotify',
    category: 'Media',
    deepLink: 'https://open.spotify.com',
    fallbackUrl: 'https://open.spotify.com',
    packageName: 'com.spotify.music',
    iconKey: 'spotify',
    accentColor: 'text-emerald-400',
    keywords: ['spotify', 'music app', 'playlist'],
  },
  {
    id: 'gpay',
    name: 'Google Pay',
    category: 'Finance',
    deepLink: 'https://pay.google.com',
    fallbackUrl: 'https://pay.google.com',
    packageName: 'com.google.android.apps.nbu.paisa.user',
    iconKey: 'gpay',
    accentColor: 'text-blue-400',
    keywords: ['google pay', 'gpay', 'upi'],
  },
  {
    id: 'phonepe',
    name: 'PhonePe',
    category: 'Finance',
    deepLink: 'https://www.phonepe.com',
    fallbackUrl: 'https://www.phonepe.com',
    packageName: 'com.phonepe.app',
    iconKey: 'phonepe',
    accentColor: 'text-violet-400',
    keywords: ['phonepe', 'phone pe'],
  },
  {
    id: 'files',
    name: 'Files',
    category: 'Utilities',
    deepLink: 'https://drive.google.com',
    fallbackUrl: 'https://drive.google.com',
    packageName: 'com.google.android.apps.nbu.files',
    iconKey: 'files',
    accentColor: 'text-amber-300',
    keywords: ['files', 'file manager', 'documents', 'drive'],
  },
  {
    id: 'chronos',
    name: 'CHRONOS',
    category: 'Productivity',
    deepLink: '',
    fallbackUrl: '',
    packageName: 'com.jarvis.chronos',
    iconKey: 'chronos',
    accentColor: 'text-amber-400',
    keywords: [
      'chronos',
      'clock',
      'alarm',
      'alarms',
      'timer',
      'stopwatch',
      'schedule',
      'timetable',
      'planner',
      'focus lock',
      'world clock',
    ],
  },
  {
    id: 'quantum',
    name: 'QUANTUM',
    category: 'Utilities',
    deepLink: '',
    fallbackUrl: '',
    packageName: 'com.jarvis.quantum',
    iconKey: 'quantum',
    accentColor: 'text-cyan-400',
    keywords: [
      'quantum',
      'calculator',
      'calc',
      'math',
      'maths',
      'hisab',
      'scientific',
      'units',
      'converter',
      'ar calc',
    ],
  },
  {
    id: 'playstore',
    name: 'Play Store',
    category: 'System',
    deepLink: 'https://play.google.com/store',
    fallbackUrl: 'https://play.google.com/store',
    packageName: 'com.android.vending',
    iconKey: 'playstore',
    accentColor: 'text-emerald-300',
    keywords: ['play store', 'playstore', 'app store', 'download app'],
  },
  {
    id: 'photos',
    name: 'Photos',
    category: 'Media',
    deepLink: 'https://photos.google.com',
    fallbackUrl: 'https://photos.google.com',
    packageName: 'com.google.android.apps.photos',
    iconKey: 'photos',
    accentColor: 'text-yellow-300',
    keywords: ['photos', 'gallery', 'google photos', 'pictures'],
  },
];

export const APP_COMMAND_CHIPS: Record<string, string[]> = {
  whatsapp: ['Send message', 'Schedule message', 'Voice call', 'Video call'],
  youtube: ['Search', 'Play song', 'Open channel', 'Trending'],
  chrome: ['Search web', 'Open website', 'Weather', 'News'],
  gmail: ['Compose email', 'Open Inbox', 'Search emails', 'Sent mail'],
  maps: ['Directions', 'Nearby restaurants', 'Traffic', 'Home route'],
  phone: ['Call contact', 'Dial number', 'Recent calls'],
  camera: ['Open camera', 'Selfie mode', 'Record video'],
  settings: ['WiFi', 'Bluetooth', 'Brightness', 'Volume'],
  instagram: ['Open Reels', 'Search profile', 'Messages'],
  telegram: ['Open chats', 'Search channel', 'Send message'],
  spotify: ['Play song', 'Search playlist', 'Workout mix', 'Focus music'],
  gpay: ['Open Google Pay', 'Check history'],
  phonepe: ['Open PhonePe', 'Check history'],
  files: ['Open Files', 'Recent downloads', 'Search documents'],
  chronos: ['Open Clock', 'Open Schedule', 'Set alarm', 'Start timer'],
  quantum: ['Standard calc', 'Scientific calc', 'Unit converter', 'AR calc HUD'],
  playstore: ['Search app', 'My apps', 'Top charts'],
  photos: ['Open gallery', 'Recent photos', 'Search memories'],
};

export function getAppCommandChips(appId: string): string[] {
  return APP_COMMAND_CHIPS[appId] || ['Open app', 'Search'];
}

export function isSafeAppUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) {
    return false;
  }
  if (/^(https?:\/\/|tel:|mailto:|geo:|intent:|market:\/\/)/i.test(trimmed)) {
    return true;
  }
  // Bare Android package name like com.example.app
  if (/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/i.test(trimmed)) {
    return true;
  }
  // Bare domain like example.com
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed)) {
    return true;
  }
  return false;
}

export function normalizeAppLaunchTarget(raw: string): { deepLink: string; fallbackUrl: string; packageName?: string } | null {
  const trimmed = raw.trim();
  if (!isSafeAppUrl(trimmed)) return null;
  if (/^(https?:\/\/|tel:|mailto:|geo:|intent:|market:\/\/)/i.test(trimmed)) {
    return {
      deepLink: trimmed,
      fallbackUrl: /^https?:\/\//i.test(trimmed) || /^tel:/i.test(trimmed) || /^mailto:/i.test(trimmed)
        ? trimmed
        : '',
    };
  }
  // Android package name heuristic (starts with com., org., net., in., io.)
  if (/^(com|org|net|in|io|app)\.[a-z0-9_]+(\.[a-z0-9_]+)+$/i.test(trimmed)) {
    return {
      deepLink: `intent://#Intent;package=${trimmed};end`,
      fallbackUrl: `https://play.google.com/store/apps/details?id=${encodeURIComponent(trimmed)}`,
      packageName: trimmed,
    };
  }
  return {
    deepLink: `https://${trimmed}`,
    fallbackUrl: `https://${trimmed}`,
  };
}

export function buildWaMeUrl(phone: string, text?: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  const normalized =
    digits.length === 10
      ? `91${digits}`
      : digits.length === 11 && digits.startsWith('0')
        ? `91${digits.slice(1)}`
        : digits;
  const encoded = text?.trim() ? `?text=${encodeURIComponent(text.trim())}` : '';
  return normalized ? `https://wa.me/${normalized}${encoded}` : `https://wa.me/${encoded}`;
}

export function detectAppFromCommand(
  rawCommand: string,
  allApps: PhoneAppEntry[],
): PhoneAppEntry | null {
  const lower = rawCommand.toLowerCase().trim();
  if (!lower) return null;

  // Explicit Hinglish / English phrasing: "mom ko msg bhejo" -> WhatsApp
  if (/\b(ko\s+(msg|message|whatsapp)|send\s+msg|whatsapp\s+par|whatsapp\s+pe)\b/i.test(lower)) {
    const wa = allApps.find((a) => a.id === 'whatsapp');
    if (wa) return wa;
  }

  // Prefer longest keyword match so "google pay" beats "google"
  let bestMatch: { app: PhoneAppEntry; len: number } | null = null;
  for (const app of allApps) {
    const candidates = [app.name.toLowerCase(), ...app.keywords.map((k) => k.toLowerCase())];
    for (const kw of candidates) {
      if (!kw || kw.length < 2) continue;
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`\\b${escaped}\\b`, 'i');
      if (regex.test(lower)) {
        if (!bestMatch || kw.length > bestMatch.len) {
          bestMatch = { app, len: kw.length };
        }
      }
    }
  }
  return bestMatch ? bestMatch.app : null;
}

function cleanQueryForApp(raw: string, stripWords: string[]): string {
  let result = raw.trim();
  for (const w of stripWords) {
    const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), ' ');
  }
  return result.replace(/\s+/g, ' ').trim();
}

export function routeAppCommand(
  rawCommand: string,
  selectedApp: PhoneAppEntry | null,
  allApps: PhoneAppEntry[],
): RoutedAppCommandResult | null {
  const command = rawCommand.trim();
  if (!command) return null;
  const lower = command.toLowerCase();

  // Critical Rule: if an app IS selected, execute inside THAT app only.
  // If NO app is selected, auto-detect from text; return null if none detected.
  const targetApp = selectedApp ?? detectAppFromCommand(command, allApps);
  if (!targetApp) return null;

  switch (targetApp.id) {
    case 'youtube': {
      if (/^trending$/i.test(command)) {
        const url = 'https://www.youtube.com/feed/trending';
        return {
          appId: 'youtube',
          appName: 'YouTube',
          actionLabel: 'Trending',
          replyText: 'Opening YouTube Trending feed.',
          launchUrl: url,
          launchLabel: 'Open YouTube Trending',
        };
      }
      if (/^open channel\b/i.test(command)) {
        const channelQuery = command.replace(/^open channel\s*/i, '').trim() || 'featured';
        const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${channelQuery} channel`)}`;
        return {
          appId: 'youtube',
          appName: 'YouTube',
          actionLabel: 'Open Channel',
          replyText: `Searching YouTube channel: "${channelQuery}".`,
          launchUrl: url,
          launchLabel: 'Open Channel on YouTube',
        };
      }
      const query =
        cleanQueryForApp(command, [
          'youtube',
          'yt',
          'par',
          'pe',
          'on',
          'search',
          'play',
          'chalao',
          'bajao',
          'kholo',
          'open',
          'for',
        ]) || command;
      const isBareOpen = /^(open\s+youtube|youtube\s+kholo|youtube)$/i.test(command);
      if (isBareOpen) {
        return {
          appId: 'youtube',
          appName: 'YouTube',
          actionLabel: 'Open YouTube',
          replyText: 'Opening YouTube.',
          launchUrl: 'https://www.youtube.com',
          launchLabel: 'Open YouTube',
        };
      }
      const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
      return {
        appId: 'youtube',
        appName: 'YouTube',
        actionLabel: /play|song|gaana|music|chalao|bajao/i.test(lower) ? 'Play on YouTube' : 'YouTube Search',
        replyText: `Opening YouTube search results for "${query}".`,
        launchUrl: url,
        launchLabel: `Search "${query}" on YouTube`,
      };
    }

    case 'whatsapp': {
      if (/schedule/i.test(lower)) {
        return {
          appId: 'whatsapp',
          appName: 'WhatsApp',
          actionLabel: 'Schedule Message',
          replyText: 'Opening the Schedule Message section below — pick a contact, message, and future date & time.',
          delegateAction: 'schedule_whatsapp',
        };
      }
      if (/video\s*call/i.test(lower)) {
        return {
          appId: 'whatsapp',
          appName: 'WhatsApp',
          actionLabel: 'WhatsApp Video Call',
          replyText: `Preparing WhatsApp video call for "${command}".`,
          delegateAction: 'whatsapp_video',
          delegateValue: command,
        };
      }
      if (/voice\s*call|\bcall\b/i.test(lower)) {
        return {
          appId: 'whatsapp',
          appName: 'WhatsApp',
          actionLabel: 'WhatsApp Voice Call',
          replyText: `Preparing WhatsApp voice call for "${command}".`,
          delegateAction: 'whatsapp_call',
          delegateValue: command,
        };
      }
      const bareOpen = /^(open\s+whatsapp|whatsapp\s+kholo|whatsapp)$/i.test(command);
      if (bareOpen) {
        return {
          appId: 'whatsapp',
          appName: 'WhatsApp',
          actionLabel: 'Open WhatsApp',
          replyText: 'Opening WhatsApp workspace.',
          launchUrl: 'https://web.whatsapp.com',
          launchLabel: 'Open WhatsApp Web',
        };
      }
      return {
        appId: 'whatsapp',
        appName: 'WhatsApp',
        actionLabel: 'WhatsApp Message',
        replyText: `Routed to WhatsApp: "${command}". Review or confirm before sending.`,
        delegateAction: 'whatsapp_send',
        delegateValue: command,
        requiresConfirmation: true,
      };
    }

    case 'phone': {
      return {
        appId: 'phone',
        appName: 'Phone',
        actionLabel: 'Phone Call',
        replyText: `Preparing Phone dialer for "${command}".`,
        delegateAction: 'call',
        delegateValue: command,
        requiresConfirmation: true,
      };
    }

    case 'settings': {
      const panel = /wifi|wi-fi/i.test(lower)
        ? 'wifi'
        : /bluetooth/i.test(lower)
          ? 'bluetooth'
          : /brightness/i.test(lower)
            ? 'brightness'
            : /volume/i.test(lower)
              ? 'volume'
              : 'settings';
      return {
        appId: 'settings',
        appName: 'Settings',
        actionLabel: `${panel.toUpperCase()} Control`,
        replyText: `Routing "${command}" to device ${panel} settings.`,
        delegateAction: 'settings_panel',
        delegateValue: panel,
      };
    }

    case 'chrome': {
      const query = cleanQueryForApp(command, ['chrome', 'browser', 'search', 'web', 'open', 'on', 'kholo']) || command;
      const isUrl = /^https?:\/\//i.test(query) || /^[a-z0-9-]+\.[a-z]{2,}/i.test(query);
      const url = isUrl
        ? /^https?:\/\//i.test(query)
          ? query
          : `https://${query}`
        : `https://www.google.com/search?q=${encodeURIComponent(query)}`;
      return {
        appId: 'chrome',
        appName: 'Chrome',
        actionLabel: isUrl ? 'Open Website' : 'Web Search',
        replyText: isUrl ? `Opening ${url} in Chrome.` : `Searching Chrome for "${query}".`,
        launchUrl: url,
        launchLabel: isUrl ? 'Open Website' : `Search "${query}"`,
      };
    }

    case 'maps': {
      const query = cleanQueryForApp(command, ['maps', 'google maps', 'directions', 'navigate', 'open', 'search', 'kholo']);
      const url = query
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
        : 'https://maps.google.com';
      return {
        appId: 'maps',
        appName: 'Google Maps',
        actionLabel: 'Maps Lookup',
        replyText: query ? `Opening Google Maps for "${query}".` : 'Opening Google Maps.',
        launchUrl: url,
        launchLabel: query ? `Maps: ${query}` : 'Open Google Maps',
      };
    }

    case 'spotify': {
      const query = cleanQueryForApp(command, ['spotify', 'play', 'song', 'search', 'music', 'open', 'par', 'pe', 'chalao']);
      const url = query
        ? `https://open.spotify.com/search/${encodeURIComponent(query)}`
        : 'https://open.spotify.com';
      return {
        appId: 'spotify',
        appName: 'Spotify',
        actionLabel: query ? 'Spotify Search' : 'Open Spotify',
        replyText: query ? `Searching Spotify for "${query}".` : 'Opening Spotify.',
        launchUrl: url,
        launchLabel: query ? `Spotify: ${query}` : 'Open Spotify',
      };
    }

    case 'gmail': {
      const url = /compose/i.test(lower)
        ? 'https://mail.google.com/mail/?view=cm&fs=1'
        : /sent/i.test(lower)
          ? 'https://mail.google.com/mail/#sent'
          : 'https://mail.google.com';
      return {
        appId: 'gmail',
        appName: 'Gmail',
        actionLabel: /compose/i.test(lower) ? 'Compose Email' : 'Open Gmail',
        replyText: /compose/i.test(lower) ? 'Opening Gmail compose window.' : 'Opening Gmail.',
        launchUrl: url,
        launchLabel: 'Open Gmail',
      };
    }

    case 'playstore': {
      const query = cleanQueryForApp(command, ['play store', 'playstore', 'search', 'download', 'app', 'open']);
      const url = query
        ? `https://play.google.com/store/search?q=${encodeURIComponent(query)}&c=apps`
        : 'https://play.google.com/store';
      return {
        appId: 'playstore',
        appName: 'Play Store',
        actionLabel: query ? 'Search App' : 'Open Play Store',
        replyText: query ? `Searching Play Store for "${query}".` : 'Opening Play Store.',
        launchUrl: url,
        launchLabel: query ? `Play Store: ${query}` : 'Open Play Store',
      };
    }

    case 'chronos': {
      const targetTab = /schedule|timetable|planner|task|focus\s*lock|lock/i.test(lower)
        ? 'schedule'
        : /alarm/i.test(lower)
          ? 'alarms'
          : /timer/i.test(lower)
            ? 'timer'
            : /stopwatch/i.test(lower)
              ? 'stopwatch'
              : /world/i.test(lower)
                ? 'world'
                : 'clock';
      return {
        appId: 'chronos',
        appName: 'CHRONOS',
        actionLabel: targetTab === 'schedule' ? 'Open Schedule' : 'Open CHRONOS',
        replyText:
          targetTab === 'schedule'
            ? 'Opening CHRONOS Schedule & Focus-Lock HUD.'
            : `Opening CHRONOS HUD (${targetTab}).`,
        delegateAction: 'open_chronos',
        delegateValue: targetTab,
      };
    }

    case 'quantum': {
      return {
        appId: 'quantum',
        appName: 'QUANTUM',
        actionLabel: 'Open QUANTUM',
        replyText: 'Opening QUANTUM AI & AR Calculator HUD.',
        delegateAction: 'open_quantum',
        delegateValue: command,
      };
    }

    default: {
      const url = targetApp.fallbackUrl || targetApp.deepLink;
      return {
        appId: targetApp.id,
        appName: targetApp.name,
        actionLabel: `Open ${targetApp.name}`,
        replyText: url
          ? `Ready to launch ${targetApp.name} for "${command}".`
          : `${targetApp.name} command noted ("${command}"). Native app launch requires the Android APK build.`,
        launchUrl: url || undefined,
        launchLabel: url ? `Open ${targetApp.name}` : undefined,
      };
    }
  }
}

export function formatScheduledCountdown(scheduledAtIso: string, now: Date = new Date()): string {
  const targetMs = new Date(scheduledAtIso).getTime();
  if (Number.isNaN(targetMs)) return 'Invalid time';
  const diffMs = targetMs - now.getTime();
  if (diffMs <= 0) return 'Due now';
  const totalMin = Math.ceil(diffMs / 60_000);
  const days = Math.floor(totalMin / (24 * 60));
  const hours = Math.floor((totalMin % (24 * 60)) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `In ${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `In ${hours}h ${mins}m`;
  return `In ${mins}m`;
}

export function getDueScheduledMessages(
  messages: ScheduledWhatsAppMessage[],
  now: Date = new Date(),
): ScheduledWhatsAppMessage[] {
  const nowMs = now.getTime();
  return messages.filter((msg) => {
    if (msg.status !== 'scheduled') return false;
    const dueMs = new Date(msg.scheduledAtIso).getTime();
    return !Number.isNaN(dueMs) && dueMs <= nowMs;
  });
}

export function loadCustomApps(): PhoneAppEntry[] {
  try {
    const raw = localStorage.getItem(CUSTOM_APPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PhoneAppEntry =>
        Boolean(item) &&
        typeof (item as PhoneAppEntry).id === 'string' &&
        typeof (item as PhoneAppEntry).name === 'string' &&
        isSafeAppUrl((item as PhoneAppEntry).deepLink || (item as PhoneAppEntry).fallbackUrl || ''),
    );
  } catch {
    return [];
  }
}

export function saveCustomApps(apps: PhoneAppEntry[]): void {
  try {
    localStorage.setItem(CUSTOM_APPS_STORAGE_KEY, JSON.stringify(apps));
  } catch {
    // Ignore storage errors
  }
}

export function loadAppChatHistory(appId: string): AppChatMessage[] {
  try {
    const raw = localStorage.getItem(`${APP_CHAT_STORAGE_PREFIX}${appId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as AppChatMessage[]) : [];
  } catch {
    return [];
  }
}

export function saveAppChatHistory(appId: string, messages: AppChatMessage[]): void {
  try {
    localStorage.setItem(`${APP_CHAT_STORAGE_PREFIX}${appId}`, JSON.stringify(messages.slice(-100)));
  } catch {
    // Ignore storage errors
  }
}

export function loadScheduledMessages(): ScheduledWhatsAppMessage[] {
  try {
    const raw = localStorage.getItem(SCHEDULED_WA_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as ScheduledWhatsAppMessage[]) : [];
  } catch {
    return [];
  }
}

export function saveScheduledMessages(messages: ScheduledWhatsAppMessage[]): void {
  try {
    localStorage.setItem(SCHEDULED_WA_STORAGE_KEY, JSON.stringify(messages.slice(0, 100)));
  } catch {
    // Ignore storage errors
  }
}
