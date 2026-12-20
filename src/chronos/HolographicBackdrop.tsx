import { useEffect, useRef } from 'react';
import type { SuiteThemeDef } from './types';

interface HolographicBackdropProps {
  enabled: boolean;
  theme: SuiteThemeDef;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  a: number;
}

export function HolographicBackdrop({ enabled, theme }: HolographicBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!enabled) return;
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const count = Math.min(62, Math.max(24, Math.floor((width * height) / 26000)));
    const particles: Particle[] = Array.from({ length: count }, (_, i) => ({
      x: ((i * 97) % 1000) / 1000 * width,
      y: ((i * 61) % 1000) / 1000 * height,
      vx: (((i * 37) % 100) / 100 - 0.5) * 0.28,
      vy: (((i * 53) % 100) / 100 - 0.5) * 0.22 - 0.04,
      r: 0.9 + (i % 4) * 0.45,
      a: 0.16 + ((i * 23) % 45) / 100,
    }));

    const rgb = theme.rgb;
    let hidden = document.hidden;
    const onVis = () => {
      hidden = document.hidden;
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('resize', resize);

    const draw = () => {
      if (!hidden) {
        ctx.clearRect(0, 0, width, height);
        for (let i = 0; i < particles.length; i += 1) {
          const p = particles[i];
          p.x += p.vx;
          p.y += p.vy;
          if (p.x < -10) p.x = width + 10;
          if (p.x > width + 10) p.x = -10;
          if (p.y < -10) p.y = height + 10;
          if (p.y > height + 10) p.y = -10;

          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${rgb}, ${p.a})`;
          ctx.fill();
        }

        // Faint constellation links between close particles
        ctx.lineWidth = 0.6;
        for (let i = 0; i < particles.length; i += 1) {
          for (let j = i + 1; j < particles.length; j += 1) {
            const dx = particles[i].x - particles[j].x;
            const dy = particles[i].y - particles[j].y;
            const distSq = dx * dx + dy * dy;
            if (distSq < 12500) {
              const alpha = (1 - distSq / 12500) * 0.11;
              ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
              ctx.beginPath();
              ctx.moveTo(particles[i].x, particles[i].y);
              ctx.lineTo(particles[j].x, particles[j].y);
              ctx.stroke();
            }
          }
        }
      }
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [enabled, theme.rgb]);

  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      data-testid="cq-fx-backdrop"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {/* Drifting ambient glow orbs */}
      <div
        className="cq-drift-a absolute -top-32 -left-24 w-[460px] h-[460px] rounded-full blur-[110px] opacity-25"
        style={{ background: theme.hex }}
      />
      <div
        className="cq-drift-b absolute -bottom-36 -right-24 w-[420px] h-[420px] rounded-full blur-[115px] opacity-20"
        style={{ background: theme.secondaryHex }}
      />
      {/* Subtle HUD grid */}
      <div className="cq-hud-grid absolute inset-0" />
      {/* Floating particle nebula canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
      {/* Ultra-light scanlines */}
      <div className="cq-scanlines absolute inset-0 opacity-65" />
    </div>
  );
}
