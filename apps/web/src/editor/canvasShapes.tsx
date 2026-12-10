/** Konva shapes for plan items. Each takes a plan->screen mapping and draws in screen pixels. */
import type { Device, Floor, Opening, Point, Room, Stair, Wall } from '@floorplan/plan-schema';
import { Arrow, Circle, Group, Image as KImage, Line, Rect, Text } from 'react-konva';
import { areaKindText } from './areas';
import type { CanvasColors } from './colors';
import { add, centroid, signedArea } from './geom';
import { openingGlyph } from './glyphs';
import { stairLines } from './stairs';
import { flat, toPlan, toScreen, type ToScreen, type View } from './view';
import { wallLength } from './walls';

const flatS = (S: ToScreen, pts: readonly Point[]) => flat(pts.map(S));

/**
 * Drafting grid in plan space: a line every metre, a stronger one every 5 m. It moves with pan
 * and zoom, so it doubles as a scale reference. Thinned out when zoomed far out.
 */
export function DraftingGrid(props: {
  view: View;
  width: number;
  height: number;
  C: CanvasColors;
}) {
  const { view, width, height, C } = props;
  const step = view.zoom >= 12 ? 1 : 5;
  const tl = toPlan(view, { x: 0, y: 0 });
  const br = toPlan(view, { x: width, y: height });
  const lines: { pts: number[]; major: boolean }[] = [];
  for (let x = Math.ceil(tl.x / step) * step; x <= br.x; x += step) {
    const sx = toScreen(view, { x, y: 0 }).x;
    lines.push({ pts: [sx, 0, sx, height], major: Math.round(x) % 5 === 0 });
  }
  for (let y = Math.ceil(br.y / step) * step; y <= tl.y; y += step) {
    const sy = toScreen(view, { x: 0, y }).y;
    lines.push({ pts: [0, sy, width, sy], major: Math.round(y) % 5 === 0 });
  }
  return (
    <Group listening={false}>
      {lines.map((l, i) => (
        <Line key={i} points={l.pts} stroke={l.major ? C.gridMajor : C.grid} strokeWidth={1} />
      ))}
    </Group>
  );
}

export function PlanImage(props: {
  image: HTMLImageElement;
  mPerPx: number;
  S: ToScreen;
  zoom: number;
  opacity: number;
}) {
  const { image, mPerPx, S, zoom, opacity } = props;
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
      opacity={opacity}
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
  C: CanvasColors;
}) {
  const { floor, shift, S, zoom, strong, C } = props;
  const U = (p: Point) => S(add(p, shift));
  return (
    <Group opacity={strong ? 1 : 0.6}>
      {floor.plan.walls.map((w) => (
        <Line
          key={w.id}
          points={flat([U(w.a), U(w.b)])}
          stroke={C.underlay}
          strokeWidth={Math.max(1.5, w.thicknessM * zoom)}
          lineCap="square"
          dash={strong ? undefined : [8, 4]}
        />
      ))}
    </Group>
  );
}

/** Room fill. Loose rooms (walls no longer enclose them) get a warning wash and dashed edge. */
export function RoomFill(props: {
  room: Room;
  S: ToScreen;
  selected: boolean;
  loose: boolean;
  C: CanvasColors;
}) {
  const { room, S, selected, loose, C } = props;
  if (room.openKind) {
    const k = C.area[room.openKind];
    return (
      <Line
        points={flatS(S, room.polygon)}
        closed
        fill={k.fill}
        stroke={selected ? C.selection : k.stroke}
        strokeWidth={selected ? 2 : 1.25}
        dash={room.openKind === 'porch' && room.covered ? undefined : [2, 3]}
        listening={false}
      />
    );
  }
  return (
    <Line
      points={flatS(S, room.polygon)}
      closed
      fill={loose ? C.looseWash : selected ? C.selectionWash : C.roomFill}
      stroke={loose ? C.loose : selected ? C.selection : undefined}
      strokeWidth={loose || selected ? 1.5 : 0}
      dash={loose ? [6, 4] : undefined}
      listening={false}
    />
  );
}

export function RoomLabel(props: { room: Room; S: ToScreen; loose: boolean; C: CanvasColors }) {
  const { room, S, loose, C } = props;
  const c = S(centroid(room.polygon));
  const area = Math.abs(signedArea(room.polygon));
  // Open areas carry a longer second line ("Covered porch, 12.5 m²").
  const w = room.openKind ? 156 : 112;
  return (
    <Group listening={false}>
      <Rect
        x={c.x - w / 2}
        y={c.y - 19}
        width={w}
        height={38}
        cornerRadius={4}
        fill={C.sheet}
        opacity={0.9}
      />
      <Text
        text={room.label || 'Unnamed room'}
        x={c.x - w / 2 + 2}
        y={c.y - 15}
        width={w - 4}
        align="center"
        fontFamily={C.font}
        fontSize={13}
        fontStyle="600"
        fill={room.label ? C.roomLabel : C.roomArea}
        wrap="none"
        ellipsis
      />
      <Text
        text={
          room.openKind
            ? `${areaKindText(room)}, ${area.toFixed(1)} m²`
            : loose
              ? 'Walls open'
              : `${area.toFixed(1)} m²`
        }
        x={c.x - w / 2 + 2}
        y={c.y + 3}
        width={w - 4}
        align="center"
        fontFamily={C.font}
        fontSize={11}
        fill={room.openKind ? C.area[room.openKind].stroke : loose ? C.loose : C.roomArea}
      />
    </Group>
  );
}

export function StairShape(props: {
  stair: Stair;
  S: ToScreen;
  selected: boolean;
  C: CanvasColors;
}) {
  const { stair, S, selected, C } = props;
  const lines = stairLines(stair.polygon, stair.treads);
  const c = S(centroid(stair.polygon));
  const line = selected ? C.selection : C.stairLine;
  return (
    <Group>
      <Line
        name="stair"
        id={stair.id}
        points={flatS(S, stair.polygon)}
        closed
        fill={selected ? C.selectionWash : C.stairFill}
        stroke={line}
        strokeWidth={selected ? 2 : 1.25}
      />
      {lines.treads.map((l, i) => (
        <Line key={i} points={flatS(S, l)} stroke={line} strokeWidth={0.75} listening={false} />
      ))}
      <Arrow
        points={flatS(S, lines.arrow)}
        stroke={line}
        fill={line}
        strokeWidth={1.25}
        pointerLength={8}
        pointerWidth={7}
        listening={false}
      />
      <Rect
        x={c.x - 20}
        y={c.y - 9}
        width={40}
        height={18}
        cornerRadius={3}
        fill={C.sheet}
        listening={false}
      />
      <Text
        text={stair.direction === 'up' ? 'Up' : 'Down'}
        x={c.x - 20}
        y={c.y - 6}
        width={40}
        align="center"
        fontFamily={C.font}
        fontSize={11}
        fontStyle="600"
        fill={line}
        listening={false}
      />
    </Group>
  );
}

export function WallShape(props: {
  wall: Wall;
  S: ToScreen;
  zoom: number;
  selected: boolean;
  C: CanvasColors;
  /** Draw in the AI colour (draft under review). */
  ai?: boolean;
}) {
  const { wall, S, zoom, selected, C, ai } = props;
  return (
    <Line
      name="wall"
      id={wall.id}
      points={flatS(S, [wall.a, wall.b])}
      stroke={selected ? C.selection : ai ? C.ai : wall.exterior ? C.wallExterior : C.wall}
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
  C: CanvasColors;
}) {
  const { opening: o, wall: w, S, zoom, selected, C } = props;
  if (wallLength(w) === 0) return null;
  const g = openingGlyph(o, w);
  const wallPx = Math.max(2, w.thicknessM * zoom);
  return (
    <Group>
      <Line points={flatS(S, g.gap)} stroke={C.sheet} strokeWidth={wallPx + 2} listening={false} />
      {selected && (
        <Line
          points={flatS(S, g.gap)}
          stroke={C.selectionWash}
          strokeWidth={wallPx + 8}
          listening={false}
        />
      )}
      {g.lines.map((l, i) => (
        <Line
          key={`l${i}`}
          points={flatS(S, l)}
          stroke={selected ? C.selection : C.opening}
          strokeWidth={1.5}
          listening={false}
        />
      ))}
      {g.thin.map((l, i) => (
        <Line
          key={`t${i}`}
          points={flatS(S, l)}
          stroke={selected ? C.selection : C.openingThin}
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
export function VertexHandle(props: { p: Point; S: ToScreen; selected: boolean; C: CanvasColors }) {
  const { p, S, selected, C } = props;
  const s = S(p);
  return (
    <Circle
      name="vertex"
      id={`${p.x},${p.y}`}
      x={s.x}
      y={s.y}
      radius={selected ? 5.5 : 4}
      fill={selected ? C.selection : C.handle}
      stroke={selected ? C.handle : C.handleStroke}
      strokeWidth={selected ? 2 : 1.25}
      hitStrokeWidth={10}
    />
  );
}

/** Corner handle of the selected open area: a square, so it reads apart from wall junctions. */
export function AreaCornerHandle(props: {
  areaId: string;
  index: number;
  p: Point;
  S: ToScreen;
  C: CanvasColors;
}) {
  const { areaId, index, p, S, C } = props;
  const s = S(p);
  return (
    <Rect
      name="areaVertex"
      id={`${areaId}|${index}`}
      x={s.x - 5}
      y={s.y - 5}
      width={10}
      height={10}
      fill={C.handle}
      stroke={C.selection}
      strokeWidth={2}
      hitStrokeWidth={10}
    />
  );
}

/**
 * Device marker, a fixed size on screen. The shape tells the kind (light: circle with rays,
 * door sensor: rounded badge on the door, cover: square, sensor: diamond); a linked device is
 * filled, an unlinked one hollow with a dashed outline, so state never relies on colour alone.
 */
export function DeviceShape(props: {
  device: Device;
  at: Point;
  /** The wall a wall-mounted device hangs on: its marker turns to lie along the wall. */
  wall?: Pick<Wall, 'a' | 'b'>;
  S: ToScreen;
  selected: boolean;
  C: CanvasColors;
}) {
  const { device: d, at, wall, S, selected, C } = props;
  const p = S(at);
  let rotation = 0;
  if (wall) {
    const a = S(wall.a);
    const b = S(wall.b);
    rotation = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    // Keep markers upright-ish: a wall drawn right-to-left gives the same angle as left-to-right.
    if (rotation > 90) rotation -= 180;
    if (rotation <= -90) rotation += 180;
  }
  const linked = d.entityId !== null;
  const ink = selected ? C.selection : linked ? C.deviceLinked : C.deviceUnlinked;
  const body = {
    fill: linked ? ink : C.sheet,
    stroke: linked ? C.sheet : ink,
    strokeWidth: linked ? 1.5 : 1.75,
    dash: linked ? undefined : [3, 2],
    listening: false,
  };
  const r = 6;
  let shape;
  const rays = (inner: number, outer: number, n: number, turn = 0) =>
    Array.from({ length: n }, (_, i) => {
      const a = turn + (i * 2 * Math.PI) / n;
      return (
        <Line
          key={i}
          points={[
            p.x + Math.cos(a) * inner,
            p.y + Math.sin(a) * inner,
            p.x + Math.cos(a) * outer,
            p.y + Math.sin(a) * outer,
          ]}
          stroke={ink}
          strokeWidth={1.5}
          lineCap="round"
          listening={false}
        />
      );
    });
  switch (d.kind) {
    case 'light':
      if (d.variant === 'tube') {
        shape = (
          <Rect x={p.x - 11} y={p.y - 3.5} width={22} height={7} cornerRadius={3.5} {...body} />
        );
        break;
      }
      shape = (
        <>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
            const a = (i * Math.PI) / 4;
            return (
              <Line
                key={i}
                points={[
                  p.x + Math.cos(a) * (r + 2.5),
                  p.y + Math.sin(a) * (r + 2.5),
                  p.x + Math.cos(a) * (r + 5.5),
                  p.y + Math.sin(a) * (r + 5.5),
                ]}
                stroke={ink}
                strokeWidth={1.5}
                lineCap="round"
                listening={false}
              />
            );
          })}
          <Circle x={p.x} y={p.y} radius={r} {...body} />
        </>
      );
      break;
    case 'fan':
      shape = (
        <>
          {rays(r - 1, r + 6, 4, Math.PI / 4)}
          <Circle x={p.x} y={p.y} radius={r - 1.5} {...body} />
        </>
      );
      break;
    case 'ac':
      shape = <Rect x={p.x - 10} y={p.y - 4.5} width={20} height={9} cornerRadius={2} {...body} />;
      break;
    case 'tv':
      shape = (
        <>
          <Line
            points={[p.x - 4, p.y + 8.5, p.x + 4, p.y + 8.5]}
            stroke={ink}
            strokeWidth={1.5}
            lineCap="round"
            listening={false}
          />
          <Rect x={p.x - 9} y={p.y - 6} width={18} height={12} cornerRadius={1.5} {...body} />
        </>
      );
      break;
    case 'switch':
      shape = <Rect x={p.x - 4.5} y={p.y - 6} width={9} height={12} cornerRadius={2} {...body} />;
      break;
    case 'door':
      shape = <Rect x={p.x - 9} y={p.y - 6} width={18} height={12} cornerRadius={6} {...body} />;
      break;
    case 'cover':
      shape = <Rect x={p.x - r} y={p.y - r} width={2 * r} height={2 * r} {...body} />;
      break;
    case 'sensor':
      shape = (
        <Line
          points={[p.x, p.y - r - 1.5, p.x + r + 1.5, p.y, p.x, p.y + r + 1.5, p.x - r - 1.5, p.y]}
          closed
          {...body}
        />
      );
      break;
  }
  return (
    <Group>
      {selected && <Circle x={p.x} y={p.y} radius={15} fill={C.selectionWash} listening={false} />}
      {rotation ? (
        <Group x={p.x} y={p.y} offsetX={p.x} offsetY={p.y} rotation={rotation}>
          {shape}
        </Group>
      ) : (
        shape
      )}
      {/* Hit target for selecting and dragging. */}
      <Circle name="device" id={d.id} x={p.x} y={p.y} radius={12} fill="transparent" />
    </Group>
  );
}
