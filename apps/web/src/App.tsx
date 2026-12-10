import { ConnectPage, useHa } from './ha';
import { ProjectList } from './projects/ProjectList';
import { ProjectWorkspace } from './projects/ProjectWorkspace';
import { useApiHealth } from './useApiHealth';
import { useHashRoute } from './useHashRoute';

const HEALTH_LABEL = {
  checking: 'Checking server',
  ok: 'Server connected',
  error: 'Server unreachable',
};

/** Plan-to-house mark: a floor outline with a roof line over it. */
function BrandMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3 10.5 12 4l9 6.5" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M5.5 10v9.5h13V10" stroke="currentColor" strokeWidth="2" />
      <path d="M12 19.5v-5h6.5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/**
 * App shell: header, then either the project list or one project's workspace (floor switcher,
 * 2D editor, 3D viewer). Editor and viewer are mounted through `editor/` and `viewer/`.
 * Light theme only; design tokens live in styles/tokens.css.
 */
export function App() {
  const health = useApiHealth();
  const route = useHashRoute();
  // Starts the HA client on every page, so HA's login redirect back to the app completes.
  const ha = useHa();
  return (
    <div className="app">
      <header className="app-header">
        <a className="brand" href="#/">
          <BrandMark />
          <span className="brand-text">Floor plan to 3D</span>
        </a>
        {route.page !== 'list' ? <a href="#/">All projects</a> : null}
        <span className="spacer" />
        <a
          className="ha-header-link"
          data-state={ha.status.state}
          href="#/ha"
          aria-current={route.page === 'ha' ? 'page' : undefined}
        >
          Home Assistant
          <span className="sr-only">
            {ha.status.state === 'connected' ? ', connected' : ', not connected'}
          </span>
        </a>
        <span className={`health health-${health}`} role="status">
          {HEALTH_LABEL[health]}
        </span>
      </header>
      <main className="app-main">
        {route.page === 'project' ? (
          <ProjectWorkspace key={route.projectId} projectId={route.projectId} />
        ) : route.page === 'ha' ? (
          <ConnectPage />
        ) : (
          <ProjectList />
        )}
      </main>
    </div>
  );
}
