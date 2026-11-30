import type { Opening, Point, Wall } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import { offsetPolygon, signedArea } from '../src/polygon.js';
import { computeFootprints, openingSpans } from '../src/walls.js';

const P = (x: number, y: number): Point => ({ x, y });
const W = (id: string, a: Point, b: Point, t = 0.2): Wall => ({
  id,
  a,
  b,
  thicknessM: t,
  exterior: true,
  source: 'user',
});

/** Total footprint area; equals the union area only if pieces neither overlap nor leave gaps. */
const totalArea = (walls: Wall[]) =>
  [...computeFootprints(walls).values()].reduce((s, f) => s + signedArea(f.polygon), 0);
const hasVertex = (poly: Point[], p: Point) =>
  poly.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-9);

describe('wall joins', () => {
  it('single wall is a plain rectangle', () => {
    const fp = computeFootprints([W('a', P(0, 0), P(4, 0))]).get('a')!;
    expect(signedArea(fp.polygon)).toBeCloseTo(0.8);
    expect(fp.uStart).toBeCloseTo(0);
    expect(fp.uEnd).toBeCloseTo(4);
  });

  it('L corner is mitred with no gap or overlap', () => {
    const walls = [W('a', P(0, 0), P(4, 0)), W('b', P(0, 3), P(0, 0))];
    expect(totalArea(walls)).toBeCloseTo(4.1 * 0.2 + 0.2 * 3.1 - 0.04);
    const fps = computeFootprints(walls);
    for (const id of ['a', 'b']) {
      expect(hasVertex(fps.get(id)!.polygon, P(-0.1, -0.1))).toBe(true);
      expect(hasVertex(fps.get(id)!.polygon, P(0.1, 0.1))).toBe(true);
    }
  });

  it('T junction tiles the node', () => {
    const walls = [W('w', P(-2, 0), P(0, 0)), W('e', P(0, 0), P(2, 0)), W('s', P(0, 0), P(0, 2))];
    expect(totalArea(walls)).toBeCloseTo(0.8 + 0.2 * 1.9);
  });

  it('X junction tiles the node', () => {
    const walls = [
      W('w', P(-2, 0), P(0, 0)),
      W('e', P(0, 0), P(2, 0)),
      W('s', P(0, -2), P(0, 0)),
      W('n', P(0, 0), P(0, 2)),
    ];
    expect(totalArea(walls)).toBeCloseTo(0.8 + 0.8 - 0.04);
  });

  it('unsplit T: the stem stops flat at the host face, host untouched', () => {
    const fps = computeFootprints([W('h', P(-2, 0), P(2, 0)), W('s', P(0, 0), P(0, 2))]);
    expect(signedArea(fps.get('h')!.polygon)).toBeCloseTo(0.8);
    const stem = fps.get('s')!;
    expect(signedArea(stem.polygon)).toBeCloseTo(0.2 * 1.9);
    expect(Math.min(...stem.polygon.map((p) => p.y))).toBeCloseTo(0.1);
  });

  it('45 degree corner shares the outer and inner mitre points', () => {
    const fps = computeFootprints([W('a', P(0, 0), P(4, 0)), W('b', P(0, 0), P(3, 3))]);
    const a = fps.get('a')!.polygon;
    const b = fps.get('b')!.polygon;
    const shared = a.filter((p) => hasVertex(b, p));
    expect(shared.length).toBeGreaterThanOrEqual(2);
    expect(totalArea([W('a', P(0, 0), P(4, 0)), W('b', P(0, 0), P(3, 3))])).toBeGreaterThan(0);
  });

  it('different thicknesses meet at an L without a gap', () => {
    const walls = [W('a', P(0, 0), P(4, 0), 0.3), W('b', P(0, 3), P(0, 0), 0.1)];
    // a: y -0.15..0.15, b: x -0.05..0.05. Union = a (x -0.05..4) + b above a.
    expect(totalArea(walls)).toBeCloseTo(4.05 * 0.3 + 0.1 * 2.85);
  });

  it('straight run of two collinear walls stays straight', () => {
    const fps = computeFootprints([W('a', P(0, 0), P(2, 0)), W('b', P(2, 0), P(5, 0))]);
    expect(signedArea(fps.get('a')!.polygon)).toBeCloseTo(0.4);
    expect(fps.get('a')!.polygon).toHaveLength(4);
  });

  it('closed rectangle: total area equals the ring area', () => {
    const walls = [
      W('s', P(0, 0), P(10, 0)),
      W('e', P(10, 0), P(10, 8)),
      W('n', P(10, 8), P(0, 8)),
      W('w', P(0, 8), P(0, 0)),
    ];
    expect(totalArea(walls)).toBeCloseTo(10.2 * 8.2 - 9.8 * 7.8);
  });
});

describe('opening spans', () => {
  const o = (t: number, widthM: number, extra: Partial<Opening> = {}): Opening => ({
    id: `o${t}`,
    wallId: 'a',
    kind: 'window',
    t,
    widthM,
    heightM: 1.2,
    sillM: 0.9,
    hinge: 'start',
    swing: 'left',
    ...extra,
  });
  const corner = computeFootprints([W('a', P(0, 0), P(4, 0)), W('b', P(0, 3), P(0, 0))]).get('a')!;

  it('clamps openings out of the mitred corner', () => {
    const [s] = openingSpans(corner, [o(0, 1)], 2.8);
    expect(s!.u0).toBeCloseTo(0.1);
    expect(s!.u1).toBeCloseTo(0.5);
  });

  it('trims overlaps and drops slivers', () => {
    const spans = openingSpans(corner, [o(0.5, 1), o(0.6, 1), o(0.5, 0.004)], 2.8);
    expect(spans.map((s) => [s.u0, s.u1])).toEqual([
      [1.5, 2.5],
      [2.5, 2.9],
    ]);
  });

  it('clamps heights to the floor height', () => {
    const [s] = openingSpans(corner, [o(0.5, 1, { sillM: 2, heightM: 2 })], 2.8);
    expect(s!.top).toBeCloseTo(2.8);
  });
});

describe('offsetPolygon', () => {
  it('grows a square outwards with mitred corners', () => {
    const sq = [P(0, 0), P(2, 0), P(2, 2), P(0, 2)];
    expect(signedArea(offsetPolygon(sq, 0.5))).toBeCloseTo(9);
    expect(signedArea(offsetPolygon([...sq].reverse(), 0.5))).toBeCloseTo(9);
  });
});
