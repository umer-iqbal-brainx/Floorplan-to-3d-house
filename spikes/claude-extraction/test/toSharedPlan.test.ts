import { describe, expect, it } from "vitest";
import { postprocess } from "../src/postprocess.js";
import { toSharedPlan } from "../src/toSharedPlan.js";
import type { RawExtraction } from "../src/types.js";
import { PlanDocSchema } from "../vendor/plan-schema.js";

const raw: RawExtraction = {
  image: { width: 100, height: 100 }, units: "metric", stated_scale: null,
  walls: [
    { id: "a", x1: 10, y1: 10, x2: 90, y2: 10, thickness_px: 4, exterior: true, confidence: 0.9 },
    { id: "b", x1: 90, y1: 10, x2: 90, y2: 90, thickness_px: 4, exterior: true, confidence: 0.9 },
    { id: "c", x1: 90, y1: 90, x2: 10, y2: 90, thickness_px: 4, exterior: true, confidence: 0.9 },
    { id: "d", x1: 10, y1: 90, x2: 10, y2: 10, thickness_px: 4, exterior: true, confidence: 0.9 },
  ],
  openings: [
    { id: "door1", wall_id: "c", type: "door", x1: 60, y1: 90, x2: 45, y2: 90, hinge_side: "start", swing_side: "right", confidence: 0.8 },
    { id: "win1", wall_id: "a", type: "window", x1: 30, y1: 10, x2: 60, y2: 10, hinge_side: null, swing_side: null, confidence: 0.8 },
  ],
  rooms: [{ id: "r1", label: "Living", polygon: [[12, 12], [88, 12], [88, 88], [12, 88]], dimension_text: null, width_m: null, length_m: null, confidence: 0.9 }],
  stairs: [{ id: "s1", polygon: [[20, 20], [30, 20], [30, 60], [20, 60]], treads: null, direction: null, confidence: 0.5 }],
  scale_hints: [], warnings: [],
};

describe("toSharedPlan", () => {
  const res = postprocess(raw, { originalWidth: 100, originalHeight: 100, mPerPx: 0.05 });
  const { plan, defaulted, dropped } = toSharedPlan(res.plan, { floorId: "f0", floorAboveId: "f1" });

  it("passes the shared PlanDocSchema (plan-schema @ 62c6860)", () => {
    const parsed = PlanDocSchema.safeParse(plan);
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    expect(dropped).toEqual([]);
  });

  it("lists every value it had to invent", () => {
    expect(defaulted).toContain("opening win1: hinge");
    expect(defaulted).toContain("opening win1: swing");
    expect(defaulted).toContain("stair s1: treads");
    expect(defaulted).toContain("stair s1: direction");
    expect(plan.stairs[0]!.treads).toBe(7); // 2 m run / 0.28 m
    expect(plan.openings.find((o) => o.id === "win1")).toMatchObject({ heightM: 1.2, sillM: 0.9 });
  });

  it("renames duplicate ids from Claude so the plan still validates", () => {
    const dup = { ...res.plan, openings: [...res.plan.openings, { ...res.plan.openings[0]! }] };
    const out = toSharedPlan(dup, { floorId: "f0", floorAboveId: "f1" });
    expect(PlanDocSchema.safeParse(out.plan).success).toBe(true);
    expect(out.defaulted.join()).toMatch(/id renamed to door1_2/);
  });
});
