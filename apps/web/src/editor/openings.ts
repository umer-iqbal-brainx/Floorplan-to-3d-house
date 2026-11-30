/**
 * Doors and windows on walls. An opening is stored as `t` (centre, 0 at wall.a, 1 at wall.b)
 * plus a width in metres, and must stay inside its wall.
 */
import type { Opening, OpeningKind, PlanDoc, Point, Wall } from '@floorplan/plan-schema';
import { closestOnSegment, dist, round } from './geom';

export interface OpeningDefaults {
  widthM: number;
  heightM: number;
  sillM: number;
}

export const OPENING_DEFAULTS: Record<OpeningKind, OpeningDefaults> = {
  door: { widthM: 0.9, heightM: 2.1, sillM: 0 },
  sliding_door: { widthM: 1.8, heightM: 2.1, sillM: 0 },
  double_door: { widthM: 1.6, heightM: 2.1, sillM: 0 },
  garage_door: { widthM: 2.5, heightM: 2.2, sillM: 0 },
  window: { widthM: 1.2, heightM: 1.2, sillM: 0.9 },
  opening: { widthM: 0.9, heightM: 2.1, sillM: 0 },
};

/** Door-like kinds swing or slide; windows and plain openings do not. */
export const isDoorKind = (k: OpeningKind): boolean => k !== 'window' && k !== 'opening';

/**
 * Clamp the centre parameter so the opening's full width stays on the wall. If the opening is
 * wider than the wall it is centred (see `openingFits`).
 */
export function clampOpeningT(t: number, widthM: number, wallLenM: number): number {
  if (wallLenM <= 0) return 0.5;
  const half = widthM / 2 / wallLenM;
  if (half >= 0.5) return 0.5;
  return round(Math.min(1 - half, Math.max(half, t)), 6);
}

/** Shrink the width to the wall length if needed and clamp the centre onto the wall. */
export function fitOpening<T extends Pick<Opening, 't' | 'widthM'>>(o: T, wallLenM: number): T {
  const widthM = Math.min(o.widthM, round(wallLenM, 3));
  return { ...o, widthM, t: clampOpeningT(o.t, widthM, wallLenM) };
}

export function openingFits(o: Pick<Opening, 'widthM'>, wall: Pick<Wall, 'a' | 'b'>): boolean {
  return o.widthM <= dist(wall.a, wall.b) + 1e-9;
}

/** Largest width allowed for an opening on this wall. */
export const maxOpeningWidth = (wall: Pick<Wall, 'a' | 'b'>): number => dist(wall.a, wall.b);

/** The two ends of the opening along its wall, in plan metres (start end first). */
export function openingEnds(o: Opening, wall: Wall): [Point, Point] {
  const L = dist(wall.a, wall.b);
  const ux = (wall.b.x - wall.a.x) / L;
  const uy = (wall.b.y - wall.a.y) / L;
  const cx = wall.a.x + (wall.b.x - wall.a.x) * o.t;
  const cy = wall.a.y + (wall.b.y - wall.a.y) * o.t;
  const h = o.widthM / 2;
  return [
    { x: cx - ux * h, y: cy - uy * h },
    { x: cx + ux * h, y: cy + uy * h },
  ];
}

/** Create an opening of `kind` on `wall` with its centre at the projection of `p`. */
export function makeOpening(
  wall: Wall,
  p: Point,
  kind: OpeningKind,
  id: string,
  overrides: Partial<OpeningDefaults> = {},
): Opening {
  const d = { ...OPENING_DEFAULTS[kind], ...overrides };
  const L = dist(wall.a, wall.b);
  const widthM = Math.min(d.widthM, round(L, 3));
  const { t } = closestOnSegment(p, wall.a, wall.b);
  return {
    id,
    wallId: wall.id,
    kind,
    t: clampOpeningT(t, widthM, L),
    widthM,
    heightM: d.heightM,
    sillM: d.sillM,
    hinge: 'start',
    swing: 'left',
  };
}

export function addOpening(plan: PlanDoc, opening: Opening): PlanDoc {
  return { ...plan, openings: [...plan.openings, opening] };
}

/** Drag an opening along its wall: centre goes to the projection of `p`, clamped. */
export function moveOpening(plan: PlanDoc, id: string, p: Point): PlanDoc {
  return updateOpening(plan, id, (o, wall) => {
    const { t } = closestOnSegment(p, wall.a, wall.b);
    return { ...o, t: clampOpeningT(t, o.widthM, dist(wall.a, wall.b)) };
  });
}

export type OpeningPatch = Partial<
  Pick<Opening, 'kind' | 'widthM' | 'heightM' | 'sillM' | 'hinge' | 'swing'>
>;

/**
 * Change opening properties. Width is limited to the wall length and the centre is re-clamped,
 * so the opening always stays inside the wall.
 */
export function patchOpening(plan: PlanDoc, id: string, patch: OpeningPatch): PlanDoc {
  return updateOpening(plan, id, (o, wall) => {
    const L = dist(wall.a, wall.b);
    const next = { ...o, ...patch };
    if (!(next.widthM > 0)) next.widthM = o.widthM;
    if (!(next.heightM > 0)) next.heightM = o.heightM;
    if (!(next.sillM >= 0)) next.sillM = o.sillM;
    next.widthM = Math.min(next.widthM, round(L, 3));
    next.t = clampOpeningT(next.t, next.widthM, L);
    return next;
  });
}

export const flipHinge = (plan: PlanDoc, id: string): PlanDoc =>
  updateOpening(plan, id, (o) => ({ ...o, hinge: o.hinge === 'start' ? 'end' : 'start' }));

export const flipSwing = (plan: PlanDoc, id: string): PlanDoc =>
  updateOpening(plan, id, (o) => ({ ...o, swing: o.swing === 'left' ? 'right' : 'left' }));

export function deleteOpenings(plan: PlanDoc, ids: ReadonlySet<string>): PlanDoc {
  return {
    ...plan,
    openings: plan.openings.filter((o) => !ids.has(o.id)),
    devices: plan.devices.filter((d) => d.openingId === undefined || !ids.has(d.openingId)),
  };
}

function updateOpening(
  plan: PlanDoc,
  id: string,
  fn: (o: Opening, wall: Wall) => Opening,
): PlanDoc {
  const walls = new Map(plan.walls.map((w) => [w.id, w]));
  return {
    ...plan,
    openings: plan.openings.map((o) => {
      const wall = walls.get(o.wallId);
      return o.id === id && wall ? fn(o, wall) : o;
    }),
  };
}
