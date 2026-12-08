/**
 * One layout per browser, shared by every component that reads it (the workspace and the plan
 * editor's properties panel). Changes are saved to localStorage shortly after they settle, and
 * a change saved in another tab is picked up here.
 */
import { useSyncExternalStore } from 'react';
import { DEFAULT_LAYOUT, parseLayout, serializeLayout, type Layout } from './layoutState';

export const LAYOUT_STORAGE_KEY = 'fp.layout.v1';

/** Quiet time before a change is written, so a run of key presses saves once. */
export const SAVE_DELAY_MS = 200;

/** The bits of `Storage` the store uses (a Map stands in for it in tests). */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface LayoutStore {
  get(): Layout;
  set(update: (l: Layout) => Layout): void;
  subscribe(listener: () => void): () => void;
  /** Re-reads storage, e.g. after another tab saved a layout. */
  reload(): void;
  /** Writes a pending change now. */
  flush(): void;
}

interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

const realTimers: Timers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id as ReturnType<typeof setTimeout>),
};

/** Storage can be missing or throw (private mode, blocked site data): the layout then lasts the visit. */
export function createLayoutStore(
  storage: KeyValueStorage | null,
  timers: Timers = realTimers,
): LayoutStore {
  const read = () => {
    try {
      return parseLayout(storage?.getItem(LAYOUT_STORAGE_KEY) ?? null);
    } catch {
      return DEFAULT_LAYOUT;
    }
  };
  let layout = read();
  let pending: unknown = null;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const l of listeners) l();
  };
  const flush = () => {
    if (pending === null) return;
    timers.clearTimeout(pending);
    pending = null;
    try {
      storage?.setItem(LAYOUT_STORAGE_KEY, serializeLayout(layout));
    } catch {
      // Not saved; the layout still applies until the page reloads.
    }
  };
  return {
    get: () => layout,
    set(update) {
      const next = update(layout);
      if (next === layout) return;
      layout = next;
      if (pending !== null) timers.clearTimeout(pending);
      pending = timers.setTimeout(flush, SAVE_DELAY_MS);
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    reload() {
      if (pending !== null) return; // This tab's own change is newer.
      const next = read();
      if (serializeLayout(next) === serializeLayout(layout)) return;
      layout = next;
      emit();
    },
    flush,
  };
}

function browserStorage(): KeyValueStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

let shared: LayoutStore | null = null;
function sharedStore(): LayoutStore {
  if (shared) return shared;
  const store = createLayoutStore(browserStorage());
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => {
      if (e.key === LAYOUT_STORAGE_KEY || e.key === null) store.reload();
    });
    window.addEventListener('pagehide', () => store.flush());
  }
  shared = store;
  return store;
}

export function useLayout(): [Layout, LayoutStore['set']] {
  const store = sharedStore();
  const layout = useSyncExternalStore(store.subscribe, store.get, store.get);
  return [layout, store.set];
}
