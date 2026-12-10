/**
 * In-progress drawing feedback: wall preview with a dimension tag, stair outlines, the scale
 * dimension line and the snap marker. Snap kinds use different shapes (not only colour):
 * square = corner, diamond = on a wall, circle = angle step.
 */
import type { Point } from '@floorplan/plan-schema';
import { Circle, Group, Label, Line, Rect, RegularPolygon, Tag, Text } from 'react-konva';
import type { CanvasColors } from './colors';
import { dist } from './geom';
import { doc, type EditorState } from './model';
import { spanPx } from './scale';
import type { SnapResult } from './snap';
import { rectPolygon } from './stairs';
import { flat, type ToScreen } from './view';

interface Props {
  state: EditorState;
  S: ToScreen;
  zoom: number;
  /** Hover snap (null while a button is down). */
  snap: SnapResult | null;
  /** Raw pointer position, plan metres. */
  raw: Point | null;
  C: CanvasColors;
}

/** Small measurement tag, like a dimension on a drawing. */
function DimensionTag({ at, text, C }: { at: Point; text: string; C: CanvasColors }) {
  return (
    <Label x={at.x} y={at.y}>
      <Tag fill={C.sheet} stroke={C.draft} strokeWidth={1} cornerRadius={3} />
      <Text
        text={text}
        padding={4}
        fontFamily={C.font}
        fontSize={12}
        fontStyle="600"
        fill={C.draft}
      />
    </Label>
  );
}

/** Dimension line between two screen points, with end ticks. */
function DimensionLine({ a, b, C }: { a: Point; b: Point; C: CanvasColors }) {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const nx = (-(b.y - a.y) / len) * 6;
  const ny = ((b.x - a.x) / len) * 6;
  return (
    <>
      <Line points={[a.x, a.y, b.x, b.y]} stroke={C.draft} strokeWidth={1.5} />
      {[a, b].map((p, i) => (
        <Line
          key={i}
          points={[p.x - nx, p.y - ny, p.x + nx, p.y + ny]}
          stroke={C.draft}
          strokeWidth={1.5}
        />
      ))}
    </>
  );
}

const SNAP_LABEL: Record<Exclude<SnapResult['kind'], 'none'>, string> = {
  endpoint: 'Corner',
  wall: 'On wall',
  'angle+wall': 'On wall',
  angle: 'Angle',
};

function SnapMarker({ snap, S, C }: { snap: SnapResult; S: ToScreen; C: CanvasColors }) {
  if (snap.kind === 'none') return null;
  const s = S(snap.point);
  const style = { stroke: C.draft, strokeWidth: 1.5, fill: C.sheet };
  const marker =
    snap.kind === 'endpoint' ? (
      <Rect {...style} x={s.x - 5} y={s.y - 5} width={10} height={10} />
    ) : snap.kind === 'angle' ? (
      <Circle {...style} x={s.x} y={s.y} radius={4} />
    ) : (
      <RegularPolygon {...style} x={s.x} y={s.y} sides={4} radius={7} />
    );
  return (
    <>
      {marker}
      <Text
        x={s.x + 10}
        y={s.y - 22}
        text={SNAP_LABEL[snap.kind]}
        fontFamily={C.font}
        fontSize={11}
        fill={C.draft}
      />
    </>
  );
}

export function Drafts({ state, S, zoom, snap, raw, C }: Props) {
  const flatS = (pts: readonly Point[]) => flat(pts.map(S));
  const end = snap?.point ?? raw;
  const anchor = state.wallAnchor;
  const [firstStair] = state.stairPoints;
  const scaleEnd =
    state.scalePoints.length === 1 && state.tool === 'scale' && raw ? raw : state.scalePoints[1];
  const scaleStart = state.scalePoints[0];
  return (
    <Group listening={false}>
      {state.tool === 'wall' && anchor && end && (
        <>
          <Line
            points={flatS([anchor, end])}
            stroke={C.draft}
            strokeWidth={Math.max(2, state.wallProps.thicknessM * zoom)}
            opacity={0.45}
            lineCap="square"
          />
          <DimensionTag
            at={{ x: S(end).x + 12, y: S(end).y + 12 }}
            text={`${dist(anchor, end).toFixed(2)} m`}
            C={C}
          />
        </>
      )}
      {state.tool === 'stair' && firstStair && end && (
        <Line points={flatS(rectPolygon(firstStair, end))} closed stroke={C.draft} dash={[6, 4]} />
      )}
      {state.tool === 'stairPoly' && state.stairPoints.length > 0 && (
        <Line
          points={flatS(end ? [...state.stairPoints, end] : state.stairPoints)}
          stroke={C.draft}
          dash={[6, 4]}
        />
      )}
      {state.tool === 'area' && state.areaPoints.length > 0 && (
        <>
          <Line
            points={flatS(end ? [...state.areaPoints, end] : state.areaPoints)}
            closed={state.areaPoints.length >= 2}
            fill={C.area[state.areaKind].fill}
            stroke={C.area[state.areaKind].stroke}
            strokeWidth={1.5}
            dash={[6, 4]}
          />
          {state.areaPoints.map((p, i) => (
            <Rect
              key={i}
              x={S(p).x - 3.5}
              y={S(p).y - 3.5}
              width={7}
              height={7}
              fill={C.sheet}
              stroke={C.area[state.areaKind].stroke}
              strokeWidth={1.5}
            />
          ))}
        </>
      )}
      {scaleStart && (
        <>
          {scaleEnd ? (
            <DimensionLine a={S(scaleStart)} b={S(scaleEnd)} C={C} />
          ) : (
            <Circle
              x={S(scaleStart).x}
              y={S(scaleStart).y}
              radius={4}
              stroke={C.draft}
              strokeWidth={1.5}
            />
          )}
          {scaleEnd && (
            <DimensionTag
              at={{
                x: (S(scaleStart).x + S(scaleEnd).x) / 2 + 8,
                y: (S(scaleStart).y + S(scaleEnd).y) / 2 + 8,
              }}
              text={`${spanPx(scaleStart, scaleEnd, doc(state).mPerPx).toFixed(0)} px`}
              C={C}
            />
          )}
        </>
      )}
      {snap && <SnapMarker snap={snap} S={S} C={C} />}
    </Group>
  );
}
