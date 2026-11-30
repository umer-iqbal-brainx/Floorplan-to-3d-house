/**
 * Weighted straight skeleton of a simple polygon, by wavefront simulation.
 *
 * Every edge moves inward along its normal at speed `weight` (1 = sloped roof plane, 0 = vertical
 * gable wall). Polygon vertices ride on the intersection of their two edges' moving lines. The
 * simulation jumps from event to event:
 *   - edge event: an edge shrinks to zero length, its two vertices merge;
 *   - split event: a vertex touches a non-adjacent edge, the wavefront splits in two.
 * All events within a small tolerance of the same time are resolved together, which is what makes
 * the right-angle outlines of houses (many simultaneous events) work. Polygons that collapse to
 * zero area become ridges.
 *
 * The time at which the wavefront passes a point is its height above the eaves in units of
 * "metres per unit slope", so roof height = time * tan(pitch).
 *
 * The result is validated (every face closes, lies on its edge's plane, and the faces tile the
 * outline). Anything unexpected throws SkeletonError so the caller can fall back.
 */
import { signedArea } from './outline.js';
import type { P2 } from './types.js';

export class SkeletonError extends Error {
  override name = 'SkeletonError';
}

export interface SkeletonNode {
  x: number;
  y: number;
  /** Wavefront time (horizontal distance travelled by a weight-1 edge). */
  t: number;
}

export interface SkeletonFace {
  /** Index of the outline edge this face belongs to. */
  edge: number;
  /** Node indices of the face boundary, starting with the edge's start and end points. */
  loop: number[];
}

export interface Skeleton {
  nodes: SkeletonNode[];
  faces: SkeletonFace[];
}

interface Line {
  /** Unit direction of the edge. */
  dx: number;
  dy: number;
  /** Unit inward normal. */
  nx: number;
  ny: number;
  /** Line at time t: n . p = c + w * t. */
  c: number;
  w: number;
}

interface Vtx {
  /** Edge entering this vertex. */
  prev: number;
  /** Edge leaving this vertex. */
  next: number;
  /** Node where this vertex started. */
  node: number;
  x0: number;
  y0: number;
  t0: number;
  vx: number;
  vy: number;
  /** Velocity undefined (antiparallel or mismatched parallel edges). Must be resolved at once. */
  degenerate: boolean;
}

const MAX_STEPS = 20000;

export function straightSkeleton(poly: readonly P2[], weights?: readonly number[]): Skeleton {
  const n = poly.length;
  if (n < 3) throw new SkeletonError('Polygon needs at least 3 points.');
  if (signedArea(poly) <= 0) throw new SkeletonError('Polygon must be counter-clockwise.');
  const w = poly.map((_, i) => weights?.[i] ?? 1);
  if (w.some((x) => !(x >= 0) || !Number.isFinite(x))) {
    throw new SkeletonError('Edge weights must be finite and non-negative.');
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const scale = Math.max(maxX - minX, maxY - minY);
  /** Tolerance for "touching" and "zero length" at an event. */
  const epsD = 1e-7 * scale;
  /** Nodes closer than this are the same node. */
  const epsMerge = 1e-6 * scale;
  /** Validation tolerance. */
  const epsCheck = 1e-5 * scale;

  const lines: Line[] = poly.map((p, i) => {
    const q = poly[(i + 1) % n]!;
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len === 0) throw new SkeletonError('Polygon has a zero-length edge.');
    const dx = (q.x - p.x) / len;
    const dy = (q.y - p.y) / len;
    return { dx, dy, nx: -dy, ny: dx, c: -dy * p.x + dx * p.y, w: w[i]! };
  });

  const nodes: SkeletonNode[] = [];
  const addNode = (x: number, y: number, t: number): number => {
    for (let i = 0; i < nodes.length; i++) {
      const m = nodes[i]!;
      if (
        Math.abs(m.x - x) <= epsMerge &&
        Math.abs(m.y - y) <= epsMerge &&
        Math.abs(m.t - t) <= epsMerge
      ) {
        return i;
      }
    }
    nodes.push({ x, y, t });
    return nodes.length - 1;
  };
  /** Boundary segments per face (pairs of node indices). */
  const segments: [number, number][][] = poly.map(() => []);
  const addSegment = (face: number, a: number, b: number) => {
    if (a !== b) segments[face]!.push([a, b]);
  };

  const makeVtx = (prev: number, next: number, node: number): Vtx => {
    const a = lines[prev]!;
    const b = lines[next]!;
    const m = nodes[node]!;
    const det = a.nx * b.ny - a.ny * b.nx;
    let vx = 0;
    let vy = 0;
    let degenerate = false;
    if (Math.abs(det) < 1e-9) {
      // Parallel neighbours. Same direction and speed: move straight along the normal.
      if (a.nx * b.nx + a.ny * b.ny > 0 && Math.abs(a.w - b.w) < 1e-12) {
        vx = a.nx * a.w;
        vy = a.ny * a.w;
      } else {
        degenerate = true;
      }
    } else {
      vx = (a.w * b.ny - a.ny * b.w) / det;
      vy = (a.nx * b.w - a.w * b.nx) / det;
    }
    return { prev, next, node, x0: m.x, y0: m.y, t0: m.t, vx, vy, degenerate };
  };

  const pos = (v: Vtx, t: number): P2 =>
    v.degenerate
      ? { x: v.x0, y: v.y0 }
      : { x: v.x0 + v.vx * (t - v.t0), y: v.y0 + v.vy * (t - v.t0) };

  /** Ends a vertex's trajectory at node m: the arc bounds both of its faces. */
  const endVtx = (v: Vtx, m: number) => {
    addSegment(v.prev, v.node, m);
    addSegment(v.next, v.node, m);
  };

  const first: Vtx[] = poly.map((p, i) => makeVtx((i - 1 + n) % n, i, addNode(p.x, p.y, 0)));
  for (let i = 0; i < n; i++) {
    const a = first[i]!.node;
    const b = first[(i + 1) % n]!.node;
    if (a === b) throw new SkeletonError('Polygon has coincident points.');
    addSegment(i, a, b);
  }

  // Copy: the wavefront arrays are edited in place, `first` keeps the outline start nodes.
  const polys: Vtx[][] = [[...first]];
  let t = 0;

  /** The two points furthest apart and the largest distance of any point from their line. */
  const spread = (pts: P2[]) => {
    let i0 = 0;
    let j0 = 0;
    let best = -1;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const d = Math.hypot(pts[j]!.x - pts[i]!.x, pts[j]!.y - pts[i]!.y);
        if (d > best) {
          best = d;
          i0 = i;
          j0 = j;
        }
      }
    }
    const o = pts[i0]!;
    const ux = best > 0 ? (pts[j0]!.x - o.x) / best : 1;
    const uy = best > 0 ? (pts[j0]!.y - o.y) / best : 0;
    let width = 0;
    for (const q of pts) width = Math.max(width, Math.abs((q.x - o.x) * uy - (q.y - o.y) * ux));
    return { o, ux, uy, length: Math.max(best, 0), width };
  };

  /**
   * Zero-width wavefront: it has collapsed onto a ridge line. Its vertices are projected onto
   * that line and every remaining edge's face gets the ridge pieces between its two ends, so the
   * faces on both sides share exactly the same segments.
   */
  const finish = (p: Vtx[], pts: P2[]) => {
    const { o, ux, uy } = spread(pts);
    const along = pts.map((q) => (q.x - o.x) * ux + (q.y - o.y) * uy);
    const ids = along.map((sv) => addNode(o.x + ux * sv, o.y + uy * sv, t));
    p.forEach((v, k) => endVtx(v, ids[k]!));
    const chain = [...new Set(ids)].sort(
      (a, b) =>
        (nodes[a]!.x - o.x) * ux +
        (nodes[a]!.y - o.y) * uy -
        ((nodes[b]!.x - o.x) * ux + (nodes[b]!.y - o.y) * uy),
    );
    for (let k = 0; k < p.length; k++) {
      const ia = chain.indexOf(ids[k]!);
      const ib = chain.indexOf(ids[(k + 1) % p.length]!);
      const step = ia <= ib ? 1 : -1;
      for (let i = ia; i !== ib; i += step) addSegment(p[k]!.next, chain[i]!, chain[i + step]!);
    }
  };

  /**
   * Splits wavefront polygon p (index pi) where vertex k touches the edge leaving vertex j:
   * one part keeps the vertices after k up to j, the other those after j up to k.
   */
  const split = (pi: number, p: Vtx[], pts: P2[], k: number, j: number) => {
    const r = p[k]!;
    const e = p[j]!.next;
    const j1 = (j + 1) % p.length;
    const m = addNode(pts[k]!.x, pts[k]!.y, t);
    endVtx(r, m);
    const p1: Vtx[] = [makeVtx(e, r.next, m)];
    for (let i = (k + 1) % p.length; ; i = (i + 1) % p.length) {
      p1.push(p[i]!);
      if (i === j) break;
    }
    const p2: Vtx[] = [];
    for (let i = j1; i !== k; i = (i + 1) % p.length) p2.push(p[i]!);
    p2.push(makeVtx(r.prev, e, m));
    polys.splice(pi, 1, p1, p2);
  };

  /** Applies one topological change at time t. Returns false when there is nothing left to do. */
  const resolveOnce = (): boolean => {
    for (let pi = 0; pi < polys.length; pi++) {
      const p = polys[pi]!;
      const pts = p.map((v) => pos(v, t));
      if (p.length < 3 || spread(pts).width <= epsD) {
        finish(p, pts);
        polys.splice(pi, 1);
        return true;
      }
      // Edge events: zero-length edges merge their two vertices.
      for (let k = 0; k < p.length; k++) {
        const k1 = (k + 1) % p.length;
        const a = pts[k]!;
        const b = pts[k1]!;
        if (Math.hypot(b.x - a.x, b.y - a.y) <= epsD) {
          const m = addNode((a.x + b.x) / 2, (a.y + b.y) / 2, t);
          const va = p[k]!;
          const vb = p[k1]!;
          endVtx(va, m);
          endVtx(vb, m);
          const merged = makeVtx(va.prev, vb.next, m);
          if (k1 === 0) {
            p.splice(k, 1, merged);
            p.shift();
          } else {
            p.splice(k, 2, merged);
          }
          return true;
        }
      }
      // Spikes: a vertex between two antiparallel edges on (almost) the same line is the tip of a
      // zero-width spike. The neighbour nearer the tip lies on the far edge: split there.
      for (let k = 0; k < p.length; k++) {
        const v = p[k]!;
        if (!v.degenerate) continue;
        const a = lines[v.prev]!;
        const b = lines[v.next]!;
        if (a.nx * b.nx + a.ny * b.ny > 0) continue;
        const kp = (k - 1 + p.length) % p.length;
        const kn = (k + 1) % p.length;
        const q = pts[k]!;
        const da = Math.hypot(pts[kp]!.x - q.x, pts[kp]!.y - q.y);
        const db = Math.hypot(pts[kn]!.x - q.x, pts[kn]!.y - q.y);
        if (da <= db) split(pi, p, pts, kp, k);
        else split(pi, p, pts, kn, kp);
        return true;
      }
      // Split events: a vertex touching a non-adjacent edge.
      for (let k = 0; k < p.length; k++) {
        const q = pts[k]!;
        for (let j = 0; j < p.length; j++) {
          const j1 = (j + 1) % p.length;
          if (j === k || j1 === k) continue;
          const L = lines[p[j]!.next]!;
          const d = L.nx * q.x + L.ny * q.y - L.c - L.w * t;
          if (Math.abs(d) > epsD) continue;
          const a = pts[j]!;
          const b = pts[j1]!;
          const s = L.dx * (q.x - a.x) + L.dy * (q.y - a.y);
          const len = L.dx * (b.x - a.x) + L.dy * (b.y - a.y);
          if (s < -epsD || s > len + epsD) continue;
          split(pi, p, pts, k, j);
          return true;
        }
      }
    }
    return false;
  };

  const resolve = () => {
    for (let i = 0; resolveOnce(); i++) {
      if (i > MAX_STEPS) throw new SkeletonError('Too many simultaneous events.');
    }
  };

  /** Earliest future event time over all wavefront polygons. */
  const nextEventTime = (): number => {
    let best = Infinity;
    for (const p of polys) {
      for (const v of p) {
        if (v.degenerate) throw new SkeletonError('Unresolved degenerate vertex.');
      }
      const pts = p.map((v) => pos(v, t));
      for (let k = 0; k < p.length; k++) {
        const k1 = (k + 1) % p.length;
        const va = p[k]!;
        const vb = p[k1]!;
        const L = lines[va.next]!;
        // Edge event: signed length along the edge direction reaches zero.
        const len = L.dx * (pts[k1]!.x - pts[k]!.x) + L.dy * (pts[k1]!.y - pts[k]!.y);
        const rate = L.dx * (vb.vx - va.vx) + L.dy * (vb.vy - va.vy);
        if (rate < -1e-12) {
          const te = t - len / rate;
          if (te > t && te < best) best = te;
        }
      }
      // Split event: a vertex reaches the moving line of a non-adjacent edge within its extent.
      for (let k = 0; k < p.length; k++) {
        const r = p[k]!;
        const q = pts[k]!;
        for (let j = 0; j < p.length; j++) {
          const j1 = (j + 1) % p.length;
          if (j === k || j1 === k) continue;
          const L = lines[p[j]!.next]!;
          const approach = L.w - (L.nx * r.vx + L.ny * r.vy);
          if (approach <= 1e-12) continue;
          const d = L.nx * q.x + L.ny * q.y - L.c - L.w * t;
          if (d < -epsD) continue;
          const te = t + Math.max(d, 0) / approach;
          if (te <= t || te >= best) continue;
          const hit = pos(r, te);
          const a = pos(p[j]!, te);
          const b = pos(p[j1]!, te);
          const s = L.dx * (hit.x - a.x) + L.dy * (hit.y - a.y);
          const len = L.dx * (b.x - a.x) + L.dy * (b.y - a.y);
          if (s < -epsD || s > len + epsD) continue;
          best = te;
        }
      }
    }
    return best;
  };

  resolve();
  for (let step = 0; polys.length > 0; step++) {
    if (step > MAX_STEPS) throw new SkeletonError('Too many events.');
    const te = nextEventTime();
    if (!Number.isFinite(te)) throw new SkeletonError('Wavefront stopped without collapsing.');
    t = te;
    resolve();
  }

  const faces = poly.map((_, i) => ({ edge: i, loop: splitTJunctions(chainFace(i)) }));
  validate(faces);
  return { nodes, faces };

  /** Chains a face's boundary segments into one loop, keeping the face on the left. */
  function chainFace(i: number): number[] {
    const L = lines[i]!;
    const start = first[i]!.node;
    const end = first[(i + 1) % n]!.node;
    // Gable faces are vertical: walk them in (along-edge, height) coordinates instead of plan.
    const coord = (k: number): P2 => {
      const m = nodes[k]!;
      return L.w > 0 ? { x: m.x, y: m.y } : { x: L.dx * m.x + L.dy * m.y, y: m.t };
    };
    const adj = new Map<number, number[]>();
    const seen = new Set<string>();
    for (const [a, b] of segments[i]!) {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (seen.has(key)) continue;
      seen.add(key);
      adj.set(a, [...(adj.get(a) ?? []), b]);
      adj.set(b, [...(adj.get(b) ?? []), a]);
    }
    const used = new Set<string>([start < end ? `${start},${end}` : `${end},${start}`]);
    const loop = [start, end];
    let prev = start;
    let cur = end;
    while (cur !== start) {
      if (loop.length > seen.size + 1) throw new SkeletonError(`Face ${i} does not close.`);
      const pc = coord(cur);
      const pp = coord(prev);
      const bx = pp.x - pc.x;
      const by = pp.y - pc.y;
      let bestNext = -1;
      let bestAngle = Infinity;
      for (const cand of adj.get(cur) ?? []) {
        const key = cand < cur ? `${cand},${cur}` : `${cur},${cand}`;
        if (used.has(key)) continue;
        const pq = coord(cand);
        const cx = pq.x - pc.x;
        const cy = pq.y - pc.y;
        // Clockwise angle from the way back to the candidate: smallest = sharpest left turn.
        let ang = Math.atan2(cx * by - cy * bx, bx * cx + by * cy);
        if (ang <= 1e-12) ang += 2 * Math.PI;
        if (ang < bestAngle) {
          bestAngle = ang;
          bestNext = cand;
        }
      }
      if (bestNext < 0) throw new SkeletonError(`Face ${i} is open.`);
      used.add(bestNext < cur ? `${bestNext},${cur}` : `${cur},${bestNext}`);
      if (bestNext !== start) loop.push(bestNext);
      prev = cur;
      cur = bestNext;
    }
    if (used.size !== seen.size) throw new SkeletonError(`Face ${i} has stray segments.`);
    return loop;
  }

  /**
   * A ridge can pass straight through a node that another face has as a corner. Insert such
   * nodes into the loop so neighbouring faces share exact edges (no T-junctions, no cracks).
   */
  function splitTJunctions(loop: number[]): number[] {
    const out: number[] = [];
    for (let i = 0; i < loop.length; i++) {
      const a = nodes[loop[i]!]!;
      const b = nodes[loop[(i + 1) % loop.length]!]!;
      out.push(loop[i]!);
      const len = Math.hypot(b.x - a.x, b.y - a.y, b.t - a.t);
      if (len === 0) continue;
      const inner: { k: number; s: number }[] = [];
      nodes.forEach((m, k) => {
        if (loop.includes(k)) return;
        const s =
          ((m.x - a.x) * (b.x - a.x) + (m.y - a.y) * (b.y - a.y) + (m.t - a.t) * (b.t - a.t)) / len;
        if (s <= epsMerge || s >= len - epsMerge) return;
        const f = s / len;
        const off = Math.hypot(
          a.x + (b.x - a.x) * f - m.x,
          a.y + (b.y - a.y) * f - m.y,
          a.t + (b.t - a.t) * f - m.t,
        );
        if (off <= epsCheck / 4) inner.push({ k, s });
      });
      inner.sort((u, v) => u.s - v.s).forEach((x) => out.push(x.k));
    }
    return out;
  }

  function validate(fs: SkeletonFace[]) {
    let area = 0;
    for (const f of fs) {
      const L = lines[f.edge]!;
      for (const k of f.loop) {
        const m = nodes[k]!;
        if (m.t < -epsCheck) throw new SkeletonError('Node below the eaves.');
        const off = L.nx * m.x + L.ny * m.y - L.c - L.w * m.t;
        if (Math.abs(off) > epsCheck) throw new SkeletonError(`Face ${f.edge} is not planar.`);
      }
      const a = signedArea(f.loop.map((k) => nodes[k]!));
      if (L.w > 0 && a < -epsCheck * scale) throw new SkeletonError(`Face ${f.edge} is inverted.`);
      area += a;
    }
    const total = signedArea(poly);
    if (Math.abs(area - total) > epsCheck * scale) {
      throw new SkeletonError('Roof faces do not cover the outline.');
    }
  }
}
