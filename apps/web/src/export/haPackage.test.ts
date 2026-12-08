import { twoFloorFixture } from '@floorplan/geometry';
import { describe, expect, it, vi } from 'vitest';
import { deviceCounts, downloadHaPackage, type HaPackageDeps } from './haPackage';

function deps(over: Partial<HaPackageDeps> = {}) {
  const calls: string[] = [];
  const d: HaPackageDeps = {
    flush: vi.fn(async () => {
      calls.push('flush');
      return true;
    }),
    exportGlb: vi.fn(async () => {
      calls.push('export');
      return new ArrayBuffer(8);
    }),
    uploadExport: vi.fn(async () => {
      calls.push('upload');
    }),
    haPackage: vi.fn(async () => {
      calls.push('package');
      return { blob: new Blob(['zip']), fileName: 'two-floor-ha-package.zip' };
    }),
    save: vi.fn(() => {
      calls.push('save');
    }),
    ...over,
  };
  return { d, calls };
}

describe('downloadHaPackage', () => {
  it('saves edits, exports, stores, fetches the zip and saves it, in that order', async () => {
    const { d, calls } = deps();
    const project = twoFloorFixture();
    await expect(downloadHaPackage(project, d)).resolves.toBe('two-floor-ha-package.zip');
    expect(calls).toEqual(['flush', 'export', 'upload', 'package', 'save']);
    const blob = vi.mocked(d.uploadExport).mock.calls[0]![1];
    expect(blob.type).toBe('model/gltf-binary');
    expect(vi.mocked(d.uploadExport).mock.calls[0]![0]).toBe(project.id);
  });

  it('names the file from the project when the server sends no name', async () => {
    const { d } = deps({ haPackage: async () => ({ blob: new Blob([]), fileName: null }) });
    const name = await downloadHaPackage({ ...twoFloorFixture(), name: 'Elm St.' }, d);
    expect(name).toBe('elm-st-ha-package.zip');
  });

  it('stops before exporting when pending edits cannot be saved', async () => {
    const { d, calls } = deps({ flush: async () => false });
    await expect(downloadHaPackage(twoFloorFixture(), d)).rejects.toThrow(/not saved/);
    expect(calls).toEqual([]);
  });

  it('does not save anything when a step fails', async () => {
    const { d } = deps({
      uploadExport: async () => {
        throw new Error('offline');
      },
    });
    await expect(downloadHaPackage(twoFloorFixture(), d)).rejects.toThrow('offline');
    expect(d.save).not.toHaveBeenCalled();
  });
});

describe('deviceCounts', () => {
  it('counts linked devices over all floors', () => {
    expect(deviceCounts(twoFloorFixture())).toEqual({ linked: 2, total: 2 });
  });
});
