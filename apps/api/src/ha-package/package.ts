/**
 * The Home Assistant package (docs/ha-package.md): a zip with the model folder for
 * `/config/www/floorplan3d/<project_id>/`, the floor3d-card YAML and install steps.
 * Pure: no I/O, so it is tested without a database or MinIO.
 */
import { exportObj, readGlbJson, stripLevelPrefix } from '@floorplan/geometry';
import {
  buildCardConfig,
  cardModelRef,
  HA_GLB_OPTIONS,
  haProjectFolder,
  toYaml,
} from '@floorplan/ha-card';
import type { Project } from '@floorplan/plan-schema';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { createHash } from 'node:crypto';
import { readmeText } from './readme.js';

export interface HaPackage {
  zip: Uint8Array;
  /** Download name, for example `my-house-ha-package.zip`. */
  fileName: string;
  /** First 12 hex characters of the GLB's sha256 (the card's `?v=` cache buster). */
  version: string;
}

/** The stored GLB does not have every node the card config binds (the plan changed since). */
export class StaleExportError extends Error {
  constructor(readonly missing: string[]) {
    super(
      `The latest export does not match the plan (missing ${missing.join(', ')}). ` +
        'Export the model again, then download the package.',
    );
    this.name = 'StaleExportError';
  }
}

/**
 * The GLB's JSON chunk. Copies the exact bytes first: a Node `Buffer` is often a view into a
 * larger shared pool, so its `.buffer` does not start at the GLB header (and `slice` shares it).
 */
function glbJson(glb: Uint8Array): unknown {
  return readGlbJson(new Uint8Array(glb).buffer);
}

/**
 * glTF node names in a GLB as floor3d-card sees them: a leading `lvlNNN` level prefix is
 * removed, as the card does when it loads the model.
 */
export function glbNodeNames(glb: Uint8Array): Set<string> {
  const json = glbJson(glb) as { nodes?: { name?: string }[] };
  return new Set((json.nodes ?? []).flatMap((n) => (n.name ? [stripLevelPrefix(n.name)] : [])));
}

/** ASCII file-name slug of the project name, `home` if nothing is left. */
export function fileSlug(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return slug || 'home';
}

/**
 * Builds the zip from the project and its latest stored GLB. The YAML is generated from the
 * project; every `object_id` it binds must exist in the GLB, or `StaleExportError` is thrown.
 */
export function buildHaPackage(project: Project, glb: Uint8Array): HaPackage {
  const folder = haProjectFolder(project.id);
  const version = createHash('sha256').update(glb).digest('hex').slice(0, 12);
  const config = buildCardConfig(project, cardModelRef(project.id, version));

  const nodes = glbNodeNames(glb);
  const missing = [...new Set(config.entities.map((e) => e.object_id))].filter(
    (n) => !nodes.has(n),
  );
  if (missing.length > 0) throw new StaleExportError(missing);

  const { obj, mtl } = exportObj(project, { ...HA_GLB_OPTIONS, mtlFileName: 'home.mtl' });
  const files: Zippable = {
    floorplan3d: {
      [folder]: {
        'home.glb': glb,
        'home.obj': strToU8(obj),
        'home.mtl': strToU8(mtl),
      },
    },
    'floor3d-card.yaml': strToU8(toYaml(config)),
    'README.txt': strToU8(
      readmeText({
        projectName: project.name,
        folder,
        boundEntities: [...new Set(config.entities.map((e) => e.entity))],
        hasCeilingsOrRoof: hasCeilingsOrRoof(glb),
      }),
    ),
  };
  // A fixed timestamp keeps the zip byte-identical for the same inputs.
  const zip = zipSync(files, { level: 6, mtime: new Date('2026-01-01T00:00:00Z') });
  return { zip, fileName: `${fileSlug(project.name)}-ha-package.zip`, version };
}

/** Whether the GLB was exported with ceilings or the roof (they hide rooms in the card). */
function hasCeilingsOrRoof(glb: Uint8Array): boolean {
  const json = glbJson(glb) as {
    nodes?: { mesh?: number; extras?: { role?: string } }[];
  };
  return (json.nodes ?? []).some(
    (n) => n.mesh !== undefined && (n.extras?.role === 'ceiling' || n.extras?.role === 'roof'),
  );
}
