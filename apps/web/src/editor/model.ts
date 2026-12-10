/**
 * Editor state machine. Pure: the React components only translate pointer and keyboard events
 * into these actions and draw the result. Every document change goes through `commit`, which
 * keeps openings inside their walls, re-detects rooms and records an undo step.
 */
import {
  DEVICE_MOUNTS,
  type DeviceKind,
  type DeviceMount,
  type LightVariant,
  type OpenAreaKind,
  type OpeningKind,
  type PlanDoc,
  type Point,
  type Stair,
} from '@floorplan/plan-schema';
import {
  addArea,
  deleteArea,
  isOpenArea,
  makeArea,
  moveAreaVertex,
  setAreaCovered,
  setAreaKind,
} from './areas';
import {
  deleteDevices,
  deviceNear,
  moveDevice,
  placeDevice,
  roomAt,
  setDeviceEntity,
  setDeviceEntities,
  moveDeviceEntity,
  setDeviceMount,
  setDeviceVariant,
  syncDevices,
} from './devices';
import { dist, round } from './geom';
import { canRedo, canUndo, initHistory, push, redo, undo, type History } from './history';
import {
  addOpening,
  deleteOpenings,
  flipHinge,
  flipSwing,
  makeOpening,
  moveOpening,
  patchOpening,
  type OpeningPatch,
} from './openings';
import { deleteLooseRoom, renameRoom, withRooms } from './roomLabels';
import { mPerPxFromPoints, rescalePlan, spanPx } from './scale';
import { snapPoint, type SnapResult } from './snap';
import {
  defaultTarget,
  deleteStairs,
  makeStair,
  moveStair,
  patchStair,
  rectPolygon,
  reverseStairRun,
  type FloorRef,
  type StairPatch,
} from './stairs';
import {
  addWall,
  clampAllOpenings,
  JOIN_EPS_M,
  deleteWalls,
  mergeCollinear,
  moveVertex,
  nearestWall,
  setWallProps,
  splitWall,
  wallsAt,
  type NewId,
  type WallProps,
} from './walls';

export interface EditorDoc {
  plan: PlanDoc;
  mPerPx: number;
  /** Alignment offset to floor 0, metres. World = plan + offset. */
  offset: Point;
}

export type Tool =
  | 'select'
  | 'wall'
  | 'door'
  | 'window'
  | 'stair'
  | 'stairPoly'
  | 'area'
  | 'device'
  | 'scale'
  | 'align';

export type Selection =
  | { kind: 'wall'; id: string }
  | { kind: 'opening'; id: string }
  | { kind: 'stair'; id: string }
  | { kind: 'room'; id: string }
  | { kind: 'device'; id: string }
  | { kind: 'vertex'; point: Point }
  | null;

export interface EditorState {
  history: History<EditorDoc>;
  tool: Tool;
  selection: Selection;
  /** Start of the next wall segment while drawing a chain. */
  wallAnchor: Point | null;
  /** First point of the current chain (clicking it again closes the chain). */
  chainStart: Point | null;
  /** Stair rectangle corner / polygon points in progress. */
  stairPoints: Point[];
  /** Open area corners in progress. */
  areaPoints: Point[];
  /** Kind of the next open area. */
  areaKind: OpenAreaKind;
  /** Scale tool: picked points (two, then the length prompt shows). */
  scalePoints: Point[];
  /** Kind placed by the door tool. */
  doorKind: OpeningKind;
  /** Kind placed by the device tool. */
  deviceKind: DeviceKind;
  /** Mount for new devices (reset to the kind's default when the kind changes). */
  deviceMount: DeviceMount | null;
  /** Fitting for new lights. */
  deviceVariant: LightVariant;
  /** Defaults for new walls. */
  wallProps: WallProps;
  /** Last validation message for the user (e.g. "click on a wall"). */
  message: string | null;
}

export interface Ctx {
  newId: NewId;
  floorId: string;
  floors: readonly FloorRef[];
}

export interface PointerInput {
  /** Raw pointer position in plan metres. */
  point: Point;
  /** Snap radius in metres. */
  toleranceM: number;
  /** Hold-to-disable-snap key is down. */
  noSnap: boolean;
}

export type Action =
  | { type: 'setTool'; tool: Tool }
  | { type: 'setDoorKind'; kind: OpeningKind }
  | { type: 'setAreaDefaults'; kind: OpenAreaKind }
  /** Kind of an open area, or turn a room whose walls are open into one. */
  | { type: 'setOpenKind'; id: string; kind: OpenAreaKind }
  | { type: 'setCovered'; id: string; covered: boolean }
  | { type: 'moveAreaVertex'; id: string; index: number; point: Point }
  | { type: 'setDeviceKind'; kind: DeviceKind }
  | { type: 'setDeviceDefaults'; mount?: DeviceMount; variant?: LightVariant }
  | { type: 'setDeviceMount'; id: string; mount: DeviceMount }
  | { type: 'setDeviceVariant'; id: string; variant: LightVariant }
  | { type: 'moveDevice'; id: string; point: Point }
  | { type: 'setDeviceEntity'; id: string; entityId: string | null }
  | { type: 'setDeviceEntities'; links: ReadonlyMap<string, string> }
  | { type: 'moveDeviceEntity'; id: string; entityId: string }
  | { type: 'setWallDefaults'; props: Partial<WallProps> }
  | { type: 'click'; input: PointerInput }
  | { type: 'finish' }
  | { type: 'cancel' }
  | { type: 'select'; selection: Selection }
  | { type: 'delete' }
  | { type: 'moveVertex'; from: Point; to: Point }
  | { type: 'moveOpening'; id: string; point: Point }
  | { type: 'patchOpening'; id: string; patch: OpeningPatch }
  | { type: 'flipHinge'; id: string }
  | { type: 'flipSwing'; id: string }
  | { type: 'patchWalls'; ids: string[]; props: Partial<WallProps> }
  | { type: 'splitWall'; id: string; t: number }
  | { type: 'mergeWall'; id: string }
  | { type: 'patchStair'; id: string; patch: StairPatch }
  | { type: 'moveStair'; id: string; delta: Point }
  | { type: 'reverseStair'; id: string }
  | { type: 'renameRoom'; id: string; label: string }
  | { type: 'setOffset'; offset: Point }
  | { type: 'applyScale'; lengthM: number }
  /** Replace the whole plan and scale in one undo step (AI draft, or putting the old plan back). */
  | { type: 'loadPlan'; plan: PlanDoc; mPerPx: number }
  | { type: 'undo' }
  | { type: 'redo' };

export function initState(doc: EditorDoc, ctx: Pick<Ctx, 'newId'>): EditorState {
  return {
    // Rooms are derived from walls, so bring them in line on load (keeps existing ids/labels).
    history: initHistory({ ...doc, plan: withRooms(doc.plan, ctx.newId) }),
    tool: 'select',
    selection: null,
    wallAnchor: null,
    chainStart: null,
    stairPoints: [],
    areaPoints: [],
    areaKind: 'garden',
    scalePoints: [],
    doorKind: 'door',
    deviceKind: 'light',
    deviceMount: DEVICE_MOUNTS.light[0] ?? null,
    deviceVariant: 'bulb',
    wallProps: { thicknessM: 0.15, exterior: false },
    message: null,
  };
}

export const doc = (s: EditorState): EditorDoc => s.history.present;
export const plan = (s: EditorState): PlanDoc => s.history.present.plan;

/** Snapped position for the active tool (used for both the live preview and the click). */
export function snapFor(s: EditorState, input: PointerInput): SnapResult {
  const anchor = s.tool === 'wall' ? s.wallAnchor : null;
  const snapsToWalls =
    s.tool === 'wall' || s.tool === 'stair' || s.tool === 'stairPoly' || s.tool === 'area';
  if (!snapsToWalls) return { point: input.point, kind: 'none' };
  return snapPoint(input.point, {
    walls: plan(s).walls,
    toleranceM: input.toleranceM,
    anchor,
    disabled: input.noSnap,
  });
}

/** Snap for dragging an open area corner: walls and wall corners, like drawing it. */
export function snapAreaDrag(s: EditorState, input: PointerInput): SnapResult {
  return snapPoint(input.point, {
    walls: plan(s).walls,
    toleranceM: input.toleranceM,
    disabled: input.noSnap,
  });
}

/** Snap for dragging the junction at `from`: ignores that junction and its own walls. */
export function snapVertexDrag(s: EditorState, from: Point, input: PointerInput): SnapResult {
  const attached = wallsAt(plan(s), from);
  return snapPoint(input.point, {
    walls: plan(s).walls,
    toleranceM: input.toleranceM,
    exclude: [from],
    excludeWalls: new Set(attached.map((w) => w.id)),
    disabled: input.noSnap,
  });
}

function commit(s: EditorState, ctx: Ctx, next: EditorDoc): EditorState {
  const prev = doc(s);
  // Skip edits that change nothing (no empty undo steps, no onChange).
  if (next === prev || JSON.stringify(next) === JSON.stringify(prev)) return s;
  let p = clampAllOpenings(next.plan);
  if (p.walls !== prev.plan.walls) p = withRooms(p, ctx.newId);
  p = syncDevices(p);
  return { ...s, history: push(s.history, { ...next, plan: p }), message: null };
}

const commitPlan = (s: EditorState, ctx: Ctx, p: PlanDoc) =>
  p === plan(s) ? s : commit(s, ctx, { ...doc(s), plan: p });

/** Drop the selection if the selected item no longer exists (after undo, delete, split). */
function validSelection(sel: Selection, p: PlanDoc): Selection {
  if (!sel) return null;
  switch (sel.kind) {
    case 'wall':
      return p.walls.some((w) => w.id === sel.id) ? sel : null;
    case 'opening':
      return p.openings.some((o) => o.id === sel.id) ? sel : null;
    case 'stair':
      return p.stairs.some((x) => x.id === sel.id) ? sel : null;
    case 'room':
      return p.rooms.some((r) => r.id === sel.id) ? sel : null;
    case 'device':
      return p.devices.some((d) => d.id === sel.id) ? sel : null;
    case 'vertex':
      return wallsAt(p, sel.point).length > 0 ? sel : null;
  }
}

const clearDrafts = (s: EditorState): EditorState => ({
  ...s,
  wallAnchor: null,
  chainStart: null,
  stairPoints: [],
  areaPoints: [],
  scalePoints: [],
  message: null,
});

export function reduce(s: EditorState, a: Action, ctx: Ctx): EditorState {
  const next = reduceInner(s, a, ctx);
  const selection = validSelection(next.selection, plan(next));
  return selection === next.selection ? next : { ...next, selection };
}

function reduceInner(s: EditorState, a: Action, ctx: Ctx): EditorState {
  switch (a.type) {
    case 'setTool': {
      if (
        (a.tool === 'stair' || a.tool === 'stairPoly') &&
        !defaultTarget(ctx.floors, ctx.floorId)
      ) {
        return { ...s, message: 'Stairs need another floor to connect to. Add a floor first.' };
      }
      return {
        ...clearDrafts(s),
        tool: a.tool,
        selection: a.tool === 'select' ? s.selection : null,
      };
    }
    case 'setDoorKind':
      return { ...s, doorKind: a.kind };
    case 'setAreaDefaults':
      return { ...s, areaKind: a.kind, message: null };
    case 'setOpenKind':
      return commitPlan(s, ctx, setAreaKind(plan(s), a.id, a.kind));
    case 'setCovered':
      return commitPlan(s, ctx, setAreaCovered(plan(s), a.id, a.covered));
    case 'moveAreaVertex':
      return commitPlan(s, ctx, moveAreaVertex(plan(s), a.id, a.index, a.point));
    case 'setDeviceKind':
      return {
        ...s,
        deviceKind: a.kind,
        deviceMount: DEVICE_MOUNTS[a.kind][0] ?? null,
        message: null,
      };
    case 'setDeviceDefaults':
      return {
        ...s,
        deviceMount:
          a.mount && DEVICE_MOUNTS[s.deviceKind].includes(a.mount) ? a.mount : s.deviceMount,
        deviceVariant: a.variant ?? s.deviceVariant,
        message: null,
      };
    case 'setDeviceMount': {
      const r = setDeviceMount(plan(s), a.id, a.mount);
      return 'error' in r ? { ...s, message: r.error } : commitPlan(s, ctx, r);
    }
    case 'setDeviceVariant':
      return commitPlan(s, ctx, setDeviceVariant(plan(s), a.id, a.variant));
    case 'moveDevice':
      return commitPlan(s, ctx, moveDevice(plan(s), a.id, a.point));
    case 'setDeviceEntity':
      return commitPlan(s, ctx, setDeviceEntity(plan(s), a.id, a.entityId));
    case 'setDeviceEntities':
      return commitPlan(s, ctx, setDeviceEntities(plan(s), a.links));
    case 'moveDeviceEntity':
      return commitPlan(s, ctx, moveDeviceEntity(plan(s), a.id, a.entityId));
    case 'setWallDefaults':
      return { ...s, wallProps: { ...s.wallProps, ...a.props } };
    case 'click':
      return click(s, a.input, ctx);
    case 'finish':
      if (s.tool === 'stairPoly' && s.stairPoints.length >= 3) {
        return addStair(s, ctx, s.stairPoints);
      }
      if (s.tool === 'area' && s.areaPoints.length >= 3) {
        return addOpenArea(s, ctx, s.areaPoints);
      }
      return { ...clearDrafts(s), scalePoints: s.scalePoints };
    case 'cancel':
      if (s.wallAnchor || s.stairPoints.length || s.areaPoints.length || s.scalePoints.length)
        return clearDrafts(s);
      return { ...s, selection: null, message: null };
    case 'select':
      return { ...s, selection: a.selection, message: null };
    case 'delete':
      return deleteSelection(s, ctx);
    case 'moveVertex': {
      const moved = commitPlan(s, ctx, moveVertex(plan(s), a.from, a.to, ctx.newId));
      return s.selection?.kind === 'vertex'
        ? { ...moved, selection: { kind: 'vertex', point: a.to } }
        : moved;
    }
    case 'moveOpening':
      return commitPlan(s, ctx, moveOpening(plan(s), a.id, a.point));
    case 'patchOpening':
      return commitPlan(s, ctx, patchOpening(plan(s), a.id, a.patch));
    case 'flipHinge':
      return commitPlan(s, ctx, flipHinge(plan(s), a.id));
    case 'flipSwing':
      return commitPlan(s, ctx, flipSwing(plan(s), a.id));
    case 'patchWalls':
      return commitPlan(s, ctx, setWallProps(plan(s), new Set(a.ids), a.props));
    case 'splitWall': {
      const r = splitWall(plan(s), a.id, a.t, ctx.newId);
      const out = commitPlan(s, ctx, r.plan);
      return r.ids ? { ...out, selection: { kind: 'wall', id: r.ids[0] } } : out;
    }
    case 'mergeWall':
      return commitPlan(s, ctx, mergeCollinear(plan(s), a.id));
    case 'patchStair':
      return commitPlan(s, ctx, patchStair(plan(s), a.id, a.patch));
    case 'moveStair':
      return commitPlan(s, ctx, moveStair(plan(s), a.id, a.delta));
    case 'reverseStair':
      return commitPlan(s, ctx, reverseStairRun(plan(s), a.id));
    case 'renameRoom':
      return commitPlan(s, ctx, renameRoom(plan(s), a.id, a.label));
    case 'setOffset': {
      const offset = { x: round(a.offset.x), y: round(a.offset.y) };
      const d = doc(s);
      if (offset.x === d.offset.x && offset.y === d.offset.y) return s;
      return commit(s, ctx, { ...d, offset });
    }
    case 'applyScale':
      return applyScale(s, ctx, a.lengthM);
    case 'loadPlan': {
      const out = commit(clearDrafts(s), ctx, { ...doc(s), plan: a.plan, mPerPx: a.mPerPx });
      return { ...out, tool: 'select', selection: null };
    }
    case 'undo':
      return canUndo(s.history) ? { ...clearDrafts(s), history: undo(s.history) } : s;
    case 'redo':
      return canRedo(s.history) ? { ...clearDrafts(s), history: redo(s.history) } : s;
  }
}

function click(s: EditorState, input: PointerInput, ctx: Ctx): EditorState {
  const p = plan(s);
  switch (s.tool) {
    case 'select': {
      // Smallest first: a porch drawn over a room's corner is still reachable.
      const room = roomAt(p, input.point);
      return { ...s, selection: room ? { kind: 'room', id: room.id } : null, message: null };
    }
    case 'wall': {
      const pt = snapFor(s, input).point;
      if (!s.wallAnchor) return { ...s, wallAnchor: pt, chainStart: pt, message: null };
      if (dist(pt, s.wallAnchor) < 0.01) return s;
      const r = addWall(p, s.wallAnchor, pt, s.wallProps, ctx.newId);
      const out = commitPlan(s, ctx, r.plan);
      // Closing the chain on its first point ends it.
      const closed = s.chainStart !== null && dist(pt, s.chainStart) < 1e-6;
      return closed ? { ...out, wallAnchor: null, chainStart: null } : { ...out, wallAnchor: pt };
    }
    case 'door':
    case 'window': {
      const hit = nearestWall(p, input.point, Math.max(input.toleranceM, 0.3));
      if (!hit) return { ...s, message: 'Click on a wall to place an opening.' };
      const kind = s.tool === 'window' ? 'window' : s.doorKind;
      const o = makeOpening(hit.wall, input.point, kind, ctx.newId('opening'));
      const out = commitPlan(s, ctx, addOpening(p, o));
      return { ...out, selection: { kind: 'opening', id: o.id } };
    }
    case 'stair': {
      const pt = snapFor(s, input).point;
      if (s.stairPoints.length === 0) return { ...s, stairPoints: [pt] };
      return addStair(s, ctx, rectPolygon(s.stairPoints[0]!, pt));
    }
    case 'stairPoly': {
      const pt = snapFor(s, input).point;
      const first = s.stairPoints[0];
      if (first && s.stairPoints.length >= 3 && dist(first, pt) <= input.toleranceM) {
        return addStair(s, ctx, s.stairPoints);
      }
      // A second click on the same spot (double-click to finish) adds no point.
      const last = s.stairPoints[s.stairPoints.length - 1];
      if (last && dist(last, pt) <= JOIN_EPS_M) return s;
      return { ...s, stairPoints: [...s.stairPoints, pt] };
    }
    case 'area': {
      const pt = snapFor(s, input).point;
      const first = s.areaPoints[0];
      if (first && s.areaPoints.length >= 3 && dist(first, pt) <= input.toleranceM) {
        return addOpenArea(s, ctx, s.areaPoints);
      }
      const last = s.areaPoints[s.areaPoints.length - 1];
      if (last && dist(last, pt) <= JOIN_EPS_M) return s;
      return { ...s, areaPoints: [...s.areaPoints, pt], message: null };
    }
    case 'device': {
      // Clicking an existing marker selects it instead of stacking a second device on it.
      const hit = deviceNear(p, input.point, input.toleranceM);
      if (hit) return { ...s, selection: { kind: 'device', id: hit.id }, message: null };
      const r = placeDevice(p, s.deviceKind, input.point, ctx.newId('device'), input.toleranceM, {
        mount: s.deviceMount ?? undefined,
        variant: s.deviceVariant,
      });
      if ('error' in r) {
        const selection = r.selectId ? { kind: 'device' as const, id: r.selectId } : s.selection;
        return { ...s, selection, message: r.error };
      }
      const out = commitPlan(s, ctx, r.plan);
      return { ...out, selection: { kind: 'device', id: r.id } };
    }
    case 'scale':
      if (s.scalePoints.length >= 2) return { ...s, scalePoints: [input.point] };
      return { ...s, scalePoints: [...s.scalePoints, input.point] };
    case 'align':
      return s;
  }
}

function addStair(s: EditorState, ctx: Ctx, poly: readonly Point[]): EditorState {
  const target = defaultTarget(ctx.floors, ctx.floorId);
  if (!target) return { ...clearDrafts(s), message: 'Stairs need another floor to connect to.' };
  const stair: Stair | null = makeStair(poly, ctx.newId('stair'), ctx.floorId, target);
  if (!stair) return { ...clearDrafts(s), message: 'Stair is too small.' };
  const p = plan(s);
  const out = commitPlan(clearDrafts(s), ctx, { ...p, stairs: [...p.stairs, stair] });
  return { ...out, selection: { kind: 'stair', id: stair.id } };
}

function addOpenArea(s: EditorState, ctx: Ctx, poly: readonly Point[]): EditorState {
  const p = plan(s);
  const area = makeArea(poly, s.areaKind, ctx.newId('area'), p.rooms);
  if (!area) {
    return { ...clearDrafts(s), message: 'The area is too small, or its outline crosses itself.' };
  }
  const out = commitPlan(clearDrafts(s), ctx, addArea(p, area));
  return { ...out, selection: { kind: 'room', id: area.id } };
}

function deleteSelection(s: EditorState, ctx: Ctx): EditorState {
  const sel = s.selection;
  const p = plan(s);
  if (!sel) return s;
  switch (sel.kind) {
    case 'wall':
      return commitPlan(s, ctx, deleteWalls(p, new Set([sel.id])));
    case 'vertex':
      return commitPlan(s, ctx, deleteWalls(p, new Set(wallsAt(p, sel.point).map((w) => w.id))));
    case 'opening':
      return commitPlan(s, ctx, deleteOpenings(p, new Set([sel.id])));
    case 'stair':
      return commitPlan(s, ctx, deleteStairs(p, new Set([sel.id])));
    case 'device':
      return commitPlan(s, ctx, deleteDevices(p, new Set([sel.id])));
    case 'room': {
      const room = p.rooms.find((r) => r.id === sel.id);
      if (room && isOpenArea(room)) return commitPlan(s, ctx, deleteArea(p, sel.id, ctx.newId));
      // Rooms come from walls: a loose room (walls no longer enclose it) can be removed,
      // a detected room only loses its label.
      const removed = deleteLooseRoom(p, sel.id);
      return commitPlan(s, ctx, removed !== p ? removed : renameRoom(p, sel.id, ''));
    }
  }
}

function applyScale(s: EditorState, ctx: Ctx, lengthM: number): EditorState {
  const [a, b] = s.scalePoints;
  if (!a || !b) return { ...s, message: 'Pick two points first.' };
  const d = doc(s);
  const mPerPx = mPerPxFromPoints(a, b, lengthM, d.mPerPx);
  if (mPerPx === null) return { ...s, message: 'Enter a length greater than 0.' };
  const k = mPerPx / d.mPerPx;
  const out = commit(s, ctx, { ...d, mPerPx, plan: rescalePlan(d.plan, k) });
  return { ...out, scalePoints: [], tool: 'select' };
}

/** Pixel distance (under the current scale) between the two picked scale points. */
export function scaleSpanPx(s: EditorState): number | null {
  const [a, b] = s.scalePoints;
  return a && b ? spanPx(a, b, doc(s).mPerPx) : null;
}

export { canRedo, canUndo };
