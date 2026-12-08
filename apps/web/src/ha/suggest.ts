/**
 * Entity suggestions for devices: which Home Assistant entity a device most likely is, from its
 * kind, its room's name and the entity's area, name and id. Pure functions, no HA calls.
 */
import {
  DEVICE_KIND_DOMAINS,
  type Device,
  type DeviceKind,
  type PlanDoc,
} from '@floorplan/plan-schema';
import { type HaEntity, entityFitsKind } from './entities';

export interface Suggestion {
  entity: HaEntity;
  score: number;
  /**
   * Safe to link in one click: the entity's area or name matches the device's room, and it is
   * of the kind's own domain or named for the kind (a generic toggle must say "fan" to be a fan).
   */
  strong: boolean;
  /** The entity's area or name matches the device's room. */
  inRoom: boolean;
}

/** Words that name the kind in entity names and ids. */
const KIND_WORDS: Record<DeviceKind, readonly string[]> = {
  light: ['light', 'lamp', 'bulb', 'tube', 'ceiling', 'spot', 'led'],
  fan: ['fan'],
  ac: ['ac', 'aircon', 'air', 'climate', 'hvac', 'heat', 'cool'],
  tv: ['tv', 'television', 'media', 'chromecast', 'roku', 'shield'],
  switch: ['switch', 'plug', 'socket', 'outlet'],
  sensor: ['motion', 'occupancy', 'presence', 'pir', 'sensor'],
  cover: ['blind', 'shade', 'curtain', 'shutter', 'cover', 'garage'],
  door: ['door'],
};

/** For each kind, the words that name some other kind. */
const KINDS = Object.keys(KIND_WORDS) as DeviceKind[];
const otherWords = (k: DeviceKind): readonly string[] =>
  KINDS.filter((o) => o !== k)
    .flatMap((o) => KIND_WORDS[o])
    .filter((w) => !KIND_WORDS[k].includes(w));

/** Binary sensor classes that belong to door sensors, not to the sensor kind. */
const DOOR_CLASSES = new Set(['door', 'window', 'opening', 'garage_door']);

/** Device classes a sensor shows best (`binary_sensor` turns red while `on`). */
const SENSOR_CLASSES = new Set(['motion', 'occupancy', 'presence']);

/** Lowercase letters and digits only: "Living Room", "living_room" and "livingroom" agree. */
const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

interface Features {
  /** Words of the name and object id (not the domain: `switch.x` is not named "switch"). */
  own: ReadonlySet<string>;
  /** Compacted name and object id, for room matching. */
  label: string;
  area: string;
}

/** Per-entity words, computed once per entity object (the list is replaced on refresh). */
const FEATURES = new WeakMap<HaEntity, Features>();

function features(e: HaEntity): Features {
  let f = FEATURES.get(e);
  if (!f) {
    const objectId = e.entityId.split('.')[1] ?? '';
    f = {
      own: new Set([...words(e.name), ...words(objectId)]),
      label: `${compact(e.name)} ${compact(objectId)}`,
      area: compact(e.areaName ?? ''),
    };
    FEATURES.set(e, f);
  }
  return f;
}

/**
 * Entities that fit `device`, best first. `roomLabel` is the device's room name; `taken` holds
 * entity ids already linked to other devices, which are left out.
 */
export function suggestEntities(
  entities: readonly HaEntity[],
  device: Pick<Device, 'kind'>,
  roomLabel: string | null | undefined,
  taken: ReadonlySet<string> = new Set(),
  limit = 3,
): Suggestion[] {
  const room = compact(roomLabel ?? '');
  const domains = DEVICE_KIND_DOMAINS[device.kind];
  const others = otherWords(device.kind);
  const out: Suggestion[] = [];
  for (const e of entities) {
    if (taken.has(e.entityId) || !entityFitsKind(e, device.kind)) continue;
    // Sensors only show an on/off state; a temperature sensor has nothing to show.
    if (device.kind === 'sensor' && e.domain !== 'binary_sensor') continue;
    const { own, label, area } = features(e);
    const ownKind = KIND_WORDS[device.kind].some((w) => own.has(w));
    const ownDomain = e.domain === domains[0];
    // Named for another kind and not this one (`input_boolean.door_kitchen` for a TV,
    // `binary_sensor.door_main` for a motion sensor): not this device. The kind's own domain
    // says what the entity is (`fan.bedroom_ceiling` is a fan), except for binary sensors,
    // which can be anything.
    const generic = !ownDomain || e.domain === 'binary_sensor';
    if (generic && !ownKind && others.some((w) => own.has(w))) continue;
    if (device.kind === 'sensor' && e.deviceClass && DOOR_CLASSES.has(e.deviceClass)) continue;
    // Short labels ("A", "Rm") would match by accident.
    const areaMatch = room.length >= 3 && area === room;
    const nameMatch = room.length >= 3 && label.includes(room);
    let score = 0;
    if (areaMatch) score += 6;
    else if (nameMatch) score += 4;
    // The kind's own domain first (light before switch before input_boolean).
    const rank = domains.indexOf(e.domain);
    score += rank < 0 ? 0 : Math.max(0, 2 - rank);
    if (ownKind) score += 2;
    if (device.kind === 'sensor' && e.deviceClass && SENSOR_CLASSES.has(e.deviceClass)) score += 2;
    const inRoom = areaMatch || nameMatch;
    out.push({ entity: e, score, strong: inRoom && (ownDomain || ownKind), inRoom });
  }
  return out
    .sort((a, b) => b.score - a.score || a.entity.name.localeCompare(b.entity.name))
    .slice(0, limit);
}

/**
 * One entity for each unlinked device of `plan` that has a strong suggestion, each entity
 * used once (highest scores assigned first). Entities in `takenElsewhere` (linked on other
 * floors) are skipped. Returns device id -> entity id.
 */
export function autoLinks(
  plan: Pick<PlanDoc, 'devices' | 'rooms'>,
  entities: readonly HaEntity[],
  takenElsewhere: ReadonlySet<string> = new Set(),
): Map<string, string> {
  const rooms = new Map(plan.rooms.map((r) => [r.id, r.label]));
  const taken = new Set(takenElsewhere);
  for (const d of plan.devices) if (d.entityId) taken.add(d.entityId);
  const options = plan.devices
    .filter((d) => !d.entityId)
    .flatMap((d) =>
      suggestEntities(entities, d, rooms.get(d.roomId), taken, Infinity)
        .filter((s) => s.strong)
        .map((s) => ({ device: d.id, entity: s.entity.entityId, score: s.score })),
    )
    .sort((a, b) => b.score - a.score || a.device.localeCompare(b.device));
  const links = new Map<string, string>();
  for (const o of options) {
    if (links.has(o.device) || taken.has(o.entity)) continue;
    links.set(o.device, o.entity);
    taken.add(o.entity);
  }
  return links;
}
