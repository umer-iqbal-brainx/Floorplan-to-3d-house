import { twoFloorFixture } from '@floorplan/geometry';
import { useMemo, useState } from 'react';
import { HouseViewer, type ViewMode } from '..';
import './demo.css';

/** Viewer harness: the two-floor fixture with the floor and roof controls m1-app will own. */
export function Demo() {
  const project = useMemo(() => twoFloorFixture(), []);
  const [floor, setFloor] = useState('all');
  const [showRoof, setShowRoof] = useState(true);
  const mode: ViewMode = floor === 'all' ? 'all' : { floorId: floor };
  return (
    <div className="viewer-demo">
      <div className="viewer-demo-controls">
        <label>
          Floors{' '}
          <select value={floor} onChange={(e) => setFloor(e.target.value)}>
            <option value="all">All floors</option>
            {project.floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={showRoof}
            onChange={(e) => setShowRoof(e.target.checked)}
          />{' '}
          Roof
        </label>
      </div>
      <div className="viewer-demo-stage">
        <HouseViewer project={project} mode={mode} showRoof={showRoof} />
      </div>
    </div>
  );
}
