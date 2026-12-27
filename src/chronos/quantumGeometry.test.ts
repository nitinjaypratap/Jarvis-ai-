import test from 'node:test';
import assert from 'node:assert/strict';
import {
  circleArea,
  convertAreaUnit,
  convertVolumeUnit,
  cubeVolume,
  cuboidVolume,
  cylinderVolume,
  distanceBetweenPoints,
  extrudedPolygonVolume,
  irregularPolygonArea,
  measurePointPath,
  polygonArea,
  propagateAddSubUncertainty,
  propagateCuboidVolumeUncertainty,
  propagateCylinderVolumeUncertainty,
  propagateMulDivUncertainty,
  propagateRectangleAreaUncertainty,
  rectangleArea,
  sphereVolume,
  triangleArea,
} from './quantumGeometry';
import { UNIT_CATEGORIES, convertUnitValue } from './quantumMath';
import { parseQuantumVoiceCommand } from './quantumVoiceBridge';

const approx = (actual: number, expected: number, tol = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `Expected ${actual} to be within ${tol} of ${expected}`,
  );
};

// =====================================================================
// A. MULTI-POINT DISTANCE TESTS
// =====================================================================

test('2D and 3D Euclidean distances compute exact values', () => {
  const d2 = distanceBetweenPoints({ x: 0, y: 0 }, { x: 3, y: 4 });
  assert.equal(d2.ok, true);
  if (d2.ok) approx(d2.value, 5);

  const d3 = distanceBetweenPoints({ x: 0, y: 0, z: 0 }, { x: 1, y: 2, z: 2 });
  assert.equal(d3.ok, true);
  if (d3.ok) approx(d3.value, 3);
});

test('multi-point path distinguishes segment lengths, total path, and straight-line distance', () => {
  // A(0,0) -> B(3,0) -> C(3,4): segments = [3, 4], total = 7, straight-line = 5
  const path2d = measurePointPath([
    { x: 0, y: 0 },
    { x: 3, y: 0 },
    { x: 3, y: 4 },
  ]);
  assert.equal(path2d.ok, true);
  if (path2d.ok) {
    assert.equal(path2d.value.dimension, '2d');
    assert.equal(path2d.value.pointCount, 3);
    assert.equal(path2d.value.segments.length, 2);
    approx(path2d.value.segments[0].distance, 3);
    approx(path2d.value.segments[1].distance, 4);
    approx(path2d.value.totalPathDistance, 7);
    approx(path2d.value.straightLineDistance, 5);
  }

  // 3D closed return path: A(0,0,0) -> B(1,2,2) -> C(0,0,0)
  const path3d = measurePointPath([
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 2, z: 2 },
    { x: 0, y: 0, z: 0 },
  ]);
  assert.equal(path3d.ok, true);
  if (path3d.ok) {
    assert.equal(path3d.value.dimension, '3d');
    approx(path3d.value.totalPathDistance, 6);
    approx(path3d.value.straightLineDistance, 0);
  }
});

test('distance validation rejects insufficient, mixed-dimension, and non-finite coordinates', () => {
  assert.equal(measurePointPath([]).ok, false);
  assert.equal(measurePointPath([{ x: 0, y: 0 }]).ok, false);
  assert.equal(distanceBetweenPoints({ x: 0, y: 0 }, { x: 1, y: 2, z: 3 }).ok, false);
  assert.equal(distanceBetweenPoints({ x: NaN, y: 0 }, { x: 1, y: 1 }).ok, false);
  assert.equal(distanceBetweenPoints({ x: 0, y: Infinity }, { x: 1, y: 1 }).ok, false);
});

// =====================================================================
// B. AREA CALCULATIONS
// =====================================================================

test('basic shape area formulas compute exact results', () => {
  const rect = rectangleArea(5, 4);
  assert.equal(rect.ok, true);
  if (rect.ok) approx(rect.value, 20);

  const tri = triangleArea(10, 6);
  assert.equal(tri.ok, true);
  if (tri.ok) approx(tri.value, 30);

  const circ = circleArea(2);
  assert.equal(circ.ok, true);
  if (circ.ok) approx(circ.value, 4 * Math.PI);
});

test('polygon shoelace formula handles square, CW/CCW, closed loop, and irregular concave shapes', () => {
  const squareCcw = polygonArea([
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 4 },
    { x: 0, y: 4 },
  ]);
  assert.equal(squareCcw.ok, true);
  if (squareCcw.ok) {
    approx(squareCcw.value.area, 16);
    approx(squareCcw.value.perimeter, 16);
    assert.equal(squareCcw.value.winding, 'ccw');
    assert.equal(squareCcw.value.vertexCount, 4);
  }

  // Clockwise + explicitly repeated closing vertex
  const squareCwClosed = polygonArea([
    { x: 0, y: 0 },
    { x: 0, y: 4 },
    { x: 4, y: 4 },
    { x: 4, y: 0 },
    { x: 0, y: 0 },
  ]);
  assert.equal(squareCwClosed.ok, true);
  if (squareCwClosed.ok) {
    approx(squareCwClosed.value.area, 16);
    assert.equal(squareCwClosed.value.winding, 'cw');
    assert.equal(squareCwClosed.value.vertexCount, 4);
  }

  // Irregular L-shape: 4x4 outer minus 2x2 top-right notch = 12
  const lShape = irregularPolygonArea([
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 2 },
    { x: 2, y: 2 },
    { x: 2, y: 4 },
    { x: 0, y: 4 },
  ]);
  assert.equal(lShape.ok, true);
  if (lShape.ok) {
    approx(lShape.value.area, 12);
    approx(lShape.value.perimeter, 16);
  }
});

test('area validation rejects negative, zero, non-finite, insufficient, collinear, and self-intersecting inputs', () => {
  assert.equal(rectangleArea(-5, 4).ok, false);
  assert.equal(rectangleArea(0, 4).ok, false);
  assert.equal(triangleArea(10, NaN).ok, false);
  assert.equal(circleArea(Infinity).ok, false);

  // Too few points
  assert.equal(polygonArea([{ x: 0, y: 0 }, { x: 1, y: 0 }]).ok, false);
  // Duplicate points collapsing to fewer than 3 distinct vertices
  assert.equal(
    polygonArea([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ]).ok,
    false,
  );
  // Collinear / degenerate zero-area polygon
  const collinear = polygonArea([
    { x: 0, y: 0 },
    { x: 2, y: 2 },
    { x: 4, y: 4 },
  ]);
  assert.equal(collinear.ok, false);
  if (!collinear.ok) assert.match(collinear.error, /degenerate|collinear/i);

  // Self-intersecting bow-tie polygon
  const bowtie = polygonArea([
    { x: 0, y: 0 },
    { x: 4, y: 4 },
    { x: 4, y: 0 },
    { x: 0, y: 4 },
  ]);
  assert.equal(bowtie.ok, false);
  if (!bowtie.ok) assert.match(bowtie.error, /self-intersect/i);
});

// =====================================================================
// C. VOLUME CALCULATIONS
// =====================================================================

test('3D volume formulas compute exact values', () => {
  const cube = cubeVolume(3);
  assert.equal(cube.ok, true);
  if (cube.ok) approx(cube.value, 27);

  const cuboid = cuboidVolume(2, 3, 4);
  assert.equal(cuboid.ok, true);
  if (cuboid.ok) approx(cuboid.value, 24);

  const cyl = cylinderVolume(2, 5);
  assert.equal(cyl.ok, true);
  if (cyl.ok) approx(cyl.value, 20 * Math.PI);

  const sph = sphereVolume(3);
  assert.equal(sph.ok, true);
  if (sph.ok) approx(sph.value, 36 * Math.PI);

  const prism = extrudedPolygonVolume(
    [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 2 },
      { x: 2, y: 2 },
      { x: 2, y: 4 },
      { x: 0, y: 4 },
    ],
    2.5,
  );
  assert.equal(prism.ok, true);
  if (prism.ok) {
    approx(prism.value.baseArea, 12);
    approx(prism.value.volume, 30);
    approx(prism.value.height, 2.5);
  }
});

test('volume validation rejects zero, negative, non-finite, and invalid base polygons', () => {
  assert.equal(cubeVolume(0).ok, false);
  assert.equal(cubeVolume(-3).ok, false);
  assert.equal(cuboidVolume(2, -3, 4).ok, false);
  assert.equal(cylinderVolume(2, Infinity).ok, false);
  assert.equal(sphereVolume(NaN).ok, false);
  assert.equal(
    extrudedPolygonVolume(
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 2, y: 0 },
      ],
      5,
    ).ok,
    false,
  );
  assert.equal(
    extrudedPolygonVolume(
      [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 4 },
        { x: 0, y: 4 },
      ],
      -1,
    ).ok,
    false,
  );
});

// =====================================================================
// D & E. AREA AND VOLUME UNIT CONVERSIONS + CONVERTER INTEGRATION
// =====================================================================

test('area unit conversions match exact SI and international ratios', () => {
  const m2ToCm2 = convertAreaUnit(1, 'm2', 'cm2');
  assert.equal(m2ToCm2.ok, true);
  if (m2ToCm2.ok) approx(m2ToCm2.value, 10000);

  const haToM2 = convertAreaUnit(1, 'ha', 'm2');
  assert.equal(haToM2.ok, true);
  if (haToM2.ok) approx(haToM2.value, 10000);

  const acToM2 = convertAreaUnit(1, 'ac', 'm2');
  assert.equal(acToM2.ok, true);
  if (acToM2.ok) approx(acToM2.value, 4046.8564224, 1e-6);

  const ft2ToM2 = convertAreaUnit(100, 'ft2', 'm2');
  assert.equal(ft2ToM2.ok, true);
  if (ft2ToM2.ok) approx(ft2ToM2.value, 9.290304, 1e-6);

  const km2ToMm2 = convertAreaUnit(1, 'km2', 'mm2');
  assert.equal(km2ToMm2.ok, true);
  if (km2ToMm2.ok) approx(km2ToMm2.value, 1e12, 1e-1);

  assert.equal(convertAreaUnit(1, 'invalid', 'm2').ok, false);
  assert.equal(convertAreaUnit(NaN, 'm2', 'cm2').ok, false);
});

test('volume unit conversions match exact SI and international ratios', () => {
  const lToM3 = convertVolumeUnit(1000, 'L', 'm3');
  assert.equal(lToM3.ok, true);
  if (lToM3.ok) approx(lToM3.value, 1);

  const m3ToL = convertVolumeUnit(2.5, 'm3', 'L');
  assert.equal(m3ToL.ok, true);
  if (m3ToL.ok) approx(m3ToL.value, 2500);

  const ft3ToM3 = convertVolumeUnit(1, 'ft3', 'm3');
  assert.equal(ft3ToM3.ok, true);
  if (ft3ToM3.ok) approx(ft3ToM3.value, 0.028316846592, 1e-10);

  const galToL = convertVolumeUnit(1, 'gal_us', 'L');
  assert.equal(galToL.ok, true);
  if (galToL.ok) approx(galToL.value, 3.785411784, 1e-9);

  const mlToCm3 = convertVolumeUnit(250, 'mL', 'cm3');
  assert.equal(mlToCm3.ok, true);
  if (mlToCm3.ok) approx(mlToCm3.value, 250);

  const m3ToMm3 = convertVolumeUnit(1, 'm3', 'mm3');
  assert.equal(m3ToMm3.ok, true);
  if (m3ToMm3.ok) approx(m3ToMm3.value, 1e9, 1e-1);

  assert.equal(convertVolumeUnit(1, 'L', 'bad_unit').ok, false);
  assert.equal(convertVolumeUnit(Infinity, 'L', 'm3').ok, false);
});

test('quantumMath UNIT_CATEGORIES and convertUnitValue expose area, volume, and existing categories', () => {
  const categoryIds = UNIT_CATEGORIES.map((c) => c.id);
  for (const required of ['length', 'weight', 'temperature', 'speed', 'storage', 'area', 'volume']) {
    assert.ok(categoryIds.includes(required as (typeof categoryIds)[number]), `Missing ${required}`);
  }

  approx(convertUnitValue('area', 2, 'ha', 'm2'), 20000);
  approx(convertUnitValue('area', 1, 'm2', 'cm2'), 10000);
  approx(convertUnitValue('volume', 3, 'm3', 'L'), 3000);
  approx(convertUnitValue('volume', 500, 'L', 'm3'), 0.5);
  assert.ok(Number.isNaN(convertUnitValue('area', 1, 'bad', 'm2')));
  assert.ok(Number.isNaN(convertUnitValue('volume', 1, 'm3', 'bad')));

  // Voice bridge integration check for new categories
  const areaVoice = parseQuantumVoiceCommand('convert 2 m² to cm²');
  assert.equal(areaVoice.type, 'convert');
  if (areaVoice.type === 'convert') {
    assert.equal(areaVoice.category, 'area');
    assert.equal(areaVoice.result, '20000');
  }

  const volVoice = parseQuantumVoiceCommand('convert 1 m3 to litres');
  assert.equal(volVoice.type, 'convert');
  if (volVoice.type === 'convert') {
    assert.equal(volVoice.category, 'volume');
    assert.equal(volVoice.result, '1000');
  }
});

// =====================================================================
// F. UNCERTAINTY PROPAGATION
// =====================================================================

test('add/sub uncertainty propagates by root-sum-of-squares', () => {
  const sum = propagateAddSubUncertainty(
    { value: 10, uncertainty: 3 },
    { value: 5, uncertainty: 4 },
    'add',
  );
  assert.equal(sum.ok, true);
  if (sum.ok) {
    approx(sum.value.value, 15);
    approx(sum.value.uncertainty, 5);
  }

  const diff = propagateAddSubUncertainty(
    { value: 10, uncertainty: 3 },
    { value: 5, uncertainty: 4 },
    'sub',
  );
  assert.equal(diff.ok, true);
  if (diff.ok) {
    approx(diff.value.value, 5);
    approx(diff.value.uncertainty, 5);
  }
});

test('mul/div uncertainty uses partial-derivative quadrature and rejects division by zero', () => {
  const prod = propagateMulDivUncertainty(
    { value: 10, uncertainty: 0.3 },
    { value: 20, uncertainty: 0.8 },
    'mul',
  );
  assert.equal(prod.ok, true);
  if (prod.ok) {
    approx(prod.value.value, 200);
    // 200 * sqrt((0.3/10)^2 + (0.8/20)^2) = 200 * 0.05 = 10
    approx(prod.value.uncertainty, 10);
  }

  const quot = propagateMulDivUncertainty(
    { value: 100, uncertainty: 3 },
    { value: 10, uncertainty: 0.4 },
    'div',
  );
  assert.equal(quot.ok, true);
  if (quot.ok) {
    approx(quot.value.value, 10);
    // 10 * sqrt((3/100)^2 + (0.4/10)^2) = 10 * 0.05 = 0.5
    approx(quot.value.uncertainty, 0.5);
  }

  // Zero operand in multiplication does not divide by zero
  const zeroMul = propagateMulDivUncertainty(
    { value: 0, uncertainty: 0.5 },
    { value: 4, uncertainty: 0.2 },
    'mul',
  );
  assert.equal(zeroMul.ok, true);
  if (zeroMul.ok) {
    approx(zeroMul.value.value, 0);
    approx(zeroMul.value.uncertainty, 2);
  }

  // Division by zero is explicitly rejected
  const divZero = propagateMulDivUncertainty(
    { value: 10, uncertainty: 0.1 },
    { value: 0, uncertainty: 0.1 },
    'div',
  );
  assert.equal(divZero.ok, false);
  if (!divZero.ok) assert.match(divZero.error, /zero/i);
});

test('rectangle, cuboid, and cylinder uncertainty propagation match analytical partial derivatives', () => {
  const rect = propagateRectangleAreaUncertainty(
    { value: 5, uncertainty: 0.1 },
    { value: 4, uncertainty: 0.1 },
  );
  assert.equal(rect.ok, true);
  if (rect.ok) {
    approx(rect.value.value, 20);
    approx(rect.value.uncertainty, Math.hypot(4 * 0.1, 5 * 0.1));
  }

  const cuboid = propagateCuboidVolumeUncertainty(
    { value: 2, uncertainty: 0.1 },
    { value: 3, uncertainty: 0.1 },
    { value: 4, uncertainty: 0.1 },
  );
  assert.equal(cuboid.ok, true);
  if (cuboid.ok) {
    approx(cuboid.value.value, 24);
    approx(cuboid.value.uncertainty, Math.hypot(12 * 0.1, 8 * 0.1, 6 * 0.1));
  }

  const cyl = propagateCylinderVolumeUncertainty(
    { value: 2, uncertainty: 0.05 },
    { value: 5, uncertainty: 0.1 },
  );
  assert.equal(cyl.ok, true);
  if (cyl.ok) {
    approx(cyl.value.value, 20 * Math.PI);
    const expectedUnc = Math.hypot(2 * Math.PI * 2 * 5 * 0.05, Math.PI * 4 * 0.1);
    approx(cyl.value.uncertainty, expectedUnc);
  }
});

test('uncertainty helpers allow zero uncertainty and reject negative or non-finite uncertainty values', () => {
  const exact = propagateRectangleAreaUncertainty(
    { value: 5, uncertainty: 0 },
    { value: 4, uncertainty: 0 },
  );
  assert.equal(exact.ok, true);
  if (exact.ok) {
    approx(exact.value.value, 20);
    approx(exact.value.uncertainty, 0);
  }

  assert.equal(
    propagateAddSubUncertainty(
      { value: 5, uncertainty: -0.1 },
      { value: 4, uncertainty: 0.1 },
      'add',
    ).ok,
    false,
  );
  assert.equal(
    propagateMulDivUncertainty(
      { value: 5, uncertainty: NaN },
      { value: 4, uncertainty: 0.1 },
      'mul',
    ).ok,
    false,
  );
  assert.equal(
    propagateCylinderVolumeUncertainty(
      { value: 2, uncertainty: Infinity },
      { value: 5, uncertainty: 0.1 },
    ).ok,
    false,
  );
  assert.equal(
    propagateCuboidVolumeUncertainty(
      { value: -2, uncertainty: 0.1 },
      { value: 3, uncertainty: 0.1 },
      { value: 4, uncertainty: 0.1 },
    ).ok,
    false,
  );
});
