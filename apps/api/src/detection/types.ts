// Raw Claude output (pixel space, image y-down) and the post-processed plan.
//
// The plan types below are the spike's working shape (metres, Y-up, Wall a/b,
// Opening t 0..1). They keep confidence and nullable hinge/swing that the shared
// @floorplan/plan-schema lacks; src/toSharedPlan.ts maps to the shared shape and
// lists the gaps.

export type OpeningType =
  'door' | 'sliding_door' | 'double_door' | 'garage_door' | 'window' | 'opening';
export type HingeSide = 'start' | 'end';
export type SwingSide = 'left' | 'right';

export interface RawWall {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness_px: number;
  exterior: boolean;
  confidence: number;
}
export interface RawOpening {
  id: string;
  wall_id: string;
  type: OpeningType;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  hinge_side: HingeSide | null;
  swing_side: SwingSide | null;
  confidence: number;
}
export interface RawRoom {
  id: string;
  label: string;
  polygon: number[][];
  dimension_text: string | null;
  width_m: number | null;
  length_m: number | null;
  confidence: number;
}
export interface RawStair {
  id: string;
  polygon: number[][];
  treads: number | null;
  direction: 'up' | 'down' | null;
  confidence: number;
}
export interface RawScaleHint {
  source_text: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  length_m: number;
}
export interface RawExtraction {
  image: { width: number; height: number };
  units: 'metric' | 'imperial' | 'unknown';
  stated_scale: string | null;
  walls: RawWall[];
  openings: RawOpening[];
  rooms: RawRoom[];
  stairs: RawStair[];
  scale_hints: RawScaleHint[];
  warnings: string[];
}

// ---- Plan types (local stand-in for packages/plan-schema) ----

export interface Vec2 {
  x: number;
  y: number;
}

export interface PlanWall {
  id: string;
  a: Vec2;
  b: Vec2;
  thicknessM: number;
  exterior: boolean;
  source: 'ai' | 'user';
  confidence: number;
  /** Id of the Claude wall this segment came from (before junction split). */
  rawId: string;
}
export interface PlanOpening {
  id: string;
  wallId: string;
  kind: OpeningType;
  /** Centre of the opening along the wall, 0 at a, 1 at b. */
  t: number;
  widthM: number;
  /** Hinge at the end nearer wall.a ("start") or wall.b ("end"). */
  hinge: HingeSide | null;
  /** Leaf swings to the left/right of the wall direction a->b, in Y-up plan coordinates. */
  swing: SwingSide | null;
  confidence: number;
}
export interface PlanRoom {
  id: string;
  label: string;
  polygon: Vec2[]; /** counter-clockwise in Y-up */
  dimensionText: string | null;
  widthM: number | null;
  lengthM: number | null;
  confidence: number;
}
export interface PlanStair {
  id: string;
  polygon: Vec2[];
  treads: number | null;
  direction: 'up' | 'down' | null;
  confidence: number;
}
export interface PlanDoc {
  version: 1;
  walls: PlanWall[];
  openings: PlanOpening[];
  rooms: PlanRoom[];
  stairs: PlanStair[];
}

export interface PostprocessResult {
  plan: PlanDoc;
  mPerPx: number;
  scaleSource: 'given' | 'hints' | 'default';
  imageHeightPx: number;
  warnings: string[];
}
