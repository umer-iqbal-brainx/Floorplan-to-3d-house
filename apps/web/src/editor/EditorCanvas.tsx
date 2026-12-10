/** The drawing surface: composes the plan shapes; pointer handling lives in useCanvasPointer. */
import type { Floor, Point } from '@floorplan/plan-schema';
import type Konva from 'konva';
import { useMemo, useRef, useState } from 'react';
import { Layer, Rect, Stage } from 'react-konva';
import { Drafts } from './canvasDrafts';
import {
  AreaCornerHandle,
  DeviceShape,
  DraftingGrid,
  OpeningShape,
  PlanImage,
  RoomFill,
  RoomLabel,
  StairShape,
  Underlay,
  VertexHandle,
  WallShape,
} from './canvasShapes';
import { readCanvasColors } from './colors';
import { deviceAnchor } from './devices';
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
  /** Draw `source: 'ai'` walls in the AI colour (AI draft under review). */
  highlightAi?: boolean;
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
  // Design tokens are read once; the theme is light only and does not change at runtime.
  const [C] = useState(readCanvasColors);
  const S = (p: Point) => toScreen(view, p);
  const zoom = view.zoom;

  const loose = useMemo(() => looseRoomIds(shown), [shown]);
  const walls = new Map(shown.walls.map((w) => [w.id, w]));
  const vertices = new Map<string, Point>();
  for (const w of shown.walls) for (const p of [w.a, w.b]) vertices.set(`${p.x},${p.y}`, p);

  const sel = state.selection;
  // Open areas lie under the rooms (a garden around the house), and their corners can be dragged
  // once the area is selected.
  const fills = [...shown.rooms].sort((a, b) => Number(!a.openKind) - Number(!b.openKind));
  const selectedArea =
    state.tool === 'select' && sel?.kind === 'room'
      ? shown.rooms.find((r) => r.id === sel.id && r.openKind)
      : undefined;
  const isSel = (kind: 'wall' | 'opening' | 'stair' | 'room' | 'device', id: string) =>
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
        <Rect width={width} height={height} fill={C.sheet} />
        <DraftingGrid view={view} width={width} height={height} C={C} />
        {image && (
          <PlanImage
            image={image}
            mPerPx={doc(state).mPerPx}
            S={S}
            zoom={zoom}
            opacity={C.imageOpacity}
          />
        )}
        {underlay && (
          <Underlay
            floor={underlay}
            shift={sub(underlay.offset, offset)}
            S={S}
            zoom={zoom}
            strong={state.tool === 'align'}
            C={C}
          />
        )}
      </Layer>
      <Layer>
        {fills.map((r) => (
          <RoomFill
            key={r.id}
            room={r}
            S={S}
            selected={isSel('room', r.id)}
            loose={loose.has(r.id)}
            C={C}
          />
        ))}
        {shown.stairs.map((s) => (
          <StairShape key={s.id} stair={s} S={S} selected={isSel('stair', s.id)} C={C} />
        ))}
        {shown.walls.map((w) => (
          <WallShape
            key={w.id}
            wall={w}
            S={S}
            zoom={zoom}
            selected={isSel('wall', w.id)}
            C={C}
            ai={props.highlightAi === true && w.source === 'ai'}
          />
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
              C={C}
            />
          ) : null;
        })}
        {shown.rooms.map((r) => (
          <RoomLabel key={r.id} room={r} S={S} loose={loose.has(r.id)} C={C} />
        ))}
        {shown.devices.map((d) => (
          <DeviceShape
            key={d.id}
            device={d}
            at={deviceAnchor(shown, d)}
            wall={d.wallId ? shown.walls.find((w) => w.id === d.wallId) : undefined}
            S={S}
            selected={isSel('device', d.id)}
            C={C}
          />
        ))}
        {state.tool === 'select' &&
          [...vertices].map(([key, p]) => (
            <VertexHandle
              key={key}
              p={p}
              S={S}
              selected={sel?.kind === 'vertex' && dist(sel.point, p) < 1e-9}
              C={C}
            />
          ))}
        {selectedArea?.polygon.map((p, i) => (
          <AreaCornerHandle key={i} areaId={selectedArea.id} index={i} p={p} S={S} C={C} />
        ))}
        <Drafts state={state} S={S} zoom={zoom} snap={cursor?.snap ?? null} raw={rawCursor} C={C} />
      </Layer>
    </Stage>
  );
}
