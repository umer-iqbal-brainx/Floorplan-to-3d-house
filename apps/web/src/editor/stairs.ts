/** Stairs: a polygon with a tread count, a direction and the floor it connects to. */
import type { PlanDoc, Point, Stair } from '@floorplan/plan-schema';
import { dist, round, signedArea } from './geom';

export interface FloorRef {
  id: string;
  name: string;
  index: number;
}

/** Typical tread depth used to suggest a tread count from the stair length. */
const TREAD_M = 0.28;

/** Axis-aligned rectangle from two opposite corners, counter-clockwise. */
export function rectPolygon(a: Point, b: Point): Point[] {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const y1 = Math.max(a.y, b.y);
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

/** Counter-clockwise copy (y-up), rounded, without repeated points. */
export function normalisePolygon(poly: readonly Point[]): Point[] {
  const out = poly
    .map((p) => ({ x: round(p.x), y: round(p.y) }))
    // Drop repeated points (zero-length edges), including last == first.
    .filter((p, i, arr) => dist(p, arr[(i + 1) % arr.length]!) > 1e-3 || arr.length === 1);
  return signedArea(out) < 0 ? out.reverse() : out;
}

/** Suggested tread count from the longest polygon edge. */
export function suggestTreads(poly: readonly Point[]): number {
  let longest = 0;
  poly.forEach((p, i) => (longest = Math.max(longest, dist(p, poly[(i + 1) % poly.length]!))));
  return Math.max(3, Math.round(longest / TREAD_M));
}

/**
 * Default target floor: the next floor up, else the next floor down.
 * Returns null when there is no other floor (a stair would be rejected by the API).
 */
export function defaultTarget(
  floors: readonly FloorRef[],
  currentId: string,
): { toFloorId: string; direction: Stair['direction'] } | null {
  const current = floors.find((f) => f.id === currentId);
  const others = floors.filter((f) => f.id !== currentId);
  if (others.length === 0) return null;
  const idx = current?.index ?? 0;
  const above = others.filter((f) => f.index > idx).sort((a, b) => a.index - b.index)[0];
  if (above) return { toFloorId: above.id, direction: 'up' };
  const below = others.sort((a, b) => b.index - a.index)[0]!;
  return { toFloorId: below.id, direction: 'down' };
}

export function makeStair(
  poly: readonly Point[],
  id: string,
  floorId: string,
  target: { toFloorId: string; direction: Stair['direction'] },
): Stair | null {
  const polygon = normalisePolygon(poly);
  if (polygon.length < 3 || Math.abs(signedArea(polygon)) < 0.05) return null;
  return {
    id,
    polygon,
    treads: suggestTreads(polygon),
    direction: target.direction,
    fromFloorId: floorId,
    toFloorId: target.toFloorId,
  };
}

export type StairPatch = Partial<Pick<Stair, 'treads' | 'direction' | 'toFloorId'>>;

export function patchStair(plan: PlanDoc, id: string, patch: StairPatch): PlanDoc {
  return {
    ...plan,
    stairs: plan.stairs.map((s) => {
      if (s.id !== id) return s;
      const next = { ...s, ...patch };
      if (!Number.isInteger(next.treads) || next.treads < 1) next.treads = s.treads;
      return next;
    }),
  };
}

export function moveStair(plan: PlanDoc, id: string, d: Point): PlanDoc {
  return {
    ...plan,
    stairs: plan.stairs.map((s) =>
      s.id === id
        ? { ...s, polygon: s.polygon.map((p) => ({ x: round(p.x + d.x), y: round(p.y + d.y) })) }
        : s,
    ),
  };
}

export function deleteStairs(plan: PlanDoc, ids: ReadonlySet<string>): PlanDoc {
  return { ...plan, stairs: plan.stairs.filter((s) => !ids.has(s.id)) };
}

/**
 * Run of a stair, matching the 3D builder (m1-geometry): the run follows the polygon's longest
 * edge; the bottom (fromFloor) is the end nearest polygon[0], the top is the far end.
 */
export function stairRun(poly: readonly Point[]): {
  /** Unit vector from bottom to top. */
  u: Point;
  /** Unit vector across the run. */
  n: Point;
  /** Extent along u (bottom, top) and across (min, max), as dot products with u and n. */
  from: number;
  to: number;
  acrossMin: number;
  acrossMax: number;
} {
  let best = 0;
  let longest = -1;
  poly.forEach((p, i) => {
    const l = dist(p, poly[(i + 1) % poly.length]!);
    if (l > longest) {
      longest = l;
      best = i;
    }
  });
  const a = poly[best]!;
  const b = poly[(best + 1) % poly.length]!;
  let u = { x: (b.x - a.x) / longest, y: (b.y - a.y) / longest };
  const along = poly.map((p) => p.x * u.x + p.y * u.y);
  const lo = Math.min(...along);
  const hi = Math.max(...along);
  // Bottom is the end nearest polygon[0].
  if (Math.abs(along[0]! - hi) < Math.abs(along[0]! - lo)) u = { x: -u.x, y: -u.y };
  const n = { x: -u.y, y: u.x };
  const alongU = poly.map((p) => p.x * u.x + p.y * u.y);
  const across = poly.map((p) => p.x * n.x + p.y * n.y);
  return {
    u,
    n,
    from: Math.min(...alongU),
    to: Math.max(...alongU),
    acrossMin: Math.min(...across),
    acrossMax: Math.max(...across),
  };
}

/** Tread lines (bounding-box width) and the bottom->top arrow, in plan metres. */
export function stairLines(
  poly: readonly Point[],
  treads: number,
): { treads: Point[][]; arrow: Point[] } {
  const r = stairRun(poly);
  const at = (s: number, c: number): Point => ({
    x: r.u.x * s + r.n.x * c,
    y: r.u.y * s + r.n.y * c,
  });
  const lines: Point[][] = [];
  for (let i = 1; i < treads; i++) {
    const s = r.from + ((r.to - r.from) * i) / treads;
    lines.push([at(s, r.acrossMin), at(s, r.acrossMax)]);
  }
  const mid = (r.acrossMin + r.acrossMax) / 2;
  return { treads: lines, arrow: [at(r.from, mid), at(r.to, mid)] };
}

/** Swap bottom and top: rotate the polygon so it starts at the vertex furthest up the run. */
export function reverseStairRun(plan: PlanDoc, id: string): PlanDoc {
  return {
    ...plan,
    stairs: plan.stairs.map((s) => {
      if (s.id !== id) return s;
      const { u } = stairRun(s.polygon);
      const along = s.polygon.map((p) => p.x * u.x + p.y * u.y);
      const k = along.indexOf(Math.max(...along));
      return { ...s, polygon: [...s.polygon.slice(k), ...s.polygon.slice(0, k)] };
    }),
  };
}
