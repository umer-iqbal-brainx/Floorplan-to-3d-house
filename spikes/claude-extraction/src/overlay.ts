// Draws extracted geometry over a plan image as PNG (sharp + SVG composite).
//   tsx src/overlay.ts <original-image> <out/NAME/final.json> [out.png]
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { planToPx, swingNormal } from "./postprocess.js";
import type { PostprocessResult, RawExtraction, Vec2 } from "./types.js";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

async function composite(image: Buffer | string, svgBody: string): Promise<Buffer> {
  const img = sharp(image);
  const { width, height } = await img.metadata();
  if (!width || !height) throw new Error("Could not read image size");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${svgBody}</svg>`;
  return img.flatten({ background: "#ffffff" })
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
    .png().toBuffer();
}

/** Pass-2 overlay: Claude's own raw walls (red) and openings (blue), in the resized image's px. */
export async function drawRawOverlay(resizedImage: Buffer, raw: RawExtraction): Promise<Buffer> {
  const sw = Math.max(2, Math.round(Math.max(raw.image.width, raw.image.height) / 400));
  const parts: string[] = [];
  for (const w of raw.walls)
    parts.push(`<line x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}" stroke="red" stroke-width="${sw}" stroke-opacity="0.8"/>`);
  for (const o of raw.openings)
    parts.push(`<line x1="${o.x1}" y1="${o.y1}" x2="${o.x2}" y2="${o.y2}" stroke="blue" stroke-width="${sw * 2}" stroke-opacity="0.8"/>`);
  return composite(resizedImage, parts.join(""));
}

/** Final overlay: post-processed plan back on the original image. */
export async function drawFinalOverlay(originalImage: Buffer | string, res: PostprocessResult): Promise<Buffer> {
  const { plan, mPerPx, imageHeightPx: H } = res;
  const px = (p: Vec2) => planToPx(p, mPerPx, H);
  const meta = await sharp(originalImage).metadata();
  const sw = Math.max(2, Math.round(Math.max(meta.width ?? 0, meta.height ?? 0) / 400));
  const font = sw * 6;
  const parts: string[] = [];

  for (const r of plan.rooms) {
    const pts = r.polygon.map(px);
    parts.push(`<polygon points="${pts.map((p) => `${p.x},${p.y}`).join(" ")}" fill="#22aa55" fill-opacity="0.12" stroke="#22aa55" stroke-width="${sw / 2}"/>`);
    const c = pts.reduce((s, p) => ({ x: s.x + p.x / pts.length, y: s.y + p.y / pts.length }), { x: 0, y: 0 });
    parts.push(`<text x="${c.x}" y="${c.y}" font-size="${font}" font-family="sans-serif" fill="#117733" text-anchor="middle">${esc(r.label)}</text>`);
  }
  for (const s of plan.stairs) {
    const pts = s.polygon.map(px);
    parts.push(`<polygon points="${pts.map((p) => `${p.x},${p.y}`).join(" ")}" fill="#aa7700" fill-opacity="0.15" stroke="#aa7700" stroke-width="${sw / 2}"/>`);
  }
  const wallById = new Map(plan.walls.map((w) => [w.id, w]));
  for (const w of plan.walls) {
    const a = px(w.a), b = px(w.b);
    parts.push(`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="red" stroke-width="${sw}" stroke-opacity="0.75"/>`);
    parts.push(`<circle cx="${a.x}" cy="${a.y}" r="${sw * 1.2}" fill="red"/><circle cx="${b.x}" cy="${b.y}" r="${sw * 1.2}" fill="red"/>`);
  }
  for (const o of plan.openings) {
    const w = wallById.get(o.wallId);
    if (!w) continue;
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const half = o.widthM / 2 / L;
    const at = (t: number) => ({ x: w.a.x + t * (w.b.x - w.a.x), y: w.a.y + t * (w.b.y - w.a.y) });
    const s = at(o.t - half), e = at(o.t + half);
    const ps = px(s), pe = px(e);
    const colour = o.kind === "window" ? "#0077ff" : "blue";
    parts.push(`<line x1="${ps.x}" y1="${ps.y}" x2="${pe.x}" y2="${pe.y}" stroke="${colour}" stroke-width="${sw * 2.5}" stroke-opacity="0.85"/>`);
    // Door leaf + swing arc, computed in plan metres and projected back: checks the y-flip convention visually.
    if (o.hinge && o.swing) {
      const hinge = o.hinge === "start" ? s : e;
      const free = o.hinge === "start" ? e : s;
      const n = swingNormal(w, o.swing);
      const leafTip = { x: hinge.x + n.x * o.widthM, y: hinge.y + n.y * o.widthM };
      const ph = px(hinge), pt = px(leafTip), pf = px(free);
      const r = o.widthM / mPerPx;
      parts.push(`<line x1="${ph.x}" y1="${ph.y}" x2="${pt.x}" y2="${pt.y}" stroke="magenta" stroke-width="${sw}"/>`);
      parts.push(`<path d="M ${pt.x} ${pt.y} A ${r} ${r} 0 0 ${arcSweep(ph, pt, pf)} ${pf.x} ${pf.y}" fill="none" stroke="magenta" stroke-width="${sw / 2}" stroke-dasharray="${sw * 2},${sw}"/>`);
    }
  }
  return composite(originalImage, parts.join(""));
}

/** SVG sweep flag for the short arc from `from` to `to` around `centre` (screen coords, y-down). */
function arcSweep(centre: Vec2, from: Vec2, to: Vec2): 0 | 1 {
  const cross = (from.x - centre.x) * (to.y - centre.y) - (from.y - centre.y) * (to.x - centre.x);
  return cross > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [image, finalJson, outPng] = process.argv.slice(2);
  if (!image || !finalJson) {
    console.error("usage: tsx src/overlay.ts <original-image> <final.json> [out.png]");
    process.exit(1);
  }
  const res = JSON.parse(readFileSync(finalJson, "utf8")) as PostprocessResult;
  const out = outPng ?? finalJson.replace(/\.json$/, ".overlay.png");
  await sharp(await drawFinalOverlay(image, res)).toFile(out);
  console.log(`wrote ${out}`);
}
