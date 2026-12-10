import type { Project } from '@floorplan/plan-schema';
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildHouse, type BuildHouseOptions } from '../house.js';

/** What goes into an export. Same defaults as `buildHouse`. */
export interface ExportOptions {
  /** Include the roof meshes under `Roof` (default true). The empty `Roof` group is always there. */
  roof?: boolean;
  /**
   * Include `Ceiling_N` and the sloped `Ceiling_Roof_NN` (default true). floor3d-card exports
   * should pass false: ceilings hide the rooms from the card's top-down camera (spike rule 6).
   */
  ceilings?: boolean;
  /**
   * Weld duplicate vertices into indexed geometry (default true). Only shared vertices are merged;
   * meshes are never merged, so every node name stays bindable.
   */
  weld?: boolean;
  /**
   * Prefix every node under `Floor_N`, the group included, with `lvlNNN` (default false), where
   * NNN is the floor's position from the bottom (0 = lowest floor). floor3d-card puts each prefix
   * in its own level, shows one level at a time and strips the 6 characters, so the card's
   * `object_id`s stay unprefixed (docs/spikes/floor3d-card.md, Levels). Nodes outside a floor
   * (`House`, `Roof`) have no prefix and land in level 0.
   */
  levels?: boolean;
  /** Passed through to `buildHouse` (custom roof builder, junction tolerance). */
  house?: Omit<BuildHouseOptions, 'roof' | 'ceilings'>;
}

/** Matches a floor3d-card level prefix at the start of a node name. */
export const LEVEL_PREFIX = /^lvl\d{3}/;

/** `lvl000`, `lvl001`... for a level number (0-999). */
export function levelPrefix(level: number): string {
  if (!Number.isInteger(level) || level < 0 || level > 999) {
    throw new Error(`floor3d-card level ${level} is out of range 0-999`);
  }
  return `lvl${String(level).padStart(3, '0')}`;
}

/** A node name as floor3d-card sees it after loading: the level prefix removed. */
export function stripLevelPrefix(name: string): string {
  return LEVEL_PREFIX.test(name) ? name.slice(6) : name;
}

/**
 * Builds the house for export: `buildHouse` output with lights and cameras removed, every
 * transform baked into the vertices (floor3d-card rule 1) and, by default, vertices welded.
 * The caller owns the result and should `disposeObject` it.
 */
export function buildExportScene(project: Project, opts: ExportOptions = {}): THREE.Group {
  const house = buildHouse(project, {
    ...opts.house,
    roof: opts.roof ?? true,
    ceilings: opts.ceilings ?? true,
  });
  house.updateMatrixWorld(true);

  const drop: THREE.Object3D[] = [];
  house.traverse((o) => {
    if ((o as THREE.Light).isLight || (o as THREE.Camera).isCamera) drop.push(o);
  });
  for (const o of drop) o.removeFromParent();

  house.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      // buildHouse already emits world-space vertices; this keeps the rule if that ever changes.
      if (!mesh.matrixWorld.equals(IDENTITY)) mesh.geometry.applyMatrix4(mesh.matrixWorld);
      if (opts.weld ?? true) {
        const welded = mergeVertices(mesh.geometry);
        if (welded !== mesh.geometry) {
          mesh.geometry.dispose();
          mesh.geometry = welded;
        }
      }
      mesh.geometry.computeBoundingBox();
    }
  });
  // Groups and meshes both get identity transforms; the hierarchy only names things.
  house.traverse((o) => {
    o.position.set(0, 0, 0);
    o.quaternion.identity();
    o.scale.set(1, 1, 1);
  });
  house.updateMatrixWorld(true);
  if (opts.levels) addLevelPrefixes(house);
  return house;
}

/** Prefixes each floor's subtree with its level; floors are already in bottom-up order. */
function addLevelPrefixes(house: THREE.Object3D): void {
  let level = 0;
  for (const floor of house.children) {
    if (floor.userData.role !== 'floor') continue;
    const prefix = levelPrefix(level++);
    floor.traverse((o) => {
      o.name = prefix + o.name;
    });
  }
}

const IDENTITY = new THREE.Matrix4();
