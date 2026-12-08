import { buildHouse, disposeObject, type DoorCardInfo } from '@floorplan/geometry';
import type { Device, Project } from '@floorplan/plan-schema';
import * as THREE from 'three';
import { HA_GLB_OPTIONS, splitModelPath, type CardModelRef } from './model.js';

/**
 * floor3d-card v.1.5.3 config, keys as verified in docs/spikes/floor3d-card.md.
 * Only `light` and `door` bindings are emitted (the verified ones).
 */
export interface Floor3dLightEntity {
  entity: string;
  type3d: 'light';
  object_id: string;
  light: {
    lumens: number;
    distance: number;
    decay: number;
    vertical_alignment: 'bottom';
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

export type Floor3dEntity = Floor3dLightEntity | Floor3dDoorEntity;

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
  camera_position: Vec3;
  camera_target: Vec3;
  entities: Floor3dEntity[];
  [key: string]: unknown;
}

export type BuildCardOptions = (CardModelRef | { modelPath: string }) & { name?: string };

/** Light output in lumens; the card uses intensity = 0.003 * lumens. */
export const LIGHT_LUMENS = 800;
/** Light range in metres (the card's default of 600 assumes centimetres). */
export const LIGHT_DISTANCE_M = 8;

/**
 * The floor3d-card config for a project. Builds the house with `HA_GLB_OPTIONS` to read the
 * node names the GLB will have, so the GLB must be exported with the same project and options.
 *
 * - Only devices with an `entityId` are bound.
 * - Light devices bind their placeholder mesh (`Light_<Room>_NN`).
 * - Door devices bind every leaf of their opening (`Door_<Room>_NN`; a double door has two),
 *   with `side`, `direction` and `doortype` from the leaf (docs/spikes/floor3d-card.md, Door rules).
 * - Cover and sensor devices have placeholder meshes but no binding yet (card keys unverified).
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
      camera_position: position,
      camera_target: target,
      entities,
    };
  } finally {
    disposeObject(house);
  }
}

interface NodeIndex {
  /** `deviceId` -> placeholder mesh name, per floor. */
  devices: Map<string, string>;
  /** `openingId` -> door leaves, per floor. */
  doors: Map<string, { name: string; card: DoorCardInfo }[]>;
}

const key = (floorId: string, id: string) => `${floorId}\u0000${id}`;

function indexNodes(house: THREE.Object3D): NodeIndex {
  const idx: NodeIndex = { devices: new Map(), doors: new Map() };
  for (const floor of house.children) {
    const floorId = floor.userData.floorId as string | undefined;
    if (floor.userData.role !== 'floor' || !floorId) continue;
    floor.traverse((o) => {
      const u = o.userData;
      if (u.role === 'device' && typeof u.deviceId === 'string') {
        idx.devices.set(key(floorId, u.deviceId), o.name);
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
  if (d.kind === 'light') {
    const objectId = nodes.devices.get(key(floorId, d.id));
    if (!objectId) return [];
    return [
      {
        entity,
        type3d: 'light',
        object_id: objectId,
        light: {
          lumens: LIGHT_LUMENS,
          distance: LIGHT_DISTANCE_M,
          decay: 2,
          vertical_alignment: 'bottom',
          shadow: 'no',
        },
      },
    ];
  }
  if (d.kind === 'door' && d.openingId) {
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
