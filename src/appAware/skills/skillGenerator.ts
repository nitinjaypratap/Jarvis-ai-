import {
  callSkillAi,
  extractJsonObject,
  type SkillAiCallOptions,
  type SkillAiCallResult,
  type SkillAiConfig,
} from './skillAiClient';
import {
  slugifySkillToken,
  validateSkillCard,
  type PdfToSkillConverter,
  type SkillAction,
  type SkillCard,
  type SkillSafetyLevel,
  type SkillValidationResult,
} from './skillSchema';

export interface SafetyUpgradeNote {
  readonly actionId: string;
  readonly actionName: string;
  readonly from: SkillSafetyLevel;
  readonly to: SkillSafetyLevel;
  readonly reason: string;
}

export type SkillGenerationResult =
  | {
      readonly ok: true;
      readonly card: SkillCard;
      readonly safetyUpgrades: readonly SafetyUpgradeNote[];
    }
  | { readonly ok: false; readonly errors: readonly string[] };

export interface AppSkillGenerationInput {
  readonly appId: string;
  readonly displayName: string;
  readonly packageName?: string | null;
  readonly description: string;
}

export interface DocSkillConversionInput {
  readonly appId: string;
  readonly displayName: string;
  readonly packageName?: string | null;
  readonly sourceText: string;
  readonly sourceName?: string;
}

export interface SkillGeneratorDeps extends SkillAiCallOptions {
  aiCaller?: (
    systemPrompt: string,
    userPrompt: string,
    config: SkillAiConfig,
    options?: SkillAiCallOptions,
  ) => Promise<SkillAiCallResult>;
}

const DESTRUCTIVE_VERB_PATTERN =
  /\b(delete|remove|uninstall|wipe|factory\s+reset|clear\s+all|erase|destroy|format\s+device)\b/i;

const SENSITIVE_VERB_PATTERN =
  /\b(send|post|publish|reply|call|pay|buy|purchase|transfer|checkout|log\s*out|sign\s*out|change\s+password|reset\s+password)\b/i;

const SKILL_CARD_SYSTEM_PROMPT = `You are a mobile automation Skill Card architect.
Return ONLY a single valid JSON object (no prose, no markdown fences) matching this exact schema:
{
  "id": "lowercase_snake_id",
  "appId": "com.example.app",
  "packageName": "com.example.app",
  "displayName": "Human Friendly Name",
  "version": "1.0.0",
  "enabled": true,
  "sourceFormat": "JSON",
  "actions": [
    {
      "id": "action_snake_id",
      "name": "Short Action Name",
      "description": "Clear one-line summary",
      "triggers": ["phrase one", "phrase two"],
      "routeHint": "FAST_INTENT" | "SKILL_DOC" | "VISUAL_FALLBACK",
      "safetyLevel": "SAFE" | "CONFIRM" | "BLOCKED",
      "steps": [
        { "type": "OPEN_INTENT" | "DEEP_LINK" | "TAP_TEXT" | "TYPE_TEXT" | "SCROLL" | "WAIT" | "SCREEN_CHECK", "target": "UI label or intent target", "value": "optional", "note": "optional" }
      ]
    }
  ]
}
Rules:
- Keep triggers natural, concise (1-4 words), and distinct per action.
- Mark destructive actions (delete/remove/uninstall/wipe/reset) as BLOCKED.
- Mark outbound/sensitive actions (send/post/pay/buy/transfer/call/logout/password) as CONFIRM.
- Never invent API keys or private credentials.`;

/**
 * Deterministic safety post-processor. NEVER trusts the LLM alone for safety ratings.
 * Upgrades any destructive action to BLOCKED and any external/sensitive action to CONFIRM.
 */
export function enforceSafetyDefaults(card: SkillCard): {
  card: SkillCard;
  upgrades: SafetyUpgradeNote[];
} {
  const upgrades: SafetyUpgradeNote[] = [];

  const nextActions: SkillAction[] = card.actions.map((action) => {
    const scanText = [
      action.name,
      action.description,
      action.triggers.join(' '),
      action.steps.map((s) => `${s.target} ${s.value ?? ''} ${s.note ?? ''}`).join(' '),
    ].join(' ');

    const original = action.safetyLevel;
    let enforced: SkillSafetyLevel = original;
    let reason = '';

    const destructiveMatch = scanText.match(DESTRUCTIVE_VERB_PATTERN);
    const sensitiveMatch = scanText.match(SENSITIVE_VERB_PATTERN);

    if (destructiveMatch) {
      if (original !== 'BLOCKED') {
        enforced = 'BLOCKED';
        reason = `Destructive keyword "${destructiveMatch[0]}" forced to BLOCKED.`;
      }
    } else if (sensitiveMatch) {
      if (original === 'SAFE') {
        enforced = 'CONFIRM';
        reason = `Sensitive/outbound keyword "${sensitiveMatch[0]}" upgraded to CONFIRM.`;
      }
    }

    if (enforced !== original) {
      upgrades.push({
        actionId: action.id,
        actionName: action.name,
        from: original,
        to: enforced,
        reason,
      });
    }

    return enforced === original ? action : { ...action, safetyLevel: enforced };
  });

  return {
    card: {
      ...card,
      actions: nextActions,
    },
    upgrades,
  };
}

/**
 * Zero-Key offline starter Skill Card generator so users without an API key
 * can still scaffold, edit, and test a valid Skill Card immediately.
 */
export function buildTemplateSkillCard(appInfo: {
  appId: string;
  displayName: string;
  packageName?: string | null;
}): SkillCard {
  const cleanAppId = appInfo.appId.trim() || 'custom_app';
  const cleanName = appInfo.displayName.trim() || 'Custom App';
  const cleanPkg =
    appInfo.packageName !== undefined
      ? appInfo.packageName?.trim() || null
      : cleanAppId.includes('.')
        ? cleanAppId
        : null;

  const baseSlug = slugifySkillToken(cleanAppId, 'custom');

  return {
    id: `${baseSlug}_template`,
    appId: cleanAppId,
    packageName: cleanPkg,
    displayName: `${cleanName} (Template)`,
    version: '1.0.0',
    enabled: true,
    sourceFormat: 'JSON',
    updatedAt: Date.now(),
    isStarter: false,
    actions: [
      {
        id: `${baseSlug}_open`,
        name: `Open ${cleanName}`,
        description: `Launch ${cleanName} on the device.`,
        triggers: [`open ${cleanName.toLowerCase()}`, `launch ${cleanName.toLowerCase()}`],
        routeHint: 'FAST_INTENT',
        safetyLevel: 'SAFE',
        steps: [
          {
            type: 'OPEN_INTENT',
            target: cleanPkg || cleanAppId,
            note: 'Replace with allowlisted intent or deep link as needed',
          },
          {
            type: 'SCREEN_CHECK',
            target: `${cleanName} home screen`,
          },
        ],
      },
      {
        id: `${baseSlug}_search`,
        name: `Search in ${cleanName}`,
        description: `Tap search and enter a query inside ${cleanName}.`,
        triggers: [`search ${cleanName.toLowerCase()}`, 'find item', 'search'],
        routeHint: 'SKILL_DOC',
        safetyLevel: 'SAFE',
        steps: [
          {
            type: 'TAP_TEXT',
            target: 'Search',
            note: 'Focus search input (Visual Fallback)',
          },
          {
            type: 'TYPE_TEXT',
            target: 'Search box',
            value: '<query>',
          },
        ],
      },
      {
        id: `${baseSlug}_send_action`,
        name: `Submit / Send in ${cleanName}`,
        description: 'Sensitive action requiring user confirmation before execution.',
        triggers: ['send item', 'submit form'],
        routeHint: 'SKILL_DOC',
        safetyLevel: 'CONFIRM',
        steps: [
          {
            type: 'TAP_TEXT',
            target: 'Send',
            note: 'Safety confirmation required first',
          },
        ],
      },
    ],
  };
}

function finalizeGeneratedCard(
  rawAiText: string,
  overrides: {
    appId: string;
    displayName: string;
    packageName?: string | null;
    sourceFormat: 'JSON' | 'PDF_CONVERTED';
  },
): SkillGenerationResult {
  const extracted = extractJsonObject(rawAiText);
  if (!extracted.ok) {
    return { ok: false, errors: [extracted.error] };
  }

  const rawObj = extracted.data as Record<string, unknown>;
  const cleanAppId = overrides.appId.trim() || (typeof rawObj.appId === 'string' ? rawObj.appId : '');
  const cleanName =
    overrides.displayName.trim() ||
    (typeof rawObj.displayName === 'string' ? rawObj.displayName : '');
  const cleanPkg =
    overrides.packageName !== undefined
      ? overrides.packageName?.trim() || null
      : typeof rawObj.packageName === 'string'
        ? rawObj.packageName.trim() || null
        : cleanAppId.includes('.')
          ? cleanAppId
          : null;

  const candidate = {
    ...rawObj,
    id:
      typeof rawObj.id === 'string' && rawObj.id.trim()
        ? rawObj.id.trim()
        : `${slugifySkillToken(cleanAppId || cleanName)}_ai`,
    appId: cleanAppId,
    packageName: cleanPkg,
    displayName: cleanName,
    version:
      typeof rawObj.version === 'string' && rawObj.version.trim()
        ? rawObj.version.trim()
        : '1.0.0',
    enabled: true,
    sourceFormat: overrides.sourceFormat,
    updatedAt: Date.now(),
    isStarter: false,
  };

  const validated = validateSkillCard(candidate);
  if (!validated.ok) {
    return { ok: false, errors: validated.errors };
  }

  const enforced = enforceSafetyDefaults(validated.card);
  return {
    ok: true,
    card: enforced.card,
    safetyUpgrades: enforced.upgrades,
  };
}

/**
 * Generates a draft Skill Card from a short user description of an app.
 * Never saves automatically — caller displays preview before saving.
 */
export async function generateSkillFromApp(
  input: AppSkillGenerationInput,
  config: SkillAiConfig,
  deps: SkillGeneratorDeps = {},
): Promise<SkillGenerationResult> {
  if (!input.appId.trim() || !input.displayName.trim()) {
    return { ok: false, errors: ['App ID and Display Name are required.'] };
  }
  if (!input.description.trim()) {
    return { ok: false, errors: ['Please describe the actions you want JARVIS to learn.'] };
  }

  const caller = deps.aiCaller ?? callSkillAi;
  const userPrompt = [
    `App Display Name: ${input.displayName.trim()}`,
    `App ID: ${input.appId.trim()}`,
    `Package Name: ${input.packageName?.trim() || 'null'}`,
    `Source Format: JSON`,
    `Requested Actions / Guide:`,
    input.description.trim(),
  ].join('\n');

  const aiResult = await caller(SKILL_CARD_SYSTEM_PROMPT, userPrompt, config, deps);
  if (!aiResult.ok) {
    return { ok: false, errors: [aiResult.error] };
  }

  return finalizeGeneratedCard(aiResult.text, {
    appId: input.appId,
    displayName: input.displayName,
    packageName: input.packageName,
    sourceFormat: 'JSON',
  });
}

/**
 * Converts guide text (from .pdf, .txt, .md, or pasted prose) into a validated
 * SkillCard tagged with sourceFormat: 'PDF_CONVERTED'.
 */
export async function convertDocToSkillCard(
  input: DocSkillConversionInput,
  config: SkillAiConfig,
  deps: SkillGeneratorDeps = {},
): Promise<SkillGenerationResult> {
  if (!input.appId.trim() || !input.displayName.trim()) {
    return { ok: false, errors: ['App ID and Display Name are required.'] };
  }
  const cleanText = input.sourceText.trim();
  if (!cleanText) {
    return {
      ok: false,
      errors: [
        'Document text is empty. Paste readable instructions or upload a text-based .pdf / .md / .txt file.',
      ],
    };
  }

  const clippedText = cleanText.slice(0, 12_000);
  const caller = deps.aiCaller ?? callSkillAi;
  const userPrompt = [
    `Convert the following app guide into a Skill Card JSON object.`,
    `App Display Name: ${input.displayName.trim()}`,
    `App ID: ${input.appId.trim()}`,
    `Package Name: ${input.packageName?.trim() || 'null'}`,
    `Document Name: ${input.sourceName?.trim() || 'pasted-guide'}`,
    `Set sourceFormat to "PDF_CONVERTED".`,
    ``,
    `--- DOCUMENT START ---`,
    clippedText,
    `--- DOCUMENT END ---`,
  ].join('\n');

  const aiResult = await caller(SKILL_CARD_SYSTEM_PROMPT, userPrompt, config, deps);
  if (!aiResult.ok) {
    return { ok: false, errors: [aiResult.error] };
  }

  return finalizeGeneratedCard(aiResult.text, {
    appId: input.appId,
    displayName: input.displayName,
    packageName: input.packageName,
    sourceFormat: 'PDF_CONVERTED',
  });
}

function unescapePdfString(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\n')
    .replace(/\\t/g, ' ')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\');
}

/**
 * Lightweight zero-dependency PDF text extractor.
 * Extracts literal PDF text strings inside Tj/TJ operators when uncompressed.
 * If the PDF is scanned, encrypted, or binary-compressed without readable text,
 * returns a helpful error prompting the user to paste the guide text directly.
 */
export function extractReadableTextFromPdfBytes(
  rawBytes: Uint8Array,
): { readonly ok: true; readonly text: string } | { readonly ok: false; readonly error: string } {
  if (!rawBytes || rawBytes.byteLength === 0) {
    return {
      ok: false,
      error: 'The selected file is empty. Please choose a valid .pdf, .txt, or .md file.',
    };
  }

  const decoder = new TextDecoder('latin1');
  const raw = decoder.decode(rawBytes);

  // If the input looks like plain text (not a %PDF binary header), accept directly
  const isPdfHeader = raw.slice(0, 16).includes('%PDF-');
  if (!isPdfHeader) {
    const utf8Text = new TextDecoder('utf-8', { fatal: false }).decode(rawBytes).trim();
    const printableCount = (utf8Text.match(/[A-Za-z0-9]/g) ?? []).length;
    if (utf8Text.length >= 10 && printableCount / Math.max(utf8Text.length, 1) > 0.35) {
      return { ok: true, text: utf8Text };
    }
    return {
      ok: false,
      error:
        'This file does not contain readable text. For scanned/image PDFs or binary files, please copy and paste the guide text directly.',
    };
  }

  const chunks: string[] = [];

  // Extract text from literal strings before Tj operators: (Hello world) Tj
  const tjRegex = /\(((?:\\.|[^\\()])+)\)\s*Tj/g;
  let match: RegExpExecArray | null;
  while ((match = tjRegex.exec(raw)) !== null) {
    chunks.push(unescapePdfString(match[1]));
  }

  // Extract text from TJ arrays: [(Hello) -20 (world)] TJ
  const tjArrayRegex = /\[((?:[^[\]]|\((?:\\.|[^\\()])*\))*)\]\s*TJ/g;
  while ((match = tjArrayRegex.exec(raw)) !== null) {
    const inner = match[1];
    const strRegex = /\(((?:\\.|[^\\()])+)\)/g;
    let innerMatch: RegExpExecArray | null;
    const parts: string[] = [];
    while ((innerMatch = strRegex.exec(inner)) !== null) {
      parts.push(unescapePdfString(innerMatch[1]));
    }
    if (parts.length > 0) chunks.push(parts.join(' '));
  }

  const combined = chunks
    .join('\n')
    .replace(/[^\x20-\x7E\n]+/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const alnumCount = (combined.match(/[A-Za-z0-9]/g) ?? []).length;
  if (alnumCount < 12) {
    return {
      ok: false,
      error:
        'Could not extract readable text from this PDF (it may be scanned, image-based, or compressed). Please paste the guide text into the editor below.',
    };
  }

  return { ok: true, text: combined };
}

/**
 * Concrete Phase 04 implementation of the Phase 02 PdfToSkillConverter contract.
 */
export class SkillPdfToSkillConverter implements PdfToSkillConverter {
  private readonly getConfig: () => SkillAiConfig;
  private readonly deps: SkillGeneratorDeps;

  constructor(getConfig: () => SkillAiConfig, deps: SkillGeneratorDeps = {}) {
    this.getConfig = getConfig;
    this.deps = deps;
  }

  public async convertPdfToSkillCard(input: {
    fileName: string;
    appIdHint?: string;
    packageNameHint?: string | null;
    rawBytes: Uint8Array;
  }): Promise<SkillValidationResult> {
    const extracted = extractReadableTextFromPdfBytes(input.rawBytes);
    if (!extracted.ok) {
      return { ok: false, errors: [extracted.error] };
    }

    const fallbackName = input.fileName
      .replace(/\.(pdf|md|markdown|txt)$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim() || 'Converted App';
    const appId = input.appIdHint?.trim() || slugifySkillToken(fallbackName, 'converted_app');

    const res = await convertDocToSkillCard(
      {
        appId,
        displayName: fallbackName,
        packageName: input.packageNameHint ?? (appId.includes('.') ? appId : null),
        sourceText: extracted.text,
        sourceName: input.fileName,
      },
      this.getConfig(),
      this.deps,
    );

    if (!res.ok) return res;
    return { ok: true, card: res.card };
  }
}
