import type {
  DeviceHardwareSnapshot,
  JarvisAlarm,
  JarvisCalendarEvent,
  JarvisNotification,
  JarvisTask,
} from '../types/jarvis';

export type HomeThemeId =
  | 'classic_jarvis'
  | 'cyberpunk'
  | 'minimal_dark'
  | 'aurora'
  | 'amoled';

export type GreetingTimeSlot = 'morning' | 'afternoon' | 'evening' | 'night';
export type GreetingLanguage = 'en' | 'hi' | 'hinglish';
export type GreetingStyle = 'executive' | 'friendly' | 'minimal';
export type WallpaperMode = 'auto' | 'custom' | 'gradient' | 'static';
export type OrbStyleId = 'arc' | 'minimal' | 'pulse';
export type OrbSizeId = 'compact' | 'standard' | 'large';
export type HomeDensity = 'comfortable' | 'compact';
export type WidgetSize = 'compact' | 'standard' | 'wide';

export type HomeWidgetId =
  | 'greeting'
  | 'quote'
  | 'orb'
  | 'status'
  | 'quick_actions'
  | 'overview'
  | 'recommendations'
  | 'tasks'
  | 'alarms'
  | 'memory'
  | 'weather'
  | 'music';

export type QuickActionIconId =
  | 'flashlight'
  | 'wifi'
  | 'bluetooth'
  | 'whatsapp'
  | 'music'
  | 'camera'
  | 'phone'
  | 'map'
  | 'calendar'
  | 'mail'
  | 'globe'
  | 'youtube'
  | 'settings'
  | 'sparkles';

export type QuickActionType =
  | 'flashlight'
  | 'wifi'
  | 'bluetooth'
  | 'whatsapp'
  | 'music'
  | 'camera'
  | 'url'
  | 'tab';

export interface HomeQuickAction {
  id: string;
  label: string;
  icon: QuickActionIconId;
  actionType: QuickActionType;
  target?: string;
}

export interface HomeWidgetConfig {
  id: HomeWidgetId;
  label: string;
  visible: boolean;
  order: number;
  size: WidgetSize;
}

export interface HomeThemeDefinition {
  id: HomeThemeId;
  name: string;
  description: string;
  previewSwatches: [string, string, string];
  vars: Record<string, string>;
}

export interface HomeStudioConfig {
  themeId: HomeThemeId;
  displayName: string;
  preferredTitle: string;
  greetingLanguage: GreetingLanguage;
  greetingStyle: GreetingStyle;
  showGreetingTime: boolean;
  speakGreetingOnOpen: boolean;
  wallpaperMode: WallpaperMode;
  staticTimeSlot: GreetingTimeSlot;
  customWallpaperUrl: string;
  wallpaperBlur: number;
  wallpaperBrightness: number;
  overlayOpacity: number;
  showQuote: boolean;
  quoteLanguage: 'en' | 'hi';
  quoteOffset: number;
  orbStyle: OrbStyleId;
  orbSize: OrbSizeId;
  animationsEnabled: boolean;
  density: HomeDensity;
  showSmartRecommendations: boolean;
  quickActions: HomeQuickAction[];
  widgets: HomeWidgetConfig[];
}

export interface OfflineQuote {
  id: string;
  en: string;
  hi: string;
}

export interface SmartRecommendation {
  id: string;
  text: string;
  targetTab: 'productivity' | 'hardware' | 'whatsapp' | 'memory';
  priority: 'high' | 'normal';
}

export const HOME_STUDIO_STORAGE_KEY = 'jarvis_home_studio_v3';
export const QUOTE_FAVORITES_STORAGE_KEY = 'jarvis_quote_favorites_v1';
export const OPERATOR_TITLE_STORAGE_KEY = 'jarvis_operator_title';
export const OPERATOR_STORAGE_KEY = 'jarvis_operator_name';

export interface OperatorIdentity {
  title: string;
  name: string;
}

export function loadOperatorIdentity(): OperatorIdentity | null {
  try {
    const rawTitle = localStorage.getItem(OPERATOR_TITLE_STORAGE_KEY);
    const rawName = localStorage.getItem(OPERATOR_STORAGE_KEY);
    if (!rawTitle && !rawName) return null;

    const trimmedName = rawName?.trim() ?? '';
    const trimmedTitle = rawTitle?.trim() ?? '';

    // Backward compatibility with legacy JSON stored in jarvis_operator_name
    if (trimmedName.startsWith('{')) {
      const parsed = JSON.parse(trimmedName) as Partial<OperatorIdentity>;
      const legacyTitle = typeof parsed.title === 'string' ? parsed.title.trim() : '';
      const legacyName = typeof parsed.name === 'string' ? parsed.name.trim() : '';
      const resolvedTitle = trimmedTitle || legacyTitle;
      const resolvedName = legacyName || 'Nitinjay Pratap';
      if (!resolvedName && !resolvedTitle) return null;
      return { title: resolvedTitle, name: resolvedName };
    }

    // If separate title key exists, use it cleanly with plain name key
    if (rawTitle !== null) {
      return {
        title: trimmedTitle,
        name: trimmedName || 'Nitinjay Pratap',
      };
    }

    if (!trimmedName) return null;

    // Support plain string formats like "Boss Nitinjay Pratap"
    const parts = trimmedName.split(/\s+/);
    if (parts.length >= 2 && /^(boss|commander|sir|king|captain|chief|dr\.?|mr\.?|ms\.?)$/i.test(parts[0])) {
      return { title: parts[0], name: parts.slice(1).join(' ') };
    }
    return { title: 'Boss', name: trimmedName };
  } catch {
    return null;
  }
}

export function saveOperatorIdentity(title: string, name: string): void {
  const payload: OperatorIdentity = {
    title: title.trim(),
    name: name.trim() || 'Nitinjay Pratap',
  };
  try {
    localStorage.setItem(OPERATOR_TITLE_STORAGE_KEY, payload.title);
    localStorage.setItem(OPERATOR_STORAGE_KEY, payload.name);
  } catch {
    // Ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('jarvis-operator-changed', { detail: payload }));
    } catch {
      // Ignore dispatch errors
    }
  }
}

export function formatOperatorFullLabel(title: string, name: string): string {
  const cleanTitle = title.trim();
  const cleanName = name.trim() || 'Nitinjay Pratap';
  return cleanTitle ? `${cleanTitle} ${cleanName}` : cleanName;
}

export const WALLPAPER_ASSETS: Record<GreetingTimeSlot, string> = {
  morning: '/assets/wallpapers/morning.jpg',
  afternoon: '/assets/wallpapers/afternoon.jpg',
  evening: '/assets/wallpapers/evening.jpg',
  night: '/assets/wallpapers/night.jpg',
};

export const WALLPAPER_GRADIENTS: Record<GreetingTimeSlot, string> = {
  morning: 'linear-gradient(135deg, #2d1b0e 0%, #5c3214 38%, #1e293b 100%)',
  afternoon: 'linear-gradient(135deg, #0b2447 0%, #19376d 45%, #0f172a 100%)',
  evening: 'linear-gradient(135deg, #2e1036 0%, #7c2d12 48%, #0f172a 100%)',
  night: 'linear-gradient(135deg, #020617 0%, #0b1630 50%, #06182c 100%)',
};

export const HOME_THEMES: HomeThemeDefinition[] = [
  {
    id: 'classic_jarvis',
    name: 'Classic JARVIS',
    description: 'Dark navy with electric cyan and crisp blue HUD lighting.',
    previewSwatches: ['#030712', '#0f172a', '#38bdf8'],
    vars: {
      '--hud-bg': '#030712',
      '--hud-surface': 'rgba(11, 18, 34, 0.78)',
      '--hud-surface-muted': 'rgba(15, 23, 42, 0.56)',
      '--hud-border': 'rgba(56, 189, 248, 0.22)',
      '--hud-accent': '#38bdf8',
      '--hud-accent-soft': 'rgba(56, 189, 248, 0.16)',
      '--hud-text': '#f1f5f9',
      '--hud-muted': '#94a3b8',
    },
  },
  {
    id: 'cyberpunk',
    name: 'Cyberpunk',
    description: 'Deep ultraviolet and midnight blue with neon highlights.',
    previewSwatches: ['#090418', '#171033', '#c084fc'],
    vars: {
      '--hud-bg': '#090418',
      '--hud-surface': 'rgba(23, 16, 51, 0.8)',
      '--hud-surface-muted': 'rgba(30, 22, 62, 0.58)',
      '--hud-border': 'rgba(192, 132, 252, 0.28)',
      '--hud-accent': '#c084fc',
      '--hud-accent-soft': 'rgba(192, 132, 252, 0.18)',
      '--hud-text': '#f5f3ff',
      '--hud-muted': '#a5b4fc',
    },
  },
  {
    id: 'minimal_dark',
    name: 'Minimal Dark',
    description: 'Clean obsidian black, crisp white type, and subtle cyan.',
    previewSwatches: ['#09090b', '#18181b', '#e4e4e7'],
    vars: {
      '--hud-bg': '#09090b',
      '--hud-surface': 'rgba(24, 24, 27, 0.82)',
      '--hud-surface-muted': 'rgba(39, 39, 42, 0.55)',
      '--hud-border': 'rgba(255, 255, 255, 0.12)',
      '--hud-accent': '#67e8f9',
      '--hud-accent-soft': 'rgba(103, 232, 249, 0.12)',
      '--hud-text': '#fafafa',
      '--hud-muted': '#a1a1aa',
    },
  },
  {
    id: 'aurora',
    name: 'Aurora',
    description: 'Calm teal and soft violet gradients inspired by polar light.',
    previewSwatches: ['#04131a', '#0c232d', '#2dd4bf'],
    vars: {
      '--hud-bg': '#04131a',
      '--hud-surface': 'rgba(12, 35, 45, 0.78)',
      '--hud-surface-muted': 'rgba(20, 44, 58, 0.56)',
      '--hud-border': 'rgba(45, 212, 191, 0.24)',
      '--hud-accent': '#2dd4bf',
      '--hud-accent-soft': 'rgba(45, 212, 191, 0.16)',
      '--hud-text': '#f0fdfa',
      '--hud-muted': '#99f6e4',
    },
  },
  {
    id: 'amoled',
    name: 'AMOLED',
    description: 'True pure black canvas with minimal glow for battery savings.',
    previewSwatches: ['#000000', '#0a0a0a', '#0ea5e9'],
    vars: {
      '--hud-bg': '#000000',
      '--hud-surface': 'rgba(8, 8, 8, 0.94)',
      '--hud-surface-muted': 'rgba(14, 14, 14, 0.9)',
      '--hud-border': 'rgba(255, 255, 255, 0.1)',
      '--hud-accent': '#38bdf8',
      '--hud-accent-soft': 'rgba(56, 189, 248, 0.1)',
      '--hud-text': '#f8fafc',
      '--hud-muted': '#94a3b8',
    },
  },
];

// Offline bilingual quote collection — intentionally no fabricated author attributions.
export const OFFLINE_QUOTES: OfflineQuote[] = [
  {
    id: 'q1',
    en: 'Your future is created by what you do today.',
    hi: 'आपका भविष्य आज के कार्यों से बनता है।',
  },
  {
    id: 'q2',
    en: 'Small consistent steps outperform occasional bursts of effort.',
    hi: 'रोज़ उठाए गए छोटे कदम बड़ी छलांगों से ज़्यादा असरदार होते हैं।',
  },
  {
    id: 'q3',
    en: 'Clarity comes from action, not endless planning.',
    hi: 'स्पष्टता सिर्फ़ सोचने से नहीं, काम शुरू करने से आती है।',
  },
  {
    id: 'q4',
    en: 'Protect your focus; it is your rarest resource.',
    hi: 'अपने ध्यान की रक्षा करें; यही आपकी सबसे कीमती ताकत है।',
  },
  {
    id: 'q5',
    en: 'Discipline turns ambitious goals into quiet daily habits.',
    hi: 'अनुशासन बड़े लक्ष्यों को शांत दैनिक आदतों में बदल देता है।',
  },
  {
    id: 'q6',
    en: 'Build something slightly better than you did yesterday.',
    hi: 'हर दिन कल से थोड़ा बेहतर बनाने की कोशिश करें।',
  },
  {
    id: 'q7',
    en: 'Calm minds solve hard problems faster.',
    hi: 'शांत दिमाग कठिन समस्याओं को तेज़ी से सुलझाता है।',
  },
  {
    id: 'q8',
    en: 'Momentum begins the moment you finish the first task.',
    hi: 'पहला काम पूरा करते ही गति अपने आप बनने लगती है।',
  },
  {
    id: 'q9',
    en: 'Energy follows attention — invest it where it matters.',
    hi: 'ऊर्जा वहीं जाती है जहाँ आपका ध्यान होता है, उसे सही जगह लगाएँ।',
  },
  {
    id: 'q10',
    en: 'Finish what matters before checking what is noisy.',
    hi: 'शोर देखने से पहले ज़रूरी काम पूरा करें।',
  },
  {
    id: 'q11',
    en: 'Progress is quiet long before it becomes visible.',
    hi: 'तरक्की दिखने से पहले बहुत समय तक चुपचाप बनती है।',
  },
  {
    id: 'q12',
    en: 'Rest well so your best decisions come naturally.',
    hi: 'अच्छा आराम करें ताकि सही फ़ैसले सहज रूप से आ सकें।',
  },
];

export const DEFAULT_QUICK_ACTIONS: HomeQuickAction[] = [
  { id: 'qa_flashlight', label: 'Flashlight', icon: 'flashlight', actionType: 'flashlight' },
  { id: 'qa_wifi', label: 'WiFi', icon: 'wifi', actionType: 'wifi' },
  { id: 'qa_bluetooth', label: 'Bluetooth', icon: 'bluetooth', actionType: 'bluetooth' },
  { id: 'qa_whatsapp', label: 'WhatsApp', icon: 'whatsapp', actionType: 'whatsapp' },
  { id: 'qa_music', label: 'Music', icon: 'music', actionType: 'music', target: 'https://music.youtube.com' },
];

export const DEFAULT_WIDGETS: HomeWidgetConfig[] = [
  { id: 'greeting', label: 'Greeting', visible: true, order: 0, size: 'wide' },
  { id: 'quote', label: 'Daily Quote', visible: true, order: 1, size: 'wide' },
  { id: 'orb', label: 'JARVIS Orb', visible: true, order: 2, size: 'wide' },
  { id: 'status', label: 'Device Status', visible: true, order: 3, size: 'wide' },
  { id: 'recommendations', label: 'Smart Suggestions', visible: true, order: 4, size: 'wide' },
  { id: 'quick_actions', label: 'Quick Actions', visible: true, order: 5, size: 'standard' },
  { id: 'overview', label: "Today's Overview", visible: true, order: 6, size: 'standard' },
  { id: 'tasks', label: 'Tasks', visible: false, order: 7, size: 'standard' },
  { id: 'alarms', label: 'Alarms', visible: false, order: 8, size: 'standard' },
  { id: 'memory', label: 'Memory', visible: false, order: 9, size: 'standard' },
  { id: 'weather', label: 'Weather', visible: false, order: 10, size: 'compact' },
  { id: 'music', label: 'Music', visible: false, order: 11, size: 'compact' },
];

export const DEFAULT_HOME_STUDIO_CONFIG: HomeStudioConfig = {
  themeId: 'classic_jarvis',
  displayName: 'Nitinjay Pratap',
  preferredTitle: 'Boss',
  greetingLanguage: 'en',
  greetingStyle: 'executive',
  showGreetingTime: true,
  speakGreetingOnOpen: false,
  wallpaperMode: 'auto',
  staticTimeSlot: 'night',
  customWallpaperUrl: '',
  wallpaperBlur: 4,
  wallpaperBrightness: 0.62,
  overlayOpacity: 0.66,
  showQuote: true,
  quoteLanguage: 'en',
  quoteOffset: 0,
  orbStyle: 'arc',
  orbSize: 'compact',
  animationsEnabled: true,
  density: 'compact',
  showSmartRecommendations: true,
  quickActions: DEFAULT_QUICK_ACTIONS,
  widgets: DEFAULT_WIDGETS,
};

export function getHomeTheme(themeId: HomeThemeId): HomeThemeDefinition {
  return HOME_THEMES.find((t) => t.id === themeId) ?? HOME_THEMES[0];
}

export function applyHomeThemeCssVars(themeId: HomeThemeId): void {
  if (typeof document === 'undefined') return;
  const theme = getHomeTheme(themeId);
  const root = document.documentElement;
  for (const [key, value] of Object.entries(theme.vars)) {
    root.style.setProperty(key, value);
  }
  root.setAttribute('data-jarvis-theme', theme.id);
}

export function isValidCustomWallpaperUrl(raw: string): boolean {
  const clean = raw.trim();
  if (!clean) return true;
  if (clean.startsWith('data:image/')) return true;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function loadHomeStudioConfig(): HomeStudioConfig {
  try {
    const raw = localStorage.getItem(HOME_STUDIO_STORAGE_KEY);
    if (!raw) return DEFAULT_HOME_STUDIO_CONFIG;
    const parsed = JSON.parse(raw) as Partial<HomeStudioConfig>;

    const mergedWidgets = DEFAULT_WIDGETS.map((def) => {
      const found = Array.isArray(parsed.widgets)
        ? parsed.widgets.find((w) => w.id === def.id)
        : undefined;
      if (!found) return def;
      return {
        ...def,
        visible: typeof found.visible === 'boolean' ? found.visible : def.visible,
        order: typeof found.order === 'number' && Number.isFinite(found.order) ? found.order : def.order,
        size: found.size === 'compact' || found.size === 'standard' || found.size === 'wide' ? found.size : def.size,
      };
    }).sort((a, b) => a.order - b.order);

    const safeActions =
      Array.isArray(parsed.quickActions) && parsed.quickActions.length > 0
        ? parsed.quickActions.filter((a) => a && typeof a.id === 'string' && typeof a.label === 'string')
        : DEFAULT_QUICK_ACTIONS;

    const validTheme = HOME_THEMES.some((t) => t.id === parsed.themeId)
      ? (parsed.themeId as HomeThemeId)
      : DEFAULT_HOME_STUDIO_CONFIG.themeId;

    const operatorOverride = loadOperatorIdentity();

    return {
      themeId: validTheme,
      displayName:
        operatorOverride?.name ||
        (typeof parsed.displayName === 'string' && parsed.displayName.trim()
          ? parsed.displayName
          : DEFAULT_HOME_STUDIO_CONFIG.displayName),
      preferredTitle:
        operatorOverride !== null
          ? operatorOverride.title
          : typeof parsed.preferredTitle === 'string'
            ? parsed.preferredTitle
            : DEFAULT_HOME_STUDIO_CONFIG.preferredTitle,
      greetingLanguage:
        parsed.greetingLanguage === 'hi' || parsed.greetingLanguage === 'hinglish'
          ? parsed.greetingLanguage
          : 'en',
      greetingStyle:
        parsed.greetingStyle === 'friendly' || parsed.greetingStyle === 'minimal'
          ? parsed.greetingStyle
          : 'executive',
      showGreetingTime: parsed.showGreetingTime !== false,
      speakGreetingOnOpen: Boolean(parsed.speakGreetingOnOpen),
      wallpaperMode:
        parsed.wallpaperMode === 'custom' ||
        parsed.wallpaperMode === 'gradient' ||
        parsed.wallpaperMode === 'static'
          ? parsed.wallpaperMode
          : 'auto',
      staticTimeSlot:
        parsed.staticTimeSlot === 'morning' ||
        parsed.staticTimeSlot === 'afternoon' ||
        parsed.staticTimeSlot === 'evening' ||
        parsed.staticTimeSlot === 'night'
          ? parsed.staticTimeSlot
          : 'night',
      customWallpaperUrl:
        typeof parsed.customWallpaperUrl === 'string' &&
        isValidCustomWallpaperUrl(parsed.customWallpaperUrl)
          ? parsed.customWallpaperUrl
          : '',
      wallpaperBlur:
        typeof parsed.wallpaperBlur === 'number' && Number.isFinite(parsed.wallpaperBlur)
          ? Math.max(0, Math.min(20, parsed.wallpaperBlur))
          : DEFAULT_HOME_STUDIO_CONFIG.wallpaperBlur,
      wallpaperBrightness:
        typeof parsed.wallpaperBrightness === 'number' && Number.isFinite(parsed.wallpaperBrightness)
          ? Math.max(0.25, Math.min(1.2, parsed.wallpaperBrightness))
          : DEFAULT_HOME_STUDIO_CONFIG.wallpaperBrightness,
      overlayOpacity:
        typeof parsed.overlayOpacity === 'number' && Number.isFinite(parsed.overlayOpacity)
          ? Math.max(0.3, Math.min(0.92, parsed.overlayOpacity))
          : DEFAULT_HOME_STUDIO_CONFIG.overlayOpacity,
      showQuote: parsed.showQuote !== false,
      quoteLanguage: parsed.quoteLanguage === 'hi' ? 'hi' : 'en',
      quoteOffset:
        typeof parsed.quoteOffset === 'number' && Number.isFinite(parsed.quoteOffset)
          ? Math.max(0, Math.floor(parsed.quoteOffset))
          : 0,
      orbStyle:
        parsed.orbStyle === 'minimal' || parsed.orbStyle === 'pulse' ? parsed.orbStyle : 'arc',
      orbSize:
        parsed.orbSize === 'standard' || parsed.orbSize === 'large' ? parsed.orbSize : 'compact',
      animationsEnabled: parsed.animationsEnabled !== false,
      density: parsed.density === 'comfortable' ? 'comfortable' : 'compact',
      showSmartRecommendations: parsed.showSmartRecommendations !== false,
      quickActions: safeActions,
      widgets: mergedWidgets.map((w, idx) => ({ ...w, order: idx })),
    };
  } catch {
    return DEFAULT_HOME_STUDIO_CONFIG;
  }
}

export function saveHomeStudioConfig(config: HomeStudioConfig): void {
  try {
    localStorage.setItem(HOME_STUDIO_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
  saveOperatorIdentity(config.preferredTitle, config.displayName);
  applyHomeThemeCssVars(config.themeId);
}

export function getGreetingTimeSlot(date: Date = new Date()): GreetingTimeSlot {
  const hour = date.getHours();
  if (hour >= 4 && hour <= 11) return 'morning';
  if (hour >= 12 && hour <= 16) return 'afternoon';
  if (hour >= 17 && hour <= 21) return 'evening';
  return 'night';
}

export function buildBossGreeting(
  date: Date = new Date(),
  operatorTitle?: string,
  operatorName?: string,
): {
  slot: GreetingTimeSlot;
  cardLabel: string;
  speechGreeting: string;
} {
  const slot = getGreetingTimeSlot(date);
  const titlePart = (operatorTitle ?? 'Boss').trim();
  const namePart = (operatorName ?? '').trim();
  const addressee = [titlePart, namePart].filter(Boolean).join(' ') || 'Boss';
  const periodMap: Record<GreetingTimeSlot, string> = {
    morning: 'Good Morning',
    afternoon: 'Good Afternoon',
    evening: 'Good Evening',
    night: 'Good Night',
  };
  const speechPeriodMap: Record<GreetingTimeSlot, string> = {
    morning: 'Good morning',
    afternoon: 'Good afternoon',
    evening: 'Good evening',
    night: 'Good night',
  };
  return {
    slot,
    cardLabel: `${periodMap[slot]}, ${addressee}`,
    speechGreeting: `${speechPeriodMap[slot]}, ${addressee}. All systems online. How can I help you today?`,
  };
}

export function formatPersonalizedGreeting(
  config: Pick<
    HomeStudioConfig,
    'displayName' | 'preferredTitle' | 'greetingLanguage' | 'greetingStyle'
  >,
  date: Date = new Date(),
): { headline: string; slot: GreetingTimeSlot; periodLabel: string } {
  const slot = getGreetingTimeSlot(date);
  const name = config.displayName.trim() || 'Nitinjay Pratap';
  const title = config.preferredTitle.trim();
  const addressed = title ? `${title} ${name}` : name;

  const periodEn: Record<GreetingTimeSlot, string> = {
    morning: 'Good Morning',
    afternoon: 'Good Afternoon',
    evening: 'Good Evening',
    night: 'Good Night',
  };
  const periodHi: Record<GreetingTimeSlot, string> = {
    morning: 'शुभ प्रभात',
    afternoon: 'नमस्ते',
    evening: 'शुभ संध्या',
    night: 'शुभ रात्रि',
  };

  if (config.greetingLanguage === 'hi') {
    const headline =
      config.greetingStyle === 'minimal'
        ? `${periodHi[slot]}, ${name}`
        : config.greetingStyle === 'friendly'
          ? `${periodHi[slot]}, ${addressed}! आज का दिन शानदार रहे।`
          : `${periodHi[slot]}, ${addressed}!`;
    return { headline, slot, periodLabel: periodHi[slot] };
  }

  if (config.greetingLanguage === 'hinglish') {
    const headline =
      config.greetingStyle === 'minimal'
        ? `${periodEn[slot]}, ${name}`
        : config.greetingStyle === 'friendly'
          ? `${periodEn[slot]}, ${addressed}! Sab set hai aaj?`
          : `${periodEn[slot]}, ${addressed}!`;
    return { headline, slot, periodLabel: periodEn[slot] };
  }

  const headline =
    config.greetingStyle === 'minimal'
      ? `${periodEn[slot]}, ${name}`
      : config.greetingStyle === 'friendly'
        ? `${periodEn[slot]}, ${addressed}! Ready for today?`
        : `${periodEn[slot]}, ${addressed}!`;
  return { headline, slot, periodLabel: periodEn[slot] };
}

export function getDailyQuote(date: Date = new Date(), offset = 0): OfflineQuote {
  const start = new Date(date.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((date.getTime() - start.getTime()) / 86_400_000);
  const idx = Math.abs(dayOfYear + offset) % OFFLINE_QUOTES.length;
  return OFFLINE_QUOTES[idx];
}

export function loadFavoriteQuoteIds(): string[] {
  try {
    const raw = localStorage.getItem(QUOTE_FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveFavoriteQuoteIds(ids: string[]): void {
  try {
    localStorage.setItem(QUOTE_FAVORITES_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage errors
  }
}

export function reorderList<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function formatNextEnabledAlarm(alarms: JarvisAlarm[]): string | null {
  const enabled = alarms.filter((a) => a.enabled);
  if (enabled.length === 0) return null;
  const sorted = [...enabled].sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute));
  const first = sorted[0];
  const hour12 = first.hour % 12 === 0 ? 12 : first.hour % 12;
  const suffix = first.hour >= 12 ? 'PM' : 'AM';
  const min = String(first.minute).padStart(2, '0');
  return min === '00' ? `${hour12} ${suffix}` : `${hour12}:${min} ${suffix}`;
}

export function buildSmartRecommendations(params: {
  tasks: JarvisTask[];
  alarms: JarvisAlarm[];
  events: JarvisCalendarEvent[];
  notifications: JarvisNotification[];
  hardware: DeviceHardwareSnapshot;
}): SmartRecommendation[] {
  const items: SmartRecommendation[] = [];

  if (
    params.hardware.batteryLevel !== null &&
    params.hardware.batteryLevel < 20 &&
    !params.hardware.batteryCharging
  ) {
    items.push({
      id: 'rec_battery',
      text: `Your battery is at ${params.hardware.batteryLevel}% — consider charging soon.`,
      targetTab: 'hardware',
      priority: 'high',
    });
  }

  const pendingCount = params.tasks.filter((t) => !t.completed).length;
  if (pendingCount > 0) {
    items.push({
      id: 'rec_tasks',
      text: `You have ${pendingCount} pending task${pendingCount > 1 ? 's' : ''}.`,
      targetTab: 'productivity',
      priority: 'normal',
    });
  }

  const nextAlarm = formatNextEnabledAlarm(params.alarms);
  if (nextAlarm) {
    items.push({
      id: 'rec_alarm',
      text: `Your next alarm is at ${nextAlarm}.`,
      targetTab: 'productivity',
      priority: 'normal',
    });
  }

  const unreadNotifs = params.notifications.filter((n) => n.unread).length;
  if (unreadNotifs > 0) {
    items.push({
      id: 'rec_notifs',
      text: `${unreadNotifs} unread notification${unreadNotifs > 1 ? 's' : ''} waiting.`,
      targetTab: 'whatsapp',
      priority: 'normal',
    });
  }

  if (params.events.length > 0 && items.length < 3) {
    items.push({
      id: 'rec_event',
      text: `Next event: ${params.events[0].title} (${params.events[0].timeRange}).`,
      targetTab: 'productivity',
      priority: 'normal',
    });
  }

  return items.slice(0, 3);
}
