import type { OpeningKind, Point } from '@floorplan/plan-schema';
import { TriangleSoup, toWorld } from './mesh.js';
import { add, leftNormal, scale } from './polygon.js';
import { alongWall, type OpeningSpan, type WallFootprint } from './walls.js';

export const DOOR_LEAF_THICKNESS_M = 0.04;
export const WINDOW_PANE_THICKNESS_M = 0.02;

const LEAF_KINDS: ReadonlySet<OpeningKind> = new Set([
  'door',
  'double_door',
  'sliding_door',
  'garage_door',
]);

export const hasLeaf = (kind: OpeningKind): boolean => LEAF_KINDS.has(kind);

/**
 * floor3d-card binding data for a door leaf (docs/spikes/floor3d-card.md, Door rules). The card
 * finds the pivot itself from the leaf's bounding box: `side: left` = hinge at the minimum of the
 * leaf's long axis, `right` = at the maximum; `direction: outer` = +degrees about +Y.
 */
export interface DoorCardInfo {
  doortype: 'swing' | 'slide';
  side: 'left' | 'right';
  direction: 'outer' | 'inner';
  degrees: number;
  /** World position of the pivot the card will use (mid thickness, floor of the leaf). */
  hinge: [number, number, number];
  /** Long horizontal axis of the leaf bounding box, as the card reads it. */
  axis: 'x' | 'z';
}

export interface LeafPart {
  soup: TriangleSoup;
  card: DoorCardInfo;
}

/** Thin box along the wall centreline from u0 to u1, between two heights. */
function panel(fp: WallFootprint, u0: number, u1: number, y0: number, y1: number, t: number) {
  const n = scale(leftNormal(fp.dir), t / 2);
  const a = alongWall(fp, u0);
  const b = alongWall(fp, u1);
  const soup = new TriangleSoup();
  soup.prism([add(a, scale(n, -1)), add(b, scale(n, -1)), add(b, n), add(a, n)], y0, y1);
  return soup;
}

/** Unit horizontal direction into the room the door swings into (plan coords). */
export function swingNormal(fp: WallFootprint, swing: 'left' | 'right'): Point {
  const l = leftNormal(fp.dir);
  return swing === 'left' ? l : scale(l, -1);
}

function cardInfo(
  fp: WallFootprint,
  hingeU: number,
  freeU: number,
  y: number,
  swingN: Point,
  doortype: DoorCardInfo['doortype'],
): DoorCardInfo {
  const h = toWorld(alongWall(fp, hingeU), y);
  const f = toWorld(alongWall(fp, freeU), y);
  const axis = Math.abs(f.x - h.x) >= Math.abs(f.z - h.z) ? 'x' : 'z';
  const side = (axis === 'x' ? h.x < f.x : h.z < f.z) ? 'left' : 'right';
  // v: hinge -> free end (world xz); n: into the swing room. +90 deg about +Y maps (x, z) to (z, -x).
  const v = { x: f.x - h.x, z: f.z - h.z };
  const n = { x: swingN.x, z: -swingN.y };
  const direction = v.z * n.x - v.x * n.z > 0 ? 'outer' : 'inner';
  return { doortype, side, direction, degrees: 90, hinge: [h.x, h.y, h.z], axis };
}

/**
 * Door leaves in the closed position, inside the wall. Every leaf is its own baked mesh; a
 * double door gives two leaves hinged at both ends. Sliding and garage doors get one leaf with
 * `doortype: slide`.
 */
export function doorLeaves(fp: WallFootprint, span: OpeningSpan, y0: number): LeafPart[] {
  const o = span.opening;
  const yA = y0 + span.sill;
  const yB = y0 + span.top;
  const n = swingNormal(fp, o.swing);
  const gap = 0.005;
  const make = (hingeU: number, freeU: number, type: DoorCardInfo['doortype']): LeafPart => {
    const lo = Math.min(hingeU, freeU) + gap;
    const hi = Math.max(hingeU, freeU) - gap;
    return {
      soup: panel(fp, lo, hi, yA, yB - gap, DOOR_LEAF_THICKNESS_M),
      card: cardInfo(fp, hingeU < freeU ? lo : hi, hingeU < freeU ? hi : lo, yA, n, type),
    };
  };
  if (o.kind === 'double_door') {
    const mid = (span.u0 + span.u1) / 2;
    return [make(span.u0, mid, 'swing'), make(span.u1, mid, 'swing')];
  }
  const [hingeU, freeU] = o.hinge === 'start' ? [span.u0, span.u1] : [span.u1, span.u0];
  return [make(hingeU, freeU, o.kind === 'door' ? 'swing' : 'slide')];
}

export function windowPane(fp: WallFootprint, span: OpeningSpan, y0: number): TriangleSoup {
  return panel(fp, span.u0, span.u1, y0 + span.sill, y0 + span.top, WINDOW_PANE_THICKNESS_M);
}
