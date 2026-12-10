import { ProjectSchema, type Project } from '@floorplan/plan-schema';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { buildHouse, type BuildRoofFn, type DoorCardInfo, twoFloorFixture } from '../src/index.js';
import { meshes, summarize } from './summary.js';

const house = () => buildHouse(twoFloorFixture());
const byName = (root: THREE.Object3D, name: string) => {
  const o = root.getObjectByName(name);
  if (!o) throw new Error(`missing ${name}`);
  return o;
};

/** First mesh hit by a ray, filtered by name prefix. */
function hits(root: THREE.Object3D, origin: THREE.Vector3, dir: THREE.Vector3, prefix: string) {
  const rc = new THREE.Raycaster(origin, dir.clone().normalize());
  return rc
    .intersectObject(root, true)
    .filter((h) => h.object.name.startsWith(prefix))
    .map((h) => h.object.name);
}

describe('buildHouse on the two-floor fixture', () => {
  it('fixture is a valid project', () => {
    expect(ProjectSchema.safeParse(twoFloorFixture()).success).toBe(true);
  });

  it('matches the golden node tree with bounding boxes', async () => {
    await expect(summarize(house())).toMatchFileSnapshot('golden/two-floor.txt');
  });

  it('has the section 4 hierarchy', () => {
    const h = house();
    expect(h.name).toBe('House');
    expect(h.children.map((c) => c.name)).toEqual(['Floor_0', 'Floor_1', 'Roof']);
    const f0 = byName(h, 'Floor_0');
    expect(f0.children.map((c) => c.name)).toEqual([
      'Structure_0',
      'Room_LivingRoom',
      'Room_Kitchen',
      'Room_Hall',
      'Stairs_0_1',
    ]);
    expect(byName(h, 'Structure_0').children.map((c) => c.name)).toContain('Slab_0');
    expect(byName(h, 'Room_Kitchen').children.map((c) => c.name)).toEqual([
      'Floor_Kitchen',
      'Window_Kitchen_01',
      'Door_Kitchen_01',
    ]);
    // Fixture roof is a gable: roof planes plus the vertical gable ends.
    expect(byName(h, 'Roof').children.map((c) => c.name)).toEqual(['Roof_Surface', 'Roof_Gables']);
    // The top floor's flat ceiling is replaced by the sloped ceiling under the roof.
    const top = byName(h, 'Structure_1').children.map((c) => c.name);
    expect(top).toContain('Ceiling_Roof_01');
    expect(top).not.toContain('Ceiling_1');
    expect(byName(h, 'Roof').userData.warnings).toEqual([]);
    // The stair is stored on both floors but built once.
    expect(meshes(h).filter((m) => m.userData.role === 'stairs')).toHaveLength(1);
  });

  it('names are unique, ASCII and card-safe', () => {
    const names: string[] = [];
    house().traverse((o) => names.push(o.name));
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) {
      expect(n).toMatch(/^[A-Za-z0-9_]+$/);
      expect(n).not.toMatch(/room|lvl\d{3}|_hole_|transparent_slab/);
    }
    expect(names).toContain('Room_BedRoom_02');
  });

  it('every node has an identity transform and every mesh one material', () => {
    house().traverse((o) => {
      expect(o.matrix.equals(new THREE.Matrix4())).toBe(true);
      const m = o as THREE.Mesh;
      if (m.isMesh) expect(Array.isArray(m.material)).toBe(false);
    });
  });

  it('stays low poly', () => {
    const tris = meshes(house()).reduce((n, m) => n + m.geometry.attributes.position!.count / 3, 0);
    expect(tris).toBeLessThan(3000);
  });

  it('walls are open at doors and windows, closed below sills and above lintels', () => {
    const h = house();
    const z = new THREE.Vector3(0, 0, -1);
    // Front door on the south wall, x 2.55..3.45.
    expect(hits(h, new THREE.Vector3(3, 1, 2), z, 'Wall_Ext_01')).toEqual([]);
    expect(hits(h, new THREE.Vector3(3, 2.5, 2), z, 'Wall_Ext')).toContain('Wall_Ext_01');
    expect(hits(h, new THREE.Vector3(1, 1, 2), z, 'Wall_Ext')).toContain('Wall_Ext_01');
    // Living room window on the west wall, plan y 3.4..4.6, sill 0.9, top 2.1.
    const x = new THREE.Vector3(1, 0, 0);
    expect(hits(h, new THREE.Vector3(-2, 1.5, -4), x, 'Wall_Ext_07')).toEqual([]);
    expect(hits(h, new THREE.Vector3(-2, 0.5, -4), x, 'Wall_Ext_07')).toEqual(['Wall_Ext_07']);
    expect(hits(h, new THREE.Vector3(-2, 2.5, -4), x, 'Wall_Ext_07')).toEqual(['Wall_Ext_07']);
    expect(hits(h, new THREE.Vector3(-2, 1.5, -4), x, 'Window')).toEqual(['Window_LivingRoom_01']);
  });

  it('closes the gable ends when seen from inside the top floor', () => {
    const gables = byName(house(), 'Roof_Gables') as THREE.Mesh;
    expect((gables.material as THREE.Material).side).toBe(THREE.DoubleSide);
  });

  it('builds no ceilings at all, sloped or flat, when ceilings are off', () => {
    const h = buildHouse(twoFloorFixture(), { ceilings: false });
    expect(meshes(h).filter((m) => m.userData.role === 'ceiling')).toEqual([]);
    expect(byName(h, 'Roof').children.length).toBeGreaterThan(0);
  });

  it('cuts the stairwell out of the upper slab and the lower ceiling only', () => {
    const h = house();
    const down = new THREE.Vector3(0, -1, 0);
    const overStairs = new THREE.Vector3(7.7, 10, -7.35);
    const elsewhere = new THREE.Vector3(3, 10, -4);
    expect(hits(h, overStairs, down, 'Slab_1')).toEqual([]);
    expect(hits(h, overStairs, down, 'Ceiling_0')).toEqual([]);
    // The upper ceiling keeps no stairwell hole. With a roof it is replaced by the sloped
    // ceiling, so check the flat one on a roofless build. Raycasts see front faces only, so a
    // solid plate reports its top face once.
    const roofless = buildHouse(twoFloorFixture(), { roof: false });
    expect(hits(roofless, overStairs, down, 'Ceiling_1')).toHaveLength(1);
    expect(hits(h, elsewhere, down, 'Slab_1')).toHaveLength(1);
    expect(hits(h, elsewhere, down, 'Ceiling_0')).toHaveLength(1);
  });

  it('builds the stairs as treads rising from floor 0 to floor 1, starting at polygon[0]', () => {
    const stairs = byName(house(), 'Stairs_0_1') as THREE.Mesh;
    const box = new THREE.Box3().setFromObject(stairs);
    expect(box.min.y).toBeCloseTo(0);
    expect(box.max.y).toBeCloseTo(2.8);
    const down = new THREE.Vector3(0, -1, 0);
    const topAt = (x: number) =>
      new THREE.Raycaster(new THREE.Vector3(x, 10, -7.35), down).intersectObject(stairs)[0]!.point
        .y;
    expect(topAt(6.25)).toBeCloseTo(2.8 / 14); // first tread, at polygon[0] (x 6.2)
    expect(topAt(9.15)).toBeCloseTo(2.8); // last tread
    expect(topAt(7.7)).toBeGreaterThan(topAt(7.0));
  });

  it('places openings in the room on the swing side (doors) or the room side (windows)', () => {
    const h = house();
    const parent = (n: string) => byName(h, n).parent!.name;
    expect(parent('Door_LivingRoom_01')).toBe('Room_LivingRoom');
    expect(byName(h, 'Door_Kitchen_01').userData.openingId).toBe('o-kitchen');
    expect(byName(h, 'Door_BedRoom_02_01').userData.openingId).toBe('o-bed2');
    expect(byName(h, 'Window_Hall_01').userData.openingId).toBe('o-w-hall');
    // A double door gives two leaves for one opening.
    expect(byName(h, 'Door_Hall_01').userData.openingId).toBe('o-hall');
    expect(byName(h, 'Door_Hall_02').userData.openingId).toBe('o-hall');
  });

  it('hangs ceiling lights just under the ceiling, also below an upper floor', () => {
    const h = house();
    const light = new THREE.Box3().setFromObject(byName(h, 'Light_LivingRoom_01'));
    const ceiling = new THREE.Box3().setFromObject(byName(h, 'Ceiling_0'));
    expect(light.max.y).toBeLessThan(ceiling.min.y);
    expect(ceiling.min.y - light.max.y).toBeLessThan(0.05);
  });

  it('keeps sensors saved before mounts as a box at 1.54 m, and wall devices on their wall', () => {
    const p = twoFloorFixture();
    const plan = p.floors[0]!.plan;
    const wall = plan.walls.find((w) => w.id === 'g-s1')!;
    plan.devices.push(
      { id: 'old', kind: 'sensor', position: { x: 3, y: 2 }, roomId: 'r-living', entityId: null },
      {
        id: 'new',
        kind: 'sensor',
        mount: 'ceiling',
        position: { x: 3, y: 3 },
        roomId: 'r-living',
        entityId: null,
      },
      // Stored point 20 m past the wall's end (a plan not saved by the editor).
      {
        id: 'far',
        kind: 'switch',
        position: { x: 20, y: wall.a.y },
        roomId: 'r-living',
        entityId: null,
        wallId: 'g-s1',
      },
    );
    expect(ProjectSchema.safeParse(p).success).toBe(true);
    const h = buildHouse(p);
    const boxOf = (id: string) => {
      const b = new THREE.Box3();
      h.traverse((o) => {
        if (o.userData.deviceId === id || o.userData.partOf === id) b.expandByObject(o);
      });
      return b;
    };
    const old = boxOf('old');
    expect(old.max.x - old.min.x).toBeCloseTo(0.08, 3);
    expect((old.min.y + old.max.y) / 2).toBeCloseTo(1.54, 3);
    const ceiling = new THREE.Box3().setFromObject(byName(h, 'Ceiling_0'));
    expect(ceiling.min.y - boxOf('new').max.y).toBeLessThan(0.05);
    // The switch stays within the wall's span.
    const far = boxOf('far');
    const [x0, x1] = [Math.min(wall.a.x, wall.b.x), Math.max(wall.a.x, wall.b.x)];
    expect(far.min.x).toBeGreaterThanOrEqual(x0);
    expect(far.max.x).toBeLessThanOrEqual(x1);
  });

  it('builds wall, ceiling and floor placeholders for every device kind', () => {
    const p = twoFloorFixture();
    const plan = p.floors[0]!.plan;
    const t = plan.walls.find((w) => w.id === 'g-w')!.thicknessM;
    plan.devices.push(
      {
        id: 'tv',
        kind: 'tv',
        position: { x: t / 2, y: 4 },
        roomId: 'r-living',
        entityId: null,
        wallId: 'g-w',
      },
      {
        id: 'tube',
        kind: 'light',
        variant: 'tube',
        position: { x: 3, y: 4 },
        roomId: 'r-living',
        entityId: null,
      },
      { id: 'fan', kind: 'fan', position: { x: 3, y: 2 }, roomId: 'r-living', entityId: null },
      {
        id: 'ac',
        kind: 'ac',
        mount: 'ceiling',
        position: { x: 3, y: 6 },
        roomId: 'r-living',
        entityId: null,
      },
      {
        id: 'sw',
        kind: 'switch',
        position: { x: 1, y: 0.4 },
        roomId: 'r-living',
        entityId: null,
        wallId: 'g-s1',
      },
      {
        id: 'tvf',
        kind: 'tv',
        mount: 'floor',
        position: { x: 8, y: 2 },
        roomId: 'r-kitchen',
        entityId: null,
      },
    );
    expect(ProjectSchema.safeParse(p).success).toBe(true);
    const h = buildHouse(p);
    /** The bound body (name, box) and the box of the whole fitting with its details. */
    const box = (id: string) => {
      let found: THREE.Object3D | undefined;
      const all = new THREE.Box3();
      h.traverse((o) => {
        if (o.userData.deviceId === id) found = o;
        if (o.userData.deviceId === id || o.userData.partOf === id) all.expandByObject(o);
      });
      if (!found) throw new Error(`no mesh for ${id}`);
      return { name: found.name, b: new THREE.Box3().setFromObject(found), all };
    };
    const ceiling = new THREE.Box3().setFromObject(byName(h, 'Ceiling_0'));

    // TV on the west wall: casing against the inner face, 1.2 m along the wall, centred at 1.3 m;
    // the bound screen is the front face.
    const tv = box('tv');
    expect(tv.name).toBe('TV_LivingRoom_01');
    expect(tv.all.min.x).toBeCloseTo(t / 2 + 0.002, 3);
    expect(tv.all.max.x - tv.all.min.x).toBeCloseTo(0.042, 3);
    expect(tv.all.max.z - tv.all.min.z).toBeCloseTo(1.2, 3);
    expect((tv.all.min.y + tv.all.max.y) / 2).toBeCloseTo(1.3, 3);
    expect(tv.b.max.x).toBeCloseTo(tv.all.max.x, 3);
    expect(byName(h, 'TV_LivingRoom_01_Frame').userData).toMatchObject({
      role: 'deviceDetail',
      partOf: 'tv',
    });

    // Tube light along the room's long side (plan y = world -z), its batten just under the ceiling.
    const tube = box('tube');
    expect(tube.all.max.z - tube.all.min.z).toBeCloseTo(1.2, 3);
    expect(ceiling.min.y - tube.all.max.y).toBeCloseTo(0.01, 3);
    expect(tube.b.max.y).toBeLessThan(tube.all.max.y);

    // Fan: four blades round the hub (the bound body) below the down rod, centred on the hub so
    // the card spins it in place.
    const fan = box('fan');
    expect(fan.name).toBe('Fan_LivingRoom_01');
    expect(fan.b.max.x - fan.b.min.x).toBeCloseTo(1.2, 3);
    expect(fan.b.max.z - fan.b.min.z).toBeCloseTo(1.2, 3);
    expect(ceiling.min.y - fan.b.max.y).toBeCloseTo(0.26, 3);
    expect(ceiling.min.y - fan.all.max.y).toBeCloseTo(0.01, 3);
    const rod = new THREE.Box3().setFromObject(byName(h, 'Fan_LivingRoom_01_Rod'));
    const hub = fan.b.getCenter(new THREE.Vector3());
    expect(rod.getCenter(new THREE.Vector3()).x).toBeCloseTo(hub.x, 3);
    expect(rod.getCenter(new THREE.Vector3()).z).toBeCloseTo(hub.z, 3);

    expect(box('ac').name).toBe('AC_LivingRoom_01');
    expect(box('ac').b.max.x - box('ac').b.min.x).toBeCloseTo(0.6, 3);

    // Switch on the south wall, on the room side (plan y > 0 = world z < 0).
    const sw = box('sw');
    expect(sw.all.max.z).toBeCloseTo(-(t / 2 + 0.002), 3);
    expect((sw.b.min.y + sw.b.max.y) / 2).toBeCloseTo(1.2, 3);

    // Floor TV: the set centred at 0.9 m (the screen sits 5 mm above centre, its chin is the
    // deeper bezel), on a stand that reaches the floor.
    const tvf = box('tvf');
    expect((tvf.b.min.y + tvf.b.max.y) / 2).toBeCloseTo(0.905, 3);
    expect(tvf.all.min.y).toBeCloseTo(0, 3);

    // Near the kitchen's north wall (plan y = 4) a floor TV turns its screen to the room, not the
    // wall: the screen is the set's south face (plan y smaller = world z larger).
    plan.devices.find((d) => d.id === 'tvf')!.position = { x: 8, y: 3.5 };
    const facing = buildHouse(p);
    const screen = new THREE.Box3().setFromObject(byName(facing, 'TV_Kitchen_01'));
    const frame = new THREE.Box3().setFromObject(byName(facing, 'TV_Kitchen_01_Frame'));
    expect(screen.min.z).toBeCloseTo(frame.max.z, 3);

    // An L-shaped room whose box centre (8, 2) lies outside it: a TV in the lower arm, 0.4 m from
    // the arm's north wall (plan y = 1.5), faces south into the arm, not north at that wall.
    const kitchen = plan.rooms.find((r) => r.id === 'r-kitchen')!;
    const l = [
      { x: 6, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 1.5 },
      { x: 7.5, y: 1.5 },
      { x: 7.5, y: 4 },
      { x: 6, y: 4 },
    ];
    kitchen.polygon = l;
    plan.devices.find((d) => d.id === 'tvf')!.position = { x: 9, y: 1.1 };
    const inL = buildHouse(p);
    const lScreen = new THREE.Box3().setFromObject(byName(inL, 'TV_Kitchen_01'));
    const lFrame = new THREE.Box3().setFromObject(byName(inL, 'TV_Kitchen_01_Frame'));
    expect(lScreen.min.z).toBeCloseTo(lFrame.max.z, 3);

    // A stored point left outside the wall (e.g. the wall was dragged into the room) still
    // builds on the room's face.
    plan.devices.find((d) => d.id === 'tv')!.position = { x: -0.4, y: 4 };
    const again = buildHouse(p);
    const moved = new THREE.Box3();
    again.traverse((o) => {
      if (o.userData.deviceId === 'tv' || o.userData.partOf === 'tv') moved.expandByObject(o);
    });
    expect(moved.min.x).toBeCloseTo(t / 2 + 0.002, 3);
  });

  it('passes the roof the outer wall face and keeps its warnings', () => {
    const buildRoof = vi.fn<BuildRoofFn>(() => ({
      roof: new THREE.Group(),
      warnings: [{ code: 'skeleton-failed', message: 'fell back to flat' }],
    }));
    const h = buildHouse(twoFloorFixture(), { buildRoof });
    const xs = buildRoof.mock.calls[0]![0].map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(-0.15);
    expect(Math.max(...xs)).toBeCloseTo(10.15);
    expect(byName(h, 'Roof').userData.warnings).toHaveLength(1);
  });

  it('gives openings to the smallest room when a loose room overlaps', () => {
    const p = twoFloorFixture();
    p.floors[0]!.plan.rooms.unshift({
      id: 'r-loose',
      label: 'Old ground',
      polygon: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 8 },
        { x: 0, y: 8 },
      ],
    });
    const h = buildHouse(p);
    expect(byName(h, 'Door_Kitchen_01').parent!.name).toBe('Room_Kitchen');
    expect(byName(h, 'Room_OldGround').children.map((c) => c.name)).toEqual(['Floor_OldGround']);
  });

  it('applies the floor offset', () => {
    const p: Project = twoFloorFixture();
    p.floors[1]!.offset = { x: 1, y: 2 };
    const box = new THREE.Box3().setFromObject(byName(buildHouse(p), 'Floor_BedRoom'));
    expect(box.min.x).toBeCloseTo(1);
    expect(box.max.z).toBeCloseTo(-2);
  });

  it('calls the roof builder with the top outline and swaps in its ceiling', () => {
    const roof = new THREE.Group();
    roof.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
    roof.children[0]!.name = 'Roof_01';
    roof.children[0]!.position.set(5, 6, -4); // a transform the builder left on: must be baked
    const ceiling = new THREE.Group();
    const c = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 1), new THREE.MeshStandardMaterial());
    c.name = 'Ceiling_Roof_01';
    ceiling.add(c);
    const buildRoof = vi.fn<BuildRoofFn>(() => ({ roof, ceiling }));
    const h = buildHouse(twoFloorFixture(), { buildRoof });
    const [outline, settings, top] = buildRoof.mock.calls[0]!;
    expect(top).toBeCloseTo(5.4);
    expect(settings.type).toBe('gable');
    expect(outline).toHaveLength(4);
    const r = byName(h, 'Roof_01');
    expect(r.position.equals(new THREE.Vector3())).toBe(true);
    expect(new THREE.Box3().setFromObject(r).getCenter(new THREE.Vector3()).y).toBeCloseTo(6);
    expect(byName(h, 'Structure_1').getObjectByName('Ceiling_1')).toBeUndefined();
    expect(byName(h, 'Ceiling_Roof_01').parent!.name).toBe('Structure_1');
  });

  it('keeps an empty Roof slot when the roof is off, and can drop ceilings', () => {
    const h = buildHouse(twoFloorFixture(), { roof: false, ceilings: false });
    expect(byName(h, 'Roof').children).toHaveLength(0);
    expect(h.getObjectByName('Ceiling_0')).toBeUndefined();
  });

  it('derives rooms from the wall graph when the plan has none', () => {
    const p = twoFloorFixture();
    p.floors[0]!.plan.rooms = [];
    p.floors[0]!.plan.devices = [];
    const f0 = byName(buildHouse(p), 'Floor_0');
    expect(f0.children.filter((c) => c.userData.role === 'room')).toHaveLength(3);
  });

  it('builds an empty project into an empty house with a roof slot', () => {
    const h = buildHouse({ ...twoFloorFixture(), floors: [] });
    expect(h.children.map((c) => c.name)).toEqual(['Roof']);
  });
});

describe('door leaves and floor3d-card pivots', () => {
  /** Mimics the card: pivot from the bbox + side, rotate the free end by +-90 deg about +Y. */
  function cardSwing(mesh: THREE.Mesh) {
    const card = mesh.userData.card as DoorCardInfo;
    const box = new THREE.Box3().setFromObject(mesh);
    const mid = box.getCenter(new THREE.Vector3());
    const along = card.axis === 'x' ? 'x' : 'z';
    const pivot = mid.clone().setY(box.min.y);
    pivot[along] = card.side === 'left' ? box.min[along] : box.max[along];
    const free = mid.clone().setY(box.min.y);
    free[along] = card.side === 'left' ? box.max[along] : box.min[along];
    const angle = ((card.direction === 'outer' ? 1 : -1) * card.degrees * Math.PI) / 180;
    const open = free
      .clone()
      .sub(pivot)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), angle)
      .add(pivot);
    return { card, pivot, open };
  }

  const doors = () => meshes(house()).filter((m) => m.userData.role === 'door');

  it('pivot the card computes is the hinge we built', () => {
    for (const d of doors()) {
      const { card, pivot } = cardSwing(d);
      expect(pivot.distanceTo(new THREE.Vector3(...card.hinge))).toBeLessThan(1e-6);
    }
  });

  it('every door opens into the room it belongs to', () => {
    for (const d of doors()) {
      const { open } = cardSwing(d);
      const floor = d.parent!.children.find((c) => c.userData.role === 'roomFloor') as THREE.Mesh;
      const box = new THREE.Box3().setFromObject(floor);
      expect(box.containsPoint(open.clone().setY(box.min.y)), d.name).toBe(true);
    }
  });

  it('front door: hinge at the start of the opening, left side, outer', () => {
    const d = byName(house(), 'Door_LivingRoom_01') as THREE.Mesh;
    const card = d.userData.card as DoorCardInfo;
    expect(card).toMatchObject({ doortype: 'swing', side: 'left', direction: 'outer', axis: 'x' });
    expect(card.hinge[0]).toBeCloseTo(2.555);
    expect(card.hinge[1]).toBeCloseTo(0);
    expect(card.hinge[2]).toBeCloseTo(0);
    const box = new THREE.Box3().setFromObject(d);
    expect(box.max.z - box.min.z).toBeCloseTo(0.04);
  });

  it('upper floor door hinge sits at floor 1 elevation', () => {
    const card = byName(house(), 'Door_BedRoom_01').userData.card as DoorCardInfo;
    expect(card.hinge[1]).toBeCloseTo(2.8);
    expect(card.axis).toBe('z');
  });
});
