import { emptyPlanDoc, type Device, type PlanDoc } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import type { HaEntity } from './entities';
import { autoLinks, suggestEntities } from './suggest';

const ent = (
  entityId: string,
  name: string,
  areaName: string | null = null,
  deviceClass: string | null = null,
): HaEntity => ({
  entityId,
  domain: entityId.split('.')[0]!,
  name,
  deviceClass,
  areaId: areaName ? areaName.toLowerCase() : null,
  areaName,
  state: 'off',
});

const ENTITIES: HaEntity[] = [
  ent('light.kitchen_ceiling', 'Ceiling', 'Kitchen'),
  ent('light.light_kitchen', 'Kitchen Light'),
  ent('switch.kitchen_plug', 'Kitchen Plug', 'Kitchen'),
  ent('light.living_room', 'Living Room Lamp', 'Living Room'),
  ent('fan.living_room', 'Living Room Fan', 'Living Room'),
  ent('input_boolean.bedroom_fan', 'Bedroom fan'),
  ent('binary_sensor.hall_motion', 'Hall Motion', 'Hall', 'motion'),
  ent('sensor.hall_temperature', 'Hall Temperature', 'Hall', 'temperature'),
  ent('binary_sensor.front_door', 'Front Door', 'Hall', 'door'),
  ent('input_boolean.door_kitchen', 'door kitchen'),
  ent('input_boolean.kitchen_tv', 'Kitchen TV toggle'),
];

const ids = (s: { entity: HaEntity }[]) => s.map((x) => x.entity.entityId);

describe('suggestEntities', () => {
  it('ranks the entity in the room area first, then by name, then the kind domain', () => {
    const s = suggestEntities(ENTITIES, { kind: 'light' }, 'Kitchen');
    // The kitchen plug is named as a switch, not a light: left out. Another room's lamp fills in.
    expect(ids(s)).toEqual(['light.kitchen_ceiling', 'light.light_kitchen', 'light.living_room']);
    expect(s.map((x) => x.strong)).toEqual([true, true, false]);
  });

  it('matches a room name however it is spaced or cased', () => {
    const s = suggestEntities(ENTITIES, { kind: 'fan' }, 'living room');
    expect(ids(s)[0]).toBe('fan.living_room');
    expect(ids(suggestEntities(ENTITIES, { kind: 'fan' }, 'Bed Room'))[0]).toBe(
      'input_boolean.bedroom_fan',
    );
  });

  it('suggests without marking a room match when the room is unnamed', () => {
    const s = suggestEntities(ENTITIES, { kind: 'fan' }, '');
    // Fans by name; the kitchen plug is named as a switch, so it is not offered.
    expect(ids(s)).toEqual(['fan.living_room', 'input_boolean.bedroom_fan']);
    expect(s.every((x) => !x.strong)).toBe(true);
  });

  it('leaves out taken entities and numeric sensors', () => {
    // The front door sensor is a door sensor, not a motion sensor: left out.
    const s = suggestEntities(ENTITIES, { kind: 'sensor' }, 'Hall');
    expect(ids(s)).toEqual(['binary_sensor.hall_motion']);
    expect(s[0]).toMatchObject({ strong: true, inRoom: true });
    const free = suggestEntities(
      ENTITIES,
      { kind: 'light' },
      'Kitchen',
      new Set(['light.kitchen_ceiling']),
    );
    expect(ids(free)[0]).toBe('light.light_kitchen');
  });

  it('never takes a toggle named for another kind, and needs the kind word on a toggle', () => {
    const s = suggestEntities(ENTITIES, { kind: 'tv' }, 'Kitchen');
    // The door toggle and the plug are named for other kinds: left out.
    expect(ids(s)).toEqual(['input_boolean.kitchen_tv']);
    expect(s[0]!.strong).toBe(true);
  });

  it('trusts the kind domain over a word of another kind', () => {
    const list = [...ENTITIES, ent('fan.bedroom_ceiling', 'Bedroom Ceiling', 'Bedroom')];
    const s = suggestEntities(list, { kind: 'fan' }, 'Bedroom');
    expect(s[0]).toMatchObject({ entity: { entityId: 'fan.bedroom_ceiling' }, strong: true });
  });

  it('only offers door sensors for doors', () => {
    expect(ids(suggestEntities(ENTITIES, { kind: 'door' }, 'Hall'))).toEqual([
      'binary_sensor.front_door',
    ]);
  });
});

describe('autoLinks', () => {
  const room = (id: string, label: string) => ({ id, label, polygon: [] });
  const dev = (id: string, kind: Device['kind'], roomId: string, entityId: string | null = null) =>
    ({ id, kind, roomId, entityId, position: { x: 0, y: 0 } }) as Device;

  it('links each unlinked device in a named room to a different entity', () => {
    const plan: PlanDoc = {
      ...emptyPlanDoc(),
      rooms: [room('k', 'Kitchen'), room('x', 'Room 7')],
      devices: [
        dev('l1', 'light', 'k'),
        dev('l2', 'light', 'k'),
        dev('l3', 'light', 'k', 'light.kitchen_ceiling'),
        dev('f1', 'fan', 'x'),
      ],
    };
    const links = autoLinks(plan, ENTITIES);
    // l3 already holds the kitchen ceiling light: one kitchen light is left, for one device.
    expect([links.get('l1'), links.get('l2')].filter(Boolean)).toEqual(['light.light_kitchen']);
    expect(links.has('l3')).toBe(false);
    // "Room 7" matches nothing: no guess.
    expect(links.has('f1')).toBe(false);
  });

  it('skips entities linked on other floors', () => {
    const plan: PlanDoc = {
      ...emptyPlanDoc(),
      rooms: [room('k', 'Kitchen')],
      devices: [dev('l1', 'light', 'k')],
    };
    const links = autoLinks(plan, ENTITIES, new Set(['light.kitchen_ceiling']));
    expect(links.get('l1')).toBe('light.light_kitchen');
  });
});
