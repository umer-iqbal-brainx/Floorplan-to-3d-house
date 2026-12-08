/**
 * Placeholder meshes for Home Assistant devices (docs/ha-package.md, "Devices"). Each one is a
 * small box (a cross of two blades for a fan) the card binds to. Door devices are not here: they
 * bind to the door leaf.
 */
import { deviceMount, type Device, type Point, type Wall } from '@floorplan/plan-schema';
import { TriangleSoup } from './mesh.js';
import { pointInPolygon, signedArea } from './polygon.js';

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
        return tube ? { size: [1.2, 0.06, 0.08], at: 2.1 } : { size: [0.15, 0.15, 0.1], at: 2.0 };
      return tube
        ? { size: [1.2, 0.05, 0.08], at: 'ceiling' }
        : { size: [0.2, 0.06, 0.2], at: 'ceiling' };
    case 'fan':
      return { size: [1.2, 0.03, 0.12], at: 'ceiling' };
    case 'ac':
      return mount === 'ceiling'
        ? { size: [0.6, 0.05, 0.6], at: 'ceiling' }
        : { size: [0.9, 0.3, 0.22], at: 2.2 };
    case 'tv':
      return mount === 'floor'
        ? { size: [1.2, 0.7, 0.06], at: 0.9 }
        : { size: [1.2, 0.7, 0.05], at: 1.3 };
    case 'switch':
      return { size: [0.08, 0.12, 0.02], at: 1.2 };
    case 'sensor':
      return mount === 'wall'
        ? { size: [0.08, 0.08, 0.04], at: 2.2 }
        : { size: [0.1, 0.04, 0.1], at: 'ceiling' };
    case 'cover':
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

const unit = (v: Point): Point => {
  const l = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / l, y: v.y / l };
};

function rect(c: Point, u: Point, n: Point, along: number, depth: number): Point[] {
  const a = along / 2;
  const b = depth / 2;
  const pts = [
    { x: c.x - u.x * a - n.x * b, y: c.y - u.y * a - n.y * b },
    { x: c.x + u.x * a - n.x * b, y: c.y + u.y * a - n.y * b },
    { x: c.x + u.x * a + n.x * b, y: c.y + u.y * a + n.y * b },
    { x: c.x - u.x * a + n.x * b, y: c.y - u.y * a + n.y * b },
  ];
  return signedArea(pts) < 0 ? pts.reverse() : pts;
}

/** Long side of a polygon's bounding box as a unit vector (x when square). */
function longAxis(poly: readonly Point[]): Point {
  if (poly.length === 0) return { x: 1, y: 0 };
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  return Math.max(...ys) - Math.min(...ys) > Math.max(...xs) - Math.min(...xs) + 1e-9
    ? { x: 0, y: 1 }
    : { x: 1, y: 0 };
}

/**
 * The placeholder's triangles. A wall device sits against the wall face that opens into its room;
 * other devices are centred on their position, laid along the room's long side.
 */
export function deviceSoup(d: Device, at: DevicePlacement): TriangleSoup {
  const spec = deviceSpec(d);
  const [along, height, depth] = spec.size;
  const p = { x: d.position.x + at.offset.x, y: d.position.y + at.offset.y };
  let centre = p;
  let u = longAxis(at.roomPolygon);
  let n = { x: -u.y, y: u.x };
  const wall = deviceMount(d) === 'wall' && d.wallId ? at.walls.get(d.wallId) : undefined;
  if (wall) {
    u = unit({ x: wall.b.x - wall.a.x, y: wall.b.y - wall.a.y });
    const left = { x: -u.y, y: u.x };
    const t = (p.x - wall.a.x) * u.x + (p.y - wall.a.y) * u.y;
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
  }

  let y0: number;
  let y1: number;
  if (spec.at === 'ceiling') {
    y1 = at.ceilBottom - CEILING_GAP_M - (d.kind === 'fan' ? FAN_DROP_M : 0);
    y0 = y1 - height;
  } else {
    y0 = at.elev + spec.at - height / 2;
    y1 = y0 + height;
    // Low ceilings: keep the box under the ceiling.
    const over = y1 - (at.ceilBottom - CEILING_GAP_M);
    if (over > 0) {
      y0 -= over;
      y1 -= over;
    }
  }

  const soup = new TriangleSoup();
  soup.prism(rect(centre, u, n, along, depth), y0, y1);
  // A fan is two crossed blades, so its spin shows in the card.
  if (d.kind === 'fan') soup.prism(rect(centre, n, u, along, depth), y0, y1);
  return soup;
}
