export type AgentActionType =
  | 'OPEN_APP'
  | 'TAP'
  | 'TYPE'
  | 'SCROLL'
  | 'BACK'
  | 'HOME'
  | 'RECENTS'
  | 'WAIT'
  | 'ASK_USER'
  | 'DONE';

export interface AgentStepDecision {
  thought: string;
  action: AgentActionType;
  targetId: string;
  x: number;
  y: number;
  text: string;
  submit: boolean;
  requiresApproval: boolean;
  spokenStatus: string;
  validJson: boolean;
}

export interface SensitiveScreenResult {
  blocked: boolean;
  reason: string;
}

export const DEFAULT_AGENT_MAX_STEPS = 10;

const BLOCKED_PACKAGE_PREFIXES = [
  'com.google.android.apps.nbu.paisa.user',
  'com.phonepe.app',
  'net.one97.paytm',
  'in.org.npci.upiapp',
  'com.mobikwik_new',
  'com.freecharge.android',
  'com.cred.android',
  'com.dreamplug.androidapp',
  'com.sbi.',
  'com.icicibank.',
  'com.hdfcbank.',
  'com.axis.',
  'com.kotak.',
  'com.bankofbaroda.',
  'com.canarabank.',
  'com.agilebits.onepassword',
  'com.x8bit.bitwarden',
  'com.lastpass.lpandroid',
  'keepass2android.',
  'com.dashlane',
  'com.google.android.apps.authenticator2',
  'com.azure.authenticator',
];

const SENSITIVE_SCREEN_KEYWORDS = [
  'enter upi pin',
  'upi pin',
  'enter mpin',
  'mpin',
  'cvv',
  'card number',
  'debit card',
  'credit card',
  'netbanking',
  'net banking',
  'master password',
  'enter password',
  'confirm password',
  'one time password',
  'enter otp',
  'passkey',
  'recovery phrase',
  'seed phrase',
];

const SENSITIVE_SETTINGS_KEYWORDS = [
  'security',
  'screen lock',
  'biometric',
  'fingerprint',
  'face unlock',
  'device admin',
  'factory reset',
  'erase all data',
  'reset options',
  'uninstall',
  'restricted settings',
  'accessibility',
];

const APPROVAL_ACTION_KEYWORDS = [
  'send',
  'bhejo',
  'pay',
  'transfer',
  'checkout',
  'place order',
  'confirm order',
  'buy now',
  'purchase',
  'book now',
  'call ',
  'dial ',
  'delete',
  'remove',
  'uninstall',
  'erase',
  'reset',
  'submit payment',
  'proceed to pay',
  'authorize',
  'allow',
];

function clampCoord(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 500;
  return Math.max(0, Math.min(1000, Math.round(num)));
}

function normalizeAction(raw: unknown): AgentActionType {
  const up = String(raw ?? 'ASK_USER').trim().toUpperCase();
  if (up === 'OPEN_APP' || up === 'LAUNCH_APP') return 'OPEN_APP';
  if (up === 'TAP' || up === 'CLICK') return 'TAP';
  if (up === 'TYPE' || up === 'INPUT' || up === 'INPUT_TEXT') return 'TYPE';
  if (up === 'SCROLL' || up === 'SWIPE') return 'SCROLL';
  if (up === 'BACK') return 'BACK';
  if (up === 'HOME') return 'HOME';
  if (up === 'RECENTS') return 'RECENTS';
  if (up === 'WAIT') return 'WAIT';
  if (up === 'DONE' || up === 'COMPLETE') return 'DONE';
  return 'ASK_USER';
}

export function clampAgentStepCap(rawSteps: unknown): number {
  const num = Number(rawSteps);
  if (!Number.isFinite(num)) return DEFAULT_AGENT_MAX_STEPS;
  return Math.max(1, Math.min(DEFAULT_AGENT_MAX_STEPS, Math.round(num)));
}

export function checkSensitiveScreen(
  packageName: string,
  screenSummaryText: string,
): SensitiveScreenResult {
  const pkg = String(packageName || '').trim().toLowerCase();
  const summary = String(screenSummaryText || '').toLowerCase();

  for (const prefix of BLOCKED_PACKAGE_PREFIXES) {
    if (pkg.startsWith(prefix)) {
      return {
        blocked: true,
        reason: `Sensitive banking, UPI, or credential app detected (${packageName}). Autonomous control paused for your safety.`,
      };
    }
  }

  if (pkg === 'com.android.settings' || pkg.includes('.settings')) {
    for (const kw of SENSITIVE_SETTINGS_KEYWORDS) {
      if (summary.includes(kw)) {
        return {
          blocked: true,
          reason: `Sensitive Android Security/System setting detected (${kw}). Please complete this screen manually.`,
        };
      }
    }
  }

  if (pkg.includes('packageinstaller') && summary.includes('uninstall')) {
    return {
      blocked: true,
      reason: 'App uninstall confirmation detected. Please confirm manually.',
    };
  }

  for (const kw of SENSITIVE_SCREEN_KEYWORDS) {
    if (summary.includes(kw)) {
      return {
        blocked: true,
        reason: 'Sensitive payment, PIN, OTP, or password prompt detected on screen. Autonomous control paused.',
      };
    }
  }

  return { blocked: false, reason: '' };
}

export function mustRequireUserApproval(
  decision: AgentStepDecision,
  targetElementLabel = '',
): boolean {
  if (decision.requiresApproval || decision.action === 'ASK_USER') return true;
  if (decision.action !== 'TAP' && decision.action !== 'TYPE') return false;

  const combined = `${decision.thought} ${decision.text} ${decision.targetId} ${decision.spokenStatus} ${targetElementLabel}`.toLowerCase();
  return APPROVAL_ACTION_KEYWORDS.some((kw) => combined.includes(kw));
}

export function parseAgentStepDecision(rawText: string): AgentStepDecision {
  const safe = String(rawText || '').trim();
  if (!safe) {
    return {
      thought: 'Empty response from Gemini',
      action: 'ASK_USER',
      targetId: '',
      x: 500,
      y: 500,
      text: '',
      submit: false,
      requiresApproval: true,
      spokenStatus: 'I received an empty step from Gemini. Should I retry?',
      validJson: false,
    };
  }

  let candidate = safe;
  if (candidate.startsWith('```')) {
    const nl = candidate.indexOf('\n');
    if (nl >= 0) candidate = candidate.slice(nl + 1);
    const endFence = candidate.lastIndexOf('```');
    if (endFence >= 0) candidate = candidate.slice(0, endFence);
    candidate = candidate.trim();
  }

  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const obj = JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
      const action = normalizeAction(obj.action);
      const text = typeof obj.text === 'string' ? obj.text.trim() : '';
      const spoken = typeof obj.spokenStatus === 'string' && obj.spokenStatus.trim()
        ? obj.spokenStatus.trim()
        : action === 'DONE'
          ? 'Task completed.'
          : `Executing ${action.toLowerCase()}…`;
      return {
        thought: typeof obj.thought === 'string' ? obj.thought.trim() : '',
        action,
        targetId: typeof obj.targetId === 'string' ? obj.targetId.trim() : '',
        x: clampCoord(obj.x),
        y: clampCoord(obj.y),
        text,
        submit: typeof obj.submit === 'boolean' ? obj.submit : action === 'TYPE',
        requiresApproval: Boolean(obj.requiresApproval),
        spokenStatus: spoken,
        validJson: true,
      };
    } catch {
      // Fall through to ASK_USER fallback
    }
  }

  const cleaned = safe.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
  return {
    thought: 'Malformed JSON action response',
    action: 'ASK_USER',
    targetId: '',
    x: 500,
    y: 500,
    text: '',
    submit: false,
    requiresApproval: true,
    spokenStatus: cleaned.slice(0, 220) || 'Unable to parse next step.',
    validJson: false,
  };
}
