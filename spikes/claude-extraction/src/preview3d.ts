// Quick 3D preview of extracted floors (spike only; the real geometry is M1's packages/geometry).
//   tsx src/preview3d.ts out/floor1 out/floor2 out/floor3   -> out/preview3d.html
// Uses plandoc.pass2.json (or plandoc.json) from each folder, stacks floors in the order given.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dirs = process.argv.slice(2);
if (!dirs.length) { console.error("usage: tsx src/preview3d.ts <out/NAME> [...]"); process.exit(1); }
const floors = dirs.map((d) => {
  const f = existsSync(path.join(d, "plandoc.pass2.json")) ? "plandoc.pass2.json" : "plandoc.json";
  return { name: path.basename(d), plan: JSON.parse(readFileSync(path.join(d, f), "utf8")).plan };
});
// Inline JSON safely inside a <script> tag.
const data = JSON.stringify(floors).replace(/</g, "\\u003c");

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Spike C 3D Preview</title>
<style>html,body{margin:0;height:100%;background:#eef1f4;font:13px system-ui,sans-serif}#ui{position:absolute;top:10px;left:10px;background:#fff;padding:8px 10px;border-radius:6px;box-shadow:0 1px 4px #0002}label{display:block}</style>
<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"}}</script>
</head><body><div id="ui"><b>Spike C preview</b> (walls, openings, room floors)<div id="toggles"></div></div>
<script type="module">
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
const FLOORS = ${data};
const H = 2.8, SLAB = 0.2;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 500);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight); renderer.setPixelRatio(devicePixelRatio);
document.body.appendChild(renderer.domElement);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(10, 20, 12); scene.add(sun);
const mats = {
  ext: new THREE.MeshStandardMaterial({ color: 0xd8cbb8 }), int: new THREE.MeshStandardMaterial({ color: 0xf4f1ea }),
  glass: new THREE.MeshStandardMaterial({ color: 0x7fb8e6, transparent: true, opacity: 0.45 }),
  door: new THREE.MeshStandardMaterial({ color: 0x9a6b3f }), floor: new THREE.MeshStandardMaterial({ color: 0xc9d6c4, side: THREE.DoubleSide }),
};
// plan (x, y) metres, Y-up  ->  three (x, elevation, -y)
function box(group, ax, ay, bx, by, t, y0, y1, mat) {
  const L = Math.hypot(bx - ax, by - ay); if (L < 0.01 || y1 - y0 < 0.01) return;
  const m = new THREE.Mesh(new THREE.BoxGeometry(L, y1 - y0, t), mat);
  m.position.set((ax + bx) / 2, (y0 + y1) / 2, -(ay + by) / 2);
  m.rotation.y = Math.atan2(by - ay, bx - ax);
  group.add(m);
}
const groups = [];
const bbox = new THREE.Box3();
FLOORS.forEach((f, i) => {
  const g = new THREE.Group(); const e = i * (H + SLAB);
  for (const w of f.plan.walls) {
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const ops = f.plan.openings.filter((o) => o.wallId === w.id)
      .map((o) => ({ ...o, s: Math.max(0, o.t - o.widthM / 2 / L), e: Math.min(1, o.t + o.widthM / 2 / L) })).sort((p, q) => p.s - q.s);
    const at = (t) => ({ x: w.a.x + t * (w.b.x - w.a.x), y: w.a.y + t * (w.b.y - w.a.y) });
    const mat = w.exterior ? mats.ext : mats.int; const t = Math.max(w.thicknessM, 0.08);
    let cur = 0;
    for (const o of ops) {
      if (o.s > cur) { const p = at(cur), q = at(o.s); box(g, p.x, p.y, q.x, q.y, t, e, e + H, mat); }
      const p = at(o.s), q = at(o.e);
      box(g, p.x, p.y, q.x, q.y, t, e, e + o.sillM, mat);                    // below sill
      box(g, p.x, p.y, q.x, q.y, t, e + o.sillM + o.heightM, e + H, mat);     // above head
      if (o.kind === "window") box(g, p.x, p.y, q.x, q.y, 0.03, e + o.sillM, e + o.sillM + o.heightM, mats.glass);
      else if (o.kind === "door" || o.kind === "double_door") {
        // Leaf opened 70 degrees towards the swing side. A double door gets two half leaves,
        // one hinged at each end. Sliding and garage doors are left as plain gaps on purpose.
        const dx = (w.b.x - w.a.x) / L, dy = (w.b.y - w.a.y) / L;
        const n = o.swing === "left" ? { x: -dy, y: dx } : { x: dy, y: -dx };
        const leaf = (hinge, free) => {
          const ux = free.x - hinge.x, uy = free.y - hinge.y, wdt = Math.hypot(ux, uy);
          const c = Math.cos(1.22), s = Math.sin(1.22);
          const tip = { x: hinge.x + (ux / wdt * c + n.x * s) * wdt, y: hinge.y + (uy / wdt * c + n.y * s) * wdt };
          box(g, hinge.x, hinge.y, tip.x, tip.y, 0.04, e, e + o.heightM, mats.door);
        };
        if (o.kind === "door") leaf(o.hinge === "start" ? p : q, o.hinge === "start" ? q : p);
        else { const m = at((o.s + o.e) / 2); leaf(p, m); leaf(q, m); }
      }
      cur = Math.max(cur, o.e);
    }
    if (cur < 1) { const p = at(cur), q = at(1); box(g, p.x, p.y, q.x, q.y, t, e, e + H, mat); }
  }
  for (const r of f.plan.rooms) {
    const shape = new THREE.Shape(r.polygon.map((p) => new THREE.Vector2(p.x, p.y)));
    const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), mats.floor);
    m.rotation.x = -Math.PI / 2; m.position.y = e + 0.01; g.add(m);
  }
  scene.add(g); groups.push(g); bbox.expandByObject(g);
  const lab = document.createElement("label");
  const box1 = document.createElement("input");
  box1.type = "checkbox"; box1.checked = true;
  box1.onchange = () => { g.visible = box1.checked; };
  lab.append(box1, document.createTextNode(" " + f.name));
  document.getElementById("toggles").appendChild(lab);
});
const c = bbox.getCenter(new THREE.Vector3()), size = bbox.getSize(new THREE.Vector3()).length();
camera.position.set(c.x + size * 0.8, c.y + size * 0.6, c.z + size * 0.9);
const controls = new OrbitControls(camera, renderer.domElement); controls.target.copy(c); controls.update();
addEventListener("resize", () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
</script></body></html>`;
const out = path.resolve(here, "../out/preview3d.html");
writeFileSync(out, html);
console.log(`wrote ${out}`);
