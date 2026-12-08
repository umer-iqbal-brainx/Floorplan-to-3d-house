import { DEVICE_KIND_DOMAINS, type DeviceKind } from '@floorplan/plan-schema';

/** Raw shapes from the HA WebSocket API (only the fields used here). */
export interface HaArea {
  area_id: string;
  name: string;
}
export interface HaDevice {
  id: string;
  area_id: string | null;
}
export interface HaEntityEntry {
  entity_id: string;
  area_id: string | null;
  device_id: string | null;
  name?: string | null;
  original_name?: string | null;
  disabled_by?: string | null;
  hidden_by?: string | null;
}
export interface HaState {
  entity_id: string;
  state: string;
  attributes: { friendly_name?: string; device_class?: string; [k: string]: unknown };
}

/** One entity as the app shows it. */
export interface HaEntity {
  entityId: string;
  domain: string;
  name: string;
  deviceClass: string | null;
  areaId: string | null;
  areaName: string | null;
  state: string;
}

export const NO_AREA = 'No area';

/**
 * Joins states with the entity, device and area registries. Area = the entity's own area, else
 * its device's area. Entities without a registry entry (YAML template entities without a
 * unique_id) have no area. Disabled entities are left out; they have no state anyway.
 */
export function joinEntities(
  states: HaState[],
  entries: HaEntityEntry[] = [],
  devices: HaDevice[] = [],
  areas: HaArea[] = [],
): HaEntity[] {
  const entryById = new Map(entries.map((e) => [e.entity_id, e]));
  const deviceArea = new Map(devices.map((d) => [d.id, d.area_id]));
  const areaName = new Map(areas.map((a) => [a.area_id, a.name]));
  return states
    .map((s): HaEntity => {
      const entry = entryById.get(s.entity_id);
      const areaId =
        entry?.area_id ?? (entry?.device_id ? (deviceArea.get(entry.device_id) ?? null) : null);
      return {
        entityId: s.entity_id,
        domain: s.entity_id.split('.', 1)[0]!,
        name: s.attributes.friendly_name?.trim() || entry?.name || s.entity_id,
        deviceClass: s.attributes.device_class ?? null,
        areaId,
        areaName: areaId ? (areaName.get(areaId) ?? areaId) : null,
        state: s.state,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.entityId.localeCompare(b.entityId));
}

/**
 * Which entities fit a device kind: the domains in `DEVICE_KIND_DOMAINS` (plan-schema). A door
 * sensor must also be a `binary_sensor` with device class door.
 */
export function entityFitsKind(e: Pick<HaEntity, 'domain' | 'deviceClass'>, kind: DeviceKind) {
  if (kind === 'door') return e.domain === 'binary_sensor' && e.deviceClass === 'door';
  return DEVICE_KIND_DOMAINS[kind].includes(e.domain);
}

/** Matches every whitespace-separated word of `query` against name, id and area. */
export function matchesQuery(e: HaEntity, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = `${e.name} ${e.entityId} ${e.areaName ?? NO_AREA}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

export interface EntityGroup {
  key: string;
  label: string;
  entities: HaEntity[];
}

/** Groups by area (named areas A to Z, then "No area"), and by domain inside each area. */
export function groupEntities(entities: HaEntity[]): EntityGroup[] {
  const groups = new Map<string, EntityGroup>();
  for (const e of entities) {
    const area = e.areaName ?? NO_AREA;
    const key = `${e.areaName === null ? '1' : '0'}|${area}|${e.domain}`;
    let g = groups.get(key);
    if (!g) {
      g = { key, label: `${area}, ${domainLabel(e.domain)}`, entities: [] };
      groups.set(key, g);
    }
    g.entities.push(e);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, g]) => g);
}

const DOMAIN_LABEL: Record<string, string> = {
  light: 'Lights',
  binary_sensor: 'Binary sensors',
  sensor: 'Sensors',
  cover: 'Covers',
  switch: 'Switches',
  fan: 'Fans',
  climate: 'Climate',
  media_player: 'Media players',
  input_boolean: 'Toggles',
};

export const domainLabel = (domain: string) => DOMAIN_LABEL[domain] ?? domain;
