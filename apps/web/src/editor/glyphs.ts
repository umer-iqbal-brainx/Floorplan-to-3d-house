/** Plan-space line work for drawing openings (pure, so it can be tested without a canvas). */
import type { Opening, Point, Wall } from '@floorplan/plan-schema';
import { dist } from './geom';
import { openingEnds } from './openings';

export interface Glyph {
  /** Ends of the opening along the wall (the gap cut into the wall). */
  gap: [Point, Point];
  /** Solid polylines (door leaves, window panes, sliding panels). */
  lines: Point[][];
  /** Thin / dashed polylines (swing arcs, garage door). */
  thin: Point[][];
}

function arc(c: Point, r: number, from: number, to: number, steps = 16): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = from + ((to - from) * i) / steps;
    pts.push({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r });
  }
  return pts;
}

/** One swinging leaf hinged at `h`, closing towards `closed`, opening to the `n` side. */
function leaf(h: Point, closed: Point, n: Point, width: number): { line: Point[]; arc: Point[] } {
  const tip = { x: h.x + n.x * width, y: h.y + n.y * width };
  const a0 = Math.atan2(closed.y - h.y, closed.x - h.x);
  let a1 = Math.atan2(n.y, n.x);
  // Sweep the short way (90 degrees).
  if (a1 - a0 > Math.PI) a1 -= 2 * Math.PI;
  if (a0 - a1 > Math.PI) a1 += 2 * Math.PI;
  return { line: [h, tip], arc: arc(h, width, a0, a1) };
}

export function openingGlyph(o: Opening, wall: Wall): Glyph {
  const [s, e] = openingEnds(o, wall);
  const L = dist(wall.a, wall.b) || 1;
  const u = { x: (wall.b.x - wall.a.x) / L, y: (wall.b.y - wall.a.y) / L };
  const left = { x: -u.y, y: u.x };
  const n = o.swing === 'left' ? left : { x: -left.x, y: -left.y };
  const half = wall.thicknessM / 2;
  const off = (p: Point, k: number, dir = left): Point => ({
    x: p.x + dir.x * k,
    y: p.y + dir.y * k,
  });
  const g: Glyph = { gap: [s, e], lines: [], thin: [] };
  const [h, other] = o.hinge === 'start' ? [s, e] : [e, s];

  switch (o.kind) {
    case 'door': {
      const l = leaf(h, other, n, o.widthM);
      g.lines.push(l.line);
      g.thin.push(l.arc);
      break;
    }
    case 'double_door': {
      const mid = { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 };
      for (const [hh, cc] of [
        [s, mid],
        [e, mid],
      ] as const) {
        const l = leaf(hh, cc, n, o.widthM / 2);
        g.lines.push(l.line);
        g.thin.push(l.arc);
      }
      break;
    }
    case 'sliding_door': {
      const mid = { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 };
      const q = half / 2;
      g.lines.push([off(s, q), off({ x: mid.x + u.x * 0.05, y: mid.y + u.y * 0.05 }, q)]);
      g.lines.push([off({ x: mid.x - u.x * 0.05, y: mid.y - u.y * 0.05 }, -q), off(e, -q)]);
      break;
    }
    case 'garage_door':
      g.thin.push([off(s, half * 1.5, n), off(e, half * 1.5, n)]);
      g.lines.push([off(s, half), off(s, -half)], [off(e, half), off(e, -half)]);
      break;
    case 'window': {
      const q = half / 3;
      g.lines.push([off(s, q), off(e, q)], [off(s, -q), off(e, -q)]);
      g.lines.push([off(s, half), off(s, -half)], [off(e, half), off(e, -half)]);
      break;
    }
    case 'opening':
      g.lines.push([off(s, half), off(s, -half)], [off(e, half), off(e, -half)]);
      break;
  }
  return g;
}
