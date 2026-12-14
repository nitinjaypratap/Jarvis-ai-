interface JarvisNativeInterface {
  isNativeAndroid?: () => boolean;
  isAccessibilityAutoSendEnabled?: () => boolean;
  openAccessibilitySettings?: () => boolean;
  launchInstalledApp?: (appName: string) => string;
  openExternal?: (url: string) => boolean;
  startVoiceInput?: () => void;
  startDraftVoiceTyping?: () => void;
  stopDraftVoiceTyping?: () => void;
  pickContact?: () => boolean;
  speak?: (text: string) => void;
  stopSpeaking?: () => void;
  startAlarmSound?: () => boolean;
  stopAlarmSound?: () => void;
}

declare global {
  interface Window {
    JarvisNative?: JarvisNativeInterface;
  }
}

export interface InstalledAppLaunchResult {
  launched: boolean;
  appLabel?: string;
  packageName?: string;
}

export function isNativeAndroid(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.JarvisNative && typeof window.JarvisNative.isNativeAndroid === 'function') {
      return Boolean(window.JarvisNative.isNativeAndroid());
    }
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } }).Capacitor;
    if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
      return cap.getPlatform?.() === 'android';
    }
  } catch {
    // Ignore native bridge detection errors
  }
  return false;
}

export function isAccessibilityAutoSendEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (
      window.JarvisNative &&
      typeof window.JarvisNative.isAccessibilityAutoSendEnabled === 'function'
    ) {
      return Boolean(window.JarvisNative.isAccessibilityAutoSendEnabled());
    }
  } catch {
    // Ignore
  }
  return false;
}

export function openAccessibilitySettings(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (
      window.JarvisNative &&
      typeof window.JarvisNative.openAccessibilitySettings === 'function'
    ) {
      return Boolean(window.JarvisNative.openAccessibilitySettings());
    }
  } catch {
    // Ignore
  }
  return false;
}

export function launchInstalledApp(appName: string): InstalledAppLaunchResult {
  if (typeof window === 'undefined' || !appName.trim()) {
    return { launched: false };
  }
  if (window.JarvisNative && typeof window.JarvisNative.launchInstalledApp === 'function') {
    try {
      const raw = window.JarvisNative.launchInstalledApp(appName.trim());
      const parsed = JSON.parse(raw) as InstalledAppLaunchResult;
      return parsed;
    } catch {
      return { launched: false };
    }
  }
  return { launched: false };
}

export function openExternalUrl(url: string): boolean {
  if (typeof window === 'undefined' || !url) return false;
  if (window.JarvisNative && typeof window.JarvisNative.openExternal === 'function') {
    try {
      return Boolean(window.JarvisNative.openExternal(url));
    } catch {
      // Fall back to browser window open
    }
  }
  const win = window.open(url, '_blank', 'noopener,noreferrer');
  return Boolean(win);
}

export function startNativeVoiceInput(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.startVoiceInput === 'function') {
    try {
      window.JarvisNative.startVoiceInput();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function speakNativeOrWeb(text: string, enabled: boolean): void {
  if (!enabled || typeof window === 'undefined' || !text.trim()) return;

  if (window.JarvisNative && typeof window.JarvisNative.speak === 'function') {
    try {
      window.JarvisNative.speak(text);
      return;
    } catch {
      // Fall back to Web SpeechSynthesis
    }
  }

  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.02;
      utterance.pitch = 0.95;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Speech synthesis unavailable
    }
  }
}

export function startNativeAlarmSound(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.startAlarmSound === 'function') {
    try {
      return Boolean(window.JarvisNative.startAlarmSound());
    } catch {
      return false;
    }
  }
  return false;
}

export function stopNativeAlarmSound(): void {
  if (typeof window === 'undefined') return;
  if (window.JarvisNative && typeof window.JarvisNative.stopAlarmSound === 'function') {
    try {
      window.JarvisNative.stopAlarmSound();
    } catch {
      // Ignore stop errors
    }
  }
}

export function pickNativeContact(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.pickContact === 'function') {
    try {
      return Boolean(window.JarvisNative.pickContact());
    } catch {
      return false;
    }
  }
  return false;
}

export function startNativeDraftVoiceTyping(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.startDraftVoiceTyping === 'function') {
    try {
      window.JarvisNative.startDraftVoiceTyping();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function stopNativeDraftVoiceTyping(): void {
  if (typeof window === 'undefined') return;
  if (window.JarvisNative && typeof window.JarvisNative.stopDraftVoiceTyping === 'function') {
    try {
      window.JarvisNative.stopDraftVoiceTyping();
    } catch {
      // Ignore stop errors
    }
  }
}
