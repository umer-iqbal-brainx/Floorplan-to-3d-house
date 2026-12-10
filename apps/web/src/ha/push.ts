import type { Project } from '@floorplan/plan-schema';
import { HaHttpError } from './client';
import { HaProblem, toHaProblem } from './errors';
import {
  type LovelaceConfig,
  type UpsertAction,
  countOurCards,
  upsertFloor3dCard,
} from './lovelace';
import {
  type CardModelRef,
  type Floor3dCardConfig,
  buildCardConfig,
  cardModelRef,
  haProjectFolder,
} from '@floorplan/ha-card';

/** A Lovelace dashboard as `lovelace/dashboards/list` returns it. */
export interface HaDashboard {
  id: string;
  url_path: string;
  title: string;
  mode: 'storage' | 'yaml';
  require_admin?: boolean;
}

/** Where to put the card: a dashboard `url_path`, or null for the default dashboard. */
export type DashboardTarget = string | null;

export const PUSH_STEPS = ['check', 'export', 'upload', 'card'] as const;
export type PushStep = (typeof PUSH_STEPS)[number];

export interface PushResult {
  action: UpsertAction;
  removedDuplicates: number;
  version: string;
  byteSize: number;
  /** App-relative HA path of the view with the card, like `/floorplan-3d/fp3d-<id>`. */
  viewUrl: string;
  /**
   * Linked entity ids Home Assistant does not have, left out of the card: floor3d-card stops
   * drawing the whole model when one bound entity has no state (a door throws).
   */
  missingEntities: string[];
}

/** What the push needs from the outside world (tests pass fakes). */
export interface PushDeps {
  fetch(path: string, init?: RequestInit): Promise<Response>;
  ws<T>(msg: { type: string; [k: string]: unknown }): Promise<T>;
  /** GLB of the project, built with HA_GLB_OPTIONS. */
  exportGlb(project: Project): Promise<ArrayBuffer>;
  buildCard?(project: Project, model: CardModelRef): Floor3dCardConfig;
}

interface UploadResponse {
  version: string;
  size: number;
  url: string;
}

const isConfigNotFound = (err: unknown) =>
  !!err && typeof err === 'object' && (err as { code?: unknown }).code === 'config_not_found';

/**
 * One-click push (docs/ha-connect.md):
 * 1. check: integration installed, admin, dashboard writable (UI-managed, not auto-generated);
 * 2. export the GLB;
 * 3. upload it through the companion integration to `/config/www/floorplan3d/<id>/home.glb`;
 * 4. add or replace the project's floor3d-card on the dashboard (`lovelace/config/save`).
 * The card's `objfile` carries the content hash (`home.glb?v=<sha>`), so re-pushes bust HA's
 * 31-day cache. Re-push replaces the one card in place; device links come from the project.
 */
export async function pushToHa(
  project: Project,
  target: DashboardTarget,
  deps: PushDeps,
  onStep: (step: PushStep) => void = () => undefined,
): Promise<PushResult> {
  const folder = haProjectFolder(project.id);

  onStep('check');
  await checkIntegration(deps);
  // Validate the dashboard before uploading, so a dashboard we cannot write leaves no upload.
  await readDashboard(target, deps);
  const known = await entityIds(deps);

  onStep('export');
  const glb = await deps.exportGlb(project);

  onStep('upload');
  const uploaded = await upload(folder, glb, deps);

  onStep('card');
  const built = (deps.buildCard ?? buildCardConfig)(
    project,
    cardModelRef(project.id, uploaded.version),
  );
  const { card, missing } = withoutMissingEntities(built, known);
  // Read again right before saving, so edits made in HA meanwhile are kept.
  const current = await readDashboard(target, deps);
  let result;
  try {
    result = upsertFloor3dCard(current, folder, card, { viewTitle: project.name });
  } catch (err) {
    throw new HaProblem('auto-dashboard', (err as Error).message);
  }
  try {
    await deps.ws({ type: 'lovelace/config/save', url_path: target, config: result.config });
  } catch (err) {
    throw saveProblem(err);
  }
  // Check what HA stored, not what was sent: a save racing another edit could lose the card
  // or leave a second one.
  let saved: LovelaceConfig;
  try {
    saved = await deps.ws<LovelaceConfig>({ type: 'lovelace/config', url_path: target, force: false });
  } catch (err) {
    throw toHaProblem(err);
  }
  if (countOurCards(saved, folder) !== 1) {
    throw new HaProblem(
      'unknown',
      'The dashboard did not end up with exactly one card for this project. Push again.',
    );
  }
  const dash = target ?? 'lovelace';
  return {
    action: result.action,
    removedDuplicates: result.removedDuplicates,
    version: uploaded.version,
    byteSize: uploaded.size,
    viewUrl: result.viewPath ? `/${dash}/${result.viewPath}` : `/${dash}`,
    missingEntities: missing,
  };
}

/** Entity ids Home Assistant has now. */
async function entityIds(deps: PushDeps): Promise<Set<string>> {
  try {
    const states = await deps.ws<Array<{ entity_id: string }>>({ type: 'get_states' });
    return new Set(states.map((s) => s.entity_id));
  } catch (err) {
    throw toHaProblem(err);
  }
}

/** The card without entities HA does not have, and those entity ids (each once, sorted). */
export function withoutMissingEntities(
  card: Floor3dCardConfig,
  known: ReadonlySet<string>,
): { card: Floor3dCardConfig; missing: string[] } {
  const missing = [...new Set(card.entities.map((e) => e.entity))].filter((id) => !known.has(id));
  if (missing.length === 0) return { card, missing };
  return {
    card: { ...card, entities: card.entities.filter((e) => known.has(e.entity)) },
    missing: missing.sort(),
  };
}

async function checkIntegration(deps: PushDeps) {
  let info: { is_admin?: boolean };
  try {
    info = (await (await deps.fetch('/api/floorplan3d_push/info')).json()) as typeof info;
  } catch (err) {
    if (err instanceof HaHttpError && err.status === 404) {
      throw new HaProblem(
        'integration-missing',
        'The Floor Plan 3D Push integration is not installed in Home Assistant. Install it (docs/ha-connect.md, step 2), add floorplan3d_push: to configuration.yaml and restart Home Assistant.',
      );
    }
    throw toHaProblem(err);
  }
  if (info.is_admin !== true) {
    throw new HaProblem(
      'not-admin',
      'Pushing needs a Home Assistant administrator. Connect with an admin account or an admin token.',
    );
  }
}

/** Reads the dashboard config, refusing YAML-mode and auto-generated dashboards. */
export async function readDashboard(
  target: DashboardTarget,
  deps: PushDeps,
): Promise<LovelaceConfig> {
  if (target !== null) {
    const list = await deps.ws<HaDashboard[]>({ type: 'lovelace/dashboards/list' });
    const dash = list.find((d) => d.url_path === target);
    if (!dash) {
      throw new HaProblem('unknown', `Dashboard /${target} no longer exists. Pick another one.`);
    }
    if (dash.mode === 'yaml') throw yamlProblem(dash.title);
  }
  try {
    const config = await deps.ws<LovelaceConfig>({
      type: 'lovelace/config',
      url_path: target,
      force: false,
    });
    if (config.strategy) throw autoProblem(target);
    return config;
  } catch (err) {
    if (err instanceof HaProblem) throw err;
    if (!isConfigNotFound(err)) throw toHaProblem(err);
    // No stored config: HA shows a generated view. The default dashboard is the user's
    // Overview, so never take it over. Another UI dashboard without a config was never edited
    // (for example just created here), so starting from an empty config loses nothing.
    if (target === null) throw autoProblem(target);
    return { views: [] };
  }
}

const yamlProblem = (title: string) =>
  new HaProblem(
    'yaml-dashboard',
    `"${title}" is managed in YAML, so the app cannot edit it. Pick a UI-managed dashboard, or use the zip export and paste the card YAML yourself.`,
  );

const autoProblem = (target: DashboardTarget) =>
  new HaProblem(
    'auto-dashboard',
    `${target === null ? 'The default dashboard (Overview)' : `/${target}`} is generated automatically by Home Assistant. Create a Floor Plan 3D dashboard here, or take control of it in Home Assistant (Edit dashboard, then Take control) and push again.`,
  );

function saveProblem(err: unknown): HaProblem {
  const p = toHaProblem(err);
  if (p.code === 'unknown' && /yaml/i.test(p.message)) {
    return new HaProblem('yaml-dashboard', `${p.message}. Pick a UI-managed dashboard.`);
  }
  return p;
}

async function upload(folder: string, glb: ArrayBuffer, deps: PushDeps): Promise<UploadResponse> {
  try {
    const res = await deps.fetch(
      `/api/floorplan3d_push/upload?project_id=${encodeURIComponent(folder)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'model/gltf-binary' },
        body: new Blob([glb], { type: 'model/gltf-binary' }),
      },
    );
    return (await res.json()) as UploadResponse;
  } catch (err) {
    if (err instanceof HaHttpError) {
      if (err.status === 413) {
        throw new HaProblem(
          'too-large',
          `The model is too large for Home Assistant: ${err.message}`,
        );
      }
      if (err.status === 403) {
        throw new HaProblem('not-admin', 'Uploading needs a Home Assistant administrator.');
      }
      if (err.status === 404) {
        throw new HaProblem(
          'integration-missing',
          'The Floor Plan 3D Push integration is not loaded.',
        );
      }
      throw new HaProblem('unknown', `Upload failed: ${err.message}`);
    }
    throw toHaProblem(err);
  }
}

/** Creates the app's own UI dashboard, `/floorplan-3d` (url_path needs a hyphen). */
export async function createAppDashboard(deps: Pick<PushDeps, 'ws'>): Promise<HaDashboard> {
  try {
    return await deps.ws<HaDashboard>({
      type: 'lovelace/dashboards/create',
      url_path: APP_DASHBOARD,
      title: 'Floor Plan 3D',
      icon: 'mdi:floor-plan',
      show_in_sidebar: true,
      require_admin: false,
      mode: 'storage',
    });
  } catch (err) {
    throw toHaProblem(err);
  }
}

export const APP_DASHBOARD = 'floorplan-3d';

/** Devices over all floors, and how many are linked to an entity (Push and Export panels). */
export function deviceLinks(project: Project): { total: number; linked: number } {
  const devices = project.floors.flatMap((f) => f.plan.devices);
  return { total: devices.length, linked: devices.filter((d) => d.entityId).length };
}
