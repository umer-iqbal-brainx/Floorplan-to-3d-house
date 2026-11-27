import { emptyPlanDoc, type PlanDoc, type Wall } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import { planBounds } from '../src/index.js';

const wall = (id: string, ax: number, ay: number, bx: number, by: number): Wall => ({
  id,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thicknessM: 0.2,
  exterior: true,
  source: 'user',
});

const planWith = (...walls: Wall[]): PlanDoc => ({ ...emptyPlanDoc(), walls });

describe('planBounds', () => {
  it('covers every wall endpoint', () => {
    expect(planBounds(planWith(wall('w1', 0, 0, 8, 0), wall('w2', 8, 0, 8, 6)))).toEqual({
      minX: 0,
      maxX: 8,
      minY: 0,
      maxY: 6,
    });
  });

  it('returns a 1 m box for an empty plan', () => {
    expect(planBounds(emptyPlanDoc())).toEqual({ minX: 0, maxX: 1, minY: 0, maxY: 1 });
  });

  it('pads a zero-height extent so scales stay finite', () => {
    const b = planBounds(planWith(wall('w1', 2, 3, 7, 3)));
    expect(b).toEqual({ minX: 2, maxX: 7, minY: 3, maxY: 4 });
  });
});
