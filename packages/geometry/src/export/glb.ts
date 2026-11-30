import type { Project } from '@floorplan/plan-schema';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { disposeObject } from '../dispose.js';
import { ensureFileReader } from './fileReader.js';
import { buildExportScene, type ExportOptions } from './scene.js';
import { glbStats, type ExportStats } from './stats.js';

/** glTF scene name. Not `House`, so the scene never shadows the `House` node in name lookups. */
export const GLB_SCENE_NAME = 'Scene';

/**
 * Binary glTF (GLB) of the house: `buildHouse` hierarchy and names unchanged, Y-up, metres,
 * identity node transforms with world-space vertices, flat PBR colours, no textures, lights or
 * cameras. Node `userData` (role, ids, door card hints) is written as glTF `extras`.
 */
export async function exportGlb(project: Project, opts: ExportOptions = {}): Promise<ArrayBuffer> {
  const house = buildExportScene(project, opts);
  try {
    return await sceneToGlb(house);
  } finally {
    disposeObject(house);
  }
}

/** `exportGlb` plus its size and triangle report. */
export async function exportGlbWithStats(
  project: Project,
  opts: ExportOptions = {},
): Promise<{ glb: ArrayBuffer; stats: ExportStats }> {
  const glb = await exportGlb(project, opts);
  return { glb, stats: glbStats(glb) };
}

/** Writes an already built house group as GLB. The group is wrapped in a scene, not modified. */
export async function sceneToGlb(house: THREE.Object3D): Promise<ArrayBuffer> {
  ensureFileReader();
  const scene = new THREE.Scene();
  scene.name = GLB_SCENE_NAME;
  // Push instead of add(): the house keeps its parent (none) and stays usable by the caller.
  scene.children.push(house);
  const out = await new GLTFExporter().parseAsync(scene, {
    binary: true,
    onlyVisible: false,
    trs: false,
  });
  if (!(out instanceof ArrayBuffer)) throw new Error('GLTFExporter did not return binary output');
  return out;
}
