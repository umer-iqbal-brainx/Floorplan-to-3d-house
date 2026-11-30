/** The drawing surface: composes the plan shapes; pointer handling lives in useCanvasPointer. */
import type { Floor, Point } from '@floorplan/plan-schema';
import type Konva from 'konva';
import { useMemo, useRef } from 'react';
import { Layer, Rect, Stage } from 'react-konva';
import { Drafts } from './canvasDrafts';
import {
  OpeningShape,
  PlanImage,
  RoomFill,
  RoomLabel,
  StairShape,
  Underlay,
  VertexHandle,
  WallShape,
} from './canvasShapes';
import { EDITOR_COLORS as C } from './colors';
import { dist, sub } from './geom';
import { doc, type Action, type EditorState } from './model';
import { looseRoomIds } from './roomLabels';
import { useCanvasPointer } from './useCanvasPointer';
import { toScreen, type View } from './view';

export interface EditorCanvasProps {
  state: EditorState;
  dispatch(a: Action): void;
  view: View;
  setView(update: (v: View) => View): void;
  width: number;
  height: number;
  image: HTMLImageElement | null;
  underlay?: Floor;
  /** Space bar held: any drag pans. */
  panKey: boolean;
}

export function EditorCanvas(props: EditorCanvasProps) {
  const { state, dispatch, view, setView, width, height, image, underlay, panKey } = props;
  const stageRef = useRef<Konva.Stage>(null);
  const { shown, offset, cursor, rawCursor, cursorStyle, handlers } = useCanvasPointer({
    state,
    dispatch,
    view,
    setView,
    hasUnderlay: !!underlay,
    panKey,
    stageRef,
  });
  const S = (p: Point) => toScreen(view, p);
  const zoom = view.zoom;

  const loose = useMemo(() => looseRoomIds(shown), [shown]);
  const walls = new Map(shown.walls.map((w) => [w.id, w]));
  const vertices = new Map<string, Point>();
  for (const w of shown.walls) for (const p of [w.a, w.b]) vertices.set(`${p.x},${p.y}`, p);

  const sel = state.selection;
  const isSel = (kind: 'wall' | 'opening' | 'stair' | 'room', id: string) =>
    sel?.kind === kind && sel.id === id;

  return (
    <Stage
      ref={stageRef}
      width={width}
      height={height}
      style={{ cursor: cursorStyle }}
      {...handlers}
    >
      <Layer listening={false}>
        <Rect width={width} height={height} fill={C.paper} />
        {image && <PlanImage image={image} mPerPx={doc(state).mPerPx} S={S} zoom={zoom} />}
        {underlay && (
          <Underlay
            floor={underlay}
            shift={sub(underlay.offset, offset)}
            S={S}
            zoom={zoom}
            strong={state.tool === 'align'}
          />
        )}
      </Layer>
      <Layer>
        {shown.rooms.map((r) => (
          <RoomFill
            key={r.id}
            room={r}
            S={S}
            selected={isSel('room', r.id)}
            loose={loose.has(r.id)}
          />
        ))}
        {shown.stairs.map((s) => (
          <StairShape key={s.id} stair={s} S={S} selected={isSel('stair', s.id)} />
        ))}
        {shown.walls.map((w) => (
          <WallShape key={w.id} wall={w} S={S} zoom={zoom} selected={isSel('wall', w.id)} />
        ))}
        {shown.openings.map((o) => {
          const w = walls.get(o.wallId);
          return w ? (
            <OpeningShape
              key={o.id}
              opening={o}
              wall={w}
              S={S}
              zoom={zoom}
              selected={isSel('opening', o.id)}
            />
          ) : null;
        })}
        {shown.rooms.map((r) => (
          <RoomLabel key={r.id} room={r} S={S} loose={loose.has(r.id)} />
        ))}
        {state.tool === 'select' &&
          [...vertices].map(([key, p]) => (
            <VertexHandle
              key={key}
              p={p}
              S={S}
              selected={sel?.kind === 'vertex' && dist(sel.point, p) < 1e-9}
            />
          ))}
        <Drafts state={state} S={S} zoom={zoom} snap={cursor?.snap ?? null} raw={rawCursor} />
      </Layer>
    </Stage>
  );
}
