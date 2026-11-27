// Builds a tiny valid GLB (a 4 x 2.8 x 3 m box named Room_Test) so the push can be tested
// without the real geometry package. Use a file from Spike A for the real card check.

export function makeTestGlb(color: [number, number, number] = [0.8, 0.8, 0.85]): Uint8Array {
  const [w, h, d] = [4, 2.8, 3];
  // 24 vertices (4 per face) so each face is flat, 36 indices.
  const faces: [number[], number[]][] = [
    [[1, 0, 0], [w, 0, 0, w, h, 0, w, h, d, w, 0, d]],
    [[-1, 0, 0], [0, 0, d, 0, h, d, 0, h, 0, 0, 0, 0]],
    [[0, 1, 0], [0, h, 0, 0, h, d, w, h, d, w, h, 0]],
    [[0, -1, 0], [0, 0, 0, w, 0, 0, w, 0, d, 0, 0, d]],
    [[0, 0, 1], [0, 0, d, w, 0, d, w, h, d, 0, h, d]],
    [[0, 0, -1], [w, 0, 0, 0, 0, 0, 0, h, 0, w, h, 0]],
  ];
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  faces.forEach(([n, p], f) => {
    pos.push(...p);
    for (let i = 0; i < 4; i++) nrm.push(...n);
    const b = f * 4;
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const posBytes = new Float32Array(pos);
  const nrmBytes = new Float32Array(nrm);
  const idxBytes = new Uint16Array(idx);
  const bin = new Uint8Array(pad4(posBytes.byteLength + nrmBytes.byteLength + idxBytes.byteLength));
  bin.set(new Uint8Array(posBytes.buffer), 0);
  bin.set(new Uint8Array(nrmBytes.buffer), posBytes.byteLength);
  bin.set(new Uint8Array(idxBytes.buffer), posBytes.byteLength + nrmBytes.byteLength);

  const gltf = {
    asset: { version: "2.0", generator: "floorplan3d spike ha-push" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: "House", children: [1] },
      { name: "Room_Test", mesh: 0 },
    ],
    meshes: [{ name: "Room_Test", primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    materials: [{ name: "Wall", pbrMetallicRoughness: { baseColorFactor: [...color, 1], metallicFactor: 0, roughnessFactor: 1 } }],
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytes.byteLength, target: 34962 },
      { buffer: 0, byteOffset: posBytes.byteLength, byteLength: nrmBytes.byteLength, target: 34962 },
      { buffer: 0, byteOffset: posBytes.byteLength + nrmBytes.byteLength, byteLength: idxBytes.byteLength, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 24, type: "VEC3", min: [0, 0, 0], max: [w, h, d] },
      { bufferView: 1, componentType: 5126, count: 24, type: "VEC3" },
      { bufferView: 2, componentType: 5123, count: 36, type: "SCALAR" },
    ],
  };
  const jsonRaw = new TextEncoder().encode(JSON.stringify(gltf));
  const json = new Uint8Array(pad4(jsonRaw.byteLength)).fill(0x20);
  json.set(jsonRaw);

  const total = 12 + 8 + json.byteLength + 8 + bin.byteLength;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // "glTF"
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, json.byteLength, true);
  dv.setUint32(16, 0x4e4f534a, true); // "JSON"
  out.set(json, 20);
  const binStart = 20 + json.byteLength;
  dv.setUint32(binStart, bin.byteLength, true);
  dv.setUint32(binStart + 4, 0x004e4942, true); // "BIN\0"
  out.set(bin, binStart + 8);
  return out;
}

function pad4(n: number): number {
  return (n + 3) & ~3;
}
