import { PlanDocSchema, type Opening } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import { makeOpening } from './openings';
import { idGen, planWith, wall } from './testUtil';
import { addWall, deleteWalls, mergeCollinear, moveVertex, splitWall, wallsAt } from './walls';

const props = { thicknessM: 0.2, exterior: false };

describe('addWall', () => {
  it('adds a plain wall', () => {
    const r = addWall(planWith([]), { x: 0, y: 0 }, { x: 4, y: 0 }, props, idGen());
    expect(r.ids).toHaveLength(1);
    expect(r.plan.walls[0]).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, source: 'user' });
    PlanDocSchema.parse(r.plan);
  });

  it('ignores zero-length walls', () => {
    const r = addWall(planWith([]), { x: 1, y: 1 }, { x: 1.001, y: 1 }, props, idGen());
    expect(r.plan.walls).toHaveLength(0);
  });

  it('splits an existing wall at a T-junction', () => {
    const base = planWith([wall('w', 0, 0, 6, 0)]);
    const r = addWall(base, { x: 2, y: 0 }, { x: 2, y: 3 }, props, idGen());
    expect(r.plan.walls).toHaveLength(3);
    expect(wallsAt(r.plan, { x: 2, y: 0 })).toHaveLength(3);
  });

  it('splits both walls at an X crossing', () => {
    const base = planWith([wall('w', 0, 2, 4, 2)]);
    const r = addWall(base, { x: 2, y: 0 }, { x: 2, y: 4 }, props, idGen());
    expect(r.plan.walls).toHaveLength(4);
    expect(r.ids).toHaveLength(2);
    expect(wallsAt(r.plan, { x: 2, y: 2 })).toHaveLength(4);
  });

  it('does not duplicate an existing wall', () => {
    const base = planWith([wall('w', 0, 0, 4, 0)]);
    const r = addWall(base, { x: 4, y: 0 }, { x: 0, y: 0 }, props, idGen());
    expect(r.plan.walls).toHaveLength(1);
    expect(r.ids).toHaveLength(0);
  });

  it('keeps openings on the piece that holds their centre', () => {
    const w = wall('w', 0, 0, 6, 0);
    const door = makeOpening(w, { x: 4.5, y: 0 }, 'door', 'd1');
    const base = planWith([w], { openings: [door] });
    const r = addWall(base, { x: 2, y: 0 }, { x: 2, y: 3 }, props, idGen());
    const o = r.plan.openings[0]!;
    const host = r.plan.walls.find((x) => x.id === o.wallId)!;
    expect(host.a).toEqual({ x: 2, y: 0 });
    expect(host.a.x + (host.b.x - host.a.x) * o.t).toBeCloseTo(4.5);
    PlanDocSchema.parse(r.plan);
  });
});

describe('splitWall / mergeCollinear', () => {
  it('split then merge restores one wall and keeps the door in place', () => {
    const w = wall('w', 0, 0, 6, 0);
    const door = makeOpening(w, { x: 1, y: 0 }, 'door', 'd1');
    const split = splitWall(planWith([w], { openings: [door] }), 'w', 0.5, idGen());
    expect(split.plan.walls).toHaveLength(2);
    const merged = mergeCollinear(split.plan, split.ids![1]);
    expect(merged.walls).toHaveLength(1);
    const m = merged.walls[0]!;
    const o = merged.openings[0]!;
    expect(o.wallId).toBe(m.id);
    expect(m.a.x + (m.b.x - m.a.x) * o.t).toBeCloseTo(1);
  });

  it('refuses to split at an endpoint', () => {
    const r = splitWall(planWith([wall('w', 0, 0, 6, 0)]), 'w', 0.0001, idGen());
    expect(r.ids).toBeNull();
  });

  it('does not merge across a T-junction or a corner', () => {
    const p = planWith([wall('a', 0, 0, 2, 0), wall('b', 2, 0, 4, 0), wall('c', 2, 0, 2, 2)]);
    expect(mergeCollinear(p, 'a').walls).toHaveLength(3);
    const corner = planWith([wall('a', 0, 0, 2, 0), wall('b', 2, 0, 2, 2)]);
    expect(mergeCollinear(corner, 'a').walls).toHaveLength(2);
  });

  it('flips hinge and swing when the merged wall runs the other way', () => {
    const a = wall('a', 0, 0, 2, 0);
    const b = wall('b', 4, 0, 2, 0); // runs right to left
    const door: Opening = {
      ...makeOpening(b, { x: 3, y: 0 }, 'door', 'd'),
      hinge: 'start',
      swing: 'left',
    };
    const merged = mergeCollinear(planWith([a, b], { openings: [door] }), 'a');
    const o = merged.openings[0]!;
    expect(o).toMatchObject({ hinge: 'end', swing: 'right' });
    expect(o.t).toBeCloseTo(0.75);
  });
});

describe('moveVertex', () => {
  it('moves every wall at the junction', () => {
    const p = planWith([wall('a', 0, 0, 2, 0), wall('b', 2, 0, 2, 2), wall('c', 5, 5, 6, 6)]);
    const moved = moveVertex(p, { x: 2, y: 0 }, { x: 3, y: 0.5 });
    expect(moved.walls.find((w) => w.id === 'a')!.b).toEqual({ x: 3, y: 0.5 });
    expect(moved.walls.find((w) => w.id === 'b')!.a).toEqual({ x: 3, y: 0.5 });
    expect(moved.walls.find((w) => w.id === 'c')!.a).toEqual({ x: 5, y: 5 });
  });

  it('keeps openings inside a shortened wall', () => {
    const w = wall('a', 0, 0, 4, 0);
    const door = makeOpening(w, { x: 3.5, y: 0 }, 'door', 'd');
    const moved = moveVertex(planWith([w], { openings: [door] }), { x: 4, y: 0 }, { x: 1.5, y: 0 });
    const o = moved.openings[0]!;
    expect(o.t + o.widthM / 2 / 1.5).toBeLessThanOrEqual(1 + 1e-9);
    const shorter = moveVertex(moved, { x: 1.5, y: 0 }, { x: 0.5, y: 0 });
    expect(shorter.openings[0]!.widthM).toBeLessThanOrEqual(0.5);
    PlanDocSchema.parse(shorter);
  });

  it('removes walls that collapse to zero length', () => {
    const p = planWith([wall('a', 0, 0, 2, 0), wall('b', 2, 0, 2, 2)]);
    const moved = moveVertex(p, { x: 2, y: 0 }, { x: 0, y: 0 });
    expect(moved.walls.map((w) => w.id)).toEqual(['b']);
  });
});

describe('deleteWalls', () => {
  it('removes the openings on deleted walls and door devices on them', () => {
    const w = wall('a', 0, 0, 4, 0);
    const door = makeOpening(w, { x: 2, y: 0 }, 'door', 'd');
    const p = planWith([w], {
      openings: [door],
      devices: [
        {
          id: 'dev',
          kind: 'door',
          position: { x: 2, y: 0 },
          roomId: 'r',
          entityId: null,
          openingId: 'd',
        },
      ],
    });
    const out = deleteWalls(p, new Set(['a']));
    expect(out.openings).toHaveLength(0);
    expect(out.devices).toHaveLength(0);
  });
});
