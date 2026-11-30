import { describe, expect, it } from 'vitest';
import { openingGlyph } from './glyphs';
import { makeOpening } from './openings';
import { wall } from './testUtil';

const w = wall('w', 0, 0, 4, 0);

describe('openingGlyph', () => {
  it('draws a door leaf on the swing side from the hinge end', () => {
    const o = {
      ...makeOpening(w, { x: 2, y: 0 }, 'door', 'd'),
      hinge: 'start' as const,
      swing: 'left' as const,
    };
    const g = openingGlyph(o, w);
    expect(g.gap[0].x).toBeCloseTo(1.55);
    const [h, tip] = g.lines[0]!;
    expect(h!.x).toBeCloseTo(1.55);
    expect(tip!.y).toBeCloseTo(0.9); // left of a->b (east) is north
    const right = openingGlyph({ ...o, swing: 'right', hinge: 'end' }, w);
    expect(right.lines[0]![0]!.x).toBeCloseTo(2.45);
    expect(right.lines[0]![1]!.y).toBeCloseTo(-0.9);
    // Arc ends at the closed position (the other jamb).
    const arcEnd = g.thin[0]!.at(0)!;
    expect(arcEnd.x).toBeCloseTo(2.45);
  });

  it('has glyphs for every kind', () => {
    for (const kind of [
      'sliding_door',
      'double_door',
      'garage_door',
      'window',
      'opening',
    ] as const) {
      const g = openingGlyph(makeOpening(w, { x: 2, y: 0 }, kind, 'o'), w);
      expect(g.lines.length + g.thin.length).toBeGreaterThan(0);
    }
  });
});
