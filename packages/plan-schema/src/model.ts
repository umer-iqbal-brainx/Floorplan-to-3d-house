/**
 * Plan data model (docs/plan.md section 3).
 *
 * Units are metres everywhere. Plan coordinates are 2D (x right, y up), origin at the
 * bottom-left of floor 0's plan. Pixels only exist in the image layer and the raw AI response.
 */
import { z } from 'zod';

export const PLAN_DOC_VERSION = 1;
export const DEFAULT_FLOOR_HEIGHT_M = 2.8;

const id = z.string().min(1);
const finite = z.number().finite();
const positive = finite.positive();
const nonNegative = finite.nonnegative();

/** Home Assistant `domain.object_id`. */
export const HA_ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;

export const PointSchema = z.object({ x: finite, y: finite });

/** Closed polygon, at least 3 points. The last point is not repeated. */
export const PolygonSchema = z.array(PointSchema).min(3);

export const SourceSchema = z.enum(['ai', 'user']);

export const WallSchema = z.object({
  id,
  a: PointSchema,
  b: PointSchema,
  thicknessM: positive,
  exterior: z.boolean(),
  source: SourceSchema,
});

/** Same kinds the AI extraction returns (docs/ai-extraction-prompt.md). */
export const OpeningKindSchema = z.enum([
  'door',
  'sliding_door',
  'double_door',
  'garage_door',
  'window',
  'opening',
]);

export const OpeningSchema = z.object({
  id,
  wallId: id,
  kind: OpeningKindSchema,
  /** Position of the opening centre along the wall, 0 at `a`, 1 at `b`. */
  t: finite.min(0).max(1),
  widthM: positive,
  heightM: positive,
  sillM: nonNegative,
  hinge: z.enum(['start', 'end']),
  /** Side of the wall direction a->b the door swings to. */
  swing: z.enum(['left', 'right']),
});

export const StairSchema = z.object({
  id,
  polygon: PolygonSchema,
  treads: z.number().int().positive(),
  direction: z.enum(['up', 'down']),
  fromFloorId: id,
  toFloorId: id,
});

/**
 * Kinds of open area: a named area without walls (garden, open space, porch). Drawn by hand in
 * the editor; walls never re-detect or reshape it.
 */
export const OpenAreaKindSchema = z.enum(['garden', 'open_space', 'porch']);
export type OpenAreaKind = z.infer<typeof OpenAreaKindSchema>;

/** Kinds that can carry a cover (a roof slab on posts at storey height). */
export const COVERABLE_AREA_KINDS: ReadonlySet<OpenAreaKind> = new Set(['porch']);

export const RoomSchema = z
  .object({
    id,
    label: z.string(),
    polygon: PolygonSchema,
    /**
     * Set for an open area: a room with no walls around it. Omitted = a room enclosed by walls
     * (or an AI room whose walls have a gap). Plans saved before open areas have no such field.
     */
    openKind: OpenAreaKindSchema.optional(),
    /** Porches only: a cover on posts at storey height. Omitted = open to the sky. */
    covered: z.boolean().optional(),
  })
  .superRefine((r, ctx) => {
    if (r.covered !== undefined && !(r.openKind && COVERABLE_AREA_KINDS.has(r.openKind))) {
      ctx.addIssue({
        code: 'custom',
        message: `Only a porch can be covered (room "${r.id}")`,
        path: ['covered'],
      });
    }
  });

/** True for an open area (garden, open space, porch): a room that walls do not make. */
export const isOpenArea = (r: Pick<Room, 'openKind'>): boolean => r.openKind !== undefined;

export const DeviceKindSchema = z.enum([
  'light',
  'fan',
  'ac',
  'tv',
  'switch',
  'sensor',
  'cover',
  'door',
]);

/** Where a device is fixed. `wall` devices also carry the `wallId` they hang on. */
export const DeviceMountSchema = z.enum(['ceiling', 'wall', 'floor']);

/** Light fittings. Omitted = `bulb`. */
export const LightVariantSchema = z.enum(['bulb', 'tube']);

export type DeviceKind = z.infer<typeof DeviceKindSchema>;
export type DeviceMount = z.infer<typeof DeviceMountSchema>;
export type LightVariant = z.infer<typeof LightVariantSchema>;

/**
 * Mounts each kind can use, default first. A device without `mount` uses the default. Door
 * devices sit on their door opening and covers float at a fixed height, so they have no choice.
 */
export const DEVICE_MOUNTS: Record<DeviceKind, readonly DeviceMount[]> = {
  light: ['ceiling', 'wall'],
  fan: ['ceiling'],
  ac: ['wall', 'ceiling'],
  tv: ['wall', 'floor'],
  switch: ['wall'],
  sensor: ['ceiling', 'wall'],
  cover: [],
  door: [],
};

/**
 * Kinds whose devices always store `mount`. Sensors existed before mounts: a sensor saved then
 * has no `mount` and keeps its old placement, an 8 cm box at 1.54 m over its position.
 */
export const MOUNT_STORED: ReadonlySet<DeviceKind> = new Set(['sensor']);

/**
 * The mount a device uses: its own, else its kind's default. `undefined` for door and cover,
 * and for a sensor saved before mounts existed (`MOUNT_STORED`).
 */
export function deviceMount(d: { kind: DeviceKind; mount?: DeviceMount }): DeviceMount | undefined {
  return d.mount ?? (MOUNT_STORED.has(d.kind) ? undefined : DEVICE_MOUNTS[d.kind][0]);
}

/** The `mount` to save for a device: omitted for the kind's default, except in `MOUNT_STORED`. */
export function storedMount(
  kind: DeviceKind,
  mount: DeviceMount | undefined,
): DeviceMount | undefined {
  return mount === DEVICE_MOUNTS[kind][0] && !MOUNT_STORED.has(kind) ? undefined : mount;
}

/**
 * Home Assistant domains that fit each kind, most likely first. Used to filter entity lists and
 * pick the example id. A door sensor is a `binary_sensor` (device class door, window or opening).
 */
export const DEVICE_KIND_DOMAINS: Record<DeviceKind, readonly string[]> = {
  light: ['light', 'switch', 'input_boolean'],
  fan: ['fan', 'switch', 'input_boolean'],
  ac: ['climate'],
  tv: ['media_player', 'switch', 'input_boolean'],
  switch: ['switch', 'light', 'input_boolean'],
  sensor: ['binary_sensor', 'sensor'],
  cover: ['cover'],
  door: ['binary_sensor'],
};

export const DeviceSchema = z.object({
  id,
  kind: DeviceKindSchema,
  /** Plan position. For a `wall` mount it is on the wall face, on the room side. */
  position: PointSchema,
  roomId: id,
  /** Home Assistant entity id, for example `light.kitchen`. `null` until the device is linked. */
  entityId: z.string().regex(HA_ENTITY_ID, 'Expected a Home Assistant entity id').nullable(),
  /** Required for `kind: 'door'` (the opening the door leaf belongs to). */
  openingId: id.optional(),
  /** Omitted = the kind's default mount (`DEVICE_MOUNTS`). */
  mount: DeviceMountSchema.optional(),
  /** Required for a `wall` mount: the wall the device hangs on. */
  wallId: id.optional(),
  /** Lights only. */
  variant: LightVariantSchema.optional(),
});

function checkUniqueIds(
  items: readonly { id: string }[],
  path: string,
  ctx: z.RefinementCtx,
): Set<string> {
  const seen = new Set<string>();
  items.forEach((item, i) => {
    if (seen.has(item.id)) {
      ctx.addIssue({
        code: 'custom',
        message: `Duplicate ${path} id "${item.id}"`,
        path: [path, i, 'id'],
      });
    }
    seen.add(item.id);
  });
  return seen;
}

export const PlanDocSchema = z
  .object({
    version: z.literal(PLAN_DOC_VERSION),
    walls: z.array(WallSchema),
    openings: z.array(OpeningSchema),
    stairs: z.array(StairSchema),
    rooms: z.array(RoomSchema),
    devices: z.array(DeviceSchema),
  })
  .superRefine((plan, ctx) => {
    const wallIds = checkUniqueIds(plan.walls, 'walls', ctx);
    const openingIds = checkUniqueIds(plan.openings, 'openings', ctx);
    checkUniqueIds(plan.stairs, 'stairs', ctx);
    const roomIds = checkUniqueIds(plan.rooms, 'rooms', ctx);
    checkUniqueIds(plan.devices, 'devices', ctx);

    plan.walls.forEach((w, i) => {
      if (w.a.x === w.b.x && w.a.y === w.b.y) {
        ctx.addIssue({
          code: 'custom',
          message: `Wall "${w.id}" has zero length`,
          path: ['walls', i],
        });
      }
    });
    plan.openings.forEach((o, i) => {
      if (!wallIds.has(o.wallId)) {
        ctx.addIssue({
          code: 'custom',
          message: `Opening "${o.id}" references unknown wall "${o.wallId}"`,
          path: ['openings', i, 'wallId'],
        });
      }
    });
    plan.devices.forEach((d, i) => {
      if (!roomIds.has(d.roomId)) {
        ctx.addIssue({
          code: 'custom',
          message: `Device "${d.id}" references unknown room "${d.roomId}"`,
          path: ['devices', i, 'roomId'],
        });
      }
      if (d.kind === 'door' && d.openingId === undefined) {
        ctx.addIssue({
          code: 'custom',
          message: `Door device "${d.id}" must reference an opening`,
          path: ['devices', i, 'openingId'],
        });
      }
      if (d.mount !== undefined && !DEVICE_MOUNTS[d.kind].includes(d.mount)) {
        ctx.addIssue({
          code: 'custom',
          message: `Device "${d.id}" of kind ${d.kind} cannot have a ${d.mount} mount`,
          path: ['devices', i, 'mount'],
        });
      }
      const onWall = deviceMount(d) === 'wall';
      if (onWall && (d.wallId === undefined || !wallIds.has(d.wallId))) {
        ctx.addIssue({
          code: 'custom',
          message:
            d.wallId === undefined
              ? `Wall-mounted device "${d.id}" must reference a wall`
              : `Device "${d.id}" references unknown wall "${d.wallId}"`,
          path: ['devices', i, 'wallId'],
        });
      }
      if (!onWall && d.wallId !== undefined) {
        ctx.addIssue({
          code: 'custom',
          message: `Device "${d.id}" has a wall but is not wall-mounted`,
          path: ['devices', i, 'wallId'],
        });
      }
      if (d.variant !== undefined && d.kind !== 'light') {
        ctx.addIssue({
          code: 'custom',
          message: `Only lights have a variant (device "${d.id}")`,
          path: ['devices', i, 'variant'],
        });
      }
      if (d.openingId !== undefined && !openingIds.has(d.openingId)) {
        ctx.addIssue({
          code: 'custom',
          message: `Device "${d.id}" references unknown opening "${d.openingId}"`,
          path: ['devices', i, 'openingId'],
        });
      }
    });
  });

/** Image scale: metres per image pixel. */
export const ScaleSchema = z.object({ mPerPx: positive });

export const FloorSchema = z.object({
  id,
  index: z.number().int().nonnegative(),
  name: z.string(),
  elevationM: finite,
  heightM: positive.default(DEFAULT_FLOOR_HEIGHT_M),
  /** MinIO object key of the uploaded plan image, `null` until an image is uploaded. */
  imageKey: z.string().nullable(),
  scale: ScaleSchema,
  /** Alignment offset to floor 0, in metres. */
  offset: PointSchema,
  plan: PlanDocSchema,
});

export const RoofSchema = z.object({
  type: z.enum(['flat', 'gable', 'hip']),
  pitchDeg: finite.min(0).lt(90),
  overhangM: nonNegative,
  /** Gable roofs: indices of top floor outline edges that become gable ends. Omitted = auto pick. */
  gableEdges: z.array(z.number().int().nonnegative()).optional(),
  /** Flat roofs: parapet height in metres. Omitted = 0 (no parapet). */
  parapetHeightM: nonNegative.optional(),
});

export const ProjectSchema = z
  .object({
    id,
    name: z.string().min(1),
    roof: RoofSchema,
    floors: z.array(FloorSchema),
  })
  .superRefine((project, ctx) => {
    const floorIds = checkUniqueIds(project.floors, 'floors', ctx);
    const indexes = new Set<number>();
    project.floors.forEach((floor, fi) => {
      if (indexes.has(floor.index)) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate floor index ${floor.index}`,
          path: ['floors', fi, 'index'],
        });
      }
      indexes.add(floor.index);
    });
    // Floor 0 is the coordinate origin and the alignment reference for every other floor.
    if (project.floors.length > 0 && !indexes.has(0)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Project has no floor with index 0',
        path: ['floors'],
      });
    }
    project.floors.forEach((floor, fi) => {
      floor.plan.stairs.forEach((s, si) => {
        if (s.fromFloorId === s.toFloorId) {
          ctx.addIssue({
            code: 'custom',
            message: `Stair "${s.id}" starts and ends on the same floor`,
            path: ['floors', fi, 'plan', 'stairs', si, 'toFloorId'],
          });
        } else if (s.fromFloorId !== floor.id && s.toFloorId !== floor.id) {
          ctx.addIssue({
            code: 'custom',
            message: `Stair "${s.id}" is on floor "${floor.id}" but connects neither end to it`,
            path: ['floors', fi, 'plan', 'stairs', si],
          });
        }
        for (const key of ['fromFloorId', 'toFloorId'] as const) {
          if (!floorIds.has(s[key])) {
            ctx.addIssue({
              code: 'custom',
              message: `Stair "${s.id}" references unknown floor "${s[key]}"`,
              path: ['floors', fi, 'plan', 'stairs', si, key],
            });
          }
        }
      });
    });
  });

export type Point = z.infer<typeof PointSchema>;
/** 2D vector in metres (same shape as Point). */
export type Vec2 = Point;
export type Scale = z.infer<typeof ScaleSchema>;
export type Polygon = z.infer<typeof PolygonSchema>;
export type Wall = z.infer<typeof WallSchema>;
export type OpeningKind = z.infer<typeof OpeningKindSchema>;
export type Opening = z.infer<typeof OpeningSchema>;
export type Stair = z.infer<typeof StairSchema>;
export type Room = z.infer<typeof RoomSchema>;
export type Device = z.infer<typeof DeviceSchema>;
export type PlanDoc = z.infer<typeof PlanDocSchema>;
export type Floor = z.infer<typeof FloorSchema>;
/** Floor as accepted on input (heightM may be omitted and defaults to 2.8). */
export type FloorInput = z.input<typeof FloorSchema>;
export type Roof = z.infer<typeof RoofSchema>;
export type Project = z.infer<typeof ProjectSchema>;
export type ProjectInput = z.input<typeof ProjectSchema>;

export function emptyPlanDoc(): PlanDoc {
  return { version: PLAN_DOC_VERSION, walls: [], openings: [], stairs: [], rooms: [], devices: [] };
}
