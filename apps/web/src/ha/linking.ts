/** What picking an entity for a device does (pure, so the entity picker's branches are tested). */

/** Where an entity is linked: `label` like "Light in Kitchen"; `here` = on this floor. */
export interface LinkedTo {
  label: string;
  here: boolean;
}

export type LinkStep =
  /** Already this device's entity: nothing to do. */
  | { kind: 'none' }
  /** Free entity: link it. */
  | { kind: 'link' }
  /**
   * Another device links it: ask first. `move` = offer "Move link" (same floor and the picker
   * can move links); otherwise offer "Link here too".
   */
  | { kind: 'ask'; to: LinkedTo; move: boolean };

export function linkStep(
  entityId: string,
  value: string | undefined,
  linked: ReadonlyMap<string, LinkedTo> | undefined,
  canMove: boolean,
): LinkStep {
  if (entityId === value) return { kind: 'none' };
  const to = linked?.get(entityId);
  if (!to) return { kind: 'link' };
  return { kind: 'ask', to, move: to.here && canMove };
}

/**
 * What Enter does in the entity picker. `query` is the typed text (null = not typed since the
 * list opened), `highlighted` the active option when the list shows, `listed` the ids the picker
 * knows, `chose` whether the user moved the highlight.
 * - typed text that exactly matches a listed entity, or with no option to pick: commit the text;
 * - other typed text, even a valid-looking id like `light.kit`: pick the highlighted option;
 * - nothing typed: pick the highlighted option only if the user moved to it.
 */
export function enterAction(
  query: string | null,
  highlighted: string | undefined,
  listed: ReadonlySet<string>,
  chose: boolean,
): { kind: 'pick'; entityId: string } | { kind: 'commit' } {
  const typed = query?.trim() ?? '';
  if (highlighted === undefined) return { kind: 'commit' };
  if (typed !== '') {
    return listed.has(typed) ? { kind: 'commit' } : { kind: 'pick', entityId: highlighted };
  }
  return query === null && chose ? { kind: 'pick', entityId: highlighted } : { kind: 'commit' };
}
