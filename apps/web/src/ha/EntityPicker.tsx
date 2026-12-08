import { type DeviceKind, HA_ENTITY_ID } from '@floorplan/plan-schema';
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  type EntityGroup,
  type HaEntity,
  NO_AREA,
  entityFitsKind,
  groupEntities,
  matchesQuery,
} from './entities';
import { suggestEntities } from './suggest';
import { useHa } from './useHa';
import './ha.css';

export interface EntityPickerProps {
  kind: DeviceKind;
  /** Linked entity id, for example `light.kitchen`. */
  value?: string;
  /** Called with the new entity id, or undefined to unlink. */
  onChange(entityId?: string): void;
  /** Id for the input, so a surrounding `<label htmlFor>` works. */
  id?: string;
  /**
   * Suggest entities for the device's room: `roomLabel` is the room's name, `taken` the entity
   * ids other devices already link.
   */
  suggest?: { roomLabel: string | null; taken: ReadonlySet<string> };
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

const KIND_HINT: Record<DeviceKind, string> = {
  light: 'lights',
  fan: 'fans',
  ac: 'air conditioners',
  tv: 'TVs and media players',
  switch: 'switches',
  sensor: 'sensors',
  cover: 'covers',
  door: 'door sensors',
};

const MAX_OPTIONS = 200;

/**
 * Searchable Home Assistant entity picker for a device. Lists entities that fit the device kind,
 * grouped by area, with friendly names. Without a connection it is a plain entity id field.
 * Any valid typed id is accepted, so a link can point at an entity HA does not show yet.
 */
export function EntityPicker({ kind, value, onChange, id, suggest }: EntityPickerProps) {
  const { status, entities } = useHa();
  const autoId = useId();
  const inputId = id ?? `${autoId}-input`;
  const listId = `${autoId}-list`;
  const hintId = `${autoId}-hint`;
  const [query, setQuery] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  /** The user moved the highlight with the arrows or the mouse since the list opened. */
  const [chose, setChose] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const connected = status.state === 'connected' && entities.list !== null;
  const all = useMemo(
    () => (entities.list ?? []).filter((e) => entityFitsKind(e, kind)),
    [entities.list, kind],
  );
  const current = value ? all.find((e) => e.entityId === value) : undefined;
  const text = query ?? value ?? '';

  const suggestions = useMemo(
    () =>
      suggest && connected
        ? suggestEntities(all, { kind }, suggest.roomLabel, suggest.taken).filter(
            (x) => x.entity.entityId !== value,
          )
        : [],
    [all, kind, suggest, connected, value],
  );
  /** Linking this one takes one click: its room matches and the device is not linked yet. */
  const offer = !value && suggestions[0]?.strong ? suggestions[0].entity : undefined;

  const groups = useMemo(() => {
    const q = query ?? '';
    const found = all.filter((e) => matchesQuery(e, q)).slice(0, MAX_OPTIONS);
    // Before typing, the suggestions lead the list (and are not repeated under their area).
    const inRoom = suggestions.filter((x) => x.inRoom);
    if (q !== '' || inRoom.length === 0) return groupEntities(found);
    const top = new Set(inRoom.map((x) => x.entity));
    const lead: EntityGroup = {
      key: 'suggested',
      label: 'Suggested for this room',
      entities: [...top],
    };
    return [lead, ...groupEntities(found.filter((e) => !top.has(e)))];
  }, [all, query, suggestions]);
  const flat = useMemo(() => groups.flatMap((g) => g.entities), [groups]);
  const showList = open && connected;

  useEffect(() => {
    if (!showList) return;
    const el = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, showList]);

  const pick = (e: HaEntity) => {
    setQuery(null);
    setOpen(false);
    setError(null);
    if (e.entityId !== value) onChange(e.entityId);
  };

  /** Commits typed text: empty unlinks, a valid id links, anything else shows an error. */
  const commitTyped = () => {
    if (query === null) return;
    const typed = query.trim();
    if (typed === '') {
      setQuery(null);
      setError(null);
      if (value !== undefined) onChange(undefined);
      return;
    }
    if (!HA_ENTITY_ID.test(typed)) {
      setError(`Not an entity id. Use domain.name, like ${PLACEHOLDER[kind]}.`);
      return;
    }
    setQuery(null);
    setError(null);
    if (typed !== value) onChange(typed);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!connected) return;
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setChose(true);
      setActive((i) => (flat.length ? (i + step + flat.length) % flat.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // A complete typed id wins; otherwise the highlighted option; otherwise validate the text.
      const typed = query?.trim() ?? '';
      const choice = showList ? flat[active] : undefined;
      if (choice && !HA_ENTITY_ID.test(typed) && typed !== '') pick(choice);
      // Nothing typed: only an option the user highlighted replaces the current link.
      else if (choice && query === null && chose) pick(choice);
      else {
        commitTyped();
        setOpen(false);
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.stopPropagation();
        setOpen(false);
      } else {
        setQuery(null);
        setError(null);
      }
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  const activeOptionId = showList && flat[active] ? optionId(listId, flat[active]) : undefined;

  let hint: string;
  if (connected) {
    hint = all.length
      ? current
        ? `${current.name}${current.areaName ? `, in ${current.areaName}` : ''}`
        : `${all.length} ${KIND_HINT[kind]} in Home Assistant. Type to search, or enter an id.`
      : `Home Assistant has no ${KIND_HINT[kind]}. Enter an id to link one later.`;
    if (value && !current) hint = 'Not found in Home Assistant. Check the id.';
  } else if (status.state === 'connecting' || status.state === 'loading' || entities.loading) {
    hint = 'Loading entities from Home Assistant...';
  } else {
    hint = 'Not connected to Home Assistant. Type the entity id.';
  }

  return (
    <div className="ha-picker" data-open={showList}>
      <input
        id={inputId}
        className="input ha-picker-input"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeOptionId}
        aria-describedby={hintId}
        aria-invalid={error !== null}
        autoComplete="off"
        spellCheck={false}
        placeholder={PLACEHOLDER[kind]}
        value={text}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
          setError(null);
        }}
        onFocus={() => {
          if (!connected) return;
          setChose(false);
          setOpen(true);
        }}
        onClick={() => connected && setOpen(true)}
        onBlur={(e) => {
          if (listRef.current?.contains(e.relatedTarget as Node | null)) return;
          setOpen(false);
          commitTyped();
        }}
        onKeyDown={onKeyDown}
      />
      {value ? (
        <button
          type="button"
          className="ha-picker-clear"
          aria-label="Unlink entity"
          onClick={() => {
            setQuery(null);
            setError(null);
            onChange(undefined);
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" />
          </svg>
        </button>
      ) : null}
      <p id={hintId} className="ha-picker-hint" data-error={error !== null} aria-live="polite">
        {error ?? hint}
      </p>
      {offer && !showList ? (
        <div className="ha-suggest">
          <span className="ha-suggest-text">
            Suggested: <strong>{offer.name}</strong>{' '}
            <span className="ha-picker-meta">{offer.entityId}</span>
          </span>
          <button
            type="button"
            className="btn btn-quiet ha-suggest-link"
            onClick={() => pick(offer)}
          >
            Link
          </button>
        </div>
      ) : null}
      <div
        ref={listRef}
        id={listId}
        role="listbox"
        aria-label={`Home Assistant ${KIND_HINT[kind]}`}
        className="ha-picker-list"
        hidden={!showList}
        tabIndex={-1}
      >
        {flat.length === 0 ? (
          <p className="ha-picker-empty">
            No {KIND_HINT[kind]} match. Press Enter to use the id as typed.
          </p>
        ) : (
          groups.map((g) => (
            <div key={g.key} role="group" aria-labelledby={`${listId}-${g.key}`}>
              <p id={`${listId}-${g.key}`} className="ha-picker-group">
                {g.label}
              </p>
              {g.entities.map((e) => {
                const i = flat.indexOf(e);
                return (
                  <div
                    key={e.entityId}
                    id={optionId(listId, e)}
                    role="option"
                    aria-selected={e.entityId === value}
                    data-active={i === active}
                    className="ha-picker-option"
                    onMouseDown={(ev) => ev.preventDefault()}
                    onMouseEnter={() => {
                      setActive(i);
                      setChose(true);
                    }}
                    onClick={() => pick(e)}
                  >
                    <span className="ha-picker-name">{e.name}</span>
                    <span className="ha-picker-meta">
                      {e.entityId}
                      {e.areaName ? null : <span className="sr-only">, {NO_AREA}</span>}
                    </span>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

const optionId = (listId: string, e: HaEntity) => `${listId}-${e.entityId.replace(/\./g, '-')}`;
