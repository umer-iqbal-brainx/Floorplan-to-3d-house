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
import { type LinkStep, type LinkedTo, enterAction, linkStep } from './linking';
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
  /** Entities other devices already link, with where: shown as "Linked to ...". */
  linked?: ReadonlyMap<string, LinkedTo>;
  /**
   * Moves a link from another device on this floor to this one (one undo step). Without it,
   * picking an entity linked on this floor only links it here too.
   */
  onMove?(entityId: string): void;
}

export type { LinkedTo };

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
export function EntityPicker({
  kind,
  value,
  onChange,
  id,
  suggest,
  linked,
  onMove,
}: EntityPickerProps) {
  const { status, entities, client } = useHa();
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
  // A new value (picked here, or set by undo and redo) drops half-typed text, without a remount
  // that would take the focus away.
  const [shownValue, setShownValue] = useState(value);
  if (shownValue !== value) {
    setShownValue(value);
    setQuery(null);
    setError(null);
  }
  /** An entity linked to another device, waiting for "Move link" or "Cancel". */
  const [confirm, setConfirm] = useState<
    (Extract<LinkStep, { kind: 'ask' }> & { entityId: string }) | null
  >(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  /**
   * "Updated" shows on the Refresh button for a moment after a refresh the user asked for
   * worked (not after the client's own refreshes on connect and reconnect).
   */
  const [refreshed, setRefreshed] = useState(false);
  const refreshedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(refreshedTimer.current), []);
  const onRefresh = async () => {
    clearTimeout(refreshedTimer.current);
    setRefreshed(false);
    await client.refreshEntities();
    if (client.getSnapshot().entities.error) return;
    setRefreshed(true);
    refreshedTimer.current = setTimeout(() => setRefreshed(false), 2000);
  };
  // The question takes focus (its first button), so keyboard and screen reader users get it.
  useEffect(() => {
    confirmRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [confirm]);
  const listRef = useRef<HTMLDivElement>(null);

  const connected = status.state === 'connected' && entities.list !== null;
  const all = useMemo(
    () => (entities.list ?? []).filter((e) => entityFitsKind(e, kind)),
    [entities.list, kind],
  );
  const listedIds = useMemo(() => new Set(all.map((e) => e.entityId)), [all]);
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
    // Free entities first in each group; ones another device links sink to the bottom.
    const taken = (e: HaEntity) => (e.entityId !== value && linked?.has(e.entityId) ? 1 : 0);
    const freeFirst = (gs: EntityGroup[]) =>
      gs.map((g) => ({ ...g, entities: [...g.entities].sort((a, b) => taken(a) - taken(b)) }));
    if (q !== '' || inRoom.length === 0) return freeFirst(groupEntities(found));
    const top = new Set(inRoom.map((x) => x.entity));
    const lead: EntityGroup = {
      key: 'suggested',
      label: 'Suggested for this room',
      entities: [...top],
    };
    return freeFirst([lead, ...groupEntities(found.filter((e) => !top.has(e)))]);
  }, [all, query, suggestions, linked, value]);
  const flat = useMemo(() => groups.flatMap((g) => g.entities), [groups]);
  const showList = open && connected;

  useEffect(() => {
    if (!showList) return;
    const el = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, showList]);

  /** Links `entityId`, or first asks when another device already links it. */
  const choose = (entityId: string) => {
    setQuery(null);
    setOpen(false);
    setError(null);
    const step = linkStep(entityId, value, linked, onMove !== undefined);
    if (step.kind === 'link') onChange(entityId);
    else if (step.kind === 'ask') setConfirm({ ...step, entityId });
  };
  const pick = (e: HaEntity) => choose(e.entityId);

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
    choose(typed);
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
      const choice = showList ? flat[active] : undefined;
      const action = enterAction(query, choice?.entityId, listedIds, chose);
      if (action.kind === 'pick') choose(action.entityId);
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
    if (entities.error) hint = `Could not refresh the list: ${entities.error.message}`;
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
      <div className="ha-picker-hintrow">
        <p id={hintId} className="ha-picker-hint" data-error={error !== null} aria-live="polite">
          {error ?? hint}
        </p>
        {status.state === 'connected' ? (
          <button
            type="button"
            className="btn btn-quiet ha-picker-refresh"
            disabled={entities.loading}
            aria-busy={entities.loading}
            title="Load the entity list from Home Assistant again"
            onClick={() => void onRefresh()}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              aria-hidden="true"
              data-spin={entities.loading || undefined}
            >
              <path
                d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span aria-live="polite">
              {entities.loading ? 'Refreshing...' : refreshed ? 'Updated' : 'Refresh'}
            </span>
          </button>
        ) : null}
      </div>
      {confirm ? (
        <div
          ref={confirmRef}
          className="ha-confirm"
          role="alertdialog"
          aria-labelledby={`${autoId}-confirm`}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            setConfirm(null);
          }}
        >
          <p id={`${autoId}-confirm`} className="ha-confirm-text">
            <strong>{all.find((e) => e.entityId === confirm.entityId)?.name ?? confirm.entityId}</strong>{' '}
            is already linked to {confirm.to.label}.{' '}
            {confirm.move
              ? 'Move the link to this device?'
              : 'Unlink it there first, or link it here too.'}
          </p>
          <div className="ha-confirm-actions">
            {confirm.move && onMove ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onMove(confirm.entityId);
                  setConfirm(null);
                }}
              >
                Move link
              </button>
            ) : (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  onChange(confirm.entityId);
                  setConfirm(null);
                }}
              >
                Link here too
              </button>
            )}
            <button type="button" className="btn btn-quiet" onClick={() => setConfirm(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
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
                const to = e.entityId === value ? undefined : linked?.get(e.entityId);
                return (
                  <div
                    key={e.entityId}
                    id={optionId(listId, e)}
                    role="option"
                    aria-selected={e.entityId === value}
                    data-active={i === active}
                    data-linked={to ? true : undefined}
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
                    {to ? (
                      <span className="ha-picker-linked">
                        <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                          />
                        </svg>
                        Linked to {to.label}
                      </span>
                    ) : null}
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
