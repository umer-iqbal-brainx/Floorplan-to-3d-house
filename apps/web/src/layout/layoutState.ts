/**
 * Project screen layout: sizes and collapsed states of the project sidebar, the plan and 3D panes,
 * and the plan editor's properties panel. Pure functions only; the store in layoutStore.ts keeps
 * one copy per browser in localStorage.
 */

/** A pane sized in pixels: the project sidebar and the properties panel. */
export interface SizeSpec {
  min: number;
  max: number;
  initial: number;
  /** Arrow key step; Shift+arrow moves four steps. */
  step: number;
}

export const SIDEBAR: SizeSpec = { min: 220, max: 480, initial: 288, step: 16 };
export const PANEL: SizeSpec = { min: 220, max: 420, initial: 264, step: 16 };

/**
 * Plan and 3D panes share the main area; `split` is the plan's share of it. The plan's minimum
 * fits the drawing area (160 px), the properties panel at its narrowest (220 px) and a splitter.
 */
export const SPLIT = { initial: 0.5, step: 0.02, minPlanPx: 400, minModelPx: 280 };

/** Which main pane is folded. One value, so both can never be folded at once. */
export type MainCollapsed = 'none' | 'plan' | 'model';

export interface Layout {
  sidebar: number;
  sidebarCollapsed: boolean;
  split: number;
  mainCollapsed: MainCollapsed;
  panel: number;
  panelCollapsed: boolean;
}

export const DEFAULT_LAYOUT: Layout = {
  sidebar: SIDEBAR.initial,
  sidebarCollapsed: false,
  split: SPLIT.initial,
  mainCollapsed: 'none',
  panel: PANEL.initial,
  panelCollapsed: false,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Rounds to whole pixels and keeps the size inside the pane's limits. */
export function clampSize(spec: SizeSpec, px: number): number {
  return Number.isFinite(px) ? clamp(Math.round(px), spec.min, spec.max) : spec.initial;
}

/**
 * Plan share limits for a main area `width` px wide, so neither pane drops below its minimum.
 * When the area is too narrow for both minimums, the panes split it evenly.
 */
export function splitBounds(width: number): { min: number; max: number } {
  const { minPlanPx, minModelPx } = SPLIT;
  if (!(width > minPlanPx + minModelPx)) return { min: 0.5, max: 0.5 };
  return { min: minPlanPx / width, max: 1 - minModelPx / width };
}

/** Keeps the plan share inside 0.05..0.95, and inside `splitBounds(width)` when width is known. */
export function clampSplit(ratio: number, width?: number): number {
  if (!Number.isFinite(ratio)) return SPLIT.initial;
  const r = clamp(ratio, 0.05, 0.95);
  if (width === undefined) return r;
  const b = splitBounds(width);
  return clamp(r, b.min, b.max);
}

/**
 * Folds `pane`, or restores it when it is already folded. Folding one main pane restores the
 * other, so the plan and the 3D view are never both folded.
 */
export function toggleMain(layout: Layout, pane: 'plan' | 'model'): Layout {
  return { ...layout, mainCollapsed: layout.mainCollapsed === pane ? 'none' : pane };
}

/** What a key press on a splitter does. */
export type SplitterKey =
  { type: 'step'; steps: number } | { type: 'min' } | { type: 'max' } | { type: 'toggle' };

/**
 * Keys of a vertical splitter (between columns), WAI-ARIA window splitter pattern. `grows` is the
 * arrow that makes the controlled pane larger: 'right' for a pane on the left of the splitter.
 */
export function splitterKey(
  e: { key: string; shiftKey: boolean },
  grows: 'left' | 'right',
): SplitterKey | null {
  const n = e.shiftKey ? 4 : 1;
  switch (e.key) {
    case 'ArrowLeft':
      return { type: 'step', steps: grows === 'left' ? n : -n };
    case 'ArrowRight':
      return { type: 'step', steps: grows === 'right' ? n : -n };
    case 'Home':
      return { type: 'min' };
    case 'End':
      return { type: 'max' };
    case 'Enter':
      return { type: 'toggle' };
    default:
      return null;
  }
}

/** Reads a stored layout. Anything missing, malformed or out of range falls back to the default. */
export function parseLayout(raw: string | null): Layout {
  if (!raw) return DEFAULT_LAYOUT;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return DEFAULT_LAYOUT;
  }
  if (!v || typeof v !== 'object') return DEFAULT_LAYOUT;
  const o = v as Record<string, unknown>;
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
  const bool = (x: unknown, d: boolean) => (typeof x === 'boolean' ? x : d);
  const sidebar = num(o.sidebar);
  const split = num(o.split);
  const panel = num(o.panel);
  return {
    sidebar: sidebar === undefined ? SIDEBAR.initial : clampSize(SIDEBAR, sidebar),
    sidebarCollapsed: bool(o.sidebarCollapsed, false),
    split: split === undefined ? SPLIT.initial : clampSplit(split),
    mainCollapsed:
      o.mainCollapsed === 'plan' || o.mainCollapsed === 'model' ? o.mainCollapsed : 'none',
    panel: panel === undefined ? PANEL.initial : clampSize(PANEL, panel),
    panelCollapsed: bool(o.panelCollapsed, false),
  };
}

export function serializeLayout(layout: Layout): string {
  return JSON.stringify(layout);
}
