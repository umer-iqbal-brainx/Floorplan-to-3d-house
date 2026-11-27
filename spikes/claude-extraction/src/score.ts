// Scores extracted walls against hand-traced ground truth and reports cost.
//   tsx src/score.ts [--samples samples] [--out out] [--tol PX]
// For every samples/<name>.gt.json with a matching out/<name>/final.json
// (and final.pass2.json if present), prints one table row per pass.
//
// Ground truth format (ORIGINAL image px, y-down), as written by tools/trace.html:
//   { "image": { "width": W, "height": H }, "walls": [ { "x1", "y1", "x2", "y2" } ] }
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { buildGraph, dist, planToPx, project, splitTJunctions, swingNormal } from "./postprocess.js";
import type { PostprocessResult, RawExtraction, Vec2 } from "./types.js";

const here = path.dirname(fileURLToPath(import.meta.url));

export interface Seg { a: Vec2; b: Vec2 }
export interface GroundTruth { image: { width: number; height: number }; walls: { x1: number; y1: number; x2: number; y2: number }[] }

export interface WallScore {
  tolPx: number;
  gtSegments: number; predSegments: number; matched: number;
  segRecall: number; segPrecision: number;
  lenRecall: number; lenPrecision: number;
  meanEndpointErrPx: number | null;
}

/** GT goes through the same junction split as predictions, so segment counts are comparable. */
export function normaliseGt(gt: GroundTruth): Seg[] {
  const raw: RawExtraction = {
    image: gt.image, units: "unknown", stated_scale: null, openings: [], rooms: [], stairs: [], scale_hints: [], warnings: [],
    walls: gt.walls.map((w, i) => ({ id: `g${i}`, ...w, thickness_px: 1, exterior: false, confidence: 1 })),
  };
  const g = splitTJunctions(buildGraph(raw, 3, 2, []), 3, []);
  return g.walls.map((w) => ({ a: g.nodes[w.a]!, b: g.nodes[w.b]! }));
}

export function predictedSegments(res: PostprocessResult): Seg[] {
  return res.plan.walls.map((w) => ({
    a: planToPx(w.a, res.mPerPx, res.imageHeightPx),
    b: planToPx(w.b, res.mPerPx, res.imageHeightPx),
  }));
}

const endpointErr = (p: Seg, q: Seg) =>
  Math.min(Math.max(dist(p.a, q.a), dist(p.b, q.b)), Math.max(dist(p.a, q.b), dist(p.b, q.a)));

function distToSegs(p: Vec2, segs: Seg[]): number {
  let best = Infinity;
  for (const s of segs) {
    const { s: t } = project(p, s.a, s.b);
    const c = Math.min(1, Math.max(0, t));
    best = Math.min(best, dist(p, { x: s.a.x + c * (s.b.x - s.a.x), y: s.a.y + c * (s.b.y - s.a.y) }));
  }
  return best;
}

/** Share of `from` length that lies within tol of some segment in `to` (sampled every 2 px). */
function lengthCovered(from: Seg[], to: Seg[], tol: number): number {
  let total = 0, covered = 0;
  for (const s of from) {
    const L = dist(s.a, s.b);
    const n = Math.max(1, Math.ceil(L / 2));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = { x: s.a.x + t * (s.b.x - s.a.x), y: s.a.y + t * (s.b.y - s.a.y) };
      total++;
      if (distToSegs(p, to) <= tol) covered++;
    }
  }
  return total ? covered / total : 1;
}

/** Segment match: one-to-one, greedy on endpoint error, both endpoints within tol. */
export function scoreWalls(gt: Seg[], pred: Seg[], tolPx: number): WallScore {
  const pairs: { i: number; j: number; e: number }[] = [];
  gt.forEach((g, i) => pred.forEach((p, j) => {
    const e = endpointErr(g, p);
    if (e <= tolPx) pairs.push({ i, j, e });
  }));
  pairs.sort((x, y) => x.e - y.e);
  const usedG = new Set<number>(), usedP = new Set<number>();
  const errs: number[] = [];
  for (const { i, j, e } of pairs) {
    if (usedG.has(i) || usedP.has(j)) continue;
    usedG.add(i); usedP.add(j); errs.push(e);
  }
  return {
    tolPx,
    gtSegments: gt.length, predSegments: pred.length, matched: errs.length,
    segRecall: gt.length ? errs.length / gt.length : 1,
    segPrecision: pred.length ? errs.length / pred.length : 1,
    lenRecall: lengthCovered(gt, pred, tolPx),
    lenPrecision: lengthCovered(pred, gt, tolPx),
    meanEndpointErrPx: errs.length ? errs.reduce((s, x) => s + x, 0) / errs.length : null,
  };
}

/** Optional GT openings (synthetic plans): position along GT wall `wall` in metres from its (x1,y1). */
export interface GtOpening { kind: string; wall: number; from_m: number; to_m: number; hinge?: "start" | "end"; swing?: "left" | "right" }

export interface OpeningScore {
  gtOpenings: number; predOpenings: number; matched: number; kindCorrect: number;
  gtDoors: number; doorsMatched: number; hingeCorrect: number;
  /** Matched GT doors that have a swing side; the denominator for swingCorrect. */
  swingChecked: number; swingCorrect: number;
}

const DOOR_FAMILY = new Set(["door", "sliding_door", "double_door", "garage_door"]);
/** Exact kind, or both in the door family (door, sliding, double, garage). */
const kindMatches = (a: string, b: string) => a === b || (DOOR_FAMILY.has(a) && DOOR_FAMILY.has(b));

/**
 * Openings matched one-to-one by midpoint distance (<= 2 * tol px). For hinged doors, hinge is
 * correct if the predicted hinge point is the GT hinge end, swing if the leaf opens to the same
 * side of the wall. Kind counts as correct on an exact match or when both are door-family kinds.
 * Swing is only checked for GT doors that have a swing. All compared in original image px.
 */
export function scoreOpenings(gt: GroundTruth & { openings?: GtOpening[]; m_per_px?: number }, res: PostprocessResult, tolPx: number): OpeningScore | null {
  if (!gt.openings || !gt.m_per_px) return null;
  const pxPerM = 1 / gt.m_per_px;
  const G = gt.openings.map((o) => {
    const w = gt.walls[o.wall]!;
    const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    const u = { x: (w.x2 - w.x1) / L, y: (w.y2 - w.y1) / L };
    const at = (d: number) => ({ x: w.x1 + u.x * d * pxPerM, y: w.y1 + u.y * d * pxPerM });
    const a = at(o.from_m), b = at(o.to_m);
    const s = o.swing === "left" ? 1 : -1; // visual left of travel in a y-down image is (uy, -ux)
    const swing = o.swing ? { x: s * u.y, y: -s * u.x } : null;
    return { o, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, hinge: o.hinge === "start" ? a : b, swing };
  });
  const wallById = new Map(res.plan.walls.map((w) => [w.id, w]));
  const P = res.plan.openings.flatMap((o) => {
    const w = wallById.get(o.wallId);
    if (!w) return [];
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const half = o.widthM / 2 / L;
    const at = (t: number) => planToPx({ x: w.a.x + t * (w.b.x - w.a.x), y: w.a.y + t * (w.b.y - w.a.y) }, res.mPerPx, res.imageHeightPx);
    const s = at(o.t - half), e = at(o.t + half), mid = at(o.t);
    let swing: Vec2 | null = null;
    if (o.swing) {
      const n = swingNormal(w, o.swing);
      const tip = planToPx({ x: (w.a.x + w.b.x) / 2 + n.x, y: (w.a.y + w.b.y) / 2 + n.y }, res.mPerPx, res.imageHeightPx);
      const c = planToPx({ x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }, res.mPerPx, res.imageHeightPx);
      swing = { x: tip.x - c.x, y: tip.y - c.y };
    }
    return [{ o, mid, hinge: o.hinge === "start" ? s : o.hinge === "end" ? e : null, swing }];
  });
  const pairs: { i: number; j: number; d: number }[] = [];
  G.forEach((g, i) => P.forEach((p, j) => { const d = dist(g.mid, p.mid); if (d <= 2 * tolPx) pairs.push({ i, j, d }); }));
  pairs.sort((a, b) => a.d - b.d);
  const uG = new Set<number>(), uP = new Set<number>();
  const sc: OpeningScore = { gtOpenings: G.length, predOpenings: P.length, matched: 0, kindCorrect: 0, gtDoors: G.filter((g) => g.o.hinge).length, doorsMatched: 0, hingeCorrect: 0, swingChecked: 0, swingCorrect: 0 };
  for (const { i, j } of pairs) {
    if (uG.has(i) || uP.has(j)) continue;
    uG.add(i); uP.add(j);
    const g = G[i]!, p = P[j]!;
    sc.matched++;
    if (kindMatches(g.o.kind, p.o.kind)) sc.kindCorrect++;
    if (g.o.hinge) {
      sc.doorsMatched++;
      const gEnd = g.hinge, gOther = { x: 2 * g.mid.x - gEnd.x, y: 2 * g.mid.y - gEnd.y };
      if (p.hinge && dist(p.hinge, gEnd) < dist(p.hinge, gOther)) sc.hingeCorrect++;
      if (g.swing) {
        sc.swingChecked++;
        if (p.swing && p.swing.x * g.swing.x + p.swing.y * g.swing.y > 0) sc.swingCorrect++;
      }
    }
  }
  return sc;
}

interface CallFile { cost_usd: number | null; latency_ms: number; usage: { input_tokens: number; output_tokens: number } | null; model: string; fallback_ran: boolean }

function main() {
  const { values } = parseArgs({
    options: {
      samples: { type: "string", default: path.resolve(here, "../samples") },
      out: { type: "string", default: path.resolve(here, "../out") },
      tol: { type: "string" },
    },
  });
  const rows: Record<string, unknown>[] = [];
  const openingRows: string[] = [];
  const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
  console.log("| Plan | Pass | Tol px | GT segs | Pred segs | Seg recall | Seg precision | Len recall | Len precision | Mean endpoint err px | Cost USD | Latency s |");
  console.log("|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const f of readdirSync(values.samples).filter((f) => f.endsWith(".gt.json")).sort()) {
    const name = f.replace(/\.gt\.json$/, "");
    const gt = JSON.parse(readFileSync(path.join(values.samples, f), "utf8")) as GroundTruth;
    const tol = values.tol ? Number(values.tol) : Math.max(8, Math.round(0.01 * Math.max(gt.image.width, gt.image.height)));
    const gtSegs = normaliseGt(gt);
    const dir = path.join(values.out, name);
    const p1 = existsSync(path.join(dir, "pass1.json")) ? (JSON.parse(readFileSync(path.join(dir, "pass1.json"), "utf8")) as CallFile) : null;
    const p2 = existsSync(path.join(dir, "pass2.json")) ? (JSON.parse(readFileSync(path.join(dir, "pass2.json"), "utf8")) as CallFile) : null;
    const sum = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? null : a + b);
    for (const [pass, file, cost, latency, fallback] of [
      ["1", "final.json", p1?.cost_usd ?? null, p1?.latency_ms ?? null, p1?.fallback_ran ?? false],
      ["1+2", "final.pass2.json", sum(p1?.cost_usd, p2?.cost_usd), sum(p1?.latency_ms, p2?.latency_ms), (p1?.fallback_ran || p2?.fallback_ran) ?? false],
    ] as const) {
      const fp = path.join(dir, file);
      if (!existsSync(fp)) continue;
      const res = JSON.parse(readFileSync(fp, "utf8")) as PostprocessResult;
      const s = scoreWalls(gtSegs, predictedSegments(res), tol);
      const os = scoreOpenings(gt, res, tol);
      rows.push({ plan: name, pass, ...s, openings: os, costUsd: cost, latencyMs: latency, fallback });
      if (os) openingRows.push(`| ${name} | ${pass} | ${os.matched}/${os.gtOpenings} (pred ${os.predOpenings}) | ${os.kindCorrect}/${os.matched} | ${os.hingeCorrect}/${os.doorsMatched} | ${os.swingCorrect}/${os.swingChecked} |`);
      console.log(`| ${name} | ${pass} | ${tol} | ${s.gtSegments} | ${s.predSegments} | ${pct(s.segRecall)} | ${pct(s.segPrecision)} | ${pct(s.lenRecall)} | ${pct(s.lenPrecision)} | ${s.meanEndpointErrPx?.toFixed(1) ?? "-"} | ${cost === null ? "-" : cost.toFixed(3)} | ${latency === null ? "-" : (latency / 1000).toFixed(0)} |`);
    }
  }
  if (openingRows.length) {
    console.log("\n| Plan | Pass | Openings found | Kind correct | Door hinge correct | Door swing correct |");
    console.log("|---|---|---|---|---|---|");
    for (const r of openingRows) console.log(r);
  }
  writeFileSync(path.join(values.out, "scores.json"), JSON.stringify(rows, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
