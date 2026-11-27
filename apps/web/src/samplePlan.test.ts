import { planBounds } from '@floorplan/geometry';
import { describe, expect, it } from 'vitest';
import { samplePlan } from './samplePlan';

describe('samplePlan', () => {
  it('is an 8 x 6 m plan', () => {
    expect(planBounds(samplePlan)).toEqual({ minX: 0, maxX: 8, minY: 0, maxY: 6 });
  });
});
