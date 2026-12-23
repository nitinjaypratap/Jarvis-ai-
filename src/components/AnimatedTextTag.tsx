import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  resolveTagColors,
  type AnimationTargetId,
  type SharedAnimationSettings,
} from '../utils/animationTagRegistry';
import { computeNameAnimationFrame } from '../utils/decryptText';
import { supportsNameVideoTexture } from '../utils/videoBannerEngine';
import { drawGifEffectCanvas, isGifCanvasTag } from './gifEffectCanvas';

interface AnimatedTextTagProps {
  text: string;
  target: AnimationTargetId;
  settings: SharedAnimationSettings;
  replayKey?: number;
  className?: string;
  style?: React.CSSProperties;
  showCursor?: boolean;
  videoElement?: HTMLVideoElement | null;
  videoTextureActive?: boolean;
  onClick?: () => void;
  testId?: string;
}

interface TrailParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  radius: number;
  color: string;
}

export function AnimatedTextTag({
  text,
  target,
  settings,
  replayKey = 0,
  className = '',
  style,
  showCursor = false,
  videoElement = null,
  videoTextureActive = false,
  onClick,
  testId,
}: AnimatedTextTagProps) {
  const uid = useId().replace(/:/g, '');
  const particleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoTextCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const gifCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLSpanElement | null>(null);

  const [prefersReduced, setPrefersReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReduced(mq.matches);
    const onChange = () => setPrefersReduced(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const isTargetEnabled =
    settings.animationsEnabled &&
    !prefersReduced &&
    (target === 'header_wordmark'
      ? settings.animateHeaderWordmark
      : settings.animateOperatorName);

  const colors = useMemo(() => resolveTagColors(settings), [settings]);
  const intensityFactor = Math.max(0.1, settings.animationIntensity / 100);
  const glowPx = Math.round((settings.glowIntensity / 100) * (target === 'header_wordmark' ? 16 : 26));

  // Frame state for canvas/rAF reveal styles (holographic-scramble, golden-typewriter, cyber-glitch)
  const [frame, setFrame] = useState(() => ({
    text,
    resolvedCount: text.length,
    done: true,
    glitchOffsetPx: 0,
  }));

  useEffect(() => {
    if (!isTargetEnabled) {
      setFrame({ text, resolvedCount: text.length, done: true, glitchOffsetPx: 0 });
      return;
    }

    const isRevealTag =
      settings.tagId === 'holographic-scramble' ||
      settings.tagId === 'golden-typewriter' ||
      settings.tagId === 'cyber-glitch';

    if (!isRevealTag) {
      setFrame({ text, resolvedCount: text.length, done: true, glitchOffsetPx: 0 });
      return;
    }

    const mappedStyle =
      settings.tagId === 'golden-typewriter'
        ? 'golden_typewriter'
        : settings.tagId === 'cyber-glitch'
          ? 'cyberpunk_glitch'
          : 'hacker_scramble';

    const baseMsPerChar = settings.tagId === 'cyber-glitch' ? 55 : 68;
    const stepMs = baseMsPerChar / Math.max(0.5, settings.speedMultiplier);
    const totalDurationMs = Math.max(240, Math.max(1, text.length) * stepMs);
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / totalDurationMs);
      const seed = Math.floor(elapsed / Math.max(16, Math.round(stepMs * 0.72)));
      const next = computeNameAnimationFrame(text, mappedStyle, progress, seed);
      setFrame({
        ...next,
        glitchOffsetPx: Math.round(next.glitchOffsetPx * intensityFactor),
      });
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    text,
    isTargetEnabled,
    settings.tagId,
    settings.speedMultiplier,
    intensityFactor,
    replayKey,
  ]);

  // Particle-trail HTML5 Canvas overlay
  useEffect(() => {
    if (!isTargetEnabled || settings.tagId !== 'particle-trail') return;
    const canvas = particleCanvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 120;
    let height = 36;
    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(40, Math.round(rect.width + 24));
      height = Math.max(24, Math.round(rect.height + 16));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const particles: TrailParticle[] = [];
    const maxParticles = Math.max(4, Math.round(14 * intensityFactor));
    const palette = [colors.c1, colors.c2, colors.c3];
    let rafId = 0;
    let lastTime = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      ctx.clearRect(0, 0, width, height);

      if (particles.length < maxParticles && Math.random() < 0.35 * settings.speedMultiplier) {
        particles.push({
          x: Math.random() * width,
          y: height * (0.25 + Math.random() * 0.5),
          vx: (Math.random() - 0.3) * 26 * settings.speedMultiplier,
          vy: (Math.random() - 0.5) * 14 * settings.speedMultiplier,
          life: 0,
          maxLife: 0.75 + Math.random() * 0.7,
          radius: (target === 'header_wordmark' ? 1.2 : 1.7) + Math.random() * 1.4,
          color: palette[Math.floor(Math.random() * palette.length)],
        });
      }

      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const p = particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const alpha = Math.sin((p.life / p.maxLife) * Math.PI) * 0.88;
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    isTargetEnabled,
    settings.tagId,
    settings.speedMultiplier,
    intensityFactor,
    colors.c1,
    colors.c2,
    colors.c3,
    target,
    text,
  ]);

  // Name Video Texture Canvas Renderer (Mode B)
  const canRenderVideoTexture = Boolean(
    videoTextureActive && videoElement && supportsNameVideoTexture(),
  );
  const [videoFramesReady, setVideoFramesReady] = useState(false);

  const useGifCanvas =
    isTargetEnabled && !canRenderVideoTexture && isGifCanvasTag(settings.tagId);

  // GIF-matched 60fps Canvas renderer (Fixed Header Comet Plasma + 4 GIF Name Effects)
  useEffect(() => {
    if (!useGifCanvas) return;
    const canvas = gifCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = target === 'header_wordmark' ? 136 : 360;
    let height = target === 'header_wordmark' ? 34 : 60;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const measureAndResize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (target === 'header_wordmark') {
        const isNarrow = typeof window !== 'undefined' && window.innerWidth < 640;
        width = isNarrow ? 114 : 136;
        height = isNarrow ? 32 : 34;
      } else {
        const host = canvas.parentElement?.parentElement || canvas.parentElement;
        const availW = host?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth - 48 : 360);
        width = Math.min(680, Math.max(240, availW - 8));
        const likelyTwoLines = width < 380 && text.trim().length > 17;
        height = likelyTwoLines ? 74 : width < 420 ? 58 : 66;
      }
      const pxW = Math.round(width * dpr);
      const pxH = Math.round(height * dpr);
      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW;
        canvas.height = pxH;
        canvas.style.width = `${width}px`;
        canvas.style.maxWidth = '100%';
        canvas.style.height = `${height}px`;
      }
    };

    let resizeRafId = 0;
    const scheduleMeasureAndResize = () => {
      if (resizeRafId) return;
      resizeRafId = window.requestAnimationFrame(() => {
        resizeRafId = 0;
        measureAndResize();
      });
    };

    measureAndResize();
    const hostEl = canvas.parentElement?.parentElement || canvas.parentElement;
    const ro =
      typeof ResizeObserver !== 'undefined' && hostEl
        ? new ResizeObserver(scheduleMeasureAndResize)
        : null;
    if (ro && hostEl) ro.observe(hostEl);
    window.addEventListener('resize', scheduleMeasureAndResize);

    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawGifEffectCanvas(settings.tagId, {
        ctx,
        width,
        height,
        text,
        elapsedMs: Math.max(0, now - startTime),
        speedMultiplier: settings.speedMultiplier,
        glowIntensity: settings.glowIntensity,
        animationIntensity: settings.animationIntensity,
        colors,
      });
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      if (resizeRafId) window.cancelAnimationFrame(resizeRafId);
      ro?.disconnect();
      window.removeEventListener('resize', scheduleMeasureAndResize);
    };
  }, [
    useGifCanvas,
    target,
    text,
    settings.tagId,
    settings.speedMultiplier,
    settings.glowIntensity,
    settings.animationIntensity,
    colors,
    replayKey,
  ]);

  useEffect(() => {
    if (!canRenderVideoTexture || !videoElement) {
      setVideoFramesReady(false);
      return;
    }

    const canvas = videoTextCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let readyReported = false;
    let lastDrawMs = 0;

    const drawFrame = (now: number) => {
      const hasFrame = videoElement.readyState >= 2 && videoElement.videoWidth > 0;
      if (hasFrame && (!readyReported || now - lastDrawMs >= 32)) {
        lastDrawMs = now;
        if (!readyReported) {
          readyReported = true;
          setVideoFramesReady(true);
        }
        const parentW = canvas.parentElement?.clientWidth || 320;
        const fontSize = Math.max(24, Math.min(54, Math.round(parentW / Math.max(7, text.length * 0.62))));
        const width = Math.max(200, Math.min(760, Math.round(text.length * fontSize * 0.66 + 32)));
        const height = Math.round(fontSize * 1.48);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
          canvas.width = Math.round(width * dpr);
          canvas.height = Math.round(height * dpr);
          canvas.style.width = `${width}px`;
          canvas.style.maxWidth = '100%';
          canvas.style.height = `${height}px`;
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);

        // 1. Mask glyphs
        ctx.globalCompositeOperation = 'source-over';
        ctx.font = `800 ${fontSize}px 'Plus Jakarta Sans', system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(text, width / 2, height / 2, width - 12);

        // 2. Clip moving video frames inside typed glyphs
        ctx.globalCompositeOperation = 'source-in';
        const vw = videoElement.videoWidth;
        const vh = videoElement.videoHeight;
        const scale = Math.max(width / vw, height / vh);
        const dw = vw * scale;
        const dh = vh * scale;
        ctx.drawImage(videoElement, (width - dw) / 2, (height - dh) / 2, dw, dh);

        // 3. Soft outline behind glyphs so dark footage stays crisp
        ctx.globalCompositeOperation = 'destination-over';
        ctx.strokeStyle = colors.glow;
        ctx.lineWidth = 2.2;
        ctx.shadowColor = colors.glow;
        ctx.shadowBlur = Math.max(6, glowPx * 0.65);
        ctx.strokeText(text, width / 2, height / 2, width - 12);
        ctx.shadowBlur = 0;
      }

      rafId = window.requestAnimationFrame(drawFrame);
    };

    rafId = window.requestAnimationFrame(drawFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [canRenderVideoTexture, videoElement, text, colors.glow, glowPx]);

  const cssVars = {
    '--tag-c1': colors.c1,
    '--tag-c2': colors.c2,
    '--tag-c3': colors.c3,
    '--tag-glow': colors.glow,
    '--tag-speed': String(settings.speedMultiplier),
    '--tag-intensity': String(intensityFactor),
    ...style,
  } as React.CSSProperties;

  const filterId = `liquid-${uid}`;

  // Static fallback when disabled or reduced motion
  if (!isTargetEnabled) {
    if (canRenderVideoTexture) {
      return (
        <span
          ref={containerRef}
          data-testid={testId}
          data-animation-tag="static"
          data-video-texture="true"
          onClick={onClick}
          className={`relative inline-flex items-center justify-center ${className}`}
          style={cssVars}
        >
          <canvas
            ref={videoTextCanvasRef}
            data-testid="name-video-texture-canvas"
            className="block max-w-full"
          />
          {!videoFramesReady && (
            <span className="tag-gradient-text" style={{ color: colors.c1 }}>
              {text}
            </span>
          )}
          <span className="sr-only">{text}</span>
        </span>
      );
    }

    return (
      <span
        ref={containerRef}
        data-testid={testId}
        data-animation-tag="static"
        onClick={onClick}
        className={`inline-flex items-center ${className}`}
        style={{
          ...cssVars,
          color: colors.c1,
          textShadow: glowPx > 0 ? `0 0 ${Math.round(glowPx * 0.5)}px ${colors.glow}66` : undefined,
        }}
      >
        {text}
      </span>
    );
  }

  // Video Texture override for operator name when active
  if (canRenderVideoTexture) {
    return (
      <span
        ref={containerRef}
        data-testid={testId}
        data-animation-tag={settings.tagId}
        data-video-texture="true"
        onClick={onClick}
        className={`relative inline-flex items-center justify-center ${className}`}
        style={cssVars}
      >
        <canvas
          ref={videoTextCanvasRef}
          data-testid="name-video-texture-canvas"
          className="block max-w-full"
        />
        {!videoFramesReady && (
          <span className="tag-gradient-text tag-anim-neon-plasma">{text}</span>
        )}
        <span className="sr-only">{text}</span>
      </span>
    );
  }

  // GIF-matched Canvas animations (Fixed Header GIF + 4 Operator Name GIF effects)
  if (useGifCanvas) {
    return (
      <span
        ref={containerRef}
        data-testid={testId}
        data-animation-tag={settings.tagId}
        data-color-preset={settings.colorPresetId}
        onClick={onClick}
        className={`relative inline-flex items-center justify-center max-w-full ${className}`}
        style={cssVars}
      >
        <canvas
          ref={gifCanvasRef}
          data-testid={target === 'header_wordmark' ? 'header-gif-canvas' : 'operator-gif-canvas'}
          aria-hidden="true"
          className="block max-w-full"
        />
        <span className="sr-only">{text}</span>
      </span>
    );
  }

  const dropShadowFilter =
    glowPx > 0 ? `drop-shadow(0 0 ${glowPx}px ${colors.glow}88)` : undefined;

  const isPulseWave = settings.tagId === 'pulse-wave';
  const isGlitching = settings.tagId === 'cyber-glitch' && !frame.done;
  const isLiquidChrome = settings.tagId === 'liquid-chrome';
  const isParticleTrail = settings.tagId === 'particle-trail';

  const tagClass =
    settings.tagId === 'aurora-flow'
      ? 'tag-gradient-text tag-anim-aurora-flow'
      : settings.tagId === 'liquid-chrome'
        ? 'tag-gradient-text tag-anim-liquid-chrome'
        : settings.tagId === 'cyber-glitch'
          ? 'text-slate-100'
          : 'tag-gradient-text tag-anim-neon-plasma';

  return (
    <span
      ref={containerRef}
      data-testid={testId}
      data-animation-tag={settings.tagId}
      data-color-preset={settings.colorPresetId}
      onClick={onClick}
      className={`relative inline-flex items-center justify-center ${
        isGlitching ? 'animate-cyberpunk-glitch' : ''
      } ${className}`}
      style={{
        ...cssVars,
        transform: frame.glitchOffsetPx ? `translateX(${frame.glitchOffsetPx}px)` : undefined,
      }}
    >
      {/* SVG Specular Chrome Filter (zero runtime network overhead) */}
      {isLiquidChrome && (
        <svg width="0" height="0" className="absolute pointer-events-none" aria-hidden="true">
          <defs>
            <filter id={filterId} x="-10%" y="-10%" width="120%" height="120%">
              <feGaussianBlur in="SourceAlpha" stdDeviation="1.2" result="blur" />
              <feSpecularLighting
                in="blur"
                surfaceScale="3"
                specularConstant="0.75"
                specularExponent="18"
                lightingColor="#ffffff"
                result="specOut"
              >
                <fePointLight x="-120" y="-80" z="180" />
              </feSpecularLighting>
              <feComposite in="specOut" in2="SourceAlpha" operator="in" result="specMask" />
              <feComposite
                in="SourceGraphic"
                in2="specMask"
                operator="arithmetic"
                k1="0"
                k2="1"
                k3="0.65"
                k4="0"
              />
            </filter>
          </defs>
        </svg>
      )}

      {isParticleTrail && (
        <canvas
          ref={particleCanvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-3 -inset-y-2 w-[calc(100%+1.5rem)] h-[calc(100%+1rem)]"
        />
      )}

      {isPulseWave ? (
        <span
          className="inline-flex flex-wrap justify-center"
          style={{ filter: dropShadowFilter }}
        >
          {Array.from(frame.text).map((ch, idx) => (
            <span
              key={idx}
              className="tag-gradient-text tag-anim-pulse-char"
              style={{
                animationDelay: `${Math.round((idx * 75) / Math.max(0.5, settings.speedMultiplier))}ms`,
              }}
            >
              {ch === ' ' ? '\u00A0' : ch}
            </span>
          ))}
        </span>
      ) : (
        <span
          className={tagClass}
          style={{
            filter: isLiquidChrome
              ? `url(#${filterId}) ${dropShadowFilter ?? ''}`.trim()
              : dropShadowFilter,
            textShadow:
              settings.tagId === 'cyber-glitch'
                ? `-2px 0 ${colors.c1}, 2px 0 ${colors.c2}`
                : undefined,
          }}
        >
          {frame.text}
        </span>
      )}

      {(showCursor ||
        settings.tagId === 'holographic-scramble' ||
        settings.tagId === 'golden-typewriter') && (
        <span
          aria-hidden="true"
          className={`inline-block w-[2.5px] h-[0.86em] ml-1 rounded-full align-middle ${
            frame.done ? 'animate-cursor-blink' : ''
          }`}
          style={{
            backgroundColor: colors.c1,
            boxShadow: `0 0 10px ${colors.glow}, 0 0 18px ${colors.c2}`,
          }}
        />
      )}
    </span>
  );
}
