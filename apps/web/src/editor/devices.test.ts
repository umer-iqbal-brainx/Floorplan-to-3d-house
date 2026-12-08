import { emptyPlanDoc, PlanDocSchema } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import { deviceAnchor, placeDevice, syncDoorDevices } from './devices';
import { doc, initState, plan, reduce, type Action, type Ctx, type EditorState } from './model';
import { idGen } from './testUtil';

/** Two rooms (0..4 and 4..8 by 4 m) split by an interior wall with a door at its middle. */
function setup() {
  const ctx: Ctx = { newId: idGen(), floorId: 'g', floors: [{ id: 'g', name: 'G', index: 0 }] };
  let s = initState({ plan: emptyPlanDoc(), mPerPx: 0.01, offset: { x: 0, y: 0 } }, ctx);
  const run = (...actions: Action[]) => {
    for (const a of actions) s = reduce(s, a, ctx);
    return s;
  };
  const click = (x: number, y: number): Action => ({
    type: 'click',
    input: { point: { x, y }, toleranceM: 0.15, noSnap: true },
  });
  run(
    { type: 'setTool', tool: 'wall' },
    click(0, 0),
    click(8, 0),
    click(8, 4),
    click(0, 4),
    click(0, 0),
    click(4, 0),
    click(4, 4),
    { type: 'finish' },
    { type: 'setTool', tool: 'door' },
    click(4, 2),
  );
  const get = (): EditorState => s;
  return { run, click, get };
}

const valid = (s: EditorState) => PlanDocSchema.safeParse(plan(s)).success;

describe('device tool', () => {
  it('places a light in the room under the pointer and links an entity', () => {
    const { run, click, get } = setup();
    expect(plan(get()).rooms).toHaveLength(2);
    run({ type: 'setTool', tool: 'device' }, click(2, 2));
    const [light] = plan(get()).devices;
    expect(light).toMatchObject({ kind: 'light', position: { x: 2, y: 2 }, entityId: null });
    const room = plan(get()).rooms.find((r) => r.id === light!.roomId)!;
    expect(room.polygon.every((p) => p.x <= 4)).toBe(true);
    expect(get().selection).toEqual({ kind: 'device', id: light!.id });

    run({ type: 'setDeviceEntity', id: light!.id, entityId: 'light.living_room' });
    expect(plan(get()).devices[0]!.entityId).toBe('light.living_room');
    // Invalid ids are ignored; null unlinks.
    run({ type: 'setDeviceEntity', id: light!.id, entityId: 'Not An Id' });
    expect(plan(get()).devices[0]!.entityId).toBe('light.living_room');
    run({ type: 'setDeviceEntity', id: light!.id, entityId: null });
    expect(plan(get()).devices[0]!.entityId).toBeNull();
    expect(valid(get())).toBe(true);
  });

  it('refuses a light outside every room', () => {
    const { run, click, get } = setup();
    run({ type: 'setTool', tool: 'device' }, click(10, 10));
    expect(plan(get()).devices).toHaveLength(0);
    expect(get().message).toMatch(/inside a room/);
  });

  it('clicking an existing marker selects it instead of adding another', () => {
    const { run, click, get } = setup();
    run({ type: 'setTool', tool: 'device' }, click(2, 2), { type: 'select', selection: null });
    run(click(2.05, 2));
    expect(plan(get()).devices).toHaveLength(1);
    expect(get().selection?.kind).toBe('device');
  });

  it('attaches a door sensor to the door opening, one per door', () => {
    const { run, click, get } = setup();
    const opening = plan(get()).openings[0]!;
    run(
      { type: 'setTool', tool: 'device' },
      { type: 'setDeviceKind', kind: 'door' },
      click(4.2, 2.1),
    );
    const [door] = plan(get()).devices;
    expect(door).toMatchObject({ kind: 'door', openingId: opening.id, entityId: null });
    expect(door!.position.x).toBeCloseTo(4);
    expect(door!.position.y).toBeCloseTo(2);
    expect(valid(get())).toBe(true);

    run({ type: 'select', selection: null }, click(4.3, 2.2));
    expect(plan(get()).devices).toHaveLength(1);

    // Away from any door: refused with a hint.
    run(click(2, 2));
    expect(plan(get()).devices).toHaveLength(1);
    expect(get().message).toMatch(/door/);
  });

  it('door sensors follow their door and go when it is deleted; undo brings both back', () => {
    const { run, click, get } = setup();
    const opening = plan(get()).openings[0]!;
    run({ type: 'setTool', tool: 'device' }, { type: 'setDeviceKind', kind: 'door' }, click(4, 2));
    run({ type: 'moveOpening', id: opening.id, point: { x: 4, y: 1 } });
    const door = plan(get()).devices[0]!;
    expect(door.position.y).toBeCloseTo(1);
    expect(deviceAnchor(plan(get()), door).y).toBeCloseTo(1);

    run({ type: 'select', selection: { kind: 'opening', id: opening.id } }, { type: 'delete' });
    expect(plan(get()).devices).toHaveLength(0);
    expect(valid(get())).toBe(true);
    run({ type: 'undo' });
    expect(plan(get()).devices).toHaveLength(1);
  });

  it('drops a door sensor when its opening becomes a window', () => {
    const { run, click, get } = setup();
    const opening = plan(get()).openings[0]!;
    run({ type: 'setTool', tool: 'device' }, { type: 'setDeviceKind', kind: 'door' }, click(4, 2), {
      type: 'patchOpening',
      id: opening.id,
      patch: { kind: 'window' },
    });
    expect(plan(get()).devices).toHaveLength(0);
  });

  it('moves a light into another room, never outside the rooms; doors do not move', () => {
    const { run, click, get } = setup();
    run({ type: 'setTool', tool: 'device' }, click(2, 2));
    const id = plan(get()).devices[0]!.id;
    const before = plan(get()).devices[0]!.roomId;
    run({ type: 'moveDevice', id, point: { x: 6, y: 3 } });
    const moved = plan(get()).devices[0]!;
    expect(moved.position).toEqual({ x: 6, y: 3 });
    expect(moved.roomId).not.toBe(before);
    run({ type: 'moveDevice', id, point: { x: 20, y: 3 } });
    expect(plan(get()).devices[0]!.position).toEqual({ x: 6, y: 3 });
  });

  it('deletes the selected device', () => {
    const { run, click, get } = setup();
    run({ type: 'setTool', tool: 'device' }, click(2, 2), { type: 'delete' });
    expect(plan(get()).devices).toHaveLength(0);
    expect(get().selection).toBeNull();
    expect(doc(get()).plan.devices).toEqual([]);
  });

  it('keeps devices on a rescale (positions scale with the plan)', () => {
    const { run, click, get } = setup();
    run({ type: 'setTool', tool: 'device' }, click(2, 2));
    run({ type: 'setTool', tool: 'scale' }, click(0, 0), click(8, 0), {
      type: 'applyScale',
      lengthM: 16,
    });
    expect(plan(get()).devices[0]!.position).toEqual({ x: 4, y: 4 });
    expect(valid(get())).toBe(true);
  });
});

describe('device helpers', () => {
  it('placeDevice needs rooms', () => {
    const r = placeDevice(emptyPlanDoc(), 'sensor', { x: 0, y: 0 }, 'd1', 0.1);
    expect('error' in r).toBe(true);
  });

  it('syncDoorDevices returns the same plan when nothing changed', () => {
    const p = emptyPlanDoc();
    expect(syncDoorDevices(p)).toBe(p);
  });
});
