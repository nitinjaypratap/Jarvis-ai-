import type { JarvisNotification } from '../types/jarvis';

interface JarvisNativeInterface {
  isNativeAndroid?: () => boolean;
  isAccessibilityAutoSendEnabled?: () => boolean;
  openAccessibilitySettings?: () => boolean;
  launchInstalledApp?: (appName: string) => string;
  openExternal?: (url: string) => boolean;
  startVoiceInput?: () => void;
  startDraftVoiceTyping?: () => void;
  startContactVoiceInput?: () => void;
  stopDraftVoiceTyping?: () => void;
  pickContact?: () => boolean;
  hasContactsPermission?: () => boolean;
  requestContactsPermission?: () => void;
  findContactByName?: (queryName: string) => string;
  isNotificationAccessEnabled?: () => boolean;
  openNotificationAccessSettings?: () => boolean;
  getIncomingNotifications?: () => string;
  markIncomingNotificationRead?: (id: string) => void;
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

export interface ContactLookupResult {
  found: boolean;
  name?: string;
  phone?: string;
  needsPermission?: boolean;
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
  return false;
}

export function openAccessibilitySettings(): boolean {
  return false;
}

export function launchInstalledApp(appName: string): InstalledAppLaunchResult {
  if (typeof window === 'undefined' || !appName.trim()) {
    return { launched: false };
  }
  if (window.JarvisNative && typeof window.JarvisNative.launchInstalledApp === 'function') {
    try {
      const raw = window.JarvisNative.launchInstalledApp(appName.trim());
      return JSON.parse(raw) as InstalledAppLaunchResult;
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

export function hasNativeContactsPermission(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.hasContactsPermission === 'function') {
    try {
      return Boolean(window.JarvisNative.hasContactsPermission());
    } catch {
      return false;
    }
  }
  return false;
}

export function requestNativeContactsPermission(): void {
  if (typeof window === 'undefined') return;
  if (window.JarvisNative && typeof window.JarvisNative.requestContactsPermission === 'function') {
    try {
      window.JarvisNative.requestContactsPermission();
    } catch {
      // Ignore
    }
  }
}

export function findNativeContactByName(queryName: string): ContactLookupResult {
  if (typeof window === 'undefined' || !queryName.trim()) {
    return { found: false };
  }
  if (window.JarvisNative && typeof window.JarvisNative.findContactByName === 'function') {
    try {
      const raw = window.JarvisNative.findContactByName(queryName.trim());
      return JSON.parse(raw) as ContactLookupResult;
    } catch {
      return { found: false };
    }
  }
  return { found: false };
}

export function startNativeContactVoiceInput(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.startContactVoiceInput === 'function') {
    try {
      window.JarvisNative.startContactVoiceInput();
      return true;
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

export function isNativeNotificationAccessEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.isNotificationAccessEnabled === 'function') {
    try {
      return Boolean(window.JarvisNative.isNotificationAccessEnabled());
    } catch {
      return false;
    }
  }
  return false;
}

export function openNativeNotificationAccessSettings(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.openNotificationAccessSettings === 'function') {
    try {
      return Boolean(window.JarvisNative.openNotificationAccessSettings());
    } catch {
      return false;
    }
  }
  return false;
}

export function getIncomingNativeNotifications(): JarvisNotification[] {
  if (typeof window === 'undefined') return [];
  if (window.JarvisNative && typeof window.JarvisNative.getIncomingNotifications === 'function') {
    try {
      const raw = window.JarvisNative.getIncomingNotifications();
      const parsed = JSON.parse(raw) as JarvisNotification[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function markIncomingNativeNotificationRead(id: string): void {
  if (typeof window === 'undefined' || !id) return;
  if (window.JarvisNative && typeof window.JarvisNative.markIncomingNotificationRead === 'function') {
    try {
      window.JarvisNative.markIncomingNotificationRead(id);
    } catch {
      // Ignore
    }
  }
}
