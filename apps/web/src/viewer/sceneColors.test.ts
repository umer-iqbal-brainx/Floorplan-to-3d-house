import { describe, expect, it } from 'vitest';
import { CANVAS_COLORS } from '../canvasColors';
import { readSceneColors } from './sceneColors';

describe('readSceneColors', () => {
  it('falls back to light defaults when no tokens are set', () => {
    const c = readSceneColors(() => '');
    expect(c.background).toBe(CANVAS_COLORS.background3d);
    expect(c.gridCell).toBe('#e4eaec');
  });

  it('uses token values Three.js can parse and ignores the rest', () => {
    const tokens: Record<string, string> = {
      '--fp-color-paper': ' #fafafa ',
      '--fp-color-grid': 'oklch(0.9 0.01 200)',
      '--fp-color-rule': 'rgb(200, 210, 215)',
      '--fp-color-rule-strong': 'var(--x)',
    };
    const c = readSceneColors((t) => tokens[t] ?? '');
    expect(c.background).toBe('#fafafa');
    expect(c.gridCell).toBe('#e4eaec');
    expect(c.gridSection).toBe('rgb(200, 210, 215)');
    expect(c.groundLight).toBe('#a9b6bc');
  });

  it('works without a DOM (tests, SSR)', () => {
    expect(readSceneColors().background).toBe(CANVAS_COLORS.background3d);
  });
});
