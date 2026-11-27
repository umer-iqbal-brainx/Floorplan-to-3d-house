import { PlanDocSchema, type PlanDoc } from '@floorplan/plan-schema';

/** Placeholder plan (metres) used until the editor exists. Validated with the shared schema. */
export const samplePlan: PlanDoc = PlanDocSchema.parse({
  version: 1,
  walls: [
    {
      id: 'w1',
      a: { x: 0, y: 0 },
      b: { x: 8, y: 0 },
      thicknessM: 0.25,
      exterior: true,
      source: 'user',
    },
    {
      id: 'w2',
      a: { x: 8, y: 0 },
      b: { x: 8, y: 6 },
      thicknessM: 0.25,
      exterior: true,
      source: 'user',
    },
    {
      id: 'w3',
      a: { x: 8, y: 6 },
      b: { x: 0, y: 6 },
      thicknessM: 0.25,
      exterior: true,
      source: 'user',
    },
    {
      id: 'w4',
      a: { x: 0, y: 6 },
      b: { x: 0, y: 0 },
      thicknessM: 0.25,
      exterior: true,
      source: 'user',
    },
    {
      id: 'w5',
      a: { x: 4, y: 0 },
      b: { x: 4, y: 6 },
      thicknessM: 0.12,
      exterior: false,
      source: 'user',
    },
  ],
  openings: [],
  stairs: [],
  rooms: [],
  devices: [],
});
