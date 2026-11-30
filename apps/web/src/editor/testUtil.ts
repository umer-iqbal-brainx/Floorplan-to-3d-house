/** Helpers shared by the editor tests. */
import type { PlanDoc, Wall } from '@floorplan/plan-schema';
import { emptyPlanDoc } from '@floorplan/plan-schema';

export function idGen(): (prefix: string) => string {
  let n = 0;
  return (prefix) => `${prefix}_${++n}`;
}

export function wall(id: string, ax: number, ay: number, bx: number, by: number): Wall {
  return {
    id,
    a: { x: ax, y: ay },
    b: { x: bx, y: by },
    thicknessM: 0.2,
    exterior: true,
    source: 'user',
  };
}

export function planWith(walls: Wall[], extra: Partial<PlanDoc> = {}): PlanDoc {
  return { ...emptyPlanDoc(), walls, ...extra };
}
