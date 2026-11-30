import { describe, expect, it } from 'vitest';
import { canRedo, canUndo, initHistory, push, redo, undo, HISTORY_LIMIT } from './history';
import { mPerPxFromPoints, planToPx, pxToPlan, rescalePlan } from './scale';
import { defaultTarget, makeStair, rectPolygon, suggestTreads } from './stairs';
import { planWith, wall } from './testUtil';
import { fitView, toPlan, toScreen, zoomAt } from './view';
import { reconcileRooms } from './roomLabels';
import { signedArea } from './geom';

describe('history', () => {
  it('undoes and redoes, and a new edit clears redo', () => {
    let h = initHistory(1);
    h = push(h, 2);
    h = push(h, 3);
    h = undo(h);
    expect(h.present).toBe(2);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present).toBe(3);
    h = undo(undo(h));
    expect(canUndo(h)).toBe(false);
    expect(undo(h)).toBe(h);
    h = push(h, 9);
    expect(canRedo(h)).toBe(false);
  });

  it('is capped', () => {
    let h = initHistory(0);
    for (let i = 1; i <= HISTORY_LIMIT + 10; i++) h = push(h, i);
    expect(h.past).toHaveLength(HISTORY_LIMIT);
  });
});

describe('view', () => {
  it('round-trips and zooms about the cursor', () => {
    const v = { originX: 100, originY: 500, zoom: 50 };
    const p = { x: 3, y: 2 };
    const s = toScreen(v, p);
    expect(s).toEqual({ x: 250, y: 400 });
    expect(toPlan(v, s)).toEqual(p);
    const z = zoomAt(v, s, 2);
    expect(z.zoom).toBe(100);
    expect(toScreen(z, p)).toEqual(s);
  });

  it('fits a box', () => {
    const v = fitView({ minX: 0, minY: 0, maxX: 10, maxY: 5 }, 1064, 600, 32);
    expect(v.zoom).toBe(100);
    expect(toScreen(v, { x: 0, y: 0 }).x).toBeCloseTo(32);
  });
});

describe('scale', () => {
  it('maps pixels to plan metres with y up', () => {
    expect(pxToPlan({ x: 100, y: 0 }, 800, 0.01)).toEqual({ x: 1, y: 8 });
    expect(planToPx({ x: 1, y: 8 }, 800, 0.01)).toEqual({ x: 100, y: 0 });
  });

  it('computes mPerPx from two points and a length', () => {
    // 2 m apart at 0.01 m/px = 200 px; real length 5 m -> 0.025 m/px.
    expect(mPerPxFromPoints({ x: 0, y: 0 }, { x: 2, y: 0 }, 5, 0.01)).toBeCloseTo(0.025);
    expect(mPerPxFromPoints({ x: 0, y: 0 }, { x: 0, y: 0 }, 5, 0.01)).toBeNull();
    expect(mPerPxFromPoints({ x: 0, y: 0 }, { x: 1, y: 0 }, 0, 0.01)).toBeNull();
  });

  it('rescales geometry but not real sizes', () => {
    const p = rescalePlan(planWith([wall('w', 1, 2, 3, 2)]), 2.5);
    expect(p.walls[0]).toMatchObject({ a: { x: 2.5, y: 5 }, b: { x: 7.5, y: 5 }, thicknessM: 0.2 });
  });
});

describe('stairs', () => {
  const floors = [
    { id: 'g', name: 'Ground', index: 0 },
    { id: 'f1', name: 'First', index: 1 },
  ];
  it('targets the floor above, else below, else none', () => {
    expect(defaultTarget(floors, 'g')).toEqual({ toFloorId: 'f1', direction: 'up' });
    expect(defaultTarget(floors, 'f1')).toEqual({ toFloorId: 'g', direction: 'down' });
    expect(defaultTarget([floors[0]!], 'g')).toBeNull();
  });

  it('makes a CCW stair with a suggested tread count', () => {
    const poly = rectPolygon({ x: 1, y: 4 }, { x: 0, y: 0 });
    const s = makeStair([...poly].reverse(), 's', 'g', { toFloorId: 'f1', direction: 'up' })!;
    expect(signedArea(s.polygon)).toBeGreaterThan(0);
    expect(s.treads).toBe(suggestTreads(poly));
    expect(s.treads).toBe(14);
    expect(
      makeStair(rectPolygon({ x: 0, y: 0 }, { x: 0.1, y: 0.1 }), 's', 'g', {
        toFloorId: 'f1',
        direction: 'up',
      }),
    ).toBeNull();
  });
});

describe('reconcileRooms', () => {
  const sq = (x0: number, x1: number) => [
    { x: x0, y: 0 },
    { x: x1, y: 0 },
    { x: x1, y: 4 },
    { x: x0, y: 4 },
  ];
  it('keeps id and label when a room changes shape, names new rooms', () => {
    let n = 0;
    const newId = (p: string) => `${p}_${++n}`;
    const old = [{ id: 'r1', label: 'Kitchen', polygon: sq(0, 6) }];
    const rooms = reconcileRooms(old, [sq(0, 2), sq(2, 6)], newId);
    const big = rooms.find((r) => r.polygon[1]!.x === 6)!;
    expect(big).toMatchObject({ id: 'r1', label: 'Kitchen' });
    const small = rooms.find((r) => r.polygon[1]!.x === 2)!;
    expect(small.label).toBe('Room 1');
  });
});

describe('stair run (matches the 3D builder)', () => {
  it('runs along the longest edge from the end nearest polygon[0]', async () => {
    const { stairRun, stairLines, reverseStairRun } = await import('./stairs');
    const poly = rectPolygon({ x: 0, y: 0 }, { x: 1, y: 4 }); // starts at (0,0), long side vertical
    const r = stairRun(poly);
    expect(r.u.x).toBeCloseTo(0);
    expect(r.u.y).toBeCloseTo(1);
    const l = stairLines(poly, 4);
    expect(l.treads).toHaveLength(3);
    expect(l.arrow[0]!.y).toBeCloseTo(0);
    expect(l.arrow[1]!.y).toBeCloseTo(4);
    const stair = {
      id: 's',
      polygon: poly,
      treads: 4,
      direction: 'up' as const,
      fromFloorId: 'g',
      toFloorId: 'f1',
    };
    const flipped = reverseStairRun(planWith([], { stairs: [stair] }), 's').stairs[0]!;
    expect(signedArea(flipped.polygon)).toBeGreaterThan(0);
    expect(stairLines(flipped.polygon, 4).arrow[0]!.y).toBeCloseTo(4);
  });
});
