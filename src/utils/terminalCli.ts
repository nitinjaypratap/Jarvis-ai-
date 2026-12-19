export type TerminalLogLevel = 'agent' | 'http' | 'stdout' | 'error' | 'cmd';

export interface TerminalLogEntry {
  id: string;
  timestamp: string;
  level: TerminalLogLevel;
  source: string;
  message: string;
  httpStatus?: number;
  jsonPayload?: Record<string, unknown> | unknown[];
}

export type ParsedJarvisCli =
  | { kind: 'help' }
  | { kind: 'clear' }
  | { kind: 'exec'; command: string }
  | { kind: 'status'; target: 'hardware' | 'voice' | 'all' }
  | { kind: 'app_send'; app: string; message: string; recipient?: string }
  | { kind: 'raw'; command: string };

export const TERMINAL_HISTORY_KEY = 'jarvis_terminal_history_v1';

export function parseJarvisCli(rawInput: string): ParsedJarvisCli {
  const input = rawInput.trim();
  if (!input) return { kind: 'raw', command: '' };

  if (/^(?:jarvis\s+)?(?:--help|-h|help)$/i.test(input)) {
    return { kind: 'help' };
  }
  if (/^(?:jarvis\s+)?(?:--clear|clear|cls)$/i.test(input)) {
    return { kind: 'clear' };
  }

  const execMatch = input.match(/^jarvis\s+--exec\s+(?:"([^"]+)"|'([^']+)'|(.+))$/i);
  if (execMatch) {
    return { kind: 'exec', command: (execMatch[1] || execMatch[2] || execMatch[3] || '').trim() };
  }

  const statusMatch = input.match(/^jarvis\s+--status(?:\s+(hardware|voice|all))?$/i);
  if (statusMatch) {
    const t = (statusMatch[1] || 'all').toLowerCase() as 'hardware' | 'voice' | 'all';
    return { kind: 'status', target: t };
  }

  const appSendMatch = input.match(
    /^jarvis\s+--app\s+([a-z0-9_-]+)(?:\s+--to\s+(?:"([^"]+)"|'([^']+)'|(\S+)))?\s+--send\s+(?:"([^"]+)"|'([^']+)'|(.+))$/i,
  );
  if (appSendMatch) {
    return {
      kind: 'app_send',
      app: appSendMatch[1].toLowerCase(),
      recipient: (appSendMatch[2] || appSendMatch[3] || appSendMatch[4] || '').trim() || undefined,
      message: (appSendMatch[5] || appSendMatch[6] || appSendMatch[7] || '').trim(),
    };
  }

  return { kind: 'raw', command: input };
}

export function loadTerminalHistory(): string[] {
  try {
    const raw = localStorage.getItem(TERMINAL_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveTerminalHistory(history: string[]): void {
  try {
    localStorage.setItem(TERMINAL_HISTORY_KEY, JSON.stringify(history.slice(-50)));
  } catch {
    // Ignore storage errors
  }
}

export function createTerminalLog(
  level: TerminalLogLevel,
  source: string,
  message: string,
  extra?: { httpStatus?: number; jsonPayload?: Record<string, unknown> | unknown[] },
): TerminalLogEntry {
  const now = new Date();
  const timestamp = now.toTimeString().slice(0, 8);
  return {
    id: `tlog_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp,
    level,
    source,
    message,
    httpStatus: extra?.httpStatus,
    jsonPayload: extra?.jsonPayload,
  };
}
