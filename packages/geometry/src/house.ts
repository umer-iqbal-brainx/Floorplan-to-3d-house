import type { Floor, OpenAreaKind, Point, Project, Wall } from '@floorplan/plan-schema';
import * as THREE from 'three';
import { createMaterials, type HouseMaterials } from './materials.js';
import { deviceParts, deviceSpec, DEVICE_PREFIX, type DevicePart } from './devices.js';
import { TriangleSoup, makeGroup, makeMesh } from './mesh.js';
import { labelToken, NameRegistry } from './names.js';
import { doorLeaves, hasLeaf, swingNormal, windowPane } from './openings.js';
import { floorOutline } from './outline.js';
import { add, leftNormal, offsetPolygon, pointInPolygon, scale, signedArea } from './polygon.js';
import { disposeObject } from './dispose.js';
import { buildRoof } from './roof/index.js';
import type { BuildRoofFn } from './roofStub.js';
import { findRoomPolygons } from './rooms.js';
import { stairSoup } from './stairs.js';
import {
  alongWall,
  computeFootprints,
  openingSpans,
  wallSoup,
  type WallFootprint,
} from './walls.js';

export interface BuildHouseOptions {
  /** Ceilings per floor, including the sloped ceiling under a hip or gable roof (default true). floor3d-card exports may want them off. */
  ceilings?: boolean;
  /** Build the roof into the `Roof` slot (default true). The empty slot is always there. */
  roof?: boolean;
  /** Roof builder; defaults to `buildRoof` (flat, hip or gable on any outline). */
  buildRoof?: BuildRoofFn;
  /** Endpoints closer than this are one junction, metres (default 0.001). */
  epsM?: number;
}

export const SLAB_THICKNESS_M = 0.15;
export const CEILING_THICKNESS_M = 0.02;
/** Room floor surfaces float this far above the slab top so they never z-fight with it. */
export const ROOM_FLOOR_LIFT_M = 0.005;
/** Open area surfaces are thin slabs this deep, so they read from below and at the edge too. */
export const OPEN_AREA_DEPTH_M = 0.08;
/**
 * Open area surfaces sit this far above the floor level: between the slab top and the room
 * floors, so an area overlapping either never z-fights with it.
 */
export const OPEN_AREA_LIFT_M = ROOM_FLOOR_LIFT_M / 2;
/** Porch cover slab thickness; its top is level with the storey's ceiling top. */
export const PORCH_COVER_THICKNESS_M = 0.12;
/** Square porch post side, and how far it sits in from the porch corner. */
export const PORCH_POST_M = 0.12;
/** Under an open sky, ceiling fittings (a garden light) sit on a pole this tall. */
export const OUTDOOR_POLE_M = 2.4;
/** Upper slabs and ceilings stop this far inside the outer wall face (hidden, no z-fighting). */
const INSET_M = 0.01;

interface RoomSlot {
  group: THREE.Group;
  token: string;
  polygon: Point[];
  /** Underside of what is overhead: the ceiling, a porch cover, or a pole top under the sky. */
  ceilBottom: number;
  /** Open to the sky: ceiling fittings stand on a pole. */
  openSky: boolean;
}

interface StairJob {
  stair: Floor['plan']['stairs'][number];
  offset: Point;
}

/**
 * Plan JSON -> Three.js scene, the hierarchy of docs/plan.md section 4:
 *
 * House > Floor_N > Structure_N (walls, Slab_N, Ceiling_N), Room_X (Floor_X, doors, windows,
 * devices), Stairs_A_B; House > Roof. Under a hip or gable roof the top floor has a sloped
 * Ceiling_Roof_NN in place of its flat Ceiling_N.
 *
 * Every mesh has an identity transform with world-space vertices (floor3d-card rule 1) and one
 * material. Node names are unique across the house. Plan coordinates are per floor; the floor's
 * `offset` moves them into the floor-0 frame, then plan (x, y) -> world (x, elevation, -y).
 */
export function buildHouse(project: Project, opts: BuildHouseOptions = {}): THREE.Group {
  const eps = opts.epsM ?? 1e-3;
  const names = new NameRegistry();
  const mats = createMaterials();
  const house = makeGroup(names.unique('House'), 'house', { projectId: project.id });
  const floors = [...project.floors].sort((a, b) => a.index - b.index);
  const byId = new Map(floors.map((f) => [f.id, f]));

  // Stairs are built once (they may be stored on both floors), on the lower floor, and cut a
  // hole in the upper slab and in the lower ceiling.
  const stairs = new Map<string, StairJob>();
  const slabHoles = new Map<string, Point[][]>();
  const ceilingHoles = new Map<string, Point[][]>();
  for (const f of floors) {
    for (const s of f.plan.stairs) {
      if (stairs.has(s.id)) continue;
      const from = byId.get(s.fromFloorId);
      const to = byId.get(s.toFloorId);
      if (!from || !to) continue;
      stairs.set(s.id, { stair: s, offset: f.offset });
      const [lower, upper] = from.elevationM <= to.elevationM ? [from, to] : [to, from];
      const poly = s.polygon.map((p) => add(p, f.offset));
      pushTo(slabHoles, upper.id, poly);
      pushTo(ceilingHoles, lower.id, poly);
    }
  }

  const outlines = new Map<string, Point[] | null>();
  const floorGroups = new Map<string, THREE.Group>();
  floors.forEach((floor, i) => {
    const walls = floor.plan.walls.map((w) => offsetWall(w, floor.offset));
    const outline = floorOutline(walls, eps);
    // The roof sits on the outer face of the walls, not on their centrelines.
    outlines.set(floor.id, outline && offsetPolygon(outline, exteriorHalf(walls)));
    const above = floors[i + 1];
    const group = buildFloor(floor, walls, outline, i === 0, above, {
      names,
      mats,
      eps,
      ceilings: opts.ceilings ?? true,
      slabHoles: slabHoles.get(floor.id) ?? [],
      ceilingHoles: ceilingHoles.get(floor.id) ?? [],
    });
    for (const job of stairs.values()) {
      const from = byId.get(job.stair.fromFloorId)!;
      const to = byId.get(job.stair.toFloorId)!;
      const lower = from.elevationM <= to.elevationM ? from : to;
      if (lower.id !== floor.id) continue;
      const soup = stairSoup(job.stair, job.offset, from.elevationM, to.elevationM);
      group.add(
        makeMesh(names.unique(`Stairs_${from.index}_${to.index}`), 'stairs', soup, mats.stairs, {
          stairId: job.stair.id,
        }),
      );
    }
    house.add(group);
    floorGroups.set(floor.id, group);
  });

  const roofSlot = makeGroup(names.unique('Roof'), 'roof');
  house.add(roofSlot);
  const top = floors[floors.length - 1];
  const topOutline = top ? outlines.get(top.id) : null;
  if ((opts.roof ?? true) && top && topOutline) {
    const built = (opts.buildRoof ?? buildRoof)(
      topOutline,
      project.roof,
      top.elevationM + top.heightM,
    );
    adopt(built.roof, roofSlot, names, 'roof');
    roofSlot.userData.warnings = built.warnings ?? [];
    if (built.ceiling && !(opts.ceilings ?? true)) {
      // Ceilings are off (e.g. a floor3d-card export): drop the sloped one too.
      disposeObject(built.ceiling);
    } else if (built.ceiling) {
      const structure = floorGroups
        .get(top.id)
        ?.children.find((c) => c.userData.role === 'structure');
      if (structure) {
        for (const c of [...structure.children]) {
          if (c.userData.role === 'ceiling') structure.remove(c);
        }
        adopt(built.ceiling, structure as THREE.Group, names, 'ceiling');
      }
    }
  }
  house.updateMatrixWorld(true);
  return house;
}

interface FloorCtx {
  names: NameRegistry;
  mats: HouseMaterials;
  eps: number;
  ceilings: boolean;
  slabHoles: Point[][];
  ceilingHoles: Point[][];
}

function buildFloor(
  floor: Floor,
  walls: Wall[],
  outline: Point[] | null,
  isLowest: boolean,
  above: Floor | undefined,
  ctx: FloorCtx,
): THREE.Group {
  const { names, mats } = ctx;
  const elev = floor.elevationM;
  // The ceiling drops under the next floor's slab when that floor starts at our wall top.
  const wallTop = elev + floor.heightM;
  const ceilTop = above ? Math.min(wallTop, above.elevationM - SLAB_THICKNESS_M) : wallTop;
  const ceilBottom = ceilTop - CEILING_THICKNESS_M;
  const group = makeGroup(names.unique(`Floor_${floor.index}`), 'floor', {
    floorId: floor.id,
    index: floor.index,
  });
  const structure = makeGroup(names.unique(`Structure_${floor.index}`), 'structure');
  group.add(structure);

  // Walls: one mesh each, never split per room.
  const fps = computeFootprints(walls, ctx.eps);
  const spansByWall = new Map<string, ReturnType<typeof openingSpans>>();
  for (const w of walls) {
    const fp = fps.get(w.id);
    if (!fp) continue;
    const own = floor.plan.openings.filter((o) => o.wallId === w.id);
    const spans = openingSpans(fp, own, floor.heightM);
    spansByWall.set(w.id, spans);
    const soup = wallSoup(fp, spans, elev, floor.heightM);
    const name = names.next(w.exterior ? 'Wall_Ext' : 'Wall_Int');
    const mat = w.exterior ? mats.wallExterior : mats.wallInterior;
    structure.add(makeMesh(name, 'wall', soup, mat, { wallId: w.id, exterior: w.exterior }));
  }

  // Slab and ceiling from the outline.
  const half = exteriorHalf(walls);
  if (outline) {
    const slabPoly = offsetPolygon(outline, isLowest ? half : half - INSET_M);
    const inner = offsetPolygon(outline, half - INSET_M);
    const slab = new TriangleSoup();
    slab.prism(slabPoly, elev - SLAB_THICKNESS_M, elev, holesInside(ctx.slabHoles, slabPoly));
    structure.add(makeMesh(names.unique(`Slab_${floor.index}`), 'slab', slab, mats.slab));
    if (ctx.ceilings) {
      const ceiling = new TriangleSoup();
      ceiling.prism(
        inner,
        ceilTop - CEILING_THICKNESS_M,
        ceilTop,
        holesInside(ctx.ceilingHoles, inner),
      );
      structure.add(
        makeMesh(names.unique(`Ceiling_${floor.index}`), 'ceiling', ceiling, mats.ceiling),
      );
    }
  }

  // Rooms: from the plan (labels), else from the wall graph. Open areas (garden, open space,
  // porch) are rooms too, so devices and Home Assistant areas work the same way.
  const planRooms = floor.plan.rooms.map((r) => ({
    id: r.id,
    label: r.label,
    polygon: r.polygon.map((p) => add(p, floor.offset)),
    openKind: r.openKind,
    covered: r.covered === true,
  }));
  const walled = planRooms.filter((r) => !r.openKind);
  const rooms =
    walled.length > 0
      ? planRooms
      : [
          ...findRoomPolygons(walls).map((polygon, i) => ({
            id: null,
            label: `Area ${i + 1}`,
            polygon,
            openKind: undefined,
            covered: false,
          })),
          ...planRooms,
        ];
  const slots: RoomSlot[] = [];
  const slotById = new Map<string, RoomSlot>();
  rooms.forEach((r, i) => {
    const token = labelToken(r.label, `Area${i + 1}`);
    const name = names.unique(`Room_${token}`);
    const coverBottom = ceilTop - PORCH_COVER_THICKNESS_M;
    const openSky = r.openKind !== undefined && !r.covered;
    const slot: RoomSlot = {
      group: makeGroup(name, 'room', {
        roomId: r.id,
        label: r.label,
        floorId: floor.id,
        ...(r.openKind ? { openKind: r.openKind, covered: r.covered } : {}),
      }),
      token: name.slice('Room_'.length),
      polygon: r.polygon,
      ceilBottom: !r.openKind ? ceilBottom : openSky ? elev + OUTDOOR_POLE_M : coverBottom,
      openSky,
    };
    const holes = holesInside(ctx.slabHoles, r.polygon);
    const surface = new TriangleSoup();
    if (r.openKind) {
      surface.prism(r.polygon, elev - OPEN_AREA_DEPTH_M, elev + OPEN_AREA_LIFT_M, holes);
    } else {
      surface.cap(r.polygon, elev + ROOM_FLOOR_LIFT_M, true, holes);
    }
    slot.group.add(
      makeMesh(
        names.unique(`Floor_${slot.token}`),
        'roomFloor',
        surface,
        r.openKind ? areaMaterial(mats, r.openKind) : mats.roomFloor,
        { roomId: r.id },
      ),
    );
    if (r.openKind && r.covered) {
      // The cover hides the porch from floor3d-card's top-down camera like a ceiling does, so
      // it follows the `ceilings` option. The posts always stay.
      if (ctx.ceilings) {
        const cover = new TriangleSoup();
        cover.prism(r.polygon, coverBottom, ceilTop);
        slot.group.add(
          makeMesh(names.unique(`Cover_${slot.token}`), 'porchCover', cover, mats.porchCover, {
            roomId: r.id,
          }),
        );
      }
      for (const post of porchPosts(r.polygon, walls)) {
        const soup = new TriangleSoup();
        soup.prism(post, elev + ROOM_FLOOR_LIFT_M, coverBottom);
        slot.group.add(
          makeMesh(names.next(`Post_${slot.token}`), 'porchPost', soup, mats.porchPost, {
            roomId: r.id,
          }),
        );
      }
    }
    group.add(slot.group);
    slots.push(slot);
    if (r.id) slotById.set(r.id, slot);
  });

  let unassigned: THREE.Group | null = null;
  const fallback = (): RoomSlot => {
    if (!unassigned) {
      unassigned = makeGroup(names.unique(`Openings_${floor.index}`), 'openings');
      group.add(unassigned);
    }
    return {
      group: unassigned,
      token: `Floor${floor.index}`,
      polygon: [],
      ceilBottom,
      openSky: false,
    };
  };
  // The editor may keep "loose" rooms the walls no longer enclose, so rooms can overlap; the
  // smallest room containing the point is the most specific one.
  const roomAt = (p: Point) =>
    slots
      .filter((s) => pointInPolygon(p, s.polygon))
      .sort((a, b) => Math.abs(signedArea(a.polygon)) - Math.abs(signedArea(b.polygon)))[0];

  // Openings: doors go to the room on their swing side, windows to whichever side is a room.
  for (const w of walls) {
    const fp = fps.get(w.id);
    if (!fp) continue;
    for (const span of spansByWall.get(w.id) ?? []) {
      const o = span.opening;
      if (o.kind === 'opening') continue;
      const n = hasLeaf(o.kind) ? swingNormal(fp, o.swing) : leftNormal(fp.dir);
      const slot = sideRoom(fp, (span.u0 + span.u1) / 2, n, roomAt) ?? fallback();
      if (hasLeaf(o.kind)) {
        for (const leaf of doorLeaves(fp, span, elev)) {
          slot.group.add(
            makeMesh(names.next(`Door_${slot.token}`), 'door', leaf.soup, mats.door, {
              openingId: o.id,
              kind: o.kind,
              card: leaf.card,
            }),
          );
        }
      } else {
        slot.group.add(
          makeMesh(
            names.next(`Window_${slot.token}`),
            'window',
            windowPane(fp, span, elev),
            mats.glass,
            {
              openingId: o.id,
              kind: o.kind,
            },
          ),
        );
      }
    }
  }

  // Device placeholders the card can bind to (door devices bind to the door leaf instead).
  const wallById = new Map(walls.map((w) => [w.id, w]));
  for (const d of floor.plan.devices) {
    if (d.kind === 'door') continue;
    const slot = slotById.get(d.roomId) ?? fallback();
    const parts = deviceParts(d, {
      elev,
      ceilBottom: slot.ceilBottom,
      offset: floor.offset,
      walls: wallById,
      roomPolygon: slot.polygon,
    });
    const name = names.next(`${DEVICE_PREFIX[d.kind]}_${slot.token}`);
    slot.group.add(
      makeMesh(name, 'device', parts.body.soup, mats.devices[parts.body.finish], {
        deviceId: d.id,
        kind: d.kind,
        entityId: d.entityId,
      }),
    );
    // Under an open sky a ceiling fitting stands on a pole (a garden light).
    const pole =
      slot.openSky && deviceSpec(d).at === 'ceiling' ? poleUnder(parts.body.soup, elev) : null;
    // Inert details (canopy, bezel, stand...): new sibling nodes, never bound by the card.
    for (const part of pole ? [...parts.details, pole] : parts.details) {
      slot.group.add(
        makeMesh(
          names.unique(`${name}_${part.name}`),
          'deviceDetail',
          part.soup,
          mats.devices[part.finish],
          { partOf: d.id },
        ),
      );
    }
  }
  return group;
}

function areaMaterial(mats: HouseMaterials, kind: OpenAreaKind): THREE.MeshStandardMaterial {
  switch (kind) {
    case 'garden':
      return mats.garden;
    case 'open_space':
      return mats.paving;
    case 'porch':
      return mats.porchFloor;
  }
}

/**
 * Post footprints for a covered porch: one square post just inside each convex corner, except
 * corners that rest on a wall (the wall carries the cover there).
 */
export function porchPosts(polygon: readonly Point[], walls: readonly Wall[]): Point[][] {
  const poly = signedArea(polygon) < 0 ? [...polygon].reverse() : [...polygon];
  const n = poly.length;
  const posts: Point[][] = [];
  const half = PORCH_POST_M / 2;
  for (let i = 0; i < n; i++) {
    const prev = poly[(i - 1 + n) % n]!;
    const p = poly[i]!;
    const next = poly[(i + 1) % n]!;
    const turn = (p.x - prev.x) * (next.y - p.y) - (p.y - prev.y) * (next.x - p.x);
    if (turn <= 1e-9) continue; // reflex or straight: no post
    if (walls.some((w) => segmentDistance(p, w.a, w.b) <= w.thicknessM / 2 + 0.25)) continue;
    const a = unit({ x: prev.x - p.x, y: prev.y - p.y });
    const b = unit({ x: next.x - p.x, y: next.y - p.y });
    const c = add(p, add(scale(a, PORCH_POST_M), scale(b, PORCH_POST_M)));
    posts.push([
      { x: c.x - half, y: c.y - half },
      { x: c.x + half, y: c.y - half },
      { x: c.x + half, y: c.y + half },
      { x: c.x - half, y: c.y + half },
    ]);
  }
  return posts;
}

function unit(v: Point): Point {
  const l = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / l, y: v.y / l };
}

function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/** A thin pole from the ground up to the bottom of a device body. */
function poleUnder(body: TriangleSoup, elev: number): DevicePart & { name: string } {
  const g = body.toGeometry();
  const box = g.boundingBox!;
  g.dispose();
  const cx = (box.min.x + box.max.x) / 2;
  const cy = -(box.min.z + box.max.z) / 2;
  const r = 0.03;
  const soup = new TriangleSoup();
  soup.prism(
    [
      { x: cx - r, y: cy - r },
      { x: cx + r, y: cy - r },
      { x: cx + r, y: cy + r },
      { x: cx - r, y: cy + r },
    ],
    elev + ROOM_FLOOR_LIFT_M,
    box.min.y,
  );
  return { name: 'Pole', soup, finish: 'casing' };
}

/** The room just beside the wall in direction n, else on the other side. */
function sideRoom(
  fp: WallFootprint,
  u: number,
  n: Point,
  roomAt: (p: Point) => RoomSlot | undefined,
): RoomSlot | undefined {
  const c = alongWall(fp, u);
  const d = fp.wall.thicknessM / 2 + 0.25;
  return roomAt(add(c, scale(n, d))) ?? roomAt(add(c, scale(n, -d)));
}

/** Holes must sit fully inside the polygon to triangulate; others are skipped. */
function holesInside(holes: readonly Point[][], poly: readonly Point[]): Point[][] {
  return holes.filter((h) => h.every((p) => pointInPolygon(p, poly)));
}

/** Half the exterior wall thickness (largest, at least 5 cm): centreline to outer face. */
function exteriorHalf(walls: readonly Wall[]): number {
  const ext = walls.filter((w) => w.exterior);
  return Math.max(0.05, ...(ext.length ? ext : walls).map((w) => w.thicknessM / 2));
}

function offsetWall(w: Wall, o: Point): Wall {
  return { ...w, a: add(w.a, o), b: add(w.b, o) };
}

function pushTo(map: Map<string, Point[][]>, key: string, poly: Point[]) {
  const list = map.get(key) ?? [];
  list.push(poly);
  map.set(key, list);
}

/** Moves a builder's meshes under `target`, giving them unique names and a role. */
function adopt(src: THREE.Object3D, target: THREE.Group, names: NameRegistry, role: string) {
  src.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  src.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  for (const m of meshes) {
    // Bake any transform the builder left, so the identity-transform rule holds.
    m.geometry.applyMatrix4(m.matrixWorld);
    m.position.set(0, 0, 0);
    m.quaternion.identity();
    m.scale.set(1, 1, 1);
    m.name = names.unique(m.name || (role === 'roof' ? 'Roof' : 'Ceiling_Roof'));
    m.userData = { ...m.userData, role };
    target.add(m);
  }
}
