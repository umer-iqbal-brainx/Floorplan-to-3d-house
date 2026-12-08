import { describe, expect, it } from 'vitest';
import { entityFitsKind, groupEntities, joinEntities, matchesQuery } from './entities';

const states = [
  {
    entity_id: 'light.light_kitchen',
    state: 'off',
    attributes: { friendly_name: 'Kitchen light' },
  },
  { entity_id: 'light.porch', state: 'on', attributes: { friendly_name: 'Porch' } },
  {
    entity_id: 'binary_sensor.door_main',
    state: 'off',
    attributes: { friendly_name: 'Main door', device_class: 'door' },
  },
  {
    entity_id: 'binary_sensor.motion_hall',
    state: 'off',
    attributes: { friendly_name: 'Hall motion', device_class: 'motion' },
  },
  { entity_id: 'sensor.temp', state: '21', attributes: {} },
  { entity_id: 'cover.garage', state: 'closed', attributes: { friendly_name: 'Garage' } },
];
const entries = [
  { entity_id: 'light.light_kitchen', area_id: 'kitchen', device_id: null },
  { entity_id: 'binary_sensor.door_main', area_id: null, device_id: 'dev1' },
];
const devices = [{ id: 'dev1', area_id: 'hall' }];
const areas = [
  { area_id: 'kitchen', name: 'Kitchen' },
  { area_id: 'hall', name: 'Hall' },
];

describe('joinEntities', () => {
  const list = joinEntities(states, entries, devices, areas);
  const byId = (id: string) => list.find((e) => e.entityId === id)!;

  it('takes the area from the entity, else from its device', () => {
    expect(byId('light.light_kitchen').areaName).toBe('Kitchen');
    expect(byId('binary_sensor.door_main').areaName).toBe('Hall');
    expect(byId('light.porch').areaName).toBeNull();
  });

  it('uses the friendly name, falling back to the id, and sorts by name', () => {
    expect(byId('sensor.temp').name).toBe('sensor.temp');
    expect(list.map((e) => e.name)).toEqual(
      [...list.map((e) => e.name)].sort((a, b) => a.localeCompare(b)),
    );
  });
});

describe('entityFitsKind', () => {
  const list = joinEntities(states, entries, devices, areas);
  const ids = (kind: Parameters<typeof entityFitsKind>[1]) =>
    list
      .filter((e) => entityFitsKind(e, kind))
      .map((e) => e.entityId)
      .sort();

  it('filters by device kind', () => {
    expect(ids('light')).toEqual(['light.light_kitchen', 'light.porch']);
    expect(ids('door')).toEqual(['binary_sensor.door_main']);
    expect(ids('cover')).toEqual(['cover.garage']);
    expect(ids('sensor')).toEqual([
      'binary_sensor.door_main',
      'binary_sensor.motion_hall',
      'sensor.temp',
    ]);
  });
});

describe('matchesQuery and groupEntities', () => {
  const list = joinEntities(states, entries, devices, areas);

  it('matches every word against name, id and area', () => {
    const kitchen = list.find((e) => e.entityId === 'light.light_kitchen')!;
    expect(matchesQuery(kitchen, 'kitchen light')).toBe(true);
    expect(matchesQuery(kitchen, 'KITCHEN')).toBe(true);
    expect(matchesQuery(kitchen, 'light_kitchen')).toBe(true);
    expect(matchesQuery(kitchen, 'kitchen porch')).toBe(false);
    expect(matchesQuery(kitchen, '  ')).toBe(true);
  });

  it('groups by area then domain, with "No area" last', () => {
    const groups = groupEntities(list);
    expect(groups.map((g) => g.label)).toEqual([
      'Hall, Binary sensors',
      'Kitchen, Lights',
      'No area, Binary sensors',
      'No area, Covers',
      'No area, Lights',
      'No area, Sensors',
    ]);
  });
});
