import { computeTiltGroundDistanceFromEuler } from './quantumCameraProjection';
import type { DistanceUnitId, SpeedUnitId } from './types';

// =====================================================================
// REFERENCE OBJECT PRESETS FOR PINHOLE SPATIAL CALIPER CALIBRATION
// =====================================================================

export interface ReferenceObjectPreset {
  id: string;
  label: string;
  heightCm: number;
  note: string;
}

export const AR_REFERENCE_PRESETS: readonly ReferenceObjectPreset[] = [
  { id: 'card', label: 'Credit / ID Card', heightCm: 8.56, note: 'Long edge 8.56 cm' },
  { id: 'can', label: 'Soda Can', heightCm: 12.2, note: 'Standard 330ml can' },
  { id: 'phone', label: 'Smartphone', heightCm: 15.5, note: 'Typical 6.4" phone' },
  { id: 'a4', label: 'A4 Sheet Height', heightCm: 29.7, note: 'Portrait 29.7 cm' },
  { id: 'laptop', label: 'Laptop Screen', heightCm: 21.0, note: '14" display height' },
  { id: 'human', label: 'Person (Avg)', heightCm: 170, note: 'Standing adult' },
  { id: 'door', label: 'Door Frame', heightCm: 203, note: 'Standard interior door' },
  { id: 'custom', label: 'Custom Height', heightCm: 20, note: 'Enter exact cm' },
] as const;

export const DISTANCE_UNITS: readonly { id: DistanceUnitId; label: string; symbol: string; perMeter: number }[] = [
  { id: 'm', label: 'Meters', symbol: 'm', perMeter: 1 },
  { id: 'cm', label: 'Centimeters', symbol: 'cm', perMeter: 100 },
  { id: 'ft', label: 'Feet', symbol: 'ft', perMeter: 3.280839895 },
  { id: 'in', label: 'Inches', symbol: 'in', perMeter: 39.37007874 },
] as const;

export const SPEED_UNITS: readonly { id: SpeedUnitId; label: string; symbol: string; perMps: number }[] = [
  { id: 'kmh', label: 'km/h', symbol: 'km/h', perMps: 3.6 },
  { id: 'ms', label: 'm/s', symbol: 'm/s', perMps: 1 },
  { id: 'mph', label: 'mph', symbol: 'mph', perMps: 2.236936292 },
] as const;

/**
 * Estimates target distance using pinhole camera geometry:
 *   D = (H_real * f_px) / h_px
 * where f_px = (frameHeightPx / 2) / tan(verticalFovDeg / 2).
 *
 * IMPORTANT: Callers should pass real Camera2-derived `verticalFovDeg` when available.
 * The default `54°` exists purely as a backward-compatible manual reference fallback
 * and MUST be labeled `APPROXIMATE` / `UNCALIBRATED` in the UI — never calibrated.
 */
export function estimateDistanceFromPinholeMeters(params: {
  realHeightCm: number;
  apparentFraction: number; // fraction of visible preview height occupied by upright target (0..1)
  verticalFovDeg?: number;
}): number | null {
  const { realHeightCm, apparentFraction, verticalFovDeg = 54 } = params;
  if (!Number.isFinite(realHeightCm) || realHeightCm <= 0) return null;
  if (!Number.isFinite(apparentFraction) || apparentFraction <= 0.01) return null;
  const clampedFrac = Math.min(0.98, apparentFraction);
  const clampedFovRad = (Math.max(20, Math.min(110, verticalFovDeg)) * Math.PI) / 180;
  const realHeightM = realHeightCm / 100;
  // Since f_px / frameHeightPx = 0.5 / tan(fov/2), D = realHeightM * (0.5 / tan(fov/2)) / clampedFrac
  const focalNormalized = 0.5 / Math.tan(clampedFovRad / 2);
  const distanceM = (realHeightM * focalNormalized) / clampedFrac;
  if (!Number.isFinite(distanceM) || distanceM <= 0) return null;
  return Math.max(0.05, Math.min(250, distanceM));
}

/**
 * Estimates horizontal ground-plane distance using device camera pitch (`beta`)
 * and optional sideways roll (`gamma`) in degrees:
 *   - beta = 0°: flat face-up, rear camera pointing straight down at the floor.
 *   - beta = 90°: upright pointing horizontally at the horizon.
 *   - Depression angle below horizon: alpha = asin(cos(beta) * cos(gamma)).
 *   - Ground distance: D = cameraHeightMeters * sqrt(1 - rz^2) / (-rz),
 *     where rz = -cos(beta) * cos(gamma).
 *   When gamma = 0°, this reduces identically to cameraHeightMeters * tan(beta).
 */
export function estimateDistanceFromTiltMeters(params: {
  cameraHeightMeters: number;
  betaDeg: number;
  gammaDeg?: number;
}): number | null {
  const { cameraHeightMeters, betaDeg, gammaDeg = 0 } = params;
  const res = computeTiltGroundDistanceFromEuler({
    cameraHeightMeters,
    betaDeg,
    gammaDeg,
    source: 'device_orientation',
  });
  return res.distanceM;
}

export function convertDistanceFromMeters(meters: number, unit: DistanceUnitId): number {
  const def = DISTANCE_UNITS.find((u) => u.id === unit) ?? DISTANCE_UNITS[0];
  return meters * def.perMeter;
}

export function formatDistanceFromMeters(meters: number | null, unit: DistanceUnitId): string {
  if (meters === null || !Number.isFinite(meters)) return '—';
  const value = convertDistanceFromMeters(meters, unit);
  if (unit === 'cm') return value >= 100 ? value.toFixed(0) : value.toFixed(1);
  if (unit === 'in') return value >= 100 ? value.toFixed(0) : value.toFixed(1);
  return value >= 10 ? value.toFixed(1) : value.toFixed(2);
}

// =====================================================================
// OPTICAL FLOW / DELTA-PIXEL VELOCITY TRACKING
// =====================================================================

export interface MotionAnalysis {
  motionEnergy: number; // 0..1 fraction of pixels changed above threshold
  centroidX: number; // normalized 0..1 (only meaningful when hasValidMotion is true)
  centroidY: number; // normalized 0..1 (only meaningful when hasValidMotion is true)
  changedPixels: number;
  hasValidMotion: boolean;
}

/**
 * Computes frame-to-frame grayscale difference energy and motion centroid
 * from two RGBA ImageData buffers of equal dimensions.
 * Consumers MUST check `hasValidMotion` before updating any previous centroid state.
 */
export function computeFrameMotionDelta(
  prevRgba: Uint8ClampedArray,
  currRgba: Uint8ClampedArray,
  width: number,
  height: number,
  threshold = 28,
): MotionAnalysis {
  const totalPixels = width * height;
  if (totalPixels <= 0 || prevRgba.length !== currRgba.length) {
    return { motionEnergy: 0, centroidX: 0.5, centroidY: 0.5, changedPixels: 0, hasValidMotion: false };
  }

  let changed = 0;
  let sumX = 0;
  let sumY = 0;
  let weightSum = 0;

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x += 1) {
      const idx = (rowOffset + x) * 4;
      const prevLuma = 0.299 * prevRgba[idx] + 0.587 * prevRgba[idx + 1] + 0.114 * prevRgba[idx + 2];
      const currLuma = 0.299 * currRgba[idx] + 0.587 * currRgba[idx + 1] + 0.114 * currRgba[idx + 2];
      const diff = Math.abs(currLuma - prevLuma);
      if (diff >= threshold) {
        changed += 1;
        sumX += x * diff;
        sumY += y * diff;
        weightSum += diff;
      }
    }
  }

  if (weightSum <= 0 || changed === 0) {
    return { motionEnergy: 0, centroidX: 0.5, centroidY: 0.5, changedPixels: 0, hasValidMotion: false };
  }

  return {
    motionEnergy: Math.min(1, changed / totalPixels),
    centroidX: sumX / weightSum / width,
    centroidY: sumY / weightSum / height,
    changedPixels: changed,
    hasValidMotion: true,
  };
}

/**
 * Estimates real-world transverse velocity (m/s) from normalized centroid displacement,
 * scaling horizontal and vertical displacement separately to prevent aspect-ratio distortion:
 *   horizontalSpanM = 2 * planeDistanceM * tan(horizontalFovDeg / 2)
 *   verticalSpanM   = 2 * planeDistanceM * tan(verticalFovDeg / 2)   (or horizontalSpanM / aspectRatio)
 *   v = hypot(deltaNormX * horizontalSpanM, deltaNormY * verticalSpanM) / deltaSec
 */
export function estimateVelocityMps(params: {
  deltaNormX: number;
  deltaNormY: number;
  deltaSec: number;
  planeDistanceM: number;
  horizontalFovDeg?: number;
  verticalFovDeg?: number;
  aspectRatio?: number;
  motionEnergy: number;
  minEnergy?: number;
}): number {
  const {
    deltaNormX,
    deltaNormY,
    deltaSec,
    planeDistanceM,
    horizontalFovDeg = 68,
    verticalFovDeg,
    aspectRatio = 16 / 9,
    motionEnergy,
    minEnergy = 0.012,
  } = params;

  if (motionEnergy < minEnergy || !Number.isFinite(deltaSec) || deltaSec <= 0.005) return 0;
  if (!Number.isFinite(planeDistanceM) || planeDistanceM <= 0.1) return 0;

  const deltaNorm = Math.hypot(deltaNormX, deltaNormY);
  // Deadzone suppresses sensor noise jitter
  if (deltaNorm < 0.008) return 0;

  const hFovRad = (Math.max(25, Math.min(120, horizontalFovDeg)) * Math.PI) / 180;
  const horizontalSpanM = 2 * planeDistanceM * Math.tan(hFovRad / 2);

  const safeAspect = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 16 / 9;
  const verticalSpanM =
    typeof verticalFovDeg === 'number' && Number.isFinite(verticalFovDeg) && verticalFovDeg > 5
      ? 2 * planeDistanceM * Math.tan((Math.max(15, Math.min(120, verticalFovDeg)) * Math.PI) / 180 / 2)
      : horizontalSpanM / safeAspect;

  const metersMoved = Math.hypot(deltaNormX * horizontalSpanM, deltaNormY * verticalSpanM);
  const mps = metersMoved / deltaSec;
  if (!Number.isFinite(mps) || mps < 0) return 0;
  return Math.min(250, mps);
}

export function convertSpeedFromMps(mps: number, unit: SpeedUnitId): number {
  const def = SPEED_UNITS.find((u) => u.id === unit) ?? SPEED_UNITS[0];
  return mps * def.perMps;
}

export function formatSpeedFromMps(mps: number, unit: SpeedUnitId): string {
  const val = convertSpeedFromMps(Math.max(0, mps), unit);
  return val >= 100 ? val.toFixed(0) : val.toFixed(1);
}

export function computeKineticEnergyJoules(massKg: number, speedMps: number): number | null {
  if (!Number.isFinite(massKg) || massKg < 0 || !Number.isFinite(speedMps) || speedMps < 0) return null;
  return 0.5 * massKg * speedMps * speedMps;
}
