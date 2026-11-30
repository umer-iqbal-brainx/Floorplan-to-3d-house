import type { P2 } from './types.js';

/** Thrown for outlines a roof cannot be built on. The message is shown to the user. */
export class OutlineError extends Error {
  override name = 'OutlineError';
}

export interface CleanOutline {
  /** Counter-clockwise points, no duplicates, no collinear points, at least 3. */
  points: P2[];
  /**
   * For each cleaned edge i (points[i] to points[i+1]), the indices of the input edges it covers
   * (input edge j runs from input[j] to input[j+1]). Used to map gable edge choices.
   */
  sourceEdges: number[][];
}

/** Default tolerance in metres: points closer than this merge, deviations below it are straight. */
export const OUTLINE_TOLERANCE_M = 0.005;

export function signedArea(pts: readonly P2[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

interface Kept {
  p: P2;
  /** Input edges covered by the edge that starts at this point. */
  edges: number[];
}

/**
 * Cleans a building outline: drops non-finite input, merges duplicate points, removes collinear
 * points and zero-width spikes, makes it counter-clockwise and rejects self-intersections.
 * Throws OutlineError with a user-readable message when no valid polygon remains.
 */
export function cleanOutline(input: readonly P2[], tol = OUTLINE_TOLERANCE_M): CleanOutline {
  if (!Array.isArray(input) || input.length < 3) {
    throw new OutlineError('The outline needs at least 3 points.');
  }
  input.forEach((p, i) => {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      throw new OutlineError(`Outline point ${i} is not a valid number.`);
    }
  });

  let ring: Kept[] = input.map((p, i) => ({ p: { x: p.x, y: p.y }, edges: [i] }));

  // Repeat until stable: removing one point can make its neighbours collinear or duplicate.
  let changed = true;
  while (changed && ring.length >= 3) {
    changed = false;
    for (let i = 0; i < ring.length && ring.length >= 3; i++) {
      const prev = ring[(i - 1 + ring.length) % ring.length]!;
      const cur = ring[i]!;
      const next = ring[(i + 1) % ring.length]!;
      if (dist(cur.p, next.p) < tol) {
        // Duplicate: cur absorbs next's outgoing edge.
        cur.edges = [...cur.edges, ...next.edges];
        ring.splice((i + 1) % ring.length, 1);
        changed = true;
        break;
      }
      if (dist(prev.p, next.p) < tol || pointLineDistance(cur.p, prev.p, next.p) < tol) {
        // Collinear point or tip of a zero-width spike: prev's edge now runs straight to next.
        prev.edges = [...prev.edges, ...cur.edges];
        ring.splice(i, 1);
        changed = true;
        break;
      }
    }
  }

  if (ring.length < 3) {
    throw new OutlineError(
      'The outline has no area after removing duplicate and collinear points.',
    );
  }
  const crossing = findSelfIntersection(ring.map((k) => k.p));
  if (crossing) {
    const [a, b] = crossing;
    throw new OutlineError(
      `The outline crosses itself (edges ${Math.min(...ring[a]!.edges)} and ` +
        `${Math.min(...ring[b]!.edges)}). Fix the wall loop so it does not overlap.`,
    );
  }
  if (Math.abs(signedArea(ring.map((k) => k.p))) < tol * tol) {
    throw new OutlineError(
      'The outline has no area after removing duplicate and collinear points.',
    );
  }

  if (signedArea(ring.map((k) => k.p)) < 0) {
    // Reverse: new edge j runs from old point m-1-j to old point m-2-j, which is old edge m-2-j.
    const m = ring.length;
    ring = ring.map((_, j) => ({
      p: ring[m - 1 - j]!.p,
      edges: ring[(m - 2 - j + m) % m]!.edges,
    }));
  }

  const points = ring.map((k) => k.p);
  const sourceEdges = ring.map((k) => [...k.edges].sort((a, b) => a - b));
  return { points, sourceEdges };
}

/** Returns the first pair of non-adjacent edges that touch or cross, or undefined. */
export function findSelfIntersection(pts: readonly P2[]): [number, number] | undefined {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      const a1 = pts[i]!;
      const a2 = pts[(i + 1) % n]!;
      const b1 = pts[j]!;
      const b2 = pts[(j + 1) % n]!;
      if (adjacent) {
        // Adjacent edges share one point; they only overlap if they fold back on each other.
        const shared = j === i + 1 ? a2 : a1;
        const otherA = j === i + 1 ? a1 : a2;
        const otherB = j === i + 1 ? b2 : b1;
        if (n === 3) continue;
        if (foldsBack(shared, otherA, otherB)) return [i, j];
        continue;
      }
      if (segmentsTouch(a1, a2, b1, b2)) return [i, j];
    }
  }
  return undefined;
}

export interface OffsetOutline {
  points: P2[];
  /** For each new edge, the input edge it came from, or -1 for a bevel edge added at a corner. */
  source: number[];
}

/**
 * Offsets every edge outward (positive) or inward (negative) by its own distance. Corners are
 * mitred; where the mitre would reach further than 3x the largest offset (near-parallel edges with
 * different offsets, very sharp corners) the corner is bevelled with a short extra edge instead.
 * Throws OutlineError if the result is not a valid, same-orientation polygon.
 */
export function offsetOutline(pts: readonly P2[], distances: readonly number[]): OffsetOutline {
  const n = pts.length;
  const lines = pts.map((p, i) => {
    const q = pts[(i + 1) % n]!;
    const len = dist(p, q);
    const dx = (q.x - p.x) / len;
    const dy = (q.y - p.y) / len;
    // Inward normal of a CCW polygon is the left normal; offset outward by d moves against it.
    const nx = -dy;
    const ny = dx;
    const d = distances[i] ?? 0;
    return { nx, ny, c: nx * p.x + ny * p.y - d, d };
  });
  const maxD = Math.max(...distances.map(Math.abs), 0);
  const points: P2[] = [];
  const source: number[] = [];
  for (let k = 0; k < n; k++) {
    const prev = (k - 1 + n) % n;
    const a = lines[prev]!;
    const b = lines[k]!;
    const det = a.nx * b.ny - a.ny * b.nx;
    const orig = pts[k]!;
    let mitre: P2 | undefined;
    if (Math.abs(det) > 1e-9) {
      mitre = {
        x: (a.c * b.ny - a.ny * b.c) / det,
        y: (a.nx * b.c - a.c * b.nx) / det,
      };
    } else if (Math.abs(a.d - b.d) <= 1e-9 && a.nx * b.nx + a.ny * b.ny > 0) {
      mitre = { x: orig.x - b.nx * b.d, y: orig.y - b.ny * b.d };
    }
    if (mitre && dist(mitre, orig) <= 3 * maxD + 1e-9) {
      points.push(mitre);
      source.push(k);
      continue;
    }
    // Bevel: end of the previous offset edge, then start of this one, joined by a new edge.
    const endA = { x: orig.x - a.nx * a.d, y: orig.y - a.ny * a.d };
    const startB = { x: orig.x - b.nx * b.d, y: orig.y - b.ny * b.d };
    if (dist(endA, startB) <= 1e-9) {
      points.push(endA);
      source.push(k);
      continue;
    }
    points.push(endA, startB);
    source.push(-1, k);
  }
  if (signedArea(points) <= 0 || findSelfIntersection(points)) {
    throw new OutlineError('Overhang makes the outline overlap itself.');
  }
  return { points, source };
}

export function dist(a: P2, b: P2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Distance from p to the infinite line through a and b (or to a when a and b coincide). */
function pointLineDistance(p: P2, a: P2, b: P2): number {
  const len = dist(a, b);
  if (len === 0) return dist(p, a);
  return Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / len;
}

function cross(o: P2, a: P2, b: P2): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function onSegment(p: P2, a: P2, b: P2): boolean {
  return (
    Math.min(a.x, b.x) - 1e-12 <= p.x &&
    p.x <= Math.max(a.x, b.x) + 1e-12 &&
    Math.min(a.y, b.y) - 1e-12 <= p.y &&
    p.y <= Math.max(a.y, b.y) + 1e-12
  );
}

function segmentsTouch(a1: P2, a2: P2, b1: P2, b2: P2): boolean {
  const scale = Math.max(dist(a1, a2), dist(b1, b2), 1e-12);
  const eps = 1e-12 * scale * scale;
  const d1 = cross(b1, b2, a1);
  const d2 = cross(b1, b2, a2);
  const d3 = cross(a1, a2, b1);
  const d4 = cross(a1, a2, b2);
  if (
    ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) &&
    ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))
  ) {
    return true;
  }
  if (Math.abs(d1) <= eps && onSegment(a1, b1, b2)) return true;
  if (Math.abs(d2) <= eps && onSegment(a2, b1, b2)) return true;
  if (Math.abs(d3) <= eps && onSegment(b1, a1, a2)) return true;
  if (Math.abs(d4) <= eps && onSegment(b2, a1, a2)) return true;
  return false;
}

/** True if segments shared->a and shared->b overlap (point back along the same line). */
function foldsBack(shared: P2, a: P2, b: P2): boolean {
  const ax = a.x - shared.x;
  const ay = a.y - shared.y;
  const bx = b.x - shared.x;
  const by = b.y - shared.y;
  const c = ax * by - ay * bx;
  const scale = Math.hypot(ax, ay) * Math.hypot(bx, by);
  return Math.abs(c) <= 1e-12 * scale && ax * bx + ay * by > 0;
}
