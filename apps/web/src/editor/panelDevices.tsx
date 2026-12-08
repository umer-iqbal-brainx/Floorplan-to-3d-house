/** Properties panel for the device tool and a selected device (Home Assistant link). */
import type { Device, DeviceKind, PlanDoc } from '@floorplan/plan-schema';
import { useId } from 'react';
import { EntityPicker } from '../ha';
import { DEVICE_KINDS, DEVICE_LABEL, DEVICE_SHORT_LABEL } from './devices';
import { DeleteButton, Panel, Row } from './fields';
import { DeviceKindIcon } from './icons';
import type { Action } from './model';
import { KIND_LABEL } from './panelLabels';

type Dispatch = (a: Action) => void;

const KIND_HINT: Record<DeviceKind, string> = {
  light: 'Click inside a room. The light hangs under the ceiling in the 3D model.',
  door: 'Click a door on a wall. The door leaf swings in Home Assistant when the sensor opens.',
  cover: 'Click inside a room, for example next to a window or the garage door.',
  sensor: 'Click inside a room where the sensor is.',
};

/** Segmented choice of the kind the device tool places. */
export function DeviceKindPicker(props: { kind: DeviceKind; dispatch: Dispatch }) {
  const { kind, dispatch } = props;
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
      <p className="pe-hint">{KIND_HINT[kind]}</p>
      <p className="pe-hint">
        Filled markers are linked to a Home Assistant entity. Hollow ones are not linked yet.
      </p>
    </>
  );
}

export function DeviceSection(props: { device: Device; plan: PlanDoc; dispatch: Dispatch }) {
  const { device: d, plan, dispatch } = props;
  const entityInput = useId();
  const room = plan.rooms.find((r) => r.id === d.roomId);
  const opening = d.openingId ? plan.openings.find((o) => o.id === d.openingId) : undefined;
  return (
    <Panel title={DEVICE_LABEL[d.kind]}>
      <Row label="Type">
        <span className="pe-kind-inline">
          <DeviceKindIcon kind={d.kind} />
          {DEVICE_LABEL[d.kind]}
        </span>
      </Row>
      <Row label="Room">{room?.label || 'Unnamed room'}</Row>
      {opening && <Row label="Attached to">{KIND_LABEL[opening.kind]}</Row>}
      <div className="pe-entity">
        <label htmlFor={entityInput}>Home Assistant entity</label>
        <EntityPicker
          // Remount on undo/redo of the link too, so the field never shows a stale id.
          key={`${d.id}:${d.entityId ?? ''}`}
          id={entityInput}
          kind={d.kind}
          value={d.entityId ?? undefined}
          onChange={(entityId) =>
            dispatch({ type: 'setDeviceEntity', id: d.id, entityId: entityId ?? null })
          }
        />
      </div>
      <p className="pe-hint">
        {d.entityId
          ? 'Linked. The Home Assistant package binds this entity to the device in the model.'
          : 'Not linked. The device is in the 3D model, but Home Assistant will not control it.'}
        {d.kind === 'door' && ' Use a binary_sensor with device class door: on means open.'}
        {(d.kind === 'cover' || d.kind === 'sensor') &&
          ' The card binding for this type is not in the package yet; only the marker is exported.'}
      </p>
      <p className="pe-hint">
        {d.kind === 'door' ? 'It stays on its door.' : 'Drag to move it to another spot or room.'}
      </p>
      <div className="pe-buttons">
        <DeleteButton onClick={() => dispatch({ type: 'delete' })} />
      </div>
    </Panel>
  );
}
