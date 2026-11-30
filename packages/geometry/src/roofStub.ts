import type { Point, Roof } from '@floorplan/plan-schema';
import * as THREE from 'three';
import type { RoofWarning } from './roof/types.js';
import { createRoofMaterial } from './materials.js';
import { TriangleSoup, makeMesh } from './mesh.js';
import { offsetPolygon } from './polygon.js';

/**
 * Roof builder contract. The default implementation is `buildRoof` in src/roof/index.ts.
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

/** Non-fatal roof problems; one type for the whole package (see roof/types.ts). */
export type { RoofWarning };

export const FLAT_ROOF_THICKNESS_M = 0.2;

/**
 * Simple flat slab over the outline, grown by the overhang, whatever `roof.type` says. No longer
 * the default (buildHouse uses `buildRoof` from ./roof); kept as a lightweight alternative that
 * callers can pass as `buildRoof` (e.g. tests or a fast preview).
 */
export const buildFlatRoof: BuildRoofFn = (outline, roof, topElevationM) => {
  const soup = new TriangleSoup();
  const poly = roof.overhangM > 0 ? offsetPolygon(outline, roof.overhangM) : outline;
  soup.prism(poly, topElevationM, topElevationM + FLAT_ROOF_THICKNESS_M);
  const group = new THREE.Group();
  group.add(makeMesh('Roof_01', 'roof', soup, createRoofMaterial()));
  return { roof: group, warnings: [] };
};
