import type { AnimationTagId } from '../utils/animationTagRegistry';

export interface GifDrawParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  text: string;
  elapsedMs: number;
  speedMultiplier: number;
  glowIntensity: number;
  animationIntensity: number;
  colors: { c1: string; c2: string; c3: string; glow: string };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function easeOutBack(t: number): number {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function easeInOutQuad(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

/**
 * Splits long operator names cleanly into 1 or 2 balanced lines if width is tight (e.g. 390px mobile).
 */
function splitBalancedLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const clean = text.trim() || 'Operator';
  if (ctx.measureText(clean).width <= maxWidth) return [clean];
  const words = clean.split(/\s+/);
  if (words.length <= 1) return [clean];
  let bestIdx = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const l1 = words.slice(0, i).join(' ');
    const l2 = words.slice(i).join(' ');
    const diff = Math.abs(ctx.measureText(l1).width - ctx.measureText(l2).width);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return [words.slice(0, bestIdx).join(' '), words.slice(bestIdx).join(' ')];
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  alpha = 1,
): void {
  if (r <= 0.3 || alpha <= 0.02) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = clamp01(alpha);
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = r * 2.2;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(r * 0.16, -r * 0.16, r, 0);
  ctx.quadraticCurveTo(r * 0.16, r * 0.16, 0, r);
  ctx.quadraticCurveTo(-r * 0.16, r * 0.16, -r, 0);
  ctx.quadraticCurveTo(-r * 0.16, -r * 0.16, 0, -r);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * 1. FIXED HEADER GIF EFFECT (file_00000000d9d08208a8c09941d40594bd_8d0aaa4f.gif)
 * Removes "JSAI", renders "JARVIS" with left sparkle comet burst + electric cyan/violet under-arc.
 */
export function drawHeaderCometPlasma({
  ctx,
  width,
  height,
  text,
  elapsedMs,
  speedMultiplier,
  glowIntensity,
  animationIntensity,
}: GifDrawParams): void {
  ctx.clearRect(0, 0, width, height);
  const cy = height * 0.46;
  const glowScale = Math.max(0.2, glowIntensity / 100);
  const intensityScale = Math.max(0.25, animationIntensity / 100);

  const cycleMs = 3400 / Math.max(0.5, speedMultiplier);
  const p = (elapsedMs % cycleMs) / cycleMs;
  const burstPulse = Math.sin(p * Math.PI); // 0 -> 1 -> 0 across cycle

  const fontSize = width < 122 ? 17 : Math.min(22, Math.max(17, Math.round(height * 0.56)));
  ctx.font = `800 ${fontSize}px 'Plus Jakarta Sans', system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const label = text || 'JARVIS';
  const textWidth = ctx.measureText(label).width;
  const iconZoneW = width < 122 ? 23 : 28;
  const totalW = iconZoneW + textWidth;
  const startX = Math.max(2, (width - totalW) * 0.25);
  const textX = startX + iconZoneW;

  // Sweeping cyan -> violet plasma arc underneath wordmark
  ctx.save();
  const sweepStart = clamp01(p * 1.35);
  const arcY = cy + fontSize * 0.45;
  const arcLeft = startX + 2;
  const arcRight = textX + textWidth + 14;
  const arcGrad = ctx.createLinearGradient(arcLeft, arcY, arcRight, arcY - 6);
  arcGrad.addColorStop(0, 'rgba(0, 240, 255, 0.15)');
  arcGrad.addColorStop(Math.min(0.85, Math.max(0.15, sweepStart)), '#00f0ff');
  arcGrad.addColorStop(Math.min(0.96, Math.max(0.25, sweepStart + 0.12)), '#7c3aed');
  arcGrad.addColorStop(1, 'rgba(124, 58, 237, 0.08)');

  ctx.strokeStyle = arcGrad;
  ctx.lineWidth = 2.2 + burstPulse * 1.2 * intensityScale;
  ctx.shadowColor = '#00f0ff';
  ctx.shadowBlur = (8 + burstPulse * 10) * glowScale;
  ctx.beginPath();
  ctx.moveTo(arcLeft, arcY + 1);
  ctx.quadraticCurveTo(
    arcLeft + (arcRight - arcLeft) * 0.46,
    arcY + 4.5,
    arcRight,
    arcY - 2,
  );
  ctx.stroke();

  // Bright travelling plasma node along the arc
  const nodeT = easeInOutQuad(clamp01(p * 1.15));
  const nx =
    (1 - nodeT) * (1 - nodeT) * arcLeft +
    2 * (1 - nodeT) * nodeT * (arcLeft + (arcRight - arcLeft) * 0.46) +
    nodeT * nodeT * arcRight;
  const ny =
    (1 - nodeT) * (1 - nodeT) * (arcY + 1) +
    2 * (1 - nodeT) * nodeT * (arcY + 4.5) +
    nodeT * nodeT * (arcY - 2);
  drawFourPointStar(ctx, nx, ny, 4.5 + burstPulse * 2.5, '#e0f2fe', 0.45 + burstPulse * 0.55);
  ctx.restore();

  // Left shooting sparkle / comet emblem (matching the blue-cyan rays on the left of the GIF)
  const emblemCx = startX + 11;
  const emblemCy = cy;
  ctx.save();
  for (let i = 0; i < 6; i += 1) {
    const phase = (p * 1.8 + i * 0.17) % 1;
    const travel = easeOutCubic(phase);
    const sx = emblemCx - 10 + travel * 13;
    const sy = emblemCy + (i - 2.5) * 3.1 * (1 - travel * 0.65);
    const rad = (1.6 + (i % 3) * 0.85) * (0.65 + 0.35 * burstPulse);
    const alpha = Math.sin(phase * Math.PI) * (0.55 + 0.45 * intensityScale);
    drawFourPointStar(ctx, sx, sy, rad * 1.4, i % 2 === 0 ? '#00f0ff' : '#93c5fd', alpha);
  }
  // Core diagonal flare wedge
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.shadowColor = '#00f0ff';
  ctx.shadowBlur = 10 * glowScale;
  ctx.beginPath();
  ctx.moveTo(emblemCx - 5, emblemCy - 5);
  ctx.lineTo(emblemCx + 4, emblemCy);
  ctx.lineTo(emblemCx - 5, emblemCy + 5);
  ctx.stroke();
  ctx.restore();

  // Crisp "JARVIS" typography with sweeping luminance shimmer
  ctx.save();
  const shimmerPos = clamp01(p * 1.25);
  const textGrad = ctx.createLinearGradient(textX, cy - 8, textX + textWidth, cy + 8);
  textGrad.addColorStop(0, '#38bdf8');
  textGrad.addColorStop(Math.max(0.05, shimmerPos - 0.18), '#00f0ff');
  textGrad.addColorStop(shimmerPos, '#ffffff');
  textGrad.addColorStop(Math.min(0.95, shimmerPos + 0.18), '#38bdf8');
  textGrad.addColorStop(1, '#60a5fa');

  ctx.fillStyle = textGrad;
  ctx.shadowColor = '#00f0ff';
  ctx.shadowBlur = (6 + burstPulse * 9) * glowScale;
  ctx.fillText(label, textX, cy);
  ctx.restore();
}

/**
 * 2. GIF EFFECT: GEOMETRIC STENCIL ASSEMBLE (Screenshot_2026_1220_062100_2a5ae668.gif)
 * Removes "JARED STANLEY", assembles user's name from crisp sliced geometric segments + micro glints + underline sweep.
 */
export function drawGifStencilReveal({
  ctx,
  width,
  height,
  text,
  elapsedMs,
  speedMultiplier,
  glowIntensity,
  animationIntensity,
  colors,
}: GifDrawParams): void {
  ctx.clearRect(0, 0, width, height);
  const glowScale = Math.max(0.15, glowIntensity / 100);
  const intensityScale = Math.max(0.2, animationIntensity / 100);

  const cycleMs = 4200 / Math.max(0.5, speedMultiplier);
  const p = (elapsedMs % cycleMs) / cycleMs;

  const baseSize = Math.min(width < 420 ? 25 : 34, Math.max(20, Math.floor(height * 0.48)));
  ctx.font = `800 ${baseSize}px 'Plus Jakarta Sans', system-ui, sans-serif`;
  const lines = splitBalancedLines(ctx, text, width - 24);
  const fontSize =
    lines.length > 1 ? Math.min(Math.max(17, Math.round(baseSize * 0.78)), Math.floor(height * 0.36)) : baseSize;
  ctx.font = `800 ${fontSize}px 'Plus Jakarta Sans', system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const lineGap = fontSize * 1.12;
  const totalTextH = lines.length * lineGap;
  const topY = (height - totalTextH) / 2 + lineGap / 2 - 2;

  // Reveal progress: assemble 0..0.58, hold 0.58..0.88, dissolve 0.88..1.0
  const master =
    p < 0.58
      ? easeOutCubic(p / 0.58)
      : p < 0.88
        ? 1
        : 1 - easeInOutQuad((p - 0.88) / 0.12);

  let maxLineW = 0;
  let globalIdx = 0;
  const totalChars = Math.max(1, lines.join('').length);

  lines.forEach((line, lineIdx) => {
    const lineW = ctx.measureText(line).width;
    maxLineW = Math.max(maxLineW, lineW);
    let cursorX = (width - lineW) / 2;
    const ly = topY + lineIdx * lineGap;

    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      const cw = ctx.measureText(ch).width;
      const charDelay = (globalIdx / totalChars) * 0.48;
      const localP = clamp01((master - charDelay) / 0.52);
      globalIdx += 1;

      if (ch !== ' ' && localP > 0.01) {
        // Draw 3 geometric clip slices assembling with tiny angular offsets (GIF stencil effect)
        const slices = 3;
        for (let s = 0; s < slices; s += 1) {
          const sliceP = clamp01((localP - s * 0.14) / 0.72);
          if (sliceP <= 0.01) continue;
          const slide = (1 - easeOutCubic(sliceP)) * (s % 2 === 0 ? -16 : 16) * intensityScale;
          const bandTop = ly - fontSize * 0.58 + (s / slices) * (fontSize * 1.16);
          const bandH = (fontSize * 1.16) / slices + 1;

          ctx.save();
          ctx.beginPath();
          ctx.rect(cursorX - 6, bandTop, cw + 12, bandH);
          ctx.clip();

          const g = ctx.createLinearGradient(cursorX, ly - fontSize * 0.5, cursorX + cw, ly + fontSize * 0.5);
          g.addColorStop(0, colors.c1);
          g.addColorStop(0.55, colors.c2);
          g.addColorStop(1, colors.c3);
          ctx.fillStyle = g;
          ctx.globalAlpha = sliceP;
          ctx.shadowColor = colors.glow;
          ctx.shadowBlur = 10 * glowScale;
          ctx.fillText(ch, cursorX + slide, ly);
          ctx.restore();
        }

        // Tiny geometric star/cutout sparks while assembling
        if (localP > 0.1 && localP < 0.88) {
          const sparkAlpha = Math.sin(localP * Math.PI);
          drawFourPointStar(
            ctx,
            cursorX + cw * 0.5,
            ly - fontSize * 0.38,
            3.2 * intensityScale,
            colors.c3,
            sparkAlpha * 0.9,
          );
        }
      }
      cursorX += cw;
    }
  });

  // Crisp underline bar drawing left-to-right like the GIF
  const lineReveal = clamp01(master * 1.15);
  if (lineReveal > 0.02) {
    const barW = Math.min(width - 28, Math.max(120, maxLineW + 18)) * lineReveal;
    const barX = (width - barW) / 2;
    const barY = topY + (lines.length - 1) * lineGap + fontSize * 0.56;
    ctx.save();
    const lg = ctx.createLinearGradient(barX, barY, barX + barW, barY);
    lg.addColorStop(0, colors.c1);
    lg.addColorStop(0.5, colors.c2);
    lg.addColorStop(1, colors.c3);
    ctx.fillStyle = lg;
    ctx.shadowColor = colors.glow;
    ctx.shadowBlur = 12 * glowScale;
    ctx.fillRect(barX, barY, barW, 2.6);
    ctx.restore();
  }
}

/**
 * 3. GIF EFFECT: KINETIC BOUNCE & SPIN (Screenshot_2026_1220_042038_bb5c9233.gif)
 * Removes "ROBLOX", drops & spins each letter of the user's name into bouncy alignment with signature tilted glyph settle.
 */
export function drawGifKineticScatter({
  ctx,
  width,
  height,
  text,
  elapsedMs,
  speedMultiplier,
  glowIntensity,
  animationIntensity,
  colors,
}: GifDrawParams): void {
  ctx.clearRect(0, 0, width, height);
  const glowScale = Math.max(0.15, glowIntensity / 100);
  const intensityScale = Math.max(0.25, animationIntensity / 100);

  const cycleMs = 3900 / Math.max(0.5, speedMultiplier);
  const p = (elapsedMs % cycleMs) / cycleMs;

  const baseSize = Math.min(width < 420 ? 24 : 33, Math.max(20, Math.floor(height * 0.46)));
  ctx.font = `900 ${baseSize}px 'Plus Jakarta Sans', system-ui, sans-serif`;
  const lines = splitBalancedLines(ctx, text, width - 28);
  const fontSize =
    lines.length > 1 ? Math.min(Math.max(17, Math.round(baseSize * 0.78)), Math.floor(height * 0.35)) : baseSize;
  ctx.font = `900 ${fontSize}px 'Plus Jakarta Sans', system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const lineGap = fontSize * 1.12;
  const topY = (height - lines.length * lineGap) / 2 + lineGap / 2;

  const totalChars = Math.max(1, lines.join('').length);
  let idx = 0;

  lines.forEach((line, lineIdx) => {
    const lineW = ctx.measureText(line).width;
    let cursorX = (width - lineW) / 2;
    const ly = topY + lineIdx * lineGap;

    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      const cw = ctx.measureText(ch).width;
      const cx = cursorX + cw / 2;
      cursorX += cw;
      const seed = idx * 1.618;
      idx += 1;
      if (ch === ' ') continue;

      const delay = ((idx - 1) / totalChars) * 0.24;
      let ox = 0;
      let oy = 0;
      let rot = 0;
      let scale = 1;
      let alpha = 1;

      if (p < 0.48) {
        const t = clamp01((p - delay) / 0.26);
        const eased = easeOutBack(t);
        const dirY = (idx % 2 === 0 ? -1 : 1) * (36 + (idx % 3) * 14) * intensityScale;
        const dirX = Math.sin(seed * 3.1) * 28 * intensityScale;
        ox = dirX * (1 - eased);
        oy = dirY * (1 - eased);
        rot = ((idx % 2 === 0 ? -0.78 : 0.68) * (1 - eased)) * intensityScale;
        scale = 0.55 + 0.45 * eased;
        alpha = clamp01(t * 2.2);
      } else if (p < 0.85) {
        // Signature playful tilted-O / rhythmic kinetic wiggle on accent glyphs
        const settleP = (p - 0.48) / 0.37;
        const isTiltGlyph = ch.toLowerCase() === 'o' || idx % 5 === 2;
        if (isTiltGlyph) {
          rot = Math.sin(settleP * Math.PI * 2) * 0.22 * intensityScale;
          scale = 1 + Math.abs(Math.sin(settleP * Math.PI)) * 0.08 * intensityScale;
        } else {
          oy = Math.sin(settleP * Math.PI * 2 + idx * 0.55) * 2.5 * intensityScale;
        }
      } else {
        const outT = easeInOutQuad((p - 0.85) / 0.15);
        oy = ((idx % 2 === 0 ? -1 : 1) * 42) * outT * intensityScale;
        ox = Math.cos(seed * 2.4) * 26 * outT * intensityScale;
        rot = (idx % 2 === 0 ? 0.85 : -0.85) * outT * intensityScale;
        alpha = 1 - outT;
      }

      ctx.save();
      ctx.translate(cx + ox, ly + oy);
      ctx.rotate(rot);
      ctx.scale(scale, scale);
      ctx.globalAlpha = clamp01(alpha);
      const grad = ctx.createLinearGradient(-cw * 0.5, -fontSize * 0.5, cw * 0.5, fontSize * 0.5);
      grad.addColorStop(0, colors.c1);
      grad.addColorStop(0.5, colors.c2);
      grad.addColorStop(1, colors.c3);
      ctx.fillStyle = grad;
      ctx.shadowColor = colors.glow;
      ctx.shadowBlur = 12 * glowScale;
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    }
  });
}

/**
 * 4. GIF EFFECT: 3D LIQUID METABALL MORPH (Screenshot_2026_1220_062202_665274c1.gif)
 * Removes "YULIM", merges glossy 3D spheres into a liquid pillow blob that inflates into glossy 3D operator letters.
 */
export function drawGifLiquidMetaball({
  ctx,
  width,
  height,
  text,
  elapsedMs,
  speedMultiplier,
  glowIntensity,
  animationIntensity,
  colors,
}: GifDrawParams): void {
  ctx.clearRect(0, 0, width, height);
  const glowScale = Math.max(0.2, glowIntensity / 100);
  const intensityScale = Math.max(0.25, animationIntensity / 100);

  const cycleMs = 4600 / Math.max(0.5, speedMultiplier);
  const p = (elapsedMs % cycleMs) / cycleMs;

  const baseSize = Math.min(width < 420 ? 23 : 31, Math.max(19, Math.floor(height * 0.45)));
  ctx.font = `900 ${baseSize}px 'Plus Jakarta Sans', system-ui, sans-serif`;
  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0.8px';
  }
  const lines = splitBalancedLines(ctx, text, width - 28);
  const fontSize =
    lines.length > 1 ? Math.min(Math.max(16, Math.round(baseSize * 0.78)), Math.floor(height * 0.35)) : baseSize;
  ctx.font = `900 ${fontSize}px 'Plus Jakarta Sans', system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const cx = width / 2;
  const cy = height / 2;

  const drawGlossSphere = (sx: number, sy: number, r: number, coreColor: string, rimColor: string) => {
    if (r <= 1) return;
    ctx.save();
    const g = ctx.createRadialGradient(sx - r * 0.34, sy - r * 0.34, r * 0.08, sx, sy, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, coreColor);
    g.addColorStop(0.85, rimColor);
    g.addColorStop(1, 'rgba(15, 23, 42, 0.35)');
    ctx.fillStyle = g;
    ctx.shadowColor = rimColor;
    ctx.shadowBlur = 14 * glowScale;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Phase A (0..0.18): Glossy 3D spheres orbit inward and coalesce
  // Phase B (0.18..0.88): Quick liquid morph into puffed 3D glossy sculpted letters
  // Phase C (0.88..1.0): Melts softly back into droplets for seamless loop
  if (p < 0.18) {
    const t = easeInOutQuad(p / 0.18);
    const orbit = (1 - t) * 74 * intensityScale;
    drawGlossSphere(cx - orbit * 1.15, cy - orbit * 0.38, 10 + t * 8, '#4ade80', '#16a34a');
    drawGlossSphere(cx + orbit * 1.15, cy + orbit * 0.34, 12 + t * 8, colors.c1, colors.c2);
    drawGlossSphere(cx, cy, 16 + t * 12, '#e0f2fe', colors.c2);
  } else {
    const morphIn = p < 0.3 ? easeOutBack((p - 0.18) / 0.12) : 1;
    const meltOut = p > 0.88 ? easeInOutQuad((p - 0.88) / 0.12) : 0;
    const alpha = clamp01(morphIn * (1 - meltOut));
    const lineGap = fontSize * 1.22;
    const topY = (height - lines.length * lineGap) / 2 + lineGap / 2;

    if (p < 0.3) {
      // Brief fluid gloss highlight behind emerging letters
      const blobT = 1 - (p - 0.18) / 0.12;
      const stretchW = Math.min(width * 0.72, Math.max(140, text.length * fontSize * 0.48));
      ctx.save();
      ctx.globalAlpha = 0.45 * blobT;
      ctx.fillStyle = colors.c2;
      ctx.shadowColor = colors.glow;
      ctx.shadowBlur = 18 * glowScale;
      ctx.beginPath();
      ctx.ellipse(cx, cy, stretchW * 0.42, 18 * blobT + 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    lines.forEach((line, lineIdx) => {
      const ly = topY + lineIdx * lineGap;
      const waveY = Math.sin(p * Math.PI * 6 + lineIdx) * 1.8 * intensityScale;

      ctx.save();
      ctx.translate(cx, ly + waveY);
      const sx = (0.72 + 0.28 * morphIn) * (1 - meltOut * 0.38);
      const sy = (1.22 - 0.22 * morphIn) * (1 - meltOut * 0.25);
      ctx.scale(sx, sy);
      ctx.globalAlpha = alpha;

      // 3D inflated bevel rim + glossy highlight
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(3, fontSize * 0.13);
      ctx.strokeStyle = colors.c2;
      ctx.shadowColor = colors.glow;
      ctx.shadowBlur = 14 * glowScale;
      ctx.strokeText(line, 0, 1.5);

      const puffGrad = ctx.createLinearGradient(0, -fontSize * 0.55, 0, fontSize * 0.55);
      puffGrad.addColorStop(0, '#ffffff');
      puffGrad.addColorStop(0.35, colors.c1);
      puffGrad.addColorStop(0.8, colors.c2);
      puffGrad.addColorStop(1, '#334155');
      ctx.fillStyle = puffGrad;
      ctx.fillText(line, 0, 0);
      ctx.restore();
    });
  }
  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
  }
}

/**
 * 5. GIF EFFECT: NEON ARC & WATER REFLECTION (Screenshot_2026_1219_231456_eb243609.gif)
 * Removes "Disney+", sweeps a glowing laser comet arc overhead, traces the user's name in neon,
 * and casts a shimmering rippled water reflection below the baseline.
 */
export function drawGifNeonArcReflect({
  ctx,
  width,
  height,
  text,
  elapsedMs,
  speedMultiplier,
  glowIntensity,
  animationIntensity,
  colors,
}: GifDrawParams): void {
  ctx.clearRect(0, 0, width, height);
  const glowScale = Math.max(0.2, glowIntensity / 100);
  const intensityScale = Math.max(0.25, animationIntensity / 100);

  const cycleMs = 4600 / Math.max(0.5, speedMultiplier);
  const p = (elapsedMs % cycleMs) / cycleMs;

  const baseSize = Math.min(width < 420 ? 21 : 28, Math.max(18, Math.floor(height * 0.42)));
  ctx.font = `800 ${baseSize}px 'Plus Jakarta Sans', system-ui, sans-serif`;
  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1px';
  }
  const lines = splitBalancedLines(ctx, text, width - 30);
  const fontSize =
    lines.length > 1 ? Math.min(Math.max(16, Math.round(baseSize * 0.78)), Math.floor(height * 0.33)) : baseSize;
  ctx.font = `800 ${fontSize}px 'Plus Jakarta Sans', system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const cx = width / 2;
  const textCenterY = height * 0.46;
  const lineGap = fontSize * 1.1;
  const topY = textCenterY - ((lines.length - 1) * lineGap) / 2;
  const maxTextW = Math.max(...lines.map((l) => ctx.measureText(l).width), 140);

  // 1. Progressive overhead semicircular comet arc
  const arcProg = p < 0.72 ? easeOutCubic(p / 0.55) : p < 0.9 ? 1 : 1 - (p - 0.9) / 0.1;
  const arcRx = Math.min(width * 0.44, maxTextW * 0.58 + 26);
  const arcRy = Math.max(18, height * 0.28);
  const arcCy = topY + fontSize * 0.12;

  if (arcProg > 0.02) {
    const startAng = Math.PI * 1.12;
    const endAng = startAng + Math.PI * 0.78 * arcProg;

    ctx.save();
    const arcGrad = ctx.createLinearGradient(cx - arcRx, arcCy, cx + arcRx, arcCy - arcRy);
    arcGrad.addColorStop(0, colors.c1);
    arcGrad.addColorStop(0.55, colors.c2);
    arcGrad.addColorStop(1, colors.c3);
    ctx.strokeStyle = arcGrad;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.shadowColor = colors.glow;
    ctx.shadowBlur = 14 * glowScale;
    ctx.beginPath();
    ctx.ellipse(cx, arcCy, arcRx, arcRy, 0, startAng, endAng);
    ctx.stroke();

    // Bright laser comet head on arc tip
    if (arcProg < 0.99) {
      const tipX = cx + Math.cos(endAng) * arcRx;
      const tipY = arcCy + Math.sin(endAng) * arcRy;
      drawFourPointStar(ctx, tipX, tipY, 5.5 * intensityScale, '#ffffff', 0.95);
    }
    ctx.restore();
  }

  // 2. Neon laser trace + glowing fill on user's operator name
  const traceP = p < 0.52 ? easeInOutQuad(p / 0.52) : p < 0.9 ? 1 : 1 - (p - 0.9) / 0.1;
  const fillAlpha = p < 0.22 ? 0 : p < 0.54 ? easeOutCubic((p - 0.22) / 0.32) : p < 0.9 ? 1 : 1 - (p - 0.9) / 0.1;

  lines.forEach((line, lineIdx) => {
    const ly = topY + lineIdx * lineGap;
    const lw = ctx.measureText(line).width;
    const revealW = (lw + 22) * traceP;

    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - lw / 2 - 11, ly - fontSize * 0.72, revealW, fontSize * 1.44);
    ctx.clip();

    // Luminous neon stroke (kept crisp & thin so word spaces stay legible)
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.shadowColor = colors.glow;
    ctx.shadowBlur = 14 * glowScale;
    ctx.strokeText(line, cx, ly);

    // Rich neon gradient interior fill
    if (fillAlpha > 0.02) {
      const fillGrad = ctx.createLinearGradient(cx - lw / 2, ly - 10, cx + lw / 2, ly + 10);
      fillGrad.addColorStop(0, colors.c1);
      fillGrad.addColorStop(0.5, '#ffffff');
      fillGrad.addColorStop(1, colors.c2);
      ctx.globalAlpha = clamp01(fillAlpha);
      ctx.fillStyle = fillGrad;
      ctx.fillText(line, cx, ly);
    }
    ctx.restore();

    // Active laser spark sweeping across text line
    if (traceP > 0.03 && traceP < 0.97 && p < 0.65) {
      drawFourPointStar(
        ctx,
        cx - lw / 2 + lw * traceP,
        ly,
        4.5 * intensityScale,
        '#ffffff',
        0.9,
      );
    }
  });

  // 3. Rippled water reflection shimmer beneath the baseline (signature effect of Disney+ GIF)
  const lastLine = lines[lines.length - 1];
  const reflectBaseY = topY + (lines.length - 1) * lineGap + fontSize * 0.52;
  const reflectSpan = Math.min(height - reflectBaseY - 2, fontSize * 0.78);
  if (reflectSpan > 6 && traceP > 0.1) {
    const reflectW = Math.min(width - 20, ctx.measureText(lastLine).width + 24);
    const strips = 6;
    for (let s = 0; s < strips; s += 1) {
      const frac = s / strips;
      const yPos = reflectBaseY + frac * reflectSpan;
      const wave =
        Math.sin(elapsedMs * 0.006 * speedMultiplier + s * 0.95) * (5 * intensityScale);
      const stripW = reflectW * (0.85 - frac * 0.25);
      const alpha = (1 - frac) * 0.34 * Math.max(0.25, fillAlpha) * glowScale;
      ctx.save();
      const rg = ctx.createLinearGradient(cx - stripW / 2, yPos, cx + stripW / 2, yPos);
      rg.addColorStop(0, 'rgba(0,0,0,0)');
      rg.addColorStop(0.25, colors.c1);
      rg.addColorStop(0.5, colors.c2);
      rg.addColorStop(0.75, colors.c3);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = clamp01(alpha);
      ctx.fillStyle = rg;
      ctx.fillRect(cx - stripW / 2 + wave, yPos, stripW, 2.1);
      ctx.restore();
    }
  }
  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
  }
}

export function isGifCanvasTag(tagId: AnimationTagId): boolean {
  return (
    tagId === 'header-comet-plasma' ||
    tagId === 'gif-stencil-reveal' ||
    tagId === 'gif-kinetic-scatter' ||
    tagId === 'gif-liquid-metaball' ||
    tagId === 'gif-neon-arc-reflect'
  );
}

export function drawGifEffectCanvas(tagId: AnimationTagId, params: GifDrawParams): void {
  switch (tagId) {
    case 'header-comet-plasma':
      drawHeaderCometPlasma(params);
      break;
    case 'gif-stencil-reveal':
      drawGifStencilReveal(params);
      break;
    case 'gif-kinetic-scatter':
      drawGifKineticScatter(params);
      break;
    case 'gif-liquid-metaball':
      drawGifLiquidMetaball(params);
      break;
    case 'gif-neon-arc-reflect':
      drawGifNeonArcReflect(params);
      break;
    default:
      break;
  }
}
