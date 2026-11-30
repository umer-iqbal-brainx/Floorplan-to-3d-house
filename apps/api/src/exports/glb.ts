/** Content type of an uploaded or served export. */
export const GLB_CONTENT_TYPE = 'model/gltf-binary';

/**
 * Largest accepted GLB upload. The plan's soft target is 5 MB (the web app warns above it); this
 * hard cap stays under nginx's `client_max_body_size 21m` for /api in apps/web/nginx.conf.
 */
export const MAX_EXPORT_BYTES = 20 * 1024 * 1024;

const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a; // 'JSON'

/**
 * Why `data` is not a well-formed GLB 2.0 container, or `null` if it is. Checks the header and
 * chunk framing only; the web app runs the full glTF checks before upload.
 */
export function glbProblem(data: Buffer): string | null {
  if (data.length < 20) return 'File is too short to be a GLB';
  if (data.readUInt32LE(0) !== GLB_MAGIC) return 'Not a GLB file';
  if (data.readUInt32LE(4) !== 2) return 'Only glTF 2.0 GLB files are accepted';
  if (data.readUInt32LE(8) !== data.length) return 'GLB length header does not match the body';
  const jsonLength = data.readUInt32LE(12);
  if (data.readUInt32LE(16) !== CHUNK_JSON || 20 + jsonLength > data.length) {
    return 'GLB has no JSON chunk';
  }
  return null;
}

/** MinIO key of a project's latest GLB. M3 builds the Home Assistant zip from it. */
export const exportKey = (projectId: string) => `exports/${projectId}/home.glb`;
