import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { postprocess } from "../src/postprocess.js";
import { normaliseGt, predictedSegments, scoreOpenings, scoreWalls, type GroundTruth } from "../src/score.js";
import type { RawExtraction } from "../src/types.js";

const gt = JSON.parse(readFileSync(new URL("../samples/synth-b.gt.json", import.meta.url), "utf8")) as GroundTruth & { m_per_px: number };

// Fake "Claude output" from ground truth: half-size image, endpoints jittered by up to 3 px.
function fake(jitter: number, dropLast = false): RawExtraction {
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * jitter;
  const walls = gt.walls.slice(0, dropLast ? -1 : undefined).map((w, i) => ({
    id: `w${i}`, x1: Math.round(w.x1 / 2 + rnd()), y1: Math.round(w.y1 / 2 + rnd()),
    x2: Math.round(w.x2 / 2 + rnd()), y2: Math.round(w.y2 / 2 + rnd()), thickness_px: 4, exterior: true, confidence: 1,
  }));
  return {
    image: { width: gt.image.width / 2, height: gt.image.height / 2 }, units: "metric", stated_scale: null,
    walls, openings: [], rooms: [], stairs: [], scale_hints: [], warnings: [],
  };
}

describe("scoreWalls", () => {
  const gtSegs = normaliseGt(gt);
  const run = (raw: RawExtraction) => {
    const res = postprocess(raw, { originalWidth: gt.image.width, originalHeight: gt.image.height, mPerPx: gt.m_per_px });
    return scoreWalls(gtSegs, predictedSegments(res), 10);
  };

  it("splits GT at T-junctions", () => {
    expect(gtSegs.length).toBeGreaterThan(gt.walls.length);
  });

  it("scores a jittered but complete extraction as perfect after post-processing", () => {
    const s = run(fake(3));
    expect(s.segRecall).toBe(1);
    expect(s.segPrecision).toBe(1);
    expect(s.meanEndpointErrPx!).toBeLessThan(10);
  });

  it("loses recall when a wall is missing", () => {
    const s = run(fake(0, true));
    expect(s.segRecall).toBeLessThan(1);
    expect(s.lenRecall).toBeLessThan(1);
    // The missing wall also removes a T-split on its host wall, so segment precision
    // drops too; length precision is unaffected. That is why both metrics are reported.
    expect(s.lenPrecision).toBe(1);
  });
});

describe("scoreOpenings", () => {
  const gtO = gt as typeof gt & { openings: { kind: string; wall: number; from_m: number; to_m: number; hinge?: "start" | "end"; swing?: "left" | "right" }[] };
  function withOpenings(flipHingeOf?: number, flipSwingOf?: number): RawExtraction {
    const r = fake(0);
    r.walls = gt.walls.map((w, i) => ({ id: `w${i}`, x1: w.x1 / 2, y1: w.y1 / 2, x2: w.x2 / 2, y2: w.y2 / 2, thickness_px: 4, exterior: true, confidence: 1 }));
    r.openings = gtO.openings.map((o, i) => {
      const w = gt.walls[o.wall]!;
      const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
      const at = (d: number) => ({ x: (w.x1 + ((w.x2 - w.x1) * d) / gt.m_per_px / L) / 2, y: (w.y1 + ((w.y2 - w.y1) * d) / gt.m_per_px / L) / 2 });
      const a = at(o.from_m), b = at(o.to_m);
      let hinge = o.hinge ?? null;
      if (i === flipHingeOf && hinge) hinge = hinge === "start" ? "end" : "start";
      let swing = o.swing ?? null;
      if (i === flipSwingOf && swing) swing = swing === "left" ? "right" : "left";
      return { id: `o${i}`, wall_id: `w${o.wall}`, type: o.kind as "door" | "window", x1: a.x, y1: a.y, x2: b.x, y2: b.y, hinge_side: hinge, swing_side: swing, confidence: 1 };
    });
    return r;
  }
  const score = (r: RawExtraction) =>
    scoreOpenings(gt, postprocess(r, { originalWidth: gt.image.width, originalHeight: gt.image.height, mPerPx: gt.m_per_px }), 10)!;

  it("scores a perfect extraction as fully correct", () => {
    const s = score(withOpenings());
    expect(s.matched).toBe(gtO.openings.length);
    expect(s.hingeCorrect).toBe(s.gtDoors);
    expect(s.swingCorrect).toBe(s.gtDoors);
  });

  it("counts a wrong hinge end", () => {
    const s = score(withOpenings(0)); // first opening is a door
    expect(s.hingeCorrect).toBe(s.gtDoors - 1);
    expect(s.swingCorrect).toBe(s.gtDoors);
  });

  it("counts a wrong swing side", () => {
    const s = score(withOpenings(undefined, 0));
    expect(s.swingChecked).toBe(s.gtDoors);
    expect(s.swingCorrect).toBe(s.gtDoors - 1);
    expect(s.hingeCorrect).toBe(s.gtDoors);
  });
});
