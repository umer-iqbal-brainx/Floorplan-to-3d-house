/**
 * Snapping for wall drawing and endpoint moves.
 *
 * Order: existing endpoints, then the angle ray (15 degree steps, covers 45 and 90) where it meets
 * a wall line, then wall lines, then the angle ray alone. With an anchor the angle always snaps,
 * so traced walls come out straight. Hold the "no snap" key to skip it all.
 */
import type { Point, Wall } from '@floorplan/plan-schema';
import { closestOnSegment, dist, round, segmentIntersection } from './geom';

export type SnapKind = 'none' | 'endpoint' | 'wall' | 'angle' | 'angle+wall';

export interface SnapResult {
  point: Point;
  kind: SnapKind;
  /** Wall the point was snapped onto (for 'wall' / 'angle+wall'). */
  wallId?: string;
}

export interface SnapOptions {
  walls: readonly Wall[];
  /** Snap radius in metres (derive from a pixel radius and the zoom). */
  toleranceM: number;
  /** Start of the segment being drawn; enables angle snapping. */
  anchor?: Point | null;
  angleStepDeg?: number;
  /** Endpoints to ignore (the vertex being dragged). */
  exclude?: readonly Point[];
  /** Wall ids to ignore for line snapping (walls attached to the vertex being dragged). */
  excludeWalls?: ReadonlySet<string>;
  disabled?: boolean;
}

const rp = (p: Point): Point => ({ x: round(p.x), y: round(p.y) });

/** Snap `p` to the nearest multiple of `stepDeg` around `anchor`, keeping its projected length. */
export function snapAngle(anchor: Point, p: Point, stepDeg = 15): Point {
  const dx = p.x - anchor.x;
  const dy = p.y - anchor.y;
  const r = Math.hypot(dx, dy);
  if (r === 0) return p;
  const step = (stepDeg * Math.PI) / 180;
  const a = Math.round(Math.atan2(dy, dx) / step) * step;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const l = dx * ux + dy * uy;
  return { x: anchor.x + ux * l, y: anchor.y + uy * l };
}

export function snapPoint(raw: Point, opts: SnapOptions): SnapResult {
  if (opts.disabled) return { point: raw, kind: 'none' };
  const tol = opts.toleranceM;
  const exclude = opts.exclude ?? [];
  const isExcluded = (p: Point) => exclude.some((e) => dist(e, p) < 1e-9);
  const lineWalls = opts.walls.filter((w) => !opts.excludeWalls?.has(w.id));

  // 1. Endpoints.
  let best: { p: Point; d: number } | null = null;
  for (const w of opts.walls) {
    for (const e of [w.a, w.b]) {
      if (isExcluded(e)) continue;
      const d = dist(raw, e);
      if (d <= tol && (!best || d < best.d)) best = { p: e, d };
    }
  }
  if (best) return { point: best.p, kind: 'endpoint' };

  // 2. Angle ray meeting a wall line.
  const angled =
    opts.anchor && dist(opts.anchor, raw) > tol
      ? snapAngle(opts.anchor, raw, opts.angleStepDeg ?? 15)
      : null;
  if (angled && opts.anchor) {
    // Extend the ray well past the cursor so it can reach a nearby wall.
    const far = {
      x: opts.anchor.x + (angled.x - opts.anchor.x) * 4,
      y: opts.anchor.y + (angled.y - opts.anchor.y) * 4,
    };
    let hit: { p: Point; d: number; wallId: string } | null = null;
    for (const w of lineWalls) {
      const x = segmentIntersection(opts.anchor, far, w.a, w.b);
      if (!x) continue;
      const d = dist(x.point, raw);
      if (d <= tol && dist(x.point, opts.anchor) > 1e-6 && (!hit || d < hit.d)) {
        hit = { p: x.point, d, wallId: w.id };
      }
    }
    if (hit) return { point: rp(hit.p), kind: 'angle+wall', wallId: hit.wallId };
  }

  // 3. Wall lines.
  let onWall: { p: Point; d: number; wallId: string } | null = null;
  for (const w of lineWalls) {
    const c = closestOnSegment(raw, w.a, w.b);
    if (c.d <= tol && (!onWall || c.d < onWall.d)) onWall = { p: c.point, d: c.d, wallId: w.id };
  }
  if (onWall) return { point: rp(onWall.p), kind: 'wall', wallId: onWall.wallId };

  // 4. Angle alone.
  if (angled) return { point: rp(angled), kind: 'angle' };
  return { point: raw, kind: 'none' };
}
