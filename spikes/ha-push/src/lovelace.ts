// Pure helpers for adding or replacing the floor3d-card in a Lovelace config.
// No DOM, no network: unit tested in lovelace.test.ts.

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

export const CARD_TYPE = "custom:floor3d-card";

export const PROJECT_ID_RE = /^[a-z0-9_-]{1,64}$/;

export function projectFolder(projectId: string): string {
  return `/local/floorplan3d/${projectId}/`;
}

export function viewPath(projectId: string): string {
  return `fp3d-${projectId}`;
}

/** Our card is a floor3d-card whose `path` points into this project's folder. */
export function isOurCard(card: unknown, projectId: string): boolean {
  if (!card || typeof card !== "object") return false;
  const c = card as Card;
  return c.type === CARD_TYPE && typeof c.path === "string" && c.path.startsWith(projectFolder(projectId));
}

export type UpsertResult = {
  config: LovelaceConfig;
  action: "replaced" | "added-view" | "replaced-view";
  removedDuplicates: number;
};

type Slot = { list: Card[]; index: number };

function findSlots(list: Card[] | undefined, projectId: string, out: Slot[]): void {
  if (!Array.isArray(list)) return;
  list.forEach((card, index) => {
    if (isOurCard(card, projectId)) out.push({ list, index });
    else if (card && Array.isArray(card.cards)) findSlots(card.cards, projectId, out); // stacks
  });
}

/**
 * Add or replace the project's floor3d-card.
 * - An existing card (any view, section or stack) is replaced in place. Extra copies are removed.
 * - If `keepEntities` and the new card has no entities, the old card's entities are kept.
 * - Otherwise a panel view `fp3d-<projectId>` is added (or its cards replaced).
 * Never mutates the input.
 */
export function upsertFloor3dCard(
  input: LovelaceConfig,
  projectId: string,
  card: Card,
  opts: { viewTitle?: string; keepEntities?: boolean } = {},
): UpsertResult {
  if (!PROJECT_ID_RE.test(projectId)) throw new Error("project_id must match [a-z0-9_-]{1,64}");
  if (input.strategy) {
    throw new Error("Dashboard uses a strategy (auto-generated). Take control in HA or pick another dashboard.");
  }
  const config: LovelaceConfig = structuredClone(input);
  config.views = Array.isArray(config.views) ? config.views : [];

  const slots: Slot[] = [];
  for (const view of config.views) {
    findSlots(view.cards, projectId, slots);
    for (const section of view.sections ?? []) findSlots(section.cards, projectId, slots);
  }

  if (slots.length > 0) {
    const [first, ...dupes] = slots;
    const old = first.list[first.index];
    const next = { ...card };
    if (opts.keepEntities && !hasEntities(next) && hasEntities(old)) next.entities = old.entities;
    first.list[first.index] = next;
    // remove duplicates back to front so indexes stay valid within each list
    for (const d of dupes.reverse()) d.list.splice(d.index, 1);
    return { config, action: "replaced", removedDuplicates: dupes.length };
  }

  const path = viewPath(projectId);
  const existing = config.views.find((v) => v.path === path);
  if (existing) {
    existing.type = "panel";
    existing.cards = [card];
    delete existing.sections;
    return { config, action: "replaced-view", removedDuplicates: 0 };
  }
  config.views.push({
    title: opts.viewTitle ?? `3D ${projectId}`,
    path,
    icon: "mdi:floor-plan",
    type: "panel",
    cards: [card],
  });
  return { config, action: "added-view", removedDuplicates: 0 };
}

function hasEntities(card: Card): boolean {
  return Array.isArray(card.entities) && card.entities.length > 0;
}

/** Fill ${PATH}, ${OBJFILE}, ${NAME}, ${URL} in a JSON card template. */
export function renderCardTemplate(
  template: string,
  vars: { PATH: string; OBJFILE: string; NAME: string; URL: string },
): Card {
  const filled = template.replace(/\$\{(PATH|OBJFILE|NAME|URL)\}/g, (_m, k: keyof typeof vars) =>
    JSON.stringify(vars[k]).slice(1, -1),
  );
  const card = JSON.parse(filled) as Card;
  if (card.type !== CARD_TYPE) throw new Error(`card type must be ${CARD_TYPE}`);
  return card;
}
