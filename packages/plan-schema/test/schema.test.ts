import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FLOOR_HEIGHT_M,
  DEVICE_KIND_DOMAINS,
  DeviceKindSchema,
  FloorSchema,
  OpeningSchema,
  PlanDocSchema,
  ProjectSchema,
  WallSchema,
  deviceMount,
  emptyPlanDoc,
  isOpenArea,
  type FloorInput,
  type PlanDoc,
  type ProjectInput,
} from '../src/index.js';

function samplePlan(): PlanDoc {
  return {
    version: 1,
    walls: [
      {
        id: 'w1',
        a: { x: 0, y: 0 },
        b: { x: 5, y: 0 },
        thicknessM: 0.2,
        exterior: true,
        source: 'ai',
      },
      {
        id: 'w2',
        a: { x: 5, y: 0 },
        b: { x: 5, y: 4 },
        thicknessM: 0.1,
        exterior: false,
        source: 'user',
      },
    ],
    openings: [
      {
        id: 'o1',
        wallId: 'w1',
        kind: 'door',
        t: 0.5,
        widthM: 0.9,
        heightM: 2.1,
        sillM: 0,
        hinge: 'start',
        swing: 'left',
      },
    ],
    stairs: [],
    rooms: [
      {
        id: 'r1',
        label: 'Kitchen',
        polygon: [
          { x: 0, y: 0 },
          { x: 5, y: 0 },
          { x: 5, y: 4 },
        ],
      },
    ],
    devices: [
      {
        id: 'd1',
        kind: 'door',
        position: { x: 2.5, y: 0 },
        roomId: 'r1',
        entityId: 'binary_sensor.kitchen_door',
        openingId: 'o1',
      },
      {
        id: 'd2',
        kind: 'light',
        position: { x: 2, y: 2 },
        roomId: 'r1',
        entityId: 'light.kitchen',
      },
    ],
  };
}

function sampleFloor(id: string, index: number): FloorInput {
  return {
    id,
    index,
    name: `Floor ${index}`,
    elevationM: index * 2.8,
    imageKey: `plans/${id}.png`,
    scale: { mPerPx: 0.01 },
    offset: { x: 0, y: 0 },
    plan: samplePlan(),
  };
}

function sampleProject(): ProjectInput {
  const f0 = sampleFloor('f0', 0);
  const plan0 = f0.plan as PlanDoc;
  plan0.stairs.push({
    id: 's1',
    polygon: [
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 2, y: 3 },
      { x: 1, y: 3 },
    ],
    treads: 14,
    direction: 'up',
    fromFloorId: 'f0',
    toFloorId: 'f1',
  });
  return {
    id: 'p1',
    name: 'Demo house',
    roof: { type: 'hip', pitchDeg: 30, overhangM: 0.4 },
    floors: [f0, sampleFloor('f1', 1)],
  };
}

describe('PlanDocSchema', () => {
  it('accepts a valid plan', () => {
    expect(PlanDocSchema.parse(samplePlan())).toEqual(samplePlan());
  });

  it('accepts the empty plan helper', () => {
    expect(PlanDocSchema.safeParse(emptyPlanDoc()).success).toBe(true);
  });

  it('rejects an unknown version', () => {
    expect(PlanDocSchema.safeParse({ ...samplePlan(), version: 2 }).success).toBe(false);
  });

  it('rejects an opening on an unknown wall', () => {
    const plan = samplePlan();
    plan.openings[0]!.wallId = 'missing';
    const result = PlanDocSchema.safeParse(plan);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['openings', 0, 'wallId']);
  });

  it('rejects a device on an unknown opening', () => {
    const plan = samplePlan();
    plan.devices[0]!.openingId = 'missing';
    const result = PlanDocSchema.safeParse(plan);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['devices', 0, 'openingId']);
  });

  it('rejects duplicate ids', () => {
    const plan = samplePlan();
    plan.walls[1]!.id = 'w1';
    const result = PlanDocSchema.safeParse(plan);
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.message.includes('Duplicate walls id'))).toBe(true);
  });

  it('rejects a zero-length wall', () => {
    const plan = samplePlan();
    plan.walls[0]!.b = { x: 0, y: 0 };
    expect(PlanDocSchema.safeParse(plan).success).toBe(false);
  });

  it('rejects a room polygon with fewer than 3 points', () => {
    const plan = samplePlan();
    plan.rooms[0]!.polygon = plan.rooms[0]!.polygon.slice(0, 2);
    expect(PlanDocSchema.safeParse(plan).success).toBe(false);
  });
});

describe('WallSchema', () => {
  it('rejects non-positive thickness and unknown source', () => {
    const wall = samplePlan().walls[0]!;
    expect(WallSchema.safeParse({ ...wall, thicknessM: 0 }).success).toBe(false);
    expect(WallSchema.safeParse({ ...wall, source: 'import' }).success).toBe(false);
  });

  it('rejects non-finite coordinates', () => {
    const wall = samplePlan().walls[0]!;
    expect(WallSchema.safeParse({ ...wall, a: { x: Number.NaN, y: 0 } }).success).toBe(false);
  });
});

describe('OpeningSchema', () => {
  const opening = () => samplePlan().openings[0]!;

  it('keeps t within 0..1', () => {
    expect(OpeningSchema.safeParse({ ...opening(), t: 0 }).success).toBe(true);
    expect(OpeningSchema.safeParse({ ...opening(), t: 1 }).success).toBe(true);
    expect(OpeningSchema.safeParse({ ...opening(), t: 1.01 }).success).toBe(false);
    expect(OpeningSchema.safeParse({ ...opening(), t: -0.1 }).success).toBe(false);
  });

  it('accepts every AI opening kind and rejects others', () => {
    for (const kind of [
      'door',
      'sliding_door',
      'double_door',
      'garage_door',
      'window',
      'opening',
    ]) {
      expect(OpeningSchema.safeParse({ ...opening(), kind }).success).toBe(true);
    }
    expect(OpeningSchema.safeParse({ ...opening(), kind: 'skylight' }).success).toBe(false);
  });
});

describe('FloorSchema', () => {
  it('defaults heightM to 2.8', () => {
    const floor = FloorSchema.parse(sampleFloor('f0', 0));
    expect(floor.heightM).toBe(DEFAULT_FLOOR_HEIGHT_M);
  });

  it('keeps an explicit heightM', () => {
    expect(FloorSchema.parse({ ...sampleFloor('f0', 0), heightM: 3.1 }).heightM).toBe(3.1);
  });

  it('rejects a non-positive scale', () => {
    expect(FloorSchema.safeParse({ ...sampleFloor('f0', 0), scale: { mPerPx: 0 } }).success).toBe(
      false,
    );
  });
});

describe('ProjectSchema', () => {
  it('accepts a two-floor project with a stair', () => {
    const project = ProjectSchema.parse(sampleProject());
    expect(project.floors).toHaveLength(2);
    expect(project.floors[0]!.plan.stairs[0]!.toFloorId).toBe('f1');
  });

  it('rejects a stair to an unknown floor', () => {
    const project = sampleProject();
    project.floors = project.floors.slice(0, 1);
    const result = ProjectSchema.safeParse(project);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['floors', 0, 'plan', 'stairs', 0, 'toFloorId']);
  });

  it('rejects an unknown roof type and a 90 degree pitch', () => {
    const project = sampleProject();
    expect(
      ProjectSchema.safeParse({ ...project, roof: { ...project.roof, type: 'mansard' } }).success,
    ).toBe(false);
    expect(
      ProjectSchema.safeParse({ ...project, roof: { ...project.roof, pitchDeg: 90 } }).success,
    ).toBe(false);
  });
});

describe('Device references', () => {
  it('rejects a device in an unknown room', () => {
    const plan = samplePlan();
    plan.devices[1]!.roomId = 'missing';
    const result = PlanDocSchema.safeParse(plan);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['devices', 1, 'roomId']);
  });

  it('requires an opening for door devices', () => {
    const plan = samplePlan();
    delete plan.devices[0]!.openingId;
    const result = PlanDocSchema.safeParse(plan);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['devices', 0, 'openingId']);
  });

  it('accepts an unlinked device and rejects a malformed entity id', () => {
    const plan = samplePlan();
    plan.devices[1]!.entityId = null;
    expect(PlanDocSchema.safeParse(plan).success).toBe(true);
    for (const bad of ['', 'kitchen', 'light.Kitchen Lamp', '.kitchen']) {
      plan.devices[1]!.entityId = bad;
      expect(PlanDocSchema.safeParse(plan).success).toBe(false);
    }
  });
});

describe('Device mounts', () => {
  it('accepts kinds with their default mount and a wall mount with a wall', () => {
    const plan = samplePlan();
    plan.devices.push(
      { id: 'd3', kind: 'fan', position: { x: 2, y: 2 }, roomId: 'r1', entityId: null },
      {
        id: 'd4',
        kind: 'tv',
        position: { x: 2, y: 0.1 },
        roomId: 'r1',
        entityId: 'media_player.tv',
        wallId: 'w1',
      },
      {
        id: 'd5',
        kind: 'light',
        position: { x: 1, y: 0.1 },
        roomId: 'r1',
        entityId: null,
        mount: 'wall',
        wallId: 'w1',
        variant: 'tube',
      },
    );
    expect(PlanDocSchema.safeParse(plan).success).toBe(true);
  });

  it('requires a known wall for wall mounts', () => {
    const plan = samplePlan();
    plan.devices.push({
      id: 'd3',
      kind: 'switch',
      position: { x: 2, y: 0 },
      roomId: 'r1',
      entityId: null,
    });
    let r = PlanDocSchema.safeParse(plan);
    expect(r.error?.issues[0]?.path).toEqual(['devices', 2, 'wallId']);
    plan.devices[2]!.wallId = 'missing';
    r = PlanDocSchema.safeParse(plan);
    expect(r.error?.issues[0]?.message).toMatch(/unknown wall/);
  });

  it('rejects a mount the kind does not allow, a stray wall and a variant on a non-light', () => {
    const plan = samplePlan();
    plan.devices[1]!.mount = 'floor';
    expect(PlanDocSchema.safeParse(plan).error?.issues[0]?.path).toEqual(['devices', 1, 'mount']);
    plan.devices[1]!.mount = 'ceiling';
    plan.devices[1]!.wallId = 'w1';
    expect(PlanDocSchema.safeParse(plan).error?.issues[0]?.path).toEqual(['devices', 1, 'wallId']);
    delete plan.devices[1]!.wallId;
    plan.devices[0]!.variant = 'tube';
    expect(PlanDocSchema.safeParse(plan).error?.issues[0]?.path).toEqual(['devices', 0, 'variant']);
  });

  it('gives every kind a domain list and a default mount helper', () => {
    for (const k of DeviceKindSchema.options)
      expect(DEVICE_KIND_DOMAINS[k].length).toBeGreaterThan(0);
    expect(deviceMount({ kind: 'tv' })).toBe('wall');
    expect(deviceMount({ kind: 'door' })).toBeUndefined();
    expect(deviceMount({ kind: 'light', mount: 'wall' })).toBe('wall');
  });
});

describe('Project floor rules', () => {
  it('rejects duplicate floor indexes', () => {
    const project = sampleProject();
    project.floors[1]!.index = 0;
    const result = ProjectSchema.safeParse(project);
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.message === 'Duplicate floor index 0')).toBe(true);
  });

  it('requires a floor 0 when there are floors', () => {
    const project = sampleProject();
    project.floors[0]!.index = 2;
    expect(ProjectSchema.safeParse(project).success).toBe(false);
    expect(ProjectSchema.safeParse({ ...project, floors: [] }).success).toBe(true);
  });

  it('rejects a stair that starts and ends on the same floor', () => {
    const project = sampleProject();
    (project.floors[0]!.plan as PlanDoc).stairs[0]!.toFloorId = 'f0';
    expect(ProjectSchema.safeParse(project).success).toBe(false);
  });

  it('rejects a stair on a floor it does not connect', () => {
    const project = sampleProject();
    const stair = (project.floors[0]!.plan as PlanDoc).stairs.pop()!;
    (project.floors[1]!.plan as PlanDoc).stairs.push({
      ...stair,
      fromFloorId: 'f1',
      toFloorId: 'f2',
    });
    project.floors.push(sampleFloor('f2', 2));
    (project.floors[0]!.plan as PlanDoc).stairs.push({
      ...stair,
      fromFloorId: 'f1',
      toFloorId: 'f2',
    });
    const result = ProjectSchema.safeParse(project);
    expect(result.success).toBe(false);
    expect(result.error?.issues).toHaveLength(1);
    expect(result.error?.issues[0]?.path).toEqual(['floors', 0, 'plan', 'stairs', 0]);
  });
});

describe('Open areas', () => {
  const square = [
    { x: 6, y: 0 },
    { x: 9, y: 0 },
    { x: 9, y: 3 },
  ];

  it('loads a plan saved before open areas (rooms without openKind)', () => {
    const plan = samplePlan();
    const parsed = PlanDocSchema.parse(plan);
    expect(parsed.rooms.every((r) => r.openKind === undefined && !isOpenArea(r))).toBe(true);
  });

  it('accepts a garden, an open space and a covered porch, and devices in them', () => {
    const plan = samplePlan();
    plan.rooms.push(
      { id: 'g', label: 'Garden', polygon: square, openKind: 'garden' },
      { id: 'o', label: 'Open space', polygon: square, openKind: 'open_space' },
      { id: 'p', label: 'Porch', polygon: square, openKind: 'porch', covered: true },
    );
    plan.devices[1]!.roomId = 'p';
    const parsed = PlanDocSchema.parse(plan);
    expect(parsed.rooms.filter(isOpenArea).map((r) => r.id)).toEqual(['g', 'o', 'p']);
    expect(parsed.rooms.find((r) => r.id === 'p')?.covered).toBe(true);
  });

  it('rejects an unknown kind and a cover on anything but a porch', () => {
    const plan = samplePlan();
    plan.rooms.push({ id: 'x', label: 'X', polygon: square, openKind: 'pool' as never });
    expect(PlanDocSchema.safeParse(plan).success).toBe(false);

    const garden = samplePlan();
    garden.rooms.push({ id: 'g', label: 'G', polygon: square, openKind: 'garden', covered: true });
    const r = PlanDocSchema.safeParse(garden);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(['rooms', 1, 'covered']);

    const room = samplePlan();
    room.rooms[0]!.covered = false;
    expect(PlanDocSchema.safeParse(room).success).toBe(false);
  });

  it('accepts an uncovered porch (covered false)', () => {
    const plan = samplePlan();
    plan.rooms.push({ id: 'p', label: 'P', polygon: square, openKind: 'porch', covered: false });
    expect(PlanDocSchema.safeParse(plan).success).toBe(true);
  });
});
