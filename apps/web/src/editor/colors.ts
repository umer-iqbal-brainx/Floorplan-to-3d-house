/**
 * Canvas colours. Konva cannot read CSS variables, so they are read once from the app's design
 * tokens (apps/web/src/styles/tokens.css, owned by m1-app) on the document root. The fallbacks
 * are the token values at the time of writing, so the canvas still looks right without them.
 * The font itself is loaded by the host app (apps/web/src/main.tsx imports Archivo); Konva
 * falls back to system-ui.
 * Light theme only.
 */
const TOKENS = {
  sheet: ['--fp-color-sheet', '#ffffff'],
  grid: ['--fp-color-grid', '#e4eaec'],
  rule: ['--fp-color-rule', '#d3dcdf'],
  ruleStrong: ['--fp-color-rule-strong', '#a9b6bc'],
  ink: ['--fp-color-ink', '#1a2733'],
  graphite: ['--fp-color-graphite', '#52606b'],
  primary: ['--fp-color-primary', '#0a6e8c'],
  primaryWash: ['--fp-color-primary-wash', '#e3f1f5'],
  warn: ['--fp-color-warn', '#8a5a00'],
  warnWash: ['--fp-color-warn-wash', '#fdf2d8'],
  wall: ['--fp-plan-wall', '#1a2733'],
  wallExterior: ['--fp-plan-wall-exterior', '#0f1a24'],
  selection: ['--fp-plan-selection', '#0a6e8c'],
  ai: ['--fp-plan-ai', '#7c3aed'],
  underlay: ['--fp-plan-underlay', 'rgba(82, 96, 107, 0.35)'],
  imageOpacity: ['--fp-plan-image-opacity', '0.55'],
  font: ['--fp-font-sans', "'Archivo Variable', system-ui, -apple-system, 'Segoe UI', sans-serif"],
} as const;

type TokenName = keyof typeof TOKENS;

export interface CanvasColors {
  /** Canvas background (the drawing sheet). */
  sheet: string;
  /** 1 m drafting grid; `gridMajor` every 5 m. */
  grid: string;
  gridMajor: string;
  wall: string;
  wallExterior: string;
  /** AI-proposed walls while their draft is under review (M4). */
  ai: string;
  selection: string;
  /** Faint fill for selected rooms / active tool washes. */
  selectionWash: string;
  opening: string;
  openingThin: string;
  roomFill: string;
  roomLabel: string;
  roomArea: string;
  /** Rooms whose walls no longer enclose them. */
  loose: string;
  looseWash: string;
  stairFill: string;
  stairLine: string;
  underlay: string;
  /** In-progress drawing, snap markers and dimension tags. */
  draft: string;
  /** Device markers: linked to a Home Assistant entity (filled) or not yet (hollow, dashed). */
  deviceLinked: string;
  deviceUnlinked: string;
  handle: string;
  handleStroke: string;
  /**
   * Open areas: a fill wash and an outline per kind (lawn green, paving stone, porch timber).
   * Fixed, not tokens: they name materials, and they match the 3D model's surfaces.
   */
  area: Record<'garden' | 'open_space' | 'porch', { fill: string; stroke: string }>;
  imageOpacity: number;
  font: string;
}

/** Build the palette from token values (pure, for tests and SSR). */
export function canvasColors(t: (name: TokenName) => string): CanvasColors {
  const opacity = Number(t('imageOpacity'));
  return {
    sheet: t('sheet'),
    grid: t('grid'),
    gridMajor: t('rule'),
    wall: t('wall'),
    wallExterior: t('wallExterior'),
    ai: t('ai'),
    selection: t('selection'),
    selectionWash: t('primaryWash'),
    opening: t('ink'),
    openingThin: t('graphite'),
    roomFill: withAlpha(t('primary'), 0.04) ?? 'transparent',
    roomLabel: t('ink'),
    roomArea: t('graphite'),
    loose: t('warn'),
    looseWash: t('warnWash'),
    stairFill: t('sheet'),
    stairLine: t('graphite'),
    underlay: t('underlay'),
    draft: t('primary'),
    deviceLinked: t('primary'),
    deviceUnlinked: t('graphite'),
    handle: t('sheet'),
    handleStroke: t('ink'),
    area: AREA_COLORS,
    imageOpacity: Number.isFinite(opacity) ? opacity : 0.55,
    font: t('font'),
  };
}

const AREA_COLORS: CanvasColors['area'] = {
  garden: { fill: 'rgba(127, 166, 90, 0.22)', stroke: '#4f7a32' },
  open_space: { fill: 'rgba(150, 144, 134, 0.16)', stroke: '#6f6a61' },
  porch: { fill: 'rgba(179, 140, 96, 0.2)', stroke: '#8a5f33' },
};

/** `#rrggbb` (or `#rgb`) with an alpha, or null for other colour syntaxes. */
export function withAlpha(color: string, alpha: number): string | null {
  let hex = color.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(hex)) hex = [...hex].map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
  const n = parseInt(hex, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export const FALLBACK_COLORS = canvasColors((n) => TOKENS[n][1]);

/** Read the palette from the document's design tokens, falling back per token. */
export function readCanvasColors(): CanvasColors {
  if (typeof document === 'undefined') return FALLBACK_COLORS;
  const style = getComputedStyle(document.documentElement);
  return canvasColors((n) => style.getPropertyValue(TOKENS[n][0]).trim() || TOKENS[n][1]);
}
