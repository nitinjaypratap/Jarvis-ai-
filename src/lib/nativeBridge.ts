import type {
  ContactMatch,
  ContactPhoneEntry,
  DeviceHardwareSnapshot,
  JarvisNotification,
} from '../types/jarvis';
import { resolveApiUrl } from './api';
import {
  computeEffectiveVoiceAudioParams,
  getVoiceMoodPreset,
  loadVoiceTtsConfig,
  selectBestVoiceForPersona,
  type VoiceMoodId,
} from '../utils/voicePersona';
import { loadUnifiedVoiceProfile } from '../utils/v4Experience';
import { speakViaLocalXtts, stopLocalXttsAudio } from './localVoiceServer';

interface JarvisNativeInterface {
  isNativeAndroid?: () => boolean;
  isAccessibilityAutoSendEnabled?: () => boolean;
  getAccessibilityServiceStatus?: () => string;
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
  replyToWhatsAppNotification?: (notificationKey: string, replyText: string) => string;
  syncWhatsAppContacts?: () => string;
  setExcludedChats?: (sendersJson: string, idsJson: string) => void;
  getExcludedChatSenders?: () => string;
  getExcludedChatIds?: () => string;
  speak?: (text: string) => void;
  speakWithParams?: (text: string, pitch: number, rate: number) => void;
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
  getActiveTargetPackage?: () => string;
  executeAppAction?: (jsonPayload: string) => string;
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
  getQuantumCapabilities?: () => string;
  getQuantumCameraIntrinsics?: (cameraId: string) => string;
  getQuantumAvailableSensors?: () => string;
  startQuantumSensorStream?: (optionsJson: string) => string;
  stopQuantumSensorStream?: () => string;
  getGalleryPermissionStatus?: () => string;
  requestGalleryPermissions?: () => boolean;
  openNativePhotoPicker?: (maxItems: number, mediaFilter: string) => boolean;
  queryDeviceGallery?: (requestId: string, optionsJson: string) => boolean;
  loadGalleryThumbnail?: (requestId: string, contentUri: string, sizePx: number) => boolean;
  readGalleryImageDataUrl?: (requestId: string, contentUri: string, maxEdgePx: number) => boolean;
  isDeviceLocked?: () => boolean;
  saveFriendModeState?: (json: string) => void;
  loadFriendModeState?: () => string | null;
  saveFriendModeGreetings?: (json: string) => void;
  loadFriendModeGreetings?: () => string | null;
  scheduleFriendModeOneShotAlarm?: (id: string, label: string, triggerAtMs: number, payloadJson: string) => string;
  cancelFriendModeOneShotAlarm?: (id: string) => string;
  getNewYear2027MillisAsiaKolkata?: () => number;
  setFriendModeEmergencyStop?: (active: boolean, reason: string) => void;
  isFriendModeEmergencyStopActive?: () => boolean;
  saveFriendModeRuntimeSnapshot?: (json: string) => void;
  loadFriendModeRuntimeSnapshot?: () => string | null;
  getPendingGreetingRequests?: () => string;
  markPendingGreetingRequestStatus?: (requestId: string, status: string) => void;
  getPendingIncomingEvents?: () => string;
  markPendingIncomingEventStatus?: (eventId: string, status: string, reason: string) => void;
  hasActiveQuickReply?: (notificationKey: string) => boolean;
  getFriendModeCapabilities?: () => string;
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

export interface AccessibilityServiceStatus {
  enabledInSettings: boolean;
  connected: boolean;
}

export function getAccessibilityServiceStatus(): AccessibilityServiceStatus {
  if (typeof window === 'undefined') {
    return { enabledInSettings: false, connected: false };
  }
  if (window.JarvisNative && typeof window.JarvisNative.getAccessibilityServiceStatus === 'function') {
    try {
      const raw = window.JarvisNative.getAccessibilityServiceStatus();
      const parsed = JSON.parse(raw) as { enabledInSettings?: boolean; connected?: boolean };
      return {
        enabledInSettings: Boolean(parsed.enabledInSettings),
        connected: Boolean(parsed.connected),
      };
    } catch {
      // Fall through to legacy single-boolean check
    }
  }
  const enabled = isAccessibilityAutoSendEnabled();
  return { enabledInSettings: enabled, connected: enabled };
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

export type VoiceSourceBadgeLabel =
  | 'Local XTTSv2 Cloned'
  | 'Android TTS (Preset Applied)'
  | 'Browser Speech';

export function hasNativeAndroidTts(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.JarvisNative &&
      (typeof window.JarvisNative.speakWithParams === 'function' ||
        typeof window.JarvisNative.speak === 'function'),
  );
}

export function resolveActiveVoiceSourceBadge(params: {
  localXttsConnected: boolean;
  hasActiveClonedVoice: boolean;
  hasNativeAndroidTts: boolean;
}): VoiceSourceBadgeLabel {
  if (params.localXttsConnected && params.hasActiveClonedVoice) {
    return 'Local XTTSv2 Cloned';
  }
  if (params.hasNativeAndroidTts) {
    return 'Android TTS (Preset Applied)';
  }
  return 'Browser Speech';
}

export function computeXttsTemperatureFromPreset(params: {
  warmth?: number;
  expressiveness?: number;
}): number {
  const warmth =
    typeof params.warmth === 'number' && Number.isFinite(params.warmth)
      ? Math.max(0, Math.min(1, params.warmth))
      : 0.7;
  const expressiveness =
    typeof params.expressiveness === 'number' && Number.isFinite(params.expressiveness)
      ? Math.max(0.2, Math.min(1, params.expressiveness))
      : 0.72;
  const temp = 0.55 + (expressiveness - 0.5) * 0.65 + (warmth - 0.5) * 0.15;
  return Number(Math.max(0.15, Math.min(1.15, temp)).toFixed(2));
}

function dispatchVoiceSource(source: VoiceSourceBadgeLabel): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('jarvis-voice-source', { detail: { source } }));
  } catch {
    // Ignore dispatch errors in restricted environments
  }
}

export function speakNativeOrWeb(
  text: string,
  enabled: boolean,
  moodOverride?: VoiceMoodId,
  options?: {
    onDone?: () => void;
    overrideParams?: {
      pitch?: number;
      rate?: number;
      volume?: number;
      warmth?: number;
      expressiveness?: number;
      voiceName?: string;
      localVoiceId?: string;
      skipLocalXtts?: boolean;
    };
  },
): void {
  if (!enabled || typeof window === 'undefined' || !text.trim()) {
    options?.onDone?.();
    return;
  }
  const cfg = loadVoiceTtsConfig();
  const activePreset = getVoiceMoodPreset(moodOverride || cfg.personaId);
  const usingActivePersonaCfg = !moodOverride || moodOverride === cfg.personaId;
  const ov = options?.overrideParams;

  let doneCalled = false;
  const finish = () => {
    if (doneCalled) return;
    doneCalled = true;
    dispatchTtsState(false);
    options?.onDone?.();
  };

  const basePitch = ov?.pitch ?? (usingActivePersonaCfg ? cfg.pitch : activePreset.pitch);
  const baseRate = ov?.rate ?? (usingActivePersonaCfg ? cfg.rate : activePreset.rate);
  const baseVolume = ov?.volume ?? (usingActivePersonaCfg ? cfg.volume : activePreset.volume);
  const effectiveWarmth = ov?.warmth ?? (usingActivePersonaCfg ? cfg.warmth : undefined);
  const effectiveExpressiveness =
    ov?.expressiveness ?? (usingActivePersonaCfg ? cfg.expressiveness : undefined);
  const effectiveAudio = computeEffectiveVoiceAudioParams({
    pitch: basePitch,
    rate: baseRate,
    volume: baseVolume,
    warmth: effectiveWarmth,
    expressiveness: effectiveExpressiveness,
  });

  const speakFallback = () => {
    if (
      window.JarvisNative &&
      typeof window.JarvisNative.speakWithParams === 'function'
    ) {
      try {
        dispatchVoiceSource('Android TTS (Preset Applied)');
        dispatchTtsState(true);
        window.JarvisNative.speakWithParams(
          text,
          effectiveAudio.pitch,
          effectiveAudio.rate,
        );
        const estMs = Math.min(9000, Math.max(1200, Math.round((text.length * 60) / Math.max(0.5, effectiveAudio.rate))));
        setTimeout(finish, estMs);
        return;
      } catch {
        dispatchTtsState(false);
        // Fall through to legacy speak or Web SpeechSynthesis
      }
    }

    if (window.JarvisNative && typeof window.JarvisNative.speak === 'function') {
      try {
        dispatchVoiceSource('Android TTS (Preset Applied)');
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
        stopLocalXttsAudio();
        const utterance = new SpeechSynthesisUtterance(text);
        const voices = window.speechSynthesis.getVoices();
        const preferredName = ov?.voiceName ?? (usingActivePersonaCfg ? cfg.voiceName : '');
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
        utterance.rate = effectiveAudio.rate;
        utterance.pitch = effectiveAudio.pitch;
        utterance.volume = effectiveAudio.volume;
        const safetyTimer = setTimeout(
          finish,
          Math.min(12000, Math.max(2000, text.length * 85)),
        );
        utterance.onstart = () => {
          dispatchVoiceSource('Browser Speech');
          dispatchTtsState(true);
        };
        utterance.onend = () => {
          clearTimeout(safetyTimer);
          finish();
        };
        utterance.onerror = () => {
          clearTimeout(safetyTimer);
          finish();
        };
        dispatchVoiceSource('Browser Speech');
        dispatchTtsState(true);
        window.speechSynthesis.speak(utterance);
        return;
      } catch {
        finish();
        return;
      }
    }
    finish();
  };

  // Route through local XTTSv2 server first when a cloned voice is active
  const unified = !ov?.skipLocalXtts ? loadUnifiedVoiceProfile() : null;
  const xttsVoiceId =
    ov?.localVoiceId ||
    (!ov?.skipLocalXtts && unified?.ttsEngine === 'local_neural' ? unified.localVoiceId : undefined);

  if (xttsVoiceId) {
    const xttsTemp = computeXttsTemperatureFromPreset({
      warmth: effectiveWarmth,
      expressiveness: effectiveExpressiveness,
    });
    void speakViaLocalXtts({
      text,
      voiceId: xttsVoiceId,
      language: activePreset.langHint,
      speed: effectiveAudio.rate,
      temperature: xttsTemp,
      onStart: () => {
        dispatchVoiceSource('Local XTTSv2 Cloned');
        dispatchTtsState(true);
      },
      onEnd: finish,
    }).then((res) => {
      if (!res.ok) {
        speakFallback();
      }
    });
    return;
  }

  speakFallback();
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

export function isNativeDeviceLocked(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.isDeviceLocked === 'function') {
    try {
      return Boolean(window.JarvisNative.isDeviceLocked());
    } catch {
      return false;
    }
  }
  return false;
}

export function canScheduleExactAlarmsNative(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.canScheduleExactAlarms === 'function') {
    try {
      return Boolean(window.JarvisNative.canScheduleExactAlarms());
    } catch {
      return false;
    }
  }
  return false;
}

export function saveFriendModeStateNative(json: string): void {
  if (typeof window === 'undefined') return;
  if (window.JarvisNative && typeof window.JarvisNative.saveFriendModeState === 'function') {
    try {
      window.JarvisNative.saveFriendModeState(json);
    } catch {
      // Ignore native bridge error
    }
  }
}

export function loadFriendModeStateNative(): string | null {
  if (typeof window === 'undefined') return null;
  if (window.JarvisNative && typeof window.JarvisNative.loadFriendModeState === 'function') {
    try {
      const value = window.JarvisNative.loadFriendModeState();
      return typeof value === 'string' && value.length > 0 ? value : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function saveFriendModeGreetingsNative(json: string): void {
  if (typeof window === 'undefined') return;
  if (window.JarvisNative && typeof window.JarvisNative.saveFriendModeGreetings === 'function') {
    try {
      window.JarvisNative.saveFriendModeGreetings(json);
    } catch {
      // Ignore native bridge error
    }
  }
}

export function loadFriendModeGreetingsNative(): string | null {
  if (typeof window === 'undefined') return null;
  if (window.JarvisNative && typeof window.JarvisNative.loadFriendModeGreetings === 'function') {
    try {
      const value = window.JarvisNative.loadFriendModeGreetings();
      return typeof value === 'string' && value.length > 0 ? value : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function scheduleFriendModeNativeOneShotAlarm(
  id: string,
  label: string,
  triggerAtMs: number,
  payloadJson: string,
): { ok: boolean; scheduled: boolean; reason: string } {
  if (typeof window === 'undefined') {
    return { ok: false, scheduled: false, reason: 'Native Android bridge unavailable in browser preview.' };
  }
  if (window.JarvisNative && typeof window.JarvisNative.scheduleFriendModeOneShotAlarm === 'function') {
    try {
      const raw = window.JarvisNative.scheduleFriendModeOneShotAlarm(id, label, triggerAtMs, payloadJson);
      const parsed = JSON.parse(raw) as { ok?: boolean; scheduled?: boolean; reason?: string };
      return {
        ok: Boolean(parsed.ok),
        scheduled: Boolean(parsed.scheduled),
        reason: parsed.reason || (parsed.scheduled ? 'Exact Android alarm scheduled.' : 'Alarm was not scheduled.'),
      };
    } catch (err) {
      return {
        ok: false,
        scheduled: false,
        reason: err instanceof Error ? err.message : 'Failed to invoke Android exact alarm bridge.',
      };
    }
  }
  return {
    ok: false,
    scheduled: false,
    reason: 'Android exact one-shot alarm bridge is unavailable in this runtime (web preview).',
  };
}

export function cancelFriendModeNativeOneShotAlarm(id: string): { ok: boolean; reason: string } {
  if (typeof window === 'undefined') {
    return { ok: false, reason: 'Native Android bridge unavailable in browser preview.' };
  }
  if (window.JarvisNative && typeof window.JarvisNative.cancelFriendModeOneShotAlarm === 'function') {
    try {
      const raw = window.JarvisNative.cancelFriendModeOneShotAlarm(id);
      const parsed = JSON.parse(raw) as { ok?: boolean; reason?: string };
      return { ok: Boolean(parsed.ok), reason: parsed.reason || 'Alarm cancelled.' };
    } catch (err) {
      return {
        ok: false,
        reason: err instanceof Error ? err.message : 'Failed to cancel Android one-shot alarm.',
      };
    }
  }
  return { ok: false, reason: 'Android exact one-shot alarm bridge is unavailable in this runtime.' };
}

export interface NativeFriendModeCapabilitySnapshot {
  readonly whatsappInstalled: boolean;
  readonly notificationAccessEnabled: boolean;
  readonly accessibilityEnabled: boolean;
  readonly deviceLocked: boolean;
  readonly exactAlarmPermitted: boolean;
  readonly emergencyStopActive: boolean;
}

export function getFriendModeCapabilitiesNative(): NativeFriendModeCapabilitySnapshot | null {
  if (typeof window === 'undefined') return null;
  if (window.JarvisNative && typeof window.JarvisNative.getFriendModeCapabilities === 'function') {
    try {
      const raw = window.JarvisNative.getFriendModeCapabilities();
      const parsed = JSON.parse(raw) as Partial<NativeFriendModeCapabilitySnapshot>;
      return {
        whatsappInstalled: Boolean(parsed.whatsappInstalled),
        notificationAccessEnabled: Boolean(parsed.notificationAccessEnabled),
        accessibilityEnabled: Boolean(parsed.accessibilityEnabled),
        deviceLocked: Boolean(parsed.deviceLocked),
        exactAlarmPermitted: Boolean(parsed.exactAlarmPermitted),
        emergencyStopActive: Boolean(parsed.emergencyStopActive),
      };
    } catch {
      return null;
    }
  }
  return null;
}

export function hasActiveQuickReplyNative(notificationKey: string): boolean {
  if (typeof window === 'undefined' || !notificationKey.trim()) return false;
  if (window.JarvisNative && typeof window.JarvisNative.hasActiveQuickReply === 'function') {
    try {
      return Boolean(window.JarvisNative.hasActiveQuickReply(notificationKey.trim()));
    } catch {
      return false;
    }
  }
  return false;
}

export function setFriendModeEmergencyStopNative(active: boolean, reason: string = ''): void {
  if (typeof window === 'undefined') return;
  if (window.JarvisNative && typeof window.JarvisNative.setFriendModeEmergencyStop === 'function') {
    try {
      window.JarvisNative.setFriendModeEmergencyStop(active, reason);
    } catch {
      // Ignore native bridge error
    }
  }
}

export function isFriendModeEmergencyStopActiveNative(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.JarvisNative && typeof window.JarvisNative.isFriendModeEmergencyStopActive === 'function') {
    try {
      return Boolean(window.JarvisNative.isFriendModeEmergencyStopActive());
    } catch {
      return false;
    }
  }
  return false;
}

export function saveFriendModeRuntimeSnapshotNative(json: string): void {
  if (typeof window === 'undefined') return;
  if (window.JarvisNative && typeof window.JarvisNative.saveFriendModeRuntimeSnapshot === 'function') {
    try {
      window.JarvisNative.saveFriendModeRuntimeSnapshot(json);
    } catch {
      // Ignore native bridge error
    }
  }
}

export function loadFriendModeRuntimeSnapshotNative(): string | null {
  if (typeof window === 'undefined') return null;
  if (window.JarvisNative && typeof window.JarvisNative.loadFriendModeRuntimeSnapshot === 'function') {
    try {
      const raw = window.JarvisNative.loadFriendModeRuntimeSnapshot();
      return typeof raw === 'string' && raw.length > 0 ? raw : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function getPendingGreetingRequestsNative(): string {
  if (typeof window === 'undefined') return '[]';
  if (window.JarvisNative && typeof window.JarvisNative.getPendingGreetingRequests === 'function') {
    try {
      return window.JarvisNative.getPendingGreetingRequests() || '[]';
    } catch {
      return '[]';
    }
  }
  return '[]';
}

export function markPendingGreetingRequestStatusNative(requestId: string, status: string): void {
  if (typeof window === 'undefined' || !requestId) return;
  if (window.JarvisNative && typeof window.JarvisNative.markPendingGreetingRequestStatus === 'function') {
    try {
      window.JarvisNative.markPendingGreetingRequestStatus(requestId, status);
    } catch {
      // Ignore native bridge error
    }
  }
}

export function getPendingIncomingEventsNative(): string {
  if (typeof window === 'undefined') return '[]';
  if (window.JarvisNative && typeof window.JarvisNative.getPendingIncomingEvents === 'function') {
    try {
      return window.JarvisNative.getPendingIncomingEvents() || '[]';
    } catch {
      return '[]';
    }
  }
  return '[]';
}

export function markPendingIncomingEventStatusNative(eventId: string, status: string, reason: string = ''): void {
  if (typeof window === 'undefined' || !eventId) return;
  if (window.JarvisNative && typeof window.JarvisNative.markPendingIncomingEventStatus === 'function') {
    try {
      window.JarvisNative.markPendingIncomingEventStatus(eventId, status, reason);
    } catch {
      // Ignore native bridge error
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

export function replyToNativeWhatsAppNotification(
  notificationKey: string,
  replyText: string,
): string | null {
  if (typeof window === 'undefined' || !window.JarvisNative?.replyToWhatsAppNotification) {
    return null;
  }
  try {
    const res = window.JarvisNative.replyToWhatsAppNotification(notificationKey, replyText);
    return typeof res === 'string' ? res : null;
  } catch {
    return JSON.stringify({
      ok: false,
      action: 'remote_input_reply',
      mode: 'error',
      message: 'Failed to invoke native notification quick reply.',
    });
  }
}

export function syncNativeWhatsAppContacts(): string | null {
  if (typeof window === 'undefined' || !window.JarvisNative?.syncWhatsAppContacts) {
    return null;
  }
  try {
    const res = window.JarvisNative.syncWhatsAppContacts();
    return typeof res === 'string' ? res : null;
  } catch {
    return JSON.stringify({
      ok: false,
      action: 'sync_contacts',
      mode: 'error',
      message: 'Failed to invoke native ContactsContract sync.',
      contacts: [],
    });
  }
}

export function syncExcludedChatsToNative(senders: string[], chatIds: string[]): void {
  if (typeof window === 'undefined') return;
  if (window.JarvisNative && typeof window.JarvisNative.setExcludedChats === 'function') {
    try {
      window.JarvisNative.setExcludedChats(JSON.stringify(senders), JSON.stringify(chatIds));
    } catch {
      // Ignore native sync errors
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

// =====================================================================
// PHASE 03: JARVIS QUANTUM NATIVE HARDWARE, CAMERA2 & SENSOR BRIDGE
// =====================================================================

export type QuantumSupportState =
  | 'supported'
  | 'unsupported'
  | 'requires_installation'
  | 'permission_denied'
  | 'unavailable'
  | 'error';

export type QuantumArCoreInstallStatus =
  | 'installed'
  | 'not_installed'
  | 'update_required'
  | 'unsupported'
  | 'unknown'
  | 'error';

export type QuantumSensorType =
  | 'gyroscope'
  | 'rotationVector'
  | 'accelerometer'
  | 'linearAcceleration';

export type QuantumCameraHardwareLevel =
  | 'legacy'
  | 'limited'
  | 'full'
  | 'level_3'
  | 'external'
  | 'unavailable';

export interface QuantumSensorInfo {
  readonly available: boolean;
  readonly status: QuantumSupportState;
  readonly name?: string;
  readonly vendor?: string;
  readonly resolution?: number;
  readonly maximumRange?: number;
  readonly minDelayUs?: number;
  readonly maxDelayUs?: number;
  readonly powerMa?: number;
  readonly units: string;
  readonly includesGravity: boolean;
  readonly note?: string;
}

export interface QuantumAvailableSensorsMap {
  readonly gyroscope: QuantumSensorInfo;
  readonly rotationVector: QuantumSensorInfo;
  readonly accelerometer: QuantumSensorInfo;
  readonly linearAcceleration: QuantumSensorInfo;
}

export interface QuantumAvailableSensorsResponse {
  readonly ok: boolean;
  readonly status: QuantumSupportState;
  readonly coordinateSystem: string;
  readonly streaming: boolean;
  readonly sensors: QuantumAvailableSensorsMap;
  readonly error?: string;
}

export interface QuantumSamplingOptions {
  readonly minIntervalMs: number;
  readonly maxIntervalMs: number;
  readonly defaultIntervalMs: number;
  readonly highSamplingRatePermissionRequired: boolean;
  readonly supportedDelays: readonly string[];
}

export interface QuantumHardwareCapabilities {
  readonly ok: boolean;
  readonly platform: 'android' | 'web';
  readonly androidSdk: number | null;
  readonly deviceManufacturer: string | null;
  readonly deviceModel: string | null;
  readonly camera2Status: QuantumSupportState;
  readonly availableCameraIds: readonly string[];
  readonly primaryBackCameraId: string | null;
  readonly cameraHardwareLevel: QuantumCameraHardwareLevel;
  readonly arCoreAvailability: QuantumSupportState;
  readonly arCoreInstallStatus: QuantumArCoreInstallStatus;
  readonly arCoreRawAvailability: string;
  readonly depthApiStatus: QuantumSupportState;
  readonly rawDepthApiStatus: QuantumSupportState;
  /** Always false in Phase 03: capability probe never activates an AR session. */
  readonly depthApiActive: boolean;
  readonly depthApiNote?: string;
  readonly availableSensors: QuantumAvailableSensorsMap;
  readonly samplingOptions: QuantumSamplingOptions | null;
  readonly error?: string;
}

export interface QuantumRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

export interface QuantumSize {
  readonly width: number;
  readonly height: number;
}

export interface QuantumPhysicalSizeMm {
  readonly widthMm: number;
  readonly heightMm: number;
}

export interface QuantumZoomRange {
  readonly min: number;
  readonly max: number;
}

export interface QuantumCameraIntrinsicsResponse {
  readonly ok: boolean;
  readonly status: QuantumSupportState;
  readonly cameraId: string | null;
  readonly lensFacing: 'back' | 'front' | 'external' | 'unknown';
  readonly sensorOrientationDeg: number | null;
  readonly hardwareLevel: QuantumCameraHardwareLevel;
  readonly focalLengthMm: number | null;
  readonly availableFocalLengthsMm: readonly number[];
  readonly availableApertures: readonly number[] | null;
  readonly maxDigitalZoom: number | null;
  readonly zoomRatioRange: QuantumZoomRange | null;
  readonly activeArraySize: QuantumRect | null;
  readonly pixelArraySize: QuantumSize | null;
  readonly physicalSizeMm: QuantumPhysicalSizeMm | null;
  readonly intrinsicCalibrationStatus: 'supported' | 'unavailable';
  readonly intrinsicCalibration: readonly number[] | null;
  readonly intrinsicCalibrationMatrix: readonly (readonly number[])[] | null;
  readonly lensDistortionStatus: 'supported' | 'unavailable';
  readonly lensDistortionSource: string;
  readonly lensDistortion: readonly number[] | null;
  readonly coordinateSystemNote?: string;
  readonly error?: string;
}

export interface QuantumSensorEvent {
  readonly sensor: QuantumSensorType;
  readonly timestampNs: number;
  readonly timestampNsExact: string;
  readonly values: readonly number[];
  readonly accuracy: number;
  readonly accuracyLabel: 'unreliable' | 'low' | 'medium' | 'high' | 'unknown';
  readonly units: string;
  readonly includesGravity: boolean;
  readonly coordinateSystem: string;
  readonly actualIntervalMs: number;
  readonly samplingPeriodUs: number;
}

export interface QuantumSensorStreamOptions {
  readonly intervalMs?: number;
  readonly sensors?: readonly QuantumSensorType[];
}

export interface QuantumSensorStreamResult {
  readonly ok: boolean;
  readonly streaming: boolean;
  readonly status?: QuantumSupportState;
  readonly registeredSensors: readonly QuantumSensorType[];
  readonly unavailableSensors: readonly string[];
  readonly actualIntervalMs: number | null;
  readonly samplingPeriodUs: number | null;
  readonly coordinateSystem?: string;
  readonly error?: string;
}

const VALID_SUPPORT_STATES: readonly QuantumSupportState[] = [
  'supported',
  'unsupported',
  'requires_installation',
  'permission_denied',
  'unavailable',
  'error',
];

const VALID_INSTALL_STATUSES: readonly QuantumArCoreInstallStatus[] = [
  'installed',
  'not_installed',
  'update_required',
  'unsupported',
  'unknown',
  'error',
];

const VALID_HARDWARE_LEVELS: readonly QuantumCameraHardwareLevel[] = [
  'legacy',
  'limited',
  'full',
  'level_3',
  'external',
  'unavailable',
];

const VALID_SENSOR_TYPES: readonly QuantumSensorType[] = [
  'gyroscope',
  'rotationVector',
  'accelerometer',
  'linearAcceleration',
];

const VALID_ACCURACY_LABELS: readonly QuantumSensorEvent['accuracyLabel'][] = [
  'unreliable',
  'low',
  'medium',
  'high',
  'unknown',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asSupportState(value: unknown, fallback: QuantumSupportState = 'unavailable'): QuantumSupportState {
  return typeof value === 'string' && (VALID_SUPPORT_STATES as readonly string[]).includes(value)
    ? (value as QuantumSupportState)
    : fallback;
}

function asInstallStatus(value: unknown, fallback: QuantumArCoreInstallStatus = 'unknown'): QuantumArCoreInstallStatus {
  return typeof value === 'string' && (VALID_INSTALL_STATUSES as readonly string[]).includes(value)
    ? (value as QuantumArCoreInstallStatus)
    : fallback;
}

function asHardwareLevel(value: unknown): QuantumCameraHardwareLevel {
  return typeof value === 'string' && (VALID_HARDWARE_LEVELS as readonly string[]).includes(value)
    ? (value as QuantumCameraHardwareLevel)
    : 'unavailable';
}

function asFiniteNumberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asStringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asFiniteNumberArray(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const out: number[] = [];
  for (const item of value) {
    if (typeof item !== 'number' || !Number.isFinite(item)) return null;
    out.push(item);
  }
  return out;
}

function buildUnavailableSensorInfo(units: string, includesGravity: boolean, status: QuantumSupportState = 'unavailable'): QuantumSensorInfo {
  return {
    available: false,
    status,
    units,
    includesGravity,
  };
}

function buildUnavailableSensorsMap(status: QuantumSupportState = 'unavailable'): QuantumAvailableSensorsMap {
  return {
    gyroscope: buildUnavailableSensorInfo('rad/s', false, status),
    rotationVector: buildUnavailableSensorInfo('unitless_quaternion', false, status),
    accelerometer: buildUnavailableSensorInfo('m/s^2', true, status),
    linearAcceleration: buildUnavailableSensorInfo('m/s^2', false, status),
  };
}

function parseSensorInfo(raw: unknown, defaultUnits: string, defaultIncludesGravity: boolean): QuantumSensorInfo {
  if (!isRecord(raw)) {
    return buildUnavailableSensorInfo(defaultUnits, defaultIncludesGravity, 'unavailable');
  }
  const available = Boolean(raw.available);
  const status = asSupportState(raw.status, available ? 'supported' : 'unsupported');
  return {
    available,
    status,
    name: typeof raw.name === 'string' ? raw.name : undefined,
    vendor: typeof raw.vendor === 'string' ? raw.vendor : undefined,
    resolution: asFiniteNumberOrNull(raw.resolution) ?? undefined,
    maximumRange: asFiniteNumberOrNull(raw.maximumRange) ?? undefined,
    minDelayUs: asFiniteNumberOrNull(raw.minDelayUs) ?? undefined,
    maxDelayUs: asFiniteNumberOrNull(raw.maxDelayUs) ?? undefined,
    powerMa: asFiniteNumberOrNull(raw.powerMa) ?? undefined,
    units: typeof raw.units === 'string' ? raw.units : defaultUnits,
    includesGravity: typeof raw.includesGravity === 'boolean' ? raw.includesGravity : defaultIncludesGravity,
    note: typeof raw.note === 'string' ? raw.note : undefined,
  };
}

function parseSensorsMap(raw: unknown): QuantumAvailableSensorsMap {
  if (!isRecord(raw)) return buildUnavailableSensorsMap('unavailable');
  return {
    gyroscope: parseSensorInfo(raw.gyroscope, 'rad/s', false),
    rotationVector: parseSensorInfo(raw.rotationVector, 'unitless_quaternion', false),
    accelerometer: parseSensorInfo(raw.accelerometer, 'm/s^2', true),
    linearAcceleration: parseSensorInfo(raw.linearAcceleration, 'm/s^2', false),
  };
}

function safeJsonParse(raw: string): unknown | null {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

export function createUnavailableQuantumCapabilities(error = 'Native Android hardware bridge is unavailable in web mode.'): QuantumHardwareCapabilities {
  return {
    ok: false,
    platform: 'web',
    androidSdk: null,
    deviceManufacturer: null,
    deviceModel: null,
    camera2Status: 'unavailable',
    availableCameraIds: [],
    primaryBackCameraId: null,
    cameraHardwareLevel: 'unavailable',
    arCoreAvailability: 'unavailable',
    arCoreInstallStatus: 'unknown',
    arCoreRawAvailability: 'UNAVAILABLE_WEB_MODE',
    depthApiStatus: 'unavailable',
    rawDepthApiStatus: 'unavailable',
    depthApiActive: false,
    availableSensors: buildUnavailableSensorsMap('unavailable'),
    samplingOptions: null,
    error,
  };
}

export function parseQuantumCapabilitiesResponse(raw: string): QuantumHardwareCapabilities {
  const parsed = safeJsonParse(raw);
  if (!isRecord(parsed)) {
    return {
      ...createUnavailableQuantumCapabilities('Malformed native Quantum capabilities response.'),
      platform: 'android',
      arCoreAvailability: 'error',
      arCoreInstallStatus: 'error',
      camera2Status: 'error',
      depthApiStatus: 'error',
      rawDepthApiStatus: 'error',
    };
  }
  if (parsed.ok === false && typeof parsed.error === 'string' && !('arCoreAvailability' in parsed)) {
    return {
      ...createUnavailableQuantumCapabilities(parsed.error),
      platform: 'android',
      camera2Status: asSupportState(parsed.status, 'error'),
      arCoreAvailability: asSupportState(parsed.status, 'error'),
      depthApiStatus: asSupportState(parsed.status, 'error'),
      rawDepthApiStatus: asSupportState(parsed.status, 'error'),
    };
  }

  const samplingRaw = isRecord(parsed.samplingOptions) ? parsed.samplingOptions : null;
  const samplingOptions: QuantumSamplingOptions | null = samplingRaw
    ? {
        minIntervalMs: asFiniteNumberOrNull(samplingRaw.minIntervalMs) ?? 10,
        maxIntervalMs: asFiniteNumberOrNull(samplingRaw.maxIntervalMs) ?? 1000,
        defaultIntervalMs: asFiniteNumberOrNull(samplingRaw.defaultIntervalMs) ?? 50,
        highSamplingRatePermissionRequired: Boolean(samplingRaw.highSamplingRatePermissionRequired),
        supportedDelays: Array.isArray(samplingRaw.supportedDelays)
          ? samplingRaw.supportedDelays.filter((x): x is string => typeof x === 'string')
          : [],
      }
    : null;

  return {
    ok: parsed.ok !== false,
    platform: 'android',
    androidSdk: asFiniteNumberOrNull(parsed.androidSdk),
    deviceManufacturer: asStringOrNull(parsed.deviceManufacturer),
    deviceModel: asStringOrNull(parsed.deviceModel),
    camera2Status: asSupportState(parsed.camera2Status, 'unavailable'),
    availableCameraIds: Array.isArray(parsed.availableCameraIds)
      ? parsed.availableCameraIds.filter((x): x is string => typeof x === 'string')
      : [],
    primaryBackCameraId: asStringOrNull(parsed.primaryBackCameraId),
    cameraHardwareLevel: asHardwareLevel(parsed.cameraHardwareLevel),
    arCoreAvailability: asSupportState(parsed.arCoreAvailability, 'unavailable'),
    arCoreInstallStatus: asInstallStatus(parsed.arCoreInstallStatus, 'unknown'),
    arCoreRawAvailability:
      typeof parsed.arCoreRawAvailability === 'string' ? parsed.arCoreRawAvailability : 'UNKNOWN_ERROR',
    depthApiStatus: asSupportState(parsed.depthApiStatus, 'unavailable'),
    rawDepthApiStatus: asSupportState(parsed.rawDepthApiStatus, 'unavailable'),
    // Phase 03 strictly never activates a live AR session
    depthApiActive: false,
    depthApiNote: typeof parsed.depthApiNote === 'string' ? parsed.depthApiNote : undefined,
    availableSensors: parseSensorsMap(parsed.availableSensors),
    samplingOptions,
    error: typeof parsed.error === 'string' ? parsed.error : undefined,
  };
}

export function createUnavailableCameraIntrinsics(
  error = 'Native Camera2 intrinsics are unavailable in web mode.',
  status: QuantumSupportState = 'unavailable',
): QuantumCameraIntrinsicsResponse {
  return {
    ok: false,
    status,
    cameraId: null,
    lensFacing: 'unknown',
    sensorOrientationDeg: null,
    hardwareLevel: 'unavailable',
    focalLengthMm: null,
    availableFocalLengthsMm: [],
    availableApertures: null,
    maxDigitalZoom: null,
    zoomRatioRange: null,
    activeArraySize: null,
    pixelArraySize: null,
    physicalSizeMm: null,
    intrinsicCalibrationStatus: 'unavailable',
    intrinsicCalibration: null,
    intrinsicCalibrationMatrix: null,
    lensDistortionStatus: 'unavailable',
    lensDistortionSource: 'unavailable',
    lensDistortion: null,
    error,
  };
}

export function parseQuantumCameraIntrinsicsResponse(raw: string): QuantumCameraIntrinsicsResponse {
  const parsed = safeJsonParse(raw);
  if (!isRecord(parsed)) {
    return createUnavailableCameraIntrinsics('Malformed native Camera2 intrinsics response.', 'error');
  }
  if (parsed.ok === false) {
    return createUnavailableCameraIntrinsics(
      typeof parsed.error === 'string' ? parsed.error : 'Camera2 intrinsics unavailable.',
      asSupportState(parsed.status, 'unavailable'),
    );
  }

  const facingRaw = parsed.lensFacing;
  const lensFacing: QuantumCameraIntrinsicsResponse['lensFacing'] =
    facingRaw === 'back' || facingRaw === 'front' || facingRaw === 'external' ? facingRaw : 'unknown';

  const activeRaw = isRecord(parsed.activeArraySize) ? parsed.activeArraySize : null;
  const activeArraySize: QuantumRect | null =
    activeRaw &&
    asFiniteNumberOrNull(activeRaw.left) !== null &&
    asFiniteNumberOrNull(activeRaw.top) !== null &&
    asFiniteNumberOrNull(activeRaw.right) !== null &&
    asFiniteNumberOrNull(activeRaw.bottom) !== null &&
    asFiniteNumberOrNull(activeRaw.width) !== null &&
    asFiniteNumberOrNull(activeRaw.height) !== null
      ? {
          left: activeRaw.left as number,
          top: activeRaw.top as number,
          right: activeRaw.right as number,
          bottom: activeRaw.bottom as number,
          width: activeRaw.width as number,
          height: activeRaw.height as number,
        }
      : null;

  const pixelRaw = isRecord(parsed.pixelArraySize) ? parsed.pixelArraySize : null;
  const pixelArraySize: QuantumSize | null =
    pixelRaw &&
    asFiniteNumberOrNull(pixelRaw.width) !== null &&
    asFiniteNumberOrNull(pixelRaw.height) !== null
      ? { width: pixelRaw.width as number, height: pixelRaw.height as number }
      : null;

  const physRaw = isRecord(parsed.physicalSizeMm) ? parsed.physicalSizeMm : null;
  const physicalSizeMm: QuantumPhysicalSizeMm | null =
    physRaw &&
    asFiniteNumberOrNull(physRaw.widthMm) !== null &&
    asFiniteNumberOrNull(physRaw.heightMm) !== null
      ? { widthMm: physRaw.widthMm as number, heightMm: physRaw.heightMm as number }
      : null;

  const zoomRaw = isRecord(parsed.zoomRatioRange) ? parsed.zoomRatioRange : null;
  const zoomRatioRange: QuantumZoomRange | null =
    zoomRaw &&
    asFiniteNumberOrNull(zoomRaw.min) !== null &&
    asFiniteNumberOrNull(zoomRaw.max) !== null
      ? { min: zoomRaw.min as number, max: zoomRaw.max as number }
      : null;

  const intrinsicCalibration = asFiniteNumberArray(parsed.intrinsicCalibration);
  let intrinsicCalibrationMatrix: number[][] | null = null;
  if (Array.isArray(parsed.intrinsicCalibrationMatrix) && parsed.intrinsicCalibrationMatrix.length === 3) {
    const rows: number[][] = [];
    for (const r of parsed.intrinsicCalibrationMatrix) {
      const numRow = asFiniteNumberArray(r);
      if (numRow && numRow.length === 3) rows.push(numRow);
    }
    if (rows.length === 3) intrinsicCalibrationMatrix = rows;
  }

  const lensDistortion = asFiniteNumberArray(parsed.lensDistortion);

  return {
    ok: true,
    status: asSupportState(parsed.status, 'supported'),
    cameraId: asStringOrNull(parsed.cameraId),
    lensFacing,
    sensorOrientationDeg: asFiniteNumberOrNull(parsed.sensorOrientationDeg),
    hardwareLevel: asHardwareLevel(parsed.hardwareLevel),
    focalLengthMm: asFiniteNumberOrNull(parsed.focalLengthMm),
    availableFocalLengthsMm: asFiniteNumberArray(parsed.availableFocalLengthsMm) ?? [],
    availableApertures: asFiniteNumberArray(parsed.availableApertures),
    maxDigitalZoom: asFiniteNumberOrNull(parsed.maxDigitalZoom),
    zoomRatioRange,
    activeArraySize,
    pixelArraySize,
    physicalSizeMm,
    intrinsicCalibrationStatus:
      intrinsicCalibration && intrinsicCalibration.length >= 5 ? 'supported' : 'unavailable',
    intrinsicCalibration:
      intrinsicCalibration && intrinsicCalibration.length >= 5 ? intrinsicCalibration : null,
    intrinsicCalibrationMatrix:
      intrinsicCalibration && intrinsicCalibration.length >= 5 ? intrinsicCalibrationMatrix : null,
    lensDistortionStatus: lensDistortion && lensDistortion.length > 0 ? 'supported' : 'unavailable',
    lensDistortionSource:
      lensDistortion && lensDistortion.length > 0 && typeof parsed.lensDistortionSource === 'string'
        ? parsed.lensDistortionSource
        : 'unavailable',
    lensDistortion: lensDistortion && lensDistortion.length > 0 ? lensDistortion : null,
    coordinateSystemNote:
      typeof parsed.coordinateSystemNote === 'string' ? parsed.coordinateSystemNote : undefined,
  };
}

export function parseQuantumAvailableSensorsResponse(raw: string): QuantumAvailableSensorsResponse {
  const parsed = safeJsonParse(raw);
  if (!isRecord(parsed)) {
    return {
      ok: false,
      status: 'error',
      coordinateSystem: 'unknown',
      streaming: false,
      sensors: buildUnavailableSensorsMap('error'),
      error: 'Malformed native sensor availability response.',
    };
  }
  return {
    ok: parsed.ok !== false,
    status: asSupportState(parsed.status, 'unavailable'),
    coordinateSystem: typeof parsed.coordinateSystem === 'string' ? parsed.coordinateSystem : 'unknown',
    streaming: Boolean(parsed.streaming),
    sensors: parseSensorsMap(parsed.sensors),
    error: typeof parsed.error === 'string' ? parsed.error : undefined,
  };
}

export function parseQuantumSensorEvent(detail: unknown): QuantumSensorEvent | null {
  if (!isRecord(detail)) return null;
  const sensor = detail.sensor;
  if (typeof sensor !== 'string' || !(VALID_SENSOR_TYPES as readonly string[]).includes(sensor)) {
    return null;
  }
  const timestampNs = asFiniteNumberOrNull(detail.timestampNs);
  const values = asFiniteNumberArray(detail.values);
  if (timestampNs === null || !values || values.length === 0) return null;

  const accuracyLabel =
    typeof detail.accuracyLabel === 'string' &&
    (VALID_ACCURACY_LABELS as readonly string[]).includes(detail.accuracyLabel)
      ? (detail.accuracyLabel as QuantumSensorEvent['accuracyLabel'])
      : 'unknown';

  return {
    sensor: sensor as QuantumSensorType,
    timestampNs,
    timestampNsExact:
      typeof detail.timestampNsExact === 'string' && detail.timestampNsExact.length > 0
        ? detail.timestampNsExact
        : String(Math.trunc(timestampNs)),
    values,
    accuracy: asFiniteNumberOrNull(detail.accuracy) ?? -1,
    accuracyLabel,
    units: typeof detail.units === 'string' ? detail.units : 'unknown',
    includesGravity: Boolean(detail.includesGravity),
    coordinateSystem: typeof detail.coordinateSystem === 'string' ? detail.coordinateSystem : 'unknown',
    actualIntervalMs: asFiniteNumberOrNull(detail.actualIntervalMs) ?? 0,
    samplingPeriodUs: asFiniteNumberOrNull(detail.samplingPeriodUs) ?? 0,
  };
}

export function getQuantumCapabilities(): QuantumHardwareCapabilities {
  if (typeof window === 'undefined' || !window.JarvisNative?.getQuantumCapabilities) {
    return createUnavailableQuantumCapabilities();
  }
  try {
    return parseQuantumCapabilitiesResponse(window.JarvisNative.getQuantumCapabilities());
  } catch (err) {
    return {
      ...createUnavailableQuantumCapabilities(
        err instanceof Error ? err.message : 'Failed to query native Quantum capabilities.',
      ),
      platform: 'android',
      camera2Status: 'error',
      arCoreAvailability: 'error',
      arCoreInstallStatus: 'error',
      depthApiStatus: 'error',
      rawDepthApiStatus: 'error',
    };
  }
}

export function getQuantumCameraIntrinsics(cameraId?: string): QuantumCameraIntrinsicsResponse {
  if (typeof window === 'undefined' || !window.JarvisNative?.getQuantumCameraIntrinsics) {
    return createUnavailableCameraIntrinsics();
  }
  try {
    return parseQuantumCameraIntrinsicsResponse(
      window.JarvisNative.getQuantumCameraIntrinsics(cameraId ?? ''),
    );
  } catch (err) {
    return createUnavailableCameraIntrinsics(
      err instanceof Error ? err.message : 'Failed to query native Camera2 intrinsics.',
      'error',
    );
  }
}

export function getQuantumAvailableSensors(): QuantumAvailableSensorsResponse {
  if (typeof window === 'undefined' || !window.JarvisNative?.getQuantumAvailableSensors) {
    return {
      ok: false,
      status: 'unavailable',
      coordinateSystem: 'unknown',
      streaming: false,
      sensors: buildUnavailableSensorsMap('unavailable'),
      error: 'Native Android sensor bridge is unavailable in web mode.',
    };
  }
  try {
    return parseQuantumAvailableSensorsResponse(window.JarvisNative.getQuantumAvailableSensors());
  } catch (err) {
    return {
      ok: false,
      status: 'error',
      coordinateSystem: 'unknown',
      streaming: false,
      sensors: buildUnavailableSensorsMap('error'),
      error: err instanceof Error ? err.message : 'Failed to query native motion sensors.',
    };
  }
}

export function startQuantumSensorStream(
  options: QuantumSensorStreamOptions = {},
): QuantumSensorStreamResult {
  if (typeof window === 'undefined' || !window.JarvisNative?.startQuantumSensorStream) {
    return {
      ok: false,
      streaming: false,
      status: 'unavailable',
      registeredSensors: [],
      unavailableSensors: [],
      actualIntervalMs: null,
      samplingPeriodUs: null,
      error: 'Native Android sensor streaming is unavailable in web mode.',
    };
  }
  const clampedIntervalMs =
    typeof options.intervalMs === 'number' && Number.isFinite(options.intervalMs)
      ? Math.max(10, Math.min(1000, Math.round(options.intervalMs)))
      : 50;
  const payload = JSON.stringify({
    intervalMs: clampedIntervalMs,
    ...(options.sensors && options.sensors.length > 0 ? { sensors: options.sensors } : {}),
  });
  try {
    const parsed = safeJsonParse(window.JarvisNative.startQuantumSensorStream(payload));
    if (!isRecord(parsed)) {
      return {
        ok: false,
        streaming: false,
        status: 'error',
        registeredSensors: [],
        unavailableSensors: [],
        actualIntervalMs: null,
        samplingPeriodUs: null,
        error: 'Malformed native sensor stream response.',
      };
    }
    const registered = Array.isArray(parsed.registeredSensors)
      ? parsed.registeredSensors.filter(
          (x): x is QuantumSensorType =>
            typeof x === 'string' && (VALID_SENSOR_TYPES as readonly string[]).includes(x),
        )
      : [];
    const unavailable = Array.isArray(parsed.unavailableSensors)
      ? parsed.unavailableSensors.filter((x): x is string => typeof x === 'string')
      : [];
    return {
      ok: Boolean(parsed.ok),
      streaming: Boolean(parsed.streaming),
      status: parsed.ok === false ? asSupportState(parsed.status, 'error') : 'supported',
      registeredSensors: registered,
      unavailableSensors: unavailable,
      actualIntervalMs: asFiniteNumberOrNull(parsed.actualIntervalMs),
      samplingPeriodUs: asFiniteNumberOrNull(parsed.samplingPeriodUs),
      coordinateSystem: typeof parsed.coordinateSystem === 'string' ? parsed.coordinateSystem : undefined,
      error: typeof parsed.error === 'string' ? parsed.error : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      streaming: false,
      status: 'error',
      registeredSensors: [],
      unavailableSensors: [],
      actualIntervalMs: null,
      samplingPeriodUs: null,
      error: err instanceof Error ? err.message : 'Failed to start native sensor stream.',
    };
  }
}

export function stopQuantumSensorStream(): { ok: boolean; streaming: boolean } {
  if (typeof window === 'undefined' || !window.JarvisNative?.stopQuantumSensorStream) {
    return { ok: true, streaming: false };
  }
  try {
    const parsed = safeJsonParse(window.JarvisNative.stopQuantumSensorStream());
    if (isRecord(parsed)) {
      return { ok: Boolean(parsed.ok), streaming: Boolean(parsed.streaming) };
    }
    return { ok: false, streaming: false };
  } catch {
    return { ok: false, streaming: false };
  }
}

/**
 * Subscribes to native Android IMU sensor events dispatched on
 * `window` as `CustomEvent('jarvis-quantum-sensor', { detail })`.
 * Malformed payloads are ignored safely. Returns an unsubscribe cleanup function.
 */
export function subscribeQuantumSensorEvents(
  listener: (event: QuantumSensorEvent) => void,
): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {
      // No-op in non-browser runtimes
    };
  }
  const handler = (ev: Event) => {
    const detail = (ev as CustomEvent<unknown>).detail;
    const parsed = parseQuantumSensorEvent(detail);
    if (parsed) {
      listener(parsed);
    }
  };
  window.addEventListener('jarvis-quantum-sensor', handler);
  return () => {
    window.removeEventListener('jarvis-quantum-sensor', handler);
  };
}

export interface QuantumSensorStateEvent {
  readonly streaming: boolean;
  readonly reason: 'paused' | 'resumed' | 'stopped' | 'error' | 'unknown';
}

export function parseQuantumSensorStateEvent(detail: unknown): QuantumSensorStateEvent | null {
  if (!isRecord(detail) || typeof detail.streaming !== 'boolean') return null;
  const rawReason = detail.reason;
  const reason: QuantumSensorStateEvent['reason'] =
    rawReason === 'paused' ||
    rawReason === 'resumed' ||
    rawReason === 'stopped' ||
    rawReason === 'error'
      ? rawReason
      : 'unknown';
  return {
    streaming: detail.streaming,
    reason,
  };
}

/**
 * Subscribes to native Android Quantum sensor lifecycle events dispatched on
 * `window` as `CustomEvent('jarvis-quantum-sensor-state', { detail })`.
 */
export function subscribeQuantumSensorStateEvents(
  listener: (event: QuantumSensorStateEvent) => void,
): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {
      // No-op in non-browser runtimes
    };
  }
  const handler = (ev: Event) => {
    const detail = (ev as CustomEvent<unknown>).detail;
    const parsed = parseQuantumSensorStateEvent(detail);
    if (parsed) {
      listener(parsed);
    }
  };
  window.addEventListener('jarvis-quantum-sensor-state', handler);
  return () => {
    window.removeEventListener('jarvis-quantum-sensor-state', handler);
  };
}

/**
 * Phase 01 read-only helper returning the active/last-observed target Android
 * package name exposed by JarvisAccessibilityService via MainActivity bridge.
 */
export function getActiveTargetPackage(): string | null {
  if (typeof window === 'undefined' || !window.JarvisNative?.getActiveTargetPackage) {
    return null;
  }
  try {
    const raw = window.JarvisNative.getActiveTargetPackage();
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

/**
 * Phase 03 helper checking whether the standalone native AppActionExecutor
 * bridge method is available in the current runtime.
 */
export function hasNativeAppActionExecutor(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.JarvisNative?.executeAppAction === 'function'
  );
}

/**
 * Phase 03 helper invoking the allowlisted native AppActionExecutor.java.
 * Returns null if the native bridge is unavailable (browser / dry-run mode).
 */
export function executeNativeAppAction(payloadJson: string): string | null {
  if (
    typeof window === 'undefined' ||
    typeof window.JarvisNative?.executeAppAction !== 'function'
  ) {
    return null;
  }
  try {
    const res = window.JarvisNative.executeAppAction(payloadJson);
    return typeof res === 'string' ? res : null;
  } catch {
    return JSON.stringify({
      ok: false,
      status: 'EXECUTION_ERROR',
      message: 'Failed to invoke native AppActionExecutor.',
      fallbackNeeded: true,
    });
  }
}

