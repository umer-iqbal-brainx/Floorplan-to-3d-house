import { describe, expect, it } from 'vitest';
import {
  clampSize,
  clampSplit,
  DEFAULT_LAYOUT,
  PANEL,
  parseLayout,
  serializeLayout,
  SIDEBAR,
  splitBounds,
  splitterKey,
  toggleMain,
  type Layout,
} from './layoutState';
import { createLayoutStore, LAYOUT_STORAGE_KEY, type KeyValueStorage } from './layoutStore';

const memory = (init?: string): KeyValueStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>(init ? [[LAYOUT_STORAGE_KEY, init]] : []);
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
};

describe('clampSize', () => {
  it('keeps pixel sizes inside the limits and rounds them', () => {
    expect(clampSize(SIDEBAR, 100)).toBe(SIDEBAR.min);
    expect(clampSize(SIDEBAR, 9999)).toBe(SIDEBAR.max);
    expect(clampSize(PANEL, 300.6)).toBe(301);
    expect(clampSize(PANEL, Number.NaN)).toBe(PANEL.initial);
  });
});

describe('clampSplit', () => {
  it('leaves each main pane at least its minimum width', () => {
    // 1000 px: plan needs 320, model 280.
    expect(clampSplit(0.1, 1000)).toBeCloseTo(0.32);
    expect(clampSplit(0.9, 1000)).toBeCloseTo(0.72);
    expect(clampSplit(0.5, 1000)).toBe(0.5);
  });
  it('splits evenly when the area is too narrow for both minimums', () => {
    expect(splitBounds(500)).toEqual({ min: 0.5, max: 0.5 });
    expect(clampSplit(0.8, 500)).toBe(0.5);
  });
  it('keeps a stored share inside 0.05..0.95 without a width', () => {
    expect(clampSplit(0)).toBe(0.05);
    expect(clampSplit(2)).toBe(0.95);
    expect(clampSplit(Number.POSITIVE_INFINITY)).toBe(0.5);
  });
});

describe('toggleMain', () => {
  it('folds and restores a pane', () => {
    const folded = toggleMain(DEFAULT_LAYOUT, 'plan');
    expect(folded.mainCollapsed).toBe('plan');
    expect(toggleMain(folded, 'plan').mainCollapsed).toBe('none');
  });
  it('never folds both main panes: folding one restores the other', () => {
    const planFolded = toggleMain(DEFAULT_LAYOUT, 'plan');
    expect(toggleMain(planFolded, 'model').mainCollapsed).toBe('model');
  });
  it('keeps the size when folding', () => {
    const l: Layout = { ...DEFAULT_LAYOUT, split: 0.3 };
    expect(toggleMain(toggleMain(l, 'model'), 'model').split).toBe(0.3);
  });
});

describe('splitterKey', () => {
  const k = (key: string, shiftKey = false) => ({ key, shiftKey });
  it('grows the pane with the arrow pointing away from it', () => {
    expect(splitterKey(k('ArrowRight'), 'right')).toEqual({ type: 'step', steps: 1 });
    expect(splitterKey(k('ArrowLeft'), 'right')).toEqual({ type: 'step', steps: -1 });
    expect(splitterKey(k('ArrowLeft', true), 'left')).toEqual({ type: 'step', steps: 4 });
  });
  it('maps Home, End and Enter, and ignores other keys', () => {
    expect(splitterKey(k('Home'), 'right')).toEqual({ type: 'min' });
    expect(splitterKey(k('End'), 'right')).toEqual({ type: 'max' });
    expect(splitterKey(k('Enter'), 'left')).toEqual({ type: 'toggle' });
    expect(splitterKey(k('ArrowUp'), 'right')).toBeNull();
    expect(splitterKey(k('a'), 'right')).toBeNull();
  });
});

describe('parseLayout', () => {
  it('round-trips a layout', () => {
    const l: Layout = {
      sidebar: 300,
      sidebarCollapsed: true,
      split: 0.4,
      mainCollapsed: 'model',
      panel: 240,
      panelCollapsed: true,
    };
    expect(parseLayout(serializeLayout(l))).toEqual(l);
  });
  it('falls back to defaults for missing, broken or out-of-range values', () => {
    expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout('{not json')).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout('42')).toEqual(DEFAULT_LAYOUT);
    expect(
      parseLayout(
        JSON.stringify({ sidebar: 5000, split: 'x', mainCollapsed: 'both', panelCollapsed: 1 }),
      ),
    ).toEqual({ ...DEFAULT_LAYOUT, sidebar: SIDEBAR.max });
  });
});

const fakeTimers = () => {
  let fn: (() => void) | null = null;
  return {
    setTimeout: (f: () => void) => {
      fn = f;
      return 1;
    },
    clearTimeout: () => {
      fn = null;
    },
    run: () => {
      const f = fn;
      fn = null;
      f?.();
    },
  };
};

describe('layout store', () => {
  it('loads the stored layout and saves once changes settle', () => {
    const storage = memory(serializeLayout({ ...DEFAULT_LAYOUT, panel: 300 }));
    const timers = fakeTimers();
    const store = createLayoutStore(storage, timers);
    expect(store.get().panel).toBe(300);
    let calls = 0;
    const off = store.subscribe(() => calls++);
    store.set((l) => ({ ...l, sidebarCollapsed: true }));
    store.set((l) => ({ ...l, sidebar: 320 }));
    expect(calls).toBe(2);
    expect(parseLayout(storage.data.get(LAYOUT_STORAGE_KEY) ?? null).sidebarCollapsed).toBe(false);
    timers.run();
    const saved = parseLayout(storage.data.get(LAYOUT_STORAGE_KEY) ?? null);
    expect(saved.sidebarCollapsed).toBe(true);
    expect(saved.sidebar).toBe(320);
    off();
    store.set((l) => ({ ...l, panel: 250 }));
    expect(calls).toBe(2);
  });
  it('skips no-op updates', () => {
    const storage = memory();
    const timers = fakeTimers();
    const store = createLayoutStore(storage, timers);
    store.set((l) => l);
    store.flush();
    expect(storage.data.size).toBe(0);
  });
  it('picks up a layout saved by another tab, unless it has a newer change of its own', () => {
    const storage = memory();
    const timers = fakeTimers();
    const store = createLayoutStore(storage, timers);
    let calls = 0;
    store.subscribe(() => calls++);
    storage.data.set(LAYOUT_STORAGE_KEY, serializeLayout({ ...DEFAULT_LAYOUT, split: 0.7 }));
    store.reload();
    expect(store.get().split).toBe(0.7);
    expect(calls).toBe(1);
    store.reload();
    expect(calls).toBe(1);
    store.set((l) => ({ ...l, split: 0.4 }));
    storage.data.set(LAYOUT_STORAGE_KEY, serializeLayout({ ...DEFAULT_LAYOUT, split: 0.6 }));
    store.reload();
    expect(store.get().split).toBe(0.4);
  });
  it('still works when storage throws', () => {
    const broken: KeyValueStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    const store = createLayoutStore(broken, fakeTimers());
    expect(store.get()).toEqual(DEFAULT_LAYOUT);
    store.set((l) => ({ ...l, split: 0.6 }));
    store.flush();
    expect(store.get().split).toBe(0.6);
  });
});
