import type { Point, Stair } from '@floorplan/plan-schema';
import { TriangleSoup } from './mesh.js';
import { add, dist, dot, normalize, scale, sub } from './polygon.js';

/**
 * Simple block steps inside the stair polygon.
 *
 * Convention (shared with the 2D editor): the run follows the polygon's longest edge, and the
 * stair starts at the end nearest `polygon[0]` at the `fromFloor` elevation and ends at the far
 * end at the `toFloor` elevation. `direction` is informational only. Each step is a solid block
 * from the lower elevation up to its tread, clipped to the polygon's oriented bounding box.
 */
export function stairSoup(stair: Stair, offset: Point, fromY: number, toY: number): TriangleSoup {
  const poly = stair.polygon.map((p) => add(p, offset));
  let axis = { x: 1, y: 0 };
  let best = -1;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const d = dist(p, q);
    if (d > best) {
      best = d;
      axis = normalize(sub(q, p));
    }
  }
  const across = { x: -axis.y, y: axis.x };
  const us = poly.map((p) => dot(p, axis));
  const vs = poly.map((p) => dot(p, across));
  let [u0, u1] = [Math.min(...us), Math.max(...us)];
  const [v0, v1] = [Math.min(...vs), Math.max(...vs)];
  // Start at the end nearest polygon[0].
  const start = dot(poly[0]!, axis);
  if (Math.abs(start - u1) < Math.abs(start - u0)) [u0, u1] = [u1, u0];

  const pt = (u: number, v: number): Point => add(scale(axis, u), scale(across, v));
  const soup = new TriangleSoup();
  const n = Math.max(1, stair.treads);
  const lo = Math.min(fromY, toY);
  for (let i = 0; i < n; i++) {
    const a = u0 + ((u1 - u0) * i) / n;
    const b = u0 + ((u1 - u0) * (i + 1)) / n;
    const tread = fromY + ((toY - fromY) * (i + 1)) / n;
    // Descending stairs: step i is the higher one, so its tread uses the previous height.
    const top = toY >= fromY ? tread : fromY + ((toY - fromY) * i) / n;
    soup.prism([pt(a, v0), pt(b, v0), pt(b, v1), pt(a, v1)], lo, top);
  }
  return soup;
}
