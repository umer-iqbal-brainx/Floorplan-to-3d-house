import type { RoofWarning } from '@floorplan/geometry';
import type { Project } from '@floorplan/plan-schema';
import * as THREE from 'three';

export type ViewMode = 'all' | { floorId: string };

/** The roof shows in "all floors" mode or when the top floor is selected. */
export function isRoofVisible(project: Project, mode: ViewMode, showRoof: boolean): boolean {
  const topFloor = [...project.floors].sort((a, b) => b.index - a.index)[0];
  return showRoof && (mode === 'all' || (topFloor !== undefined && mode.floorId === topFloor.id));
}

/**
 * Shows the floors the mode asks for and the roof when wanted. The roof shows in "all floors"
 * mode or when the top floor is selected. Ceilings follow the roof: with the roof off you look
 * straight into the rooms. Porch covers follow it too.
 */
export function applyViewMode(
  house: THREE.Object3D,
  project: Project,
  mode: ViewMode,
  showRoof: boolean,
): void {
  const roofVisible = isRoofVisible(project, mode, showRoof);
  house.traverse((o) => {
    const role = o.userData.role as string | undefined;
    if (role === 'floor') o.visible = mode === 'all' || o.userData.floorId === mode.floorId;
    else if (role === 'roof' || role === 'ceiling' || role === 'porchCover')
      o.visible = roofVisible;
  });
}

/** Bounds of what is visible now (falls back to a 10 m box at the origin). */
export function visibleBounds(house: THREE.Object3D): THREE.Box3 {
  house.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const walk = (o: THREE.Object3D) => {
    if (!o.visible) return;
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.geometry.computeBoundingBox();
      box.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld));
    }
    o.children.forEach(walk);
  };
  walk(house);
  return box.isEmpty()
    ? new THREE.Box3(new THREE.Vector3(0, 0, -10), new THREE.Vector3(10, 3, 0))
    : box;
}

/** Camera position and target that frame `box`, from a 3/4 view or straight down. */
export function framing(box: THREE.Box3, fovDeg: number, topDown: boolean) {
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const dist = (sphere.radius / Math.sin(THREE.MathUtils.degToRad(fovDeg) / 2)) * 1.05;
  const target = sphere.center.clone();
  const dir = topDown ? new THREE.Vector3(0, 1, 0.0001) : new THREE.Vector3(0.6, 0.65, 0.75);
  const position = target.clone().add(dir.normalize().multiplyScalar(dist));
  return { position, target };
}

/** Roof builder warnings (for example "skeleton failed, built flat"), stored on the Roof node. */
export function roofWarnings(house: THREE.Object3D): RoofWarning[] {
  const roof = house.children.find((c) => c.userData.role === 'roof');
  const w: unknown = roof?.userData.warnings;
  return Array.isArray(w) ? (w as RoofWarning[]) : [];
}
