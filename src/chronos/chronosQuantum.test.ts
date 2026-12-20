import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeLapExtremes,
  formatAlarmClockLabel,
  formatCountdownSec,
  formatStopwatchMs,
  getDayOfYear,
  getDayProgressPercent,
  getIsoWeekNumber,
  shouldAlarmTrigger,
} from './chronosLogic';
import { convertUnitValue, evaluateQuantumExpression } from './quantumMath';

test('evaluateQuantumExpression handles standard arithmetic, precedence, parens, and implicit multiply', () => {
  assert.equal(evaluateQuantumExpression('2 + 3 * 4').ok, true);
  assert.equal((evaluateQuantumExpression('2 + 3 * 4') as { value: number }).value, 14);
  assert.equal((evaluateQuantumExpression('(2 + 3) × 4') as { value: number }).value, 20);
  assert.equal((evaluateQuantumExpression('2(3+5)') as { value: number }).value, 16);
  assert.equal((evaluateQuantumExpression('100 * 15%') as { value: number }).value, 15);
  assert.equal((evaluateQuantumExpression('2^3^2') as { value: number }).value, 512);
});

test('evaluateQuantumExpression handles scientific functions in DEG and RAD modes', () => {
  const sin30 = evaluateQuantumExpression('sin(30)', 'DEG');
  assert.equal(sin30.ok, true);
  if (sin30.ok) assert.ok(Math.abs(sin30.value - 0.5) < 1e-9);

  const cos0 = evaluateQuantumExpression('cos(0)', 'RAD');
  assert.equal(cos0.ok, true);
  if (cos0.ok) assert.equal(cos0.value, 1);

  const log100 = evaluateQuantumExpression('log(100)');
  assert.equal(log100.ok && log100.value === 2, true);

  const sqrt81 = evaluateQuantumExpression('√81');
  assert.equal(sqrt81.ok && sqrt81.value === 9, true);

  const fact5 = evaluateQuantumExpression('5!');
  assert.equal(fact5.ok && fact5.value === 120, true);

  const piVal = evaluateQuantumExpression('2pi');
  assert.equal(piVal.ok, true);
  if (piVal.ok) assert.ok(Math.abs(piVal.value - Math.PI * 2) < 1e-9);
});

test('evaluateQuantumExpression returns clear errors for division by zero and bad syntax', () => {
  const div0 = evaluateQuantumExpression('12 / 0');
  assert.equal(div0.ok, false);
  if (!div0.ok) assert.match(div0.error, /zero/i);

  const badParen = evaluateQuantumExpression('(5 + 2');
  assert.equal(badParen.ok, false);

  const negSqrt = evaluateQuantumExpression('sqrt(-4)');
  assert.equal(negSqrt.ok, false);

  const negFact = evaluateQuantumExpression('(-3)!');
  assert.equal(negFact.ok, false);
});

test('convertUnitValue accurately converts across all 5 categories', () => {
  assert.ok(Math.abs(convertUnitValue('length', 1, 'km', 'm') - 1000) < 1e-9);
  assert.ok(Math.abs(convertUnitValue('length', 1, 'miles', 'km') - 1.609344) < 1e-6);
  assert.ok(Math.abs(convertUnitValue('weight', 1, 'kg', 'lb') - 2.20462262) < 1e-5);
  assert.ok(Math.abs(convertUnitValue('temperature', 100, 'c', 'f') - 212) < 1e-9);
  assert.ok(Math.abs(convertUnitValue('temperature', 0, 'c', 'k') - 273.15) < 1e-9);
  assert.ok(Math.abs(convertUnitValue('temperature', 32, 'f', 'c') - 0) < 1e-9);
  assert.ok(Math.abs(convertUnitValue('speed', 36, 'kmh', 'ms') - 10) < 1e-9);
  assert.equal(convertUnitValue('storage', 1, 'GB', 'MB'), 1024);
  assert.equal(convertUnitValue('storage', 2, 'TB', 'GB'), 2048);
});

test('chronosLogic calculates day progress, week number, stopwatch laps, and alarms', () => {
  const noon = new Date(2026, 0, 1, 12, 0, 0, 0);
  assert.ok(Math.abs(getDayProgressPercent(noon) - 50) < 0.01);
  assert.equal(getIsoWeekNumber(noon), 1);
  assert.equal(getDayOfYear(noon).dayOfYear, 1);
  assert.equal(getDayOfYear(noon).daysInYear, 365);

  assert.equal(formatStopwatchMs(65430).full, '01:05.43');
  assert.equal(formatCountdownSec(125), '02:05');
  assert.equal(formatCountdownSec(3661), '01:01:01');

  const extremes = analyzeLapExtremes([
    { id: '1', index: 1, splitMs: 5000, totalMs: 5000 },
    { id: '2', index: 2, splitMs: 3200, totalMs: 8200 },
    { id: '3', index: 3, splitMs: 7400, totalMs: 15600 },
  ]);
  assert.equal(extremes.fastestId, '2');
  assert.equal(extremes.slowestId, '3');

  assert.deepEqual(formatAlarmClockLabel(14, 5, false), { time: '02:05', suffix: 'PM' });
  assert.deepEqual(formatAlarmClockLabel(14, 5, true), { time: '14:05', suffix: '' });

  const alarm = {
    id: 'a1',
    hour: 12,
    minute: 0,
    label: 'Test',
    days: [noon.getDay()],
    tone: 'pulse' as const,
    enabled: true,
  };
  assert.equal(shouldAlarmTrigger(alarm, noon), true);
  assert.equal(shouldAlarmTrigger({ ...alarm, enabled: false }, noon), false);
});
