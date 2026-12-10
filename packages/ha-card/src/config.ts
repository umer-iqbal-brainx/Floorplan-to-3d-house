import { buildHouse, disposeObject, type DoorCardInfo } from '@floorplan/geometry';
import { deviceMount, type Device, type DeviceKind, type Project } from '@floorplan/plan-schema';
import * as THREE from 'three';
import { HA_GLB_OPTIONS, splitModelPath, type CardModelRef } from './model.js';

/**
 * floor3d-card v.1.5.3 config. `light` and `door` keys are from docs/spikes/floor3d-card.md;
 * `rotate` and `color` were checked against the card source and in the Docker Home Assistant
 * (docs/ha-package.md).
 */
export interface Floor3dLightEntity {
  entity: string;
  type3d: 'light';
  object_id: string;
  light: {
    lumens: number;
    distance: number;
    decay: number;
    /** Where the light sits in the placeholder: under a ceiling fitting, mid-height on a wall. */
    vertical_alignment: 'bottom' | 'middle';
    shadow: 'no';
  };
}

export interface Floor3dDoorEntity {
  entity: string;
  type3d: 'door';
  object_id: string;
  door: {
    doortype: DoorCardInfo['doortype'];
    side: DoorCardInfo['side'];
    direction: DoorCardInfo['direction'];
    degrees: number;
  };
}

/** Spins the mesh about its bounding-box centre while the entity is on (a ceiling fan). */
export interface Floor3dRotateEntity {
  entity: string;
  type3d: 'rotate';
  object_id: string;
  rotate: { round_per_second: number; axis: 'y' };
  action?: typeof QUIET_CLICK;
}

/** Recolours the mesh while the entity is in one of the states (AC, TV, switch, sensor). */
export interface Floor3dColorEntity {
  entity: string;
  type3d: 'color';
  object_id: string;
  colorcondition: { state: string; color: string }[];
  action?: typeof QUIET_CLICK;
}

/**
 * Calls a service on the entity when the mesh is clicked (`click: 'yes'`). Draws nothing, so it
 * sits beside the `rotate` or `color` entry of the same mesh.
 */
export interface Floor3dGestureEntity {
  entity: string;
  type3d: 'gesture';
  object_id: string;
  gesture: { domain: string; service: string };
}

export type Floor3dEntity =
  | Floor3dLightEntity
  | Floor3dDoorEntity
  | Floor3dRotateEntity
  | Floor3dColorEntity
  | Floor3dGestureEntity;

/**
 * Set on the `rotate` or `color` entry of a mesh that also has a gesture. The card runs its
 * default click action once per matching entry that has no `action`, so without this a click
 * would toggle twice. `overlay` does nothing while the card has no overlay.
 */
export const QUIET_CLICK = 'overlay' as const;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Floor3dCardConfig {
  type: 'custom:floor3d-card';
  name: string;
  path: string;
  objfile: string;
  backgroundColor: string;
  globalLightPower: number;
  header: 'yes';
  editModeNotifications: 'yes';
  /** Clicking a device toggles its entity. */
  click: 'yes';
  camera_position: Vec3;
  camera_target: Vec3;
  /**
   * Level shown when the card opens: 0 is the lowest floor, -1 all floors (the card's default).
   * Levels come from the `lvlNNN` node prefixes of the GLB (`HA_GLB_OPTIONS.levels`).
   */
  initialLevel: number;
  /** `no` keeps the card's level buttons, one per floor, so the user can switch floors. */
  hideLevelsMenu: 'yes' | 'no';
  entities: Floor3dEntity[];
  [key: string]: unknown;
}

export type BuildCardOptions = (CardModelRef | { modelPath: string }) & { name?: string };

/** The card opens on the lowest floor; the level buttons switch floors. */
export const INITIAL_LEVEL = 0;

/** Light output in lumens; the card uses intensity = 0.003 * lumens. */
export const LIGHT_LUMENS = 800;
/** Light range in metres (the card's default of 600 assumes centimetres). */
export const LIGHT_DISTANCE_M = 8;
/** Fan turns per second at full speed (the card scales it by the fan's `percentage`). */
export const FAN_TURNS_PER_SECOND = 1;

/** Domains a click can turn on and off with `homeassistant.toggle`. */
export const TOGGLE_DOMAINS = new Set([
  'light',
  'switch',
  'input_boolean',
  'fan',
  'media_player',
  'climate',
  'humidifier',
  'remote',
  'cover',
]);

export const canToggle = (entity: string) => TOGGLE_DOMAINS.has(entity.split('.')[0] ?? '');

const on = (color: string, ...states: string[]) => states.map((state) => ({ state, color }));

/**
 * Colour per state for the kinds bound with `color`. States not listed keep the model colour,
 * so `off` (and `unavailable`) always shows the plain placeholder.
 */
export const COLOR_CONDITIONS: Partial<Record<DeviceKind, { state: string; color: string }[]>> = {
  ac: [
    ...on('#5ab4f0', 'cool'),
    ...on('#f0915a', 'heat'),
    ...on('#7dd3a8', 'heat_cool', 'auto'),
    ...on('#b9a3e8', 'dry'),
    ...on('#a8dcef', 'fan_only'),
  ],
  tv: on('#3d8bfd', 'on', 'playing', 'paused', 'idle', 'buffering'),
  switch: on('#ffc94d', 'on'),
  /** `binary_sensor` only (motion, smoke, leak...): `on` = detected. */
  sensor: on('#ff6b5b', 'on'),
  /** Blind, shutter or curtain: open or moving shows teal, closed keeps the placeholder colour. */
  cover: on('#3fb6a8', 'open', 'opening', 'closing'),
};

/**
 * The floor3d-card config for a project. Builds the house with `HA_GLB_OPTIONS` to read the
 * node names the GLB will have, so the GLB must be exported with the same project and options.
 *
 * - Only devices with an `entityId` are bound.
 * - Lights bind their placeholder (`Light_<Room>_NN`) as a point light.
 * - Fans spin their blades (`rotate`); AC, TV, switch, sensor and cover recolour
 *   (`COLOR_CONDITIONS`).
 * - Door devices bind every leaf of their opening (`Door_<Room>_NN`; a double door has two),
 *   with `side`, `direction` and `doortype` from the leaf (docs/spikes/floor3d-card.md, Door rules).
 * - Clicking a device toggles its entity when the domain can be toggled (`TOGGLE_DOMAINS`):
 *   lights by the card's own light click, the rest by a `gesture` entry. Each detail mesh gets
 *   a gesture too, so a click on the TV frame or the switch rocker works like one on the body.
 *
 * - Each floor is a card level (`lvlNNN` prefix in the GLB); the card opens on the lowest floor.
 *
 * Pure and synchronous; works in the browser and in Node.
 */
export function buildCardConfig(project: Project, opts: BuildCardOptions): Floor3dCardConfig {
  const model = 'modelPath' in opts ? splitModelPath(opts.modelPath) : opts;
  const house = buildHouse(project, HA_GLB_OPTIONS);
  try {
    const nodes = indexNodes(house);
    const entities: Floor3dEntity[] = [];
    const floors = [...project.floors].sort((a, b) => a.index - b.index);
    for (const floor of floors) {
      for (const d of floor.plan.devices) {
        if (!d.entityId) continue;
        entities.push(...bind(d, d.entityId, floor.id, nodes));
      }
    }
    const { position, target } = camera(new THREE.Box3().setFromObject(house));
    return {
      type: 'custom:floor3d-card',
      name: opts.name ?? project.name,
      path: model.path,
      objfile: model.objfile,
      backgroundColor: '#202428',
      globalLightPower: 0.3,
      header: 'yes',
      editModeNotifications: 'yes',
      click: 'yes',
      camera_position: position,
      camera_target: target,
      initialLevel: INITIAL_LEVEL,
      hideLevelsMenu: 'no',
      entities,
    };
  } finally {
    disposeObject(house);
  }
}

interface NodeIndex {
  /** `deviceId` -> placeholder mesh name, per floor. */
  devices: Map<string, string>;
  /** `deviceId` -> detail mesh names (`role: 'deviceDetail'`), per floor. */
  details: Map<string, string[]>;
  /** `openingId` -> door leaves, per floor. */
  doors: Map<string, { name: string; card: DoorCardInfo }[]>;
}

const key = (floorId: string, id: string) => `${floorId}\u0000${id}`;

function indexNodes(house: THREE.Object3D): NodeIndex {
  const idx: NodeIndex = { devices: new Map(), details: new Map(), doors: new Map() };
  for (const floor of house.children) {
    const floorId = floor.userData.floorId as string | undefined;
    if (floor.userData.role !== 'floor' || !floorId) continue;
    floor.traverse((o) => {
      const u = o.userData;
      if (u.role === 'device' && typeof u.deviceId === 'string') {
        idx.devices.set(key(floorId, u.deviceId), o.name);
      } else if (u.role === 'deviceDetail' && typeof u.partOf === 'string') {
        const k = key(floorId, u.partOf);
        const list = idx.details.get(k) ?? [];
        list.push(o.name);
        idx.details.set(k, list);
      } else if (u.role === 'door' && typeof u.openingId === 'string' && u.card) {
        const k = key(floorId, u.openingId);
        const list = idx.doors.get(k) ?? [];
        list.push({ name: o.name, card: u.card as DoorCardInfo });
        idx.doors.set(k, list);
      }
    });
  }
  return idx;
}

function bind(d: Device, entity: string, floorId: string, nodes: NodeIndex): Floor3dEntity[] {
  const look = bindLook(d, entity, floorId, nodes);
  const objectId = nodes.devices.get(key(floorId, d.id));
  if (d.kind === 'door' || !objectId || !canToggle(entity)) return look;
  const toggle = (object_id: string): Floor3dGestureEntity => ({
    entity,
    type3d: 'gesture',
    object_id,
    gesture: { domain: 'homeassistant', service: 'toggle' },
  });
  const out: Floor3dEntity[] = [];
  for (const e of look) {
    out.push(e.type3d === 'rotate' || e.type3d === 'color' ? { ...e, action: QUIET_CLICK } : e);
  }
  // The card toggles a light on click by itself.
  if (!look.some((e) => e.type3d === 'light')) out.push(toggle(objectId));
  for (const name of nodes.details.get(key(floorId, d.id)) ?? []) out.push(toggle(name));
  return out;
}

function bindLook(d: Device, entity: string, floorId: string, nodes: NodeIndex): Floor3dEntity[] {
  if (d.kind === 'door') {
    if (!d.openingId) return [];
    return (nodes.doors.get(key(floorId, d.openingId)) ?? []).map((leaf) => ({
      entity,
      type3d: 'door',
      object_id: leaf.name,
      door: {
        doortype: leaf.card.doortype,
        side: leaf.card.side,
        direction: leaf.card.direction,
        degrees: leaf.card.degrees,
      },
    }));
  }
  const objectId = nodes.devices.get(key(floorId, d.id));
  if (!objectId) return [];
  if (d.kind === 'fan') {
    return [
      {
        entity,
        type3d: 'rotate',
        object_id: objectId,
        rotate: { round_per_second: FAN_TURNS_PER_SECOND, axis: 'y' },
      },
    ];
  }
  const colors = COLOR_CONDITIONS[d.kind];
  // Only on/off sensors change colour; a temperature or humidity sensor has nothing to show.
  if (d.kind === 'sensor' && !entity.startsWith('binary_sensor.')) return [];
  if (colors) {
    return [{ entity, type3d: 'color', object_id: objectId, colorcondition: colors }];
  }
  if (d.kind === 'light') {
    return [
      {
        entity,
        type3d: 'light',
        object_id: objectId,
        light: {
          lumens: LIGHT_LUMENS,
          distance: LIGHT_DISTANCE_M,
          decay: 2,
          vertical_alignment: deviceMount(d) === 'wall' ? 'middle' : 'bottom',
          shadow: 'no',
        },
      },
    ];
  }
  return [];
}

const r2 = (n: number) => Math.round(n * 100) / 100 + 0;

/**
 * Camera keys in the card frame. The card shifts the model by
 * `(-(maxX - minX)/2, -minY, -(maxZ - minZ)/2)` (spike, Coordinates), so the model centre lands
 * at `(minX, 0, minZ)`. The camera looks at it from above and in front (+Z), like the spike.
 */
function camera(box: THREE.Box3): { position: Vec3; target: Vec3 } {
  if (box.isEmpty()) {
    return { position: { x: 0, y: 10, z: 10 }, target: { x: 0, y: 0, z: 0 } };
  }
  const span = Math.max(box.max.x - box.min.x, box.max.z - box.min.z, 1);
  const target = { x: r2(box.min.x), y: 0, z: r2(box.min.z) };
  return {
    target,
    position: { x: target.x, y: r2(1.6 * span), z: r2(target.z + 1.4 * span) },
  };
}
