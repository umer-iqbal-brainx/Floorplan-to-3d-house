import { twoFloorFixture } from '@floorplan/geometry';
import type { Project } from '@floorplan/plan-schema';
import { describe, expect, it } from 'vitest';
import { HaHttpError } from './client';
import { HaProblem } from './errors';
import type { LovelaceConfig } from './lovelace';
import { deviceLinks, type PushDeps, pushToHa } from './push';

const project = {
  id: '0B3F2C1E-1111-4222-8333-944444444444',
  name: 'Test house',
  roof: { type: 'flat', pitchDeg: 0, overhangM: 0 },
  floors: [],
} as unknown as Project;
const folder = project.id.toLowerCase();

/** A fake HA: integration info, upload, dashboards and lovelace config in memory. */
function fakeHa(
  opts: {
    installed?: boolean;
    admin?: boolean;
    yaml?: boolean;
    config?: LovelaceConfig | null;
    /** Entity ids HA has (default: the two the two-floor fixture links). */
    entities?: string[];
  } = {},
) {
  const state = {
    config: opts.config === undefined ? ({ views: [] } as LovelaceConfig) : opts.config,
    uploads: [] as { path: string; size: number }[],
    saves: 0,
  };
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  let n = 0;
  const deps: PushDeps = {
    async fetch(path, init) {
      if (opts.installed === false) throw new HaHttpError(404, 'Not Found');
      if (path === '/api/floorplan3d_push/info') return json({ is_admin: opts.admin !== false });
      if (path.startsWith('/api/floorplan3d_push/upload')) {
        const size = ((init?.body as Blob) ?? new Blob()).size;
        state.uploads.push({ path, size });
        return json({ version: `v${++n}`, size, url: 'x' });
      }
      throw new Error(`unexpected ${path}`);
    },
    async ws<T>(msg: { type: string; [k: string]: unknown }): Promise<T> {
      switch (msg.type) {
        case 'lovelace/dashboards/list':
          return [
            { id: '1', url_path: 'floorplan-3d', title: 'Floor Plan 3D', mode: 'storage' },
            { id: '2', url_path: 'floor3d-spike', title: 'Spike', mode: 'yaml' },
          ] as T;
        case 'lovelace/config':
          if (state.config === null)
            throw { code: 'config_not_found', message: 'No config found.' };
          return structuredClone(state.config) as T;
        case 'get_states':
          return (opts.entities ?? ['light.living_room', 'binary_sensor.front_door']).map(
            (entity_id) => ({ entity_id, state: 'off' }),
          ) as T;
        case 'lovelace/config/save':
          state.config = msg.config as LovelaceConfig;
          state.saves++;
          return null as T;
      }
      throw new Error(`unexpected ${msg.type}`);
    },
    exportGlb: async () => new ArrayBuffer(64),
  };
  return { deps, state };
}

describe('pushToHa', () => {
  it('uploads to the project folder, adds the card, and re-push replaces it without duplicates', async () => {
    const { deps, state } = fakeHa();
    const steps: string[] = [];
    const first = await pushToHa(project, 'floorplan-3d', deps, (s) => steps.push(s));
    expect(steps).toEqual(['check', 'export', 'upload', 'card']);
    expect(state.uploads[0]!.path).toBe(`/api/floorplan3d_push/upload?project_id=${folder}`);
    expect(first).toMatchObject({
      action: 'added-view',
      version: 'v1',
      viewUrl: `/floorplan-3d/fp3d-${folder}`,
    });

    const second = await pushToHa(project, 'floorplan-3d', deps);
    expect(second.action).toBe('replaced');
    const views = state.config!.views!;
    expect(views).toHaveLength(1);
    expect(views[0]!.cards).toHaveLength(1);
    expect(views[0]!.cards![0]).toMatchObject({
      path: `/local/floorplan3d/${folder}/`,
      objfile: 'home.glb?v=v2',
    });
  });

  it('starts from an empty config on a new UI dashboard, but never takes over the default one', async () => {
    const { deps, state } = fakeHa({ config: null });
    await pushToHa(project, 'floorplan-3d', deps);
    expect(state.saves).toBe(1);

    const other = fakeHa({ config: null });
    await expect(pushToHa(project, null, other.deps)).rejects.toMatchObject({
      code: 'auto-dashboard',
    });
    expect(other.state.uploads).toHaveLength(0);
  });

  const failures: [string, Parameters<typeof fakeHa>[0], string | null][] = [
    ['integration missing', { installed: false }, 'floorplan-3d'],
    ['not admin', { admin: false }, 'floorplan-3d'],
    ['yaml dashboard', {}, 'floor3d-spike'],
    ['strategy dashboard', { config: { strategy: { type: 'x' } } }, 'floorplan-3d'],
  ];
  const codes = ['integration-missing', 'not-admin', 'yaml-dashboard', 'auto-dashboard'];

  it.each(failures.map((f, i) => [...f, codes[i]] as const))(
    'fails clearly before uploading: %s',
    async (_name, opts, target, code) => {
      const { deps, state } = fakeHa(opts);
      const err = await pushToHa(project, target, deps).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HaProblem);
      expect((err as HaProblem).code).toBe(code);
      expect(state.uploads).toHaveLength(0);
      expect(state.saves).toBe(0);
    },
  );

  it('checks the dashboard HA saved, not the config it was sent', async () => {
    const { deps, state } = fakeHa();
    const ws = deps.ws.bind(deps);
    deps.ws = async <T,>(msg: { type: string; [k: string]: unknown }): Promise<T> => {
      // HA keeps an older config: the card never lands.
      if (msg.type === 'lovelace/config/save') {
        state.saves++;
        return null as T;
      }
      return ws<T>(msg);
    };
    await expect(pushToHa(project, 'floorplan-3d', deps)).rejects.toMatchObject({
      code: 'unknown',
      message: expect.stringMatching(/exactly one card/),
    });
    expect(state.saves).toBe(1);
  });

  it('keeps dashboard edits made in HA while the model was built and uploaded', async () => {
    const { deps, state } = fakeHa({ config: { views: [{ path: 'home', cards: [] }] } });
    deps.exportGlb = async () => {
      state.config = { views: [{ path: 'home', cards: [{ type: 'markdown', content: 'new' }] }] };
      return new ArrayBuffer(64);
    };
    await pushToHa(project, 'floorplan-3d', deps);
    expect(state.config!.views![0]!.cards).toEqual([{ type: 'markdown', content: 'new' }]);
    expect(state.config!.views).toHaveLength(2);
  });

  it('replaces the card with the project device links and centres the camera on the house', async () => {
    const house = { ...twoFloorFixture(), id: project.id } as Project;
    const old = {
      type: 'custom:floor3d-card',
      path: `/local/floorplan3d/${folder}/`,
      objfile: 'home.glb?v=old',
      entities: [{ entity: 'light.stale', type3d: 'light', object_id: 'Light_Gone' }],
    };
    const { deps, state } = fakeHa({ config: { views: [{ path: 'x', cards: [old] }] } });
    await pushToHa(house, 'floorplan-3d', deps);
    const card = state.config!.views![0]!.cards![0]! as Record<string, unknown> & {
      entities: { entity: string }[];
      camera_target: { x: number; y: number; z: number };
    };
    expect(card.objfile).toBe('home.glb?v=v1');
    // Links come from the project: the stale one is gone, the fixture's light and door are in.
    // A device can have several entries (the light, plus a click gesture on its base), so
    // compare the distinct entities.
    expect([...new Set(card.entities.map((e) => e.entity))].sort()).toEqual([
      'binary_sensor.front_door',
      'light.living_room',
    ]);
    // Not the card's default (0, 0, 0): the orbit centre is on the model.
    expect(card.camera_target).toBeDefined();
    expect(Math.abs(card.camera_target.x) + Math.abs(card.camera_target.z)).toBeGreaterThan(0);
  });

  it('leaves entities HA does not have off the card and reports them', async () => {
    const house = { ...twoFloorFixture(), id: project.id } as Project;
    // The door sensor's entity is gone: floor3d-card would stop drawing the model on it.
    const { deps, state } = fakeHa({ entities: ['light.living_room'] });
    const result = await pushToHa(house, 'floorplan-3d', deps);
    const card = state.config!.views![0]!.cards![0]! as { entities: { entity: string }[] };
    // Only the light is left: its light entry and the click gesture on its base.
    expect(new Set(card.entities.map((e) => e.entity))).toEqual(new Set(['light.living_room']));
    expect(result.missingEntities).toEqual(['binary_sensor.front_door']);
  });

  it('reports an oversize upload', async () => {
    const { deps } = fakeHa();
    const base = deps.fetch;
    deps.fetch = async (path, init) => {
      if (path.includes('upload')) throw new HaHttpError(413, 'Upload larger than 20971520 bytes');
      return base(path, init);
    };
    await expect(pushToHa(project, 'floorplan-3d', deps)).rejects.toMatchObject({
      code: 'too-large',
    });
  });
});

describe('deviceLinks', () => {
  it('counts linked devices over all floors', () => {
    expect(deviceLinks(twoFloorFixture())).toEqual({ linked: 2, total: 2 });
  });
});
