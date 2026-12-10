/**
 * Pointer handling for the editor canvas: clicks go to the active tool, drags (junctions,
 * openings, stairs, underlay, pan) are previewed locally and committed once on release, so each
 * drag is one undo step. While a button is down the pointer is followed on the window, so drags
 * survive leaving the stage.
 */
import type { PlanDoc, Point } from '@floorplan/plan-schema';
import type Konva from 'konva';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { moveDevice, syncDevices } from './devices';
import { dist, sub } from './geom';
import { moveAreaVertex } from './areas';
import { doc, snapAreaDrag, snapFor, snapVertexDrag, type Action, type EditorState } from './model';
import { moveOpening } from './openings';
import type { SnapResult } from './snap';
import { moveStair } from './stairs';
import { panBy, toPlan, zoomAt, type View } from './view';
import { moveVertex } from './walls';

/** Snap radius in screen pixels. */
export const SNAP_PX = 10;
/** Pointer travel (px) before a press counts as a drag. */
const DRAG_PX = 3;

export type Drag =
  | { kind: 'pan'; last: Point }
  | { kind: 'vertex'; from: Point; to: Point }
  | { kind: 'areaVertex'; id: string; index: number; point: Point }
  | { kind: 'opening'; id: string; point: Point }
  | { kind: 'device'; id: string; point: Point }
  | { kind: 'stair'; id: string; start: Point; delta: Point }
  | { kind: 'underlay'; start: Point; delta: Point }
  | { kind: 'none' };

export interface Press {
  screen: Point;
  moved: boolean;
  drag: Drag;
  /** True when the press started on empty canvas (a click then goes to the tool). */
  background: boolean;
}

interface Options {
  state: EditorState;
  dispatch(a: Action): void;
  view: View;
  setView(update: (v: View) => View): void;
  hasUnderlay: boolean;
  /** Space bar held: any drag pans. */
  panKey: boolean;
  /** The Konva stage the handlers are attached to. */
  stageRef: RefObject<Konva.Stage | null>;
}

/** Window pointer position relative to the stage. */
function stagePoint(stage: Konva.Stage | null, clientX: number, clientY: number): Point | null {
  const el = stage?.container();
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: clientX - r.left, y: clientY - r.top };
}

/** Next drag state for a pointer move. */
function followDrag(
  drag: Drag,
  screen: Point,
  raw: Point,
  s: EditorState,
  v: View,
  alt: boolean,
): Drag {
  switch (drag.kind) {
    case 'pan':
      return { kind: 'pan', last: screen };
    case 'vertex': {
      const input = { point: raw, toleranceM: SNAP_PX / v.zoom, noSnap: alt };
      return { ...drag, to: snapVertexDrag(s, drag.from, input).point };
    }
    case 'areaVertex': {
      const input = { point: raw, toleranceM: SNAP_PX / v.zoom, noSnap: alt };
      return { ...drag, point: snapAreaDrag(s, input).point };
    }
    case 'opening':
    case 'device':
      return { ...drag, point: raw };
    case 'stair':
    case 'underlay':
      return { ...drag, delta: sub(raw, drag.start) };
    case 'none':
      return drag;
  }
}

/** The action that commits a finished drag, if any. */
function commitDrag(drag: Drag, s: EditorState): Action | null {
  switch (drag.kind) {
    case 'vertex':
      return { type: 'moveVertex', from: drag.from, to: drag.to };
    case 'areaVertex':
      return { type: 'moveAreaVertex', id: drag.id, index: drag.index, point: drag.point };
    case 'opening':
      return { type: 'moveOpening', id: drag.id, point: drag.point };
    case 'device':
      return { type: 'moveDevice', id: drag.id, point: drag.point };
    case 'stair':
      return { type: 'moveStair', id: drag.id, delta: drag.delta };
    case 'underlay':
      // Moving the underlay by +d is the same as moving this floor by -d.
      return { type: 'setOffset', offset: sub(doc(s).offset, drag.delta) };
    default:
      return null;
  }
}

export function useCanvasPointer(opts: Options) {
  const { state, dispatch, view, setView, hasUnderlay, panKey, stageRef } = opts;
  const [cursor, setCursor] = useState<{ raw: Point; snap: SnapResult } | null>(null);
  const [press, setPress] = useState<Press | null>(null);

  // Latest values for the window listeners attached during a press.
  const live = useRef({ state, view, dispatch, setView, press });
  useEffect(() => {
    live.current = { state, view, dispatch, setView, press };
  });

  // Window listeners for the current press, attached synchronously on mouse-down so a fast
  // release is never missed, and removed on release or unmount.
  const detach = useRef<(() => void) | null>(null);
  useEffect(() => () => detach.current?.(), []);

  const onMove = (e: MouseEvent) => {
    const { press: p, view: v, state: s, setView: sv } = live.current;
    const screen = stagePoint(stageRef.current, e.clientX, e.clientY);
    if (!p || !screen) return;
    if (p.drag.kind === 'pan') {
      const last = p.drag.last;
      sv((old) => panBy(old, screen.x - last.x, screen.y - last.y));
    }
    const next: Press = {
      ...p,
      moved: p.moved || dist(screen, p.screen) > DRAG_PX,
      drag: followDrag(p.drag, screen, toPlan(v, screen), s, v, e.altKey),
    };
    live.current.press = next;
    setPress(next);
  };
  const onUp = (e: MouseEvent) => {
    detach.current?.();
    const { press: start, view: v, dispatch: dp, state: s } = live.current;
    live.current.press = null;
    setPress(null);
    if (!start) return;
    // Apply the release position too: a fast drag may end before any move event arrived.
    const end = stagePoint(stageRef.current, e.clientX, e.clientY);
    const p: Press = end
      ? {
          ...start,
          moved: start.moved || dist(end, start.screen) > DRAG_PX,
          drag:
            start.drag.kind === 'pan'
              ? start.drag
              : followDrag(start.drag, end, toPlan(v, end), s, v, e.altKey),
        }
      : start;
    if (p.moved) {
      const a = commitDrag(p.drag, s);
      if (a) dp(a);
      return;
    }
    if (p.background) {
      const screen = stagePoint(stageRef.current, e.clientX, e.clientY) ?? p.screen;
      const input = { point: toPlan(v, screen), toleranceM: SNAP_PX / v.zoom, noSnap: e.altKey };
      dp({ type: 'click', input });
      // A real double-click (same spot; the browser counts it) ends a wall chain or outline.
      if (e.detail >= 2) dp({ type: 'finish' });
    }
  };

  const begin = (p: Press) => {
    live.current.press = p;
    setPress(p);
    detach.current?.();
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    detach.current = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      detach.current = null;
    };
  };

  function onMouseDown(e: Konva.KonvaEventObject<MouseEvent>) {
    const screen = stageRef.current?.getPointerPosition();
    if (!screen) return;
    // Pressing the drawing releases focus from panel fields and buttons, so Enter, Esc and
    // Space go to the editor again.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const raw = toPlan(view, screen);
    const onStage = e.target === stageRef.current;
    const name = onStage ? '' : e.target.name();
    const id = onStage ? '' : e.target.id();
    const start = (drag: Drag, background: boolean) =>
      begin({ screen, moved: false, drag, background });
    const pan: Drag = { kind: 'pan', last: screen };

    if (e.evt.button === 1 || e.evt.button === 2 || panKey) {
      e.evt.preventDefault();
      return start(pan, false);
    }
    if (e.evt.button !== 0) return;
    if (state.tool === 'align') {
      return start(
        hasUnderlay ? { kind: 'underlay', start: raw, delta: { x: 0, y: 0 } } : pan,
        false,
      );
    }
    // Drawing tools: a click goes to the tool, a drag pans.
    if (state.tool !== 'select') return start(pan, true);

    if (name === 'vertex') {
      const v = doc(state)
        .plan.walls.flatMap((w) => [w.a, w.b])
        .find((p) => `${p.x},${p.y}` === id);
      if (!v) return start(pan, true);
      dispatch({ type: 'select', selection: { kind: 'vertex', point: v } });
      return start({ kind: 'vertex', from: v, to: v }, false);
    }
    if (name === 'areaVertex') {
      const [areaId = '', idx = ''] = id.split('|');
      const index = Number(idx);
      const corner = doc(state).plan.rooms.find((r) => r.id === areaId)?.polygon[index];
      if (!corner) return start(pan, true);
      return start({ kind: 'areaVertex', id: areaId, index, point: corner }, false);
    }
    if (name === 'opening') {
      dispatch({ type: 'select', selection: { kind: 'opening', id } });
      return start({ kind: 'opening', id, point: raw }, false);
    }
    if (name === 'device') {
      dispatch({ type: 'select', selection: { kind: 'device', id } });
      // Door sensors stay on their door: select only.
      const isDoor = doc(state).plan.devices.find((d) => d.id === id)?.kind === 'door';
      return start(isDoor ? { kind: 'none' } : { kind: 'device', id, point: raw }, false);
    }
    if (name === 'stair') {
      dispatch({ type: 'select', selection: { kind: 'stair', id } });
      return start({ kind: 'stair', id, start: raw, delta: { x: 0, y: 0 } }, false);
    }
    if (name === 'wall') {
      dispatch({ type: 'select', selection: { kind: 'wall', id } });
      return start({ kind: 'none' }, false);
    }
    // Empty canvas: drag pans, click selects the room under the pointer.
    return start(pan, true);
  }

  function onMouseMove(e: Konva.KonvaEventObject<MouseEvent>) {
    const screen = stageRef.current?.getPointerPosition();
    if (!screen) return;
    const raw = toPlan(view, screen);
    const input = { point: raw, toleranceM: SNAP_PX / view.zoom, noSnap: e.evt.altKey };
    setCursor({ raw, snap: snapFor(state, input) });
  }

  function onWheel(e: Konva.KonvaEventObject<WheelEvent>) {
    e.evt.preventDefault();
    const screen = stageRef.current?.getPointerPosition();
    if (!screen) return;
    const factor = Math.exp(-e.evt.deltaY * (e.evt.ctrlKey ? 0.01 : 0.0015));
    setView((v) => zoomAt(v, screen, factor));
  }

  // What to draw: the committed plan with the active drag applied (no splitting in preview).
  const d = doc(state);
  const drag = press?.moved ? press.drag : null;
  let shown: PlanDoc = d.plan;
  if (drag?.kind === 'vertex') shown = syncDevices(moveVertex(shown, drag.from, drag.to));
  // Door sensors follow their opening during the drag, as they will on drop.
  if (drag?.kind === 'opening') shown = syncDevices(moveOpening(shown, drag.id, drag.point));
  if (drag?.kind === 'device') shown = moveDevice(shown, drag.id, drag.point);
  if (drag?.kind === 'stair') shown = moveStair(shown, drag.id, drag.delta);
  if (drag?.kind === 'areaVertex') shown = moveAreaVertex(shown, drag.id, drag.index, drag.point);
  const offset = drag?.kind === 'underlay' ? sub(d.offset, drag.delta) : d.offset;

  const cursorStyle =
    press?.drag.kind === 'pan' && press.moved
      ? 'grabbing'
      : panKey
        ? 'grab'
        : state.tool === 'select'
          ? 'default'
          : state.tool === 'align'
            ? 'move'
            : 'crosshair';

  return {
    /** Hover position and snap (hidden while a button is down). */
    cursor: press ? null : cursor,
    rawCursor: cursor?.raw ?? null,
    shown,
    offset,
    cursorStyle,
    handlers: {
      onMouseDown,
      onMouseMove,
      onMouseLeave: () => setCursor(null),
      onWheel,
      onContextMenu: (e: Konva.KonvaEventObject<PointerEvent>) => e.evt.preventDefault(),
    },
  };
}
