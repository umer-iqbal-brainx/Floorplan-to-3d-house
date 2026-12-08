import { exportGlb } from '@floorplan/geometry';
import { HA_GLB_OPTIONS } from '@floorplan/ha-card';
import type { Project } from '@floorplan/plan-schema';
import { api } from '../api/client';
import { fileBaseName, saveBlob } from './files';

export interface HaPackageDeps {
  /** Saves pending plan edits (the server builds the YAML from the saved plan). */
  flush(): Promise<boolean>;
  exportGlb(project: Project): Promise<ArrayBuffer>;
  uploadExport(projectId: string, glb: Blob): Promise<unknown>;
  haPackage(projectId: string): Promise<{ blob: Blob; fileName: string | null }>;
  save(blob: Blob, fileName: string): void;
}

const defaultDeps: Omit<HaPackageDeps, 'flush'> = {
  exportGlb: (p) => exportGlb(p, HA_GLB_OPTIONS),
  uploadExport: (id, glb) => api.uploadExport(id, glb),
  haPackage: (id) => api.haPackage(id),
  save: saveBlob,
};

/**
 * "Download HA package": exports the GLB the card config expects (no roof, no ceilings), stores
 * it as the project's latest export, then downloads the zip the API builds from it. Exporting
 * first, after saving pending edits, means the zip matches the plan as it is now. Returns the
 * saved file name.
 */
export async function downloadHaPackage(
  project: Project,
  over: Partial<HaPackageDeps> & Pick<HaPackageDeps, 'flush'>,
): Promise<string> {
  const deps: HaPackageDeps = { ...defaultDeps, ...over };
  if (!(await deps.flush())) {
    throw new Error('your latest changes are not saved yet. Fix the save problem, then try again.');
  }
  const glb = await deps.exportGlb(project);
  await deps.uploadExport(project.id, new Blob([glb], { type: 'model/gltf-binary' }));
  const { blob, fileName } = await deps.haPackage(project.id);
  const name = fileName ?? `${fileBaseName(project.name)}-ha-package.zip`;
  deps.save(blob, name);
  return name;
}

/** Linked and total devices over all floors. */
export function deviceCounts(project: Project): { linked: number; total: number } {
  const devices = project.floors.flatMap((f) => f.plan.devices);
  return { linked: devices.filter((d) => d.entityId).length, total: devices.length };
}
