import { emptyPlanDoc, PlanDocSchema } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import { deviceAnchor, placeDevice, setDeviceMount, syncDevices } from './devices';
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

  it('syncDevices returns the same plan when nothing changed', () => {
    const p = emptyPlanDoc();
    expect(syncDevices(p)).toBe(p);
  });
});

describe('wall, ceiling and floor mounts', () => {
  /** Wall thickness used by the editor's default wall props. */
  const half = 0.15 / 2;

  it('places a TV on the wall face on the clicked side, in that room', () => {
    const { run, click, get } = setup();
    run({ type: 'setTool', tool: 'device' }, { type: 'setDeviceKind', kind: 'tv' }, click(2, 0.2));
    const [tv] = plan(get()).devices;
    expect(tv).toMatchObject({ kind: 'tv', position: { x: 2, y: half } });
    expect(tv!.mount).toBeUndefined(); // wall is the TV's default mount
    expect(tv!.wallId).toBe(plan(get()).walls.find((w) => w.a.y === 0 && w.b.y === 0)!.id);
    const room = plan(get()).rooms.find((r) => r.id === tv!.roomId)!;
    expect(room.polygon.every((p) => p.x <= 4)).toBe(true);
    expect(valid(get())).toBe(true);
  });

  it('asks for a wall when a wall device is clicked in the middle of a room', () => {
    const { run, click, get } = setup();
    run(
      { type: 'setTool', tool: 'device' },
      { type: 'setDeviceKind', kind: 'switch' },
      click(2, 2),
    );
    expect(plan(get()).devices).toHaveLength(0);
    expect(get().message).toMatch(/Click on a wall/);
  });

  it('places a wall tube light from the tool defaults and a ceiling fan', () => {
    const { run, click, get } = setup();
    run(
      { type: 'setTool', tool: 'device' },
      { type: 'setDeviceDefaults', mount: 'wall', variant: 'tube' },
      click(0.3, 2),
      { type: 'setDeviceKind', kind: 'fan' },
      click(2, 2),
    );
    const [light, fan] = plan(get()).devices;
    expect(light).toMatchObject({
      kind: 'light',
      mount: 'wall',
      variant: 'tube',
      position: { x: half, y: 2 },
    });
    expect(fan).toMatchObject({ kind: 'fan', position: { x: 2, y: 2 } });
    expect(fan!.mount).toBeUndefined();
    expect(valid(get())).toBe(true);
  });

  it('moves a device between ceiling and wall, and changes the light fitting', () => {
    const { run, click, get } = setup();
    run({ type: 'setTool', tool: 'device' }, click(2, 0.6));
    const id = plan(get()).devices[0]!.id;
    run({ type: 'setDeviceMount', id, mount: 'wall' });
    expect(plan(get()).devices[0]).toMatchObject({ mount: 'wall', position: { x: 2, y: half } });
    run({ type: 'setDeviceMount', id, mount: 'ceiling' });
    const back = plan(get()).devices[0]!;
    expect(back.mount).toBeUndefined();
    expect(back.wallId).toBeUndefined();
    expect(back.position).toEqual({ x: 2, y: half + 0.5 });
    run({ type: 'setDeviceVariant', id, variant: 'tube' });
    expect(plan(get()).devices[0]!.variant).toBe('tube');
    run({ type: 'setDeviceVariant', id, variant: 'bulb' });
    expect(plan(get()).devices[0]!.variant).toBeUndefined();
    expect(valid(get())).toBe(true);
  });

  it('slides a dragged wall device along its wall', () => {
    const { run, click, get } = setup();
    run({ type: 'setTool', tool: 'device' }, { type: 'setDeviceKind', kind: 'ac' }, click(2, 0.2));
    const id = plan(get()).devices[0]!.id;
    run({ type: 'moveDevice', id, point: { x: 3, y: 0.7 } });
    expect(plan(get()).devices[0]!.position).toEqual({ x: 3, y: half });
  });

  it('keeps wall devices on a moved wall and falls back when the wall is deleted', () => {
    const { run, click, get } = setup();
    run(
      { type: 'setTool', tool: 'device' },
      { type: 'setDeviceKind', kind: 'tv' },
      click(2, 0.2),
      { type: 'setDeviceKind', kind: 'switch' },
      click(1, 0.2),
    );
    const p0 = plan(get());
    const wall = p0.walls.find((w) => w.a.y === 0 && w.b.y === 0 && Math.max(w.a.x, w.b.x) <= 4)!;
    // Move the wall's ends down by 0.5 m: devices follow its face.
    const moved = {
      ...p0,
      walls: p0.walls.map((w) =>
        w.id === wall.id ? { ...w, a: { ...w.a, y: -0.5 }, b: { ...w.b, y: -0.5 } } : w,
      ),
    };
    const synced = syncDevices(moved);
    expect(synced.devices.map((d) => d.position.y)).toEqual([-0.5 + half, -0.5 + half]);
    // Move it 0.3 m into the room (past the stored points): they stay on the room-side face.
    const inward = syncDevices({
      ...p0,
      walls: p0.walls.map((w) =>
        w.id === wall.id ? { ...w, a: { ...w.a, y: 0.3 }, b: { ...w.b, y: 0.3 } } : w,
      ),
    });
    expect(inward.devices.map((d) => d.position.y)).toEqual([0.3 + half, 0.3 + half]);
    // Wall gone: the TV stands on the floor, the switch (wall only) is removed.
    const gone = syncDevices({ ...p0, walls: p0.walls.filter((w) => w.id !== wall.id) });
    expect(gone.devices).toHaveLength(1);
    expect(gone.devices[0]).toMatchObject({ kind: 'tv', mount: 'floor' });
    expect(gone.devices[0]!.wallId).toBeUndefined();
  });

  it('keeps wall devices when their wall is split, merged or has a wall drawn onto it', () => {
    const { run, click, get } = setup();
    run(
      { type: 'setTool', tool: 'device' },
      { type: 'setDeviceKind', kind: 'switch' },
      click(1, 0.2),
      { type: 'setDeviceKind', kind: 'tv' },
      click(3, 0.2),
    );
    const south = () =>
      plan(get()).walls.filter((w) => w.a.y === 0 && w.b.y === 0 && Math.max(w.a.x, w.b.x) <= 4);
    const onWall = () =>
      plan(get()).devices.map((d) => {
        const w = plan(get()).walls.find((x) => x.id === d.wallId);
        return w ? [d.kind, Math.min(w.a.x, w.b.x), Math.max(w.a.x, w.b.x)] : [d.kind, null];
      });
    // Split at x = 2: each device moves to the piece that holds it.
    run({ type: 'splitWall', id: south()[0]!.id, t: 0.5 });
    expect(south()).toHaveLength(2);
    expect(onWall()).toEqual([
      ['switch', 0, 2],
      ['tv', 2, 4],
    ]);
    expect(plan(get()).devices.map((d) => d.position)).toEqual([
      { x: 1, y: half },
      { x: 3, y: half },
    ]);
    // Merge back: both on the one wall, nothing dropped or remounted.
    run({ type: 'mergeWall', id: south()[0]!.id });
    expect(south()).toHaveLength(1);
    expect(onWall()).toEqual([
      ['switch', 0, 4],
      ['tv', 0, 4],
    ]);
    expect(plan(get()).devices.every((d) => d.mount === undefined)).toBe(true);
    // A wall drawn onto it splits it again: the devices stay on wall pieces.
    run({ type: 'setTool', tool: 'wall' }, click(2, 0), click(2, 2), { type: 'finish' });
    expect(onWall()).toEqual([
      ['switch', 0, 2],
      ['tv', 2, 4],
    ]);
    expect(valid(get())).toBe(true);
  });

  it('keeps wall devices out of door and window spans', () => {
    const { run, click, get } = setup();
    const door = plan(get()).openings[0]!;
    const span = door.widthM / 2;
    // A switch clicked in the doorway of the x = 4 wall goes just past the door's edge.
    run(
      { type: 'setTool', tool: 'device' },
      { type: 'setDeviceKind', kind: 'switch' },
      click(3.8, 2.1),
      { type: 'setDeviceKind', kind: 'tv' },
      click(3.8, 1.9),
    );
    const [sw, tv] = plan(get()).devices;
    expect(sw!.position.x).toBeCloseTo(4 - half);
    expect(sw!.position.y).toBeCloseTo(2 + span + 0.043, 2);
    // A 1.2 m TV clears the door by its half width.
    expect(tv!.position.y).toBeCloseTo(2 - span - 0.6, 2);
    // Dragging the switch into the doorway leaves it beside the door.
    run({ type: 'moveDevice', id: sw!.id, point: { x: 3.8, y: 2 } });
    const moved = plan(get()).devices[0]!;
    expect(Math.abs(moved.position.y - 2)).toBeGreaterThanOrEqual(span);
    expect(valid(get())).toBe(true);
  });

  it('moves a wall device out of a door added or dragged over it', () => {
    const { run, click, get } = setup();
    run(
      { type: 'setTool', tool: 'device' },
      { type: 'setDeviceKind', kind: 'switch' },
      click(1, 0.2),
      { type: 'setTool', tool: 'door' },
      click(1, 0),
    );
    const door = plan(get()).openings.find((o) => o.wallId === plan(get()).devices[0]!.wallId)!;
    const sw = plan(get()).devices[0]!;
    const wall = plan(get()).walls.find((w) => w.id === sw.wallId)!;
    const L = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
    const along = Math.abs(sw.position.x - wall.a.x);
    // Clear of the door span by the switch's half width.
    expect(Math.abs(along - door.t * L)).toBeGreaterThanOrEqual(door.widthM / 2 + 0.043 - 1e-6);
    expect(valid(get())).toBe(true);
  });

  it('saves a sensor with its mount, so it is not read as one saved before mounts', () => {
    const { run, click, get } = setup();
    run(
      { type: 'setTool', tool: 'device' },
      { type: 'setDeviceKind', kind: 'sensor' },
      click(2, 2),
    );
    expect(plan(get()).devices[0]).toMatchObject({ kind: 'sensor', mount: 'ceiling' });
    // A sensor saved before mounts (no mount) can be given one.
    const id = plan(get()).devices[0]!.id;
    const legacy = {
      ...plan(get()),
      devices: plan(get()).devices.map((d) => ({ ...d, mount: undefined })),
    };
    expect(setDeviceMount(legacy, id, 'ceiling')).toMatchObject({
      devices: [{ id, mount: 'ceiling' }],
    });
    expect(valid(get())).toBe(true);
  });

  it('links several devices in one undo step', () => {
    const { run, click, get } = setup();
    run({ type: 'setTool', tool: 'device' }, click(2, 2), click(6, 2));
    const [a, b] = plan(get()).devices;
    run({
      type: 'setDeviceEntities',
      links: new Map([
        [a!.id, 'light.kitchen'],
        [b!.id, 'not an id'],
      ]),
    });
    expect(plan(get()).devices.map((d) => d.entityId)).toEqual(['light.kitchen', null]);
    run({ type: 'undo' });
    expect(plan(get()).devices.map((d) => d.entityId)).toEqual([null, null]);
  });

  it('moves a link from one device to another in one undo step', () => {
    const { run, click, get } = setup();
    run({ type: 'setTool', tool: 'device' }, click(2, 2), click(6, 2));
    const [a, b] = plan(get()).devices;
    run({ type: 'setDeviceEntity', id: a!.id, entityId: 'light.kitchen' });
    run({ type: 'moveDeviceEntity', id: b!.id, entityId: 'light.kitchen' });
    expect(plan(get()).devices.map((d) => d.entityId)).toEqual([null, 'light.kitchen']);
    run({ type: 'undo' });
    expect(plan(get()).devices.map((d) => d.entityId)).toEqual(['light.kitchen', null]);
    // Invalid ids and unknown devices change nothing.
    run({ type: 'moveDeviceEntity', id: b!.id, entityId: 'Not An Id' });
    run({ type: 'moveDeviceEntity', id: 'nope', entityId: 'light.kitchen' });
    expect(plan(get()).devices.map((d) => d.entityId)).toEqual(['light.kitchen', null]);
    expect(valid(get())).toBe(true);
  });
});

describe('wide wall devices near a wall end', () => {
  it('keeps a TV clicked at a wall end whole on the wall', () => {
    const { run, click, get } = setup();
    run(
      { type: 'setTool', tool: 'device' },
      { type: 'setDeviceKind', kind: 'tv' },
      click(0.3, 0.1),
    );
    // Half the TV's 1.2 m width from the wall's start.
    expect(plan(get()).devices[0]!.position).toEqual({ x: 0.6, y: 0.15 / 2 });
  });

  it('keeps a dragged tube light inside the wall ends', () => {
    const { run, click, get } = setup();
    run(
      { type: 'setTool', tool: 'device' },
      { type: 'setDeviceDefaults', mount: 'wall', variant: 'tube' },
      click(0.3, 2),
    );
    const id = plan(get()).devices[0]!.id;
    run({ type: 'moveDevice', id, point: { x: 0.1, y: 3.7 } });
    expect(plan(get()).devices[0]!.position).toEqual({ x: 0.15 / 2, y: 3.4 });
  });
});
