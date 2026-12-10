/**
 * Device fittings for Home Assistant (docs/ha-package.md, "Devices"). Each device is one body mesh
 * the card binds to (one material, so the card can recolour it; a fan body is symmetric so the
 * card spins it about its centre) plus inert detail meshes (canopy, down rod, bezel, stand...).
 * Door devices are not here: they bind to the door leaf.
 */
import { deviceMount, type Device, type Point, type Wall } from '@floorplan/plan-schema';
import * as THREE from 'three';
import type { DeviceFinish } from './materials.js';
import { toWorld, TriangleSoup } from './mesh.js';
import { pointInPolygon } from './polygon.js';

export type PlaceholderKind = Exclude<Device['kind'], 'door'>;

/** glTF node name prefix per kind (letters only; `Room_` style names stay unique). */
export const DEVICE_PREFIX: Record<PlaceholderKind, string> = {
  light: 'Light',
  fan: 'Fan',
  ac: 'AC',
  tv: 'TV',
  switch: 'Switch',
  sensor: 'Sensor',
  cover: 'Cover',
};

/** [along, height, depth] in metres. `along` follows the wall (or the room's long side). */
type Size = readonly [number, number, number];

interface Spec {
  size: Size;
  /** Height of the box centre above the floor; `ceiling` = hang just under the ceiling. */
  at: number | 'ceiling';
}

const CEILING_GAP_M = 0.01;
/** Fan blades hang this far under the ceiling (the down rod). */
const FAN_DROP_M = 0.25;
/** Wall devices stand this far off the wall face so they never z-fight with it. */
const WALL_GAP_M = 0.002;
/** How far past the wall face to look for the device's room. */
const ROOM_PROBE_M = 0.2;

/** Size and height per kind and mount. Keep in step with docs/ha-package.md. */
export function deviceSpec(d: Device): Spec {
  const mount = deviceMount(d);
  const tube = d.kind === 'light' && d.variant === 'tube';
  switch (d.kind) {
    case 'light':
      if (mount === 'wall')
        return tube ? { size: [1.2, 0.05, 0.065], at: 2.1 } : { size: [0.11, 0.16, 0.13], at: 2.0 };
      return tube
        ? { size: [1.2, 0.06, 0.06], at: 'ceiling' }
        : { size: [0.2, 0.06, 0.2], at: 'ceiling' };
    case 'fan':
      return { size: [1.2, 0.075, 1.2], at: 'ceiling' };
    case 'ac':
      return mount === 'ceiling'
        ? { size: [0.6, 0.035, 0.6], at: 'ceiling' }
        : { size: [0.9, 0.3, 0.22], at: 2.2 };
    case 'tv':
      return mount === 'floor'
        ? { size: [1.2, 0.7, 0.042], at: 0.9 }
        : { size: [1.2, 0.7, 0.042], at: 1.3 };
    case 'switch':
      return { size: [0.086, 0.086, 0.016], at: 1.2 };
    case 'sensor':
      if (mount === undefined) return { size: [0.08, 0.08, 0.08], at: 1.54 }; // saved before mounts
      return mount === 'wall'
        ? { size: [0.07, 0.09, 0.056], at: 2.2 }
        : { size: [0.11, 0.042, 0.11], at: 'ceiling' };
    case 'cover':
      // Big enough to see and click from the card's camera (an 8 cm cube was a few pixels).
      return { size: [0.2, 0.2, 0.2], at: 1.54 };
    case 'door':
      return { size: [0.08, 0.08, 0.08], at: 1.54 };
  }
}

export interface DevicePlacement {
  /** Floor elevation and the underside of the ceiling, metres. */
  elev: number;
  ceilBottom: number;
  /** Floor offset added to plan points. */
  offset: Point;
  /** Walls of this floor, already offset. */
  walls: ReadonlyMap<string, Wall>;
  /** The room polygon (offset), used to lay long ceiling fittings along the room. */
  roomPolygon: readonly Point[];
}

/** One mesh of a device: the body the card binds to, or an inert detail. */
export interface DevicePart {
  soup: TriangleSoup;
  finish: DeviceFinish;
}

export interface DeviceParts {
  body: DevicePart;
  /** Keyed by the node name suffix (`Fan_Hall_01_Rod`). */
  details: ReadonlyArray<DevicePart & { name: string }>;
}

const unit = (v: Point): Point => {
  const l = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / l, y: v.y / l };
};

/** Long side of a polygon's bounding box as a unit vector (x when square). */
function longAxis(poly: readonly Point[]): Point {
  if (poly.length === 0) return { x: 1, y: 0 };
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  return Math.max(...ys) - Math.min(...ys) > Math.max(...xs) - Math.min(...xs) + 1e-9
    ? { x: 0, y: 1 }
    : { x: 1, y: 0 };
}

/** How far ahead a free-standing device looks for open room when choosing its facing. */
const FACING_PROBE_M = 0.6;

/** Centre of a polygon's bounding box. */
function boxCentre(poly: readonly Point[]): Point {
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

/**
 * Device frame in plan: origin at the device centre, `u` along the wall (or the room's long side),
 * `n` out of the wall into the room. Local coordinates are (a along u, b along n, world y).
 */
class Frame {
  constructor(
    readonly c: Point,
    readonly u: Point,
    readonly n: Point,
  ) {}

  plan(a: number, b: number): Point {
    return {
      x: this.c.x + this.u.x * a + this.n.x * b,
      y: this.c.y + this.u.y * a + this.n.y * b,
    };
  }

  world(a: number, b: number, y: number): THREE.Vector3 {
    return toWorld(this.plan(a, b), y);
  }

  /** Plan direction at angle t from u towards n. */
  dir(t: number): Point {
    const c = Math.cos(t);
    const s = Math.sin(t);
    return { x: this.u.x * c + this.n.x * s, y: this.u.y * c + this.n.y * s };
  }
}

/** Box a0..a1 x b0..b1 x y0..y1 in the frame. */
function box(
  s: TriangleSoup,
  f: Frame,
  a: [number, number],
  b: [number, number],
  y: [number, number],
) {
  s.prism(
    [f.plan(a[0], b[0]), f.plan(a[1], b[0]), f.plan(a[1], b[1]), f.plan(a[0], b[1])],
    y[0],
    y[1],
  );
}

/** Vertical cylinder of radius r at (a, b). */
function cylinder(
  s: TriangleSoup,
  f: Frame,
  a: number,
  b: number,
  r: number,
  y: [number, number],
  seg = 20,
) {
  const ring = Array.from({ length: seg }, (_, i) => {
    const t = (i / seg) * Math.PI * 2;
    return f.plan(a + r * Math.cos(t), b + r * Math.sin(t));
  });
  s.prism(ring, y[0], y[1]);
}

/**
 * Solid of revolution about the vertical axis through (a, b). `profile` is [radius, y] pairs from
 * the top of the axis, round the outside, to the bottom of the axis (both ends at radius 0).
 */
function lathe(
  s: TriangleSoup,
  f: Frame,
  a: number,
  b: number,
  profile: ReadonlyArray<readonly [number, number]>,
  seg = 24,
) {
  const at = (r: number, y: number, t: number) =>
    f.world(a + r * Math.cos(t), b + r * Math.sin(t), y);
  for (let i = 0; i + 1 < profile.length; i++) {
    const [r0, y0] = profile[i]!;
    const [r1, y1] = profile[i + 1]!;
    for (let k = 0; k < seg; k++) {
      const t0 = (k / seg) * Math.PI * 2;
      const t1 = ((k + 1) / seg) * Math.PI * 2;
      const tm = (t0 + t1) / 2;
      // Outward normal of the profile segment (top to bottom, outside on +r).
      const radial = f.plan(Math.cos(tm), Math.sin(tm));
      const out = toWorld({ x: radial.x - f.c.x, y: radial.y - f.c.y }, 0)
        .multiplyScalar(y0 - y1)
        .add(new THREE.Vector3(0, r1 - r0, 0));
      const p00 = at(r0, y0, t0);
      const p01 = at(r0, y0, t1);
      const p10 = at(r1, y1, t0);
      const p11 = at(r1, y1, t1);
      s.tri(p00, p10, p11, out);
      s.tri(p00, p11, p01, out);
    }
  }
}

const sphere = (r: number, y: number, steps = 8): Array<[number, number]> =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const t = (i / steps) * Math.PI;
    return [r * Math.sin(t), y + r * Math.cos(t)];
  });

/** Closed (b, y) profile pushed along u from a0 to a1 (a horizontal tube, an AC body...). */
function extrude(
  s: TriangleSoup,
  f: Frame,
  a: [number, number],
  profile: ReadonlyArray<readonly [number, number]>,
) {
  const cb = profile.reduce((t, p) => t + p[0], 0) / profile.length;
  const cy = profile.reduce((t, p) => t + p[1], 0) / profile.length;
  const along = toWorld({ x: f.u.x, y: f.u.y }, 0);
  const outB = toWorld({ x: f.n.x, y: f.n.y }, 0);
  for (let i = 0; i < profile.length; i++) {
    const [b0, y0] = profile[i]!;
    const [b1, y1] = profile[(i + 1) % profile.length]!;
    const out = outB
      .clone()
      .multiplyScalar((b0 + b1) / 2 - cb)
      .add(new THREE.Vector3(0, (y0 + y1) / 2 - cy, 0));
    const p = f.world(a[0], b0, y0);
    const q = f.world(a[0], b1, y1);
    const r = f.world(a[1], b1, y1);
    const t = f.world(a[1], b0, y0);
    s.tri(p, q, r, out);
    s.tri(p, r, t, out);
  }
  // End caps (profiles here are convex or star-shaped about their centroid).
  for (const [end, facing] of [
    [a[0], along.clone().negate()],
    [a[1], along],
  ] as const) {
    const c = f.world(end, cb, cy);
    for (let i = 0; i < profile.length; i++) {
      const [b0, y0] = profile[i]!;
      const [b1, y1] = profile[(i + 1) % profile.length]!;
      s.tri(c, f.world(end, b0, y0), f.world(end, b1, y1), facing);
    }
  }
}

const circle = (r: number, b: number, y: number, seg = 12): Array<[number, number]> =>
  Array.from({ length: seg }, (_, i) => {
    const t = (i / seg) * Math.PI * 2;
    return [b + r * Math.cos(t), y + r * Math.sin(t)];
  });

const part = (finish: DeviceFinish): DevicePart => ({ soup: new TriangleSoup(), finish });
const detail = (name: string, finish: DeviceFinish) => ({ name, ...part(finish) });

/**
 * `t` (metres along a wall `L` long) kept so a device `halfWidthM` wide stays inside the wall's
 * ends, at least 0.1 m in; centred when the wall is too short for it.
 */
export function clampAlongWall(t: number, L: number, halfWidthM: number): number {
  const margin = Math.max(0.1, halfWidthM);
  if (L <= 2 * margin) return L / 2;
  return Math.max(margin, Math.min(L - margin, t));
}

/**
 * The device's meshes. A wall device sits against the wall face that opens into its room; other
 * devices are centred on their position, laid along the room's long side.
 */
export function deviceParts(d: Device, at: DevicePlacement): DeviceParts {
  const spec = deviceSpec(d);
  const [, height, depth] = spec.size;
  const p = { x: d.position.x + at.offset.x, y: d.position.y + at.offset.y };
  let centre = p;
  let u = longAxis(at.roomPolygon);
  let n = { x: -u.y, y: u.x };
  const mount = deviceMount(d);
  const wall = mount === 'wall' && d.wallId ? at.walls.get(d.wallId) : undefined;
  if (wall) {
    u = unit({ x: wall.b.x - wall.a.x, y: wall.b.y - wall.a.y });
    const left = { x: -u.y, y: u.x };
    // Kept on the segment with the whole device inside its ends (as the editor does), so a stored
    // point past the wall's end cannot put the device outside the house. A wall shorter than the
    // device gets it centred.
    const L = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
    const t = clampAlongWall((p.x - wall.a.x) * u.x + (p.y - wall.a.y) * u.y, L, spec.size[0] / 2);
    const onLine = { x: wall.a.x + u.x * t, y: wall.a.y + u.y * t };
    // The face that opens into the device's room; the stored point's side only as a fallback
    // (a wall dragged into the room can leave the stored point behind its centre line).
    const probe = wall.thicknessM / 2 + ROOM_PROBE_M;
    const inRoom = (k: number) =>
      at.roomPolygon.length > 2 &&
      pointInPolygon(
        { x: onLine.x + left.x * probe * k, y: onLine.y + left.y * probe * k },
        at.roomPolygon,
      );
    const side = inRoom(1)
      ? 1
      : inRoom(-1)
        ? -1
        : (p.x - wall.a.x) * left.x + (p.y - wall.a.y) * left.y < 0
          ? -1
          : 1;
    n = { x: left.x * side, y: left.y * side };
    const face = wall.thicknessM / 2 + WALL_GAP_M + depth / 2;
    centre = { x: onLine.x + n.x * face, y: onLine.y + n.y * face };
  } else if (at.roomPolygon.length > 2) {
    // Free-standing devices face into the room (a floor TV shows its screen, not its back): the
    // side that stays in the room a step away, else (both or neither) the side of its centre.
    const step = (k: number) =>
      pointInPolygon(
        { x: p.x + n.x * FACING_PROBE_M * k, y: p.y + n.y * FACING_PROBE_M * k },
        at.roomPolygon,
      );
    const ahead = step(1);
    const behind = step(-1);
    const mid = boxCentre(at.roomPolygon);
    const back = ahead !== behind ? behind : (mid.x - p.x) * n.x + (mid.y - p.y) * n.y < 0;
    if (back) n = { x: -n.x, y: -n.y };
  }

  let y0: number;
  let y1: number;
  if (spec.at === 'ceiling') {
    y1 = at.ceilBottom - CEILING_GAP_M - (d.kind === 'fan' ? FAN_DROP_M : 0);
    y0 = y1 - height;
  } else {
    y0 = at.elev + spec.at - height / 2;
    y1 = y0 + height;
    // Low ceilings: keep the fitting under the ceiling.
    const over = y1 - (at.ceilBottom - CEILING_GAP_M);
    if (over > 0) {
      y0 -= over;
      y1 -= over;
    }
  }

  const f = new Frame(centre, u, n);
  const env: Envelope = { f, y0, y1, yc: (y0 + y1) / 2, back: -depth / 2, at };
  // Shape follows the mount, like the size (deviceSpec); a wall fitting whose wall is gone stays
  // a wall fitting, centred on its point.
  const onWall = mount === 'wall';
  switch (d.kind) {
    case 'light':
      return d.variant === 'tube'
        ? onWall
          ? wallTube(env)
          : ceilingTube(env)
        : onWall
          ? wallSconce(env)
          : ceilingLight(env);
    case 'fan':
      return ceilingFan(env);
    case 'ac':
      return mount === 'ceiling' ? cassetteAc(env) : splitAc(env);
    case 'tv':
      return tv(env, mount === 'floor');
    case 'switch':
      return switchPlate(env);
    case 'sensor':
      if (mount !== undefined) return onWall ? wallSensor(env) : ceilingSensor(env);
      return cube(env);
    case 'cover':
      return cube(env, 0.1);
    case 'door':
      return cube(env);
  }
}

/** Placeholder box: 8 cm for door sensors and sensors saved before mounts, 20 cm for covers. */
function cube({ f, y0, y1 }: Envelope, half = 0.04): DeviceParts {
  const body = part('fixture');
  box(body.soup, f, [-half, half], [-half, half], [y0, y1]);
  return { body, details: [] };
}

interface Envelope {
  f: Frame;
  y0: number;
  y1: number;
  yc: number;
  /** b of the wall face (wall devices) or of the back of the envelope. */
  back: number;
  at: DevicePlacement;
}

/** Flush ceiling light: a white base ring and a domed diffuser. */
function ceilingLight({ f, y0, y1 }: Envelope): DeviceParts {
  const base = detail('Base', 'fixture');
  cylinder(base.soup, f, 0, 0, 0.1, [y1 - 0.012, y1], 28);
  const body = part('diffuser');
  lathe(body.soup, f, 0, 0, [
    [0, y1 - 0.012],
    [0.094, y1 - 0.012],
    [0.094, y1 - 0.024],
    [0.08, y0 + 0.012],
    [0.05, y0 + 0.002],
    [0, y0],
  ]);
  return { body, details: [base] };
}

/** Wall sconce: back plate, short arm and a globe. */
function wallSconce({ f, yc, back }: Envelope): DeviceParts {
  const plate = detail('Plate', 'fixture');
  box(plate.soup, f, [-0.045, 0.045], [back, back + 0.012], [yc - 0.08, yc + 0.045]);
  box(plate.soup, f, [-0.012, 0.012], [back + 0.012, back + 0.035], [yc - 0.06, yc - 0.035]);
  const body = part('diffuser');
  lathe(body.soup, f, 0, back + 0.075, sphere(0.055, yc, 10));
  return { body, details: [plate] };
}

/** Ceiling batten with a tube under it. */
function ceilingTube({ f, y1 }: Envelope): DeviceParts {
  const batten = detail('Batten', 'fixture');
  box(batten.soup, f, [-0.6, 0.6], [-0.03, 0.03], [y1 - 0.025, y1]);
  const body = part('diffuser');
  extrude(body.soup, f, [-0.585, 0.585], circle(0.016, 0, y1 - 0.043));
  return { body, details: [batten] };
}

/** Wall batten with a tube in front of it. */
function wallTube({ f, yc, back }: Envelope): DeviceParts {
  const batten = detail('Batten', 'fixture');
  box(batten.soup, f, [-0.6, 0.6], [back, back + 0.025], [yc - 0.025, yc + 0.025]);
  const body = part('diffuser');
  extrude(body.soup, f, [-0.585, 0.585], circle(0.016, back + 0.045, yc));
  return { body, details: [batten] };
}

/**
 * Ceiling fan: canopy and down rod (details), hub and four blades (the body, symmetric about the
 * hub so floor3d-card spins it in place).
 */
function ceilingFan({ f, y1, at }: Envelope): DeviceParts {
  const top = at.ceilBottom - CEILING_GAP_M;
  const mount = detail('Rod', 'fixture');
  lathe(mount.soup, f, 0, 0, [
    [0, top],
    [0.07, top],
    [0.07, top - 0.015],
    [0.035, top - 0.05],
    [0, top - 0.05],
  ]);
  cylinder(mount.soup, f, 0, 0, 0.012, [y1 - 0.01, top - 0.05], 12);
  const body = part('blade');
  lathe(body.soup, f, 0, 0, [
    [0, y1],
    [0.07, y1],
    [0.09, y1 - 0.03],
    [0.075, y1 - 0.065],
    [0, y1 - 0.075],
  ]);
  const yb: [number, number] = [y1 - 0.042, y1 - 0.03];
  for (let k = 0; k < 4; k++) {
    const d = f.dir((k * Math.PI) / 2);
    const e = { x: -d.y, y: d.x };
    const pt = (r: number, w: number) => ({
      x: f.c.x + d.x * r + e.x * w,
      y: f.c.y + d.y * r + e.y * w,
    });
    body.soup.prism(
      [
        pt(0.06, -0.035),
        pt(0.56, -0.065),
        pt(0.59, -0.045),
        pt(0.6, 0),
        pt(0.59, 0.045),
        pt(0.56, 0.065),
        pt(0.06, 0.035),
      ],
      yb[0],
      yb[1],
    );
  }
  return { body, details: [mount] };
}

/** Wall split AC: rounded white body, dark louver and a small display. */
function splitAc({ f, y0, back }: Envelope): DeviceParts {
  const body = part('appliance');
  const b = (v: number) => back + v;
  extrude(
    body.soup,
    f,
    [-0.45, 0.45],
    [
      [b(0), y0 + 0.03],
      [b(0.03), y0],
      [b(0.12), y0],
      [b(0.16), y0 + 0.01],
      [b(0.2), y0 + 0.05],
      [b(0.22), y0 + 0.12],
      [b(0.22), y0 + 0.25],
      [b(0.205), y0 + 0.285],
      [b(0.17), y0 + 0.3],
      [b(0), y0 + 0.3],
    ],
  );
  const louver = detail('Louver', 'casing');
  box(louver.soup, f, [-0.38, 0.38], [b(0.125), b(0.19)], [y0 + 0.004, y0 + 0.04]);
  box(louver.soup, f, [0.3, 0.36], [b(0.22), b(0.223)], [y0 + 0.17, y0 + 0.19]);
  return { body, details: [louver] };
}

/** Ceiling cassette AC: square panel, centre grille and four outlet slots. */
function cassetteAc({ f, y1 }: Envelope): DeviceParts {
  const body = part('appliance');
  box(body.soup, f, [-0.3, 0.3], [-0.3, 0.3], [y1 - 0.03, y1]);
  const grille = detail('Grille', 'grille');
  box(grille.soup, f, [-0.17, 0.17], [-0.17, 0.17], [y1 - 0.034, y1 - 0.03]);
  const slots = detail('Louver', 'casing');
  const y: [number, number] = [y1 - 0.033, y1 - 0.03];
  box(slots.soup, f, [-0.17, 0.17], [0.2, 0.25], y);
  box(slots.soup, f, [-0.17, 0.17], [-0.25, -0.2], y);
  box(slots.soup, f, [0.2, 0.25], [-0.17, 0.17], y);
  box(slots.soup, f, [-0.25, -0.2], [-0.17, 0.17], y);
  return { body, details: [grille, slots] };
}

/** Flat TV: dark casing with a thin bezel, glass screen in front; a pedestal when on the floor. */
function tv({ f, y0, y1, back, at }: Envelope, floor: boolean): DeviceParts {
  const casing = detail('Frame', 'casing');
  box(casing.soup, f, [-0.5, 0.5], [back, back + 0.02], [y0 + 0.08, y1 - 0.08]);
  box(casing.soup, f, [-0.6, 0.6], [back + 0.02, back + 0.038], [y0, y1]);
  const body = part('screen');
  box(body.soup, f, [-0.588, 0.588], [back + 0.038, back + 0.042], [y0 + 0.022, y1 - 0.012]);
  const details = [casing];
  if (floor) {
    const stand = detail('Stand', 'casing');
    box(stand.soup, f, [-0.22, 0.22], [-0.12, 0.12], [at.elev, at.elev + 0.02]);
    box(stand.soup, f, [-0.04, 0.04], [back, back + 0.02], [at.elev + 0.02, y0 + 0.1]);
    details.push(stand);
  }
  return { body, details };
}

/** Switch: square plate (the body, so the card has a usable click target) with two rockers. */
function switchPlate({ f, yc, back }: Envelope): DeviceParts {
  const body = part('appliance');
  box(body.soup, f, [-0.043, 0.043], [back, back + 0.009], [yc - 0.043, yc + 0.043]);
  const rockers = detail('Rocker', 'grille');
  const b: [number, number] = [back + 0.009, back + 0.016];
  box(rockers.soup, f, [-0.03, -0.003], b, [yc - 0.025, yc + 0.025]);
  box(rockers.soup, f, [0.003, 0.03], b, [yc - 0.025, yc + 0.025]);
  return { body, details: [rockers] };
}

/** Wall motion sensor: square base with a round lens. */
function wallSensor({ f, yc, back }: Envelope): DeviceParts {
  const base = detail('Base', 'appliance');
  box(base.soup, f, [-0.035, 0.035], [back, back + 0.02], [yc - 0.045, yc + 0.045]);
  const body = part('appliance');
  lathe(body.soup, f, 0, back + 0.03, sphere(0.026, yc, 8));
  return { body, details: [base] };
}

/** Ceiling sensor: flat ring with a dome. */
function ceilingSensor({ f, y0, y1 }: Envelope): DeviceParts {
  const ring = detail('Base', 'fixture');
  cylinder(ring.soup, f, 0, 0, 0.055, [y1 - 0.008, y1], 24);
  const body = part('appliance');
  lathe(body.soup, f, 0, 0, [
    [0, y1 - 0.008],
    [0.045, y1 - 0.008],
    [0.04, y1 - 0.025],
    [0.025, y0 + 0.004],
    [0, y0],
  ]);
  return { body, details: [ring] };
}
