import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Heart, Palette } from 'lucide-react';
import {
  DEFAULT_SHARED_ANIMATION_SETTINGS,
  loadSharedAnimationSettings,
  type SharedAnimationSettings,
} from '../utils/animationTagRegistry';
import {
  DEFAULT_NAME_ANIMATION_CONFIG,
  loadNameAnimationConfig,
  type NameAnimationConfig,
} from '../utils/decryptText';
import {
  DEFAULT_OPERATOR_VIDEO_SETTINGS,
  loadOperatorVideoSettings,
  type OperatorVideoSettings,
} from '../utils/videoBannerEngine';
import {
  DEFAULT_CUSTOM_BANNER_WALLPAPER,
  WALLPAPER_HUD_VIGNETTE,
  hydrateCustomBannerWallpaper,
  loadCustomBannerWallpaperSync,
  type CustomBannerWallpaperConfig,
} from '../utils/wallpaperEngine';
import type { QuoteTypographyStyle } from '../utils/v4Experience';
import { AnimatedOperatorIdentity } from './AnimatedOperatorIdentity';

interface HolographicBossHeaderProps {
  dateFormatted: string;
  timeFormatted: string;
  periodLabel: string;
  operatorTitle: string;
  operatorName: string;
  showGreetingTime: boolean;
  showQuote: boolean;
  quoteId: string;
  quoteText: string;
  quoteStyle: QuoteTypographyStyle;
  isQuoteLiked: boolean;
  heartFlash: { key: number; liked: boolean } | null;
  animationsEnabled: boolean;
  docHidden: boolean;
  retriggerKey?: number;
  wallpaperConfig?: CustomBannerWallpaperConfig;
  nameAnimationConfig?: NameAnimationConfig;
  sharedAnimationSettings?: SharedAnimationSettings;
  videoSettings?: OperatorVideoSettings;
  videoObjectUrl?: string | null;
  videoPlaybackCommand?: { state: 'playing' | 'paused'; replayKey: number };
  onQuoteTap: () => void;
  onQuoteKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onOpenHomeStudio?: () => void;
}

interface Star {
  x: number;
  y: number;
  r: number;
  alpha: number;
  speed: number;
  twinkleOffset: number;
}

interface Building {
  xRatio: number;
  wRatio: number;
  hRatio: number;
  spire: boolean;
  accent: string;
  windowSeed: number;
}

function buildSkyline(): Building[] {
  const towers: Building[] = [];
  let cursor = -0.02;
  let idx = 0;
  const accents = ['#00f0ff', '#0070f3', '#a855f7', '#38bdf8'];
  while (cursor < 1.02) {
    const wRatio = 0.022 + ((idx * 17) % 13) * 0.0028;
    const distCenter = Math.abs(cursor + wRatio / 2 - 0.5);
    const heightBoost = distCenter > 0.16 && distCenter < 0.36 ? 0.14 : distCenter < 0.14 ? 0.06 : 0.08;
    const hRatio = 0.12 + ((idx * 29) % 11) * 0.017 + heightBoost;
    towers.push({
      xRatio: cursor,
      wRatio,
      hRatio,
      spire: (idx * 7) % 5 === 0,
      accent: accents[idx % accents.length],
      windowSeed: idx * 31 + 7,
    });
    cursor += wRatio + 0.0025;
    idx += 1;
  }
  return towers;
}

const SKYLINE_BUILDINGS = buildSkyline();

function buildStars(count = 72): Star[] {
  const list: Star[] = [];
  for (let i = 0; i < count; i += 1) {
    list.push({
      x: ((i * 73 + 19) % 1000) / 1000,
      y: ((i * 41 + 11) % 620) / 1000,
      r: 0.6 + (i % 3) * 0.45,
      alpha: 0.25 + ((i * 17) % 60) / 100,
      speed: 0.4 + (i % 5) * 0.18,
      twinkleOffset: (i * 0.9) % (Math.PI * 2),
    });
  }
  return list;
}

const STAR_FIELD = buildStars(76);

export function HolographicBossHeader({
  dateFormatted,
  timeFormatted,
  periodLabel,
  operatorTitle,
  operatorName,
  showGreetingTime,
  showQuote,
  quoteId,
  quoteText,
  quoteStyle,
  isQuoteLiked,
  heartFlash,
  animationsEnabled,
  docHidden,
  retriggerKey = 0,
  wallpaperConfig,
  nameAnimationConfig,
  sharedAnimationSettings,
  videoSettings,
  videoObjectUrl = null,
  videoPlaybackCommand,
  onQuoteTap,
  onQuoteKeyDown,
  onOpenHomeStudio,
}: HolographicBossHeaderProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bannerVideoRef = useRef<HTMLVideoElement | null>(null);
  const [bannerVideoEl, setBannerVideoEl] = useState<HTMLVideoElement | null>(null);
  const handleBannerVideoRef = useCallback((node: HTMLVideoElement | null) => {
    bannerVideoRef.current = node;
    setBannerVideoEl(node);
  }, []);

  const fullOperatorLabel = useMemo(() => {
    const t = operatorTitle.trim();
    const n = operatorName.trim() || 'Nitinjay Pratap';
    return t ? `${t} ${n}` : n;
  }, [operatorTitle, operatorName]);

  const [localWallpaper, setLocalWallpaper] = useState<CustomBannerWallpaperConfig>(() =>
    wallpaperConfig ?? loadCustomBannerWallpaperSync(),
  );
  const [localNameAnim, setLocalNameAnim] = useState<NameAnimationConfig>(() =>
    nameAnimationConfig ?? loadNameAnimationConfig(),
  );
  const [localSharedAnim, setLocalSharedAnim] = useState<SharedAnimationSettings>(() =>
    sharedAnimationSettings ?? loadSharedAnimationSettings(),
  );
  const [localVideoSettings, setLocalVideoSettings] = useState<OperatorVideoSettings>(() =>
    videoSettings ?? loadOperatorVideoSettings(),
  );
  const [imgError, setImgError] = useState(false);
  const [videoError, setVideoError] = useState(false);

  useEffect(() => {
    if (wallpaperConfig) {
      setLocalWallpaper(wallpaperConfig);
      setImgError(false);
    }
  }, [wallpaperConfig]);

  useEffect(() => {
    if (nameAnimationConfig) setLocalNameAnim(nameAnimationConfig);
  }, [nameAnimationConfig]);

  useEffect(() => {
    if (sharedAnimationSettings) setLocalSharedAnim(sharedAnimationSettings);
  }, [sharedAnimationSettings]);

  useEffect(() => {
    if (videoSettings) setLocalVideoSettings(videoSettings);
  }, [videoSettings]);

  useEffect(() => {
    setVideoError(false);
  }, [videoObjectUrl]);

  useEffect(() => {
    if (wallpaperConfig) return;
    let active = true;
    void hydrateCustomBannerWallpaper().then((hydrated) => {
      if (active) setLocalWallpaper(hydrated);
    });
    const onWallpaperChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<CustomBannerWallpaperConfig>).detail;
      setLocalWallpaper(detail ?? loadCustomBannerWallpaperSync());
      setImgError(false);
    };
    window.addEventListener('jarvis-wallpaper-changed', onWallpaperChanged);
    return () => {
      active = false;
      window.removeEventListener('jarvis-wallpaper-changed', onWallpaperChanged);
    };
  }, [wallpaperConfig]);

  useEffect(() => {
    if (nameAnimationConfig) return;
    const onAnimChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<NameAnimationConfig>).detail;
      setLocalNameAnim(detail ?? loadNameAnimationConfig());
    };
    window.addEventListener('jarvis-name-animation-changed', onAnimChanged);
    return () => window.removeEventListener('jarvis-name-animation-changed', onAnimChanged);
  }, [nameAnimationConfig]);

  useEffect(() => {
    if (sharedAnimationSettings) return;
    const onTagChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<SharedAnimationSettings>).detail;
      setLocalSharedAnim(detail ?? loadSharedAnimationSettings());
    };
    window.addEventListener('jarvis-animation-tag-changed', onTagChanged);
    return () => window.removeEventListener('jarvis-animation-tag-changed', onTagChanged);
  }, [sharedAnimationSettings]);

  const activeWallpaper = wallpaperConfig ?? localWallpaper ?? DEFAULT_CUSTOM_BANNER_WALLPAPER;
  const activeAnimConfig = nameAnimationConfig ?? localNameAnim ?? DEFAULT_NAME_ANIMATION_CONFIG;
  const activeSharedAnim =
    sharedAnimationSettings ?? localSharedAnim ?? DEFAULT_SHARED_ANIMATION_SETTINGS;
  const activeVideoCfg = videoSettings ?? localVideoSettings ?? DEFAULT_OPERATOR_VIDEO_SETTINGS;

  const hasActiveVideo = Boolean(
    activeVideoCfg.enabled && activeVideoCfg.hasStoredVideo && videoObjectUrl && !videoError,
  );
  const renderBannerBgVideo = hasActiveVideo && activeVideoCfg.mode === 'banner_bg';
  const renderNameTextureVideo = hasActiveVideo && activeVideoCfg.mode === 'name_texture';

  // Sync Play / Pause / Replay commands to the active banner/texture <video> element
  useEffect(() => {
    const el = bannerVideoRef.current;
    if (!el || !hasActiveVideo) return;
    if (videoPlaybackCommand?.state === 'paused') {
      el.pause();
    } else {
      void el.play().catch(() => undefined);
    }
  }, [hasActiveVideo, videoPlaybackCommand?.state]);

  useEffect(() => {
    const el = bannerVideoRef.current;
    if (!el || !hasActiveVideo || !videoPlaybackCommand?.replayKey) return;
    el.currentTime = 0;
    void el.play().catch(() => undefined);
  }, [hasActiveVideo, videoPlaybackCommand?.replayKey]);

  const hasCustomImage =
    activeWallpaper.sourceType !== 'default' && Boolean(activeWallpaper.imageUrl) && !imgError;
  const renderHeaderImage = !renderBannerBgVideo && hasCustomImage && activeWallpaper.scope === 'header';
  const renderTransparentForFullscreen =
    !renderBannerBgVideo && hasCustomImage && activeWallpaper.scope === 'fullscreen';
  const showCosmicEarthCanvas = !renderBannerBgVideo && !hasCustomImage;

  // 60fps HTML5 Canvas: Deep Space + Earth Horizon Glow + Neon City Skyline + Starfield
  useEffect(() => {
    if (!showCosmicEarthCanvas) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const shouldAnimate = animationsEnabled && !docHidden && !reduced;

    let width = 0;
    let height = 0;
    let rafId = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    const drawScene = (timeMs: number) => {
      const t = timeMs * 0.001;
      ctx.clearRect(0, 0, width, height);

      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#020612');
      bg.addColorStop(0.55, '#030b1e');
      bg.addColorStop(1, '#040e27');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      for (let i = 0; i < STAR_FIELD.length; i += 1) {
        const s = STAR_FIELD[i];
        const px = s.x * width;
        const py = s.y * height;
        const twinkle = shouldAnimate
          ? 0.45 + 0.55 * Math.sin(t * s.speed * 2 + s.twinkleOffset)
          : 0.8;
        ctx.fillStyle = `rgba(186, 230, 253, ${(s.alpha * twinkle).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (shouldAnimate) {
        const cycle = (t * 0.18) % 1;
        if (cycle < 0.18) {
          const p = cycle / 0.18;
          const sx = width * (0.12 + p * 0.24);
          const sy = height * (0.18 + p * 0.14);
          const sg = ctx.createLinearGradient(sx, sy, sx - 52, sy - 26);
          sg.addColorStop(0, 'rgba(0, 240, 255, 0.92)');
          sg.addColorStop(1, 'rgba(0, 240, 255, 0)');
          ctx.strokeStyle = sg;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx - 52, sy - 26);
          ctx.stroke();
        }
      }

      const earthRadius = Math.max(width * 0.72, 420);
      const earthCenterX = width * 0.5;
      const earthCenterY = height * 0.2 + earthRadius;

      const halo = ctx.createRadialGradient(
        earthCenterX,
        earthCenterY,
        earthRadius - 14,
        earthCenterX,
        earthCenterY,
        earthRadius + 78,
      );
      halo.addColorStop(0, 'rgba(0, 240, 255, 0.34)');
      halo.addColorStop(0.28, 'rgba(0, 112, 243, 0.26)');
      halo.addColorStop(0.68, 'rgba(168, 85, 247, 0.08)');
      halo.addColorStop(1, 'rgba(3, 7, 18, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(earthCenterX, earthCenterY, earthRadius + 78, Math.PI, Math.PI * 2);
      ctx.fill();

      const planet = ctx.createLinearGradient(0, height * 0.15, 0, height);
      planet.addColorStop(0, 'rgba(11, 32, 74, 0.85)');
      planet.addColorStop(0.42, 'rgba(4, 14, 38, 0.94)');
      planet.addColorStop(1, 'rgba(3, 7, 18, 0.98)');
      ctx.fillStyle = planet;
      ctx.beginPath();
      ctx.arc(earthCenterX, earthCenterY, earthRadius, Math.PI, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.65)';
      ctx.lineWidth = 2;
      ctx.shadowColor = '#00f0ff';
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.arc(earthCenterX, earthCenterY, earthRadius, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
      ctx.restore();

      const horizonY = height * 0.82;
      const horizonGlow = ctx.createRadialGradient(
        width * 0.5,
        horizonY,
        12,
        width * 0.5,
        horizonY,
        width * 0.62,
      );
      horizonGlow.addColorStop(0, 'rgba(0, 240, 255, 0.25)');
      horizonGlow.addColorStop(0.35, 'rgba(0, 112, 243, 0.18)');
      horizonGlow.addColorStop(0.7, 'rgba(168, 85, 247, 0.11)');
      horizonGlow.addColorStop(1, 'rgba(3, 7, 18, 0)');
      ctx.fillStyle = horizonGlow;
      ctx.fillRect(0, horizonY - 90, width, 160);

      for (let i = 0; i < SKYLINE_BUILDINGS.length; i += 1) {
        const b = SKYLINE_BUILDINGS[i];
        const bx = b.xRatio * width;
        const bw = b.wRatio * width;
        const bh = b.hRatio * height * 0.82;
        const by = horizonY - bh;

        const bGrad = ctx.createLinearGradient(0, by, 0, horizonY);
        bGrad.addColorStop(0, 'rgba(10, 26, 62, 0.94)');
        bGrad.addColorStop(1, 'rgba(3, 8, 22, 0.98)');
        ctx.fillStyle = bGrad;
        ctx.fillRect(bx, by, bw, bh + (height - horizonY));

        ctx.fillStyle = `${b.accent}88`;
        ctx.fillRect(bx, by, bw, 1.2);

        if (b.spire) {
          const sx = bx + bw * 0.5;
          ctx.fillStyle = 'rgba(0, 240, 255, 0.55)';
          ctx.fillRect(sx - 0.6, by - 14, 1.2, 14);
          const blink = shouldAnimate ? 0.45 + 0.55 * Math.sin(t * 2.4 + i) : 0.8;
          ctx.fillStyle = `rgba(0, 240, 255, ${blink.toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(sx, by - 15, 1.6, 0, Math.PI * 2);
          ctx.fill();
        }

        const cols = Math.max(2, Math.floor(bw / 6));
        const rows = Math.max(3, Math.floor(bh / 8));
        for (let r = 1; r < rows; r += 2) {
          for (let c = 0; c < cols; c += 1) {
            const hash = (b.windowSeed + r * 17 + c * 11) % 7;
            if (hash > 2) continue;
            const winAlpha = hash === 0 ? 0.52 : 0.28;
            ctx.fillStyle =
              hash === 0
                ? 'rgba(0, 240, 255, ' + winAlpha + ')'
                : hash === 1
                  ? 'rgba(168, 85, 247, ' + winAlpha + ')'
                  : 'rgba(255, 215, 0, 0.24)';
            ctx.fillRect(bx + 2 + c * 5, by + r * 7, 2.2, 2.6);
          }
        }
      }

      const floor = ctx.createLinearGradient(0, horizonY - 4, 0, height);
      floor.addColorStop(0, 'rgba(0, 240, 255, 0.16)');
      floor.addColorStop(0.18, 'rgba(3, 10, 28, 0.84)');
      floor.addColorStop(1, 'rgba(3, 7, 18, 0.96)');
      ctx.fillStyle = floor;
      ctx.fillRect(0, horizonY - 2, width, height - horizonY + 4);

      const beam = ctx.createLinearGradient(width * 0.18, 0, width * 0.82, 0);
      beam.addColorStop(0, 'rgba(0, 240, 255, 0)');
      beam.addColorStop(0.5, 'rgba(0, 240, 255, 0.8)');
      beam.addColorStop(1, 'rgba(0, 240, 255, 0)');
      ctx.fillStyle = beam;
      ctx.fillRect(width * 0.18, horizonY - 1, width * 0.64, 1.5);
    };

    const renderLoop = (now: number) => {
      drawScene(now);
      if (shouldAnimate) {
        rafId = window.requestAnimationFrame(renderLoop);
      }
    };

    drawScene(performance.now());
    if (shouldAnimate) {
      rafId = window.requestAnimationFrame(renderLoop);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [animationsEnabled, docHidden, showCosmicEarthCanvas]);

  return (
    <section
      data-testid="smart-greeting-card"
      data-operator-label={fullOperatorLabel}
      data-wallpaper-mode={
        renderBannerBgVideo ? 'video' : hasCustomImage ? activeWallpaper.sourceType : 'default'
      }
      data-wallpaper-scope={activeWallpaper.scope}
      data-video-mode={hasActiveVideo ? activeVideoCfg.mode : 'none'}
      className={`relative lg:col-span-12 rounded-3xl overflow-hidden ${
        renderTransparentForFullscreen
          ? 'bg-[#030712]/35 border border-[#00f0ff]/35 backdrop-blur-md shadow-[0_22px_60px_rgba(2,6,23,0.62)]'
          : 'greeting-card-surface'
      }`}
    >
      {/* Layer A: Default 60fps Cosmic Earth + Neon City Skyline Canvas */}
      {showCosmicEarthCanvas && (
        <canvas
          ref={canvasRef}
          data-testid="cosmic-earth-canvas"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full"
        />
      )}

      {/* Layer B: Custom Uploaded / URL Header Wallpaper + Glassmorphic HUD Vignette */}
      {renderHeaderImage && (
        <>
          <img
            src={activeWallpaper.imageUrl}
            alt="Custom header backdrop"
            data-testid="header-custom-wallpaper-img"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="pointer-events-none absolute inset-0 w-full h-full object-cover scale-105 transition-[opacity,filter] duration-300"
            style={{
              opacity: activeWallpaper.opacity / 100,
              filter: activeWallpaper.blurPx > 0 ? `blur(${activeWallpaper.blurPx}px)` : undefined,
            }}
          />
          <div
            aria-hidden="true"
            data-testid="header-wallpaper-vignette"
            className="pointer-events-none absolute inset-0"
            style={{ background: WALLPAPER_HUD_VIGNETTE }}
          />
        </>
      )}

      {/* Layer C: Uploaded MP4/WebM Video (Banner Background OR offscreen frame source for Name Video Texture) */}
      {hasActiveVideo && videoObjectUrl && (
        <>
          <video
            ref={handleBannerVideoRef}
            src={videoObjectUrl}
            data-testid={renderBannerBgVideo ? 'banner-background-video' : 'name-texture-source-video'}
            muted
            loop
            playsInline
            autoPlay
            onError={() => setVideoError(true)}
            aria-hidden="true"
            className={
              renderBannerBgVideo
                ? `pointer-events-none absolute inset-0 w-full h-full ${
                    activeVideoCfg.fit === 'contain' ? 'object-contain bg-[#020612]' : 'object-cover'
                  } transition-[opacity,filter] duration-300`
                : 'pointer-events-none absolute top-0 left-0 w-4 h-4 opacity-[0.01]'
            }
            style={
              renderBannerBgVideo
                ? {
                    opacity: activeVideoCfg.opacity / 100,
                    filter: activeVideoCfg.blurPx > 0 ? `blur(${activeVideoCfg.blurPx}px)` : undefined,
                  }
                : undefined
            }
          />
          {renderBannerBgVideo && (
            <div
              aria-hidden="true"
              data-testid="banner-video-dark-overlay"
              className="pointer-events-none absolute inset-0"
              style={{
                background: `linear-gradient(to bottom, rgba(3,7,18,${(
                  activeVideoCfg.darkOverlayOpacity / 100 * 0.72
                ).toFixed(2)}), rgba(3,7,18,${(activeVideoCfg.darkOverlayOpacity / 100).toFixed(2)}))`,
              }}
            />
          )}
        </>
      )}

      {/* Subtle Sci-Fi HUD Corner Brackets */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-2.5 left-2.5 w-6 h-6 border-t-2 border-l-2 border-[#00f0ff]/75 rounded-tl-lg"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-2.5 right-2.5 w-6 h-6 border-t-2 border-r-2 border-[#00f0ff]/75 rounded-tr-lg"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2.5 left-2.5 w-6 h-6 border-b-2 border-l-2 border-[#00f0ff]/65 rounded-bl-lg"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2.5 right-2.5 w-6 h-6 border-b-2 border-r-2 border-[#00f0ff]/65 rounded-br-lg"
      />

      {/* Foreground Cinematic Content */}
      <div className="relative z-10 px-4 sm:px-8 py-6 sm:py-8 flex flex-col items-center text-center gap-4">
        {showGreetingTime && (
          <div className="w-full flex items-center justify-between gap-2 text-[11px] sm:text-xs font-mono tabular-nums text-cyan-200/90">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#060f26]/75 border border-[#00f0ff]/25 backdrop-blur-md">
              <span
                className="w-1.5 h-1.5 rounded-full bg-[#00f0ff] shadow-[0_0_8px_#00f0ff]"
                aria-hidden="true"
              />
              {dateFormatted} · {timeFormatted}
            </span>
            <span className="hidden sm:inline text-cyan-300/75 tracking-widest uppercase text-[10px]">
              JARVIS OS
            </span>
          </div>
        )}

        {/* Dynamic Crown + Animated Operator Identity (with optional Name Video Texture) */}
        <div className="mt-1 w-full flex justify-center">
          <AnimatedOperatorIdentity
            operatorTitle={operatorTitle}
            operatorName={operatorName}
            sharedAnimation={activeSharedAnim}
            crownStyle={activeAnimConfig.crownStyle}
            animationsEnabled={animationsEnabled}
            replayTrigger={retriggerKey}
            periodLabel={periodLabel}
            videoElement={renderNameTextureVideo ? bannerVideoEl : null}
            videoTextureActive={renderNameTextureVideo}
            showHorizonFlare
          />
        </div>

        {/* Home Studio Button ONLY (Voice Persona Shortcut Removed as Requested) */}
        {onOpenHomeStudio && (
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              data-testid="open-home-studio-btn"
              onClick={onOpenHomeStudio}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-100 bg-[#07122b]/82 hover:bg-[#0d1e42]/92 border border-[#00f0ff]/35 hover:border-[#a855f7]/75 rounded-full cursor-pointer min-h-[40px] whitespace-nowrap transition-all shadow-[0_0_18px_rgba(168,85,247,0.18)] hover:shadow-[0_0_22px_rgba(0,240,255,0.3)] backdrop-blur-md"
            >
              <Palette className="w-3.5 h-3.5 text-[#00f0ff]" aria-hidden="true" />
              <span>Home Studio</span>
            </button>
          </div>
        )}

        {/* Embedded Daily Quote (Unchanged) */}
        {showQuote && (
          <div
            data-testid="daily-quote-area"
            data-quote-id={quoteId}
            data-quote-liked={isQuoteLiked ? 'true' : 'false'}
            data-quote-font={quoteStyle.id}
            onClick={onQuoteTap}
            onKeyDown={onQuoteKeyDown}
            role="button"
            tabIndex={0}
            aria-label="Daily Quote. Double tap to like or unlike."
            className="relative w-full max-w-2xl mt-1 px-5 py-3.5 rounded-2xl bg-[#050d22]/78 border border-[#00f0ff]/30 backdrop-blur-md select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00f0ff]/70 shadow-[inset_0_0_20px_rgba(0,112,243,0.14)]"
          >
            <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#00f0ff]/80 mb-1">
              Daily Quote
            </p>
            <p
              className={`text-sm sm:text-base text-slate-100/95 ${quoteStyle.className}`}
              style={{ fontFamily: quoteStyle.fontFamily }}
            >
              &ldquo;{quoteText}&rdquo;
            </p>

            {heartFlash && (
              <span
                key={heartFlash.key}
                data-testid="quote-heart-flash"
                aria-hidden="true"
                className="pointer-events-none absolute right-3 top-2.5 flex items-center justify-center animate-heart-pop"
              >
                <Heart
                  className={`w-6 h-6 ${heartFlash.liked ? 'text-rose-400' : 'text-slate-400'}`}
                  fill={heartFlash.liked ? 'currentColor' : 'none'}
                />
              </span>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
