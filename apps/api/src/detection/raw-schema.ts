/**
 * Shape check of Claude's raw answer. Structured outputs already enforce the JSON schema on the
 * API path; claude-bridge only checks it afterwards, so the answer is checked here either way
 * before any geometry runs on it.
 */
import { z } from 'zod';
import type { RawExtraction } from './types.js';

const n = z.number().finite();
const point = z.array(n).min(2);
const seg = { x1: n, y1: n, x2: n, y2: n };

export const RawExtractionSchema = z.object({
  image: z.object({ width: n.positive(), height: n.positive() }),
  units: z.enum(['metric', 'imperial', 'unknown']),
  stated_scale: z.string().nullable(),
  walls: z.array(
    z.object({
      id: z.string(),
      ...seg,
      thickness_px: n,
      exterior: z.boolean(),
      confidence: n,
    }),
  ),
  openings: z.array(
    z.object({
      id: z.string(),
      wall_id: z.string(),
      type: z.enum(['door', 'sliding_door', 'double_door', 'garage_door', 'window', 'opening']),
      ...seg,
      hinge_side: z.enum(['start', 'end']).nullable(),
      swing_side: z.enum(['left', 'right']).nullable(),
      confidence: n,
    }),
  ),
  rooms: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      polygon: z.array(point),
      dimension_text: z.string().nullable(),
      width_m: n.nullable(),
      length_m: n.nullable(),
      // Answers from before open areas were read have neither: every room is walled.
      kind: z.enum(['room', 'garden', 'open_space', 'porch']).default('room'),
      covered: z.boolean().nullable().default(null),
      confidence: n,
    }),
  ),
  stairs: z.array(
    z.object({
      id: z.string(),
      polygon: z.array(point),
      treads: z.number().int().nullable(),
      direction: z.enum(['up', 'down']).nullable(),
      confidence: n,
    }),
  ),
  // Answers from before devices were read have none.
  devices: z
    .array(
      z.object({
        id: z.string(),
        kind: z.enum(['light', 'fan', 'ac', 'tv', 'switch', 'sensor', 'cover']),
        x: n,
        y: n,
        mount: z.enum(['ceiling', 'wall', 'floor']).nullable(),
        variant: z.enum(['bulb', 'tube']).nullable(),
        label: z.string(),
        confidence: n,
      }),
    )
    .default([]),
  scale_hints: z.array(z.object({ source_text: z.string(), ...seg, length_m: n })),
  warnings: z.array(z.string()),
}) satisfies z.ZodType<RawExtraction>;

/** The parsed answer, or `null` when it does not match the schema. */
export function parseRaw(json: unknown): RawExtraction | null {
  const r = RawExtractionSchema.safeParse(json);
  return r.success ? r.data : null;
}
