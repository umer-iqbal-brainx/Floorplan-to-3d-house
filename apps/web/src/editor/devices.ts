/**
 * Home Assistant devices on the plan (docs/plan.md section 3, `Device`). A light, cover or sensor
 * sits at a point inside a room. A door device is attached to a door opening: it has no position
 * of its own (it is kept at the opening centre) and is removed with the opening.
 */
import {
  HA_ENTITY_ID,
  type Device,
  type DeviceKind,
  type Opening,
  type PlanDoc,
  type Point,
  type Room,
  type Wall,
} from '@floorplan/plan-schema';
import { closestOnSegment, dist, pointInPolygon, round, signedArea } from './geom';
import { isDoorKind } from './openings';
import { nearestRoom } from './roomLabels';

export const DEVICE_KINDS: readonly DeviceKind[] = ['light', 'door', 'cover', 'sensor'];

/** Short names for the tool's kind buttons. */
export const DEVICE_SHORT_LABEL: Record<DeviceKind, string> = {
  light: 'Light',
  door: 'Door',
  cover: 'Cover',
  sensor: 'Sensor',
};

export const DEVICE_LABEL: Record<DeviceKind, string> = {
  light: 'Light',
  door: 'Door sensor',
  cover: 'Cover',
  sensor: 'Sensor',
};

/** How far from a door opening a door-device click may land, metres (on top of the snap radius). */
const DOOR_PICK_M = 0.35;

/** The smallest room containing `p` (rooms can overlap when loose rooms are kept). */
export function roomAt(plan: PlanDoc, p: Point): Room | undefined {
  return plan.rooms
    .filter((r) => pointInPolygon(p, r.polygon))
    .sort((a, b) => Math.abs(signedArea(a.polygon)) - Math.abs(signedArea(b.polygon)))[0];
}

/** Centre of an opening in plan metres. */
export function openingCentre(o: Opening, w: Pick<Wall, 'a' | 'b'>): Point {
  return { x: w.a.x + (w.b.x - w.a.x) * o.t, y: w.a.y + (w.b.y - w.a.y) * o.t };
}

/** The room the door swings into, else the room on the other side, else the nearest one. */
function doorRoom(plan: PlanDoc, o: Opening, w: Wall): Room | undefined {
  const c = openingCentre(o, w);
  const L = dist(w.a, w.b) || 1;
  // Left normal of a -> b; `swing` says which side the leaf opens to.
  const left = { x: -(w.b.y - w.a.y) / L, y: (w.b.x - w.a.x) / L };
  const s = o.swing === 'left' ? 1 : -1;
  const d = w.thicknessM / 2 + 0.25;
  const side = (k: number) => roomAt(plan, { x: c.x + left.x * d * k, y: c.y + left.y * d * k });
  return side(s) ?? side(-s) ?? nearestRoom(plan.rooms, c);
}

/** The door-like opening nearest to `p` within `tolM`, measured to the opening's span. */
export function doorOpeningNear(plan: PlanDoc, p: Point, tolM: number): Opening | undefined {
  const walls = new Map(plan.walls.map((w) => [w.id, w]));
  let best: { o: Opening; d: number } | undefined;
  for (const o of plan.openings) {
    const w = walls.get(o.wallId);
    if (!w || !isDoorKind(o.kind)) continue;
    const L = dist(w.a, w.b);
    if (L === 0) continue;
    const h = o.widthM / 2 / L;
    const a = { x: w.a.x + (w.b.x - w.a.x) * (o.t - h), y: w.a.y + (w.b.y - w.a.y) * (o.t - h) };
    const b = { x: w.a.x + (w.b.x - w.a.x) * (o.t + h), y: w.a.y + (w.b.y - w.a.y) * (o.t + h) };
    const d = closestOnSegment(p, a, b).d;
    if (d <= tolM && (!best || d < best.d)) best = { o, d };
  }
  return best?.o;
}

/** Where a device is drawn: door devices follow their opening, others use their position. */
export function deviceAnchor(plan: PlanDoc, d: Device): Point {
  if (d.kind !== 'door' || !d.openingId) return d.position;
  const o = plan.openings.find((x) => x.id === d.openingId);
  const w = o && plan.walls.find((x) => x.id === o.wallId);
  return o && w ? openingCentre(o, w) : d.position;
}

/** The device whose marker is nearest to `p`, within `tolM`. */
export function deviceNear(plan: PlanDoc, p: Point, tolM: number): Device | undefined {
  let best: { d: Device; dist: number } | undefined;
  for (const d of plan.devices) {
    const k = dist(deviceAnchor(plan, d), p);
    if (k <= tolM && (!best || k < best.dist)) best = { d, dist: k };
  }
  return best?.d;
}

const roundPoint = (p: Point): Point => ({ x: round(p.x), y: round(p.y) });

export type PlaceResult = { plan: PlanDoc; id: string } | { error: string; selectId?: string };

/** Add a device of `kind` at `p`. Door devices attach to the door opening at `p`. */
export function placeDevice(
  plan: PlanDoc,
  kind: DeviceKind,
  p: Point,
  id: string,
  toleranceM: number,
): PlaceResult {
  if (kind === 'door') {
    const o = doorOpeningNear(plan, p, toleranceM + DOOR_PICK_M);
    if (!o) return { error: 'Click a door on a wall to attach a door sensor.' };
    const taken = plan.devices.find((d) => d.openingId === o.id);
    if (taken) return { error: 'This door already has a door sensor.', selectId: taken.id };
    const w = plan.walls.find((x) => x.id === o.wallId)!;
    const room = doorRoom(plan, o, w);
    if (!room) return { error: 'Draw the rooms first: a device belongs to a room.' };
    const device: Device = {
      id,
      kind,
      position: roundPoint(openingCentre(o, w)),
      roomId: room.id,
      entityId: null,
      openingId: o.id,
    };
    return { plan: { ...plan, devices: [...plan.devices, device] }, id };
  }
  const room = roomAt(plan, p);
  if (!room) return { error: 'Click inside a room to place a device.' };
  const device: Device = { id, kind, position: roundPoint(p), roomId: room.id, entityId: null };
  return { plan: { ...plan, devices: [...plan.devices, device] }, id };
}

/** Move a light, cover or sensor; it joins the room it lands in. Outside every room: no change. */
export function moveDevice(plan: PlanDoc, id: string, p: Point): PlanDoc {
  const d = plan.devices.find((x) => x.id === id);
  if (!d || d.kind === 'door') return plan;
  const room = roomAt(plan, p);
  if (!room) return plan;
  return {
    ...plan,
    devices: plan.devices.map((x) =>
      x.id === id ? { ...x, position: roundPoint(p), roomId: room.id } : x,
    ),
  };
}

/** Link (or with `null`, unlink) a Home Assistant entity. Invalid ids are ignored. */
export function setDeviceEntity(plan: PlanDoc, id: string, entityId: string | null): PlanDoc {
  if (entityId !== null && !HA_ENTITY_ID.test(entityId)) return plan;
  const d = plan.devices.find((x) => x.id === id);
  if (!d || d.entityId === entityId) return plan;
  return {
    ...plan,
    devices: plan.devices.map((x) => (x.id === id ? { ...x, entityId } : x)),
  };
}

export function deleteDevices(plan: PlanDoc, ids: ReadonlySet<string>): PlanDoc {
  return { ...plan, devices: plan.devices.filter((d) => !ids.has(d.id)) };
}

/**
 * Keep door devices valid after any edit: drop the ones whose opening is gone or is no longer a
 * door, and keep the rest at their opening's centre. Returns the same plan if nothing changed.
 */
export function syncDoorDevices(plan: PlanDoc): PlanDoc {
  if (!plan.devices.some((d) => d.kind === 'door' || d.openingId !== undefined)) return plan;
  const openings = new Map(plan.openings.map((o) => [o.id, o]));
  const walls = new Map(plan.walls.map((w) => [w.id, w]));
  let changed = false;
  const devices = plan.devices.flatMap((d): Device[] => {
    if (d.openingId === undefined) return [d];
    const o = openings.get(d.openingId);
    const w = o && walls.get(o.wallId);
    if (!o || !w || (d.kind === 'door' && !isDoorKind(o.kind))) {
      changed = true;
      return [];
    }
    if (d.kind !== 'door') return [d];
    const position = roundPoint(openingCentre(o, w));
    if (position.x === d.position.x && position.y === d.position.y) return [d];
    changed = true;
    return [{ ...d, position }];
  });
  return changed ? { ...plan, devices } : plan;
}
