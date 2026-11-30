import { statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, test } from 'vitest';
import { humanMotions, MOTION_LIBRARY, UAL_MAP, type GroundMode } from '../../../src/render/human/motions';
import { applyHip, groundBody, HUMAN_JOINTS, normaliseRig, PACK_MAP, retargetClip, sourceRig, type HumanRig } from '../../../src/render/human/rig';
import { BRAM, everyFifth, keyTimes, lod, lowest, parseGlb, poser, skinnedUnder, skinOf, type Skin } from './helpers';

// The motion library: every motion, retargeted once, for every body of ours. Its clips come from the old pack
// (anims.glb), from code (render/clips) and from Quaternius' Universal Animation Library (public/humans/motions/ual.glb,
// packed by scripts/pack-motions.mjs). Checked on Bram, each motion posed as a frame of the game poses it: the mixer,
// then applyHip, then groundBody as the motion's ground mode says.

const UAL = 'public/humans/motions/ual.glb';

/**
 * The motions each kind holds at least (spec goal 7), less the four only the library's paid parts have (ruling R11):
 * strafeL, strafeR, crawl and hoe. water is added (R11).
 */
const KINDS = {
  stand: ['idle', 'lookAround', 'talk', 'wave', 'point', 'cheer', 'defeat', 'sitDown', 'sit', 'standUp'],
  move: ['walk', 'walkBack', 'jog', 'sprint', 'crouchIdle', 'crouchWalk', 'jump', 'roll', 'climb', 'fall'],
  work: ['chop', 'dig', 'plant', 'harvest', 'water', 'pickUp', 'carry', 'carryRun', 'push', 'drink'],
  hurt: ['hurt', 'dieForward', 'dieBack', 'lie', 'getUp'],
} as const;
const PAID_ONLY = ['strafeL', 'strafeR', 'crawl', 'hoe'];
/**
 * The motions whose feet leave the ground, which groundBody must not plant (rulings R16 and R17), and of them fall, which
 * the game places in the air, so it is not grounded at all (ruling R21).
 */
const LIFT_ONLY = ['jump', 'roll', 'climb', 'jog', 'sprint', 'carryRun'];
const UNGROUNDED = ['fall'];
/** The motions that lie down, or get up from lying: their body rests on the ground (ruling R20). */
const LYING = ['dieForward', 'dieBack', 'lie', 'getUp'];

/** A library entry, by name: loudly missing, never skipped. */
function entry(name: string): (typeof MOTION_LIBRARY)[number] {
  const found = MOTION_LIBRARY.find((e) => e.name === name);
  if (!found) throw new Error(`the library has no ${name}`);
  return found;
}

test('every name is the library\'s once, each kind holds at least its motions, and none is only in a paid part', () => {
  const names = MOTION_LIBRARY.map((e) => e.name);
  expect(new Set(names).size).toBe(names.length);
  for (const [kind, wanted] of Object.entries(KINDS)) {
    const held = MOTION_LIBRARY.filter((e) => e.kind === kind).map((e) => e.name);
    for (const name of wanted) expect(held, kind).toContain(name);
  }
  for (const name of PAID_ONLY) expect(names).not.toContain(name);
  for (const e of MOTION_LIBRARY) expect(['pack', 'code', 'ual'], e.name).toContain(e.from);
});

test('every motion is planted but the airborne ones: those lift only, and fall is not grounded (rulings R16, R17, R21)', () => {
  for (const e of MOTION_LIBRARY) {
    const want: GroundMode = UNGROUNDED.includes(e.name) ? 'off' : LIFT_ONLY.includes(e.name) ? 'lift' : 'plant';
    expect(e.ground, e.name).toBe(want);
  }
});

test('ual.glb is the library\'s skeleton less its fingers and toes, and its clips, keyed 30 a second at most, in 6 MB', async () => {
  expect(statSync(UAL).size).toBeLessThanOrEqual(6_000_000);
  const ual = await parseGlb(UAL);
  const bones: string[] = [];
  let meshes = 0;
  ual.scene.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.push(o.name);
    if ((o as THREE.Mesh).isMesh) meshes++;
  });
  expect(meshes).toBe(0);
  // Exactly the bones our joints map to, so nothing else (a finger, a toe) is carried.
  expect(bones.sort()).toEqual([...new Set(Object.values(UAL_MAP))].sort());
  for (const clip of ual.animations) {
    for (const t of clip.tracks) {
      const span = t.times[t.times.length - 1] - t.times[0];
      if (t.times.length > 1) expect((t.times.length - 1) / span, `${clip.name} ${t.name}`).toBeLessThanOrEqual(30 + 1e-3);
    }
  }
  for (const e of MOTION_LIBRARY.filter((m) => m.from === 'ual')) expect(ual.animations.map((c) => c.name), e.name).toContain(e.clip);
});

test('UAL_MAP: every joint of ours but the knee poles, each to a bone of its own', () => {
  expect(Object.keys(UAL_MAP).sort()).toEqual(HUMAN_JOINTS.filter((j) => !j.startsWith('PoleTarget')).sort());
  expect(new Set(Object.values(UAL_MAP)).size).toBe(Object.keys(UAL_MAP).length);
});

describe('the library, on Bram', () => {
  let pack: GLTF, anims: GLTF, ual: GLTF, rig: HumanRig, lod0: Skin;
  let motions: Map<string, THREE.AnimationClip>;
  /** Bram's lod0 at rest, and his bones' rest world positions. */
  let restAt: Float32Array, restBones: THREE.Vector3[];
  /**
   * Poses Bram at `time` of `clip` as a frame of the game does: the mixer, applyHip, then groundBody as `ground` says
   * ('plant' plants, 'lift' only raises and lifts, 'off' skips it).
   */
  let poseBram: (clip: THREE.AnimationClip, time: number, ground: GroundMode) => void;

  /** A motion's clip, by name: loudly missing. */
  const motion = (name: string): THREE.AnimationClip => {
    const clip = motions.get(name);
    if (!clip) throw new Error(`humanMotions gives no ${name}`);
    return clip;
  };
  /** Poses Bram in a motion, grounded as its own mode says. */
  const poseMotion = (name: string, time: number): void => poseBram(motion(name), time, entry(name).ground);
  const at = (name: string): THREE.Vector3 => rig.bones.get(name)!.getWorldPosition(new THREE.Vector3());

  beforeAll(async () => {
    let bram: GLTF;
    [pack, anims, ual, bram] = await Promise.all([
      parseGlb('public/characters/Casual_Male.glb'), parseGlb('public/characters/anims.glb'), parseGlb(UAL), parseGlb(BRAM),
    ]);
    rig = normaliseRig(bram.scene, skinnedUnder(bram.scene));
    lod0 = skinOf(lod(bram.scene, 'lod0'));
    applyHip(rig); // at rest, as a frame with no clip stands him
    rig.root.updateMatrixWorld(true);
    restAt = lod0.pose(new Float32Array(3 * lod0.count));
    restBones = lod0.bones.map((b) => b.getWorldPosition(new THREE.Vector3()));
    // Back to the stored rest, in hip heights, before any mixer binds Body.position (applyHip's contract).
    rig.bones.get('Body')!.position.divideScalar(rig.hipHeight);
    const pose = poser(rig.root);
    poseBram = (clip, time, ground) => {
      pose(clip, time);
      applyHip(rig);
      if (ground !== 'off') groundBody(rig, ground === 'plant');
      rig.root.updateMatrixWorld(true);
    };
    motions = humanMotions(anims.animations, pack.scene, { root: ual.scene, clips: ual.animations });
  }, 60_000);

  test('humanMotions gives every motion its clip, named for it, as long as its source', () => {
    expect([...motions.keys()]).toEqual(MOTION_LIBRARY.map((e) => e.name));
    const source = (e: (typeof MOTION_LIBRARY)[number]): THREE.AnimationClip | undefined =>
      e.from === 'pack' ? anims.animations.find((c) => c.name === e.clip) : e.from === 'ual' ? ual.animations.find((c) => c.name === e.clip) : undefined;
    for (const e of MOTION_LIBRARY) {
      const clip = motion(e.name);
      expect(clip.name).toBe(e.name);
      expect(clip.duration, e.name).toBeGreaterThan(0);
      const from = source(e);
      if (e.from !== 'code') expect(clip.duration, e.name).toBeCloseTo(from!.duration, 6);
    }
    // walkBack is walk played backwards: the library's own walk, whichever source that is.
    expect(motion('walkBack').duration).toBeCloseTo(motion('walk').duration, 6);
  });

  test('every clip moves by quaternions and one Body.position, and nothing scales', () => {
    for (const [name, clip] of motions) {
      const names = clip.tracks.map((t) => t.name);
      expect(names.filter((n) => n.endsWith('.position')), name).toEqual(['Body.position']);
      expect(names.filter((n) => !n.endsWith('.position') && !n.endsWith('.quaternion')), name).toEqual([]);
      expect(names.filter((n) => n.endsWith('.quaternion')).length, name).toBeGreaterThan(0);
    }
  });

  test('no limb twists apart in any motion (ruling R12)', () => {
    // In every 5th key, each lod0 vertex's distance to its highest-weight bone changes by at most 0.10 m from its rest.
    const pos = new Float32Array(3 * lod0.count);
    const rest = new Float32Array(lod0.count);
    for (let v = 0; v < lod0.count; v++) {
      const b = restBones[lod0.main[v]];
      rest[v] = Math.hypot(restAt[3 * v] - b.x, restAt[3 * v + 1] - b.y, restAt[3 * v + 2] - b.z);
    }
    let worst = 0, where = '';
    for (const e of MOTION_LIBRARY) {
      const clip = motion(e.name);
      for (const time of everyFifth(clip)) {
        poseBram(clip, time, e.ground);
        lod0.pose(pos);
        const bones = lod0.bones.map((b) => b.getWorldPosition(new THREE.Vector3()));
        for (let v = 0; v < lod0.count; v++) {
          const b = bones[lod0.main[v]];
          const change = Math.abs(Math.hypot(pos[3 * v] - b.x, pos[3 * v + 1] - b.y, pos[3 * v + 2] - b.z) - rest[v]);
          if (change > worst) [worst, where] = [change, `${e.name} at ${time}, vertex ${v} on ${lod0.bones[lod0.main[v]].name}`];
        }
      }
    }
    expect(worst, `worst is ${where}`).toBeLessThanOrEqual(0.1); // metres
  }, 120_000);

  test('the standing motions start with his feet on the ground', () => {
    const pos = new Float32Array(3 * lod0.count);
    for (const name of ['idle', 'lookAround', 'talk', 'wave', 'point', 'cheer']) {
      poseMotion(name, 0);
      const low = lowest(lod0, lod0.pose(pos), ['FootL', 'FootR']);
      expect(low, name).toBeGreaterThanOrEqual(-0.01);
      expect(low, name).toBeLessThanOrEqual(0.01);
    }
  });

  test('crouching keeps his pelvis below 0.75 of his hip height', () => {
    for (const name of ['crouchIdle', 'crouchWalk']) {
      for (const time of keyTimes(motion(name))) {
        poseMotion(name, time);
        expect(at('Body').y, `${name} at ${time}`).toBeLessThan(0.75 * rig.hipHeight);
      }
    }
  });

  test('jump lifts his pelvis above 1.1 of his hip height', () => {
    let top = -Infinity;
    for (const time of keyTimes(motion('jump'))) {
      poseMotion('jump', time);
      top = Math.max(top, at('Body').y);
    }
    expect(top / rig.hipHeight).toBeGreaterThan(1.1);
  });

  test('the deaths and lie end with his head on the ground, dieForward ahead of him and dieBack behind', () => {
    const last = (name: string): THREE.Vector3 => {
      const times = keyTimes(motion(name));
      poseMotion(name, times[times.length - 1]);
      return at('Head');
    };
    for (const name of ['dieForward', 'dieBack', 'lie']) expect(last(name).y, name).toBeLessThan(0.5);
    // The model faces +z: a fall forward ends with the head well ahead of the feet, a fall back well behind them.
    expect(last('dieForward').z).toBeGreaterThan(0.5);
    expect(last('dieBack').z).toBeLessThan(-0.5);
  });

  /** The lowest of all his lod0 vertices, whatever their bone, in the pose he holds. */
  const lowestVertex = (pos: Float32Array): number => {
    lod0.pose(pos);
    let low = Infinity;
    for (let v = 0; v < lod0.count; v++) low = Math.min(low, pos[3 * v + 1]);
    return low;
  };

  test('lying down and getting up, he lies on the ground, not in it (ruling R20)', () => {
    // In every key, planted: no vertex of his body more than 2 cm under the ground.
    const pos = new Float32Array(3 * lod0.count);
    let worst = Infinity, where = '';
    for (const name of LYING) {
      expect(entry(name).ground, name).toBe('plant');
      for (const time of keyTimes(motion(name))) {
        poseBram(motion(name), time, 'plant');
        const low = lowestVertex(pos);
        if (low < worst) [worst, where] = [low, `${name} at ${time}`];
      }
    }
    expect(worst, `worst is ${where}`).toBeGreaterThanOrEqual(-0.02); // metres
  });

  test('the body pass never raises him standing: in every key of every stand motion, Body stays where applyHip put it', () => {
    const body = rig.bones.get('Body')!;
    for (const e of MOTION_LIBRARY.filter((m) => m.kind === 'stand')) {
      for (const time of keyTimes(motion(e.name))) {
        poseBram(motion(e.name), time, 'off');
        const was = body.position.clone();
        groundBody(rig, false); // the body pass, and the feet's lift, which turns legs but never moves Body
        expect(body.position.distanceTo(was), `${e.name} at ${time}`).toBeLessThan(1e-9);
      }
    }
  });

  test('a fall ends with him lying on the floor, not floating over it', () => {
    const pos = new Float32Array(3 * lod0.count);
    for (const name of ['dieBack', 'dieForward', 'lie']) {
      const times = keyTimes(motion(name));
      poseBram(motion(name), times[times.length - 1], 'plant');
      expect(lowestVertex(pos), name).toBeLessThanOrEqual(0.03);
    }
  });

  test('he sits at a chair\'s height, his feet on the floor (as ruling R14 has it for the pack\'s sit)', () => {
    const pos = new Float32Array(3 * lod0.count);
    for (const time of everyFifth(motion('sit'))) {
      poseMotion('sit', time);
      lod0.pose(pos);
      const seat = lowest(lod0, pos, ['Hips', 'UpperLegL', 'UpperLegR']);
      expect(seat, `seat at ${time}`).toBeGreaterThanOrEqual(0.4);
      expect(seat, `seat at ${time}`).toBeLessThanOrEqual(0.5);
      for (const foot of ['FootL', 'FootR']) expect(Math.abs(lowest(lod0, pos, [foot])), `${foot} at ${time}`).toBeLessThanOrEqual(0.03);
    }
  });

  test('UAL on Bram: his shoulders and hips keep their places, and his feet rest as the pack\'s do (ruling R18)', () => {
    const ualSrc = sourceRig(ual.scene, UAL_MAP, pack.scene);
    const ualClip = (name: string): THREE.AnimationClip => {
      const clip = ual.animations.find((c) => c.name === name);
      if (!clip) throw new Error(`ual.glb has no ${name}`);
      return retargetClip(clip, ualSrc, UAL_MAP);
    };
    const restOf = (name: string): THREE.Vector3 => restBones[lod0.bones.findIndex((b) => b.name === name)];
    /** How far `name` is from its rest place in `frame`'s frame (the rest is translation only: the offset is its place). */
    const offRest = (name: string, frame: string): number =>
      rig.bones.get(frame)!.worldToLocal(at(name)).distanceTo(restOf(name).clone().sub(restOf(frame)));
    for (const name of ['A_TPose', 'Idle_Loop']) {
      const clip = ualClip(name);
      let worst = 0, where = '';
      for (const time of keyTimes(clip)) {
        poseBram(clip, time, 'plant');
        for (const side of ['L', 'R']) {
          for (const [joint, frame] of [[`UpperArm${side}`, 'Torso'], [`UpperLeg${side}`, 'Hips']]) {
            const off = offRest(joint, frame);
            if (off > worst) [worst, where] = [off, `${joint} in ${frame}'s frame at ${time}`];
          }
        }
      }
      expect(worst, `${name}: worst is ${where}`).toBeLessThanOrEqual(0.02); // metres
    }
    /** Each foot's world pitch, in degrees: its forward (+z at the translation-only rest) above the level. */
    const pitches = (): number[] => ['FootL', 'FootR'].map((foot) => {
      const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(rig.bones.get(foot)!.getWorldQuaternion(new THREE.Quaternion()));
      return THREE.MathUtils.radToDeg(Math.atan2(forward.y, Math.hypot(forward.x, forward.z)));
    });
    const packIdle = anims.animations.find((c) => c.name === 'Idle');
    if (!packIdle) throw new Error('anims.glb has no Idle');
    poseBram(retargetClip(packIdle, sourceRig(pack.scene, PACK_MAP, pack.scene), PACK_MAP), 0, 'plant');
    const want = pitches();
    poseBram(ualClip('Idle_Loop'), 0, 'plant');
    pitches().forEach((p, i) => expect(Math.abs(p - want[i]), ['FootL', 'FootR'][i]).toBeLessThanOrEqual(5));
  });

  test('the motions fit the kit\'s motion budget: under 3 MB of JSON, gzipped', () => {
    const json = JSON.stringify([...motions.values()].map((clip) => THREE.AnimationClip.toJSON(clip)));
    expect(gzipSync(json).length).toBeLessThan(3_000_000);
  });
});
