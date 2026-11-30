import type { Point, Wall } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import { findRoomPolygons } from '../src/rooms.js';

let n = 0;
const w = (ax: number, ay: number, bx: number, by: number): Wall => ({
  id: `w${n++}`,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thicknessM: 0.2,
  exterior: false,
  source: 'user',
});

function rect(x0: number, y0: number, x1: number, y1: number): Wall[] {
  return [w(x0, y0, x1, y0), w(x1, y0, x1, y1), w(x1, y1, x0, y1), w(x0, y1, x0, y0)];
}

function area(poly: Point[]): number {
  let s = 0;
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length]!;
    s += a.x * b.y - b.x * a.y;
  });
  return s / 2;
}

const areas = (polys: Point[][]) => polys.map(area).sort((a, b) => a - b);

describe('findRoomPolygons', () => {
  it('finds nothing for no walls or an open chain', () => {
    expect(findRoomPolygons([])).toEqual([]);
    expect(findRoomPolygons([w(0, 0, 4, 0), w(4, 0, 4, 3)])).toEqual([]);
  });

  it('finds one CCW room for a rectangle drawn clockwise', () => {
    const walls = rect(0, 0, 4, 3).map((x) => ({ ...x, a: x.b, b: x.a }));
    const rooms = findRoomPolygons(walls);
    expect(rooms).toHaveLength(1);
    expect(area(rooms[0]!)).toBeCloseTo(12);
    expect(rooms[0]).toHaveLength(4);
  });

  it('splits a rectangle into two rooms with an interior T-junction wall', () => {
    // The dividing wall ends on the middle of the long walls without them being split.
    const rooms = findRoomPolygons([...rect(0, 0, 6, 4), w(2, 0, 2, 4)]);
    expect(areas(rooms)).toEqual([8, 16]);
  });

  it('handles an X crossing into four rooms', () => {
    const rooms = findRoomPolygons([...rect(0, 0, 4, 4), w(2, 0, 2, 4), w(0, 2, 4, 2)]);
    expect(areas(rooms)).toEqual([4, 4, 4, 4]);
  });

  it('merges endpoints that are within epsilon and ignores dangling stubs', () => {
    const walls = [
      w(0, 0, 4, 0),
      w(4.01, 0.005, 4, 3),
      w(4, 3, 0, 3.01),
      w(0, 3, 0, 0),
      w(2, 3, 2, 2), // stub into the room
      w(4, 1, 6, 1), // stub outside
    ];
    const rooms = findRoomPolygons(walls);
    expect(rooms).toHaveLength(1);
    expect(area(rooms[0]!)).toBeCloseTo(12, 1);
  });

  it('drops collinear vertices from T-junctions', () => {
    const rooms = findRoomPolygons([...rect(0, 0, 6, 4), w(2, 0, 2, 4)]);
    for (const r of rooms) expect(r).toHaveLength(4);
  });

  it('handles an L-shaped house with an angled wall', () => {
    const walls = [
      w(0, 0, 6, 0),
      w(6, 0, 6, 3),
      w(6, 3, 3, 3),
      w(3, 3, 3, 6),
      w(3, 6, 0, 6),
      w(0, 6, 0, 0),
      w(0, 3, 3, 0), // diagonal cuts a triangle off the corner
    ];
    expect(areas(findRoomPolygons(walls))).toEqual([4.5, 22.5]);
  });

  it('keeps two separate buildings apart and ignores tiny slivers', () => {
    const rooms = findRoomPolygons([
      ...rect(0, 0, 2, 2),
      ...rect(5, 0, 7, 3),
      ...rect(10, 0, 10.2, 0.2),
    ]);
    expect(areas(rooms)).toEqual([4, 6]);
  });

  it('handles collinear overlapping walls', () => {
    const walls = [w(0, 0, 3, 0), w(2, 0, 4, 0), w(4, 0, 4, 2), w(4, 2, 0, 2), w(0, 2, 0, 0)];
    const rooms = findRoomPolygons(walls);
    expect(areas(rooms)).toEqual([8]);
  });

  it('splits near-collinear overlapping walls (1 mm off)', () => {
    const walls = [w(0, 0, 3, 0), w(2, 0.001, 4, 0), w(4, 0, 4, 2), w(4, 2, 0, 2), w(0, 2, 0, 0)];
    const rooms = findRoomPolygons(walls);
    expect(rooms).toHaveLength(1);
    expect(area(rooms[0]!)).toBeCloseTo(8, 2);
  });

  it('drops straight-through vertices a few mm off the line', () => {
    // Junction node is created on the long wall first; the divider ends 5 mm away from it.
    const walls = [w(0, 0, 6, 0), w(2, 0.005, 2, 4), ...rect(0, 0, 6, 4).slice(1)];
    const rooms = findRoomPolygons(walls);
    expect(areas(rooms).map((a) => Math.round(a))).toEqual([8, 16]);
    for (const r of rooms) expect(r).toHaveLength(4);
  });

  it('ignores a free-standing loop inside a room (no holes in Room)', () => {
    const rooms = findRoomPolygons([...rect(0, 0, 6, 4), ...rect(2, 1, 3, 2)]);
    expect(areas(rooms)).toEqual([24]);
  });
});
