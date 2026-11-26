import * as THREE from 'three';

// A synthetic body for the render tests: what GLTFLoader gives for one of the pack's bodies, small enough to reason about.

/** Vertices per synthetic part: a strip of triangles from y = 0 up to y = 2, two to a part. */
export const PER_PART = 4;
export const SOURCE = [0x804020, 0x204080, 0x408020, 0x202020, 0xe0e0d0];

/**
 * A loaded body as GLTFLoader gives it: a scene root holding the armature (two bones) and, beside it, a group of
 * skinned meshes on one skeleton, one per part, each with its own flat material named after the part.
 */
export function synthBody(parts: string[]): THREE.Group {
  const root = new THREE.Group();
  const armature = new THREE.Object3D();
  armature.name = 'CharacterArmature';
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  const leg = new THREE.Bone();
  leg.name = 'LowerLegL';
  leg.position.y = 1;
  hips.add(leg);
  const group = new THREE.Group();
  armature.add(group, hips);
  root.add(armature);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([hips, leg]);
  parts.forEach((name, i) => {
    const geo = new THREE.BufferGeometry();
    const y0 = (2 * i) / parts.length, y1 = (2 * (i + 1)) / parts.length;
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, y0, 0, 0.3, y0, 0, 0, y1, 0, 0.3, y1, 0], 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(PER_PART * 3).fill(0).map((_, k) => (k % 3 === 2 ? 1 : 0)), 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    const mat = new THREE.MeshStandardMaterial({ name, color: SOURCE[i] });
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.name = `part${i}`;
    group.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
  });
  return root;
}

export const skinnedMeshes = (o: THREE.Object3D) => {
  const out: THREE.SkinnedMesh[] = [];
  o.traverse((c) => { if ((c as THREE.SkinnedMesh).isSkinnedMesh) out.push(c as THREE.SkinnedMesh); });
  return out;
};
