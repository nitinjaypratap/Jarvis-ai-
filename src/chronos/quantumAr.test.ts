import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFrameMotionDelta,
  computeKineticEnergyJoules,
  convertDistanceFromMeters,
  estimateDistanceFromPinholeMeters,
  estimateDistanceFromTiltMeters,
  estimateVelocityMps,
  formatSpeedFromMps,
} from './quantumArMath';
import { parseQuantumVoiceCommand } from './quantumVoiceBridge';

test('pinhole distance geometry decreases monotonically as apparent size grows', () => {
  const far = estimateDistanceFromPinholeMeters({ realHeightCm: 29.7, apparentFraction: 0.2 });
  const near = estimateDistanceFromPinholeMeters({ realHeightCm: 29.7, apparentFraction: 0.6 });
  assert.ok(far !== null && near !== null);
  assert.ok(far > near * 2.5);
  assert.equal(estimateDistanceFromPinholeMeters({ realHeightCm: 0, apparentFraction: 0.5 }), null);
});

test('tilt ground-plane distance increases as camera tilts toward horizon', () => {
  const close = estimateDistanceFromTiltMeters({ cameraHeightMeters: 1.4, betaDeg: 30 });
  const far = estimateDistanceFromTiltMeters({ cameraHeightMeters: 1.4, betaDeg: 65 });
  assert.ok(close !== null && far !== null);
  assert.ok(far > close * 2);
});

test('distance unit conversion matches SI ratios', () => {
  assert.equal(Math.round(convertDistanceFromMeters(2, 'cm')), 200);
  assert.ok(Math.abs(convertDistanceFromMeters(1, 'ft') - 3.28084) < 0.001);
  assert.ok(Math.abs(convertDistanceFromMeters(1, 'in') - 39.37008) < 0.001);
});

test('optical flow motion delta detects moving bright block accurately', () => {
  const w = 10;
  const h = 10;
  const prev = new Uint8ClampedArray(w * h * 4);
  const curr = new Uint8ClampedArray(w * h * 4);
  // Set bright pixel at (8, 5) in current frame
  const idx = (5 * w + 8) * 4;
  curr[idx] = 255;
  curr[idx + 1] = 255;
  curr[idx + 2] = 255;
  curr[idx + 3] = 255;
  const delta = computeFrameMotionDelta(prev, curr, w, h, 30);
  assert.equal(delta.changedPixels, 1);
  assert.ok(delta.motionEnergy > 0);
  assert.ok(delta.centroidX > 0.75);
});

test('velocity and kinetic energy helpers compute expected physics values', () => {
  const v = estimateVelocityMps({
    deltaNormX: 0.1,
    deltaNormY: 0,
    deltaSec: 0.2,
    planeDistanceM: 4,
    motionEnergy: 0.08,
  });
  assert.ok(v > 1 && v < 10);
  assert.equal(formatSpeedFromMps(10, 'kmh'), '36.0');
  assert.equal(computeKineticEnergyJoules(2, 10), 100);
});

test('voice command parser handles percentage math, conversions, and AR modes', () => {
  const calc = parseQuantumVoiceCommand('Jarvis, calculate 15% of 8500');
  assert.equal(calc.type, 'calculate');
  if (calc.type === 'calculate') {
    assert.equal(calc.result, '1275');
  }

  const dist = parseQuantumVoiceCommand('Jarvis, open distance measurement');
  assert.equal(dist.type, 'ar_mode');
  if (dist.type === 'ar_mode') {
    assert.equal(dist.tool, 'distance');
  }

  const speed = parseQuantumVoiceCommand('open speed tracking');
  assert.equal(speed.type, 'ar_mode');
  if (speed.type === 'ar_mode') {
    assert.equal(speed.tool, 'speed');
  }

  const ocr = parseQuantumVoiceCommand('Jarvis scan math equation');
  assert.equal(ocr.type, 'ar_mode');
  if (ocr.type === 'ar_mode') {
    assert.equal(ocr.tool, 'ocr');
  }

  const conv = parseQuantumVoiceCommand('Jarvis, convert 120 km/h to m/s');
  assert.equal(conv.type, 'convert');
  if (conv.type === 'convert') {
    assert.equal(conv.category, 'speed');
    assert.equal(conv.fromUnit, 'kmh');
    assert.equal(conv.toUnit, 'ms');
    assert.ok(Math.abs(Number(conv.result) - 33.333333) < 0.01);
  }
});
