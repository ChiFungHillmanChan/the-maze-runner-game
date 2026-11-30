import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, test } from 'vitest';
import { motionClips, type Motion } from '../../../src/render/characters';
import {
  applyHip, groundFeet, HUMAN_JOINTS, normaliseRig, PACK_MAP, retargetClip, sourceRig, type HumanRig, type SourceRig,
} from '../../../src/render/human/rig';

// The new bodies' rest is translation only, and one retarget of the old pack's clips (anims.glb, and the code clips
// built on them) fits every body: each joint takes the pack bone's world turn off its bind pose, and the pelvis its
// height in hip heights. Checked on Bram (public/humans/bram.glb, Task 2) against the pack's Casual_Male. Each body
// then keeps its own feet out of the ground (groundFeet, ruling R13).

const BRAM = 'public/humans/bram.glb';

function parseGlb(file: string): Promise<GLTF> {
  const buf = readFileSync(file);
  return new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
}

function skinnedUnder(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const out: THREE.SkinnedMesh[] = [];
  root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) out.push(o as THREE.SkinnedMesh); });
  return out;
}

/** Every SkinnedMesh of one LOD (the node so named): one per material primitive, together the LOD (ruling R4). */
function lod(scene: THREE.Object3D, name: 'lod0' | 'lod1'): THREE.SkinnedMesh[] {
  const node = scene.getObjectByName(name);
  if (!node) throw new Error(`no ${name} node`);
  const meshes = skinnedUnder(node);
  if (meshes.length === 0) throw new Error(`${name} has no skinned mesh`);
  return meshes;
}

/** Each bone's bind (rest) world rotation, by name: from the inverse of its inverse bind matrix. */
function bindRotations(root: THREE.Object3D): Map<string, THREE.Quaternion> {
  const skeleton = skinnedUnder(root)[0].skeleton;
  const out = new Map<string, THREE.Quaternion>();
  skeleton.bones.forEach((b, i) => {
    const q = new THREE.Quaternion();
    skeleton.boneInverses[i].clone().invert().decompose(new THREE.Vector3(), q, new THREE.Vector3());
    out.set(b.name, q.normalize());
  });
  return out;
}

/** A bone's bind (rest) world position, by name: from the inverse of its inverse bind matrix. */
function bindPlace(root: THREE.Object3D, name: string): THREE.Vector3 {
  const skeleton = skinnedUnder(root)[0].skeleton;
  const i = skeleton.bones.findIndex((b) => b.name === name);
  if (i < 0) throw new Error(`no bone ${name}`);
  return new THREE.Vector3().setFromMatrixPosition(skeleton.boneInverses[i].clone().invert());
}

/** The key times of a clip (all of a retargeted clip's tracks share them). */
const keyTimes = (clip: THREE.AnimationClip): number[] => Array.from(clip.tracks[0].times);

/** Every 5th key's time, and the last. */
function everyFifth(clip: THREE.AnimationClip): number[] {
  const times = keyTimes(clip);
  const out = times.filter((_, k) => k % 5 === 0);
  if (out[out.length - 1] !== times[times.length - 1]) out.push(times[times.length - 1]);
  return out;
}

/**
 * Poses `root` at `time` of `clip`, played once and held (so the last key is the last key, not the first again), its
 * world matrices brought up to date.
 */
function poser(root: THREE.Object3D): (clip: THREE.AnimationClip, time: number) => void {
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
interface Skin {
  readonly count: number;
  readonly main: Uint8Array;
  readonly bones: readonly THREE.Bone[];
  pose(out: Float32Array): Float32Array;
}

function skinOf(meshes: readonly THREE.SkinnedMesh[]): Skin {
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
function lowest(skin: Skin, at: Float32Array, names: readonly string[]): number {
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

const IDENTITY = new THREE.Quaternion();

const PACK = 'public/characters/Casual_Male.glb';

/** A quaternion's turn, in radians: well conditioned near zero, where 2·acos(w) is not. */
const turnOf = (q: THREE.Quaternion): number => 2 * Math.atan2(Math.hypot(q.x, q.y, q.z), Math.abs(q.w));

/** How far apart two quaternions are, component by component, as the same turn (q and -q are one). */
function apart(a: THREE.Quaternion, b: THREE.Quaternion): number {
  const plus = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z), Math.abs(a.w - b.w));
  const minus = Math.max(Math.abs(a.x + b.x), Math.abs(a.y + b.y), Math.abs(a.z + b.z), Math.abs(a.w + b.w));
  return Math.min(plus, minus);
}

/** Uniform random turns from a seed (mulberry32, then Shoemake's method), so a failure replays. */
function randomTurns(seed: number): () => THREE.Quaternion {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => {
    const u = next(), a = 2 * Math.PI * next(), b = 2 * Math.PI * next();
    return new THREE.Quaternion(Math.sqrt(1 - u) * Math.sin(a), Math.sqrt(1 - u) * Math.cos(a), Math.sqrt(u) * Math.sin(b), Math.sqrt(u) * Math.cos(b));
  };
}

/**
 * A clip without its scale tracks. The pack's are within 7e-5 of 1, and a bone whose frame is turned (rerolled) can't
 * hold a scale that isn't the same on every axis, so the frame tests compare clips with none, on bones of scale 1.
 */
const unscaled = (clip: THREE.AnimationClip): THREE.AnimationClip =>
  new THREE.AnimationClip(clip.name, clip.duration, clip.tracks.filter((t) => !t.name.endsWith('.scale')));

/** Every bone of a loaded body given scale 1, for the clips `unscaled` makes. */
function unitScales(scene: THREE.Object3D): void {
  scene.traverse((o) => { if ((o as THREE.Bone).isBone) o.scale.set(1, 1, 1); });
}

/**
 * The pack, every bone's own frame turned by a turn of its own: its world matrix becomes W·Q, its bind B·Q. Every bone
 * stands where it stood and the mesh skins as it did; only the bones' axes differ, as another rig's would. The returned
 * function turns a clip's tracks to match (a bone's local turn Q_parent⁻¹·q·Q, its position Q_parent⁻¹·p), so the
 * clip's world motion is the pack's. The bones are given scale 1, the clips no scale tracks (unscaled).
 */
function reroll(scene: THREE.Object3D, turn: () => THREE.Quaternion): (clip: THREE.AnimationClip) => THREE.AnimationClip {
  const bones: THREE.Bone[] = [];
  scene.traverse((o) => { if ((o as THREE.Bone).isBone) bones.push(o as THREE.Bone); });
  const turns = new Map<string, THREE.Quaternion>(bones.map((b) => [b.name, turn()]));
  /** A bone's parent's turn, undone: identity under the armature, which is no bone. */
  const unturnParent = (name: string): THREE.Quaternion => {
    const parent = scene.getObjectByName(name)!.parent;
    return (parent && turns.get(parent.name)?.clone().invert()) ?? new THREE.Quaternion();
  };
  for (const b of bones) {
    const undo = unturnParent(b.name);
    b.position.applyQuaternion(undo);
    b.quaternion.premultiply(undo).multiply(turns.get(b.name)!);
    b.scale.set(1, 1, 1);
  }
  for (const s of new Set(skinnedUnder(scene).map((m) => m.skeleton))) {
    s.bones.forEach((b, i) => s.boneInverses[i].premultiply(new THREE.Matrix4().makeRotationFromQuaternion(turns.get(b.name)!.clone().invert())));
  }
  return (clip) => new THREE.AnimationClip(clip.name, clip.duration, unscaled(clip).tracks.map((t) => {
    const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(t.name);
    const own = turns.get(nodeName);
    if (!own) throw new Error(`a track for ${nodeName}, which is no bone`);
    const undo = unturnParent(nodeName);
    const values = Float32Array.from(t.values);
    const q = new THREE.Quaternion(), p = new THREE.Vector3();
    if (propertyName === 'quaternion') {
      for (let k = 0; k < values.length; k += 4) q.fromArray(values, k).premultiply(undo).multiply(own).toArray(values, k);
      return new THREE.QuaternionKeyframeTrack(t.name, t.times, values);
    }
    if (propertyName === 'position') {
      for (let k = 0; k < values.length; k += 3) p.fromArray(values, k).applyQuaternion(undo).toArray(values, k);
      return new THREE.VectorKeyframeTrack(t.name, t.times, values);
    }
    throw new Error(`a ${propertyName} track: only turns and positions are rerolled`);
  }));
}

/**
 * Turns a limb's rest (its bones' binds) on the pack: `names`, the first the pivot, by `degrees` about `axis` through
 * the pivot's rest place. The bones' frames turn with their rest, so a clip's tracks, which are those frames, give the
 * pack's world motion as they are (the mesh, turned the same way, would skin as the pack's does; no test uses it).
 */
function turnRest(scene: THREE.Object3D, names: readonly string[], axis: THREE.Vector3, degrees: number): void {
  const s = skinnedUnder(scene)[0].skeleton;
  if (skinnedUnder(scene).some((m) => m.skeleton !== s)) throw new Error('the pack is not on one skeleton');
  const index = (name: string): number => {
    const i = s.bones.findIndex((b) => b.name === name);
    if (i < 0) throw new Error(`the pack has no bone ${name}`);
    return i;
  };
  const pivot = bindPlace(scene, names[0]);
  const turn = new THREE.Matrix4().makeTranslation(pivot)
    .multiply(new THREE.Matrix4().makeRotationAxis(axis, THREE.MathUtils.degToRad(degrees)))
    .multiply(new THREE.Matrix4().makeTranslation(pivot.clone().negate()));
  const undo = turn.clone().invert();
  for (const name of names) s.boneInverses[index(name)].multiply(undo); // each bind becomes turn·B
}

/**
 * The pack in an A-pose: each upper arm's rest turned 40 degrees down at the shoulder, its forearm and fist with it,
 * about the level axis square to the upper arm (turnRest).
 */
function aPose(scene: THREE.Object3D): void {
  for (const side of ['L', 'R']) {
    const along = bindPlace(scene, `LowerArm${side}`).sub(bindPlace(scene, `UpperArm${side}`)).normalize();
    const axis = new THREE.Vector3().crossVectors(along, new THREE.Vector3(0, -1, 0)).normalize(); // along, turned toward down
    turnRest(scene, [`UpperArm${side}`, `LowerArm${side}`, `Fist${side}`], axis, 40);
  }
}

/** The eight limb joints, which align on their own (ruling R18), and the joints under them, which take their align. */
const LIMBS = ['UpperArmL', 'LowerArmL', 'UpperArmR', 'LowerArmR', 'UpperLegL', 'LowerLegL', 'UpperLegR', 'LowerLegR'] as const;
const UNDER_LIMBS: readonly (readonly [string, string])[] = [['FistL', 'LowerArmL'], ['FistR', 'LowerArmR'], ['FootL', 'LowerLegL'], ['FootR', 'LowerLegR']];

test('normaliseRig keeps the rest mesh', async () => {
  const bram = await parseGlb(BRAM);
  const lod0 = lod(bram.scene, 'lod0'), all = skinnedUnder(bram.scene);
  bram.scene.updateMatrixWorld(true);
  const before = lod0.map((m) =>
    Array.from({ length: m.geometry.getAttribute('position').count }, (_, i) => m.getVertexPosition(i, new THREE.Vector3())));
  const sat = new Map(HUMAN_JOINTS.map((j) => [j, bram.scene.getObjectByName(j)!.getWorldPosition(new THREE.Vector3())]));

  const rig = normaliseRig(bram.scene, all);
  expect([...rig.bones.keys()].sort()).toEqual([...HUMAN_JOINTS].sort());
  // Body's rest is stored in hip heights (ruling R15); applyHip, as after a mixer update, stands it at its rest.
  const stored = sat.get('Body')!.clone().sub(sat.get('Bone')!).divideScalar(rig.hipHeight);
  expect(rig.bones.get('Body')!.position.distanceTo(stored)).toBeLessThan(1e-9);
  applyHip(rig);
  bram.scene.updateMatrixWorld(true);
  for (const [name, bone] of rig.bones) {
    expect(bone.quaternion.angleTo(IDENTITY), name).toBeLessThan(1e-9);
    expect(bone.scale.toArray(), name).toEqual([1, 1, 1]);
    // Each bone sits where it sat: its position is its rest world offset from its parent.
    expect(bone.getWorldPosition(new THREE.Vector3()).distanceTo(sat.get(name)!), name).toBeLessThan(1e-6);
  }
  expect(rig.hipHeight).toBeCloseTo(sat.get('Body')!.y, 6);

  let worst = 0;
  lod0.forEach((m, mi) => {
    const v = new THREE.Vector3();
    for (let i = 0; i < before[mi].length; i++) worst = Math.max(worst, m.getVertexPosition(i, v).distanceTo(before[mi][i]));
  });
  expect(worst, 'metres').toBeLessThan(1e-5);

  // Each foot's contact points: its sole at rest, from the heel to the toe, on the ground (he stands on y = 0).
  expect(rig.feet.map((f) => f.foot.name)).toEqual(['FootL', 'FootR']);
  for (const f of rig.feet) {
    expect(f.upper.name).toBe(`UpperLeg${f.foot.name.slice(-1)}`);
    expect(f.lower.name).toBe(`LowerLeg${f.foot.name.slice(-1)}`);
    expect(f.contacts.length, f.foot.name).toBeGreaterThanOrEqual(3);
    expect(f.contacts.length, f.foot.name).toBeLessThanOrEqual(30);
    const world = f.contacts.map((c) => c.clone().applyMatrix4(f.foot.matrixWorld));
    const zs = world.map((w) => w.z);
    expect(Math.max(...zs) - Math.min(...zs), `${f.foot.name}: heel to toe`).toBeGreaterThan(0.15);
    // Both LODs' soles count: LOD1's lowest is a millimetre off LOD0's.
    expect(Math.abs(Math.min(...world.map((w) => w.y))), `${f.foot.name}: on the ground`).toBeLessThan(5e-3);
  }
});

describe('one retarget of the pack, on Bram', () => {
  let pack: GLTF, anims: GLTF, rig: HumanRig, src: SourceRig, lod0: Skin;
  /**
   * More sources: the pack with bones of scale 1 (for clips without scale tracks), the pack with every bone's frame
   * turned (reroll; `rolled` turns a clip to match), the pack in an A-pose (aPose), and Bram's own file.
   */
  let plainSrc: SourceRig, rolledSrc: SourceRig, aSrc: SourceRig, bramSrc: SourceRig;
  let rolled: (clip: THREE.AnimationClip) => THREE.AnimationClip;
  /** Bram's lod0 at rest (just normalised, before any clip), and his bones' rest world positions. */
  let restAt: Float32Array, restBones: THREE.Vector3[];
  /**
   * Poses Bram at `time` of a retargeted clip, the hip height applied (applyHip) and, if `ground` says so, his feet
   * grounded (groundFeet: 'lift' only lifts, as for an airborne motion; 'plant' also plants), as a frame of the game
   * does it; his world matrices up to date.
   */
  let poseBram: (clip: THREE.AnimationClip, time: number, ground?: 'lift' | 'plant') => void;
  /** Every clip the test plays: all 17 of anims.glb, then every motion's (the code clips too). */
  const clips: { label: string; clip: THREE.AnimationClip; ours: THREE.AnimationClip }[] = [];
  let motions: Map<Motion, THREE.AnimationClip>;

  /** A clip of anims.glb, retargeted, by its name: loudly missing, never skipped. */
  const packClip = (name: string): THREE.AnimationClip => {
    const found = clips.find((c) => c.label === name);
    if (!found) throw new Error(`anims.glb has no ${name}`);
    return found.ours;
  };
  const motionClip = (motion: Motion): THREE.AnimationClip => {
    const found = clips.find((c) => c.label === `motion ${motion}`);
    if (!found) throw new Error(`motionClips gives no ${motion}`);
    return found.ours;
  };

  beforeAll(async () => {
    let bram: GLTF;
    [pack, anims, bram] = await Promise.all([parseGlb('public/characters/Casual_Male.glb'), parseGlb('public/characters/anims.glb'), parseGlb(BRAM)]);
    rig = normaliseRig(bram.scene, skinnedUnder(bram.scene));
    lod0 = skinOf(lod(bram.scene, 'lod0'));
    applyHip(rig); // at rest, as a frame with no clip would stand him
    rig.root.updateMatrixWorld(true);
    restAt = lod0.pose(new Float32Array(3 * lod0.count));
    restBones = lod0.bones.map((b) => b.getWorldPosition(new THREE.Vector3()));
    // Back to the stored rest, in hip heights, before any mixer binds Body.position (applyHip's contract).
    rig.bones.get('Body')!.position.divideScalar(rig.hipHeight);
    const pose = poser(rig.root);
    poseBram = (clip, time, ground) => {
      pose(clip, time);
      applyHip(rig);
      if (ground) groundFeet(rig, ground === 'plant');
      rig.root.updateMatrixWorld(true);
    };
    src = sourceRig(pack.scene, PACK_MAP, pack.scene);
    motions = motionClips(anims.animations);
    for (const clip of anims.animations) clips.push({ label: clip.name, clip, ours: retargetClip(clip, src, PACK_MAP) });
    for (const [motion, clip] of motions) clips.push({ label: `motion ${motion}`, clip, ours: retargetClip(clip, src, PACK_MAP) });

    const [plain, turned, aPosed, bramAgain] = await Promise.all([parseGlb(PACK), parseGlb(PACK), parseGlb(PACK), parseGlb(BRAM)]);
    unitScales(plain.scene);
    plainSrc = sourceRig(plain.scene, PACK_MAP, pack.scene);
    rolled = reroll(turned.scene, randomTurns(20261130));
    rolledSrc = sourceRig(turned.scene, PACK_MAP, pack.scene);
    aPose(aPosed.scene);
    aSrc = sourceRig(aPosed.scene, PACK_MAP, pack.scene);
    bramSrc = sourceRig(bramAgain.scene, PACK_MAP, pack.scene);
  });

  test('retarget matches the pack\'s motion bone for bone', () => {
    expect(anims.animations.length).toBe(17);
    expect([...motions.keys()].sort()).toEqual(
      ['idle', 'walk', 'jog', 'crouchWalk', 'talk', 'chop', 'dig', 'carry', 'sit', 'lie', 'hurt', 'pickUp'].sort());
    expect(clips.length).toBe(29);
    const packRest = bindRotations(pack.scene);
    const posePack = poser(pack.scene);
    const joints = Object.keys(PACK_MAP);
    expect(joints.sort()).toEqual(HUMAN_JOINTS.filter((j) => !j.startsWith('PoleTarget')).sort());
    const theirs = new THREE.Quaternion(), ours = new THREE.Quaternion();
    // The pelvis' rest on each side (ruling R19): the pack's bind, and the place a retargeted clip rests every body of
    // ours at (src.ourPelvis across the ground, a hip height up), in Bram's hip heights.
    const packPelvisRest = bindPlace(pack.scene, 'Body');
    const bramPelvisRest = new THREE.Vector3(src.ourPelvis.x, 1, src.ourPelvis.z).multiplyScalar(rig.hipHeight);
    let worst = 0, at = '', checked = 0, pelvisWorst = 0, pelvisAt = '';
    for (const { label, clip, ours: retargeted } of clips) {
      expect(retargeted.duration, label).toBeCloseTo(clip.duration, 6);
      for (const time of everyFifth(retargeted)) {
        posePack(clip, time);
        poseBram(retargeted, time);
        for (const joint of joints) {
          // The world turn off the rest pose: the pack's off its bind, Bram's off his translation-only rest (identity).
          // Both made unit first: they come from float32 matrices, and angleTo's acos turns a norm a hair off 1 into
          // a false 1e-3 rad.
          pack.scene.getObjectByName(joint)!.getWorldQuaternion(theirs).multiply(packRest.get(joint)!.clone().invert()).normalize();
          rig.bones.get(joint)!.getWorldQuaternion(ours).normalize();
          const off = ours.angleTo(theirs);
          if (off > worst) [worst, at] = [off, `${label} ${joint} at ${time}`];
          checked++;
        }
        // The pelvis moves off its rest as the pack's moves off its own, in hip heights.
        const theirMove = pack.scene.getObjectByName('Body')!.getWorldPosition(new THREE.Vector3()).sub(packPelvisRest).multiplyScalar(rig.hipHeight / src.hipHeight);
        const ourMove = rig.bones.get('Body')!.getWorldPosition(new THREE.Vector3()).sub(bramPelvisRest);
        const off = ourMove.distanceTo(theirMove);
        if (off > pelvisWorst) [pelvisWorst, pelvisAt] = [off, `${label} at ${time}`];
      }
    }
    expect(checked).toBeGreaterThan(1000);
    expect(worst, `worst is ${at}`).toBeLessThan(1e-4); // radians
    expect(pelvisWorst, `worst is ${pelvisAt}`).toBeLessThan(1e-4); // metres
  });

  test('a source\'s pelvis moves ours off its rest, wherever the source rests (ruling R19)', async () => {
    // The pack's rest pelvis is where ours rests (src.ourPelvis is the pack's bind), and its height a hip height.
    const rest = bindPlace(pack.scene, 'Body');
    expect(src.hipHeight).toBeCloseTo(rest.y, 9);
    expect([src.restPelvis.x, src.restPelvis.z]).toEqual([rest.x, rest.z]);
    expect(src.ourPelvis.x).toBeCloseTo(rest.x / rest.y, 9);
    expect(src.ourPelvis.z).toBeCloseTo(rest.z / rest.y, 9);
    // The pack stepped 3 cm aside and 5 cm back, rest and motion both (every bind, and the root's track), gives the same
    // Body.position track: what counts is the pelvis' move off the source's own rest.
    const shift = new THREE.Vector3(0.03, 0, -0.05);
    const stepped = await parseGlb(PACK);
    const s = skinnedUnder(stepped.scene)[0].skeleton;
    const back = new THREE.Matrix4().makeTranslation(shift.clone().negate());
    s.boneInverses.forEach((inverse) => inverse.multiply(back)); // every bind: moved by the shift
    const steppedSrc = sourceRig(stepped.scene, PACK_MAP, pack.scene);
    expect(steppedSrc.restPelvis.z - src.restPelvis.z).toBeCloseTo(shift.z, 6);
    for (const name of ['Walk', 'SitDown']) {
      const clip = anims.animations.find((c) => c.name === name);
      if (!clip) throw new Error(`anims.glb has no ${name}`);
      const moved = new THREE.AnimationClip(name, clip.duration, clip.tracks.map((t) => {
        if (t.name !== 'Bone.position') return t; // the root hangs from the armature, at the origin: its track is world
        const values = Float32Array.from(t.values);
        for (let k = 0; k < values.length; k += 3) for (let c = 0; c < 3; c++) values[k + c] += shift.getComponent(c);
        return new THREE.VectorKeyframeTrack(t.name, t.times, values);
      }));
      const a = retargetClip(clip, src, PACK_MAP).tracks.find((t) => t.name === 'Body.position')!;
      const b = retargetClip(moved, steppedSrc, PACK_MAP).tracks.find((t) => t.name === 'Body.position')!;
      let worst = 0;
      for (let k = 0; k < a.values.length; k++) worst = Math.max(worst, Math.abs(a.values[k] - b.values[k]));
      expect(worst, `${name}, hip heights`).toBeLessThan(1e-5);
    }
  });

  test('align: each limb its own, every other joint its parent\'s (ruling R18)', async () => {
    // One more source, for the feet: the pack with its knees bent 20 degrees at rest, each shin and foot turned back.
    const kneed = await parseGlb(PACK);
    for (const side of ['L', 'R']) turnRest(kneed.scene, [`LowerLeg${side}`, `Foot${side}`], new THREE.Vector3(1, 0, 0), 20);
    const kneeSrc = sourceRig(kneed.scene, PACK_MAP, pack.scene);
    const sources: [string, SourceRig][] = [
      ['the pack', src], ['the pack, every frame turned', rolledSrc], ['the pack in an A-pose', aSrc],
      ['the pack, knees bent', kneeSrc], ['Bram', bramSrc],
    ];
    const underLimbs = new Set<string>([...LIMBS, ...UNDER_LIMBS.map(([joint]) => joint)]);
    for (const [label, s] of sources) {
      expect([...s.align.keys()].sort(), label).toEqual(Object.keys(PACK_MAP).sort());
      for (const [joint, q] of s.align) {
        if (underLimbs.has(joint)) continue;
        expect(apart(q, IDENTITY), `${label}: ${joint}`).toBeLessThan(1e-6);
      }
      for (const [joint, parent] of UNDER_LIMBS) expect(apart(s.align.get(joint)!, s.align.get(parent)!), `${label}: ${joint}`).toBeLessThan(1e-6);
    }
    // The limbs' own are real ones, so a fist or a foot has a real align to take: the A-pose's upper arms 40 degrees
    // down and its forearms near that (the forearm rests 4.4 degrees off the upper arm's line), the bent knees' shins 20.
    for (const side of ['L', 'R']) {
      expect(turnOf(aSrc.align.get(`UpperArm${side}`)!), side).toBeCloseTo(THREE.MathUtils.degToRad(40), 6);
      expect(turnOf(aSrc.align.get(`LowerArm${side}`)!), side).toBeGreaterThan(THREE.MathUtils.degToRad(39));
      expect(turnOf(kneeSrc.align.get(`LowerLeg${side}`)!), side).toBeGreaterThan(THREE.MathUtils.degToRad(19));
      expect(apart(kneeSrc.align.get(`UpperLeg${side}`)!, IDENTITY), side).toBeLessThan(1e-6); // its knee stays where it was
    }
  });

  test('the retarget is the same whichever way a source\'s bones are rolled', () => {
    // The turned pack's frames are other than the pack's (its worldRest differs), yet its world motion is the pack's.
    expect(Math.min(...Object.keys(PACK_MAP).map((j) => apart(rolledSrc.worldRest.get(j)!, plainSrc.worldRest.get(j)!)))).toBeGreaterThan(0.05);
    let worst = 0, at = '', body = 0, bodyAt = '', checked = 0;
    const ours = new THREE.Quaternion();
    for (const name of ['Idle', 'Walk', 'SitDown']) {
      const clip = anims.animations.find((c) => c.name === name);
      if (!clip) throw new Error(`anims.glb has no ${name}`);
      const plain = retargetClip(unscaled(clip), plainSrc, PACK_MAP);
      const turned = retargetClip(rolled(clip), rolledSrc, PACK_MAP);
      expect(keyTimes(turned), name).toEqual(keyTimes(plain));
      for (const time of everyFifth(plain)) {
        poseBram(plain, time);
        const was = HUMAN_JOINTS.map((j) => rig.bones.get(j)!.getWorldQuaternion(new THREE.Quaternion()).normalize());
        const wasBody = rig.bones.get('Body')!.position.clone();
        poseBram(turned, time);
        HUMAN_JOINTS.forEach((j, i) => {
          const off = rig.bones.get(j)!.getWorldQuaternion(ours).normalize().angleTo(was[i]);
          if (off > worst) [worst, at] = [off, `${name} ${j} at ${time}`];
          checked++;
        });
        const off = rig.bones.get('Body')!.position.distanceTo(wasBody);
        if (off > body) [body, bodyAt] = [off, `${name} at ${time}`];
      }
    }
    expect(checked).toBeGreaterThan(500);
    expect(worst, `worst is ${at}`).toBeLessThan(1e-4); // radians
    expect(body, `worst is ${bodyAt}`).toBeLessThan(1e-4);
  });

  test('a source in an A-pose moves Bram\'s arms as the T-posed pack does', () => {
    const idle = anims.animations.find((c) => c.name === 'Idle');
    if (!idle) throw new Error('anims.glb has no Idle');
    const ours = retargetClip(idle, aSrc, PACK_MAP);
    const plain = packClip('Idle');
    const restOf = (name: string): THREE.Vector3 => restBones[lod0.bones.findIndex((b) => b.name === name)];
    const torso = rig.bones.get('Torso')!;
    const at = (name: string): THREE.Vector3 => rig.bones.get(name)!.getWorldPosition(new THREE.Vector3());
    const arms = (): THREE.Vector3[] => ['L', 'R'].flatMap((side) => [
      at(`LowerArm${side}`).sub(at(`UpperArm${side}`)).normalize(), at(`Fist${side}`).sub(at(`LowerArm${side}`)).normalize()]);
    let place = 0, placeAt = '', turn = 0, turnAt = '';
    for (const time of keyTimes(ours)) {
      poseBram(plain, time);
      const want = arms();
      poseBram(ours, time);
      for (const side of ['L', 'R']) {
        // Torso's rest frame is its place alone (the rest is translation only), so the rest place is the offset.
        const off = torso.worldToLocal(at(`UpperArm${side}`)).distanceTo(restOf(`UpperArm${side}`).clone().sub(restOf('Torso')));
        if (off > place) [place, placeAt] = [off, `UpperArm${side} at ${time}`];
      }
      arms().forEach((d, i) => {
        const off = d.angleTo(want[i]);
        if (off > turn) [turn, turnAt] = [off, `${['upper L', 'fore L', 'upper R', 'fore R'][i]} arm at ${time}`];
      });
    }
    expect(place, `worst is ${placeAt}`).toBeLessThanOrEqual(0.005); // metres
    expect(turn, `worst is ${turnAt}`).toBeLessThan(1e-3); // radians
  });

  test('align is identity for the pack', () => {
    expect([...src.align.keys()].sort()).toEqual(Object.keys(PACK_MAP).sort());
    for (const [joint, q] of src.align) {
      for (const [axis, v] of [['x', q.x], ['y', q.y], ['z', q.z], ['w', q.w - 1]] as const) {
        expect(Math.abs(v), `${joint} ${axis}`).toBeLessThan(1e-6);
      }
    }
  });

  test('a source with more than 30 keys a second is resampled to 30, end to end', () => {
    // A second of the pack's Walk start, keyed 60 times a second: 61 keys in, 31 out, the last at the end.
    const walk = anims.animations.find((c) => c.name === 'Walk');
    if (!walk) throw new Error('anims.glb has no Walk');
    const times = Array.from({ length: 61 }, (_, k) => k / 60);
    const tracks = walk.tracks.map((t) => {
      const at = (t as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant();
      const values = times.flatMap((time) => Array.from(at.evaluate(time)));
      return new (t.constructor as new (n: string, t: number[], v: number[]) => THREE.KeyframeTrack)(t.name, times, values);
    });
    const ours = retargetClip(new THREE.AnimationClip('fast', 1, tracks), src, PACK_MAP);
    for (const t of ours.tracks) {
      expect(t.times.length, t.name).toBe(31);
      expect(t.times[0]).toBe(0);
      expect(t.times[30]).toBe(1);
      for (let k = 1; k <= 30; k++) expect(t.times[k] - t.times[k - 1]).toBeCloseTo(1 / 30, 6);
    }
    expect(ours.duration).toBe(1);
  });

  test('only Body moves by position, and nothing scales', () => {
    const quaternions = Object.keys(PACK_MAP).map((j) => `${j}.quaternion`).sort();
    for (const { label, ours } of clips) {
      const names = ours.tracks.map((t) => t.name);
      expect(names.filter((n) => n.endsWith('.position')), label).toEqual(['Body.position']);
      expect(names.filter((n) => n.endsWith('.scale')), label).toEqual([]);
      expect(names.filter((n) => !n.endsWith('.position')).sort(), label).toEqual(quaternions);
    }
  });

  test('every clip the body tests play is there, and every region they measure has vertices', () => {
    for (const name of ['Idle', 'Walk', 'SitDown', 'Death', 'Jump']) expect(() => packClip(name), name).not.toThrow();
    for (const motion of ['crouchWalk', 'chop'] as const) expect(() => motionClip(motion), motion).not.toThrow();
    // At rest he stands on y = 0 (Task 2), so the foot measure reads 0 there.
    expect(Math.abs(lowest(lod0, restAt, ['FootL', 'FootR']))).toBeLessThan(1e-3);
    expect(lowest(lod0, restAt, ['Hips', 'UpperLegL', 'UpperLegR'])).toBeGreaterThan(0.3); // the thighs, above the knees
  });

  /** The lowest foot vertex in every key of Walk, grounded as `ground` says, each with its time. */
  const walkFeet = (ground: 'lift' | 'plant'): [number, number][] => {
    const at = new Float32Array(3 * lod0.count);
    const walk = packClip('Walk');
    return keyTimes(walk).map((time) => {
      poseBram(walk, time, ground);
      return [time, lowest(lod0, lod0.pose(at), ['FootL', 'FootR'])];
    });
  };

  // The retarget hangs each foot from his real ankle, 9.7 cm up (the pack's foot pivot is 2.2 cm up, near its sole), so
  // the pack's foot turns swing his toes further: ungrounded, Idle at 0 has his lowest foot vertex at -0.013 m and
  // Walk's trailing toe sinks to -0.088 m at toe-off. groundFeet lifts them (ruling R13); the bands are as briefed.
  test('Bram\'s feet meet the ground', () => {
    poseBram(packClip('Idle'), 0, 'lift');
    const idle = lowest(lod0, lod0.pose(new Float32Array(3 * lod0.count)), ['FootL', 'FootR']);
    expect(idle, 'Idle at 0').toBeGreaterThanOrEqual(-0.01);
    expect(idle, 'Idle at 0').toBeLessThanOrEqual(0.01);
    for (const [time, low] of walkFeet('lift')) expect(low, `Walk at ${time}`).toBeGreaterThanOrEqual(-0.02);
  });

  // At mid-stance (Walk 0.25 to 0.42 s) his stance foot floats, up to 0.043 m: the pack clip's hip joints move (a hip
  // hike), the retarget drops their translations, and his shorter thigh and shin lose a little more under the stance
  // bend. groundFeet's plant lowers him onto it (ruling R16); the band is the briefed one, whole.
  test('Bram\'s stance foot stays within 3 cm of the ground through Walk', () => {
    for (const [time, low] of walkFeet('plant')) {
      expect(low, `Walk at ${time}`).toBeGreaterThanOrEqual(-0.02);
      expect(low, `Walk at ${time}`).toBeLessThanOrEqual(0.03);
    }
  });

  test('Bram sits at a chair\'s height, his feet on the floor', () => {
    // Ruling R14: a realistic body sits at a real chair's height, not the pack's SEAT (re-measured in Stage 2).
    const sit = packClip('SitDown');
    const times = keyTimes(sit);
    poseBram(sit, times[times.length - 1], 'plant');
    const at = lod0.pose(new Float32Array(3 * lod0.count));
    const seat = lowest(lod0, at, ['Hips', 'UpperLegL', 'UpperLegR']);
    expect(seat, 'seat').toBeGreaterThanOrEqual(0.4);
    expect(seat, 'seat').toBeLessThanOrEqual(0.5);
    for (const foot of ['FootL', 'FootR']) expect(Math.abs(lowest(lod0, at, [foot])), foot).toBeLessThanOrEqual(0.03);
  });

  /** Jump's key with the feet highest, by their lowest contact point, posed ungrounded; that height. */
  const jumpTop = (): { time: number; low: number } => {
    const jump = packClip('Jump');
    const lowContact = () => Math.min(...rig.feet.flatMap((f) => f.contacts.map((c) => c.clone().applyMatrix4(f.foot.matrixWorld).y)));
    let top = { time: 0, low: -Infinity };
    for (const time of keyTimes(jump)) {
      poseBram(jump, time);
      const low = lowContact();
      if (low > top.low) top = { time, low };
    }
    poseBram(jump, top.time);
    return top;
  };

  test('groundFeet leaves a pose untouched when no contact point is below the ground', () => {
    const top = jumpTop(); // both feet in the air
    expect(top.low, `Jump at ${top.time}`).toBeGreaterThan(0.05);
    const before = [...rig.bones.values()].map((b) => [...b.quaternion.toArray(), ...b.position.toArray()]);
    groundFeet(rig, false); // an airborne motion: no plant
    // Component by component: the mixer's float32 quaternions are a hair off unit, and angleTo's acos would turn even
    // an unchanged one into 1e-3 rad.
    [...rig.bones.values()].forEach((b, i) => {
      const after = [...b.quaternion.toArray(), ...b.position.toArray()];
      for (let c = 0; c < after.length; c++) expect(Math.abs(after[c] - before[i][c]), `${b.name} [${c}]`).toBeLessThan(1e-9);
    });
  });

  test('groundFeet\'s plant lowers a body whose feet both float by 0.06 m at most', () => {
    const top = jumpTop();
    expect(top.low, `Jump at ${top.time}`).toBeGreaterThan(0.06);
    const body = rig.bones.get('Body')!;
    const was = body.getWorldPosition(new THREE.Vector3());
    groundFeet(rig, true);
    rig.root.updateMatrixWorld(true);
    const now = body.getWorldPosition(new THREE.Vector3());
    expect(was.y - now.y, 'the drop').toBeCloseTo(0.06, 6);
    expect(Math.hypot(was.x - now.x, was.z - now.z), 'straight down').toBeLessThan(1e-9);
  });

  test('no limb twists apart', () => {
    // Ruling R9: in every key, each vertex's distance to its highest-weight bone changes by at most 0.10 m from rest.
    const at = new Float32Array(3 * lod0.count);
    const rest = new Float32Array(lod0.count);
    for (let v = 0; v < lod0.count; v++) {
      const b = restBones[lod0.main[v]];
      rest[v] = Math.hypot(restAt[3 * v] - b.x, restAt[3 * v + 1] - b.y, restAt[3 * v + 2] - b.z);
    }
    let worst = 0, where = '';
    const bone = new THREE.Vector3();
    const cases: [string, THREE.AnimationClip][] = [
      ['SitDown', packClip('SitDown')], ['Death', packClip('Death')],
      ['crouchWalk', motionClip('crouchWalk')], ['chop', motionClip('chop')],
    ];
    // Both as retargeted and as a frame of the game draws them, the feet grounded and planted.
    for (const [label, clip] of cases) for (const grounded of [false, true]) {
      for (const time of keyTimes(clip)) {
        poseBram(clip, time, grounded ? 'plant' : undefined);
        lod0.pose(at);
        const bonesAt = lod0.bones.map((b) => b.getWorldPosition(bone).clone());
        for (let v = 0; v < lod0.count; v++) {
          const b = bonesAt[lod0.main[v]];
          const change = Math.abs(Math.hypot(at[3 * v] - b.x, at[3 * v + 1] - b.y, at[3 * v + 2] - b.z) - rest[v]);
          if (change > worst) [worst, where] = [change, `${label}${grounded ? ' grounded' : ''} at ${time}, vertex ${v} on ${lod0.bones[lod0.main[v]].name}`];
        }
      }
    }
    expect(worst, `worst is ${where}`).toBeLessThanOrEqual(0.1); // metres
  });
});
