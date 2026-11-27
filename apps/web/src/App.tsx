import { ProjectList } from './projects/ProjectList';
import { ProjectWorkspace } from './projects/ProjectWorkspace';
import { useApiHealth } from './useApiHealth';
import { useHashRoute } from './useHashRoute';

const HEALTH_LABEL = { checking: 'API: checking', ok: 'API: ok', error: 'API: unreachable' };

/**
 * App shell: header, then either the project list or one project's workspace (floor switcher,
 * 2D editor, 3D viewer). Editor and viewer are mounted through `editor/` and `viewer/`.
 */
export function App() {
  const health = useApiHealth();
  const route = useHashRoute();
  return (
    <div className="app">
      <header className="app-header">
        <h1>
          <a href="#/">Floor Plan to 3D</a>
        </h1>
        <span className={`health health-${health}`}>{HEALTH_LABEL[health]}</span>
      </header>
      <main className="app-main">
        {route.page === 'project' ? (
          <ProjectWorkspace key={route.projectId} projectId={route.projectId} />
        ) : (
          <ProjectList />
        )}
      </main>
    </div>
  );
}
