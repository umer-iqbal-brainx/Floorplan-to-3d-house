/**
 * Image pixels <-> plan metres, and the scale tool.
 * Pixel (px, py), y down from the image's top-left, maps to x = px * mPerPx,
 * y = (imageHeightPx - py) * mPerPx. Plan coords are local to the floor; world = plan + offset.
 */
import type { PlanDoc, Point } from '@floorplan/plan-schema';
import { dist, round } from './geom';

export const pxToPlan = (px: Point, imageHeightPx: number, mPerPx: number): Point => ({
  x: px.x * mPerPx,
  y: (imageHeightPx - px.y) * mPerPx,
});

export const planToPx = (p: Point, imageHeightPx: number, mPerPx: number): Point => ({
  x: p.x / mPerPx,
  y: imageHeightPx - p.y / mPerPx,
});

/** Image pixels between two plan points under the given scale. */
export const spanPx = (a: Point, b: Point, mPerPx: number): number => dist(a, b) / mPerPx;

/**
 * New metres-per-pixel from two points picked on the image (in plan metres under the current
 * scale) and the real distance between them.
 */
export function mPerPxFromPoints(
  a: Point,
  b: Point,
  realLengthM: number,
  currentMPerPx: number,
): number | null {
  const px = spanPx(a, b, currentMPerPx);
  if (!(px > 0) || !(realLengthM > 0) || !Number.isFinite(realLengthM)) return null;
  return realLengthM / px;
}

/**
 * Scale all plan geometry by k about the origin (the image's bottom-left corner), so traced
 * items stay on the same image pixels after the scale changes. Real-world sizes (wall
 * thickness, opening width/height/sill) are not scaled.
 */
export function rescalePlan(plan: PlanDoc, k: number): PlanDoc {
  const s = (p: Point): Point => ({ x: round(p.x * k), y: round(p.y * k) });
  return {
    ...plan,
    walls: plan.walls.map((w) => ({ ...w, a: s(w.a), b: s(w.b) })),
    stairs: plan.stairs.map((st) => ({ ...st, polygon: st.polygon.map(s) })),
    rooms: plan.rooms.map((r) => ({ ...r, polygon: r.polygon.map(s) })),
    devices: plan.devices.map((d) => ({ ...d, position: s(d.position) })),
  };
}
