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
    let worst = 0, at = '', checked = 0;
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
        // The pelvis is where the pack's is, in hip heights.
        const pelvis = pack.scene.getObjectByName('Body')!.getWorldPosition(new THREE.Vector3()).multiplyScalar(rig.hipHeight / src.hipHeight);
        expect(rig.bones.get('Body')!.getWorldPosition(new THREE.Vector3()).distanceTo(pelvis), `${label} at ${time}`).toBeLessThan(1e-4);
      }
    }
    expect(checked).toBeGreaterThan(1000);
    expect(worst, `worst is ${at}`).toBeLessThan(1e-4); // radians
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
