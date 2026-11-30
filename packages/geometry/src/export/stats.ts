/** Plan target for one model (docs/plan.md, M2): warn above this many bytes. */
export const GLB_SIZE_BUDGET_BYTES = 5 * 1024 * 1024;

export interface ExportStats {
  /** File size in bytes. */
  byteSize: number;
  /** Triangles across all mesh primitives. */
  triangleCount: number;
  /** Mesh nodes (every one is a named, bindable object). */
  meshCount: number;
  /** All nodes, groups included. */
  nodeCount: number;
  /** Human-readable warnings, for example over the size budget. Empty when all is well. */
  warnings: string[];
}

const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a; // 'JSON'

interface GltfJson {
  nodes?: { mesh?: number }[];
  meshes?: {
    primitives: { mode?: number; indices?: number; attributes: { POSITION?: number } }[];
  }[];
  accessors?: { count: number }[];
}

/** Reads the JSON chunk of a GLB (header and first chunk only, no buffer data). */
export function readGlbJson(glb: ArrayBuffer): unknown {
  const view = new DataView(glb);
  if (glb.byteLength < 20 || view.getUint32(0, true) !== GLB_MAGIC) {
    throw new Error('Not a GLB file (bad magic)');
  }
  const version = view.getUint32(4, true);
  if (version !== 2) throw new Error(`Unsupported GLB version ${version}`);
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== CHUNK_JSON || 20 + jsonLength > glb.byteLength) {
    throw new Error('GLB has no JSON chunk');
  }
  return JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, jsonLength)));
}

/** Size, triangle and node counts of a GLB, with a warning above the size budget. */
export function glbStats(glb: ArrayBuffer, budgetBytes = GLB_SIZE_BUDGET_BYTES): ExportStats {
  const json = readGlbJson(glb) as GltfJson;
  const accessors = json.accessors ?? [];
  const nodes = json.nodes ?? [];
  let triangleCount = 0;
  let meshCount = 0;
  for (const node of nodes) {
    if (node.mesh === undefined) continue;
    meshCount++;
    for (const p of json.meshes?.[node.mesh]?.primitives ?? []) {
      if ((p.mode ?? 4) !== 4) continue; // triangles only; the exporter emits nothing else
      const acc = p.indices ?? p.attributes.POSITION;
      if (acc !== undefined) triangleCount += Math.floor((accessors[acc]?.count ?? 0) / 3);
    }
  }
  const warnings: string[] = [];
  if (glb.byteLength > budgetBytes) {
    warnings.push(
      `The model is ${formatBytes(glb.byteLength)}, above the ${formatBytes(budgetBytes)} target. ` +
        'Home Assistant dashboards may load it slowly. Try leaving out the roof or ceilings, or ' +
        'simplify the plan.',
    );
  }
  return { byteSize: glb.byteLength, triangleCount, meshCount, nodeCount: nodes.length, warnings };
}

/** 1536 -> "1.5 KB", 5242880 -> "5.0 MB" (binary units, one decimal). */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// The package compiles without DOM types; TextDecoder exists in browsers and Node.
declare const TextDecoder: new () => { decode(bytes: Uint8Array): string };
