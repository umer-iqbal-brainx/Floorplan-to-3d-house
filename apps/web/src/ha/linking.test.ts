import { describe, expect, it } from 'vitest';
import { enterAction, type LinkedTo, linkStep } from './linking';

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

describe('enterAction', () => {
  const listed = new Set(['light.kitchen', 'light.kitchen_2']);

  it('picks the highlighted option over a half-typed valid-looking id', () => {
    expect(enterAction('light.kit', 'light.kitchen', listed, false)).toEqual({
      kind: 'pick',
      entityId: 'light.kitchen',
    });
    expect(enterAction('kit', 'light.kitchen', listed, false)).toMatchObject({ kind: 'pick' });
  });

  it('commits typed text that exactly matches a listed entity', () => {
    expect(enterAction(' light.kitchen_2 ', 'light.kitchen', listed, true)).toEqual({
      kind: 'commit',
    });
  });

  it('commits typed text when the list is empty or hidden', () => {
    expect(enterAction('light.new_one', undefined, listed, false)).toEqual({ kind: 'commit' });
  });

  it('with nothing typed, picks only an option the user moved to', () => {
    expect(enterAction(null, 'light.kitchen', listed, true)).toMatchObject({ kind: 'pick' });
    expect(enterAction(null, 'light.kitchen', listed, false)).toEqual({ kind: 'commit' });
    // Cleared text unlinks rather than picking.
    expect(enterAction('', 'light.kitchen', listed, true)).toEqual({ kind: 'commit' });
  });
});
