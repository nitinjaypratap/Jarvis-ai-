import type { AppContextEntry } from './types';

export const GENERAL_APP_ID = 'general';
export const JARVIS_OWN_PACKAGE = 'com.jarvis.assistant';

export const GENERAL_APP: AppContextEntry = {
  appId: GENERAL_APP_ID,
  label: 'General',
  packageName: null,
};

export const QUICK_TARGET_APPS: readonly AppContextEntry[] = [
  GENERAL_APP,
  {
    appId: 'com.android.settings',
    label: 'Settings',
    packageName: 'com.android.settings',
  },
  {
    appId: 'com.google.android.youtube',
    label: 'YouTube',
    packageName: 'com.google.android.youtube',
  },
  {
    appId: 'com.whatsapp',
    label: 'WhatsApp',
    packageName: 'com.whatsapp',
  },
] as const;

const KNOWN_PACKAGE_ALIASES: Record<string, AppContextEntry> = {
  'com.android.settings': QUICK_TARGET_APPS[1],
  'com.google.android.youtube': QUICK_TARGET_APPS[2],
  'com.whatsapp': QUICK_TARGET_APPS[3],
  'com.whatsapp.w4b': QUICK_TARGET_APPS[3],
};

function formatPackageDisplayName(packageName: string): string {
  const parts = packageName.split('.').filter(Boolean);
  const rawLast = parts[parts.length - 1] || packageName;
  const cleaned = rawLast.replace(/[_-]+/g, ' ').trim();
  if (!cleaned) return packageName;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/**
 * Resolves a detected Android foreground package name into a clean AppContextEntry.
 * Returns null if the package is empty, blank, or belongs to JARVIS itself so
 * launching JARVIS stays scoped to the previously opened target app.
 */
export function resolveAppContextFromPackage(
  rawPackageName: string | null | undefined,
): AppContextEntry | null {
  const pkg = typeof rawPackageName === 'string' ? rawPackageName.trim() : '';
  if (!pkg || pkg === JARVIS_OWN_PACKAGE) {
    return null;
  }

  const known = KNOWN_PACKAGE_ALIASES[pkg];
  if (known) {
    return {
      ...known,
      packageName: pkg,
      isAutoDetected: true,
    };
  }

  return {
    appId: pkg,
    label: formatPackageDisplayName(pkg),
    packageName: pkg,
    isAutoDetected: true,
  };
}

export function getAppById(appId: string | null | undefined): AppContextEntry {
  const clean = typeof appId === 'string' ? appId.trim() : '';
  if (!clean || clean === GENERAL_APP_ID) {
    return GENERAL_APP;
  }
  const quickMatch = QUICK_TARGET_APPS.find((entry) => entry.appId === clean);
  if (quickMatch) {
    return quickMatch;
  }
  const aliasMatch = KNOWN_PACKAGE_ALIASES[clean];
  if (aliasMatch) {
    return aliasMatch;
  }
  return {
    appId: clean,
    label: formatPackageDisplayName(clean),
    packageName: clean.includes('.') ? clean : null,
  };
}
