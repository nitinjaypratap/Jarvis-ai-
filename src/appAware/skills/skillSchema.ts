import type { SkillCardRef, SkillSourceFormat } from '../automation/types';

export type SkillRouteHint = 'FAST_INTENT' | 'SKILL_DOC' | 'VISUAL_FALLBACK';

export type SkillSafetyLevel = 'SAFE' | 'CONFIRM' | 'BLOCKED';

export type SkillStepType =
  | 'OPEN_INTENT'
  | 'DEEP_LINK'
  | 'TAP_TEXT'
  | 'TYPE_TEXT'
  | 'SCROLL'
  | 'WAIT'
  | 'SCREEN_CHECK';

export interface SkillStep {
  readonly type: SkillStepType;
  readonly target: string;
  readonly value?: string;
  readonly note?: string;
}

export interface SkillAction {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly triggers: readonly string[];
  readonly routeHint: SkillRouteHint;
  readonly safetyLevel: SkillSafetyLevel;
  readonly steps: readonly SkillStep[];
}

export interface SkillCard {
  readonly id: string;
  readonly appId: string;
  readonly packageName: string | null;
  readonly displayName: string;
  readonly version: string;
  readonly enabled: boolean;
  readonly sourceFormat: SkillSourceFormat;
  readonly updatedAt: number;
  readonly isStarter?: boolean;
  readonly actions: readonly SkillAction[];
}

export type SkillValidationResult =
  | { readonly ok: true; readonly card: SkillCard }
  | { readonly ok: false; readonly errors: readonly string[] };

/**
 * Clean Phase 04 extension hook for Cloud AI PDF -> JSON SkillCard conversion.
 * No heavy PDF parser dependency is included in Phase 02.
 */
export interface PdfToSkillConverter {
  convertPdfToSkillCard(input: {
    fileName: string;
    appIdHint?: string;
    packageNameHint?: string | null;
    rawBytes: Uint8Array;
  }): Promise<SkillValidationResult>;
}

const VALID_SOURCE_FORMATS: readonly SkillSourceFormat[] = [
  'JSON',
  'MARKDOWN',
  'PDF_CONVERTED',
];

const VALID_ROUTE_HINTS: readonly SkillRouteHint[] = [
  'FAST_INTENT',
  'SKILL_DOC',
  'VISUAL_FALLBACK',
];

const VALID_SAFETY_LEVELS: readonly SkillSafetyLevel[] = [
  'SAFE',
  'CONFIRM',
  'BLOCKED',
];

const VALID_STEP_TYPES: readonly SkillStepType[] = [
  'OPEN_INTENT',
  'DEEP_LINK',
  'TAP_TEXT',
  'TYPE_TEXT',
  'SCROLL',
  'WAIT',
  'SCREEN_CHECK',
];

export function toSkillCardRef(card: SkillCard): SkillCardRef {
  return {
    appId: card.appId,
    packageName: card.packageName,
    version: card.version,
    sourceFormat: card.sourceFormat,
  };
}

export function slugifySkillToken(input: string, fallback = 'item'): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return slug || fallback;
}

export function formatSkillStepPreview(step: SkillStep): string {
  const valuePart = step.value ? ` = "${step.value}"` : '';
  const notePart = step.note ? ` (${step.note})` : '';
  return `${step.type}: ${step.target}${valuePart}${notePart}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Strictly validates an unknown object into a safe, strongly typed SkillCard.
 * Returns readable field errors and never throws on malformed data.
 */
export function validateSkillCard(input: unknown): SkillValidationResult {
  const errors: string[] = [];
  if (!isRecord(input)) {
    return { ok: false, errors: ['Skill card must be a JSON object.'] };
  }

  const id = typeof input.id === 'string' ? input.id.trim() : '';
  if (!id) errors.push('Missing or empty "id" field.');

  const appId = typeof input.appId === 'string' ? input.appId.trim() : '';
  if (!appId) errors.push('Missing or empty "appId" field.');

  let packageName: string | null = null;
  if (input.packageName === null || input.packageName === undefined || input.packageName === '') {
    packageName = null;
  } else if (typeof input.packageName === 'string') {
    packageName = input.packageName.trim() || null;
  } else {
    errors.push('"packageName" must be a string or null.');
  }

  const displayName = typeof input.displayName === 'string' ? input.displayName.trim() : '';
  if (!displayName) errors.push('Missing or empty "displayName" field.');

  const version = typeof input.version === 'string' ? input.version.trim() : '';
  if (!version) errors.push('Missing or empty "version" field.');

  const enabled = typeof input.enabled === 'boolean' ? input.enabled : true;
  if (input.enabled !== undefined && typeof input.enabled !== 'boolean') {
    errors.push('"enabled" must be a boolean (true/false).');
  }

  const rawFormat =
    typeof input.sourceFormat === 'string' ? input.sourceFormat.trim().toUpperCase() : 'JSON';
  if (!(VALID_SOURCE_FORMATS as readonly string[]).includes(rawFormat)) {
    errors.push(
      `Invalid "sourceFormat": "${rawFormat}". Expected one of ${VALID_SOURCE_FORMATS.join(', ')}.`,
    );
  }
  const sourceFormat = ((VALID_SOURCE_FORMATS as readonly string[]).includes(rawFormat)
    ? rawFormat
    : 'JSON') as SkillSourceFormat;

  const updatedAt =
    typeof input.updatedAt === 'number' && Number.isFinite(input.updatedAt) && input.updatedAt > 0
      ? input.updatedAt
      : Date.now();

  const isStarter = typeof input.isStarter === 'boolean' ? input.isStarter : undefined;

  if (!Array.isArray(input.actions) || input.actions.length === 0) {
    errors.push('"actions" must be a non-empty array.');
  }

  const actions: SkillAction[] = [];
  if (Array.isArray(input.actions)) {
    const seenActionIds = new Set<string>();
    input.actions.forEach((rawAction, actionIdx) => {
      const prefix = `actions[${actionIdx}]`;
      if (!isRecord(rawAction)) {
        errors.push(`${prefix} must be an object.`);
        return;
      }

      const actionId = typeof rawAction.id === 'string' ? rawAction.id.trim() : '';
      if (!actionId) {
        errors.push(`${prefix}.id is required.`);
      } else if (seenActionIds.has(actionId)) {
        errors.push(`${prefix}.id "${actionId}" is duplicated.`);
      } else {
        seenActionIds.add(actionId);
      }

      const name = typeof rawAction.name === 'string' ? rawAction.name.trim() : '';
      if (!name) errors.push(`${prefix}.name is required.`);

      const description =
        typeof rawAction.description === 'string' ? rawAction.description.trim() : name;

      if (!Array.isArray(rawAction.triggers)) {
        errors.push(`${prefix}.triggers must be an array of strings.`);
      }
      const triggers = Array.isArray(rawAction.triggers)
        ? rawAction.triggers
            .filter((t): t is string => typeof t === 'string')
            .map((t) => t.trim())
            .filter(Boolean)
        : [];
      if (triggers.length === 0) {
        errors.push(`${prefix}.triggers must contain at least one non-empty trigger phrase.`);
      }

      const rawRoute =
        typeof rawAction.routeHint === 'string'
          ? rawAction.routeHint.trim().toUpperCase()
          : '';
      if (!(VALID_ROUTE_HINTS as readonly string[]).includes(rawRoute)) {
        errors.push(
          `${prefix}.routeHint must be one of ${VALID_ROUTE_HINTS.join(', ')}.`,
        );
      }

      const rawSafety =
        typeof rawAction.safetyLevel === 'string'
          ? rawAction.safetyLevel.trim().toUpperCase()
          : '';
      if (!(VALID_SAFETY_LEVELS as readonly string[]).includes(rawSafety)) {
        errors.push(
          `${prefix}.safetyLevel must be one of ${VALID_SAFETY_LEVELS.join(', ')}.`,
        );
      }

      if (!Array.isArray(rawAction.steps) || rawAction.steps.length === 0) {
        errors.push(`${prefix}.steps must be a non-empty array.`);
      }

      const steps: SkillStep[] = [];
      if (Array.isArray(rawAction.steps)) {
        rawAction.steps.forEach((rawStep, stepIdx) => {
          const stepPrefix = `${prefix}.steps[${stepIdx}]`;
          if (!isRecord(rawStep)) {
            errors.push(`${stepPrefix} must be an object.`);
            return;
          }
          const rawType =
            typeof rawStep.type === 'string' ? rawStep.type.trim().toUpperCase() : '';
          if (!(VALID_STEP_TYPES as readonly string[]).includes(rawType)) {
            errors.push(
              `${stepPrefix}.type "${rawType || '(empty)'}" is invalid. Expected one of ${VALID_STEP_TYPES.join(', ')}.`,
            );
          }
          const target = typeof rawStep.target === 'string' ? rawStep.target.trim() : '';
          if (!target) {
            errors.push(`${stepPrefix}.target is required.`);
          }
          const value =
            typeof rawStep.value === 'string' && rawStep.value.trim().length > 0
              ? rawStep.value.trim()
              : undefined;
          const note =
            typeof rawStep.note === 'string' && rawStep.note.trim().length > 0
              ? rawStep.note.trim()
              : undefined;

          if ((VALID_STEP_TYPES as readonly string[]).includes(rawType) && target) {
            steps.push({
              type: rawType as SkillStepType,
              target,
              ...(value !== undefined ? { value } : {}),
              ...(note !== undefined ? { note } : {}),
            });
          }
        });
      }

      if (
        actionId &&
        name &&
        triggers.length > 0 &&
        (VALID_ROUTE_HINTS as readonly string[]).includes(rawRoute) &&
        (VALID_SAFETY_LEVELS as readonly string[]).includes(rawSafety) &&
        steps.length > 0
      ) {
        actions.push({
          id: actionId,
          name,
          description,
          triggers,
          routeHint: rawRoute as SkillRouteHint,
          safetyLevel: rawSafety as SkillSafetyLevel,
          steps,
        });
      }
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    card: {
      id,
      appId,
      packageName,
      displayName,
      version,
      enabled,
      sourceFormat,
      updatedAt,
      ...(isStarter !== undefined ? { isStarter } : {}),
      actions,
    },
  };
}

/**
 * Safely parses a JSON string into a validated SkillCard.
 */
export function parseJsonSkillCard(rawJson: string): SkillValidationResult {
  const trimmed = rawJson.trim();
  if (!trimmed) {
    return { ok: false, errors: ['Skill JSON input is empty.'] };
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return validateSkillCard(parsed);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Syntax error';
    return { ok: false, errors: [`Invalid JSON syntax: ${detail}`] };
  }
}

interface MarkdownDraftAction {
  name: string;
  id?: string;
  description?: string;
  triggers: string[];
  routeHint: string;
  safetyLevel: string;
  steps: Array<{
    type: string;
    target: string;
    value?: string;
    note?: string;
  }>;
}

/**
 * Lightweight Markdown -> SkillCard parser using headings and bullets.
 *
 * Example syntax:
 * # YouTube Quick Skill
 * - id: youtube_custom
 * - appId: com.google.android.youtube
 * - packageName: com.google.android.youtube
 * - version: 1.0.0
 *
 * ## Play Music
 * - description: Search and open music on YouTube
 * - triggers: play music, music video, open song
 * - route: SKILL_DOC
 * - safety: SAFE
 * - step: DEEP_LINK | youtube://results | music | Opens search results
 */
export function parseMarkdownSkillCard(mdText: string): SkillValidationResult {
  const trimmed = mdText.trim();
  if (!trimmed) {
    return { ok: false, errors: ['Markdown skill document is empty.'] };
  }

  const lines = trimmed.split(/\r?\n/);
  let id = '';
  let appId = '';
  let packageName: string | null = null;
  let displayName = '';
  let version = '1.0.0';
  let enabled = true;

  const draftActions: MarkdownDraftAction[] = [];
  let current: MarkdownDraftAction | null = null;

  const commitCurrent = () => {
    if (current) {
      draftActions.push(current);
      current = null;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // # Heading -> card displayName
    if (/^#\s+/.test(line) && !/^##/.test(line)) {
      displayName = line.replace(/^#\s+/, '').trim();
      continue;
    }

    // ## Heading -> new action section
    if (/^##\s+/.test(line)) {
      commitCurrent();
      const actionName = line.replace(/^##\s+/, '').trim();
      current = {
        name: actionName,
        triggers: [],
        routeHint: 'SKILL_DOC',
        safetyLevel: 'SAFE',
        steps: [],
      };
      continue;
    }

    // Accept bullet lines (- key: val / * key: val) or bare key: val metadata lines
    const normalized = line.replace(/^[-*]\s+/, '');
    const colonIdx = normalized.indexOf(':');
    if (colonIdx <= 0) continue;

    const key = normalized.slice(0, colonIdx).trim().toLowerCase().replace(/[\s_-]+/g, '');
    const val = normalized.slice(colonIdx + 1).trim();
    if (!val) continue;

    if (!current) {
      if (key === 'id') id = val;
      else if (key === 'appid') appId = val;
      else if (key === 'packagename' || key === 'package') {
        packageName = val.toLowerCase() === 'null' ? null : val;
      } else if (key === 'displayname' || key === 'name' || key === 'title') {
        displayName = val;
      } else if (key === 'version') version = val;
      else if (key === 'enabled') enabled = val.toLowerCase() !== 'false';
      continue;
    }

    if (key === 'id') {
      current.id = val;
    } else if (key === 'description' || key === 'desc') {
      current.description = val;
    } else if (key === 'triggers' || key === 'trigger') {
      const items = val
        .split(/[,;]/)
        .map((t) => t.trim())
        .filter(Boolean);
      current.triggers.push(...items);
    } else if (key === 'route' || key === 'routehint') {
      current.routeHint = val.toUpperCase();
    } else if (key === 'safety' || key === 'safetylevel') {
      current.safetyLevel = val.toUpperCase();
    } else if (key === 'step' || key === 'steps') {
      const parts = val.split('|').map((p) => p.trim());
      if (parts.length >= 2) {
        current.steps.push({
          type: parts[0].toUpperCase(),
          target: parts[1],
          ...(parts[2] ? { value: parts[2] } : {}),
          ...(parts[3] ? { note: parts[3] } : {}),
        });
      } else {
        current.steps.push({
          type: 'TAP_TEXT',
          target: val,
        });
      }
    }
  }

  commitCurrent();

  const resolvedAppId = appId || packageName || '';
  const resolvedId =
    id ||
    (resolvedAppId && displayName
      ? `${slugifySkillToken(resolvedAppId)}_${slugifySkillToken(displayName)}`
      : '');

  const candidate = {
    id: resolvedId,
    appId: resolvedAppId,
    packageName,
    displayName,
    version,
    enabled,
    sourceFormat: 'MARKDOWN' as const,
    updatedAt: Date.now(),
    actions: draftActions.map((act) => ({
      id: act.id || slugifySkillToken(act.name, 'action'),
      name: act.name,
      description: act.description || act.name,
      triggers: act.triggers,
      routeHint: act.routeHint,
      safetyLevel: act.safetyLevel,
      steps: act.steps,
    })),
  };

  return validateSkillCard(candidate);
}
