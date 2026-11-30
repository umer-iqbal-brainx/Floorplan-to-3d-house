import { buildHouse, disposeObject } from '@floorplan/geometry';
import type { Project } from '@floorplan/plan-schema';
import { Grid, OrbitControls } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { type ComponentRef, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { readSceneColors } from './sceneColors';
import { CameraControls, FloorControls, RoofNotice } from './ViewerControls';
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
  /** When given, the viewer shows its own floor picker (otherwise the parent owns `mode`). */
  onModeChange?: (mode: ViewMode) => void;
  /** When given, the viewer shows its own roof switch (otherwise the parent owns `showRoof`). */
  onShowRoofChange?: (show: boolean) => void;
}

const FOV = 45;

/**
 * 3D view of the whole house, built by @floorplan/geometry (the same scene the GLB export uses).
 * Orbit with the left mouse button, pan with the right, zoom with the wheel. The parent chooses
 * the floor(s) and the roof, and can let the viewer draw those controls by passing the change
 * handlers. The 3D / Plan camera switch lives here. Fills its parent. Light theme only.
 */
export function HouseViewer({
  project,
  mode,
  showRoof,
  onModeChange,
  onShowRoofChange,
}: HouseViewerProps) {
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
  const colors = useMemo(() => readSceneColors(), []);
  // Ground grid sits just under the lowest slab.
  const groundY = useMemo(() => {
    const box = new THREE.Box3().setFromObject(house);
    return box.isEmpty() ? 0 : box.min.y - 0.002;
  }, [house]);

  return (
    <div className="house-viewer">
      <Canvas camera={{ fov: FOV, near: 0.1, far: 1000, position: [15, 12, 10] }}>
        <color attach="background" args={[colors.background]} />
        <hemisphereLight args={[colors.skyLight, colors.groundLight, 1.7]} />
        <directionalLight position={[12, 20, 8]} intensity={1.5} />
        <directionalLight position={[-10, 8, -12]} intensity={0.35} />
        <Grid
          position={[0, groundY, 0]}
          infiniteGrid
          cellSize={1}
          sectionSize={5}
          cellColor={colors.gridCell}
          sectionColor={colors.gridSection}
          fadeDistance={80}
          fadeStrength={1.5}
        />
        <primitive object={house} />
        <CameraRig
          house={house}
          fitKey={`${project.id}|${hasWalls}|${floorKey}|${resetCount}`}
          topDown={topDown}
        />
      </Canvas>
      <div className="hv-toolbar">
        <FloorControls
          project={project}
          mode={viewMode}
          showRoof={showRoof}
          onModeChange={onModeChange}
          onShowRoofChange={onShowRoofChange}
        />
        <CameraControls
          topDown={topDown}
          onTopDownChange={setTopDown}
          onReset={() => setResetCount((n) => n + 1)}
        />
      </div>
      <RoofNotice messages={roofOnScreen ? warnings.map((w) => w.message) : []} />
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
