import { describe, expect, it } from 'vitest';
import { type LinkedTo, linkStep } from './linking';

const here: LinkedTo = { label: 'Light in Kitchen', here: true };
const upstairs: LinkedTo = { label: 'a device on First floor', here: false };
const linked = new Map([
  ['light.kitchen', here],
  ['light.bed', upstairs],
]);

describe('linkStep', () => {
  it('does nothing for the entity the device already has', () => {
    expect(linkStep('light.kitchen', 'light.kitchen', linked, true)).toEqual({ kind: 'none' });
  });

  it('links a free entity at once', () => {
    expect(linkStep('light.hall', undefined, linked, true)).toEqual({ kind: 'link' });
    expect(linkStep('light.hall', 'light.old', undefined, true)).toEqual({ kind: 'link' });
  });

  it('offers to move a link from a device on this floor', () => {
    expect(linkStep('light.kitchen', undefined, linked, true)).toEqual({
      kind: 'ask',
      to: here,
      move: true,
    });
  });

  it('offers "link here too" for another floor, or when links cannot be moved', () => {
    expect(linkStep('light.bed', undefined, linked, true)).toMatchObject({ move: false });
    expect(linkStep('light.kitchen', undefined, linked, false)).toMatchObject({ move: false });
  });
});
