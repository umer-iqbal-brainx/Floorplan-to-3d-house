// Generates BrainX-owned synthetic architect-style plans with exact ground truth.
//   tsx src/synth.ts   -> samples/synth-a.png, synth-a.gt.json, synth-b.png, synth-b.gt.json
// Coordinates are authored in metres from the top-left (y-down), rendered at PX_PER_M.
import sharp from "sharp";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const PX_PER_M = 60;
const MARGIN_M = 1.6;
const EXT = 0.3, INT = 0.12;

type W = [number, number, number, number, number]; // x1,y1,x2,y2,thickness (m)
interface Door { wall: number; from: number; to: number; hinge: "start" | "end"; swing: "left" | "right" }
interface Win { wall: number; from: number; to: number }
interface Room { label: string; poly: [number, number][]; dims: string }
interface Plan { name: string; w: number; h: number; walls: W[]; doors: Door[]; windows: Win[]; rooms: Room[] }

const plans: Plan[] = [
  {
    name: "synth-a", w: 10, h: 8,
    walls: [
      [0, 0, 10, 0, EXT], [10, 0, 10, 8, EXT], [10, 8, 0, 8, EXT], [0, 8, 0, 0, EXT],
      [6, 0, 6, 8, INT], [6, 4, 10, 4, INT],
    ],
    doors: [
      { wall: 2, from: 7, to: 8, hinge: "start", swing: "right" }, // front door, swings in
      { wall: 4, from: 1, to: 1.9, hinge: "start", swing: "left" },
      { wall: 4, from: 5, to: 5.8, hinge: "end", swing: "right" },
    ],
    windows: [{ wall: 0, from: 2, to: 4 }, { wall: 1, from: 1.5, to: 3 }, { wall: 0, from: 7.5, to: 9 }],
    rooms: [
      { label: "LIVING", poly: [[0, 0], [6, 0], [6, 8], [0, 8]], dims: "6.00 x 8.00" },
      { label: "BED 1", poly: [[6, 0], [10, 0], [10, 4], [6, 4]], dims: "4.00 x 4.00" },
      { label: "BATH", poly: [[6, 4], [10, 4], [10, 8], [6, 8]], dims: "4.00 x 4.00" },
    ],
  },
  {
    name: "synth-b", w: 14, h: 11,
    walls: [
      [0, 0, 14, 0, EXT], [14, 0, 14, 6, EXT], [14, 6, 8, 6, EXT], [8, 6, 8, 11, EXT], [8, 11, 0, 11, EXT], [0, 11, 0, 0, EXT],
      [5, 0, 5, 11, INT], [0, 6, 5, 6, INT], [10, 0, 10, 6, INT], [10, 3, 14, 3, INT],
    ],
    doors: [
      { wall: 4, from: 6, to: 7, hinge: "end", swing: "left" },
      { wall: 6, from: 2, to: 2.9, hinge: "start", swing: "right" },
      { wall: 6, from: 8, to: 8.9, hinge: "end", swing: "left" },
      { wall: 8, from: 1, to: 1.8, hinge: "start", swing: "left" },
      { wall: 8, from: 4, to: 4.8, hinge: "end", swing: "left" },
    ],
    windows: [
      { wall: 0, from: 1.5, to: 3.5 }, { wall: 0, from: 6.5, to: 8.5 }, { wall: 0, from: 11, to: 13 },
      { wall: 1, from: 3.8, to: 5.2 }, { wall: 5, from: 1.5, to: 3.5 }, { wall: 3, from: 1.5, to: 3.5 },
    ],
    rooms: [
      { label: "KIT", poly: [[0, 0], [5, 0], [5, 6], [0, 6]], dims: "5.00 x 6.00" },
      { label: "LIVING", poly: [[5, 0], [10, 0], [10, 6], [8, 6], [8, 11], [5, 11]], dims: "" },
      { label: "BED 1", poly: [[10, 0], [14, 0], [14, 3], [10, 3]], dims: "4.00 x 3.00" },
      { label: "BED 2", poly: [[10, 3], [14, 3], [14, 6], [10, 6]], dims: "4.00 x 3.00" },
      { label: "BED 3", poly: [[0, 6], [5, 6], [5, 11], [0, 11]], dims: "5.00 x 5.00" },
    ],
  },
];

const P = (m: number) => (m + MARGIN_M) * PX_PER_M;

function render(p: Plan): { svg: string; width: number; height: number } {
  const width = Math.round((p.w + 2 * MARGIN_M) * PX_PER_M);
  const height = Math.round((p.h + 2 * MARGIN_M) * PX_PER_M);
  const out: string[] = [`<rect width="${width}" height="${height}" fill="white"/>`];
  // walls as thick lines with square caps so corners close
  for (const [x1, y1, x2, y2, t] of p.walls)
    out.push(`<line x1="${P(x1)}" y1="${P(y1)}" x2="${P(x2)}" y2="${P(y2)}" stroke="#222" stroke-width="${t * PX_PER_M}" stroke-linecap="square"/>`);
  const along = (wi: number, d: number) => {
    const [x1, y1, x2, y2] = p.walls[wi]!;
    const L = Math.hypot(x2 - x1, y2 - y1);
    return { x: x1 + ((x2 - x1) * d) / L, y: y1 + ((y2 - y1) * d) / L, ux: (x2 - x1) / L, uy: (y2 - y1) / L };
  };
  const gap = (wi: number, from: number, to: number) => {
    const t = p.walls[wi]![4];
    const a = along(wi, from), b = along(wi, to);
    out.push(`<line x1="${P(a.x)}" y1="${P(a.y)}" x2="${P(b.x)}" y2="${P(b.y)}" stroke="white" stroke-width="${t * PX_PER_M + 2}"/>`);
    return { a, b, t };
  };
  for (const w of p.windows) {
    const { a, b, t } = gap(w.wall, w.from, w.to);
    const nx = -a.uy, ny = a.ux;
    for (const k of [-0.5, 0, 0.5]) {
      const o = k * t;
      out.push(`<line x1="${P(a.x + nx * o)}" y1="${P(a.y + ny * o)}" x2="${P(b.x + nx * o)}" y2="${P(b.y + ny * o)}" stroke="#222" stroke-width="1.5"/>`);
    }
  }
  for (const d of p.doors) {
    const { a, b } = gap(d.wall, d.from, d.to);
    const hinge = d.hinge === "start" ? a : b;
    const free = d.hinge === "start" ? b : a;
    // visual left of the wall direction in a y-down image is (uy, -ux)
    const s = d.swing === "left" ? 1 : -1;
    const nx = s * a.uy, ny = -s * a.ux;
    const r = d.to - d.from;
    const tip = { x: hinge.x + nx * r, y: hinge.y + ny * r };
    const cross = (tip.x - hinge.x) * (free.y - hinge.y) - (tip.y - hinge.y) * (free.x - hinge.x);
    out.push(`<line x1="${P(hinge.x)}" y1="${P(hinge.y)}" x2="${P(tip.x)}" y2="${P(tip.y)}" stroke="#222" stroke-width="2"/>`);
    out.push(`<path d="M ${P(tip.x)} ${P(tip.y)} A ${r * PX_PER_M} ${r * PX_PER_M} 0 0 ${cross > 0 ? 1 : 0} ${P(free.x)} ${P(free.y)}" fill="none" stroke="#222" stroke-width="1"/>`);
  }
  for (const r of p.rooms) {
    const cx = r.poly.reduce((s, q) => s + q[0], 0) / r.poly.length;
    const cy = r.poly.reduce((s, q) => s + q[1], 0) / r.poly.length;
    out.push(`<text x="${P(cx)}" y="${P(cy)}" font-family="Helvetica, Arial, sans-serif" font-size="18" font-weight="bold" text-anchor="middle">${r.label}</text>`);
    if (r.dims) out.push(`<text x="${P(cx)}" y="${P(cy) + 22}" font-family="Helvetica, Arial, sans-serif" font-size="14" text-anchor="middle">${r.dims}</text>`);
  }
  // overall dimension line above the plan
  const y = P(-0.9);
  out.push(`<line x1="${P(0)}" y1="${y}" x2="${P(p.w)}" y2="${y}" stroke="#222" stroke-width="1"/>`);
  for (const x of [0, p.w]) out.push(`<line x1="${P(x)}" y1="${y - 8}" x2="${P(x)}" y2="${y + 8}" stroke="#222" stroke-width="1"/>`);
  out.push(`<text x="${P(p.w / 2)}" y="${y - 6}" font-family="Helvetica, Arial, sans-serif" font-size="14" text-anchor="middle">${p.w.toFixed(2)} m</text>`);
  out.push(`<text x="${P(0)}" y="${height - 12}" font-family="Helvetica, Arial, sans-serif" font-size="13">GROUND FLOOR PLAN</text>`);
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${out.join("")}</svg>`, width, height };
}

const dir = path.resolve(here, "../samples");
mkdirSync(dir, { recursive: true });
for (const p of plans) {
  const { svg, width, height } = render(p);
  await sharp(Buffer.from(svg)).png().toFile(path.join(dir, `${p.name}.png`));
  const gt = {
    source: "synthetic (src/synth.ts), BrainX-owned",
    image: { width, height },
    m_per_px: 1 / PX_PER_M,
    walls: p.walls.map(([x1, y1, x2, y2]) => ({ x1: P(x1), y1: P(y1), x2: P(x2), y2: P(y2) })),
    openings: [
      ...p.doors.map((d) => ({ kind: "door", wall: d.wall, from_m: d.from, to_m: d.to, hinge: d.hinge, swing: d.swing })),
      ...p.windows.map((w) => ({ kind: "window", wall: w.wall, from_m: w.from, to_m: w.to })),
    ],
  };
  writeFileSync(path.join(dir, `${p.name}.gt.json`), JSON.stringify(gt, null, 2));
  console.log(`${p.name}: ${width}x${height}`);
}
