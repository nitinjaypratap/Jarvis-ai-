/**
 * Pure TypeScript Camera Crop, Coordinate Projection, Intrinsics Mapping,
 * Roll-Aware Tilt Ray Projection & Motion Baseline Helpers for JARVIS QUANTUM (Phase 03.1).
 *
 * Design guarantees:
 * - Zero DOM, React, Node, or native Android dependencies.
 * - Zero `any`.
 * - Never fabricates focal lengths, FOV, distortion coefficients, or accuracy percentages.
 * - Explicitly distinguishes CALIBRATED, APPROXIMATE, UNCALIBRATED, and UNAVAILABLE states.
 * - Does NOT implement Phase 04/05 algorithms (no optical flow, KLT/ORB, RANSAC, EKF, or ARCore tracking).
 */

import type { QuantumCameraIntrinsicsResponse } from '../lib/nativeBridge';

export type MeasurementCalibrationStatus =
  | 'CALIBRATED'
  | 'APPROXIMATE'
  | 'UNCALIBRATED'
  | 'UNAVAILABLE';

export type SpeedBaselineStatus =
  | 'WAITING_FOR_FRAMES'
  | 'NO_MOTION'
  | 'ESTIMATED'
  | 'LOW_CONFIDENCE'
  | 'CAMERA_MOVING_UNCOMPENSATED'
  | 'UNCALIBRATED'
  | 'PAUSED'
  | 'UNAVAILABLE';

export interface ObjectCoverCrop {
  readonly videoWidth: number;
  readonly videoHeight: number;
  readonly containerWidth: number;
  readonly containerHeight: number;
  /** Crop origin and dimensions in original video pixel coordinates. */
  readonly sx: number;
  readonly sy: number;
  readonly sWidth: number;
  readonly sHeight: number;
  /** Scale factor applied by CSS object-fit: cover (containerPx / videoPx). */
  readonly scale: number;
  /** Fraction of original video width/height visible inside the container (0..1]. */
  readonly visibleFractionX: number;
  readonly visibleFractionY: number;
  /** Visible preview aspect ratio (containerWidth / containerHeight). */
  readonly previewAspect: number;
  /** Raw uncropped video aspect ratio (videoWidth / videoHeight). */
  readonly videoAspect: number;
  readonly orientation: 'portrait' | 'landscape' | 'square';
}

export interface Point2DCoords {
  readonly x: number;
  readonly y: number;
}

export interface AnalysisCanvasSize {
  readonly width: number;
  readonly height: number;
}

export interface DerivedPreviewFov {
  readonly status: MeasurementCalibrationStatus;
  readonly horizontalFovDeg: number | null;
  readonly verticalFovDeg: number | null;
  readonly zoomRatio: number;
  readonly source: 'camera2_intrinsics' | 'camera2_focal_physical' | 'none';
  readonly reason?: string;
}

export interface TiltGroundDistanceResult {
  readonly distanceM: number | null;
  readonly depressionAngleDeg: number | null;
  readonly rollDeg: number | null;
  readonly status: MeasurementCalibrationStatus;
  readonly source: 'native_rotation_vector' | 'device_orientation' | 'manual_slider' | 'none';
  readonly reason?: string;
}

// =====================================================================
// 1. CSS object-fit: cover CROP & COORDINATE PROJECTION
// =====================================================================

/**
 * Computes the exact source crop rectangle displayed by CSS `object-fit: cover`
 * (centered, default `object-position: 50% 50%`).
 * Works identically for landscape, portrait, and square video/container sizes.
 */
export function computeObjectCoverCrop(
  videoWidth: number,
  videoHeight: number,
  containerWidth: number,
  containerHeight: number,
): ObjectCoverCrop | null {
  if (
    !Number.isFinite(videoWidth) ||
    !Number.isFinite(videoHeight) ||
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    videoWidth <= 0 ||
    videoHeight <= 0 ||
    containerWidth <= 0 ||
    containerHeight <= 0
  ) {
    return null;
  }

  const videoAspect = videoWidth / videoHeight;
  const previewAspect = containerWidth / containerHeight;

  let sx = 0;
  let sy = 0;
  let sWidth = videoWidth;
  let sHeight = videoHeight;
  let scale = 1;

  if (videoAspect > previewAspect) {
    // Video is wider than container: crop left and right edges.
    scale = containerHeight / videoHeight;
    sWidth = containerWidth / scale;
    sx = (videoWidth - sWidth) / 2;
  } else {
    // Video is taller than container: crop top and bottom edges.
    scale = containerWidth / videoWidth;
    sHeight = containerHeight / scale;
    sy = (videoHeight - sHeight) / 2;
  }

  const orientation: ObjectCoverCrop['orientation'] =
    containerWidth > containerHeight
      ? 'landscape'
      : containerHeight > containerWidth
        ? 'portrait'
        : 'square';

  return {
    videoWidth,
    videoHeight,
    containerWidth,
    containerHeight,
    sx: Math.max(0, sx),
    sy: Math.max(0, sy),
    sWidth: Math.min(videoWidth, Math.max(1e-6, sWidth)),
    sHeight: Math.min(videoHeight, Math.max(1e-6, sHeight)),
    scale,
    visibleFractionX: Math.min(1, Math.max(1e-6, sWidth / videoWidth)),
    visibleFractionY: Math.min(1, Math.max(1e-6, sHeight / videoHeight)),
    previewAspect,
    videoAspect,
    orientation,
  };
}

/**
 * Computes analysis canvas dimensions matching the exact visible preview aspect ratio
 * so pixel motion is never squashed horizontally or vertically.
 */
export function computeAnalysisDimensions(
  crop: ObjectCoverCrop,
  targetLongEdge = 160,
): AnalysisCanvasSize {
  const safeLong = Math.max(32, Math.min(320, Math.round(targetLongEdge)));
  if (crop.previewAspect >= 1) {
    return {
      width: safeLong,
      height: Math.max(18, Math.round(safeLong / crop.previewAspect)),
    };
  }
  return {
    width: Math.max(18, Math.round(safeLong * crop.previewAspect)),
    height: safeLong,
  };
}

/** Maps a point from original uncropped video coordinates into visible preview pixel coordinates. */
export function mapVideoToPreview(
  videoX: number,
  videoY: number,
  crop: ObjectCoverCrop,
): Point2DCoords | null {
  if (!Number.isFinite(videoX) || !Number.isFinite(videoY)) return null;
  return {
    x: (videoX - crop.sx) * crop.scale,
    y: (videoY - crop.sy) * crop.scale,
  };
}

/** Maps a point from visible preview pixel coordinates into original uncropped video coordinates. */
export function mapPreviewToVideo(
  previewX: number,
  previewY: number,
  crop: ObjectCoverCrop,
): Point2DCoords | null {
  if (!Number.isFinite(previewX) || !Number.isFinite(previewY)) return null;
  return {
    x: crop.sx + previewX / crop.scale,
    y: crop.sy + previewY / crop.scale,
  };
}

/** Maps normalized visible-crop coordinates [0..1] onto any canvas sharing the visible preview aspect. */
export function mapNormalizedToCanvas(
  normX: number,
  normY: number,
  canvasWidth: number,
  canvasHeight: number,
): Point2DCoords | null {
  if (
    !Number.isFinite(normX) ||
    !Number.isFinite(normY) ||
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(canvasHeight) ||
    canvasWidth <= 0 ||
    canvasHeight <= 0
  ) {
    return null;
  }
  return {
    x: normX * canvasWidth,
    y: normY * canvasHeight,
  };
}

/**
 * Maps a point from analysis canvas pixel coordinates into overlay canvas pixel coordinates
 * (both canvases represent the exact same visible object-cover crop).
 */
export function mapAnalysisToOverlay(
  analysisX: number,
  analysisY: number,
  analysisSize: AnalysisCanvasSize,
  overlayWidth: number,
  overlayHeight: number,
): Point2DCoords | null {
  if (
    analysisSize.width <= 0 ||
    analysisSize.height <= 0 ||
    overlayWidth <= 0 ||
    overlayHeight <= 0 ||
    !Number.isFinite(analysisX) ||
    !Number.isFinite(analysisY)
  ) {
    return null;
  }
  return {
    x: (analysisX / analysisSize.width) * overlayWidth,
    y: (analysisY / analysisSize.height) * overlayHeight,
  };
}

// =====================================================================
// 2. CAMERA2 INTRINSICS -> VISIBLE PREVIEW FOV MAPPING (NO FABRICATION)
// =====================================================================

/**
 * Derives effective horizontal & vertical FOV of the visible `object-cover` WebView preview
 * strictly from real Camera2 intrinsics or physical focal-length + sensor-size metadata.
 *
 * Accounts for:
 * - Axis swap when raw sensor aspect ratio (typically landscape) differs in orientation
 *   from the received WebView video frame (e.g., portrait stream on phone).
 * - Digital/optical zoom ratio reported by MediaStreamTrack (`zoom >= 1`).
 * - Exact CSS `object-cover` crop fraction (`visibleFractionX`, `visibleFractionY`).
 *
 * NEVER fabricates missing focal lengths, sensor dimensions, or FOV values.
 */
export function deriveCalibratedPreviewFov(params: {
  intrinsics: QuantumCameraIntrinsicsResponse | null;
  crop: ObjectCoverCrop | null;
  zoomRatio?: number | null;
}): DerivedPreviewFov {
  const { intrinsics, crop, zoomRatio } = params;
  const safeZoom =
    typeof zoomRatio === 'number' && Number.isFinite(zoomRatio) && zoomRatio >= 1
      ? zoomRatio
      : 1;

  if (!intrinsics || !intrinsics.ok) {
    return {
      status: 'UNAVAILABLE',
      horizontalFovDeg: null,
      verticalFovDeg: null,
      zoomRatio: safeZoom,
      source: 'none',
      reason: 'Camera2 calibration metadata is unavailable.',
    };
  }

  let sensorHFovRad: number | null = null;
  let sensorVFovRad: number | null = null;
  let source: DerivedPreviewFov['source'] = 'none';

  // Prefer true factory-calibrated intrinsic matrix [fx, fy, cx, cy, s] + active array dimensions.
  if (
    intrinsics.intrinsicCalibrationStatus === 'supported' &&
    intrinsics.intrinsicCalibration &&
    intrinsics.intrinsicCalibration.length >= 5 &&
    intrinsics.activeArraySize &&
    intrinsics.activeArraySize.width > 0 &&
    intrinsics.activeArraySize.height > 0
  ) {
    const fx = intrinsics.intrinsicCalibration[0];
    const fy = intrinsics.intrinsicCalibration[1];
    const w = intrinsics.activeArraySize.width;
    const h = intrinsics.activeArraySize.height;
    if (Number.isFinite(fx) && Number.isFinite(fy) && fx > 0 && fy > 0) {
      sensorHFovRad = 2 * Math.atan(w / (2 * fx));
      sensorVFovRad = 2 * Math.atan(h / (2 * fy));
      source = 'camera2_intrinsics';
    }
  }

  // Secondary fallback: physical focal length (mm) + physical sensor dimensions (mm).
  if (
    (sensorHFovRad === null || sensorVFovRad === null) &&
    intrinsics.focalLengthMm !== null &&
    intrinsics.focalLengthMm > 0 &&
    intrinsics.physicalSizeMm &&
    intrinsics.physicalSizeMm.widthMm > 0 &&
    intrinsics.physicalSizeMm.heightMm > 0
  ) {
    sensorHFovRad = 2 * Math.atan(intrinsics.physicalSizeMm.widthMm / (2 * intrinsics.focalLengthMm));
    sensorVFovRad = 2 * Math.atan(intrinsics.physicalSizeMm.heightMm / (2 * intrinsics.focalLengthMm));
    source = 'camera2_focal_physical';
  }

  if (sensorHFovRad === null || sensorVFovRad === null || source === 'none') {
    return {
      status: 'UNCALIBRATED',
      horizontalFovDeg: null,
      verticalFovDeg: null,
      zoomRatio: safeZoom,
      source: 'none',
      reason: 'Camera2 did not expose intrinsic calibration or physical focal/sensor size.',
    };
  }

  // Align sensor FOV axes to the actual received video frame orientation (e.g., portrait swap).
  const activeW = intrinsics.activeArraySize?.width ?? intrinsics.physicalSizeMm?.widthMm ?? 0;
  const activeH = intrinsics.activeArraySize?.height ?? intrinsics.physicalSizeMm?.heightMm ?? 0;
  const sensorIsLandscape = activeW >= activeH;
  const videoIsLandscape = crop ? crop.videoWidth >= crop.videoHeight : sensorIsLandscape;

  let frameHFovRad = sensorHFovRad;
  let frameVFovRad = sensorVFovRad;
  if (crop && activeW > 0 && activeH > 0 && sensorIsLandscape !== videoIsLandscape) {
    frameHFovRad = sensorVFovRad;
    frameVFovRad = sensorHFovRad;
  }

  // Apply zoom ratio and object-cover visible crop fractions:
  //   tan(fov_effective / 2) = tan(fov_frame / 2) * visibleFraction / zoomRatio
  const visX = crop ? crop.visibleFractionX : 1;
  const visY = crop ? crop.visibleFractionY : 1;

  const effHFovRad = 2 * Math.atan((Math.tan(frameHFovRad / 2) * visX) / safeZoom);
  const effVFovRad = 2 * Math.atan((Math.tan(frameVFovRad / 2) * visY) / safeZoom);

  const horizontalFovDeg = (effHFovRad * 180) / Math.PI;
  const verticalFovDeg = (effVFovRad * 180) / Math.PI;

  if (
    !Number.isFinite(horizontalFovDeg) ||
    !Number.isFinite(verticalFovDeg) ||
    horizontalFovDeg <= 5 ||
    verticalFovDeg <= 5 ||
    horizontalFovDeg >= 160 ||
    verticalFovDeg >= 160
  ) {
    return {
      status: 'UNAVAILABLE',
      horizontalFovDeg: null,
      verticalFovDeg: null,
      zoomRatio: safeZoom,
      source: 'none',
      reason: 'Derived Camera2 preview FOV fell outside valid optical bounds.',
    };
  }

  return {
    status: source === 'camera2_intrinsics' ? 'CALIBRATED' : 'APPROXIMATE',
    horizontalFovDeg,
    verticalFovDeg,
    zoomRatio: safeZoom,
    source,
  };
}

// =====================================================================
// 3. ROLL-AWARE TILT GROUND-PLANE RAY PROJECTION
// =====================================================================

/**
 * Computes horizontal distance along a flat ground plane using Android's
 * `Sensor.TYPE_ROTATION_VECTOR` unit quaternion `[x, y, z, w?]`.
 *
 * Coordinate convention:
 * - Android world frame: +X East, +Y North, +Z Up (opposite gravity).
 * - Device frame: +X right, +Y up, +Z out of screen -> rear camera optical axis is `(0, 0, -1)`.
 * - Rotating `(0, 0, -1)` by unit quaternion `q = (x, y, z, w)` gives the world ray `r = (rx, ry, rz)`.
 * - Horizontal distance to flat floor plane `z = -cameraHeightMeters`:
 *     D = cameraHeightMeters * hypot(rx, ry) / (-rz)   when rz < 0
 *
 * Automatically handles pitch, roll, and arbitrary device orientation without Euler gimbal lock.
 */
export function computeTiltGroundDistanceFromRotationVector(params: {
  rotationVector: readonly number[];
  cameraHeightMeters: number;
}): TiltGroundDistanceResult {
  const { rotationVector, cameraHeightMeters } = params;
  if (!Number.isFinite(cameraHeightMeters) || cameraHeightMeters <= 0.1) {
    return {
      distanceM: null,
      depressionAngleDeg: null,
      rollDeg: null,
      status: 'UNAVAILABLE',
      source: 'none',
      reason: 'Camera height must be greater than 0.1 m.',
    };
  }
  if (!Array.isArray(rotationVector) || rotationVector.length < 3) {
    return {
      distanceM: null,
      depressionAngleDeg: null,
      rollDeg: null,
      status: 'UNAVAILABLE',
      source: 'none',
      reason: 'Rotation vector requires at least 3 components.',
    };
  }

  const x = rotationVector[0];
  const y = rotationVector[1];
  const z = rotationVector[2];
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    return {
      distanceM: null,
      depressionAngleDeg: null,
      rollDeg: null,
      status: 'UNAVAILABLE',
      source: 'none',
      reason: 'Rotation vector contains non-finite values.',
    };
  }

  let w =
    rotationVector.length >= 4 && Number.isFinite(rotationVector[3])
      ? rotationVector[3]
      : Math.sqrt(Math.max(0, 1 - (x * x + y * y + z * z)));

  const norm = Math.hypot(x, y, z, w);
  if (!Number.isFinite(norm) || norm < 0.5) {
    return {
      distanceM: null,
      depressionAngleDeg: null,
      rollDeg: null,
      status: 'UNAVAILABLE',
      source: 'none',
      reason: 'Rotation vector magnitude is invalid.',
    };
  }

  const qx = x / norm;
  const qy = y / norm;
  const qz = z / norm;
  const qw = w / norm;

  // Third column of rotation matrix R(q) corresponds to device +Z in world frame.
  // Rear camera optical ray is device -Z = -(R * [0, 0, 1]).
  const rx = -2 * (qx * qz + qy * qw);
  const ry = -2 * (qy * qz - qx * qw);
  const rz = -(1 - 2 * (qx * qx + qy * qy));

  // Device +X in world frame gives approximate horizon roll angle (sin(roll) = X_world.z).
  const xWorldZ = 2 * (qx * qz - qy * qw);
  const rollDeg = (Math.asin(Math.max(-1, Math.min(1, xWorldZ))) * 180) / Math.PI;

  // Camera must point downward toward the ground plane (rz < -0.05 ≈ > 2.9° depression).
  if (rz >= -0.05) {
    return {
      distanceM: null,
      depressionAngleDeg: (Math.asin(Math.max(-1, Math.min(1, -rz))) * 180) / Math.PI,
      rollDeg,
      status: 'UNAVAILABLE',
      source: 'native_rotation_vector',
      reason: 'Aim camera downward toward the floor plane.',
    };
  }

  const horizontalMag = Math.hypot(rx, ry);
  const distanceM = (cameraHeightMeters * horizontalMag) / -rz;
  const depressionAngleDeg = (Math.asin(Math.max(-1, Math.min(1, -rz))) * 180) / Math.PI;

  if (!Number.isFinite(distanceM) || distanceM < 0) {
    return {
      distanceM: null,
      depressionAngleDeg,
      rollDeg,
      status: 'UNAVAILABLE',
      source: 'native_rotation_vector',
      reason: 'Tilt projection produced an invalid distance.',
    };
  }

  return {
    distanceM: Math.max(0.1, Math.min(150, distanceM)),
    depressionAngleDeg,
    rollDeg,
    status: 'APPROXIMATE',
    source: 'native_rotation_vector',
  };
}

/**
 * Computes horizontal ground-plane distance from Web `DeviceOrientationEvent`
 * Euler angles (`beta` pitch, `gamma` roll) in degrees, accounting for roll.
 *
 * Angle convention (portrait upright):
 * - beta = 0° (flat face-up, rear camera pointing straight down at floor).
 * - beta = 90° (upright pointing at horizon).
 * - gamma = 0° (zero sideways roll).
 * - World vertical component of rear-camera optical axis (-Z_device):
 *     rz = -cos(beta) * cos(gamma)
 * - Ground distance:
 *     D = cameraHeightMeters * sqrt(1 - rz^2) / (-rz)
 *   When gamma = 0°, this reduces identically to `cameraHeightMeters * tan(beta)`.
 */
export function computeTiltGroundDistanceFromEuler(params: {
  betaDeg: number;
  gammaDeg?: number;
  cameraHeightMeters: number;
  source?: TiltGroundDistanceResult['source'];
}): TiltGroundDistanceResult {
  const { betaDeg, gammaDeg = 0, cameraHeightMeters, source = 'device_orientation' } = params;
  if (!Number.isFinite(cameraHeightMeters) || cameraHeightMeters <= 0.1) {
    return {
      distanceM: null,
      depressionAngleDeg: null,
      rollDeg: null,
      status: 'UNAVAILABLE',
      source,
      reason: 'Camera height must be greater than 0.1 m.',
    };
  }
  if (!Number.isFinite(betaDeg) || !Number.isFinite(gammaDeg)) {
    return {
      distanceM: null,
      depressionAngleDeg: null,
      rollDeg: null,
      status: 'UNAVAILABLE',
      source,
      reason: 'Orientation angles must be finite numbers.',
    };
  }

  const betaRad = (betaDeg * Math.PI) / 180;
  const gammaRad = (gammaDeg * Math.PI) / 180;
  const rz = -Math.cos(betaRad) * Math.cos(gammaRad);
  const depressionAngleDeg = (Math.asin(Math.max(-1, Math.min(1, -rz))) * 180) / Math.PI;

  // Reject upward, inverted, or horizon-grazing orientations (< ~3° below horizon).
  if (rz >= -0.05) {
    return {
      distanceM: null,
      depressionAngleDeg,
      rollDeg: gammaDeg,
      status: 'UNAVAILABLE',
      source,
      reason: 'Aim camera downward toward the floor plane.',
    };
  }

  const sinAlpha = Math.max(0, Math.min(1, -rz));
  const cosAlpha = Math.sqrt(Math.max(0, 1 - sinAlpha * sinAlpha));
  const distanceM = (cameraHeightMeters * cosAlpha) / sinAlpha;

  if (!Number.isFinite(distanceM) || distanceM <= 0) {
    return {
      distanceM: null,
      depressionAngleDeg,
      rollDeg: gammaDeg,
      status: 'UNAVAILABLE',
      source,
      reason: 'Calculated ground distance is invalid.',
    };
  }

  return {
    distanceM: Math.max(0.1, Math.min(150, distanceM)),
    depressionAngleDeg,
    rollDeg: gammaDeg,
    status: 'APPROXIMATE',
    source,
  };
}

// =====================================================================
// 4. SPEED BASELINE STATE MACHINE (QUIET-FRAME RESET, DUPLICATE REJECT)
// =====================================================================

export interface MotionBaselineSampleInput {
  /** Frame media timestamp in milliseconds (e.g., requestVideoFrameCallback mediaTime * 1000 or video.currentTime * 1000). */
  readonly frameTimeMs: number;
  /** Unique monotonically increasing frame key (e.g., presentedFrames or mediaTime). */
  readonly frameKey: number;
  readonly motionEnergy: number;
  readonly centroidX: number;
  readonly centroidY: number;
  readonly hasValidMotion: boolean;
  readonly planeDistanceM: number;
  /** Effective horizontal FOV of the visible preview, or null if uncalibrated. */
  readonly horizontalFovDeg: number | null;
  /** Effective vertical FOV of the visible preview, or null if uncalibrated. */
  readonly verticalFovDeg: number | null;
  /** Visible preview aspect ratio (width / height). */
  readonly aspectRatio: number;
  /** Optional native gyroscope angular rate magnitude (rad/s) to flag uncompensated camera rotation. */
  readonly gyroAngularRateRadPerSec?: number | null;
  readonly minEnergy?: number;
  readonly minDeltaSec?: number;
  readonly maxDeltaSec?: number;
}

export interface MotionBaselineUpdate {
  readonly accepted: boolean;
  readonly duplicateFrame: boolean;
  readonly instantaneousMps: number;
  readonly smoothedMps: number;
  readonly status: SpeedBaselineStatus;
}

/**
 * Deterministic stateful baseline tracker for the Phase 03.1 Speed HUD.
 * Fixes verified Phase 03.1 defects WITHOUT introducing Phase 04 algorithms:
 * - Rejects duplicate/stale video frames via `frameKey` and `frameTimeMs`.
 * - Rejects invalid or excessively large `dt`.
 * - Clears `prevCentroid` on quiet frames (never stores `(0.5, 0.5)`!).
 * - Requires two consecutive valid moving frames after silence before reporting velocity.
 * - Scales X and Y displacements separately using horizontal and vertical spans.
 * - Flags `CAMERA_MOVING_UNCOMPENSATED` when gyroscope reports rotation.
 */
export class MotionBaselineTracker {
  private lastFrameKey: number | null = null;
  private lastFrameTimeMs: number | null = null;
  private prevValidCentroid: { x: number; y: number; timeMs: number } | null = null;
  private smoothSpeedMps = 0;

  public reset(): void {
    this.lastFrameKey = null;
    this.lastFrameTimeMs = null;
    this.prevValidCentroid = null;
    this.smoothSpeedMps = 0;
  }

  public getSmoothedSpeedMps(): number {
    return this.smoothSpeedMps;
  }

  public processSample(input: MotionBaselineSampleInput): MotionBaselineUpdate {
    const {
      frameTimeMs,
      frameKey,
      motionEnergy,
      centroidX,
      centroidY,
      hasValidMotion,
      planeDistanceM,
      horizontalFovDeg,
      verticalFovDeg,
      aspectRatio,
      gyroAngularRateRadPerSec = null,
      minEnergy = 0.012,
      minDeltaSec = 0.015,
      maxDeltaSec = 1.5,
    } = input;

    if (!Number.isFinite(frameTimeMs) || !Number.isFinite(frameKey)) {
      return {
        accepted: false,
        duplicateFrame: false,
        instantaneousMps: 0,
        smoothedMps: this.smoothSpeedMps,
        status: 'UNAVAILABLE',
      };
    }

    // Reject duplicate or out-of-order frames.
    if (this.lastFrameKey !== null && frameKey === this.lastFrameKey) {
      return {
        accepted: false,
        duplicateFrame: true,
        instantaneousMps: 0,
        smoothedMps: this.smoothSpeedMps,
        status: this.prevValidCentroid ? 'ESTIMATED' : 'WAITING_FOR_FRAMES',
      };
    }
    if (this.lastFrameTimeMs !== null && frameTimeMs <= this.lastFrameTimeMs) {
      return {
        accepted: false,
        duplicateFrame: true,
        instantaneousMps: 0,
        smoothedMps: this.smoothSpeedMps,
        status: 'WAITING_FOR_FRAMES',
      };
    }

    this.lastFrameKey = frameKey;
    this.lastFrameTimeMs = frameTimeMs;

    // Quiet frame: invalidate previous centroid cleanly (NEVER overwrite with 0.5, 0.5!).
    if (
      !hasValidMotion ||
      !Number.isFinite(motionEnergy) ||
      motionEnergy < minEnergy ||
      !Number.isFinite(centroidX) ||
      !Number.isFinite(centroidY)
    ) {
      this.prevValidCentroid = null;
      this.smoothSpeedMps = this.smoothSpeedMps * 0.45;
      if (this.smoothSpeedMps < 0.04) this.smoothSpeedMps = 0;
      return {
        accepted: true,
        duplicateFrame: false,
        instantaneousMps: 0,
        smoothedMps: this.smoothSpeedMps,
        status: 'NO_MOTION',
      };
    }

    // Flag uncompensated camera rotation when native gyroscope reports active turning (> ~20 deg/s).
    const cameraRotating =
      typeof gyroAngularRateRadPerSec === 'number' &&
      Number.isFinite(gyroAngularRateRadPerSec) &&
      gyroAngularRateRadPerSec > 0.35;

    // First valid moving frame after silence: seed anchor, do NOT compute jump velocity yet.
    const prev = this.prevValidCentroid;
    this.prevValidCentroid = { x: centroidX, y: centroidY, timeMs: frameTimeMs };

    if (!prev) {
      return {
        accepted: true,
        duplicateFrame: false,
        instantaneousMps: 0,
        smoothedMps: this.smoothSpeedMps,
        status: cameraRotating ? 'CAMERA_MOVING_UNCOMPENSATED' : 'WAITING_FOR_FRAMES',
      };
    }

    const deltaSec = (frameTimeMs - prev.timeMs) / 1000;
    if (!Number.isFinite(deltaSec) || deltaSec < minDeltaSec || deltaSec > maxDeltaSec) {
      return {
        accepted: true,
        duplicateFrame: false,
        instantaneousMps: 0,
        smoothedMps: this.smoothSpeedMps,
        status: 'LOW_CONFIDENCE',
      };
    }

    if (cameraRotating) {
      this.smoothSpeedMps = 0;
      return {
        accepted: true,
        duplicateFrame: false,
        instantaneousMps: 0,
        smoothedMps: 0,
        status: 'CAMERA_MOVING_UNCOMPENSATED',
      };
    }

    const hasRealFov =
      horizontalFovDeg !== null &&
      verticalFovDeg !== null &&
      Number.isFinite(horizontalFovDeg) &&
      Number.isFinite(verticalFovDeg) &&
      horizontalFovDeg > 5 &&
      verticalFovDeg > 5;

    if (!hasRealFov || !Number.isFinite(planeDistanceM) || planeDistanceM <= 0.1) {
      return {
        accepted: true,
        duplicateFrame: false,
        instantaneousMps: 0,
        smoothedMps: 0,
        status: 'UNCALIBRATED',
      };
    }

    const safeAspect = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 16 / 9;
    const hFovRad = (Math.max(5, Math.min(160, horizontalFovDeg)) * Math.PI) / 180;
    const vFovRad = (Math.max(5, Math.min(160, verticalFovDeg)) * Math.PI) / 180;

    // Separate horizontal and vertical world spans so Y displacement is never overstated!
    const horizontalSpanM = 2 * planeDistanceM * Math.tan(hFovRad / 2);
    const verticalSpanM =
      Number.isFinite(vFovRad) && vFovRad > 0
        ? 2 * planeDistanceM * Math.tan(vFovRad / 2)
        : horizontalSpanM / safeAspect;

    const dxNorm = centroidX - prev.x;
    const dyNorm = centroidY - prev.y;
    const deltaNormMag = Math.hypot(dxNorm, dyNorm);

    if (deltaNormMag < 0.008) {
      this.smoothSpeedMps = this.smoothSpeedMps * 0.62;
      if (this.smoothSpeedMps < 0.04) this.smoothSpeedMps = 0;
      return {
        accepted: true,
        duplicateFrame: false,
        instantaneousMps: 0,
        smoothedMps: this.smoothSpeedMps,
        status: 'NO_MOTION',
      };
    }

    const dxMeters = dxNorm * horizontalSpanM;
    const dyMeters = dyNorm * verticalSpanM;
    const metersMoved = Math.hypot(dxMeters, dyMeters);
    const instantaneousMps = Math.min(250, Math.max(0, metersMoved / deltaSec));

    this.smoothSpeedMps = this.smoothSpeedMps * 0.62 + instantaneousMps * 0.38;
    if (this.smoothSpeedMps < 0.04) this.smoothSpeedMps = 0;

    return {
      accepted: true,
      duplicateFrame: false,
      instantaneousMps,
      smoothedMps: this.smoothSpeedMps,
      status: motionEnergy >= 0.02 ? 'ESTIMATED' : 'LOW_CONFIDENCE',
    };
  }
}
