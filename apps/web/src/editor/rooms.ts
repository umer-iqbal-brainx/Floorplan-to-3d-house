/**
 * Rooms from the wall graph: bounded planar faces of the wall centrelines.
 *
 * Pure and dependency-free (only plan-schema types) so it can move to packages/geometry.
 * Steps: split centrelines at crossings and T-junctions, merge points closer than `epsM`,
 * prune dangling edges, then walk faces keeping the interior on the left. Faces with positive
 * signed area are rooms (counter-clockwise, y-up); the negative one per component is the outside.
 */
import type { Point, Wall } from '@floorplan/plan-schema';

export interface FindRoomsOptions {
  /** Points closer than this are one junction. Default 0.02 m. */
  epsM?: number;
  /** Faces smaller than this are dropped. Default 0.1 m^2. */
  minAreaM2?: number;
}

interface P {
  x: number;
  y: number;
}

const sub = (a: P, b: P): P => ({ x: a.x - b.x, y: a.y - b.y });
const crossP = (a: P, b: P) => a.x * b.y - a.y * b.x;
const dotP = (a: P, b: P) => a.x * b.x + a.y * b.y;

function area(poly: readonly P[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/** Parameter of `p` projected onto segment a-b, if `p` lies within `eps` of the segment. */
function paramIfNear(p: P, a: P, b: P, eps: number): number | null {
  const ab = sub(b, a);
  const l2 = dotP(ab, ab);
  if (l2 === 0) return null;
  const t = Math.min(1, Math.max(0, dotP(sub(p, a), ab) / l2));
  const q = { x: a.x + ab.x * t, y: a.y + ab.y * t };
  return Math.hypot(p.x - q.x, p.y - q.y) <= eps ? t : null;
}

/**
 * Parameters along each wall where it must be split (0 and 1 always included):
 * wherever another wall's endpoint lies within `eps` of it (T-junctions, near-collinear
 * overlaps) and wherever two non-parallel walls properly cross (X-junctions).
 */
function splitParams(walls: readonly Wall[], eps: number): number[][] {
  const params = walls.map(() => [0, 1]);
  for (let i = 0; i < walls.length; i++) {
    const wi = walls[i]!;
    for (let j = 0; j < walls.length; j++) {
      if (i === j) continue;
      const wj = walls[j]!;
      for (const p of [wj.a, wj.b]) {
        const t = paramIfNear(p, wi.a, wi.b, eps);
        if (t !== null) params[i]!.push(t);
      }
      if (j < i) continue;
      const r = sub(wi.b, wi.a);
      const s = sub(wj.b, wj.a);
      const denom = crossP(r, s);
      const li = Math.hypot(r.x, r.y);
      const lj = Math.hypot(s.x, s.y);
      // Only clearly non-parallel pairs; near-parallel overlaps are covered by the endpoint test.
      if (li === 0 || lj === 0 || Math.abs(denom) < 1e-3 * li * lj) continue;
      const qp = sub(wj.a, wi.a);
      const t = crossP(qp, s) / denom;
      const u = crossP(qp, r) / denom;
      if (t > 0 && t < 1 && u > 0 && u < 1) {
        params[i]!.push(t);
        params[j]!.push(u);
      }
    }
  }
  return params;
}

/** Bounded faces of the wall-centreline graph, CCW, last point not repeated, outer face dropped. */
export function findRoomPolygons(walls: readonly Wall[], opts: FindRoomsOptions = {}): Point[][] {
  const eps = opts.epsM ?? 0.02;
  const minArea = opts.minAreaM2 ?? 0.1;

  // 1. Nodes: merge points within eps (first point wins as the representative).
  const nodes: P[] = [];
  const nodeAt = (p: P): number => {
    for (let k = 0; k < nodes.length; k++) {
      const n = nodes[k]!;
      if (Math.hypot(n.x - p.x, n.y - p.y) <= eps) return k;
    }
    nodes.push({ x: p.x, y: p.y });
    return nodes.length - 1;
  };

  // 2. Edges: each wall cut at its split parameters.
  const adj = new Map<number, Set<number>>();
  const link = (u: number, v: number) => {
    if (u === v) return;
    if (!adj.has(u)) adj.set(u, new Set());
    if (!adj.has(v)) adj.set(v, new Set());
    adj.get(u)!.add(v);
    adj.get(v)!.add(u);
  };
  const params = splitParams(walls, eps);
  walls.forEach((w, i) => {
    const ts = [...new Set(params[i]!)].sort((a, b) => a - b);
    let prev: number | null = null;
    for (const t of ts) {
      const n = nodeAt({ x: w.a.x + (w.b.x - w.a.x) * t, y: w.a.y + (w.b.y - w.a.y) * t });
      if (prev !== null) link(prev, n);
      prev = n;
    }
  });

  // 3. Prune dangling edges (degree 1) until none are left.
  const stack = [...adj.keys()].filter((k) => adj.get(k)!.size < 2);
  while (stack.length > 0) {
    const k = stack.pop()!;
    const ns = adj.get(k);
    if (!ns) continue;
    for (const m of ns) {
      const ms = adj.get(m)!;
      ms.delete(k);
      if (ms.size < 2) stack.push(m);
    }
    adj.delete(k);
  }

  // 4. Outgoing edges sorted counter-clockwise by angle.
  const sorted = new Map<number, number[]>();
  for (const [k, ns] of adj) {
    const o = nodes[k]!;
    sorted.set(
      k,
      [...ns].sort((a, b) => {
        const pa = nodes[a]!;
        const pb = nodes[b]!;
        return Math.atan2(pa.y - o.y, pa.x - o.x) - Math.atan2(pb.y - o.y, pb.x - o.x);
      }),
    );
  }

  // 5. Connected components, to recognise free-standing loops inside a room.
  const component = new Map<number, number>();
  let componentCount = 0;
  for (const start of adj.keys()) {
    if (component.has(start)) continue;
    const queue = [start];
    component.set(start, componentCount);
    while (queue.length > 0) {
      for (const m of adj.get(queue.pop()!)!) {
        if (!component.has(m)) {
          component.set(m, componentCount);
          queue.push(m);
        }
      }
    }
    componentCount++;
  }

  // 6. Face walk: after u->v, turn to the outgoing edge just clockwise of v->u.
  const visited = new Set<string>();
  const faces: { poly: P[]; component: number }[] = [];
  for (const [u0, outs] of sorted) {
    for (const v0 of outs) {
      if (visited.has(`${u0}>${v0}`)) continue;
      const cycle: number[] = [];
      let u = u0;
      let v = v0;
      let guard = 0;
      while (!visited.has(`${u}>${v}`) && guard++ < 100000) {
        visited.add(`${u}>${v}`);
        cycle.push(u);
        const around = sorted.get(v)!;
        const idx = around.indexOf(u);
        const next = around[(idx - 1 + around.length) % around.length]!;
        u = v;
        v = next;
      }
      const poly = cleanPolygon(
        cycle.map((k) => nodes[k]!),
        eps,
      );
      if (poly.length >= 3 && area(poly) >= minArea) {
        faces.push({ poly, component: component.get(u0)! });
      }
    }
  }

  // 7. Known limitation: Room has no holes. A loop that is not connected to the surrounding
  // walls (a column or shaft drawn as a free-standing rectangle) is dropped, and the room
  // around it keeps its full outline.
  const islands = new Set<number>();
  for (let c = 0; c < componentCount; c++) {
    const probe = [...component].find(([, cc]) => cc === c)![0];
    const p = nodes[probe]!;
    if (faces.some((f) => f.component !== c && pointInPolygon(p, f.poly))) islands.add(c);
  }
  return faces
    .filter((f) => !islands.has(f.component))
    .map((f) => f.poly.map((p) => ({ x: p.x, y: p.y })));
}

function pointInPolygon(p: P, poly: readonly P[]): boolean {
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

/** Drop back-and-forth spikes (bridges walked twice) and straight-through vertices. */
function cleanPolygon(input: readonly P[], eps: number): P[] {
  let pts = [...input];
  let changed = true;
  while (changed && pts.length >= 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i - 1 + pts.length) % pts.length]!;
      const cur = pts[i]!;
      const next = pts[(i + 1) % pts.length]!;
      const d1 = sub(cur, prev);
      const d2 = sub(next, cur);
      const l1 = Math.hypot(d1.x, d1.y);
      const l2 = Math.hypot(d2.x, d2.y);
      const spike = prev === next;
      // Straight-through: `cur` is within eps of the line prev-next and lies between them.
      const pn = sub(next, prev);
      const lpn = Math.hypot(pn.x, pn.y);
      const straight =
        l1 > 0 &&
        l2 > 0 &&
        lpn > 0 &&
        dotP(d1, d2) > 0 &&
        Math.abs(crossP(pn, sub(cur, prev))) / lpn <= eps;
      if (l1 === 0 || spike || straight) {
        pts.splice(i, 1);
        if (spike) {
          // Also drop the duplicate `next` that now follows `prev`.
          const j = i % pts.length;
          pts.splice(j, 1);
        }
        pts = pts.filter(Boolean);
        changed = true;
        break;
      }
    }
  }
  return pts;
}
