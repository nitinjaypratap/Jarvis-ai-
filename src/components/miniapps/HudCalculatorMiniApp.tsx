import { useState } from 'react';
import { Delete } from 'lucide-react';
import { evaluateScientificExpression } from '../../utils/scientificCalc';

const KEYS = [
  ['(', ')', '√(', '%', 'C'],
  ['sin(', 'cos(', 'tan(', 'log(', '^'],
  ['7', '8', '9', '÷', 'π'],
  ['4', '5', '6', '×', 'ln('],
  ['1', '2', '3', '−', 'DEL'],
  ['0', '.', '00', '+', '='],
];

export function HudCalculatorMiniApp() {
  const [expression, setExpression] = useState('');
  const [result, setResult] = useState('0');
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<{ expr: string; res: string }>>([]);

  const handleKey = (key: string) => {
    setError(null);
    if (key === 'C') {
      setExpression('');
      setResult('0');
      return;
    }
    if (key === 'DEL') {
      setExpression((prev) => prev.slice(0, -1));
      return;
    }
    if (key === '=') {
      if (!expression.trim()) return;
      try {
        const evaluated = evaluateScientificExpression(expression);
        setResult(evaluated);
        setHistory((prev) => [{ expr: expression, res: evaluated }, ...prev].slice(0, 8));
        setExpression(evaluated);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid expression');
      }
      return;
    }
    setExpression((prev) => prev + key);
  };

  return (
    <section
      data-testid="hud-calculator-miniapp"
      className="glass-panel rounded-xl p-5 space-y-4 border border-cyan-400/30 max-w-md mx-auto w-full"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold text-slate-100">HUD Scientific Calculator</h2>
        <span className="text-[11px] font-mono text-cyan-300">deg</span>
      </div>

      {/* Display */}
      <div className="rounded-xl bg-slate-950/90 border border-slate-800 p-4 text-right space-y-1">
        <p
          data-testid="calc-expression"
          className="font-mono text-xs text-slate-400 min-h-[18px] truncate"
        >
          {expression || ' '}
        </p>
        <p
          data-testid="calc-result"
          className="font-mono text-3xl font-bold text-sky-300 tabular-nums truncate"
        >
          {error ? 'Error' : result}
        </p>
        {error && <p className="text-[11px] text-rose-300">{error}</p>}
      </div>

      {/* Keypad */}
      <div className="grid grid-cols-5 gap-2">
        {KEYS.flat().map((key) => {
          const isEquals = key === '=';
          const isClear = key === 'C' || key === 'DEL';
          const isOp = ['÷', '×', '−', '+', '^', '%'].includes(key);
          return (
            <button
              key={key}
              type="button"
              onClick={() => handleKey(key)}
              aria-label={key === 'DEL' ? 'Delete' : key}
              className={`h-11 rounded-lg font-mono text-sm font-semibold transition-colors cursor-pointer flex items-center justify-center ${
                isEquals
                  ? 'bg-sky-400 hover:bg-sky-300 text-slate-950'
                  : isClear
                    ? 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/30'
                    : isOp
                      ? 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-400/30'
                      : 'bg-slate-900/90 hover:bg-slate-800 text-slate-100 border border-slate-800'
              }`}
            >
              {key === 'DEL' ? <Delete className="w-4 h-4" aria-hidden="true" /> : key}
            </button>
          );
        })}
      </div>

      {history.length > 0 && (
        <div className="pt-2 border-t border-slate-800 space-y-1">
          <p className="text-[11px] font-medium text-slate-400">Recent Calculations</p>
          <ul className="max-h-24 overflow-y-auto space-y-1">
            {history.map((h, i) => (
              <li key={`${h.expr}-${i}`} className="flex items-center justify-between text-xs font-mono">
                <button
                  type="button"
                  onClick={() => setExpression(h.expr)}
                  className="text-slate-400 hover:text-sky-300 truncate cursor-pointer"
                >
                  {h.expr}
                </button>
                <span className="text-slate-100 tabular-nums ml-2">= {h.res}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
