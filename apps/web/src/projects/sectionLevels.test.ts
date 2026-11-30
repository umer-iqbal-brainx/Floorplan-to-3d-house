import { describe, expect, it } from 'vitest';
import { formatLevel, slabHeightPx } from './sectionLevels';

describe('formatLevel', () => {
  it('writes levels like a building section', () => {
    expect(formatLevel(0)).toBe('±0.00');
    expect(formatLevel(0.001)).toBe('±0.00');
    expect(formatLevel(2.8)).toBe('+2.80');
    expect(formatLevel(-1.2)).toBe('-1.20');
  });
});

describe('slabHeightPx', () => {
  it('scales with storey height and stays clickable', () => {
    expect(slabHeightPx(2.8)).toBe(45);
    expect(slabHeightPx(1)).toBe(44);
    expect(slabHeightPx(20)).toBe(72);
    expect(slabHeightPx(3.5)).toBeGreaterThan(slabHeightPx(2.8));
  });
});
