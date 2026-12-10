import type { ExportOptions } from '@floorplan/geometry';

/**
 * Export options the card config assumes. Ceilings and the roof hide the rooms from the card's
 * top-down camera (docs/spikes/floor3d-card.md rule 6), so the GLB pushed or zipped for Home
 * Assistant leaves both out. `levels` puts each floor in its own card level, so an upper slab
 * no longer hides the devices below. The card strips the level prefix, so the config's
 * `object_id`s are the plain node names; camera keys depend on roof and ceilings.
 */
export const HA_GLB_OPTIONS: ExportOptions = Object.freeze({
  roof: false,
  ceilings: false,
  levels: true,
});

/** Folder under `/config/www/floorplan3d/` (and the companion integration's `project_id`). */
export const HA_PROJECT_FOLDER = /^[a-z0-9_-]{1,64}$/;
/** File name of the model inside the project folder. */
export const HA_MODEL_FILE = 'home.glb';
const VERSION = /^[A-Za-z0-9_-]{1,64}$/;

/** Where the card finds the model: folder URL (trailing `/`) and file name (query allowed). */
export interface CardModelRef {
  path: string;
  objfile: string;
}

/** Project id as a Home Assistant folder name: lowercased, must match `[a-z0-9_-]{1,64}`. */
export function haProjectFolder(projectId: string): string {
  const folder = projectId.toLowerCase();
  if (!HA_PROJECT_FOLDER.test(folder)) {
    throw new Error(`Project id "${projectId}" is not a valid Home Assistant folder name`);
  }
  return folder;
}

/** `/local/floorplan3d/<id>/` + `home.glb` (or `home.glb?v=<version>` for cache busting). */
export function cardModelRef(projectId: string, version?: string): CardModelRef {
  if (version !== undefined && !VERSION.test(version)) {
    throw new Error(`Invalid model version "${version}"`);
  }
  return {
    path: `/local/floorplan3d/${haProjectFolder(projectId)}/`,
    objfile: version ? `${HA_MODEL_FILE}?v=${version}` : HA_MODEL_FILE,
  };
}

/** Same as `cardModelRef`, as one URL: `/local/floorplan3d/<id>/home.glb?v=<version>`. */
export function haModelUrl(projectId: string, version?: string): string {
  const ref = cardModelRef(projectId, version);
  return ref.path + ref.objfile;
}

/** Splits a model URL path into the card's `path` (folder) and `objfile` (file + query). */
export function splitModelPath(modelPath: string): CardModelRef {
  const [pathPart = '', query] = splitOnce(modelPath, '?');
  const slash = pathPart.lastIndexOf('/');
  const file = pathPart.slice(slash + 1);
  if (slash < 0 || file.length === 0 || !/\.(glb|obj)$/i.test(file)) {
    throw new Error(`Model path "${modelPath}" must end with a .glb or .obj file name`);
  }
  return {
    path: pathPart.slice(0, slash + 1),
    objfile: query === undefined ? file : `${file}?${query}`,
  };
}

function splitOnce(s: string, sep: string): [string, string | undefined] {
  const i = s.indexOf(sep);
  return i < 0 ? [s, undefined] : [s.slice(0, i), s.slice(i + 1)];
}
