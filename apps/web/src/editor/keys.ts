/** Keyboard shortcuts: a pure key -> command mapping plus the hook that listens on the window. */
import { useEffect, useRef, useState } from 'react';
import { doc, type Action, type EditorState, type Tool } from './model';

export const TOOLS: { tool: Tool; label: string; key: string }[] = [
  { tool: 'select', label: 'Select', key: 'V' },
  { tool: 'wall', label: 'Wall', key: 'W' },
  { tool: 'door', label: 'Door', key: 'D' },
  { tool: 'window', label: 'Window', key: 'N' },
  { tool: 'stair', label: 'Stair', key: 'S' },
  { tool: 'stairPoly', label: 'Stair outline', key: 'P' },
  { tool: 'area', label: 'Open area', key: 'O' },
  { tool: 'device', label: 'Device', key: 'E' },
  { tool: 'scale', label: 'Scale', key: 'K' },
  { tool: 'align', label: 'Align', key: 'A' },
];

const TOOL_KEYS: Record<string, Tool> = Object.fromEntries(
  TOOLS.map((t) => [t.key.toLowerCase(), t.tool]),
);

export interface KeyInput {
  key: string;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
}

/** What a key press does: an editor action, or one of the view commands. */
export type KeyCommand = Action | { type: 'fit' } | { type: 'panKey' } | null;

export function keyCommand(e: KeyInput, s: EditorState): KeyCommand {
  const mod = e.metaKey || e.ctrlKey;
  const key = e.key.toLowerCase();
  const sel = s.selection;
  if (mod && key === 'z') return { type: e.shiftKey ? 'redo' : 'undo' };
  if (mod && key === 'y') return { type: 'redo' };
  if (mod || e.altKey) return null;
  if (e.key === ' ') return { type: 'panKey' };
  if (e.key === 'Escape') return { type: 'cancel' };
  if (e.key === 'Enter') return { type: 'finish' };
  if (e.key === 'Delete' || e.key === 'Backspace') return { type: 'delete' };
  if (s.tool === 'align' && e.key.startsWith('Arrow')) {
    const step = e.shiftKey ? 0.1 : 0.01;
    const o = doc(s).offset;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowDown' ? -step : e.key === 'ArrowUp' ? step : 0;
    return { type: 'setOffset', offset: { x: o.x + dx, y: o.y + dy } };
  }
  if (key === '0') return { type: 'fit' };
  if (sel?.kind === 'opening' && key === 'h') return { type: 'flipHinge', id: sel.id };
  if (sel?.kind === 'opening' && key === 'f') return { type: 'flipSwing', id: sel.id };
  if (sel?.kind === 'wall' && key === 'x') return { type: 'splitWall', id: sel.id, t: 0.5 };
  if (sel?.kind === 'wall' && key === 'm') return { type: 'mergeWall', id: sel.id };
  const tool = TOOL_KEYS[key];
  return tool ? { type: 'setTool', tool } : null;
}

/** The bits of a focused element the shortcut rules look at (duck-typed for tests). */
export interface FocusTarget {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
}

const asTarget = (t: unknown): FocusTarget | null =>
  t && typeof t === 'object' && 'tagName' in t ? (t as FocusTarget) : null;

/** Typing targets keep their keys; checkboxes and buttons do not block shortcuts. */
const NON_TEXT_INPUTS = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'range',
  'color',
]);
export function isTextEntry(target: unknown): boolean {
  const t = asTarget(target);
  if (!t) return false;
  if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
  return t.tagName === 'INPUT' && !NON_TEXT_INPUTS.has(t.type ?? 'text');
}

/**
 * Enter / Space on a focused control activate that control, not an editor shortcut. Toolbar
 * buttons do not take focus on mouse click and pressing the canvas releases focus, so this
 * only applies when the user moved focus there on purpose (Tab).
 */
export function activatesControl(target: unknown, key: string): boolean {
  if (key !== 'Enter' && key !== ' ') return false;
  const t = asTarget(target);
  return !!t && (t.tagName === 'BUTTON' || t.tagName === 'SUMMARY' || t.tagName === 'INPUT');
}

/**
 * In the full app the editor shares the page with the viewer, floor list and banners. A key
 * press whose focus sits on an element outside the editor root belongs to that element, not to
 * the editor. Focus on the page itself (body/html, e.g. after clicking empty space) still counts
 * as the editor, so shortcuts keep working after the user clicks the canvas.
 */
export function outsideEditor(
  target: unknown,
  root: { contains(node: unknown): boolean } | null,
): boolean {
  const t = asTarget(target);
  if (!t || !root) return false;
  if (t.tagName === 'BODY' || t.tagName === 'HTML') return false;
  return !root.contains(target);
}

/** Window keyboard listener. Returns whether the pan key (Space) is held. */
export function useEditorKeys(
  state: EditorState,
  dispatch: (a: Action) => void,
  fit: () => void,
  root?: { current: HTMLElement | null },
  /** Off while the editor is folded away: its shortcuts must not edit a plan nobody can see. */
  enabled = true,
) {
  const [panKey, setPanKey] = useState(false);
  const live = useRef({ state, fit, enabled });
  useEffect(() => {
    live.current = { state, fit, enabled };
  });
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (!live.current.enabled) return;
      if (isTextEntry(e.target) || activatesControl(e.target, e.key)) return;
      if (root && outsideEditor(e.target, root.current)) return;
      const cmd = keyCommand(e, live.current.state);
      if (!cmd) return;
      e.preventDefault();
      if (cmd.type === 'panKey') setPanKey(true);
      else if (cmd.type === 'fit') live.current.fit();
      else dispatch(cmd);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === ' ') setPanKey(false);
    };
    const onBlur = () => setPanKey(false);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [dispatch]);
  return panKey;
}
