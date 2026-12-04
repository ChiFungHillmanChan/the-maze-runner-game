import * as THREE from 'three';
import type { PropRig } from './propsFile';

// The props file's rigged goat (base detail batch 2), posed in code and skinned on the GPU, so the five goats stay one
// instanced draw (and one shadow call). Each frame the CPU poses each goat's 33 joints (GoatRig.pose) and writes their
// skin matrices into one float texture, a row a goat (GOAT_COUNT rows of J × 4 texels); the vertex shader skins each
// vertex by its four joints read from its goat's row (aRow, per instance).
//
// The pose, from three things:
//   - walk: the clip (the rig's one, the Tripo walk), played at the pace of the ground: a loop each rig.stride metres,
//     so its hooves keep to the ground; blended toward the clip's first frame as the goat slows (walk weight);
//   - idle: the first frame, the barrel breathing (a slow scale of the spine's joints alone), the head turned about;
//   - graze: the neck and head bent down GRAZE_DOWN over GRAZE_TIME s (a turn about the goat's own left-right axis,
//     shared down the neck), nodding a little while down, then lifted.
// Nothing is made per frame: the scratch below is the module's.

/** The neck's bend, all of it (rad), and the share of it at each joint from the shoulders to the head. */
export const GRAZE_DOWN = (50 * Math.PI) / 180;
export const GRAZE_TIME = 0.6;
const NECK: readonly (readonly [string, number])[] = [['bone_4', 0.45], ['bone_6', 0.3], ['bone_8', 0.25]];
/** The head's turn (idling, life.turn) shared at the neck's top and the head. */
const TURN: readonly (readonly [string, number])[] = [['bone_6', 0.4], ['bone_8', 0.6]];
/** The joints that breathe (the barrel), and by how much. */
const BREATH: readonly string[] = ['Spine_0', 'Spine_1'];
const BREATH_BY = 0.018;
/** The nod while grazing (rad, at the head). */
const NOD = 0.09;

/** What a goat does this frame, for GoatRig.pose. */
export interface GoatPoseIn {
  /** Seconds into the clip. */
  clip: number;
  /** How much it walks (0..1): the clip at `clip`, else its first frame. */
  walk: number;
  /** How far its head is down (0..1, eased here). */
  down: number;
  /** Its head's turn (rad, + to its left). */
  turn: number;
  /** The nod's swing (0..1). */
  chew: number;
  /** Seconds, for the breath. */
  seconds: number;
}

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const qw = new THREE.Quaternion();
const qx = new THREE.Quaternion();
const qy = new THREE.Quaternion();
const qp = new THREE.Quaternion();
const t0 = new THREE.Vector3();
const t1 = new THREE.Vector3();
const sc = new THREE.Vector3();
const ma = new THREE.Matrix4();
const mb = new THREE.Matrix4();
const mc = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

const ease = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** A rig's skeleton, ready to pose: each joint visited after its parent, the joints the code moves found by name. */
export class GoatRig {
  readonly joints: number;
  /** The clip's length (s) and its metres a loop. */
  readonly length: number;
  readonly stride: number;
  private readonly order: Int32Array;
  private readonly neck: { j: number; share: number }[];
  private readonly turnAt: { j: number; share: number }[];
  private readonly breath: Uint8Array;
  private readonly rootQ = new THREE.Quaternion();
  /** The pose's scratch: each joint's place in the goat (16 a joint) and its turn there (4 a joint). */
  private readonly world: Float32Array;
  private readonly worldQ: Float32Array;

  constructor(readonly rig: PropRig) {
    const J = (this.joints = rig.names.length);
    this.length = rig.times[rig.times.length - 1];
    this.stride = rig.stride;
    const order: number[] = [], seen = new Uint8Array(J);
    const visit = (j: number): void => {
      if (seen[j]) return;
      if (rig.parents[j] >= 0) visit(rig.parents[j]);
      seen[j] = 1;
      order.push(j);
    };
    for (let j = 0; j < J; j++) visit(j);
    this.order = Int32Array.from(order);
    const at = (name: string): number => rig.names.indexOf(name);
    this.neck = NECK.map(([n, share]) => ({ j: at(n), share })).filter((x) => x.j >= 0);
    this.turnAt = TURN.map(([n, share]) => ({ j: at(n), share })).filter((x) => x.j >= 0);
    this.breath = new Uint8Array(J);
    for (const n of BREATH) if (at(n) >= 0) this.breath[at(n)] = 1;
    new THREE.Matrix4().fromArray(rig.root).decompose(t0, this.rootQ, sc);
    this.world = new Float32Array(J * 16);
    this.worldQ = new Float32Array(J * 4);
  }

  /** The names of the joints the code moves: the neck's, the head-turn's and the breath's. */
  get moved(): { neck: string[]; turn: string[]; breath: string[] } {
    const n = (j: number): string => this.rig.names[j];
    return { neck: this.neck.map((x) => n(x.j)), turn: this.turnAt.map((x) => n(x.j)), breath: this.rig.names.filter((_, j) => this.breath[j]) };
  }

  /** Each joint's skin matrix (its place now × its inverse bind) for pose `p`, into `out` from `at` (J × 16 floats). */
  pose(p: Readonly<GoatPoseIn>, out: Float32Array, at: number): void {
    const r = this.rig, J = this.joints, K = r.times.length;
    // The clip's keys either side of p.clip, and the share between.
    const t = ((p.clip % this.length) + this.length) % this.length;
    let k0 = Math.min(K - 1, Math.floor((t / this.length) * (K - 1)));
    while (k0 > 0 && r.times[k0] > t) k0--;
    while (k0 + 1 < K - 1 && r.times[k0 + 1] <= t) k0++;
    const k1 = Math.min(k0 + 1, K - 1), span = r.times[k1] - r.times[k0];
    const f = span > 0 ? Math.min(1, Math.max(0, (t - r.times[k0]) / span)) : 0;
    const walk = Math.min(1, Math.max(0, p.walk)), down = ease(p.down);
    const breathe = 1 + BREATH_BY * Math.sin(p.seconds * 1.7);
    for (let o = 0; o < J; o++) {
      const j = this.order[o], parent = r.parents[j];
      // The clip at t, blended toward its first frame as the walk goes.
      qa.fromArray(r.rotations, (k0 * J + j) * 4).slerp(qb.fromArray(r.rotations, (k1 * J + j) * 4), f);
      qa.slerp(qb.fromArray(r.rotations, j * 4), 1 - walk).normalize();
      t0.fromArray(r.translations, (k0 * J + j) * 3).lerp(t1.fromArray(r.translations, (k1 * J + j) * 3), f);
      t0.lerp(t1.fromArray(r.translations, j * 3), 1 - walk);
      // The parent's turn in the goat (the root's for a top joint).
      if (parent >= 0) qp.fromArray(this.worldQ, parent * 4);
      else qp.copy(this.rootQ);
      // The code's turns, about the goat's own axes at the joint: the graze's bend (and nod), the idle head's turn.
      let pitch = 0, yaw = 0;
      for (const n of this.neck) if (n.j === j) pitch += GRAZE_DOWN * n.share * down;
      if (j === this.neck[this.neck.length - 1]?.j) pitch += NOD * down * (p.chew - 0.5);
      for (const n of this.turnAt) if (n.j === j) yaw += p.turn * n.share;
      if (pitch !== 0 || yaw !== 0) {
        qw.copy(qy.setFromAxisAngle(Y, yaw)).multiply(qx.setFromAxisAngle(X, pitch)); // in the goat
        // local' = parent⁻¹ · turn · parent · local
        qa.premultiply(qp).premultiply(qw).premultiply(qb.copy(qp).invert());
      }
      qb.copy(qp).multiply(qa).toArray(this.worldQ, j * 4);
      sc.fromArray(r.rest, j * 10 + 7);
      ma.compose(t0, qa, sc);
      if (parent >= 0) mb.fromArray(this.world, parent * 16);
      else mb.fromArray(r.root);
      mb.multiply(ma).toArray(this.world, j * 16);
      // Its skin matrix: the barrel's joints breathe, about themselves, their children not with them.
      if (this.breath[j]) mb.multiply(mc.makeScale(breathe, breathe, breathe));
      mb.multiply(ma.fromArray(r.ibm, j * 16)).toArray(out, at + j * 16);
    }
  }

  /** Where joint `j` was at the last pose, in the goat (x, y, z into `v`). */
  jointAt(j: number, v: THREE.Vector3): THREE.Vector3 {
    return v.set(this.world[j * 16 + 12], this.world[j * 16 + 13], this.world[j * 16 + 14]);
  }
}

// ---- the GPU side: the skin read from the bones' texture

/** The goats' skinned program key. */
export const GOAT_SKIN_KEY = 'goatSkin';

const SKIN_HEAD = /* glsl */ `
#include <common>
uniform highp sampler2D goatBones;
attribute vec4 skinIndex;
attribute vec4 skinWeight;
attribute float aRow;
mat4 goatBone(float j) {
  int x = int(j + 0.5) * 4;
  int y = int(aRow + 0.5);
  return mat4(texelFetch(goatBones, ivec2(x, y), 0), texelFetch(goatBones, ivec2(x + 1, y), 0),
    texelFetch(goatBones, ivec2(x + 2, y), 0), texelFetch(goatBones, ivec2(x + 3, y), 0));
}
mat4 goatSkin() {
  return skinWeight.x * goatBone(skinIndex.x) + skinWeight.y * goatBone(skinIndex.y)
    + skinWeight.z * goatBone(skinIndex.z) + skinWeight.w * goatBone(skinIndex.w);
}
`;
// The skin is blended once a vertex (16 fetches): in the normal's chunk, which comes first in main, and kept for the
// position's; the depth material has no normal chunk, so its position chunk blends it.
const SKIN_NORMAL = /* glsl */ `
#include <beginnormal_vertex>
mat4 goatM = goatSkin();
objectNormal = normalize(mat3(goatM) * objectNormal);
`;
const SKIN_VERTEX = /* glsl */ `
#include <begin_vertex>
transformed = (goatM * vec4(transformed, 1.0)).xyz;
`;
const SKIN_VERTEX_DEPTH = /* glsl */ `
#include <begin_vertex>
transformed = (goatSkin() * vec4(transformed, 1.0)).xyz;
`;

function patch(src: string, chunk: string, by: string): string {
  if (!src.includes(chunk)) throw new Error(`the goats' skin patch found no ${chunk}`);
  return src.replace(chunk, by);
}

/** `m` skinned by `bones` (its normals too, unless `depth`), under its own program key. */
export function skinnedBy<M extends THREE.Material>(m: M, bones: THREE.Texture, depth: boolean): M {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.goatBones = { value: bones };
    let v = patch(shader.vertexShader, '#include <common>', SKIN_HEAD);
    if (!depth) v = patch(v, '#include <beginnormal_vertex>', SKIN_NORMAL);
    shader.vertexShader = patch(v, '#include <begin_vertex>', depth ? SKIN_VERTEX_DEPTH : SKIN_VERTEX);
  };
  m.customProgramCacheKey = () => (depth ? `${GOAT_SKIN_KEY}:depth` : GOAT_SKIN_KEY);
  return m;
}

/** The bones' texture for `rows` goats of `joints` joints: a row a goat, 4 texels (a matrix's columns) a joint. */
export function bonesTexture(joints: number, rows: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Float32Array(joints * 16 * rows), joints * 4, rows, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
