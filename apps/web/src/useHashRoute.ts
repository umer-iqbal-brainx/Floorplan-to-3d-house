import { useSyncExternalStore } from 'react';

export type Route = { page: 'list' } | { page: 'project'; projectId: string } | { page: 'ha' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `#/projects/<uuid>` opens a project, `#/ha` the Home Assistant connection; anything else is the project list. */
export function parseRoute(hash: string): Route {
  if (hash === '#/ha') return { page: 'ha' };
  const m = /^#\/projects\/([^/]+)$/.exec(hash);
  return m && UUID.test(m[1]!) ? { page: 'project', projectId: m[1]! } : { page: 'list' };
}

export const projectHref = (id: string) => `#/projects/${id}`;

function subscribe(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}

/** Hash routing keeps nginx and Vite config unchanged (no server-side routes). */
export function useHashRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseRoute(hash);
}
