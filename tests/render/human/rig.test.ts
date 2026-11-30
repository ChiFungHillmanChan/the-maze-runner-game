import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, test } from 'vitest';
import { motionClips, type Motion } from '../../../src/render/characters';
import {
  applyHip, GROUND_BODY_POINTS, groundBody, HUMAN_JOINTS, normaliseRig, PACK_MAP, retargetClip, sourceRig, type HumanRig, type PlantMode,
  type SourceRig,
} from '../../../src/render/human/rig';
import {
  along, BRAM, everyFifth, keyTimes, leanApart, leans, lod, lowest, parseGlb, poser, shareAlong, skinnedUnder, skinOf, TRUNK_CHAIN, type Skin,
} from './helpers';

// The new bodies' rest is translation only, and one retarget of the old pack's clips (anims.glb, and the code clips
// built on them) fits every body: each joint takes the pack bone's world turn off its bind pose, and the pelvis its
// height in hip heights. Checked on Bram (public/humans/bram.glb, Task 2) against the pack's Casual_Male. Each body
// then keeps itself out of the ground and its own feet on it (groundBody, rulings R13, R16 and R20).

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

/** Our trunk's joints, which take a source's turns by their share of the trunk (ruling R30), not bone for bone. */
const TRUNK: readonly string[] = TRUNK_CHAIN.slice(1, -1);
/**
 * The joints hanging from the trunk's top (Torso) off its chain, the shoulders: they take their source bones' turns off
 * the source's chest, on our Torso (ruling R31), not their world turns. The Neck keeps its world turn (rig.ts
 * retargetClip).
 */
const ON_CHEST: readonly string[] = ['ShoulderL', 'ShoulderR'];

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
    // Its heel points: the shoe's heel that follows the shin, below the ankle, and at rest just over the ground.
    const ankle = f.foot.getWorldPosition(new THREE.Vector3());
    const heel = f.heel.map((c) => c.clone().applyMatrix4(f.lower.matrixWorld));
    expect(heel.length, `${f.foot.name}: heel points`).toBeGreaterThanOrEqual(3);
    expect(heel.length, `${f.foot.name}: heel points`).toBeLessThanOrEqual(26);
    for (const h of heel) expect(h.y, `${f.foot.name}: a heel point below the ankle`).toBeLessThan(ankle.y);
    expect(Math.min(...heel.map((h) => h.y)), `${f.foot.name}: the heel, over the ground`).toBeGreaterThanOrEqual(0);
    expect(Math.min(...heel.map((h) => h.y)), `${f.foot.name}: the heel, over the ground`).toBeLessThan(0.01);
  }

  // The body's contact points (ruling R20): every bone with flesh but the shins and feet (Bram's Body has none: his Hips
  // is his pelvis), each measured every way it can lie, and at rest all well above the ground, so a standing body never
  // meets it.
  expect(rig.body.map((c) => c.bone.name)).toEqual([
    'Neck', 'Head', 'Hips', 'Abdomen', 'Torso', 'ShoulderL', 'UpperArmL', 'LowerArmL', 'FistL', 'ShoulderR', 'UpperArmR', 'LowerArmR', 'FistR',
    'UpperLegL', 'UpperLegR',
  ].sort((a, b) => HUMAN_JOINTS.indexOf(a) - HUMAN_JOINTS.indexOf(b)));
  for (const c of rig.body) {
    expect(c.points.length, c.bone.name).toBeGreaterThanOrEqual(6);
    expect(c.points.length, c.bone.name).toBeLessThanOrEqual(26);
    const world = c.points.map((p) => p.clone().applyMatrix4(c.bone.matrixWorld));
    expect(Math.min(...world.map((w) => w.y)), c.bone.name).toBeGreaterThan(0.3);
    // Front to back and side to side: the points span the bone's flesh, not one spot.
    expect(Math.max(...world.map((w) => w.z)) - Math.min(...world.map((w) => w.z)), `${c.bone.name}: front to back`).toBeGreaterThan(0.05);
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
   * Poses Bram at `time` of a retargeted clip, the hip height applied (applyHip) and, if `ground` says so, grounded
   * (groundBody: 'lift' only raises and lifts, as for an airborne motion; 'plant' also plants), as a frame of the game
   * does it; his world matrices up to date.
   */
  let poseBram: (clip: THREE.AnimationClip, time: number, ground?: PlantMode) => void;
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
      if (ground) groundBody(rig, ground);
      rig.root.updateMatrixWorld(true);
    };
    src = sourceRig(pack.scene, PACK_MAP, pack.scene, rig);
    motions = motionClips(anims.animations);
    for (const clip of anims.animations) clips.push({ label: clip.name, clip, ours: retargetClip(clip, src, PACK_MAP) });
    for (const [motion, clip] of motions) clips.push({ label: `motion ${motion}`, clip, ours: retargetClip(clip, src, PACK_MAP) });

    const [plain, turned, aPosed, bramAgain] = await Promise.all([parseGlb(PACK), parseGlb(PACK), parseGlb(PACK), parseGlb(BRAM)]);
    unitScales(plain.scene);
    plainSrc = sourceRig(plain.scene, PACK_MAP, pack.scene, rig);
    rolled = reroll(turned.scene, randomTurns(20261130));
    rolledSrc = sourceRig(turned.scene, PACK_MAP, pack.scene, rig);
    aPose(aPosed.scene);
    aSrc = sourceRig(aPosed.scene, PACK_MAP, pack.scene, rig);
    bramSrc = sourceRig(bramAgain.scene, PACK_MAP, pack.scene, rig);
  });

  /** Bram's bone `name`'s rest world position (restBones). */
  const restOf = (name: string): THREE.Vector3 => restBones[lod0.bones.findIndex((b) => b.name === name)];
  const worldOf = (o: THREE.Object3D): THREE.Vector3 => o.getWorldPosition(new THREE.Vector3());

  /**
   * The trunk's lean (ruling R30): Bram's Head−Hips line, and a source's from the same share of its trunk, pelvis to
   * neck, to its Head, each read by leans off its rest (leanApart). Bram's Hips sits 7% up his trunk and the pack's at
   * 6.9%, so its line runs from just above its Hips; UAL's from 30% of the way up its pelvis bone (motions.test). Both
   * lines then span the same part of each trunk: a line from another share swings with the trunk below Bram's Hips too.
   */
  const bramTrunk = (): [THREE.Vector3, THREE.Vector3] => [worldOf(rig.bones.get('Hips')!), worldOf(rig.bones.get('Head')!)];
  const bramRestTrunk = (): [THREE.Vector3, THREE.Vector3] => [restOf('Hips'), restOf('Head')];
  /** A source's trunk line: `root`'s bones by our names, its chain at rest `rest`. */
  const sourceTrunk = (root: THREE.Object3D, rest: readonly THREE.Vector3[]): [THREE.Vector3, THREE.Vector3] => {
    const share = shareAlong(TRUNK_CHAIN.map(restOf), 1);
    return [along(TRUNK_CHAIN.map((j) => worldOf(root.getObjectByName(j)!)), share, rest), worldOf(root.getObjectByName('Head')!)];
  };
  const sourceRestTrunk = (root: THREE.Object3D): [THREE.Vector3, THREE.Vector3] => {
    const rest = TRUNK_CHAIN.map((j) => bindPlace(root, j));
    return [along(rest, shareAlong(TRUNK_CHAIN.map(restOf), 1)), bindPlace(root, 'Head')];
  };
  /**
   * The pack's clips whose trunk lean on Bram is let past 1.5°, each with its ceiling (ruling R30): one straight Torso
   * bone over two thirds of his trunk can't follow a spine curled hard. The pack's Roll, at its tightest (0.625 s, its
   * Abdomen and Torso 61° apart, its Hips moved off Body by position): 2.1° off the pack's (1.5° off the respaced
   * pack's). The library takes UAL's Roll instead, 0.9° off UAL's.
   */
  const LEAN_PAST = new Map<string, number>([['Roll', 2.5]]);
  /**
   * The worst lean of each clip, by its label, held to 1.5° or its ceiling in LEAN_PAST; with `mustNeed`, a clip let
   * past must need it, so the list can't go stale.
   */
  const holdLeans = (worst: ReadonlyMap<string, { off: number; at: string }>, mustNeed: boolean): void => {
    for (const [label, { off, at: when }] of worst) {
      const past = LEAN_PAST.get(label);
      if (past === undefined) expect(off, `${label}: worst at ${when}`).toBeLessThanOrEqual(1.5); // degrees
      else {
        if (mustNeed) expect(off, `${label} (let past 1.5°): worst at ${when}`).toBeGreaterThan(1.5);
        expect(off, `${label} (let past 1.5°): worst at ${when}`).toBeLessThanOrEqual(past);
      }
    }
  };

  test('retarget matches the pack\'s motion bone for bone, its shoulders on its chest, and its trunk\'s lean (rulings R30, R31)', () => {
    expect(anims.animations.length).toBe(17);
    expect([...motions.keys()].sort()).toEqual(
      ['idle', 'walk', 'jog', 'crouchWalk', 'talk', 'chop', 'dig', 'carry', 'sit', 'lie', 'hurt', 'pickUp'].sort());
    expect(clips.length).toBe(29);
    const packRest = bindRotations(pack.scene);
    const posePack = poser(pack.scene);
    const joints = Object.keys(PACK_MAP);
    expect(joints.sort()).toEqual(HUMAN_JOINTS.filter((j) => !j.startsWith('PoleTarget')).sort());
    const theirs = new THREE.Quaternion(), ours = new THREE.Quaternion(), chest = new THREE.Quaternion(), torso = new THREE.Quaternion();
    // The pelvis' rest on each side (ruling R19): the pack's bind, and the place a retargeted clip rests every body of
    // ours at (src.ourPelvis across the ground, a hip height up), in Bram's hip heights.
    const packPelvisRest = bindPlace(pack.scene, 'Body');
    const bramPelvisRest = new THREE.Vector3(src.ourPelvis.x, 1, src.ourPelvis.z).multiplyScalar(rig.hipHeight);
    // Ruling R30: the trunk's joints take the pack's turns by their share of the trunk, not bone for bone (Bram's spine
    // joints sit at other shares of it than the pack's), so theirs is the trunk's lean (bramTrunk, sourceTrunk). Ruling
    // R31: the shoulders take their turns off the pack's chest (Torso) on Bram's, so theirs is that turn.
    const packChain = TRUNK_CHAIN.map((j) => bindPlace(pack.scene, j));
    const packRestLean = leans(...sourceRestTrunk(pack.scene)), bramRestLean = leans(...bramRestTrunk());
    const leanWorst = new Map<string, { off: number; at: string }>();
    let worst = 0, at = '', checked = 0, pelvisWorst = 0, pelvisAt = '', leaned = 0;
    for (const { label, clip, ours: retargeted } of clips) {
      expect(retargeted.duration, label).toBeCloseTo(clip.duration, 6);
      for (const time of everyFifth(retargeted)) {
        posePack(clip, time);
        poseBram(retargeted, time);
        // The pack's chest's world turn off its bind, and Bram's Torso's off his rest.
        pack.scene.getObjectByName('Torso')!.getWorldQuaternion(chest).multiply(packRest.get('Torso')!.clone().invert()).normalize();
        rig.bones.get('Torso')!.getWorldQuaternion(torso).normalize();
        for (const joint of joints) {
          if (TRUNK.includes(joint)) continue;
          // The world turn off the rest pose: the pack's off its bind, Bram's off his translation-only rest (identity).
          // Both made unit first: they come from float32 matrices, and angleTo's acos turns a norm a hair off 1 into
          // a false 1e-3 rad. A joint on the chest: each one's turn off its own chest's.
          pack.scene.getObjectByName(joint)!.getWorldQuaternion(theirs).multiply(packRest.get(joint)!.clone().invert()).normalize();
          rig.bones.get(joint)!.getWorldQuaternion(ours).normalize();
          if (ON_CHEST.includes(joint)) {
            theirs.premultiply(chest.clone().invert()).normalize();
            ours.premultiply(torso.clone().invert()).normalize();
          }
          const off = ours.angleTo(theirs);
          if (off > worst) [worst, at] = [off, `${label} ${joint} at ${time}`];
          checked++;
        }
        // The pelvis moves off its rest as the pack's moves off its own, in hip heights.
        const theirMove = pack.scene.getObjectByName('Body')!.getWorldPosition(new THREE.Vector3()).sub(packPelvisRest).multiplyScalar(rig.hipHeight / src.hipHeight);
        const ourMove = rig.bones.get('Body')!.getWorldPosition(new THREE.Vector3()).sub(bramPelvisRest);
        const off = ourMove.distanceTo(theirMove);
        if (off > pelvisWorst) [pelvisWorst, pelvisAt] = [off, `${label} at ${time}`];
        const bent = leanApart(leans(...bramTrunk()), bramRestLean, leans(...sourceTrunk(pack.scene, packChain)), packRestLean);
        if (bent === bent) { // a view sees both lines
          leaned++;
          const was = leanWorst.get(label);
          if (!was || bent > was.off) leanWorst.set(label, { off: bent, at: `${time}` });
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
    expect(worst, `worst is ${at}`).toBeLessThan(1e-4); // radians
    expect(pelvisWorst, `worst is ${pelvisAt}`).toBeLessThan(1e-4); // metres
    expect(leaned).toBeGreaterThan(200);
    expect(leanWorst.size).toBe(clips.length);
    holdLeans(leanWorst, true);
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
    const steppedSrc = sourceRig(stepped.scene, PACK_MAP, pack.scene, rig);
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
    const kneeSrc = sourceRig(kneed.scene, PACK_MAP, pack.scene, rig);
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

  test('a source whose spine joints sit elsewhere on its trunk, its trunk moving the same in the world, gives Bram the same lean (ruling R30)', async () => {
    // The pack (bones of scale 1, clips without scale tracks) with its Abdomen and Torso moved up its spine, from 34% and
    // 59% of the way from the pelvis to the neck to 45% and 75%, near UAL's 46% and 70%: its chest becomes the short top
    // quarter of its trunk, as UAL's is, so a chest's turn copied bone for bone would tip Bram's long Torso too far.
    // Each clip is remade for it so that its trunk moves in the world as the pack's does: at each key its spine joints
    // stand on the pack's posed spine at their new shares (read by its rest lengths: along), each spine bone takes the
    // world turn off rest of the pack's bone under the middle of its span, twist and all, then the least turn more that
    // lays it on its posed chord, and every other bone keeps the pack's world turn, so its head is where the pack's is.
    const SHARES = { Abdomen: 0.45, Torso: 0.75 } as const;
    const SPINE = ['Hips', 'Abdomen', 'Torso'] as const;
    const NEXT = { Hips: 'Abdomen', Abdomen: 'Torso', Torso: 'Neck' } as const;
    /** The bones whose tracks are remade: the spine's, and those hanging from it. */
    const REMADE = [...SPINE, 'Neck', 'ShoulderL', 'ShoulderR'];
    const spaced = await parseGlb(PACK);
    unitScales(spaced.scene);
    const skeleton = skinnedUnder(spaced.scene)[0].skeleton;
    if (skinnedUnder(spaced.scene).some((m) => m.skeleton !== skeleton)) throw new Error('the pack is not on one skeleton');
    const rest = TRUNK_CHAIN.map((j) => bindPlace(pack.scene, j));
    const restAt: Record<string, THREE.Vector3> = {
      Hips: rest[1], Abdomen: along(rest, SHARES.Abdomen), Torso: along(rest, SHARES.Torso), Neck: rest[4],
    };
    for (const name of ['Abdomen', 'Torso'] as const) {
      const i = skeleton.bones.findIndex((b) => b.name === name);
      skeleton.boneInverses[i].copy(skeleton.boneInverses[i].clone().invert().setPosition(restAt[name]).invert());
    }
    const spacedSrc = sourceRig(spaced.scene, PACK_MAP, pack.scene, rig);
    expect(bindPlace(spaced.scene, 'Torso').distanceTo(restAt.Torso)).toBeLessThan(1e-5);
    /** Each spine joint's share of the trunk, respaced; and the pack's bone under the middle of each one's span. */
    const shareOf: Record<string, number> = { Hips: shareAlong(rest, 1), ...SHARES, Neck: 1 };
    const under = (share: number): string => TRUNK_CHAIN[[0, 1, 2, 3].filter((i) => shareAlong(rest, i) <= share).pop()!];

    const plainRoot = plainSrc.root, posePlain = poser(plainRoot), poseSpaced = poser(spaced.scene);
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    const remake = (flat: THREE.AnimationClip): THREE.AnimationClip => {
      const times = [...new Set(flat.tracks.flatMap((t) => Array.from(t.times)))].sort((a, b) => a - b);
      const turns = new Map(REMADE.map((j) => [j, new Float32Array(4 * times.length)]));
      const places = new Map(REMADE.map((j) => [j, new Float32Array(3 * times.length)]));
      times.forEach((time, k) => {
        posePlain(flat, time);
        const world = (j: string): THREE.Matrix4 => plainRoot.getObjectByName(j)!.matrixWorld; // the scene is the root
        const posed = TRUNK_CHAIN.map((j) => new THREE.Vector3().setFromMatrixPosition(world(j)));
        const at: Record<string, THREE.Vector3> = {
          Hips: posed[1], Abdomen: along(posed, SHARES.Abdomen, rest), Torso: along(posed, SHARES.Torso, rest), Neck: posed[4],
        };
        const want = new Map<string, THREE.Matrix4>();
        for (const j of ['Body', ...REMADE]) {
          world(j).decompose(p, q, s);
          if (j in NEXT) {
            const n = NEXT[j as keyof typeof NEXT], owner = under((shareOf[j] + shareOf[n]) / 2);
            const turn = new THREE.Quaternion().setFromRotationMatrix(world(owner)).multiply(plainSrc.worldRest.get(owner)!.clone().invert());
            const from = restAt[n].clone().sub(restAt[j]).applyQuaternion(turn).normalize(), to = at[n].clone().sub(at[j]).normalize();
            q.setFromUnitVectors(from, to).multiply(turn).multiply(plainSrc.worldRest.get(j)!);
            p.copy(at[j]);
          }
          want.set(j, new THREE.Matrix4().compose(p, q, s));
        }
        for (const j of REMADE) {
          m.copy(want.get(plainRoot.getObjectByName(j)!.parent!.name)!).invert().multiply(want.get(j)!).decompose(p, q, s);
          q.toArray(turns.get(j)!, 4 * k);
          p.toArray(places.get(j)!, 3 * k);
        }
      });
      const tracks = flat.tracks.filter((t) => !REMADE.includes(THREE.PropertyBinding.parseTrackName(t.name).nodeName));
      for (const j of REMADE) {
        tracks.push(new THREE.QuaternionKeyframeTrack(`${j}.quaternion`, times, turns.get(j)!), new THREE.VectorKeyframeTrack(`${j}.position`, times, places.get(j)!));
      }
      return new THREE.AnimationClip(flat.name, flat.duration, tracks);
    };

    // The source's lean is the pack's own trunk line (sourceTrunk): the respaced pack's trunk moves as it does.
    const packRestLean = leans(...sourceRestTrunk(pack.scene)), bramRestLean = leans(...bramRestTrunk());
    const head = (root: THREE.Object3D): THREE.Vector3 => worldOf(root.getObjectByName('Head')!);
    /** The same source with no trunk shares: each trunk joint takes its own bone's turn, as before ruling R30. */
    const boneForBone: SourceRig = { ...spacedSrc, trunk: new Map() };
    const leanWorst = new Map<string, { off: number; at: string }>();
    let leaned = 0, headOff = 0, copied = 0, copiedAt = '';
    for (const clip of anims.animations) {
      const flat = unscaled(clip), remade = remake(flat);
      const ours = retargetClip(remade, spacedSrc, PACK_MAP), copy = retargetClip(remade, boneForBone, PACK_MAP);
      for (const time of everyFifth(ours)) {
        posePlain(flat, time);
        const packHead = head(plainRoot), theirs = leans(...sourceTrunk(plainRoot, rest));
        poseSpaced(remade, time);
        headOff = Math.max(headOff, head(spaced.scene).distanceTo(packHead));
        poseBram(copy, time);
        const wrong = leanApart(leans(...bramTrunk()), bramRestLean, theirs, packRestLean);
        if (wrong > copied) [copied, copiedAt] = [wrong, `${clip.name} at ${time}`];
        poseBram(ours, time);
        const bent = leanApart(leans(...bramTrunk()), bramRestLean, theirs, packRestLean);
        if (bent === bent) {
          leaned++;
          const was = leanWorst.get(clip.name);
          if (!was || bent > was.off) leanWorst.set(clip.name, { off: bent, at: `${time}` });
        }
      }
    }
    expect(headOff, 'its head moves as the pack\'s, metres').toBeLessThan(1e-4);
    // The respacing matters: copied bone for bone, its short chest's turn tips Bram's long Torso this far off.
    expect(copied, `bone for bone, worst is ${copiedAt}`).toBeGreaterThan(5);
    expect(leaned).toBeGreaterThan(100);
    expect(leanWorst.size).toBe(anims.animations.length);
    holdLeans(leanWorst, false); // its Roll comes to 1.5°, at the line
  });

  test('a source in an A-pose moves Bram\'s arms as the T-posed pack does', () => {
    const idle = anims.animations.find((c) => c.name === 'Idle');
    if (!idle) throw new Error('anims.glb has no Idle');
    const ours = retargetClip(idle, aSrc, PACK_MAP);
    const plain = packClip('Idle');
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
  // Walk's trailing toe sinks to -0.088 m at toe-off. groundBody lifts them (ruling R13); the bands are as briefed.
  test('Bram\'s feet meet the ground', () => {
    poseBram(packClip('Idle'), 0, 'lift');
    const idle = lowest(lod0, lod0.pose(new Float32Array(3 * lod0.count)), ['FootL', 'FootR']);
    expect(idle, 'Idle at 0').toBeGreaterThanOrEqual(-0.01);
    expect(idle, 'Idle at 0').toBeLessThanOrEqual(0.01);
    for (const [time, low] of walkFeet('lift')) expect(low, `Walk at ${time}`).toBeGreaterThanOrEqual(-0.02);
  });

  // At mid-stance (Walk 0.25 to 0.42 s) his stance foot floats, up to 0.043 m: the pack clip's hip joints move (a hip
  // hike), the retarget drops their translations, and his shorter thigh and shin lose a little more under the stance
  // bend. groundBody's plant lowers him onto it (rulings R16 and R29); the band is the briefed one, whole.
  test('Bram\'s stance foot stays within 3 cm of the ground through Walk', () => {
    for (const [time, low] of walkFeet('plant')) {
      expect(low, `Walk at ${time}`).toBeGreaterThanOrEqual(-0.02);
      expect(low, `Walk at ${time}`).toBeLessThanOrEqual(0.03);
    }
  });

  test('Bram sits at a chair\'s height, his feet on the floor', () => {
    // Ruling R14: a realistic body sits at a real chair's height, not the pack's SEAT (re-measured in Stage 2). The
    // SitDown's last key seats him at 0.489 m (0.485 m before ruling R29 stood him on his feet).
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

  test('groundBody leaves a pose untouched when no contact point is below the ground', () => {
    const top = jumpTop(); // both feet in the air
    expect(top.low, `Jump at ${top.time}`).toBeGreaterThan(0.05);
    const before = [...rig.bones.values()].map((b) => [...b.quaternion.toArray(), ...b.position.toArray()]);
    groundBody(rig, 'lift'); // an airborne motion: no plant
    // Component by component: the mixer's float32 quaternions are a hair off unit, and angleTo's acos would turn even
    // an unchanged one into 1e-3 rad.
    [...rig.bones.values()].forEach((b, i) => {
      const after = [...b.quaternion.toArray(), ...b.position.toArray()];
      for (let c = 0; c < after.length; c++) expect(Math.abs(after[c] - before[i][c]), `${b.name} [${c}]`).toBeLessThan(1e-9);
    });
  });

  test('groundBody\'s plant and its settle lower a body whose feet both float by 0.06 m at most', () => {
    for (const mode of ['plant', 'settle'] as const) {
      const top = jumpTop();
      expect(top.low, `Jump at ${top.time}`).toBeGreaterThan(0.06);
      const body = rig.bones.get('Body')!;
      const was = body.getWorldPosition(new THREE.Vector3());
      groundBody(rig, mode);
      rig.root.updateMatrixWorld(true);
      const now = body.getWorldPosition(new THREE.Vector3());
      expect(was.y - now.y, `${mode}: the drop`).toBeCloseTo(0.06, 6);
      expect(Math.hypot(was.x - now.x, was.z - now.z), `${mode}: straight down`).toBeLessThan(1e-9);
    }
  });

  /** The lowest of both feet's contact points and heel points (HumanFoot.contacts, .heel), world y, in the pose held. */
  const lowFoot = (): number => {
    rig.root.updateMatrixWorld(true);
    return Math.min(...rig.feet.flatMap((f) => [
      ...f.contacts.map((c) => c.clone().applyMatrix4(f.foot.matrixWorld).y),
      ...f.heel.map((c) => c.clone().applyMatrix4(f.lower.matrixWorld).y),
    ]));
  };

  test('groundBody\'s plant stands a standing body on its lower foot: one sunk up to 0.06 m is raised straight up, no leg joint turned (ruling R29)', () => {
    const body = rig.bones.get('Body')!;
    const legs = ['UpperLegL', 'LowerLegL', 'UpperLegR', 'LowerLegR'].map((j) => rig.bones.get(j)!);
    for (const deficit of [0.002, 0.01, 0.03, 0.06]) {
      poseBram(packClip('Idle'), 0); // the mixer and applyHip: standing, his feet near the ground
      // Body moved straight down in the world until the lower foot is `deficit` under the ground.
      const place = worldOf(body);
      place.y -= lowFoot() + deficit;
      body.position.copy(body.parent!.worldToLocal(place));
      expect(lowFoot(), `${deficit} m`).toBeCloseTo(-deficit, 9);
      const was = worldOf(body);
      const turns = legs.map((b) => b.quaternion.clone());
      groundBody(rig, 'plant');
      rig.root.updateMatrixWorld(true);
      const now = worldOf(body);
      expect(now.y - was.y, `${deficit} m: the raise`).toBeCloseTo(deficit, 9);
      expect(Math.hypot(was.x - now.x, was.z - now.z), `${deficit} m: straight up`).toBeLessThan(1e-9);
      expect(Math.abs(lowFoot()), `${deficit} m: the lower foot, on the ground`).toBeLessThan(1e-9);
      legs.forEach((b, i) => {
        const after = b.quaternion.toArray(), before = turns[i].toArray();
        for (let c = 0; c < 4; c++) expect(Math.abs(after[c] - before[c]), `${deficit} m: ${b.name} [${c}]`).toBeLessThan(1e-9);
      });
    }
  });

  test('groundBody\'s settle raises no standing body: one sunk into the ground stays where it is, and its knees bend to lift its feet (ruling R32)', () => {
    // The plant before ruling R29, for the hurt motions: a body standing below the ground is the IK's to mend.
    const body = rig.bones.get('Body')!;
    const legs = ['UpperLegL', 'LowerLegL', 'UpperLegR', 'LowerLegR'].map((j) => rig.bones.get(j)!);
    const a = new THREE.Quaternion(), b = new THREE.Quaternion();
    for (const deficit of [0.01, 0.03]) {
      poseBram(packClip('Idle'), 0);
      const place = worldOf(body);
      place.y -= lowFoot() + deficit;
      body.position.copy(body.parent!.worldToLocal(place));
      rig.root.updateMatrixWorld(true);
      const was = worldOf(body);
      const turns = legs.map((bone) => bone.quaternion.clone());
      groundBody(rig, 'settle');
      rig.root.updateMatrixWorld(true);
      expect(worldOf(body).distanceTo(was), `${deficit} m: Body stays`).toBeLessThan(1e-9);
      expect(lowFoot(), `${deficit} m: the lower foot, lifted onto the ground`).toBeGreaterThan(-1e-5);
      const bent = Math.max(...legs.map((bone, i) => a.copy(bone.quaternion).normalize().angleTo(b.copy(turns[i]).normalize())));
      expect(bent, `${deficit} m: the legs' most turn, radians`).toBeGreaterThan(0.005);
    }
  });

  /** The lowest of the body's contact points (HumanRig.body), world y, in the pose the bones hold. */
  const lowBody = (): number => {
    rig.root.updateMatrixWorld(true);
    return Math.min(...rig.body.flatMap((c) => c.points.map((p) => p.clone().applyMatrix4(c.bone.matrixWorld).y)));
  };

  test('groundBody\'s body pass leaves a standing body alone: in every key of Idle, Body stays where applyHip put it', () => {
    const idle = packClip('Idle');
    const body = rig.bones.get('Body')!;
    let clear = Infinity;
    for (const time of keyTimes(idle)) {
      poseBram(idle, time);
      clear = Math.min(clear, lowBody());
      const was = body.position.clone();
      groundBody(rig, 'lift'); // the body pass, and the feet's lift, which turns the legs but never moves Body
      expect(body.position.distanceTo(was), `Idle at ${time}`).toBeLessThan(1e-9);
    }
    expect(clear, 'the body\'s lowest contact, standing').toBeGreaterThan(0.3); // metres: nowhere near the ground
  });

  test('groundBody raises a body sunk into the ground onto it, straight up (ruling R20)', () => {
    poseBram(packClip('Idle'), 0);
    const body = rig.bones.get('Body')!;
    body.position.y -= 1.2; // the trunk well under the ground, as a lying clip on a deeper body can put it
    const deficit = -lowBody();
    expect(deficit).toBeGreaterThan(0.3);
    const was = body.getWorldPosition(new THREE.Vector3());
    groundBody(rig, 'lift');
    const now = body.getWorldPosition(new THREE.Vector3());
    expect(now.y - was.y, 'the raise').toBeCloseTo(deficit, 6); // the feet's lift that follows turns legs, not Body
    expect(Math.hypot(was.x - now.x, was.z - now.z), 'straight up').toBeLessThan(1e-9);
    expect(lowBody(), 'the lowest body contact, after').toBeGreaterThanOrEqual(-1e-6);
  });

  test('groundBody\'s body pass transforms no contact point of a body standing or walking: each bone is cleared by its radius (ruling R22)', () => {
    for (const c of rig.body) {
      const far = Math.max(...c.points.map((p) => p.length()));
      expect(c.radius, c.bone.name).toBe(far); // its contact points' furthest from its origin
    }
    for (const name of ['Idle', 'Walk']) {
      const clip = packClip(name);
      for (const time of keyTimes(clip)) {
        poseBram(clip, time);
        GROUND_BODY_POINTS[0] = 0;
        groundBody(rig, 'plant');
        expect(GROUND_BODY_POINTS[0], `${name} at ${time}`).toBe(0);
      }
    }
    // The count is real: a body sunk into the ground has its points transformed, every one of the bones it must.
    poseBram(packClip('Idle'), 0);
    rig.bones.get('Body')!.position.y -= 1.2;
    GROUND_BODY_POINTS[0] = 0;
    groundBody(rig, 'lift');
    expect(GROUND_BODY_POINTS[0]).toBeGreaterThan(0);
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
