import type { Point, Wall } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import { floorOutline } from '../src/outline.js';
import { signedArea } from '../src/polygon.js';

const P = (x: number, y: number): Point => ({ x, y });
const W = (a: Point, b: Point, exterior = true): Wall => ({
  id: `${a.x},${a.y}-${b.x},${b.y}`,
  a,
  b,
  thicknessM: 0.2,
  exterior,
  source: 'user',
});
const ring = (pts: Point[], exterior = true) =>
  pts.map((p, i) => W(p, pts[(i + 1) % pts.length]!, exterior));

describe('floorOutline', () => {
  it('traces an L-shaped house CCW, ignoring interior and dangling walls', () => {
    const walls = [
      ...ring([P(0, 0), P(8, 0), P(8, 4), P(4, 4), P(4, 8), P(0, 8)]),
      W(P(0, 4), P(4, 4), false),
      W(P(6, 0), P(6, 2), false),
    ];
    const o = floorOutline(walls)!;
    expect(signedArea(o)).toBeCloseTo(48);
    expect(o).toHaveLength(6);
  });

  it('handles an outer wall split at a T junction and an unsplit one', () => {
    const walls = [
      W(P(0, 0), P(5, 0)),
      W(P(5, 0), P(10, 0)),
      W(P(10, 0), P(10, 6)),
      W(P(10, 6), P(0, 6)),
      W(P(0, 6), P(0, 0)),
      W(P(5, 0), P(5, 6), false),
    ];
    expect(signedArea(floorOutline(walls)!)).toBeCloseTo(60);
  });

  it('falls back to the bounding box when walls do not close', () => {
    const o = floorOutline([W(P(0, 0), P(5, 0)), W(P(5, 0), P(5, 3))])!;
    expect(signedArea(o)).toBeCloseTo(15);
  });

  it('returns null for no walls', () => {
    expect(floorOutline([])).toBeNull();
  });
});
