/**
 * Open areas: a garden, an open space or a porch, drawn by clicking corners. They are rooms with
 * an `openKind` (plan-schema), so devices and Home Assistant areas work as in walled rooms, but no
 * walls are built and wall edits never re-detect or reshape them.
 */
import {
  COVERABLE_AREA_KINDS,
  isOpenArea,
  type OpenAreaKind,
  type PlanDoc,
  type Point,
  type Room,
} from '@floorplan/plan-schema';
import { round, signedArea } from './geom';
import { withRooms } from './roomLabels';
import { normalisePolygon } from './stairs';
import type { NewId } from './walls';

export const AREA_KINDS: readonly OpenAreaKind[] = ['garden', 'open_space', 'porch'];

export const AREA_LABEL: Record<OpenAreaKind, string> = {
  garden: 'Garden',
  open_space: 'Open space',
  porch: 'Porch',
};

/** Smallest open area, m². Anything smaller is a misclick. */
export const MIN_AREA_M2 = 0.25;

export { isOpenArea };

/** True for a name `nextAreaLabel` hands out for `kind`: "Porch", "Porch 2"... */
export function isDefaultAreaLabel(label: string, kind: OpenAreaKind): boolean {
  const base = AREA_LABEL[kind];
  return label === base || new RegExp(`^${base} \\d+$`).test(label);
}

/**
 * True when no two edges that do not share a corner cross or touch (a simple polygon). A
 * self-crossing outline would be measured and built wrong.
 */
export function isSimplePolygon(poly: readonly Point[]): boolean {
  const n = poly.length;
  const orient = (a: Point, b: Point, c: Point) =>
    Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  const onSeg = (a: Point, b: Point, p: Point) =>
    Math.min(a.x, b.x) <= p.x &&
    p.x <= Math.max(a.x, b.x) &&
    Math.min(a.y, b.y) <= p.y &&
    p.y <= Math.max(a.y, b.y);
  const cross = (a: Point, b: Point, c: Point, d: Point) => {
    const [o1, o2, o3, o4] = [orient(a, b, c), orient(a, b, d), orient(c, d, a), orient(c, d, b)];
    if (o1 !== o2 && o3 !== o4) return true;
    return (
      (o1 === 0 && onSeg(a, b, c)) ||
      (o2 === 0 && onSeg(a, b, d)) ||
      (o3 === 0 && onSeg(c, d, a)) ||
      (o4 === 0 && onSeg(c, d, b))
    );
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue; // neighbours share a corner
      if (cross(poly[i]!, poly[(i + 1) % n]!, poly[j]!, poly[(j + 1) % n]!)) return false;
    }
  }
  return true;
}

/** "Garden", else "Garden 2", "Garden 3"... so each area has its own name in Home Assistant. */
export function nextAreaLabel(rooms: readonly Room[], kind: OpenAreaKind): string {
  const base = AREA_LABEL[kind];
  const used = new Set(rooms.map((r) => r.label));
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** A new open area from clicked corners, or null when it is too small or crosses itself. */
export function makeArea(
  poly: readonly Point[],
  kind: OpenAreaKind,
  id: string,
  rooms: readonly Room[],
): Room | null {
  const polygon = normalisePolygon(poly);
  if (polygon.length < 3 || Math.abs(signedArea(polygon)) < MIN_AREA_M2) return null;
  if (!isSimplePolygon(polygon)) return null;
  return {
    id,
    label: nextAreaLabel(rooms, kind),
    polygon,
    openKind: kind,
    ...(COVERABLE_AREA_KINDS.has(kind) ? { covered: false } : {}),
  };
}

export function addArea(plan: PlanDoc, area: Room): PlanDoc {
  return { ...plan, rooms: [...plan.rooms, area] };
}

const patchRoom = (plan: PlanDoc, id: string, f: (r: Room) => Room): PlanDoc => {
  let changed = false;
  const rooms = plan.rooms.map((r) => {
    if (r.id !== id) return r;
    const next = f(r);
    if (next !== r) changed = true;
    return next;
  });
  return changed ? { ...plan, rooms } : plan;
};

/**
 * Sets the kind of an open area, or turns a room into one (an AI room whose walls are open).
 * A porch keeps or gets `covered`; other kinds drop it. The label stays unless it is empty or
 * a name the old kind handed out ("Porch 2" becoming a garden is renamed "Garden"; "Porch East"
 * stays).
 */
export function setAreaKind(plan: PlanDoc, id: string, kind: OpenAreaKind): PlanDoc {
  return patchRoom(plan, id, (r) => {
    if (r.openKind === kind) return r;
    const { covered, ...rest } = r;
    const defaultLabel = r.openKind && isDefaultAreaLabel(r.label, r.openKind);
    const others = plan.rooms.filter((o) => o.id !== id);
    return {
      ...rest,
      label: !r.label.trim() || defaultLabel ? nextAreaLabel(others, kind) : r.label,
      openKind: kind,
      ...(COVERABLE_AREA_KINDS.has(kind) ? { covered: covered ?? false } : {}),
    };
  });
}

export function setAreaCovered(plan: PlanDoc, id: string, covered: boolean): PlanDoc {
  return patchRoom(plan, id, (r) =>
    r.openKind && COVERABLE_AREA_KINDS.has(r.openKind) && r.covered !== covered
      ? { ...r, covered }
      : r,
  );
}

/**
 * Moves one corner of an open area. Refused (plan unchanged) if the area would get too small or
 * its outline would cross itself.
 */
export function moveAreaVertex(plan: PlanDoc, id: string, index: number, to: Point): PlanDoc {
  return patchRoom(plan, id, (r) => {
    const old = r.polygon[index];
    if (!isOpenArea(r) || !old) return r;
    const p = { x: round(to.x), y: round(to.y) };
    if (p.x === old.x && p.y === old.y) return r;
    const polygon = r.polygon.map((q, i) => (i === index ? p : q));
    if (Math.abs(signedArea(polygon)) < MIN_AREA_M2 || !isSimplePolygon(polygon)) return r;
    return { ...r, polygon };
  });
}

/** Removes an open area. Its devices move to the room or area around them, else the nearest. */
export function deleteArea(plan: PlanDoc, id: string, newId: NewId): PlanDoc {
  const area = plan.rooms.find((r) => r.id === id);
  if (!area || !isOpenArea(area)) return plan;
  return withRooms({ ...plan, rooms: plan.rooms.filter((r) => r.id !== id) }, newId);
}

/** "Garden", "Open space", "Covered porch"... for labels on the plan and in panels. */
export function areaKindText(r: Pick<Room, 'openKind' | 'covered'>): string {
  if (!r.openKind) return 'Room';
  return r.openKind === 'porch' && r.covered ? 'Covered porch' : AREA_LABEL[r.openKind];
}
