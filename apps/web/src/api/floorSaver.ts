import type { FloorDto, UpdateFloorBody } from '@floorplan/plan-schema';

export type FloorPatch = Omit<UpdateFloorBody, 'version'>;
export type SaveStatus = 'saved' | 'pending' | 'saving' | 'error';

interface Entry {
  version: number;
  pending?: FloorPatch;
  timer?: ReturnType<typeof setTimeout>;
  inFlight?: Promise<void>;
  failed?: unknown;
}

export interface FloorSaverOptions {
  save(floorId: string, body: UpdateFloorBody): Promise<FloorDto>;
  onSaved?(floor: FloorDto, patch: FloorPatch): void;
  onError?(floorId: string, error: unknown): void;
  delayMs?: number;
}

/**
 * Debounced, per-floor autosave with optimistic versions.
 *
 * Edits merge into one pending patch per floor; the patch is sent `delayMs` after the last edit.
 * At most one request per floor is in flight; edits made meanwhile go in the next request with
 * the version the server just returned. After a failure (409 or network) that floor stops saving,
 * keeps its unsaved patch, and waits for `retry` or `reset`.
 */
export class FloorSaver {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();
  private status: SaveStatus = 'saved';

  constructor(private readonly opts: FloorSaverOptions) {}

  /** Sets the known server version (after loading or reloading a project). */
  track(floorId: string, version: number): void {
    const e = this.entries.get(floorId);
    if (e) e.version = version;
    else this.entries.set(floorId, { version });
  }

  /** Forgets everything (pending edits included), e.g. after reloading from the server. */
  reset(): void {
    for (const e of this.entries.values()) clearTimeout(e.timer);
    this.entries.clear();
    this.emit();
  }

  queue(floorId: string, patch: FloorPatch, { immediate = false } = {}): void {
    const e = this.entry(floorId);
    e.pending = { ...e.pending, ...patch };
    clearTimeout(e.timer);
    e.timer = undefined;
    if (e.failed === undefined) {
      if (immediate) void this.run(floorId);
      else e.timer = setTimeout(() => void this.run(floorId), this.opts.delayMs ?? 800);
    }
    this.emit();
  }

  /** Sends every pending patch now. Resolves to false if any floor failed to save. */
  async flush(): Promise<boolean> {
    await Promise.all([...this.entries.keys()].map((id) => this.run(id)));
    return [...this.entries.values()].every((e) => e.failed === undefined && !e.pending);
  }

  retry(floorId: string): Promise<void> {
    this.entry(floorId).failed = undefined;
    return this.run(floorId);
  }

  getStatus = (): SaveStatus => this.status;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private entry(floorId: string): Entry {
    let e = this.entries.get(floorId);
    if (!e) {
      e = { version: 0 };
      this.entries.set(floorId, e);
    }
    return e;
  }

  private async run(floorId: string): Promise<void> {
    const e = this.entries.get(floorId);
    if (!e) return;
    clearTimeout(e.timer);
    e.timer = undefined;
    while (e.inFlight) await e.inFlight;
    if (!e.pending || e.failed !== undefined || this.entries.get(floorId) !== e) return;
    const patch = e.pending;
    e.pending = undefined;
    e.inFlight = (async () => {
      try {
        const saved = await this.opts.save(floorId, { ...patch, version: e.version });
        e.version = saved.version;
        this.opts.onSaved?.(saved, patch);
      } catch (err) {
        e.failed = err;
        e.pending = { ...patch, ...e.pending };
        this.opts.onError?.(floorId, err);
      } finally {
        e.inFlight = undefined;
        this.emit();
      }
    })();
    this.emit();
    await e.inFlight;
  }

  private emit(): void {
    const all = [...this.entries.values()];
    const next: SaveStatus = all.some((e) => e.failed !== undefined)
      ? 'error'
      : all.some((e) => e.inFlight)
        ? 'saving'
        : all.some((e) => e.pending)
          ? 'pending'
          : 'saved';
    this.status = next;
    for (const l of this.listeners) l();
  }
}
