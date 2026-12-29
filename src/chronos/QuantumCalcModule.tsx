import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Copy,
  Delete,
  History,
  Mic,
  MicOff,
  ScanLine,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { QuantumArHud } from './QuantumArHud';
import {
  UNIT_CATEGORIES,
  convertUnitValue,
  evaluateQuantumExpression,
  formatQuantumNumber,
} from './quantumMath';
import { parseQuantumVoiceCommand, speakQuantumResponse } from './quantumVoiceBridge';
import { soundEngine } from './soundEngine';
import type {
  AngleMode,
  ArToolId,
  CalcHistoryEntry,
  CalcModeId,
  SuiteThemeDef,
  UnitCategoryId,
} from './types';

interface QuantumCalcModuleProps {
  theme: SuiteThemeDef;
  mode: CalcModeId;
  angleMode: AngleMode;
  memory: number;
  history: CalcHistoryEntry[];
  soundMuted?: boolean;
  onChangeMode: (next: CalcModeId) => void;
  onToggleAngleMode: () => void;
  onChangeMemory: (next: number) => void;
  onAddHistory: (entry: CalcHistoryEntry) => void;
  onClearHistory: () => void;
  onToast: (message: string) => void;
}

interface RippleItem {
  id: number;
  x: number;
  y: number;
}

function CalcKey({
  label,
  onPress,
  className = '',
  accent = false,
  danger = false,
  theme,
  ariaLabel,
  testId,
}: {
  label: string | React.ReactNode;
  onPress: () => void;
  className?: string;
  accent?: boolean;
  danger?: boolean;
  theme: SuiteThemeDef;
  ariaLabel?: string;
  testId?: string;
}) {
  const [ripples, setRipples] = useState<RippleItem[]>([]);
  const idRef = useRef(0);

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX ? e.clientX - rect.left : rect.width / 2;
    const y = e.clientY ? e.clientY - rect.top : rect.height / 2;
    const id = ++idRef.current;
    setRipples((prev) => [...prev.slice(-2), { id, x, y }]);
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, 450);
    onPress();
  };

  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={ariaLabel}
      onClick={handleClick}
      className={`cq-key-btn rounded-xl h-12 sm:h-[54px] px-2 flex items-center justify-center font-mono text-sm sm:text-base font-semibold cursor-pointer select-none ${
        accent ? 'text-slate-950' : danger ? 'text-rose-300 hover:text-rose-200' : 'text-slate-100'
      } ${className}`}
      style={
        accent
          ? {
              background: `linear-gradient(135deg, ${theme.hex}, ${theme.secondaryHex})`,
              borderColor: theme.hex,
              boxShadow: `0 0 22px rgba(${theme.rgb}, 0.42)`,
            }
          : danger
            ? { borderColor: 'rgba(244, 63, 94, 0.28)' }
            : undefined
      }
    >
      {ripples.map((r) => (
        <span
          key={r.id}
          aria-hidden="true"
          className="cq-ripple-span"
          style={{ left: `${r.x}px`, top: `${r.y}px` }}
        />
      ))}
      <span className="relative z-10">{label}</span>
    </button>
  );
}

export function QuantumCalcModule({
  theme,
  mode,
  angleMode,
  memory,
  history,
  soundMuted = false,
  onChangeMode,
  onToggleAngleMode,
  onChangeMemory,
  onAddHistory,
  onClearHistory,
  onToast,
}: QuantumCalcModuleProps) {
  const [expression, setExpression] = useState('');
  const [evaluatedExpr, setEvaluatedExpr] = useState('');
  const [resultText, setResultText] = useState('0');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [equalsAnimKey, setEqualsAnimKey] = useState(0);
  const [errorAnimKey, setErrorAnimKey] = useState(0);
  const [justEvaluated, setJustEvaluated] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  // AR HUD tool & Voice command bridge state
  const [arTool, setArTool] = useState<ArToolId>('distance');
  const [voiceBarOpen, setVoiceBarOpen] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceText, setVoiceText] = useState('');
  const [lastVoiceReply, setLastVoiceReply] = useState<string | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  // Unit converter state
  const [unitCategory, setUnitCategory] = useState<UnitCategoryId>('length');
  const [fromUnit, setFromUnit] = useState('km');
  const [toUnit, setToUnit] = useState('miles');
  const [fromValue, setFromValue] = useState('1');
  const [toValue, setToValue] = useState(() =>
    formatQuantumNumber(convertUnitValue('length', 1, 'km', 'miles')),
  );

  const livePreview = useMemo(() => {
    if (!expression.trim() || justEvaluated) return null;
    const evalRes = evaluateQuantumExpression(expression, angleMode);
    if (!evalRes.ok) return null;
    return evalRes.formatted;
  }, [expression, angleMode, justEvaluated]);

  const clearError = () => {
    if (errorMsg) setErrorMsg(null);
  };

  const appendToken = (token: string) => {
    soundEngine.playClick();
    clearError();
    if (justEvaluated) {
      const isOperator = /^[+\-×÷^%]/.test(token);
      setJustEvaluated(false);
      setEvaluatedExpr('');
      setExpression(isOperator ? `${resultText}${token}` : token);
      return;
    }
    setExpression((prev) => prev + token);
  };

  const handleBackspace = () => {
    soundEngine.playClick();
    clearError();
    if (justEvaluated) {
      setJustEvaluated(false);
      setEvaluatedExpr('');
      return;
    }
    setExpression((prev) => {
      const funcs = ['sqrt(', 'sin(', 'cos(', 'tan(', 'log(', 'ln(', 'inv('];
      const matched = funcs.find((f) => prev.endsWith(f));
      if (matched) return prev.slice(0, -matched.length);
      return prev.slice(0, -1);
    });
  };

  const handleClear = () => {
    soundEngine.playToggle(false);
    setExpression('');
    setEvaluatedExpr('');
    setResultText('0');
    setErrorMsg(null);
    setJustEvaluated(false);
  };

  const handleNegate = () => {
    soundEngine.playClick();
    clearError();
    const target = expression || (resultText !== '0' ? resultText : '');
    if (!target) {
      setExpression('-');
      return;
    }
    if (target.startsWith('-(') && target.endsWith(')')) {
      setExpression(target.slice(2, -1));
    } else if (target.startsWith('-')) {
      setExpression(target.slice(1));
    } else {
      setExpression(`-(${target})`);
    }
    setJustEvaluated(false);
  };

  const handleEquals = () => {
    const raw = expression.trim() || resultText;
    if (!raw) return;
    const evalRes = evaluateQuantumExpression(raw, angleMode);
    if (!evalRes.ok) {
      soundEngine.playError();
      setErrorMsg(evalRes.error);
      setErrorAnimKey((k) => k + 1);
      return;
    }
    soundEngine.playEquals();
    setErrorMsg(null);
    setEvaluatedExpr(raw);
    setResultText(evalRes.formatted);
    setExpression(evalRes.formatted);
    setJustEvaluated(true);
    setEqualsAnimKey((k) => k + 1);
    onAddHistory({
      id: `calc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      expression: raw,
      result: evalRes.formatted,
      timestamp: new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      angleMode,
    });
  };

  const getActiveNumeric = (): number | null => {
    const src = expression.trim() || resultText;
    const res = evaluateQuantumExpression(src, angleMode);
    return res.ok ? res.value : null;
  };

  const handleMemoryOp = (op: 'MC' | 'MR' | 'M+' | 'M-') => {
    soundEngine.playClick();
    if (op === 'MC') {
      onChangeMemory(0);
      onToast('Memory cleared');
    } else if (op === 'MR') {
      const mStr = formatQuantumNumber(memory);
      clearError();
      setJustEvaluated(false);
      setExpression((prev) => (prev ? `${prev}${mStr}` : mStr));
    } else {
      const n = getActiveNumeric();
      if (n === null) {
        soundEngine.playError();
        setErrorMsg('No valid number for memory');
        setErrorAnimKey((k) => k + 1);
        return;
      }
      onChangeMemory(op === 'M+' ? memory + n : memory - n);
      onToast(`Memory ${op === 'M+' ? 'added' : 'subtracted'}`);
    }
  };

  const handleCopyText = async (val: string, label = 'Result copied to clipboard') => {
    try {
      await navigator.clipboard.writeText(val);
      soundEngine.playEquals();
      onToast(label);
    } catch {
      onToast('Clipboard unavailable');
    }
  };

  // Stop any running voice recognition on unmount
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
      recognitionRef.current = null;
    };
  }, []);

  const pushHistoryEntry = (expr: string, res: string) => {
    onAddHistory({
      id: `calc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      expression: expr,
      result: res,
      timestamp: new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      angleMode,
    });
  };

  const handleArSendToCalc = (params: {
    expression: string;
    result: string;
    label: string;
    switchToCalc?: boolean;
    addToHistory?: boolean;
  }) => {
    clearError();
    setEvaluatedExpr(params.expression);
    setResultText(params.result);
    setExpression(params.result);
    setJustEvaluated(true);
    setEqualsAnimKey((k) => k + 1);
    if (params.addToHistory !== false) {
      pushHistoryEntry(params.expression, params.result);
    }
    if (params.switchToCalc) {
      onChangeMode('scientific');
    }
    onToast(params.label);
  };

  const executeVoiceCommand = (rawInput: string) => {
    const trimmed = rawInput.trim();
    if (!trimmed) return;
    const action = parseQuantumVoiceCommand(trimmed, angleMode);
    setLastVoiceReply(action.spoken);
    speakQuantumResponse(action.spoken, soundMuted);

    if (action.type === 'calculate') {
      soundEngine.playEquals();
      setEvaluatedExpr(action.expression);
      setResultText(action.result);
      setExpression(action.result);
      setErrorMsg(null);
      setJustEvaluated(true);
      setEqualsAnimKey((k) => k + 1);
      pushHistoryEntry(action.expression, action.result);
      if (mode === 'converter' || mode === 'ar') {
        onChangeMode('standard');
      }
      onToast(`${action.expression} = ${action.result}`);
    } else if (action.type === 'convert') {
      soundEngine.playEquals();
      setUnitCategory(action.category);
      setFromUnit(action.fromUnit);
      setToUnit(action.toUnit);
      setFromValue(String(action.value));
      setToValue(action.result);
      onChangeMode('converter');
      onToast(action.spoken);
    } else if (action.type === 'ar_mode') {
      soundEngine.playArLockBeep();
      setArTool(action.tool);
      onChangeMode('ar');
      onToast(action.spoken);
    } else if (action.type === 'calc_mode') {
      soundEngine.playVoiceAck();
      onChangeMode(action.mode);
      onToast(action.spoken);
    } else if (action.type === 'clear') {
      handleClear();
      onToast('Calculator cleared');
    } else {
      soundEngine.playError();
      onToast('Try: "calculate 15% of 8500" or "open distance measurement"');
    }
  };

  const handleToggleVoiceMic = () => {
    setVoiceBarOpen(true);
    if (voiceListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors
      }
      setVoiceListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      soundEngine.playVoiceAck();
      onToast('Voice mic unavailable — type your command below');
      return;
    }

    try {
      soundEngine.playVoiceAck();
      const rec = new SpeechCtor();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript || '';
        setVoiceText(transcript);
        if (transcript) executeVoiceCommand(transcript);
      };
      rec.onerror = () => setVoiceListening(false);
      rec.onend = () => setVoiceListening(false);
      recognitionRef.current = rec;
      setVoiceListening(true);
      rec.start();
    } catch {
      setVoiceListening(false);
      onToast('Type a command in the voice bar');
    }
  };

  // Keyboard support for Standard & Scientific calculator modes
  const handlersRef = useRef({ appendToken, handleBackspace, handleClear, handleEquals });
  handlersRef.current = { appendToken, handleBackspace, handleClear, handleEquals };

  useEffect(() => {
    if (mode === 'converter' || mode === 'ar') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() || '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || target?.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (/^[0-9.()]$/.test(e.key)) {
        e.preventDefault();
        handlersRef.current.appendToken(e.key);
      } else if (e.key === '+') {
        e.preventDefault();
        handlersRef.current.appendToken('+');
      } else if (e.key === '-') {
        e.preventDefault();
        handlersRef.current.appendToken('−');
      } else if (e.key === '*') {
        e.preventDefault();
        handlersRef.current.appendToken('×');
      } else if (e.key === '/') {
        e.preventDefault();
        handlersRef.current.appendToken('÷');
      } else if (e.key === '%' || e.key === '^' || e.key === '!') {
        e.preventDefault();
        handlersRef.current.appendToken(e.key);
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handlersRef.current.handleEquals();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handlersRef.current.handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handlersRef.current.handleClear();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode]);

  // Unit converter handlers
  const activeCategoryDef = useMemo(
    () => UNIT_CATEGORIES.find((c) => c.id === unitCategory) ?? UNIT_CATEGORIES[0],
    [unitCategory],
  );

  const handleSelectCategory = (catId: UnitCategoryId) => {
    soundEngine.playClick();
    const cat = UNIT_CATEGORIES.find((c) => c.id === catId) ?? UNIT_CATEGORIES[0];
    const u1 = cat.units[0].id;
    const u2 = (cat.units[1] ?? cat.units[0]).id;
    setUnitCategory(catId);
    setFromUnit(u1);
    setToUnit(u2);
    setFromValue('1');
    setToValue(formatQuantumNumber(convertUnitValue(catId, 1, u1, u2)));
  };

  const handleFromInput = (raw: string) => {
    setFromValue(raw);
    const num = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(num)) {
      setToValue('');
      return;
    }
    setToValue(formatQuantumNumber(convertUnitValue(unitCategory, num, fromUnit, toUnit)));
  };

  const handleToInput = (raw: string) => {
    setToValue(raw);
    const num = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(num)) {
      setFromValue('');
      return;
    }
    setFromValue(formatQuantumNumber(convertUnitValue(unitCategory, num, toUnit, fromUnit)));
  };

  const handleSwapUnits = () => {
    soundEngine.playToggle(true);
    const prevFrom = fromUnit;
    const prevTo = toUnit;
    setFromUnit(prevTo);
    setToUnit(prevFrom);
    const num = Number(fromValue);
    if (Number.isFinite(num) && fromValue.trim() !== '') {
      setToValue(formatQuantumNumber(convertUnitValue(unitCategory, num, prevTo, prevFrom)));
    }
  };

  const handleChangeFromUnit = (nextUnit: string) => {
    soundEngine.playClick();
    setFromUnit(nextUnit);
    const num = Number(fromValue);
    if (Number.isFinite(num) && fromValue.trim() !== '') {
      setToValue(formatQuantumNumber(convertUnitValue(unitCategory, num, nextUnit, toUnit)));
    }
  };

  const handleChangeToUnit = (nextUnit: string) => {
    soundEngine.playClick();
    setToUnit(nextUnit);
    const num = Number(fromValue);
    if (Number.isFinite(num) && fromValue.trim() !== '') {
      setToValue(formatQuantumNumber(convertUnitValue(unitCategory, num, fromUnit, nextUnit)));
    }
  };

  return (
    <>
    <div className="cq-panel-enter relative max-w-[920px] mx-auto space-y-4">
      {/* Mode bar + Voice & History toggles */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="w-full sm:w-auto grid grid-cols-4 sm:inline-flex items-center gap-0.5 sm:gap-1 p-1 rounded-xl cq-glass">
          {(
            [
              { id: 'standard', label: 'Standard', short: 'STD' },
              { id: 'scientific', label: 'Scientific', short: 'SCI' },
              { id: 'converter', label: 'Converter', short: 'Units' },
              { id: 'ar', label: 'AR HUD', short: 'AR' },
            ] as const
          ).map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`calc-mode-${item.id}`}
                onClick={() => {
                  soundEngine.playClick();
                  onChangeMode(item.id);
                }}
                className={`inline-flex items-center justify-center gap-1 px-2 sm:px-3.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-medium whitespace-nowrap cursor-pointer transition-all ${
                  active ? 'text-slate-950 font-semibold' : 'text-slate-300 hover:text-white'
                }`}
                style={
                  active
                    ? { background: theme.hex, boxShadow: `0 0 18px rgba(${theme.rgb}, 0.4)` }
                    : undefined
                }
              >
                {item.id === 'ar' && <ScanLine className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                <span className="sm:hidden">{item.short}</span>
                <span className="hidden sm:inline">{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 ml-auto">
          {(mode === 'scientific' || mode === 'ar') && (
            <button
              type="button"
              data-testid="calc-angle-toggle"
              onClick={() => {
                soundEngine.playToggle(angleMode === 'DEG');
                onToggleAngleMode();
              }}
              className="cq-glass px-3 py-1.5 rounded-lg text-xs font-mono font-semibold cursor-pointer"
              style={{ color: theme.hex }}
            >
              {angleMode}
            </button>
          )}
          <button
            type="button"
            data-testid="calc-voice-btn"
            aria-label="Toggle voice command bridge"
            onClick={handleToggleVoiceMic}
            className={`cq-glass inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-all ${
              voiceListening ? 'text-slate-950 font-semibold' : 'text-slate-200 hover:text-white'
            }`}
            style={
              voiceListening
                ? { background: theme.hex, boxShadow: `0 0 16px rgba(${theme.rgb}, 0.55)` }
                : undefined
            }
          >
            {voiceListening ? (
              <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Mic className="w-3.5 h-3.5" style={{ color: theme.hex }} aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{voiceListening ? 'Listening' : 'Voice'}</span>
          </button>
          <button
            type="button"
            data-testid="calc-history-toggle"
            onClick={() => {
              soundEngine.playClick();
              setHistoryOpen((o) => !o);
            }}
            className="cq-glass inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-200 hover:text-white cursor-pointer"
          >
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            <span>History ({history.length})</span>
          </button>
        </div>
      </div>

      {/* Bidirectional Voice Command Bar */}
      {voiceBarOpen && (
        <form
          data-testid="calc-voice-bar"
          onSubmit={(e) => {
            e.preventDefault();
            executeVoiceCommand(voiceText);
          }}
          className="cq-glass rounded-2xl p-2.5 sm:p-3 flex flex-col gap-2"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              data-testid="calc-voice-input"
              value={voiceText}
              onChange={(e) => setVoiceText(e.target.value)}
              placeholder='Ask Jarvis: "calculate 15% of 8500", "open distance measurement", "convert 120 km/h to m/s"...'
              aria-label="Voice or typed calculator command"
              className="flex-1 min-w-0 bg-slate-950/75 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              data-testid="calc-voice-submit"
              className="cq-accent-btn px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Run</span>
            </button>
            <button
              type="button"
              onClick={() => setVoiceBarOpen(false)}
              aria-label="Close voice command bar"
              className="p-2 text-slate-400 hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          {lastVoiceReply && (
            <p
              data-testid="calc-voice-reply"
              className="px-1 text-[11px] font-mono text-slate-300"
            >
              <span style={{ color: theme.hex }}>JARVIS:</span> {lastVoiceReply}
            </p>
          )}
        </form>
      )}

      {mode === 'ar' ? (
        <QuantumArHud
          theme={theme}
          activeTool={arTool}
          angleMode={angleMode}
          onChangeTool={setArTool}
          onSendValueToCalc={handleArSendToCalc}
          onSendValueToMemory={(val, label) => {
            onChangeMemory(memory + val);
            onToast(label);
          }}
          onToast={onToast}
        />
      ) : mode === 'converter' ? (
        <div data-testid="quantum-converter-panel" className="cq-glass-accent cq-panel-enter rounded-3xl p-5 sm:p-7 space-y-5">
          {/* Category tabs */}
          <div className="flex flex-wrap gap-2">
            {UNIT_CATEGORIES.map((cat) => {
              const active = unitCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  data-testid={`converter-cat-${cat.id}`}
                  onClick={() => handleSelectCategory(cat.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-medium cursor-pointer transition-all ${
                    active ? 'text-slate-950 font-semibold' : 'cq-key-btn text-slate-200'
                  }`}
                  style={
                    active
                      ? { background: theme.hex, boxShadow: `0 0 16px rgba(${theme.rgb}, 0.4)` }
                      : undefined
                  }
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          {/* Two-way conversion matrix */}
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-4 items-center">
            <div className="rounded-2xl bg-slate-950/75 border border-slate-800/80 p-4 space-y-3">
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">From</span>
                <select
                  aria-label="Convert from unit"
                  value={fromUnit}
                  onChange={(e) => handleChangeFromUnit(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700/80 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
                >
                  {activeCategoryDef.units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.label} ({u.symbol})
                    </option>
                  ))}
                </select>
              </label>
              <input
                type="number"
                data-testid="converter-from-input"
                value={fromValue}
                onChange={(e) => handleFromInput(e.target.value)}
                aria-label="From value"
                className="w-full px-3 py-3 rounded-xl bg-slate-900/90 border border-slate-700/70 font-mono tabular-nums text-2xl font-bold text-slate-50 focus:outline-none focus:border-cyan-400"
              />
            </div>

            <button
              type="button"
              onClick={handleSwapUnits}
              aria-label="Swap conversion units"
              className="cq-accent-btn mx-auto w-11 h-11 rounded-full flex items-center justify-center cursor-pointer"
            >
              <ArrowLeftRight className="w-4 h-4" aria-hidden="true" />
            </button>

            <div className="rounded-2xl bg-slate-950/75 border border-slate-800/80 p-4 space-y-3">
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">To</span>
                <select
                  aria-label="Convert to unit"
                  value={toUnit}
                  onChange={(e) => handleChangeToUnit(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700/80 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
                >
                  {activeCategoryDef.units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.label} ({u.symbol})
                    </option>
                  ))}
                </select>
              </label>
              <input
                type="number"
                data-testid="converter-to-input"
                value={toValue}
                onChange={(e) => handleToInput(e.target.value)}
                aria-label="To value"
                className="w-full px-3 py-3 rounded-xl bg-slate-900/90 border border-slate-700/70 font-mono tabular-nums text-2xl font-bold focus:outline-none focus:border-cyan-400"
                style={{ color: theme.hex }}
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleCopyText(toValue, 'Converted value copied')}
              disabled={!toValue}
              className="cq-glass inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-slate-200 hover:text-white disabled:opacity-40 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Copy Result</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          key={errorAnimKey}
          className={`cq-glass-accent rounded-3xl p-4 sm:p-6 space-y-4 ${
            errorMsg ? 'border-rose-500/75 shadow-[0_0_32px_rgba(244,63,94,0.3)] cq-shake-x' : ''
          }`}
        >
          {/* Display Panel */}
          <div className="rounded-2xl bg-slate-950/80 border border-slate-800/80 p-4 sm:p-5 min-h-[126px] flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
                <span>{mode === 'scientific' ? `SCI · ${angleMode}` : 'STD'}</span>
                {memory !== 0 && (
                  <span className="inline-flex items-center gap-1.5 text-slate-200">
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ background: theme.hex, boxShadow: `0 0 8px ${theme.hex}` }}
                      aria-hidden="true"
                    />
                    <span>M = {formatQuantumNumber(memory)}</span>
                  </span>
                )}
              </div>
              <button
                type="button"
                data-testid="calc-copy-result-btn"
                onClick={() => void handleCopyText(justEvaluated ? resultText : livePreview || expression || resultText)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-white cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copy</span>
              </button>
            </div>

            <div className="text-right overflow-x-auto">
              {justEvaluated && evaluatedExpr && (
                <p
                  key={`expr-${equalsAnimKey}`}
                  className="cq-expr-slide font-mono tabular-nums text-xs sm:text-sm text-slate-400 mb-1"
                >
                  {evaluatedExpr} =
                </p>
              )}
              <div
                data-testid="calc-main-display"
                key={justEvaluated ? `res-${equalsAnimKey}` : 'active'}
                className={`font-mono tabular-nums font-bold leading-tight break-all ${
                  justEvaluated
                    ? 'cq-equals-pop text-3xl sm:text-5xl'
                    : 'text-2xl sm:text-4xl text-slate-50'
                }`}
                style={{
                  color: errorMsg ? '#fb7185' : justEvaluated ? theme.hex : undefined,
                  textShadow: errorMsg
                    ? '0 0 18px rgba(244,63,94,0.55)'
                    : justEvaluated
                      ? `0 0 24px rgba(${theme.rgb}, 0.55)`
                      : undefined,
                }}
              >
                {expression || resultText}
              </div>
              <p
                data-testid="calc-preview"
                className={`mt-1 min-h-[18px] font-mono tabular-nums text-xs sm:text-sm ${
                  errorMsg ? 'text-rose-400 font-medium' : 'text-slate-400'
                }`}
              >
                {errorMsg ? errorMsg : livePreview !== null ? `= ${livePreview}` : ''}
              </p>
            </div>
          </div>

          {/* Memory Bar */}
          <div className="grid grid-cols-4 gap-2">
            {(['MC', 'MR', 'M+', 'M-'] as const).map((memOp) => (
              <button
                key={memOp}
                type="button"
                data-testid={`calc-mem-${memOp}`}
                onClick={() => handleMemoryOp(memOp)}
                className="cq-key-btn rounded-lg py-1.5 text-xs font-mono font-semibold text-slate-300 hover:text-white cursor-pointer flex items-center justify-center gap-1.5"
              >
                <span>{memOp}</span>
                {memOp === 'MR' && memory !== 0 && (
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ background: theme.hex, boxShadow: `0 0 6px ${theme.hex}` }}
                    aria-hidden="true"
                  />
                )}
              </button>
            ))}
          </div>

          {/* Scientific keypad row grid */}
          {mode === 'scientific' && (
            <div className="cq-panel-enter grid grid-cols-4 sm:grid-cols-6 gap-2">
              <CalcKey theme={theme} label="sin" onPress={() => appendToken('sin(')} />
              <CalcKey theme={theme} label="cos" onPress={() => appendToken('cos(')} />
              <CalcKey theme={theme} label="tan" onPress={() => appendToken('tan(')} />
              <CalcKey theme={theme} label="log" onPress={() => appendToken('log(')} />
              <CalcKey theme={theme} label="ln" onPress={() => appendToken('ln(')} />
              <CalcKey theme={theme} label="√" onPress={() => appendToken('sqrt(')} />
              <CalcKey theme={theme} label="x²" onPress={() => appendToken('^2')} />
              <CalcKey theme={theme} label="xʸ" onPress={() => appendToken('^')} />
              <CalcKey theme={theme} label="1/x" onPress={() => appendToken('inv(')} />
              <CalcKey theme={theme} label="n!" onPress={() => appendToken('!')} />
              <CalcKey theme={theme} label="π" onPress={() => appendToken('π')} />
              <CalcKey theme={theme} label="e" onPress={() => appendToken('e')} />
            </div>
          )}

          {/* Standard keypad */}
          <div className="grid grid-cols-4 gap-2 sm:gap-2.5">
            <CalcKey theme={theme} danger label="AC" testId="calc-key-ac" onPress={handleClear} />
            <CalcKey theme={theme} label="( )" onPress={() => {
              const opens = (expression.match(/\(/g) || []).length;
              const closes = (expression.match(/\)/g) || []).length;
              appendToken(opens > closes ? ')' : '(');
            }} />
            <CalcKey theme={theme} label="%" onPress={() => appendToken('%')} />
            <CalcKey
              theme={theme}
              label={<Delete className="w-4 h-4" aria-hidden="true" />}
              ariaLabel="Backspace"
              onPress={handleBackspace}
            />

            <CalcKey theme={theme} label="7" testId="calc-key-7" onPress={() => appendToken('7')} />
            <CalcKey theme={theme} label="8" testId="calc-key-8" onPress={() => appendToken('8')} />
            <CalcKey theme={theme} label="9" testId="calc-key-9" onPress={() => appendToken('9')} />
            <CalcKey theme={theme} label="÷" testId="calc-key-div" onPress={() => appendToken('÷')} />

            <CalcKey theme={theme} label="4" testId="calc-key-4" onPress={() => appendToken('4')} />
            <CalcKey theme={theme} label="5" testId="calc-key-5" onPress={() => appendToken('5')} />
            <CalcKey theme={theme} label="6" testId="calc-key-6" onPress={() => appendToken('6')} />
            <CalcKey theme={theme} label="×" testId="calc-key-mul" onPress={() => appendToken('×')} />

            <CalcKey theme={theme} label="1" testId="calc-key-1" onPress={() => appendToken('1')} />
            <CalcKey theme={theme} label="2" testId="calc-key-2" onPress={() => appendToken('2')} />
            <CalcKey theme={theme} label="3" testId="calc-key-3" onPress={() => appendToken('3')} />
            <CalcKey theme={theme} label="−" testId="calc-key-sub" onPress={() => appendToken('−')} />

            <CalcKey theme={theme} label="±" onPress={handleNegate} />
            <CalcKey theme={theme} label="0" testId="calc-key-0" onPress={() => appendToken('0')} />
            <CalcKey theme={theme} label="." onPress={() => appendToken('.')} />
            <CalcKey theme={theme} label="+" testId="calc-key-add" onPress={() => appendToken('+')} />

            <CalcKey
              theme={theme}
              accent
              label="="
              testId="calc-key-equals"
              onPress={handleEquals}
              className="col-span-4 h-12 sm:h-[52px] text-lg font-bold"
            />
          </div>
        </div>
      )}
    </div>

      {/* Slide-out History Drawer */}
      {historyOpen && (
        <div
          className="fixed inset-0 z-[60] w-full max-w-[100vw] h-[100dvh] flex justify-end bg-black/60 backdrop-blur-xs overflow-hidden"
          onClick={() => setHistoryOpen(false)}
        >
          <aside
            data-testid="calc-history-drawer"
            onClick={(e) => e.stopPropagation()}
            className="jarvis-drawer max-w-[min(24rem,100vw)] cq-glass-accent border-l border-slate-700/60 p-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4" style={{ color: theme.hex }} aria-hidden="true" />
                <h3 className="text-base font-semibold text-slate-100">Calculation History</h3>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close history drawer"
                className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {history.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
                No calculations yet.
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                {history.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl bg-slate-950/70 border border-slate-800/80 p-3 hover:border-slate-600 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        setExpression(item.expression);
                        setResultText(item.result);
                        setJustEvaluated(false);
                        setHistoryOpen(false);
                      }}
                      className="w-full text-left cursor-pointer"
                    >
                      <p className="text-xs font-mono text-slate-400 truncate">
                        {item.expression} =
                      </p>
                      <p className="text-lg font-mono tabular-nums font-bold mt-0.5" style={{ color: theme.hex }}>
                        {item.result}
                      </p>
                    </button>
                    <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500 font-mono">
                      <span>{item.timestamp} · {item.angleMode}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(item.result)}
                        className="inline-flex items-center gap-1 text-slate-400 hover:text-white cursor-pointer"
                      >
                        <Copy className="w-3 h-3" aria-hidden="true" />
                        <span>Copy</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              data-testid="calc-clear-history-btn"
              disabled={history.length === 0}
              onClick={() => {
                soundEngine.playToggle(false);
                onClearHistory();
              }}
              className="cq-glass inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-medium text-rose-300 hover:text-rose-200 disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear History</span>
            </button>
          </aside>
        </div>
      )}
    </>
  );
}
