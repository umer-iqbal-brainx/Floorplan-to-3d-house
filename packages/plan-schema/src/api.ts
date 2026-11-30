/**
 * REST request bodies and response shapes shared by apps/api and apps/web (`/api/v1/...`).
 * Responses extend the plan model types, so a ProjectDto can be used wherever a Project is.
 */
import { z } from 'zod';
import {
  PlanDocSchema,
  PointSchema,
  RoofSchema,
  ScaleSchema,
  type Floor,
  type Project,
  type Roof,
} from './model.js';

export const DEFAULT_ROOF: Roof = { type: 'gable', pitchDeg: 30, overhangM: 0.4 };
/** Default image scale before the user calibrates it (1 px = 1 cm). */
export const DEFAULT_M_PER_PX = 0.01;
/** Largest accepted plan image upload. */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const IMAGE_CONTENT_TYPES = ['image/png', 'image/jpeg'] as const;
export type ImageContentType = (typeof IMAGE_CONTENT_TYPES)[number];

const name = z.string().trim().min(1).max(200);
const version = z.number().int().nonnegative();
const heightM = z.number().finite().positive().max(20);

export const CreateProjectBodySchema = z.strictObject({
  name,
  roof: RoofSchema.optional(),
});

/** `version` is the version the client last saw; a mismatch returns 409. */
export const UpdateProjectBodySchema = z.strictObject({
  version,
  name: name.optional(),
  roof: RoofSchema.optional(),
});

export const CreateFloorBodySchema = z.strictObject({
  name: name.optional(),
  heightM: heightM.optional(),
});

export const UpdateFloorBodySchema = z.strictObject({
  version,
  name: name.optional(),
  heightM: heightM.optional(),
  scale: ScaleSchema.optional(),
  offset: PointSchema.optional(),
  plan: PlanDocSchema.optional(),
});

/** Every floor id of the project, bottom floor first. */
export const ReorderFloorsBodySchema = z.strictObject({
  floorIds: z.array(z.uuid()).min(1),
});

export type CreateProjectBody = z.infer<typeof CreateProjectBodySchema>;
export type UpdateProjectBody = z.infer<typeof UpdateProjectBodySchema>;
export type CreateFloorBody = z.infer<typeof CreateFloorBodySchema>;
export type UpdateFloorBody = z.infer<typeof UpdateFloorBodySchema>;
export type ReorderFloorsBody = z.infer<typeof ReorderFloorsBodySchema>;

export interface FloorDto extends Floor {
  /** Bumped on every PATCH (name, height, scale, offset, plan). Image uploads do not bump it. */
  version: number;
  /** Same-origin URL of the plan image, `null` until one is uploaded. */
  imageUrl: string | null;
}

export interface ProjectDto extends Project {
  version: number;
  updatedAt: string;
  /** Sorted by index, bottom floor first. */
  floors: FloorDto[];
}

/** Latest GLB export of a project (`/api/v1/projects/:id/export`). */
export interface ExportInfo {
  projectId: string;
  byteSize: number;
  updatedAt: string;
  /** Same-origin URL of the GLB, with a cache-busting query. */
  url: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  floorCount: number;
  updatedAt: string;
}

/** Body of a 409 response. `current` is the server copy to reload from. */
export interface ConflictBody<T> {
  statusCode: 409;
  message: string;
  current: T;
}
