// Ported from spikes/claude-extraction/src/postprocess.ts (Spike C).
// Post-processing of Claude's raw extraction, in the order set by
// docs/ai-extraction-prompt.md ("Post-processing in code"):
//   1. rescale resized px -> original px
//   2. merge endpoints, snap near-orthogonal walls, drop zero-length walls
//   3. split walls at T-junctions, re-attach openings to the segment that holds them
//   4. metres + y-flip
//   5. polygon winding (see note on swing_side at toPlan()).
import type {
  HingeSide,
  PlanDoc,
  PlanOpening,
  PlanRoom,
  PlanDevice,
  PlanStair,
  PlanWall,
  PostprocessResult,
  RawExtraction,
  RawOpening,
  SwingSide,
  Vec2,
} from './types.js';

export interface PostprocessOptions {
  /** Size of the ORIGINAL image (Claude saw a resized copy, size in raw.image). */
  originalWidth: number;
  originalHeight: number;
  /** Metres per ORIGINAL pixel, if known (e.g. from the manual scale tool). */
  mPerPx?: number;
  /** Endpoint merge / T-junction tolerance in RESIZED px; scaled to original px. Default 8. */
  tolResizedPx?: number;
  /** Max deviation from 0/90 degrees that gets snapped. Default 5. */
  snapDeg?: number;
  /** Used when no scale is given and the plan has no usable scale hints. */
  defaultMPerPx?: number;
}

// ---------- small geometry helpers ----------

const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.y * b.y;
const len = (a: Vec2) => Math.hypot(a.x, a.y);
export const dist = (a: Vec2, b: Vec2) => len(sub(a, b));

/** Parameter s of p projected on segment a->b (unclamped) and perpendicular distance. */
export function project(p: Vec2, a: Vec2, b: Vec2): { s: number; d: number } {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  if (l2 === 0) return { s: 0, d: dist(p, a) };
  const s = dot(sub(p, a), ab) / l2;
  const q = { x: a.x + s * ab.x, y: a.y + s * ab.y };
  return { s, d: dist(p, q) };
}

/** Signed area, positive = counter-clockwise in a Y-up frame. */
export function signedArea(poly: Vec2[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!,
      q = poly[(i + 1) % poly.length]!;
    s += p.x * q.y - q.x * p.y;
  }
  return s / 2;
}

class UnionFind {
  parent: number[];
  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
  }
  find(i: number): number {
    while (this.parent[i] !== i) {
      this.parent[i] = this.parent[this.parent[i]!]!;
      i = this.parent[i]!;
    }
    return i;
  }
  union(a: number, b: number) {
    this.parent[this.find(a)] = this.find(b);
  }
  groups(): Map<number, number[]> {
    const g = new Map<number, number[]>();
    this.parent.forEach((_, i) => {
      const r = this.find(i);
      g.set(r, [...(g.get(r) ?? []), i]);
    });
    return g;
  }
}

// ---------- step 1: rescale ----------

export function rescale(raw: RawExtraction, origW: number, origH: number): RawExtraction {
  const sx = origW / raw.image.width;
  const sy = origH / raw.image.height;
  const st = (sx + sy) / 2;
  const pt = (p: number[]) => [p[0]! * sx, p[1]! * sy];
  const seg = <T extends { x1: number; y1: number; x2: number; y2: number }>(o: T): T => ({
    ...o,
    x1: o.x1 * sx,
    y1: o.y1 * sy,
    x2: o.x2 * sx,
    y2: o.y2 * sy,
  });
  return {
    ...raw,
    image: { width: origW, height: origH },
    walls: raw.walls.map((w) => ({ ...seg(w), thickness_px: w.thickness_px * st })),
    openings: raw.openings.map(seg),
    scale_hints: raw.scale_hints.map(seg),
    rooms: raw.rooms.map((r) => ({ ...r, polygon: r.polygon.map(pt) })),
    stairs: raw.stairs.map((s) => ({ ...s, polygon: s.polygon.map(pt) })),
    devices: raw.devices.map((d) => ({ ...d, x: d.x * sx, y: d.y * sy })),
  };
}

// ---------- step 2 + 3: wall graph ----------

export interface GraphWall {
  a: number;
  b: number; // node indices
  rawId: string;
  thickness: number;
  exterior: boolean;
  confidence: number;
}
export interface WallGraph {
  nodes: Vec2[];
  walls: GraphWall[];
}

/** Merge endpoints within tol, snap near-orthogonal walls, drop zero-length and duplicate walls. */
export function buildGraph(
  raw: RawExtraction,
  tol: number,
  snapDeg: number,
  warnings: string[],
): WallGraph {
  const pts: Vec2[] = [];
  for (const w of raw.walls) pts.push({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });

  // 2a. merge endpoints (single-link clustering, n is small)
  const uf = new UnionFind(pts.length);
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++) if (dist(pts[i]!, pts[j]!) <= tol) uf.union(i, j);
  const nodeOf = new Map<number, number>();
  const nodes: Vec2[] = [];
  for (const members of uf.groups().values()) {
    const c = { x: 0, y: 0 };
    for (const m of members) {
      c.x += pts[m]!.x / members.length;
      c.y += pts[m]!.y / members.length;
    }
    for (const m of members) nodeOf.set(m, nodes.length);
    nodes.push(c);
  }
  let walls: GraphWall[] = raw.walls.map((w, i) => ({
    a: nodeOf.get(2 * i)!,
    b: nodeOf.get(2 * i + 1)!,
    rawId: w.id,
    thickness: w.thickness_px,
    exterior: w.exterior,
    confidence: w.confidence,
  }));

  // 2b. snap near-orthogonal walls. Horizontal walls tie their nodes' y together,
  // vertical walls tie x together; each group takes its mean, so shared corners stay shared.
  const tanSnap = Math.tan((snapDeg * Math.PI) / 180);
  const ux = new UnionFind(nodes.length);
  const uy = new UnionFind(nodes.length);
  for (const w of walls) {
    const d = sub(nodes[w.b]!, nodes[w.a]!);
    // Snap only small corrections: within snapDeg AND moving an end by at most tol px.
    // Real plans have slightly angled walls (Spike C floor plans: 2 to 4 degrees over 1000 px);
    // an angle-only rule straightened those and moved the wall end by 25 px.
    if (Math.abs(d.y) <= Math.min(tanSnap * Math.abs(d.x), tol)) uy.union(w.a, w.b);
    else if (Math.abs(d.x) <= Math.min(tanSnap * Math.abs(d.y), tol)) ux.union(w.a, w.b);
  }
  const snapped = nodes.map((n) => ({ ...n }));
  for (const g of ux.groups().values()) {
    const mx = g.reduce((s, i) => s + nodes[i]!.x, 0) / g.length;
    for (const i of g) snapped[i]!.x = mx;
  }
  for (const g of uy.groups().values()) {
    const my = g.reduce((s, i) => s + nodes[i]!.y, 0) / g.length;
    for (const i of g) snapped[i]!.y = my;
  }

  // Snapping can make two nodes coincide: merge those too (sub-pixel).
  const uf2 = new UnionFind(snapped.length);
  for (let i = 0; i < snapped.length; i++)
    for (let j = i + 1; j < snapped.length; j++)
      if (dist(snapped[i]!, snapped[j]!) < 0.5) uf2.union(i, j);
  const remap = snapped.map((_, i) => uf2.find(i));
  walls = walls.map((w) => ({ ...w, a: remap[w.a]!, b: remap[w.b]! }));

  // 2c. drop zero-length and duplicate walls
  const seen = new Set<string>();
  const kept: GraphWall[] = [];
  for (const w of walls) {
    if (w.a === w.b || dist(snapped[w.a]!, snapped[w.b]!) < 1) {
      warnings.push(`Dropped zero-length wall ${w.rawId}`);
      continue;
    }
    const key = w.a < w.b ? `${w.a}-${w.b}` : `${w.b}-${w.a}`;
    if (seen.has(key)) {
      warnings.push(`Dropped duplicate wall ${w.rawId}`);
      continue;
    }
    seen.add(key);
    kept.push(w);
  }
  return compact({ nodes: snapped, walls: kept });
}

/** Removes unused nodes and renumbers. */
function compact(g: WallGraph): WallGraph {
  const used = [...new Set(g.walls.flatMap((w) => [w.a, w.b]))].sort((a, b) => a - b);
  const idx = new Map(used.map((n, i) => [n, i]));
  return {
    nodes: used.map((n) => g.nodes[n]!),
    walls: g.walls.map((w) => ({ ...w, a: idx.get(w.a)!, b: idx.get(w.b)! })),
  };
}

/**
 * Split walls where another wall's end node lies on them (T-junction). The node is
 * projected onto the wall so the split is exact. Direction a->b of each piece
 * follows the original wall. X-crossings (no shared node) are reported, not split.
 */
export function splitTJunctions(g: WallGraph, tol: number, warnings: string[]): WallGraph {
  const nodes = g.nodes.map((n) => ({ ...n }));
  // Each node splits at most one host wall: the nearest one (close parallel walls
  // could otherwise both claim it and the node can only be projected onto one).
  const hostOf = new Map<number, { wi: number; s: number; d: number }>();
  g.walls.forEach((w, wi) => {
    const A = nodes[w.a]!,
      B = nodes[w.b]!;
    const L = dist(A, B);
    nodes.forEach((p, ni) => {
      if (ni === w.a || ni === w.b) return;
      const { s, d } = project(p, A, B);
      if (d <= tol && s * L > tol && (1 - s) * L > tol) {
        const prev = hostOf.get(ni);
        if (prev)
          warnings.push(
            `Junction node near two walls (${g.walls[prev.wi]!.rawId}, ${w.rawId}); split the nearer`,
          );
        if (!prev || d < prev.d) hostOf.set(ni, { wi, s, d });
      }
    });
  });
  const splits = new Map<number, { s: number; node: number }[]>();
  for (const [node, { wi, s }] of hostOf) splits.set(wi, [...(splits.get(wi) ?? []), { s, node }]);
  // Project split nodes onto their host wall (after collecting, so checks used original positions).
  for (const [wi, list] of splits) {
    const w = g.walls[wi]!;
    const A = g.nodes[w.a]!,
      B = g.nodes[w.b]!;
    for (const { s, node } of list)
      nodes[node] = { x: A.x + s * (B.x - A.x), y: A.y + s * (B.y - A.y) };
  }
  const walls: GraphWall[] = [];
  g.walls.forEach((w, wi) => {
    const list = (splits.get(wi) ?? []).sort((p, q) => p.s - q.s);
    let prev = w.a;
    for (const { node } of list) {
      walls.push({ ...w, a: prev, b: node });
      prev = node;
    }
    walls.push({ ...w, a: prev, b: w.b });
  });

  // Report X-crossings that the T rule does not handle.
  for (let i = 0; i < walls.length; i++)
    for (let j = i + 1; j < walls.length; j++) {
      const p = walls[i]!,
        q = walls[j]!;
      if (p.a === q.a || p.a === q.b || p.b === q.a || p.b === q.b) continue;
      if (segmentsCross(nodes[p.a]!, nodes[p.b]!, nodes[q.a]!, nodes[q.b]!))
        warnings.push(`Walls ${p.rawId} and ${q.rawId} cross without a shared junction`);
    }
  return { nodes, walls };
}

function segmentsCross(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const o = (p: Vec2, q: Vec2, r: Vec2) =>
    Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

// ---------- step 3b: openings ----------

export interface PxOpening {
  id: string;
  wallIndex: number;
  kind: RawOpening['type'];
  t: number;
  widthPx: number;
  hinge: HingeSide | null;
  swing: SwingSide | null;
  confidence: number;
}

/**
 * Attach each opening to the wall segment that contains its midpoint. Claude's
 * wall_id is only a tie-break hint (it names a pre-split wall).
 * hinge is re-expressed relative to the segment direction (start = towards a).
 * swing is relative to the direction of Claude's wall_id wall; it is flipped if
 * the chosen segment runs the other way.
 */
export function attachOpenings(
  raw: RawExtraction,
  g: WallGraph,
  tol: number,
  warnings: string[],
): PxOpening[] {
  const rawWall = new Map(raw.walls.map((w) => [w.id, w]));
  const out: PxOpening[] = [];
  for (const o of raw.openings) {
    const p1 = { x: o.x1, y: o.y1 },
      p2 = { x: o.x2, y: o.y2 };
    const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    let best = -1,
      bestScore = Infinity;
    g.walls.forEach((w, i) => {
      const A = g.nodes[w.a]!,
        B = g.nodes[w.b]!;
      const slack = tol / Math.max(dist(A, B), 1);
      const { s, d } = project(mid, A, B);
      if (s < -slack || s > 1 + slack) return;
      const limit = Math.max(2 * tol, w.thickness);
      if (d > limit) return;
      const score = d - (w.rawId === o.wall_id ? tol / 2 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    });
    if (best < 0) {
      warnings.push(`Opening ${o.id} is not on any wall; dropped`);
      continue;
    }
    const w = g.walls[best]!;
    const A = g.nodes[w.a]!,
      B = g.nodes[w.b]!;
    const L = dist(A, B);
    const s1 = project(p1, A, B).s,
      s2 = project(p2, A, B).s;
    const reversed = s1 > s2;
    let hinge = o.hinge_side;
    if (hinge && reversed) hinge = hinge === 'start' ? 'end' : 'start';

    let swing = o.swing_side;
    const hint = rawWall.get(o.wall_id);
    if (swing) {
      if (!hint)
        warnings.push(`Opening ${o.id}: wall_id ${o.wall_id} unknown, swing kept as given`);
      else if (dot({ x: hint.x2 - hint.x1, y: hint.y2 - hint.y1 }, sub(B, A)) < 0)
        swing = swing === 'left' ? 'right' : 'left';
    }
    const t = Math.min(1, Math.max(0, (s1 + s2) / 2));
    out.push({
      id: o.id,
      wallIndex: best,
      kind: o.type,
      t,
      widthPx: Math.abs(s2 - s1) * L,
      hinge,
      swing,
      confidence: o.confidence,
    });
  }
  return out;
}

// ---------- step 4: scale ----------

export function scaleFromHints(raw: RawExtraction): number | null {
  const vals = raw.scale_hints
    .map((h) => {
      const px = Math.hypot(h.x2 - h.x1, h.y2 - h.y1);
      return px > 0 && h.length_m > 0 ? h.length_m / px : NaN;
    })
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b);
  if (!vals.length) return null;
  const m = Math.floor(vals.length / 2);
  return vals.length % 2 ? vals[m]! : (vals[m - 1]! + vals[m]!) / 2;
}

// ---------- step 4 + 5: metres, y-flip, winding ----------

/**
 * Pixel (y-down, top-left origin) -> plan metres (Y-up, bottom-left origin).
 *
 * swing_side is NOT inverted here. Claude reads "left of start->end" off the
 * picture, i.e. the visual left. Visual left in a y-down image is the normal
 * (dy, -dx); after the flip that same visual side is (-dy', dx'), which is the
 * standard left normal in a Y-up frame. So "left" stays "left". The polygon
 * winding does change sign, so rooms and stairs are normalised to CCW (Y-up).
 * See test/postprocess.test.ts ("door swing after y-flip").
 */
export function toPlan(
  g: WallGraph,
  openings: PxOpening[],
  raw: RawExtraction,
  mPerPx: number,
  H: number,
): PlanDoc {
  const P = (p: Vec2): Vec2 => ({ x: p.x * mPerPx, y: (H - p.y) * mPerPx });
  const poly = (pts: number[][]): Vec2[] => {
    const v = pts.map((p) => P({ x: p[0]!, y: p[1]! }));
    return signedArea(v) < 0 ? v.reverse() : v;
  };
  const walls: PlanWall[] = g.walls.map((w, i) => ({
    id: `w${i + 1}`,
    a: P(g.nodes[w.a]!),
    b: P(g.nodes[w.b]!),
    thicknessM: w.thickness * mPerPx,
    exterior: w.exterior,
    source: 'ai',
    confidence: w.confidence,
    rawId: w.rawId,
  }));
  const ops: PlanOpening[] = openings.map((o) => ({
    id: o.id,
    wallId: walls[o.wallIndex]!.id,
    kind: o.kind,
    t: o.t,
    widthM: o.widthPx * mPerPx,
    hinge: o.hinge,
    swing: o.swing,
    confidence: o.confidence,
  }));
  const rooms: PlanRoom[] = raw.rooms.map((r) => ({
    id: r.id,
    label: r.label,
    polygon: poly(r.polygon),
    dimensionText: r.dimension_text,
    widthM: r.width_m,
    lengthM: r.length_m,
    kind: r.kind,
    covered: r.covered,
    confidence: r.confidence,
  }));
  const stairs: PlanStair[] = raw.stairs.map((s) => ({
    id: s.id,
    polygon: poly(s.polygon),
    treads: s.treads,
    direction: s.direction,
    confidence: s.confidence,
  }));
  const devices: PlanDevice[] = raw.devices.map((d) => ({
    id: d.id,
    kind: d.kind,
    at: P({ x: d.x, y: d.y }),
    mount: d.mount,
    variant: d.variant,
    label: d.label,
    confidence: d.confidence,
  }));
  return { version: 1, walls, openings: ops, rooms, stairs, devices };
}

/** Unit normal on the side the door leaf swings to, in plan (Y-up) coordinates. */
export function swingNormal(w: Pick<PlanWall, 'a' | 'b'>, swing: SwingSide): Vec2 {
  const d = sub(w.b, w.a);
  const l = len(d);
  const left = { x: -d.y / l, y: d.x / l };
  return swing === 'left' ? left : { x: -left.x, y: -left.y };
}

// ---------- full pipeline ----------

export function postprocess(raw: RawExtraction, opts: PostprocessOptions): PostprocessResult {
  const warnings: string[] = [];
  const factor = Math.max(
    opts.originalWidth / raw.image.width,
    opts.originalHeight / raw.image.height,
  );
  const tol = (opts.tolResizedPx ?? 8) * factor;
  const scaled = rescale(raw, opts.originalWidth, opts.originalHeight);
  const graph = splitTJunctions(
    buildGraph(scaled, tol, opts.snapDeg ?? 5, warnings),
    tol,
    warnings,
  );
  const openings = attachOpenings(scaled, graph, tol, warnings);

  let mPerPx = opts.mPerPx;
  let scaleSource: PostprocessResult['scaleSource'] = 'given';
  if (mPerPx === undefined) {
    const h = scaleFromHints(scaled);
    if (h !== null) {
      mPerPx = h;
      scaleSource = 'hints';
    } else {
      mPerPx = opts.defaultMPerPx ?? 0.01;
      scaleSource = 'default';
      warnings.push(`No scale given and no usable scale hints; using ${mPerPx} m/px`);
    }
  }
  const plan = toPlan(graph, openings, scaled, mPerPx, opts.originalHeight);
  return { plan, mPerPx, scaleSource, imageHeightPx: opts.originalHeight, warnings };
}

/** Plan metres back to original image pixels (y-down), for overlay and scoring. */
export function planToPx(p: Vec2, mPerPx: number, H: number): Vec2 {
  return { x: p.x / mPerPx, y: H - p.y / mPerPx };
}
