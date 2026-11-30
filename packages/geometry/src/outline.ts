import type { Point, Wall } from '@floorplan/plan-schema';
import { add, dist, dot, scale, signedArea, simplifyPolygon, sub } from './polygon.js';

/**
 * Outer boundary of a floor, traced along wall centrelines: the outer face of the wall graph.
 * Walls are split where an endpoint lands on another wall, dangling walls are pruned, and the
 * largest outer face wins (a detached outbuilding is ignored). Returns a CCW polygon, or null
 * when the walls enclose nothing.
 */
export function outlineFromWalls(walls: readonly Wall[], eps = 1e-3): Point[] | null {
  const pts: Point[] = [];
  const idx = (p: Point): number => {
    const i = pts.findIndex((q) => dist(p, q) <= eps);
    if (i >= 0) return i;
    pts.push(p);
    return pts.length - 1;
  };
  for (const w of walls) {
    idx(w.a);
    idx(w.b);
  }
  const edges = new Set<string>();
  const key = (i: number, j: number) => (i < j ? `${i}:${j}` : `${j}:${i}`);
  for (const w of walls) {
    const ab = sub(w.b, w.a);
    const len = Math.hypot(ab.x, ab.y);
    if (len <= eps) continue;
    const dir = scale(ab, 1 / len);
    // Split points: every node lying on this wall's centreline.
    const along = pts
      .map((p, i) => ({ i, u: dot(sub(p, w.a), dir), p }))
      .filter(({ u, p }) => u >= -eps && u <= len + eps && dist(p, add(w.a, scale(dir, u))) <= eps)
      .sort((x, y) => x.u - y.u);
    for (let k = 0; k + 1 < along.length; k++) {
      const i = along[k]!.i;
      const j = along[k + 1]!.i;
      if (i !== j) edges.add(key(i, j));
    }
  }

  const adj = new Map<number, Set<number>>();
  for (const k of edges) {
    const [i, j] = k.split(':').map(Number) as [number, number];
    if (!adj.has(i)) adj.set(i, new Set());
    if (!adj.has(j)) adj.set(j, new Set());
    adj.get(i)!.add(j);
    adj.get(j)!.add(i);
  }
  // Prune dangling walls: they bound no face.
  let pruned = true;
  while (pruned) {
    pruned = false;
    for (const [i, ns] of adj) {
      if (ns.size < 2) {
        for (const j of ns) adj.get(j)?.delete(i);
        adj.delete(i);
        pruned = true;
      }
    }
  }
  if (adj.size < 3) return null;

  const angle = (i: number, j: number) => Math.atan2(pts[j]!.y - pts[i]!.y, pts[j]!.x - pts[i]!.x);
  const sortedNbrs = new Map<number, number[]>();
  for (const [i, ns] of adj)
    sortedNbrs.set(
      i,
      [...ns].sort((a, b) => angle(i, a) - angle(i, b)),
    );

  // Face walk: arriving at v from u, leave by the edge just clockwise of v->u. Bounded faces come
  // out CCW, outer faces CW.
  const visited = new Set<string>();
  let best: Point[] | null = null;
  let bestArea = 0;
  for (const [u0, ns] of sortedNbrs) {
    for (const v0 of ns) {
      if (visited.has(`${u0}>${v0}`)) continue;
      const face: Point[] = [];
      let u = u0;
      let v = v0;
      for (let guard = 0; guard < 100000 && !visited.has(`${u}>${v}`); guard++) {
        visited.add(`${u}>${v}`);
        face.push(pts[u]!);
        const around = sortedNbrs.get(v)!;
        const back = around.indexOf(u);
        const w = around[(back - 1 + around.length) % around.length]!;
        u = v;
        v = w;
      }
      const a = signedArea(face);
      if (a < 0 && -a > bestArea) {
        bestArea = -a;
        best = face;
      }
    }
  }
  return best ? simplifyPolygon([...best].reverse()) : null;
}

/** Floor outline: exterior walls first, then all walls, then the bounding box of the walls. */
export function floorOutline(walls: readonly Wall[], eps = 1e-3): Point[] | null {
  const ext = walls.filter((w) => w.exterior);
  const fromExt = ext.length >= 3 ? outlineFromWalls(ext, eps) : null;
  if (fromExt) return fromExt;
  const fromAll = outlineFromWalls(walls, eps);
  if (fromAll) return fromAll;
  if (walls.length === 0) return null;
  const xs = walls.flatMap((w) => [w.a.x, w.b.x]);
  const ys = walls.flatMap((w) => [w.a.y, w.b.y]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  if (x1 - x0 < eps || y1 - y0 < eps) return null;
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}
