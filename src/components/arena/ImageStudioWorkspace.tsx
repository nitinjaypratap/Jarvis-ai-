import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Download,
  Expand,
  Image as ImageIcon,
  MessageSquare,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ArenaImageAspectRatio,
  ArenaImageAsset,
  ArenaImageResolution,
  ArenaImageStylePreset,
  ArenaProviderSummary,
  ArenaQueuedSubmission,
} from '../../types/arena';
import {
  IMAGE_ASPECT_RATIOS,
  IMAGE_RESOLUTIONS,
  IMAGE_STUDIO_STARTERS,
  IMAGE_STYLE_PRESETS,
  evaluateImageGenerationCapability,
} from '../../utils/arenaImage';
import { MarkdownMessage } from './MarkdownMessage';

interface ImageStudioWorkspaceProps {
  assets: ArenaImageAsset[];
  briefSubmissions: ArenaQueuedSubmission[];
  serverProviders: ArenaProviderSummary[];
  localOnly: boolean;
  adminMode: boolean;
  isGenerating: boolean;
  aspectRatio: ArenaImageAspectRatio;
  onAspectRatioChange: (ratio: ArenaImageAspectRatio) => void;
  stylePreset: ArenaImageStylePreset;
  onStylePresetChange: (preset: ArenaImageStylePreset) => void;
  resolution: ArenaImageResolution;
  onResolutionChange: (res: ArenaImageResolution) => void;
  negativePrompt: string;
  onNegativePromptChange: (value: string) => void;
  studioActionMode: 'brief' | 'generate';
  onStudioActionModeChange: (mode: 'brief' | 'generate') => void;
  imageError: string | null;
  onDismissError: () => void;
  onImportLocalFiles: (files: FileList | File[]) => void;
  onDeleteAsset: (id: string) => void;
  onSendAssetToChat: (asset: ArenaImageAsset) => void;
  onFillPrompt: (text: string, ratio?: ArenaImageAspectRatio, style?: ArenaImageStylePreset) => void;
}

export function ImageStudioWorkspace({
  assets,
  briefSubmissions,
  serverProviders,
  localOnly,
  adminMode,
  isGenerating,
  aspectRatio,
  onAspectRatioChange,
  stylePreset,
  onStylePresetChange,
  resolution,
  onResolutionChange,
  negativePrompt,
  onNegativePromptChange,
  studioActionMode,
  onStudioActionModeChange,
  imageError,
  onDismissError,
  onImportLocalFiles,
  onDeleteAsset,
  onSendAssetToChat,
  onFillPrompt,
}: ImageStudioWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [previewAssetId, setPreviewAssetId] = useState<string | null>(null);

  const capability = useMemo(
    () => evaluateImageGenerationCapability(serverProviders, localOnly),
    [serverProviders, localOnly],
  );

  const previewAsset = useMemo(
    () => (previewAssetId ? assets.find((a) => a.id === previewAssetId) ?? null : null),
    [assets, previewAssetId],
  );

  useEffect(() => {
    if (!previewAsset) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPreviewAssetId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [previewAsset]);

  return (
    <div className="space-y-4 min-w-0" data-testid="image-studio-workspace">
      {/* Hidden local reference image importer */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        data-testid="image-import-file-input"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportLocalFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Capability & Workflow Banner */}
      <div
        data-testid="image-capability-banner"
        className="rounded-lg border border-slate-800 bg-slate-950/85 p-3.5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Image studio action mode"
              className="inline-flex rounded-lg border border-slate-800 bg-slate-900 p-0.5"
            >
              <button
                type="button"
                data-testid="image-mode-brief"
                aria-pressed={studioActionMode === 'brief'}
                onClick={() => onStudioActionModeChange('brief')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  studioActionMode === 'brief'
                    ? 'bg-sky-500/20 text-sky-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Visual Brief</span>
              </button>
              <button
                type="button"
                data-testid="image-mode-generate"
                aria-pressed={studioActionMode === 'generate'}
                onClick={() => onStudioActionModeChange('generate')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  studioActionMode === 'generate'
                    ? 'bg-sky-500/20 text-sky-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Direct Image Gen</span>
              </button>
            </div>

            <span className="text-xs text-slate-400 tabular-nums">
              · {assets.length} saved asset{assets.length === 1 ? '' : 's'}
            </span>
          </div>

          <button
            type="button"
            data-testid="image-import-btn"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>Import Reference Image</span>
          </button>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">{capability.reason}</p>
      </div>

      {/* Studio Parameters */}
      <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3.5 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* Aspect Ratio */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-slate-400">Aspect Ratio</span>
            <div className="flex flex-wrap gap-1.5">
              {IMAGE_ASPECT_RATIOS.map((ratio) => {
                const active = aspectRatio === ratio.id;
                return (
                  <button
                    key={ratio.id}
                    type="button"
                    data-testid={`image-ratio-${ratio.id}`}
                    aria-pressed={active}
                    onClick={() => onAspectRatioChange(ratio.id)}
                    className={`px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                      active
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    {ratio.id}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Style Preset */}
          <label className="space-y-1.5 block">
            <span className="block text-[11px] font-medium text-slate-400">Style Preset</span>
            <select
              data-testid="image-style-select"
              value={stylePreset}
              onChange={(e) => onStylePresetChange(e.target.value as ArenaImageStylePreset)}
              className="w-full min-h-[34px] rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-sky-400 cursor-pointer"
            >
              {IMAGE_STYLE_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </label>

          {/* Target Resolution */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-slate-400">Detail Tier</span>
            <div className="flex flex-wrap gap-1.5">
              {IMAGE_RESOLUTIONS.map((res) => {
                const active = resolution === res.id;
                return (
                  <button
                    key={res.id}
                    type="button"
                    data-testid={`image-res-${res.id}`}
                    aria-pressed={active}
                    onClick={() => onResolutionChange(res.id)}
                    className={`px-2.5 py-1 min-h-[30px] text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                      active
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    {res.id}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <label className="block space-y-1">
          <span className="block text-[11px] font-medium text-slate-400">
            Negative Constraints (Optional)
          </span>
          <input
            type="text"
            data-testid="image-negative-input"
            value={negativePrompt}
            onChange={(e) => onNegativePromptChange(e.target.value)}
            placeholder="e.g., watermarks, blurry text, cluttered background, extra limbs"
            className="w-full min-h-[34px] rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
        </label>
      </div>

      {/* Honest Error Notice */}
      {imageError && (
        <div
          role="alert"
          data-testid="image-studio-error"
          className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 flex items-start justify-between gap-3 text-xs text-rose-200"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="break-words">{imageError}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss image studio error"
            onClick={onDismissError}
            className="text-rose-300 hover:text-rose-100 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Starter Ideas when empty */}
      {assets.length === 0 && briefSubmissions.length === 0 && (
        <div className="min-h-[160px] flex flex-col items-center justify-center text-center px-3 py-5 space-y-3 rounded-lg border border-slate-800/80 bg-slate-950/50">
          <ImageIcon className="w-7 h-7 text-sky-400/80" aria-hidden="true" />
          <div className="space-y-1">
            <h3 className="text-sm sm:text-base font-semibold text-slate-100">
              {adminMode
                ? 'Admin Image Studio — Visual Briefs & Asset Workspace'
                : 'Image Studio — Art Direction & Asset Gallery'}
            </h3>
            <p className="text-xs text-slate-400 max-w-xl leading-relaxed">
              Pick a studio preset above and submit a prompt below to build a full visual art-direction brief, or import reference images to analyze in AI Chat.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 max-w-2xl">
            {IMAGE_STUDIO_STARTERS.map((starter) => (
              <button
                key={starter.id}
                type="button"
                data-testid={`image-starter-${starter.id}`}
                onClick={() =>
                  onFillPrompt(starter.prompt, starter.aspectRatio, starter.stylePreset)
                }
                className="px-3 py-1.5 min-h-[34px] rounded-lg border border-slate-700/80 bg-slate-950/80 hover:border-sky-400/50 hover:text-sky-200 text-xs text-slate-300 transition-colors cursor-pointer"
              >
                {starter.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Visual Brief Responses */}
      {briefSubmissions.length > 0 && (
        <div className="space-y-3" data-testid="image-brief-list">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <h4 className="font-semibold text-slate-200">
              Art Direction & Prompt Briefs ({briefSubmissions.length})
            </h4>
            {isGenerating && <span className="text-sky-300">Streaming brief...</span>}
          </div>

          {briefSubmissions.map((sub) => (
            <article
              key={sub.id}
              data-testid="image-brief-card"
              className="rounded-lg border border-slate-800 bg-slate-950/85 p-4 space-y-2.5 min-w-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
                <span className="font-medium text-slate-200">
                  {sub.providerUsed ? sub.providerUsed.toUpperCase() : 'AI'} ·{' '}
                  {sub.modelUsed || sub.selectedModels[0]}
                </span>
                <span>
                  {sub.status === 'streaming'
                    ? 'Streaming...'
                    : sub.status === 'error'
                      ? 'Provider error'
                      : `${sub.latencyMs ? `${sub.latencyMs} ms · ` : ''}${sub.createdAt}`}
                </span>
              </div>

              {sub.responseText && (
                <MarkdownMessage content={sub.responseText} testId="image-brief-text" />
              )}

              {sub.status === 'error' && sub.errorMessage && (
                <div className="rounded-md border border-rose-500/35 bg-rose-950/30 p-2.5 text-xs text-rose-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="break-words">{sub.errorMessage}</span>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {/* Saved / Generated Asset Gallery */}
      {assets.length > 0 && (
        <div className="space-y-2.5" data-testid="image-asset-gallery">
          <h4 className="text-xs font-semibold text-slate-200">
            Studio Asset Gallery ({assets.length})
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {assets.map((asset) => {
              const presetLabel =
                IMAGE_STYLE_PRESETS.find((p) => p.id === asset.stylePreset)?.label ??
                asset.stylePreset;
              return (
                <article
                  key={asset.id}
                  data-testid={`image-asset-card-${asset.id}`}
                  className="rounded-lg border border-slate-800 bg-slate-950/85 overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    <div className="aspect-video bg-slate-900 relative overflow-hidden border-b border-slate-800/80">
                      <img
                        src={asset.dataUrl}
                        alt={asset.title}
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        aria-label={`Preview ${asset.title}`}
                        onClick={() => setPreviewAssetId(asset.id)}
                        className="absolute top-2 right-2 p-1.5 rounded-md bg-slate-950/80 text-slate-200 hover:text-sky-300 border border-slate-700/80 cursor-pointer"
                      >
                        <Expand className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="p-3 space-y-1">
                      <h5 className="text-xs font-semibold text-slate-100 truncate">
                        {asset.title}
                      </h5>
                      <p className="text-[11px] text-slate-400 tabular-nums truncate">
                        {asset.source === 'generated' ? asset.modelUsed : 'Reference Upload'} ·{' '}
                        {asset.aspectRatio} · {presetLabel}
                      </p>
                    </div>
                  </div>

                  <div className="px-3 pb-3 pt-2 border-t border-slate-900 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <button
                      type="button"
                      data-testid={`image-asset-chat-${asset.id}`}
                      onClick={() => onSendAssetToChat(asset)}
                      className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
                    >
                      <MessageSquare className="w-3 h-3" aria-hidden="true" />
                      <span>Analyze in Chat</span>
                    </button>

                    <div className="flex items-center gap-2.5">
                      <a
                        href={asset.dataUrl}
                        download={`${asset.title.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'jarvis_image'}.png`}
                        className="inline-flex items-center gap-1 text-slate-300 hover:text-slate-100"
                      >
                        <Download className="w-3 h-3" aria-hidden="true" />
                        <span>Save</span>
                      </a>
                      <button
                        type="button"
                        data-testid={`image-asset-delete-${asset.id}`}
                        aria-label={`Delete ${asset.title}`}
                        onClick={() => onDeleteAsset(asset.id)}
                        className="text-slate-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* Lightbox Preview Modal */}
      {previewAsset &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={previewAsset.title}
            data-no-swipe="true"
            className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setPreviewAssetId(null)}
          >
            <div
              className="max-w-3xl w-full rounded-xl border border-slate-700 bg-slate-900 overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-slate-100 truncate">
                    {previewAsset.title}
                  </h3>
                  <p className="text-[11px] text-slate-400 tabular-nums">
                    {previewAsset.aspectRatio} · {previewAsset.resolution} · {previewAsset.createdAt}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close image preview"
                  onClick={() => setPreviewAssetId(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-100 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="bg-slate-950 max-h-[70dvh] flex items-center justify-center p-2">
                <img
                  src={previewAsset.dataUrl}
                  alt={previewAsset.title}
                  className="max-h-[65dvh] w-auto object-contain rounded"
                />
              </div>
              {previewAsset.prompt && (
                <div className="px-4 py-2.5 border-t border-slate-800 text-xs text-slate-300">
                  {previewAsset.prompt}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
