import { buildHouse, twoFloorFixture } from '@floorplan/geometry';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyViewMode } from './viewMode';
import { inRoom, zoomStep } from './wallPass';

const setup = (edit?: (p: ReturnType<typeof twoFloorFixture>) => void) => {
  const project = twoFloorFixture();
  edit?.(project);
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
    // From outside and above, looking down a little at the wall.
    const camera = new THREE.Vector3(-0.8, 2.2, -1.5);
    const ray = new THREE.Vector3(1, -0.4, 0).normalize();
    const move = zoomStep(house, camera, ray, new THREE.Vector3(5, 0, -4), 0.4);
    expect(move?.kind).toBe('pass');
    // Stands just inside, back to the wall, at eye height, looking at the living room's centre
    // (plan 0..6 x 0..8, so world x 3, z -4).
    expect(move!.position.x).toBeGreaterThan(0.15);
    expect(move!.position.x).toBeLessThan(0.5);
    expect(move!.room).toBe(true);
    expect(move!.position.y).toBeCloseTo(1.6, 1);
    expect(move!.target.x).toBeCloseTo(3, 1);
    expect(move!.target.z).toBeCloseTo(-4, 1);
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

  it('walking out of the house keeps the normal lens and lands outside', () => {
    const house = setup();
    const west = new THREE.Vector3(-1, 0, 0);
    const move = zoomStep(
      house,
      new THREE.Vector3(0.8, 1.4, -1.5),
      west,
      new THREE.Vector3(3, 1, -1.5),
      0.4,
    );
    expect(move?.kind).toBe('pass');
    expect(move!.room).toBeUndefined();
    expect(move!.position.x).toBeLessThan(-0.15);
    expect(inRoom(house, move!.position)).toBe(false);
  });

  it('looks ahead across the room when its centre is not in plain sight', () => {
    // A short wall inside the living room, between the west wall and the room's centre.
    const house = setup((p) => {
      const walls = p.floors[0]!.plan.walls;
      const inner = walls.find((w) => w.id === 'g-i1')!;
      walls.push({ ...inner, id: 'g-x', a: { x: 1.5, y: 3 }, b: { x: 1.5, y: 5 } });
    });
    const move = zoomStep(
      house,
      new THREE.Vector3(-0.8, 1.4, -4),
      east,
      new THREE.Vector3(5, 0, -4),
      0.4,
    );
    expect(move?.room).toBe(true);
    // Straight ahead, short of the blocking wall's face (x = 1.5 - half its thickness).
    expect(move!.target.z).toBeCloseTo(-4, 3);
    expect(move!.target.x).toBeGreaterThan(move!.position.x);
    expect(move!.target.x).toBeLessThan(1.4);
  });

  it('keeps the eye under a low ceiling', () => {
    const project = twoFloorFixture();
    project.floors[0]!.heightM = 1.9;
    const house = buildHouse(project);
    applyViewMode(house, project, 'all', true);
    house.updateMatrixWorld(true);
    const ceiling = new THREE.Box3().setFromObject(house.getObjectByName('Ceiling_0')!);
    const move = zoomStep(
      house,
      new THREE.Vector3(-0.8, 1.2, -1.5),
      east,
      new THREE.Vector3(5, 0, -1.5),
      0.4,
    );
    expect(move?.room).toBe(true);
    expect(move!.position.y).toBeCloseTo(ceiling.min.y - 0.3, 3);
    expect(move!.target.y).toBeLessThan(move!.position.y);
  });

  it('tells a camera standing in a room from one outside or high above', () => {
    const house = setup();
    expect(inRoom(house, new THREE.Vector3(3, 1.6, -4))).toBe(true);
    expect(inRoom(house, new THREE.Vector3(-2, 1.6, -4))).toBe(false);
    expect(inRoom(house, new THREE.Vector3(3, 12, -4))).toBe(false);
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
