import { buildHouse, twoFloorFixture } from '@floorplan/geometry';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyViewMode } from './viewMode';
import { zoomStep } from './wallPass';

const setup = () => {
  const project = twoFloorFixture();
  const house = buildHouse(project);
  // Ground floor only, no roof: walls stand open to look at.
  applyViewMode(house, project, { floorId: project.floors[0]!.id }, false);
  house.updateMatrixWorld(true);
  return house;
};

/** The west wall (plan x = 0) runs along world z; inside the house is x > 0. */
const east = new THREE.Vector3(1, 0, 0);

describe('zoomStep', () => {
  it('passes through a wall right in front of the camera into the room behind', () => {
    const house = setup();
    const camera = new THREE.Vector3(-0.8, 1.4, -4);
    const move = zoomStep(house, camera, east, new THREE.Vector3(5, 0, -4), 0.4);
    expect(move?.kind).toBe('pass');
    // Lands inside, past the wall's inner face, and orbits about a point ahead of the eye.
    expect(move!.position.x).toBeGreaterThan(0.15);
    expect(move!.position.x).toBeLessThan(1);
    expect(move!.target.x).toBeGreaterThan(move!.position.x);
    expect(move!.target.y).toBeLessThan(move!.position.y);
  });

  it('does not pass down into the top of a wall', () => {
    // Plan y = 1.5 m: solid wall, no opening below.
    const house = setup();
    const down = new THREE.Vector3(0, -1, 0);
    const move = zoomStep(
      house,
      new THREE.Vector3(0, 3.4, -1.5),
      down,
      new THREE.Vector3(0, 0, -1.5),
      0.4,
    );
    expect(move).toBeNull();
  });

  it('keeps a top-down view looking straight down after a pass', () => {
    const house = setup();
    const ray = new THREE.Vector3(1, -0.4, 0).normalize();
    const move = zoomStep(
      house,
      new THREE.Vector3(-0.8, 1.7, -4),
      ray,
      new THREE.Vector3(5, 0, -4),
      0.4,
      true,
    );
    expect(move?.kind).toBe('pass');
    expect(move!.target.x).toBeCloseTo(move!.position.x, 5);
    expect(move!.target.z).toBeCloseTo(move!.position.z, 5);
    expect(move!.target.y).toBeLessThan(move!.position.y);
  });

  it('leaves a far wall to orbit zoom', () => {
    const house = setup();
    const move = zoomStep(
      house,
      new THREE.Vector3(-5, 1.4, -4),
      east,
      new THREE.Vector3(5, 0, -4),
      0.4,
    );
    expect(move).toBeNull();
  });

  it('flies forward when orbit zoom would stall near its target', () => {
    const house = setup();
    const camera = new THREE.Vector3(3, 1.4, -4);
    const target = new THREE.Vector3(3.5, 1.2, -4);
    const move = zoomStep(house, camera, east, target, 0.4);
    expect(move?.kind).toBe('fly');
    expect(move!.position.x).toBeCloseTo(3.4);
    expect(move!.target.x).toBeCloseTo(3.9);
  });

  it('does not dive through the floor', () => {
    const house = setup();
    const down = new THREE.Vector3(0, -1, 0);
    const move = zoomStep(
      house,
      new THREE.Vector3(3, 0.5, -4),
      down,
      new THREE.Vector3(3, 0, -4),
      0.4,
    );
    expect(move).toBeNull();
  });
});
