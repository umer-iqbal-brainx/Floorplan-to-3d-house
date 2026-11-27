import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { postprocess } from "../src/postprocess.js";
import { normaliseGt, predictedSegments, scoreWalls, type GroundTruth } from "../src/score.js";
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
