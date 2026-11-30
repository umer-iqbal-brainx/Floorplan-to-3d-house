import { describe, expect, it } from 'vitest';
import { snapAngle, snapPoint } from './snap';
import { wall } from './testUtil';

const walls = [wall('a', 0, 0, 4, 0), wall('b', 4, 0, 4, 3)];

describe('snapAngle', () => {
  it('rounds to 15 degree steps (so 45 and 90 too)', () => {
    const p = snapAngle({ x: 0, y: 0 }, { x: 3, y: 0.2 });
    expect(p.y).toBeCloseTo(0);
    expect(p.x).toBeCloseTo(3, 1);
    const d = snapAngle({ x: 0, y: 0 }, { x: 2, y: 2.1 });
    expect(d.x).toBeCloseTo(d.y);
    const v = snapAngle({ x: 1, y: 1 }, { x: 1.1, y: 4 });
    expect(v.x).toBeCloseTo(1);
  });
});

describe('snapPoint', () => {
  it('prefers endpoints', () => {
    const r = snapPoint({ x: 4.05, y: 0.04 }, { walls, toleranceM: 0.1 });
    expect(r).toEqual({ point: { x: 4, y: 0 }, kind: 'endpoint' });
  });

  it('snaps onto a wall line', () => {
    const r = snapPoint({ x: 2, y: 0.05 }, { walls, toleranceM: 0.1 });
    expect(r.kind).toBe('wall');
    expect(r.point).toEqual({ x: 2, y: 0 });
    expect(r.wallId).toBe('a');
  });

  it('meets a wall along the angle ray', () => {
    const r = snapPoint({ x: 1.97, y: 0.06 }, { walls, toleranceM: 0.1, anchor: { x: 2, y: 3 } });
    expect(r.kind).toBe('angle+wall');
    expect(r.point).toEqual({ x: 2, y: 0 });
  });

  it('snaps the angle in open space', () => {
    const r = snapPoint({ x: 7, y: 6.3 }, { walls, toleranceM: 0.1, anchor: { x: 7, y: 9 } });
    expect(r.kind).toBe('angle');
    expect(r.point.x).toBeCloseTo(7);
  });

  it('can be disabled and ignores excluded endpoints', () => {
    expect(snapPoint({ x: 4.01, y: 0 }, { walls, toleranceM: 0.1, disabled: true }).kind).toBe(
      'none',
    );
    const r = snapPoint(
      { x: 4.01, y: 0.01 },
      {
        walls,
        toleranceM: 0.1,
        exclude: [{ x: 4, y: 0 }],
        excludeWalls: new Set(['a', 'b']),
      },
    );
    expect(r.kind).toBe('none');
  });
});
