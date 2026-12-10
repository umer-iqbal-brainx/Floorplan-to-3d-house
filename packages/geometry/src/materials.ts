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
  /** Open areas: garden lawn, open space paving, porch deck; porch cover and posts. */
  garden: THREE.MeshStandardMaterial;
  paving: THREE.MeshStandardMaterial;
  porchFloor: THREE.MeshStandardMaterial;
  porchCover: THREE.MeshStandardMaterial;
  porchPost: THREE.MeshStandardMaterial;
  door: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  stairs: THREE.MeshStandardMaterial;
  /** Device fittings (docs/ha-package.md, "Devices"). The card binds the body; details are inert. */
  devices: Record<DeviceFinish, THREE.MeshStandardMaterial>;
}

/** Finishes for device fittings: light diffuser, white metal, wood blades, appliance plastic... */
export type DeviceFinish =
  'diffuser' | 'fixture' | 'blade' | 'appliance' | 'casing' | 'screen' | 'grille';

/** The house palette. One source of truth for buildHouse and the roof builder (roof/mesh.ts). */
export const PALETTE = {
  wallExterior: 0xe3e6e8,
  wallInterior: 0xf7f8f9,
  slab: 0xa7afb6,
  ceiling: 0xfbfcfc,
  roomFloor: 0xd2bc9b,
  garden: 0x7fa65a,
  paving: 0xc4c0b8,
  porchFloor: 0xb39a7c,
  porchCover: 0x8d969e,
  porchPost: 0xeceae6,
  door: 0x7a5a3d,
  glass: 0x9cc4e4,
  stairs: 0xbfa27e,
  deviceDiffuser: 0xfff3d6,
  deviceFixture: 0xe4e7ea,
  deviceBlade: 0x8a6a4c,
  deviceAppliance: 0xf5f6f7,
  deviceCasing: 0x24282d,
  deviceScreen: 0x0f1216,
  deviceGrille: 0xc3c8ce,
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
    garden: flat('Garden', PALETTE.garden),
    paving: flat('Paving', PALETTE.paving),
    porchFloor: flat('PorchFloor', PALETTE.porchFloor),
    porchCover: flat('PorchCover', PALETTE.porchCover),
    porchPost: flat('PorchPost', PALETTE.porchPost),
    door: flat('Door', PALETTE.door),
    glass: flat('Glass', PALETTE.glass, { transparent: true, opacity: 0.35, roughness: 0.1 }),
    stairs: flat('Stairs', PALETTE.stairs),
    devices: {
      // A faint warm glow so a light reads as a light even when HA has it off. Emissive colour,
      // not intensity, so the GLB needs no KHR_materials_emissive_strength extension.
      diffuser: flat('DeviceDiffuser', PALETTE.deviceDiffuser, {
        emissive: 0x403d35,
        roughness: 0.6,
      }),
      fixture: flat('DeviceFixture', PALETTE.deviceFixture, { roughness: 0.45, metalness: 0.3 }),
      blade: flat('DeviceBlade', PALETTE.deviceBlade, { roughness: 0.7 }),
      appliance: flat('DeviceAppliance', PALETTE.deviceAppliance, { roughness: 0.45 }),
      casing: flat('DeviceCasing', PALETTE.deviceCasing, { roughness: 0.6 }),
      screen: flat('DeviceScreen', PALETTE.deviceScreen, { roughness: 0.2, metalness: 0.1 }),
      grille: flat('DeviceGrille', PALETTE.deviceGrille, { roughness: 0.7 }),
    },
  };
}

/** Material for the flat roof stand-in. The roof builder (roof/mesh.ts) uses the same palette. */
export const createRoofMaterial = (): THREE.MeshStandardMaterial => flat('Roof', PALETTE.roof);
