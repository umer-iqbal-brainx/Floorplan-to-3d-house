/** Konva shapes for plan items. Each takes a plan->screen mapping and draws in screen pixels. */
import type { Floor, Opening, Point, Room, Stair, Wall } from '@floorplan/plan-schema';
import { Arrow, Circle, Group, Image as KImage, Line, Rect, Text } from 'react-konva';
import { EDITOR_COLORS as C } from './colors';
import { add, centroid, signedArea } from './geom';
import { openingGlyph } from './glyphs';
import { stairLines } from './stairs';
import { flat, type ToScreen } from './view';
import { wallLength } from './walls';

const flatS = (S: ToScreen, pts: readonly Point[]) => flat(pts.map(S));

export function PlanImage(props: {
  image: HTMLImageElement;
  mPerPx: number;
  S: ToScreen;
  zoom: number;
}) {
  const { image, mPerPx, S, zoom } = props;
  const w = image.naturalWidth * mPerPx;
  const h = image.naturalHeight * mPerPx;
  const topLeft = S({ x: 0, y: h });
  return (
    <KImage
      image={image}
      x={topLeft.x}
      y={topLeft.y}
      width={w * zoom}
      height={h * zoom}
      opacity={0.75}
    />
  );
}

/** The floor below, faded, shifted into this floor's plan coordinates. */
export function Underlay(props: {
  floor: Floor;
  shift: Point;
  S: ToScreen;
  zoom: number;
  strong: boolean;
}) {
  const { floor, shift, S, zoom, strong } = props;
  const U = (p: Point) => S(add(p, shift));
  return (
    <Group opacity={strong ? 0.6 : 0.3}>
      {floor.plan.rooms.map((r) => (
        <Line key={r.id} points={flat(r.polygon.map(U))} closed fill={C.underlay} opacity={0.08} />
      ))}
      {floor.plan.walls.map((w) => (
        <Line
          key={w.id}
          points={flat([U(w.a), U(w.b)])}
          stroke={C.underlay}
          strokeWidth={Math.max(1.5, w.thicknessM * zoom)}
          lineCap="square"
        />
      ))}
    </Group>
  );
}

/** Room fill. Loose rooms (walls no longer enclose them) get a dashed outline. */
export function RoomFill({
  room,
  S,
  selected,
  loose,
}: {
  room: Room;
  S: ToScreen;
  selected: boolean;
  loose: boolean;
}) {
  return (
    <Line
      points={flatS(S, room.polygon)}
      closed
      fill={selected ? C.roomFillSelected : C.roomFill}
      stroke={loose ? C.selected : undefined}
      strokeWidth={loose ? 1 : 0}
      dash={loose ? [4, 4] : undefined}
      listening={false}
    />
  );
}

export function RoomLabel({ room, S, loose }: { room: Room; S: ToScreen; loose: boolean }) {
  const c = S(centroid(room.polygon));
  const area = Math.abs(signedArea(room.polygon));
  return (
    <Group listening={false}>
      <Rect
        x={c.x - 52}
        y={c.y - 17}
        width={104}
        height={34}
        cornerRadius={4}
        fill={C.paper}
        opacity={0.85}
      />
      <Text
        text={room.label || 'Unnamed'}
        x={c.x - 50}
        y={c.y - 14}
        width={100}
        align="center"
        fontSize={13}
        fontStyle="bold"
        fill={room.label ? C.roomLabel : C.openingThin}
        wrap="none"
        ellipsis
      />
      <Text
        text={loose ? 'walls open' : `${area.toFixed(1)} m²`}
        x={c.x - 50}
        y={c.y + 2}
        width={100}
        align="center"
        fontSize={11}
        fill={loose ? C.selected : C.roomLabel}
      />
    </Group>
  );
}

export function StairShape({
  stair,
  S,
  selected,
}: {
  stair: Stair;
  S: ToScreen;
  selected: boolean;
}) {
  const lines = stairLines(stair.polygon, stair.treads);
  const c = S(centroid(stair.polygon));
  return (
    <Group>
      <Line
        name="stair"
        id={stair.id}
        points={flatS(S, stair.polygon)}
        closed
        fill={C.stairFill}
        stroke={selected ? C.selected : C.stairLine}
        strokeWidth={selected ? 2.5 : 1.5}
      />
      {lines.treads.map((l, i) => (
        <Line
          key={i}
          points={flatS(S, l)}
          stroke={C.stairLine}
          strokeWidth={0.75}
          listening={false}
        />
      ))}
      <Arrow
        points={flatS(S, lines.arrow)}
        stroke={C.stairLine}
        fill={C.stairLine}
        strokeWidth={1.25}
        pointerLength={8}
        pointerWidth={8}
        listening={false}
      />
      <Text
        text={stair.direction === 'up' ? 'UP' : 'DOWN'}
        x={c.x - 20}
        y={c.y - 6}
        width={40}
        align="center"
        fontSize={11}
        fontStyle="bold"
        fill={C.stairLine}
        listening={false}
      />
    </Group>
  );
}

export function WallShape({
  wall,
  S,
  zoom,
  selected,
}: {
  wall: Wall;
  S: ToScreen;
  zoom: number;
  selected: boolean;
}) {
  return (
    <Line
      name="wall"
      id={wall.id}
      points={flatS(S, [wall.a, wall.b])}
      stroke={selected ? C.selected : wall.exterior ? C.wallExterior : C.wallInterior}
      strokeWidth={Math.max(2, wall.thicknessM * zoom)}
      hitStrokeWidth={Math.max(12, wall.thicknessM * zoom)}
      lineCap="square"
    />
  );
}

export function OpeningShape(props: {
  opening: Opening;
  wall: Wall;
  S: ToScreen;
  zoom: number;
  selected: boolean;
}) {
  const { opening: o, wall: w, S, zoom, selected } = props;
  if (wallLength(w) === 0) return null;
  const g = openingGlyph(o, w);
  const wallPx = Math.max(2, w.thicknessM * zoom);
  return (
    <Group>
      <Line points={flatS(S, g.gap)} stroke={C.paper} strokeWidth={wallPx + 2} listening={false} />
      {g.lines.map((l, i) => (
        <Line
          key={`l${i}`}
          points={flatS(S, l)}
          stroke={selected ? C.selected : C.opening}
          strokeWidth={1.5}
          listening={false}
        />
      ))}
      {g.thin.map((l, i) => (
        <Line
          key={`t${i}`}
          points={flatS(S, l)}
          stroke={selected ? C.selected : C.openingThin}
          strokeWidth={1}
          dash={o.kind === 'garage_door' ? [6, 4] : undefined}
          listening={false}
        />
      ))}
      {/* Invisible hit target along the gap, for selecting and dragging. */}
      <Line
        name="opening"
        id={o.id}
        points={flatS(S, g.gap)}
        stroke="transparent"
        strokeWidth={wallPx}
        hitStrokeWidth={Math.max(14, wallPx + 6)}
      />
    </Group>
  );
}

/** Junction handle; its id encodes the point so the pointer hook can find it. */
export function VertexHandle({ p, S, selected }: { p: Point; S: ToScreen; selected: boolean }) {
  const s = S(p);
  return (
    <Circle
      name="vertex"
      id={`${p.x},${p.y}`}
      x={s.x}
      y={s.y}
      radius={selected ? 6 : 4.5}
      fill={selected ? C.selected : C.handle}
      stroke={C.handleStroke}
      strokeWidth={1}
      hitStrokeWidth={10}
    />
  );
}
