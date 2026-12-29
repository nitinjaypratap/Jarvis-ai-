import { defaultScreenControlAdapter } from '../appAware/automation/screenControlAdapter';
import {
  isNativeAndroid,
  launchInstalledApp,
  openAccessibilitySettings,
  openExternalUrl,
  type InstalledAppLaunchResult,
} from '../lib/nativeBridge';
import { startActionAgentControl } from './screenCoach';
import { executeSettingsCommand, parseSettingsIntent } from './settingsAutomation';
import { executeYouTubeCommand, parseYouTubeVoiceIntent } from './youtubeAutomation';

export type UniversalRiskTier = 'LOW' | 'MEDIUM' | 'HIGH';

export type UniversalActionKind =
  | 'open'
  | 'search'
  | 'navigate'
  | 'play'
  | 'set_alarm'
  | 'create_note'
  | 'calculate'
  | 'capture'
  | 'tap'
  | 'type'
  | 'send'
  | 'purchase'
  | 'delete'
  | 'call'
  | 'modify_sensitive'
  | 'custom';

export type UniversalExecutionTier =
  | 'official_intent'
  | 'native_handler'
  | 'accessibility_ui'
  | 'visual_node_fallback'
  | 'permission_required'
  | 'unsupported'
  | 'security_blocked'
  | 'needs_confirmation';

export interface UniversalLaunchIntentSpec {
  packageName: string;
  deepLinkUrl?: string;
  intentScheme?: string;
}

export interface UniversalAppAdapter {
  id: string;
  displayName: string;
  packageName: string;
  aliases: string[];
  launchIntent: UniversalLaunchIntentSpec;
  supportedActions: UniversalActionKind[];
  riskTier: UniversalRiskTier;
  nativeHandlerKey?: 'youtube' | 'whatsapp' | 'settings';
  buildActionUrl?: (action: UniversalActionKind, query?: string) => string | null;
  uiNodeHints?: Partial<Record<UniversalActionKind, string[]>>;
}

export interface UniversalAppActionRequest {
  appId?: string;
  packageName?: string;
  action: UniversalActionKind;
  query?: string;
  targetNodeLabel?: string;
  targetField?: string;
  isPasswordNode?: boolean;
  rawCommand?: string;
  confirmedByUser?: boolean;
}

export interface UniversalAutomationResult {
  ok: boolean;
  tier: UniversalExecutionTier;
  statusLabel:
    | 'Executed'
    | 'Automated'
    | 'Visual Fallback'
    | 'Permission Required'
    | 'Unsupported'
    | 'Blocked'
    | 'Confirmation Required'
    | 'Failed';
  appId: string;
  appName: string;
  packageName: string;
  action: UniversalActionKind;
  message: string;
  url?: string;
  emergencyStopNotice: string | null;
  requiresAccessibilityPermission?: boolean;
  needsConfirmation?: boolean;
  confirmationReason?: string;
  pendingRequest?: UniversalAppActionRequest;
  attemptedTiers: UniversalExecutionTier[];
}

export interface UniversalAutomationDeps {
  isNativeAndroid?: () => boolean;
  launchInstalledApp?: (appNameOrPackage: string) => InstalledAppLaunchResult;
  openExternalUrl?: (url: string) => boolean;
  isAccessibilityEnabled?: () => boolean;
  openAccessibilitySettings?: () => boolean;
  getActivePackageName?: () => string | null;
  invokeNativeHandler?: (
    handlerKey: 'youtube' | 'whatsapp' | 'settings',
    request: UniversalAppActionRequest,
  ) => { ok: boolean; message: string; url?: string } | null;
  runAccessibilityAction?: (
    request: UniversalAppActionRequest,
    adapter: UniversalAppAdapter,
  ) => { ok: boolean; message: string };
  runVisualNodeFallback?: (
    request: UniversalAppActionRequest,
    adapter: UniversalAppAdapter,
    candidateLabels: string[],
  ) => { ok: boolean; message: string; matchedLabel?: string };
}

export const EMERGENCY_STOP_NOTICE =
  'Emergency stop armed: double-press Back or press any Volume key anytime to abort automation.';

const HIGH_RISK_ACTIONS: ReadonlySet<UniversalActionKind> = new Set([
  'send',
  'purchase',
  'delete',
  'call',
  'modify_sensitive',
]);

const SENSITIVE_FIELD_REGEX =
  /\b(password|passwd|passcode|otp|one[\s_-]?time[\s_-]?password|verification[\s_-]?code|mpin|m[\s_-]?pin|upi[\s_-]?pin|cvv|cvc|atm[\s_-]?pin|secret[\s_-]?pin|card[\s_-]?number|net[\s_-]?banking|bank[\s_-]?password)\b/i;

const SENSITIVE_PAYMENT_CONFIRM_REGEX =
  /\b(confirm[\s_-]?payment|payment[\s_-]?confirmation|authorize[\s_-]?payment|pay[\s_-]?now|enter[\s_-]?pin|enter[\s_-]?otp|enter[\s_-]?cvv|cvv[\s_-]?field|upi[\s_-]?field|bank[\s_-]?login)\b/i;

const HIGH_RISK_COMMAND_REGEX =
  /\b(order|buy|purchase|checkout|pay|transfer|send|forward|delete|remove|erase|clear\s+all|call|dial|post|publish|modify\s+security|grant\s+admin)\b/i;

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isSensitiveAutomationTarget(
  input: Pick<
    UniversalAppActionRequest,
    'isPasswordNode' | 'targetField' | 'targetNodeLabel' | 'query' | 'rawCommand'
  >,
): boolean {
  if (input.isPasswordNode === true) {
    return true;
  }
  const fieldsToInspect = [
    input.targetField,
    input.targetNodeLabel,
    input.query,
    input.rawCommand,
  ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

  return fieldsToInspect.some(
    (field) =>
      SENSITIVE_FIELD_REGEX.test(field) || SENSITIVE_PAYMENT_CONFIRM_REGEX.test(field),
  );
}

export function isHighRiskUniversalAction(
  request: UniversalAppActionRequest,
  adapter: UniversalAppAdapter,
): { highRisk: boolean; reason: string } {
  if (adapter.riskTier === 'HIGH') {
    return {
      highRisk: true,
      reason: `${adapter.displayName} is marked as a high-risk third-party app.`,
    };
  }
  if (HIGH_RISK_ACTIONS.has(request.action)) {
    return {
      highRisk: true,
      reason: `Action "${request.action}" in ${adapter.displayName} requires explicit user confirmation before proceeding.`,
    };
  }
  const raw = request.rawCommand || '';
  if (
    raw &&
    HIGH_RISK_COMMAND_REGEX.test(raw) &&
    (request.action === 'custom' || request.action === 'tap' || request.action === 'type')
  ) {
    return {
      highRisk: true,
      reason: `High-impact operation detected for ${adapter.displayName}; confirm before automating.`,
    };
  }
  return { highRisk: false, reason: '' };
}

export const BUILTIN_UNIVERSAL_ADAPTERS: UniversalAppAdapter[] = [
  {
    id: 'chrome',
    displayName: 'Google Chrome',
    packageName: 'com.android.chrome',
    aliases: ['chrome', 'google chrome', 'browser', 'web browser', 'क्रोम'],
    launchIntent: {
      packageName: 'com.android.chrome',
      deepLinkUrl: 'https://www.google.com',
      intentScheme: 'android-app://com.android.chrome',
    },
    supportedActions: ['open', 'search', 'tap', 'type'],
    riskTier: 'LOW',
    buildActionUrl: (action, query) => {
      if (action === 'search' && query?.trim()) {
        return `https://www.google.com/search?q=${encodeURIComponent(query.trim())}`;
      }
      if (action === 'open') {
        return 'https://www.google.com';
      }
      return null;
    },
    uiNodeHints: {
      search: ['Search or type URL', 'Search', 'Address bar'],
    },
  },
  {
    id: 'maps',
    displayName: 'Google Maps',
    packageName: 'com.google.android.apps.maps',
    aliases: ['maps', 'google maps', 'map', 'navigation', 'rasta', 'directions', 'मैप्स'],
    launchIntent: {
      packageName: 'com.google.android.apps.maps',
      deepLinkUrl: 'https://maps.google.com',
      intentScheme: 'android-app://com.google.android.apps.maps',
    },
    supportedActions: ['open', 'search', 'navigate', 'tap'],
    riskTier: 'LOW',
    buildActionUrl: (action, query) => {
      const q = query?.trim();
      if (action === 'navigate' && q) {
        return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(q)}`;
      }
      if (action === 'search' && q) {
        return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
      }
      if (action === 'open') {
        return 'https://maps.google.com';
      }
      return null;
    },
    uiNodeHints: {
      navigate: ['Start', 'Directions', 'Search here'],
      search: ['Search here', 'Search'],
    },
  },
  {
    id: 'clock',
    displayName: 'Clock & Alarm',
    packageName: 'com.google.android.deskclock',
    aliases: ['clock', 'alarm', 'timer', 'stopwatch', 'ghadi', 'अलार्म', 'घड़ी'],
    launchIntent: {
      packageName: 'com.google.android.deskclock',
      intentScheme: 'android-app://com.google.android.deskclock',
    },
    supportedActions: ['open', 'set_alarm', 'tap', 'delete'],
    riskTier: 'LOW',
    uiNodeHints: {
      set_alarm: ['Add alarm', 'Alarm', 'OK', 'Save'],
    },
  },
  {
    id: 'camera',
    displayName: 'Camera',
    packageName: 'com.android.camera',
    aliases: ['camera', 'cam', 'photo camera', 'selfie', 'कैमरा'],
    launchIntent: {
      packageName: 'com.android.camera',
      intentScheme: 'android-app://com.android.camera',
    },
    supportedActions: ['open', 'capture', 'tap'],
    riskTier: 'LOW',
    uiNodeHints: {
      capture: ['Shutter', 'Take photo', 'Capture'],
    },
  },
  {
    id: 'notes',
    displayName: 'Google Keep Notes',
    packageName: 'com.google.android.keep',
    aliases: ['notes', 'keep', 'google keep', 'note', 'notepad', 'नोट्स'],
    launchIntent: {
      packageName: 'com.google.android.keep',
      deepLinkUrl: 'https://keep.google.com',
      intentScheme: 'android-app://com.google.android.keep',
    },
    supportedActions: ['open', 'create_note', 'search', 'delete', 'type'],
    riskTier: 'LOW',
    buildActionUrl: (action) => (action === 'open' ? 'https://keep.google.com' : null),
    uiNodeHints: {
      create_note: ['Take a note', 'New text note', 'Title', 'Note'],
    },
  },
  {
    id: 'calculator',
    displayName: 'Calculator',
    packageName: 'com.google.android.calculator',
    aliases: ['calculator', 'calc', 'hisab', 'कैलकुलेटर'],
    launchIntent: {
      packageName: 'com.google.android.calculator',
      intentScheme: 'android-app://com.google.android.calculator',
    },
    supportedActions: ['open', 'calculate', 'tap'],
    riskTier: 'LOW',
    uiNodeHints: {
      calculate: ['equals', '=', 'Clear'],
    },
  },
  {
    id: 'spotify',
    displayName: 'Spotify',
    packageName: 'com.spotify.music',
    aliases: ['spotify', 'spotify music', 'स्पॉटिफ़ाय'],
    launchIntent: {
      packageName: 'com.spotify.music',
      deepLinkUrl: 'https://open.spotify.com',
      intentScheme: 'spotify://',
    },
    supportedActions: ['open', 'search', 'play', 'tap'],
    riskTier: 'LOW',
    buildActionUrl: (action, query) => {
      const q = query?.trim();
      if ((action === 'search' || action === 'play') && q) {
        return `https://open.spotify.com/search/${encodeURIComponent(q)}`;
      }
      if (action === 'open') {
        return 'https://open.spotify.com';
      }
      return null;
    },
    uiNodeHints: {
      play: ['Play', 'Shuffle', 'Search'],
      search: ['Search', 'What do you want to listen to?'],
    },
  },
  {
    id: 'youtube',
    displayName: 'YouTube',
    packageName: 'com.google.android.youtube',
    aliases: ['youtube', 'yt', 'यूट्यूब'],
    launchIntent: {
      packageName: 'com.google.android.youtube',
      deepLinkUrl: 'https://www.youtube.com',
      intentScheme: 'vnd.youtube://',
    },
    supportedActions: ['open', 'search', 'play'],
    riskTier: 'LOW',
    nativeHandlerKey: 'youtube',
    buildActionUrl: (action, query) => {
      const q = query?.trim();
      if ((action === 'search' || action === 'play') && q) {
        return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
      }
      return action === 'open' ? 'https://www.youtube.com' : null;
    },
  },
  {
    id: 'whatsapp',
    displayName: 'WhatsApp',
    packageName: 'com.whatsapp',
    aliases: ['whatsapp', 'wa', 'व्हाट्सएप'],
    launchIntent: {
      packageName: 'com.whatsapp',
      deepLinkUrl: 'https://wa.me',
      intentScheme: 'whatsapp://',
    },
    supportedActions: ['open', 'send', 'call'],
    riskTier: 'MEDIUM',
    nativeHandlerKey: 'whatsapp',
    buildActionUrl: (action) => (action === 'open' ? 'https://wa.me' : null),
  },
  {
    id: 'settings',
    displayName: 'Android Settings',
    packageName: 'com.android.settings',
    aliases: ['android settings', 'device settings', 'system settings', 'सेटिंग्स'],
    launchIntent: {
      packageName: 'com.android.settings',
      intentScheme: 'android.settings.SETTINGS',
    },
    supportedActions: ['open', 'modify_sensitive'],
    riskTier: 'MEDIUM',
    nativeHandlerKey: 'settings',
  },
];

export class UniversalAdapterRegistry {
  private readonly adapters = new Map<string, UniversalAppAdapter>();

  constructor(initialAdapters: UniversalAppAdapter[] = BUILTIN_UNIVERSAL_ADAPTERS) {
    for (const adapter of initialAdapters) {
      this.registerAdapter(adapter);
    }
  }

  public registerAdapter(adapter: UniversalAppAdapter): UniversalAppAdapter {
    const normalizedAliases = Array.from(
      new Set(
        [adapter.id, adapter.displayName, ...adapter.aliases]
          .map((a) => normalizeText(a))
          .filter(Boolean),
      ),
    );
    const clean: UniversalAppAdapter = {
      ...adapter,
      id: normalizeText(adapter.id),
      packageName: adapter.packageName.trim(),
      aliases: normalizedAliases,
      launchIntent: {
        ...adapter.launchIntent,
        packageName: adapter.launchIntent.packageName || adapter.packageName.trim(),
      },
    };
    this.adapters.set(clean.id, clean);
    return clean;
  }

  public unregisterAdapter(idOrPackage: string): boolean {
    const target = normalizeText(idOrPackage);
    if (this.adapters.has(target)) {
      return this.adapters.delete(target);
    }
    for (const [key, adapter] of this.adapters.entries()) {
      if (normalizeText(adapter.packageName) === target) {
        return this.adapters.delete(key);
      }
    }
    return false;
  }

  public getAdapter(idOrPackage: string): UniversalAppAdapter | null {
    const target = normalizeText(idOrPackage);
    if (this.adapters.has(target)) {
      return this.adapters.get(target) ?? null;
    }
    for (const adapter of this.adapters.values()) {
      if (
        normalizeText(adapter.packageName) === target ||
        normalizeText(adapter.displayName) === target ||
        adapter.aliases.includes(target)
      ) {
        return adapter;
      }
    }
    return null;
  }

  public listAdapters(): UniversalAppAdapter[] {
    return Array.from(this.adapters.values());
  }

  public resolveAppByAlias(text: string): UniversalAppAdapter | null {
    const norm = normalizeText(text);
    if (!norm) return null;

    let bestAdapter: UniversalAppAdapter | null = null;
    let bestScore = 0;

    for (const adapter of this.adapters.values()) {
      if (normalizeText(adapter.packageName) === norm) {
        return adapter;
      }
      for (const alias of adapter.aliases) {
        if (norm === alias) {
          return adapter;
        }
        const boundaryRegex = new RegExp(`(^|\\s)${escapeRegExp(alias)}(\\s|$)`, 'i');
        if (boundaryRegex.test(norm)) {
          const score = 100 + alias.length;
          if (score > bestScore) {
            bestScore = score;
            bestAdapter = adapter;
          }
        }
      }
    }
    return bestAdapter;
  }
}

export const universalAdapterRegistry = new UniversalAdapterRegistry();

function extractCommandActionAndQuery(
  rawCommand: string,
  adapter: UniversalAppAdapter,
): { action: UniversalActionKind; query?: string } {
  const lower = normalizeText(rawCommand);

  // Strip matched alias to expose remaining payload/query cleanly
  let remainder = rawCommand.trim();
  const sortedAliases = [...adapter.aliases].sort((a, b) => b.length - a.length);
  for (const alias of sortedAliases) {
    const re = new RegExp(`\\b${escapeRegExp(alias)}\\b`, 'i');
    if (re.test(remainder)) {
      remainder = remainder.replace(re, ' ').trim();
      break;
    }
  }

  // Detect high-risk actions first
  if (/\b(delete|remove|erase|clear)\b/i.test(lower)) {
    return { action: 'delete', query: cleanQueryPhrase(remainder) };
  }
  if (/\b(buy|purchase|order|checkout|pay)\b/i.test(lower)) {
    return { action: 'purchase', query: cleanQueryPhrase(remainder) };
  }
  if (/\b(send|forward|bhejo|bhej)\b/i.test(lower)) {
    return { action: 'send', query: cleanQueryPhrase(remainder) };
  }
  if (/\b(call|dial)\b/i.test(lower)) {
    return { action: 'call', query: cleanQueryPhrase(remainder) };
  }
  if (/\b(type|fill|enter|daalo)\b/i.test(lower)) {
    return { action: 'type', query: cleanQueryPhrase(remainder) };
  }
  if (/\b(tap|click|press|dabao)\b/i.test(lower)) {
    return { action: 'tap', query: cleanQueryPhrase(remainder) };
  }

  if (adapter.id === 'clock' || /\b(alarm|timer)\b/i.test(lower)) {
    if (
      /\b(lagao|laga\s*do|set|create|add|baje|am|pm)\b/i.test(lower) &&
      !/^\s*(clock|alarm)\s+(kholo|open(\s+karo)?)\s*$/i.test(lower)
    ) {
      return { action: 'set_alarm', query: cleanQueryPhrase(remainder) };
    }
  }

  if (
    adapter.id === 'maps' &&
    (/\b(navigate|directions|route|rasta|jaana|jana|chalo|to)\b/i.test(lower) ||
      /\b(pe|par|mein)\b.+\b(dikhao|le\s*chalo)\b/i.test(lower))
  ) {
    const query = cleanQueryPhrase(remainder);
    return { action: query ? 'navigate' : 'open', query };
  }

  if (/\b(navigate|directions|rasta)\b/i.test(lower)) {
    return { action: 'navigate', query: cleanQueryPhrase(remainder) };
  }

  if (/\b(search|find|dhundho|khojo|look\s*up)\b/i.test(lower)) {
    const query = cleanQueryPhrase(remainder);
    return { action: query ? 'search' : 'open', query };
  }

  if (
    adapter.id === 'notes' &&
    /\b(likho|write|save|add|create|note|banayo|banao)\b/i.test(lower) &&
    !/^\s*(notes?|keep)\s+(kholo|open(\s+karo)?)\s*$/i.test(lower)
  ) {
    return { action: 'create_note', query: cleanQueryPhrase(remainder) };
  }

  if (adapter.id === 'calculator' && /[0-9+\-*/%]/.test(lower)) {
    return { action: 'calculate', query: cleanQueryPhrase(remainder) };
  }

  if (/\b(play|chalao|bajao|sunao)\b/i.test(lower)) {
    const query = cleanQueryPhrase(remainder);
    if (query && adapter.supportedActions.includes('play')) {
      return { action: 'play', query };
    }
    return { action: 'open' };
  }

  if (/\b(photo|capture|click\s+photo|selfie)\b/i.test(lower) && adapter.id === 'camera') {
    return { action: 'capture' };
  }

  return { action: 'open', query: cleanQueryPhrase(remainder) || undefined };
}

function cleanQueryPhrase(text: string): string | undefined {
  const cleaned = text
    .replace(
      /\b(mein|me|pe|par|on|in|for|to|from|se|ka|ke|ki|ko|search|karo|kholo|open|chalao|bajao|lagao|laga\s*do|likho|navigate|directions|route|rasta|dikhao|play|order|buy|purchase|delete|remove|send|bhejo|enter|fill|type|daalo|please|jarvis)\b/gi,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

export function parseUniversalAppCommand(
  rawCommand: string,
  registry: UniversalAdapterRegistry = universalAdapterRegistry,
): UniversalAppActionRequest | null {
  const clean = rawCommand.trim();
  if (!clean) return null;

  const matchedAdapter = registry.resolveAppByAlias(clean);

  // Security-first check: even if user didn't name an app (e.g. "OTP enter karo", "UPI PIN daalo"),
  // capture it so executeUniversalAppAction blocks it unconditionally.
  if (isSensitiveAutomationTarget({ rawCommand: clean })) {
    return {
      appId: matchedAdapter?.id ?? 'active_app',
      packageName: matchedAdapter?.packageName,
      action: 'type',
      targetField: clean,
      rawCommand: clean,
    };
  }

  if (!matchedAdapter) {
    return null;
  }

  const { action, query } = extractCommandActionAndQuery(clean, matchedAdapter);
  return {
    appId: matchedAdapter.id,
    packageName: matchedAdapter.packageName,
    action,
    query,
    rawCommand: clean,
  };
}

function defaultDeps(overrides?: UniversalAutomationDeps): Required<UniversalAutomationDeps> {
  return {
    isNativeAndroid: overrides?.isNativeAndroid ?? isNativeAndroid,
    launchInstalledApp: overrides?.launchInstalledApp ?? launchInstalledApp,
    openExternalUrl: overrides?.openExternalUrl ?? openExternalUrl,
    isAccessibilityEnabled:
      overrides?.isAccessibilityEnabled ??
      (() => defaultScreenControlAdapter.getStatus().accessibilityConnected),
    openAccessibilitySettings: overrides?.openAccessibilitySettings ?? openAccessibilitySettings,
    getActivePackageName:
      overrides?.getActivePackageName ??
      (() => defaultScreenControlAdapter.getActivePackageName()),
    invokeNativeHandler:
      overrides?.invokeNativeHandler ??
      ((handlerKey, request) => {
        if (handlerKey === 'youtube') {
          const parsed =
            parseYouTubeVoiceIntent(request.rawCommand || '') ||
            ({
              action:
                request.action === 'search'
                  ? 'youtube.search'
                  : request.action === 'play'
                    ? 'youtube.autoplay'
                    : 'youtube.open',
              query: request.query,
            } as const);
          const yt = executeYouTubeCommand(parsed);
          return { ok: yt.ok, message: yt.message, url: yt.url };
        }
        if (handlerKey === 'settings') {
          const parsed = parseSettingsIntent(request.rawCommand || '');
          if (!parsed) return null;
          const res = executeSettingsCommand(parsed);
          return { ok: res.ok, message: res.message };
        }
        return null;
      }),
    runAccessibilityAction:
      overrides?.runAccessibilityAction ??
      ((request, adapter) => {
        const goal =
          request.rawCommand?.trim() ||
          `${request.action} ${request.query || ''} in ${adapter.displayName}`.trim();
        const started = startActionAgentControl(goal);
        return {
          ok: started,
          message: started
            ? `Dispatched Accessibility UI automation inside ${adapter.displayName} for "${goal}".`
            : `Accessibility UI automation could not start for ${adapter.displayName}.`,
        };
      }),
    runVisualNodeFallback:
      overrides?.runVisualNodeFallback ??
      ((request, adapter, candidateLabels) => {
        const label = request.targetNodeLabel || candidateLabels[0] || request.action;
        const goal = `Find and interact with labeled control "${label}" in ${adapter.displayName}${request.query ? ` (${request.query})` : ''}`;
        const started = startActionAgentControl(goal);
        return {
          ok: started,
          matchedLabel: label,
          message: started
            ? `Targeted visual UI node "${label}" in ${adapter.displayName}.`
            : `Visual UI fallback could not target "${label}" in ${adapter.displayName}.`,
        };
      }),
  };
}

function buildFallbackAdapter(request: UniversalAppActionRequest): UniversalAppAdapter {
  const pkg = request.packageName || 'active.foreground.app';
  const id = request.appId || pkg;
  return {
    id,
    displayName: request.appId && request.appId !== 'active_app' ? request.appId : 'Active App',
    packageName: pkg,
    aliases: [id],
    launchIntent: { packageName: pkg },
    supportedActions: [request.action],
    riskTier: 'MEDIUM',
  };
}

/**
 * Executes a universal Android app action in strict 5-tier priority order:
 * 1. Official Android Intent / Deep Link
 * 2. Existing App-Specific Native Handler (YouTube / WhatsApp / Settings)
 * 3. Accessibility Bounded UI Action (only when Accessibility is enabled)
 * 4. Visual / Labeled Node Fallback (only when Accessibility is enabled)
 * 5. Honest Unsupported / Permission Required result (never fakes success)
 */
export function executeUniversalAppAction(
  request: UniversalAppActionRequest,
  deps?: UniversalAutomationDeps,
  registry: UniversalAdapterRegistry = universalAdapterRegistry,
): UniversalAutomationResult {
  const d = defaultDeps(deps);
  const resolvedAdapter =
    (request.appId ? registry.getAdapter(request.appId) : null) ||
    (request.packageName ? registry.getAdapter(request.packageName) : null) ||
    (request.rawCommand ? registry.resolveAppByAlias(request.rawCommand) : null) ||
    buildFallbackAdapter(request);

  const attemptedTiers: UniversalExecutionTier[] = [];

  // Guardrail 1: Unconditional sensitive-field / password / OTP / MPIN / UPI PIN / CVV block
  if (isSensitiveAutomationTarget(request)) {
    attemptedTiers.push('security_blocked');
    return {
      ok: false,
      tier: 'security_blocked',
      statusLabel: 'Blocked',
      appId: resolvedAdapter.id,
      appName: resolvedAdapter.displayName,
      packageName: resolvedAdapter.packageName,
      action: request.action,
      message:
        'Security Shield blocked this action: JARVIS never reads, types into, or automates password, OTP, MPIN, UPI PIN, CVV, or banking/payment confirmation fields.',
      emergencyStopNotice: null,
      attemptedTiers,
    };
  }

  // Guardrail 2: High-risk third-party confirmation gate
  const riskCheck = isHighRiskUniversalAction(request, resolvedAdapter);
  if (riskCheck.highRisk && !request.confirmedByUser) {
    attemptedTiers.push('needs_confirmation');
    return {
      ok: false,
      tier: 'needs_confirmation',
      statusLabel: 'Confirmation Required',
      appId: resolvedAdapter.id,
      appName: resolvedAdapter.displayName,
      packageName: resolvedAdapter.packageName,
      action: request.action,
      message: riskCheck.reason,
      emergencyStopNotice: null,
      needsConfirmation: true,
      confirmationReason: riskCheck.reason,
      pendingRequest: request,
      attemptedTiers,
    };
  }

  // Tier 1: Official Android Intent / Deep Link
  attemptedTiers.push('official_intent');
  const nativeAndroid = d.isNativeAndroid();
  const actionUrl = resolvedAdapter.buildActionUrl?.(request.action, request.query) ?? null;

  if (request.action === 'open') {
    if (nativeAndroid) {
      const nativeLaunch = d.launchInstalledApp(
        resolvedAdapter.displayName || resolvedAdapter.packageName,
      );
      if (nativeLaunch.launched) {
        return {
          ok: true,
          tier: 'official_intent',
          statusLabel: 'Executed',
          appId: resolvedAdapter.id,
          appName: nativeLaunch.appLabel || resolvedAdapter.displayName,
          packageName: resolvedAdapter.packageName,
          action: request.action,
          message: `Opened ${nativeLaunch.appLabel || resolvedAdapter.displayName} via official Android app intent.`,
          url: actionUrl || resolvedAdapter.launchIntent.deepLinkUrl,
          emergencyStopNotice: null,
          attemptedTiers,
        };
      }
    }
    const openUrl = actionUrl || resolvedAdapter.launchIntent.deepLinkUrl;
    if (openUrl) {
      const opened = nativeAndroid ? d.openExternalUrl(openUrl) : true;
      if (opened) {
        return {
          ok: true,
          tier: 'official_intent',
          statusLabel: 'Executed',
          appId: resolvedAdapter.id,
          appName: resolvedAdapter.displayName,
          packageName: resolvedAdapter.packageName,
          action: request.action,
          message: nativeAndroid
            ? `Opened ${resolvedAdapter.displayName} via official deep link.`
            : `Prepared ${resolvedAdapter.displayName} web/deep-link launcher (${openUrl}).`,
          url: openUrl,
          emergencyStopNotice: null,
          attemptedTiers,
        };
      }
    }
  } else if (actionUrl) {
    const opened = nativeAndroid ? d.openExternalUrl(actionUrl) : true;
    if (opened) {
      return {
        ok: true,
        tier: 'official_intent',
        statusLabel: 'Executed',
        appId: resolvedAdapter.id,
        appName: resolvedAdapter.displayName,
        packageName: resolvedAdapter.packageName,
        action: request.action,
        message: `Executed ${request.action} in ${resolvedAdapter.displayName} via official deep-link intent.`,
        url: actionUrl,
        emergencyStopNotice: null,
        attemptedTiers,
      };
    }
  }

  // Tier 2: Existing App-Specific Native Handler (YouTube / WhatsApp / Settings)
  if (resolvedAdapter.nativeHandlerKey) {
    attemptedTiers.push('native_handler');
    const nativeRes = d.invokeNativeHandler(resolvedAdapter.nativeHandlerKey, request);
    if (nativeRes?.ok) {
      return {
        ok: true,
        tier: 'native_handler',
        statusLabel: 'Executed',
        appId: resolvedAdapter.id,
        appName: resolvedAdapter.displayName,
        packageName: resolvedAdapter.packageName,
        action: request.action,
        message: nativeRes.message,
        url: nativeRes.url,
        emergencyStopNotice: null,
        attemptedTiers,
      };
    }
  }

  // Tier 3 & 4 require Accessibility to be explicitly enabled
  const accessibilityEnabled = d.isAccessibilityEnabled();
  if (!accessibilityEnabled) {
    if (request.action === 'open') {
      attemptedTiers.push('unsupported');
      return {
        ok: false,
        tier: 'unsupported',
        statusLabel: 'Unsupported',
        appId: resolvedAdapter.id,
        appName: resolvedAdapter.displayName,
        packageName: resolvedAdapter.packageName,
        action: request.action,
        message: nativeAndroid
          ? `Could not launch ${resolvedAdapter.displayName}: app is not installed on this device and has no deep-link fallback.`
          : `Browser sandbox cannot launch native-only app "${resolvedAdapter.displayName}" without the Android APK or a web deep link.`,
        emergencyStopNotice: null,
        attemptedTiers,
      };
    }
    attemptedTiers.push('permission_required');
    return {
      ok: false,
      tier: 'permission_required',
      statusLabel: 'Permission Required',
      appId: resolvedAdapter.id,
      appName: resolvedAdapter.displayName,
      packageName: resolvedAdapter.packageName,
      action: request.action,
      requiresAccessibilityPermission: true,
      message: `Cannot automate "${request.action}" inside ${resolvedAdapter.displayName}: Android Accessibility Service is disabled. Enable JARVIS Accessibility in Settings to allow bounded UI control.`,
      emergencyStopNotice: null,
      attemptedTiers,
    };
  }

  // Tier 3: Accessibility Bounded UI Action
  attemptedTiers.push('accessibility_ui');
  const accResult = d.runAccessibilityAction(request, resolvedAdapter);
  if (accResult.ok) {
    return {
      ok: true,
      tier: 'accessibility_ui',
      statusLabel: 'Automated',
      appId: resolvedAdapter.id,
      appName: resolvedAdapter.displayName,
      packageName: resolvedAdapter.packageName,
      action: request.action,
      message: `${accResult.message} ${EMERGENCY_STOP_NOTICE}`,
      emergencyStopNotice: EMERGENCY_STOP_NOTICE,
      attemptedTiers,
    };
  }

  // Tier 4: Visual / Labeled Node Fallback
  const candidateLabels = Array.from(
    new Set(
      [
        request.targetNodeLabel,
        ...(resolvedAdapter.uiNodeHints?.[request.action] ?? []),
        request.query,
      ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0),
    ),
  ).filter((label) => !isSensitiveAutomationTarget({ targetNodeLabel: label }));

  if (candidateLabels.length > 0) {
    attemptedTiers.push('visual_node_fallback');
    const visualResult = d.runVisualNodeFallback(request, resolvedAdapter, candidateLabels);
    if (visualResult.ok) {
      return {
        ok: true,
        tier: 'visual_node_fallback',
        statusLabel: 'Visual Fallback',
        appId: resolvedAdapter.id,
        appName: resolvedAdapter.displayName,
        packageName: resolvedAdapter.packageName,
        action: request.action,
        message: `${visualResult.message} ${EMERGENCY_STOP_NOTICE}`,
        emergencyStopNotice: EMERGENCY_STOP_NOTICE,
        attemptedTiers,
      };
    }
  }

  // Tier 5: Honest Unsupported Result (never fake success)
  attemptedTiers.push('unsupported');
  return {
    ok: false,
    tier: 'unsupported',
    statusLabel: 'Unsupported',
    appId: resolvedAdapter.id,
    appName: resolvedAdapter.displayName,
    packageName: resolvedAdapter.packageName,
    action: request.action,
    message: `Could not complete "${request.action}" for ${resolvedAdapter.displayName} in this runtime (app may not be installed or target UI control was unavailable).`,
    emergencyStopNotice: EMERGENCY_STOP_NOTICE,
    attemptedTiers,
  };
}
