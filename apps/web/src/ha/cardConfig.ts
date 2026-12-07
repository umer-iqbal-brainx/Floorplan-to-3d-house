/**
 * Minimal local stand-in for `@floorplan/ha-card` (owned by m3-package), same exports and
 * signatures as agreed. On merge, delete this file and import from '@floorplan/ha-card' in
 * push.ts. The stand-in adds no entities: the real package maps devices to card entities.
 */
import type { ExportOptions } from '@floorplan/geometry';
import type { Project } from '@floorplan/plan-schema';

/**
 * True while this stand-in is in use: its cards carry no entities, so push keeps the entities of
 * an existing card and the panel says links are not pushed yet. Remove with this file on merge.
 */
export const CARD_GENERATOR_STAND_IN = true;

export interface CardModelRef {
  /** Folder URL with trailing slash, `/local/floorplan3d/<folder>/`. */
  path: string;
  /** `home.glb` or `home.glb?v=<version>`. */
  objfile: string;
}

export interface Floor3dEntity {
  entity: string;
  type3d: string;
  object_id: string;
  [k: string]: unknown;
}

export interface Floor3dCardConfig {
  type: 'custom:floor3d-card';
  path: string;
  objfile: string;
  entities: Floor3dEntity[];
  [k: string]: unknown;
}

/** exportGlb options the card config assumes (no roof, no ceilings: spike A rule 6). */
export const HA_GLB_OPTIONS: ExportOptions = { roof: false, ceilings: false };

export function haProjectFolder(projectId: string): string {
  const folder = projectId.toLowerCase();
  if (!/^[a-z0-9_-]{1,64}$/.test(folder)) throw new Error('Project id is not a valid HA folder');
  return folder;
}

export function cardModelRef(projectId: string, version?: string): CardModelRef {
  return {
    path: `/local/floorplan3d/${haProjectFolder(projectId)}/`,
    objfile: version ? `home.glb?v=${encodeURIComponent(version)}` : 'home.glb',
  };
}

export function buildCardConfig(project: Project, model: CardModelRef): Floor3dCardConfig {
  return {
    type: 'custom:floor3d-card',
    name: project.name,
    path: model.path,
    objfile: model.objfile,
    backgroundColor: '#f5f7f6',
    globalLightPower: 0.8,
    entities: [],
  };
}
