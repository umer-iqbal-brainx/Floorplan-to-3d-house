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

/** The house palette. One source of truth for buildHouse and the roof builder (roof/mesh.ts). */
export const PALETTE = {
  wallExterior: 0xe3e6e8,
  wallInterior: 0xf7f8f9,
  slab: 0xa7afb6,
  ceiling: 0xfbfcfc,
  roomFloor: 0xd2bc9b,
  door: 0x7a5a3d,
  glass: 0x9cc4e4,
  stairs: 0xbfa27e,
  device: 0xffd65c,
  roof: 0x5f6c79,
} as const;

/** Shared surface finish: matte, non-metallic. */
export const SURFACE = { roughness: 0.9, metalness: 0 } as const;

const flat = (name: string, color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ name, color, ...SURFACE, ...extra });

export function createMaterials(): HouseMaterials {
  return {
    wallExterior: flat('WallExterior', PALETTE.wallExterior),
    wallInterior: flat('WallInterior', PALETTE.wallInterior),
    slab: flat('Slab', PALETTE.slab),
    ceiling: flat('Ceiling', PALETTE.ceiling),
    roomFloor: flat('RoomFloor', PALETTE.roomFloor),
    door: flat('Door', PALETTE.door),
    glass: flat('Glass', PALETTE.glass, { transparent: true, opacity: 0.35, roughness: 0.1 }),
    stairs: flat('Stairs', PALETTE.stairs),
    device: flat('Device', PALETTE.device),
  };
}

/** Material for the flat roof stand-in. The roof builder (roof/mesh.ts) uses the same palette. */
export const createRoofMaterial = (): THREE.MeshStandardMaterial => flat('Roof', PALETTE.roof);
