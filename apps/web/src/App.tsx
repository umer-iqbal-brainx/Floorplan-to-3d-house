import { HouseCanvas3D } from './HouseCanvas3D';
import { PlanCanvas2D } from './PlanCanvas2D';
import { samplePlan } from './samplePlan';
import { useApiHealth } from './useApiHealth';

const HEALTH_LABEL = { checking: 'API: checking', ok: 'API: ok', error: 'API: unreachable' };

export function App() {
  const health = useApiHealth();
  return (
    <div className="app">
      <header className="app-header">
        <h1>Floor Plan to 3D</h1>
        <span className={`health health-${health}`}>{HEALTH_LABEL[health]}</span>
      </header>
      <main className="panes">
        <section className="pane">
          <h2>2D plan</h2>
          <PlanCanvas2D plan={samplePlan} />
        </section>
        <section className="pane">
          <h2>3D model</h2>
          <HouseCanvas3D plan={samplePlan} />
        </section>
      </main>
    </div>
  );
}
