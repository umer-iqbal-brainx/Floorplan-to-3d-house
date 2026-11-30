/**
 * Viewport: plan metres (y up) <-> screen pixels (y down).
 * screen = (originX + x * zoom, originY - y * zoom), zoom in pixels per metre.
 */
import type { Point } from '@floorplan/plan-schema';

export interface View {
  originX: number;
  originY: number;
  /** Screen pixels per metre. */
  zoom: number;
}

export const MIN_ZOOM = 2;
export const MAX_ZOOM = 2000;

export const toScreen = (v: View, p: Point): Point => ({
  x: v.originX + p.x * v.zoom,
  y: v.originY - p.y * v.zoom,
});

export const toPlan = (v: View, s: Point): Point => ({
  x: (s.x - v.originX) / v.zoom,
  y: (v.originY - s.y) / v.zoom,
});

/** Zoom by `factor` keeping the plan point under screen point `s` fixed. */
export function zoomAt(v: View, s: Point, factor: number): View {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * factor));
  const p = toPlan(v, s);
  return { zoom, originX: s.x - p.x * zoom, originY: s.y + p.y * zoom };
}

export const panBy = (v: View, dx: number, dy: number): View => ({
  ...v,
  originX: v.originX + dx,
  originY: v.originY + dy,
});

/** View that fits the plan rectangle [minX..maxX] x [minY..maxY] into width x height. */
export function fitView(
  box: { minX: number; minY: number; maxX: number; maxY: number },
  width: number,
  height: number,
  paddingPx = 32,
): View {
  const w = Math.max(box.maxX - box.minX, 1e-3);
  const h = Math.max(box.maxY - box.minY, 1e-3);
  const zoom = Math.min(
    MAX_ZOOM,
    Math.max(MIN_ZOOM, Math.min((width - 2 * paddingPx) / w, (height - 2 * paddingPx) / h)),
  );
  const originX = (width - w * zoom) / 2 - box.minX * zoom;
  const originY = (height + h * zoom) / 2 + box.minY * zoom;
  return { originX, originY, zoom };
}

/** Plan point to screen point, for a fixed view. */
export type ToScreen = (p: Point) => Point;

/** Konva points array from a list of points. */
export const flat = (pts: readonly Point[]): number[] => pts.flatMap((p) => [p.x, p.y]);
