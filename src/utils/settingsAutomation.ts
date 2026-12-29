import {
  executeNativeAppAction,
  hasNativeAppActionExecutor,
  openNativeSystemPanel,
} from '../lib/nativeBridge';

export type SettingsTarget =
  | 'wifi'
  | 'bluetooth'
  | 'brightness'
  | 'volume'
  | 'dnd'
  | 'battery'
  | 'hotspot'
  | 'airplane'
  | 'wireless'
  | 'settings';

export type SettingsIntentKind = 'open_panel' | 'set_value' | 'toggle_attempt' | 'adjust';

export type SettingsRiskTier = 'LOW' | 'MEDIUM';

export type SettingsExecutionMode =
  | 'applied'
  | 'panel_opened'
  | 'permission_required'
  | 'web_fallback'
  | 'error';

export type SettingsStatusLabel =
  | 'Applied'
  | 'Panel Opened'
  | 'Permission Required'
  | 'Web Fallback'
  | 'Failed';

export type VolumeStreamTarget = 'media' | 'ring';

export interface SettingsParsedIntent {
  readonly target: SettingsTarget;
  readonly action: SettingsTarget;
  readonly intentKind: SettingsIntentKind;
  readonly riskTier: SettingsRiskTier;
  readonly direction?: 'on' | 'off' | 'up' | 'down' | 'mute' | 'unmute' | 'set' | 'open';
  readonly valuePercent?: number;
  readonly volumeStream?: VolumeStreamTarget;
  readonly requestedLabel: string;
  readonly rawCommand: string;
}

export interface SettingsExecutionReport {
  readonly ok: boolean;
  readonly target: SettingsTarget;
  readonly action: string;
  readonly mode: SettingsExecutionMode;
  readonly statusLabel: SettingsStatusLabel;
  readonly riskTier: SettingsRiskTier;
  readonly message: string;
  readonly fallbackNeeded: boolean;
  readonly valuePercent?: number;
  readonly nativeStatus?: string;
}

export interface SettingsResolverDeps {
  readonly isNativeAvailable?: () => boolean;
  readonly executeNative?: (payloadJson: string) => string | null;
  readonly openSystemPanelFallback?: (
    panel: 'wifi' | 'bluetooth' | 'hotspot' | 'brightness' | 'mobile_data',
  ) => boolean;
  readonly applyWebHardwareState?: (update: {
    target: SettingsTarget;
    direction?: SettingsParsedIntent['direction'];
    valuePercent?: number;
    volumeStream?: VolumeStreamTarget;
  }) => number | null;
  readonly currentVolumePercent?: number;
  readonly currentBrightnessPercent?: number;
}

interface NativeSettingsResponse {
  ok?: boolean;
  status?: string;
  action?: string;
  target?: string;
  mode?: string;
  message?: string;
  fallbackNeeded?: boolean;
  valuePercent?: number;
}

export function clampSettingPercent(value: number, fallback = 50): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function parseNativeSettingsResponse(raw: string | null): NativeSettingsResponse | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as NativeSettingsResponse;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function mapModeToStatusLabel(mode: SettingsExecutionMode): SettingsStatusLabel {
  switch (mode) {
    case 'applied':
      return 'Applied';
    case 'panel_opened':
      return 'Panel Opened';
    case 'permission_required':
      return 'Permission Required';
    case 'web_fallback':
      return 'Web Fallback';
    case 'error':
    default:
      return 'Failed';
  }
}

function normalizeNativeMode(
  rawMode: string | undefined,
  ok: boolean,
  status: string | undefined,
): SettingsExecutionMode {
  const m = (rawMode || '').toLowerCase();
  if (
    m === 'applied' ||
    m === 'panel_opened' ||
    m === 'permission_required' ||
    m === 'web_fallback' ||
    m === 'error'
  ) {
    return m;
  }
  if (status === 'PERMISSION_REQUIRED') return 'permission_required';
  return ok ? 'panel_opened' : 'error';
}

const ACTION_OPEN_PANEL_ONLY = /\b(settings|panel|kholo|open|dikhao|show)\b/i;
const ACTION_ENABLE = /\b(on|enable|enabled|start|chalu|chaalu|activate|lagao)\b/i;
const ACTION_DISABLE = /\b(off|disable|disabled|stop|band|disconnect|hatao)\b/i;
const ACTION_DOWN = /\b(kam|down|low|lower|decrease|reduce|dim|ghatao|dheere)\b/i;
const ACTION_UP = /\b(badhao|badha|up|raise|increase|high|bright|full|tez|jyada|zyada|loud)\b/i;

/**
 * Parses Hindi, Hinglish, and English device settings commands into structured intents.
 * Leaves YouTube commands, WhatsApp chat intents, call controls, and pure hardware
 * read-only diagnostics untouched by returning null.
 */
export function parseSettingsIntent(rawText: string): SettingsParsedIntent | null {
  const raw = rawText.trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();

  // Never intercept YouTube, WhatsApp chat drafts, or active telephony call controls
  if (/\b(youtube|yt)\b/i.test(lower)) return null;
  if (/\b(whatsapp|wa\.me)\b/i.test(lower)) return null;
  if (/\b(mute\s+call|unmute\s+call|answer\s+call|end\s+call|decline\s+call)\b/i.test(lower)) {
    return null;
  }

  // Leave pure read-only telemetry queries for HARDWARE_STATUS
  if (
    /\b(how\s+much\s+battery|battery\s+left|battery\s+status|battery\s+temp|battery\s+level)\b/i.test(
      lower,
    ) ||
    /\b(wifi\s+scan|saved\s+wifi|wifi\s+profiles|signal\s+strength|wifi\s+status)\b/i.test(
      lower,
    ) ||
    /\b(how\s+many\s+.*bluetooth|list\s+bluetooth|bluetooth\s+devices)\b/i.test(lower) ||
    /\b(how\s+many\s+devices\s+are\s+connected|hotspot\s+status|show\s+connected\s+devices)\b/i.test(
      lower,
    )
  ) {
    return null;
  }

  // 1. Do Not Disturb (DND) / Silent Mode
  if (/\b(dnd|do\s+not\s+disturb)\b|\bsilent\s+mode\b/i.test(lower)) {
    const wantsOff = ACTION_DISABLE.test(lower);
    const wantsOn = ACTION_ENABLE.test(lower) || /\bsilent\s+mode\b/i.test(lower);
    const wantsPanelOnly =
      /\b(settings|panel|permission|access|kholo|open)\b/i.test(lower) && !wantsOff && !wantsOn;
    const direction = wantsOff ? 'off' : wantsPanelOnly ? 'open' : 'on';
    const intentKind: SettingsIntentKind = wantsPanelOnly ? 'open_panel' : 'toggle_attempt';
    return {
      target: 'dnd',
      action: 'dnd',
      intentKind,
      riskTier: wantsPanelOnly ? 'LOW' : 'MEDIUM',
      direction,
      requestedLabel:
        direction === 'open'
          ? 'Do Not Disturb Settings'
          : `Do Not Disturb (${direction === 'on' ? 'On' : 'Off'})`,
      rawCommand: raw,
    };
  }

  // 2. Airplane Mode
  if (/\b(airplane|aeroplane|flight)\s*(mode)?\b/i.test(lower)) {
    const wantsOff = ACTION_DISABLE.test(lower);
    const wantsOn = ACTION_ENABLE.test(lower);
    const wantsPanelOnly = ACTION_OPEN_PANEL_ONLY.test(lower) && !wantsOn && !wantsOff;
    const direction = wantsOff ? 'off' : wantsOn ? 'on' : 'open';
    const intentKind: SettingsIntentKind = wantsPanelOnly || (!wantsOn && !wantsOff)
      ? 'open_panel'
      : 'toggle_attempt';
    return {
      target: 'airplane',
      action: 'airplane',
      intentKind,
      riskTier: intentKind === 'open_panel' ? 'LOW' : 'MEDIUM',
      direction,
      requestedLabel:
        intentKind === 'open_panel'
          ? 'Airplane Mode Settings'
          : `Airplane Mode (${direction === 'on' ? 'On' : 'Off'})`,
      rawCommand: raw,
    };
  }

  // 3. Hotspot / Tethering
  if (/\b(hotspot|tether|tethering)\b/i.test(lower)) {
    const wantsOff = ACTION_DISABLE.test(lower);
    const wantsOn = ACTION_ENABLE.test(lower);
    const wantsPanelOnly =
      (ACTION_OPEN_PANEL_ONLY.test(lower) && !wantsOn && !wantsOff) || (!wantsOn && !wantsOff);
    const direction = wantsOff ? 'off' : wantsOn ? 'on' : 'open';
    const intentKind: SettingsIntentKind = wantsPanelOnly ? 'open_panel' : 'toggle_attempt';
    return {
      target: 'hotspot',
      action: 'hotspot',
      intentKind,
      riskTier: intentKind === 'open_panel' ? 'LOW' : 'MEDIUM',
      direction,
      requestedLabel:
        intentKind === 'open_panel'
          ? 'Hotspot Settings'
          : `Hotspot (${direction === 'on' ? 'On' : 'Off'})`,
      rawCommand: raw,
    };
  }

  // 4. Wi-Fi
  if (/\b(wi-?fi|internet\s+panel|internet\s+settings)\b/i.test(lower)) {
    const wantsOff = ACTION_DISABLE.test(lower);
    const wantsOn = ACTION_ENABLE.test(lower) || /\bconnect\b/i.test(lower);
    const wantsPanelOnly =
      (ACTION_OPEN_PANEL_ONLY.test(lower) && !wantsOn && !wantsOff) || (!wantsOn && !wantsOff);
    const direction = wantsOff ? 'off' : wantsOn ? 'on' : 'open';
    const intentKind: SettingsIntentKind = wantsPanelOnly ? 'open_panel' : 'toggle_attempt';
    return {
      target: 'wifi',
      action: 'wifi',
      intentKind,
      riskTier: intentKind === 'open_panel' ? 'LOW' : 'MEDIUM',
      direction,
      requestedLabel:
        intentKind === 'open_panel'
          ? 'Wi-Fi Settings Panel'
          : `Wi-Fi (${direction === 'on' ? 'On' : 'Off'})`,
      rawCommand: raw,
    };
  }

  // 5. Bluetooth
  if (/\bbluetooth\b/i.test(lower)) {
    const wantsOff = ACTION_DISABLE.test(lower);
    const wantsOn = ACTION_ENABLE.test(lower);
    const wantsPanelOnly =
      (ACTION_OPEN_PANEL_ONLY.test(lower) && !wantsOn && !wantsOff) || (!wantsOn && !wantsOff);
    const direction = wantsOff ? 'off' : wantsOn ? 'on' : 'open';
    const intentKind: SettingsIntentKind = wantsPanelOnly ? 'open_panel' : 'toggle_attempt';
    return {
      target: 'bluetooth',
      action: 'bluetooth',
      intentKind,
      riskTier: intentKind === 'open_panel' ? 'LOW' : 'MEDIUM',
      direction,
      requestedLabel:
        intentKind === 'open_panel'
          ? 'Bluetooth Settings'
          : `Bluetooth (${direction === 'on' ? 'On' : 'Off'})`,
      rawCommand: raw,
    };
  }

  // 6. Brightness / Display Settings
  if (/\b(brightness|roshni|display\s+settings|screen\s+brightness)\b/i.test(lower)) {
    const pctMatch = lower.match(/(-?\d{1,3})\s*%?/);
    if (pctMatch) {
      const valuePercent = clampSettingPercent(Number.parseInt(pctMatch[1], 10));
      return {
        target: 'brightness',
        action: 'brightness',
        intentKind: 'set_value',
        riskTier: 'MEDIUM',
        direction: 'set',
        valuePercent,
        requestedLabel: `Display Brightness (${valuePercent}%)`,
        rawCommand: raw,
      };
    }
    if (ACTION_DOWN.test(lower)) {
      return {
        target: 'brightness',
        action: 'brightness',
        intentKind: 'adjust',
        riskTier: 'MEDIUM',
        direction: 'down',
        requestedLabel: 'Decrease Brightness',
        rawCommand: raw,
      };
    }
    if (ACTION_UP.test(lower)) {
      return {
        target: 'brightness',
        action: 'brightness',
        intentKind: 'adjust',
        riskTier: 'MEDIUM',
        direction: 'up',
        requestedLabel: 'Increase Brightness',
        rawCommand: raw,
      };
    }
    return {
      target: 'brightness',
      action: 'brightness',
      intentKind: 'open_panel',
      riskTier: 'LOW',
      direction: 'open',
      requestedLabel: 'Display Settings',
      rawCommand: raw,
    };
  }

  // 7. Volume / Sound Settings / Ring Volume / Mute
  if (
    /\b(volume|awaaz|awaz|sound\s+settings|sound\s+panel|ring\s+volume|ringtone\s+volume|media\s+volume)\b/i.test(
      lower,
    )
  ) {
    const volumeStream: VolumeStreamTarget = /\b(ring|ringtone|ringer)\b/i.test(lower)
      ? 'ring'
      : 'media';

    if (/\bunmute\b|awaaz\s*kholo|awaz\s*kholo/i.test(lower)) {
      return {
        target: 'volume',
        action: 'volume',
        intentKind: 'adjust',
        riskTier: 'MEDIUM',
        direction: 'unmute',
        volumeStream,
        requestedLabel: `${volumeStream === 'ring' ? 'Ring' : 'Media'} Volume (Unmute)`,
        rawCommand: raw,
      };
    }
    if (/\bmute\b|awaaz\s*band|awaz\s*band/i.test(lower)) {
      return {
        target: 'volume',
        action: 'volume',
        intentKind: 'set_value',
        riskTier: 'MEDIUM',
        direction: 'mute',
        valuePercent: 0,
        volumeStream,
        requestedLabel: `${volumeStream === 'ring' ? 'Ring' : 'Media'} Volume (Mute)`,
        rawCommand: raw,
      };
    }
    const pctMatch = lower.match(/(-?\d{1,3})\s*%?/);
    if (pctMatch) {
      const valuePercent = clampSettingPercent(Number.parseInt(pctMatch[1], 10));
      return {
        target: 'volume',
        action: 'volume',
        intentKind: 'set_value',
        riskTier: 'MEDIUM',
        direction: 'set',
        valuePercent,
        volumeStream,
        requestedLabel: `${volumeStream === 'ring' ? 'Ring' : 'Media'} Volume (${valuePercent}%)`,
        rawCommand: raw,
      };
    }
    if (ACTION_DOWN.test(lower)) {
      return {
        target: 'volume',
        action: 'volume',
        intentKind: 'adjust',
        riskTier: 'MEDIUM',
        direction: 'down',
        volumeStream,
        requestedLabel: `Decrease ${volumeStream === 'ring' ? 'Ring' : 'Media'} Volume`,
        rawCommand: raw,
      };
    }
    if (ACTION_UP.test(lower)) {
      return {
        target: 'volume',
        action: 'volume',
        intentKind: 'adjust',
        riskTier: 'MEDIUM',
        direction: 'up',
        volumeStream,
        requestedLabel: `Increase ${volumeStream === 'ring' ? 'Ring' : 'Media'} Volume`,
        rawCommand: raw,
      };
    }
    return {
      target: 'volume',
      action: 'volume',
      intentKind: 'open_panel',
      riskTier: 'LOW',
      direction: 'open',
      volumeStream,
      requestedLabel: 'Sound & Volume Settings',
      rawCommand: raw,
    };
  }

  // 8. Battery / Power Saver
  if (
    /\b(battery\s*saver|power\s*saver|battery\s*settings|low\s*power\s*mode)\b/i.test(lower) ||
    (/\bbattery\b/i.test(lower) && /\b(kholo|open|settings|panel|saver|mode)\b/i.test(lower))
  ) {
    const wantsToggle =
      (ACTION_ENABLE.test(lower) || ACTION_DISABLE.test(lower)) &&
      !/\b(kholo|open|settings|panel)\b/i.test(lower);
    const direction = ACTION_DISABLE.test(lower)
      ? 'off'
      : wantsToggle
        ? 'on'
        : 'open';
    return {
      target: 'battery',
      action: 'battery',
      intentKind: wantsToggle ? 'toggle_attempt' : 'open_panel',
      riskTier: wantsToggle ? 'MEDIUM' : 'LOW',
      direction,
      requestedLabel: 'Battery & Power Saver Settings',
      rawCommand: raw,
    };
  }

  // 9. Wireless / Mobile Data
  if (/\b(mobile\s+data|wireless\s+settings|network\s+settings)\b/i.test(lower)) {
    const wantsToggle = ACTION_ENABLE.test(lower) || ACTION_DISABLE.test(lower);
    const direction = ACTION_DISABLE.test(lower)
      ? 'off'
      : wantsToggle
        ? 'on'
        : 'open';
    return {
      target: 'wireless',
      action: 'wireless',
      intentKind: wantsToggle ? 'toggle_attempt' : 'open_panel',
      riskTier: wantsToggle ? 'MEDIUM' : 'LOW',
      direction,
      requestedLabel: 'Wireless & Network Settings',
      rawCommand: raw,
    };
  }

  // 10. General Android Settings (avoid stealing JARVIS internal app tabs like "voice settings")
  if (
    !/\b(voice|memory|jarvis|privacy|camera|whatsapp|profile|api|model)\s+settings\b/i.test(
      lower,
    ) &&
    (/^settings$/i.test(lower) ||
      /\b(open|kholo|launch|show)\s+(?:android\s+|phone\s+|device\s+|system\s+)?settings\b/i.test(
        lower,
      ) ||
      /\b(?:android|phone|device|system)\s+settings\b/i.test(lower) ||
      /\bsettings\s+(?:kholo|open|dikhao)\b/i.test(lower))
  ) {
    return {
      target: 'settings',
      action: 'settings',
      intentKind: 'open_panel',
      riskTier: 'LOW',
      direction: 'open',
      requestedLabel: 'Android Settings',
      rawCommand: raw,
    };
  }

  return null;
}

function buildNativePayload(intent: SettingsParsedIntent): string {
  return JSON.stringify({
    appId: 'com.android.settings',
    action: intent.action,
    safetyLevel: 'SAFE',
    params: {
      intentKind: intent.intentKind,
      direction: intent.direction ?? 'open',
      valuePercent: intent.valuePercent,
      volumeStream: intent.volumeStream ?? 'media',
      riskTier: intent.riskTier,
      requestedLabel: intent.requestedLabel,
    },
  });
}

function computeNextPercent(
  intent: SettingsParsedIntent,
  currentPercent: number,
  stepDelta = 15,
): number | undefined {
  if (typeof intent.valuePercent === 'number') {
    return clampSettingPercent(intent.valuePercent);
  }
  if (intent.direction === 'mute') return 0;
  if (intent.direction === 'unmute') return 50;
  if (intent.direction === 'up') return clampSettingPercent(currentPercent + stepDelta);
  if (intent.direction === 'down') return clampSettingPercent(currentPercent - stepDelta);
  return undefined;
}

function mapTargetToLegacyPanel(
  target: SettingsTarget,
): 'wifi' | 'bluetooth' | 'hotspot' | 'brightness' | 'mobile_data' | null {
  switch (target) {
    case 'wifi':
      return 'wifi';
    case 'bluetooth':
      return 'bluetooth';
    case 'hotspot':
      return 'hotspot';
    case 'brightness':
      return 'brightness';
    case 'wireless':
      return 'mobile_data';
    default:
      return null;
  }
}

function buildHonestWebFallbackMessage(
  intent: SettingsParsedIntent,
  appliedPercent?: number,
): string {
  switch (intent.target) {
    case 'volume':
      if (typeof appliedPercent === 'number') {
        return `Web preview updated ${intent.volumeStream === 'ring' ? 'ring' : 'media'} volume state to ${appliedPercent}%. Hardware AudioManager changes apply in the JARVIS Android APK.`;
      }
      return 'Opened sound controls in web preview. Android system Volume Panel requires the JARVIS Android APK.';
    case 'brightness':
      if (typeof appliedPercent === 'number') {
        return `Web preview saved target brightness ${appliedPercent}%. Android Display Settings require the JARVIS Android APK.`;
      }
      return 'Opened display controls in web preview. Android Display Settings require the JARVIS Android APK.';
    case 'wifi':
    case 'bluetooth':
    case 'hotspot':
    case 'airplane':
    case 'dnd':
    case 'battery':
    case 'wireless':
    case 'settings':
    default:
      return `Web preview cannot silently toggle ${intent.requestedLabel}. Running inside the JARVIS Android APK opens the official Android Settings panel or checks policy permissions.`;
  }
}

/**
 * Executes a parsed settings command cleanly through the allowlisted native
 * AppActionExecutor (`com.android.settings`) and returns strictly honest status
 * metadata (applied vs panel_opened vs permission_required vs web_fallback vs error).
 */
export function executeSettingsCommand(
  intent: SettingsParsedIntent,
  deps: SettingsResolverDeps = {},
): SettingsExecutionReport {
  const isNative = deps.isNativeAvailable ?? hasNativeAppActionExecutor;
  const runNative = deps.executeNative ?? executeNativeAppAction;
  const openPanelFallback = deps.openSystemPanelFallback ?? openNativeSystemPanel;

  if (isNative()) {
    const payload = buildNativePayload(intent);
    const nativeParsed = parseNativeSettingsResponse(runNative(payload));

    if (nativeParsed) {
      const ok = Boolean(nativeParsed.ok);
      let mode = normalizeNativeMode(nativeParsed.mode, ok, nativeParsed.status);

      // Honesty guard: never report silent OS toggle "applied" for Android 10-15 restricted radios
      if (
        mode === 'applied' &&
        (intent.target === 'wifi' ||
          intent.target === 'bluetooth' ||
          intent.target === 'hotspot' ||
          intent.target === 'airplane' ||
          intent.target === 'battery' ||
          intent.target === 'wireless' ||
          intent.target === 'settings')
      ) {
        mode = 'panel_opened';
      }

      const resolvedPercent =
        typeof nativeParsed.valuePercent === 'number'
          ? clampSettingPercent(nativeParsed.valuePercent)
          : intent.valuePercent;

      if ((mode === 'applied' || intent.target === 'volume' || intent.target === 'brightness') &&
        typeof resolvedPercent === 'number'
      ) {
        deps.applyWebHardwareState?.({
          target: intent.target,
          direction: intent.direction,
          valuePercent: resolvedPercent,
          volumeStream: intent.volumeStream,
        });
      }

      return {
        ok,
        target: intent.target,
        action: nativeParsed.action || intent.action,
        mode,
        statusLabel: mapModeToStatusLabel(mode),
        riskTier: intent.riskTier,
        message:
          nativeParsed.message ||
          (mode === 'panel_opened'
            ? `Opened ${intent.requestedLabel}.`
            : mode === 'permission_required'
              ? `${intent.requestedLabel} requires granting Android system access.`
              : `Completed ${intent.requestedLabel}.`),
        fallbackNeeded: Boolean(nativeParsed.fallbackNeeded),
        valuePercent: resolvedPercent,
        nativeStatus: nativeParsed.status,
      };
    }

    // Legacy fallback if AppActionExecutor returned null/malformed JSON
    const legacyPanel = mapTargetToLegacyPanel(intent.target);
    if (legacyPanel && openPanelFallback(legacyPanel)) {
      return {
        ok: true,
        target: intent.target,
        action: intent.action,
        mode: 'panel_opened',
        statusLabel: 'Panel Opened',
        riskTier: intent.riskTier,
        message: `Opened ${intent.requestedLabel} via Android system panel.`,
        fallbackNeeded: false,
      };
    }

    return {
      ok: false,
      target: intent.target,
      action: intent.action,
      mode: 'error',
      statusLabel: 'Failed',
      riskTier: intent.riskTier,
      message: `Unable to execute ${intent.requestedLabel} on Android native bridge.`,
      fallbackNeeded: true,
    };
  }

  // Non-Android / Browser preview fallback (honest telemetry only)
  const basePercent =
    intent.target === 'volume'
      ? (deps.currentVolumePercent ?? 60)
      : intent.target === 'brightness'
        ? (deps.currentBrightnessPercent ?? 70)
        : 50;
  const computedPercent =
    intent.target === 'volume' || intent.target === 'brightness'
      ? computeNextPercent(intent, basePercent)
      : undefined;

  const syncedPercent = deps.applyWebHardwareState?.({
    target: intent.target,
    direction: intent.direction,
    valuePercent: computedPercent,
    volumeStream: intent.volumeStream,
  });

  const finalPercent =
    typeof syncedPercent === 'number' ? clampSettingPercent(syncedPercent) : computedPercent;

  return {
    ok: true,
    target: intent.target,
    action: intent.action,
    mode: 'web_fallback',
    statusLabel: 'Web Fallback',
    riskTier: intent.riskTier,
    message: buildHonestWebFallbackMessage(intent, finalPercent),
    fallbackNeeded: true,
    valuePercent: finalPercent,
  };
}
