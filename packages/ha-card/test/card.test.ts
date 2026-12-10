import {
  buildExportScene,
  buildHouse,
  disposeObject,
  levelPrefix,
  stripLevelPrefix,
  twoFloorFixture,
} from '@floorplan/geometry';
import type { Project } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import {
  buildCardConfig,
  cardModelRef,
  HA_GLB_OPTIONS,
  haModelUrl,
  haProjectFolder,
  splitModelPath,
  toYaml,
  yamlScalar,
} from '../src/index.js';

const PROJECT_ID = '3f1c2b4a-8d9e-4f00-a1b2-c3d4e5f60718';

function fixture(): Project {
  return { ...twoFloorFixture(), id: PROJECT_ID, name: 'Two floor house' };
}

/** Fixture plus a double door device and an unlinked light, on floor 1. */
function richFixture(): Project {
  const p = fixture();
  const f0 = p.floors[0]!;
  f0.plan.devices.push(
    {
      id: 'd-hall',
      kind: 'door',
      position: { x: 6, y: 5.6 },
      roomId: 'r-hall',
      entityId: 'binary_sensor.door_hall',
      openingId: 'o-hall',
    },
    {
      id: 'd-kitchen-unlinked',
      kind: 'light',
      position: { x: 8, y: 2 },
      roomId: 'r-kitchen',
      entityId: null,
    },
    {
      id: 'd-kitchen-sensor',
      kind: 'sensor',
      position: { x: 9, y: 1 },
      roomId: 'r-kitchen',
      entityId: 'sensor.kitchen_temperature',
    },
  );
  p.floors[1]!.plan.devices.push({
    id: 'd-landing',
    kind: 'light',
    position: { x: 7.5, y: 6.5 },
    roomId: 'r-landing',
    entityId: 'light.landing',
  });
  return p;
}

/** Fixture plus one linked device of every new kind and mount, in the living room (x 0-6, y 0-8). */
function applianceFixture(): Project {
  const p = fixture();
  const t = p.floors[0]!.plan.walls.find((w) => w.id === 'g-w')!.thicknessM;
  const at = (x: number, y: number) => ({ position: { x, y }, roomId: 'r-living' });
  p.floors[0]!.plan.devices.push(
    { id: 'fan', kind: 'fan', ...at(3, 2), entityId: 'fan.living_room' },
    { id: 'ac', kind: 'ac', ...at(t / 2, 6), entityId: 'climate.living_room', wallId: 'g-w' },
    { id: 'tv', kind: 'tv', ...at(t / 2, 3), entityId: 'media_player.living_tv', wallId: 'g-w' },
    { id: 'sw', kind: 'switch', ...at(1, t / 2), entityId: 'switch.living_plug', wallId: 'g-s1' },
    { id: 'pir', kind: 'sensor', ...at(5, 7), entityId: 'binary_sensor.living_motion' },
    {
      id: 'tube',
      kind: 'light',
      variant: 'tube',
      mount: 'wall',
      ...at(t / 2, 1.5),
      entityId: 'light.living_tube',
      wallId: 'g-w',
    },
    { id: 'cover', kind: 'cover', ...at(5, 1), entityId: 'cover.living_blind' },
  );
  return p;
}

describe('model location', () => {
  it('uses the lowercased project id as folder', () => {
    expect(haProjectFolder('ABC-def_1')).toBe('abc-def_1');
    expect(() => haProjectFolder('../etc')).toThrow();
    expect(() => haProjectFolder('a b')).toThrow();
    expect(() => haProjectFolder('x'.repeat(65))).toThrow();
  });

  it('builds the card path and versioned objfile', () => {
    expect(cardModelRef(PROJECT_ID)).toEqual({
      path: `/local/floorplan3d/${PROJECT_ID}/`,
      objfile: 'home.glb',
    });
    expect(cardModelRef(PROJECT_ID, '0123456789ab').objfile).toBe('home.glb?v=0123456789ab');
    expect(haModelUrl(PROJECT_ID, '0123456789ab')).toBe(
      `/local/floorplan3d/${PROJECT_ID}/home.glb?v=0123456789ab`,
    );
    expect(() => cardModelRef(PROJECT_ID, 'a&b')).toThrow();
  });

  it('splits a model path into path and objfile', () => {
    expect(splitModelPath('/local/floorplan3d/x/home.glb?v=1')).toEqual({
      path: '/local/floorplan3d/x/',
      objfile: 'home.glb?v=1',
    });
    expect(() => splitModelPath('/local/floorplan3d/x/')).toThrow();
    expect(() => splitModelPath('home.txt')).toThrow();
  });
});

describe('buildCardConfig', () => {
  it('binds fans, AC, TV, switches, binary sensors and wall lights', async () => {
    const config = buildCardConfig(applianceFixture(), cardModelRef(PROJECT_ID));
    await expect(toYaml(config)).toMatchFileSnapshot('golden/appliances.yaml');
    const by = (e: string) => config.entities.filter((x) => x.entity === e);
    const toggle = { domain: 'homeassistant', service: 'toggle' };
    expect(by('fan.living_room')).toEqual([
      {
        entity: 'fan.living_room',
        type3d: 'rotate',
        object_id: 'Fan_LivingRoom_01',
        rotate: { round_per_second: 1, axis: 'y' },
        action: 'overlay',
      },
      {
        entity: 'fan.living_room',
        type3d: 'gesture',
        object_id: 'Fan_LivingRoom_01',
        gesture: toggle,
      },
      {
        entity: 'fan.living_room',
        type3d: 'gesture',
        object_id: 'Fan_LivingRoom_01_Rod',
        gesture: toggle,
      },
    ]);
    expect(config.click).toBe('yes');
    expect(by('climate.living_room')[0]).toMatchObject({
      type3d: 'color',
      object_id: 'AC_LivingRoom_01',
    });
    expect(by('media_player.living_tv')[0]).toMatchObject({
      type3d: 'color',
      object_id: 'TV_LivingRoom_01',
    });
    expect(by('switch.living_plug')[0]).toMatchObject({
      type3d: 'color',
      object_id: 'Switch_LivingRoom_01',
    });
    // A click toggles the switch: on the plate and on the rocker.
    expect(by('switch.living_plug').filter((e) => e.type3d === 'gesture')).toHaveLength(2);
    expect(by('binary_sensor.living_motion')[0]).toMatchObject({ type3d: 'color' });
    // Sensors cannot be toggled, so a click does nothing and the card opens no dialog.
    expect(by('binary_sensor.living_motion')).toHaveLength(1);
    expect(by('binary_sensor.living_motion')[0]).not.toHaveProperty('action');
    expect(by('light.living_tube')[0]).toMatchObject({
      type3d: 'light',
      light: { vertical_alignment: 'middle' },
    });
    // The card toggles a light body by itself; only the details need a gesture.
    expect(by('light.living_tube').map((e) => e.type3d)).toEqual(['light', 'gesture']);
    // A cover recolours while open and a click opens or closes it.
    expect(by('cover.living_blind').map((e) => e.type3d)).toEqual(['color', 'gesture']);
    expect(by('cover.living_blind')[0]).toMatchObject({ object_id: 'Cover_LivingRoom_01' });
    // Every bound object exists in the HA GLB.
    const names = new Set<string>();
    buildHouse(applianceFixture(), HA_GLB_OPTIONS).traverse((o) => names.add(o.name));
    for (const e of config.entities) expect(names.has(e.object_id)).toBe(true);
  });

  it('matches the golden YAML for the fixture', async () => {
    const config = buildCardConfig(fixture(), {
      modelPath: haModelUrl(PROJECT_ID, '0123456789ab'),
    });
    await expect(toYaml(config)).toMatchFileSnapshot('golden/two-floor.yaml');
  });

  it('matches the golden YAML with a double door, an unlinked light and a second floor', async () => {
    const config = buildCardConfig(richFixture(), cardModelRef(PROJECT_ID));
    await expect(toYaml(config)).toMatchFileSnapshot('golden/rich.yaml');
  });

  it('accepts a model ref and a model path alike', () => {
    const a = buildCardConfig(fixture(), cardModelRef(PROJECT_ID, 'v1'));
    const b = buildCardConfig(fixture(), { modelPath: haModelUrl(PROJECT_ID, 'v1') });
    expect(a).toEqual(b);
  });

  it('binds every object_id to a node of the HA GLB', () => {
    const project = richFixture();
    const config = buildCardConfig(project, cardModelRef(PROJECT_ID));
    const house = buildHouse(project, HA_GLB_OPTIONS);
    // Five looks, plus a gesture on each of the two linked light bases.
    expect(config.entities.length).toBe(7);
    for (const e of config.entities) {
      expect(house.getObjectByName(e.object_id), e.object_id).toBeDefined();
    }
  });

  it('opens on the lowest floor with the level buttons shown', () => {
    const config = buildCardConfig(fixture(), cardModelRef(PROJECT_ID));
    expect(config.initialLevel).toBe(0);
    expect(config.hideLevelsMenu).toBe('no');
  });

  it('finds each object_id once in the level-prefixed HA GLB, on its own floor', () => {
    const project = richFixture();
    const config = buildCardConfig(project, cardModelRef(PROJECT_ID));
    const scene = buildExportScene(project, HA_GLB_OPTIONS);
    // Node name as the card sees it -> level prefixes it was found under.
    const seen = new Map<string, string[]>();
    scene.traverse((o) => {
      const name = stripLevelPrefix(o.name);
      seen.set(name, [...(seen.get(name) ?? []), o.name.slice(0, o.name.length - name.length)]);
    });
    disposeObject(scene);
    const levelOf = new Map<string, number>();
    [...project.floors]
      .sort((a, b) => a.index - b.index)
      .forEach((f, level) => {
        for (const d of f.plan.devices) if (d.entityId) levelOf.set(d.entityId, level);
      });
    const levels = new Set<number>();
    for (const e of config.entities) {
      const prefixes = seen.get(e.object_id);
      expect(prefixes, e.object_id).toHaveLength(1);
      const level = levelOf.get(e.entity)!;
      expect(prefixes![0], e.object_id).toBe(levelPrefix(level));
      levels.add(level);
    }
    // The fixture binds devices on both floors.
    expect([...levels].sort()).toEqual([0, 1]);
  });

  it('binds lights to the placeholder and doors to their leaves', () => {
    const config = buildCardConfig(richFixture(), cardModelRef(PROJECT_ID));
    const byEntity = (id: string) => config.entities.filter((e) => e.entity === id);
    expect(byEntity('light.living_room').map((e) => e.object_id)).toEqual([
      'Light_LivingRoom_01',
      'Light_LivingRoom_01_Base',
    ]);
    expect(byEntity('binary_sensor.front_door')).toEqual([
      {
        entity: 'binary_sensor.front_door',
        type3d: 'door',
        object_id: 'Door_LivingRoom_01',
        door: { doortype: 'swing', side: 'left', direction: 'outer', degrees: 90 },
      },
    ]);
    // Double door: both leaves, hinged at opposite ends.
    const hall = byEntity('binary_sensor.door_hall');
    expect(hall.map((e) => e.object_id)).toEqual(['Door_Hall_01', 'Door_Hall_02']);
    const sides = hall.map((e) => (e.type3d === 'door' ? e.door.side : null));
    expect(new Set(sides).size).toBe(2);
    // Unlinked devices and numeric sensors (nothing to show) are not bound.
    expect(byEntity('sensor.kitchen_temperature')).toEqual([]);
    expect(config.entities.some((e) => e.object_id.startsWith('Light_Kitchen'))).toBe(false);
  });

  it('gives no entities for a project without linked devices', () => {
    const p = fixture();
    for (const f of p.floors) f.plan.devices = [];
    const config = buildCardConfig(p, cardModelRef(PROJECT_ID));
    expect(config.entities).toEqual([]);
    expect(toYaml(config)).toContain('entities: []');
  });

  it('puts the camera target at the model centre in the card frame', () => {
    const config = buildCardConfig(fixture(), cardModelRef(PROJECT_ID));
    // House bbox with roof and ceilings off starts at x -0.15, z -8.15 (golden two-floor.txt).
    expect(config.camera_target).toEqual({ x: -0.15, y: 0, z: -8.15 });
    expect(config.camera_position.y).toBeGreaterThan(5);
    expect(config.camera_position.z).toBeGreaterThan(config.camera_target.z);
  });
});

describe('toYaml', () => {
  it('quotes YAML 1.1 booleans and special strings', () => {
    expect(yamlScalar('yes')).toBe("'yes'");
    expect(yamlScalar('no')).toBe("'no'");
    expect(yamlScalar('On')).toBe("'On'");
    expect(yamlScalar('#202428')).toBe("'#202428'");
    expect(yamlScalar("it's")).toBe("'it''s'");
    expect(yamlScalar('home.glb?v=1')).toBe("'home.glb?v=1'");
    expect(yamlScalar('-1')).toBe("'-1'");
    expect(yamlScalar('')).toBe("''");
    expect(yamlScalar('light.kitchen')).toBe('light.kitchen');
    expect(yamlScalar('/local/floorplan3d/x/')).toBe('/local/floorplan3d/x/');
    expect(yamlScalar(0.3)).toBe('0.3');
    expect(yamlScalar(true)).toBe('true');
  });

  it('escapes non-characters and replaces lone surrogates', () => {
    expect(yamlScalar('a\ufffeb')).toBe('"a\\ufffeb"');
    expect(yamlScalar('a\uffff')).toBe('"a\\uffff"');
    expect(yamlScalar('x\ud800y')).toBe("'x\ufffdy'");
    expect(yamlScalar('x\udc00')).toBe("'x\ufffd'");
    // A real pair (an emoji) is kept.
    expect(yamlScalar('Lamp \u{1f4a1}')).toBe("'Lamp \u{1f4a1}'");
  });

  it('writes nested maps and lists of maps', () => {
    expect(toYaml({ a: 1, b: { c: 'x', d: [] }, e: [{ f: 1, g: { h: 2 } }, 'z'], i: {} })).toBe(
      [
        'a: 1',
        'b:',
        '  c: x',
        '  d: []',
        'e:',
        '  - f: 1',
        '    g:',
        '      h: 2',
        '  - z',
        'i: {}',
        '',
      ].join('\n'),
    );
  });

  it('refuses values it cannot write', () => {
    expect(() => toYaml({ a: Number.NaN })).toThrow();
    expect(() => toYaml({ a: [[1]] })).toThrow();
    expect(() => toYaml([] as unknown as object)).toThrow();
  });
});

describe('toYaml round trip', () => {
  it('parses back to the same config, including awkward names', () => {
    for (const name of [
      'Line1\nLine2',
      '---',
      'tab\there',
      'bell\u0007',
      'quote "x" \\ \'y\'',
      'yes',
    ]) {
      const config = buildCardConfig({ ...fixture(), name }, cardModelRef(PROJECT_ID, 'v1'));
      const parsed = parseYaml(toYaml(config), { version: '1.1' }) as unknown;
      expect(parsed).toEqual(JSON.parse(JSON.stringify(config)));
    }
  });

  it('double-quotes strings with line breaks', () => {
    expect(yamlScalar('a\nb')).toBe('"a\\nb"');
    expect(parseYaml(`k: ${yamlScalar('a\nb')}`)).toEqual({ k: 'a\nb' });
  });
});
