import type {
  ArenaAttachment,
  ArenaBattleContender,
  ArenaBattleCriterion,
  ArenaBattleRun,
  ArenaBattleStanding,
  ArenaBattleVoteType,
  ArenaLanguage,
  ArenaOutputMode,
  ArenaPrivacyMode,
  ArenaProviderId,
} from '../types/arena';

export const BATTLE_RUNS_STORAGE_KEY = 'jarvis_arena_battle_runs_v1';
const MAX_STORED_BATTLES = 25;

export const BATTLE_EVAL_CRITERIA: Array<{
  id: ArenaBattleCriterion;
  label: string;
}> = [
  { id: 'accuracy', label: 'Accuracy' },
  { id: 'clarity', label: 'Clarity' },
  { id: 'speed', label: 'Speed' },
  { id: 'code_quality', label: 'Code Quality' },
  { id: 'reasoning', label: 'Reasoning' },
];

const VALID_BATTLE_CRITERIA = new Set<ArenaBattleCriterion>(
  BATTLE_EVAL_CRITERIA.map((c) => c.id),
);

export function sanitizeBattleCriteria(
  criteria?: ArenaBattleCriterion[],
): ArenaBattleCriterion[] {
  if (!Array.isArray(criteria) || criteria.length === 0) return [];
  const seen = new Set<ArenaBattleCriterion>();
  const result: ArenaBattleCriterion[] = [];
  for (const item of criteria) {
    if (VALID_BATTLE_CRITERIA.has(item) && !seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
}

export const ADMIN_BATTLE_STARTERS: Array<{
  id: string;
  label: string;
  prompt: string;
}> = [
  {
    id: 'battle-arch',
    label: 'Microservices vs Modular Monolith',
    prompt:
      'Compare Microservices vs Modular Monolith for a 10-engineer AI SaaS team across latency, deployment complexity, debugging, and scaling.',
  },
  {
    id: 'battle-code',
    label: 'Python Async vs Go Concurrency',
    prompt:
      'Write a concurrent URL health-checker comparison in Python asyncio vs Go goroutines, highlighting error handling and throughput trade-offs.',
  },
  {
    id: 'battle-rag',
    label: 'Hybrid RAG vs Long-Context Prompting',
    prompt:
      'When should an AI engineer choose Hybrid Vector+BM25 RAG over 1M-token long-context prompting? Give concrete latency and cost rules.',
  },
  {
    id: 'battle-hinglish',
    label: 'Hinglish Startup Tech Stack',
    prompt:
      'Simple Hinglish mein ek AI startup MVP ke liye best backend aur database stack recommend karo with clear pros and cons.',
  },
];

export function createBattleId(prefix = 'battle'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function deriveBattleTitle(prompt: string): string {
  const cleaned = prompt.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Untitled AI Battle';
  return cleaned.length > 52 ? `${cleaned.slice(0, 49)}...` : cleaned;
}

export function parseModelIdParts(modelId: string): {
  providerId: ArenaProviderId;
  modelName: string;
} {
  const colonIndex = modelId.indexOf(':');
  if (colonIndex <= 0) {
    return { providerId: 'gemini', modelName: modelId || 'gemini-4-hydrogen' };
  }
  return {
    providerId: modelId.slice(0, colonIndex) as ArenaProviderId,
    modelName: modelId.slice(colonIndex + 1) || modelId,
  };
}

/**
 * Deterministic-or-shuffled contender ordering for Blind Mode so Model A / B positions
 * do not always reveal which provider sits in slot 0.
 */
export function buildBattleContenders(
  modelIds: string[],
  blindMode: boolean,
  shuffleRng?: () => number,
): ArenaBattleContender[] {
  const uniqueIds = Array.from(new Set(modelIds.filter(Boolean)));
  const ordered = [...uniqueIds];

  if (blindMode && ordered.length > 1) {
    const rng = shuffleRng ?? Math.random;
    for (let i = ordered.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
    }
  }

  return ordered.map((modelId, idx) => {
    const { providerId, modelName } = parseModelIdParts(modelId);
    const letter = String.fromCharCode(65 + (idx % 26));
    return {
      id: createBattleId(`c${idx}`),
      slotLabel: `Contender ${letter}`,
      modelId,
      providerId,
      modelName,
      status: 'streaming',
      responseText: '',
    };
  });
}

export function createBattleRun(params: {
  id?: string;
  prompt: string;
  attachments: ArenaAttachment[];
  modelIds: string[];
  outputMode: ArenaOutputMode;
  language: ArenaLanguage;
  privacyMode: ArenaPrivacyMode;
  adminMode: boolean;
  blindMode: boolean;
  shuffleRng?: () => number;
  nowLabel?: string;
}): ArenaBattleRun {
  const nowIso = new Date().toISOString();
  const timeLabel =
    params.nowLabel ||
    new Date().toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

  return {
    id: params.id || createBattleId('battle'),
    prompt: params.prompt,
    attachments: params.attachments,
    outputMode: params.outputMode,
    language: params.language,
    privacyMode: params.privacyMode,
    adminMode: params.adminMode,
    blindMode: params.blindMode,
    revealed: !params.blindMode,
    createdAt: timeLabel,
    updatedAt: nowIso,
    contenders: buildBattleContenders(params.modelIds, params.blindMode, params.shuffleRng),
  };
}

export function applyBattleVote(
  run: ArenaBattleRun,
  vote: ArenaBattleVoteType,
  winnerContenderId?: string,
  criteria?: ArenaBattleCriterion[],
): ArenaBattleRun {
  const winnerContender =
    vote === 'winner' && winnerContenderId
      ? run.contenders.find((c) => c.id === winnerContenderId)
      : undefined;

  if (vote === 'winner' && !winnerContender) {
    return run;
  }

  const nextCriteria =
    criteria !== undefined
      ? sanitizeBattleCriteria(criteria)
      : sanitizeBattleCriteria(run.voteCriteria);

  return {
    ...run,
    vote,
    voteCriteria: nextCriteria.length > 0 ? nextCriteria : undefined,
    winnerContenderId: winnerContender?.id,
    winnerModelId: winnerContender?.modelId,
    revealed: true,
    updatedAt: new Date().toISOString(),
  };
}

export function updateBattleVoteCriteria(
  run: ArenaBattleRun,
  criteria: ArenaBattleCriterion[],
): ArenaBattleRun {
  const cleaned = sanitizeBattleCriteria(criteria);
  return {
    ...run,
    voteCriteria: cleaned.length > 0 ? cleaned : undefined,
    updatedAt: new Date().toISOString(),
  };
}

export interface BattleContenderComparison {
  fastestContenderId?: string;
  fastestLatencyMs?: number;
  longestContenderId?: string;
  longestCharCount: number;
  completedCount: number;
  totalContenders: number;
}

export function getBattleContenderComparison(
  run: ArenaBattleRun,
): BattleContenderComparison {
  let fastestContenderId: string | undefined;
  let fastestLatencyMs: number | undefined;
  let longestContenderId: string | undefined;
  let longestCharCount = 0;
  let completedCount = 0;

  for (const contender of run.contenders) {
    if (contender.status === 'completed') {
      completedCount += 1;
      if (
        typeof contender.latencyMs === 'number' &&
        contender.latencyMs > 0 &&
        (fastestLatencyMs === undefined || contender.latencyMs < fastestLatencyMs)
      ) {
        fastestLatencyMs = contender.latencyMs;
        fastestContenderId = contender.id;
      }
    }

    const trimmedLen = contender.responseText.trim().length;
    if (trimmedLen > longestCharCount) {
      longestCharCount = trimmedLen;
      longestContenderId = contender.id;
    }
  }

  return {
    fastestContenderId,
    fastestLatencyMs,
    longestContenderId,
    longestCharCount,
    completedCount,
    totalContenders: run.contenders.length,
  };
}

export function revealBattleIdentities(run: ArenaBattleRun): ArenaBattleRun {
  if (run.revealed) return run;
  return {
    ...run,
    revealed: true,
    updatedAt: new Date().toISOString(),
  };
}

export function getContenderDisplayTitle(
  contender: ArenaBattleContender,
  revealed: boolean,
): string {
  if (!revealed) {
    return `${contender.slotLabel} (Blind)`;
  }
  return `${contender.providerId.toUpperCase()} · ${contender.modelName}`;
}

export function computeBattleStandings(runs: ArenaBattleRun[]): ArenaBattleStanding[] {
  const map = new Map<
    string,
    {
      modelId: string;
      providerId: ArenaProviderId;
      modelName: string;
      wins: number;
      ties: number;
      losses: number;
      bothBad: number;
      matches: number;
      latencySum: number;
      latencyCount: number;
    }
  >();

  const ensureEntry = (c: ArenaBattleContender) => {
    let entry = map.get(c.modelId);
    if (!entry) {
      entry = {
        modelId: c.modelId,
        providerId: c.providerId,
        modelName: c.modelName,
        wins: 0,
        ties: 0,
        losses: 0,
        bothBad: 0,
        matches: 0,
        latencySum: 0,
        latencyCount: 0,
      };
      map.set(c.modelId, entry);
    }
    return entry;
  };

  for (const run of runs) {
    for (const contender of run.contenders) {
      const entry = ensureEntry(contender);
      if (typeof contender.latencyMs === 'number' && contender.latencyMs > 0) {
        entry.latencySum += contender.latencyMs;
        entry.latencyCount += 1;
      }
      if (!run.vote) continue;
      entry.matches += 1;
      if (run.vote === 'tie') {
        entry.ties += 1;
      } else if (run.vote === 'both_bad') {
        entry.bothBad += 1;
      } else if (run.vote === 'winner') {
        if (run.winnerContenderId === contender.id || run.winnerModelId === contender.modelId) {
          entry.wins += 1;
        } else {
          entry.losses += 1;
        }
      }
    }
  }

  return Array.from(map.values())
    .map((entry) => {
      const decidedMatches = entry.wins + entry.ties + entry.losses + entry.bothBad;
      const winRatePct =
        decidedMatches > 0
          ? Math.round(((entry.wins + entry.ties * 0.5) / decidedMatches) * 100)
          : 0;
      const avgLatencyMs =
        entry.latencyCount > 0 ? Math.round(entry.latencySum / entry.latencyCount) : 0;
      return {
        modelId: entry.modelId,
        providerId: entry.providerId,
        modelName: entry.modelName,
        wins: entry.wins,
        ties: entry.ties,
        losses: entry.losses,
        bothBad: entry.bothBad,
        matches: entry.matches,
        winRatePct,
        avgLatencyMs,
      };
    })
    .sort((a, b) => b.wins - a.wins || b.winRatePct - a.winRatePct || a.avgLatencyMs - b.avgLatencyMs);
}

export function sanitizeBattleRunsForStorage(runs: ArenaBattleRun[]): ArenaBattleRun[] {
  return runs
    .filter((run) => run.contenders.length > 0)
    .slice(0, MAX_STORED_BATTLES)
    .map((run) => ({
      ...run,
      attachments: run.attachments.map((att) => ({
        id: att.id,
        name: att.name,
        mimeType: att.mimeType,
        sizeBytes: att.sizeBytes,
        kind: att.kind,
        textPreview: att.textPreview?.slice(0, 1200),
        source: att.source,
        addedAt: att.addedAt,
      })),
      contenders: run.contenders.map((c) => ({
        ...c,
        status: c.status === 'streaming' ? 'stopped' : c.status,
      })),
    }));
}

export function loadPersistedBattleRuns(): ArenaBattleRun[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(BATTLE_RUNS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ArenaBattleRun =>
        Boolean(item && typeof item === 'object' && typeof (item as ArenaBattleRun).id === 'string' && Array.isArray((item as ArenaBattleRun).contenders)),
    );
  } catch {
    return [];
  }
}

export function savePersistedBattleRuns(runs: ArenaBattleRun[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const sanitized = sanitizeBattleRunsForStorage(runs);
    window.localStorage.setItem(BATTLE_RUNS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
}
