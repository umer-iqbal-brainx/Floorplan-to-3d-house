// Plan JSON -> Three.js scene builder (docs/plan.md section 4). Shared by the viewer and GLB export.
export { planBounds, type Bounds } from './bounds.js';
export {
  buildHouse,
  type BuildHouseOptions,
  SLAB_THICKNESS_M,
  CEILING_THICKNESS_M,
  OPEN_AREA_DEPTH_M,
  PORCH_COVER_THICKNESS_M,
  OUTDOOR_POLE_M,
  porchPosts,
} from './house.js';
export { type NodeRole } from './mesh.js';
export { clampAlongWall, DEVICE_PREFIX, deviceSpec, type PlaceholderKind } from './devices.js';
export { type DoorCardInfo, DOOR_LEAF_THICKNESS_M } from './openings.js';
export { floorOutline } from './outline.js';
export { findRoomPolygons, type FindRoomsOptions } from './rooms.js';
export { buildFlatRoof, type BuildRoofFn, type RoofWarning } from './roofStub.js';
export {
  buildRoof,
  type RoofResult,
  type RoofSettings,
  type RoofWarningCode,
} from './roof/index.js';
export { labelToken, cardSafe } from './names.js';
export { openAreasFixture, twoFloorFixture } from './fixtures.js';
export { disposeObject } from './dispose.js';
export * from './export/index.js';
