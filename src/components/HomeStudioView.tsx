import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bluetooth,
  Calendar,
  Camera,
  Check,
  Crown,
  Eye,
  EyeOff,
  Film,
  Flashlight,
  Globe,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Link2,
  Mail,
  MapPin,
  MessageCircle,
  Music,
  Palette,
  Pause,
  Phone,
  Play,
  Plus,
  RotateCcw,
  Settings,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Wifi,
  Zap,
} from 'lucide-react';
import {
  ANIMATION_TAG_REGISTRY,
  COLOR_PRESETS,
  DEFAULT_SHARED_ANIMATION_SETTINGS,
  HEADER_FIXED_GIF_TAG_ID,
  loadSharedAnimationSettings,
  saveSharedAnimationSettings,
  type SharedAnimationSettings,
} from '../utils/animationTagRegistry';
import {
  CROWN_STYLE_OPTIONS,
  DEFAULT_NAME_ANIMATION_CONFIG,
  loadNameAnimationConfig,
  saveNameAnimationConfig,
  type NameAnimationConfig,
} from '../utils/decryptText';
import type {
  GreetingLanguage,
  GreetingStyle,
  GreetingTimeSlot,
  HomeQuickAction,
  HomeStudioConfig,
  QuickActionIconId,
  QuickActionType,
  WallpaperMode,
  WidgetSize,
} from '../utils/homeStudio';
import {
  DEFAULT_HOME_STUDIO_CONFIG,
  DEFAULT_QUICK_ACTIONS,
  DEFAULT_WIDGETS,
  HOME_THEMES,
  WALLPAPER_ASSETS,
  WALLPAPER_GRADIENTS,
  formatPersonalizedGreeting,
  isValidCustomWallpaperUrl,
  reorderList,
  saveOperatorIdentity,
} from '../utils/homeStudio';
import {
  DEFAULT_OPERATOR_VIDEO_SETTINGS,
  loadOperatorVideoSettings,
  removeOperatorVideoBlob,
  saveOperatorVideoBlob,
  saveOperatorVideoSettings,
  saveOperatorWebVideoUrl,
  supportsNameVideoTexture,
  type OperatorVideoSettings,
  type VideoObjectFit,
  type VideoPlaybackMode,
} from '../utils/videoBannerEngine';
import {
  WALLPAPER_HUD_VIGNETTE,
  compressImageFileToDataUrl,
  isValidBannerImageSource,
  loadCustomBannerWallpaperSync,
  resetCustomBannerWallpaper,
  saveCustomBannerWallpaper,
  type CustomBannerWallpaperConfig,
  type WallpaperDisplayScope,
} from '../utils/wallpaperEngine';
import { AnimatedOperatorIdentity } from './AnimatedOperatorIdentity';
import { AnimatedTextTag } from './AnimatedTextTag';
import { JarvisNeuralCore } from './JarvisNeuralCore';
import { VoiceDictationButton } from './VoiceDictationButton';

interface HomeStudioViewProps {
  config: HomeStudioConfig;
  onUpdateConfig: (next: HomeStudioConfig) => void;
  bannerWallpaper?: CustomBannerWallpaperConfig;
  onUpdateBannerWallpaper?: (next: CustomBannerWallpaperConfig) => void;
  nameAnimationConfig?: NameAnimationConfig;
  onUpdateNameAnimationConfig?: (next: NameAnimationConfig) => void;
  sharedAnimationSettings?: SharedAnimationSettings;
  onUpdateSharedAnimationSettings?: (next: SharedAnimationSettings) => void;
  videoSettings?: OperatorVideoSettings;
  onUpdateVideoSettings?: (next: OperatorVideoSettings) => void;
  videoObjectUrl?: string | null;
  onVideoBlobUpdated?: (blob: Blob | null, nextSettings: OperatorVideoSettings) => void;
  videoPlaybackCommand?: { state: 'playing' | 'paused'; replayKey: number };
  onVideoPlaybackCommand?: (cmd: { state: 'playing' | 'paused'; replayKey: number }) => void;
  onBackToHome: () => void;
  onOpenVoiceStudio: () => void;
}

type StudioSectionId =
  | 'studio'
  | 'wallpapers'
  | 'greeting'
  | 'themes'
  | 'widgets'
  | 'orb';

const STUDIO_SECTIONS: Array<{ id: StudioSectionId; label: string; icon: typeof Palette }> = [
  { id: 'studio', label: 'Operator & Video', icon: Film },
  { id: 'wallpapers', label: 'Wallpaper & Scenes', icon: ImageIcon },
  { id: 'greeting', label: 'Greeting & Speech', icon: Type },
  { id: 'themes', label: 'Themes & Look', icon: Palette },
  { id: 'widgets', label: 'Widgets & Actions', icon: Layers },
  { id: 'orb', label: 'Orb & Layout', icon: Sparkles },
];

export const QUICK_ACTION_ICONS: Record<QuickActionIconId, typeof Flashlight> = {
  flashlight: Flashlight,
  wifi: Wifi,
  bluetooth: Bluetooth,
  whatsapp: MessageCircle,
  music: Music,
  camera: Camera,
  phone: Phone,
  map: MapPin,
  calendar: Calendar,
  mail: Mail,
  globe: Globe,
  youtube: Play,
  settings: Settings,
  sparkles: Sparkles,
};

const ICON_OPTIONS = Object.keys(QUICK_ACTION_ICONS) as QuickActionIconId[];
const OPERATOR_TITLE_PRESETS = ['Boss', 'Commander', 'Sir', 'King'];

export function HomeStudioView({
  config,
  onUpdateConfig,
  bannerWallpaper: externalBannerWallpaper,
  onUpdateBannerWallpaper,
  nameAnimationConfig: externalNameAnimConfig,
  onUpdateNameAnimationConfig,
  sharedAnimationSettings: externalSharedAnim,
  onUpdateSharedAnimationSettings,
  videoSettings: externalVideoSettings,
  onUpdateVideoSettings,
  videoObjectUrl = null,
  onVideoBlobUpdated,
  videoPlaybackCommand,
  onVideoPlaybackCommand,
  onBackToHome,
  onOpenVoiceStudio,
}: HomeStudioViewProps) {
  const [section, setSection] = useState<StudioSectionId>('studio');
  const [notice, setNotice] = useState<string | null>(null);

  // Wallpaper & Gallery Banner Engine state
  const [localBannerWallpaper, setLocalBannerWallpaper] = useState<CustomBannerWallpaperConfig>(
    () => externalBannerWallpaper ?? loadCustomBannerWallpaperSync(),
  );
  const bannerWallpaper = externalBannerWallpaper ?? localBannerWallpaper;
  const [webImageUrlDraft, setWebImageUrlDraft] = useState(
    bannerWallpaper.sourceType === 'url' ? bannerWallpaper.imageUrl : '',
  );
  const [isCompressingUpload, setIsCompressingUpload] = useState(false);
  const webImageUrlRef = useRef<HTMLInputElement | null>(null);

  // Shared Animation Tag Registry state
  const [localSharedAnim, setLocalSharedAnim] = useState<SharedAnimationSettings>(
    () => externalSharedAnim ?? loadSharedAnimationSettings(),
  );
  const sharedAnim = externalSharedAnim ?? localSharedAnim;

  // Crown config state
  const [localNameAnim, setLocalNameAnim] = useState<NameAnimationConfig>(
    () => externalNameAnimConfig ?? loadNameAnimationConfig(),
  );
  const nameAnimConfig = externalNameAnimConfig ?? localNameAnim;

  // Video Banner & Name Video Texture state
  const [localVideoCfg, setLocalVideoCfg] = useState<OperatorVideoSettings>(
    () => externalVideoSettings ?? loadOperatorVideoSettings(),
  );
  const videoCfg = externalVideoSettings ?? localVideoCfg;
  const [localPlaybackCmd, setLocalPlaybackCmd] = useState<{
    state: 'playing' | 'paused';
    replayKey: number;
  }>(() => videoPlaybackCommand ?? { state: 'playing', replayKey: 0 });
  const effectivePlaybackCmd = videoPlaybackCommand ?? localPlaybackCmd;
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [webVideoUrlDraft, setWebVideoUrlDraft] = useState(
    videoCfg.sourceType === 'web_url' ? videoCfg.webVideoUrl : '',
  );
  const webVideoUrlRef = useRef<HTMLInputElement | null>(null);
  const [videoPlaybackError, setVideoPlaybackError] = useState<string | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const [previewVideoEl, setPreviewVideoEl] = useState<HTMLVideoElement | null>(null);
  const handlePreviewVideoRef = useCallback((node: HTMLVideoElement | null) => {
    previewVideoRef.current = node;
    setPreviewVideoEl(node);
  }, []);

  const [previewReplayKey, setPreviewReplayKey] = useState(0);
  const nameTextureSupported = useMemo(() => supportsNameVideoTexture(), []);
  const greetingInfo = useMemo(() => formatPersonalizedGreeting(config), [config]);

  // Legacy greeting & wallpaper draft refs
  const nameRef = useRef<HTMLInputElement | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);
  const [wallpaperUrlDraft, setWallpaperUrlDraft] = useState(config.customWallpaperUrl);
  const wallpaperUrlRef = useRef<HTMLInputElement | null>(null);

  // Quick Action add/edit state
  const [newActionLabel, setNewActionLabel] = useState('');
  const [newActionIcon, setNewActionIcon] = useState<QuickActionIconId>('globe');
  const [newActionType, setNewActionType] = useState<QuickActionType>('url');
  const [newActionTarget, setNewActionTarget] = useState('https://');
  const newLabelRef = useRef<HTMLInputElement | null>(null);
  const [editingActionId, setEditingActionId] = useState<string | null>(null);

  useEffect(() => {
    if (externalBannerWallpaper) {
      setLocalBannerWallpaper(externalBannerWallpaper);
      if (externalBannerWallpaper.sourceType === 'url') {
        setWebImageUrlDraft(externalBannerWallpaper.imageUrl);
      }
    }
  }, [externalBannerWallpaper]);

  useEffect(() => {
    if (externalNameAnimConfig) setLocalNameAnim(externalNameAnimConfig);
  }, [externalNameAnimConfig]);

  useEffect(() => {
    if (externalSharedAnim) setLocalSharedAnim(externalSharedAnim);
  }, [externalSharedAnim]);

  useEffect(() => {
    if (externalVideoSettings) {
      setLocalVideoCfg(externalVideoSettings);
      if (externalVideoSettings.sourceType === 'web_url') {
        setWebVideoUrlDraft(externalVideoSettings.webVideoUrl);
      }
    }
  }, [externalVideoSettings]);

  useEffect(() => {
    setVideoPlaybackError(null);
  }, [videoObjectUrl]);

  // Sync Play / Pause / Replay with Studio preview video element
  useEffect(() => {
    const el = previewVideoRef.current;
    if (!el || !videoObjectUrl || !videoCfg.enabled) return;
    if (effectivePlaybackCmd.state === 'paused') {
      el.pause();
    } else {
      void el.play().catch(() => undefined);
    }
  }, [effectivePlaybackCmd.state, videoObjectUrl, videoCfg.enabled]);

  useEffect(() => {
    const el = previewVideoRef.current;
    if (!el || !videoObjectUrl || !videoCfg.enabled || !effectivePlaybackCmd.replayKey) return;
    el.currentTime = 0;
    void el.play().catch(() => undefined);
  }, [effectivePlaybackCmd.replayKey, videoObjectUrl, videoCfg.enabled]);

  const update = (patch: Partial<HomeStudioConfig>) => {
    onUpdateConfig({ ...config, ...patch });
  };

  const updateSharedAnimation = (patch: Partial<SharedAnimationSettings>) => {
    const saved = saveSharedAnimationSettings({ ...sharedAnim, ...patch });
    setLocalSharedAnim(saved);
    onUpdateSharedAnimationSettings?.(saved);
  };

  const updateCrownConfig = (patch: Partial<NameAnimationConfig>) => {
    const merged = saveNameAnimationConfig({ ...nameAnimConfig, ...patch });
    setLocalNameAnim(merged);
    onUpdateNameAnimationConfig?.(merged);
    setPreviewReplayKey((k) => k + 1);
  };

  const updateVideoCfg = (patch: Partial<OperatorVideoSettings>) => {
    const saved = saveOperatorVideoSettings({ ...videoCfg, ...patch });
    setLocalVideoCfg(saved);
    onUpdateVideoSettings?.(saved);
  };

  const emitPlaybackCommand = (next: { state: 'playing' | 'paused'; replayKey: number }) => {
    setLocalPlaybackCmd(next);
    onVideoPlaybackCommand?.(next);
  };

  const handleUploadVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsUploadingVideo(true);
    setVideoPlaybackError(null);
    const result = await saveOperatorVideoBlob(file, videoCfg);
    setIsUploadingVideo(false);
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    setLocalVideoCfg(result.settings);
    onUpdateVideoSettings?.(result.settings);
    onVideoBlobUpdated?.(result.blob, result.settings);
    emitPlaybackCommand({ state: 'playing', replayKey: effectivePlaybackCmd.replayKey + 1 });
    setNotice(`Saved "${file.name}" in IndexedDB without altering your display name.`);
  };

  const handleApplyWebVideoUrl = (e: React.FormEvent) => {
    e.preventDefault();
    setVideoPlaybackError(null);
    const res = saveOperatorWebVideoUrl(webVideoUrlDraft, videoCfg);
    if (!res.ok) {
      setNotice(res.error);
      return;
    }
    setLocalVideoCfg(res.settings);
    onUpdateVideoSettings?.(res.settings);
    onVideoBlobUpdated?.(null, res.settings);
    emitPlaybackCommand({ state: 'playing', replayKey: effectivePlaybackCmd.replayKey + 1 });
    setNotice('Web video link applied cleanly without altering your display name.');
  };

  const handleRemoveVideo = async () => {
    const cleared = await removeOperatorVideoBlob(videoCfg);
    setLocalVideoCfg(cleared);
    setWebVideoUrlDraft('');
    onUpdateVideoSettings?.(cleared);
    onVideoBlobUpdated?.(null, cleared);
    setVideoPlaybackError(null);
    setNotice('Video removed and temporary URL cleaned up.');
  };

  const persistBannerWallpaper = async (next: CustomBannerWallpaperConfig) => {
    const saved = await saveCustomBannerWallpaper(next);
    setLocalBannerWallpaper(saved);
    onUpdateBannerWallpaper?.(saved);
    return saved;
  };

  const handleGalleryBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsCompressingUpload(true);
    try {
      const compressedDataUrl = await compressImageFileToDataUrl(file, 1600, 0.82);
      if (!isValidBannerImageSource(compressedDataUrl)) {
        setNotice('Selected file is not a supported image format.');
        return;
      }
      await persistBannerWallpaper({
        ...bannerWallpaper,
        sourceType: 'gallery',
        imageUrl: compressedDataUrl,
      });
      setWebImageUrlDraft('');
      setNotice('Gallery image compressed & applied to HUD backdrop.');
    } catch {
      setNotice('Failed to process selected image. Try a standard PNG, JPEG, or WebP photo.');
    } finally {
      setIsCompressingUpload(false);
    }
  };

  const handleApplyWebBannerUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = webImageUrlDraft.trim();
    if (!isValidBannerImageSource(trimmed)) {
      setNotice('Enter a valid https:// image link or upload from Gallery.');
      return;
    }
    await persistBannerWallpaper({
      ...bannerWallpaper,
      sourceType: 'url',
      imageUrl: trimmed,
    });
    setNotice('Web image wallpaper applied cleanly.');
  };

  const handleResetCosmicEarth = async () => {
    const resetVal = await resetCustomBannerWallpaper();
    setLocalBannerWallpaper(resetVal);
    onUpdateBannerWallpaper?.(resetVal);
    setWebImageUrlDraft('');
    setNotice('Restored Default Cosmic Earth & Neon Skyline canvas.');
  };

  const handleApplyWallpaperUrl = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidCustomWallpaperUrl(wallpaperUrlDraft)) {
      setNotice('Enter a valid https:// image URL or upload a local file.');
      return;
    }
    update({ wallpaperMode: 'custom', customWallpaperUrl: wallpaperUrlDraft.trim() });
    setNotice('Scene wallpaper URL applied.');
  };

  const handleAddQuickAction = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newActionLabel.trim();
    if (!label) {
      setNotice('Shortcut label is required.');
      return;
    }
    const next: HomeQuickAction = {
      id: `qa_${Date.now()}`,
      label,
      icon: newActionIcon,
      actionType: newActionType,
      target: newActionTarget.trim() || undefined,
    };
    update({ quickActions: [...config.quickActions, next] });
    setNewActionLabel('');
    setNewActionTarget('https://');
    setNotice(`Added "${label}" quick action.`);
  };

  const handleMoveWidget = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= config.widgets.length) return;
    const reordered = reorderList(config.widgets, idx, target).map((w, i) => ({
      ...w,
      order: i,
    }));
    update({ widgets: reordered });
  };

  const handleResetAll = async () => {
    onUpdateConfig(DEFAULT_HOME_STUDIO_CONFIG);
    saveOperatorIdentity(
      DEFAULT_HOME_STUDIO_CONFIG.preferredTitle,
      DEFAULT_HOME_STUDIO_CONFIG.displayName,
    );
    const resetAnim = saveNameAnimationConfig(DEFAULT_NAME_ANIMATION_CONFIG);
    setLocalNameAnim(resetAnim);
    onUpdateNameAnimationConfig?.(resetAnim);
    const resetShared = saveSharedAnimationSettings(DEFAULT_SHARED_ANIMATION_SETTINGS);
    setLocalSharedAnim(resetShared);
    onUpdateSharedAnimationSettings?.(resetShared);
    const resetBg = await resetCustomBannerWallpaper();
    setLocalBannerWallpaper(resetBg);
    onUpdateBannerWallpaper?.(resetBg);
    const clearedVideo = await removeOperatorVideoBlob(DEFAULT_OPERATOR_VIDEO_SETTINGS);
    setLocalVideoCfg(clearedVideo);
    onUpdateVideoSettings?.(clearedVideo);
    onVideoBlobUpdated?.(null, clearedVideo);
    setWallpaperUrlDraft('');
    setWebImageUrlDraft('');
    setWebVideoUrlDraft('');
    setNotice('Home Studio reset to default JARVIS OS visual settings.');
  };

  const hasCustomBanner =
    bannerWallpaper.sourceType !== 'default' && Boolean(bannerWallpaper.imageUrl);
  const hasPreviewVideo = Boolean(
    videoCfg.enabled && videoCfg.hasStoredVideo && videoObjectUrl && !videoPlaybackError,
  );
  const previewBannerBgVideo = hasPreviewVideo && videoCfg.mode === 'banner_bg';
  const previewNameTextureVideo = hasPreviewVideo && videoCfg.mode === 'name_texture';

  const triggerPreviewAndReplay = () => {
    setPreviewReplayKey((k) => k + 1);
    if (hasPreviewVideo) {
      emitPlaybackCommand({ state: 'playing', replayKey: effectivePlaybackCmd.replayKey + 1 });
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('jarvis-retrigger-decrypt'));
    }
    setNotice('Previewing & replaying shared header and operator name animations.');
  };

  const renderOperatorNameAndVideoSection = () => (
    <article
      data-testid="operator-animation-studio-card"
      className="rounded-2xl border border-[#00f0ff]/30 bg-[#050c1f]/80 p-4 sm:p-6 space-y-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-slate-100 flex items-center gap-2">
            <Crown className="w-4 h-4 text-[#ffd700]" aria-hidden="true" />
            Operator Name &amp; Video Animation
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Share one CSS/SVG/Canvas animation tag across the top JARVIS wordmark and greeting banner, plus custom MP4/WebM banner video or Canvas name texture.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="preview-animation-btn"
            onClick={triggerPreviewAndReplay}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-cyan-200 bg-[#081530] hover:bg-[#0d2044] border border-[#00f0ff]/45 rounded-lg cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            Preview
          </button>
          <button
            type="button"
            data-testid="test-replay-animation-btn"
            onClick={triggerPreviewAndReplay}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-[#ffd700] hover:bg-amber-300 rounded-lg cursor-pointer shadow-[0_0_16px_rgba(255,215,0,0.35)]"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Replay
          </button>
        </div>
      </div>

      {/* Live Dual Preview: Top Header JARVIS Wordmark + Operator Greeting Banner */}
      <div
        data-testid="studio-name-preview"
        className="relative rounded-2xl overflow-hidden border border-[#00f0ff]/35 bg-[#020714]"
      >
        {/* Mini Top App-Header Wordmark Preview (Fixed Header GIF Effect) */}
        <div className="relative z-10 px-4 py-2.5 border-b border-slate-800/80 bg-slate-950/85 flex items-center justify-between gap-3">
          <span className="font-display text-base font-extrabold tracking-tight">
            <AnimatedTextTag
              text="JARVIS"
              target="header_wordmark"
              settings={{ ...sharedAnim, tagId: HEADER_FIXED_GIF_TAG_ID }}
              replayKey={previewReplayKey}
              testId="studio-preview-header-wordmark"
            />
          </span>
          <span className="text-[10px] font-mono text-slate-400">
            {sharedAnim.animateHeaderWordmark ? 'Header Fixed (GIF)' : 'Header Static'} ·{' '}
            {sharedAnim.animateOperatorName ? 'Name Animated' : 'Name Static'}
          </span>
        </div>

        {/* Banner Preview Body (with Video Background OR Custom Image OR Canvas Name Video Texture) */}
        <div className="relative px-4 py-6 flex flex-col items-center justify-center min-h-[168px]">
          {hasPreviewVideo && videoObjectUrl && (
            <>
              <video
                ref={handlePreviewVideoRef}
                src={videoObjectUrl}
                data-testid="studio-video-preview-el"
                muted
                loop
                playsInline
                autoPlay
                onError={() => setVideoPlaybackError('Video playback failed in this browser.')}
                className={
                  previewBannerBgVideo
                    ? `pointer-events-none absolute inset-0 w-full h-full ${
                        videoCfg.fit === 'contain' ? 'object-contain bg-[#020612]' : 'object-cover'
                      }`
                    : 'pointer-events-none absolute top-0 left-0 w-4 h-4 opacity-[0.01]'
                }
                style={
                  previewBannerBgVideo
                    ? {
                        opacity: videoCfg.opacity / 100,
                        filter: videoCfg.blurPx > 0 ? `blur(${videoCfg.blurPx}px)` : undefined,
                      }
                    : undefined
                }
              />
              {previewBannerBgVideo && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: `linear-gradient(to bottom, rgba(3,7,18,${(
                      (videoCfg.darkOverlayOpacity / 100) *
                      0.72
                    ).toFixed(2)}), rgba(3,7,18,${(videoCfg.darkOverlayOpacity / 100).toFixed(2)}))`,
                  }}
                />
              )}
            </>
          )}

          {!previewBannerBgVideo && hasCustomBanner && (
            <>
              <img
                src={bannerWallpaper.imageUrl}
                alt="Studio banner preview"
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute inset-0 w-full h-full object-cover"
                style={{
                  opacity: bannerWallpaper.opacity / 100,
                  filter: bannerWallpaper.blurPx > 0 ? `blur(${bannerWallpaper.blurPx}px)` : undefined,
                }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{ background: WALLPAPER_HUD_VIGNETTE }}
              />
            </>
          )}

          <div className="relative z-10 w-full">
            <AnimatedOperatorIdentity
              operatorTitle={config.preferredTitle}
              operatorName={config.displayName}
              sharedAnimation={sharedAnim}
              crownStyle={nameAnimConfig.crownStyle}
              animationsEnabled={config.animationsEnabled}
              replayTrigger={previewReplayKey}
              periodLabel={greetingInfo.periodLabel}
              videoElement={previewNameTextureVideo ? previewVideoEl : null}
              videoTextureActive={previewNameTextureVideo}
              compact
              testId="studio-preview-animated-name"
            />
            <p className="text-[11px] text-slate-400 mt-2 text-center font-mono">
              Live greeting: &ldquo;{greetingInfo.headline}&rdquo;
            </p>
          </div>
        </div>
      </div>

      {/* 1. Operator Title & Display Name */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <label htmlFor="studio-preferred-title" className="text-xs font-medium text-slate-300">
            Operator Title
          </label>
          <div className="flex items-center gap-2">
            <input
              ref={titleRef}
              id="studio-preferred-title"
              data-testid="operator-title-input"
              type="text"
              value={config.preferredTitle}
              onChange={(e) => {
                saveOperatorIdentity(e.target.value, config.displayName);
                update({ preferredTitle: e.target.value });
              }}
              placeholder="Boss, Commander, Sir, King…"
              className="flex-1 min-w-0 px-3 py-2.5 text-sm text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
            />
            <VoiceDictationButton
              value={config.preferredTitle}
              onChangeValue={(v) => {
                saveOperatorIdentity(v, config.displayName);
                update({ preferredTitle: v });
              }}
              inputRef={titleRef}
              size="xs"
              label="Dictate operator title"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {OPERATOR_TITLE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  saveOperatorIdentity(preset, config.displayName);
                  update({ preferredTitle: preset });
                  setPreviewReplayKey((k) => k + 1);
                }}
                className={`px-2 py-0.5 text-[11px] rounded-md border cursor-pointer ${
                  config.preferredTitle.trim().toLowerCase() === preset.toLowerCase()
                    ? 'bg-[#00f0ff]/18 border-[#00f0ff]/60 text-cyan-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor="studio-display-name" className="text-xs font-medium text-slate-300">
            Display Name
          </label>
          <div className="flex items-center gap-2">
            <input
              ref={nameRef}
              id="studio-display-name"
              data-testid="operator-name-input"
              type="text"
              value={config.displayName}
              onChange={(e) => {
                saveOperatorIdentity(config.preferredTitle, e.target.value);
                update({ displayName: e.target.value });
              }}
              placeholder="Nitinjay Pratap"
              className="flex-1 min-w-0 px-3 py-2.5 text-sm text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
            />
            <VoiceDictationButton
              value={config.displayName}
              onChangeValue={(v) => {
                saveOperatorIdentity(config.preferredTitle, v);
                update({ displayName: v });
              }}
              inputRef={nameRef}
              size="xs"
              label="Dictate display name"
            />
          </div>
          <p className="text-[11px] text-slate-400">
            Saved automatically to localStorage[&apos;jarvis_operator_title&apos;] and localStorage[&apos;jarvis_operator_name&apos;]. Video uploads never alter your name.
          </p>
        </div>
      </div>

      {/* 2. Target Toggles (Header Wordmark / Operator Name / Master Enable) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-800/80">
        <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-slate-950/75 border border-slate-800 text-xs text-slate-200 cursor-pointer">
          <span>Enable animation</span>
          <input
            data-testid="toggle-enable-animation"
            type="checkbox"
            checked={sharedAnim.animationsEnabled}
            onChange={(e) => updateSharedAnimation({ animationsEnabled: e.target.checked })}
            className="accent-[#00f0ff] w-4 h-4 shrink-0"
          />
        </label>
        <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-slate-950/75 border border-slate-800 text-xs text-slate-200 cursor-pointer">
          <span>Animate header wordmark</span>
          <input
            data-testid="toggle-animate-header-wordmark"
            type="checkbox"
            checked={sharedAnim.animateHeaderWordmark}
            onChange={(e) => updateSharedAnimation({ animateHeaderWordmark: e.target.checked })}
            className="accent-[#00f0ff] w-4 h-4 shrink-0"
          />
        </label>
        <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-slate-950/75 border border-slate-800 text-xs text-slate-200 cursor-pointer">
          <span>Animate operator name</span>
          <input
            data-testid="toggle-animate-operator-name"
            type="checkbox"
            checked={sharedAnim.animateOperatorName}
            onChange={(e) => updateSharedAnimation({ animateOperatorName: e.target.checked })}
            className="accent-[#00f0ff] w-4 h-4 shrink-0"
          />
        </label>
      </div>

      {/* 3. Name Animation Effects (4 GIF Effects + 8 Classic HUD Effects) */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="block text-xs font-medium text-slate-200">
              GIF Name Effects (4)
            </span>
            <span className="block text-[11px] text-slate-400">
              Exact GIF styles rendered with your typed Operator Name (JARVIS top header stays fixed to its GIF effect).
            </span>
          </div>
          <span className="text-[11px] font-mono text-[#00f0ff]">
            {ANIMATION_TAG_REGISTRY.length} effects total
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {ANIMATION_TAG_REGISTRY.filter((t) => t.category === 'gif_effect').map((tag) => {
            const active = sharedAnim.tagId === tag.id;
            return (
              <button
                key={tag.id}
                type="button"
                data-testid={`anim-tag-${tag.id}`}
                aria-pressed={active}
                onClick={() => {
                  updateSharedAnimation({ tagId: tag.id });
                  setPreviewReplayKey((k) => k + 1);
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'border-[#00f0ff] bg-[#00f0ff]/14 shadow-[0_0_16px_rgba(0,240,255,0.2)]'
                    : 'border-slate-800 bg-slate-950/75 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-semibold text-slate-100 truncate">{tag.label}</span>
                  <span className="px-1.5 py-0.5 text-[9px] font-mono uppercase rounded bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 shrink-0">
                    GIF
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1 line-clamp-2 leading-snug">
                  {tag.description}
                </p>
              </button>
            );
          })}
        </div>

        <div className="space-y-2 pt-1">
          <span className="block text-xs font-medium text-slate-300">
            HUD Name Effects ({ANIMATION_TAG_REGISTRY.filter((t) => t.category !== 'gif_effect').length})
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {ANIMATION_TAG_REGISTRY.filter((t) => t.category !== 'gif_effect').map((tag) => {
              const active = sharedAnim.tagId === tag.id;
              return (
                <button
                  key={tag.id}
                  type="button"
                  data-testid={`anim-tag-${tag.id}`}
                  aria-pressed={active}
                  onClick={() => {
                    updateSharedAnimation({ tagId: tag.id });
                    setPreviewReplayKey((k) => k + 1);
                  }}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    active
                      ? 'border-[#00f0ff] bg-[#00f0ff]/12 shadow-[0_0_16px_rgba(0,240,255,0.16)]'
                      : 'border-slate-800 bg-slate-950/75 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-semibold text-slate-100 truncate">{tag.label}</span>
                    <span className="px-1.5 py-0.5 text-[9px] font-mono uppercase rounded bg-slate-900 border border-slate-700 text-cyan-300 shrink-0">
                      {tag.renderer}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1 line-clamp-2 leading-snug">
                    {tag.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 4. Colour Presets & Custom Two-Colour Pickers */}
      <div className="space-y-3 pt-2 border-t border-slate-800/80">
        <span className="block text-xs font-medium text-slate-300">Colour Preset &amp; Gradient</span>
        <div className="flex flex-wrap gap-2">
          {COLOR_PRESETS.map((preset) => {
            const active = sharedAnim.colorPresetId === preset.id;
            const swatchBg =
              preset.id === 'custom'
                ? `linear-gradient(135deg, ${sharedAnim.customColor1}, ${sharedAnim.customColor2})`
                : `linear-gradient(135deg, ${preset.colors[0]}, ${preset.colors[1]}, ${preset.colors[2]})`;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`color-preset-${preset.id}`}
                aria-pressed={active}
                onClick={() => updateSharedAnimation({ colorPresetId: preset.id })}
                className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition-colors ${
                  active
                    ? 'border-[#00f0ff] bg-[#00f0ff]/15 text-white font-semibold'
                    : 'border-slate-800 bg-slate-950/75 text-slate-300 hover:border-slate-600'
                }`}
              >
                <span
                  className="w-3.5 h-3.5 rounded-full border border-white/25 shrink-0"
                  style={{ background: swatchBg }}
                />
                {preset.label}
              </button>
            );
          })}
        </div>

        {sharedAnim.colorPresetId === 'custom' && (
          <div className="flex flex-wrap items-center gap-4 p-3 rounded-xl bg-slate-950/80 border border-slate-800">
            <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <span>Colour 1</span>
              <input
                data-testid="custom-color-1-picker"
                type="color"
                value={sharedAnim.customColor1}
                onChange={(e) => updateSharedAnimation({ customColor1: e.target.value })}
                className="w-8 h-8 rounded bg-transparent border border-slate-700 cursor-pointer"
              />
              <span className="font-mono text-[11px] text-slate-400">{sharedAnim.customColor1}</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <span>Colour 2</span>
              <input
                data-testid="custom-color-2-picker"
                type="color"
                value={sharedAnim.customColor2}
                onChange={(e) => updateSharedAnimation({ customColor2: e.target.value })}
                className="w-8 h-8 rounded bg-transparent border border-slate-700 cursor-pointer"
              />
              <span className="font-mono text-[11px] text-slate-400">{sharedAnim.customColor2}</span>
            </label>
          </div>
        )}
      </div>

      {/* 5. Speed (0.5x–2x), Glow Intensity, Animation Intensity, and Crown Style */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-800/80">
        <label className="block space-y-2 text-xs text-slate-300">
          <span className="flex justify-between">
            <span>Animation Speed</span>
            <span data-testid="anim-speed-value" className="font-mono tabular-nums text-[#00f0ff]">
              {sharedAnim.speedMultiplier.toFixed(1)}x
            </span>
          </span>
          <input
            data-testid="anim-speed-slider"
            type="range"
            min={0.5}
            max={2}
            step={0.1}
            value={sharedAnim.speedMultiplier}
            onChange={(e) => updateSharedAnimation({ speedMultiplier: Number(e.target.value) })}
            className="w-full accent-[#00f0ff] cursor-pointer"
          />
        </label>

        <label className="block space-y-2 text-xs text-slate-300">
          <span className="flex justify-between">
            <span>Glow Intensity</span>
            <span data-testid="anim-glow-value" className="font-mono tabular-nums text-[#00f0ff]">
              {sharedAnim.glowIntensity}%
            </span>
          </span>
          <input
            data-testid="anim-glow-slider"
            type="range"
            min={0}
            max={100}
            step={1}
            value={sharedAnim.glowIntensity}
            onChange={(e) => updateSharedAnimation({ glowIntensity: Number(e.target.value) })}
            className="w-full accent-[#00f0ff] cursor-pointer"
          />
        </label>

        <label className="block space-y-2 text-xs text-slate-300">
          <span className="flex justify-between">
            <span>Animation Intensity</span>
            <span data-testid="anim-intensity-value" className="font-mono tabular-nums text-[#00f0ff]">
              {sharedAnim.animationIntensity}%
            </span>
          </span>
          <input
            data-testid="anim-intensity-slider"
            type="range"
            min={0}
            max={100}
            step={1}
            value={sharedAnim.animationIntensity}
            onChange={(e) => updateSharedAnimation({ animationIntensity: Number(e.target.value) })}
            className="w-full accent-[#00f0ff] cursor-pointer"
          />
        </label>
      </div>

      {/* Crown Style Selector */}
      <div className="space-y-2">
        <span className="block text-xs font-medium text-slate-300">Crown Style &amp; Color</span>
        <div className="flex flex-wrap gap-1.5">
          {CROWN_STYLE_OPTIONS.map((crown) => {
            const active = nameAnimConfig.crownStyle === crown.id;
            return (
              <button
                key={crown.id}
                type="button"
                data-testid={`crown-style-${crown.id}`}
                aria-pressed={active}
                onClick={() => updateCrownConfig({ crownStyle: crown.id })}
                className={`px-3 py-2 text-xs font-medium rounded-lg border cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#ffd700]/18 text-amber-200 border-[#ffd700]/65'
                    : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600'
                }`}
              >
                {crown.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 6. Uploaded MP4 / WebM & Web Video Engine */}
      <div className="space-y-4 pt-4 border-t border-slate-800/80">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Film className="w-4 h-4 text-[#a855f7]" aria-hidden="true" />
              Banner Video &amp; Name Video Texture (MP4 / WebM / Web Link)
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Upload from device (IndexedDB) or apply a web MP4/WebM link. Your typed display name stays independent from any text inside the video footage.
            </p>
          </div>
          {videoCfg.hasStoredVideo && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                data-testid="toggle-video-enabled"
                type="checkbox"
                checked={videoCfg.enabled}
                onChange={(e) => updateVideoCfg({ enabled: e.target.checked })}
                className="accent-[#00f0ff] w-4 h-4"
              />
              <span>Enable Video</span>
            </label>
          )}
        </div>

        {/* Upload + Playback Action Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-950 bg-[#00f0ff] hover:bg-cyan-300 rounded-xl cursor-pointer transition-colors">
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            {isUploadingVideo ? 'Saving Video…' : 'Upload MP4 / WebM Video'}
            <input
              data-testid="video-upload-input"
              type="file"
              accept="video/mp4,video/webm,.mp4,.webm"
              onChange={(e) => void handleUploadVideo(e)}
              className="sr-only"
            />
          </label>

          {videoCfg.hasStoredVideo && (
            <>
              <button
                type="button"
                data-testid="video-play-btn"
                onClick={() =>
                  emitPlaybackCommand({
                    state: 'playing',
                    replayKey: effectivePlaybackCmd.replayKey,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Play
              </button>
              <button
                type="button"
                data-testid="video-pause-btn"
                onClick={() =>
                  emitPlaybackCommand({
                    state: 'paused',
                    replayKey: effectivePlaybackCmd.replayKey,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                Pause
              </button>
              <button
                type="button"
                data-testid="video-replay-btn"
                onClick={() =>
                  emitPlaybackCommand({
                    state: 'playing',
                    replayKey: effectivePlaybackCmd.replayKey + 1,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
                Replay
              </button>
              <button
                type="button"
                data-testid="video-remove-btn"
                onClick={() => void handleRemoveVideo()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-200 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 rounded-lg cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                Remove Video
              </button>
            </>
          )}
        </div>

        {/* Web Video URL + Apply */}
        <form
          onSubmit={handleApplyWebVideoUrl}
          className="flex flex-wrap sm:flex-nowrap items-center gap-2"
        >
          <div className="flex items-center gap-2 flex-1 min-w-0 w-full sm:w-auto">
            <Link2 className="w-4 h-4 text-[#00f0ff] shrink-0" aria-hidden="true" />
            <input
              ref={webVideoUrlRef}
              type="url"
              data-testid="web-video-url-input"
              value={webVideoUrlDraft}
              onChange={(e) => setWebVideoUrlDraft(e.target.value)}
              placeholder="Paste Web Video URL (https://.../clip.mp4 or .webm)"
              className="flex-1 min-w-0 px-3 py-2 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg focus:outline-none focus:border-[#00f0ff]"
            />
            <VoiceDictationButton
              value={webVideoUrlDraft}
              onChangeValue={setWebVideoUrlDraft}
              inputRef={webVideoUrlRef}
              size="xs"
              label="Dictate web video URL"
            />
          </div>
          <button
            type="submit"
            data-testid="apply-web-video-btn"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-cyan-100 bg-[#081530] hover:bg-[#0d2044] border border-[#00f0ff]/55 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
          >
            Apply Video
          </button>
        </form>

        {videoPlaybackError && (
          <p role="alert" className="text-xs text-rose-300">
            {videoPlaybackError}
          </p>
        )}

        {/* Selected Video Info + Thumbnail Preview */}
        {videoCfg.hasStoredVideo && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-3.5 rounded-xl bg-slate-950/75 border border-slate-800">
            <div className="relative rounded-lg overflow-hidden bg-black aspect-video border border-slate-800">
              {videoObjectUrl ? (
                <video
                  src={videoObjectUrl}
                  data-testid="video-thumbnail-preview"
                  muted
                  loop
                  playsInline
                  autoPlay
                  className={`w-full h-full ${
                    videoCfg.fit === 'contain' ? 'object-contain' : 'object-cover'
                  }`}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[11px] text-slate-500">
                  Video stored in IndexedDB
                </div>
              )}
            </div>

            <div className="md:col-span-2 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-100 truncate">
                  {videoCfg.fileName || 'Banner Video'}
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  {videoCfg.sourceType === 'web_url'
                    ? 'Web Video Link'
                    : videoCfg.fileSizeBytes > 0
                      ? videoCfg.fileSizeBytes < 1024 * 1024
                        ? `${Math.max(1, Math.round(videoCfg.fileSizeBytes / 1024))} KB`
                        : `${(videoCfg.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB`
                      : ''}
                </span>
              </div>

              {/* Video Modes: Banner Background vs Name Video Texture */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(
                  [
                    {
                      id: 'banner_bg',
                      label: 'Banner Background',
                      desc: 'Plays muted video inside header banner under typed name.',
                      disabled: false,
                    },
                    {
                      id: 'name_texture',
                      label: 'Name Video Texture',
                      desc: nameTextureSupported
                        ? 'Clips moving video frames inside typed name via Canvas.'
                        : 'Unsupported in this browser (Canvas 2D masking unavailable).',
                      disabled: !nameTextureSupported,
                    },
                  ] as Array<{
                    id: VideoPlaybackMode;
                    label: string;
                    desc: string;
                    disabled: boolean;
                  }>
                ).map((modeOpt) => {
                  const active = videoCfg.mode === modeOpt.id;
                  return (
                    <button
                      key={modeOpt.id}
                      type="button"
                      disabled={modeOpt.disabled}
                      data-testid={`video-mode-${modeOpt.id}`}
                      aria-pressed={active}
                      onClick={() => updateVideoCfg({ mode: modeOpt.id })}
                      className={`p-2.5 rounded-lg border text-left transition-colors ${
                        modeOpt.disabled
                          ? 'opacity-50 cursor-not-allowed border-slate-800 bg-slate-900/50'
                          : active
                            ? 'border-[#00f0ff] bg-[#00f0ff]/15 cursor-pointer'
                            : 'border-slate-800 bg-slate-900/60 hover:border-slate-600 cursor-pointer'
                      }`}
                    >
                      <span className="block text-xs font-semibold text-slate-100">
                        {modeOpt.label}
                      </span>
                      <span className="block text-[11px] text-slate-400 mt-0.5 leading-snug">
                        {modeOpt.desc}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Fit + Opacity + Blur + Dark Overlay Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-1">
                <div className="space-y-1">
                  <span className="block text-[11px] text-slate-400">Fit</span>
                  <div className="grid grid-cols-2 gap-1">
                    {(['cover', 'contain'] as VideoObjectFit[]).map((fitVal) => (
                      <button
                        key={fitVal}
                        type="button"
                        data-testid={`video-fit-${fitVal}`}
                        aria-pressed={videoCfg.fit === fitVal}
                        onClick={() => updateVideoCfg({ fit: fitVal })}
                        className={`px-2 py-1.5 text-[11px] capitalize rounded-md border cursor-pointer ${
                          videoCfg.fit === fitVal
                            ? 'bg-[#00f0ff]/20 border-[#00f0ff]/60 text-cyan-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400'
                        }`}
                      >
                        {fitVal}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block space-y-1 text-[11px] text-slate-300">
                  <span className="flex justify-between">
                    <span>Opacity</span>
                    <span className="font-mono text-[#00f0ff]">{videoCfg.opacity}%</span>
                  </span>
                  <input
                    data-testid="video-opacity-slider"
                    type="range"
                    min={20}
                    max={100}
                    step={1}
                    value={videoCfg.opacity}
                    onChange={(e) => updateVideoCfg({ opacity: Number(e.target.value) })}
                    className="w-full accent-[#00f0ff] cursor-pointer"
                  />
                </label>

                <label className="block space-y-1 text-[11px] text-slate-300">
                  <span className="flex justify-between">
                    <span>Blur</span>
                    <span className="font-mono text-[#00f0ff]">{videoCfg.blurPx}px</span>
                  </span>
                  <input
                    data-testid="video-blur-slider"
                    type="range"
                    min={0}
                    max={16}
                    step={1}
                    value={videoCfg.blurPx}
                    onChange={(e) => updateVideoCfg({ blurPx: Number(e.target.value) })}
                    className="w-full accent-[#00f0ff] cursor-pointer"
                  />
                </label>

                <label className="block space-y-1 text-[11px] text-slate-300">
                  <span className="flex justify-between">
                    <span>Dark Overlay</span>
                    <span className="font-mono text-[#00f0ff]">{videoCfg.darkOverlayOpacity}%</span>
                  </span>
                  <input
                    data-testid="video-overlay-slider"
                    type="range"
                    min={10}
                    max={90}
                    step={1}
                    value={videoCfg.darkOverlayOpacity}
                    onChange={(e) =>
                      updateVideoCfg({ darkOverlayOpacity: Number(e.target.value) })
                    }
                    className="w-full accent-[#00f0ff] cursor-pointer"
                  />
                </label>
              </div>
            </div>
          </div>
        )}
      </div>
    </article>
  );

  const renderWallpaperAndThemesCard = () => (
    <article
      data-testid="wallpaper-visual-themes-card"
      className="rounded-2xl border border-[#00f0ff]/25 bg-[#050c1f]/80 p-4 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-slate-100 flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-[#00f0ff]" aria-hidden="true" />
            Wallpaper &amp; Visual Themes
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Upload from Phone Gallery, link a web image, or keep the 60fps Cosmic Earth canvas.
          </p>
        </div>
        <button
          type="button"
          data-testid="reset-cosmic-earth-btn"
          onClick={() => void handleResetCosmicEarth()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-cyan-200 bg-[#081530] hover:bg-[#0d2044] border border-[#00f0ff]/35 rounded-lg cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          Reset to Default Cosmic Earth
        </button>
      </div>

      {/* Instant Preview Box + HUD Vignette */}
      <div className="relative rounded-xl overflow-hidden border border-[#00f0ff]/30 h-36 sm:h-44 bg-[#020612] flex items-center justify-center">
        {hasCustomBanner ? (
          <>
            <img
              src={bannerWallpaper.imageUrl}
              alt="Custom wallpaper thumbnail preview"
              data-testid="wallpaper-thumbnail-preview"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover transition-[opacity,filter] duration-200"
              style={{
                opacity: bannerWallpaper.opacity / 100,
                filter: bannerWallpaper.blurPx > 0 ? `blur(${bannerWallpaper.blurPx}px)` : undefined,
              }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{ background: WALLPAPER_HUD_VIGNETTE }}
            />
          </>
        ) : (
          <div
            data-testid="wallpaper-default-preview"
            className="absolute inset-0 bg-[radial-gradient(circle_at_50%_120%,rgba(0,240,255,0.28),rgba(0,112,243,0.16)_45%,#020612_85%)]"
          />
        )}
        <div className="relative z-10 text-center px-4">
          <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#00f0ff]">
            {hasCustomBanner
              ? `${bannerWallpaper.scope === 'fullscreen' ? 'Full Screen Background' : 'Header Only'} · ${bannerWallpaper.opacity}% Opacity · ${bannerWallpaper.blurPx}px Blur`
              : 'Default Cosmic Earth & Neon Skyline'}
          </p>
          <p className="text-sm font-semibold text-white mt-1 drop-shadow">
            HUD Readability Vignette Active
          </p>
        </div>
      </div>

      {/* Primary Upload from Gallery + Web Image URL Fallback */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-start">
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-slate-300">Primary: Phone / Device Gallery</span>
          <label className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-950 bg-[#00f0ff] hover:bg-cyan-300 rounded-xl cursor-pointer transition-colors">
            <Upload className="w-4 h-4" aria-hidden="true" />
            {isCompressingUpload ? 'Optimizing Image…' : 'Upload from Gallery'}
            <input
              data-testid="gallery-wallpaper-input"
              type="file"
              accept="image/*"
              onChange={(e) => void handleGalleryBannerUpload(e)}
              className="sr-only"
            />
          </label>
          <p className="text-[11px] text-slate-400">
            Auto-compressed via Canvas and saved offline in IndexedDB &amp; localStorage.
          </p>
        </div>

        <form onSubmit={(e) => void handleApplyWebBannerUrl(e)} className="space-y-1.5">
          <label htmlFor="studio-web-image-url" className="block text-xs font-medium text-slate-300">
            Fallback: Web Image URL
          </label>
          <div className="flex items-center gap-1.5">
            <input
              ref={webImageUrlRef}
              id="studio-web-image-url"
              data-testid="web-wallpaper-url-input"
              type="url"
              value={webImageUrlDraft}
              onChange={(e) => setWebImageUrlDraft(e.target.value)}
              placeholder="https://example.com/cyberpunk-bg.jpg"
              className="flex-1 min-w-0 px-3 py-2 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
            />
            <VoiceDictationButton
              value={webImageUrlDraft}
              onChangeValue={setWebImageUrlDraft}
              inputRef={webImageUrlRef}
              size="xs"
              label="Dictate web wallpaper URL"
            />
            <button
              type="submit"
              data-testid="apply-web-wallpaper-btn"
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-100 bg-slate-800 hover:bg-slate-700 border border-[#00f0ff]/40 rounded-lg cursor-pointer shrink-0"
            >
              <Link2 className="w-3.5 h-3.5 text-[#00f0ff]" aria-hidden="true" />
              Apply Link
            </button>
          </div>
        </form>
      </div>

      {/* Display Template Engine: Scope + Opacity + Blur */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-800/80">
        <div className="space-y-2">
          <span className="block text-xs font-medium text-slate-300">Display Scope</span>
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950 border border-slate-800">
            {(
              [
                { id: 'header', label: 'Header Only' },
                { id: 'fullscreen', label: 'Full Screen Background' },
              ] as Array<{ id: WallpaperDisplayScope; label: string }>
            ).map((opt) => {
              const active = bannerWallpaper.scope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`wallpaper-scope-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => void persistBannerWallpaper({ ...bannerWallpaper, scope: opt.id })}
                  className={`px-2.5 py-2 text-[11px] font-medium rounded-lg transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#00f0ff]/20 text-cyan-200 border border-[#00f0ff]/55'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <label className="block space-y-2 text-xs text-slate-300">
          <span className="flex justify-between">
            <span>Background Opacity</span>
            <span data-testid="wallpaper-opacity-value" className="font-mono tabular-nums text-[#00f0ff]">
              {bannerWallpaper.opacity}%
            </span>
          </span>
          <input
            data-testid="wallpaper-opacity-slider"
            type="range"
            min={30}
            max={100}
            step={1}
            value={bannerWallpaper.opacity}
            onChange={(e) =>
              void persistBannerWallpaper({
                ...bannerWallpaper,
                opacity: Number(e.target.value),
              })
            }
            className="w-full accent-[#00f0ff] cursor-pointer"
          />
        </label>

        <label className="block space-y-2 text-xs text-slate-300">
          <span className="flex justify-between">
            <span>Blur Effect</span>
            <span data-testid="wallpaper-blur-value" className="font-mono tabular-nums text-[#00f0ff]">
              {bannerWallpaper.blurPx}px
            </span>
          </span>
          <input
            data-testid="wallpaper-blur-slider"
            type="range"
            min={0}
            max={12}
            step={1}
            value={bannerWallpaper.blurPx}
            onChange={(e) =>
              void persistBannerWallpaper({
                ...bannerWallpaper,
                blurPx: Number(e.target.value),
              })
            }
            className="w-full accent-[#00f0ff] cursor-pointer"
          />
        </label>
      </div>

      {/* Compact Visual Theme Swatches */}
      <div className="space-y-2 pt-3 border-t border-slate-800/80">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-300">HUD Color Themes</span>
          <button
            type="button"
            onClick={() => setSection('themes')}
            className="text-[11px] text-[#00f0ff] hover:underline cursor-pointer"
          >
            All Theme Details
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {HOME_THEMES.map((theme) => {
            const selected = config.themeId === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                onClick={() => {
                  update({ themeId: theme.id });
                  setNotice(`Applied "${theme.name}" theme.`);
                }}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                  selected
                    ? 'border-[#00f0ff] bg-[#00f0ff]/15 text-white font-semibold'
                    : 'border-slate-800 bg-slate-950/75 text-slate-300 hover:border-slate-600'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full border border-white/20"
                  style={{ backgroundColor: theme.previewSwatches[2] }}
                />
                {theme.name}
              </button>
            );
          })}
        </div>
      </div>
    </article>
  );

  return (
    <div className="space-y-6 max-w-full overflow-x-hidden">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <button
            type="button"
            data-testid="studio-back-to-home-btn"
            onClick={onBackToHome}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back to Home
          </button>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-100">
            JARVIS Home Studio
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Customize shared header &amp; operator name animations, MP4/WebM banner video, gallery wallpapers, themes, widgets, and orb behavior.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleResetAll()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-lg cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          Reset All
        </button>
      </div>

      {notice && (
        <div
          role="status"
          className="px-4 py-2.5 rounded-xl bg-sky-500/15 border border-sky-400/35 text-xs text-sky-200 flex items-center justify-between gap-2"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-sky-300 hover:text-white cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Section Navigation Bar (6 clean mobile-responsive tabs) */}
      <nav
        aria-label="Home Studio sections"
        className="grid grid-cols-2 sm:grid-cols-3 lg:flex lg:flex-wrap items-stretch gap-1.5 pb-1"
      >
        {STUDIO_SECTIONS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`studio-tab-${item.id}`}
              onClick={() => setSection(item.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 cursor-pointer transition-colors min-h-[40px] ${
                active
                  ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                  : 'bg-slate-950/70 text-slate-300 border-slate-800 hover:border-slate-600'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Active Section Content */}
      <section className="glass-panel rounded-2xl p-4 sm:p-6 space-y-6">
        {section === 'studio' && (
          <div className="space-y-6">
            {renderOperatorNameAndVideoSection()}
          </div>
        )}

        {section === 'themes' && (
          <div className="space-y-6">
            <div className="space-y-4">
              <h2 className="text-base font-semibold text-slate-100">Color Themes</h2>
            <p className="text-xs text-slate-400">
              Select a theme for instant live preview across the Home dashboard.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {HOME_THEMES.map((theme) => {
                const selected = config.themeId === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    data-testid={`studio-theme-${theme.id}`}
                    onClick={() => {
                      update({ themeId: theme.id });
                      setNotice(`Applied "${theme.name}" theme.`);
                    }}
                    className={`p-4 rounded-xl border text-left space-y-3 cursor-pointer transition-all ${
                      selected
                        ? 'border-sky-400 bg-sky-500/12'
                        : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-100">{theme.name}</span>
                      {selected && <Check className="w-4 h-4 text-sky-300" aria-hidden="true" />}
                    </div>
                    <div className="flex items-center gap-2">
                      {theme.previewSwatches.map((hex, i) => (
                        <span
                          key={i}
                          className="h-6 flex-1 rounded-md border border-white/10"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{theme.description}</p>
                  </button>
                );
              })}
            </div>
            </div>

            <div className="space-y-5 max-w-xl pt-4 border-t border-slate-800/80">
              <h3 className="text-sm font-semibold text-slate-100">Appearance &amp; Readability</h3>
              <label className="block space-y-2 text-xs text-slate-300">
              <span className="flex justify-between">
                <span>Readability Overlay Darkness</span>
                <span className="font-mono tabular-nums text-sky-300">
                  {Math.round(config.overlayOpacity * 100)}%
                </span>
              </span>
              <input
                type="range"
                min={0.3}
                max={0.92}
                step={0.02}
                value={config.overlayOpacity}
                onChange={(e) => update({ overlayOpacity: Number(e.target.value) })}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </label>

            <label className="block space-y-2 text-xs text-slate-300">
              <span className="flex justify-between">
                <span>Background Blur</span>
                <span className="font-mono tabular-nums text-sky-300">
                  {config.wallpaperBlur}px
                </span>
              </span>
              <input
                type="range"
                min={0}
                max={20}
                step={1}
                value={config.wallpaperBlur}
                onChange={(e) => update({ wallpaperBlur: Number(e.target.value) })}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </label>

            <label className="block space-y-2 text-xs text-slate-300">
              <span className="flex justify-between">
                <span>Background Brightness</span>
                <span className="font-mono tabular-nums text-sky-300">
                  {Math.round(config.wallpaperBrightness * 100)}%
                </span>
              </span>
              <input
                type="range"
                min={0.25}
                max={1.2}
                step={0.05}
                value={config.wallpaperBrightness}
                onChange={(e) => update({ wallpaperBrightness: Number(e.target.value) })}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </label>
            </div>
          </div>
        )}

        {section === 'greeting' && (
          <div className="space-y-6">
            <div className="space-y-4 max-w-xl">
              <h2 className="text-base font-semibold text-slate-100">Greeting &amp; Speech</h2>
              <p className="text-xs text-slate-400">
                Configure how JARVIS greets{' '}
                <span className="text-cyan-200 font-medium">
                  {[config.preferredTitle, config.displayName].filter(Boolean).join(' ') || 'Boss Nitinjay Pratap'}
                </span>{' '}
                on the Home Banner and via voice when enabled.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="studio-greeting-lang" className="text-xs font-medium text-slate-300">
                    Greeting Language
                  </label>
                  <select
                    id="studio-greeting-lang"
                    value={config.greetingLanguage}
                    onChange={(e) => update({ greetingLanguage: e.target.value as GreetingLanguage })}
                    className="w-full px-3 py-2.5 text-sm text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                  >
                    <option value="en">English</option>
                    <option value="hinglish">Hinglish</option>
                    <option value="hi">Hindi</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="studio-greeting-style" className="text-xs font-medium text-slate-300">
                    Greeting Style
                  </label>
                  <select
                    id="studio-greeting-style"
                    value={config.greetingStyle}
                    onChange={(e) => update({ greetingStyle: e.target.value as GreetingStyle })}
                    className="w-full px-3 py-2.5 text-sm text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                  >
                    <option value="executive">Executive</option>
                    <option value="friendly">Friendly</option>
                    <option value="minimal">Minimal</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-3 pt-2">
                <label className="flex items-center justify-between gap-4 text-xs text-slate-200 cursor-pointer">
                  <span>Show Live Local Time &amp; Date</span>
                  <input
                    type="checkbox"
                    checked={config.showGreetingTime}
                    onChange={(e) => update({ showGreetingTime: e.target.checked })}
                    className="accent-sky-400 w-4 h-4"
                  />
                </label>
                <label className="flex items-center justify-between gap-4 text-xs text-slate-200 cursor-pointer">
                  <span>Speak Greeting on Home Load</span>
                  <input
                    type="checkbox"
                    checked={config.speakGreetingOnOpen}
                    onChange={(e) => update({ speakGreetingOnOpen: e.target.checked })}
                    className="accent-sky-400 w-4 h-4"
                  />
                </label>
                <button
                  type="button"
                  onClick={onOpenVoiceStudio}
                  className="self-start text-xs font-medium text-sky-300 hover:text-sky-200 underline underline-offset-4 cursor-pointer"
                >
                  Configure Greeting Voice in Voice Studio
                </button>
              </div>
            </div>
          </div>
        )}

        {section === 'wallpapers' && (
          <div className="space-y-6">
            {renderWallpaperAndThemesCard()}

            <div className="space-y-4 pt-2 border-t border-slate-800/80">
              <h3 className="text-sm font-semibold text-slate-100">Built-in Time-of-Day Scenes</h3>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: 'auto', label: 'Automatic (Time of Day)' },
                    { id: 'static', label: 'Static Scene' },
                    { id: 'gradient', label: 'Gradient Background' },
                    { id: 'custom', label: 'Custom Scene URL' },
                  ] as Array<{ id: WallpaperMode; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => update({ wallpaperMode: m.id })}
                    className={`px-3.5 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                      config.wallpaperMode === m.id
                        ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {(['morning', 'afternoon', 'evening', 'night'] as GreetingTimeSlot[]).map((slot) => {
                  const selected = config.wallpaperMode === 'static' && config.staticTimeSlot === slot;
                  return (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => update({ wallpaperMode: 'static', staticTimeSlot: slot })}
                      className={`relative overflow-hidden rounded-xl border text-left cursor-pointer group ${
                        selected ? 'border-sky-400' : 'border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <div
                        className="aspect-video w-full relative"
                        style={{ background: WALLPAPER_GRADIENTS[slot] }}
                      >
                        <img
                          src={WALLPAPER_ASSETS[slot]}
                          alt={`${slot} cinematic wallpaper`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                        <span className="absolute bottom-2 left-2.5 text-xs font-semibold capitalize text-white">
                          {slot}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleApplyWallpaperUrl} className="flex items-center gap-2 max-w-xl">
                <input
                  ref={wallpaperUrlRef}
                  type="url"
                  value={wallpaperUrlDraft}
                  onChange={(e) => setWallpaperUrlDraft(e.target.value)}
                  placeholder="https://example.com/scene.jpg"
                  className="flex-1 min-w-0 px-3 py-2 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                />
                <VoiceDictationButton
                  value={wallpaperUrlDraft}
                  onChangeValue={setWallpaperUrlDraft}
                  inputRef={wallpaperUrlRef}
                  size="xs"
                  label="Dictate scene wallpaper URL"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
                >
                  Apply Scene
                </button>
              </form>
            </div>
          </div>
        )}

        {section === 'widgets' && (
          <div className="space-y-8">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-100">Widgets</h2>
              <button
                type="button"
                onClick={() => update({ widgets: DEFAULT_WIDGETS })}
                className="text-xs font-medium text-sky-300 hover:text-sky-200 cursor-pointer"
              >
                Reset Layout
              </button>
            </div>
            <div className="divide-y divide-slate-800/80">
              {config.widgets.map((widget, idx) => (
                <div
                  key={widget.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() =>
                        update({
                          widgets: config.widgets.map((w) =>
                            w.id === widget.id ? { ...w, visible: !w.visible } : w,
                          ),
                        })
                      }
                      aria-label={`${widget.visible ? 'Hide' : 'Show'} ${widget.label}`}
                      className={`p-2 rounded-lg border cursor-pointer ${
                        widget.visible
                          ? 'bg-sky-500/15 border-sky-400/40 text-sky-200'
                          : 'bg-slate-950 border-slate-800 text-slate-500'
                      }`}
                    >
                      {widget.visible ? (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                    <span className="text-sm font-medium text-slate-100">{widget.label}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`${widget.label} size`}
                      value={widget.size}
                      onChange={(e) =>
                        update({
                          widgets: config.widgets.map((w) =>
                            w.id === widget.id
                              ? { ...w, size: e.target.value as WidgetSize }
                              : w,
                          ),
                        })
                      }
                      className="px-2.5 py-1.5 text-xs text-slate-200 bg-slate-950 border border-slate-700 rounded-lg"
                    >
                      <option value="compact">Compact</option>
                      <option value="standard">Standard</option>
                      <option value="wide">Wide</option>
                    </select>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveWidget(idx, -1)}
                      aria-label={`Move ${widget.label} up`}
                      className="p-1.5 text-slate-300 disabled:text-slate-600 bg-slate-950 border border-slate-800 rounded-lg cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === config.widgets.length - 1}
                      onClick={() => handleMoveWidget(idx, 1)}
                      aria-label={`Move ${widget.label} down`}
                      className="p-1.5 text-slate-300 disabled:text-slate-600 bg-slate-950 border border-slate-800 rounded-lg cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            </div>

            <div className="space-y-5 pt-4 border-t border-slate-800/80">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100">Quick Actions</h3>
              <button
                type="button"
                onClick={() => update({ quickActions: DEFAULT_QUICK_ACTIONS })}
                className="text-xs font-medium text-sky-300 hover:text-sky-200 cursor-pointer"
              >
                Reset Defaults
              </button>
            </div>

            <div className="divide-y divide-slate-800/80">
              {config.quickActions.map((action, idx) => {
                const Icon = QUICK_ACTION_ICONS[action.icon] ?? Globe;
                const isEditing = editingActionId === action.id;
                return (
                  <div key={action.id} className="py-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="p-2 rounded-lg bg-slate-900 border border-slate-700 text-sky-300">
                          <Icon className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <span className="text-sm font-medium text-slate-100 truncate">
                          {action.label}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingActionId(isEditing ? null : action.id)}
                          className="px-2.5 py-1.5 text-xs text-slate-300 bg-slate-950 border border-slate-800 hover:border-slate-600 rounded-lg cursor-pointer"
                        >
                          {isEditing ? 'Done' : 'Edit'}
                        </button>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() =>
                            update({ quickActions: reorderList(config.quickActions, idx, idx - 1) })
                          }
                          aria-label={`Move ${action.label} up`}
                          className="p-1.5 text-slate-300 disabled:text-slate-600 bg-slate-950 border border-slate-800 rounded-lg cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === config.quickActions.length - 1}
                          onClick={() =>
                            update({ quickActions: reorderList(config.quickActions, idx, idx + 1) })
                          }
                          aria-label={`Move ${action.label} down`}
                          className="p-1.5 text-slate-300 disabled:text-slate-600 bg-slate-950 border border-slate-800 rounded-lg cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            update({
                              quickActions: config.quickActions.filter((a) => a.id !== action.id),
                            })
                          }
                          aria-label={`Remove ${action.label}`}
                          className="p-1.5 text-slate-400 hover:text-rose-300 bg-slate-950 border border-slate-800 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2">
                        <input
                          type="text"
                          value={action.label}
                          onChange={(e) =>
                            update({
                              quickActions: config.quickActions.map((a) =>
                                a.id === action.id ? { ...a, label: e.target.value } : a,
                              ),
                            })
                          }
                          aria-label="Edit shortcut label"
                          className="px-3 py-1.5 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                        />
                        <select
                          aria-label="Change shortcut icon"
                          value={action.icon}
                          onChange={(e) =>
                            update({
                              quickActions: config.quickActions.map((a) =>
                                a.id === action.id
                                  ? { ...a, icon: e.target.value as QuickActionIconId }
                                  : a,
                              ),
                            })
                          }
                          className="px-3 py-1.5 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                        >
                          {ICON_OPTIONS.map((ic) => (
                            <option key={ic} value={ic}>
                              {ic}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={action.target || ''}
                          placeholder="Optional URL or tab"
                          onChange={(e) =>
                            update({
                              quickActions: config.quickActions.map((a) =>
                                a.id === action.id ? { ...a, target: e.target.value } : a,
                              ),
                            })
                          }
                          className="px-3 py-1.5 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={handleAddQuickAction}
              className="pt-4 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-4 gap-2"
            >
              <div className="flex items-center gap-1.5">
                <input
                  ref={newLabelRef}
                  type="text"
                  value={newActionLabel}
                  onChange={(e) => setNewActionLabel(e.target.value)}
                  placeholder="Shortcut name"
                  className="flex-1 min-w-0 px-3 py-2 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                />
                <VoiceDictationButton
                  value={newActionLabel}
                  onChangeValue={setNewActionLabel}
                  inputRef={newLabelRef}
                  size="xs"
                  label="Dictate shortcut name"
                />
              </div>
              <select
                aria-label="New shortcut icon"
                value={newActionIcon}
                onChange={(e) => setNewActionIcon(e.target.value as QuickActionIconId)}
                className="px-3 py-2 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
              >
                {ICON_OPTIONS.map((ic) => (
                  <option key={ic} value={ic}>
                    {ic}
                  </option>
                ))}
              </select>
              <select
                aria-label="New shortcut action type"
                value={newActionType}
                onChange={(e) => setNewActionType(e.target.value as QuickActionType)}
                className="px-3 py-2 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
              >
                <option value="url">Open URL</option>
                <option value="flashlight">Flashlight</option>
                <option value="wifi">WiFi Panel</option>
                <option value="bluetooth">Bluetooth Panel</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="music">Music</option>
                <option value="camera">Camera</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add Shortcut
              </button>
              {newActionType === 'url' && (
                <input
                  type="url"
                  value={newActionTarget}
                  onChange={(e) => setNewActionTarget(e.target.value)}
                  placeholder="https://example.com"
                  className="sm:col-span-4 px-3 py-2 text-xs text-slate-100 bg-slate-950 border border-slate-700 rounded-lg"
                />
              )}
            </form>
            </div>
          </div>
        )}

        {section === 'orb' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
              <div className="space-y-4">
                <h2 className="text-base font-semibold text-slate-100">Orb Style</h2>
              <div className="space-y-2">
                <p className="text-xs text-slate-400">Visual Style</p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'arc', label: 'Arc Reactor' },
                      { id: 'pulse', label: 'Pulse Rings' },
                      { id: 'minimal', label: 'Minimal Core' },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => update({ orbStyle: s.id })}
                      className={`px-3.5 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                        config.orbStyle === s.id
                          ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                          : 'bg-slate-950 text-slate-300 border-slate-800'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <p className="text-xs text-slate-400">Orb Size</p>
                <div className="flex flex-wrap gap-2">
                  {(['compact', 'standard', 'large'] as const).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => update({ orbSize: sz })}
                      className={`px-3.5 py-2 text-xs font-medium rounded-lg border capitalize cursor-pointer ${
                        config.orbSize === sz
                          ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                          : 'bg-slate-950 text-slate-300 border-slate-800'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-6 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-center justify-center">
              <JarvisNeuralCore
                orbState="idle"
                phaseLabel="Idle"
                orbStyle={config.orbStyle}
                orbSize={config.orbSize}
                animationsEnabled={config.animationsEnabled}
                onTap={() => setNotice('Tap gesture triggers voice listening on Home.')}
                onDoubleTap={() => setNotice('Double tap gesture stops speaking on Home.')}
                onLongPress={onOpenVoiceStudio}
              />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-800/80">
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-100">Animations</h3>
                <label className="flex items-center justify-between gap-4 p-4 rounded-xl bg-slate-950/70 border border-slate-800 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium text-slate-100">Enable Orb &amp; Ring Animations</p>
                    <p className="text-xs text-slate-400">
                      Turn off for maximum battery efficiency. System reduced-motion is always respected.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={config.animationsEnabled}
                    onChange={(e) => update({ animationsEnabled: e.target.checked })}
                    className="accent-sky-400 w-4 h-4 shrink-0"
                  />
                </label>
              </div>

              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-100">Layout</h3>
            <div className="flex gap-2">
              {(['comfortable', 'compact'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => update({ density: d })}
                  className={`px-4 py-2 text-xs font-medium rounded-lg border capitalize cursor-pointer ${
                    config.density === d
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                      : 'bg-slate-950 text-slate-300 border-slate-800'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>

            <label className="flex items-center justify-between gap-4 text-xs text-slate-200 cursor-pointer pt-2">
              <span>Show Daily Quote Card</span>
              <input
                type="checkbox"
                checked={config.showQuote}
                onChange={(e) => update({ showQuote: e.target.checked })}
                className="accent-sky-400 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between gap-4 text-xs text-slate-200 cursor-pointer">
              <span>Show Smart Recommendations</span>
              <input
                type="checkbox"
                checked={config.showSmartRecommendations}
                onChange={(e) => update({ showSmartRecommendations: e.target.checked })}
                className="accent-sky-400 w-4 h-4"
              />
            </label>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
