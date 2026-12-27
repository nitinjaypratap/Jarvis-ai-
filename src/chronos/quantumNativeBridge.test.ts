import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getQuantumAvailableSensors,
  getQuantumCameraIntrinsics,
  getQuantumCapabilities,
  parseQuantumAvailableSensorsResponse,
  parseQuantumCameraIntrinsicsResponse,
  parseQuantumCapabilitiesResponse,
  parseQuantumSensorEvent,
  startQuantumSensorStream,
  stopQuantumSensorStream,
  subscribeQuantumSensorEvents,
  type QuantumSensorEvent,
} from '../lib/nativeBridge';
import { resolveApiUrl } from '../lib/api';

function withMockWindow(mockWin: Record<string, unknown> | undefined, fn: () => void): void {
  const g = globalThis as unknown as { window?: unknown };
  const prev = g.window;
  if (mockWin === undefined) {
    delete g.window;
  } else {
    g.window = mockWin;
  }
  try {
    fn();
  } finally {
    if (prev === undefined) {
      delete g.window;
    } else {
      g.window = prev;
    }
  }
}

function createFakeEventTarget() {
  const listeners = new Map<string, Set<(ev: Event) => void>>();
  return {
    addEventListener(type: string, cb: (ev: Event) => void) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(cb);
    },
    removeEventListener(type: string, cb: (ev: Event) => void) {
      listeners.get(type)?.delete(cb);
    },
    dispatchEvent(ev: { type: string; detail?: unknown }) {
      const set = listeners.get(ev.type);
      if (!set) return true;
      for (const cb of set) {
        cb(ev as unknown as Event);
      }
      return true;
    },
    count(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

test('web mode without native bridge returns safe unavailable responses without throwing', () => {
  withMockWindow(undefined, () => {
    const caps = getQuantumCapabilities();
    assert.equal(caps.ok, false);
    assert.equal(caps.platform, 'web');
    assert.equal(caps.arCoreAvailability, 'unavailable');
    assert.equal(caps.camera2Status, 'unavailable');
    assert.equal(caps.depthApiStatus, 'unavailable');
    assert.equal(caps.depthApiActive, false);
    assert.equal(caps.availableSensors.gyroscope.available, false);

    const intr = getQuantumCameraIntrinsics();
    assert.equal(intr.ok, false);
    assert.equal(intr.status, 'unavailable');
    assert.equal(intr.intrinsicCalibration, null);
    assert.equal(intr.lensDistortion, null);

    const sensors = getQuantumAvailableSensors();
    assert.equal(sensors.ok, false);
    assert.equal(sensors.status, 'unavailable');

    const stream = startQuantumSensorStream({ intervalMs: 25 });
    assert.equal(stream.ok, false);
    assert.equal(stream.streaming, false);

    const stopped = stopQuantumSensorStream();
    assert.equal(stopped.ok, true);
    assert.equal(stopped.streaming, false);

    const unsub = subscribeQuantumSensorEvents(() => {
      throw new Error('Should not be called');
    });
    assert.equal(typeof unsub, 'function');
    unsub();
  });
});

test('parses successful Android capability response with ARCore supported and Depth API off', () => {
  const raw = JSON.stringify({
    ok: true,
    platform: 'android',
    androidSdk: 35,
    deviceManufacturer: 'Google',
    deviceModel: 'Pixel Test',
    camera2Status: 'supported',
    availableCameraIds: ['0', '1'],
    primaryBackCameraId: '0',
    cameraHardwareLevel: 'full',
    arCoreAvailability: 'supported',
    arCoreInstallStatus: 'installed',
    arCoreRawAvailability: 'SUPPORTED_INSTALLED',
    depthApiStatus: 'supported',
    rawDepthApiStatus: 'supported',
    // Even if native accidentally reported true, Phase 03 enforces depthApiActive === false
    depthApiActive: true,
    availableSensors: {
      gyroscope: { available: true, status: 'supported', name: 'Gyro', units: 'rad/s', includesGravity: false },
      rotationVector: { available: true, status: 'supported', name: 'RotVec', units: 'unitless_quaternion', includesGravity: false },
      accelerometer: { available: true, status: 'supported', name: 'Accel', units: 'm/s^2', includesGravity: true },
      linearAcceleration: { available: false, status: 'unsupported', units: 'm/s^2', includesGravity: false },
    },
    samplingOptions: {
      minIntervalMs: 10,
      maxIntervalMs: 1000,
      defaultIntervalMs: 50,
      highSamplingRatePermissionRequired: false,
      supportedDelays: ['SENSOR_DELAY_NORMAL', 'SENSOR_DELAY_UI', 'SENSOR_DELAY_GAME'],
    },
  });

  const caps = parseQuantumCapabilitiesResponse(raw);
  assert.equal(caps.ok, true);
  assert.equal(caps.platform, 'android');
  assert.equal(caps.androidSdk, 35);
  assert.equal(caps.cameraHardwareLevel, 'full');
  assert.deepEqual(caps.availableCameraIds, ['0', '1']);
  assert.equal(caps.arCoreAvailability, 'supported');
  assert.equal(caps.arCoreInstallStatus, 'installed');
  assert.equal(caps.depthApiStatus, 'supported');
  assert.equal(caps.depthApiActive, false);
  assert.equal(caps.availableSensors.gyroscope.available, true);
  assert.equal(caps.availableSensors.accelerometer.includesGravity, true);
  assert.equal(caps.availableSensors.linearAcceleration.available, false);
  assert.equal(caps.samplingOptions?.highSamplingRatePermissionRequired, false);
});

test('handles unsupported ARCore, installation required, and unsupported Depth API explicitly', () => {
  const unsupported = parseQuantumCapabilitiesResponse(
    JSON.stringify({
      ok: true,
      arCoreAvailability: 'unsupported',
      arCoreInstallStatus: 'unsupported',
      arCoreRawAvailability: 'UNSUPPORTED_DEVICE_NOT_CAPABLE',
      depthApiStatus: 'unsupported',
      rawDepthApiStatus: 'unsupported',
    }),
  );
  assert.equal(unsupported.arCoreAvailability, 'unsupported');
  assert.equal(unsupported.arCoreInstallStatus, 'unsupported');
  assert.equal(unsupported.depthApiStatus, 'unsupported');
  assert.equal(unsupported.depthApiActive, false);

  const needsInstall = parseQuantumCapabilitiesResponse(
    JSON.stringify({
      ok: true,
      arCoreAvailability: 'requires_installation',
      arCoreInstallStatus: 'not_installed',
      arCoreRawAvailability: 'SUPPORTED_NOT_INSTALLED',
      depthApiStatus: 'requires_installation',
      rawDepthApiStatus: 'requires_installation',
    }),
  );
  assert.equal(needsInstall.arCoreAvailability, 'requires_installation');
  assert.equal(needsInstall.arCoreInstallStatus, 'not_installed');
  assert.equal(needsInstall.depthApiStatus, 'requires_installation');

  const noDepth = parseQuantumCapabilitiesResponse(
    JSON.stringify({
      ok: true,
      arCoreAvailability: 'supported',
      arCoreInstallStatus: 'installed',
      depthApiStatus: 'unsupported',
      rawDepthApiStatus: 'unsupported',
    }),
  );
  assert.equal(noDepth.arCoreAvailability, 'supported');
  assert.equal(noDepth.depthApiStatus, 'unsupported');
});

test('camera intrinsics parser handles missing optional calibration metadata without fabricating values', () => {
  const partial = parseQuantumCameraIntrinsicsResponse(
    JSON.stringify({
      ok: true,
      status: 'supported',
      cameraId: '0',
      lensFacing: 'back',
      sensorOrientationDeg: 90,
      hardwareLevel: 'limited',
      focalLengthMm: 4.38,
      availableFocalLengthsMm: [4.38],
      intrinsicCalibrationStatus: 'unavailable',
      intrinsicCalibration: null,
      intrinsicCalibrationMatrix: null,
      lensDistortionStatus: 'unavailable',
      lensDistortionSource: 'unavailable',
      lensDistortion: null,
      activeArraySize: { left: 0, top: 0, right: 4032, bottom: 3024, width: 4032, height: 3024 },
      pixelArraySize: { width: 4032, height: 3024 },
      physicalSizeMm: null,
    }),
  );

  assert.equal(partial.ok, true);
  assert.equal(partial.cameraId, '0');
  assert.equal(partial.lensFacing, 'back');
  assert.equal(partial.focalLengthMm, 4.38);
  assert.equal(partial.intrinsicCalibrationStatus, 'unavailable');
  assert.equal(partial.intrinsicCalibration, null);
  assert.equal(partial.intrinsicCalibrationMatrix, null);
  assert.equal(partial.lensDistortionStatus, 'unavailable');
  assert.equal(partial.lensDistortion, null);
  assert.equal(partial.physicalSizeMm, null);
  assert.equal(partial.activeArraySize?.width, 4032);
});

test('sensor stream start clamps interval, stops cleanly, and unsubscribes event listeners', () => {
  const target = createFakeEventTarget();
  let capturedOptionsJson = '';
  let stoppedCalls = 0;

  withMockWindow(
    {
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      JarvisNative: {
        startQuantumSensorStream(opts: string) {
          capturedOptionsJson = opts;
          return JSON.stringify({
            ok: true,
            streaming: true,
            registeredSensors: ['gyroscope', 'rotationVector'],
            unavailableSensors: ['linearAcceleration'],
            actualIntervalMs: 10,
            samplingPeriodUs: 10000,
          });
        },
        stopQuantumSensorStream() {
          stoppedCalls += 1;
          return JSON.stringify({ ok: true, streaming: false });
        },
      },
    },
    () => {
      // Requesting 1ms (1000 Hz) must be clamped safely to >= 10ms (<= 100 Hz)
      const started = startQuantumSensorStream({
        intervalMs: 1,
        sensors: ['gyroscope', 'rotationVector', 'linearAcceleration'],
      });
      assert.equal(started.ok, true);
      assert.equal(started.streaming, true);
      assert.equal(started.actualIntervalMs, 10);
      assert.deepEqual(JSON.parse(capturedOptionsJson), {
        intervalMs: 10,
        sensors: ['gyroscope', 'rotationVector', 'linearAcceleration'],
      });

      const received: QuantumSensorEvent[] = [];
      const unsubscribe = subscribeQuantumSensorEvents((ev) => received.push(ev));
      assert.equal(target.count('jarvis-quantum-sensor'), 1);

      // Valid gyroscope event
      target.dispatchEvent({
        type: 'jarvis-quantum-sensor',
        detail: {
          sensor: 'gyroscope',
          timestampNs: 123456789012,
          timestampNsExact: '123456789012',
          values: [0.01, -0.02, 0.03],
          accuracy: 3,
          accuracyLabel: 'high',
          units: 'rad/s',
          includesGravity: false,
          coordinateSystem: 'android_device_frame:+X_right,+Y_up,+Z_out_of_screen',
          actualIntervalMs: 10,
          samplingPeriodUs: 10000,
        },
      });
      // Malformed event must be ignored safely
      target.dispatchEvent({
        type: 'jarvis-quantum-sensor',
        detail: { sensor: 'gyroscope', timestampNs: 'bad', values: [1, 2, 3] },
      });
      assert.equal(received.length, 1);
      assert.equal(received[0].sensor, 'gyroscope');
      assert.equal(received[0].timestampNsExact, '123456789012');

      // Cleanup removes listener and prevents further delivery
      unsubscribe();
      assert.equal(target.count('jarvis-quantum-sensor'), 0);
      target.dispatchEvent({
        type: 'jarvis-quantum-sensor',
        detail: {
          sensor: 'gyroscope',
          timestampNs: 123456999999,
          values: [0.5, 0.5, 0.5],
        },
      });
      assert.equal(received.length, 1);

      const stopped = stopQuantumSensorStream();
      assert.equal(stopped.ok, true);
      assert.equal(stopped.streaming, false);
      assert.equal(stoppedCalls, 1);
    },
  );
});

test('malformed native JSON responses fail safely with explicit error states', () => {
  const badCaps = parseQuantumCapabilitiesResponse('{not-json');
  assert.equal(badCaps.ok, false);
  assert.equal(badCaps.arCoreAvailability, 'error');
  assert.equal(badCaps.camera2Status, 'error');

  const badIntr = parseQuantumCameraIntrinsicsResponse('null');
  assert.equal(badIntr.ok, false);
  assert.equal(badIntr.status, 'error');

  const badSensors = parseQuantumAvailableSensorsResponse('[]');
  assert.equal(badSensors.ok, false);
  assert.equal(badSensors.status, 'error');
  assert.equal(badSensors.sensors.gyroscope.available, false);

  assert.equal(parseQuantumSensorEvent(null), null);
  assert.equal(parseQuantumSensorEvent({ sensor: 'unknown', timestampNs: 1, values: [1] }), null);
  assert.equal(parseQuantumSensorEvent({ sensor: 'accelerometer', timestampNs: 1, values: [NaN] }), null);
});

test('resolveApiUrl resolves /api/jarvis/math-ocr cleanly', () => {
  assert.equal(resolveApiUrl('/api/jarvis/math-ocr'), '/api/jarvis/math-ocr');
  assert.equal(resolveApiUrl('api/jarvis/math-ocr'), '/api/jarvis/math-ocr');
});
