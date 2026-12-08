import { twoFloorFixture } from '@floorplan/geometry';
import type { Device, Project } from '@floorplan/plan-schema';
import { useMemo, useState } from 'react';
import { HouseViewer, type ViewMode } from '..';
import './demo.css';

/** One fitting of each kind and mount in the ground-floor living room and kitchen. */
const DEMO_DEVICES: Device[] = [
  {
    id: 'd-tv',
    kind: 'tv',
    position: { x: 0.15, y: 6.5 },
    roomId: 'r-living',
    entityId: null,
    wallId: 'g-w',
  },
  {
    id: 'd-tube',
    kind: 'light',
    variant: 'tube',
    position: { x: 3, y: 6 },
    roomId: 'r-living',
    entityId: null,
  },
  { id: 'd-fan', kind: 'fan', position: { x: 3, y: 2 }, roomId: 'r-living', entityId: null },
  {
    id: 'd-ac',
    kind: 'ac',
    position: { x: 4.8, y: 0.15 },
    roomId: 'r-living',
    entityId: null,
    wallId: 'g-s1',
  },
  {
    id: 'd-sw',
    kind: 'switch',
    position: { x: 1, y: 0.15 },
    roomId: 'r-living',
    entityId: null,
    wallId: 'g-s1',
  },
  {
    id: 'd-sensor',
    kind: 'sensor',
    mount: 'ceiling',
    position: { x: 4.5, y: 5.5 },
    roomId: 'r-living',
    entityId: null,
  },
  {
    id: 'd-cassette',
    kind: 'ac',
    mount: 'ceiling',
    position: { x: 8, y: 4 },
    roomId: 'r-kitchen',
    entityId: null,
  },
  {
    id: 'd-tvf',
    kind: 'tv',
    mount: 'floor',
    position: { x: 8, y: 2 },
    roomId: 'r-kitchen',
    entityId: null,
  },
];

function demoProject(): Project {
  const p = twoFloorFixture();
  p.floors[0]!.plan.devices.push(...DEMO_DEVICES);
  return p;
}

/** Viewer harness: the two-floor fixture, with the viewer drawing its own floor and roof controls. */
export function Demo() {
  const project = useMemo(() => demoProject(), []);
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
