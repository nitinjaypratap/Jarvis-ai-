import {
  AREA_UNIT_DEFS,
  VOLUME_UNIT_DEFS,
  convertAreaUnit,
  convertVolumeUnit,
} from './quantumGeometry';
import type { AngleMode, UnitCategoryId } from './types';

// =====================================================================
// SAFE RECURSIVE-DESCENT SCIENTIFIC EXPRESSION PARSER (NO eval / Function)
// =====================================================================

type Token =
  | { type: 'number'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '^' | '%' | '!' }
  | { type: 'lparen' }
  | { type: 'rparen' };

export function normalizeCalcExpression(raw: string): string {
  return raw
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, 'pi')
    .replace(/√\(/g, 'sqrt(')
    .replace(/√(\d+(?:\.\d+)?)/g, 'sqrt($1)')
    .replace(/\s+/g, '');
}

function tokenize(expr: string): Token[] {
  const clean = normalizeCalcExpression(expr);
  const tokens: Token[] = [];
  let i = 0;

  while (i < clean.length) {
    const ch = clean[i];
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let numStr = '';
      let dotCount = 0;
      while (i < clean.length && ((clean[i] >= '0' && clean[i] <= '9') || clean[i] === '.')) {
        if (clean[i] === '.') dotCount += 1;
        if (dotCount > 1) throw new Error('Invalid number');
        numStr += clean[i];
        i += 1;
      }
      if (numStr === '.') throw new Error('Invalid number');
      const value = Number(numStr);
      if (!Number.isFinite(value)) throw new Error('Number overflow');
      tokens.push({ type: 'number', value });
      continue;
    }

    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
      let id = '';
      while (i < clean.length && ((clean[i] >= 'a' && clean[i] <= 'z') || (clean[i] >= 'A' && clean[i] <= 'Z'))) {
        id += clean[i].toLowerCase();
        i += 1;
      }
      tokens.push({ type: 'ident', value: id });
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^' || ch === '%' || ch === '!') {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }

    throw new Error(`Unexpected symbol "${ch}"`);
  }

  // Insert implicit multiplication (e.g. 2pi, 2(3+4), (2)(3), 3sin(30))
  const out: Token[] = [];
  for (let idx = 0; idx < tokens.length; idx += 1) {
    const cur = tokens[idx];
    const prev = out[out.length - 1];
    if (prev) {
      const prevIsValueEnd =
        prev.type === 'number' ||
        prev.type === 'rparen' ||
        (prev.type === 'op' && (prev.value === '!' || prev.value === '%')) ||
        (prev.type === 'ident' && (prev.value === 'pi' || prev.value === 'e'));
      const curIsValueStart =
        cur.type === 'lparen' || cur.type === 'ident' || cur.type === 'number';
      if (prevIsValueEnd && curIsValueStart) {
        out.push({ type: 'op', value: '*' });
      }
    }
    out.push(cur);
  }

  return out;
}

function factorial(n: number): number {
  if (!Number.isFinite(n) || n < 0 || Math.floor(n) !== n) {
    throw new Error('Factorial requires a non-negative integer');
  }
  if (n > 170) throw new Error('Overflow');
  let acc = 1;
  for (let i = 2; i <= n; i += 1) acc *= i;
  return acc;
}

export function evaluateQuantumExpression(
  rawExpr: string,
  angleMode: AngleMode = 'DEG',
): { ok: true; value: number; formatted: string } | { ok: false; error: string } {
  const trimmed = rawExpr.trim();
  if (!trimmed) return { ok: false, error: 'Empty' };

  try {
    const tokens = tokenize(trimmed);
    let pos = 0;

    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const toRadians = (x: number) => (angleMode === 'DEG' ? (x * Math.PI) / 180 : x);

    const parseAddSub = (): number => {
      let left = parseMulDiv();
      while (peek()?.type === 'op' && (peek() as { value: string }).value.match(/^[+-]$/)) {
        const op = (consume() as { type: 'op'; value: '+' | '-' }).value;
        const right = parseMulDiv();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };

    const parseMulDiv = (): number => {
      let left = parseUnary();
      while (peek()?.type === 'op' && (peek() as { value: string }).value.match(/^[*/]$/)) {
        const op = (consume() as { type: 'op'; value: '*' | '/' }).value;
        const right = parseUnary();
        if (op === '/') {
          if (right === 0) throw new Error('Cannot divide by zero');
          left /= right;
        } else {
          left *= right;
        }
      }
      return left;
    };

    const parseUnary = (): number => {
      if (peek()?.type === 'op' && (peek() as { value: string }).value === '-') {
        consume();
        return -parseUnary();
      }
      if (peek()?.type === 'op' && (peek() as { value: string }).value === '+') {
        consume();
        return parseUnary();
      }
      return parsePower();
    };

    const parsePower = (): number => {
      let base = parsePostfix();
      if (peek()?.type === 'op' && (peek() as { value: string }).value === '^') {
        consume();
        const exp = parseUnary();
        base = Math.pow(base, exp);
        if (!Number.isFinite(base)) throw new Error('Math error');
      }
      return base;
    };

    const parsePostfix = (): number => {
      let val = parsePrimary();
      while (peek()?.type === 'op' && ((peek() as { value: string }).value === '!' || (peek() as { value: string }).value === '%')) {
        const op = (consume() as { type: 'op'; value: '!' | '%' }).value;
        if (op === '!') {
          val = factorial(val);
        } else {
          val /= 100;
        }
      }
      return val;
    };

    const parsePrimary = (): number => {
      const tok = peek();
      if (!tok) throw new Error('Incomplete expression');

      if (tok.type === 'number') {
        consume();
        return tok.value;
      }

      if (tok.type === 'lparen') {
        consume();
        const val = parseAddSub();
        if (peek()?.type !== 'rparen') throw new Error('Unmatched parenthesis');
        consume();
        return val;
      }

      if (tok.type === 'ident') {
        consume();
        if (tok.value === 'pi') return Math.PI;
        if (tok.value === 'e') return Math.E;

        let arg: number;
        if (peek()?.type === 'lparen') {
          consume();
          arg = parseAddSub();
          if (peek()?.type !== 'rparen') throw new Error('Unmatched parenthesis');
          consume();
        } else {
          arg = parseUnary();
        }

        switch (tok.value) {
          case 'sin': {
            const rad = toRadians(arg);
            const res = Math.sin(rad);
            return Math.abs(res) < 1e-12 ? 0 : res;
          }
          case 'cos': {
            const rad = toRadians(arg);
            const res = Math.cos(rad);
            return Math.abs(res) < 1e-12 ? 0 : res;
          }
          case 'tan': {
            const rad = toRadians(arg);
            if (Math.abs(Math.cos(rad)) < 1e-12) throw new Error('Undefined tangent');
            const res = Math.tan(rad);
            return Math.abs(res) < 1e-12 ? 0 : res;
          }
          case 'log':
            if (arg <= 0) throw new Error('Domain error');
            return Math.log10(arg);
          case 'ln':
            if (arg <= 0) throw new Error('Domain error');
            return Math.log(arg);
          case 'sqrt':
            if (arg < 0) throw new Error('Domain error');
            return Math.sqrt(arg);
          case 'inv':
            if (arg === 0) throw new Error('Cannot divide by zero');
            return 1 / arg;
          default:
            throw new Error(`Unknown function "${tok.value}"`);
        }
      }

      throw new Error('Syntax error');
    };

    const value = parseAddSub();
    if (pos < tokens.length) throw new Error('Syntax error');
    if (!Number.isFinite(value)) throw new Error('Math error');

    const cleaned = Object.is(value, -0) ? 0 : value;
    return {
      ok: true,
      value: cleaned,
      formatted: formatQuantumNumber(cleaned),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Syntax error',
    };
  }
}

export function formatQuantumNumber(value: number): string {
  if (!Number.isFinite(value)) return 'Error';
  const safe = Math.abs(value) < 1e-12 ? 0 : value;
  const abs = Math.abs(safe);
  if (abs !== 0 && (abs >= 1e12 || abs < 1e-7)) {
    return safe.toExponential(6).replace(/\.?0+e/, 'e');
  }
  const rounded = Number(safe.toPrecision(12));
  return String(rounded);
}

// =====================================================================
// UNIT CONVERTER MATRIX (Length, Weight, Temperature, Speed, Storage, Area, Volume)
// =====================================================================

export interface UnitDef {
  id: string;
  label: string;
  symbol: string;
  toBase: number; // ignored for temperature
}

export interface UnitCategoryDef {
  id: UnitCategoryId;
  label: string;
  units: readonly UnitDef[];
}

export const UNIT_CATEGORIES: readonly UnitCategoryDef[] = [
  {
    id: 'length',
    label: 'Length',
    units: [
      { id: 'm', label: 'Meters', symbol: 'm', toBase: 1 },
      { id: 'km', label: 'Kilometers', symbol: 'km', toBase: 1000 },
      { id: 'cm', label: 'Centimeters', symbol: 'cm', toBase: 0.01 },
      { id: 'mm', label: 'Millimeters', symbol: 'mm', toBase: 0.001 },
      { id: 'ft', label: 'Feet', symbol: 'ft', toBase: 0.3048 },
      { id: 'in', label: 'Inches', symbol: 'in', toBase: 0.0254 },
      { id: 'miles', label: 'Miles', symbol: 'mi', toBase: 1609.344 },
    ],
  },
  {
    id: 'weight',
    label: 'Weight',
    units: [
      { id: 'kg', label: 'Kilograms', symbol: 'kg', toBase: 1 },
      { id: 'g', label: 'Grams', symbol: 'g', toBase: 0.001 },
      { id: 'mg', label: 'Milligrams', symbol: 'mg', toBase: 0.000001 },
      { id: 'lb', label: 'Pounds', symbol: 'lb', toBase: 0.45359237 },
      { id: 'oz', label: 'Ounces', symbol: 'oz', toBase: 0.028349523125 },
    ],
  },
  {
    id: 'temperature',
    label: 'Temp',
    units: [
      { id: 'c', label: 'Celsius', symbol: '°C', toBase: 1 },
      { id: 'f', label: 'Fahrenheit', symbol: '°F', toBase: 1 },
      { id: 'k', label: 'Kelvin', symbol: 'K', toBase: 1 },
    ],
  },
  {
    id: 'speed',
    label: 'Speed',
    units: [
      { id: 'kmh', label: 'km/h', symbol: 'km/h', toBase: 1 / 3.6 },
      { id: 'mph', label: 'mph', symbol: 'mph', toBase: 0.44704 },
      { id: 'ms', label: 'm/s', symbol: 'm/s', toBase: 1 },
      { id: 'knots', label: 'Knots', symbol: 'kn', toBase: 0.5144444444 },
    ],
  },
  {
    id: 'storage',
    label: 'Storage',
    units: [
      { id: 'B', label: 'Bytes', symbol: 'B', toBase: 1 },
      { id: 'KB', label: 'Kilobytes', symbol: 'KB', toBase: 1024 },
      { id: 'MB', label: 'Megabytes', symbol: 'MB', toBase: 1024 ** 2 },
      { id: 'GB', label: 'Gigabytes', symbol: 'GB', toBase: 1024 ** 3 },
      { id: 'TB', label: 'Terabytes', symbol: 'TB', toBase: 1024 ** 4 },
    ],
  },
  {
    id: 'area',
    label: 'Area',
    units: AREA_UNIT_DEFS,
  },
  {
    id: 'volume',
    label: 'Volume',
    units: VOLUME_UNIT_DEFS,
  },
] as const;

export function convertUnitValue(
  category: UnitCategoryId,
  value: number,
  fromUnitId: string,
  toUnitId: string,
): number {
  if (!Number.isFinite(value)) return NaN;
  if (category === 'area') {
    const res = convertAreaUnit(value, fromUnitId, toUnitId);
    return res.ok ? res.value : NaN;
  }
  if (category === 'volume') {
    const res = convertVolumeUnit(value, fromUnitId, toUnitId);
    return res.ok ? res.value : NaN;
  }
  if (fromUnitId === toUnitId) return value;

  if (category === 'temperature') {
    let celsius: number;
    if (fromUnitId === 'c') celsius = value;
    else if (fromUnitId === 'f') celsius = ((value - 32) * 5) / 9;
    else celsius = value - 273.15;

    if (toUnitId === 'c') return celsius;
    if (toUnitId === 'f') return (celsius * 9) / 5 + 32;
    return celsius + 273.15;
  }

  const catDef = UNIT_CATEGORIES.find((c) => c.id === category);
  const from = catDef?.units.find((u) => u.id === fromUnitId);
  const to = catDef?.units.find((u) => u.id === toUnitId);
  if (!from || !to) return NaN;
  const baseVal = value * from.toBase;
  return baseVal / to.toBase;
}
