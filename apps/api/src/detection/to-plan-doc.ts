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
 *   - Devices: room is the AI room the device sits in (else the nearest one). A wall-mounted
 *     device moves onto the face of its nearest wall, on its own side; with no wall close by it
 *     falls back to the kind's other mount, or is dropped (switches only go on walls).
 */
import {
  DEVICE_MOUNTS,
  PLAN_DOC_VERSION,
  storedMount,
  type Device,
  type DeviceMount,
  type Opening,
  type OpeningKind,
  type PlanDoc,
  type Room,
  type Stair,
  type Wall,
} from '@floorplan/plan-schema';
import type { PlanDoc as AiPlan, PlanDevice, Vec2 } from './types.js';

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
/** A wall-mounted device further than this from every wall face is not on a wall. */
const WALL_REACH_M = 0.5;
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
    rooms.push({
      id,
      label: r.label,
      polygon: r.polygon.map(pt),
      // Open areas keep their outline: wall edits in the editor never re-detect them.
      ...(r.kind === 'room' ? {} : { openKind: r.kind }),
      // Only a porch can carry a cover; omitted means open to the sky.
      ...(r.kind === 'porch' && r.covered === true ? { covered: true } : {}),
    });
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

  const devices: Device[] = [];
  for (const d of p.devices) {
    const out = placeDevice(d, walls, rooms);
    if (typeof out === 'string') {
      dropped.push(`${d.kind} "${d.label}": ${out}`);
      continue;
    }
    const id = nextId(d.kind);
    confidence[id] = d.confidence;
    if (out.mountNote) defaulted.push(`${id}: ${out.mountNote}`);
    const mount = storedMount(d.kind, out.mount);
    devices.push({
      id,
      kind: d.kind,
      position: pt(out.position),
      roomId: out.roomId,
      entityId: null,
      ...(mount ? { mount } : {}),
      ...(out.wallId ? { wallId: out.wallId } : {}),
      ...(d.kind === 'light' && d.variant === 'tube' ? { variant: 'tube' as const } : {}),
    });
  }

  return {
    plan: { version: PLAN_DOC_VERSION, walls, openings, stairs, rooms, devices },
    confidence,
    defaulted,
    dropped,
  };
}

interface Placed {
  position: Vec2;
  roomId: string;
  mount: DeviceMount | undefined;
  wallId?: string;
  /** Set when the mount differs from what Claude read. */
  mountNote?: string;
}

/** Room, mount and wall for one device, or the reason it is left out. */
export function placeDevice(d: PlanDevice, walls: Wall[], rooms: Room[]): Placed | string {
  const room = roomAt(d.at, rooms);
  if (!room) return 'no room to put it in';

  const allowed = DEVICE_MOUNTS[d.kind];
  if (allowed.length === 0) return { position: d.at, roomId: room.id, mount: undefined };
  let mount: DeviceMount = d.mount && allowed.includes(d.mount) ? d.mount : allowed[0]!;
  let mountNote = d.mount && d.mount !== mount ? `mount (${d.mount} is not possible)` : undefined;
  if (!d.mount) mountNote = 'mount';

  if (mount === 'wall') {
    const face = nearestWallFace(d.at, walls, room);
    if (face) {
      // A device drawn on the wall line is in no room by itself; the room is the one its face
      // looks into, so room and side always agree.
      const faced = roomAt(face.probe, rooms) ?? room;
      return { position: face.position, roomId: faced.id, mount, wallId: face.wallId, mountNote };
    }
    const other = allowed.find((m) => m !== 'wall');
    if (!other) return 'no wall close enough to hang it on';
    mount = other;
    mountNote = `mount (no wall close enough, set to ${other})`;
  }
  return { position: d.at, roomId: room.id, mount, mountNote };
}

/** The room a point is in, else the room whose centroid is nearest. */
function roomAt(p: Vec2, rooms: Room[]): Room | undefined {
  return (
    rooms.find((r) => insidePolygon(p, r.polygon)) ??
    rooms.reduce<{ r: Room; dist: number } | null>((best, r) => {
      const c = centroid(r.polygon);
      const dist = Math.hypot(c.x - p.x, c.y - p.y);
      return best && best.dist <= dist ? best : { r, dist };
    }, null)?.r
  );
}

/** How far past the wall face to look for the room the device faces. */
const PROBE_M = 0.05;

/**
 * The point on the nearest wall's face, on the device's side, if that wall is close enough.
 * `probe` is a point just in front of that face, inside the room the device faces.
 */
function nearestWallFace(
  p: Vec2,
  walls: Wall[],
  room: Room,
): { wallId: string; position: Vec2; probe: Vec2 } | null {
  let best: { wallId: string; position: Vec2; probe: Vec2; gap: number } | null = null;
  for (const w of walls) {
    const dx = w.b.x - w.a.x;
    const dy = w.b.y - w.a.y;
    const L = Math.hypot(dx, dy);
    if (L === 0) continue;
    const ux = dx / L;
    const uy = dy / L;
    const along = (p.x - w.a.x) * ux + (p.y - w.a.y) * uy;
    // Keep a device a little in from the wall ends, so it does not sit in a corner joint.
    const inset = Math.min(w.thicknessM, L / 2);
    const s = Math.min(L - inset, Math.max(inset, along));
    const base = { x: w.a.x + ux * s, y: w.a.y + uy * s };
    let side = (p.x - base.x) * -uy + (p.y - base.y) * ux;
    if (Math.abs(side) < 1e-6) {
      const c = centroid(room.polygon);
      side = (c.x - base.x) * -uy + (c.y - base.y) * ux;
    }
    const sign = side >= 0 ? 1 : -1;
    const half = w.thicknessM / 2;
    const position = { x: base.x - uy * half * sign, y: base.y + ux * half * sign };
    const out = half + PROBE_M;
    const probe = { x: base.x - uy * out * sign, y: base.y + ux * out * sign };
    const gap = Math.hypot(p.x - position.x, p.y - position.y);
    if (gap <= WALL_REACH_M && (!best || gap < best.gap))
      best = { wallId: w.id, position, probe, gap };
  }
  return best && { wallId: best.wallId, position: best.position, probe: best.probe };
}

function insidePolygon(p: Vec2, poly: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function centroid(poly: readonly Vec2[]): Vec2 {
  const n = poly.length;
  return {
    x: poly.reduce((s, q) => s + q.x, 0) / n,
    y: poly.reduce((s, q) => s + q.y, 0) / n,
  };
}
