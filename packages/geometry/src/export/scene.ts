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
  /** Passed through to `buildHouse` (custom roof builder, junction tolerance). */
  house?: Omit<BuildHouseOptions, 'roof' | 'ceilings'>;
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
  return house;
}

const IDENTITY = new THREE.Matrix4();
