// STUB from m1-app so App.tsx can mount the viewer before m1-geometry's real one is merged.
import type { Project } from '@floorplan/plan-schema';

export interface HouseViewerProps {
  project: Project;
  mode: 'all' | { floorId: string };
  showRoof: boolean;
}

/** Placeholder: lists what the real viewer would build. */
export function HouseViewer({ project, mode, showRoof }: HouseViewerProps) {
  const floors =
    mode === 'all' ? project.floors : project.floors.filter((f) => f.id === mode.floorId);
  return (
    <div className="stub" data-testid="house-viewer-stub">
      <p>3D viewer stub ({showRoof ? `${project.roof.type} roof` : 'roof hidden'})</p>
      <ul>
        {floors.map((f) => (
          <li key={f.id}>
            {f.name}: {f.plan.walls.length} walls at {f.elevationM.toFixed(2)} m
          </li>
        ))}
      </ul>
    </div>
  );
}
