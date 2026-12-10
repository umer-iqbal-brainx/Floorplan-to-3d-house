import type { Point } from '@floorplan/plan-schema';
import * as THREE from 'three';
import { ensureCCW, ensureCW, signedArea } from './polygon.js';

/**
 * Plan (x, y) at height h -> world (x, h, -y). Y-up, metres, right-handed
 * (docs/spikes/floor3d-card.md, Coordinates).
 */
export const toWorld = (p: Point, h: number): THREE.Vector3 => new THREE.Vector3(p.x, h, -p.y);

/**
 * Accumulates flat-shaded triangles in world space. Every mesh this package emits has an identity
 * transform with vertices baked in model space (floor3d-card rule 1).
 */
export class TriangleSoup {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];

  get triangleCount(): number {
    return this.pos.length / 9;
  }

  /** Adds a triangle; `facing` (optional) flips it so its normal points the same way. */
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, facing?: THREE.Vector3): void {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (n.lengthSq() < 1e-16) return;
    if (facing && n.dot(facing) < 0) {
      [b, c] = [c, b];
      n.negate();
    }
    n.normalize();
    for (const v of [a, b, c]) {
      this.pos.push(v.x, v.y, v.z);
      this.nrm.push(n.x, n.y, n.z);
    }
  }

  /** Quad a-b-c-d (in order around its edge). */
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3): void {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  /** Horizontal polygon (with optional holes) at height h, facing up or down. */
  cap(outer: readonly Point[], h: number, up: boolean, holes: readonly Point[][] = []): void {
    const contour = ensureCCW(outer).map((p) => new THREE.Vector2(p.x, p.y));
    const holeVs = holes.map((hole) => ensureCW(hole).map((p) => new THREE.Vector2(p.x, p.y)));
    const all = [...contour, ...holeVs.flat()];
    const faces = THREE.ShapeUtils.triangulateShape(contour, holeVs);
    const facing = new THREE.Vector3(0, up ? 1 : -1, 0);
    for (const [i, j, k] of faces as [number, number, number][]) {
      const v = (n: number) => toWorld({ x: all[n]!.x, y: all[n]!.y }, h);
      this.tri(v(i), v(j), v(k), facing);
    }
  }

  /** Vertical walls along a closed ring from y0 to y1, facing outwards (or inwards for holes). */
  ring(poly: readonly Point[], y0: number, y1: number, inward = false): void {
    const ccw = ensureCCW(poly);
    const pts = inward ? [...ccw].reverse() : ccw;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      const q = pts[(i + 1) % pts.length]!;
      this.quad(toWorld(p, y0), toWorld(q, y0), toWorld(q, y1), toWorld(p, y1));
    }
  }

  /** Closed prism of a plan polygon between heights y0 < y1, with optional holes. */
  prism(poly: readonly Point[], y0: number, y1: number, holes: readonly Point[][] = []): void {
    if (y1 - y0 < 1e-6 || poly.length < 3 || Math.abs(signedArea(poly)) < 1e-9) return;
    this.cap(poly, y1, true, holes);
    this.cap(poly, y0, false, holes);
    this.ring(poly, y0, y1);
    for (const hole of holes) this.ring(hole, y0, y1, true);
  }

  toGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.computeBoundingBox();
    return g;
  }
}

/** What a node is, for the viewer's filters and for M2/M3 consumers (exported as glTF extras). */
export type NodeRole =
  | 'house'
  | 'floor'
  | 'structure'
  | 'room'
  | 'wall'
  | 'slab'
  | 'ceiling'
  | 'roomFloor'
  | 'porchCover'
  | 'porchPost'
  | 'door'
  | 'window'
  | 'stairs'
  | 'roof'
  | 'device'
  | 'deviceDetail'
  | 'openings';

export function makeGroup(name: string, role: NodeRole, extra: Record<string, unknown> = {}) {
  const g = new THREE.Group();
  g.name = name;
  g.userData = { role, ...extra };
  return g;
}

export function makeMesh(
  name: string,
  role: NodeRole,
  soup: TriangleSoup,
  material: THREE.Material,
  extra: Record<string, unknown> = {},
): THREE.Mesh {
  const m = new THREE.Mesh(soup.toGeometry(), material);
  m.name = name;
  m.userData = { role, ...extra };
  return m;
}
