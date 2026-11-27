import * as THREE from 'three';

/** Flat colours, no textures, no baked lighting. One set per build so callers can dispose it. */
export interface HouseMaterials {
  wallExterior: THREE.MeshStandardMaterial;
  wallInterior: THREE.MeshStandardMaterial;
  slab: THREE.MeshStandardMaterial;
  ceiling: THREE.MeshStandardMaterial;
  roomFloor: THREE.MeshStandardMaterial;
  door: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  stairs: THREE.MeshStandardMaterial;
  device: THREE.MeshStandardMaterial;
}

const flat = (name: string, color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ name, color, roughness: 0.9, metalness: 0, ...extra });

export function createMaterials(): HouseMaterials {
  return {
    wallExterior: flat('WallExterior', 0xd8d2c4),
    wallInterior: flat('WallInterior', 0xf2efe8),
    slab: flat('Slab', 0x9a9a9a),
    ceiling: flat('Ceiling', 0xfafafa),
    roomFloor: flat('RoomFloor', 0xc9a77c),
    door: flat('Door', 0x8b5a2b),
    glass: flat('Glass', 0x9fc9e8, { transparent: true, opacity: 0.35, roughness: 0.1 }),
    stairs: flat('Stairs', 0xb08d68),
    device: flat('Device', 0xfff2a8),
  };
}

/** Material for the flat roof stand-in (the roof builder owns its own materials). */
export const createRoofMaterial = (): THREE.MeshStandardMaterial => flat('Roof', 0x8e4b3a);
