import type { Project } from '@floorplan/plan-schema';
import { validateBytes } from 'gltf-validator';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { describe, expect, it } from 'vitest';
import {
  buildHouse,
  exportGlb,
  exportGlbWithStats,
  exportObj,
  glbStats,
  readGlbJson,
  formatBytes,
  twoFloorFixture,
  GLB_SCENE_NAME,
  type ExportOptions,
} from '../src/index.js';
import { meshes, summarize } from './summary.js';

function loadGlb(glb: ArrayBuffer): Promise<THREE.Group> {
  return new Promise((resolve, reject) => {
    new GLTFLoader().parse(glb, '', (gltf) => resolve(gltf.scene), reject);
  });
}

/** The `House` node under the loaded glTF scene. */
async function roundTrip(project: Project, opts: ExportOptions = {}) {
  const scene = await loadGlb(await exportGlb(project, opts));
  expect(scene.name).toBe(GLB_SCENE_NAME);
  expect(scene.children).toHaveLength(1);
  return scene.children[0]!;
}

function tree(o: THREE.Object3D): unknown {
  return { name: o.name, children: o.children.map(tree) };
}

/** A small one-floor project with a hip roof, unlike the gable fixture. */
function oneRoom(): Project {
  const fx = twoFloorFixture();
  return { ...fx, roof: { type: 'hip', pitchDeg: 25, overhangM: 0.3 }, floors: [fx.floors[0]!] };
}

describe('exportGlb', () => {
  it.each<[string, ExportOptions]>([
    ['default', {}],
    ['no roof, no ceilings (floor3d-card)', { roof: false, ceilings: false }],
    ['unwelded', { weld: false }],
  ])('passes the Khronos glTF validator with zero errors (%s)', async (_label, opts) => {
    const glb = await exportGlb(twoFloorFixture(), opts);
    const report = await validateBytes(new Uint8Array(glb), { maxIssues: 50 });
    const bad = report.issues.messages.filter((m) => m.severity <= 1);
    expect(bad, JSON.stringify(bad, null, 2)).toEqual([]);
    expect(report.issues.numErrors).toBe(0);
    expect(report.issues.numWarnings).toBe(0);
  });

  it('validates a single-floor hip-roof project too', async () => {
    const glb = await exportGlb(oneRoom());
    const report = await validateBytes(new Uint8Array(glb));
    expect(report.issues.numErrors).toBe(0);
  });

  it('round-trips through GLTFLoader with the buildHouse names, hierarchy and boxes', async () => {
    const loaded = await roundTrip(twoFloorFixture());
    const built = buildHouse(twoFloorFixture());
    expect(tree(loaded)).toEqual(tree(built));
    // Same golden format as house.test.ts: names, nesting and bounding boxes to the millimetre.
    expect(summarize(loaded)).toBe(summarize(built));
  });

  it('round-trips with roof and ceilings left out', async () => {
    const opts = { roof: false, ceilings: false };
    const loaded = await roundTrip(twoFloorFixture(), opts);
    expect(summarize(loaded)).toBe(summarize(buildHouse(twoFloorFixture(), opts)));
    expect(loaded.getObjectByName('Roof')?.children).toEqual([]);
    const names: string[] = [];
    loaded.traverse((o) => names.push(o.name));
    expect(names.some((n) => n.startsWith('Ceiling'))).toBe(false);
    expect(names).toContain('Slab_1');
  });

  it('keeps identity transforms on every node (floor3d-card rule 1)', async () => {
    const loaded = await roundTrip(twoFloorFixture());
    const id = new THREE.Matrix4();
    loaded.traverse((o) => {
      o.updateMatrix();
      expect(o.matrix.equals(id), o.name).toBe(true);
    });
  });

  it('writes one primitive per mesh, no lights, cameras, textures or extensions', async () => {
    const json = readGlbJson(await exportGlb(twoFloorFixture())) as Record<string, unknown[]>;
    for (const key of ['cameras', 'textures', 'images', 'samplers', 'animations', 'skins']) {
      expect(json[key], key).toBeUndefined();
    }
    expect(json.extensionsUsed).toBeUndefined();
    for (const mesh of json.meshes as { primitives: unknown[] }[]) {
      expect(mesh.primitives).toHaveLength(1);
    }
    const nodes = json.nodes as { name: string; matrix?: unknown; translation?: unknown }[];
    expect(nodes.every((n) => n.matrix === undefined && n.translation === undefined)).toBe(true);
    expect(new Set(nodes.map((n) => n.name)).size).toBe(nodes.length);
    expect(nodes.every((n) => /^[A-Za-z0-9_]+$/.test(n.name))).toBe(true);
  });

  it('carries door card hints as extras', async () => {
    const loaded = await roundTrip(twoFloorFixture());
    const door = loaded.getObjectByName('Door_Kitchen_01')!;
    const built = buildHouse(twoFloorFixture()).getObjectByName('Door_Kitchen_01')!;
    expect(door.userData.role).toBe('door');
    expect(door.userData.card).toEqual(built.userData.card);
  });

  it('welds vertices without changing triangles', async () => {
    const welded = glbStats(await exportGlb(twoFloorFixture()));
    const raw = glbStats(await exportGlb(twoFloorFixture(), { weld: false }));
    expect(welded.triangleCount).toBe(raw.triangleCount);
    expect(welded.byteSize).toBeLessThan(raw.byteSize);
  });
});

describe('glbStats', () => {
  it('counts triangles and meshes and checks the size budget', async () => {
    const { glb, stats } = await exportGlbWithStats(twoFloorFixture());
    const built = meshes(buildHouse(twoFloorFixture()));
    const tris = built.reduce((n, m) => n + m.geometry.getAttribute('position').count / 3, 0);
    expect(stats.byteSize).toBe(glb.byteLength);
    expect(stats.triangleCount).toBe(tris);
    expect(stats.meshCount).toBe(built.length);
    expect(stats.warnings).toEqual([]);
    const report = await validateBytes(new Uint8Array(glb));
    expect(report.info?.totalTriangleCount).toBe(tris);

    const tight = glbStats(glb, 1024);
    expect(tight.warnings).toHaveLength(1);
    expect(tight.warnings[0]).toContain('above the 1.0 KB target');
  });

  it('rejects data that is not a GLB', () => {
    expect(() => glbStats(new ArrayBuffer(32))).toThrow(/Not a GLB/);
  });

  it('formats sizes', () => {
    expect(formatBytes(900)).toBe('900 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});

describe('exportObj', () => {
  it('writes every mesh as a named object with a matching MTL', () => {
    const { obj, mtl } = exportObj(twoFloorFixture());
    expect(obj).toMatch(/^# House: Y-up, metres\nmtllib home\.mtl\n/);
    const objNames = [...obj.matchAll(/^o (\S+)$/gm)].map((m) => m[1]);
    expect(objNames).toEqual(meshes(buildHouse(twoFloorFixture())).map((m) => m.name));
    const used = new Set([...obj.matchAll(/^usemtl (\S+)$/gm)].map((m) => m[1]));
    const defined = new Set([...mtl.matchAll(/^newmtl (\S+)$/gm)].map((m) => m[1]));
    expect(defined).toEqual(used);
    expect(mtl).toMatch(/newmtl Glass\n[^]*?d 0\.3500/);
  });

  it('loads back with OBJLoader + MTLLoader with the same names and boxes', () => {
    const { obj, mtl } = exportObj(twoFloorFixture(), { mtlFileName: 'house.mtl' });
    expect(obj).toContain('mtllib house.mtl');
    const materials = new MTLLoader().parse(mtl, '');
    materials.preload();
    const loaded = new OBJLoader().setMaterials(materials).parse(obj);
    const built = meshes(buildHouse(twoFloorFixture()));
    expect(loaded.children.map((c) => c.name)).toEqual(built.map((m) => m.name));
    const kitchen = loaded.getObjectByName('Floor_Kitchen') as THREE.Mesh;
    expect((kitchen.material as THREE.Material).name).toBe('RoomFloor');
    for (const m of built) {
      const a = new THREE.Box3().setFromObject(m);
      const b = new THREE.Box3().setFromObject(loaded.getObjectByName(m.name)!);
      expect(b.min.distanceTo(a.min) + b.max.distanceTo(a.max), m.name).toBeLessThan(1e-4);
    }
  });

  it('rejects an unsafe MTL file name', () => {
    expect(() => exportObj(twoFloorFixture(), { mtlFileName: '../x.mtl\nfoo' })).toThrow();
  });
});
