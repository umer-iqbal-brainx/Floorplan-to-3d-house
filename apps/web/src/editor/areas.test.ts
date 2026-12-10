import { PlanDocSchema, type PlanDoc, type Room } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import {
  areaKindText,
  deleteArea,
  isDefaultAreaLabel,
  isSimplePolygon,
  makeArea,
  moveAreaVertex,
  nextAreaLabel,
  setAreaCovered,
  setAreaKind,
} from './areas';
import { keyCommand } from './keys';
import { initState, plan, reduce, type Action, type Ctx, type EditorState } from './model';
import { looseRoomIds, withRooms } from './roomLabels';
import { idGen, planWith, wall } from './testUtil';

const box = (x0: number, y0: number, x1: number, y1: number) => [
  wall('s', x0, y0, x1, y0),
  wall('e', x1, y0, x1, y1),
  wall('n', x1, y1, x0, y1),
  wall('w', x0, y1, x0, y0),
];
const square = (x0: number, y0: number, s: number) => [
  { x: x0, y: y0 },
  { x: x0 + s, y: y0 },
  { x: x0 + s, y: y0 + s },
  { x: x0, y: y0 + s },
];

function setup(p: PlanDoc) {
  const ctx: Ctx = { newId: idGen(), floorId: 'g', floors: [{ id: 'g', name: 'G', index: 0 }] };
  let s = initState({ plan: p, mPerPx: 0.01, offset: { x: 0, y: 0 } }, ctx);
  const run = (...actions: Action[]) => {
    for (const a of actions) s = reduce(s, a, ctx);
    return s;
  };
  const click = (x: number, y: number): Action => ({
    type: 'click',
    input: { point: { x, y }, toleranceM: 0.15, noSnap: false },
  });
  return { run, click, get: (): EditorState => s, ctx };
}

describe('open area helpers', () => {
  it('names areas by kind, numbering repeats', () => {
    const rooms: Room[] = [{ id: 'a', label: 'Garden', polygon: square(0, 0, 2) }];
    expect(nextAreaLabel([], 'garden')).toBe('Garden');
    expect(nextAreaLabel(rooms, 'garden')).toBe('Garden 2');
    expect(nextAreaLabel(rooms, 'open_space')).toBe('Open space');
  });

  it('makes a counter-clockwise area, porches start uncovered, tiny ones are refused', () => {
    const cw = [...square(0, 0, 3)].reverse();
    const porch = makeArea(cw, 'porch', 'p', [])!;
    expect(porch).toMatchObject({ id: 'p', label: 'Porch', openKind: 'porch', covered: false });
    expect(porch.polygon[1]!.x).toBeGreaterThan(porch.polygon[0]!.x);
    expect(makeArea(square(0, 0, 3), 'garden', 'g', [])).not.toHaveProperty('covered');
    expect(makeArea(square(0, 0, 0.3), 'garden', 'g', [])).toBeNull();
  });

  it('changes kind, keeps a custom name and drops the cover off a porch', () => {
    let p = planWith([], {
      rooms: [
        { id: 'p', label: 'Porch', polygon: square(0, 0, 3), openKind: 'porch', covered: true },
      ],
    });
    p = setAreaKind(p, 'p', 'garden');
    expect(p.rooms[0]).toEqual({
      id: 'p',
      label: 'Garden',
      polygon: square(0, 0, 3),
      openKind: 'garden',
    });
    p = setAreaKind({ ...p, rooms: [{ ...p.rooms[0]!, label: 'Back lawn' }] }, 'p', 'porch');
    expect(p.rooms[0]).toMatchObject({ label: 'Back lawn', openKind: 'porch', covered: false });
    expect(setAreaCovered(p, 'p', true).rooms[0]!.covered).toBe(true);
    // Only porches take a cover.
    const g = setAreaKind(p, 'p', 'garden');
    expect(setAreaCovered(g, 'p', true)).toBe(g);
    expect(areaKindText({ openKind: 'porch', covered: true })).toBe('Covered porch');
  });

  it('moves a corner, but never shrinks the area to nothing', () => {
    const p = planWith([], {
      rooms: [{ id: 'g', label: 'G', polygon: square(0, 0, 3), openKind: 'garden' }],
    });
    const moved = moveAreaVertex(p, 'g', 2, { x: 4, y: 5 });
    expect(moved.rooms[0]!.polygon[2]).toEqual({ x: 4, y: 5 });
    expect(moveAreaVertex(p, 'g', 2, { x: 0, y: 0 })).toBe(p);
    expect(moveAreaVertex(p, 'g', 9, { x: 1, y: 1 })).toBe(p);
  });
});

describe('review fixes', () => {
  it('renames only names the old type handed out', () => {
    expect(isDefaultAreaLabel('Porch', 'porch')).toBe(true);
    expect(isDefaultAreaLabel('Porch 2', 'porch')).toBe(true);
    expect(isDefaultAreaLabel('Porch East', 'porch')).toBe(false);
    expect(isDefaultAreaLabel('Open space 3', 'open_space')).toBe(true);
    const p = planWith([], {
      rooms: [{ id: 'p', label: 'Porch East', polygon: square(0, 0, 3), openKind: 'porch' }],
    });
    expect(setAreaKind(p, 'p', 'open_space').rooms[0]!.label).toBe('Porch East');
  });

  it('refuses outlines that cross themselves', () => {
    const bowTie = [
      { x: 0, y: 0 },
      { x: 4, y: 4 },
      { x: 4, y: 0 },
      { x: 0, y: 4 },
    ];
    expect(isSimplePolygon(bowTie)).toBe(false);
    expect(isSimplePolygon(square(0, 0, 3))).toBe(true);
    expect(makeArea(bowTie, 'garden', 'g', [])).toBeNull();
    const p = planWith([], {
      rooms: [{ id: 'g', label: 'G', polygon: square(0, 0, 4), openKind: 'garden' }],
    });
    // Corner 2 (4, 4) dragged across the left edge: the outline would cross (area still 4 m²).
    expect(moveAreaVertex(p, 'g', 2, { x: -3, y: 1 })).toBe(p);
    expect(moveAreaVertex(p, 'g', 2, { x: 5, y: 5 })).not.toBe(p);
  });
});

describe('open areas and walls', () => {
  it('walls never take over or drop an open area, and it is never loose', () => {
    const garden: Room = {
      id: 'g',
      label: 'Garden',
      polygon: square(-1, -1, 12),
      openKind: 'garden',
    };
    const p = withRooms(planWith(box(0, 0, 10, 8), { rooms: [garden] }), idGen());
    expect(p.rooms).toHaveLength(2);
    expect(p.rooms.find((r) => r.id === 'g')).toEqual(garden);
    expect(looseRoomIds(p).has('g')).toBe(false);
    // Removing the walls leaves the garden as it is.
    const bare = withRooms({ ...p, walls: [] }, idGen());
    expect(bare.rooms.find((r) => r.id === 'g')).toEqual(garden);
  });

  it('deleting an area moves its devices to the room around them', () => {
    const p = withRooms(
      planWith(box(0, 0, 10, 8), {
        rooms: [{ id: 'o', label: 'Open space', polygon: square(1, 1, 3), openKind: 'open_space' }],
        devices: [
          { id: 'd', kind: 'light', position: { x: 2, y: 2 }, roomId: 'o', entityId: null },
        ],
      }),
      idGen(),
    );
    const out = deleteArea(p, 'o', idGen());
    expect(out.rooms.map((r) => r.openKind)).toEqual([undefined]);
    expect(out.devices[0]!.roomId).toBe(out.rooms[0]!.id);
    // A walled room is not deleted this way.
    expect(deleteArea(out, out.rooms[0]!.id, idGen())).toBe(out);
  });
});

describe('editor model: open areas', () => {
  it('draws a garden, an open space and a covered porch, with devices -> valid PlanDoc', () => {
    const { run, click, get } = setup(withRooms(planWith(box(0, 0, 10, 8)), idGen()));
    expect(
      keyCommand(
        { key: 'o', shiftKey: false, altKey: false, metaKey: false, ctrlKey: false },
        get(),
      ),
    ).toEqual({
      type: 'setTool',
      tool: 'area',
    });

    // Garden: four corners, closed by clicking the first one again.
    run(
      { type: 'setTool', tool: 'area' },
      click(-5, 0),
      click(-0.5, 0),
      click(-0.5, 8),
      click(-5, 8),
    );
    expect(get().areaPoints).toHaveLength(4);
    run(click(-5, 0.05));
    const garden = plan(get()).rooms.find((r) => r.openKind === 'garden')!;
    expect(garden.label).toBe('Garden');
    expect(get().selection).toEqual({ kind: 'room', id: garden.id });
    expect(plan(get()).walls).toHaveLength(4); // no walls built

    // Open space, finished with Enter.
    run(
      { type: 'setTool', tool: 'area' },
      { type: 'setAreaDefaults', kind: 'open_space' },
      click(6, -3),
      click(10, -3),
      click(10, -0.5),
      { type: 'finish' },
    );
    expect(plan(get()).rooms.filter((r) => r.openKind === 'open_space')).toHaveLength(1);

    // Porch against the south wall: corners on the wall snap onto it. Then cover it.
    run(
      { type: 'setTool', tool: 'area' },
      { type: 'setAreaDefaults', kind: 'porch' },
      click(1.5, 0.05),
      click(1.5, -2),
      click(4.5, -2),
      click(4.5, 0.05),
      { type: 'finish' },
    );
    const porch = plan(get()).rooms.find((r) => r.openKind === 'porch')!;
    expect(porch.polygon.filter((q) => q.y === 0)).toHaveLength(2);
    run(
      { type: 'setCovered', id: porch.id, covered: true },
      { type: 'renameRoom', id: porch.id, label: 'Front porch' },
    );
    expect(plan(get()).rooms.find((r) => r.id === porch.id)).toMatchObject({
      label: 'Front porch',
      covered: true,
    });

    // Devices: a porch light and a light in the garden.
    run({ type: 'setTool', tool: 'device' }, click(3, -1), click(-2.5, 4));
    const devices = plan(get()).devices;
    expect(devices.map((d) => d.roomId)).toEqual([porch.id, garden.id]);

    // Select tool picks the area under the pointer; drag a corner; delete one.
    run({ type: 'setTool', tool: 'select' }, click(8, -2));
    const open = plan(get()).rooms.find((r) => r.openKind === 'open_space')!;
    expect(get().selection).toEqual({ kind: 'room', id: open.id });
    run({ type: 'moveAreaVertex', id: open.id, index: 0, point: { x: 6, y: -4 } });
    expect(plan(get()).rooms.find((r) => r.id === open.id)!.polygon).toContainEqual({
      x: 6,
      y: -4,
    });
    run({ type: 'delete' });
    expect(plan(get()).rooms.some((r) => r.id === open.id)).toBe(false);

    expect(PlanDocSchema.safeParse(plan(get())).success).toBe(true);
    // Undo brings the open space back.
    run({ type: 'undo' });
    expect(plan(get()).rooms.some((r) => r.id === open.id)).toBe(true);
  });

  it('Esc drops the area in progress; a tiny area is refused with a message', () => {
    const { run, click, get } = setup(planWith([]));
    run({ type: 'setTool', tool: 'area' }, click(0, 0), click(1, 0), { type: 'cancel' });
    expect(get().areaPoints).toEqual([]);
    run(click(0, 0), click(0.3, 0), click(0.3, 0.3), { type: 'finish' });
    expect(plan(get()).rooms).toEqual([]);
    expect(get().message).toMatch(/too small/);
  });

  it('turns an AI room with open walls into an open area', () => {
    const ai: Room = { id: 'r-ai', label: 'Porch', polygon: square(20, 0, 3) };
    const { run, get } = setup(planWith(box(0, 0, 10, 8), { rooms: [ai] }));
    expect(looseRoomIds(plan(get())).has('r-ai')).toBe(true);
    run({ type: 'setOpenKind', id: 'r-ai', kind: 'porch' });
    const r = plan(get()).rooms.find((x) => x.id === 'r-ai')!;
    expect(r).toMatchObject({ label: 'Porch', openKind: 'porch', covered: false });
    expect(r.polygon).toEqual(ai.polygon);
    expect(looseRoomIds(plan(get())).has('r-ai')).toBe(false);
  });
});
