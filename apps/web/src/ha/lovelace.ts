// Pure helpers for adding or replacing the project's floor3d-card in a Lovelace config.
// Ported from spikes/ha-push/src/lovelace.ts (docs/spikes/ha-push.md, "Add or replace rules").

export type Card = { type?: string; cards?: Card[]; [k: string]: unknown };
export type Section = { cards?: Card[]; [k: string]: unknown };
export type View = {
  path?: string;
  title?: string;
  type?: string;
  cards?: Card[];
  sections?: Section[];
  [k: string]: unknown;
};
export type LovelaceConfig = { views?: View[]; strategy?: unknown; [k: string]: unknown };

export const CARD_TYPE = 'custom:floor3d-card';
export const PROJECT_FOLDER_RE = /^[a-z0-9_-]{1,64}$/;

export const projectFolderUrl = (folder: string) => `/local/floorplan3d/${folder}/`;
export const viewPath = (folder: string) => `fp3d-${folder}`;

/** Our card: a floor3d-card whose `path` points into this project's folder. */
export function isOurCard(card: unknown, folder: string): boolean {
  if (!card || typeof card !== 'object') return false;
  const c = card as Card;
  return (
    c.type === CARD_TYPE && typeof c.path === 'string' && c.path.startsWith(projectFolderUrl(folder))
  );
}

export type UpsertAction = 'replaced' | 'added-view' | 'replaced-view';
export interface UpsertResult {
  config: LovelaceConfig;
  action: UpsertAction;
  removedDuplicates: number;
  /** Path of the view that holds the card. */
  viewPath: string | null;
}

type Slot = { list: Card[]; index: number; view: View };

function findSlots(list: Card[] | undefined, folder: string, view: View, out: Slot[]): void {
  if (!Array.isArray(list)) return;
  list.forEach((card, index) => {
    if (isOurCard(card, folder)) out.push({ list, index, view });
    else if (card && Array.isArray(card.cards)) findSlots(card.cards, folder, view, out); // stacks
  });
}

/**
 * Add or replace the project's floor3d-card. Never mutates the input.
 * - An existing card (any view, section or stack) is replaced in place; extra copies are removed.
 * - Otherwise the panel view `fp3d-<folder>` gets the card (added if missing).
 * The new card always wins: device links live in the project, so the card's entities come from it.
 */
export function upsertFloor3dCard(
  input: LovelaceConfig,
  folder: string,
  card: Card,
  opts: { viewTitle?: string; keepEntitiesIfNone?: boolean } = {},
): UpsertResult {
  if (!PROJECT_FOLDER_RE.test(folder)) throw new Error('Project folder must match [a-z0-9_-]{1,64}');
  if (input.strategy) {
    throw new Error('This dashboard is generated automatically (strategy), so it cannot be edited');
  }
  const config: LovelaceConfig = structuredClone(input);
  config.views = Array.isArray(config.views) ? config.views : [];

  const slots: Slot[] = [];
  for (const view of config.views) {
    findSlots(view.cards, folder, view, slots);
    for (const section of view.sections ?? []) findSlots(section.cards, folder, view, slots);
  }

  if (slots.length > 0) {
    const [first, ...dupes] = slots as [Slot, ...Slot[]];
    const old = first.list[first.index]!;
    const next: Card = { ...card };
    // Only while the card generator cannot fill entities (stand-in): do not wipe existing links.
    if (opts.keepEntitiesIfNone && !hasEntities(next) && hasEntities(old)) next.entities = old.entities;
    first.list[first.index] = next;
    // Back to front so indexes stay valid within each list.
    for (const d of dupes.reverse()) d.list.splice(d.index, 1);
    return {
      config,
      action: 'replaced',
      removedDuplicates: dupes.length,
      viewPath: first.view.path ?? null,
    };
  }

  const path = viewPath(folder);
  const existing = config.views.find((v) => v.path === path);
  if (existing) {
    existing.type = 'panel';
    existing.cards = [card];
    delete existing.sections;
    return { config, action: 'replaced-view', removedDuplicates: 0, viewPath: path };
  }
  config.views.push({
    title: opts.viewTitle ?? '3D house',
    path,
    icon: 'mdi:floor-plan',
    type: 'panel',
    cards: [card],
  });
  return { config, action: 'added-view', removedDuplicates: 0, viewPath: path };
}

function hasEntities(card: Card): boolean {
  return Array.isArray(card.entities) && card.entities.length > 0;
}

/** Counts our cards in a config (tests and the post-push check). */
export function countOurCards(config: LovelaceConfig, folder: string): number {
  const slots: Slot[] = [];
  for (const view of config.views ?? []) {
    findSlots(view.cards, folder, view, slots);
    for (const section of view.sections ?? []) findSlots(section.cards, folder, view, slots);
  }
  return slots.length;
}
