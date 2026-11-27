import type { Point, Roof } from '@floorplan/plan-schema';
import * as THREE from 'three';
import { createRoofMaterial } from './materials.js';
import { TriangleSoup, makeMesh } from './mesh.js';
import { offsetPolygon } from './polygon.js';

/**
 * Roof builder contract, agreed with m1-roof (implementation in src/roof/index.ts).
 * `outline` is the top floor's outer wall face in world plan metres (floor offset applied), CCW.
 * `topElevationM` is the world Y of the top of the top floor's walls. Output meshes are in world
 * coordinates with identity transforms; `roof` children go under the house's `Roof` node,
 * `ceiling` children replace the top floor's flat ceiling.
 */
export type BuildRoofFn = (
  outline: Point[],
  roof: Roof,
  topElevationM: number,
) => { roof: THREE.Group; ceiling?: THREE.Group; warnings?: RoofWarning[] };

/** Non-fatal roof problems, for example "skeleton failed, fell back to flat". */
export interface RoofWarning {
  code: string;
  message: string;
}

export const FLAT_ROOF_THICKNESS_M = 0.2;

/**
 * Stand-in until m1-roof's `buildRoof` lands: a flat slab over the outline, grown by the overhang,
 * whatever `roof.type` says.
 */
export const buildFlatRoof: BuildRoofFn = (outline, roof, topElevationM) => {
  const soup = new TriangleSoup();
  const poly = roof.overhangM > 0 ? offsetPolygon(outline, roof.overhangM) : outline;
  soup.prism(poly, topElevationM, topElevationM + FLAT_ROOF_THICKNESS_M);
  const group = new THREE.Group();
  group.add(makeMesh('Roof_01', 'roof', soup, createRoofMaterial()));
  return { roof: group, warnings: [] };
};
