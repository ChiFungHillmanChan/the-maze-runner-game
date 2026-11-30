import { statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, test } from 'vitest';
import { humanMotions, MOTION_LIBRARY, UAL_MAP, type GroundMode } from '../../../src/render/human/motions';
import {
  applyHip, groundBody, HUMAN_JOINTS, normaliseRig, PACK_MAP, retargetClip, sourceRig, type HumanRig, type SourceRig,
} from '../../../src/render/human/rig';
import {
  along, BRAM, everyFifth, keyTimes, leanApart, leans, lod, lowest, parseGlb, poser, shareAlong, skinnedUnder, skinOf, TRUNK_CHAIN, type Skin,
} from './helpers';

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

/** The crouches: planted, but not upright, so their knees may take groundBody's IK (ruling R29). */
const CROUCHES = ['crouchIdle', 'crouchWalk'];
/**
 * The planted motions whose Body groundBody moves by more than 1.5 cm more, or less, in one key than in the key before
 * (at 30 keys a second; ruling R32), each with why. The test holds each to it, so the list can't go stale.
 */
const PLANT_JUMPS = new Map<string, string>([
  // Not the plant: the body pass (ruling R20) holds his kneeling right thigh, which the clip puts 6.4 cm under the
  // ground, on it, and lets go as the clip lifts the knee: 4.8 to 2.2 cm in the key at 1.833 s.
  ['plant', 'the body pass lets go of his kneeling thigh as the clip lifts it'],
]);
/**
 * The motions whose source moves its own shoulders more than 2 cm off its chest (ruling R31), each with the most their
 * upper arms may leave their rest places in Bram's Torso's frame. His shoulders keep the source's turns off its chest,
 * so his upper arms move as far as the source's do: UAL's Death01 (dieBack) shrugs its upper arms 5.9 cm off their
 * rest places in its chest's frame, scaled to Bram's shoulders, its ClimbUp_1m (climb) 4.2 cm and its LayToIdle (getUp)
 * 1.9 cm; on Bram 3.9, 3.1 and 2.3 cm, his shoulders lying a little otherwise to his chest. The test holds each above
 * 2 cm, so the list can't go stale.
 */
const SHOULDER_PAST = new Map<string, number>([['dieBack', 0.045], ['climb', 0.035], ['getUp', 0.026]]);
/**
 * The upright planted motions whose legs groundBody still bends past 1° off the clip's (ruling R29), each with why. The
 * test holds each to it, so the list can't go stale.
 */
const LEG_IK = new Map<string, string>([]);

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

/**
 * The hurt motions done standing, which plant (ruling R33): hurt, the pack's flinch, from standing back to standing.
 * Planted on Bram, its move of Body changes by 0.22 cm at most from key to key (R32's bound is 1.5 cm) and groundBody
 * bends none of its legs; planted as idle is, it doesn't jump between idle's ground and its own. The other hurt motions
 * fall to the ground or rise from it, and settle (ruling R32).
 */
const STANDING_HURT = ['hurt'];

test('every motion is planted but the airborne, which lift only (fall is not grounded at all), and the hurt that fall or rise, which settle (rulings R16, R17, R21, R32, R33)', () => {
  for (const e of MOTION_LIBRARY) {
    const want: GroundMode = UNGROUNDED.includes(e.name) ? 'off' : LIFT_ONLY.includes(e.name) ? 'lift'
      : e.kind === 'hurt' && !STANDING_HURT.includes(e.name) ? 'settle' : 'plant';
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
   * ('plant' plants, 'settle' settles, 'lift' only raises and lifts, 'off' skips it).
   */
  let poseBram: (clip: THREE.AnimationClip, time: number, ground: GroundMode) => void;
  /**
   * UAL on Bram: its source rig, each of its clips retargeted (by name), and one poser for its scene. Every clip is
   * retargeted at load, before anything poses the scene, and only this poser poses it: a clip leaves the bones it has
   * no track for (most of UAL's have none for spine_01, its Sitting_Idle_Loop none for the pelvis) as the scene holds
   * them, so a retarget run while a poser holds the scene in a pose would read those bones posed, as a poser's would
   * after another mixer's run.
   */
  let ualSrc: SourceRig, ualClips: Map<string, THREE.AnimationClip>, poseUal: (clip: THREE.AnimationClip, time: number) => void;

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
      if (ground !== 'off') groundBody(rig, ground);
      rig.root.updateMatrixWorld(true);
    };
    motions = humanMotions(anims.animations, pack.scene, { root: ual.scene, clips: ual.animations }, rig);
    ualSrc = sourceRig(ual.scene, UAL_MAP, pack.scene, rig);
    ualClips = new Map(ual.animations.map((clip) => [clip.name, retargetClip(clip, ualSrc, UAL_MAP)]));
    poseUal = poser(ual.scene);
  }, 60_000);

  /** A UAL clip, retargeted (ualClips), by name: loudly missing. */
  const ualClip = (name: string): THREE.AnimationClip => {
    const clip = ualClips.get(name);
    if (!clip) throw new Error(`ual.glb has no ${name}`);
    return clip;
  };
  /** A UAL clip as it is in ual.glb, by name: loudly missing. */
  const ualSource = (name: string): THREE.AnimationClip => {
    const clip = ual.animations.find((c) => c.name === name);
    if (!clip) throw new Error(`ual.glb has no ${name}`);
    return clip;
  };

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
    // In every key, settled (ruling R32): no vertex of his body more than 2 cm under the ground.
    const pos = new Float32Array(3 * lod0.count);
    let worst = Infinity, where = '';
    for (const name of LYING) {
      expect(entry(name).ground, name).toBe('settle');
      for (const time of keyTimes(motion(name))) {
        poseMotion(name, time);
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
        groundBody(rig, 'lift'); // the body pass, and the feet's lift, which turns legs but never moves Body
        expect(body.position.distanceTo(was), `${e.name} at ${time}`).toBeLessThan(1e-9);
      }
    }
  });

  test('a fall ends with him lying on the floor, not floating over it', () => {
    const pos = new Float32Array(3 * lod0.count);
    for (const name of ['dieBack', 'dieForward', 'lie']) {
      const times = keyTimes(motion(name));
      poseMotion(name, times[times.length - 1]);
      expect(lowestVertex(pos), name).toBeLessThanOrEqual(0.03);
    }
  });

  test('he sits at a chair\'s height, his feet on the floor (as ruling R14 has it for the pack\'s sit)', () => {
    const pos = new Float32Array(3 * lod0.count);
    // The seat is 0.480 m: R29 stands him on his feet at the clip's pelvis height (it was 0.456 m while groundBody bent
    // his knees to reach the floor).
    for (const time of everyFifth(motion('sit'))) {
      poseMotion('sit', time);
      lod0.pose(pos);
      const seat = lowest(lod0, pos, ['Hips', 'UpperLegL', 'UpperLegR']);
      expect(seat, `seat at ${time}`).toBeGreaterThanOrEqual(0.4);
      expect(seat, `seat at ${time}`).toBeLessThanOrEqual(0.5);
      for (const foot of ['FootL', 'FootR']) expect(Math.abs(lowest(lod0, pos, [foot])), `${foot} at ${time}`).toBeLessThanOrEqual(0.03);
    }
  });

  /** Bram's bone `name`'s rest world position (restBones). */
  const restOf = (name: string): THREE.Vector3 => restBones[lod0.bones.findIndex((b) => b.name === name)];
  /** How far `name` is from its rest place in `frame`'s frame (the rest is translation only: the offset is its place). */
  const offRest = (name: string, frame: string): number =>
    rig.bones.get(frame)!.worldToLocal(at(name)).distanceTo(restOf(name).clone().sub(restOf(frame)));

  test('UAL on Bram: his shoulders and hips keep their places, and his feet rest as the pack\'s do (ruling R18)', () => {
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
    poseBram(retargetClip(packIdle, sourceRig(pack.scene, PACK_MAP, pack.scene, rig), PACK_MAP), 0, 'plant');
    const want = pitches();
    poseBram(ualClip('Idle_Loop'), 0, 'plant');
    pitches().forEach((p, i) => expect(Math.abs(p - want[i]), ['FootL', 'FootR'][i]).toBeLessThanOrEqual(5));
  });

  test('planted and upright, he stands on his feet as the clip has them: groundBody turns no leg joint more than 1° off the mixer\'s (ruling R29)', () => {
    // Every planted motion (the stand, move and work motions on their feet, and hurt's standing flinch: ruling R33; the
    // falls and rises settle: ruling R32), but the crouches.
    // The clips' legs are bent as authored; groundBody stands the body on its lower foot rather than bending them further
    // to reach the ground.
    const legs = ['UpperLegL', 'LowerLegL', 'UpperLegR', 'LowerLegR'].map((j) => rig.bones.get(j)!);
    const upright = MOTION_LIBRARY.filter((e) => e.ground === 'plant' && !CROUCHES.includes(e.name));
    expect(upright.length).toBeGreaterThan(20);
    const a = new THREE.Quaternion(), b = new THREE.Quaternion();
    for (const e of upright) {
      const clip = motion(e.name);
      let worst = 0, where = '';
      for (const time of everyFifth(clip)) {
        poseBram(clip, time, 'off'); // the mixer and applyHip
        const was = legs.map((bone) => bone.quaternion.clone());
        groundBody(rig, 'plant');
        legs.forEach((bone, i) => {
          // Both made unit first: the mixer's float32 turns are a hair off it, which angleTo's acos would read as a turn.
          const off = THREE.MathUtils.radToDeg(a.copy(bone.quaternion).normalize().angleTo(b.copy(was[i]).normalize()));
          if (off > worst) [worst, where] = [off, `${bone.name} at ${time}`];
        });
      }
      if (LEG_IK.has(e.name)) expect(worst, `${e.name} (an exception: ${LEG_IK.get(e.name)}): worst is ${where}`).toBeGreaterThan(1);
      else expect(worst, `${e.name}: worst is ${where}`).toBeLessThanOrEqual(1); // degrees
    }
  });

  test('every UAL clip leans Bram\'s trunk as it leans UAL\'s, within 1.5° (ruling R30)', () => {
    // Bram's Head−Hips line against UAL's from the same share of its trunk, pelvis to neck (Bram's Hips sits 7% up his,
    // so UAL's line starts 30% of the way up its pelvis bone, below spine_01 at 24%), to its Head: each off its rest
    // (leanApart), in the side view and the front view, at every 5th key and the last. UAL's Head−pelvis line would also
    // swing with the 7% of trunk below Bram's Hips, which his line leaves out: 4.9° apart from his in Hit_Knockback,
    // where the lines over the same span are 1.4° apart.
    const place = (name: string): THREE.Vector3 => ual.scene.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
    const chain = (): THREE.Vector3[] => TRUNK_CHAIN.map((j) => place(UAL_MAP[j]));
    const share = shareAlong(TRUNK_CHAIN.map(restOf), 1);
    poseUal(new THREE.AnimationClip('rest', 0, []), 0); // its rest: the poser puts back every bone it has posed
    const ualChain = chain();
    const ualRest = leans(along(ualChain, share), place(UAL_MAP.Head)), bramRest = leans(restOf('Hips'), restOf('Head'));
    expect(ual.animations.length).toBe(24);
    let worst = 0, where = '', seen = 0;
    for (const clip of ual.animations) {
      const ours = ualClip(clip.name);
      for (const time of everyFifth(ours)) {
        poseUal(clip, time);
        const theirs = leans(along(chain(), share, ualChain), place(UAL_MAP.Head));
        poseBram(ours, time, 'off');
        const off = leanApart(leans(at('Hips'), at('Head')), bramRest, theirs, ualRest);
        if (off === off) seen++;
        if (off > worst) [worst, where] = [off, `${clip.name} at ${time}`];
      }
    }
    expect(seen).toBeGreaterThanOrEqual(300);
    expect(worst, `worst is ${where}`).toBeLessThanOrEqual(1.5); // degrees
  });

  test('in every motion his upper arms keep their places on his Torso, as the source\'s shoulders keep theirs on its chest (rulings R18, R31)', () => {
    // At every 5th key, each UpperArm within 2 cm of its rest place in Torso's frame, but the motions whose source moves
    // its own shoulders further (SHOULDER_PAST). Before R31 the shoulders took their world turns while the Torso took a
    // blend of the spine's, so the arms drifted off it: chop's 4.2 cm, swordSlash's 2.6 cm.
    for (const e of MOTION_LIBRARY) {
      const clip = motion(e.name);
      let worst = 0, where = '';
      for (const time of everyFifth(clip)) {
        poseBram(clip, time, 'off'); // the ground moves Body and turns legs, never the arms on the Torso
        for (const side of ['L', 'R']) {
          const off = offRest(`UpperArm${side}`, 'Torso');
          if (off > worst) [worst, where] = [off, `UpperArm${side} at ${time}`];
        }
      }
      const past = SHOULDER_PAST.get(e.name);
      if (past === undefined) expect(worst, `${e.name}: worst is ${where}`).toBeLessThanOrEqual(0.02); // metres
      else {
        expect(worst, `${e.name} (let past 2 cm): worst is ${where}`).toBeGreaterThan(0.02);
        expect(worst, `${e.name} (let past 2 cm): worst is ${where}`).toBeLessThanOrEqual(past);
      }
    }
  });

  /** A turn's twist about the unit `axis`, in degrees, (-180, 180]: of q = swing·twist, the swing square to the axis. */
  const twistOf = (q: THREE.Quaternion, axis: THREE.Vector3): number =>
    THREE.MathUtils.radToDeg(2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w));
  const wrap = (degrees: number): number => THREE.MathUtils.euclideanModulo(degrees + 180, 360) - 180;
  /**
   * At `time` of a UAL clip, posed on both: Bram's Torso's world turn off its rest (the rest is translation only, so
   * its world turn), and spine_03's off its own (its world turn times its rest's inverse), each made unit.
   */
  const chests = (name: string, time: number): { torso: THREE.Quaternion; chest: THREE.Quaternion } => {
    poseUal(ualSource(name), time);
    const chest = ual.scene.getObjectByName(UAL_MAP.Torso)!.getWorldQuaternion(new THREE.Quaternion())
      .multiply(ualSrc.worldRest.get('Torso')!.clone().invert()).normalize();
    poseBram(ualClip(name), time, 'off');
    return { torso: rig.bones.get('Torso')!.getWorldQuaternion(new THREE.Quaternion()).normalize(), chest };
  };

  test('in UAL\'s chop, Bram\'s Torso twists as spine_03 does, within 2° (ruling R31)', () => {
    // The twist about his Torso's rest axis (Torso to Neck), at every key. Before R31 his Torso took the blend of the
    // spine's twists, 12.6° short of its chest's.
    const axis = restOf('Neck').clone().sub(restOf('Torso')).normalize();
    let worst = 0, where = '', most = 0;
    for (const time of keyTimes(ualClip('TreeChopping_Loop'))) {
      const { torso, chest } = chests('TreeChopping_Loop', time);
      most = Math.max(most, Math.abs(twistOf(chest, axis)));
      const off = Math.abs(wrap(twistOf(torso, axis) - twistOf(chest, axis)));
      if (off > worst) [worst, where] = [off, `${time}`];
    }
    expect(most, 'spine_03\'s own twist, degrees').toBeGreaterThan(40); // it twists: the test has something to see
    expect(worst, `worst at ${where}`).toBeLessThanOrEqual(2); // degrees
  });

  test('in every UAL clip, Bram\'s chest faces as UAL\'s does, within 1° (ruling R31)', () => {
    // The facing: each chest's side axis (x, at either rest) laid on the plane square to Bram's Torso's own axis as it
    // stands, the angle between, at every 5th key. A world twist about the rest axis would not do: for a trunk far off
    // upright it takes in the trunk's heading, and for one upside down (Roll) it has no value. Its twist is the top
    // segment's taken off the blend (rig.ts retargetClip): taken as a world twist, Roll's chest spun 136° in one key.
    const axis = restOf('Neck').clone().sub(restOf('Torso')).normalize();
    const x = new THREE.Vector3(1, 0, 0);
    let worst = 0, where = '';
    for (const clip of ual.animations) {
      for (const time of everyFifth(ualClip(clip.name))) {
        const { torso, chest } = chests(clip.name, time);
        const along = axis.clone().applyQuaternion(torso);
        const ours = x.clone().applyQuaternion(torso).projectOnPlane(along), theirs = x.clone().applyQuaternion(chest).projectOnPlane(along);
        const off = THREE.MathUtils.radToDeg(ours.angleTo(theirs));
        if (off > worst) [worst, where] = [off, `${clip.name} at ${time}`];
      }
    }
    expect(worst, `worst is ${where}`).toBeLessThanOrEqual(1); // degrees
  });

  test('planted, groundBody moves him smoothly: its move of Body changes by 1.5 cm at most from key to key, at 30 keys a second (ruling R32)', () => {
    // Every 'plant' motion, sampled at 30 keys a second; groundBody's whole move of Body, its body pass's and its plant's.
    // Before R32 the hurt motions planted too, and getUp's plant switched to its raise as his fist left the ground:
    // 0 to 6.0 cm in one key (1.033 to 1.067 s), dieForward's 5.4 cm to 0. hurt, the flinch done standing, plants again
    // (ruling R33): 0.22 cm at most (0.133 s).
    const planted = MOTION_LIBRARY.filter((e) => e.ground === 'plant');
    expect(planted.length).toBeGreaterThan(20);
    for (const e of planted) {
      const clip = motion(e.name);
      const n = Math.round(clip.duration * 30);
      let last = NaN, worst = 0, where = '';
      for (let k = 0; k <= n; k++) {
        const time = Math.min(clip.duration, k / 30);
        poseBram(clip, time, 'off');
        const was = at('Body').y;
        groundBody(rig, 'plant');
        rig.root.updateMatrixWorld(true);
        const move = at('Body').y - was;
        if (k > 0 && Math.abs(move - last) > worst) [worst, where] = [Math.abs(move - last), `${time.toFixed(3)} s`];
        last = move;
      }
      if (PLANT_JUMPS.has(e.name)) expect(worst, `${e.name} (an exception: ${PLANT_JUMPS.get(e.name)}): worst at ${where}`).toBeGreaterThan(0.015);
      else expect(worst, `${e.name}: worst at ${where}`).toBeLessThanOrEqual(0.015); // metres
    }
  });

  test('the motions fit the kit\'s motion budget: under 3 MB of JSON, gzipped', () => {
    const json = JSON.stringify([...motions.values()].map((clip) => THREE.AnimationClip.toJSON(clip)));
    expect(gzipSync(json).length).toBeLessThan(3_000_000);
  });
});
