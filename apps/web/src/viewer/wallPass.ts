import * as THREE from 'three';

/**
 * Zooming into the house. Orbit zoom slows down as the camera nears its target and stops at the
 * first wall it meets. Here, a zoom-in step with a wall right under the cursor goes through it, like
 * a person walking through: the camera ends up standing in the room behind, back to that wall, at
 * eye height, looking at the whole room. A step that orbit zoom would stall on moves the camera
 * and its target forward together.
 */

/** Roles the camera may pass through: the shell of the house, not floors, slabs or stairs. */
const PASSABLE = new Set(['wall', 'door', 'window', 'roof', 'ceiling', 'porchCover']);
/** Fittings are ignored: zooming at a TV goes through it and the wall behind. */
const IGNORED = new Set(['device', 'deviceDetail']);

/** A wall this close under the cursor is passed on the next zoom-in step. */
export const PASS_DISTANCE_M = 0.9;
/** Thickest shell to look through for the far face. */
const MAX_THICKNESS_M = 1.2;
/** Landing distance past the far face. */
const LAND_M = 0.4;
/** Standing spot: this far in from the wall just passed, eyes this high above the floor. */
const STAND_OFF_M = 0.2;
const EYE_M = 1.6;
/** The orbit target (room centre) sits at this height, below the eye. */
const LOOK_M = 1.0;
/** Passing at a shallower slope than this (horizontal part of the ray) levels the view. */
const LEVEL_ABOVE = 0.35;
/** Orbit zoom stalls inside this distance to its target; closer, the camera flies instead. */
export const FLY_BELOW_M = 1;
/** Keep this much room in front of the camera when flying. */
const FLY_CLEARANCE_M = 0.3;

export interface ZoomMove {
  kind: 'pass' | 'fly';
  position: THREE.Vector3;
  target: THREE.Vector3;
  /** Lens for a pass: wide when standing in a room, else the viewer's normal one. */
  room?: boolean;
}

function shown(o: THREE.Object3D | null): boolean {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

function roleOf(o: THREE.Object3D | null): string | undefined {
  for (let p = o; p; p = p.parent) {
    const r: unknown = p.userData.role;
    if (typeof r === 'string') return r;
  }
  return undefined;
}

/** One piece of shell: the same mesh, or roof and ceiling meshes (a roof's top and underside). */
function sameShell(a: THREE.Object3D, b: THREE.Object3D): boolean {
  if (a === b) return true;
  const top = (o: THREE.Object3D) => ['roof', 'ceiling'].includes(roleOf(o) ?? '');
  return top(a) && top(b);
}

/**
 * Camera for "walked through the wall": just inside the room, back to the wall, at eye height,
 * orbiting about the room's centre so the whole room is in view. Null when there is no room
 * floor under that spot (walking out of the house) or the ray is too steep (a ceiling or roof).
 */
function standInRoom(
  root: THREE.Object3D,
  exit: THREE.Vector3,
  dir: THREE.Vector3,
): { position: THREE.Vector3; target: THREE.Vector3 } | null {
  const flat = new THREE.Vector3(dir.x, 0, dir.z);
  if (flat.length() < LEVEL_ABOVE) return null;
  flat.normalize();
  const spot = exit.clone().addScaledVector(flat, STAND_OFF_M);
  const below = hits(root, spot, new THREE.Vector3(0, -1, 0), Infinity).find((h) =>
    ['roomFloor', 'slab'].includes(roleOf(h.object) ?? ''),
  );
  if (!below || roleOf(below.object) !== 'roomFloor') return null;
  const floorY = below.point.y;
  // Below the ceiling when it shows (it hides with the roof).
  const above = hits(root, spot, new THREE.Vector3(0, 1, 0), Infinity)[0];
  const eye = Math.min(floorY + EYE_M, above ? above.point.y - 0.3 : Infinity);
  const position = new THREE.Vector3(spot.x, Math.max(eye, floorY + LOOK_M + 0.2), spot.z);
  const room = new THREE.Box3().setFromObject(below.object).getCenter(new THREE.Vector3());
  const target = new THREE.Vector3(room.x, floorY + LOOK_M, room.z);
  // Look ahead across the room instead when its centre is right in front (a narrow room), off to
  // the side, or not in plain sight on this room's floor (an L-shaped room's centre can sit behind
  // an inner wall).
  const toCentre = new THREE.Vector3(target.x - spot.x, 0, target.z - spot.z);
  const sight = target.clone().sub(position);
  const blocked =
    hits(root, position, sight.clone().normalize(), sight.length())[0] !== undefined ||
    hits(root, target, new THREE.Vector3(0, -1, 0), Infinity)[0]?.object !== below.object;
  if (blocked || toCentre.length() < 1 || toCentre.normalize().dot(flat) < 0.2) {
    // Part way to whatever is ahead, at most 1.5 m.
    const ahead = hits(root, position, flat, Infinity)[0]?.distance ?? 3;
    const d = THREE.MathUtils.clamp(ahead / 2, 0.3, 1.5);
    target.set(spot.x + flat.x * d, floorY + LOOK_M, spot.z + flat.z * d);
  }
  return { position, target };
}

/** Visible, non-fitting hits along a ray, nearest first. */
function hits(root: THREE.Object3D, origin: THREE.Vector3, dir: THREE.Vector3, far: number) {
  const ray = new THREE.Raycaster(origin, dir, 0, far);
  return ray
    .intersectObject(root, true)
    .filter((h) => shown(h.object) && !IGNORED.has(roleOf(h.object) ?? ''));
}

/**
 * Where one zoom-in step should go instead of orbit zoom, or null to let orbit zoom do it.
 * `dir` is the unit ray under the cursor; `step` is how far a fly step may move (metres);
 * `topDown` keeps a top-down (Plan) view looking straight down after a pass.
 */
export function zoomStep(
  root: THREE.Object3D,
  camera: THREE.Vector3,
  dir: THREE.Vector3,
  target: THREE.Vector3,
  step: number,
  topDown = false,
): ZoomMove | null {
  const first = hits(root, camera, dir, Infinity)[0];
  if (first && first.distance <= PASS_DISTANCE_M) {
    if (!PASSABLE.has(roleOf(first.object) ?? '')) return null;
    // Faces are one-sided, so the far face only shows from behind: look back from past the wall,
    // and the hit nearest the wall is its far face.
    const beyond = first.point.clone().addScaledVector(dir, MAX_THICKNESS_M);
    const back = hits(root, beyond, dir.clone().negate(), MAX_THICKNESS_M - 1e-3);
    // The far face must belong to the same shell. Looking down onto the top of a wall, the far
    // face is out of reach (or another mesh inside the wall, like a window pane): nothing to pass.
    const far = back.at(-1);
    if (!far || !sameShell(first.object, far.object)) return null;
    const exit = far.point;
    // Through a wall, door or window: stand in the room like a person who walked through it.
    if (!topDown) {
      const stand = standInRoom(root, exit, dir);
      if (stand) return { kind: 'pass', ...stand, room: true };
    }
    const position = exit.clone().addScaledVector(dir, LAND_M);
    // Look into the room, not at its floor: level the view unless passing straight down (a
    // ceiling or roof) or in a top-down view, which keeps looking straight down. The orbit target
    // is part way to whatever is ahead, a little below the eye (the orbit keeps the camera above
    // its target).
    const flat = new THREE.Vector3(dir.x, 0, dir.z);
    const view = topDown
      ? new THREE.Vector3(0, -1, 0)
      : flat.length() > LEVEL_ABOVE
        ? flat.normalize().setY(-0.15).normalize()
        : dir.clone();
    const ahead = hits(root, position, view, Infinity)[0]?.distance ?? 4;
    const look = position.clone().addScaledVector(view, THREE.MathUtils.clamp(ahead / 2, 0.5, 3));
    look.y = Math.min(look.y, position.y - 0.01);
    return { kind: 'pass', position, target: look };
  }
  if (camera.distanceTo(target) >= FLY_BELOW_M) return null;
  const room = first ? first.distance - FLY_CLEARANCE_M : step;
  const move = Math.min(step, room);
  if (move <= 0.01) return null;
  return {
    kind: 'fly',
    position: camera.clone().addScaledVector(dir, move),
    target: target.clone().addScaledVector(dir, move),
  };
}

/** Whether a camera at `p` stands in a room: a room floor is the first thing under it, near. */
export function inRoom(root: THREE.Object3D, p: THREE.Vector3): boolean {
  const below = hits(root, p, new THREE.Vector3(0, -1, 0), EYE_M + 1.5)[0];
  return below !== undefined && roleOf(below.object) === 'roomFloor';
}
