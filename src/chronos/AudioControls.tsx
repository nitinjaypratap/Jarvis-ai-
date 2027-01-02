import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Link2, Mic, Plus, Search, Trash2, Volume2, X } from 'lucide-react';
import {
  DEFAULT_TONE_ID,
  FREQUENCY_LIMITS,
  RINGTONE_PRESETS,
  TONE_SHAPES,
  buildShapePreset,
  clampHz,
  describeRingtone,
  getRingtone,
  ringtonesByCategory,
} from './ringtones';
import {
  VIBRATION_PATTERNS,
  channelSourceId,
  isValidStreamUrl,
  type ChannelAudioSettings,
  type CustomTone,
  type VibrationPatternId,
} from './audioSettings';
import {
  customMediaRef,
  deleteCustomSound,
  listCustomSounds,
  putCustomSound,
  validateCustomSound,
  type StoredCustomSound,
} from './customSoundStore';
import { soundEngine } from './soundEngine';
import type { SuiteThemeDef } from './types';

interface AudioControlsProps {
  scope: 'alarm' | 'timer';
  channel: ChannelAudioSettings;
  onChange: (patch: Partial<ChannelAudioSettings>) => void;
  theme: SuiteThemeDef;
}

const PREVIEW_MS = 2600;

export function AudioControls({ scope, channel, onChange, theme }: AudioControlsProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [customs, setCustoms] = useState<StoredCustomSound[]>([]);
  const previewTimer = useRef<number | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const recordTimer = useRef<number | null>(null);

  const activePreset = useMemo(
    () => (channel.useShape ? buildShapePreset(channel.shape, channel.hz) : getRingtone(channel.toneId)),
    [channel.useShape, channel.shape, channel.hz, channel.toneId],
  );
  const activeCustom = channel.toneId.startsWith('custom:')
    ? customs.find((c) => `custom:${c.id}` === channel.toneId)
    : undefined;

  useEffect(() => {
    let alive = true;
    void listCustomSounds().then((rows) => {
      if (alive) setCustoms(rows);
    });
    return () => {
      alive = false;
      if (previewTimer.current !== null) window.clearTimeout(previewTimer.current);
      if (recordTimer.current !== null) window.clearTimeout(recordTimer.current);
    };
  }, []);

  const stopPreview = useCallback(() => soundEngine.stopAlarmLoop(), []);
  useEffect(() => () => stopPreview(), [stopPreview]);

  /** One tap = ring it exactly the way it will ring for real. */
  const preview = useCallback(
    (override: Partial<ChannelAudioSettings> = {}) => {
      const merged = { ...channel, ...override };
      soundEngine.stopAlarmLoop();
      if (merged.toneId.startsWith('custom:')) {
        const id = merged.toneId.slice('custom:'.length);
        void import('./customSoundStore').then(({ getCustomSoundUrl }) =>
          getCustomSoundUrl(id).then((url) => {
            if (url) soundEngine.startMediaLoop(url, { volume: merged.volume, cadenceMs: merged.cadenceMs });
          }),
        );
      } else {
        soundEngine.startAlarmLoop(channelSourceId(merged), {
          volume: merged.volume,
          cadenceMs: merged.cadenceMs,
          rampMs: merged.rampMs,
          vibrateOnly: merged.vibrateOnly,
          vibration: merged.vibration,
          shape: merged.shape,
          hz: merged.hz,
        });
      }
      if (previewTimer.current !== null) window.clearTimeout(previewTimer.current);
      previewTimer.current = window.setTimeout(() => soundEngine.stopAlarmLoop(), PREVIEW_MS);
    },
    [channel],
  );

  const pick = (toneId: string) => {
    soundEngine.playClick();
    onChange({ toneId, useShape: false });
    preview({ toneId, useShape: false });
    setPickerOpen(false);
  };

  const useShape = (shapeId: ChannelAudioSettings['shape']) => {
    onChange({ shape: shapeId, useShape: true });
    preview({ shape: shapeId, useShape: true });
  };

  const addFile = async (file: File | null | undefined, kind: 'audio-file' | 'video-file') => {
    if (!file) return;
    const check = validateCustomSound(kind, {
      name: file.name,
      mime: file.type,
      bytes: file.size,
      count: customs.length,
    });
    if (!check.ok) {
      setNotice(check.reason ?? 'That file cannot be used.');
      return;
    }
    const id = `cs_${Date.now().toString(36)}`;
    const meta: StoredCustomSound = {
      id,
      name: file.name.replace(/\.[^.]+$/, '').slice(0, 48),
      source: kind,
      mime: file.type || 'application/octet-stream',
      bytes: file.size,
      createdAtIso: new Date().toISOString(),
    };
    await putCustomSound(meta, file);
    setCustoms((prev) => [meta, ...prev]);
    const tone: CustomTone = {
      id,
      name: meta.name,
      mediaRef: customMediaRef(id),
      source: kind,
      fallbackToneId: DEFAULT_TONE_ID,
      createdAtIso: meta.createdAtIso,
    };
    onChange({ toneId: `custom:${id}`, customTones: [...(channel.customTones ?? []), tone] });
    setNotice(
      kind === 'video-file'
        ? 'Video saved — its audio plays while JARVIS is open. Phone-side ringing lands with the native audio bridge.'
        : `${meta.name} added and selected.`,
    );
  };

  const record = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setNotice('This browser cannot record audio. Chrome/Edge or the APK can.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
        const name = `Recording ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        const check = validateCustomSound('recording', { name, mime: blob.type, bytes: blob.size, count: customs.length });
        if (!check.ok) {
          setNotice(check.reason ?? 'Recording too large.');
          return;
        }
        const id = `cs_${Date.now().toString(36)}`;
        const meta: StoredCustomSound = {
          id,
          name: name.slice(0, 48),
          source: 'recording',
          mime: blob.type,
          bytes: blob.size,
          createdAtIso: new Date().toISOString(),
        };
        await putCustomSound(meta, blob);
        setCustoms((prev) => [meta, ...prev]);
        onChange({
          toneId: `custom:${id}`,
          customTones: [
            ...(channel.customTones ?? []),
            { id, name: meta.name, mediaRef: customMediaRef(id), source: 'recording', fallbackToneId: DEFAULT_TONE_ID, createdAtIso: meta.createdAtIso },
          ],
        });
        setNotice('Recording saved and selected.');
      };
      mr.start();
      setNotice('Recording… 30 s max.');
      recordTimer.current = window.setTimeout(() => mr.stop(), 30_000);
    } catch {
      setNotice('Microphone permission denied.');
    }
  };

  const removeTone = async (id: string) => {
    await deleteCustomSound(id);
    setCustoms((prev) => prev.filter((c) => c.id !== id));
    onChange({
      customTones: (channel.customTones ?? []).filter((t) => t.id !== id),
      ...(channel.toneId === `custom:${id}` ? { toneId: DEFAULT_TONE_ID } : {}),
    });
  };

  const groups = ringtonesByCategory();
  const filtered = (list: typeof RINGTONE_PRESETS) =>
    query.trim()
      ? list.filter((p) => `${p.name} ${p.desc} ${p.category}`.toLowerCase().includes(query.trim().toLowerCase()))
      : list;

  return (
    <div className="space-y-3" data-testid={`audio-controls-${scope}`}>
      {/* Active ringtone row — one tap opens the picker */}
      <button
        type="button"
        data-testid={`audio-row-${scope}`}
        onClick={() => {
          soundEngine.playClick();
          setPickerOpen(true);
        }}
        className="w-full flex items-center justify-between gap-3 text-left cq-glass rounded-xl px-4 py-3 hover:border-slate-500 cursor-pointer transition-colors"
      >
        <span className="min-w-0">
          <span className="block text-[10px] font-mono uppercase tracking-wider text-slate-400">
            {scope === 'alarm' ? 'Alarm ringtone' : 'Timer ringtone'}
          </span>
          <span className="block text-sm font-semibold text-slate-100 truncate">
            {activeCustom?.name ?? activePreset.name}
          </span>
          <span className="block text-[11px] text-slate-400 truncate">
            {activeCustom
              ? 'Custom sound · rings while JARVIS is open'
              : `${categoryLabel(activePreset.category)} · ${activePreset.waves.length} partials · every ${Math.round(activePreset.cadenceMs / 100) / 10}s`}
          </span>
        </span>
        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
      </button>

      {/* Controls directly below the row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="cq-glass rounded-xl px-4 py-3 block">
          <span className="flex items-center justify-between text-[11px] text-slate-300">
            <span>Volume</span>
            <span className="font-mono tabular-nums">{Math.round(channel.volume * 100)}%</span>
          </span>
          <input
            type="range"
            min={5}
            max={100}
            value={Math.round(channel.volume * 100)}
            onChange={(e) => onChange({ volume: Number(e.target.value) / 100 })}
            data-testid={`audio-volume-${scope}`}
            className="mt-2 w-full accent-current"
            style={{ color: theme.hex }}
          />
        </label>

        <label className="cq-glass rounded-xl px-4 py-3 block">
          <span className="flex items-center justify-between text-[11px] text-slate-300">
            <span>Gradual ramp</span>
            <span className="font-mono tabular-nums">{channel.rampMs === 0 ? 'instant' : `${(channel.rampMs / 1000).toFixed(1)}s`}</span>
          </span>
          <input
            type="range"
            min={0}
            max={6000}
            step={250}
            value={channel.rampMs}
            onChange={(e) => onChange({ rampMs: Number(e.target.value) })}
            data-testid={`audio-ramp-${scope}`}
            className="mt-2 w-full accent-current"
            style={{ color: theme.hex }}
          />
        </label>

        <label className="cq-glass rounded-xl px-4 py-3 block sm:col-span-2">
          <span className="flex items-center justify-between text-[11px] text-slate-300">
            <span>Base frequency</span>
            <span className="font-mono tabular-nums">{channel.hz} Hz</span>
          </span>
          <input
            type="range"
            min={FREQUENCY_LIMITS.min}
            max={FREQUENCY_LIMITS.max}
            step={10}
            value={clampHz(channel.hz)}
            onChange={(e) => onChange({ hz: clampHz(Number(e.target.value)), useShape: true })}
            data-testid={`audio-hz-${scope}`}
            className="mt-2 w-full accent-current"
            style={{ color: theme.hex }}
          />
          <span className="mt-2 flex flex-wrap gap-1.5">
            {TONE_SHAPES.map((shape) => {
              const active = channel.useShape && channel.shape === shape.id;
              return (
                <button
                  key={shape.id}
                  type="button"
                  title={shape.desc}
                  onClick={() => useShape(shape.id)}
                  data-testid={`audio-shape-${scope}-${shape.id}`}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer transition-all border ${
                    active ? 'text-slate-950 font-semibold' : 'bg-slate-900/70 text-slate-300 border-slate-800 hover:text-white'
                  }`}
                  style={active ? { background: theme.hex, borderColor: theme.hex } : undefined}
                >
                  {shape.label}
                </button>
              );
            })}
          </span>
        </label>

        <div className="cq-glass rounded-xl px-4 py-3 sm:col-span-2">
          <p className="text-[11px] text-slate-300 mb-2">Vibration</p>
          <div className="flex flex-wrap gap-1.5">
            {VIBRATION_PATTERNS.map((v) => {
              const active = channel.vibration === v.id || (channel.vibrateOnly && v.id === 'only');
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() =>
                    onChange(
                      v.id === 'only'
                        ? { vibrateOnly: !channel.vibrateOnly, vibration: 'only' }
                        : { vibration: v.id as VibrationPatternId, vibrateOnly: false },
                    )
                  }
                  data-testid={`audio-vib-${scope}-${v.id}`}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer transition-all border ${
                    active ? 'text-slate-950 font-semibold' : 'bg-slate-900/70 text-slate-300 border-slate-800 hover:text-white'
                  }`}
                  style={active ? { background: theme.hex, borderColor: theme.hex } : undefined}
                >
                  {v.label}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[10px] text-slate-500">
            Amplitude is ignored by some phones (Vivo/Xiaomi) — patterns still fire.
          </p>
        </div>
      </div>

      <button
        type="button"
        data-testid={`audio-test-${scope}`}
        onClick={() => preview()}
        className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold text-slate-950 cursor-pointer"
        style={{ background: theme.hex }}
      >
        <Volume2 className="w-4 h-4" aria-hidden="true" />
        <span>Test / Preview</span>
      </button>

      {notice && (
        <p role="status" data-testid={`audio-notice-${scope}`} className="text-[11px] text-amber-200">
          {notice}
        </p>
      )}

      {/* Picker sheet */}
      {pickerOpen && (
        <div className="jarvis-modal-backdrop z-[80] bg-[#02050c]/92 backdrop-blur-xl" role="dialog" aria-modal="true">
          <div className="jarvis-modal-card cq-glass rounded-2xl p-4 sm:p-5 max-h-[82dvh] overflow-hidden flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${RINGTONE_PRESETS.length} built-in tones…`}
                data-testid="audio-search"
                className="flex-1 min-w-0 bg-slate-950/80 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2"
                style={{ ['--tw-ring-color' as string]: theme.hex }}
              />
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                aria-label="Close ringtone picker"
                className="p-2 rounded-lg bg-slate-900/80 text-slate-300 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="overflow-y-auto pr-1 space-y-4">
              {groups.map((group) => {
                const items = filtered(group.presets);
                if (!items.length) return null;
                return (
                  <div key={group.category}>
                    <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">{group.label}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {items.map((p) => {
                        const active = !channel.useShape && channel.toneId === p.id;
                        const info = describeRingtone(p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => pick(p.id)}
                            data-testid={`tone-${p.id}`}
                            className={`text-left rounded-xl px-3 py-2.5 border transition-all cursor-pointer ${
                              active ? 'text-slate-950' : 'cq-glass text-slate-200 hover:border-slate-500'
                            }`}
                            style={active ? { background: theme.hex, borderColor: theme.hex } : undefined}
                          >
                            <span className="block text-sm font-semibold">{p.name}</span>
                            <span className={`block text-[11px] ${active ? 'text-slate-900/80' : 'text-slate-400'}`}>
                              {p.desc} · peak {info.peak.toFixed(2)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              <div>
                <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">Your sounds</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => fileInput.current?.click()}
                    data-testid="audio-add-file"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cq-glass cursor-pointer hover:border-slate-500"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Local audio / video file</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void record()}
                    data-testid="audio-add-record"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cq-glass cursor-pointer hover:border-slate-500"
                  >
                    <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Record with mic</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotice('Paste a YouTube / Spotify link below to wake to a stream, with a loud local fallback.')}
                    data-testid="audio-add-stream"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cq-glass cursor-pointer hover:border-slate-500"
                  >
                    <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Streaming wake-up link</span>
                  </button>
                </div>
                <input
                  ref={fileInput}
                  type="file"
                  accept="audio/*,video/mp4,video/x-m4v"
                  className="hidden"
                  data-testid="audio-file-input"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    const isVideo = f ? f.type.startsWith('video/') || /\.(mp4|m4v)$/i.test(f.name) : false;
                    void addFile(f, isVideo ? 'video-file' : 'audio-file');
                    e.target.value = '';
                  }}
                />

                {(channel.customTones ?? []).length > 0 && (
                  <ul className="mt-2 space-y-1.5">
                    {(channel.customTones ?? []).map((t) => (
                      <li key={t.id} className="flex items-center gap-2 rounded-xl cq-glass px-3 py-2">
                        <button
                          type="button"
                          onClick={() => pick(`custom:${t.id}`)}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <span className="block text-xs font-semibold text-slate-100 truncate">{t.name}</span>
                          <span className="block text-[10px] text-slate-400">
                            {t.source} · fallback {getRingtone(t.fallbackToneId).name}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeTone(t.id)}
                          aria-label={`Delete ${t.name}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <label className="mt-3 block">
                  <span className="text-[11px] text-slate-300">Streaming wake-up link (opens after the alarm rings)</span>
                  <input
                    value={channel.streamUrl ?? ''}
                    onChange={(e) => {
                      const url = e.target.value;
                      onChange({ streamUrl: url.trim() ? url : null });
                    }}
                    onBlur={(e) => {
                      const url = e.target.value.trim();
                      if (url && !isValidStreamUrl(url)) setNotice('Use a YouTube, YouTube Music or Spotify https link.');
                    }}
                    placeholder="https://music.youtube.com/…"
                    data-testid="audio-stream-url"
                    className="mt-1 w-full bg-slate-950/80 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-2"
                  />
                  <span className="mt-1 block text-[10px] text-slate-500">
                    DRM streams cannot be downloaded or used as the alarm source — the loud fallback above always rings, and the
                    link opens once you are awake and online.
                  </span>
                </label>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function categoryLabel(category: string): string {
  const map: Record<string, string> = {
    loud: 'Loud Wake-Up',
    classic: 'Classic Bells',
    zen: 'Soft Chimes & Zen',
    scifi: 'Electronic & Sci-Fi HUD',
    pulse: 'Rhythmic Pulses',
  };
  return map[category] ?? 'Ringtone';
}
