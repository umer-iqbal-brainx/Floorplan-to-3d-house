import { exportGlb, twoFloorFixture } from '@floorplan/geometry';
import { HA_GLB_OPTIONS } from '@floorplan/ha-card';
import type { Project } from '@floorplan/plan-schema';
import { strFromU8, unzipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import {
  buildHaPackage,
  fileSlug,
  glbNodeNames,
  StaleExportError,
} from '../src/ha-package/package.js';

const ID = '3f1c2b4a-8d9e-4f00-a1b2-c3d4e5f60718';
const project = (): Project => ({ ...twoFloorFixture(), id: ID, name: 'Elm Street 12' });

let haGlb: Uint8Array;
let fullGlb: Uint8Array;
beforeAll(async () => {
  haGlb = new Uint8Array(await exportGlb(project(), HA_GLB_OPTIONS));
  fullGlb = new Uint8Array(await exportGlb(project()));
});

describe('buildHaPackage', () => {
  it('zips the model folder, OBJ + MTL, the card YAML and the README', () => {
    const pkg = buildHaPackage(project(), haGlb);
    expect(pkg.fileName).toBe('elm-street-12-ha-package.zip');
    expect(pkg.version).toMatch(/^[0-9a-f]{12}$/);

    const files = unzipSync(pkg.zip);
    expect(Object.keys(files).sort()).toEqual([
      'README.txt',
      'floor3d-card.yaml',
      'floorplan3d/',
      `floorplan3d/${ID}/`,
      `floorplan3d/${ID}/home.glb`,
      `floorplan3d/${ID}/home.mtl`,
      `floorplan3d/${ID}/home.obj`,
    ]);
    expect(files[`floorplan3d/${ID}/home.glb`]).toEqual(haGlb);
    expect(strFromU8(files[`floorplan3d/${ID}/home.obj`]!)).toMatch(/^mtllib home\.mtl$/m);
    // Same level prefixes as the GLB: the card loads either file the same way.
    expect(strFromU8(files[`floorplan3d/${ID}/home.obj`]!)).toMatch(
      /^o lvl000Light_LivingRoom_01$/m,
    );
    expect(strFromU8(files[`floorplan3d/${ID}/home.mtl`]!)).toMatch(/^newmtl /m);

    const card = parseYaml(strFromU8(files['floor3d-card.yaml']!), { version: '1.1' }) as {
      type: string;
      path: string;
      objfile: string;
      entities: { entity: string; object_id: string }[];
    };
    expect(card.type).toBe('custom:floor3d-card');
    expect(card.path).toBe(`/local/floorplan3d/${ID}/`);
    expect(card.objfile).toBe(`home.glb?v=${pkg.version}`);
    expect(card.entities.map((e) => [e.entity, e.object_id])).toEqual([
      ['light.living_room', 'Light_LivingRoom_01'],
      // Click gesture on the light's base mesh (a click on any part toggles the light).
      ['light.living_room', 'Light_LivingRoom_01_Base'],
      ['binary_sensor.front_door', 'Door_LivingRoom_01'],
    ]);

    const readme = strFromU8(files['README.txt']!);
    expect(readme).toContain(`/config/www/floorplan3d/${ID}/home.glb`);
    expect(readme).toContain('HACS');
    // Listed once, though the card binds it twice.
    expect(readme.match(/ {2}- light\.living_room$/gm)).toHaveLength(1);
    expect(readme).not.toContain('exported with ceilings');
    expect(readme).not.toMatch(/—/); // no em dashes (org rule)
  });

  it('reads a GLB held in a pooled Node Buffer (non-zero byteOffset)', () => {
    const pooled = Buffer.concat([Buffer.from([1, 2, 3]), Buffer.from(haGlb)]).subarray(3);
    expect(pooled.byteOffset).toBeGreaterThan(0);
    expect(() => buildHaPackage(project(), pooled)).not.toThrow();
  });

  it('is deterministic for the same inputs', () => {
    expect(buildHaPackage(project(), haGlb).zip).toEqual(buildHaPackage(project(), haGlb).zip);
  });

  it('warns in the README when the GLB has ceilings or the roof', () => {
    const readme = strFromU8(unzipSync(buildHaPackage(project(), fullGlb).zip)['README.txt']!);
    expect(readme).toContain('exported with ceilings or the roof');
  });

  it('refuses an export that no longer matches the plan', () => {
    const p = project();
    // A light linked after the export: its mesh is not in the stored GLB.
    p.floors[0]!.plan.devices.push({
      id: 'd-new',
      kind: 'light',
      position: { x: 8, y: 2 },
      roomId: 'r-kitchen',
      entityId: 'light.kitchen',
    });
    expect(() => buildHaPackage(p, haGlb)).toThrow(StaleExportError);
    expect(() => buildHaPackage(p, haGlb)).toThrow(/Light_Kitchen_01/);
  });

  it('checks the level-prefixed GLB by the names the card sees (prefix stripped)', () => {
    expect([...glbNodeNames(haGlb)].some((n) => /^lvl\d{3}/.test(n))).toBe(false);
    expect(glbNodeNames(haGlb).has('Light_LivingRoom_01')).toBe(true);
  });

  it('still accepts an older export without level prefixes', () => {
    expect(() => buildHaPackage(project(), fullGlb)).not.toThrow();
  });

  it('keeps the README to one line for odd project names', () => {
    const readme = strFromU8(
      unzipSync(buildHaPackage({ ...project(), name: 'A\nB' }, haGlb).zip)['README.txt']!,
    );
    expect(readme).toContain('Project: A B\n');
  });
});

describe('fileSlug', () => {
  it('makes an ASCII slug', () => {
    expect(fileSlug('Élm Street #12 ')).toBe('elm-street-12');
    expect(fileSlug('日本')).toBe('home');
    expect(fileSlug('"; rm -rf')).toBe('rm-rf');
  });
});
