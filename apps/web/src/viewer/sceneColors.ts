/**
 * Scene colours for the viewer (light theme only). Three.js cannot read CSS variables, so the
 * canvas reads the shared tokens (apps/web/src/styles/tokens.css) once at runtime and falls back
 * to the same values when a token is missing or in a format Three.js cannot parse.
 */
import { CANVAS_COLORS } from '../canvasColors';

export interface SceneColors {
  background: string;
  gridCell: string;
  gridSection: string;
  skyLight: string;
  groundLight: string;
}

const FALLBACK: SceneColors = {
  // Paper, not sheet: the floating toolbars are sheet-white and need to stand off the canvas.
  // Until the tokens load, use the app's 3D canvas colour so every 3D view matches.
  background: CANVAS_COLORS.background3d, // then --fp-color-paper
  gridCell: '#e4eaec', // --fp-color-grid
  gridSection: '#d3dcdf', // --fp-color-rule
  skyLight: '#ffffff',
  groundLight: '#a9b6bc', // --fp-color-rule-strong
};

const TOKENS: Partial<Record<keyof SceneColors, string>> = {
  background: '--fp-color-paper',
  gridCell: '--fp-color-grid',
  gridSection: '--fp-color-rule',
  groundLight: '--fp-color-rule-strong',
};

/** Formats THREE.Color parses reliably: hex, rgb()/rgba(), hsl()/hsla(). */
const PARSEABLE = /^(#[0-9a-f]{3}|#[0-9a-f]{6}|(rgb|rgba|hsl|hsla)\([^()]*\))$/i;

export type TokenReader = (token: string) => string;

const fromDocument: TokenReader = (token) => {
  const root = globalThis.document?.documentElement;
  return root ? getComputedStyle(root).getPropertyValue(token) : '';
};

/** Resolves the scene palette from CSS tokens, keeping the fallback for empty or unusable values. */
export function readSceneColors(read: TokenReader = fromDocument): SceneColors {
  const out = { ...FALLBACK };
  for (const [key, token] of Object.entries(TOKENS) as [keyof SceneColors, string][]) {
    const v = read(token).trim();
    if (PARSEABLE.test(v)) out[key] = v;
  }
  return out;
}
