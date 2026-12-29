import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Heart, Sparkles, Users, Volume2, X } from 'lucide-react';
import {
  getSubPresetsForMode,
  loadSelectedSubPresetId,
  type VoiceSubPreset,
} from '../utils/v4Experience';

export interface VoicePresetCustomParams {
  rate: number;
  pitch: number;
  warmth: number;
  expressiveness: number;
}

interface VoicePresetBottomSheetProps {
  mode: 'girlfriend' | 'bestie' | null;
  onClose: () => void;
  onPreview: (preset: VoiceSubPreset, params: VoicePresetCustomParams) => void;
  onSaveAndActivate: (preset: VoiceSubPreset, params: VoicePresetCustomParams) => void;
}

export function VoicePresetBottomSheet({
  mode,
  onClose,
  onPreview,
  onSaveAndActivate,
}: VoicePresetBottomSheetProps) {
  const presets = mode ? getSubPresetsForMode(mode) : [];
  const [selectedId, setSelectedId] = useState<string>('');
  const [rate, setRate] = useState<number>(0.9);
  const [pitch, setPitch] = useState<number>(1.24);
  const [warmth, setWarmth] = useState<number>(0.9);
  const [expressiveness, setExpressiveness] = useState<number>(0.78);
  const [livePreview, setLivePreview] = useState<boolean>(true);

  useEffect(() => {
    if (!mode) return;
    const savedId = loadSelectedSubPresetId(mode);
    const list = getSubPresetsForMode(mode);
    const active = list.find((p) => p.id === savedId) ?? list[0];
    setSelectedId(active.id);
    setRate(active.rate);
    setPitch(active.pitch);
    setWarmth(active.warmth);
    setExpressiveness(active.expressiveness);
  }, [mode]);

  useEffect(() => {
    if (!mode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, onClose]);

  if (!mode || typeof document === 'undefined') return null;
  const activePreset = presets.find((p) => p.id === selectedId) ?? presets[0];
  const isGirlfriend = mode === 'girlfriend';
  const currentParams: VoicePresetCustomParams = {
    rate,
    pitch,
    warmth,
    expressiveness,
  };

  const handleSelectCard = (preset: VoiceSubPreset) => {
    setSelectedId(preset.id);
    setRate(preset.rate);
    setPitch(preset.pitch);
    setWarmth(preset.warmth);
    setExpressiveness(preset.expressiveness);
    if (livePreview) {
      onPreview(preset, {
        rate: preset.rate,
        pitch: preset.pitch,
        warmth: preset.warmth,
        expressiveness: preset.expressiveness,
      });
    }
  };

  const triggerSliderPreview = (next: Partial<VoicePresetCustomParams>) => {
    if (!livePreview) return;
    onPreview(activePreset, { ...currentParams, ...next });
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isGirlfriend ? 'Sweet Companion Voice Studio' : 'Bestie Voice Studio'}
      className="fixed inset-0 z-[100] w-full max-w-[100vw] flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 sm:p-4 overflow-hidden"
      onClick={onClose}
    >
      <div
        className="w-full max-w-full sm:max-w-xl max-h-[88dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-sky-400/30 bg-[#071024] p-4 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[0_-12px_48px_rgba(2,6,23,0.75)] gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle for mobile feel */}
        <div className="sm:hidden w-10 h-1 rounded-full bg-slate-700 mx-auto -mt-1 -mb-1 shrink-0" aria-hidden="true" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3 shrink-0">
          <div className="space-y-1">
            <h2 className="text-lg font-display font-bold text-white flex items-center gap-2">
              {isGirlfriend ? (
                <Heart className="w-5 h-5 text-rose-400" aria-hidden="true" />
              ) : (
                <Users className="w-5 h-5 text-cyan-300" aria-hidden="true" />
              )}
              {isGirlfriend ? 'Sweet Companion Voice Studio' : 'Bestie Voice Studio'}
            </h2>
            <p className="text-xs text-slate-300">
              {isGirlfriend
                ? 'Warm, caring Hinglish companion presets with real pitch, speed & warmth shaping.'
                : 'Casual, witty Hinglish friend presets with real pitch, speed & warmth shaping.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice studio sheet"
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* AI disclosure + Live Preview switch */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-sky-200/90 bg-sky-500/10 border border-sky-400/25 rounded-xl px-3 py-2 shrink-0">
          <span className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-cyan-300 shrink-0" aria-hidden="true" />
            <span>Switching presets updates real voice pitch, speed, warmth &amp; tone instantly.</span>
          </span>
          <label className="inline-flex items-center gap-1.5 font-semibold text-cyan-200 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={livePreview}
              onChange={(e) => setLivePreview(e.target.checked)}
              className="accent-cyan-400"
            />
            Live preview
          </label>
        </div>

        {/* Scrollable Preset Cards */}
        <div className="space-y-2 overflow-y-auto pr-1 min-h-0 flex-1">
          {presets.map((preset) => {
            const selected = preset.id === activePreset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectCard(preset)}
                className={`w-full text-left p-3 rounded-2xl border transition-all cursor-pointer ${
                  selected
                    ? isGirlfriend
                      ? 'bg-rose-500/12 border-rose-400/60 shadow-[0_0_20px_rgba(244,63,94,0.16)]'
                      : 'bg-cyan-500/12 border-cyan-400/60 shadow-[0_0_20px_rgba(34,211,238,0.16)]'
                    : 'bg-slate-900/65 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-white">{preset.name}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                      P {preset.pitch.toFixed(2)} · {preset.rate.toFixed(2)}× · W {Math.round(preset.warmth * 100)}%
                    </span>
                    {selected && (
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                          isGirlfriend ? 'text-rose-300' : 'text-cyan-300'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Selected
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-xs text-slate-300 mt-1">{preset.tagline}</p>
                <p className="text-[11px] italic text-slate-400 mt-1">
                  &ldquo;{preset.samplePhrase}&rdquo;
                </p>
              </button>
            );
          })}
        </div>

        {/* Fixed Footer: Pitch, Speed, Warmth & Expressiveness Sliders + Actions */}
        <div className="shrink-0 space-y-3 pt-3 border-t border-slate-800">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="space-y-1 text-xs text-slate-300">
              <span className="flex items-center justify-between">
                <span>Pitch</span>
                <span className="font-mono text-rose-300 tabular-nums">{pitch.toFixed(2)}</span>
              </span>
              <input
                type="range"
                aria-label="Voice pitch"
                min={0.75}
                max={1.55}
                step={0.02}
                value={pitch}
                onChange={(e) => setPitch(Number(e.target.value))}
                onMouseUp={() => triggerSliderPreview({ pitch })}
                onTouchEnd={() => triggerSliderPreview({ pitch })}
                className="w-full accent-rose-400 cursor-pointer"
              />
            </label>
            <label className="space-y-1 text-xs text-slate-300">
              <span className="flex items-center justify-between">
                <span>Speed</span>
                <span className="font-mono text-cyan-300 tabular-nums">{rate.toFixed(2)}×</span>
              </span>
              <input
                type="range"
                aria-label="Voice speed"
                min={0.72}
                max={1.35}
                step={0.02}
                value={rate}
                onChange={(e) => setRate(Number(e.target.value))}
                onMouseUp={() => triggerSliderPreview({ rate })}
                onTouchEnd={() => triggerSliderPreview({ rate })}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </label>
            <label className="space-y-1 text-xs text-slate-300">
              <span className="flex items-center justify-between">
                <span>Tone / Warmth</span>
                <span className="font-mono text-amber-300 tabular-nums">{Math.round(warmth * 100)}%</span>
              </span>
              <input
                type="range"
                aria-label="Voice warmth"
                min={0.1}
                max={1}
                step={0.05}
                value={warmth}
                onChange={(e) => setWarmth(Number(e.target.value))}
                onMouseUp={() => triggerSliderPreview({ warmth })}
                onTouchEnd={() => triggerSliderPreview({ warmth })}
                className="w-full accent-amber-400 cursor-pointer"
              />
            </label>
            <label className="space-y-1 text-xs text-slate-300">
              <span className="flex items-center justify-between">
                <span>Expressiveness</span>
                <span className="font-mono text-violet-300 tabular-nums">{Math.round(expressiveness * 100)}%</span>
              </span>
              <input
                type="range"
                aria-label="Voice expressiveness"
                min={0.3}
                max={1}
                step={0.05}
                value={expressiveness}
                onChange={(e) => setExpressiveness(Number(e.target.value))}
                onMouseUp={() => triggerSliderPreview({ expressiveness })}
                onTouchEnd={() => triggerSliderPreview({ expressiveness })}
                className="w-full accent-violet-400 cursor-pointer"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              Active: P {pitch.toFixed(2)} · {rate.toFixed(2)}× · Warmth {Math.round(warmth * 100)}% · Exp {Math.round(expressiveness * 100)}%
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onPreview(activePreset, currentParams)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-cyan-100 bg-slate-900 hover:bg-slate-800 border border-sky-400/40 rounded-xl cursor-pointer min-h-[42px]"
              >
                <Volume2 className="w-4 h-4 text-cyan-300" aria-hidden="true" />
                Preview Voice
              </button>
              <button
                type="button"
                onClick={() => onSaveAndActivate(activePreset, currentParams)}
                className={`inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl cursor-pointer min-h-[42px] ${
                  isGirlfriend
                    ? 'bg-rose-400 hover:bg-rose-300 text-slate-950'
                    : 'bg-cyan-400 hover:bg-cyan-300 text-slate-950'
                }`}
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                Save &amp; Activate
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
