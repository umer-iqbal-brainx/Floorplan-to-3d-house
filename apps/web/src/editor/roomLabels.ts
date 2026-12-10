/**
 * Keep room ids and labels stable while walls change. Rooms are re-detected from the wall graph
 * on every edit; each new face takes over the old room it overlaps most (so devices keep their
 * roomId and the user's label survives).
 */
import { isOpenArea, type PlanDoc, type Point, type Room } from '@floorplan/plan-schema';
import { centroid, pointInPolygon, round, signedArea } from './geom';
import { findRoomPolygons } from './rooms';
import type { NewId } from './walls';

/** Rough overlap score: how many sample points of one polygon fall inside the other. */
function overlap(a: readonly Point[], b: readonly Point[]): number {
  let score = 0;
  const c = centroid(a);
  const samples = [c, ...a.map((p) => towards(p, c))];
  for (const s of samples) if (pointInPolygon(s, b)) score++;
  return score;
}

/** Points pulled from each vertex towards the centroid, so they sit inside convex corners. */
function towards(p: Point, c: Point): Point {
  return { x: p.x + (c.x - p.x) * 0.25, y: p.y + (c.y - p.y) * 0.25 };
}

export function reconcileRooms(
  oldRooms: readonly Room[],
  polygons: readonly Point[][],
  newId: NewId,
): Room[] {
  const taken = new Set<string>();
  // Biggest faces pick first, so a split room keeps its id on the larger part.
  const order = polygons
    .map((poly, i) => ({ poly, i, area: signedArea(poly) }))
    .sort((x, y) => y.area - x.area);
  const result: Room[] = new Array(polygons.length);
  const used = new Set(oldRooms.map((r) => r.label));
  let n = 1;
  const nextLabel = () => {
    while (used.has(`Room ${n}`)) n++;
    used.add(`Room ${n}`);
    return `Room ${n}`;
  };
  for (const { poly, i } of order) {
    let best: { room: Room; score: number } | null = null;
    for (const r of oldRooms) {
      if (taken.has(r.id)) continue;
      const score = overlap(poly, r.polygon) + overlap(r.polygon, poly);
      if (score > 0 && (!best || score > best.score)) best = { room: r, score };
    }
    const polygon = poly.map((p) => ({ x: round(p.x), y: round(p.y) }));
    if (best) {
      taken.add(best.room.id);
      result[i] = { ...best.room, polygon };
    } else {
      result[i] = { id: newId('room'), label: nextLabel(), polygon };
    }
  }
  return result;
}

/**
 * Re-detect rooms from the walls, without losing data when the walls are not (yet) closed:
 * - an old room that no new face takes over is kept as it was (a "loose" room) as long as it
 *   does not overlap a detected room. That covers AI rooms whose walls have a gap, and a room
 *   whose wall is being redrawn. Loose rooms are drawn dashed and can be deleted by hand.
 * - an old room that now lies inside a detected room (a divider was removed) is dropped, and its
 *   devices move to the room that contains them, or the nearest one.
 * - open areas are kept as they are, after the walled rooms.
 * Devices are never dropped while any room is left.
 */
export function withRooms(plan: PlanDoc, newId: NewId): PlanDoc {
  // Open areas (garden, open space, porch) are drawn by hand: walls never take them over.
  const open = plan.rooms.filter(isOpenArea);
  const walled = plan.rooms.filter((r) => !isOpenArea(r));
  const detected = reconcileRooms(walled, findRoomPolygons(plan.walls), newId);
  const taken = new Set(detected.map((r) => r.id));
  const loose = walled.filter(
    (r) => !taken.has(r.id) && !detected.some((d) => overlap(r.polygon, d.polygon) > 0),
  );
  const rooms = [...detected, ...loose, ...open];
  const ids = new Set(rooms.map((r) => r.id));
  const devices = plan.devices.flatMap((d) => {
    if (ids.has(d.roomId)) return [d];
    const home =
      rooms.find((r) => pointInPolygon(d.position, r.polygon)) ?? nearestRoom(rooms, d.position);
    return home ? [{ ...d, roomId: home.id }] : [];
  });
  return { ...plan, rooms, devices };
}

/** Room whose centroid is nearest to `p` (fallback owner of a point outside every room). */
export function nearestRoom(rooms: readonly Room[], p: Point): Room | undefined {
  let best: { r: Room; d: number } | undefined;
  for (const r of rooms) {
    const c = centroid(r.polygon);
    const d = Math.hypot(c.x - p.x, c.y - p.y);
    if (!best || d < best.d) best = { r, d };
  }
  return best?.r;
}

/**
 * Ids of rooms that are not faces of the current wall graph (kept from before, see withRooms).
 * Open areas are never loose: they have no walls by design.
 */
export function looseRoomIds(plan: PlanDoc): Set<string> {
  const faces = findRoomPolygons(plan.walls);
  return new Set(
    plan.rooms
      .filter((r) => !isOpenArea(r))
      .filter((r) => !faces.some((f) => overlap(f, r.polygon) > 0 && overlap(r.polygon, f) > 0))
      .map((r) => r.id),
  );
}

/** Remove loose rooms that no device needs. Detected rooms cannot be removed (walls make them). */
export function deleteLooseRoom(plan: PlanDoc, id: string): PlanDoc {
  if (!looseRoomIds(plan).has(id) || plan.devices.some((d) => d.roomId === id)) return plan;
  return { ...plan, rooms: plan.rooms.filter((r) => r.id !== id) };
}

export function renameRoom(plan: PlanDoc, id: string, label: string): PlanDoc {
  const room = plan.rooms.find((r) => r.id === id);
  if (!room || room.label === label) return plan;
  return { ...plan, rooms: plan.rooms.map((r) => (r.id === id ? { ...r, label } : r)) };
}
