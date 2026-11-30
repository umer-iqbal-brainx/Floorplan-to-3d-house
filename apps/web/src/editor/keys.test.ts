import { emptyPlanDoc } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import { keyCommand, outsideEditor, type KeyInput } from './keys';
import { initState, type EditorState } from './model';
import { idGen } from './testUtil';

const k = (key: string, mods: Partial<KeyInput> = {}): KeyInput => ({
  key,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ctrlKey: false,
  ...mods,
});
const base = initState(
  { plan: emptyPlanDoc(), mPerPx: 0.01, offset: { x: 1, y: 1 } },
  { newId: idGen() },
);
const withSel = (
  selection: EditorState['selection'],
  tool: EditorState['tool'] = 'select',
): EditorState => ({
  ...base,
  selection,
  tool,
});

describe('keyCommand', () => {
  it('maps undo/redo with Ctrl or Cmd', () => {
    expect(keyCommand(k('z', { metaKey: true }), base)).toEqual({ type: 'undo' });
    expect(keyCommand(k('Z', { ctrlKey: true, shiftKey: true }), base)).toEqual({ type: 'redo' });
    expect(keyCommand(k('y', { ctrlKey: true }), base)).toEqual({ type: 'redo' });
  });

  it('maps tool letters, editing keys and view keys', () => {
    expect(keyCommand(k('w'), base)).toEqual({ type: 'setTool', tool: 'wall' });
    expect(keyCommand(k('P'), base)).toEqual({ type: 'setTool', tool: 'stairPoly' });
    expect(keyCommand(k('Escape'), base)).toEqual({ type: 'cancel' });
    expect(keyCommand(k('Backspace'), base)).toEqual({ type: 'delete' });
    expect(keyCommand(k('0'), base)).toEqual({ type: 'fit' });
    expect(keyCommand(k(' '), base)).toEqual({ type: 'panKey' });
    expect(keyCommand(k('w', { altKey: true }), base)).toBeNull();
  });

  it('acts on the selection', () => {
    expect(keyCommand(k('h'), withSel({ kind: 'opening', id: 'o' }))).toEqual({
      type: 'flipHinge',
      id: 'o',
    });
    expect(keyCommand(k('f'), withSel({ kind: 'opening', id: 'o' }))).toEqual({
      type: 'flipSwing',
      id: 'o',
    });
    expect(keyCommand(k('x'), withSel({ kind: 'wall', id: 'w' }))).toEqual({
      type: 'splitWall',
      id: 'w',
      t: 0.5,
    });
    expect(keyCommand(k('m'), withSel({ kind: 'wall', id: 'w' }))).toEqual({
      type: 'mergeWall',
      id: 'w',
    });
    expect(keyCommand(k('h'), base)).toBeNull();
  });

  it('nudges the offset in the align tool', () => {
    expect(keyCommand(k('ArrowLeft'), withSel(null, 'align'))).toEqual({
      type: 'setOffset',
      offset: { x: 0.99, y: 1 },
    });
    const up = keyCommand(k('ArrowUp', { shiftKey: true }), withSel(null, 'align'));
    expect(up).toMatchObject({ type: 'setOffset', offset: { x: 1 } });
    expect((up as { offset: { y: number } }).offset.y).toBeCloseTo(1.1);
  });
});

describe('shortcut focus rules', () => {
  it('only text entry blocks shortcuts', async () => {
    const { isTextEntry } = await import('./keys');
    expect(isTextEntry({ tagName: 'INPUT', type: 'number' })).toBe(true);
    expect(isTextEntry({ tagName: 'INPUT', type: 'text' })).toBe(true);
    expect(isTextEntry({ tagName: 'SELECT' })).toBe(true);
    expect(isTextEntry({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(isTextEntry({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
    expect(isTextEntry({ tagName: 'BUTTON' })).toBe(false);
    expect(isTextEntry(null)).toBe(false);
  });

  it('Enter and Space activate a focused control, other keys stay shortcuts', async () => {
    const { activatesControl } = await import('./keys');
    expect(activatesControl({ tagName: 'BUTTON' }, 'Enter')).toBe(true);
    expect(activatesControl({ tagName: 'INPUT', type: 'checkbox' }, ' ')).toBe(true);
    expect(activatesControl({ tagName: 'BUTTON' }, 'w')).toBe(false);
    expect(activatesControl({ tagName: 'CANVAS' }, 'Enter')).toBe(false);
    expect(activatesControl(null, 'Enter')).toBe(false);
  });
});

describe('outsideEditor', () => {
  const inside = { tagName: 'DIV' };
  const outside = { tagName: 'BUTTON' };
  const root = { contains: (n: unknown) => n === inside };

  it('lets keys through when focus is inside the editor', () => {
    expect(outsideEditor(inside, root)).toBe(false);
  });
  it('blocks keys when focus is on a control outside the editor (e.g. a 3D pane button)', () => {
    expect(outsideEditor(outside, root)).toBe(true);
  });
  it('treats focus on the page body as the editor', () => {
    expect(outsideEditor({ tagName: 'BODY' }, root)).toBe(false);
    expect(outsideEditor({ tagName: 'HTML' }, root)).toBe(false);
  });
  it('does nothing without a root or a target', () => {
    expect(outsideEditor(outside, null)).toBe(false);
    expect(outsideEditor(null, root)).toBe(false);
  });
});
