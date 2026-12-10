import { exportGlb } from '@floorplan/geometry';
import type { Project } from '@floorplan/plan-schema';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { HA_GLB_OPTIONS } from '@floorplan/ha-card';
import { HaProblem, toHaProblem } from './errors';
import {
  APP_DASHBOARD,
  type HaDashboard,
  PUSH_STEPS,
  type PushResult,
  type PushStep,
  createAppDashboard,
  deviceLinks,
  pushToHa,
} from './push';
import { type RoomSyncResult, syncHaRooms } from './rooms';
import { useHa } from './useHa';
import './ha.css';

const STEP_LABEL: Record<PushStep, string> = {
  check: 'Check Home Assistant and the dashboard',
  export: 'Build the model',
  upload: 'Upload the model',
  card: 'Add the card to the dashboard',
};

const DEFAULT_DASHBOARD = '';
const choiceKey = (projectId: string) => `fp3d-ha-dashboard-${projectId}`;

function loadChoice(projectId: string): string | null {
  try {
    return localStorage.getItem(choiceKey(projectId));
  } catch {
    return null;
  }
}

function saveChoice(projectId: string, value: string) {
  try {
    localStorage.setItem(choiceKey(projectId), value);
  } catch {
    /* storage blocked: the choice just is not remembered */
  }
}

type Run =
  | { state: 'idle' }
  | { state: 'running'; step: PushStep }
  | {
      state: 'done';
      result: PushResult;
      dashboardTitle: string;
      /** Floors and rooms sync: null when off, `error` when it failed after the push. */
      rooms: RoomSyncResult | { error: string } | null;
    }
  | { state: 'failed'; step: PushStep; problem: HaProblem };

/**
 * Sidebar "Home Assistant" section: pick a UI dashboard and push the model plus floor3d-card in
 * one click. Re-push replaces the card in place; device links come from the project.
 */
export function PushPanel({ project }: { project: Project }) {
  const { status, client } = useHa();
  const connected = status.state === 'connected';
  const [dashboards, setDashboards] = useState<HaDashboard[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [choice, setChoice] = useState<string>(() => loadChoice(project.id) ?? APP_DASHBOARD);
  const [run, setRun] = useState<Run>({ state: 'idle' });
  const [creating, setCreating] = useState(false);
  const [syncRooms, setSyncRooms] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const links = useMemo(() => deviceLinks(project), [project]);

  const loadDashboards = useCallback(async () => {
    try {
      setDashboards(await client.ws<HaDashboard[]>({ type: 'lovelace/dashboards/list' }));
      setListError(null);
    } catch (err) {
      setListError(toHaProblem(err).message);
    }
  }, [client]);

  useEffect(() => {
    if (!connected) return;
    let live = true;
    client.ws<HaDashboard[]>({ type: 'lovelace/dashboards/list' }).then(
      (list) => {
        if (!live) return;
        setDashboards(list);
        setListError(null);
      },
      (err: unknown) => live && setListError(toHaProblem(err).message),
    );
    return () => {
      live = false;
    };
  }, [connected, client]);

  const ownExists = dashboards?.some((d) => d.url_path === APP_DASHBOARD) ?? false;
  const selected = dashboards?.find((d) => d.url_path === choice);
  // A remembered choice that no longer exists falls back to the default dashboard.
  const effective = choice === DEFAULT_DASHBOARD || selected ? choice : DEFAULT_DASHBOARD;
  const selectedIsYaml = selected?.mode === 'yaml';
  // Until the list is in, a chosen dashboard cannot be checked: never fall back to Overview then.
  // A list that failed to load is not awaited: the select shows Overview, which still works.
  const waitingForList = dashboards === null && listError === null && choice !== DEFAULT_DASHBOARD;

  const choose = (value: string) => {
    setChoice(value);
    saveChoice(project.id, value);
    setRun({ state: 'idle' });
  };

  const onCreate = async () => {
    setCreating(true);
    try {
      await createAppDashboard(client);
      await loadDashboards();
      choose(APP_DASHBOARD);
    } catch (err) {
      setListError(toHaProblem(err).message);
    } finally {
      setCreating(false);
    }
  };

  const onPush = async () => {
    let step: PushStep = 'check';
    setRun({ state: 'running', step });
    const target = effective === DEFAULT_DASHBOARD ? null : effective;
    try {
      const result = await pushToHa(
        project,
        target,
        {
          fetch: (path, init) => client.fetch(path, init),
          ws: (msg) => client.ws(msg),
          exportGlb: (p) => exportGlb(p, HA_GLB_OPTIONS),
        },
        (s) => {
          step = s;
          setRun({ state: 'running', step: s });
        },
      );
      let rooms: RoomSyncResult | { error: string } | null = null;
      if (syncRooms) {
        // The card is saved by now: a failed sync is reported, not a failed push.
        setSyncing(true);
        try {
          rooms = await syncHaRooms(project, (msg) => client.ws(msg));
        } catch (err) {
          rooms = { error: toHaProblem(err).message };
        } finally {
          setSyncing(false);
        }
      }
      setRun({
        state: 'done',
        result,
        dashboardTitle: selected?.title ?? 'Overview',
        rooms,
      });
    } catch (err) {
      setRun({ state: 'failed', step, problem: toHaProblem(err) });
    }
  };

  const running = run.state === 'running';
  const stepIndex =
    run.state === 'running' || run.state === 'failed' ? PUSH_STEPS.indexOf(run.step) : -1;

  return (
    <section className="sidebar-section ha-push" aria-labelledby="ha-push-heading">
      <div className="section-head">
        <h2 id="ha-push-heading">Home Assistant</h2>
        <a className="ha-status-pill" data-state={status.state} href="#/ha">
          {connected
            ? 'Connected'
            : status.state === 'error'
              ? 'Needs attention'
              : status.state === 'connecting' || status.state === 'loading'
                ? 'Connecting'
                : 'Not connected'}
        </a>
      </div>

      {!connected ? (
        <p className="muted">
          {status.state === 'error'
            ? status.problem.message
            : 'Connect to put this house on a Home Assistant dashboard.'}{' '}
          <a href="#/ha">
            {status.state === 'error' ? 'Fix the connection' : 'Connect Home Assistant'}
          </a>
        </p>
      ) : (
        <>
          <label className="field">
            <span>Dashboard</span>
            <select
              value={waitingForList ? choice : effective}
              disabled={running || waitingForList}
              onChange={(e) => choose(e.target.value)}
            >
              <option value={DEFAULT_DASHBOARD}>Overview (default)</option>
              {waitingForList ? <option value={choice}>Loading...</option> : null}
              {dashboards?.map((d) => (
                <option key={d.url_path} value={d.url_path} disabled={d.mode === 'yaml'}>
                  {d.title}
                  {d.mode === 'yaml' ? ' (YAML, read only)' : ''}
                </option>
              ))}
            </select>
          </label>
          {!ownExists && dashboards ? (
            <button
              type="button"
              className="btn btn-quiet ha-create"
              disabled={creating || running}
              onClick={() => void onCreate()}
            >
              {creating ? 'Creating...' : 'Create a Floor Plan 3D dashboard'}
            </button>
          ) : null}
          {listError ? (
            <p className="ha-note" data-tone="error" role="alert">
              {listError}{' '}
              <button type="button" className="btn btn-quiet" onClick={() => void loadDashboards()}>
                Try again
              </button>
            </p>
          ) : waitingForList ? (
            <p className="muted" role="status">
              Loading your dashboards...
            </p>
          ) : null}

          <p className="muted">
            {links.total === 0
              ? 'No devices placed yet. The model is pushed without live lights or doors.'
              : `${links.linked} of ${links.total} devices linked to entities.`}
          </p>

          <label className="check ha-check">
            <input
              type="checkbox"
              checked={syncRooms}
              disabled={running}
              onChange={(e) => setSyncRooms(e.target.checked)}
            />
            <span>
              Sync floors and rooms to Home Assistant
              <small className="muted">
                Adds missing floors and areas, and puts linked devices that have no area in their
                room. Nothing set in Home Assistant is moved.
              </small>
            </span>
          </label>

          <button
            type="button"
            className="btn btn-primary"
            disabled={running || selectedIsYaml || waitingForList}
            aria-busy={running}
            onClick={() => void onPush()}
          >
            {running ? 'Pushing...' : 'Push to Home Assistant'}
          </button>
        </>
      )}

      {run.state !== 'idle' ? (
        <ol className="ha-steps" aria-label="Push progress">
          {PUSH_STEPS.map((s, i) => {
            const state =
              run.state === 'done' || i < stepIndex
                ? 'done'
                : i === stepIndex
                  ? run.state === 'failed'
                    ? 'failed'
                    : 'active'
                  : 'todo';
            return (
              <li key={s} data-state={state} aria-current={state === 'active' ? 'step' : undefined}>
                {STEP_LABEL[s]}
                <span className="sr-only">
                  {state === 'done'
                    ? ', done'
                    : state === 'failed'
                      ? ', failed'
                      : state === 'active'
                        ? ', in progress'
                        : ''}
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}

      {syncing ? (
        <p className="muted" role="status">
          Syncing floors and rooms...
        </p>
      ) : null}
      {run.state === 'failed' ? (
        <p className="ha-note" data-tone="error" role="alert">
          {run.problem.message}
          {run.problem.code === 'auth' || run.problem.code === 'cors' ? (
            <>
              {' '}
              <a href="#/ha">Open the connection</a>
            </>
          ) : null}
        </p>
      ) : null}
      {run.state === 'done' && client.haUrl ? (
        <p className="ha-note" data-tone="ok" role="status">
          {run.result.action === 'replaced'
            ? `Replaced the card on ${run.dashboardTitle}`
            : `Added the card to ${run.dashboardTitle}`}
          {run.result.removedDuplicates
            ? ` and removed ${run.result.removedDuplicates} extra copy`
            : ''}
          .{' '}
          <a href={`${client.haUrl}${run.result.viewUrl}`} target="_blank" rel="noreferrer">
            Open the dashboard
          </a>
        </p>
      ) : null}
      {run.state === 'done' && run.rooms ? <RoomsNote rooms={run.rooms} /> : null}
      {run.state === 'done' && run.result.missingEntities.length > 0 ? (
        <MissingEntitiesNote ids={run.result.missingEntities} />
      ) : null}
    </section>
  );
}

/** Linked entities HA does not have, left off the card by the push. */
function MissingEntitiesNote({ ids }: { ids: string[] }) {
  const one = ids.length === 1;
  return (
    <p className="ha-note" data-tone="warn" role="status">
      Home Assistant has no {one ? 'entity' : 'entities'} {ids.join(', ')}, so{' '}
      {one ? 'that device was' : 'those devices were'} left off the card. Link {one ? 'it' : 'them'}{' '}
      to an existing entity and push again.
    </p>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the floors and rooms sync did, or why it failed. */
function RoomsNote({ rooms }: { rooms: RoomSyncResult | { error: string } }) {
  if ('error' in rooms) {
    return (
      <p className="ha-note" data-tone="warn" role="status">
        The card is on the dashboard, but floors and rooms were not synced: {rooms.error}
      </p>
    );
  }
  const parts = [
    rooms.floorsCreated.length ? `added ${plural(rooms.floorsCreated.length, 'floor')}` : '',
    rooms.areasCreated.length ? `added ${plural(rooms.areasCreated.length, 'area')}` : '',
    rooms.areasPutOnFloor.length
      ? `put ${plural(rooms.areasPutOnFloor.length, 'area')} on a floor`
      : '',
    rooms.entitiesAssigned.length
      ? `placed ${plural(rooms.entitiesAssigned.length, 'device')} in their room`
      : '',
  ].filter(Boolean);
  const kept = rooms.skipped.filter((s) => s.reason === 'has-area').length;
  const shared = rooms.skipped.filter((s) => s.reason === 'device-elsewhere').length;
  const failed = rooms.skipped.filter((s) => s.reason === 'failed');
  /** Refused entities grouped by Home Assistant's reason. */
  const byReason = new Map<string, string[]>();
  for (const f of failed) {
    const why = f.message ?? 'no reason given';
    byReason.set(why, [...(byReason.get(why) ?? []), f.entityId]);
  }
  const summary = parts.length
    ? parts.join(', ')
    : failed.length
      ? 'nothing new placed'
      : 'already up to date';
  return (
    <p className="ha-note" data-tone={failed.length ? 'warn' : 'ok'} role="status">
      Floors and rooms: {summary}.
      {kept ? ` ${plural(kept, 'device')} already had an area in Home Assistant and kept it.` : ''}
      {shared
        ? ` ${plural(shared, 'device')} share a Home Assistant device with one in another room and went with it.`
        : ''}
      {[...byReason].map(([why, ids]) => ` Home Assistant did not let us place ${ids.join(', ')}: ${why}.`)}
      {failed.length ? ' Set those areas in Home Assistant.' : ''}
    </p>
  );
}
