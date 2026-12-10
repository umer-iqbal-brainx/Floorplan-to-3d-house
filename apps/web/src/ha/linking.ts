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
