import * as THREE from 'three';
import { PALETTE, SURFACE } from '../materials.js';
import type { Skeleton } from './skeleton.js';
import type { P2 } from './types.js';

/** A point in plan metres with h = world height (Y). */
interface P3 {
  x: number;
  y: number;
  h: number;
}

// The house palette (materials.ts), so the roof and top floor match the floors below.
export const ROOF_COLOR = PALETTE.roof;
export const GABLE_COLOR = PALETTE.wallExterior;
export const SLAB_COLOR = PALETTE.slab;
export const CEILING_COLOR = PALETTE.ceiling;

/** Plan (x, y, h) to world (x, Y = h, z = -y). A proper rotation, so winding is preserved. */
function pushWorld(out: number[], p: P3) {
  out.push(p.x, p.h, -p.y);
}

function geometryFrom(positions: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

export function mesh(
  name: string,
  geometry: THREE.BufferGeometry,
  color: number,
  side: THREE.Side = THREE.FrontSide,
): THREE.Mesh {
  const m = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, side, ...SURFACE }));
  m.name = name;
  return m;
}

function triNormal(a: P3, b: P3, c: P3): [number, number, number] {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const uh = b.h - a.h;
  const vx = c.x - a.x;
  const vy = c.y - a.y;
  const vh = c.h - a.h;
  return [uy * vh - uh * vy, uh * vx - ux * vh, ux * vy - uy * vx];
}

/**
 * Triangulates a planar polygon given its 2D parametrisation and pushes triangles whose normal
 * points along `want` (in plan x, y, h).
 */
function pushPolygon(out: number[], pts3: P3[], pts2: P2[], want: [number, number, number]): void {
  if (pts3.length < 3) return;
  const contour = pts2.map((p) => new THREE.Vector2(p.x, p.y));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  for (const tri of tris) {
    const a = pts3[tri[0]!]!;
    let b = pts3[tri[1]!]!;
    let c = pts3[tri[2]!]!;
    const nrm = triNormal(a, b, c);
    const len = Math.hypot(...nrm);
    if (len < 1e-12) continue;
    if (nrm[0] * want[0] + nrm[1] * want[1] + nrm[2] * want[2] < 0) [b, c] = [c, b];
    pushWorld(out, a);
    pushWorld(out, b);
    pushWorld(out, c);
  }
}

export interface SlopedOptions {
  /** Height of wavefront time 0. */
  baseH: number;
  tanPitch: number;
  /** Edge weights the skeleton was built with (0 = gable). */
  weights: readonly number[];
  /** The plan polygon the skeleton was built on (for gable outward normals). */
  outline: readonly P2[];
  /** Normals point down (ceiling) instead of up. */
  flip?: boolean;
  /** Gable walls are clipped to this height (the wall top below them). */
  gableMinH?: number;
}

/** Roof surface and gable walls from a skeleton. Gable geometry is null when there are none. */
export function slopedGeometry(
  sk: Skeleton,
  opts: SlopedOptions,
): { surface: THREE.BufferGeometry; gables: THREE.BufferGeometry | null } {
  const surface: number[] = [];
  const gables: number[] = [];
  const n = opts.outline.length;
  for (const f of sk.faces) {
    const pts3 = f.loop.map((k) => {
      const m = sk.nodes[k]!;
      return { x: m.x, y: m.y, h: opts.baseH + m.t * opts.tanPitch };
    });
    if ((opts.weights[f.edge] ?? 1) > 0) {
      pushPolygon(
        surface,
        pts3,
        pts3.map((p) => ({ x: p.x, y: p.y })),
        opts.flip ? [0, 0, -1] : [0, 0, 1],
      );
      continue;
    }
    // Vertical gable: parametrise by distance along the edge and height.
    const a = opts.outline[f.edge]!;
    const b = opts.outline[(f.edge + 1) % n]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const dx = (b.x - a.x) / len;
    const dy = (b.y - a.y) / len;
    const clipped = clipBelow(pts3, opts.gableMinH ?? -Infinity);
    pushPolygon(
      gables,
      clipped,
      clipped.map((p) => ({ x: dx * (p.x - a.x) + dy * (p.y - a.y), y: p.h })),
      // Outward is the right-hand normal of a CCW outline.
      [dy, -dx, 0],
    );
  }
  return {
    surface: geometryFrom(surface),
    gables: gables.length > 0 ? geometryFrom(gables) : null,
  };
}

/** Keeps the part of a planar polygon at or above height minH (Sutherland-Hodgman, one plane). */
function clipBelow(pts: P3[], minH: number): P3[] {
  if (!Number.isFinite(minH)) return pts;
  const out: P3[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    const pIn = p.h >= minH;
    const qIn = q.h >= minH;
    if (pIn) out.push(p);
    if (pIn !== qIn) {
      const s = (minH - p.h) / (q.h - p.h);
      out.push({ x: p.x + (q.x - p.x) * s, y: p.y + (q.y - p.y) * s, h: minH });
    }
  }
  return out;
}

/** A closed prism over a polygon (with optional hole), from h0 to h1. */
export function prismGeometry(
  outer: readonly P2[],
  h0: number,
  h1: number,
  hole?: readonly P2[],
): THREE.BufferGeometry {
  const shape = new THREE.Shape(outer.map((p) => new THREE.Vector2(p.x, p.y)));
  if (hole) shape.holes.push(new THREE.Path(hole.map((p) => new THREE.Vector2(p.x, p.y))));
  const g = new THREE.ExtrudeGeometry(shape, { depth: h1 - h0, bevelEnabled: false });
  // Shape is in plan (x, y) extruded along +z; rotate so z becomes world Y and y becomes -Z.
  g.rotateX(-Math.PI / 2);
  g.translate(0, h0, 0);
  g.clearGroups();
  return g;
}
