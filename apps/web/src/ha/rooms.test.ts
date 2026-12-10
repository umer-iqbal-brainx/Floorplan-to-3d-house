import { openAreasFixture, twoFloorFixture } from '@floorplan/geometry';
import type { Project } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import { HaProblem } from './errors';
import { type RegistrySnapshot, nameKey, planRoomSync, syncHaRooms } from './rooms';

const empty = (): RegistrySnapshot => ({ floors: [], areas: [], entities: [], devices: [] });

/** Fixture plus a second floor room named like a ground floor one. */
function project(): Project {
  const p = twoFloorFixture();
  const [f0, f1] = p.floors;
  f1!.plan.rooms.push({ ...f0!.plan.rooms[0]!, id: 'r-upper-dup' });
  return p;
}

function linked(p: Project) {
  return p.floors.flatMap((f) =>
    f.plan.devices.filter((d) => d.entityId).map((d) => ({ floor: f, device: d })),
  );
}

describe('planRoomSync', () => {
  it('creates every floor and named room on an empty HA', () => {
    const p = project();
    const plan = planRoomSync(p, empty());
    expect(plan.floors.map((f) => [f.name, f.level, 'create' in f.ha])).toEqual(
      [...p.floors].sort((a, b) => a.index - b.index).map((f) => [f.name, f.index, true]),
    );
    const dupLabel = p.floors[0]!.plan.rooms[0]!.label;
    // The shared label gets the floor name on both floors; the others keep their label.
    expect(plan.areas.map((a) => a.name)).toContain(`${dupLabel} (${p.floors[0]!.name})`);
    expect(plan.areas.map((a) => a.name)).toContain(`${dupLabel} (${p.floors[1]!.name})`);
    expect(plan.areas.every((a) => 'create' in a.ha && !a.setFloor)).toBe(true);
    // No registry entries: nothing to assign.
    expect(plan.assign).toEqual([]);
    expect(plan.skipped.every((s) => s.reason !== 'has-area')).toBe(true);
  });

  it('reuses floors and areas by name, ignoring case and spaces', () => {
    const p = twoFloorFixture();
    const f0 = p.floors[0]!;
    const room = f0.plan.rooms[0]!;
    const snap = empty();
    snap.floors.push({ floor_id: 'ground', name: ` ${f0.name.toUpperCase()} `, level: 0 });
    snap.areas.push({ area_id: 'a1', name: room.label.toLowerCase(), floor_id: null });
    const plan = planRoomSync(p, snap);
    expect(plan.floors.find((f) => f.floorId === f0.id)!.ha).toEqual({ id: 'ground' });
    const area = plan.areas.find((a) => nameKey(a.name) === nameKey(room.label))!;
    expect(area.ha).toEqual({ id: 'a1' });
    expect(area.setFloor).toBe(true);
  });

  it('leaves a reused area on its own floor', () => {
    const p = twoFloorFixture();
    const room = p.floors[0]!.plan.rooms[0]!;
    const snap = empty();
    snap.areas.push({ area_id: 'a1', name: room.label, floor_id: 'attic' });
    const area = planRoomSync(p, snap).areas.find((a) => a.name === room.label)!;
    expect(area.setFloor).toBe(false);
  });

  it('fills an empty area only, never moving an entity or its device', () => {
    const p = twoFloorFixture();
    const [a, b] = linked(p);
    expect(a && b).toBeTruthy();
    const snap = empty();
    snap.entities.push(
      { entity_id: a!.device.entityId!, area_id: null, device_id: 'dev1' },
      { entity_id: b!.device.entityId!, area_id: null, device_id: 'dev2' },
    );
    snap.devices.push({ id: 'dev1', area_id: null }, { id: 'dev2', area_id: 'garage' });
    const plan = planRoomSync(p, snap);
    expect(plan.assign.map((x) => x.entityId)).toEqual([a!.device.entityId]);
    expect(plan.skipped).toContainEqual({ entityId: b!.device.entityId, reason: 'has-area' });
  });

  it('places the HA device when there is one, else the entity', () => {
    const p = twoFloorFixture();
    const [a, b] = linked(p);
    const snap = empty();
    snap.entities.push(
      { entity_id: a!.device.entityId!, area_id: null, device_id: 'dev1' },
      { entity_id: b!.device.entityId!, area_id: null, device_id: null },
    );
    snap.devices.push({ id: 'dev1', area_id: null });
    const plan = planRoomSync(p, snap);
    expect(plan.assign.map((x) => [x.entityId, x.deviceId])).toEqual([
      [a!.device.entityId, 'dev1'],
      [b!.device.entityId, null],
    ]);
  });

  it('does not put one HA device in two rooms', () => {
    const p = twoFloorFixture();
    const [a, b] = linked(p);
    // Put b in another named room of its floor.
    b!.device.roomId = b!.floor.plan.rooms.find((r) => r.id !== a!.device.roomId && r.label)!.id;
    const snap = empty();
    snap.entities.push(
      { entity_id: a!.device.entityId!, area_id: null, device_id: 'dev1' },
      { entity_id: b!.device.entityId!, area_id: null, device_id: 'dev1' },
    );
    snap.devices.push({ id: 'dev1', area_id: null });
    const plan = planRoomSync(p, snap);
    expect(plan.assign.map((x) => x.entityId)).toEqual([a!.device.entityId]);
    expect(plan.skipped).toContainEqual({
      entityId: b!.device.entityId,
      reason: 'device-elsewhere',
    });
  });

  it('skips entities without a registry entry or a named room', () => {
    const p = twoFloorFixture();
    const [a, b] = linked(p);
    // An unnamed room has no area.
    const room = a!.floor.plan.rooms.find((r) => r.id === a!.device.roomId)!;
    a!.floor.plan.rooms.push({ ...room, id: 'r-unnamed', label: '  ' });
    a!.device.roomId = 'r-unnamed';
    const plan = planRoomSync(p, empty());
    expect(plan.skipped).toEqual(
      expect.arrayContaining([
        { entityId: a!.device.entityId, reason: 'no-room' },
        { entityId: b!.device.entityId, reason: 'no-registry-entry' },
      ]),
    );
  });
});

describe('names', () => {
  it('compares names the way Home Assistant does', () => {
    expect(nameKey(' Living  Room ')).toBe(nameKey('livingroom'));
    expect(nameKey('Cafe\u0301')).toBe(nameKey('Café'));
  });

  it('reuses an HA area whose name differs only by spaces', () => {
    const p = twoFloorFixture();
    const room = p.floors[0]!.plan.rooms[0]!;
    room.label = 'Living room';
    const snap = empty();
    snap.areas.push({ area_id: 'a1', name: 'Livingroom', floor_id: null });
    expect(planRoomSync(p, snap).areas.find((a) => a.name === 'Living room')!.ha).toEqual({
      id: 'a1',
    });
  });

  it('makes repeated floor names unique for HA', () => {
    const p = project();
    for (const f of p.floors) f.name = 'Floor';
    const plan = planRoomSync(p, empty());
    const floorNames = plan.floors.map((f) => f.name);
    expect(new Set(floorNames.map(nameKey)).size).toBe(floorNames.length);
    expect(floorNames).toEqual(p.floors.map((f) => `Floor (${f.index})`));
    // Area names stay unique too.
    const areaNames = plan.areas.map((a) => nameKey(a.name));
    expect(new Set(areaNames).size).toBe(areaNames.length);
  });
});

describe('repeated room names', () => {
  it('keeps two same-name rooms on one floor as two areas', () => {
    // The fixture's first floor has two rooms called Bedroom.
    const plan = planRoomSync(twoFloorFixture(), empty());
    expect(plan.areas.map((a) => a.name)).toEqual(expect.arrayContaining(['Bedroom', 'Bedroom 2']));
  });

  it('puts devices of two same-name rooms in their own area', () => {
    const p = twoFloorFixture();
    const f1 = p.floors[1]!;
    const light = p.floors[0]!.plan.devices.find((d) => d.kind === 'light')!;
    f1.plan.devices.push(
      { ...light, id: 'd1', roomId: 'r-bed1', entityId: 'light.bed_one' },
      { ...light, id: 'd2', roomId: 'r-bed2', entityId: 'light.bed_two' },
    );
    const snap = empty();
    for (const id of ['light.bed_one', 'light.bed_two']) {
      snap.entities.push({ entity_id: id, area_id: null, device_id: null });
    }
    const assign = new Map(planRoomSync(p, snap).assign.map((x) => [x.entityId, x.area]));
    expect(assign.get('light.bed_one')).toBe(nameKey('Bedroom'));
    expect(assign.get('light.bed_two')).toBe(nameKey('Bedroom 2'));
  });

  it('does not number a room into the name of another room', () => {
    const p = twoFloorFixture();
    // Bedroom, Bedroom, and a room really called Bedroom 2.
    p.floors[1]!.plan.rooms[2]!.label = 'Bedroom 2';
    const names = planRoomSync(p, empty()).areas.map((a) => a.name);
    expect(names).toEqual(expect.arrayContaining(['Bedroom', 'Bedroom 3', 'Bedroom 2']));
    expect(names).not.toContain('Bedroom 2 2');
  });
});

describe('syncHaRooms', () => {
  it('creates floors, then areas on them, then fills empty entity areas', async () => {
    const p = twoFloorFixture();
    const [a] = linked(p);
    const calls: { type: string; [k: string]: unknown }[] = [];
    let n = 0;
    const ws = async <T>(msg: { type: string; [k: string]: unknown }): Promise<T> => {
      calls.push(msg);
      switch (msg.type) {
        case 'config/floor_registry/list':
        case 'config/area_registry/list':
        case 'config/device_registry/list':
          return [] as T;
        case 'config/entity_registry/list':
          return [{ entity_id: a!.device.entityId, area_id: null, device_id: null }] as T;
        case 'config/floor_registry/create':
          return { floor_id: `fl${++n}`, name: msg.name, level: msg.level } as T;
        case 'config/area_registry/create':
          return { area_id: `ar${++n}`, name: msg.name, floor_id: msg.floor_id } as T;
        default:
          return {} as T;
      }
    };
    const result = await syncHaRooms(p, ws);
    expect(result.floorsCreated).toHaveLength(p.floors.length);
    const writes = calls.filter((c) => !c.type.endsWith('/list'));
    const kinds = writes.map((c) => c.type);
    // Floors before areas before entities.
    expect(kinds.lastIndexOf('config/floor_registry/create')).toBeLessThan(
      kinds.indexOf('config/area_registry/create'),
    );
    expect(kinds.at(-1)).toBe('config/entity_registry/update');
    // Every new area points at a floor created here.
    for (const c of writes.filter((w) => w.type === 'config/area_registry/create')) {
      expect(String(c.floor_id)).toMatch(/^fl\d+$/);
    }
    expect(result.entitiesAssigned).toEqual([a!.device.entityId]);
  });

  it('places devices, not their entities, and keeps going when HA refuses one', async () => {
    const p = twoFloorFixture();
    const [a, b] = linked(p);
    const calls: { type: string; [k: string]: unknown }[] = [];
    const ws = async <T>(msg: { type: string; [k: string]: unknown }): Promise<T> => {
      calls.push(msg);
      switch (msg.type) {
        case 'config/floor_registry/list':
        case 'config/area_registry/list':
          return [] as T;
        case 'config/device_registry/list':
          return [{ id: 'dev1', area_id: null }] as T;
        case 'config/entity_registry/list':
          return [
            { entity_id: a!.device.entityId, area_id: null, device_id: 'dev1' },
            { entity_id: b!.device.entityId, area_id: null, device_id: null },
          ] as T;
        case 'config/floor_registry/create':
          return { floor_id: 'fl', name: msg.name, level: msg.level } as T;
        case 'config/area_registry/create':
          return { area_id: `ar-${String(msg.name)}`, name: msg.name, floor_id: 'fl' } as T;
        case 'config/entity_registry/update':
          throw { code: 'invalid_format', message: 'Not allowed' };
        default:
          return {} as T;
      }
    };
    const result = await syncHaRooms(p, ws);
    expect(calls.filter((c) => c.type === 'config/device_registry/update')).toEqual([
      expect.objectContaining({ device_id: 'dev1' }),
    ]);
    expect(result.entitiesAssigned).toEqual([a!.device.entityId]);
    expect(result.skipped).toContainEqual({
      entityId: b!.device.entityId,
      reason: 'failed',
      message: 'Not allowed',
    });
  });

  it('stops on a lost connection instead of marking every entity failed', async () => {
    const p = twoFloorFixture();
    const [a] = linked(p);
    const ws = async <T>(msg: { type: string; [k: string]: unknown }): Promise<T> => {
      switch (msg.type) {
        case 'config/entity_registry/list':
          return [{ entity_id: a!.device.entityId, area_id: null, device_id: null }] as T;
        case 'config/floor_registry/create':
          return { floor_id: 'fl', name: msg.name, level: msg.level } as T;
        case 'config/area_registry/create':
          return { area_id: 'ar', name: msg.name, floor_id: 'fl' } as T;
        case 'config/entity_registry/update':
          throw new HaProblem('unreachable', 'Cannot reach Home Assistant');
        default:
          return [] as T;
      }
    };
    await expect(syncHaRooms(p, ws)).rejects.toThrow('Cannot reach Home Assistant');
  });
});

describe('open areas', () => {
  it('become HA areas with an outdoor icon, and their devices go in them', async () => {
    const p = openAreasFixture();
    const calls: { type: string; [k: string]: unknown }[] = [];
    let n = 0;
    const areaIds = new Map<unknown, string>();
    const ws = async <T>(msg: { type: string; [k: string]: unknown }): Promise<T> => {
      calls.push(msg);
      switch (msg.type) {
        case 'config/floor_registry/list':
        case 'config/area_registry/list':
        case 'config/device_registry/list':
          return [] as T;
        case 'config/entity_registry/list':
          return [
            { entity_id: 'light.porch', area_id: null, device_id: null },
            { entity_id: 'binary_sensor.gate', area_id: null, device_id: null },
          ] as T;
        case 'config/floor_registry/create':
          return { floor_id: `fl${++n}`, name: msg.name, level: msg.level } as T;
        case 'config/area_registry/create':
          areaIds.set(msg.name, `ar${++n}`);
          return { area_id: areaIds.get(msg.name), name: msg.name, floor_id: msg.floor_id } as T;
        default:
          return {} as T;
      }
    };
    const result = await syncHaRooms(p, ws);
    expect(result.areasCreated).toEqual(expect.arrayContaining(['Porch', 'Garden', 'Open space']));
    const created = calls.filter((c) => c.type === 'config/area_registry/create');
    const icon = (name: string) => created.find((c) => c.name === name)?.icon;
    expect(icon('Porch')).toBe('mdi:home-roof');
    expect(icon('Garden')).toBe('mdi:flower');
    expect(icon('Open space')).toBe('mdi:land-fields');
    expect(icon('Kitchen')).toBeUndefined();
    const updates = calls.filter((c) => c.type === 'config/entity_registry/update');
    expect(updates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ entity_id: 'light.porch', area_id: areaIds.get('Porch') }),
        expect.objectContaining({
          entity_id: 'binary_sensor.gate',
          area_id: areaIds.get('Open space'),
        }),
      ]),
    );
  });

  it('keeps the icon of an HA area it reuses', () => {
    const snap = empty();
    snap.areas.push({ area_id: 'garden', name: 'garden', floor_id: null });
    const plan = planRoomSync(openAreasFixture(), snap);
    const garden = plan.areas.find((a) => a.name === 'Garden')!;
    expect(garden.ha).toEqual({ id: 'garden' });
    expect(garden.icon).toBeUndefined();
  });
});
