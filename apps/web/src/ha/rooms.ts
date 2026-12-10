/**
 * Floors and rooms to Home Assistant's floor and area registries (docs/ha-connect.md, "Floors
 * and rooms"). Runs after a push when the user leaves "Sync floors and rooms" on.
 *
 * - Each plan floor becomes an HA floor (`level` = floor index); each named room an HA area on
 *   that floor. Open areas (garden, open space, porch) are rooms too, and a new HA area for one
 *   gets an outdoor icon. An HA floor or area with the same name (case and spacing ignored) is reused.
 * - A room name used on more than one floor gets the floor name added, `Bedroom (First floor)`,
 *   and a name repeated on one floor a number, `Bedroom 2`, because HA area names are unique.
 * - A reused area with no floor is put on ours; one on another floor is left there.
 * - A linked entity is placed in its device's room only when neither the entity nor its HA
 *   device has an area yet. The room goes on the HA device when there is one (HA refuses an
 *   area on an entity named after its device, and the device is what sits in the room), else
 *   on the entity. Nothing the user set in HA is moved or renamed.
 *
 * `planRoomSync` is pure; `syncHaRooms` reads the registries and runs the plan.
 */
import type { OpenAreaKind, Project } from '@floorplan/plan-schema';
import type { HaDevice, HaEntityEntry } from './entities';
import { HaProblem } from './errors';

/** `config/floor_registry/list` entry (fields used here). */
export interface HaFloor {
  floor_id: string;
  name: string;
  level: number | null;
}

/** `config/area_registry/list` entry (fields used here). */
export interface HaAreaEntry {
  area_id: string;
  name: string;
  floor_id: string | null;
}

export interface RegistrySnapshot {
  floors: HaFloor[];
  areas: HaAreaEntry[];
  entities: HaEntityEntry[];
  devices: HaDevice[];
}

/** An HA floor or area: an existing id, or one to create (`new:` + our id). */
type Ref = { id: string } | { create: string };

export interface FloorStep {
  floorId: string;
  name: string;
  level: number;
  ha: Ref;
}

export interface AreaStep {
  /** Area name in HA (the room label, maybe with the floor name added). */
  name: string;
  /** Our floor the area belongs to. */
  floorId: string;
  ha: Ref;
  /** Put the reused area on our floor (it had none). */
  setFloor: boolean;
  /** Icon for a new area made from an open area; a reused area keeps its own. */
  icon?: string;
}

/** HA area icons for open areas (Material Design Icons). */
export const AREA_ICON: Record<OpenAreaKind, string> = {
  garden: 'mdi:flower',
  open_space: 'mdi:land-fields',
  porch: 'mdi:home-roof',
};

/**
 * `device-elsewhere`: another linked entity of the same HA device puts that device in a different
 * room first. `failed`: Home Assistant refused the update (the result keeps its message).
 */
export type SkipReason =
  'has-area' | 'device-elsewhere' | 'no-registry-entry' | 'no-room' | 'failed';

/** Puts a linked entity in an area: on its HA device when it has one, else on the entity. */
export interface AssignStep {
  entityId: string;
  /** Area name key (key of `areas`). */
  area: string;
  deviceId: string | null;
}

export interface RoomSyncPlan {
  floors: FloorStep[];
  areas: AreaStep[];
  assign: AssignStep[];
  skipped: { entityId: string; reason: SkipReason }[];
}

export interface RoomSyncResult {
  floorsCreated: string[];
  areasCreated: string[];
  areasPutOnFloor: string[];
  entitiesAssigned: string[];
  skipped: { entityId: string; reason: SkipReason; message?: string }[];
}

/**
 * Name key as Home Assistant compares floor and area names (`normalize_name`: NFKD, casefold,
 * spaces removed), so "Living room" and "Livingroom" are the same name.
 */
export const nameKey = (s: string) => s.normalize('NFKD').toLowerCase().replace(/\s+/g, '');

/**
 * HA floor name per plan floor id. Floor names need not be unique in a plan, but HA's are, so
 * a repeated name gets the floor index added: `Floor (1)`.
 */
function floorNames(floors: Project['floors']): Map<string, string> {
  const base = (f: Project['floors'][number]) =>
    f.name.trim().replace(/\s+/g, ' ') || `Floor ${f.index}`;
  const count = new Map<string, number>();
  for (const f of floors) count.set(nameKey(base(f)), (count.get(nameKey(base(f))) ?? 0) + 1);
  return new Map(
    floors.map((f) => [
      f.id,
      count.get(nameKey(base(f)))! > 1 ? `${base(f)} (${f.index})` : base(f),
    ]),
  );
}

/** What `syncHaRooms` will do, from the project and the HA registries. Pure. */
export function planRoomSync(project: Project, snap: RegistrySnapshot): RoomSyncPlan {
  const floors = [...project.floors].sort((a, b) => a.index - b.index);
  const haFloorByName = new Map(snap.floors.map((f) => [nameKey(f.name), f]));
  const haAreaByName = new Map(snap.areas.map((a) => [nameKey(a.name), a]));

  const names = floorNames(floors);
  const floorSteps: FloorStep[] = floors.map((f) => {
    const name = names.get(f.id)!;
    const found = haFloorByName.get(nameKey(name));
    return {
      floorId: f.id,
      name,
      level: f.index,
      ha: found ? { id: found.floor_id } : { create: f.id },
    };
  });

  // Room labels used on more than one floor get the floor name added.
  const floorsOfLabel = new Map<string, Set<string>>();
  for (const f of floors) {
    for (const r of f.plan.rooms) {
      const k = nameKey(r.label);
      if (!k) continue;
      floorsOfLabel.set(k, (floorsOfLabel.get(k) ?? new Set()).add(f.id));
    }
  }

  // Base name per named room, in floor then plan order.
  const rooms = floors.flatMap((f) =>
    f.plan.rooms.flatMap((r) => {
      const label = r.label.trim().replace(/\s+/g, ' ');
      if (!label) return [];
      const shared = (floorsOfLabel.get(nameKey(label))?.size ?? 0) > 1;
      return [{ f, r, base: shared ? `${label} (${names.get(f.id)!})` : label }];
    }),
  );
  // Every base name is taken before numbering, so a room really called `Bedroom 2` keeps it.
  const taken = new Set(rooms.map((x) => nameKey(x.base)));

  const areas = new Map<string, AreaStep>();
  /** `floorId\0roomId` -> area name key. */
  const areaOfRoom = new Map<string, string>();
  for (const { f, r, base } of rooms) {
    // Two rooms with one name on the same floor stay two areas: `Bedroom`, `Bedroom 2`. The
    // first in plan order keeps the plain name, so reordering rooms can swap the two.
    let name = base;
    if (areas.has(nameKey(name))) {
      let n = 2;
      while (taken.has(nameKey(`${base} ${n}`))) n++;
      name = `${base} ${n}`;
      taken.add(nameKey(name));
    }
    const k = nameKey(name);
    areaOfRoom.set(`${f.id}\0${r.id}`, k);
    const found = haAreaByName.get(k);
    areas.set(k, {
      name,
      floorId: f.id,
      ha: found ? { id: found.area_id } : { create: k },
      setFloor: !!found && found.floor_id === null,
      ...(r.openKind && !found ? { icon: AREA_ICON[r.openKind] } : {}),
    });
  }

  const entry = new Map(snap.entities.map((e) => [e.entity_id, e]));
  const deviceArea = new Map(snap.devices.map((d) => [d.id, d.area_id]));
  const assign: RoomSyncPlan['assign'] = [];
  const skipped: RoomSyncPlan['skipped'] = [];
  const seen = new Set<string>();
  /** HA device id -> area key it is being put in (two linked entities of one device). */
  const deviceTo = new Map<string, string>();
  for (const f of floors) {
    for (const d of f.plan.devices) {
      const id = d.entityId;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const area = areaOfRoom.get(`${f.id}\0${d.roomId}`);
      const e = entry.get(id);
      if (!area) skipped.push({ entityId: id, reason: 'no-room' });
      else if (!e) skipped.push({ entityId: id, reason: 'no-registry-entry' });
      else if (e.area_id || (e.device_id && deviceArea.get(e.device_id))) {
        skipped.push({ entityId: id, reason: 'has-area' });
      } else if (e.device_id && (deviceTo.get(e.device_id) ?? area) !== area) {
        // Another entity of the same HA device already puts it in a different room.
        skipped.push({ entityId: id, reason: 'device-elsewhere' });
      } else {
        if (e.device_id) deviceTo.set(e.device_id, area);
        assign.push({ entityId: id, area, deviceId: e.device_id });
      }
    }
  }
  return { floors: floorSteps, areas: [...areas.values()], assign, skipped };
}

type Ws = <T>(msg: { type: string; [k: string]: unknown }) => Promise<T>;

/** Reads the HA registries (needs an admin). */
export async function readRegistries(ws: Ws): Promise<RegistrySnapshot> {
  const [floors, areas, entities, devices] = await Promise.all([
    ws<HaFloor[]>({ type: 'config/floor_registry/list' }),
    ws<HaAreaEntry[]>({ type: 'config/area_registry/list' }),
    ws<HaEntityEntry[]>({ type: 'config/entity_registry/list' }),
    ws<HaDevice[]>({ type: 'config/device_registry/list' }),
  ]);
  return { floors, areas, entities, devices };
}

/** Problems that end the whole sync rather than one update. */
const FATAL = new Set(['unreachable', 'cors', 'auth', 'not-admin', 'not-connected']);

/** HA turned one command down (`{ code, message }`, or the client's `HaProblem` of it). */
function isRefusal(err: unknown): boolean {
  if (err instanceof HaProblem) return !FATAL.has(err.code);
  return !!err && typeof err === 'object' && 'code' in err;
}

function refusalText(err: unknown): string {
  const m = (err as { message?: unknown }).message;
  const text = typeof m === 'string' ? m : 'no reason given';
  return text.replace(/^Home Assistant said: /, '');
}

/** Creates the missing floors and areas and fills empty device and entity areas. */
export async function syncHaRooms(project: Project, ws: Ws): Promise<RoomSyncResult> {
  const plan = planRoomSync(project, await readRegistries(ws));
  const result: RoomSyncResult = {
    floorsCreated: [],
    areasCreated: [],
    areasPutOnFloor: [],
    entitiesAssigned: [],
    skipped: [...plan.skipped],
  };

  const haFloorId = new Map<string, string>();
  for (const f of plan.floors) {
    if ('id' in f.ha) {
      haFloorId.set(f.floorId, f.ha.id);
      continue;
    }
    const made = await ws<HaFloor>({
      type: 'config/floor_registry/create',
      name: f.name,
      level: f.level,
    });
    haFloorId.set(f.floorId, made.floor_id);
    result.floorsCreated.push(f.name);
  }

  const haAreaId = new Map<string, string>();
  for (const a of plan.areas) {
    const floor_id = haFloorId.get(a.floorId) ?? null;
    if ('id' in a.ha) {
      haAreaId.set(nameKey(a.name), a.ha.id);
      if (a.setFloor && floor_id) {
        await ws({ type: 'config/area_registry/update', area_id: a.ha.id, floor_id });
        result.areasPutOnFloor.push(a.name);
      }
      continue;
    }
    const made = await ws<HaAreaEntry>({
      type: 'config/area_registry/create',
      name: a.name,
      floor_id,
      ...(a.icon ? { icon: a.icon } : {}),
    });
    haAreaId.set(nameKey(a.name), made.area_id);
    result.areasCreated.push(a.name);
  }

  // One refused update (a read-only entity, a race with the user) does not stop the others; a
  // lost connection or login does, so it is reported once as the sync's error.
  const devicesDone = new Set<string>();
  for (const { entityId, area, deviceId } of plan.assign) {
    const area_id = haAreaId.get(area);
    if (!area_id) continue;
    try {
      if (deviceId) {
        if (!devicesDone.has(deviceId)) {
          await ws({ type: 'config/device_registry/update', device_id: deviceId, area_id });
          devicesDone.add(deviceId);
        }
      } else {
        await ws({ type: 'config/entity_registry/update', entity_id: entityId, area_id });
      }
      result.entitiesAssigned.push(entityId);
    } catch (err) {
      if (!isRefusal(err)) throw err;
      const message = refusalText(err);
      result.skipped.push({ entityId, reason: 'failed', message });
    }
  }
  return result;
}
