import { emptyPlanDoc, PlanDocSchema, ProjectSchema, type PlanDoc } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import { doc, initState, plan, reduce, type Action, type Ctx, type EditorState } from './model';
import { idGen } from './testUtil';

const floors = [
  { id: 'g', name: 'Ground', index: 0 },
  { id: 'f1', name: 'First', index: 1 },
];

function setup(p: PlanDoc = emptyPlanDoc(), ctxFloors = floors) {
  const ctx: Ctx = { newId: idGen(), floorId: 'g', floors: ctxFloors };
  let s = initState({ plan: p, mPerPx: 0.01, offset: { x: 0, y: 0 } }, ctx);
  const run = (...actions: Action[]) => {
    for (const a of actions) s = reduce(s, a, ctx);
    return s;
  };
  const click = (x: number, y: number, noSnap = false): Action => ({
    type: 'click',
    input: { point: { x, y }, toleranceM: 0.15, noSnap },
  });
  return { run, click, get: (): EditorState => s };
}

describe('editor model: trace a full floor', () => {
  it('scale, walls, doors, windows, stairs, rooms, undo/redo -> valid PlanDoc', () => {
    const { run, click, get } = setup();

    // Scale: two points 5 m apart at 0.01 m/px (500 px) are really 10 m -> 0.02 m/px.
    run({ type: 'setTool', tool: 'scale' }, click(0, 0), click(5, 0), {
      type: 'applyScale',
      lengthM: 10,
    });
    expect(doc(get()).mPerPx).toBeCloseTo(0.02);
    expect(get().tool).toBe('select');

    // Exterior walls: a closed 10 x 8 chain (clicks slightly off, snapping straightens them).
    run(
      { type: 'setTool', tool: 'wall' },
      { type: 'setWallDefaults', props: { exterior: true, thicknessM: 0.25 } },
      click(0, 0),
      click(10, 0.1),
      click(10.05, 8),
      click(0, 8),
      click(0.05, 0.05), // closes on the chain start
    );
    expect(get().wallAnchor).toBeNull();
    expect(plan(get()).walls).toHaveLength(4);
    expect(plan(get()).rooms).toHaveLength(1);

    // Interior wall ending on the exterior walls (T-junctions split them).
    run(
      { type: 'setWallDefaults', props: { exterior: false, thicknessM: 0.1 } },
      click(4, 0.05),
      click(4, 7.97),
      { type: 'finish' },
    );
    expect(plan(get()).walls).toHaveLength(7);
    expect(plan(get()).rooms).toHaveLength(2);

    // Door on the interior wall, window on the south wall.
    run({ type: 'setTool', tool: 'door' }, click(4.05, 3));
    const doorSel = get().selection;
    expect(doorSel?.kind).toBe('opening');
    run({ type: 'setTool', tool: 'window' }, click(7, 0.1), click(20, 20));
    expect(get().message).toMatch(/wall/);
    expect(plan(get()).openings).toHaveLength(2);
    if (doorSel?.kind === 'opening') {
      run(
        { type: 'flipSwing', id: doorSel.id },
        { type: 'patchOpening', id: doorSel.id, patch: { widthM: 1 } },
      );
    }

    // Stair rectangle in the west room.
    run({ type: 'setTool', tool: 'stair' }, click(1, 1, true), click(2, 4, true));
    expect(plan(get()).stairs).toHaveLength(1);
    expect(plan(get()).stairs[0]).toMatchObject({
      fromFloorId: 'g',
      toFloorId: 'f1',
      direction: 'up',
    });

    // Rename the west room.
    run({ type: 'setTool', tool: 'select' }, click(2, 6));
    const roomSel = get().selection;
    expect(roomSel?.kind).toBe('room');
    if (roomSel?.kind === 'room') run({ type: 'renameRoom', id: roomSel.id, label: 'Living' });
    expect(
      plan(get())
        .rooms.map((r) => r.label)
        .sort(),
    ).toEqual(['Living', 'Room 1']);

    const final = plan(get());
    expect(PlanDocSchema.safeParse(final).success).toBe(true);

    // Undo back to the empty plan, then redo everything.
    let steps = 0;
    while (get().history.past.length > 0) {
      run({ type: 'undo' });
      steps++;
    }
    expect(plan(get()).walls).toHaveLength(0);
    for (let i = 0; i < steps; i++) run({ type: 'redo' });
    expect(plan(get())).toEqual(final);

    // The floor as a whole is valid inside a project with both floors.
    const project = ProjectSchema.safeParse({
      id: 'p',
      name: 'Test',
      roof: { type: 'flat', pitchDeg: 0, overhangM: 0 },
      floors: [
        {
          id: 'g',
          index: 0,
          name: 'Ground',
          elevationM: 0,
          imageKey: 'k',
          scale: { mPerPx: doc(get()).mPerPx },
          offset: doc(get()).offset,
          plan: final,
        },
        {
          id: 'f1',
          index: 1,
          name: 'First',
          elevationM: 2.8,
          imageKey: 'k2',
          scale: { mPerPx: 0.02 },
          offset: { x: 0, y: 0 },
          plan: emptyPlanDoc(),
        },
      ],
    });
    expect(project.success).toBe(true);
  });
});

describe('editor model: details', () => {
  it('rescales traced geometry when the scale changes later', () => {
    const { run, click, get } = setup();
    run({ type: 'setTool', tool: 'wall' }, click(0, 0), click(2, 0), { type: 'finish' });
    run({ type: 'setTool', tool: 'scale' }, click(0, 0), click(2, 0), {
      type: 'applyScale',
      lengthM: 3,
    });
    expect(plan(get()).walls[0]!.b).toEqual({ x: 3, y: 0 });
  });

  it('blocks stairs when there is no other floor', () => {
    const { run, get } = setup(emptyPlanDoc(), [floors[0]!]);
    run({ type: 'setTool', tool: 'stair' });
    expect(get().tool).toBe('select');
    expect(get().message).toMatch(/another floor/);
  });

  it('draws a polygon stair, closed by clicking the first point', () => {
    const { run, click, get } = setup();
    run(
      { type: 'setTool', tool: 'stairPoly' },
      click(0, 0, true),
      click(3, 0, true),
      click(3, 1, true),
      click(1, 2, true),
      click(0.05, 0.05, true),
    );
    expect(plan(get()).stairs[0]!.polygon).toHaveLength(4);
  });

  it('moves a junction, deletes, sets offset, and keeps selection valid after undo', () => {
    const { run, click, get } = setup();
    run({ type: 'setTool', tool: 'wall' }, click(0, 0), click(4, 0), click(4, 3), {
      type: 'finish',
    });
    run({ type: 'moveVertex', from: { x: 4, y: 0 }, to: { x: 5, y: 0 } });
    expect(plan(get()).walls.every((w) => w.a.x === 5 || w.b.x === 5)).toBe(true);
    const id = plan(get()).walls[0]!.id;
    run(
      { type: 'setTool', tool: 'select' },
      { type: 'select', selection: { kind: 'wall', id } },
      { type: 'delete' },
    );
    expect(plan(get()).walls).toHaveLength(1);
    expect(get().selection).toBeNull();
    run({ type: 'setOffset', offset: { x: 1.23456, y: -2 } });
    expect(doc(get()).offset).toEqual({ x: 1.2346, y: -2 });
    run({ type: 'undo' }, { type: 'undo' });
    expect(plan(get()).walls).toHaveLength(2);
  });

  it('splits and merges a selected wall', () => {
    const { run, click, get } = setup();
    run({ type: 'setTool', tool: 'wall' }, click(0, 0), click(4, 0), { type: 'finish' });
    const id = plan(get()).walls[0]!.id;
    run({ type: 'splitWall', id, t: 0.5 });
    expect(plan(get()).walls).toHaveLength(2);
    expect(get().selection?.kind).toBe('wall');
    const sel = get().selection;
    if (sel?.kind === 'wall') run({ type: 'mergeWall', id: sel.id });
    expect(plan(get()).walls).toHaveLength(1);
  });

  it('cancel clears a draft first, then the selection', () => {
    const { run, click, get } = setup();
    run({ type: 'setTool', tool: 'wall' }, click(0, 0));
    expect(get().wallAnchor).not.toBeNull();
    run({ type: 'cancel' });
    expect(get().wallAnchor).toBeNull();
  });
});
