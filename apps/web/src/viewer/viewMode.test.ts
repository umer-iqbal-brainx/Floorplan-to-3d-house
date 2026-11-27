import { buildHouse, twoFloorFixture } from '@floorplan/geometry';
import { describe, expect, it } from 'vitest';
import { applyViewMode, framing, visibleBounds } from './viewMode';

const setup = () => {
  const project = twoFloorFixture();
  return { project, house: buildHouse(project) };
};
const visible = (house: ReturnType<typeof buildHouse>, name: string) =>
  house.getObjectByName(name)!.visible;

describe('applyViewMode', () => {
  it('all floors with the roof shows everything', () => {
    const { project, house } = setup();
    applyViewMode(house, project, 'all', true);
    for (const n of ['Floor_0', 'Floor_1', 'Roof', 'Ceiling_1'])
      expect(visible(house, n)).toBe(true);
  });

  it('roof off hides the roof and the ceilings', () => {
    const { project, house } = setup();
    applyViewMode(house, project, 'all', false);
    expect(visible(house, 'Roof')).toBe(false);
    expect(visible(house, 'Ceiling_0')).toBe(false);
    expect(visible(house, 'Floor_1')).toBe(true);
  });

  it('one floor hides the others; the roof only sits on the top floor', () => {
    const { project, house } = setup();
    applyViewMode(house, project, { floorId: 'f0' }, true);
    expect(visible(house, 'Floor_0')).toBe(true);
    expect(visible(house, 'Floor_1')).toBe(false);
    expect(visible(house, 'Roof')).toBe(false);
    applyViewMode(house, project, { floorId: 'f1' }, true);
    expect(visible(house, 'Floor_0')).toBe(false);
    expect(visible(house, 'Roof')).toBe(true);
  });

  it('frames only what is visible', () => {
    const { project, house } = setup();
    applyViewMode(house, project, { floorId: 'f0' }, true);
    expect(visibleBounds(house).max.y).toBeCloseTo(2.8);
    applyViewMode(house, project, 'all', true);
    const box = visibleBounds(house);
    expect(box.max.y).toBeCloseTo(5.6);
    const top = framing(box, 45, true);
    expect(top.position.x).toBeCloseTo(top.target.x);
    expect(top.position.y).toBeGreaterThan(box.max.y);
  });
});
