export type WakeWordLoopState =
  | 'OFF'
  | 'IDLE_LISTENING'
  | 'WAKE_WORD_DETECTED'
  | 'COMMAND_LISTENING'
  | 'EXECUTING';

export const ALWAYS_WAKE_STORAGE_KEY = 'jarvis_always_wake_v1';
export const QUEUED_VOICE_COMMANDS_KEY = 'jarvis_queued_voice_commands_v1';
export const RESTART_MIN_DELAY_MS = 500;
export const ALWAYS_WAKE_RESTART_THROTTLE_MS = 2000;

export interface QueuedVoiceCommand {
  id: string;
  text: string;
  capturedAtIso: string;
}

export function getWakeLoopStatusLabel(state: WakeWordLoopState, queuedText?: string | null): string {
  if (queuedText) {
    return `Queued: ${queuedText}`;
  }
  switch (state) {
    case 'IDLE_LISTENING':
      return "Listening for 'Jarvis'…";
    case 'WAKE_WORD_DETECTED':
      return 'Yes, Commander?';
    case 'COMMAND_LISTENING':
      return 'Yes, Commander? Listening…';
    case 'EXECUTING':
      return 'Executing…';
    default:
      return 'Wake Word Off';
  }
}

export function nextWakeLoopState(
  current: WakeWordLoopState,
  event: 'START' | 'STOP' | 'WAKE_DETECTED' | 'PROMPT_READY' | 'COMMAND_CAPTURED' | 'EXECUTION_DONE',
): WakeWordLoopState {
  if (event === 'STOP') return 'OFF';
  if (event === 'START') return 'IDLE_LISTENING';
  switch (current) {
    case 'IDLE_LISTENING':
      if (event === 'WAKE_DETECTED') return 'WAKE_WORD_DETECTED';
      return current;
    case 'WAKE_WORD_DETECTED':
      if (event === 'PROMPT_READY') return 'COMMAND_LISTENING';
      if (event === 'COMMAND_CAPTURED') return 'EXECUTING';
      return current;
    case 'COMMAND_LISTENING':
      if (event === 'COMMAND_CAPTURED') return 'EXECUTING';
      return current;
    case 'EXECUTING':
      if (event === 'EXECUTION_DONE') return 'IDLE_LISTENING';
      return current;
    default:
      return current;
  }
}

export function computeRestartDelayMs(
  lastRestartTimestampMs: number,
  nowMs: number,
  alwaysWake: boolean,
): { allowed: boolean; delayMs: number } {
  const minGap = alwaysWake ? ALWAYS_WAKE_RESTART_THROTTLE_MS : RESTART_MIN_DELAY_MS;
  const elapsed = Math.max(0, nowMs - lastRestartTimestampMs);
  if (lastRestartTimestampMs === 0 || elapsed >= minGap) {
    return { allowed: true, delayMs: RESTART_MIN_DELAY_MS };
  }
  return {
    allowed: false,
    delayMs: Math.max(RESTART_MIN_DELAY_MS, minGap - elapsed),
  };
}

export function shouldPauseForEchoGuard(isTtsSpeaking: boolean): boolean {
  return Boolean(isTtsSpeaking);
}

export function loadAlwaysWakeEnabled(): boolean {
  try {
    return localStorage.getItem(ALWAYS_WAKE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveAlwaysWakeEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(ALWAYS_WAKE_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export function loadQueuedVoiceCommands(): QueuedVoiceCommand[] {
  try {
    const raw = localStorage.getItem(QUEUED_VOICE_COMMANDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as QueuedVoiceCommand[]) : [];
  } catch {
    return [];
  }
}

export function saveQueuedVoiceCommands(items: QueuedVoiceCommand[]): void {
  try {
    localStorage.setItem(QUEUED_VOICE_COMMANDS_KEY, JSON.stringify(items.slice(-20)));
  } catch {
    // Ignore storage errors
  }
}
