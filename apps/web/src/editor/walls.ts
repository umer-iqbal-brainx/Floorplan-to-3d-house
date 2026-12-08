/**
 * Wall graph edits. All functions are pure: they take a PlanDoc and return a new one.
 * Walls are split only at real junctions (docs/plan.md, Decisions), so drawing a wall that ends
 * on another wall or crosses it splits both at that point. Openings follow the piece of wall
 * that holds their centre.
 */
import type { Device, Opening, PlanDoc, Point, Wall } from '@floorplan/plan-schema';
import {
  closestOnSegment,
  cross,
  dist,
  dot,
  lerp,
  projectT,
  round,
  samePoint,
  segmentIntersection,
  sub,
} from './geom';
import { fitOpening } from './openings';

/** Endpoints closer than this (metres) are the same junction. */
export const JOIN_EPS_M = 0.01;

export type NewId = (prefix: string) => string;

export interface WallProps {
  thicknessM: number;
  exterior: boolean;
}

const rp = (p: Point): Point => ({ x: round(p.x), y: round(p.y) });

export function wallLength(w: Pick<Wall, 'a' | 'b'>): number {
  return dist(w.a, w.b);
}

/**
 * Move each opening of `oldWall` onto whichever of `pieces` holds its centre. The opening's
 * hinge and swing are flipped when the new wall runs the other way, so the door stays put.
 */
export function remapOpenings(
  openings: readonly Opening[],
  oldWall: Wall,
  pieces: readonly Wall[],
): Opening[] {
  const oldDir = sub(oldWall.b, oldWall.a);
  return openings.map((o) => {
    if (o.wallId !== oldWall.id) return o;
    const centre = lerp(oldWall.a, oldWall.b, o.t);
    let best: { wall: Wall; d: number; t: number } | null = null;
    for (const p of pieces) {
      const c = closestOnSegment(centre, p.a, p.b);
      if (!best || c.d < best.d) best = { wall: p, d: c.d, t: c.t };
    }
    if (!best) return o;
    const reversed = dot(sub(best.wall.b, best.wall.a), oldDir) < 0;
    return {
      ...fitOpening({ ...o, t: best.t }, wallLength(best.wall)),
      wallId: best.wall.id,
      hinge: reversed ? (o.hinge === 'start' ? 'end' : 'start') : o.hinge,
      swing: reversed ? (o.swing === 'left' ? 'right' : 'left') : o.swing,
    };
  });
}

/**
 * Move each device on `oldWall` onto whichever of `pieces` is nearest to it. The position is
 * left as is: `syncDevices` puts it back on the new wall's face, on its room's side.
 */
export function remapDevices(
  devices: readonly Device[],
  oldWall: Wall,
  pieces: readonly Wall[],
): Device[] {
  return devices.map((d) => {
    if (d.wallId !== oldWall.id) return d;
    let best: { wall: Wall; d: number } | null = null;
    for (const p of pieces) {
      const c = closestOnSegment(d.position, p.a, p.b);
      if (!best || c.d < best.d) best = { wall: p, d: c.d };
    }
    return best ? { ...d, wallId: best.wall.id } : d;
  });
}

/** Split a wall at parameter t (0..1, exclusive). Returns the plan and the two new wall ids. */
export function splitWall(
  plan: PlanDoc,
  wallId: string,
  t: number,
  newId: NewId,
): { plan: PlanDoc; ids: [string, string] | null } {
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall) return { plan, ids: null };
  const p = rp(lerp(wall.a, wall.b, t));
  if (samePoint(p, wall.a, JOIN_EPS_M) || samePoint(p, wall.b, JOIN_EPS_M)) {
    return { plan, ids: null };
  }
  const w1: Wall = { ...wall, id: newId('wall'), b: p };
  const w2: Wall = { ...wall, id: newId('wall'), a: p };
  const walls = plan.walls.flatMap((w) => (w.id === wallId ? [w1, w2] : [w]));
  return {
    plan: {
      ...plan,
      walls,
      openings: remapOpenings(plan.openings, wall, [w1, w2]),
      devices: remapDevices(plan.devices, wall, [w1, w2]),
    },
    ids: [w1.id, w2.id],
  };
}

/** Split whichever wall `p` lies on (within eps, not at an endpoint). */
function splitAtPoint(plan: PlanDoc, p: Point, newId: NewId, skip: ReadonlySet<string>): PlanDoc {
  for (const w of plan.walls) {
    if (skip.has(w.id)) continue;
    if (samePoint(p, w.a, JOIN_EPS_M) || samePoint(p, w.b, JOIN_EPS_M)) continue;
    const c = closestOnSegment(p, w.a, w.b);
    if (c.d <= JOIN_EPS_M) return splitWall(plan, w.id, projectT(p, w.a, w.b), newId).plan;
  }
  return plan;
}

/**
 * Add a wall from a to b. Existing walls are split where the new wall ends on them or crosses
 * them, and the new wall is split at those crossings too. Returns the ids of the new pieces.
 */
export function addWall(
  plan: PlanDoc,
  a: Point,
  b: Point,
  props: WallProps,
  newId: NewId,
): { plan: PlanDoc; ids: string[] } {
  a = rp(a);
  b = rp(b);
  if (samePoint(a, b, JOIN_EPS_M)) return { plan, ids: [] };

  // Points along the new wall where it meets existing walls.
  const cuts: Point[] = [];
  for (const w of plan.walls) {
    const hit = segmentIntersection(a, b, w.a, w.b);
    if (hit) cuts.push(rp(hit.point));
    for (const e of [w.a, w.b]) {
      if (closestOnSegment(e, a, b).d <= JOIN_EPS_M) cuts.push(e);
    }
  }
  const pts = [a, b, ...cuts]
    .map((p) => ({ p, t: projectT(p, a, b) }))
    .sort((x, y) => x.t - y.t)
    .filter((x, i, arr) => i === 0 || !samePoint(x.p, arr[i - 1]!.p, JOIN_EPS_M))
    .map((x) => x.p);

  // Split existing walls at every point of the new wall that lies on them.
  let next = plan;
  for (const p of pts) next = splitAtPoint(next, p, newId, new Set());

  const ids: string[] = [];
  const walls = [...next.walls];
  for (let i = 1; i < pts.length; i++) {
    const pa = pts[i - 1]!;
    const pb = pts[i]!;
    if (samePoint(pa, pb, JOIN_EPS_M)) continue;
    // Skip pieces that duplicate an existing wall.
    if (
      walls.some(
        (w) =>
          (samePoint(w.a, pa, JOIN_EPS_M) && samePoint(w.b, pb, JOIN_EPS_M)) ||
          (samePoint(w.a, pb, JOIN_EPS_M) && samePoint(w.b, pa, JOIN_EPS_M)),
      )
    ) {
      continue;
    }
    const id = newId('wall');
    ids.push(id);
    walls.push({ id, a: pa, b: pb, ...props, source: 'user' });
  }
  return { plan: { ...next, walls }, ids };
}

/** Delete walls and the openings on them. */
export function deleteWalls(plan: PlanDoc, ids: ReadonlySet<string>): PlanDoc {
  const openings = plan.openings.filter((o) => !ids.has(o.wallId));
  const gone = new Set(plan.openings.filter((o) => ids.has(o.wallId)).map((o) => o.id));
  return {
    ...plan,
    walls: plan.walls.filter((w) => !ids.has(w.id)),
    openings,
    devices: plan.devices.filter((d) => d.openingId === undefined || !gone.has(d.openingId)),
  };
}

/** Walls with an endpoint at `p`. */
export function wallsAt(plan: PlanDoc, p: Point, eps = JOIN_EPS_M): Wall[] {
  return plan.walls.filter((w) => samePoint(w.a, p, eps) || samePoint(w.b, p, eps));
}

/**
 * Move a junction: every wall endpoint at `from` moves to `to`, so connected walls stay joined.
 * Walls that collapse to zero length are removed (with their openings). Openings are clamped
 * to stay inside their wall. With `newId`, the moved walls are joined to the graph like a drawn
 * wall: a wall the junction lands on, and walls the moved walls now cross, are split there.
 * Without it (live drag preview) no splitting happens.
 */
export function moveVertex(plan: PlanDoc, from: Point, to: Point, newId?: NewId): PlanDoc {
  to = rp(to);
  const movedIds = new Set<string>();
  const walls = plan.walls.map((w) => {
    const a = samePoint(w.a, from, JOIN_EPS_M);
    const b = samePoint(w.b, from, JOIN_EPS_M);
    if (a || b) movedIds.add(w.id);
    return { ...w, a: a ? to : w.a, b: b ? to : w.b };
  });
  const collapsed = new Set(walls.filter((w) => samePoint(w.a, w.b, JOIN_EPS_M)).map((w) => w.id));
  let moved = deleteWalls({ ...plan, walls }, collapsed);
  if (newId) {
    // Points where the moved walls now meet the rest of the graph.
    const pts: Point[] = [to];
    for (const w of moved.walls) {
      if (!movedIds.has(w.id)) continue;
      for (const o of moved.walls) {
        if (movedIds.has(o.id)) continue;
        const hit = segmentIntersection(w.a, w.b, o.a, o.b);
        if (hit) pts.push(rp(hit.point));
      }
    }
    for (const p of pts) moved = splitAllAt(moved, p, newId);
  }
  return clampAllOpenings(moved);
}

/** Split every wall that passes through `p` (not at one of its endpoints). */
function splitAllAt(plan: PlanDoc, p: Point, newId: NewId): PlanDoc {
  let next = plan;
  for (let guard = 0; guard < 50; guard++) {
    const before = next;
    next = splitAtPoint(next, p, newId, new Set());
    if (next === before) break;
  }
  return next;
}

/** Keep every opening inside its wall. */
export function clampAllOpenings(plan: PlanDoc): PlanDoc {
  const byId = new Map(plan.walls.map((w) => [w.id, w]));
  return {
    ...plan,
    openings: plan.openings.map((o) => {
      const w = byId.get(o.wallId);
      return w ? fitOpening(o, wallLength(w)) : o;
    }),
  };
}

/** True when b continues a in a straight line (same or opposite direction). */
function collinear(a: Wall, b: Wall): boolean {
  const da = sub(a.b, a.a);
  const db = sub(b.b, b.a);
  const la = Math.hypot(da.x, da.y);
  const lb = Math.hypot(db.x, db.y);
  return la > 0 && lb > 0 && Math.abs(cross(da, db)) / (la * lb) < 1e-3;
}

/**
 * Merge a wall with collinear neighbours at junctions where only the two of them meet
 * (undoes a split). Thickness and exterior flag come from `wallId`.
 */
export function mergeCollinear(plan: PlanDoc, wallId: string): PlanDoc {
  let current = plan.walls.find((w) => w.id === wallId);
  if (!current) return plan;
  let next = plan;
  for (let guard = 0; guard < 100; guard++) {
    const cur: Wall = current;
    const neighbour = (['a', 'b'] as const)
      .map((end) => {
        const at = wallsAt(next, cur[end]).filter((w) => w.id !== cur.id);
        return at.length === 1 && collinear(cur, at[0]!) ? { end, other: at[0]! } : null;
      })
      .find((x) => x !== null);
    if (!neighbour) break;
    const { end, other } = neighbour;
    const far = samePoint(other.a, cur[end], JOIN_EPS_M) ? other.b : other.a;
    const merged: Wall = end === 'a' ? { ...cur, a: far } : { ...cur, b: far };
    const walls = next.walls
      .filter((w) => w.id !== other.id)
      .map((w) => (w.id === cur.id ? merged : w));
    let openings = remapOpenings(next.openings, cur, [merged]);
    openings = remapOpenings(openings, other, [merged]);
    let devices = remapDevices(next.devices, cur, [merged]);
    devices = remapDevices(devices, other, [merged]);
    next = { ...next, walls, openings, devices };
    current = merged;
  }
  return next;
}

/** Update thickness / exterior flag of walls. */
export function setWallProps(
  plan: PlanDoc,
  ids: ReadonlySet<string>,
  props: Partial<WallProps>,
): PlanDoc {
  return { ...plan, walls: plan.walls.map((w) => (ids.has(w.id) ? { ...w, ...props } : w)) };
}

/** Nearest wall to `p` within `maxD`, with the projection parameter. */
export function nearestWall(
  plan: PlanDoc,
  p: Point,
  maxD: number,
): { wall: Wall; t: number; d: number } | null {
  let best: { wall: Wall; t: number; d: number } | null = null;
  for (const w of plan.walls) {
    const c = closestOnSegment(p, w.a, w.b);
    if (c.d <= maxD && (!best || c.d < best.d)) best = { wall: w, t: c.t, d: c.d };
  }
  return best;
}
