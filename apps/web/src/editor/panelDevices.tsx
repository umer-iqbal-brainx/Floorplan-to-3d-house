/** Properties panel for the device tool and a selected device (Home Assistant link). */
import {
  DEVICE_MOUNTS,
  deviceMount,
  type Device,
  type DeviceKind,
  type DeviceMount,
  type LightVariant,
  type PlanDoc,
} from '@floorplan/plan-schema';
import { useId, useMemo } from 'react';
import { EntityPicker, type LinkedTo } from '../ha';
import {
  DEVICE_KINDS,
  DEVICE_LABEL,
  DEVICE_SHORT_LABEL,
  MOUNT_LABEL,
  VARIANT_LABEL,
} from './devices';
import { DeleteButton, Panel, Row } from './fields';
import { DeviceKindIcon } from './icons';
import type { Action } from './model';
import { KIND_LABEL } from './panelLabels';

type Dispatch = (a: Action) => void;

/** What the device does in Home Assistant's 3D card. */
const KIND_EFFECT: Record<DeviceKind, string> = {
  light: 'It lights up the room in the 3D model when the light is on.',
  fan: 'Its blades spin when the fan is on.',
  ac: 'It turns blue when cooling and orange when heating.',
  tv: 'Its screen turns blue while the TV is on or playing.',
  switch: 'It turns yellow while the switch or plug is on.',
  sensor: 'It turns red while an on/off sensor (motion, smoke, leak) is on.',
  cover: 'It is exported as a marker only for now.',
  door: 'The door leaf swings when the sensor opens.',
};

const PLACE_HINT: Record<DeviceMount | 'door' | 'cover', string> = {
  ceiling: 'Click inside a room.',
  floor: 'Click inside a room.',
  wall: 'Click on a wall, on the side of the room.',
  door: 'Click a door on a wall.',
  cover: 'Click inside a room, for example next to a window or the garage door.',
};

/** Small segmented radio group. */
export function Choice<T extends string>(props: {
  label: string;
  /** Undefined = none picked (a sensor saved before mounts). */
  value: T | undefined;
  options: readonly T[];
  names: Record<T, string>;
  onChange(v: T): void;
}) {
  const { label, value, options, names, onChange } = props;
  return (
    <div className="pe-kinds pe-choice" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={o === value}
          className="pe-kind"
          onClick={() => onChange(o)}
        >
          {names[o]}
        </button>
      ))}
    </div>
  );
}

/** Segmented choice of the kind the device tool places, with its mount and fitting. */
export function DeviceKindPicker(props: {
  kind: DeviceKind;
  mount: DeviceMount | null;
  variant: LightVariant;
  dispatch: Dispatch;
}) {
  const { kind, mount, variant, dispatch } = props;
  const mounts = DEVICE_MOUNTS[kind];
  const how = kind === 'door' || kind === 'cover' ? kind : (mount ?? mounts[0] ?? 'ceiling');
  return (
    <>
      <div className="pe-kinds" role="radiogroup" aria-label="Device type">
        {DEVICE_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={k === kind}
            className="pe-kind"
            title={DEVICE_LABEL[k]}
            onClick={() => dispatch({ type: 'setDeviceKind', kind: k })}
          >
            <DeviceKindIcon kind={k} />
            <span>{DEVICE_SHORT_LABEL[k]}</span>
          </button>
        ))}
      </div>
      {kind === 'light' && (
        <Choice
          label="Light fitting"
          value={variant}
          options={['bulb', 'tube'] as const}
          names={VARIANT_LABEL}
          onChange={(v) => dispatch({ type: 'setDeviceDefaults', variant: v })}
        />
      )}
      {mounts.length > 1 && (
        <Choice
          label="Mounted on"
          value={mount ?? mounts[0]!}
          options={mounts}
          names={MOUNT_LABEL}
          onChange={(m) => dispatch({ type: 'setDeviceDefaults', mount: m })}
        />
      )}
      <p className="pe-hint">
        {PLACE_HINT[how]} {KIND_EFFECT[kind]}
      </p>
      <p className="pe-hint">
        Filled markers are linked to a Home Assistant entity. Hollow ones are not linked yet.
      </p>
    </>
  );
}

export function DeviceSection(props: {
  device: Device;
  plan: PlanDoc;
  /** Entity ids linked on the other floors -> floor name. */
  linkedElsewhere: ReadonlyMap<string, string>;
  dispatch: Dispatch;
}) {
  const { device: d, plan, linkedElsewhere, dispatch } = props;
  const entityInput = useId();
  const room = plan.rooms.find((r) => r.id === d.roomId);
  const opening = d.openingId ? plan.openings.find((o) => o.id === d.openingId) : undefined;
  const mounts = DEVICE_MOUNTS[d.kind];
  const mount = deviceMount(d);
  const suggest = useMemo(
    () => ({
      roomLabel: room?.label ?? null,
      taken: new Set([
        ...linkedElsewhere.keys(),
        ...plan.devices.flatMap((x) => (x.id !== d.id && x.entityId ? [x.entityId] : [])),
      ]),
    }),
    [room?.label, plan.devices, d.id, linkedElsewhere],
  );
  // Where each entity is already linked, for the picker's "Linked to ..." tags.
  const linked = useMemo(() => {
    const out = new Map<string, LinkedTo>();
    for (const [entityId, floorName] of linkedElsewhere) {
      out.set(entityId, { label: `a device on ${floorName || 'another floor'}`, here: false });
    }
    for (const x of plan.devices) {
      if (x.id === d.id || !x.entityId) continue;
      const r = plan.rooms.find((rr) => rr.id === x.roomId)?.label.trim();
      out.set(x.entityId, {
        label: `${DEVICE_LABEL[x.kind]}${r ? ` in ${r}` : ''}`,
        here: true,
      });
    }
    return out;
  }, [plan.devices, plan.rooms, d.id, linkedElsewhere]);
  return (
    <Panel title={DEVICE_LABEL[d.kind]}>
      <Row label="Type">
        <span className="pe-kind-inline">
          <DeviceKindIcon kind={d.kind} />
          {DEVICE_LABEL[d.kind]}
        </span>
      </Row>
      {d.kind === 'light' && (
        <div className="pe-entity">
          <span className="pe-field-label">Fitting</span>
          <Choice
            label="Light fitting"
            value={d.variant ?? 'bulb'}
            options={['bulb', 'tube'] as const}
            names={VARIANT_LABEL}
            onChange={(variant) => dispatch({ type: 'setDeviceVariant', id: d.id, variant })}
          />
        </div>
      )}
      {mounts.length > 1 && (
        <div className="pe-entity">
          <span className="pe-field-label">Mounted on</span>
          <Choice
            label="Mounted on"
            value={mount}
            options={mounts}
            names={MOUNT_LABEL}
            onChange={(m) => dispatch({ type: 'setDeviceMount', id: d.id, mount: m })}
          />
        </div>
      )}
      {mounts.length === 1 && mount && <Row label="Mounted on">{MOUNT_LABEL[mount]}</Row>}
      <Row label="Room">{room?.label || 'Unnamed room'}</Row>
      {opening && <Row label="Attached to">{KIND_LABEL[opening.kind]}</Row>}
      <div className="pe-entity">
        <label htmlFor={entityInput}>Home Assistant entity</label>
        <EntityPicker
          // One picker per device; it drops typed text itself when the link changes (undo and
          // redo too), so picking an entity keeps the focus in the field.
          key={d.id}
          id={entityInput}
          kind={d.kind}
          value={d.entityId ?? undefined}
          suggest={suggest}
          linked={linked}
          onChange={(entityId) =>
            dispatch({ type: 'setDeviceEntity', id: d.id, entityId: entityId ?? null })
          }
          onMove={(entityId) => dispatch({ type: 'moveDeviceEntity', id: d.id, entityId })}
        />
      </div>
      <p className="pe-hint">
        {d.entityId
          ? 'Linked. The Home Assistant package binds this entity to the device in the model.'
          : 'Not linked. The device is in the 3D model, but Home Assistant will not control it.'}
        {d.entityId && ` ${KIND_EFFECT[d.kind]}`}
        {d.kind === 'door' && ' Use a binary_sensor with device class door: on means open.'}
        {d.kind === 'sensor' &&
          ' Only binary_sensor entities change colour; a temperature sensor stays a marker.'}
      </p>
      <p className="pe-hint">
        {d.kind === 'door'
          ? 'It stays on its door.'
          : mount === 'wall'
            ? 'Drag to slide it along the wall or onto another wall.'
            : 'Drag to move it to another spot or room.'}
      </p>
      <div className="pe-buttons">
        <DeleteButton onClick={() => dispatch({ type: 'delete' })} />
      </div>
    </Panel>
  );
}
