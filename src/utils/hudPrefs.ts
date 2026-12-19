export interface HudLayoutPrefs {
  showTelemetryPills: boolean;
  showQuickActions: boolean;
  showCompactConsole: boolean;
  showQuickCommander: boolean;
  stealthMode: boolean;
}

export const HUD_LAYOUT_PREFS_KEY = 'jarvis_hud_layout_v1';

export const DEFAULT_HUD_LAYOUT_PREFS: HudLayoutPrefs = {
  showTelemetryPills: true,
  showQuickActions: true,
  showCompactConsole: true,
  showQuickCommander: true,
  stealthMode: false,
};

export function loadHudLayoutPrefs(): HudLayoutPrefs {
  try {
    const raw = localStorage.getItem(HUD_LAYOUT_PREFS_KEY);
    if (!raw) return DEFAULT_HUD_LAYOUT_PREFS;
    const parsed = JSON.parse(raw) as Partial<HudLayoutPrefs>;
    return {
      showTelemetryPills: parsed.showTelemetryPills !== false,
      showQuickActions: parsed.showQuickActions !== false,
      showCompactConsole: parsed.showCompactConsole !== false,
      showQuickCommander: parsed.showQuickCommander !== false,
      stealthMode: Boolean(parsed.stealthMode),
    };
  } catch {
    return DEFAULT_HUD_LAYOUT_PREFS;
  }
}

export function saveHudLayoutPrefs(prefs: HudLayoutPrefs): void {
  try {
    localStorage.setItem(HUD_LAYOUT_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}
