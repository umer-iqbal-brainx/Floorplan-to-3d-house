import type { Point } from '@floorplan/plan-schema';

/** 2D vector helpers in plan metres (x right, y up). Pure functions, no Three.js. */

export const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Point, s: number): Point => ({ x: a.x * s, y: a.y * s });
export const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y;
export const cross = (a: Point, b: Point): number => a.x * b.y - a.y * b.x;
export const length = (a: Point): number => Math.hypot(a.x, a.y);
export const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
export const normalize = (a: Point): Point => {
  const l = length(a);
  return l === 0 ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
};
/** Left normal of a direction (rotate +90 degrees). */
export const leftNormal = (d: Point): Point => ({ x: -d.y, y: d.x });

/** Signed area, positive for counter-clockwise polygons. */
export function signedArea(poly: readonly Point[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

export function ensureCCW(poly: readonly Point[]): Point[] {
  return signedArea(poly) < 0 ? [...poly].reverse() : [...poly];
}

export function ensureCW(poly: readonly Point[]): Point[] {
  return signedArea(poly) > 0 ? [...poly].reverse() : [...poly];
}

/** Even-odd point in polygon test. Points on the boundary may go either way. */
export function pointInPolygon(p: Point, poly: readonly Point[]): boolean {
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

/** Intersection of the lines p + s*d and q + t*e, or null when (nearly) parallel. */
export function lineIntersection(p: Point, d: Point, q: Point, e: Point): Point | null {
  const den = cross(d, e);
  if (Math.abs(den) < 1e-9) return null;
  const s = cross(sub(q, p), e) / den;
  return add(p, scale(d, s));
}

/** Drops repeated points and points collinear with their neighbours. */
export function simplifyPolygon(poly: readonly Point[], eps = 1e-6): Point[] {
  let pts = poly.filter((p, i) => dist(p, poly[(i + 1) % poly.length]!) > eps);
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i - 1 + pts.length) % pts.length]!;
      const p = pts[i]!;
      const next = pts[(i + 1) % pts.length]!;
      const c = cross(sub(p, prev), sub(next, p));
      if (Math.abs(c) <= eps * Math.max(dist(prev, p), dist(p, next), 1)) {
        pts = pts.filter((_, j) => j !== i);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

/**
 * Offsets a simple polygon by `d` metres (positive = outward for a CCW polygon) with mitred
 * corners. Mitres are limited to 4 * |d| so near-reversing corners do not spike.
 */
export function offsetPolygon(poly: readonly Point[], d: number): Point[] {
  const ccw = ensureCCW(poly);
  const n = ccw.length;
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const prev = ccw[(i - 1 + n) % n]!;
    const p = ccw[i]!;
    const next = ccw[(i + 1) % n]!;
    const d1 = normalize(sub(p, prev));
    const d2 = normalize(sub(next, p));
    // Outward normal of a CCW polygon edge is the right normal.
    const n1 = { x: d1.y, y: -d1.x };
    const n2 = { x: d2.y, y: -d2.x };
    const hit = lineIntersection(add(prev, scale(n1, d)), d1, add(p, scale(n2, d)), d2);
    const fallback = add(p, scale(normalize(add(n1, n2)), d));
    if (!hit || dist(hit, p) > 4 * Math.abs(d)) out.push(fallback);
    else out.push(hit);
  }
  return out;
}

/** Keeps the part of `poly` where dot(p, axis) is between lo and hi (Sutherland-Hodgman). */
export function clipSlab(poly: readonly Point[], axis: Point, lo: number, hi: number): Point[] {
  const clip = (pts: readonly Point[], keep: (v: number) => number): Point[] => {
    const res: Point[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      const q = pts[(i + 1) % pts.length]!;
      const fp = keep(dot(p, axis));
      const fq = keep(dot(q, axis));
      if (fp >= 0) res.push(p);
      if (fp >= 0 !== fq >= 0 && fp !== fq) {
        const t = fp / (fp - fq);
        res.push(add(p, scale(sub(q, p), t)));
      }
    }
    return res;
  };
  const a = clip(poly, (v) => v - lo);
  return clip(a, (v) => hi - v);
}
