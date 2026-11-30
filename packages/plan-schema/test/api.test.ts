import { describe, expect, it } from 'vitest';
import {
  CreateFloorBodySchema,
  CreateProjectBodySchema,
  DEFAULT_ROOF,
  FloorSchema,
  ReorderFloorsBodySchema,
  RoofSchema,
  UpdateFloorBodySchema,
  UpdateProjectBodySchema,
  emptyPlanDoc,
} from '../src/index.js';

describe('API body schemas', () => {
  it('trims and requires a project name, rejects unknown keys', () => {
    expect(CreateProjectBodySchema.parse({ name: '  House ' })).toEqual({ name: 'House' });
    expect(CreateProjectBodySchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(CreateProjectBodySchema.safeParse({ name: 'x', id: 'y' }).success).toBe(false);
  });

  it('requires a version on updates', () => {
    expect(UpdateProjectBodySchema.safeParse({ name: 'x' }).success).toBe(false);
    expect(UpdateProjectBodySchema.safeParse({ version: 0, roof: DEFAULT_ROOF }).success).toBe(
      true,
    );
    expect(UpdateFloorBodySchema.safeParse({ plan: emptyPlanDoc() }).success).toBe(false);
    expect(UpdateFloorBodySchema.safeParse({ version: -1 }).success).toBe(false);
  });

  it('validates the plan, scale and height of a floor update', () => {
    const ok = { version: 3, plan: emptyPlanDoc(), scale: { mPerPx: 0.02 }, heightM: 3 };
    expect(UpdateFloorBodySchema.safeParse(ok).success).toBe(true);
    expect(UpdateFloorBodySchema.safeParse({ ...ok, scale: { mPerPx: 0 } }).success).toBe(false);
    expect(UpdateFloorBodySchema.safeParse({ ...ok, heightM: 0 }).success).toBe(false);
    expect(
      UpdateFloorBodySchema.safeParse({ ...ok, plan: { ...emptyPlanDoc(), version: 2 } }).success,
    ).toBe(false);
    expect(CreateFloorBodySchema.safeParse({ heightM: 25 }).success).toBe(false);
  });

  it('requires uuids to reorder floors', () => {
    expect(ReorderFloorsBodySchema.safeParse({ floorIds: [] }).success).toBe(false);
    expect(ReorderFloorsBodySchema.safeParse({ floorIds: ['f0'] }).success).toBe(false);
    expect(ReorderFloorsBodySchema.safeParse({ floorIds: [crypto.randomUUID()] }).success).toBe(
      true,
    );
  });

  it('has a valid default roof', () => {
    expect(RoofSchema.parse(DEFAULT_ROOF)).toEqual(DEFAULT_ROOF);
  });
});

describe('FloorSchema image key', () => {
  it('accepts a floor without an image', () => {
    const floor = {
      id: 'f0',
      index: 0,
      name: 'Ground',
      elevationM: 0,
      imageKey: null,
      scale: { mPerPx: 0.01 },
      offset: { x: 0, y: 0 },
      plan: emptyPlanDoc(),
    };
    expect(FloorSchema.parse(floor).imageKey).toBeNull();
  });
});

describe('RoofSchema optional fields', () => {
  it('accepts gable edges and a parapet, and stays valid without them', () => {
    expect(
      RoofSchema.safeParse({ ...DEFAULT_ROOF, gableEdges: [0, 2], parapetHeightM: 0.5 }).success,
    ).toBe(true);
    expect(RoofSchema.parse(DEFAULT_ROOF)).not.toHaveProperty('gableEdges');
    expect(RoofSchema.safeParse({ ...DEFAULT_ROOF, gableEdges: [-1] }).success).toBe(false);
    expect(RoofSchema.safeParse({ ...DEFAULT_ROOF, gableEdges: [1.5] }).success).toBe(false);
    expect(RoofSchema.safeParse({ ...DEFAULT_ROOF, parapetHeightM: -0.1 }).success).toBe(false);
  });
});
