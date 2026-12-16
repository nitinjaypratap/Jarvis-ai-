import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Clapperboard,
  Copy,
  Download,
  Film,
  ImagePlus,
  MessageSquare,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ArenaImageAsset,
  ArenaProviderSummary,
  ArenaQueuedSubmission,
  ArenaVideoAspectRatio,
  ArenaVideoCameraPreset,
  ArenaVideoDuration,
  ArenaVideoFps,
  ArenaVideoResolution,
  ArenaVideoShot,
  ArenaVideoStudioState,
} from '../../types/arena';
import {
  VIDEO_ASPECT_RATIOS,
  VIDEO_CAMERA_PRESETS,
  VIDEO_DURATIONS,
  VIDEO_FPS_OPTIONS,
  VIDEO_RESOLUTIONS,
  VIDEO_STUDIO_STARTERS,
  createVideoShotId,
  evaluateVideoGenerationCapability,
  extractStoryboardShots,
  formatStoryboardMarkdown,
} from '../../utils/arenaVideo';
import { MarkdownMessage } from './MarkdownMessage';

interface VideoStudioWorkspaceProps {
  videoState: ArenaVideoStudioState;
  videoSubmissions: ArenaQueuedSubmission[];
  renderedClips: Array<{
    id: string;
    prompt: string;
    videoUrl: string;
    modelUsed: string;
    latencyMs?: number;
    createdAt: string;
  }>;
  imageAssets: ArenaImageAsset[];
  serverProviders: ArenaProviderSummary[];
  localOnly: boolean;
  adminMode: boolean;
  isGenerating: boolean;
  videoError: string | null;
  onDismissError: () => void;
  onUpdateState: (patch: Partial<ArenaVideoStudioState>) => void;
  onImportReferenceFrame: (file: File) => void;
  onSendShotSheetToChat: (markdown: string) => void;
  onFillPrompt: (
    prompt: string,
    opts?: {
      aspectRatio?: ArenaVideoAspectRatio;
      duration?: ArenaVideoDuration;
      cameraPreset?: ArenaVideoCameraPreset;
      audioDirection?: string;
      seedShots?: ArenaVideoShot[];
    },
  ) => void;
}

export function VideoStudioWorkspace({
  videoState,
  videoSubmissions,
  renderedClips,
  imageAssets,
  serverProviders,
  localOnly,
  adminMode,
  isGenerating,
  videoError,
  onDismissError,
  onUpdateState,
  onImportReferenceFrame,
  onSendShotSheetToChat,
  onFillPrompt,
}: VideoStudioWorkspaceProps) {
  const frameInputRef = useRef<HTMLInputElement | null>(null);
  const [copiedSheet, setCopiedSheet] = useState(false);

  const capability = useMemo(
    () => evaluateVideoGenerationCapability(serverProviders, localOnly),
    [serverProviders, localOnly],
  );

  const totalRuntimeSec = useMemo(
    () => videoState.shots.reduce((sum, s) => sum + s.durationSec, 0),
    [videoState.shots],
  );

  const handleAddBlankShot = () => {
    const newShot: ArenaVideoShot = {
      id: createVideoShotId(),
      title: `Shot ${videoState.shots.length + 1}`,
      durationSec: 4,
      cameraMove: videoState.cameraPreset,
      visualPrompt: '',
      audioCue: '',
    };
    onUpdateState({ shots: [...videoState.shots, newShot] });
  };

  const handleUpdateShot = (shotId: string, patch: Partial<ArenaVideoShot>) => {
    onUpdateState({
      shots: videoState.shots.map((s) => (s.id === shotId ? { ...s, ...patch } : s)),
    });
  };

  const handleMoveShot = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= videoState.shots.length) return;
    const next = [...videoState.shots];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onUpdateState({ shots: next });
  };

  const handleDeleteShot = (shotId: string) => {
    onUpdateState({ shots: videoState.shots.filter((s) => s.id !== shotId) });
  };

  const handleCopyShotSheet = async () => {
    if (videoState.shots.length === 0) return;
    const md = formatStoryboardMarkdown(videoState.shots, videoState);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedSheet(true);
      window.setTimeout(() => setCopiedSheet(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleExportShotSheet = () => {
    if (videoState.shots.length === 0) return;
    const md = formatStoryboardMarkdown(videoState.shots, videoState);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'jarvis_storyboard_sheet.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  let runningStartSec = 0;

  return (
    <div className="space-y-4 min-w-0" data-testid="video-studio-workspace">
      <input
        ref={frameInputRef}
        type="file"
        accept="image/*"
        data-testid="video-frame-file-input"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            onImportReferenceFrame(file);
            e.target.value = '';
          }
        }}
      />

      {/* Capability & Workflow Banner */}
      <div
        data-testid="video-capability-banner"
        className="rounded-lg border border-slate-800 bg-slate-950/85 p-3.5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Video studio workflow mode"
              className="inline-flex rounded-lg border border-slate-800 bg-slate-900 p-0.5"
            >
              <button
                type="button"
                data-testid="video-mode-storyboard"
                aria-pressed={videoState.actionMode === 'storyboard'}
                onClick={() => onUpdateState({ actionMode: 'storyboard' })}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  videoState.actionMode === 'storyboard'
                    ? 'bg-sky-500/20 text-sky-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Clapperboard className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Storyboard Breakdown</span>
              </button>
              <button
                type="button"
                data-testid="video-mode-generate"
                aria-pressed={videoState.actionMode === 'generate'}
                onClick={() => onUpdateState({ actionMode: 'generate' })}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  videoState.actionMode === 'generate'
                    ? 'bg-sky-500/20 text-sky-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Film className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Direct Synthesis</span>
              </button>
            </div>

            <span className="text-xs text-slate-400 tabular-nums">
              · {videoState.shots.length} shot{videoState.shots.length === 1 ? '' : 's'} ({totalRuntimeSec}s)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="video-import-frame-btn"
              onClick={() => frameInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[32px] text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <ImagePlus className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span>Start Frame</span>
            </button>

            <button
              type="button"
              data-testid="video-add-shot-btn"
              onClick={handleAddBlankShot}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[32px] text-xs font-medium text-sky-200 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Shot</span>
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">{capability.reason}</p>
      </div>

      {/* Video Production Controls */}
      <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3.5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {/* Aspect Ratio */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-slate-400">Aspect Ratio</span>
            <div className="flex flex-wrap gap-1.5">
              {VIDEO_ASPECT_RATIOS.map((r) => {
                const active = videoState.aspectRatio === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    data-testid={`video-ratio-${r.id}`}
                    aria-pressed={active}
                    onClick={() => onUpdateState({ aspectRatio: r.id })}
                    className={`px-2 py-1 min-h-[30px] text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                      active
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    {r.id}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Duration */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-slate-400">Target Duration</span>
            <div className="flex flex-wrap gap-1.5">
              {VIDEO_DURATIONS.map((d) => {
                const active = videoState.duration === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    data-testid={`video-duration-${d.id}`}
                    aria-pressed={active}
                    onClick={() => onUpdateState({ duration: d.id })}
                    className={`px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                      active
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    {d.id}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Resolution & FPS */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-slate-400">Resolution &amp; FPS</span>
            <div className="flex flex-wrap gap-1.5">
              {VIDEO_RESOLUTIONS.map((res) => (
                <button
                  key={res}
                  type="button"
                  data-testid={`video-res-${res}`}
                  aria-pressed={videoState.resolution === res}
                  onClick={() => onUpdateState({ resolution: res })}
                  className={`px-2 py-1 min-h-[30px] text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                    videoState.resolution === res
                      ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {res}
                </button>
              ))}
              {VIDEO_FPS_OPTIONS.map((fps) => (
                <button
                  key={fps}
                  type="button"
                  data-testid={`video-fps-${fps}`}
                  aria-pressed={videoState.fps === fps}
                  onClick={() => onUpdateState({ fps })}
                  className={`px-2 py-1 min-h-[30px] text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                    videoState.fps === fps
                      ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {fps}
                </button>
              ))}
            </div>
          </div>

          {/* Camera Movement Preset */}
          <label className="space-y-1.5 block">
            <span className="block text-[11px] font-medium text-slate-400">Camera Movement</span>
            <select
              data-testid="video-camera-select"
              value={videoState.cameraPreset}
              onChange={(e) =>
                onUpdateState({ cameraPreset: e.target.value as ArenaVideoCameraPreset })
              }
              className="w-full min-h-[34px] rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-sky-400 cursor-pointer"
            >
              {VIDEO_CAMERA_PRESETS.map((cam) => (
                <option key={cam.id} value={cam.id}>
                  {cam.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Audio Direction & Keyframe Row */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
          <label className="block space-y-1">
            <span className="block text-[11px] font-medium text-slate-400">
              Soundscape / Audio Direction
            </span>
            <input
              type="text"
              data-testid="video-audio-input"
              value={videoState.audioDirection}
              onChange={(e) => onUpdateState({ audioDirection: e.target.value })}
              placeholder="e.g., sub-bass turbine hum, neon rain hiss, crisp UI chimes"
              className="w-full min-h-[34px] rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </label>

          {/* Reference Start Frame Preview / Picker */}
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-slate-400">
              Reference Keyframe (Optional)
            </span>
            {videoState.referenceImageDataUrl ? (
              <div className="h-[34px] px-2.5 rounded-lg border border-slate-700 bg-slate-950 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <img
                    src={videoState.referenceImageDataUrl}
                    alt={videoState.referenceImageTitle || 'Reference frame'}
                    className="w-5 h-5 rounded object-cover shrink-0"
                  />
                  <span className="text-slate-200 truncate">
                    {videoState.referenceImageTitle || 'Start Keyframe'}
                  </span>
                </div>
                <button
                  type="button"
                  aria-label="Clear reference keyframe"
                  onClick={() =>
                    onUpdateState({
                      referenceImageTitle: undefined,
                      referenceImageDataUrl: undefined,
                    })
                  }
                  className="text-slate-400 hover:text-rose-300 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className="h-[34px] px-3 rounded-lg border border-slate-800 bg-slate-950 flex items-center justify-between gap-2 text-xs text-slate-400">
                <span className="truncate">
                  {imageAssets.length > 0
                    ? 'Pick latest Image Studio frame or upload Start Frame'
                    : 'No keyframe selected'}
                </span>
                {imageAssets[0] && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateState({
                        referenceImageTitle: imageAssets[0].title,
                        referenceImageDataUrl: imageAssets[0].dataUrl,
                      })
                    }
                    className="text-sky-400 hover:text-sky-300 font-medium whitespace-nowrap cursor-pointer"
                  >
                    Use Latest Image
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Honest Error Notice */}
      {videoError && (
        <div
          role="alert"
          data-testid="video-studio-error"
          className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 flex items-start justify-between gap-3 text-xs text-rose-200"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="break-words">{videoError}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss video studio error"
            onClick={onDismissError}
            className="text-rose-300 hover:text-rose-100 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Starter Film Briefs when empty */}
      {videoState.shots.length === 0 && videoSubmissions.length === 0 && renderedClips.length === 0 && (
        <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 px-3.5 py-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs text-slate-300 font-medium">
            <Clapperboard className="w-4 h-4 text-sky-400" aria-hidden="true" />
            <span>
              {adminMode
                ? 'Admin Video Studio — Director Storyboard Starters'
                : 'Director Storyboard Starters'}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {VIDEO_STUDIO_STARTERS.map((starter) => (
              <button
                key={starter.id}
                type="button"
                data-testid={`video-starter-${starter.id}`}
                onClick={() =>
                  onFillPrompt(starter.prompt, {
                    aspectRatio: starter.aspectRatio,
                    duration: starter.duration,
                    cameraPreset: starter.cameraPreset,
                    audioDirection: starter.audioDirection,
                    seedShots: starter.seedShots.map((s) => ({
                      ...s,
                      id: createVideoShotId(),
                    })),
                  })
                }
                className="px-3 py-1.5 min-h-[32px] rounded-lg border border-slate-700/80 bg-slate-900/90 hover:border-sky-400/50 hover:text-sky-200 text-xs text-slate-300 transition-colors cursor-pointer"
              >
                {starter.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Interactive Storyboard Timeline */}
      {videoState.shots.length > 0 && (
        <div
          data-testid="video-storyboard-timeline"
          className="rounded-lg border border-slate-800 bg-slate-950/85 overflow-hidden"
        >
          <div className="px-3.5 py-2.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5 text-xs tabular-nums">
              <span className="font-semibold text-slate-100">
                Shot Timeline ({videoState.shots.length})
              </span>
              <span className="text-slate-400">
                Runtime: {totalRuntimeSec}s · {videoState.aspectRatio} · {videoState.resolution}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <button
                type="button"
                data-testid="video-copy-sheet-btn"
                onClick={() => void handleCopyShotSheet()}
                className="inline-flex items-center gap-1 text-slate-300 hover:text-sky-300 cursor-pointer"
              >
                {copiedSheet ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    <span className="text-emerald-300">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Copy Sheet</span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="video-export-sheet-btn"
                onClick={handleExportShotSheet}
                className="inline-flex items-center gap-1 text-slate-300 hover:text-sky-300 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export .md</span>
              </button>

              <button
                type="button"
                data-testid="video-send-chat-btn"
                onClick={() =>
                  onSendShotSheetToChat(formatStoryboardMarkdown(videoState.shots, videoState))
                }
                className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Refine in Chat</span>
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-800/80">
            {videoState.shots.map((shot, idx) => {
              const startSec = runningStartSec;
              const endSec = startSec + shot.durationSec;
              runningStartSec = endSec;
              return (
                <div
                  key={shot.id}
                  data-testid={`video-shot-row-${idx}`}
                  className="p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                      <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[11px] font-mono text-sky-300 tabular-nums shrink-0">
                        #{idx + 1} · {startSec}s–{endSec}s
                      </span>
                      <input
                        type="text"
                        aria-label={`Shot ${idx + 1} title`}
                        value={shot.title}
                        onChange={(e) => handleUpdateShot(shot.id, { title: e.target.value })}
                        className="min-w-[140px] flex-1 rounded border border-slate-800 bg-slate-900/70 px-2.5 py-1 text-xs font-semibold text-slate-100 focus:outline-none focus:border-sky-400"
                      />
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <label className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                        <span>Sec</span>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          aria-label={`Shot ${idx + 1} duration seconds`}
                          value={shot.durationSec}
                          onChange={(e) =>
                            handleUpdateShot(shot.id, {
                              durationSec: Math.max(1, Math.min(30, Number(e.target.value) || 1)),
                            })
                          }
                          className="w-12 rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-xs text-slate-200 tabular-nums text-center focus:outline-none focus:border-sky-400"
                        />
                      </label>

                      <select
                        aria-label={`Shot ${idx + 1} camera movement`}
                        value={shot.cameraMove}
                        onChange={(e) =>
                          handleUpdateShot(shot.id, {
                            cameraMove: e.target.value as ArenaVideoCameraPreset,
                          })
                        }
                        className="rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-sky-400 cursor-pointer"
                      >
                        {VIDEO_CAMERA_PRESETS.map((cam) => (
                          <option key={cam.id} value={cam.id}>
                            {cam.label}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        aria-label={`Move shot ${idx + 1} up`}
                        disabled={idx === 0}
                        onClick={() => handleMoveShot(idx, -1)}
                        className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move shot ${idx + 1} down`}
                        disabled={idx === videoState.shots.length - 1}
                        onClick={() => handleMoveShot(idx, 1)}
                        className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        data-testid={`video-shot-delete-${idx}`}
                        aria-label={`Delete shot ${idx + 1}`}
                        onClick={() => handleDeleteShot(shot.id)}
                        className="p-1 text-slate-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    <textarea
                      aria-label={`Shot ${idx + 1} visual action`}
                      rows={2}
                      data-no-swipe="true"
                      value={shot.visualPrompt}
                      onChange={(e) => handleUpdateShot(shot.id, { visualPrompt: e.target.value })}
                      placeholder="Describe visual motion, framing, lighting..."
                      className="w-full rounded border border-slate-800 bg-slate-900/60 px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-400 resize-y"
                    />
                    <input
                      type="text"
                      aria-label={`Shot ${idx + 1} audio cue`}
                      value={shot.audioCue || ''}
                      onChange={(e) => handleUpdateShot(shot.id, { audioCue: e.target.value })}
                      placeholder="Audio / SFX cue (optional)"
                      className="w-full self-start rounded border border-slate-800 bg-slate-900/60 px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Rendered Clips from Configured Worker (when available) */}
      {renderedClips.length > 0 && (
        <div className="space-y-3" data-testid="video-rendered-clips">
          <h4 className="text-xs font-semibold text-slate-200">
            Rendered Clips ({renderedClips.length})
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {renderedClips.map((clip) => (
              <article
                key={clip.id}
                className="rounded-lg border border-slate-800 bg-slate-950 overflow-hidden"
              >
                <video
                  controls
                  src={clip.videoUrl}
                  className="w-full aspect-video bg-black"
                />
                <div className="p-3 text-xs space-y-1">
                  <p className="text-slate-200 font-medium line-clamp-2">{clip.prompt}</p>
                  <p className="text-[11px] text-slate-400 tabular-nums">
                    {clip.modelUsed}
                    {clip.latencyMs ? ` · ${clip.latencyMs} ms` : ''} · {clip.createdAt}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* AI Storyboard Breakdowns */}
      {videoSubmissions.length > 0 && (
        <div className="space-y-3" data-testid="video-breakdown-list">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <h4 className="font-semibold text-slate-200">
              AI Storyboard Breakdowns ({videoSubmissions.length})
            </h4>
            {isGenerating && <span className="text-sky-300">Streaming storyboard...</span>}
          </div>

          {videoSubmissions.map((sub) => {
            const parsedShots = sub.responseText
              ? extractStoryboardShots(sub.responseText, videoState.cameraPreset)
              : [];

            return (
              <article
                key={sub.id}
                data-testid="video-breakdown-card"
                className="rounded-lg border border-slate-800 bg-slate-950/85 p-4 space-y-3 min-w-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
                  <span className="font-medium text-slate-200">
                    {sub.providerUsed ? sub.providerUsed.toUpperCase() : 'AI'} ·{' '}
                    {sub.modelUsed || sub.selectedModels[0]}
                  </span>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {parsedShots.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateState({ shots: [...videoState.shots, ...parsedShots].slice(0, 20) })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-sky-200 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 rounded-md cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" aria-hidden="true" />
                        <span>Import {parsedShots.length} Shots to Timeline</span>
                      </button>
                    )}
                    <span>
                      {sub.status === 'streaming'
                        ? 'Streaming...'
                        : sub.status === 'error'
                          ? 'Provider error'
                          : `${sub.latencyMs ? `${sub.latencyMs} ms · ` : ''}${sub.createdAt}`}
                    </span>
                  </div>
                </div>

                {sub.responseText && (
                  <MarkdownMessage content={sub.responseText} testId="video-breakdown-text" />
                )}

                {sub.status === 'error' && sub.errorMessage && (
                  <div className="rounded-md border border-rose-500/35 bg-rose-950/30 p-2.5 text-xs text-rose-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="break-words">{sub.errorMessage}</span>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
