import { PlanDocSchema, type Device, type Room } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import { initState, plan, reduce, type Ctx } from './model';
import { deleteLooseRoom, looseRoomIds, withRooms } from './roomLabels';
import { normalisePolygon } from './stairs';
import { idGen, planWith, wall } from './testUtil';
import { moveVertex, wallsAt } from './walls';

const kitchen: Room = {
  id: 'kitchen',
  label: 'Kitchen',
  polygon: [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 3 },
    { x: 0, y: 3 },
  ],
};
const light: Device = {
  id: 'l1',
  kind: 'light',
  position: { x: 2, y: 1.5 },
  roomId: 'kitchen',
  entityId: 'light.kitchen',
};

describe('rooms never silently lose data', () => {
  it('keeps a room and its devices when the walls have a gap (AI extraction)', () => {
    const gappy = planWith(
      [
        wall('a', 0, 0, 4, 0),
        wall('b', 4, 0, 4, 3),
        wall('c', 4, 3, 0, 3),
        wall('d', 0, 3, 0, 0.05),
      ],
      { rooms: [kitchen], devices: [light] },
    );
    const out = withRooms(gappy, idGen());
    expect(out.rooms).toEqual([kitchen]);
    expect(out.devices).toEqual([light]);
    expect(looseRoomIds(out)).toEqual(new Set(['kitchen']));
    expect(PlanDocSchema.safeParse(out).success).toBe(true);
  });

  it('keeps the room through a redraw: delete a wall, draw it again, label survives', () => {
    const ctx: Ctx = { newId: idGen(), floorId: 'g', floors: [] };
    const closed = planWith(
      [wall('a', 0, 0, 4, 0), wall('b', 4, 0, 4, 3), wall('c', 4, 3, 0, 3), wall('d', 0, 3, 0, 0)],
      { rooms: [kitchen], devices: [light] },
    );
    let s = initState({ plan: closed, mPerPx: 0.01, offset: { x: 0, y: 0 } }, ctx);
    s = reduce(s, { type: 'select', selection: { kind: 'wall', id: 'd' } }, ctx);
    s = reduce(s, { type: 'delete' }, ctx);
    expect(plan(s).devices).toHaveLength(1);
    s = reduce(s, { type: 'setTool', tool: 'wall' }, ctx);
    const click = (x: number, y: number) =>
      ({ type: 'click', input: { point: { x, y }, toleranceM: 0.1, noSnap: false } }) as const;
    s = reduce(s, click(0, 3), ctx);
    s = reduce(s, click(0, 0), ctx);
    expect(plan(s).rooms).toHaveLength(1);
    expect(plan(s).rooms[0]).toMatchObject({ id: 'kitchen', label: 'Kitchen' });
    expect(plan(s).devices[0]!.roomId).toBe('kitchen');
  });

  it('moves devices into the merged room when a divider is removed', () => {
    const walls = [
      wall('a', 0, 0, 6, 0),
      wall('b', 6, 0, 6, 3),
      wall('c', 6, 3, 0, 3),
      wall('d', 0, 3, 0, 0),
      wall('x', 2, 0, 2, 3),
    ];
    const withDivider = withRooms(planWith(walls), idGen());
    const small = withDivider.rooms.find((r) => r.polygon.every((p) => p.x <= 2))!;
    const dev: Device = { ...light, position: { x: 1, y: 1 }, roomId: small.id };
    const out = withRooms({ ...withDivider, walls: walls.slice(0, 4), devices: [dev] }, idGen());
    expect(out.rooms).toHaveLength(1);
    expect(out.devices[0]!.roomId).toBe(out.rooms[0]!.id);
  });

  it('deletes a loose room only when no device needs it', () => {
    const p = planWith([], { rooms: [kitchen], devices: [light] });
    expect(deleteLooseRoom(p, 'kitchen')).toBe(p);
    expect(deleteLooseRoom({ ...p, devices: [] }, 'kitchen').rooms).toHaveLength(0);
  });
});

describe('junction drag joins the wall graph', () => {
  it('splits a wall the junction lands on', () => {
    const p = planWith([wall('a', 0, 0, 4, 0), wall('b', 2, 2, 2, 3)]);
    const out = moveVertex(p, { x: 2, y: 2 }, { x: 2, y: 0 }, idGen());
    expect(out.walls).toHaveLength(3);
    expect(wallsAt(out, { x: 2, y: 0 })).toHaveLength(3);
  });

  it('splits walls the moved wall now crosses', () => {
    const p = planWith([wall('a', 0, 1, 4, 1), wall('b', 2, 2, 2, 3)]);
    const out = moveVertex(p, { x: 2, y: 2 }, { x: 2, y: 0 }, idGen());
    expect(out.walls).toHaveLength(4);
    expect(wallsAt(out, { x: 2, y: 1 })).toHaveLength(4);
  });

  it('does not split during the live preview (no id source)', () => {
    const p = planWith([wall('a', 0, 0, 4, 0), wall('b', 2, 2, 2, 3)]);
    expect(moveVertex(p, { x: 2, y: 2 }, { x: 2, y: 0 }).walls).toHaveLength(2);
  });
});

describe('small fixes', () => {
  it('stair outline ignores a repeated click and repeated points', () => {
    const ctx: Ctx = {
      newId: idGen(),
      floorId: 'g',
      floors: [
        { id: 'g', name: 'G', index: 0 },
        { id: 'f', name: 'F', index: 1 },
      ],
    };
    let s = initState({ plan: planWith([]), mPerPx: 0.01, offset: { x: 0, y: 0 } }, ctx);
    s = reduce(s, { type: 'setTool', tool: 'stairPoly' }, ctx);
    for (const [x, y] of [
      [0, 0],
      [3, 0],
      [3, 1],
      [3, 1],
    ]) {
      s = reduce(
        s,
        { type: 'click', input: { point: { x: x!, y: y! }, toleranceM: 0.1, noSnap: true } },
        ctx,
      );
    }
    s = reduce(s, { type: 'finish' }, ctx);
    expect(plan(s).stairs[0]!.polygon).toHaveLength(3);
    expect(
      normalisePolygon([
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 0 },
      ]),
    ).toHaveLength(3);
  });

  it('edits that change nothing add no undo step', () => {
    const ctx: Ctx = { newId: idGen(), floorId: 'g', floors: [] };
    const p = withRooms(
      planWith([
        wall('a', 0, 0, 4, 0),
        wall('b', 4, 0, 4, 3),
        wall('c', 4, 3, 0, 3),
        wall('d', 0, 3, 0, 0),
      ]),
      idGen(),
    );
    let s = initState({ plan: p, mPerPx: 0.01, offset: { x: 0, y: 0 } }, ctx);
    const room = plan(s).rooms[0]!;
    s = reduce(s, { type: 'renameRoom', id: room.id, label: room.label }, ctx);
    s = reduce(s, { type: 'renameRoom', id: 'missing', label: 'x' }, ctx);
    s = reduce(s, { type: 'patchWalls', ids: ['a'], props: { thicknessM: 0.2 } }, ctx);
    expect(s.history.past).toHaveLength(0);
  });
});
