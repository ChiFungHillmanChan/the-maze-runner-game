import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect } from 'vitest';

// What the human tests share (rig.test, motions.test): loading a GLB in Node, a body's LODs, skinning a LOD's vertices
// in a pose, and posing a rig at a time of a clip.

export const BRAM = 'public/humans/bram.glb';

export function parseGlb(file: string): Promise<GLTF> {
  const buf = readFileSync(file);
  return new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
}

export function skinnedUnder(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const out: THREE.SkinnedMesh[] = [];
  root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) out.push(o as THREE.SkinnedMesh); });
  return out;
}

/** Every SkinnedMesh of one LOD (the node so named): one per material primitive, together the LOD (ruling R4). */
export function lod(scene: THREE.Object3D, name: 'lod0' | 'lod1'): THREE.SkinnedMesh[] {
  const node = scene.getObjectByName(name);
  if (!node) throw new Error(`no ${name} node`);
  const meshes = skinnedUnder(node);
  if (meshes.length === 0) throw new Error(`${name} has no skinned mesh`);
  return meshes;
}

/** The key times of a clip (all of a retargeted clip's tracks share them). */
export const keyTimes = (clip: THREE.AnimationClip): number[] => Array.from(clip.tracks[0].times);

/** Every 5th key's time, and the last. */
export function everyFifth(clip: THREE.AnimationClip): number[] {
  const times = keyTimes(clip);
  const out = times.filter((_, k) => k % 5 === 0);
  if (out[out.length - 1] !== times[times.length - 1]) out.push(times[times.length - 1]);
  return out;
}

/**
 * Poses `root` at `time` of `clip`, played once and held (so the last key is the last key, not the first again), its
 * world matrices brought up to date.
 */
export function poser(root: THREE.Object3D): (clip: THREE.AnimationClip, time: number) => void {
  const mixer = new THREE.AnimationMixer(root);
  return (clip, time) => {
    mixer.stopAllAction();
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.reset().play();
    mixer.setTime(time);
    root.updateMatrixWorld(true);
  };
}

/**
 * One LOD's vertices, skinned as three's SkinnedMesh.getVertexPosition skins them (no morph is on), into one flat
 * world-space array, with each vertex's highest-weight bone (its index in the one shared skeleton).
 */
export interface Skin {
  readonly count: number;
  readonly main: Uint8Array;
  readonly bones: readonly THREE.Bone[];
  pose(out: Float32Array): Float32Array;
}

export function skinOf(meshes: readonly THREE.SkinnedMesh[]): Skin {
  const skeleton = meshes[0].skeleton;
  for (const m of meshes) if (m.skeleton.bones.some((b, i) => b !== skeleton.bones[i])) throw new Error('the LOD is not on one skeleton');
  const count = meshes.reduce((n, m) => n + m.geometry.getAttribute('position').count, 0);
  const main = new Uint8Array(count);
  let at = 0;
  for (const m of meshes) {
    const index = m.geometry.getAttribute('skinIndex'), weight = m.geometry.getAttribute('skinWeight');
    for (let v = 0; v < index.count; v++, at++) {
      let best = 0;
      for (let c = 1; c < 4; c++) if (weight.getComponent(v, c) > weight.getComponent(v, best)) best = c;
      main[at] = index.getComponent(v, best);
    }
  }
  const joint = meshes.map(() => skeleton.bones.map(() => new THREE.Matrix4()));
  return {
    count, main, bones: skeleton.bones,
    pose(out) {
      let o = 0;
      meshes.forEach((m, mi) => {
        // Vertex to world: the mesh's world matrix, its bind inverse, the bone's skin matrix, its bind matrix.
        m.updateMatrixWorld(true);
        const s = m.skeleton;
        for (let j = 0; j < s.bones.length; j++) {
          joint[mi][j].multiplyMatrices(m.matrixWorld, m.bindMatrixInverse)
            .multiply(s.bones[j].matrixWorld).multiply(s.boneInverses[j]).multiply(m.bindMatrix);
        }
        const p = m.geometry.getAttribute('position'), index = m.geometry.getAttribute('skinIndex'), weight = m.geometry.getAttribute('skinWeight');
        for (let v = 0; v < p.count; v++, o++) {
          const x = p.getX(v), y = p.getY(v), z = p.getZ(v);
          let ox = 0, oy = 0, oz = 0;
          for (let c = 0; c < 4; c++) {
            const w = weight.getComponent(v, c);
            if (w === 0) continue;
            const e = joint[mi][index.getComponent(v, c)].elements;
            ox += w * (e[0] * x + e[4] * y + e[8] * z + e[12]);
            oy += w * (e[1] * x + e[5] * y + e[9] * z + e[13]);
            oz += w * (e[2] * x + e[6] * y + e[10] * z + e[14]);
          }
          out[3 * o] = ox; out[3 * o + 1] = oy; out[3 * o + 2] = oz;
        }
      });
      return out;
    },
  };
}

/** The lowest y among the vertices whose highest-weight bone is one of `names`, in the pose `at` holds. */
export function lowest(skin: Skin, at: Float32Array, names: readonly string[]): number {
  const wanted = new Set(skin.bones.flatMap((b, i) => (names.includes(b.name) ? [i] : [])));
  expect(wanted.size, `bones ${names.join(' ')}`).toBe(names.length);
  let low = Infinity, n = 0;
  for (let v = 0; v < skin.count; v++) {
    if (!wanted.has(skin.main[v])) continue;
    n++;
    low = Math.min(low, at[3 * v + 1]);
  }
  expect(n, `vertices on ${names.join(' ')}`).toBeGreaterThan(0);
  return low;
}
