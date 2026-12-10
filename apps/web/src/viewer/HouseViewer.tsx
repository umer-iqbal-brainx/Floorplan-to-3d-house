import { buildHouse, disposeObject } from '@floorplan/geometry';
import type { Project } from '@floorplan/plan-schema';
import { Grid, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useStore, useThree } from '@react-three/fiber';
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
import { inRoom, zoomStep, type ZoomMove } from './wallPass';
import './viewer.css';

/**
 * Resizing the canvas clears it, and the frame loop would only redraw on the next animation frame,
 * so a pane being dragged would flash blank. Draw again straight after the renderer resizes.
 */
function RenderOnResize() {
  const store = useStore();
  useEffect(() => {
    let last = store.getState().size;
    return store.subscribe((s) => {
      if (s.size === last) return;
      last = s.size;
      s.gl.render(s.scene, s.camera);
    });
  }, [store]);
  return null;
}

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
/** Wider lens while standing in a room (after zooming through a wall), so the room fits. */
const ROOM_FOV = 72;

/**
 * 3D view of the whole house, built by @floorplan/geometry (the same scene the GLB export uses).
 * Orbit with the left mouse button, pan with the right, zoom with the wheel (towards the cursor,
 * and through a wall into the room behind it, see wallPass.ts). The parent chooses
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
  const fitKey = `${project.id}|${hasWalls}|${floorKey}|${resetCount}`;
  // Ground grid sits just under the lowest slab.
  const groundY = useMemo(() => {
    const box = new THREE.Box3().setFromObject(house);
    return box.isEmpty() ? 0 : box.min.y - 0.002;
  }, [house]);

  return (
    // Same colour as the scene, so the strip uncovered while a pane grows does not flash.
    <div className="house-viewer" style={{ background: colors.background }}>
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
        <WallPassZoom house={house} fitKey={fitKey} topDown={topDown} />
        <CameraRig house={house} fitKey={fitKey} topDown={topDown} />
        <RenderOnResize />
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
    setLens(camera, FOV);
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
      zoomToCursor
      maxPolarAngle={Math.PI / 2 - 0.02}
    />
  );
}

/** Sets a perspective camera's vertical field of view (no-op for other cameras). */
function setLens(camera: THREE.Camera, fov: number) {
  if (!(camera instanceof THREE.PerspectiveCamera) || camera.fov === fov) return;
  camera.fov = fov;
  camera.updateProjectionMatrix();
}

/** Glide time through a wall. */
const PASS_MS = 320;
/** After a pass, wheel input is swallowed until it pauses this long (trackpad momentum). */
const SETTLE_MS = 180;

/**
 * Wheel zoom that goes through walls: handles a zoom-in step before OrbitControls when the
 * cursor is right at a wall (glide through it and stand in the room behind with a wider lens) or
 * orbit zoom would stall (fly forward). Re-framing restores the normal lens.
 */
function WallPassZoom({
  house,
  fitKey,
  topDown,
}: {
  house: THREE.Group;
  /** Re-framing (CameraRig) cancels a glide in progress. */
  fitKey: string;
  topDown: boolean;
}) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const controls = useThree((s) => s.controls) as ComponentRef<typeof OrbitControls> | null;
  const glide = useRef<{
    from: THREE.Vector3;
    fromTarget: THREE.Vector3;
    fromFov: number;
    to: ZoomMove;
    start: number;
    ms: number;
  } | null>(null);

  useEffect(() => {
    glide.current = null;
  }, [fitKey, topDown]);

  // Leaving the room by ordinary orbit or zoom brings back the normal lens. Control changes only
  // mark the camera as moved; the room check (a raycast) runs at most once per frame.
  const lens = useRef<number | null>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!controls) return;
    const onChange = () => {
      moved.current = true;
    };
    controls.addEventListener('change', onChange);
    return () => controls.removeEventListener('change', onChange);
  }, [controls]);

  useEffect(() => {
    const el = gl.domElement;
    let quietUntil = 0;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onWheel = (e: WheelEvent) => {
      if (!controls || !controls.enabled) return;
      const now = performance.now();
      const swallow = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      if (glide.current || now < quietUntil) {
        quietUntil = Math.max(quietUntil, now + SETTLE_MS);
        return swallow();
      }
      if (e.deltaY >= 0) return;
      const rect = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      const step = THREE.MathUtils.clamp(Math.abs(e.deltaY) * 0.004, 0.05, 0.5);
      const move = zoomStep(
        house,
        camera.position,
        ray.ray.direction,
        controls.target,
        step,
        topDown,
      );
      if (!move) return;
      swallow();
      if (move.kind === 'fly') {
        camera.position.copy(move.position);
        controls.target.copy(move.target);
        controls.update();
        return;
      }
      const ms = reduced.matches ? 0 : PASS_MS;
      lens.current = null;
      glide.current = {
        from: camera.position.clone(),
        fromTarget: controls.target.clone(),
        fromFov: camera instanceof THREE.PerspectiveCamera ? camera.fov : FOV,
        to: move,
        start: now,
        ms,
      };
      quietUntil = now + ms + SETTLE_MS;
    };
    el.addEventListener('wheel', onWheel, { capture: true, passive: false });
    return () => el.removeEventListener('wheel', onWheel, { capture: true });
  }, [camera, controls, gl, house, topDown]);

  useFrame(() => {
    const g = glide.current;
    if (moved.current) {
      moved.current = false;
      if (
        !g &&
        camera instanceof THREE.PerspectiveCamera &&
        camera.fov !== FOV &&
        !inRoom(house, camera.position)
      )
        lens.current = FOV;
    }
    if (!g && lens.current !== null && camera instanceof THREE.PerspectiveCamera) {
      const fov = THREE.MathUtils.lerp(camera.fov, lens.current, 0.2);
      const done = Math.abs(fov - lens.current) < 0.1;
      setLens(camera, done ? lens.current : fov);
      if (done) lens.current = null;
    }
    if (!g || !controls) return;
    const k = g.ms > 0 ? Math.min(1, (performance.now() - g.start) / g.ms) : 1;
    const e = 1 - Math.pow(1 - k, 3);
    camera.position.lerpVectors(g.from, g.to.position, e);
    controls.target.lerpVectors(g.fromTarget, g.to.target, e);
    setLens(camera, THREE.MathUtils.lerp(g.fromFov, g.to.room ? ROOM_FOV : FOV, e));
    controls.update();
    if (k >= 1) glide.current = null;
  });
  return null;
}
