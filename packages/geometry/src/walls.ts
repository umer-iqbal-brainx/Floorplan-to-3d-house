import type { Opening, Point, Wall } from '@floorplan/plan-schema';
import { TriangleSoup } from './mesh.js';
import {
  add,
  clipSlab,
  dist,
  dot,
  leftNormal,
  lineIntersection,
  normalize,
  scale,
  simplifyPolygon,
  sub,
} from './polygon.js';

/**
 * Wall footprints with mitred joins.
 *
 * Walls meet at nodes (shared endpoints). At each node the incident walls are sorted by angle and
 * each pair of neighbours shares one corner point: the intersection of their facing side lines.
 * Each wall end is then the "pie slice" corner-right, node, corner-left, so the walls around a
 * node tile it with no gap and no overlap, at L, T, X or any angle. A wall end that lands on the
 * middle of another wall (an unsplit T) is cut flat at that wall's face. Walls are never split.
 */

export interface WallFootprint {
  wall: Wall;
  /** Plan polygon of the wall body, CCW. */
  polygon: Point[];
  /** Unit direction a -> b. */
  dir: Point;
  length: number;
  /** Along-wall range (from a, in metres) where both faces are straight; openings must fit here. */
  uStart: number;
  uEnd: number;
}

interface HalfEdge {
  /** null for a virtual edge (the host wall of an unsplit T), which shapes corners only. */
  wallId: string | null;
  dir: Point;
  half: number;
  angle: number;
}

interface Node {
  p: Point;
  edges: HalfEdge[];
}

/** Corners farther than this many half-thicknesses from the node are clamped (very sharp angles). */
const MITRE_LIMIT = 6;

function distToSegment(p: Point, a: Point, b: Point): { d: number; u: number; len: number } {
  const ab = sub(b, a);
  const len = Math.hypot(ab.x, ab.y);
  const u = dot(sub(p, a), ab) / len;
  const c = add(a, scale(ab, Math.max(0, Math.min(1, u / len))));
  return { d: dist(p, c), u, len };
}

export function computeFootprints(walls: readonly Wall[], eps = 1e-3): Map<string, WallFootprint> {
  const nodes: Node[] = [];
  const nodeAt = (p: Point): Node => {
    const found = nodes.find((n) => dist(n.p, p) <= eps);
    if (found) return found;
    const n: Node = { p, edges: [] };
    nodes.push(n);
    return n;
  };
  const addEdge = (node: Node, wallId: string | null, dir: Point, half: number) => {
    node.edges.push({ wallId, dir, half, angle: Math.atan2(dir.y, dir.x) });
  };

  const ends = new Map<string, { a: Node; b: Node; dir: Point; length: number }>();
  for (const w of walls) {
    const length = dist(w.a, w.b);
    if (length <= eps) continue;
    const dir = normalize(sub(w.b, w.a));
    const a = nodeAt(w.a);
    const b = nodeAt(w.b);
    addEdge(a, w.id, dir, w.thicknessM / 2);
    addEdge(b, w.id, scale(dir, -1), w.thicknessM / 2);
    ends.set(w.id, { a, b, dir, length });
  }

  // Unsplit T: a node lying on the inside of another wall gets that wall as two virtual edges.
  for (const node of nodes) {
    for (const w of walls) {
      const e = ends.get(w.id);
      if (!e || e.a === node || e.b === node) continue;
      const { d, u, len } = distToSegment(node.p, w.a, w.b);
      if (d <= eps && u > eps && u < len - eps) {
        addEdge(node, null, e.dir, w.thicknessM / 2);
        addEdge(node, null, scale(e.dir, -1), w.thicknessM / 2);
      }
    }
  }

  for (const n of nodes) n.edges.sort((x, y) => x.angle - y.angle);

  /** Shared corner between edge e1 and the next edge e2 counter-clockwise from it. */
  const corner = (p: Point, e1: HalfEdge, e2: HalfEdge): Point => {
    const l1 = add(p, scale(leftNormal(e1.dir), e1.half));
    const r2 = sub(p, scale(leftNormal(e2.dir), e2.half));
    const hit = lineIntersection(l1, e1.dir, r2, e2.dir);
    if (!hit) return l1;
    const limit = MITRE_LIMIT * Math.max(e1.half, e2.half);
    const off = sub(hit, p);
    const d = Math.hypot(off.x, off.y);
    return d > limit ? add(p, scale(off, limit / d)) : hit;
  };

  /** End shape of wall `wallId` at `node`, ordered right corner -> (node) -> left corner. */
  const endShape = (node: Node, wallId: string): Point[] => {
    const es = node.edges;
    const i = es.findIndex((e) => e.wallId === wallId);
    const e = es[i]!;
    if (es.length === 1) {
      const l = scale(leftNormal(e.dir), e.half);
      return [sub(node.p, l), add(node.p, l)];
    }
    const prev = es[(i - 1 + es.length) % es.length]!;
    const next = es[(i + 1) % es.length]!;
    const right = corner(node.p, prev, e);
    const left = corner(node.p, e, next);
    const withNode = prev.wallId !== null && next.wallId !== null;
    return withNode ? [right, node.p, left] : [right, left];
  };

  const result = new Map<string, WallFootprint>();
  for (const w of walls) {
    const e = ends.get(w.id);
    if (!e) continue;
    const atA = endShape(e.a, w.id); // right side of the wall first, then left
    const atB = endShape(e.b, w.id); // at b, "right" of -dir is the wall's left side
    // CCW: a's right corner, along the right side to b, around b's end (reversed: b's shape runs
    // from the wall's left side to its right), back along the left side, then a's node.
    const raw = [atA[0]!, ...[...atB].reverse(), atA[atA.length - 1]!, ...atA.slice(1, -1)];
    const polygon = simplifyPolygon(raw, 1e-9);
    const u = (p: Point) => dot(sub(p, w.a), e.dir);
    result.set(w.id, {
      wall: w,
      polygon,
      dir: e.dir,
      length: e.length,
      uStart: Math.max(0, ...atA.map(u)),
      uEnd: Math.min(e.length, ...atB.map(u)),
    });
  }
  return result;
}

export interface OpeningSpan {
  opening: Opening;
  /** Along-wall range from a, metres, clamped to the straight part of the wall. */
  u0: number;
  u1: number;
  /** Heights above the floor elevation. */
  sill: number;
  top: number;
}

/**
 * Places openings on a wall: clamps them to the straight part, trims overlaps (earlier t wins),
 * clamps heights to the floor height. Spans narrower than 1 cm are dropped.
 */
export function openingSpans(
  fp: WallFootprint,
  openings: readonly Opening[],
  heightM: number,
): OpeningSpan[] {
  const spans: OpeningSpan[] = [];
  const sorted = [...openings].sort((x, y) => x.t - y.t);
  let cursor = fp.uStart;
  for (const o of sorted) {
    const c = o.t * fp.length;
    const u0 = Math.max(c - o.widthM / 2, cursor);
    const u1 = Math.min(c + o.widthM / 2, fp.uEnd);
    const sill = Math.max(0, Math.min(o.sillM, heightM));
    const top = Math.min(o.sillM + o.heightM, heightM);
    if (u1 - u0 < 0.01 || top - sill < 0.01) continue;
    spans.push({ opening: o, u0, u1, sill, top });
    cursor = u1;
  }
  return spans;
}

/**
 * Builds the wall body as pieces around its openings (no CSG): full-height pieces between
 * openings, plus a sill piece below and a lintel piece above each opening. One soup, one mesh.
 */
export function wallSoup(
  fp: WallFootprint,
  spans: readonly OpeningSpan[],
  y0: number,
  heightM: number,
): TriangleSoup {
  const soup = new TriangleSoup();
  const base = dot(fp.wall.a, fp.dir);
  const slab = (u0: number, u1: number) => clipSlab(fp.polygon, fp.dir, base + u0, base + u1);
  const big = fp.length + 100;
  let from = -big;
  for (const s of spans) {
    soup.prism(slab(from, s.u0), y0, y0 + heightM);
    const mid = slab(s.u0, s.u1);
    if (s.sill > 1e-3) soup.prism(mid, y0, y0 + s.sill);
    if (s.top < heightM - 1e-3) soup.prism(mid, y0 + s.top, y0 + heightM);
    from = s.u1;
  }
  soup.prism(slab(from, big), y0, y0 + heightM);
  return soup;
}

/** Point on the wall centreline `u` metres from a. */
export const alongWall = (fp: WallFootprint, u: number): Point => add(fp.wall.a, scale(fp.dir, u));
