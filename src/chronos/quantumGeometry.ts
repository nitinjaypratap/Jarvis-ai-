/**
 * Pure TypeScript Geometry, Unit Conversion & Uncertainty Propagation Engine
 * for JARVIS QUANTUM (Phase 02).
 *
 * Design guarantees:
 * - Zero DOM, React, Node, or native Android dependencies.
 * - Zero dynamic code evaluation (no eval / new Function).
 * - Strict TypeScript types (no `any`).
 * - Deterministic pure functions with explicit discriminated Result<T> errors.
 * - Consistent SI base units internally: meters (m), square meters (m²), cubic meters (m³).
 *
 * IMPORTANT NOTE ON UNCERTAINTY:
 * All uncertainty propagation helpers assume independent, uncorrelated standard
 * uncertainties using first-order Gaussian (root-sum-of-squares) propagation.
 * They provide mathematical error bounds from supplied inputs only and MUST NOT
 * be presented as a guarantee of real-world AR camera measurement accuracy.
 */

export type GeometryResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface Point3D {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type GeometryPoint = Point2D | Point3D;

export type AreaUnitId = 'mm2' | 'cm2' | 'm2' | 'km2' | 'ha' | 'ac' | 'ft2';
export type VolumeUnitId = 'mm3' | 'cm3' | 'm3' | 'L' | 'mL' | 'gal_us' | 'ft3';

export interface QuantityUnitDef<TId extends string = string> {
  readonly id: TId;
  readonly label: string;
  readonly symbol: string;
  /** Multiplication factor to convert 1 unit into SI base (m² for area, m³ for volume). */
  readonly toBase: number;
}

export interface UncertainValue {
  readonly value: number;
  readonly uncertainty: number;
}

// =====================================================================
// INTERNAL VALIDATION HELPERS
// =====================================================================

const EPSILON = 1e-12;

function ok<T>(value: T): GeometryResult<T> {
  return { ok: true, value };
}

function fail<T>(error: string): GeometryResult<T> {
  return { ok: false, error };
}

function isPoint3D(p: GeometryPoint): p is Point3D {
  return 'z' in p && p.z !== undefined;
}

function validateFiniteNumber(value: number, label: string): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return `${label} must be a finite number.`;
  }
  return null;
}

function validatePositiveDimension(value: number, label: string): string | null {
  const finiteErr = validateFiniteNumber(value, label);
  if (finiteErr) return finiteErr;
  if (value <= 0) {
    return `${label} must be greater than zero.`;
  }
  return null;
}

function validatePoint(point: GeometryPoint, indexLabel: string): string | null {
  if (!point || typeof point !== 'object') {
    return `${indexLabel} must be a valid coordinate object.`;
  }
  const xErr = validateFiniteNumber(point.x, `${indexLabel}.x`);
  if (xErr) return xErr;
  const yErr = validateFiniteNumber(point.y, `${indexLabel}.y`);
  if (yErr) return yErr;
  if (isPoint3D(point)) {
    const zErr = validateFiniteNumber(point.z, `${indexLabel}.z`);
    if (zErr) return zErr;
  }
  return null;
}

function validateUncertainValue(input: UncertainValue, label: string): string | null {
  if (!input || typeof input !== 'object') {
    return `${label} must be a valid { value, uncertainty } object.`;
  }
  const valErr = validateFiniteNumber(input.value, `${label}.value`);
  if (valErr) return valErr;
  const uncErr = validateFiniteNumber(input.uncertainty, `${label}.uncertainty`);
  if (uncErr) return uncErr;
  if (input.uncertainty < 0) {
    return `${label}.uncertainty cannot be negative.`;
  }
  return null;
}

function hasZ(p: GeometryPoint): boolean {
  return 'z' in p && p.z !== undefined;
}

function checkPointDimensions(points: readonly GeometryPoint[]): GeometryResult<'2d' | '3d'> {
  let count3d = 0;
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    const pErr = validatePoint(p, `Point[${i}]`);
    if (pErr) return fail(pErr);
    if (hasZ(p)) count3d += 1;
  }
  if (count3d > 0 && count3d < points.length) {
    return fail('Mixed 2D and 3D points are not allowed; provide consistent coordinates for all points.');
  }
  return ok(count3d === points.length ? '3d' : '2d');
}

// =====================================================================
// A. MULTI-POINT DISTANCE (2D & 3D EUCLIDEAN)
// =====================================================================

export interface PathSegment {
  readonly index: number;
  readonly fromIndex: number;
  readonly toIndex: number;
  readonly from: GeometryPoint;
  readonly to: GeometryPoint;
  readonly distance: number;
}

export interface MultiPointPathMeasurement {
  readonly dimension: '2d' | '3d';
  readonly pointCount: number;
  readonly segments: readonly PathSegment[];
  /** Sum of consecutive segment lengths (A -> B -> C -> ...). */
  readonly totalPathDistance: number;
  /** Direct Euclidean distance between the first and last point. */
  readonly straightLineDistance: number;
}

/**
 * Computes Euclidean distance between two points in 2D or 3D space.
 *   2D: sqrt((x2 - x1)^2 + (y2 - y1)^2)
 *   3D: sqrt((x2 - x1)^2 + (y2 - y1)^2 + (z2 - z1)^2)
 */
export function distanceBetweenPoints(
  a: GeometryPoint,
  b: GeometryPoint,
): GeometryResult<number> {
  const dimRes = checkPointDimensions([a, b]);
  if (!dimRes.ok) return dimRes;

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = dimRes.value === '3d' ? (b as Point3D).z - (a as Point3D).z : 0;
  const distance = Math.hypot(dx, dy, dz);

  if (!Number.isFinite(distance)) {
    return fail('Distance calculation overflowed to a non-finite number.');
  }
  return ok(distance);
}

/**
 * Measures an ordered polyline path (A -> B, A -> B -> C, or N points).
 * Returns individual segment distances, total travelled path distance,
 * and direct straight-line distance between first and last points.
 */
export function measurePointPath(
  points: readonly GeometryPoint[],
): GeometryResult<MultiPointPathMeasurement> {
  if (!Array.isArray(points) || points.length < 2) {
    return fail('At least 2 points are required to measure a distance or path.');
  }

  const dimRes = checkPointDimensions(points);
  if (!dimRes.ok) return dimRes;

  const segments: PathSegment[] = [];
  let totalPathDistance = 0;

  for (let i = 0; i < points.length - 1; i += 1) {
    const segRes = distanceBetweenPoints(points[i], points[i + 1]);
    if (!segRes.ok) return fail(segRes.error);
    segments.push({
      index: i,
      fromIndex: i,
      toIndex: i + 1,
      from: points[i],
      to: points[i + 1],
      distance: segRes.value,
    });
    totalPathDistance += segRes.value;
  }

  const straightRes = distanceBetweenPoints(points[0], points[points.length - 1]);
  if (!straightRes.ok) return fail(straightRes.error);

  if (!Number.isFinite(totalPathDistance)) {
    return fail('Total path distance overflowed to a non-finite number.');
  }

  return ok({
    dimension: dimRes.value,
    pointCount: points.length,
    segments,
    totalPathDistance,
    straightLineDistance: straightRes.value,
  });
}

// =====================================================================
// B. AREA CALCULATIONS (INTERNAL SI UNIT: m² WHEN INPUTS ARE IN m)
// =====================================================================

export interface PolygonMeasurement {
  readonly area: number;
  /** Signed shoelace area: positive for counter-clockwise, negative for clockwise winding. */
  readonly signedArea: number;
  readonly winding: 'ccw' | 'cw';
  readonly perimeter: number;
  readonly vertexCount: number;
}

/** Rectangle area: A = width * height. */
export function rectangleArea(width: number, height: number): GeometryResult<number> {
  const wErr = validatePositiveDimension(width, 'Width');
  if (wErr) return fail(wErr);
  const hErr = validatePositiveDimension(height, 'Height');
  if (hErr) return fail(hErr);
  const area = width * height;
  if (!Number.isFinite(area)) return fail('Rectangle area overflowed.');
  return ok(area);
}

/** Triangle area: A = 0.5 * base * height. */
export function triangleArea(base: number, height: number): GeometryResult<number> {
  const bErr = validatePositiveDimension(base, 'Base');
  if (bErr) return fail(bErr);
  const hErr = validatePositiveDimension(height, 'Height');
  if (hErr) return fail(hErr);
  const area = 0.5 * base * height;
  if (!Number.isFinite(area)) return fail('Triangle area overflowed.');
  return ok(area);
}

/** Circle area: A = π * r^2. */
export function circleArea(radius: number): GeometryResult<number> {
  const rErr = validatePositiveDimension(radius, 'Radius');
  if (rErr) return fail(rErr);
  const area = Math.PI * radius * radius;
  if (!Number.isFinite(area)) return fail('Circle area overflowed.');
  return ok(area);
}

function pointsEqual2D(a: Point2D, b: Point2D): boolean {
  return Math.abs(a.x - b.x) <= EPSILON && Math.abs(a.y - b.y) <= EPSILON;
}

function orientation2D(a: Point2D, b: Point2D, c: Point2D): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function onSegment2D(p: Point2D, a: Point2D, b: Point2D): boolean {
  return (
    p.x >= Math.min(a.x, b.x) - EPSILON &&
    p.x <= Math.max(a.x, b.x) + EPSILON &&
    p.y >= Math.min(a.y, b.y) - EPSILON &&
    p.y <= Math.max(a.y, b.y) + EPSILON
  );
}

function segmentsIntersect2D(a1: Point2D, a2: Point2D, b1: Point2D, b2: Point2D): boolean {
  const o1 = orientation2D(a1, a2, b1);
  const o2 = orientation2D(a1, a2, b2);
  const o3 = orientation2D(b1, b2, a1);
  const o4 = orientation2D(b1, b2, a2);

  if (
    ((o1 > EPSILON && o2 < -EPSILON) || (o1 < -EPSILON && o2 > EPSILON)) &&
    ((o3 > EPSILON && o4 < -EPSILON) || (o3 < -EPSILON && o4 > EPSILON))
  ) {
    return true;
  }

  if (Math.abs(o1) <= EPSILON && onSegment2D(b1, a1, a2)) return true;
  if (Math.abs(o2) <= EPSILON && onSegment2D(b2, a1, a2)) return true;
  if (Math.abs(o3) <= EPSILON && onSegment2D(a1, b1, b2)) return true;
  if (Math.abs(o4) <= EPSILON && onSegment2D(a2, b1, b2)) return true;

  return false;
}

function normalizePolygonVertices2D(vertices: readonly Point2D[]): GeometryResult<Point2D[]> {
  if (!Array.isArray(vertices) || vertices.length < 3) {
    return fail('A polygon requires at least 3 vertices.');
  }

  const cleaned: Point2D[] = [];
  for (let i = 0; i < vertices.length; i += 1) {
    const v = vertices[i];
    if (!v || typeof v !== 'object') {
      return fail(`Vertex[${i}] must be a valid { x, y } coordinate.`);
    }
    const xErr = validateFiniteNumber(v.x, `Vertex[${i}].x`);
    if (xErr) return fail(xErr);
    const yErr = validateFiniteNumber(v.y, `Vertex[${i}].y`);
    if (yErr) return fail(yErr);
    // Deduplicate consecutive identical vertices so closed loops passed with repeated start/end still work.
    if (cleaned.length === 0 || !pointsEqual2D(cleaned[cleaned.length - 1], v)) {
      cleaned.push({ x: v.x, y: v.y });
    }
  }

  if (cleaned.length >= 2 && pointsEqual2D(cleaned[0], cleaned[cleaned.length - 1])) {
    cleaned.pop();
  }

  if (cleaned.length < 3) {
    return fail('A polygon requires at least 3 distinct vertices.');
  }

  // Reject self-intersecting polygons (e.g., bow-tie / figure-8) where signed area cancels misleadingly.
  const n = cleaned.length;
  for (let i = 0; i < n; i += 1) {
    const a1 = cleaned[i];
    const a2 = cleaned[(i + 1) % n];
    for (let j = i + 1; j < n; j += 1) {
      // Skip the same edge and adjacent edges sharing a vertex.
      if (j === i || j === (i + 1) % n || i === (j + 1) % n) continue;
      const b1 = cleaned[j];
      const b2 = cleaned[(j + 1) % n];
      if (segmentsIntersect2D(a1, a2, b1, b2)) {
        return fail('Self-intersecting polygons are not supported by the shoelace area formula.');
      }
    }
  }

  return ok(cleaned);
}

/**
 * Computes area, signed area, winding order, and perimeter of a simple 2D polygon
 * using the Gauss shoelace formula:
 *   A_signed = 0.5 * sum_{i=0}^{n-1} (x_i * y_{i+1} - x_{i+1} * y_i)
 *   A = |A_signed|
 *
 * Coordinate assumptions & limitations:
 * - Vertices must lie on a single 2D Cartesian plane (x, y) in consistent units.
 * - Vertices must be ordered sequentially around the perimeter (CW or CCW).
 * - If the final vertex repeats the first vertex, the duplicate closing point is stripped.
 * - Self-intersecting polygons (e.g. bow-tie shapes) and collinear/zero-area polygons
 *   are rejected because the shoelace formula cancels opposite-winding lobes.
 * - Non-planar 3D polygons cannot be passed directly; project onto a best-fit plane first.
 */
export function polygonArea(vertices: readonly Point2D[]): GeometryResult<PolygonMeasurement> {
  const normRes = normalizePolygonVertices2D(vertices);
  if (!normRes.ok) return normRes;

  const pts = normRes.value;
  const n = pts.length;
  let twiceSignedArea = 0;
  let perimeter = 0;

  for (let i = 0; i < n; i += 1) {
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    twiceSignedArea += curr.x * next.y - next.x * curr.y;
    perimeter += Math.hypot(next.x - curr.x, next.y - curr.y);
  }

  const signedArea = 0.5 * twiceSignedArea;
  const area = Math.abs(signedArea);

  if (!Number.isFinite(area) || !Number.isFinite(perimeter)) {
    return fail('Polygon calculation overflowed to a non-finite number.');
  }

  if (area <= EPSILON) {
    return fail('Degenerate polygon: vertices are collinear or enclose zero area.');
  }

  return ok({
    area,
    signedArea,
    winding: signedArea >= 0 ? 'ccw' : 'cw',
    perimeter,
    vertexCount: n,
  });
}

/**
 * Convenience helper for irregular simple 2D polygons.
 * Uses the same validated shoelace formula and assumptions as `polygonArea`.
 */
export function irregularPolygonArea(
  vertices: readonly Point2D[],
): GeometryResult<PolygonMeasurement> {
  return polygonArea(vertices);
}

// =====================================================================
// C. VOLUME CALCULATIONS (INTERNAL SI UNIT: m³ WHEN INPUTS ARE IN m)
// =====================================================================

/** Cube volume: V = side^3. */
export function cubeVolume(side: number): GeometryResult<number> {
  const sErr = validatePositiveDimension(side, 'Side length');
  if (sErr) return fail(sErr);
  const volume = side * side * side;
  if (!Number.isFinite(volume)) return fail('Cube volume overflowed.');
  return ok(volume);
}

/** Cuboid volume: V = length * width * height. */
export function cuboidVolume(
  length: number,
  width: number,
  height: number,
): GeometryResult<number> {
  const lErr = validatePositiveDimension(length, 'Length');
  if (lErr) return fail(lErr);
  const wErr = validatePositiveDimension(width, 'Width');
  if (wErr) return fail(wErr);
  const hErr = validatePositiveDimension(height, 'Height');
  if (hErr) return fail(hErr);
  const volume = length * width * height;
  if (!Number.isFinite(volume)) return fail('Cuboid volume overflowed.');
  return ok(volume);
}

/** Cylinder volume: V = π * r^2 * height. */
export function cylinderVolume(radius: number, height: number): GeometryResult<number> {
  const rErr = validatePositiveDimension(radius, 'Radius');
  if (rErr) return fail(rErr);
  const hErr = validatePositiveDimension(height, 'Height');
  if (hErr) return fail(hErr);
  const volume = Math.PI * radius * radius * height;
  if (!Number.isFinite(volume)) return fail('Cylinder volume overflowed.');
  return ok(volume);
}

/** Sphere volume: V = (4 / 3) * π * r^3. */
export function sphereVolume(radius: number): GeometryResult<number> {
  const rErr = validatePositiveDimension(radius, 'Radius');
  if (rErr) return fail(rErr);
  const volume = (4 / 3) * Math.PI * radius * radius * radius;
  if (!Number.isFinite(volume)) return fail('Sphere volume overflowed.');
  return ok(volume);
}

/**
 * Extruded polygon prism volume:
 *   V = polygonArea(baseVertices) * extrusionHeight
 *
 * Assumes a right prism extruded perpendicular to the 2D base polygon plane.
 */
export function extrudedPolygonVolume(
  baseVertices: readonly Point2D[],
  extrusionHeight: number,
): GeometryResult<{ volume: number; baseArea: number; height: number; perimeter: number }> {
  const hErr = validatePositiveDimension(extrusionHeight, 'Extrusion height');
  if (hErr) return fail(hErr);

  const areaRes = polygonArea(baseVertices);
  if (!areaRes.ok) return areaRes;

  const volume = areaRes.value.area * extrusionHeight;
  if (!Number.isFinite(volume)) return fail('Extruded polygon volume overflowed.');

  return ok({
    volume,
    baseArea: areaRes.value.area,
    height: extrusionHeight,
    perimeter: areaRes.value.perimeter,
  });
}

// =====================================================================
// D. AREA UNIT CONVERSIONS (INTERNAL BASE UNIT: m²)
// =====================================================================

export const AREA_UNIT_DEFS: readonly QuantityUnitDef<AreaUnitId>[] = [
  { id: 'm2', label: 'Square Meters', symbol: 'm²', toBase: 1 },
  { id: 'cm2', label: 'Square Centimeters', symbol: 'cm²', toBase: 1e-4 },
  { id: 'mm2', label: 'Square Millimeters', symbol: 'mm²', toBase: 1e-6 },
  { id: 'km2', label: 'Square Kilometers', symbol: 'km²', toBase: 1e6 },
  { id: 'ha', label: 'Hectares', symbol: 'ha', toBase: 10000 },
  // Exact international acre: 43,560 ft² * (0.3048 m/ft)² = 4046.8564224 m²
  { id: 'ac', label: 'Acres', symbol: 'ac', toBase: 4046.8564224 },
  // Exact square foot: (0.3048 m/ft)² = 0.09290304 m²
  { id: 'ft2', label: 'Square Feet', symbol: 'ft²', toBase: 0.09290304 },
] as const;

export function convertAreaUnit(
  value: number,
  fromUnit: AreaUnitId | string,
  toUnit: AreaUnitId | string,
): GeometryResult<number> {
  const valErr = validateFiniteNumber(value, 'Area value');
  if (valErr) return fail(valErr);

  const fromDef = AREA_UNIT_DEFS.find((u) => u.id === fromUnit);
  if (!fromDef) return fail(`Invalid source area unit "${fromUnit}".`);
  const toDef = AREA_UNIT_DEFS.find((u) => u.id === toUnit);
  if (!toDef) return fail(`Invalid target area unit "${toUnit}".`);

  if (fromDef.id === toDef.id) return ok(value);

  const result = (value * fromDef.toBase) / toDef.toBase;
  if (!Number.isFinite(result)) return fail('Area conversion overflowed to a non-finite number.');
  return ok(result);
}

// =====================================================================
// E. VOLUME UNIT CONVERSIONS (INTERNAL BASE UNIT: m³)
// =====================================================================

export const VOLUME_UNIT_DEFS: readonly QuantityUnitDef<VolumeUnitId>[] = [
  { id: 'm3', label: 'Cubic Meters', symbol: 'm³', toBase: 1 },
  { id: 'L', label: 'Litres', symbol: 'L', toBase: 0.001 },
  { id: 'mL', label: 'Millilitres', symbol: 'mL', toBase: 1e-6 },
  { id: 'cm3', label: 'Cubic Centimeters', symbol: 'cm³', toBase: 1e-6 },
  { id: 'mm3', label: 'Cubic Millimeters', symbol: 'mm³', toBase: 1e-9 },
  // Exact US liquid gallon: 231 in³ * (0.0254 m/in)³ = 0.003785411784 m³
  { id: 'gal_us', label: 'US Gallons', symbol: 'US gal', toBase: 0.003785411784 },
  // Exact cubic foot: (0.3048 m/ft)³ = 0.028316846592 m³
  { id: 'ft3', label: 'Cubic Feet', symbol: 'ft³', toBase: 0.028316846592 },
] as const;

export function convertVolumeUnit(
  value: number,
  fromUnit: VolumeUnitId | string,
  toUnit: VolumeUnitId | string,
): GeometryResult<number> {
  const valErr = validateFiniteNumber(value, 'Volume value');
  if (valErr) return fail(valErr);

  const fromDef = VOLUME_UNIT_DEFS.find((u) => u.id === fromUnit);
  if (!fromDef) return fail(`Invalid source volume unit "${fromUnit}".`);
  const toDef = VOLUME_UNIT_DEFS.find((u) => u.id === toUnit);
  if (!toDef) return fail(`Invalid target volume unit "${toUnit}".`);

  if (fromDef.id === toDef.id) return ok(value);

  const result = (value * fromDef.toBase) / toDef.toBase;
  if (!Number.isFinite(result)) return fail('Volume conversion overflowed to a non-finite number.');
  return ok(result);
}

// =====================================================================
// F. MEASUREMENT UNCERTAINTY PROPAGATION (INDEPENDENT STANDARD ERRORS)
// =====================================================================

/**
 * Propagates independent standard uncertainties for addition or subtraction:
 *   q = a ± b
 *   σ_q = sqrt(σ_a^2 + σ_b^2)
 */
export function propagateAddSubUncertainty(
  a: UncertainValue,
  b: UncertainValue,
  operation: 'add' | 'sub',
): GeometryResult<UncertainValue> {
  const aErr = validateUncertainValue(a, 'Operand A');
  if (aErr) return fail(aErr);
  const bErr = validateUncertainValue(b, 'Operand B');
  if (bErr) return fail(bErr);

  const value = operation === 'add' ? a.value + b.value : a.value - b.value;
  const uncertainty = Math.hypot(a.uncertainty, b.uncertainty);

  if (!Number.isFinite(value) || !Number.isFinite(uncertainty)) {
    return fail('Uncertainty propagation overflowed to a non-finite number.');
  }
  return ok({ value, uncertainty });
}

/**
 * Propagates independent standard uncertainties for multiplication or division:
 *   q = a * b  or  q = a / b
 *   σ_q = |q| * sqrt((σ_a / a)^2 + (σ_b / b)^2)
 *
 * Edge case: for multiplication when a or b is 0, uses the exact first-order
 * partial derivative form: σ_(ab) = sqrt((b * σ_a)^2 + (a * σ_b)^2), which
 * avoids dividing by zero. For division, b = 0 is rejected as division by zero.
 */
export function propagateMulDivUncertainty(
  a: UncertainValue,
  b: UncertainValue,
  operation: 'mul' | 'div',
): GeometryResult<UncertainValue> {
  const aErr = validateUncertainValue(a, 'Operand A');
  if (aErr) return fail(aErr);
  const bErr = validateUncertainValue(b, 'Operand B');
  if (bErr) return fail(bErr);

  if (operation === 'mul') {
    const value = a.value * b.value;
    // Partial-derivative quadrature avoids 0/0 when either operand value is 0.
    const uncertainty = Math.hypot(b.value * a.uncertainty, a.value * b.uncertainty);
    if (!Number.isFinite(value) || !Number.isFinite(uncertainty)) {
      return fail('Multiplication uncertainty propagation overflowed.');
    }
    return ok({ value, uncertainty });
  }

  if (b.value === 0) {
    return fail('Cannot divide by zero in uncertainty propagation.');
  }

  const value = a.value / b.value;
  // ∂(a/b)/∂a = 1/b, ∂(a/b)/∂b = -a/b^2 — avoids 0/0 when a.value is 0.
  const dA = a.uncertainty / b.value;
  const dB = (a.value * b.uncertainty) / (b.value * b.value);
  const uncertainty = Math.hypot(dA, dB);

  if (!Number.isFinite(value) || !Number.isFinite(uncertainty)) {
    return fail('Division uncertainty propagation overflowed.');
  }
  return ok({ value, uncertainty });
}

/**
 * Rectangle area uncertainty (independent dimensions):
 *   A = w * h
 *   σ_A = sqrt((h * σ_w)^2 + (w * σ_h)^2)
 */
export function propagateRectangleAreaUncertainty(
  width: UncertainValue,
  height: UncertainValue,
): GeometryResult<UncertainValue> {
  const wCheck = validateUncertainValue(width, 'Width');
  if (wCheck) return fail(wCheck);
  const hCheck = validateUncertainValue(height, 'Height');
  if (hCheck) return fail(hCheck);

  const wPos = validatePositiveDimension(width.value, 'Width');
  if (wPos) return fail(wPos);
  const hPos = validatePositiveDimension(height.value, 'Height');
  if (hPos) return fail(hPos);

  return propagateMulDivUncertainty(width, height, 'mul');
}

/**
 * Cuboid volume uncertainty (independent dimensions):
 *   V = l * w * h
 *   σ_V = sqrt((w * h * σ_l)^2 + (l * h * σ_w)^2 + (l * w * σ_h)^2)
 */
export function propagateCuboidVolumeUncertainty(
  length: UncertainValue,
  width: UncertainValue,
  height: UncertainValue,
): GeometryResult<UncertainValue> {
  const lCheck = validateUncertainValue(length, 'Length');
  if (lCheck) return fail(lCheck);
  const wCheck = validateUncertainValue(width, 'Width');
  if (wCheck) return fail(wCheck);
  const hCheck = validateUncertainValue(height, 'Height');
  if (hCheck) return fail(hCheck);

  const lPos = validatePositiveDimension(length.value, 'Length');
  if (lPos) return fail(lPos);
  const wPos = validatePositiveDimension(width.value, 'Width');
  if (wPos) return fail(wPos);
  const hPos = validatePositiveDimension(height.value, 'Height');
  if (hPos) return fail(hPos);

  const value = length.value * width.value * height.value;
  const uncertainty = Math.hypot(
    width.value * height.value * length.uncertainty,
    length.value * height.value * width.uncertainty,
    length.value * width.value * height.uncertainty,
  );

  if (!Number.isFinite(value) || !Number.isFinite(uncertainty)) {
    return fail('Cuboid volume uncertainty propagation overflowed.');
  }
  return ok({ value, uncertainty });
}

/**
 * Cylinder volume uncertainty (independent radius and height):
 *   V = π * r^2 * h
 *   ∂V/∂r = 2 * π * r * h
 *   ∂V/∂h = π * r^2
 *   σ_V = sqrt((2 * π * r * h * σ_r)^2 + (π * r^2 * σ_h)^2)
 */
export function propagateCylinderVolumeUncertainty(
  radius: UncertainValue,
  height: UncertainValue,
): GeometryResult<UncertainValue> {
  const rCheck = validateUncertainValue(radius, 'Radius');
  if (rCheck) return fail(rCheck);
  const hCheck = validateUncertainValue(height, 'Height');
  if (hCheck) return fail(hCheck);

  const rPos = validatePositiveDimension(radius.value, 'Radius');
  if (rPos) return fail(rPos);
  const hPos = validatePositiveDimension(height.value, 'Height');
  if (hPos) return fail(hPos);

  const value = Math.PI * radius.value * radius.value * height.value;
  const dVdR = 2 * Math.PI * radius.value * height.value;
  const dVdH = Math.PI * radius.value * radius.value;
  const uncertainty = Math.hypot(dVdR * radius.uncertainty, dVdH * height.uncertainty);

  if (!Number.isFinite(value) || !Number.isFinite(uncertainty)) {
    return fail('Cylinder volume uncertainty propagation overflowed.');
  }
  return ok({ value, uncertainty });
}
