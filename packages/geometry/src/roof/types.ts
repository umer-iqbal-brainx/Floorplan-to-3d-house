import type { Roof } from '@floorplan/plan-schema';
import type * as THREE from 'three';

/** A 2D point in plan metres (x right, y up). */
export interface P2 {
  x: number;
  y: number;
}

/**
 * Roof settings. `Project.roof` from plan-schema is assignable as-is; the extra fields are
 * optional geometry-side options.
 */
export type RoofSettings = Roof & {
  /**
   * Gable roofs only: indices of the outline edges (edge i runs from outline[i] to outline[i+1])
   * that become vertical gable ends. Omitted or empty: picked automatically (the short ends).
   */
  gableEdges?: number[];
  /** Flat roofs only: slab thickness in metres. Default 0.2. */
  flatThicknessM?: number;
  /** Flat roofs only: parapet height above the slab in metres. Default 0 (no parapet). */
  parapetHeightM?: number;
};

export type RoofWarningCode =
  | 'invalid-outline'
  | 'skeleton-failed'
  | 'gable-failed'
  | 'gable-edges-ignored'
  | 'overhang-ignored'
  | 'parapet-skipped'
  | 'ceiling-skipped'
  | 'pitch-out-of-range';

/** Something the UI can show the user. The roof was still built (possibly simplified). */
export interface RoofWarning {
  code: RoofWarningCode;
  message: string;
}

export interface RoofResult {
  /** Roof meshes in world coordinates (baked vertices, identity transforms). */
  roof: THREE.Group;
  /** Sloped ceiling for the top floor (hip and gable only). */
  ceiling?: THREE.Group;
  warnings: RoofWarning[];
}
