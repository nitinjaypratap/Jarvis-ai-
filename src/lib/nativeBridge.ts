import type {
  ContactMatch,
  ContactPhoneEntry,
  DeviceHardwareSnapshot,
  JarvisNotification,
} from '../types/jarvis';
import { resolveApiUrl } from './api';
import {
  getVoiceMoodPreset,
  loadVoiceTtsConfig,
  selectBestVoiceForPersona,
  type VoiceMoodId,
} from '../utils/voicePersona';

interface JarvisNativeInterface {
  isNativeAndroid?: () => boolean;
  isAccessibilityAutoSendEnabled?: () => boolean;
  openAccessibilitySettings?: () => boolean;
  openAppInfoSettings?: () => boolean;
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
  searchContacts?: (queryName: string) => string;
  placePhoneCall?: (phoneNumber: string) => boolean;
  answerIncomingCall?: () => string;
  endActiveCall?: () => string;
  isNotificationAccessEnabled?: () => boolean;
  openNotificationAccessSettings?: () => boolean;
  getIncomingNotifications?: () => string;
  markIncomingNotificationRead?: (id: string) => void;
  speak?: (text: string) => void;
  stopSpeaking?: () => void;
  startAlarmSound?: () => boolean;
  stopAlarmSound?: () => void;
  scheduleNativeAlarm?: (id: string, label: string, hour: number, minute: number, daysLabel: string) => boolean;
  cancelNativeAlarm?: (id: string) => void;
  canScheduleExactAlarms?: () => boolean;
  openExactAlarmSettings?: () => boolean;
  setFlashlight?: (enabled: boolean) => boolean;
  adjustVolume?: (action: string, targetPercent: number) => number;
  setSpeakerphone?: (enabled: boolean) => boolean;
  setMicrophoneMute?: (muted: boolean) => boolean;
  openSystemPanel?: (panel: string) => boolean;
  getDeviceHardwareSnapshot?: () => string;
  setArenaActive?: (active: boolean) => void;
  requestScreenWake?: () => boolean;
  requestUnlock?: () => boolean;
  setForegroundMicService?: (enabled: boolean) => boolean;
  pickLocalLlmModel?: () => boolean;
  loadLocalLlmModel?: (uriOrPath: string, fileName: string) => boolean;
  unloadLocalLlmModel?: () => boolean;
  getLocalLlmStatus?: () => string;
  generateLocalLlmResponse?: (requestId: string, prompt: string) => boolean;
  cancelLocalLlmGeneration?: () => void;
  saveGeminiApiKey?: (apiKey: string) => string;
  getGeminiKeyStatus?: () => string;
  clearGeminiApiKey?: () => void;
  saveGeminiModel?: (model: string) => void;
  saveGeminiVisionModel?: (model: string) => void;
  getGeminiVisionModelStatus?: () => string;
  saveAutoSmartRouting?: (enabled: boolean) => void;
  getAutoSmartRouting?: () => boolean;
  fetchAvailableGeminiModels?: (requestId: string, apiKeyOverride: string) => boolean;
  getScreenCoachState?: () => string;
  startScreenCoach?: () => boolean;
  stopScreenCoach?: () => boolean;
  setScreenCoachPrivacyPaused?: (paused: boolean) => void;
  setScreenCoachOverlayDuration?: (seconds: number) => void;
  setScreenCoachControlMode?: (mode: string) => void;
  startActionAgent?: (goal: string) => boolean;
  stopActionAgent?: () => boolean;
  triggerScreenCoachSnap?: (prompt: string) => boolean;
  startScreenClipRecording?: (maxSeconds?: number) => boolean;
  stopScreenClipRecording?: () => boolean;
  openCameraCapture?: (mode: 'photo' | 'video') => boolean;
  saveLocalAgentMemory?: (json: string) => void;
  getLocalAgentMemory?: () => string;
  setLocalAgentMemoryEnabled?: (enabled: boolean) => void;
  isLocalAgentMemoryEnabled?: () => boolean;
  clearLocalAgentMemory?: () => void;
  openOverlayPermissionSettings?: () => boolean;
  requestScreenCoachNotifications?: () => boolean;
  requestScreenCoachMic?: () => boolean;
  testGeminiApiKey?: (requestId: string, apiKeyOverride: string, modelOverride: string) => boolean;
  generateGeminiDirectResponse?: (
    requestId: string,
    prompt: string,
    systemInstruction: string,
    modelOverride: string,
  ) => boolean;
  generateGeminiMultimodalResponse?: (
    requestId: string,
    prompt: string,
    systemInstruction: string,
    modelOverride: string,
    imageBase64: string,
    mimeType: string,
  ) => boolean;
  cancelGeminiDirectRequest?: (requestId: string) => void;
  releaseWebMicrophone?: () => void;
  getMicrophoneState?: () => string;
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
  label?: string;
  phones?: ContactPhoneEntry[];
  email?: string;
  photoUri?: string;
  needsPermission?: boolean;
}

export interface NativeCallActionResult {
  ok: boolean;
  message: string;
  limitation?: string;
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
  if (window.JarvisNative && typeof window.JarvisNative.isAccessibilityAutoSendEnabled === 'function') {
    try {
      return Boolean(window.JarvisNative.isAccessibilityAutoSendEnabled());
    } catch {
      return false;
    }
  }
  return false;
}

export function openAccessibilitySettings(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.openAccessibilitySettings === 'function') {
    try {
      return Boolean(window.JarvisNative.openAccessibilitySettings());
    } catch {
      return false;
    }
  }
  return false;
}

export function openAndroidAppInfoSettings(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.openAppInfoSettings === 'function') {
    try {
      return Boolean(window.JarvisNative.openAppInfoSettings());
    } catch {
      return false;
    }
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

export function setNativeArenaActive(active: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.JarvisNative?.setArenaActive?.(active);
  } catch {
    // Ignore native bridge call errors
  }
}

function dispatchTtsState(speaking: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent('jarvis-tts-state', { detail: { speaking } }),
    );
  } catch {
    // Ignore event dispatch errors
  }
}

let activeWakeLock: { release: () => Promise<void> } | null = null;

export async function requestScreenWakeLock(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & {
    wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
  };
  if (!nav.wakeLock) return false;
  try {
    activeWakeLock = await nav.wakeLock.request('screen');
    return true;
  } catch {
    return false;
  }
}

export async function releaseScreenWakeLock(): Promise<void> {
  if (!activeWakeLock) return;
  try {
    await activeWakeLock.release();
  } catch {
    // Ignore release errors
  } finally {
    activeWakeLock = null;
  }
}

export function requestNativeScreenWake(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.JarvisNative?.requestScreenWake?.());
  } catch {
    return false;
  }
}

export function requestNativeUnlock(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.dispatchEvent(new CustomEvent('jarvis-unlock-request'));
    return Boolean(window.JarvisNative?.requestUnlock?.());
  } catch {
    return false;
  }
}

export function setNativeForegroundMicService(enabled: boolean): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.JarvisNative?.setForegroundMicService?.(enabled));
  } catch {
    return false;
  }
}

export function speakNativeOrWeb(
  text: string,
  enabled: boolean,
  moodOverride?: VoiceMoodId,
  options?: { onDone?: () => void },
): void {
  if (!enabled || typeof window === 'undefined' || !text.trim()) {
    options?.onDone?.();
    return;
  }
  const cfg = loadVoiceTtsConfig();
  const activePreset = getVoiceMoodPreset(moodOverride || cfg.personaId);
  const usingActivePersonaCfg = !moodOverride || moodOverride === cfg.personaId;

  let doneCalled = false;
  const finish = () => {
    if (doneCalled) return;
    doneCalled = true;
    dispatchTtsState(false);
    options?.onDone?.();
  };

  if (window.JarvisNative && typeof window.JarvisNative.speak === 'function') {
    try {
      dispatchTtsState(true);
      window.JarvisNative.speak(text);
      const estMs = Math.min(9000, Math.max(1200, text.length * 60));
      setTimeout(finish, estMs);
      return;
    } catch {
      dispatchTtsState(false);
      // Fall back to Web SpeechSynthesis
    }
  }

  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      const preferredName = usingActivePersonaCfg ? cfg.voiceName : '';
      const matchedVoice = selectBestVoiceForPersona(
        voices,
        activePreset.gender,
        preferredName,
        activePreset.langHint,
      );
      if (matchedVoice) {
        utterance.voice = matchedVoice;
        if (matchedVoice.lang) utterance.lang = matchedVoice.lang;
      } else {
        utterance.lang = activePreset.langHint;
      }
      utterance.rate = usingActivePersonaCfg ? cfg.rate : activePreset.rate;
      utterance.pitch = usingActivePersonaCfg ? cfg.pitch : activePreset.pitch;
      utterance.volume = usingActivePersonaCfg ? cfg.volume : activePreset.volume;
      const safetyTimer = setTimeout(
        finish,
        Math.min(12000, Math.max(2000, text.length * 85)),
      );
      utterance.onstart = () => dispatchTtsState(true);
      utterance.onend = () => {
        clearTimeout(safetyTimer);
        finish();
      };
      utterance.onerror = () => {
        clearTimeout(safetyTimer);
        finish();
      };
      dispatchTtsState(true);
      window.speechSynthesis.speak(utterance);
      return;
    } catch {
      finish();
      return;
    }
  }
  finish();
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

export function scheduleNativeAlarm(
  id: string,
  label: string,
  hour: number,
  minute: number,
  daysLabel: string,
): boolean {
  if (typeof window === 'undefined' || !id) return false;
  if (window.JarvisNative && typeof window.JarvisNative.scheduleNativeAlarm === 'function') {
    try {
      return Boolean(window.JarvisNative.scheduleNativeAlarm(id, label, hour, minute, daysLabel));
    } catch {
      return false;
    }
  }
  return false;
}

export function cancelNativeAlarm(id: string): void {
  if (typeof window === 'undefined' || !id) return;
  if (window.JarvisNative && typeof window.JarvisNative.cancelNativeAlarm === 'function') {
    try {
      window.JarvisNative.cancelNativeAlarm(id);
    } catch {
      // Ignore cancel errors
    }
  }
}

export function canScheduleNativeExactAlarms(): boolean {
  if (typeof window === 'undefined') return true;
  if (window.JarvisNative && typeof window.JarvisNative.canScheduleExactAlarms === 'function') {
    try {
      return Boolean(window.JarvisNative.canScheduleExactAlarms());
    } catch {
      return true;
    }
  }
  return true;
}

export function openNativeExactAlarmSettings(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.openExactAlarmSettings === 'function') {
    try {
      return Boolean(window.JarvisNative.openExactAlarmSettings());
    } catch {
      return false;
    }
  }
  return false;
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

export function searchNativeContacts(queryName: string): ContactMatch[] {
  if (typeof window === 'undefined' || !queryName.trim()) return [];
  if (window.JarvisNative && typeof window.JarvisNative.searchContacts === 'function') {
    try {
      const raw = window.JarvisNative.searchContacts(queryName.trim());
      const parsed = JSON.parse(raw) as ContactMatch[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function placeNativePhoneCall(phoneNumber: string): boolean {
  if (typeof window === 'undefined' || !phoneNumber.trim()) return false;
  if (window.JarvisNative && typeof window.JarvisNative.placePhoneCall === 'function') {
    try {
      return Boolean(window.JarvisNative.placePhoneCall(phoneNumber.trim()));
    } catch {
      return false;
    }
  }
  return false;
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

export function setNativeFlashlight(enabled: boolean): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.setFlashlight === 'function') {
    try {
      return Boolean(window.JarvisNative.setFlashlight(enabled));
    } catch {
      return false;
    }
  }
  return false;
}

export function adjustNativeVolume(
  action: 'up' | 'down' | 'mute' | 'unmute' | 'set',
  targetPercent = 50,
): number | null {
  if (typeof window === 'undefined') return null;
  if (window.JarvisNative && typeof window.JarvisNative.adjustVolume === 'function') {
    try {
      const res = window.JarvisNative.adjustVolume(action, targetPercent);
      return res >= 0 ? res : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function setNativeSpeakerphone(enabled: boolean): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.setSpeakerphone === 'function') {
    try {
      return Boolean(window.JarvisNative.setSpeakerphone(enabled));
    } catch {
      return false;
    }
  }
  return false;
}

export function setNativeMicrophoneMute(muted: boolean): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.setMicrophoneMute === 'function') {
    try {
      return Boolean(window.JarvisNative.setMicrophoneMute(muted));
    } catch {
      return false;
    }
  }
  return false;
}

export function answerNativeCall(): NativeCallActionResult {
  if (typeof window === 'undefined') {
    return { ok: false, message: 'Unavailable outside runtime.' };
  }
  if (window.JarvisNative && typeof window.JarvisNative.answerIncomingCall === 'function') {
    try {
      const raw = window.JarvisNative.answerIncomingCall();
      return JSON.parse(raw) as NativeCallActionResult;
    } catch {
      return { ok: false, message: 'Failed to invoke Android TelecomManager answer.' };
    }
  }
  return {
    ok: false,
    limitation: 'Browser sandboxes cannot control phone calls directly.',
    message: 'Incoming call answering uses Android TelecomManager on APK.',
  };
}

export function endNativeCall(): NativeCallActionResult {
  if (typeof window === 'undefined') {
    return { ok: false, message: 'Unavailable outside runtime.' };
  }
  if (window.JarvisNative && typeof window.JarvisNative.endActiveCall === 'function') {
    try {
      const raw = window.JarvisNative.endActiveCall();
      return JSON.parse(raw) as NativeCallActionResult;
    } catch {
      return { ok: false, message: 'Failed to invoke Android TelecomManager endCall.' };
    }
  }
  return {
    ok: false,
    limitation: 'Browser sandboxes cannot terminate OS cellular calls.',
    message: 'Active call session ended in JARVIS Console.',
  };
}

export function openNativeSystemPanel(panel: string): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.openSystemPanel === 'function') {
    try {
      return Boolean(window.JarvisNative.openSystemPanel(panel));
    } catch {
      return false;
    }
  }
  return false;
}

function detectWebGlRenderer(): string {
  if (typeof document === 'undefined') return 'Unavailable';
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl') ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) return 'WebGL unavailable';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const renderer = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      if (typeof renderer === 'string' && renderer.trim()) {
        return renderer.trim();
      }
    }
    const fallback = gl.getParameter(gl.RENDERER);
    return typeof fallback === 'string' && fallback ? fallback : 'Standard GPU';
  } catch {
    return 'Standard GPU';
  }
}

export async function collectHardwareSnapshot(
  currentState: Pick<DeviceHardwareSnapshot, 'flashlightOn' | 'volumePercent' | 'notificationsPaused'>,
): Promise<DeviceHardwareSnapshot> {
  const nav = typeof navigator !== 'undefined'
    ? (navigator as Navigator & {
        deviceMemory?: number;
        getBattery?: () => Promise<{ level: number; charging: boolean }>;
        usb?: { getDevices?: () => Promise<Array<{ productName?: string }>> };
      })
    : null;

  let nativeData: Partial<DeviceHardwareSnapshot> | null = null;
  if (typeof window !== 'undefined' && window.JarvisNative?.getDeviceHardwareSnapshot) {
    try {
      nativeData = JSON.parse(window.JarvisNative.getDeviceHardwareSnapshot()) as Partial<DeviceHardwareSnapshot>;
    } catch {
      nativeData = null;
    }
  }

  let serverHw: {
    platform?: string;
    cpuModel?: string;
    cpuCores?: number;
    loadAvg1m?: number;
    cpuTempC?: number | null;
    ramTotalMb?: number;
    ramFreeMb?: number;
    storageTotalGb?: number | null;
    storageFreeGb?: number | null;
    networkInterfaces?: Array<{ name: string; address: string }>;
  } | null = null;

  if (!isNativeAndroid()) {
    try {
      const res = await fetch(resolveApiUrl('/api/jarvis/hardware'));
      if (res.ok) {
        serverHw = await res.json();
      }
    } catch {
      // Offline or static build
    }
  }

  let batteryLevel = nativeData?.batteryLevel ?? null;
  let batteryCharging = nativeData?.batteryCharging ?? false;
  if (batteryLevel === null && nav && typeof nav.getBattery === 'function') {
    try {
      const bat = await nav.getBattery();
      batteryLevel = Math.round(bat.level * 100);
      batteryCharging = bat.charging;
    } catch {
      // Unavailable
    }
  }

  let storageTotalGb = nativeData?.storageTotalGb ?? serverHw?.storageTotalGb ?? null;
  let storageFreeGb = nativeData?.storageFreeGb ?? serverHw?.storageFreeGb ?? null;
  if (storageTotalGb === null && nav?.storage?.estimate) {
    try {
      const est = await nav.storage.estimate();
      if (est.quota) {
        const quotaGb = Number((est.quota / (1024 * 1024 * 1024)).toFixed(1));
        const usedGb = Number(((est.usage ?? 0) / (1024 * 1024 * 1024)).toFixed(1));
        storageTotalGb = quotaGb;
        storageFreeGb = Number(Math.max(0, quotaGb - usedGb).toFixed(1));
      }
    } catch {
      // Unavailable
    }
  }

  let camerasCount = 0;
  let microphonesCount = 0;
  if (nav?.mediaDevices?.enumerateDevices) {
    try {
      const devices = await nav.mediaDevices.enumerateDevices();
      camerasCount = devices.filter((d) => d.kind === 'videoinput').length;
      microphonesCount = devices.filter((d) => d.kind === 'audioinput').length;
    } catch {
      // Unavailable
    }
  }

  let usbDevices: string[] = [];
  if (nav?.usb?.getDevices) {
    try {
      const devs = await nav.usb.getDevices();
      usbDevices = devs.map((d) => d.productName || 'USB Peripheral');
    } catch {
      // Unavailable
    }
  }

  return {
    platform: nativeData?.platform || serverHw?.platform || (nav?.platform ?? 'Web Runtime'),
    cpuModel: nativeData?.cpuModel || serverHw?.cpuModel || 'Host CPU',
    cpuCores: nativeData?.cpuCores || serverHw?.cpuCores || nav?.hardwareConcurrency || 4,
    cpuUsageLabel:
      typeof serverHw?.loadAvg1m === 'number'
        ? `Load ${serverHw.loadAvg1m} (1m)`
        : `${nativeData?.cpuCores || nav?.hardwareConcurrency || 4} active cores`,
    gpuRenderer: detectWebGlRenderer(),
    ramTotalMb:
      nativeData?.ramTotalMb ??
      serverHw?.ramTotalMb ??
      (nav?.deviceMemory ? nav.deviceMemory * 1024 : null),
    ramFreeMb: nativeData?.ramFreeMb ?? serverHw?.ramFreeMb ?? null,
    storageTotalGb,
    storageFreeGb,
    storageHealthLabel: storageFreeGb !== null && storageFreeGb < 2 ? 'Low Space Warning' : 'Healthy',
    batteryLevel,
    batteryCharging,
    batteryTempC: nativeData?.batteryTempC ?? null,
    cpuTempC: nativeData?.cpuTempC ?? serverHw?.cpuTempC ?? null,
    camerasCount,
    microphonesCount,
    usbDevices,
    bluetoothEnabled: nativeData?.bluetoothEnabled ?? null,
    bluetoothDevices: nativeData?.bluetoothDevices ?? [],
    wifiEnabled: nativeData?.wifiEnabled ?? (typeof navigator !== 'undefined' ? navigator.onLine : null),
    wifiSsid: nativeData?.wifiSsid ?? null,
    wifiSignalDbm: nativeData?.wifiSignalDbm ?? null,
    hotspotEnabled: nativeData?.hotspotEnabled ?? null,
    networkInterfaces: nativeData?.networkInterfaces ?? serverHw?.networkInterfaces ?? [],
    flashlightOn: currentState.flashlightOn,
    volumePercent: nativeData?.volumePercent ?? currentState.volumePercent,
    brightnessPercent: nativeData?.brightnessPercent ?? 80,
    notificationsPaused: currentState.notificationsPaused,
  };
}
