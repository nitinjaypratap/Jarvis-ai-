import { GENERAL_APP_ID } from '../automation/appRegistry';
import type { KeyValueStorageLike } from '../data/appChatStore';
import {
  parseJsonSkillCard,
  parseMarkdownSkillCard,
  validateSkillCard,
  type SkillCard,
  type SkillValidationResult,
} from './skillSchema';

export const APP_AWARE_SKILLS_STORAGE_KEY = 'jarvis_app_aware_skills_v1';
const APP_AWARE_SKILLS_SEEDED_KEY = 'jarvis_app_aware_skills_seeded_v1';

const STARTER_UPDATED_AT = 1_735_000_000_000;

/**
 * 3 lightweight starter Skill Cards (dry-run steps only) so users can test
 * FAST_INTENT, SKILL_DOC, CONFIRM, and BLOCKED routing immediately.
 */
export const STARTER_SKILL_CARDS: readonly SkillCard[] = [
  {
    id: 'starter_settings',
    appId: 'com.android.settings',
    packageName: 'com.android.settings',
    displayName: 'Android Settings (Starter)',
    version: '1.0.0',
    enabled: true,
    sourceFormat: 'JSON',
    updatedAt: STARTER_UPDATED_AT,
    isStarter: true,
    actions: [
      {
        id: 'settings_wifi',
        name: 'Wi-Fi Settings',
        description: 'Open or toggle Wi-Fi settings panel.',
        triggers: ['wifi', 'wi-fi', 'turn on wifi', 'turn off wifi', 'wireless network'],
        routeHint: 'FAST_INTENT',
        safetyLevel: 'SAFE',
        steps: [
          {
            type: 'OPEN_INTENT',
            target: 'android.settings.WIFI_SETTINGS',
            note: 'Dry-run intent preview (Phase 03 executes)',
          },
          {
            type: 'SCREEN_CHECK',
            target: 'Wi-Fi toggle state',
          },
        ],
      },
      {
        id: 'settings_bluetooth',
        name: 'Bluetooth Settings',
        description: 'Open or toggle Bluetooth device settings.',
        triggers: ['bluetooth', 'turn on bluetooth', 'turn off bluetooth', 'pair device'],
        routeHint: 'FAST_INTENT',
        safetyLevel: 'SAFE',
        steps: [
          {
            type: 'OPEN_INTENT',
            target: 'android.settings.BLUETOOTH_SETTINGS',
            note: 'Dry-run intent preview (Phase 03 executes)',
          },
          {
            type: 'SCREEN_CHECK',
            target: 'Bluetooth status header',
          },
        ],
      },
      {
        id: 'settings_display',
        name: 'Display & Brightness',
        description: 'Open display brightness and theme controls.',
        triggers: ['display', 'brightness', 'screen brightness', 'dark mode', 'display settings'],
        routeHint: 'FAST_INTENT',
        safetyLevel: 'SAFE',
        steps: [
          {
            type: 'OPEN_INTENT',
            target: 'android.settings.DISPLAY_SETTINGS',
            note: 'Dry-run intent preview (Phase 03 executes)',
          },
          {
            type: 'SCREEN_CHECK',
            target: 'Brightness slider',
          },
        ],
      },
    ],
  },
  {
    id: 'starter_youtube',
    appId: 'com.google.android.youtube',
    packageName: 'com.google.android.youtube',
    displayName: 'YouTube Controls (Starter)',
    version: '1.0.0',
    enabled: true,
    sourceFormat: 'JSON',
    updatedAt: STARTER_UPDATED_AT,
    isStarter: true,
    actions: [
      {
        id: 'youtube_search',
        name: 'Search Video',
        description: 'Open YouTube search and type the requested query.',
        triggers: ['search video', 'search youtube', 'find video', 'look up video', 'play video'],
        routeHint: 'SKILL_DOC',
        safetyLevel: 'SAFE',
        steps: [
          {
            type: 'DEEP_LINK',
            target: 'youtube://results',
            value: 'search_query',
            note: 'Dry-run deep link',
          },
          {
            type: 'SCREEN_CHECK',
            target: 'Video results list',
          },
        ],
      },
      {
        id: 'youtube_pause_play',
        name: 'Pause / Play Video',
        description: 'Toggle playback state of the active YouTube player.',
        triggers: ['pause', 'play', 'resume', 'pause video', 'resume video', 'toggle play'],
        routeHint: 'FAST_INTENT',
        safetyLevel: 'SAFE',
        steps: [
          {
            type: 'OPEN_INTENT',
            target: 'MEDIA_PLAY_PAUSE',
            note: 'Dry-run media key dispatch',
          },
        ],
      },
      {
        id: 'youtube_mute',
        name: 'Mute / Unmute Audio',
        description: 'Mute or unmute media audio playback.',
        triggers: ['mute', 'unmute', 'mute audio', 'mute video', 'silence youtube'],
        routeHint: 'FAST_INTENT',
        safetyLevel: 'SAFE',
        steps: [
          {
            type: 'OPEN_INTENT',
            target: 'MEDIA_VOLUME_MUTE',
            note: 'Dry-run audio mute dispatch',
          },
        ],
      },
      {
        id: 'youtube_open_home',
        name: 'Open YouTube Home',
        description: 'Launch YouTube home feed directly.',
        triggers: ['open youtube', 'youtube home', 'home feed', 'open youtube home'],
        routeHint: 'FAST_INTENT',
        safetyLevel: 'SAFE',
        steps: [
          {
            type: 'OPEN_INTENT',
            target: 'https://www.youtube.com/',
            note: 'Open YouTube home feed',
          },
        ],
      },
      {
        id: 'youtube_playlists',
        name: 'Open Playlist Shortcut',
        description: 'Search and launch a saved YouTube playlist topic.',
        triggers: ['playlist', 'playlists', 'open playlist', 'play playlist', 'saved playlists'],
        routeHint: 'SKILL_DOC',
        safetyLevel: 'SAFE',
        steps: [
          {
            type: 'DEEP_LINK',
            target: 'youtube://results',
            value: 'playlist_query',
            note: 'Open matching YouTube playlist search',
          },
        ],
      },
    ],
  },
  {
    id: 'starter_whatsapp',
    appId: 'com.whatsapp',
    packageName: 'com.whatsapp',
    displayName: 'WhatsApp Messaging (Starter)',
    version: '1.0.0',
    enabled: true,
    sourceFormat: 'JSON',
    updatedAt: STARTER_UPDATED_AT,
    isStarter: true,
    actions: [
      {
        id: 'whatsapp_open_chat',
        name: 'Open Chat',
        description: 'Search and open a WhatsApp conversation without sending.',
        triggers: ['open chat', 'show chat', 'read chat', 'find chat', 'open conversation'],
        routeHint: 'SKILL_DOC',
        safetyLevel: 'SAFE',
        steps: [
          {
            type: 'TAP_TEXT',
            target: 'Search',
            note: 'Focus WhatsApp search bar',
          },
          {
            type: 'TYPE_TEXT',
            target: 'Search input',
            value: '<contact_name>',
          },
          {
            type: 'TAP_TEXT',
            target: '<contact_name>',
            note: 'Open matching thread',
          },
        ],
      },
      {
        id: 'whatsapp_send_message',
        name: 'Send Message',
        description: 'Draft and send a WhatsApp message (requires explicit user confirmation).',
        triggers: ['send message', 'send whatsapp', 'reply to', 'text on whatsapp', 'send hi', 'send'],
        routeHint: 'SKILL_DOC',
        safetyLevel: 'CONFIRM',
        steps: [
          {
            type: 'TAP_TEXT',
            target: 'Message input',
          },
          {
            type: 'TYPE_TEXT',
            target: 'Message input',
            value: '<message_body>',
          },
          {
            type: 'TAP_TEXT',
            target: 'Send',
            note: 'Confirmed outbound message send (dry-run in Phase 02)',
          },
        ],
      },
      {
        id: 'whatsapp_delete_chat',
        name: 'Delete Chat',
        description: 'Permanently delete a WhatsApp conversation thread (blocked for safety).',
        triggers: ['delete chat', 'remove chat', 'clear conversation', 'wipe chat', 'delete thread'],
        routeHint: 'SKILL_DOC',
        safetyLevel: 'BLOCKED',
        steps: [
          {
            type: 'TAP_TEXT',
            target: 'Delete chat',
            note: 'Destructive action blocked by Phase 02 safety policy',
          },
        ],
      },
    ],
  },
];

function getDefaultStorage(): KeyValueStorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export type SkillImportResult =
  | { readonly ok: true; readonly card: SkillCard }
  | { readonly ok: false; readonly errors: readonly string[] };

export type SkillFormatHint = 'AUTO' | 'JSON' | 'MARKDOWN';

function cloneCard(card: SkillCard): SkillCard {
  return {
    ...card,
    actions: card.actions.map((action) => ({
      ...action,
      triggers: [...action.triggers],
      steps: action.steps.map((step) => ({ ...step })),
    })),
  };
}

/**
 * Persistent local Skill Card library backed by localStorage (injectable storage for tests).
 * Automatically seeds starter cards for Settings, YouTube, and WhatsApp once idempotently.
 */
export class SkillLibraryStore {
  private readonly storage: KeyValueStorageLike | null;
  private memoryFallback: SkillCard[] | null = null;

  constructor(storage?: KeyValueStorageLike | null) {
    this.storage = storage === undefined ? getDefaultStorage() : storage;
    this.ensureSeeded();
  }

  private ensureSeeded(): void {
    if (!this.storage) {
      if (!this.memoryFallback) {
        this.memoryFallback = STARTER_SKILL_CARDS.map(cloneCard);
      }
      return;
    }

    try {
      const alreadySeeded = this.storage.getItem(APP_AWARE_SKILLS_SEEDED_KEY) === '1';
      const existingRaw = this.storage.getItem(APP_AWARE_SKILLS_STORAGE_KEY);
      if (alreadySeeded && existingRaw !== null) {
        // Safely append any newly introduced starter actions without overwriting user edits/enabled state
        const existingCards = this.readCardsRaw();
        let mutated = false;
        const upgraded = existingCards.map((card) => {
          if (!card.isStarter) return card;
          const starter = STARTER_SKILL_CARDS.find((s) => s.id === card.id);
          if (!starter) return card;
          const existingIds = new Set(card.actions.map((a) => a.id));
          const missing = starter.actions.filter((a) => !existingIds.has(a.id));
          if (missing.length === 0) return card;
          mutated = true;
          return {
            ...card,
            actions: [
              ...card.actions,
              ...missing.map((action) => ({
                ...action,
                triggers: [...action.triggers],
                steps: action.steps.map((step) => ({ ...step })),
              })),
            ],
          };
        });
        if (mutated) {
          this.writeCardsRaw(upgraded);
        }
        return;
      }

      const existingCards = this.readCardsRaw();
      const byId = new Map<string, SkillCard>();
      for (const card of existingCards) {
        byId.set(card.id, card);
      }
      for (const starter of STARTER_SKILL_CARDS) {
        if (!byId.has(starter.id)) {
          byId.set(starter.id, cloneCard(starter));
        }
      }

      this.writeCardsRaw(Array.from(byId.values()));
      this.storage.setItem(APP_AWARE_SKILLS_SEEDED_KEY, '1');
    } catch {
      // Fall back to in-memory starters safely
      if (!this.memoryFallback) {
        this.memoryFallback = STARTER_SKILL_CARDS.map(cloneCard);
      }
    }
  }

  private readCardsRaw(): SkillCard[] {
    if (!this.storage) {
      return this.memoryFallback ? this.memoryFallback.map(cloneCard) : [];
    }
    try {
      const raw = this.storage.getItem(APP_AWARE_SKILLS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      const valid: SkillCard[] = [];
      for (const item of parsed) {
        const res = validateSkillCard(item);
        if (res.ok) valid.push(res.card);
      }
      return valid;
    } catch {
      return [];
    }
  }

  private writeCardsRaw(cards: SkillCard[]): void {
    if (!this.storage) {
      this.memoryFallback = cards.map(cloneCard);
      return;
    }
    try {
      this.storage.setItem(APP_AWARE_SKILLS_STORAGE_KEY, JSON.stringify(cards));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }

  public listSkills(appId?: string): SkillCard[] {
    this.ensureSeeded();
    const cards = this.readCardsRaw();
    const filter = typeof appId === 'string' ? appId.trim() : '';
    const list = filter
      ? cards.filter((card) => card.appId === filter || card.packageName === filter)
      : cards;
    return list.sort((a, b) => {
      if (a.appId !== b.appId) return a.appId.localeCompare(b.appId);
      return a.displayName.localeCompare(b.displayName);
    });
  }

  public getSkillById(id: string): SkillCard | null {
    const clean = id.trim();
    if (!clean) return null;
    return this.listSkills().find((card) => card.id === clean) ?? null;
  }

  public getEnabledSkillsForApp(appId: string, packageName?: string | null): SkillCard[] {
    const cleanApp = appId.trim() || GENERAL_APP_ID;
    const cleanPkg = typeof packageName === 'string' ? packageName.trim() : '';
    return this.listSkills().filter((card) => {
      if (!card.enabled) return false;
      if (cleanApp === GENERAL_APP_ID && !cleanPkg) {
        // In General mode, match cards explicitly bound to General or starter global skills
        return card.appId === GENERAL_APP_ID;
      }
      if (card.appId === cleanApp) return true;
      if (cleanPkg && (card.packageName === cleanPkg || card.appId === cleanPkg)) return true;
      return false;
    });
  }

  public upsertSkill(card: SkillCard): SkillValidationResult {
    const validated = validateSkillCard({
      ...card,
      updatedAt: Date.now(),
    });
    if (!validated.ok) return validated;

    this.ensureSeeded();
    const cards = this.readCardsRaw();
    const idx = cards.findIndex((existing) => existing.id === validated.card.id);
    if (idx >= 0) {
      cards[idx] = validated.card;
    } else {
      cards.push(validated.card);
    }
    this.writeCardsRaw(cards);
    return validated;
  }

  public toggleSkill(id: string, enabled: boolean): SkillCard | null {
    this.ensureSeeded();
    const cards = this.readCardsRaw();
    const idx = cards.findIndex((card) => card.id === id);
    if (idx < 0) return null;
    const updated: SkillCard = {
      ...cards[idx],
      enabled: Boolean(enabled),
      updatedAt: Date.now(),
    };
    cards[idx] = updated;
    this.writeCardsRaw(cards);
    return updated;
  }

  public deleteSkill(id: string): boolean {
    this.ensureSeeded();
    const cards = this.readCardsRaw();
    const next = cards.filter((card) => card.id !== id);
    if (next.length === cards.length) return false;
    this.writeCardsRaw(next);
    return true;
  }

  public importSkillText(
    rawText: string,
    formatHint: SkillFormatHint = 'AUTO',
  ): SkillImportResult {
    const trimmed = rawText.trim();
    if (!trimmed) {
      return { ok: false, errors: ['Please paste or upload a JSON or Markdown skill card.'] };
    }

    const effectiveFormat: 'JSON' | 'MARKDOWN' =
      formatHint === 'AUTO'
        ? trimmed.startsWith('{') || trimmed.startsWith('[')
          ? 'JSON'
          : 'MARKDOWN'
        : formatHint;

    const parsed =
      effectiveFormat === 'JSON' ? parseJsonSkillCard(trimmed) : parseMarkdownSkillCard(trimmed);

    if (!parsed.ok) return parsed;

    // Clear starter marker on imported custom cards so they can always be managed as user-owned
    const toSave: SkillCard = {
      ...parsed.card,
      isStarter: false,
      updatedAt: Date.now(),
    };
    return this.upsertSkill(toSave);
  }

  public exportSkillJson(id: string): string | null {
    const card = this.getSkillById(id);
    if (!card) return null;
    return JSON.stringify(card, null, 2);
  }
}

export const defaultSkillLibraryStore = new SkillLibraryStore();
