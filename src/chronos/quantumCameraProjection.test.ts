import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAnalysisDimensions,
  computeObjectCoverCrop,
  computeTiltGroundDistanceFromEuler,
  computeTiltGroundDistanceFromRotationVector,
  deriveCalibratedPreviewFov,
  mapAnalysisToOverlay,
  mapNormalizedToCanvas,
  mapPreviewToVideo,
  mapVideoToPreview,
  MotionBaselineTracker,
} from './quantumCameraProjection';
import {
  computeFrameMotionDelta,
  estimateDistanceFromTiltMeters,
  estimateVelocityMps,
} from './quantumArMath';
import {
  createUnavailableCameraIntrinsics,
  parseQuantumSensorStateEvent,
  type QuantumCameraIntrinsicsResponse,
} from '../lib/nativeBridge';

function approxEqual(actual: number, expected: number, tolerance = 1e-3, label = ''): void {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label} expected ${expected} ± ${tolerance}, got ${actual}`,
  );
}

// =====================================================================
// 1. OBJECT-COVER CROP & COORDINATE PROJECTION
// =====================================================================

test('computeObjectCoverCrop crops sides when video is wider than container (16:9 in 16:10)', () => {
  const crop = computeObjectCoverCrop(1280, 720, 640, 400);
  assert.ok(crop !== null);
  assert.equal(crop.orientation, 'landscape');
  approxEqual(crop.sy, 0, 1e-4, 'sy');
  approxEqual(crop.sHeight, 720, 1e-4, 'sHeight');
  approxEqual(crop.sWidth, 1152, 0.01, 'sWidth');
  approxEqual(crop.sx, 64, 0.01, 'sx');
  approxEqual(crop.visibleFractionX, 1152 / 1280, 1e-4, 'visibleFractionX');
  approxEqual(crop.visibleFractionY, 1, 1e-4, 'visibleFractionY');
});

test('computeObjectCoverCrop crops top/bottom for portrait video in landscape container', () => {
  const crop = computeObjectCoverCrop(720, 1280, 640, 400);
  assert.ok(crop !== null);
  assert.equal(crop.orientation, 'landscape');
  approxEqual(crop.sx, 0, 1e-4, 'sx');
  approxEqual(crop.sWidth, 720, 1e-4, 'sWidth');
  approxEqual(crop.sHeight, 450, 0.01, 'sHeight');
  approxEqual(crop.sy, (1280 - 450) / 2, 0.01, 'sy');
  approxEqual(crop.visibleFractionX, 1, 1e-4, 'visibleFractionX');
  approxEqual(crop.visibleFractionY, 450 / 1280, 1e-4, 'visibleFractionY');
});

test('computeObjectCoverCrop handles 4:3 sensor stream inside 16:9 container', () => {
  const crop = computeObjectCoverCrop(1600, 1200, 960, 540);
  assert.ok(crop !== null);
  approxEqual(crop.sx, 0, 1e-4);
  approxEqual(crop.sWidth, 1600, 1e-4);
  approxEqual(crop.sHeight, 900, 0.01);
  approxEqual(crop.sy, 150, 0.01);
  approxEqual(crop.visibleFractionY, 0.75, 1e-4);
});

test('computeObjectCoverCrop rejects invalid/zero dimensions', () => {
  assert.equal(computeObjectCoverCrop(0, 720, 640, 360), null);
  assert.equal(computeObjectCoverCrop(1280, -1, 640, 360), null);
  assert.equal(computeObjectCoverCrop(1280, 720, 0, 360), null);
  assert.equal(computeObjectCoverCrop(Number.NaN, 720, 640, 360), null);
});

test('mapVideoToPreview and mapPreviewToVideo round-trip accurately', () => {
  const crop = computeObjectCoverCrop(1280, 720, 640, 400)!;
  const previewPt = mapVideoToPreview(640, 360, crop)!;
  approxEqual(previewPt.x, 320, 0.01);
  approxEqual(previewPt.y, 200, 0.01);

  const videoPt = mapPreviewToVideo(160, 100, crop)!;
  const roundTrip = mapVideoToPreview(videoPt.x, videoPt.y, crop)!;
  approxEqual(roundTrip.x, 160, 1e-4);
  approxEqual(roundTrip.y, 100, 1e-4);
});

test('computeAnalysisDimensions and mapAnalysisToOverlay preserve visible crop aspect', () => {
  const landscapeCrop = computeObjectCoverCrop(1280, 720, 800, 500)!;
  const analysisLand = computeAnalysisDimensions(landscapeCrop, 160);
  assert.equal(analysisLand.width, 160);
  assert.equal(analysisLand.height, 100);

  const portraitCrop = computeObjectCoverCrop(720, 1280, 400, 640)!;
  const analysisPort = computeAnalysisDimensions(portraitCrop, 160);
  assert.equal(analysisPort.height, 160);
  assert.equal(analysisPort.width, 100);

  const overlayPt = mapAnalysisToOverlay(80, 50, analysisLand, 800, 500)!;
  approxEqual(overlayPt.x, 400, 0.01);
  approxEqual(overlayPt.y, 250, 0.01);

  const normPt = mapNormalizedToCanvas(0.25, 0.75, 800, 500)!;
  approxEqual(normPt.x, 200, 0.01);
  approxEqual(normPt.y, 375, 0.01);
});

// =====================================================================
// 2. CAMERA2 INTRINSICS -> EFFECTIVE PREVIEW FOV (NO FABRICATION)
// =====================================================================

function makeMockIntrinsics(
  overrides: Partial<QuantumCameraIntrinsicsResponse> = {},
): QuantumCameraIntrinsicsResponse {
  return {
    ok: true,
    status: 'supported',
    cameraId: '0',
    lensFacing: 'back',
    sensorOrientationDeg: 90,
    hardwareLevel: 'full',
    focalLengthMm: 4.5,
    availableFocalLengthsMm: [4.5],
    availableApertures: [1.8],
    maxDigitalZoom: 8,
    zoomRatioRange: { min: 1, max: 8 },
    activeArraySize: { left: 0, top: 0, right: 4000, bottom: 3000, width: 4000, height: 3000 },
    pixelArraySize: { width: 4000, height: 3000 },
    physicalSizeMm: { widthMm: 6.4, heightMm: 4.8 },
    intrinsicCalibrationStatus: 'supported',
    intrinsicCalibration: [3000, 3000, 2000, 1500, 0],
    intrinsicCalibrationMatrix: [
      [3000, 0, 2000],
      [0, 3000, 1500],
      [0, 0, 1],
    ],
    lensDistortionStatus: 'unavailable',
    lensDistortionSource: 'unavailable',
    lensDistortion: null,
    ...overrides,
  };
}

test('deriveCalibratedPreviewFov returns CALIBRATED from Camera2 intrinsic matrix + crop + zoom', () => {
  const intrinsics = makeMockIntrinsics();
  const crop = computeObjectCoverCrop(1600, 1200, 960, 540)!; // visibleFractionY = 0.75
  const fov1x = deriveCalibratedPreviewFov({ intrinsics, crop, zoomRatio: 1 });
  assert.equal(fov1x.status, 'CALIBRATED');
  assert.equal(fov1x.source, 'camera2_intrinsics');
  assert.ok(fov1x.horizontalFovDeg !== null && fov1x.verticalFovDeg !== null);

  // At fx=3000, w=4000: full hFOV = 2*atan(4000/6000) ≈ 67.38°
  approxEqual(fov1x.horizontalFovDeg, 67.3801, 0.05, '1x hFOV');
  // Full vFOV = 2*atan(3000/6000) ≈ 53.13° -> cropped by 0.75 => 2*atan(0.5*0.75) ≈ 41.11°
  approxEqual(fov1x.verticalFovDeg, 41.1121, 0.05, '1x cropped vFOV');

  const fov2x = deriveCalibratedPreviewFov({ intrinsics, crop, zoomRatio: 2 });
  assert.equal(fov2x.status, 'CALIBRATED');
  assert.ok(fov2x.horizontalFovDeg! < fov1x.horizontalFovDeg!);
  assert.ok(fov2x.verticalFovDeg! < fov1x.verticalFovDeg!);
});

test('deriveCalibratedPreviewFov swaps axes when portrait stream uses landscape sensor', () => {
  const intrinsics = makeMockIntrinsics();
  const portCrop = computeObjectCoverCrop(720, 1280, 450, 800)!;
  const fov = deriveCalibratedPreviewFov({ intrinsics, crop: portCrop, zoomRatio: 1 });
  assert.equal(fov.status, 'CALIBRATED');
  assert.ok(fov.verticalFovDeg! > fov.horizontalFovDeg!);
});

test('deriveCalibratedPreviewFov falls back to APPROXIMATE with focal length + physical size', () => {
  const intrinsics = makeMockIntrinsics({
    intrinsicCalibrationStatus: 'unavailable',
    intrinsicCalibration: null,
    intrinsicCalibrationMatrix: null,
  });
  const fov = deriveCalibratedPreviewFov({ intrinsics, crop: null, zoomRatio: 1 });
  assert.equal(fov.status, 'APPROXIMATE');
  assert.equal(fov.source, 'camera2_focal_physical');
  assert.ok(fov.horizontalFovDeg !== null && fov.verticalFovDeg !== null);
});

test('deriveCalibratedPreviewFov NEVER fabricates FOV when intrinsics/metadata are absent', () => {
  const unavail = createUnavailableCameraIntrinsics();
  const r1 = deriveCalibratedPreviewFov({ intrinsics: unavail, crop: null });
  assert.equal(r1.status, 'UNAVAILABLE');
  assert.equal(r1.horizontalFovDeg, null);
  assert.equal(r1.verticalFovDeg, null);

  const missingMeta = makeMockIntrinsics({
    intrinsicCalibrationStatus: 'unavailable',
    intrinsicCalibration: null,
    intrinsicCalibrationMatrix: null,
    focalLengthMm: null,
    physicalSizeMm: null,
  });
  const r2 = deriveCalibratedPreviewFov({ intrinsics: missingMeta, crop: null });
  assert.equal(r2.status, 'UNCALIBRATED');
  assert.equal(r2.horizontalFovDeg, null);
  assert.equal(r2.verticalFovDeg, null);
});

// =====================================================================
// 3. ROLL-AWARE TILT GROUND PLANE (EULER & QUATERNION ROTATION VECTOR)
// =====================================================================

test('computeTiltGroundDistanceFromEuler matches H*tan(beta) at zero roll and compensates roll', () => {
  const flat45 = computeTiltGroundDistanceFromEuler({
    cameraHeightMeters: 1.5,
    betaDeg: 45,
    gammaDeg: 0,
  });
  assert.equal(flat45.status, 'APPROXIMATE');
  assert.ok(flat45.distanceM !== null);
  approxEqual(flat45.distanceM, 1.5, 0.01, '45deg zero roll');

  // With roll gamma=30°, depression decreases so ground hit moves farther out
  const rolled = computeTiltGroundDistanceFromEuler({
    cameraHeightMeters: 1.5,
    betaDeg: 45,
    gammaDeg: 30,
  });
  assert.ok(rolled.distanceM !== null);
  assert.ok(rolled.distanceM > flat45.distanceM);

  // Wrapper in quantumArMath.ts preserves gamma support
  const wrapped = estimateDistanceFromTiltMeters({
    cameraHeightMeters: 1.5,
    betaDeg: 45,
    gammaDeg: 30,
  });
  assert.equal(wrapped, rolled.distanceM);

  // Aiming at/above horizon returns UNAVAILABLE
  const horizon = computeTiltGroundDistanceFromEuler({
    cameraHeightMeters: 1.5,
    betaDeg: 90,
    gammaDeg: 0,
  });
  assert.equal(horizon.status, 'UNAVAILABLE');
  assert.equal(horizon.distanceM, null);
});

test('computeTiltGroundDistanceFromRotationVector computes ground ray from unit quaternion', () => {
  // Identity quaternion [0,0,0,1] -> camera -Z points straight down -> distance near floor clamp (0.1)
  const straightDown = computeTiltGroundDistanceFromRotationVector({
    rotationVector: [0, 0, 0, 1],
    cameraHeightMeters: 1.5,
  });
  assert.equal(straightDown.status, 'APPROXIMATE');
  assert.equal(straightDown.source, 'native_rotation_vector');
  approxEqual(straightDown.distanceM!, 0.1, 0.01);

  // 45° pitch around X axis: q = [sin(22.5°), 0, 0, cos(22.5°)]
  const s = Math.sin((22.5 * Math.PI) / 180);
  const c = Math.cos((22.5 * Math.PI) / 180);
  const pitch45 = computeTiltGroundDistanceFromRotationVector({
    rotationVector: [s, 0, 0, c],
    cameraHeightMeters: 1.5,
  });
  approxEqual(pitch45.distanceM!, 1.5, 0.01, 'quaternion 45deg pitch');

  // 3-element rotation vector infers w cleanly
  const pitch45NoW = computeTiltGroundDistanceFromRotationVector({
    rotationVector: [s, 0, 0],
    cameraHeightMeters: 1.5,
  });
  approxEqual(pitch45NoW.distanceM!, 1.5, 0.01);

  // Pointing horizontally (90° pitch around X) -> UNAVAILABLE
  const s90 = Math.sin((45 * Math.PI) / 180);
  const c90 = Math.cos((45 * Math.PI) / 180);
  const horizon = computeTiltGroundDistanceFromRotationVector({
    rotationVector: [s90, 0, 0, c90],
    cameraHeightMeters: 1.5,
  });
  assert.equal(horizon.status, 'UNAVAILABLE');
  assert.equal(horizon.distanceM, null);

  // Invalid / NaN quaternion rejected cleanly
  assert.equal(
    computeTiltGroundDistanceFromRotationVector({
      rotationVector: [Number.NaN, 0, 0, 1],
      cameraHeightMeters: 1.5,
    }).status,
    'UNAVAILABLE',
  );
  assert.equal(
    computeTiltGroundDistanceFromRotationVector({
      rotationVector: [0, 0, 0, 0],
      cameraHeightMeters: 1.5,
    }).status,
    'UNAVAILABLE',
  );
});

// =====================================================================
// 4. SPEED BASELINE: SEPARATE X/Y, QUIET-FRAME RESET, DUPLICATE REJECT
// =====================================================================

test('estimateVelocityMps scales horizontal and vertical displacements separately on 16:9', () => {
  const vx = estimateVelocityMps({
    deltaNormX: 0.1,
    deltaNormY: 0,
    deltaSec: 0.5,
    planeDistanceM: 4,
    horizontalFovDeg: 68,
    aspectRatio: 16 / 9,
    motionEnergy: 0.08,
  });
  const vy = estimateVelocityMps({
    deltaNormX: 0,
    deltaNormY: 0.1,
    deltaSec: 0.5,
    planeDistanceM: 4,
    horizontalFovDeg: 68,
    aspectRatio: 16 / 9,
    motionEnergy: 0.08,
  });
  assert.ok(vx > 0 && vy > 0);
  // Ratio must match 16/9 rather than 1.0 (fixes 1.78x vertical overestimation bug!)
  approxEqual(vx / vy, 16 / 9, 0.01, 'horizontal/vertical velocity ratio');
});

test('computeFrameMotionDelta sets hasValidMotion=false on quiet frames', () => {
  const empty = new Uint8ClampedArray(16 * 16 * 4);
  const res = computeFrameMotionDelta(empty, empty, 16, 16, 26);
  assert.equal(res.hasValidMotion, false);
  assert.equal(res.changedPixels, 0);
  assert.equal(res.motionEnergy, 0);
});

test('MotionBaselineTracker prevents quiet-frame (0.5,0.5) spike and requires 2 consecutive moving frames', () => {
  const tracker = new MotionBaselineTracker();

  // Frame 1: quiet -> NO_MOTION
  const f1 = tracker.processSample({
    frameTimeMs: 100,
    frameKey: 1,
    motionEnergy: 0,
    centroidX: 0.5,
    centroidY: 0.5,
    hasValidMotion: false,
    planeDistanceM: 3,
    horizontalFovDeg: 60,
    verticalFovDeg: 36,
    aspectRatio: 16 / 9,
  });
  assert.equal(f1.status, 'NO_MOTION');
  assert.equal(f1.smoothedMps, 0);

  // Frame 2: motion suddenly appears at far edge (0.95, 0.5) -> must seed anchor, NO spike!
  const f2 = tracker.processSample({
    frameTimeMs: 200,
    frameKey: 2,
    motionEnergy: 0.08,
    centroidX: 0.95,
    centroidY: 0.5,
    hasValidMotion: true,
    planeDistanceM: 3,
    horizontalFovDeg: 60,
    verticalFovDeg: 36,
    aspectRatio: 16 / 9,
  });
  assert.equal(f2.status, 'WAITING_FOR_FRAMES');
  assert.equal(f2.instantaneousMps, 0);
  assert.equal(f2.smoothedMps, 0);

  // Frame 3: duplicate frameKey rejected cleanly
  const fDup = tracker.processSample({
    frameTimeMs: 300,
    frameKey: 2,
    motionEnergy: 0.08,
    centroidX: 0.9,
    centroidY: 0.5,
    hasValidMotion: true,
    planeDistanceM: 3,
    horizontalFovDeg: 60,
    verticalFovDeg: 36,
    aspectRatio: 16 / 9,
  });
  assert.equal(fDup.accepted, false);
  assert.equal(fDup.duplicateFrame, true);

  // Frame 4: valid second moving frame -> ESTIMATED velocity from 0.95 -> 0.85
  const f4 = tracker.processSample({
    frameTimeMs: 300,
    frameKey: 3,
    motionEnergy: 0.08,
    centroidX: 0.85,
    centroidY: 0.5,
    hasValidMotion: true,
    planeDistanceM: 3,
    horizontalFovDeg: 60,
    verticalFovDeg: 36,
    aspectRatio: 16 / 9,
  });
  assert.equal(f4.status, 'ESTIMATED');
  // horizontalSpan = 2 * 3 * tan(30°) = 3.4641m; 0.1 * 3.4641 / 0.1s = 3.4641 m/s
  approxEqual(f4.instantaneousMps, 3.4641, 0.02, 'instantaneous velocity');

  // Frame 5: quiet frame clears anchor
  const f5 = tracker.processSample({
    frameTimeMs: 400,
    frameKey: 4,
    motionEnergy: 0,
    centroidX: 0.5,
    centroidY: 0.5,
    hasValidMotion: false,
    planeDistanceM: 3,
    horizontalFovDeg: 60,
    verticalFovDeg: 36,
    aspectRatio: 16 / 9,
  });
  assert.equal(f5.status, 'NO_MOTION');

  // Frame 6: resuming at far left (0.05) must NOT spike against old centroid or (0.5, 0.5)!
  const f6 = tracker.processSample({
    frameTimeMs: 500,
    frameKey: 5,
    motionEnergy: 0.08,
    centroidX: 0.05,
    centroidY: 0.5,
    hasValidMotion: true,
    planeDistanceM: 3,
    horizontalFovDeg: 60,
    verticalFovDeg: 36,
    aspectRatio: 16 / 9,
  });
  assert.equal(f6.status, 'WAITING_FOR_FRAMES');
  assert.equal(f6.instantaneousMps, 0);
});

test('MotionBaselineTracker flags CAMERA_MOVING_UNCOMPENSATED, UNCALIBRATED, and invalid dt', () => {
  const tracker = new MotionBaselineTracker();

  // Seed anchor
  tracker.processSample({
    frameTimeMs: 100,
    frameKey: 1,
    motionEnergy: 0.08,
    centroidX: 0.4,
    centroidY: 0.5,
    hasValidMotion: true,
    planeDistanceM: 3,
    horizontalFovDeg: 60,
    verticalFovDeg: 36,
    aspectRatio: 16 / 9,
  });

  // Active gyro rotation -> CAMERA_MOVING_UNCOMPENSATED
  const gyroWarn = tracker.processSample({
    frameTimeMs: 200,
    frameKey: 2,
    motionEnergy: 0.08,
    centroidX: 0.5,
    centroidY: 0.5,
    hasValidMotion: true,
    planeDistanceM: 3,
    horizontalFovDeg: 60,
    verticalFovDeg: 36,
    aspectRatio: 16 / 9,
    gyroAngularRateRadPerSec: 0.8,
  });
  assert.equal(gyroWarn.status, 'CAMERA_MOVING_UNCOMPENSATED');
  assert.equal(gyroWarn.smoothedMps, 0);

  // Missing real FOV -> UNCALIBRATED
  const uncal = tracker.processSample({
    frameTimeMs: 300,
    frameKey: 3,
    motionEnergy: 0.08,
    centroidX: 0.6,
    centroidY: 0.5,
    hasValidMotion: true,
    planeDistanceM: 3,
    horizontalFovDeg: null,
    verticalFovDeg: null,
    aspectRatio: 16 / 9,
  });
  assert.equal(uncal.status, 'UNCALIBRATED');
  assert.equal(uncal.smoothedMps, 0);

  // Huge frame gap (> 1.5s) -> LOW_CONFIDENCE
  const stale = tracker.processSample({
    frameTimeMs: 3000,
    frameKey: 4,
    motionEnergy: 0.08,
    centroidX: 0.7,
    centroidY: 0.5,
    hasValidMotion: true,
    planeDistanceM: 3,
    horizontalFovDeg: 60,
    verticalFovDeg: 36,
    aspectRatio: 16 / 9,
  });
  assert.equal(stale.status, 'LOW_CONFIDENCE');
  assert.equal(stale.instantaneousMps, 0);

  // Out-of-order / non-increasing timestamp rejected
  const back = tracker.processSample({
    frameTimeMs: 2500,
    frameKey: 5,
    motionEnergy: 0.08,
    centroidX: 0.75,
    centroidY: 0.5,
    hasValidMotion: true,
    planeDistanceM: 3,
    horizontalFovDeg: 60,
    verticalFovDeg: 36,
    aspectRatio: 16 / 9,
  });
  assert.equal(back.accepted, false);
  assert.equal(back.duplicateFrame, true);
});

// =====================================================================
// 5. NATIVE SENSOR LIFECYCLE STATE PARSER
// =====================================================================

test('parseQuantumSensorStateEvent parses valid events and rejects malformed payloads', () => {
  assert.deepEqual(parseQuantumSensorStateEvent({ streaming: false, reason: 'paused' }), {
    streaming: false,
    reason: 'paused',
  });
  assert.deepEqual(parseQuantumSensorStateEvent({ streaming: true, reason: 'resumed' }), {
    streaming: true,
    reason: 'resumed',
  });
  assert.deepEqual(parseQuantumSensorStateEvent({ streaming: false, reason: 'other' }), {
    streaming: false,
    reason: 'unknown',
  });
  assert.equal(parseQuantumSensorStateEvent(null), null);
  assert.equal(parseQuantumSensorStateEvent({ streaming: 'yes' }), null);
});
