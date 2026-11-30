import { buildHouse, disposeObject } from '@floorplan/geometry';
import type { Project } from '@floorplan/plan-schema';
import { OrbitControls } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { type ComponentRef, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type * as THREE from 'three';
import { CANVAS_COLORS } from '../canvasColors';
import {
  applyViewMode,
  framing,
  isRoofVisible,
  roofWarnings,
  visibleBounds,
  type ViewMode,
} from './viewMode';
import './viewer.css';

export interface HouseViewerProps {
  project: Project;
  mode: ViewMode;
  showRoof: boolean;
}

const FOV = 45;

/**
 * 3D view of the whole house, built by @floorplan/geometry (the same scene the GLB export uses).
 * Orbit with the left mouse button, pan with the right, zoom with the wheel. The parent chooses
 * the floor(s) and the roof; the top-down toggle lives here. Fills its parent.
 */
export function HouseViewer({ project, mode, showRoof }: HouseViewerProps) {
  const house = useMemo(() => buildHouse(project), [project]);
  useEffect(() => () => disposeObject(house), [house]);

  const floorKey = mode === 'all' ? 'all' : mode.floorId;
  const viewMode: ViewMode = useMemo(
    () => (floorKey === 'all' ? 'all' : { floorId: floorKey }),
    [floorKey],
  );
  useLayoutEffect(() => {
    applyViewMode(house, project, viewMode, showRoof);
  }, [house, project, viewMode, showRoof]);
  const roofOnScreen = isRoofVisible(project, viewMode, showRoof);
  // The project changes on every edit (live preview), so the camera only re-frames when another
  // project is opened, the first walls appear, the floor changes or the user asks for it.
  const hasWalls = project.floors.some((f) => f.plan.walls.length > 0);

  const [topDown, setTopDown] = useState(false);
  const [resetCount, setResetCount] = useState(0);
  const warnings = useMemo(() => roofWarnings(house), [house]);

  return (
    <div className="house-viewer">
      <Canvas camera={{ fov: FOV, near: 0.1, far: 1000, position: [15, 12, 10] }}>
        <color attach="background" args={[CANVAS_COLORS.background3d]} />
        <hemisphereLight args={['#ffffff', '#8a8f95', 1.6]} />
        <directionalLight position={[12, 20, 8]} intensity={1.6} />
        <primitive object={house} />
        <CameraRig
          house={house}
          fitKey={`${project.id}|${hasWalls}|${floorKey}|${resetCount}`}
          topDown={topDown}
        />
      </Canvas>
      <div className="house-viewer-toolbar">
        <button type="button" aria-pressed={topDown} onClick={() => setTopDown((t) => !t)}>
          Top-down
        </button>
        <button type="button" onClick={() => setResetCount((n) => n + 1)}>
          Reset view
        </button>
      </div>
      {roofOnScreen && warnings.length > 0 && (
        <ul className="house-viewer-warnings" role="status">
          {warnings.map((w, i) => (
            <li key={i}>Roof: {w.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Frames the visible part of the house when the house, floor, view or reset changes. */
function CameraRig({
  house,
  fitKey,
  topDown,
}: {
  house: THREE.Group;
  fitKey: string;
  topDown: boolean;
}) {
  const camera = useThree((s) => s.camera);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  // Latest house, read when re-framing; a rebuilt house alone does not move the camera.
  const houseRef = useRef(house);
  useLayoutEffect(() => {
    houseRef.current = house;
  }, [house]);

  useEffect(() => {
    const { position, target } = framing(visibleBounds(houseRef.current), FOV, topDown);
    camera.position.copy(position);
    camera.lookAt(target);
    controls.current?.target.copy(target);
    controls.current?.update();
  }, [camera, fitKey, topDown]);

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableRotate={!topDown}
      enableDamping={false}
      maxPolarAngle={Math.PI / 2 - 0.02}
    />
  );
}
