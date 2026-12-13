import type {
  ActionPrimitive,
  AltoActionPlan,
  AltoInputPayload,
  CoordinatePoint,
  IntentCategory,
  NodeBounds,
  PredefinedMacro,
} from '../types/alto';

export const VIVO_T3X_SPECS = {
  model: 'Vivo T3x 5G (V2338)',
  os: 'Android 14 (Funtouch OS 14)',
  width: 1080,
  height: 2408,
  aspectRatio: '20:9',
  topInsetMaxY: 110,
  bottomInsetMinY: 2280,
} as const;

export const VALID_INTENT_CATEGORIES: readonly IntentCategory[] = [
  'PREDEFINED_MACRO',
  'UI_AUTOMATION',
  'SYSTEM_CONTROL',
  'QUERY_RESPONSE',
  'AMBIGUOUS_PROMPT',
];

export const VALID_ACTION_PRIMITIVES: readonly ActionPrimitive[] = [
  'TAP',
  'DOUBLE_TAP',
  'LONG_PRESS',
  'SWIPE',
  'TYPE_TEXT',
  'PRESS_KEY',
  'GLOBAL_ACTION',
  'LAUNCH_APP',
  'WAIT',
  'CALL_PREDEFINED',
  'SPEAK',
];

export function computeNodeCenter(bounds: NodeBounds): CoordinatePoint {
  return {
    x: Math.round((bounds.left + bounds.right) / 2),
    y: Math.round((bounds.top + bounds.bottom) / 2),
  };
}

export interface CoordinateAssessment {
  inDisplayBounds: boolean;
  inTopStatusBarInset: boolean;
  inBottomNavInset: boolean;
  isSafeContentZone: boolean;
  warning: string | null;
}

export function assessCoordinateSafety(point: CoordinatePoint): CoordinateAssessment {
  const inDisplayBounds =
    point.x >= 0 &&
    point.x <= VIVO_T3X_SPECS.width &&
    point.y >= 0 &&
    point.y <= VIVO_T3X_SPECS.height;
  const inTopStatusBarInset = point.y >= 0 && point.y <= VIVO_T3X_SPECS.topInsetMaxY;
  const inBottomNavInset = point.y >= VIVO_T3X_SPECS.bottomInsetMinY && point.y <= VIVO_T3X_SPECS.height;

  let warning: string | null = null;
  if (!inDisplayBounds) {
    warning = `Coordinate (${point.x}, ${point.y}) is outside 1080×2408 display bounds.`;
  } else if (inTopStatusBarInset) {
    warning = `Y=${point.y} falls inside Top Status Bar / Hole Punch inset (0–110).`;
  } else if (inBottomNavInset) {
    warning = `Y=${point.y} falls inside Bottom Navigation inset (2280–2408).`;
  }

  return {
    inDisplayBounds,
    inTopStatusBarInset,
    inBottomNavInset,
    isSafeContentZone: inDisplayBounds && !inTopStatusBarInset && !inBottomNavInset,
    warning,
  };
}

export function extractPlaceholders(template: string): string[] {
  const matches = template.match(/\{([a-zA-Z0-9_]+)\}/g) ?? [];
  const unique = new Set<string>();
  for (const m of matches) {
    unique.add(m.slice(1, -1));
  }
  return Array.from(unique);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildTemplateRegex(template: string): { regex: RegExp; placeholders: string[] } {
  const placeholders: string[] = [];
  const tokenRegex = /\{([a-zA-Z0-9_]+)\}/g;
  let pattern = '^';
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(template)) !== null) {
    const literalSegment = template.slice(lastIndex, match.index);
    pattern += escapeRegex(literalSegment);
    placeholders.push(match[1]);
    pattern += '(.+?)';
    lastIndex = match.index + match[0].length;
  }

  pattern += escapeRegex(template.slice(lastIndex)) + '$';
  return {
    regex: new RegExp(pattern, 'i'),
    placeholders,
  };
}

export interface MacroMatchResult {
  macro: PredefinedMacro;
  score: number;
  extractedParams: Record<string, string>;
  plan: AltoActionPlan;
}

export function interpolateTemplate(
  value: string,
  params: Record<string, string>,
): string {
  return value.replace(/\{([a-zA-Z0-9_]+)\}/g, (full, key: string) => {
    return params[key] !== undefined ? params[key] : full;
  });
}

export function buildPlanFromMacro(
  macro: PredefinedMacro,
  extractedParams: Record<string, string> = {},
): AltoActionPlan {
  const resolvedArgs: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(macro.args)) {
    if (typeof v === 'string') {
      resolvedArgs[k] = interpolateTemplate(v, extractedParams);
    } else {
      resolvedArgs[k] = v;
    }
  }

  const spoken = macro.spokenResponse
    ? interpolateTemplate(macro.spokenResponse, extractedParams)
    : null;

  const thought = interpolateTemplate(macro.thoughtProcess, extractedParams);

  const actionStep = macro.globalAction
    ? {
        step: 1,
        action: 'GLOBAL_ACTION' as const,
        global_action: macro.globalAction,
        delay_after_ms: macro.delayAfterMs,
      }
    : {
        step: 1,
        action: 'CALL_PREDEFINED' as const,
        predefined_id: macro.id,
        predefined_args: resolvedArgs,
        delay_after_ms: macro.delayAfterMs,
      };

  return {
    thought_process: thought,
    intent_category: macro.intentCategory,
    spoken_response: spoken,
    is_terminal_step: true,
    action_sequence: [actionStep],
  };
}

const HINDI_HINGLISH_MACRO_ALIASES: Record<number, string[]> = {
  1: ['whatsapp bhej', 'whatsapp message', 'message bhej'],
  101: ['youtube par', 'gaana chala', 'gaane chala', 'play youtube'],
  103: ['aage badha', 'fast forward', 'skip 10'],
  105: ['next short', 'agla short', 'short swipe'],
  201: ['wifi on', 'wifi off', 'wifi chalu', 'wifi band'],
  208: ['torch on', 'flashlight', 'flash light', 'torch jala'],
  209: ['screenshot le', 'take screenshot', 'screen shot'],
  281: ['phone lock', 'screen lock', 'lock kar'],
  303: ['speaker on', 'speakerphone', 'speaker chalu'],
  405: ['daily tracker', 'haziri aur khana', 'attendance aur khana'],
  432: ['awc open', 'center open', 'kendra khol'],
  501: ['killer move', 'chess board', 'best move', 'fen'],
  601: ['gloo wall', 'gloo daal', 'gloo laga', 'cover le'],
  602: ['headshot', 'drag shot', 'rotational drag'],
  702: ['next reel', 'agla reel', 'reel swipe'],
  703: ['like reel', 'reel like', 'double tap'],
  801: ['messenger chat', 'messenger message'],
  901: ['otp paste', 'extract otp', 'otp daal'],
};

export function matchPredefinedMacro(
  userCommand: string,
  currentAppPackage: string,
  catalog: PredefinedMacro[],
): MacroMatchResult | null {
  const normalizedCommand = userCommand.trim().replace(/\s+/g, ' ');
  if (!normalizedCommand) return null;
  const commandLower = normalizedCommand.toLowerCase();

  let best: MacroMatchResult | null = null;

  for (const macro of catalog) {
    const { regex, placeholders } = buildTemplateRegex(macro.command);
    const exactMatch = normalizedCommand.match(regex);
    let score = 0;
    const extractedParams: Record<string, string> = {};

    if (exactMatch) {
      score = 100 + (placeholders.length === 0 ? 10 : 0);
      placeholders.forEach((name, idx) => {
        extractedParams[name] = exactMatch[idx + 1].trim();
      });
    } else {
      const aliases = HINDI_HINGLISH_MACRO_ALIASES[macro.id];
      if (aliases && aliases.some((phrase) => commandLower.includes(phrase))) {
        score = 92;
      } else {
        // Token overlap fallback for near-matches
        const cleanTemplate = macro.command.replace(/\{[a-zA-Z0-9_]+\}/g, '').toLowerCase();
        const templateWords = cleanTemplate.split(/\s+/).filter((w) => w.length > 2);
        if (templateWords.length > 0) {
          let hits = 0;
          for (const word of templateWords) {
            if (commandLower.includes(word)) hits++;
          }
          const ratio = hits / templateWords.length;
          if (ratio >= 0.72) {
            score = Math.round(ratio * 75);
          }
        }
      }
    }

    if (score > 0 && macro.packageName === currentAppPackage) {
      score += 12;
    }

    if (score > 0 && (!best || score > best.score)) {
      best = {
        macro,
        score,
        extractedParams,
        plan: buildPlanFromMacro(macro, extractedParams),
      };
    }
  }

  return best;
}

export interface SchemaValidationResult {
  valid: boolean;
  errors: string[];
  insetWarnings: string[];
}

export function validateAltoOutputSchema(raw: unknown): SchemaValidationResult {
  const errors: string[] = [];
  const insetWarnings: string[] = [];

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Root payload must be a JSON object.'], insetWarnings };
  }

  const obj = raw as Record<string, unknown>;

  if (typeof obj.thought_process !== 'string' || obj.thought_process.trim().length === 0) {
    errors.push('thought_process must be a non-empty string.');
  }

  if (
    typeof obj.intent_category !== 'string' ||
    !VALID_INTENT_CATEGORIES.includes(obj.intent_category as IntentCategory)
  ) {
    errors.push(`intent_category must be one of: ${VALID_INTENT_CATEGORIES.join(', ')}.`);
  }

  if (obj.spoken_response !== undefined && obj.spoken_response !== null && typeof obj.spoken_response !== 'string') {
    errors.push('spoken_response must be a string or null.');
  }

  if (typeof obj.is_terminal_step !== 'boolean') {
    errors.push('is_terminal_step must be a boolean.');
  }

  if (!Array.isArray(obj.action_sequence) || obj.action_sequence.length === 0) {
    errors.push('action_sequence must be a non-empty array of steps.');
  } else {
    obj.action_sequence.forEach((stepItem, index) => {
      if (!stepItem || typeof stepItem !== 'object') {
        errors.push(`action_sequence[${index}] must be an object.`);
        return;
      }
      const step = stepItem as Record<string, unknown>;
      if (typeof step.step !== 'number' || !Number.isInteger(step.step) || step.step < 1) {
        errors.push(`action_sequence[${index}].step must be an integer >= 1.`);
      }
      if (
        typeof step.action !== 'string' ||
        !VALID_ACTION_PRIMITIVES.includes(step.action as ActionPrimitive)
      ) {
        errors.push(`action_sequence[${index}].action is invalid.`);
      }
      if (typeof step.delay_after_ms !== 'number' || step.delay_after_ms < 0) {
        errors.push(`action_sequence[${index}].delay_after_ms must be a non-negative integer.`);
      }

      if (step.coordinates && typeof step.coordinates === 'object') {
        const coords = step.coordinates as Record<string, unknown>;
        if (typeof coords.x !== 'number' || typeof coords.y !== 'number') {
          errors.push(`action_sequence[${index}].coordinates must contain numeric x and y.`);
        } else {
          const assessment = assessCoordinateSafety({ x: coords.x, y: coords.y });
          if (!assessment.inDisplayBounds) {
            errors.push(`Step ${step.step ?? index + 1}: ${assessment.warning}`);
          } else if (assessment.warning) {
            insetWarnings.push(`Step ${step.step ?? index + 1}: ${assessment.warning}`);
          }
        }
      }
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    insetWarnings,
  };
}

export function buildTrainingDatasetJson(
  macros: PredefinedMacro[],
  slotLabel: string,
  rangeLabel: string,
): string {
  const systemInstruction =
    'You are ALTO AI (Autonomous Live Terminal Operator), the central neural action and reasoning engine for a standalone Android automation framework running on a Vivo T3x 5G (Android 14 / Funtouch OS 14, 1080x2408). Convert raw human commands and UI trees into deterministic JSON action plans. Always respond in strict JSON adhering to the target schema.';

  const examples = macros.map((macro) => {
    const inputPayload: AltoInputPayload = {
      user_command: macro.command,
      current_app_package: macro.packageName,
      focused_activity: 'TargetActivity',
      ui_tree_summary: [],
      device_context: {
        battery_pct: 85,
        is_charging: false,
        network: '5G_WIFI',
        time: '12:00 PM',
      },
      execution_history: [],
    };
    const outputPayload = buildPlanFromMacro(macro);
    return {
      input: JSON.stringify(inputPayload, null, 2),
      output: JSON.stringify(outputPayload, null, 2),
    };
  });

  return JSON.stringify(
    {
      system_instruction: systemInstruction,
      slot_label: slotLabel,
      range: rangeLabel,
      examples,
    },
    null,
    2,
  );
}

export function buildKotlinBridgeSnippet(): string {
  return `package com.altoai.agent.core

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class AltoServerBridge(private val backendBaseUrl: String) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    fun queryAltoBrain(jsonContextPayload: JSONObject): JSONObject? {
        val body = jsonContextPayload
            .toString()
            .toRequestBody("application/json".toMediaType())

        val request = Request.Builder()
            .url("\$backendBaseUrl/api/alto/reason")
            .post(body)
            .build()

        return try {
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return null
                val rawBody = response.body?.string() ?: return null
                JSONObject(rawBody).getJSONObject("plan")
            }
        } catch (e: Exception) {
            e.printStackTrace()
            null
        }
    }
}`;
}
