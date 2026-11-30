import { describe, expect, it } from 'vitest';
import {
  clampOpeningT,
  flipHinge,
  flipSwing,
  makeOpening,
  moveOpening,
  openingEnds,
  patchOpening,
} from './openings';
import { planWith, wall } from './testUtil';

const w = wall('w', 0, 0, 4, 0);

describe('openings', () => {
  it('clamps the centre so the full width stays on the wall', () => {
    expect(clampOpeningT(0, 1, 4)).toBeCloseTo(0.125);
    expect(clampOpeningT(1, 1, 4)).toBeCloseTo(0.875);
    expect(clampOpeningT(0.5, 1, 4)).toBe(0.5);
    expect(clampOpeningT(0.2, 5, 4)).toBe(0.5);
  });

  it('places a door at the projection of the click with kind defaults', () => {
    const o = makeOpening(w, { x: 1, y: 0.3 }, 'door', 'd');
    expect(o).toMatchObject({ wallId: 'w', kind: 'door', t: 0.25, widthM: 0.9, sillM: 0 });
    const win = makeOpening(w, { x: 0, y: 0 }, 'window', 'n');
    expect(win.sillM).toBeGreaterThan(0);
    const [s, e] = openingEnds(win, w);
    expect(s.x).toBeCloseTo(0);
    expect(e.x).toBeCloseTo(1.2);
  });

  it('limits a new opening to the wall length', () => {
    const short = wall('s', 0, 0, 0.6, 0);
    expect(makeOpening(short, { x: 0.3, y: 0 }, 'door', 'd').widthM).toBe(0.6);
  });

  it('drags along the wall and stays inside', () => {
    const p = planWith([w], { openings: [makeOpening(w, { x: 2, y: 0 }, 'door', 'd')] });
    expect(moveOpening(p, 'd', { x: 3, y: 5 }).openings[0]!.t).toBeCloseTo(0.75);
    expect(moveOpening(p, 'd', { x: 99, y: 0 }).openings[0]!.t).toBeCloseTo(1 - 0.45 / 4);
  });

  it('patches width, height and sill with limits', () => {
    const p = planWith([w], { openings: [makeOpening(w, { x: 3.9, y: 0 }, 'door', 'd')] });
    const wide = patchOpening(p, 'd', { widthM: 2 }).openings[0]!;
    expect(wide.widthM).toBe(2);
    expect(wide.t).toBeCloseTo(0.75);
    expect(patchOpening(p, 'd', { widthM: 10 }).openings[0]!.widthM).toBe(4);
    const bad = patchOpening(p, 'd', { widthM: -1, heightM: 0, sillM: -2 }).openings[0]!;
    expect(bad).toMatchObject({ widthM: 0.9, heightM: 2.1, sillM: 0 });
  });

  it('flips hinge and swing', () => {
    const p = planWith([w], { openings: [makeOpening(w, { x: 2, y: 0 }, 'door', 'd')] });
    expect(flipHinge(p, 'd').openings[0]!.hinge).toBe('end');
    expect(flipSwing(p, 'd').openings[0]!.swing).toBe('right');
  });
});
