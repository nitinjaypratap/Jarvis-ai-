import {
  UNIT_CATEGORIES,
  convertUnitValue,
  evaluateQuantumExpression,
  formatQuantumNumber,
} from './quantumMath';
import type { AngleMode, ArToolId, CalcModeId, UnitCategoryId } from './types';

export type QuantumVoiceAction =
  | {
      type: 'calculate';
      expression: string;
      result: string;
      spoken: string;
    }
  | {
      type: 'convert';
      category: UnitCategoryId;
      fromUnit: string;
      toUnit: string;
      value: number;
      result: string;
      spoken: string;
    }
  | {
      type: 'ar_mode';
      tool: ArToolId;
      spoken: string;
    }
  | {
      type: 'calc_mode';
      mode: CalcModeId;
      spoken: string;
    }
  | {
      type: 'clear';
      spoken: string;
    }
  | {
      type: 'unknown';
      raw: string;
      spoken: string;
    };

const UNIT_ALIAS_MAP: Record<string, { category: UnitCategoryId; unitId: string; spoken: string }> = {
  // Length
  mm: { category: 'length', unitId: 'mm', spoken: 'millimeters' },
  millimeter: { category: 'length', unitId: 'mm', spoken: 'millimeters' },
  millimeters: { category: 'length', unitId: 'mm', spoken: 'millimeters' },
  cm: { category: 'length', unitId: 'cm', spoken: 'centimeters' },
  centimeter: { category: 'length', unitId: 'cm', spoken: 'centimeters' },
  centimeters: { category: 'length', unitId: 'cm', spoken: 'centimeters' },
  m: { category: 'length', unitId: 'm', spoken: 'meters' },
  meter: { category: 'length', unitId: 'm', spoken: 'meters' },
  meters: { category: 'length', unitId: 'm', spoken: 'meters' },
  km: { category: 'length', unitId: 'km', spoken: 'kilometers' },
  kilometer: { category: 'length', unitId: 'km', spoken: 'kilometers' },
  kilometers: { category: 'length', unitId: 'km', spoken: 'kilometers' },
  in: { category: 'length', unitId: 'in', spoken: 'inches' },
  inch: { category: 'length', unitId: 'in', spoken: 'inches' },
  inches: { category: 'length', unitId: 'in', spoken: 'inches' },
  ft: { category: 'length', unitId: 'ft', spoken: 'feet' },
  foot: { category: 'length', unitId: 'ft', spoken: 'feet' },
  feet: { category: 'length', unitId: 'ft', spoken: 'feet' },
  mi: { category: 'length', unitId: 'miles', spoken: 'miles' },
  mile: { category: 'length', unitId: 'miles', spoken: 'miles' },
  miles: { category: 'length', unitId: 'miles', spoken: 'miles' },
  // Weight
  mg: { category: 'weight', unitId: 'mg', spoken: 'milligrams' },
  g: { category: 'weight', unitId: 'g', spoken: 'grams' },
  gram: { category: 'weight', unitId: 'g', spoken: 'grams' },
  grams: { category: 'weight', unitId: 'g', spoken: 'grams' },
  kg: { category: 'weight', unitId: 'kg', spoken: 'kilograms' },
  kilogram: { category: 'weight', unitId: 'kg', spoken: 'kilograms' },
  kilograms: { category: 'weight', unitId: 'kg', spoken: 'kilograms' },
  lb: { category: 'weight', unitId: 'lb', spoken: 'pounds' },
  lbs: { category: 'weight', unitId: 'lb', spoken: 'pounds' },
  pound: { category: 'weight', unitId: 'lb', spoken: 'pounds' },
  pounds: { category: 'weight', unitId: 'lb', spoken: 'pounds' },
  oz: { category: 'weight', unitId: 'oz', spoken: 'ounces' },
  ounce: { category: 'weight', unitId: 'oz', spoken: 'ounces' },
  ounces: { category: 'weight', unitId: 'oz', spoken: 'ounces' },
  // Temperature
  c: { category: 'temperature', unitId: 'c', spoken: 'degrees Celsius' },
  celsius: { category: 'temperature', unitId: 'c', spoken: 'degrees Celsius' },
  f: { category: 'temperature', unitId: 'f', spoken: 'degrees Fahrenheit' },
  fahrenheit: { category: 'temperature', unitId: 'f', spoken: 'degrees Fahrenheit' },
  k: { category: 'temperature', unitId: 'k', spoken: 'Kelvin' },
  kelvin: { category: 'temperature', unitId: 'k', spoken: 'Kelvin' },
  // Speed
  'm/s': { category: 'speed', unitId: 'ms', spoken: 'meters per second' },
  ms: { category: 'speed', unitId: 'ms', spoken: 'meters per second' },
  mps: { category: 'speed', unitId: 'ms', spoken: 'meters per second' },
  'meters per second': { category: 'speed', unitId: 'ms', spoken: 'meters per second' },
  'km/h': { category: 'speed', unitId: 'kmh', spoken: 'kilometers per hour' },
  kmh: { category: 'speed', unitId: 'kmh', spoken: 'kilometers per hour' },
  kph: { category: 'speed', unitId: 'kmh', spoken: 'kilometers per hour' },
  'kilometers per hour': { category: 'speed', unitId: 'kmh', spoken: 'kilometers per hour' },
  mph: { category: 'speed', unitId: 'mph', spoken: 'miles per hour' },
  'miles per hour': { category: 'speed', unitId: 'mph', spoken: 'miles per hour' },
  knot: { category: 'speed', unitId: 'kn', spoken: 'knots' },
  knots: { category: 'speed', unitId: 'kn', spoken: 'knots' },
  kn: { category: 'speed', unitId: 'kn', spoken: 'knots' },
  // Digital Storage
  b: { category: 'storage', unitId: 'b', spoken: 'bytes' },
  byte: { category: 'storage', unitId: 'b', spoken: 'bytes' },
  bytes: { category: 'storage', unitId: 'b', spoken: 'bytes' },
  kb: { category: 'storage', unitId: 'kb', spoken: 'kilobytes' },
  mb: { category: 'storage', unitId: 'mb', spoken: 'megabytes' },
  gb: { category: 'storage', unitId: 'gb', spoken: 'gigabytes' },
  tb: { category: 'storage', unitId: 'tb', spoken: 'terabytes' },
  // Area
  mm2: { category: 'area', unitId: 'mm2', spoken: 'square millimeters' },
  'mm²': { category: 'area', unitId: 'mm2', spoken: 'square millimeters' },
  'sq mm': { category: 'area', unitId: 'mm2', spoken: 'square millimeters' },
  cm2: { category: 'area', unitId: 'cm2', spoken: 'square centimeters' },
  'cm²': { category: 'area', unitId: 'cm2', spoken: 'square centimeters' },
  'sq cm': { category: 'area', unitId: 'cm2', spoken: 'square centimeters' },
  m2: { category: 'area', unitId: 'm2', spoken: 'square meters' },
  'm²': { category: 'area', unitId: 'm2', spoken: 'square meters' },
  sqm: { category: 'area', unitId: 'm2', spoken: 'square meters' },
  'sq m': { category: 'area', unitId: 'm2', spoken: 'square meters' },
  km2: { category: 'area', unitId: 'km2', spoken: 'square kilometers' },
  'km²': { category: 'area', unitId: 'km2', spoken: 'square kilometers' },
  'sq km': { category: 'area', unitId: 'km2', spoken: 'square kilometers' },
  ha: { category: 'area', unitId: 'ha', spoken: 'hectares' },
  hectare: { category: 'area', unitId: 'ha', spoken: 'hectares' },
  hectares: { category: 'area', unitId: 'ha', spoken: 'hectares' },
  ac: { category: 'area', unitId: 'ac', spoken: 'acres' },
  acre: { category: 'area', unitId: 'ac', spoken: 'acres' },
  acres: { category: 'area', unitId: 'ac', spoken: 'acres' },
  ft2: { category: 'area', unitId: 'ft2', spoken: 'square feet' },
  'ft²': { category: 'area', unitId: 'ft2', spoken: 'square feet' },
  sqft: { category: 'area', unitId: 'ft2', spoken: 'square feet' },
  'sq ft': { category: 'area', unitId: 'ft2', spoken: 'square feet' },
  // Volume
  mm3: { category: 'volume', unitId: 'mm3', spoken: 'cubic millimeters' },
  'mm³': { category: 'volume', unitId: 'mm3', spoken: 'cubic millimeters' },
  cm3: { category: 'volume', unitId: 'cm3', spoken: 'cubic centimeters' },
  'cm³': { category: 'volume', unitId: 'cm3', spoken: 'cubic centimeters' },
  cc: { category: 'volume', unitId: 'cm3', spoken: 'cubic centimeters' },
  m3: { category: 'volume', unitId: 'm3', spoken: 'cubic meters' },
  'm³': { category: 'volume', unitId: 'm3', spoken: 'cubic meters' },
  l: { category: 'volume', unitId: 'L', spoken: 'litres' },
  litre: { category: 'volume', unitId: 'L', spoken: 'litres' },
  litres: { category: 'volume', unitId: 'L', spoken: 'litres' },
  liter: { category: 'volume', unitId: 'L', spoken: 'litres' },
  liters: { category: 'volume', unitId: 'L', spoken: 'litres' },
  ml: { category: 'volume', unitId: 'mL', spoken: 'millilitres' },
  millilitre: { category: 'volume', unitId: 'mL', spoken: 'millilitres' },
  millilitres: { category: 'volume', unitId: 'mL', spoken: 'millilitres' },
  milliliter: { category: 'volume', unitId: 'mL', spoken: 'millilitres' },
  milliliters: { category: 'volume', unitId: 'mL', spoken: 'millilitres' },
  gal: { category: 'volume', unitId: 'gal_us', spoken: 'US gallons' },
  gallon: { category: 'volume', unitId: 'gal_us', spoken: 'US gallons' },
  gallons: { category: 'volume', unitId: 'gal_us', spoken: 'US gallons' },
  'us gallon': { category: 'volume', unitId: 'gal_us', spoken: 'US gallons' },
  'us gallons': { category: 'volume', unitId: 'gal_us', spoken: 'US gallons' },
  ft3: { category: 'volume', unitId: 'ft3', spoken: 'cubic feet' },
  'ft³': { category: 'volume', unitId: 'ft3', spoken: 'cubic feet' },
  cuft: { category: 'volume', unitId: 'ft3', spoken: 'cubic feet' },
  'cu ft': { category: 'volume', unitId: 'ft3', spoken: 'cubic feet' },
};

function resolveUnitAlias(raw: string): { category: UnitCategoryId; unitId: string; spoken: string } | null {
  const key = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (UNIT_ALIAS_MAP[key]) return UNIT_ALIAS_MAP[key];
  for (const cat of UNIT_CATEGORIES) {
    const match = cat.units.find(
      (u) =>
        u.id.toLowerCase() === key ||
        u.symbol.toLowerCase() === key ||
        u.label.toLowerCase() === key,
    );
    if (match) return { category: cat.id, unitId: match.id, spoken: match.label };
  }
  return null;
}

function normalizeSpokenMath(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\bplus\b/g, '+')
    .replace(/\bminus\b/g, '-')
    .replace(/\bmultiplied by\b|\btimes\b|\binto\b/g, '*')
    .replace(/\bdivided by\b|\bover\b/g, '/')
    .replace(/\bpercent of\b/g, '%*')
    .replace(/%\s*of\b/g, '%*')
    .replace(/\bpercent\b/g, '%')
    .replace(/\bsquare root of\s+([0-9.]+)/g, 'sqrt($1)')
    .replace(/\bsquared\b/g, '^2')
    .replace(/\bcubed\b/g, '^3')
    .replace(/\bto the power of\b|\bpower\b/g, '^')
    .replace(/\bpi\b/g, 'pi')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/\?|\.|$/g, '')
    .trim();
}

export function parseQuantumVoiceCommand(
  rawTranscript: string,
  angleMode: AngleMode = 'DEG',
): QuantumVoiceAction {
  const cleaned = rawTranscript
    .trim()
    .replace(/^(?:hey\s+|ok\s+|okay\s+)?jarvis[,:\s]*/i, '')
    .replace(/[.!?]+$/g, '')
    .trim();

  if (!cleaned) {
    return { type: 'unknown', raw: rawTranscript, spoken: 'I did not catch a command.' };
  }

  const lower = cleaned.toLowerCase();

  // Clear / reset
  if (/^(clear|reset|ac|all clear)\b/.test(lower)) {
    return { type: 'clear', spoken: 'Calculator cleared.' };
  }

  // AR Distance / Spatial Caliper
  if (/(distance|caliper|measure|how far|rangefinder)/.test(lower)) {
    return {
      type: 'ar_mode',
      tool: 'distance',
      spoken: 'Opening AR Spatial Caliper for real-time distance measurement.',
    };
  }

  // AR Speed Tracking / Speedometer
  if (/(speed\s*track|speedometer|velocity|optical\s*speed|track\s*speed|open\s*speed)/.test(lower)) {
    return {
      type: 'ar_mode',
      tool: 'speed',
      spoken: 'Opening Optical Velocity HUD for real-time speed tracking.',
    };
  }

  // AI Math OCR Scanner
  if (/(ocr|scan\s*(math|equation|formula|note)?|formula\s*scan|math\s*scanner|camera\s*math)/.test(lower)) {
    return {
      type: 'ar_mode',
      tool: 'ocr',
      spoken: 'Opening AI Math OCR Scanner.',
    };
  }

  // Unit Conversion: "convert 120 km/h to m/s", "convert 2 m² to ft²"
  const convertMatch = cleaned.match(
    /(?:convert\s+)?(-?\d+(?:\.\d+)?)\s*([a-zA-Z0-9°²³/ ]+?)\s+(?:to|into|in)\s+([a-zA-Z0-9°²³/ ]+)$/i,
  );
  if (convertMatch) {
    const val = Number(convertMatch[1]);
    const fromDef = resolveUnitAlias(convertMatch[2].replace(/°/g, ''));
    const toDef = resolveUnitAlias(convertMatch[3].replace(/°/g, ''));
    if (Number.isFinite(val) && fromDef && toDef && fromDef.category === toDef.category) {
      const converted = convertUnitValue(fromDef.category, val, fromDef.unitId, toDef.unitId);
      const formatted = formatQuantumNumber(converted);
      return {
        type: 'convert',
        category: fromDef.category,
        fromUnit: fromDef.unitId,
        toUnit: toDef.unitId,
        value: val,
        result: formatted,
        spoken: `${val} ${fromDef.spoken} is ${formatted} ${toDef.spoken}.`,
      };
    }
  }

  // Calculator mode switching
  if (/\b(scientific)\b/.test(lower)) {
    return { type: 'calc_mode', mode: 'scientific', spoken: 'Switching to Scientific mode.' };
  }
  if (/\b(converter|unit converter|conversion)\b/.test(lower)) {
    return { type: 'calc_mode', mode: 'converter', spoken: 'Opening Unit Converter.' };
  }
  if (/\b(standard|basic calculator|keypad)\b/.test(lower)) {
    return { type: 'calc_mode', mode: 'standard', spoken: 'Switching to Standard calculator.' };
  }
  if (/\b(ar\s*hud|ar\s*mode|sensor)\b/.test(lower)) {
    return { type: 'ar_mode', tool: 'distance', spoken: 'Activating AR HUD sensors.' };
  }

  // Math calculation: "calculate 15% of 8500", "what is 12 times 8", etc.
  const mathStripped = cleaned
    .replace(/^(?:calculate|compute|solve|evaluate|what\s+is|what's|find)\s+/i, '')
    .trim();

  const expr = normalizeSpokenMath(mathStripped);
  const evalRes = evaluateQuantumExpression(expr, angleMode);
  if (evalRes.ok) {
    const displayExpr = expr
      .replace(/\*/g, '×')
      .replace(/\//g, '÷');
    return {
      type: 'calculate',
      expression: displayExpr,
      result: evalRes.formatted,
      spoken: `${mathStripped} equals ${evalRes.formatted}.`,
    };
  }

  return {
    type: 'unknown',
    raw: rawTranscript,
    spoken: `I could not parse "${cleaned}" as a calculation or AR command.`,
  };
}

export function speakQuantumResponse(text: string, muted: boolean): void {
  if (muted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.04;
    utter.pitch = 0.96;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis errors on unsupported runtimes
  }
}
