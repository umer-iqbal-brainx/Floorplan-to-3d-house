// Re-runs post-processing and overlays from saved pass1/pass2 JSON (no API call).
//   tsx src/reprocess.ts <out/NAME> [--mpp M_PER_ORIGINAL_PX]
import sharp from "sharp";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { drawFinalOverlay } from "./overlay.js";
import { postprocess } from "./postprocess.js";
import type { RawExtraction } from "./types.js";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { mpp: { type: "string" } } });
const dir = positionals[0];
if (!dir) { console.error("usage: tsx src/reprocess.ts <out/NAME> [--mpp X]"); process.exit(1); }
const p1 = JSON.parse(readFileSync(path.join(dir, "pass1.json"), "utf8")) as {
  file: string; source_png?: string; mpp_original?: number | null;
  original: { width: number; height: number }; extraction: RawExtraction | null;
};
// Same scale as the original extract run unless overridden here.
const mpp = values.mpp !== undefined ? Number(values.mpp) : (p1.mpp_original ?? undefined);
if (mpp !== undefined && !(Number.isFinite(mpp) && mpp > 0)) { console.error(`bad --mpp ${values.mpp}`); process.exit(1); }
for (const [src, suffix] of [["pass1.json", ""], ["pass2.json", ".pass2"]] as const) {
  if (!existsSync(path.join(dir, src))) continue;
  const ex = (JSON.parse(readFileSync(path.join(dir, src), "utf8")) as { extraction: RawExtraction | null }).extraction;
  if (!ex) continue;
  const res = postprocess(ex, {
    originalWidth: p1.original.width, originalHeight: p1.original.height,
    mPerPx: mpp,
  });
  writeFileSync(path.join(dir, `final${suffix}.json`), JSON.stringify(res, null, 2));
  await sharp(await drawFinalOverlay(p1.source_png ?? p1.file, res)).toFile(path.join(dir, `overlay${suffix}.png`));
  console.log(`${src}: walls=${res.plan.walls.length} openings=${res.plan.openings.length} warnings=${res.warnings.length}`);
}
