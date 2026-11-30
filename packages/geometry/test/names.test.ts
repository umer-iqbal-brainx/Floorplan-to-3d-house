import { describe, expect, it } from 'vitest';
import { cardSafe, labelToken, NameRegistry } from '../src/names.js';

describe('names', () => {
  it('turns labels into PascalCase ASCII tokens', () => {
    expect(labelToken('living room', 'X')).toBe('LivingRoom');
    expect(labelToken('  Café / bar 2 ', 'X')).toBe('CafeBar2');
    expect(labelToken('***', 'Area1')).toBe('Area1');
  });

  it('removes substrings floor3d-card treats specially', () => {
    expect(cardSafe('Room_Bedroom')).toBe('Room_BedRoom');
    expect(cardSafe('Floor_lvl001')).toBe('Floor_Lvl001');
    expect(cardSafe('a_hole_b')).toBe('a_Hole_b');
    expect(cardSafe('transparent_slab')).toBe('Transparent_Slab');
    expect(cardSafe('a b-c')).toBe('a_b_c');
  });

  it('dedupes with _02 suffixes and numbers with two digits', () => {
    const r = new NameRegistry();
    expect(r.unique('Room_Kitchen')).toBe('Room_Kitchen');
    expect(r.unique('Room_Kitchen')).toBe('Room_Kitchen_02');
    expect(r.next('Wall_Ext')).toBe('Wall_Ext_01');
    expect(r.next('Wall_Ext')).toBe('Wall_Ext_02');
    expect(r.unique('Door_Hall_01')).toBe('Door_Hall_01');
    expect(r.next('Door_Hall')).toBe('Door_Hall_02');
  });
});
