// Writes the two-floor fixture as GLB and OBJ + MTL for manual checks (docs/export.md).
// Usage: pnpm --filter @floorplan/geometry export:fixture [outDir]   (default: out/)
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { exportGlbWithStats, exportObj, formatBytes, twoFloorFixture } from '../dist/index.js';

const outDir = resolve(process.argv[2] ?? 'out');
await mkdir(outDir, { recursive: true });
const project = twoFloorFixture();
const { glb, stats } = await exportGlbWithStats(project);
await writeFile(resolve(outDir, 'home.glb'), new Uint8Array(glb));
const ha = await exportGlbWithStats(project, { roof: true, ceilings: false });
await writeFile(resolve(outDir, 'home-no-ceilings.glb'), new Uint8Array(ha.glb));
const { obj, mtl } = exportObj(project);
await writeFile(resolve(outDir, 'home.obj'), obj);
await writeFile(resolve(outDir, 'home.mtl'), mtl);
console.log(
  `Wrote ${outDir}/home.glb (${formatBytes(stats.byteSize)}, ${stats.triangleCount} triangles, ` +
    `${stats.meshCount} meshes), home-no-ceilings.glb, home.obj, home.mtl`,
);
for (const w of stats.warnings) console.warn(`Warning: ${w}`);
