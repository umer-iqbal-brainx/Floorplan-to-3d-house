// Ported from spikes/claude-extraction/test/postprocess.test.ts (Spike C).
import { describe, expect, it } from 'vitest';
import {
  buildGraph,
  planToPx,
  postprocess,
  rescale,
  scaleFromHints,
  signedArea,
  splitTJunctions,
  swingNormal,
} from '../src/detection/postprocess.js';
import type { RawExtraction, RawOpening, RawWall } from '../src/detection/types.js';

const wall = (
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  extra: Partial<RawWall> = {},
): RawWall => ({ id, x1, y1, x2, y2, thickness_px: 6, exterior: true, confidence: 0.9, ...extra });

const door = (
  o: Partial<RawOpening> & Pick<RawOpening, 'x1' | 'y1' | 'x2' | 'y2' | 'wall_id'>,
): RawOpening => ({
  id: 'd1',
  type: 'door',
  hinge_side: 'start',
  swing_side: 'left',
  confidence: 0.9,
  ...o,
});

const raw = (walls: RawWall[], openings: RawOpening[] = [], size = 100): RawExtraction => ({
  image: { width: size, height: size },
  units: 'metric',
  stated_scale: null,
  walls,
  openings,
  rooms: [],
  stairs: [],
  devices: [],
  scale_hints: [],
  warnings: [],
});

describe('rescale', () => {
  it('maps resized px to original px', () => {
    const r = rescale(raw([wall('a', 10, 20, 50, 20)]), 200, 400);
    expect(r.walls[0]).toMatchObject({ x1: 20, y1: 80, x2: 100, y2: 80 });
    expect(r.image).toEqual({ width: 200, height: 400 });
  });
});

describe('buildGraph', () => {
  it('merges endpoints within tolerance and snaps to orthogonal', () => {
    const w: string[] = [];
    const g = buildGraph(raw([wall('a', 10, 10, 90, 12), wall('b', 92, 11, 91, 90)]), 8, 5, w);
    expect(g.nodes).toHaveLength(3);
    const [a, b] = g.walls;
    // horizontal wall: both ends share y; vertical: both ends share x; corner shared
    expect(g.nodes[a!.a]!.y).toBeCloseTo(g.nodes[a!.b]!.y);
    expect(g.nodes[b!.a]!.x).toBeCloseTo(g.nodes[b!.b]!.x);
    expect(a!.b).toBe(b!.a);
  });

  it('keeps a long, slightly angled wall angled when snapping would move it more than tol', () => {
    const w: string[] = [];
    // 2.7 degrees over 1000 px: 47 px offset, far above the 8 px tolerance
    const g = buildGraph(raw([wall('slant', 700, 100, 747, 1100)], [], 1200), 8, 5, w);
    expect(g.nodes[g.walls[0]!.b]!.x - g.nodes[g.walls[0]!.a]!.x).toBeCloseTo(47);
  });

  it('drops zero-length and duplicate walls', () => {
    const w: string[] = [];
    const g = buildGraph(
      raw([wall('a', 10, 10, 90, 10), wall('z', 50, 50, 52, 51), wall('dup', 90, 10, 10, 10)]),
      8,
      5,
      w,
    );
    expect(g.walls).toHaveLength(1);
    expect(w.join()).toMatch(/zero-length wall z/);
    expect(w.join()).toMatch(/duplicate wall dup/);
  });
});

describe('splitTJunctions', () => {
  it('splits the host wall where another wall ends on it', () => {
    const w: string[] = [];
    const g0 = buildGraph(
      raw([wall('top', 0, 10, 100, 10), wall('stem', 40, 11, 40, 90)]),
      8,
      5,
      w,
    );
    const g = splitTJunctions(g0, 8, w);
    expect(g.walls).toHaveLength(3);
    const pieces = g.walls.filter((x) => x.rawId === 'top');
    expect(pieces).toHaveLength(2);
    // the shared node is projected exactly onto the host wall
    const shared = pieces[0]!.b;
    expect(g.nodes[shared]).toEqual({ x: 40, y: 10 });
    expect(g.walls.find((x) => x.rawId === 'stem')!.a).toBe(shared);
  });
});

describe('openings', () => {
  it('re-attaches an opening to the split segment that contains it', () => {
    const r = raw(
      [wall('top', 0, 10, 100, 10), wall('stem', 50, 10, 50, 90)],
      [door({ wall_id: 'top', x1: 70, y1: 10, x2: 90, y2: 10 })],
    );
    const res = postprocess(r, { originalWidth: 100, originalHeight: 100, mPerPx: 0.1 });
    const o = res.plan.openings[0]!;
    const host = res.plan.walls.find((w) => w.id === o.wallId)!;
    expect(host.rawId).toBe('top');
    expect(host.a.x).toBeCloseTo(5); // second piece, x 50..100 px
    expect(o.t).toBeCloseTo(0.6);
    expect(o.widthM).toBeCloseTo(2);
  });

  it('flips hinge when the opening points run against the wall', () => {
    const r = raw(
      [wall('w', 0, 50, 100, 50)],
      [door({ wall_id: 'w', x1: 60, y1: 50, x2: 40, y2: 50, hinge_side: 'start' })],
    );
    const res = postprocess(r, { originalWidth: 100, originalHeight: 100, mPerPx: 0.1 });
    expect(res.plan.openings[0]!.hinge).toBe('end');
  });
});

describe('door swing after y-flip', () => {
  // Image 100x100 px. Bottom wall of a room drawn left->right at y=90 px (y-down).
  // The room is ABOVE it in the picture (y < 90). The door arc opens into the room,
  // so Claude reports swing_side "left" (visual left of travelling east is up).
  const r = raw(
    [
      wall('bottom', 10, 90, 90, 90),
      wall('top', 10, 10, 90, 10),
      wall('l', 10, 10, 10, 90),
      wall('r', 90, 10, 90, 90),
    ],
    [door({ wall_id: 'bottom', x1: 40, y1: 90, x2: 60, y2: 90, swing_side: 'left' })],
  );
  const res = postprocess(r, { originalWidth: 100, originalHeight: 100, mPerPx: 0.05 });
  const o = res.plan.openings[0]!;
  const host = res.plan.walls.find((w) => w.id === o.wallId)!;

  it('puts the wall near the plan origin after the flip', () => {
    expect(host.a.y).toBeCloseTo(0.5); // (100 - 90) * 0.05
    expect(host.b.x).toBeGreaterThan(host.a.x);
  });

  it('swings into the room (towards +Y in plan coordinates)', () => {
    expect(o.swing).toBe('left');
    const n = swingNormal(host, o.swing!);
    expect(n.y).toBeGreaterThan(0.99);
  });

  it('still swings into the room when Claude drew the wall right->left', () => {
    const r2 = raw(
      [wall('bottom', 90, 90, 10, 90)],
      // travelling west, the room (up in the picture) is on the visual right
      [door({ wall_id: 'bottom', x1: 60, y1: 90, x2: 40, y2: 90, swing_side: 'right' })],
    );
    const res2 = postprocess(r2, { originalWidth: 100, originalHeight: 100, mPerPx: 0.05 });
    const o2 = res2.plan.openings[0]!;
    const h2 = res2.plan.walls[0]!;
    expect(swingNormal(h2, o2.swing!).y).toBeGreaterThan(0.99);
  });

  it('reads swing from the wall direction even when the opening points run the other way', () => {
    const r3 = raw(
      [wall('bottom', 10, 90, 90, 90)],
      [
        door({
          wall_id: 'bottom',
          x1: 60,
          y1: 90,
          x2: 40,
          y2: 90,
          hinge_side: 'start',
          swing_side: 'left',
        }),
      ],
    );
    const res3 = postprocess(r3, { originalWidth: 100, originalHeight: 100, mPerPx: 0.05 });
    const o3 = res3.plan.openings[0]!;
    expect(o3.hinge).toBe('end'); // hinge at x=60, the end nearer wall.b
    expect(swingNormal(res3.plan.walls[0]!, o3.swing!).y).toBeGreaterThan(0.99);
  });

  it('survives a round trip back to pixels: swing side points up in the image', () => {
    const n = swingNormal(host, o.swing!);
    const mid = { x: (host.a.x + host.b.x) / 2, y: (host.a.y + host.b.y) / 2 };
    const tip = { x: mid.x + n.x, y: mid.y + n.y };
    expect(planToPx(tip, res.mPerPx, 100).y).toBeLessThan(planToPx(mid, res.mPerPx, 100).y);
  });
});

describe('polygons', () => {
  it('normalises room polygons to counter-clockwise in Y-up', () => {
    const r = raw([wall('w', 0, 0, 100, 0)]);
    r.rooms = [
      {
        id: 'r1',
        label: 'Kitchen',
        polygon: [
          [10, 10],
          [50, 10],
          [50, 50],
          [10, 50],
        ],
        dimension_text: null,
        width_m: null,
        length_m: null,
        kind: 'room',
        covered: null,
        confidence: 1,
      },
    ];
    const res = postprocess(r, { originalWidth: 100, originalHeight: 100, mPerPx: 1 });
    expect(signedArea(res.plan.rooms[0]!.polygon)).toBeGreaterThan(0);
  });
});

describe('scale', () => {
  it('takes the median of scale hints', () => {
    const r = raw([]);
    r.scale_hints = [
      { source_text: '4.0', x1: 0, y1: 0, x2: 100, y2: 0, length_m: 4 },
      { source_text: '3.0', x1: 0, y1: 0, x2: 0, y2: 100, length_m: 3 },
      { source_text: 'bad', x1: 0, y1: 0, x2: 0, y2: 100, length_m: 30 },
    ];
    expect(scaleFromHints(r)).toBeCloseTo(0.04);
  });

  it('falls back to a default with a warning', () => {
    const res = postprocess(raw([wall('w', 0, 0, 100, 0)]), {
      originalWidth: 100,
      originalHeight: 100,
    });
    expect(res.scaleSource).toBe('default');
    expect(res.warnings.join()).toMatch(/No scale/);
  });
});
