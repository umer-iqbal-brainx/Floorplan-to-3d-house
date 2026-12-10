import type { Device, Wall } from '@floorplan/plan-schema';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { clampAlongWall, deviceParts } from '../src/devices.js';

describe('clampAlongWall', () => {
  it('keeps the whole device inside the wall, at least 0.1 m in', () => {
    expect(clampAlongWall(0, 4, 0.6)).toBe(0.6);
    expect(clampAlongWall(4, 4, 0.6)).toBe(3.4);
    expect(clampAlongWall(2, 4, 0.6)).toBe(2);
    expect(clampAlongWall(0, 4, 0.03)).toBe(0.1);
  });

  it('centres a device on a wall shorter than it', () => {
    expect(clampAlongWall(0.1, 1, 0.6)).toBe(0.5);
    expect(clampAlongWall(0, 0.15, 0.05)).toBe(0.075);
  });
});

describe('wall device placement', () => {
  const wall = (lengthM: number): Wall =>
    ({ id: 'w', a: { x: 0, y: 0 }, b: { x: lengthM, y: 0 }, thicknessM: 0.15 }) as Wall;
  const tv = (x: number): Device => ({
    id: 'tv',
    kind: 'tv',
    position: { x, y: 0.075 },
    roomId: 'r',
    entityId: null,
    wallId: 'w',
  });
  const xRange = (d: Device, w: Wall) => {
    const parts = deviceParts(d, {
      elev: 0,
      ceilBottom: 2.7,
      offset: { x: 0, y: 0 },
      walls: new Map([['w', w]]),
      roomPolygon: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 3 },
        { x: 0, y: 3 },
      ],
    });
    const box = new THREE.Box3().setFromBufferAttribute(
      parts.body.soup.toGeometry().getAttribute('position') as THREE.BufferAttribute,
    );
    return [box.min.x, box.max.x] as const;
  };

  it('does not run a wide TV past the wall end', () => {
    const [lo, hi] = xRange(tv(0.05), wall(4));
    expect(lo).toBeGreaterThanOrEqual(-1e-6);
    expect((lo + hi) / 2).toBeCloseTo(0.6, 3);
  });

  it('centres a TV on a wall shorter than it', () => {
    const [lo, hi] = xRange(tv(0.9), wall(1));
    expect((lo + hi) / 2).toBeCloseTo(0.5, 3);
  });
});
