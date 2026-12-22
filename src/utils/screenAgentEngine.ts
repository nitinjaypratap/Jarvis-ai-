export type AgentRouteLevel = 1 | 2 | 3;

export type AgentIntentKind =
  | 'STOP_AUTOMATION'
  | 'PAUSE_AUTOMATION'
  | 'RESUME_AUTOMATION'
  | 'OPEN_APP'
  | 'GO_HOME'
  | 'GO_BACK'
  | 'OPEN_RECENTS'
  | 'SCROLL'
  | 'OPEN_APP_AND_SEARCH'
  | 'SEARCH_CURRENT_APP'
  | 'CLICK_NAMED_CONTROL'
  | 'DESCRIBE_SCREEN'
  | 'AI_REASONING';

export type AgentPhase =
  | 'IDLE'
  | 'LISTENING'
  | 'PLANNING'
  | 'EXECUTING'
  | 'VERIFYING'
  | 'COMPLETED'
  | 'PARTIAL'
  | 'FAILED'
  | 'PAUSED'
  | 'CANCELLED';

export interface AgentRouteDecision {
  level: AgentRouteLevel;
  intentKind: AgentIntentKind;
  targetApp: string;
  query: string;
  direction: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
  targetLabel: string;
  requiresScreenshot: boolean;
  simpleReasoning: boolean;
  normalizedGoal: string;
  apiCallsExpected: 0 | 1;
}

export interface AgentPlanStep {
  kind:
    | 'OPEN_APP'
    | 'VERIFY_PACKAGE'
    | 'OPEN_SEARCH_UI'
    | 'TYPE_QUERY_AND_SUBMIT'
    | 'VERIFY_SEARCH_RESULTS'
    | 'CLICK_NAMED_CONTROL'
    | 'SCROLL'
    | 'GLOBAL_NAV';
  label: string;
  targetApp: string;
  query: string;
}

export interface PrivacyPauseResult {
  privacyPaused: true;
  status: 'paused';
  statusMessage: 'Screen access paused.';
  cancelPendingRequests: true;
  clearCachedScreenshot: true;
  agentActive: false;
}

const APP_ALIASES: Record<string, string> = {
  youtube: 'youtube',
  'यूट्यूब': 'youtube',
  yt: 'youtube',
  whatsapp: 'whatsapp',
  'व्हाट्सएप': 'whatsapp',
  'whats app': 'whatsapp',
  chrome: 'chrome',
  'क्रोम': 'chrome',
  'google chrome': 'chrome',
  browser: 'chrome',
  settings: 'settings',
  setting: 'settings',
  'सेटिंग्स': 'settings',
  'सेटिंग': 'settings',
  gmail: 'gmail',
  maps: 'maps',
  'google maps': 'maps',
  'play store': 'play store',
  telegram: 'telegram',
  instagram: 'instagram',
  spotify: 'spotify',
  camera: 'camera',
  calculator: 'calculator',
};

const SENSITIVE_MEMORY_TOKENS = [
  'password',
  'passwd',
  'pwd',
  'otp',
  'pin',
  'mpin',
  'upi',
  'cvv',
  'card',
  'bank',
  'secret',
  'token',
  'biometric',
  'captcha',
  'passkey',
];

function stripWakeAndPunctuation(raw: string): string {
  let s = String(raw || '').trim().replace(/[.!?।,]+$/g, '').trim();
  const lower = s.toLowerCase();
  for (const wake of ['hey jarvis', 'ok jarvis', 'okay jarvis', 'jarvis', 'जार्विस']) {
    if (lower.startsWith(`${wake} `) || lower.startsWith(`${wake},`)) {
      s = s.slice(wake.length).replace(/^[,:\s-]+/, '').trim();
      break;
    }
  }
  return s.replace(/\s+(?:please|plz|kripya|zara)$/i, '').trim();
}

function canonicalApp(raw: string): string {
  const norm = String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (APP_ALIASES[norm]) return APP_ALIASES[norm];
  if (/^[a-z0-9 ]{2,24}$/.test(norm) && !norm.includes(' and ') && !norm.includes(' aur ')) {
    return norm;
  }
  return '';
}

function cleanQuery(raw: string): string {
  return String(raw || '').replace(/^['"]+|['"]+$/g, '').trim();
}

export function routeScreenAgentCommand(rawCommand: string): AgentRouteDecision {
  const cleaned = stripWakeAndPunctuation(rawCommand);
  const lower = cleaned.toLowerCase();

  if (!cleaned) {
    return {
      level: 3,
      intentKind: 'DESCRIBE_SCREEN',
      targetApp: '',
      query: '',
      direction: 'DOWN',
      targetLabel: '',
      requiresScreenshot: true,
      simpleReasoning: true,
      normalizedGoal: 'Explain what is on this screen.',
      apiCallsExpected: 1,
    };
  }

  if (
    lower === 'stop' ||
    lower === 'ruk' ||
    lower === 'ruk jao' ||
    lower.includes('automation stop') ||
    lower.includes('stop automation') ||
    lower.includes('stop agent') ||
    lower.includes('agent stop') ||
    lower.includes('stop karo') ||
    lower.includes('रोक दो')
  ) {
    return {
      level: 1,
      intentKind: 'STOP_AUTOMATION',
      targetApp: '',
      query: '',
      direction: 'DOWN',
      targetLabel: '',
      requiresScreenshot: false,
      simpleReasoning: true,
      normalizedGoal: cleaned,
      apiCallsExpected: 0,
    };
  }

  if (
    lower === 'pause' ||
    lower === 'ruko' ||
    lower.includes('pause automation') ||
    lower.includes('automation pause')
  ) {
    return {
      level: 1,
      intentKind: 'PAUSE_AUTOMATION',
      targetApp: '',
      query: '',
      direction: 'DOWN',
      targetLabel: '',
      requiresScreenshot: false,
      simpleReasoning: true,
      normalizedGoal: cleaned,
      apiCallsExpected: 0,
    };
  }

  if (
    lower === 'resume' ||
    lower === 'continue' ||
    lower.includes('continue karo') ||
    lower.includes('current task continue') ||
    lower.includes('resume automation') ||
    lower.includes('resume task') ||
    lower.includes('aage badho')
  ) {
    return {
      level: 1,
      intentKind: 'RESUME_AUTOMATION',
      targetApp: '',
      query: '',
      direction: 'DOWN',
      targetLabel: '',
      requiresScreenshot: false,
      simpleReasoning: true,
      normalizedGoal: cleaned,
      apiCallsExpected: 0,
    };
  }

  if (
    lower === 'home' ||
    lower === 'go home' ||
    lower === 'home screen' ||
    lower === 'home jao' ||
    lower === 'घर जाओ'
  ) {
    return {
      level: 1,
      intentKind: 'GO_HOME',
      targetApp: '',
      query: '',
      direction: 'DOWN',
      targetLabel: '',
      requiresScreenshot: false,
      simpleReasoning: true,
      normalizedGoal: cleaned,
      apiCallsExpected: 0,
    };
  }

  if (
    lower === 'back' ||
    lower === 'go back' ||
    lower === 'pichhe jao' ||
    lower === 'piche jao' ||
    lower === 'peeche jao' ||
    lower === 'wapas jao' ||
    lower === 'पीछे जाओ'
  ) {
    return {
      level: 1,
      intentKind: 'GO_BACK',
      targetApp: '',
      query: '',
      direction: 'DOWN',
      targetLabel: '',
      requiresScreenshot: false,
      simpleReasoning: true,
      normalizedGoal: cleaned,
      apiCallsExpected: 0,
    };
  }

  if (lower === 'recents' || lower === 'recent apps' || lower === 'open recents') {
    return {
      level: 1,
      intentKind: 'OPEN_RECENTS',
      targetApp: '',
      query: '',
      direction: 'DOWN',
      targetLabel: '',
      requiresScreenshot: false,
      simpleReasoning: true,
      normalizedGoal: cleaned,
      apiCallsExpected: 0,
    };
  }

  if (/^(?:scroll\s+down|neeche\s+scroll(?:\s+karo)?|niche\s+scroll(?:\s+karo)?|scroll\s+neeche|नीचे\s+स्क्रॉल\s+करो)$/.test(lower)) {
    return {
      level: 1,
      intentKind: 'SCROLL',
      targetApp: '',
      query: '',
      direction: 'DOWN',
      targetLabel: '',
      requiresScreenshot: false,
      simpleReasoning: true,
      normalizedGoal: cleaned,
      apiCallsExpected: 0,
    };
  }
  if (/^(?:scroll\s+up|upar\s+scroll(?:\s+karo)?|scroll\s+upar|ऊपर\s+स्क्रॉल\s+करो)$/.test(lower)) {
    return {
      level: 1,
      intentKind: 'SCROLL',
      targetApp: '',
      query: '',
      direction: 'UP',
      targetLabel: '',
      requiresScreenshot: false,
      simpleReasoning: true,
      normalizedGoal: cleaned,
      apiCallsExpected: 0,
    };
  }

  const openSearchEn = cleaned.match(/^(?:open|launch|start)\s+([a-z0-9 ]+?)\s+(?:and|&|then|to)\s+(?:search(?:\s+for)?|find|look\s+up)\s+(.+)$/i);
  if (openSearchEn) {
    const app = canonicalApp(openSearchEn[1]);
    const q = cleanQuery(openSearchEn[2]);
    if (app && q) {
      return {
        level: 2,
        intentKind: 'OPEN_APP_AND_SEARCH',
        targetApp: app,
        query: q,
        direction: 'DOWN',
        targetLabel: '',
        requiresScreenshot: false,
        simpleReasoning: true,
        normalizedGoal: cleaned,
        apiCallsExpected: 0,
      };
    }
  }

  const openSearchHi = cleaned.match(/^([a-z0-9 \u0900-\u097F]+?)\s+(?:khol(?:o|e|ke|kar)?|open\s+kar(?:o|ke)?)\s+(?:aur|and|phir)?\s*(.+?)\s+(?:search\s+karo|search\s+kar|dhundo|khojo|search)$/i);
  if (openSearchHi) {
    const app = canonicalApp(openSearchHi[1]);
    const q = cleanQuery(openSearchHi[2]);
    if (app && q) {
      return {
        level: 2,
        intentKind: 'OPEN_APP_AND_SEARCH',
        targetApp: app,
        query: q,
        direction: 'DOWN',
        targetLabel: '',
        requiresScreenshot: false,
        simpleReasoning: true,
        normalizedGoal: cleaned,
        apiCallsExpected: 0,
      };
    }
  }

  const inAppHi = cleaned.match(/^([a-z0-9 \u0900-\u097F]+?)\s+(?:mein|me|par|pe|in)\s+(.+?)\s+(?:search\s+karo|search\s+kar|dhundo|khojo|खोजो|सर्च\s+करो)$/i);
  if (inAppHi) {
    const app = canonicalApp(inAppHi[1]);
    const q = cleanQuery(inAppHi[2]);
    if (app && q) {
      return {
        level: 2,
        intentKind: 'OPEN_APP_AND_SEARCH',
        targetApp: app,
        query: q,
        direction: 'DOWN',
        targetLabel: '',
        requiresScreenshot: false,
        simpleReasoning: true,
        normalizedGoal: cleaned,
        apiCallsExpected: 0,
      };
    }
  }

  const inAppEn = cleaned.match(/^(?:search(?:\s+for)?|find)\s+(.+?)\s+(?:in|on)\s+([a-z0-9 ]+)$/i);
  if (inAppEn) {
    const q = cleanQuery(inAppEn[1]);
    const app = canonicalApp(inAppEn[2]);
    if (app && q) {
      return {
        level: 2,
        intentKind: 'OPEN_APP_AND_SEARCH',
        targetApp: app,
        query: q,
        direction: 'DOWN',
        targetLabel: '',
        requiresScreenshot: false,
        simpleReasoning: true,
        normalizedGoal: cleaned,
        apiCallsExpected: 0,
      };
    }
  }

  const openEn = cleaned.match(/^(?:open|launch|start)\s+([a-z0-9 ]+?)(?:\s+app)?$/i);
  if (openEn) {
    const app = canonicalApp(openEn[1]);
    if (app) {
      return {
        level: 1,
        intentKind: 'OPEN_APP',
        targetApp: app,
        query: '',
        direction: 'DOWN',
        targetLabel: '',
        requiresScreenshot: false,
        simpleReasoning: true,
        normalizedGoal: cleaned,
        apiCallsExpected: 0,
      };
    }
  }

  const openHi = cleaned.match(/^([a-z0-9 \u0900-\u097F]+?)\s+(?:kholo|khol\s+do|khol|open\s+karo|chalu\s+karo|खोलो)$/i);
  if (openHi) {
    const app = canonicalApp(openHi[1]);
    if (app) {
      return {
        level: 1,
        intentKind: 'OPEN_APP',
        targetApp: app,
        query: '',
        direction: 'DOWN',
        targetLabel: '',
        requiresScreenshot: false,
        simpleReasoning: true,
        normalizedGoal: cleaned,
        apiCallsExpected: 0,
      };
    }
  }

  const searchCurrentEn = cleaned.match(/^(?:search(?:\s+for)?|find)\s+(.+)$/i);
  if (searchCurrentEn) {
    const q = cleanQuery(searchCurrentEn[1]);
    const maybeApp = canonicalApp(q);
    if (maybeApp && q.toLowerCase() === maybeApp) {
      return {
        level: 2,
        intentKind: 'OPEN_APP_AND_SEARCH',
        targetApp: maybeApp,
        query: '',
        direction: 'DOWN',
        targetLabel: 'search',
        requiresScreenshot: false,
        simpleReasoning: true,
        normalizedGoal: cleaned,
        apiCallsExpected: 0,
      };
    }
    if (q) {
      return {
        level: 2,
        intentKind: 'SEARCH_CURRENT_APP',
        targetApp: '',
        query: q,
        direction: 'DOWN',
        targetLabel: '',
        requiresScreenshot: false,
        simpleReasoning: true,
        normalizedGoal: cleaned,
        apiCallsExpected: 0,
      };
    }
  }

  const clickHi = cleaned.match(/^(.+?)\s+(?:button\s+)?(?:dabao|daba\s+do|click\s+karo|tap\s+karo|press\s+karo|दबाओ)$/i);
  if (clickHi && clickHi[1].trim().length <= 36) {
    return {
      level: 2,
      intentKind: 'CLICK_NAMED_CONTROL',
      targetApp: '',
      query: '',
      direction: 'DOWN',
      targetLabel: clickHi[1].trim(),
      requiresScreenshot: false,
      simpleReasoning: true,
      normalizedGoal: cleaned,
      apiCallsExpected: 0,
    };
  }

  const clickEn = cleaned.match(/^(?:tap|click|press|hit|select)\s+(?:the\s+|on\s+)?(.+?)(?:\s+button)?$/i);
  if (clickEn && clickEn[1].trim().length <= 36) {
    return {
      level: 2,
      intentKind: 'CLICK_NAMED_CONTROL',
      targetApp: '',
      query: '',
      direction: 'DOWN',
      targetLabel: clickEn[1].trim(),
      requiresScreenshot: false,
      simpleReasoning: true,
      normalizedGoal: cleaned,
      apiCallsExpected: 0,
    };
  }

  if (
    lower.includes('screen par kya hai') ||
    lower.includes('screen pe kya hai') ||
    lower.includes('what is on my screen') ||
    lower.includes("what's on my screen") ||
    lower.includes('describe this screen') ||
    lower.includes('read screen') ||
    lower.includes('स्क्रीन पर क्या है')
  ) {
    return {
      level: 3,
      intentKind: 'DESCRIBE_SCREEN',
      targetApp: '',
      query: '',
      direction: 'DOWN',
      targetLabel: '',
      requiresScreenshot: true,
      simpleReasoning: true,
      normalizedGoal: cleaned,
      apiCallsExpected: 1,
    };
  }

  const complex =
    lower.includes('chess') ||
    lower.includes('analyze') ||
    lower.includes('compare') ||
    lower.includes('explain') ||
    lower.length > 75;

  return {
    level: 3,
    intentKind: 'AI_REASONING',
    targetApp: '',
    query: '',
    direction: 'DOWN',
    targetLabel: '',
    requiresScreenshot: complex,
    simpleReasoning: !complex,
    normalizedGoal: cleaned,
    apiCallsExpected: 1,
  };
}

export function buildLocalExecutionPlan(route: AgentRouteDecision): AgentPlanStep[] {
  if (route.intentKind === 'OPEN_APP') {
    return [
      { kind: 'OPEN_APP', label: `Open ${route.targetApp}`, targetApp: route.targetApp, query: '' },
      { kind: 'VERIFY_PACKAGE', label: `Verify ${route.targetApp}`, targetApp: route.targetApp, query: '' },
    ];
  }
  if (route.intentKind === 'OPEN_APP_AND_SEARCH') {
    const steps: AgentPlanStep[] = [
      { kind: 'OPEN_APP', label: `Open ${route.targetApp}`, targetApp: route.targetApp, query: route.query },
      { kind: 'OPEN_SEARCH_UI', label: 'Open search bar', targetApp: route.targetApp, query: route.query },
    ];
    if (route.query) {
      steps.push(
        { kind: 'TYPE_QUERY_AND_SUBMIT', label: `Search "${route.query}"`, targetApp: route.targetApp, query: route.query },
        { kind: 'VERIFY_SEARCH_RESULTS', label: 'Verify search results', targetApp: route.targetApp, query: route.query },
      );
    }
    return steps;
  }
  if (route.intentKind === 'SEARCH_CURRENT_APP') {
    return [
      { kind: 'OPEN_SEARCH_UI', label: 'Locate search input', targetApp: '', query: route.query },
      { kind: 'TYPE_QUERY_AND_SUBMIT', label: `Search "${route.query}"`, targetApp: '', query: route.query },
      { kind: 'VERIFY_SEARCH_RESULTS', label: 'Verify search results', targetApp: '', query: route.query },
    ];
  }
  if (route.intentKind === 'CLICK_NAMED_CONTROL') {
    return [{ kind: 'CLICK_NAMED_CONTROL', label: `Tap "${route.targetLabel}"`, targetApp: '', query: route.targetLabel }];
  }
  if (route.intentKind === 'SCROLL') {
    return [{ kind: 'SCROLL', label: `Scroll ${route.direction.toLowerCase()}`, targetApp: '', query: route.direction }];
  }
  if (route.intentKind === 'GO_HOME' || route.intentKind === 'GO_BACK' || route.intentKind === 'OPEN_RECENTS') {
    return [{ kind: 'GLOBAL_NAV', label: route.intentKind, targetApp: '', query: route.intentKind }];
  }
  return [];
}

export function applyPrivacyPauseTransition(): PrivacyPauseResult {
  return {
    privacyPaused: true,
    status: 'paused',
    statusMessage: 'Screen access paused.',
    cancelPendingRequests: true,
    clearCachedScreenshot: true,
    agentActive: false,
  };
}

export function isSafeNavigationMemoryEntry(packageName: string, selectorId: string, label: string): boolean {
  const pkg = String(packageName || '').trim().toLowerCase();
  if (!pkg) return false;
  if (
    pkg.includes('whatsapp') ||
    pkg.includes('telegram') ||
    pkg.includes('messages') ||
    pkg.includes('paisa') ||
    pkg.includes('phonepe') ||
    pkg.includes('paytm') ||
    pkg.includes('bank') ||
    pkg.includes('authenticator') ||
    pkg.includes('1password') ||
    pkg.includes('bitwarden') ||
    pkg.includes('systemui')
  ) {
    return false;
  }
  const combined = `${selectorId} ${label}`.toLowerCase();
  return !SENSITIVE_MEMORY_TOKENS.some((tok) => combined.includes(tok));
}
