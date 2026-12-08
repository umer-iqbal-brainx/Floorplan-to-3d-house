/**
 * Stand-in for the Home Assistant entity picker owned by m3-connect (ticket M3-B). Same export
 * name and props; on merge, m3-connect's `ha/EntityPicker.tsx` and `ha/index.ts` replace these.
 * Plain typed entity id, validated against HA_ENTITY_ID, committed on Enter or blur.
 */
import { type DeviceKind, HA_ENTITY_ID } from '@floorplan/plan-schema';
import { useId, useState } from 'react';

export interface EntityPickerProps {
  kind: DeviceKind;
  /** Linked entity id, for example `light.kitchen`. */
  value?: string;
  /** Called with the new entity id, or undefined to unlink. */
  onChange(entityId?: string): void;
  /** Id for the input, so a surrounding `<label htmlFor>` works. */
  id?: string;
}

const PLACEHOLDER: Record<DeviceKind, string> = {
  light: 'light.kitchen',
  fan: 'fan.bedroom',
  ac: 'climate.living_room',
  tv: 'media_player.living_room_tv',
  switch: 'switch.desk_plug',
  sensor: 'binary_sensor.hall_motion',
  cover: 'cover.garage',
  door: 'binary_sensor.front_door',
};

export function EntityPicker({ kind, value, onChange, id }: EntityPickerProps) {
  const autoId = useId();
  const inputId = id ?? `${autoId}-input`;
  const errorId = `${autoId}-error`;
  const [text, setText] = useState(value ?? '');
  const [error, setError] = useState<string | null>(null);
  const commit = () => {
    const next = text.trim();
    if (next === '') {
      setError(null);
      if (value !== undefined) onChange(undefined);
      return;
    }
    if (!HA_ENTITY_ID.test(next)) {
      setError(`Use an entity id like ${PLACEHOLDER[kind]}.`);
      return;
    }
    setError(null);
    setText(next);
    if (next !== value) onChange(next);
  };
  return (
    <>
      <input
        id={inputId}
        type="text"
        value={text}
        placeholder={PLACEHOLDER[kind]}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={error !== null}
        aria-describedby={error ? errorId : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') {
            setText(value ?? '');
            setError(null);
          }
        }}
      />
      {error && (
        <span id={errorId} role="alert" className="pe-entity-error">
          {error}
        </span>
      )}
    </>
  );
}
