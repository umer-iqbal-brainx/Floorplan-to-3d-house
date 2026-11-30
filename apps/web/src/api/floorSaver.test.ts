import { emptyPlanDoc, type FloorDto, type UpdateFloorBody } from '@floorplan/plan-schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FloorSaver } from './floorSaver';

function floor(id: string, version: number): FloorDto {
  return {
    id,
    index: 0,
    name: 'F',
    elevationM: 0,
    heightM: 2.8,
    imageKey: null,
    imageUrl: null,
    scale: { mPerPx: 0.01 },
    offset: { x: 0, y: 0 },
    plan: emptyPlanDoc(),
    version,
  };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('FloorSaver', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('debounces edits into one request with the tracked version', async () => {
    const calls: UpdateFloorBody[] = [];
    const saver = new FloorSaver({
      delayMs: 500,
      save: async (id, body) => {
        calls.push(body);
        return floor(id, body.version + 1);
      },
    });
    saver.track('f1', 4);
    saver.queue('f1', { name: 'a' });
    await vi.advanceTimersByTimeAsync(300);
    saver.queue('f1', { heightM: 3 });
    expect(saver.getStatus()).toBe('pending');
    await vi.advanceTimersByTimeAsync(499);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual([{ name: 'a', heightM: 3, version: 4 }]);
    expect(saver.getStatus()).toBe('saved');
  });

  it('sends edits made during a save in a follow-up with the new version', async () => {
    const first = deferred<FloorDto>();
    const calls: UpdateFloorBody[] = [];
    const saver = new FloorSaver({
      save: (id, body) => {
        calls.push(body);
        return calls.length === 1 ? first.promise : Promise.resolve(floor(id, body.version + 1));
      },
    });
    saver.queue('f1', { offset: { x: 1, y: 1 } }, { immediate: true });
    expect(saver.getStatus()).toBe('saving');
    saver.queue('f1', { offset: { x: 2, y: 2 } });
    const flushed = saver.flush();
    first.resolve(floor('f1', 1));
    expect(await flushed).toBe(true);
    expect(calls).toEqual([
      { offset: { x: 1, y: 1 }, version: 0 },
      { offset: { x: 2, y: 2 }, version: 1 },
    ]);
  });

  it('stops after a failure, keeps the patch and retries on request', async () => {
    let fail = true;
    const errors: unknown[] = [];
    const calls: UpdateFloorBody[] = [];
    const saver = new FloorSaver({
      save: async (id, body) => {
        calls.push(body);
        if (fail) throw new Error('offline');
        return floor(id, body.version + 1);
      },
      onError: (_id, err) => errors.push(err),
    });
    saver.queue('f1', { name: 'x' }, { immediate: true });
    await vi.runAllTimersAsync();
    expect(saver.getStatus()).toBe('error');
    saver.queue('f1', { heightM: 3 });
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(1);
    expect(await saver.flush()).toBe(false);

    fail = false;
    await saver.retry('f1');
    expect(calls[1]).toEqual({ name: 'x', heightM: 3, version: 0 });
    expect(saver.getStatus()).toBe('saved');
    expect(errors).toHaveLength(1);
  });

  it('drops pending edits on reset', async () => {
    const save = vi.fn(async (id: string, body: UpdateFloorBody) => floor(id, body.version + 1));
    const saver = new FloorSaver({ save });
    saver.queue('f1', { name: 'x' });
    saver.reset();
    await vi.runAllTimersAsync();
    expect(save).not.toHaveBeenCalled();
    expect(saver.getStatus()).toBe('saved');
  });
});
