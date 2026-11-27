import * as THREE from 'three';

const r = (n: number) => Math.round(n * 1000) / 1000 + 0; // + 0 turns -0 into 0

/** Node tree as "indent name [min] [max]" lines: the golden-file format. */
export function summarize(root: THREE.Object3D): string {
  const lines: string[] = [];
  const walk = (o: THREE.Object3D, depth: number) => {
    const box = new THREE.Box3().setFromObject(o);
    const bbox = box.isEmpty()
      ? 'empty'
      : `[${[box.min.x, box.min.y, box.min.z].map(r).join(', ')}] [${[box.max.x, box.max.y, box.max.z].map(r).join(', ')}]`;
    lines.push(`${'  '.repeat(depth)}${o.name} ${bbox}`);
    for (const c of o.children) walk(c, depth + 1);
  };
  walk(root, 0);
  return lines.join('\n') + '\n';
}

export function meshes(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}
