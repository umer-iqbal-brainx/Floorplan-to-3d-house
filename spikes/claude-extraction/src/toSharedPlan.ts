// Maps the spike's post-processed plan to the shared PlanDoc shape from
// @floorplan/plan-schema (m0-scaffold, commit 62c6860).
//
// The spike is not in the pnpm workspace, so the shape is restated here and the
// test validates it against a vendored copy of the real zod schema (vendor/plan-schema.ts).
//
// Gaps found (the AI output has less than the schema requires); each is filled with a
// default and listed in `defaulted` so the editor can flag it:
//   - Opening.heightM / sillM: not on the plan image. Defaults per kind below.
//   - Opening.hinge / swing: required even for windows and plain openings; Claude returns null.
//   - Stair.treads / direction: Claude returns null when not countable / no arrow.
//   - Stair.fromFloorId / toFloorId: floor context, not in a single-floor extraction.
//   - No confidence on any item, so "show AI items with confidence" (M4) needs a field.
import type { PlanDoc as SpikePlan, OpeningType } from "./types.js";

export interface SharedPoint { x: number; y: number }
export interface SharedPlanDoc {
  version: 1;
  walls: { id: string; a: SharedPoint; b: SharedPoint; thicknessM: number; exterior: boolean; source: "ai" | "user" }[];
  openings: {
    id: string; wallId: string; kind: OpeningType; t: number; widthM: number; heightM: number; sillM: number;
    hinge: "start" | "end"; swing: "left" | "right";
  }[];
  stairs: { id: string; polygon: SharedPoint[]; treads: number; direction: "up" | "down"; fromFloorId: string; toFloorId: string }[];
  rooms: { id: string; label: string; polygon: SharedPoint[] }[];
  devices: never[];
}

export interface MapOptions { floorId: string; floorAboveId: string; minThicknessM?: number }

const OPENING_SIZE: Record<OpeningType, { heightM: number; sillM: number }> = {
  door: { heightM: 2.1, sillM: 0 },
  double_door: { heightM: 2.1, sillM: 0 },
  sliding_door: { heightM: 2.1, sillM: 0 },
  garage_door: { heightM: 2.2, sillM: 0 },
  opening: { heightM: 2.1, sillM: 0 },
  window: { heightM: 1.2, sillM: 0.9 },
};
const TREAD_DEPTH_M = 0.28;

export function toSharedPlan(p: SpikePlan, opts: MapOptions): { plan: SharedPlanDoc; defaulted: string[]; dropped: string[] } {
  const defaulted: string[] = [];
  const dropped: string[] = [];
  // Claude's ids are not guaranteed unique; the shared schema rejects duplicates.
  const used = new Set<string>();
  const uniq = (kind: string, id: string) => {
    let out = id, n = 2;
    while (used.has(`${kind}:${out}`)) out = `${id}_${n++}`;
    if (out !== id) defaulted.push(`${kind} ${id}: id renamed to ${out}`);
    used.add(`${kind}:${out}`);
    return out;
  };
  const minT = opts.minThicknessM ?? 0.05;

  const walls = p.walls.map((w) => {
    if (!(w.thicknessM > 0)) defaulted.push(`wall ${w.id}: thicknessM`);
    return { id: w.id, a: w.a, b: w.b, thicknessM: w.thicknessM > 0 ? w.thicknessM : minT, exterior: w.exterior, source: "ai" as const };
  });

  const openings: SharedPlanDoc["openings"] = [];
  for (const o of p.openings) {
    if (!(o.widthM > 0)) { dropped.push(`opening ${o.id}: zero width`); continue; }
    defaulted.push(`opening ${o.id}: heightM, sillM`);
    if (!o.hinge) defaulted.push(`opening ${o.id}: hinge`);
    if (!o.swing) defaulted.push(`opening ${o.id}: swing`);
    openings.push({
      id: uniq("opening", o.id), wallId: o.wallId, kind: o.kind, t: o.t, widthM: o.widthM, ...OPENING_SIZE[o.kind],
      hinge: o.hinge ?? "start", swing: o.swing ?? "left",
    });
  }

  const rooms: SharedPlanDoc["rooms"] = [];
  for (const r of p.rooms) {
    if (r.polygon.length < 3) { dropped.push(`room ${r.id}: fewer than 3 points`); continue; }
    rooms.push({ id: uniq("room", r.id), label: r.label, polygon: r.polygon });
  }

  const stairs: SharedPlanDoc["stairs"] = [];
  for (const s of p.stairs) {
    if (s.polygon.length < 3) { dropped.push(`stair ${s.id}: fewer than 3 points`); continue; }
    let treads = s.treads;
    if (!treads || treads < 1) {
      const xs = s.polygon.map((q) => q.x), ys = s.polygon.map((q) => q.y);
      const run = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      treads = Math.max(1, Math.round(run / TREAD_DEPTH_M));
      defaulted.push(`stair ${s.id}: treads`);
    }
    if (!s.direction) defaulted.push(`stair ${s.id}: direction`);
    defaulted.push(`stair ${s.id}: fromFloorId, toFloorId`);
    stairs.push({
      id: uniq("stair", s.id), polygon: s.polygon, treads, direction: s.direction ?? "up",
      fromFloorId: opts.floorId, toFloorId: opts.floorAboveId,
    });
  }

  return { plan: { version: 1, walls, openings, stairs, rooms, devices: [] }, defaulted, dropped };
}
