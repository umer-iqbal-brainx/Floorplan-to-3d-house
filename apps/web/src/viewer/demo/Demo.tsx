import { twoFloorFixture } from '@floorplan/geometry';
import { useMemo, useState } from 'react';
import { HouseViewer, type ViewMode } from '..';
import './demo.css';

/** Viewer harness: the two-floor fixture, with the viewer drawing its own floor and roof controls. */
export function Demo() {
  const project = useMemo(() => twoFloorFixture(), []);
  const [mode, setMode] = useState<ViewMode>('all');
  const [showRoof, setShowRoof] = useState(true);
  return (
    <div className="viewer-demo">
      <HouseViewer
        project={project}
        mode={mode}
        showRoof={showRoof}
        onModeChange={setMode}
        onShowRoofChange={setShowRoof}
      />
    </div>
  );
}
