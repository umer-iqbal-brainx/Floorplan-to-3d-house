/** In-progress drawing feedback: wall preview, stair outlines, scale line and the snap marker. */
import type { Point } from '@floorplan/plan-schema';
import { Circle, Group, Line, Text } from 'react-konva';
import { EDITOR_COLORS as C } from './colors';
import { dist } from './geom';
import type { EditorState } from './model';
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
}

export function Drafts({ state, S, zoom, snap, raw }: Props) {
  const flatS = (pts: readonly Point[]) => flat(pts.map(S));
  const end = snap?.point ?? raw;
  const anchor = state.wallAnchor;
  const [firstStair] = state.stairPoints;
  return (
    <Group listening={false}>
      {state.tool === 'wall' && anchor && end && (
        <>
          <Line
            points={flatS([anchor, end])}
            stroke={C.draft}
            strokeWidth={Math.max(2, state.wallProps.thicknessM * zoom)}
            opacity={0.5}
            lineCap="square"
          />
          <Text
            text={`${dist(anchor, end).toFixed(2)} m`}
            x={S(end).x + 12}
            y={S(end).y + 12}
            fontSize={12}
            fill={C.draft}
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
      {state.scalePoints.length > 0 && (
        <>
          <Line
            points={flatS(
              state.scalePoints.length === 1 && state.tool === 'scale' && raw
                ? [state.scalePoints[0]!, raw]
                : state.scalePoints,
            )}
            stroke={C.scale}
            strokeWidth={2}
          />
          {state.scalePoints.map((p, i) => (
            <Circle key={i} x={S(p).x} y={S(p).y} radius={5} stroke={C.scale} strokeWidth={2} />
          ))}
        </>
      )}
      {snap && snap.kind !== 'none' && (
        <Circle
          x={S(snap.point).x}
          y={S(snap.point).y}
          radius={snap.kind === 'endpoint' ? 7 : 5}
          stroke={C.snap}
          strokeWidth={1.5}
        />
      )}
    </Group>
  );
}
