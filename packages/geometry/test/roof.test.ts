import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  OutlineError,
  buildRoof,
  cleanOutline,
  offsetOutline,
  straightSkeleton,
  type P2,
  type RoofSettings,
  type Skeleton,
} from '../src/roof/index.js';

const P = (xy: number[][]): P2[] => xy.map(([x, y]) => ({ x: x!, y: y! }));

/** Test outlines in plan metres, counter-clockwise unless noted. */
const SHAPES: Record<string, { pts: P2[]; halfWidth: number }> = {
  rectangle: {
    pts: P([
      [0, 0],
      [10, 0],
      [10, 6],
      [0, 6],
    ]),
    halfWidth: 3,
  },
  L: {
    pts: P([
      [0, 0],
      [10, 0],
      [10, 4],
      [4, 4],
      [4, 10],
      [0, 10],
    ]),
    halfWidth: 2,
  },
  T: {
    pts: P([
      [0, 0],
      [12, 0],
      [12, 4],
      [8, 4],
      [8, 10],
      [4, 10],
      [4, 4],
      [0, 4],
    ]),
    halfWidth: 2,
  },
  U: {
    pts: P([
      [0, 0],
      [10, 0],
      [10, 8],
      [7, 8],
      [7, 3],
      [3, 3],
      [3, 8],
      [0, 8],
    ]),
    halfWidth: 1.5,
  },
  plus: {
    pts: P([
      [4, 0],
      [8, 0],
      [8, 4],
      [12, 4],
      [12, 8],
      [8, 8],
      [8, 12],
      [4, 12],
      [4, 8],
      [0, 8],
      [0, 4],
      [4, 4],
    ]),
    halfWidth: 2,
  },
};

/** Shapes without a simple expected ridge height. */
const IRREGULAR: Record<string, P2[]> = {
  concave: P([
    [0, 0],
    [9, 1],
    [11, 5],
    [7, 4.2],
    [8, 9],
    [3, 7.5],
    [1, 10],
    [-1, 5],
  ]),
  nearParallel: P([
    [0, 0],
    [10, 0],
    [10, 5],
    [5, 5.05],
    [0, 5],
  ]),
  nearParallelReflex: P([
    [0, 0],
    [10, 0],
    [10, 5],
    [5, 4.97],
    [0, 5],
  ]),
  tinySegments: P([
    [0, 0],
    [10, 0],
    [10, 6],
    [5.02, 6],
    [5, 6.02],
    [0, 6],
  ]),
  stepNotch: P([
    [0, 0],
    [16, 0],
    [16, 2],
    [10, 2],
    [10, 8],
    [6, 8],
    [6, 4],
    [0, 4],
  ]),
};

const ALL: Record<string, P2[]> = {
  ...Object.fromEntries(Object.entries(SHAPES).map(([k, v]) => [k, v.pts])),
  ...IRREGULAR,
};

const TOP = 5.6;
const TAN30 = Math.tan(Math.PI / 6);
const hip = (overhangM = 0): RoofSettings => ({ type: 'hip', pitchDeg: 30, overhangM });
const gable = (overhangM = 0, gableEdges?: number[]): RoofSettings => ({
  type: 'gable',
  pitchDeg: 30,
  overhangM,
  ...(gableEdges ? { gableEdges } : {}),
});

function area(pts: readonly P2[]): number {
  let a = 0;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]!;
    a += p.x * q.y - q.x * p.y;
  });
  return a / 2;
}

/**
 * Watertight check: the roof faces plus the footprint must form a closed surface, i.e. every
 * boundary segment of every face is shared by exactly two faces (the footprint counts as one).
 */
function expectWatertight(sk: Skeleton, outline: readonly P2[]) {
  const count = new Map<string, number>();
  const add = (a: number, b: number) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    count.set(key, (count.get(key) ?? 0) + 1);
  };
  for (const f of sk.faces) {
    expect(new Set(f.loop).size).toBe(f.loop.length);
    f.loop.forEach((a, i) => add(a, f.loop[(i + 1) % f.loop.length]!));
  }
  // Footprint: the faces' first two nodes are the outline edge.
  for (const f of sk.faces) add(f.loop[0]!, f.loop[1]!);
  for (const [key, c] of count) expect(c, `segment ${key}`).toBe(2);
  expect(sk.faces).toHaveLength(outline.length);
}

function meshByName(group: THREE.Object3D, name: string): THREE.Mesh {
  const m = group.getObjectByName(name);
  expect(m, name).toBeInstanceOf(THREE.Mesh);
  return m as THREE.Mesh;
}

function positions(m: THREE.Mesh): number[] {
  return Array.from(m.geometry.getAttribute('position').array as Float32Array);
}

function yRange(m: THREE.Mesh): [number, number] {
  const ys = positions(m).filter((_, i) => i % 3 === 1);
  return [Math.min(...ys), Math.max(...ys)];
}

/** Per-triangle normals of a non-indexed mesh, in world space. */
function triNormals(m: THREE.Mesh): THREE.Vector3[] {
  const p = positions(m);
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < p.length; i += 9) {
    const a = new THREE.Vector3(p[i], p[i + 1], p[i + 2]);
    const b = new THREE.Vector3(p[i + 3], p[i + 4], p[i + 5]);
    const c = new THREE.Vector3(p[i + 6], p[i + 7], p[i + 8]);
    out.push(b.sub(a).cross(c.sub(a)));
  }
  return out;
}

/** Plan area covered by a mesh's triangles (world x, -z). */
function planArea(m: THREE.Mesh): number {
  return triNormals(m).reduce((s, n) => s + Math.abs(n.y) / 2, 0);
}

describe('cleanOutline', () => {
  it('removes duplicate and collinear points and keeps the edge mapping', () => {
    const c = cleanOutline(
      P([
        [0, 0],
        [5, 0],
        [10, 0],
        [10, 0.001],
        [10, 6],
        [0, 6],
        [0, 6],
      ]),
    );
    expect(c.points).toEqual(
      P([
        [0, 0],
        [10, 0],
        [10, 6],
        [0, 6],
      ]),
    );
    expect(c.sourceEdges).toEqual([[0, 1], [2, 3], [4], [5, 6]]);
  });

  it('turns a clockwise outline counter-clockwise and remaps edges', () => {
    const c = cleanOutline(
      P([
        [0, 0],
        [0, 6],
        [10, 6],
        [10, 0],
      ]),
    );
    expect(area(c.points)).toBeCloseTo(60);
    // Input edge 3 runs (10,0)->(0,0); it is the bottom edge whichever way round.
    const bottom = c.points.findIndex((p, i) => {
      const q = c.points[(i + 1) % 4]!;
      return p.y === 0 && q.y === 0;
    });
    expect(c.sourceEdges[bottom]).toEqual([3]);
  });

  it('removes zero-width spikes', () => {
    const c = cleanOutline(
      P([
        [0, 0],
        [10, 0],
        [10, 3],
        [14, 3],
        [10, 3],
        [10, 6],
        [0, 6],
      ]),
    );
    expect(c.points).toHaveLength(4);
  });

  it('rejects self-intersections with a clear message', () => {
    expect(() =>
      cleanOutline(
        P([
          [0, 0],
          [10, 6],
          [10, 0],
          [0, 6],
        ]),
      ),
    ).toThrow(OutlineError);
    expect(() =>
      cleanOutline(
        P([
          [0, 0],
          [10, 6],
          [10, 0],
          [0, 6],
        ]),
      ),
    ).toThrow(/crosses itself/);
  });

  it('rejects too few points, zero area and non-finite numbers', () => {
    expect(() =>
      cleanOutline(
        P([
          [0, 0],
          [1, 0],
        ]),
      ),
    ).toThrow(OutlineError);
    expect(() =>
      cleanOutline(
        P([
          [0, 0],
          [5, 0],
          [10, 0],
        ]),
      ),
    ).toThrow(/no area/);
    expect(() =>
      cleanOutline(
        P([
          [0, 0],
          [5, NaN],
          [10, 4],
        ]),
      ),
    ).toThrow(/not a valid number/);
  });
});

describe('offsetOutline', () => {
  it('offsets a rectangle outward by the overhang', () => {
    const o = offsetOutline(SHAPES.rectangle!.pts, [0.5, 0.5, 0.5, 0.5]);
    expect(area(o.points)).toBeCloseTo(11 * 7);
    expect(o.source).toEqual([0, 1, 2, 3]);
  });

  it('bevels a corner between near-collinear edges with different offsets', () => {
    const pts = P([
      [0, 0],
      [5, 0],
      [10, 0.01],
      [10, 6],
      [0, 6],
    ]);
    const o = offsetOutline(pts, [0, 0.5, 0.5, 0.5, 0.5]);
    expect(o.source).toContain(-1);
    expect(o.points.length).toBe(pts.length + 1);
  });

  it('throws when the overhang closes a narrow gap', () => {
    const u = P([
      [0, 0],
      [10, 0],
      [10, 8],
      [5.4, 8],
      [5.4, 3],
      [4.6, 3],
      [4.6, 8],
      [0, 8],
    ]);
    expect(() =>
      offsetOutline(
        u,
        u.map(() => 0.5),
      ),
    ).toThrow(OutlineError);
  });
});

describe('straightSkeleton (hip)', () => {
  for (const [name, pts] of Object.entries(ALL)) {
    it(`${name}: faces are watertight, planar and tile the outline`, () => {
      const c = cleanOutline(pts);
      const sk = straightSkeleton(c.points);
      expectWatertight(sk, c.points);
      let sum = 0;
      for (const f of sk.faces) {
        const loop = f.loop.map((k) => sk.nodes[k]!);
        const a = area(loop);
        expect(a).toBeGreaterThan(0);
        sum += a;
      }
      expect(sum).toBeCloseTo(area(c.points), 6);
    });
  }

  for (const [name, { pts, halfWidth }] of Object.entries(SHAPES)) {
    it(`${name}: ridge height equals half the narrowest wing`, () => {
      const sk = straightSkeleton(cleanOutline(pts).points);
      expect(Math.max(...sk.nodes.map((n) => n.t))).toBeCloseTo(halfWidth, 9);
    });
  }

  it('square collapses to a single apex (pyramid)', () => {
    const sk = straightSkeleton(
      P([
        [0, 0],
        [6, 0],
        [6, 6],
        [0, 6],
      ]),
    );
    const apex = sk.nodes.filter((n) => n.t > 0);
    expect(apex).toHaveLength(1);
    expect(apex[0]).toMatchObject({ x: 3, y: 3, t: 3 });
    expect(sk.faces.every((f) => f.loop.length === 3)).toBe(true);
  });

  it('rectangle gable (weight 0 ends) gives a ridge from end to end', () => {
    const sk = straightSkeleton(SHAPES.rectangle!.pts, [1, 0, 1, 0]);
    const ridge = sk.nodes.filter((n) => n.t > 0);
    expect(ridge.map((n) => [n.x, n.y, n.t]).sort()).toEqual([
      [0, 3, 3],
      [10, 3, 3],
    ]);
    expectWatertight(sk, SHAPES.rectangle!.pts);
  });
});

describe('buildRoof hip', () => {
  for (const [name, { pts, halfWidth }] of Object.entries(SHAPES)) {
    it(`${name}: ridge at pitch height, eaves lowered by the overhang, normals up`, () => {
      const r = buildRoof(pts, hip(0.5), TOP);
      expect(r.warnings).toEqual([]);
      const surface = meshByName(r.roof, 'Roof_Surface');
      const [minY, maxY] = yRange(surface);
      expect(maxY).toBeCloseTo(TOP + halfWidth * TAN30, 4);
      expect(minY).toBeCloseTo(TOP - 0.5 * TAN30, 4);
      expect(triNormals(surface).every((n) => n.y > 0)).toBe(true);
      const off = offsetOutline(
        pts,
        pts.map(() => 0.5),
      ).points;
      expect(planArea(surface)).toBeCloseTo(area(off), 3);
    });
  }

  for (const [name, pts] of Object.entries(IRREGULAR)) {
    it(`${name}: builds without warnings`, () => {
      const r = buildRoof(pts, hip(0.3), TOP);
      expect(r.warnings).toEqual([]);
      expect(planArea(meshByName(r.roof, 'Roof_Surface'))).toBeGreaterThan(area(pts));
    });
  }

  it('meshes have identity transforms and the agreed names', () => {
    const r = buildRoof(SHAPES.L!.pts, hip(0.5), TOP);
    expect(r.roof.name).toBe('Roof');
    r.roof.traverse((o) => {
      expect(o.position.toArray()).toEqual([0, 0, 0]);
      expect(o.quaternion.toArray()).toEqual([0, 0, 0, 1]);
      expect(o.scale.toArray()).toEqual([1, 1, 1]);
    });
    expect(r.roof.children.map((c) => c.name)).toEqual(['Roof_Surface']);
  });

  it('maps plan y to world -z', () => {
    const r = buildRoof(SHAPES.rectangle!.pts, hip(), TOP);
    const p = positions(meshByName(r.roof, 'Roof_Surface'));
    const zs = p.filter((_, i) => i % 3 === 2);
    expect(Math.min(...zs)).toBeCloseTo(-6);
    expect(Math.max(...zs)).toBeCloseTo(0);
  });

  it('builds a sloped ceiling under the roof, facing down, over the wall outline', () => {
    const r = buildRoof(SHAPES.U!.pts, hip(0.5), TOP);
    expect(r.ceiling?.name).toBe('Ceiling_Roof');
    const c = meshByName(r.ceiling!, 'Ceiling_Roof_01');
    expect(triNormals(c).every((n) => n.y < 0)).toBe(true);
    expect(planArea(c)).toBeCloseTo(area(SHAPES.U!.pts), 4);
    const [minY, maxY] = yRange(c);
    expect(minY).toBeCloseTo(TOP - 0.05, 4);
    expect(maxY).toBeCloseTo(TOP - 0.05 + 1.5 * TAN30, 4);
  });
});

describe('buildRoof gable', () => {
  it('rectangle: picks the two short ends, ridge runs to the gable walls', () => {
    const r = buildRoof(SHAPES.rectangle!.pts, gable(0.5), TOP);
    expect(r.warnings).toEqual([]);
    const gables = meshByName(r.roof, 'Roof_Gables');
    const g = positions(gables);
    // Gable walls stand on the short walls (x = 0 and x = 10), not on the overhang.
    const xs = new Set(g.filter((_, i) => i % 3 === 0).map((x) => Math.round(x * 1000) / 1000));
    expect([...xs].sort((a, b) => a - b)).toEqual([0, 10]);
    const [gMin, gMax] = yRange(gables);
    expect(gMin).toBeCloseTo(TOP, 4);
    expect(gMax).toBeCloseTo(TOP + 3 * TAN30, 4);
    // Vertical, facing outward.
    for (const n of triNormals(gables)) expect(Math.abs(n.y)).toBeLessThan(1e-6);
    const surface = meshByName(r.roof, 'Roof_Surface');
    expect(yRange(surface)[1]).toBeCloseTo(TOP + 3 * TAN30, 4);
    // Two long slopes, eaves overhang 0.5 on the long sides only: 10 x 7.
    expect(planArea(surface)).toBeCloseTo(10 * 7, 3);
  });

  for (const name of ['L', 'T', 'U', 'plus']) {
    it(`${name}: gable ends on every wing`, () => {
      const pts = SHAPES[name]!.pts;
      const r = buildRoof(pts, gable(0.4), TOP);
      expect(r.warnings).toEqual([]);
      const wings = { L: 2, T: 3, U: 2, plus: 4 }[name]!;
      const gables = triNormals(meshByName(r.roof, 'Roof_Gables'));
      // Each wing end is one triangle, clipped to a quad (two triangles) by the overhang.
      expect(gables.length).toBeGreaterThanOrEqual(wings);
      expect(r.ceiling).toBeDefined();
    });
  }

  it('honours explicit gable edges given as input edge indices', () => {
    // Input is clockwise and has a collinear point: edges are remapped through cleanup.
    const cw = P([
      [0, 0],
      [0, 6],
      [5, 6],
      [10, 6],
      [10, 0],
    ]);
    const r = buildRoof(cw, gable(0, [4]), TOP); // input edge 4 runs (10,0) -> (0,0)
    expect(r.warnings).toEqual([]);
    const g = positions(meshByName(r.roof, 'Roof_Gables'));
    const zs = new Set(g.filter((_, i) => i % 3 === 2).map((z) => Math.round(z * 1000) / 1000));
    expect([...zs]).toEqual([0]); // only the y = 0 wall (world z = 0) is a gable
  });

  it('warns once about out-of-range gable edges but keeps the valid ones', () => {
    const r = buildRoof(SHAPES.rectangle!.pts, gable(0, [1, 1, 99]), TOP);
    expect(r.warnings.map((w) => w.code)).toEqual(['gable-edges-ignored']);
    const ok = buildRoof(SHAPES.rectangle!.pts, gable(0, [1, 1]), TOP);
    expect(ok.warnings).toEqual([]);
  });

  it('ignores invalid gable edges with a warning and picks ends automatically', () => {
    const r = buildRoof(SHAPES.rectangle!.pts, gable(0, [99, -1]), TOP);
    expect(r.warnings.map((w) => w.code)).toEqual(['gable-edges-ignored']);
    expect(r.roof.getObjectByName('Roof_Gables')).toBeDefined();
  });

  it('falls back to hip when there is no gable end to pick', () => {
    // A regular hexagon's hip faces are all quads or triangles that touch: pick none.
    const hex = Array.from({ length: 6 }, (_, i) => ({
      x: 5 * Math.cos((i * Math.PI) / 3),
      y: 5 * Math.sin((i * Math.PI) / 3),
    }));
    const r = buildRoof(hex, gable(), TOP);
    expect(r.roof.getObjectByName('Roof_Surface')).toBeDefined();
    if (r.roof.getObjectByName('Roof_Gables') === undefined) {
      expect(r.warnings.map((w) => w.code)).toContain('gable-failed');
    }
  });
});

describe('buildRoof flat', () => {
  it('slab of the given thickness on the overhang outline', () => {
    const r = buildRoof(SHAPES.L!.pts, { type: 'flat', pitchDeg: 0, overhangM: 0.3 }, TOP);
    expect(r.warnings).toEqual([]);
    expect(r.ceiling).toBeUndefined();
    const slab = meshByName(r.roof, 'Roof_Surface');
    const [minY, maxY] = yRange(slab);
    expect(minY).toBeCloseTo(TOP);
    expect(maxY).toBeCloseTo(TOP + 0.2);
    slab.geometry.computeBoundingBox();
    const bb = slab.geometry.boundingBox!;
    expect(bb.min.x).toBeCloseTo(-0.3);
    expect(bb.max.x).toBeCloseTo(10.3);
  });

  it('adds a parapet when asked', () => {
    const r = buildRoof(
      SHAPES.U!.pts,
      { type: 'flat', pitchDeg: 0, overhangM: 0, parapetHeightM: 0.9, flatThicknessM: 0.25 },
      TOP,
    );
    const [minY, maxY] = yRange(meshByName(r.roof, 'Roof_Parapet'));
    expect(minY).toBeCloseTo(TOP + 0.25);
    expect(maxY).toBeCloseTo(TOP + 0.25 + 0.9);
  });

  it('builds a flat roof with a warning when a sloped roof has no pitch', () => {
    const r = buildRoof(SHAPES.rectangle!.pts, { type: 'hip', pitchDeg: 0, overhangM: 0 }, TOP);
    expect(r.warnings.map((w) => w.code)).toEqual(['pitch-out-of-range']);
    const [minY, maxY] = yRange(meshByName(r.roof, 'Roof_Surface'));
    expect(minY).toBeCloseTo(TOP);
    expect(maxY).toBeCloseTo(TOP + 0.2);
  });
});

describe('buildRoof fallbacks never throw', () => {
  it('self-intersecting outline: empty roof and an invalid-outline warning', () => {
    const r = buildRoof(
      P([
        [0, 0],
        [10, 6],
        [10, 0],
        [0, 6],
      ]),
      hip(),
      TOP,
    );
    expect(r.roof.children).toHaveLength(0);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]!.code).toBe('invalid-outline');
    expect(r.warnings[0]!.message).toMatch(/crosses itself/);
  });

  it('garbage input: no throw', () => {
    const bad: unknown[] = [
      [],
      null,
      P([
        [NaN, 0],
        [1, 1],
        [2, 0],
      ]),
      P([
        [0, 0],
        [0, 0],
        [0, 0],
      ]),
    ];
    for (const b of bad) {
      const r = buildRoof(b as P2[], gable(0.5), TOP);
      expect(r.warnings[0]?.code).toBe('invalid-outline');
    }
  });

  it('overhang that closes a courtyard gap is dropped with a warning', () => {
    const u = P([
      [0, 0],
      [10, 0],
      [10, 8],
      [5.4, 8],
      [5.4, 3],
      [4.6, 3],
      [4.6, 8],
      [0, 8],
    ]);
    const r = buildRoof(u, hip(0.5), TOP);
    expect(r.warnings.map((w) => w.code)).toEqual(['overhang-ignored']);
    expect(yRange(meshByName(r.roof, 'Roof_Surface'))[0]).toBeCloseTo(TOP);
  });

  it('random house outlines (rectilinear, with 1 cm tracing noise) all build', () => {
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let built = 0;
    for (let t = 0; t < 300; t++) {
      const pts = randomHouse(rnd, 0.01);
      if (!pts) continue;
      const clean = cleanOutline(pts);
      expectWatertight(straightSkeleton(clean.points), clean.points);
      for (const type of ['hip', 'gable'] as const) {
        const r = buildRoof(pts, { type, pitchDeg: 35, overhangM: 0.4 }, TOP);
        const codes = r.warnings.map((w) => w.code);
        expect(codes).not.toContain('skeleton-failed');
        expect(codes).not.toContain('invalid-outline');
        expect(r.ceiling).toBeDefined();
      }
      built++;
    }
    expect(built).toBeGreaterThan(200);
  });
});

/**
 * A random hole-free union of grid cells with random row and column sizes, traced CCW, with
 * every point jittered by up to `noise` metres. Null when the cells do not form one simple loop.
 */
function randomHouse(rnd: () => number, noise: number): P2[] | null {
  const G = 5;
  const key = (x: number, y: number) => `${x},${y}`;
  const cells = new Set([key(2, 2)]);
  const target = 2 + Math.floor(rnd() * 8);
  while (cells.size < target) {
    const all = [...cells];
    const [cx, cy] = all[Math.floor(rnd() * all.length)]!.split(',').map(Number) as [
      number,
      number,
    ];
    const [dx, dy] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ][Math.floor(rnd() * 4)]!;
    const nx = cx + dx!;
    const ny = cy + dy!;
    if (nx >= 0 && ny >= 0 && nx < G && ny < G) cells.add(key(nx, ny));
  }
  const sizes = () => {
    const s = [0];
    for (let i = 0; i <= G; i++) s.push(s[s.length - 1]! + 2 + Math.round(rnd() * 6) / 2);
    return s;
  };
  const xs = sizes();
  const ys = sizes();
  const has = (x: number, y: number) => cells.has(key(x, y));
  const next = new Map<string, string>();
  const link = (a: string, b: string) => {
    if (next.has(a)) return false;
    next.set(a, b);
    return true;
  };
  for (const c of cells) {
    const [x, y] = c.split(',').map(Number) as [number, number];
    if (!has(x, y - 1) && !link(key(x, y), key(x + 1, y))) return null;
    if (!has(x + 1, y) && !link(key(x + 1, y), key(x + 1, y + 1))) return null;
    if (!has(x, y + 1) && !link(key(x + 1, y + 1), key(x, y + 1))) return null;
    if (!has(x - 1, y) && !link(key(x, y + 1), key(x, y))) return null;
  }
  const start = next.keys().next().value!;
  const loop = [start];
  for (let cur = next.get(start)!; cur !== start; cur = next.get(cur)!) loop.push(cur);
  if (loop.length !== next.size) return null;
  return loop.map((s) => {
    const [i, j] = s.split(',').map(Number) as [number, number];
    return { x: xs[i]! + (rnd() - 0.5) * 2 * noise, y: ys[j]! + (rnd() - 0.5) * 2 * noise };
  });
}
