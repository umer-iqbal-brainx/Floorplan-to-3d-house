import type { PlanDoc } from '@floorplan/plan-schema';

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Fallback for an empty plan: a 1 m square at the origin, so callers never divide by zero. */
const EMPTY_BOUNDS: Bounds = { minX: 0, maxX: 1, minY: 0, maxY: 1 };

/**
 * Axis-aligned bounds of the plan walls in metres. Never empty: an empty plan gets a 1 m box,
 * and a zero-width or zero-height extent is padded to 1 m.
 */
export function planBounds(plan: PlanDoc): Bounds {
  if (plan.walls.length === 0) return { ...EMPTY_BOUNDS };
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const w of plan.walls) {
    for (const p of [w.a, w.b]) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
  }
  if (maxX - minX === 0) maxX = minX + 1;
  if (maxY - minY === 0) maxY = minY + 1;
  return { minX, maxX, minY, maxY };
}
