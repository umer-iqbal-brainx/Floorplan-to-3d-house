/** Small 2D vector helpers. Plan space: metres, x right, y up. */
import type { Point } from '@floorplan/plan-schema';

export type Vec2 = Point;

export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec2, k: number): Vec2 => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
export const len = (a: Vec2): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
export const samePoint = (a: Vec2, b: Vec2, eps: number): boolean => dist(a, b) <= eps;

/** Parameter of the projection of `p` onto the infinite line a->b (0 at a, 1 at b). */
export function projectT(p: Vec2, a: Vec2, b: Vec2): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  return l2 === 0 ? 0 : dot(sub(p, a), ab) / l2;
}

/** Closest point on segment a-b to p, with its clamped parameter and distance. */
export function closestOnSegment(p: Vec2, a: Vec2, b: Vec2): { point: Vec2; t: number; d: number } {
  const t = Math.min(1, Math.max(0, projectT(p, a, b)));
  const point = lerp(a, b, t);
  return { point, t, d: dist(p, point) };
}

/**
 * Proper or touching intersection of segments p1-p2 and q1-q2.
 * Returns parameters along each segment, or null for parallel / disjoint segments.
 */
export function segmentIntersection(
  p1: Vec2,
  p2: Vec2,
  q1: Vec2,
  q2: Vec2,
): { t: number; u: number; point: Vec2 } | null {
  const r = sub(p2, p1);
  const s = sub(q2, q1);
  const denom = cross(r, s);
  if (Math.abs(denom) < 1e-12) return null;
  const qp = sub(q1, p1);
  const t = cross(qp, s) / denom;
  const u = cross(qp, r) / denom;
  const e = 1e-9;
  if (t < -e || t > 1 + e || u < -e || u > 1 + e) return null;
  return { t, u, point: lerp(p1, p2, t) };
}

/** Signed area (shoelace). Positive for counter-clockwise in a y-up frame. */
export function signedArea(poly: readonly Vec2[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/** Area-weighted centroid; falls back to the vertex mean for degenerate polygons. */
export function centroid(poly: readonly Vec2[]): Vec2 {
  const area = signedArea(poly);
  if (Math.abs(area) < 1e-12) {
    const sum = poly.reduce((acc, p) => add(acc, p), { x: 0, y: 0 });
    return scale(sum, 1 / Math.max(1, poly.length));
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const f = a.x * b.y - b.x * a.y;
    cx += (a.x + b.x) * f;
    cy += (a.y + b.y) * f;
  }
  return { x: cx / (6 * area), y: cy / (6 * area) };
}

/** Even-odd point in polygon test. */
export function pointInPolygon(p: Vec2, poly: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** Round to a fixed number of decimals (keeps emitted JSON tidy). */
export const round = (v: number, decimals = 4): number => {
  const k = 10 ** decimals;
  return Math.round(v * k) / k;
};
