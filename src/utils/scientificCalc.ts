export function evaluateScientificExpression(rawInput: string): string {
  const expr = rawInput
    .replace(/\s+/g, '')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, `(${Math.PI})`)
    .replace(/√\(/g, 'sqrt(')
    .replace(/√(\d+(?:\.\d+)?)/g, 'sqrt($1)');

  if (!expr) return '0';

  let pos = 0;

  const peek = () => expr[pos] ?? '';
  const consume = () => expr[pos++] ?? '';

  function parseExpression(): number {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = consume();
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('Division by zero');
        left /= right;
      } else {
        // Scientific calculator % treated as modulo when followed by number, or percentage handled in postfix
        left = (left * right) / 100;
      }
    }
    return left;
  }

  function parsePower(): number {
    const base = parseUnary();
    if (peek() === '^') {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek() === '+') {
      consume();
      return parseUnary();
    }
    if (peek() === '-') {
      consume();
      return -parseUnary();
    }
    return parsePostfix();
  }

  function parsePostfix(): number {
    let val = parsePrimary();
    while (peek() === '%') {
      const next = expr[pos + 1] ?? '';
      if (!next || /[+\-*/^)]/.test(next)) {
        consume();
        val /= 100;
      } else {
        break;
      }
    }
    return val;
  }

  function parsePrimary(): number {
    if (peek() === '(') {
      consume();
      const val = parseExpression();
      if (peek() !== ')') throw new Error('Missing closing parenthesis');
      consume();
      return val;
    }

    // Named functions
    const fnMatch = expr.slice(pos).match(/^(sqrt|sin|cos|tan|log|ln|abs)\(/i);
    if (fnMatch) {
      const fn = fnMatch[1].toLowerCase();
      pos += fnMatch[0].length;
      const arg = parseExpression();
      if (peek() !== ')') throw new Error(`Missing closing parenthesis for ${fn}`);
      consume();
      switch (fn) {
        case 'sqrt':
          if (arg < 0) throw new Error('Negative sqrt');
          return Math.sqrt(arg);
        case 'sin':
          return Math.sin((arg * Math.PI) / 180);
        case 'cos':
          return Math.cos((arg * Math.PI) / 180);
        case 'tan':
          return Math.tan((arg * Math.PI) / 180);
        case 'log':
          if (arg <= 0) throw new Error('Invalid log');
          return Math.log10(arg);
        case 'ln':
          if (arg <= 0) throw new Error('Invalid ln');
          return Math.log(arg);
        case 'abs':
          return Math.abs(arg);
      }
    }

    const numMatch = expr.slice(pos).match(/^\d+(?:\.\d+)?/);
    if (numMatch) {
      pos += numMatch[0].length;
      return Number.parseFloat(numMatch[0]);
    }

    throw new Error('Invalid expression');
  }

  const result = parseExpression();
  if (pos < expr.length) {
    throw new Error('Unexpected character');
  }
  if (!Number.isFinite(result)) {
    throw new Error('Result out of range');
  }
  const rounded = Number(result.toPrecision(10));
  return String(rounded);
}
