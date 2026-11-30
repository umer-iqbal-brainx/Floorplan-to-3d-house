import { describe, expect, it } from 'vitest';
import { budgetTicks, fileBaseName, geometryKey } from './files';

describe('fileBaseName', () => {
  it('makes a safe ASCII slug', () => {
    expect(fileBaseName('Smith House (v2)')).toBe('smith-house-v2');
    expect(fileBaseName('  Café Läden  ')).toBe('cafe-laden');
    expect(fileBaseName('../../etc/passwd')).toBe('etc-passwd');
    expect(fileBaseName('数字')).toBe('house');
    expect(fileBaseName('a'.repeat(100))).toHaveLength(60);
  });
});

describe('budgetTicks', () => {
  it('puts one tick at every whole MB inside the budget', () => {
    expect(budgetTicks(5 * 1024 * 1024)).toEqual([0.2, 0.4, 0.6, 0.8]);
    expect(budgetTicks(1024)).toEqual([]);
  });
});

describe('geometryKey', () => {
  it('ignores save bookkeeping but not model changes', async () => {
    const { twoFloorFixture } = await import('@floorplan/geometry');
    const base = twoFloorFixture();
    const saved = {
      ...base,
      version: 3,
      updatedAt: '2026-11-30T00:00:00Z',
      floors: base.floors.map((f) => ({ ...f, version: 7, imageUrl: '/x?k=1' })),
    };
    expect(geometryKey(saved)).toBe(geometryKey(base));
    const resaved = { ...saved, version: 4, updatedAt: '2026-11-30T00:00:01Z' };
    expect(geometryKey(resaved)).toBe(geometryKey(saved));
    const edited = { ...saved, roof: { ...saved.roof, pitchDeg: 40 } };
    expect(geometryKey(edited)).not.toBe(geometryKey(saved));
    expect(JSON.parse(geometryKey(base)).floors[0].plan).toEqual(base.floors[0]!.plan);
  });
});
