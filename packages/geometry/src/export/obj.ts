import type { Project } from '@floorplan/plan-schema';
import * as THREE from 'three';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import { disposeObject } from '../dispose.js';
import { buildExportScene, type ExportOptions } from './scene.js';

export interface ObjExportOptions extends ExportOptions {
  /** File name the OBJ's `mtllib` line points at (default `home.mtl`). */
  mtlFileName?: string;
}

/**
 * Wavefront OBJ + MTL fallback. One `o <name>` per mesh with the same names as the GLB; OBJ has
 * no hierarchy, so groups (Floor_N, Room_X, Structure_N) are not kept. Y-up, metres.
 */
export function exportObj(
  project: Project,
  opts: ObjExportOptions = {},
): { obj: string; mtl: string } {
  const house = buildExportScene(project, opts);
  try {
    return sceneToObj(house, opts.mtlFileName ?? 'home.mtl');
  } finally {
    disposeObject(house);
  }
}

export function sceneToObj(
  house: THREE.Object3D,
  mtlFileName = 'home.mtl',
): { obj: string; mtl: string } {
  if (!/^[A-Za-z0-9_.-]+$/.test(mtlFileName)) throw new Error(`Bad MTL file name: ${mtlFileName}`);
  const body = new OBJExporter().parse(house);
  const obj = `# ${house.name || 'House'}: Y-up, metres\nmtllib ${mtlFileName}\n${body}`;
  return { obj, mtl: buildMtl(house) };
}

/** One `newmtl` per material name used by the meshes, in first-use order. */
function buildMtl(root: THREE.Object3D): string {
  const seen = new Map<string, THREE.Material>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      if (mat.name && !seen.has(mat.name)) seen.set(mat.name, mat);
    }
  });
  const blocks = [...seen].map(([name, mat]) => {
    const color = (mat as THREE.MeshStandardMaterial).color ?? new THREE.Color(1, 1, 1);
    // MTL viewers treat Kd as display (sRGB) colour; three keeps colours linear internally.
    const srgb = color.clone().convertLinearToSRGB();
    const kd = [srgb.r, srgb.g, srgb.b].map((c) => c.toFixed(4)).join(' ');
    const opacity = mat.transparent ? mat.opacity : 1;
    return [
      `newmtl ${name}`,
      'Ka 0.0000 0.0000 0.0000',
      `Kd ${kd}`,
      'Ks 0.0000 0.0000 0.0000',
      'Ns 10',
      `d ${opacity.toFixed(4)}`,
      'illum 1',
    ].join('\n');
  });
  return `# Flat colours, no textures\n${blocks.join('\n\n')}\n`;
}
