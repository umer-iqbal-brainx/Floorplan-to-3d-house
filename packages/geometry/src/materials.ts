import * as THREE from 'three';

/**
 * Flat colours, no textures, no baked lighting. One set per build so callers can dispose it.
 * Palette: a light architectural model (pale concrete walls, light oak floors, slate roof) that
 * reads well on the viewer's light background and in floor3d-card.
 */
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
    wallExterior: flat('WallExterior', 0xe3e6e8),
    wallInterior: flat('WallInterior', 0xf7f8f9),
    slab: flat('Slab', 0xa7afb6),
    ceiling: flat('Ceiling', 0xfbfcfc),
    roomFloor: flat('RoomFloor', 0xd2bc9b),
    door: flat('Door', 0x7a5a3d),
    glass: flat('Glass', 0x9cc4e4, { transparent: true, opacity: 0.35, roughness: 0.1 }),
    stairs: flat('Stairs', 0xbfa27e),
    device: flat('Device', 0xffd65c),
  };
}

/** Material for the flat roof stand-in (the roof builder owns its own materials). */
export const createRoofMaterial = (): THREE.MeshStandardMaterial => flat('Roof', 0x5f6c79);
