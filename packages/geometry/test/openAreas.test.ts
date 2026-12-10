import { ProjectSchema } from '@floorplan/plan-schema';
import { validateBytes } from 'gltf-validator';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import {
  buildHouse,
  exportGlb,
  levelPrefix,
  openAreasFixture,
  OUTDOOR_POLE_M,
  porchPosts,
  PORCH_COVER_THICKNESS_M,
  twoFloorFixture,
} from '../src/index.js';
import { meshes, summarize } from './summary.js';

const byName = (root: THREE.Object3D, name: string) => {
  const o = root.getObjectByName(name);
  if (!o) throw new Error(`missing ${name}`);
  return o;
};
const box = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);

function loadGlb(glb: ArrayBuffer): Promise<THREE.Group> {
  return new Promise((resolve, reject) => {
    new GLTFLoader().parse(glb, '', (gltf) => resolve(gltf.scene), reject);
  });
}

describe('open areas in 3D', () => {
  it('fixture is a valid project', () => {
    expect(ProjectSchema.safeParse(openAreasFixture()).success).toBe(true);
  });

  it('matches the golden node tree with bounding boxes', async () => {
    await expect(summarize(buildHouse(openAreasFixture()))).toMatchFileSnapshot(
      'golden/open-areas.txt',
    );
  });

  it('builds a room group per area with a surface in its own material', () => {
    const h = buildHouse(openAreasFixture());
    const f0 = byName(h, 'Floor_0');
    const groups = f0.children.filter((c) => c.userData.openKind);
    expect(groups.map((g) => [g.name, g.userData.openKind])).toEqual([
      ['Room_Porch', 'porch'],
      ['Room_Garden', 'garden'],
      ['Room_OpenSpace', 'open_space'],
    ]);
    const mat = (n: string) => ((byName(h, n) as THREE.Mesh).material as THREE.Material).name;
    expect(mat('Floor_Garden')).toBe('Garden');
    expect(mat('Floor_OpenSpace')).toBe('Paving');
    expect(mat('Floor_Porch')).toBe('PorchFloor');
    // Surfaces are thin slabs with their top between the slab top and the room floors.
    const g = box(byName(h, 'Floor_Garden'));
    expect(g.max.y).toBeCloseTo(0.0025, 6);
    expect(g.max.y).toBeLessThan(box(byName(h, 'Floor_Kitchen')).max.y);
    expect(g.min.y).toBeLessThan(0);
    // Open areas have no ceiling: only walled rooms are under Ceiling_0.
    expect(f0.getObjectByName('Cover_Garden')).toBeUndefined();
  });

  it('covers the porch at storey height on posts away from the wall', () => {
    const h = buildHouse(openAreasFixture());
    const porch = byName(h, 'Room_Porch');
    const cover = box(byName(porch, 'Cover_Porch'));
    // Floor 1 starts at 2.8, so the cover top drops under its 0.15 m slab, like Ceiling_0.
    expect(cover.max.y).toBeCloseTo(2.65, 6);
    expect(cover.max.y - cover.min.y).toBeCloseTo(PORCH_COVER_THICKNESS_M, 6);
    const posts = porch.children.filter((c) => c.userData.role === 'porchPost');
    // The two corners on the south wall rest on it; the two front corners get posts.
    expect(posts.map((p) => p.name)).toEqual(['Post_Porch_01', 'Post_Porch_02']);
    for (const p of posts) {
      const b = box(p);
      expect(b.max.y).toBeCloseTo(cover.min.y, 6);
      expect(b.max.z).toBeGreaterThan(1.7); // plan y -2 is world z 2
    }
    // The porch light hangs under the cover.
    const light = box(byName(porch, 'Light_Porch_01'));
    expect(light.max.y).toBeLessThan(cover.min.y);
    expect(light.max.y).toBeGreaterThan(cover.min.y - 0.1);
  });

  it('stands ceiling fittings under an open sky on a pole', () => {
    const h = buildHouse(openAreasFixture());
    const light = box(byName(h, 'Light_Garden_01'));
    expect(light.max.y).toBeLessThan(OUTDOOR_POLE_M);
    expect(light.max.y).toBeGreaterThan(OUTDOOR_POLE_M - 0.1);
    const pole = box(byName(h, 'Light_Garden_01_Pole'));
    expect(pole.min.y).toBeCloseTo(0.005, 6);
    expect(pole.max.y).toBeCloseTo(light.min.y, 6);
    expect(byName(h, 'Sensor_OpenSpace_01_Pole').userData.role).toBe('deviceDetail');
    // A covered porch light has no pole.
    expect(h.getObjectByName('Light_Porch_01_Pole')).toBeUndefined();
  });

  it('leaves the plain fixture unchanged (no open areas, no new nodes)', () => {
    const names: string[] = [];
    buildHouse(twoFloorFixture()).traverse((o) => names.push(o.name));
    expect(names.some((n) => /Cover_|Post_|_Pole/.test(n))).toBe(false);
  });

  it('places posts only at convex corners off the walls', () => {
    const L = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 2 },
      { x: 2, y: 2 },
      { x: 2, y: 4 },
      { x: 0, y: 4 },
    ];
    expect(porchPosts(L, [])).toHaveLength(5); // the reflex corner (2, 2) has none
    expect(porchPosts([...L].reverse(), [])).toHaveLength(5);
    const wall = {
      id: 'w',
      a: { x: 0, y: 0 },
      b: { x: 0, y: 4 },
      thicknessM: 0.2,
      exterior: true,
      source: 'user' as const,
    };
    expect(porchPosts(L, [wall])).toHaveLength(3);
  });
});

describe('open areas in the Home Assistant GLB', () => {
  const HA = { roof: false, ceilings: false, levels: true } as const;

  it('keeps surfaces, posts and devices, leaves the cover out, and validates', async () => {
    const glb = await exportGlb(openAreasFixture(), HA);
    const report = await validateBytes(new Uint8Array(glb), { maxIssues: 50 });
    expect(report.issues.numErrors).toBe(0);
    expect(report.issues.numWarnings).toBe(0);
    const scene = await loadGlb(glb);
    const names: string[] = [];
    scene.traverse((o) => names.push(o.name));
    const p = levelPrefix(0);
    for (const n of [
      'Room_Porch',
      'Floor_Porch',
      'Post_Porch_01',
      'Light_Porch_01',
      'Floor_Garden',
      'Light_Garden_01',
      'Light_Garden_01_Pole',
      'Floor_OpenSpace',
      'Sensor_OpenSpace_01',
    ]) {
      expect(names).toContain(p + n);
    }
    // The cover would hide the porch from the card's top-down camera.
    expect(names.some((n) => n.includes('Cover_'))).toBe(false);
  });

  it('keeps the cover in a plain export', async () => {
    const scene = await loadGlb(await exportGlb(openAreasFixture()));
    expect(scene.getObjectByName('Cover_Porch')).toBeDefined();
    expect(meshes(scene).every((m) => m.name.length > 0)).toBe(true);
  });
});
