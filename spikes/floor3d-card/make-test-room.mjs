// Spike A (M0-2): build test-room.glb for floor3d-card.
// One room, walls, a light placeholder (Light_LivingRoom) and two door leaves:
// Door_Main (south wall, leaf along X) and Door_LivingRoom_02 (east wall, leaf along Z).
// Y-up, metres. Plan x -> +X, plan y -> -Z, origin at the bottom-left of the plan.
//
// Usage: node make-test-room.mjs [--out path.glb] [--door-node-pivot]
//   --door-node-pivot  put the door's node origin at the hinge (geometry offset from it)
//                      instead of baking every mesh to an identity transform.
//                      floor3d-card v.1.5.3 breaks with this; kept to reproduce it.
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// GLTFExporter (binary) uses FileReader, which Node does not have.
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((buf) => { this.result = buf; this.onloadend?.(); });
    }
    readAsDataURL(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(buf).toString('base64')}`;
        this.onloadend?.();
      });
    }
  };
}

const args = process.argv.slice(2);
const outArg = args.indexOf('--out');
if (outArg >= 0 && !args[outArg + 1]) {
  console.error('Usage: node make-test-room.mjs [--out path.glb] [--door-node-pivot]');
  process.exit(1);
}
const OUT = resolve(outArg >= 0 ? args[outArg + 1] : 'test-room.glb');
const DOOR_NODE_PIVOT = args.includes('--door-node-pivot');

// Room and door dimensions (metres)
const W = 4.0;      // plan x extent (outer)
const D = 3.0;      // plan y extent (outer)
const H = 2.8;      // wall height
const T = 0.15;     // wall thickness
const DOOR_X0 = 1.0, DOOR_W = 0.9, DOOR_H = 2.1, LEAF_T = 0.04;
const DOOR2_Y0 = 1.0;  // second door in the east wall (wall runs along Z), plan y from DOOR2_Y0

const mat = (name, color, extra = {}) =>
  new THREE.MeshStandardMaterial({ name, color, roughness: 0.9, metalness: 0, ...extra });
const M = {
  wall: mat('Mat_Wall', 0xe8e4dc),
  slab: mat('Mat_Slab', 0x9a8f80),
  floor: mat('Mat_Floor_LivingRoom', 0xc8a878),
  door: mat('Mat_Door', 0x7a4a24),
  light: mat('Mat_Light', 0xfff2b0, { emissive: 0x403a20 }),
};

// Axis-aligned box from plan-space min/max (x, y) and height range, as world-space geometry.
function boxGeom(px0, px1, py0, py1, y0, y1) {
  const g = new THREE.BoxGeometry(px1 - px0, y1 - y0, py1 - py0);
  g.translate((px0 + px1) / 2, (y0 + y1) / 2, -(py0 + py1) / 2);
  return g;
}
// Every mesh is one geometry + one material (one glTF primitive). Multi-primitive meshes
// load as a Group in three.js, and floor3d-card then cannot find .geometry on the object.
function mesh(name, geom, material) {
  const m = new THREE.Mesh(geom, material);
  m.name = name;
  return m;
}
function group(name, ...children) {
  const g = new THREE.Group();
  g.name = name;
  children.forEach((c) => g.add(c));
  return g;
}

// Walls: whole, one mesh each, under Structure. The south wall (plan y = 0) has the door
// opening, built as pieces (left, right, lintel) merged into one mesh.
const south = mergeGeometries([
  boxGeom(0, DOOR_X0, 0, T, 0, H),
  boxGeom(DOOR_X0 + DOOR_W, W, 0, T, 0, H),
  boxGeom(DOOR_X0, DOOR_X0 + DOOR_W, 0, T, DOOR_H, H),
]);
const structure = group(
  'Structure',
  mesh('Wall_Ext_01', south, M.wall),
  mesh('Wall_Ext_02', mergeGeometries([
    boxGeom(W - T, W, T, DOOR2_Y0, 0, H),
    boxGeom(W - T, W, DOOR2_Y0 + DOOR_W, D - T, 0, H),
    boxGeom(W - T, W, DOOR2_Y0, DOOR2_Y0 + DOOR_W, DOOR_H, H),
  ]), M.wall),
  mesh('Wall_Ext_03', boxGeom(0, W, D - T, D, 0, H), M.wall),
  mesh('Wall_Ext_04', boxGeom(0, T, T, D - T, 0, H), M.wall),
  mesh('Slab_0', boxGeom(0, W, 0, D, -0.1, 0), M.slab),
  // Ceiling_0 left out on purpose: the card's camera looks down from above.
);

// Door leaf, hinge on the left jamb (plan x = DOOR_X0), closed position in the wall centre line.
const leafY0 = T / 2 - LEAF_T / 2, leafY1 = T / 2 + LEAF_T / 2;
const doorGeom = boxGeom(DOOR_X0, DOOR_X0 + DOOR_W, leafY0, leafY1, 0, DOOR_H);
const door = mesh('Door_Main', doorGeom, M.door);
if (DOOR_NODE_PIVOT) {
  const hinge = new THREE.Vector3(DOOR_X0, 0, -T / 2);
  doorGeom.translate(-hinge.x, -hinge.y, -hinge.z);
  door.position.copy(hinge);
}

// Second door leaf in the east wall, leaf runs along Z. Always baked (identity transform).
const door2 = mesh('Door_LivingRoom_02',
  boxGeom(W - T / 2 - LEAF_T / 2, W - T / 2 + LEAF_T / 2, DOOR2_Y0, DOOR2_Y0 + DOOR_W, 0, DOOR_H), M.door);

const room = group(
  'Room_LivingRoom',
  mesh('Floor_LivingRoom', boxGeom(T, W - T, T, D - T, 0, 0.01), M.floor),
  door,
  door2,
  // Light placeholder: small box just under ceiling height, room centre.
  mesh('Light_LivingRoom', boxGeom(W / 2 - 0.1, W / 2 + 0.1, D / 2 - 0.1, D / 2 + 0.1, H - 0.08, H - 0.02), M.light),
);

const scene = new THREE.Scene();
scene.add(group('House', group('Floor_0', structure, room)));
scene.updateMatrixWorld(true);

const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, Buffer.from(glb));
console.log(`wrote ${OUT} (${glb.byteLength} bytes)${DOOR_NODE_PIVOT ? ' [door node pivot]' : ''}`);
