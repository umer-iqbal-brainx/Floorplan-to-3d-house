/**
 * Maps the post-processed extraction (metres, Y-up) to the shared PlanDoc from
 * @floorplan/plan-schema. Ported from spikes/claude-extraction/src/toSharedPlan.ts.
 *
 * The AI output has less than the schema needs, so some values are defaults. Each one is listed
 * in `defaulted` so the UI can tell the user what to check:
 *   - Opening heightM / sillM are not on a plan image: defaults per kind.
 *   - Opening hinge / swing are required even for windows; Claude returns null there.
 *   - Stair treads come from the run length when Claude could not count them.
 *   - Stair target floor and direction follow the editor's rule (next floor up, else down).
 */
import {
  PLAN_DOC_VERSION,
  type Opening,
  type OpeningKind,
  type PlanDoc,
  type Room,
  type Stair,
  type Wall,
} from '@floorplan/plan-schema';
import type { PlanDoc as AiPlan } from './types.js';

export interface FloorTarget {
  id: string;
  direction: Stair['direction'];
}

export interface MapOptions {
  /** Floor the plan belongs to. */
  floorId: string;
  /** Where stairs lead: the next floor up, else the next floor down. `null`: no other floor. */
  stairTarget: FloorTarget | null;
  /** Used when a wall comes back with no thickness. */
  minThicknessM?: number;
}

export interface MappedPlan {
  plan: PlanDoc;
  /** Item id to Claude's confidence (0..1), for every wall, opening, stair and room kept. */
  confidence: Record<string, number>;
  /** Values that were not in Claude's answer and got a default. */
  defaulted: string[];
  /** Items left out, with the reason. */
  dropped: string[];
}

const OPENING_SIZE: Record<OpeningKind, { heightM: number; sillM: number }> = {
  door: { heightM: 2.1, sillM: 0 },
  double_door: { heightM: 2.1, sillM: 0 },
  sliding_door: { heightM: 2.1, sillM: 0 },
  garage_door: { heightM: 2.2, sillM: 0 },
  opening: { heightM: 2.1, sillM: 0 },
  window: { heightM: 1.2, sillM: 0.9 },
};
const TREAD_DEPTH_M = 0.28;
/** Plan coordinates are stored to the millimetre, like the editor does. */
const mm = (v: number) => Math.round(v * 1000) / 1000;
const pt = (p: { x: number; y: number }) => ({ x: mm(p.x), y: mm(p.y) });

export function toPlanDoc(p: AiPlan, opts: MapOptions): MappedPlan {
  const defaulted: string[] = [];
  const dropped: string[] = [];
  const confidence: Record<string, number> = {};
  // Every id gets a kind prefix ("ai-wall-1"), so ids are unique and never clash with Claude's.
  const counters = new Map<string, number>();
  const nextId = (kind: string) => {
    const n = (counters.get(kind) ?? 0) + 1;
    counters.set(kind, n);
    return `ai-${kind}-${n}`;
  };
  const minT = opts.minThicknessM ?? 0.05;

  const wallIds = new Map<string, string>();
  const walls: Wall[] = [];
  for (const w of p.walls) {
    const a = pt(w.a);
    const b = pt(w.b);
    if (a.x === b.x && a.y === b.y) {
      dropped.push(`wall ${w.rawId}: shorter than 1 mm`);
      continue;
    }
    const id = nextId('wall');
    wallIds.set(w.id, id);
    confidence[id] = w.confidence;
    if (!(w.thicknessM > 0)) defaulted.push(`${id}: thickness`);
    walls.push({
      id,
      a,
      b,
      thicknessM: w.thicknessM > 0 ? mm(Math.max(w.thicknessM, 0.01)) : minT,
      exterior: w.exterior,
      source: 'ai',
    });
  }

  const openings: Opening[] = [];
  for (const o of p.openings) {
    const wallId = wallIds.get(o.wallId);
    if (!wallId) {
      dropped.push(`opening ${o.id}: its wall was dropped`);
      continue;
    }
    if (!(o.widthM > 0.01)) {
      dropped.push(`opening ${o.id}: zero width`);
      continue;
    }
    const id = nextId(o.kind === 'window' ? 'window' : 'door');
    confidence[id] = o.confidence;
    defaulted.push(`${id}: height and sill`);
    const hinged = o.kind === 'door' || o.kind === 'double_door';
    if (hinged && !o.hinge) defaulted.push(`${id}: hinge side`);
    if (hinged && !o.swing) defaulted.push(`${id}: swing side`);
    openings.push({
      id,
      wallId,
      kind: o.kind,
      t: Math.min(1, Math.max(0, o.t)),
      widthM: mm(o.widthM),
      ...OPENING_SIZE[o.kind],
      hinge: o.hinge ?? 'start',
      swing: o.swing ?? 'left',
    });
  }

  const rooms: Room[] = [];
  for (const r of p.rooms) {
    if (r.polygon.length < 3) {
      dropped.push(`room ${r.label}: fewer than 3 corners`);
      continue;
    }
    const id = nextId('room');
    confidence[id] = r.confidence;
    rooms.push({ id, label: r.label, polygon: r.polygon.map(pt) });
  }

  const stairs: Stair[] = [];
  for (const s of p.stairs) {
    if (s.polygon.length < 3) {
      dropped.push(`stair ${s.id}: fewer than 3 corners`);
      continue;
    }
    if (!opts.stairTarget) {
      dropped.push(`stair ${s.id}: the project has no other floor to lead to`);
      continue;
    }
    const id = nextId('stair');
    confidence[id] = s.confidence;
    let treads = s.treads;
    if (!treads || treads < 1) {
      const xs = s.polygon.map((q) => q.x);
      const ys = s.polygon.map((q) => q.y);
      const run = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      treads = Math.max(1, Math.round(run / TREAD_DEPTH_M));
      defaulted.push(`${id}: tread count`);
    }
    if (s.direction && s.direction !== opts.stairTarget.direction) {
      defaulted.push(`${id}: direction (plan says ${s.direction}, set to the next floor)`);
    }
    stairs.push({
      id,
      polygon: s.polygon.map(pt),
      treads,
      direction: opts.stairTarget.direction,
      fromFloorId: opts.floorId,
      toFloorId: opts.stairTarget.id,
    });
  }

  return {
    plan: { version: PLAN_DOC_VERSION, walls, openings, stairs, rooms, devices: [] },
    confidence,
    defaulted,
    dropped,
  };
}
