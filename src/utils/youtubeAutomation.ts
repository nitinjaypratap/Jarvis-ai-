import { executeNativeAppAction, hasNativeAppActionExecutor, openExternalUrl } from '../lib/nativeBridge';

export type YouTubeCommandAction =
  | 'youtube.open'
  | 'youtube.search'
  | 'youtube.autoplay'
  | 'youtube.pause'
  | 'youtube.resume'
  | 'youtube.play_pause'
  | 'youtube.mute'
  | 'youtube.volume';

export type YouTubeNativeAction =
  | 'open'
  | 'search'
  | 'autoplay'
  | 'pause'
  | 'resume'
  | 'play_pause'
  | 'mute'
  | 'volume';

export type YouTubeResolutionMode =
  | 'native_autoplay'
  | 'native_control'
  | 'search_fallback'
  | 'failed';

export interface YouTubeParsedIntent {
  readonly action: YouTubeCommandAction;
  readonly query?: string;
  readonly volumePercent?: number;
  readonly volumeDirection?: 'up' | 'down' | 'mute' | 'unmute' | 'set';
}

export interface YouTubeExecutionReport {
  readonly ok: boolean;
  readonly action: YouTubeCommandAction;
  readonly mode: YouTubeResolutionMode;
  readonly statusLabel: 'Playing' | 'Controlled' | 'Opened' | 'Fallback to Search' | 'Failed';
  readonly message: string;
  readonly query?: string;
  readonly url?: string;
  readonly embedUrl?: string;
  readonly volumePercent?: number;
}

export interface YouTubeResolverDeps {
  readonly isNativeAvailable?: () => boolean;
  readonly executeNative?: (payloadJson: string) => string | null;
  readonly openExternal?: (url: string) => boolean;
  readonly adjustLocalVolume?: (
    direction: 'up' | 'down' | 'mute' | 'unmute' | 'set',
    percent?: number,
  ) => number | null;
}

export const YOUTUBE_HOME_URL = 'https://www.youtube.com/';

export function clampVolumePercent(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function buildYouTubePlaybackUrls(query: string): {
  query: string;
  searchUrl: string;
  embedAutoPlayUrl: string;
} {
  const clean = query.trim();
  const encoded = encodeURIComponent(clean);
  return {
    query: clean,
    searchUrl: clean
      ? `https://www.youtube.com/results?search_query=${encoded}`
      : YOUTUBE_HOME_URL,
    embedAutoPlayUrl: clean
      ? `https://www.youtube.com/embed?listType=search&list=${encoded}&autoplay=1`
      : YOUTUBE_HOME_URL,
  };
}

/**
 * Strips English, Hindi, and Hinglish YouTube command scaffolding while
 * preserving the artist/topic/song search query intact.
 */
export function cleanYouTubeSearchQuery(rawText: string): string {
  return rawText
    .replace(/^(?:hey\s+|ok\s+)?(?:jarvis[,:\s]+)?(?:please\s+)?/i, '')
    .replace(
      /\b(open|on|in|youtube|yt|search|find|look\s+up|karke|kar\s+ke|play|karo|chalao|bajao|kholo|sunao|lagao|for|par|pe|please|video|videos|song|songs|gaana|gaane|music|dikhao|do|zara)\b/gi,
      ' ',
    )
    .replace(/[.,!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses English, Hindi, and Hinglish voice commands into structured YouTube actions.
 * Returns null if the utterance is unrelated to YouTube playback or media volume.
 */
export function parseYouTubeVoiceIntent(rawText: string): YouTubeParsedIntent | null {
  const raw = rawText.trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const mentionsYouTube = /\b(youtube|yt)\b/i.test(lower);
  const mentionsVolume = /\b(volume|awaaz|awaz|sound)\b/i.test(lower);

  // Volume controls (English + Hinglish: "volume kam karo", "volume badhao", "set volume 40%")
  if (mentionsVolume) {
    if (/\bunmute\b|awaaz\s*kholo|awaz\s*kholo/i.test(lower)) {
      return { action: 'youtube.volume', volumeDirection: 'unmute' };
    }
    if (/\bmute\b|silent|awaaz\s*band|awaz\s*band/i.test(lower)) {
      return { action: 'youtube.volume', volumeDirection: 'mute', volumePercent: 0 };
    }
    const pctMatch = lower.match(/(-?\d{1,3})\s*%?/);
    if (pctMatch) {
      return {
        action: 'youtube.volume',
        volumeDirection: 'set',
        volumePercent: clampVolumePercent(Number.parseInt(pctMatch[1], 10)),
      };
    }
    if (/(kam|down|low|lower|decrease|reduce|dheere|slow|ghatao)/i.test(lower)) {
      return { action: 'youtube.volume', volumeDirection: 'down' };
    }
    if (/(badhao|badha|up|raise|increase|high|tez|jyada|zyada|loud)/i.test(lower)) {
      return { action: 'youtube.volume', volumeDirection: 'up' };
    }
  }

  // Playback controls on YouTube
  if (mentionsYouTube) {
    if (/\b(play[\s_-]*pause|toggle)\b/i.test(lower)) {
      return { action: 'youtube.play_pause' };
    }
    if (/\b(pause|roko|ruk|band\s*karo)\b/i.test(lower)) {
      return { action: 'youtube.pause' };
    }
    if (/\b(resume|unpause|continue|chalu\s*karo|phir\s*se\s*chalao)\b/i.test(lower)) {
      return { action: 'youtube.resume' };
    }
    if (/\b(mute|chup|awaaz\s*band)\b/i.test(lower)) {
      return { action: 'youtube.mute' };
    }
  }

  const wantsAutoplay =
    mentionsYouTube &&
    /\b(play|chalao|bajao|sunao|lagao|autoplay|auto-play|start)\b/i.test(lower);
  const wantsSearch =
    mentionsYouTube &&
    /\b(search|find|dhundho|dhoondho|khojo|look\s+up|dikhao)\b/i.test(lower);

  if (wantsAutoplay) {
    const query = cleanYouTubeSearchQuery(raw);
    return query
      ? { action: 'youtube.autoplay', query }
      : { action: 'youtube.open' };
  }

  if (wantsSearch) {
    const query = cleanYouTubeSearchQuery(raw);
    return query
      ? { action: 'youtube.search', query }
      : { action: 'youtube.open' };
  }

  if (mentionsYouTube) {
    const query = cleanYouTubeSearchQuery(raw);
    if (!query || /\b(open|kholo|launch|start)\b/i.test(lower) && query.length === 0) {
      return { action: 'youtube.open' };
    }
    return { action: 'youtube.autoplay', query };
  }

  return null;
}

function toNativeAction(action: YouTubeCommandAction): YouTubeNativeAction {
  return action.replace('youtube.', '') as YouTubeNativeAction;
}

interface ParsedNativeYouTubeResponse {
  ok: boolean;
  mode: YouTubeResolutionMode;
  message: string;
  volumePercent?: number;
}

function parseNativeYouTubeResponse(
  raw: string | null,
  action: YouTubeCommandAction,
): ParsedNativeYouTubeResponse | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const ok = Boolean(parsed.ok);
    const rawMode = typeof parsed.mode === 'string' ? parsed.mode : '';
    let mode: YouTubeResolutionMode = ok
      ? action === 'youtube.search'
        ? 'search_fallback'
        : 'native_control'
      : 'failed';
    if (
      rawMode === 'native_autoplay' ||
      rawMode === 'native_control' ||
      rawMode === 'search_fallback' ||
      rawMode === 'failed'
    ) {
      mode = rawMode;
    }
    const message =
      typeof parsed.message === 'string' && parsed.message.trim()
        ? parsed.message.trim()
        : ok
          ? 'YouTube action executed.'
          : 'YouTube action failed.';
    const volumePercent =
      typeof parsed.volumePercent === 'number' && Number.isFinite(parsed.volumePercent)
        ? clampVolumePercent(parsed.volumePercent)
        : undefined;
    return { ok, mode, message, volumePercent };
  } catch {
    return null;
  }
}

/**
 * Executes a structured YouTube command honestly:
 * - Returns statusLabel="Playing" / mode="native_autoplay" ONLY when Android natively
 *   confirms ACTION_MEDIA_PLAY_FROM_SEARCH launched playback.
 * - Whenever only a search results URL is opened (web fallback or Android fallback),
 *   reports statusLabel="Fallback to Search" / mode="search_fallback".
 */
export function executeYouTubeCommand(
  intent: YouTubeParsedIntent,
  deps: YouTubeResolverDeps = {},
): YouTubeExecutionReport {
  const isNative = deps.isNativeAvailable ?? hasNativeAppActionExecutor;
  const execNative = deps.executeNative ?? executeNativeAppAction;
  const openUrl = deps.openExternal ?? openExternalUrl;

  const nativeAction = toNativeAction(intent.action);
  const query = intent.query?.trim() || '';
  const urls = buildYouTubePlaybackUrls(query);
  const nativeParams: Record<string, string | number> = {};

  if ((nativeAction === 'search' || nativeAction === 'autoplay') && query) {
    nativeParams.query = query;
  }
  if (nativeAction === 'volume') {
    if (intent.volumeDirection) {
      nativeParams.direction = intent.volumeDirection;
    }
    if (typeof intent.volumePercent === 'number') {
      nativeParams.percent = clampVolumePercent(intent.volumePercent);
    }
  }

  // 1. Prefer native Android AppActionExecutor when available
  if (isNative()) {
    const payload = JSON.stringify({
      appId: 'com.google.android.youtube',
      action: nativeAction,
      safetyLevel: 'SAFE',
      params: nativeParams,
    });
    const parsed = parseNativeYouTubeResponse(execNative(payload), intent.action);
    if (parsed) {
      if (!parsed.ok) {
        return {
          ok: false,
          action: intent.action,
          mode: 'failed',
          statusLabel: 'Failed',
          message: parsed.message,
          query: query || undefined,
          volumePercent: parsed.volumePercent,
        };
      }
      if (parsed.mode === 'native_autoplay') {
        return {
          ok: true,
          action: intent.action,
          mode: 'native_autoplay',
          statusLabel: 'Playing',
          message: parsed.message,
          query: query || undefined,
          url: urls.searchUrl,
          embedUrl: query ? urls.embedAutoPlayUrl : undefined,
        };
      }
      if (parsed.mode === 'search_fallback') {
        return {
          ok: true,
          action: intent.action,
          mode: 'search_fallback',
          statusLabel: 'Fallback to Search',
          message: parsed.message,
          query: query || undefined,
          url: urls.searchUrl,
          embedUrl: query ? urls.embedAutoPlayUrl : undefined,
        };
      }
      return {
        ok: true,
        action: intent.action,
        mode: 'native_control',
        statusLabel: intent.action === 'youtube.open' ? 'Opened' : 'Controlled',
        message: parsed.message,
        volumePercent: parsed.volumePercent,
      };
    }
  }

  // 2. Non-native / browser fallback (NEVER fake native_autoplay / "Playing")
  if (intent.action === 'youtube.open') {
    const opened = openUrl(YOUTUBE_HOME_URL);
    return {
      ok: opened,
      action: intent.action,
      mode: opened ? 'native_control' : 'failed',
      statusLabel: opened ? 'Opened' : 'Failed',
      message: opened ? 'Opened YouTube in browser.' : 'Unable to open YouTube.',
      url: YOUTUBE_HOME_URL,
    };
  }

  if (intent.action === 'youtube.autoplay' || intent.action === 'youtube.search') {
    const opened = openUrl(urls.searchUrl);
    if (!opened) {
      return {
        ok: false,
        action: intent.action,
        mode: 'failed',
        statusLabel: 'Failed',
        message: query
          ? `Failed to open YouTube search for "${query}".`
          : 'Failed to open YouTube.',
        query: query || undefined,
        url: urls.searchUrl,
      };
    }
    return {
      ok: true,
      action: intent.action,
      mode: 'search_fallback',
      statusLabel: 'Fallback to Search',
      message:
        intent.action === 'youtube.autoplay'
          ? query
            ? `Direct autoplay unavailable — opened YouTube search results for "${query}".`
            : 'Direct autoplay unavailable — opened YouTube.'
          : query
            ? `Opened YouTube search results for "${query}".`
            : 'Opened YouTube.',
      query: query || undefined,
      url: urls.searchUrl,
      embedUrl: query ? urls.embedAutoPlayUrl : undefined,
    };
  }

  if (intent.action === 'youtube.volume' && deps.adjustLocalVolume) {
    const direction = intent.volumeDirection || (typeof intent.volumePercent === 'number' ? 'set' : 'up');
    const clamped = typeof intent.volumePercent === 'number' ? clampVolumePercent(intent.volumePercent) : undefined;
    const nextPct = deps.adjustLocalVolume(direction, clamped);
    if (nextPct !== null) {
      return {
        ok: true,
        action: intent.action,
        mode: 'native_control',
        statusLabel: 'Controlled',
        message: `Media volume set to ${clampVolumePercent(nextPct)}%.`,
        volumePercent: clampVolumePercent(nextPct),
      };
    }
  }

  return {
    ok: false,
    action: intent.action,
    mode: 'failed',
    statusLabel: 'Failed',
    message: `YouTube action "${intent.action}" requires the Android native bridge.`,
  };
}
