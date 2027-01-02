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

/**
 * How long (ms) the assistant stays in COMMAND_LISTENING after hearing the wake
 * word before it drops back to IDLE_LISTENING without executing anything.
 */
export const COMMAND_CAPTURE_WINDOW_MS = 6000;

/**
 * Accepted wake tokens. STT frequently mis-hears "Jarvis", so the matcher below
 * also allows a single-character edit distance for tokens of length >= 5.
 */
export const WAKE_WORD_VARIANTS: string[] = [
  'jarvis',
  'jervis',
  'jarvi',
  'jervish',
  'jervais',
  'jarbis',
  'charvis',
];

/**
 * Lead-in particles that may precede the wake word and are not part of the
 * spoken command ("hey jarvis", "ok jarvis", "yes jarvis").
 */
const WAKE_LEAD_PARTICLES = new Set(['hey', 'hi', 'ok', 'o', 'yes', 'hello', 'are']);

/** Lowercase and strip punctuation so token matching is punctuation-agnostic. */
export function normalizeWakeText(text: string): string {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Iterative Levenshtein distance (O(m*n) time, O(n) space). */
export function wakeEditDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const curr = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }
  return prev[b.length];
}

/** True when a single transcript token is close enough to be the wake word. */
export function tokenMatchesWakeWord(token: string): boolean {
  const clean = token.trim().toLowerCase();
  if (!clean) return false;
  if (WAKE_WORD_VARIANTS.includes(clean)) return true;
  if (clean.length < 5) return false;
  return WAKE_WORD_VARIANTS.some((variant) => wakeEditDistance(clean, variant) <= 1);
}

export interface WakeDetection {
  /** True when the transcript contains the wake word somewhere. */
  hasWakeWord: boolean;
  /** Spoken command left after the wake token (may be empty for bare "Jarvis"). */
  command: string;
  /** Normalized token index of the wake word, or -1. */
  wakeTokenIndex: number;
}

/**
 * Detects the wake word anywhere in a transcript (not only at position 0, which
 * is what stripWakeWord() does for typed input) and returns the remainder.
 */
export function detectWakeWord(rawText: string): WakeDetection {
  const normalized = normalizeWakeText(rawText);
  if (!normalized) return { hasWakeWord: false, command: '', wakeTokenIndex: -1 };
  const tokens = normalized.split(' ');
  for (let i = 0; i < tokens.length; i += 1) {
    if (!tokenMatchesWakeWord(tokens[i])) continue;
    const before = tokens.slice(0, i).join(' ').trim();
    const after = tokens.slice(i + 1).join(' ').trim();
    // "hey jarvis open wifi" / "jarvis open wifi" -> command follows the wake word.
    if (!before || WAKE_LEAD_PARTICLES.has(before) || after) {
      return { hasWakeWord: true, command: after, wakeTokenIndex: i };
    }
    // "turn on wifi, jarvis" -> wake trails the command.
    return { hasWakeWord: true, command: before, wakeTokenIndex: i };
  }
  return { hasWakeWord: false, command: '', wakeTokenIndex: -1 };
}

/**
 * Routing rule for a transcript that arrives from a microphone session.
 *
 * A transcript the user started deliberately (tapping the orb / mic button) is
 * ALWAYS executed as a command — gating it behind the wake word made tap-to-talk
 * silently drop every utterance. Only transcripts picked up by the hands-free
 * loop, with no user-initiated capture, need the wake word to be present.
 */
export function shouldExecuteVoiceTranscript(options: {
  userInitiated: boolean;
  wakeLoopEnabled: boolean;
  hasWakeWord: boolean;
}): boolean {
  if (options.userInitiated) return true;
  if (!options.wakeLoopEnabled) return true;
  return options.hasWakeWord;
}

/** True when `nowMs` is still inside the post-wake command capture window. */
export function isWithinCaptureWindow(
  nowMs: number,
  wakeAtMs: number,
  windowMs: number = COMMAND_CAPTURE_WINDOW_MS,
): boolean {
  if (!wakeAtMs) return false;
  return nowMs - wakeAtMs >= 0 && nowMs - wakeAtMs <= windowMs;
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
