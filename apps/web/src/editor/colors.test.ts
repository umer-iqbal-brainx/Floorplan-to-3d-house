import { describe, expect, it } from 'vitest';
import { canvasColors, FALLBACK_COLORS, readCanvasColors, withAlpha } from './colors';

describe('canvas colours', () => {
  it('falls back to the token values without a DOM', () => {
    expect(readCanvasColors()).toEqual(FALLBACK_COLORS);
    expect(FALLBACK_COLORS.selection).toBe('#0a6e8c');
    expect(FALLBACK_COLORS.imageOpacity).toBeCloseTo(0.55);
  });

  it('maps tokens onto canvas roles and survives a bad opacity', () => {
    const c = canvasColors((n) => (n === 'imageOpacity' ? 'oops' : `v-${n}`));
    expect(c.wall).toBe('v-wall');
    expect(c.draft).toBe('v-primary');
    expect(c.imageOpacity).toBe(0.55);
  });

  it('derives translucent fills from token colours', () => {
    expect(withAlpha('#0a6e8c', 0.04)).toBe('rgba(10, 110, 140, 0.04)');
    expect(withAlpha('#abc', 0.5)).toBe('rgba(170, 187, 204, 0.5)');
    expect(withAlpha('rgb(1, 2, 3)', 0.5)).toBeNull();
    expect(FALLBACK_COLORS.roomFill).toBe('rgba(10, 110, 140, 0.04)');
  });
});
