import { CANVAS_COLORS } from '../canvasColors';

/**
 * Scene colours for the viewer (light theme only). Three.js cannot read CSS variables, so the
 * canvas palette lives here; the overlay UI uses CSS variables in viewer.css.
 */
export const SCENE_COLORS = {
  /**
   * Pale blue-grey, like a drafting table under daylight. Single source: the app's canvas
   * palette. viewer.css mirrors it as `--hv-canvas` (CSS cannot import TS); keep them equal.
   */
  background: CANVAS_COLORS.background3d,
  gridCell: '#d5dde4',
  gridSection: '#b9c4ce',
  skyLight: '#ffffff',
  groundLight: '#9aa4ad',
} as const;
