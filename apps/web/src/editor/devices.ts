/**
 * Home Assistant devices on the plan (docs/plan.md section 3, `Device`).
 *
 * - Ceiling and floor devices sit at a point inside a room.
 * - Wall devices sit on a wall face (`wallId`), on the side of the room they belong to, and stay
 *   on that wall when it moves.
 * - A door device is attached to a door opening: it is kept at the opening centre and removed
 *   with the opening.
 */
import {
  DEVICE_MOUNTS,
  deviceMount,
  HA_ENTITY_ID,
  storedMount,
  type Device,
  type DeviceKind,
  type DeviceMount,
  type LightVariant,
  type Opening,
  type PlanDoc,
  type Point,
  type Room,
  type Wall,
} from '@floorplan/plan-schema';
import { clampAlongWall, deviceSpec } from '@floorplan/geometry';
import { closestOnSegment, dist, pointInPolygon, round, signedArea } from './geom';
import { isDoorKind } from './openings';
import { nearestRoom } from './roomLabels';

export const DEVICE_KINDS: readonly DeviceKind[] = [
  'light',
  'fan',
  'ac',
  'tv',
  'switch',
  'sensor',
  'cover',
  'door',
];

/** Short names for the tool's kind buttons. */
export const DEVICE_SHORT_LABEL: Record<DeviceKind, string> = {
  light: 'Light',
  fan: 'Fan',
  ac: 'AC',
  tv: 'TV',
  switch: 'Switch',
  sensor: 'Sensor',
  cover: 'Cover',
  door: 'Door',
};

export const DEVICE_LABEL: Record<DeviceKind, string> = {
  light: 'Light',
  fan: 'Ceiling fan',
  ac: 'Air conditioner',
  tv: 'TV',
  switch: 'Switch or plug',
  sensor: 'Sensor',
  cover: 'Cover',
  door: 'Door sensor',
};

export const MOUNT_LABEL: Record<DeviceMount, string> = {
  ceiling: 'Ceiling',
  wall: 'Wall',
  floor: 'Floor',
};

export const VARIANT_LABEL: Record<LightVariant, string> = { bulb: 'Bulb', tube: 'Tube light' };

/** How far from a wall a wall-device click may land, metres (on top of the snap radius). */
const WALL_PICK_M = 0.5;
/** Probe distance off the wall face to find the room a wall device is in. */
const ROOM_PROBE_M = 0.2;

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

export interface WallSpot {
  wall: Wall;
  /** Point on the wall face, on the side of the click. */
  point: Point;
  room: Room;
}

/**
 * Point on `w`'s face nearest to `p`, kept so a device `halfWidthM` wide stays inside the wall's
 * ends (at least 0.1 m in; centred on a wall too short for it). The face is on `p`'s side, or on
 * `side` (+1 = left of a -> b) when given. `t` is the distance along the wall.
 */
function faceSpot(
  w: Wall,
  p: Point,
  halfWidthM: number,
  side?: 1 | -1,
): { point: Point; normal: Point; t: number; side: 1 | -1 } {
  const L = dist(w.a, w.b) || 1;
  const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
  const left = { x: -u.y, y: u.x };
  side ??= (p.x - w.a.x) * left.x + (p.y - w.a.y) * left.y < 0 ? -1 : 1;
  const t = clampAlongWall((p.x - w.a.x) * u.x + (p.y - w.a.y) * u.y, L, halfWidthM);
  return faceAt(w, t, side);
}

/** The face point `t` metres along `w`, on `side`. */
function faceAt(
  w: Wall,
  t: number,
  side: 1 | -1,
): { point: Point; normal: Point; t: number; side: 1 | -1 } {
  const L = dist(w.a, w.b) || 1;
  const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
  const n = { x: -u.y * side, y: u.x * side };
  const h = w.thicknessM / 2;
  return {
    point: { x: w.a.x + u.x * t + n.x * h, y: w.a.y + u.y * t + n.y * h },
    normal: n,
    t,
    side,
  };
}

/**
 * Move `t` (metres along `w`) out of the wall's door and window spans, by the least distance,
 * so a device `halfWidthM` wide does not hang in an opening. Null when no clear spot is left.
 */
function clearOfOpenings(plan: PlanDoc, w: Wall, t: number, halfWidthM: number): number | null {
  const L = dist(w.a, w.b);
  // The range faceSpot keeps `t` in: a single centre point on a wall shorter than the device.
  const lo = clampAlongWall(0, L, halfWidthM);
  const hi = clampAlongWall(L, L, halfWidthM);
  const spans = plan.openings
    .filter((o) => o.wallId === w.id)
    .map((o) => [o.t * L - o.widthM / 2 - halfWidthM, o.t * L + o.widthM / 2 + halfWidthM]);
  const clear = (x: number) =>
    x >= lo - 1e-9 && x <= hi + 1e-9 && spans.every(([a, b]) => x <= a! || x >= b!);
  if (clear(t)) return t;
  const candidates = spans
    .flatMap(([a, b]) => [a!, b!])
    .filter(clear)
    .sort((x, y) => Math.abs(x - t) - Math.abs(y - t));
  return candidates[0] ?? null;
}

/** The room just off a face point. */
function roomOffFace(plan: PlanDoc, f: { point: Point; normal: Point }): Room | undefined {
  const probe = {
    x: f.point.x + f.normal.x * ROOM_PROBE_M,
    y: f.point.y + f.normal.y * ROOM_PROBE_M,
  };
  return roomAt(plan, probe);
}

/**
 * The nearest wall within `tolM` of `p` whose `p` side is a room, with the spot on its face.
 * The spot is kept out of door and window spans (`halfWidthM` is half the device's width).
 */
export function wallSpotNear(
  plan: PlanDoc,
  p: Point,
  tolM: number,
  halfWidthM = 0,
): WallSpot | undefined {
  let best: (WallSpot & { d: number }) | undefined;
  for (const w of plan.walls) {
    const d = closestOnSegment(p, w.a, w.b).d - w.thicknessM / 2;
    if (d > tolM || (best && d >= best.d)) continue;
    const near = faceSpot(w, p, halfWidthM);
    const t = clearOfOpenings(plan, w, near.t, halfWidthM);
    if (t === null) continue;
    const f = t === near.t ? near : faceAt(w, t, near.side);
    const room = roomOffFace(plan, f);
    if (room) best = { wall: w, point: roundPoint(f.point), room, d };
  }
  return best && { wall: best.wall, point: best.point, room: best.room };
}

/** Half the width of a wall device along its wall, metres. */
function halfWidth(d: Pick<Device, 'kind' | 'mount' | 'variant'>): number {
  return deviceSpec({ ...d, mount: 'wall' } as Device).size[0] / 2;
}

export interface PlaceOptions {
  /** Omitted = the kind's default mount. */
  mount?: DeviceMount;
  /** Lights only. */
  variant?: LightVariant;
}

const WALL_HINT = 'Click on a wall, on the side of the room, to place a wall-mounted device.';

/**
 * Add a device of `kind` at `p`. Door devices attach to the door opening at `p`; wall-mounted
 * devices to the wall face nearest to `p`.
 */
export function placeDevice(
  plan: PlanDoc,
  kind: DeviceKind,
  p: Point,
  id: string,
  toleranceM: number,
  opts: PlaceOptions = {},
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
  const mounts = DEVICE_MOUNTS[kind];
  const mount = opts.mount && mounts.includes(opts.mount) ? opts.mount : mounts[0];
  const extra = {
    ...(storedMount(kind, mount) ? { mount } : {}),
    ...(kind === 'light' && opts.variant && opts.variant !== 'bulb'
      ? { variant: opts.variant }
      : {}),
  };
  if (mount === 'wall') {
    const spot = wallSpotNear(
      plan,
      p,
      toleranceM + WALL_PICK_M,
      halfWidth({ kind, ...extra, mount: 'wall' }),
    );
    if (!spot) return { error: WALL_HINT };
    const device: Device = {
      id,
      kind,
      position: spot.point,
      roomId: spot.room.id,
      entityId: null,
      ...extra,
      wallId: spot.wall.id,
    };
    return { plan: { ...plan, devices: [...plan.devices, device] }, id };
  }
  const room = roomAt(plan, p);
  if (!room) return { error: 'Click inside a room to place a device.' };
  const device: Device = {
    id,
    kind,
    position: roundPoint(p),
    roomId: room.id,
    entityId: null,
    ...extra,
  };
  return { plan: { ...plan, devices: [...plan.devices, device] }, id };
}

/**
 * Move a device. A wall device slides to the nearest wall face around `p`; others join the room
 * they land in. Door devices and drops outside every room (or far from walls) change nothing.
 */
export function moveDevice(plan: PlanDoc, id: string, p: Point, toleranceM = 0.3): PlanDoc {
  const d = plan.devices.find((x) => x.id === id);
  if (!d || d.kind === 'door') return plan;
  let next: Device;
  if (deviceMount(d) === 'wall') {
    const spot = wallSpotNear(plan, p, toleranceM + WALL_PICK_M, halfWidth(d));
    if (!spot) return plan;
    next = { ...d, position: spot.point, roomId: spot.room.id, wallId: spot.wall.id };
  } else {
    const room = roomAt(plan, p);
    if (!room) return plan;
    next = { ...d, position: roundPoint(p), roomId: room.id };
  }
  return { ...plan, devices: plan.devices.map((x) => (x.id === id ? next : x)) };
}

/**
 * Change where a device is fixed. To a wall: the wall face nearest to the device (within 2 m).
 * Off a wall: a step into its room. Returns an error message when there is no such spot.
 */
export function setDeviceMount(
  plan: PlanDoc,
  id: string,
  mount: DeviceMount,
): PlanDoc | { error: string } {
  const d = plan.devices.find((x) => x.id === id);
  if (!d || !DEVICE_MOUNTS[d.kind].includes(mount) || deviceMount(d) === mount) return plan;
  const rest = { ...d };
  delete rest.mount;
  delete rest.wallId;
  let next: Device;
  if (mount === 'wall') {
    const spot = wallSpotNear(plan, d.position, 2, halfWidth(d));
    if (!spot) return { error: 'No wall near this device. Move it next to a wall first.' };
    next = { ...rest, position: spot.point, roomId: spot.room.id, wallId: spot.wall.id };
  } else {
    let position = d.position;
    const w = d.wallId ? plan.walls.find((x) => x.id === d.wallId) : undefined;
    if (w) {
      const f = faceSpot(w, d.position, halfWidth(d));
      position = roundPoint({
        x: f.point.x + f.normal.x * 0.5,
        y: f.point.y + f.normal.y * 0.5,
      });
    }
    const room = roomAt(plan, position);
    next = { ...rest, position, roomId: room?.id ?? d.roomId };
  }
  const keep = storedMount(d.kind, mount);
  if (keep) next.mount = keep;
  return { ...plan, devices: plan.devices.map((x) => (x.id === id ? next : x)) };
}

/** Bulb or tube light (lights only). */
export function setDeviceVariant(plan: PlanDoc, id: string, variant: LightVariant): PlanDoc {
  const d = plan.devices.find((x) => x.id === id);
  if (!d || d.kind !== 'light' || (d.variant ?? 'bulb') === variant) return plan;
  const next = { ...d, variant };
  if (variant === 'bulb') delete (next as Partial<Device>).variant;
  return { ...plan, devices: plan.devices.map((x) => (x.id === id ? next : x)) };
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

/**
 * Links `entityId` to device `id` and unlinks it from every other device on the plan, as one
 * edit (one undo step): moving a link from one device to another.
 */
export function moveDeviceEntity(plan: PlanDoc, id: string, entityId: string): PlanDoc {
  if (!HA_ENTITY_ID.test(entityId) || !plan.devices.some((d) => d.id === id)) return plan;
  let changed = false;
  const devices = plan.devices.map((d) => {
    const next = d.id === id ? entityId : d.entityId === entityId ? null : d.entityId;
    if (next === d.entityId) return d;
    changed = true;
    return { ...d, entityId: next };
  });
  return changed ? { ...plan, devices } : plan;
}

/** Link several devices at once (one undo step). Invalid ids and unknown devices are ignored. */
export function setDeviceEntities(plan: PlanDoc, links: ReadonlyMap<string, string>): PlanDoc {
  let changed = false;
  const devices = plan.devices.map((d) => {
    const entityId = links.get(d.id);
    if (!entityId || entityId === d.entityId || !HA_ENTITY_ID.test(entityId)) return d;
    changed = true;
    return { ...d, entityId };
  });
  return changed ? { ...plan, devices } : plan;
}

export function deleteDevices(plan: PlanDoc, ids: ReadonlySet<string>): PlanDoc {
  return { ...plan, devices: plan.devices.filter((d) => !ids.has(d.id)) };
}

/**
 * Keep devices valid after any edit:
 * - door devices: dropped when their opening is gone or is no longer a door, else kept at the
 *   opening centre;
 * - wall devices: kept on their wall's face (it may have moved) and out of its door and window
 *   spans (unless the wall has no clear spot left); when the wall is gone they
 *   fall back to their kind's first free mount, or are dropped if the kind only goes on walls.
 * Returns the same plan if nothing changed.
 */
export function syncDevices(plan: PlanDoc): PlanDoc {
  if (!plan.devices.some((d) => d.openingId !== undefined || d.wallId !== undefined)) return plan;
  const openings = new Map(plan.openings.map((o) => [o.id, o]));
  const walls = new Map(plan.walls.map((w) => [w.id, w]));
  let changed = false;
  const devices = plan.devices.flatMap((d): Device[] => {
    if (d.wallId !== undefined) {
      const w = walls.get(d.wallId);
      if (!w) {
        changed = true;
        const free = DEVICE_MOUNTS[d.kind].find((m) => m !== 'wall');
        if (!free) return [];
        const rest = { ...d };
        delete rest.wallId;
        delete rest.mount;
        const keep = storedMount(d.kind, free);
        return [keep ? { ...rest, mount: keep } : rest];
      }
      // Keep the face that opens into the device's room: a wall dragged into the room can leave
      // the stored point behind its centre line.
      const side = ([1, -1] as const).find(
        (k) => roomOffFace(plan, faceSpot(w, d.position, halfWidth(d), k))?.id === d.roomId,
      );
      const near = faceSpot(w, d.position, halfWidth(d), side);
      // A door or window may now cover the spot: step past it, or stay if the wall is full.
      const t = clearOfOpenings(plan, w, near.t, halfWidth(d)) ?? near.t;
      const position = roundPoint((t === near.t ? near : faceAt(w, t, near.side)).point);
      if (position.x === d.position.x && position.y === d.position.y) return [d];
      changed = true;
      return [{ ...d, position }];
    }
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
