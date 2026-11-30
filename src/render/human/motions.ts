import * as THREE from 'three';
import { codeClip, type CodeClipName } from '../clips';
import { PACK_MAP, retargetClip, sourceRig, type HumanRig, type JointMap, type PlantMode } from './rig';

// The motion library: every motion a person of ours can make, each retargeted once (rig.ts) so that one clip fits every
// body. A motion's clip comes from one of three sources:
//   - pack: the old pack's clips (public/characters/anims.glb), on its rig;
//   - code: built in code (render/clips) over the pack's Walk and Idle, on its rig, as the game's code clips always were;
//   - ual: Quaternius' Universal Animation Library 1 and 2 (CC0, the free Standard downloads), packed into
//     public/humans/motions/ual.glb by scripts/pack-motions.mjs.
// Where the pack and the library both have a motion, the library's is taken: its mannequin is built as a real body is,
// as ours are (an ankle 10 cm up, a hip height of half its height), so its clips sit on Bram with little for groundBody
// to mend. Measured on Bram, the worst ground mend a clip needs: the library's Walk_Loop 0.4 cm below the ground and
// 0.8 cm above it, the pack's Walk 8.9 cm below and 4.8 cm above; its Idle_Loop 1.2 cm below, the pack's Idle 2.3 cm
// above. The pack's is kept where the library's is another motion (noted at each), and where only it has one: 10 of
// its 17 clips.
//
// Left out, since only the library's paid parts have them (ruling R11, "no payment for now"): strafeL, strafeR, crawl
// and hoe.

/** What kind of motion it is: done standing in place, moving about, working, or hurt. */
export type MotionKind = 'stand' | 'move' | 'work' | 'hurt';

/** How a motion's frames are grounded (Motion.ground): groundBody's plant (rig.ts PlantMode), or 'off'. */
export type GroundMode = PlantMode | 'off';

/** One motion: its name, where its clip comes from and which clip, whether it repeats, its kind, and its ground mode. */
interface Motion<From extends 'pack' | 'code' | 'ual', Clip extends string> {
  readonly name: string;
  readonly from: From;
  /** The clip's name in its source: a clip of anims.glb or ual.glb, or a code clip's name (render/clips). */
  readonly clip: Clip;
  /** Whether it ends where it starts and repeats while it lasts; if not, it is played once and held on its last key. */
  readonly loop: boolean;
  readonly kind: MotionKind;
  /**
   * How a frame grounds the body after applyHip (rulings R16, R17, R21, R29 and R32; rig.ts groundBody and PlantMode):
   *   - 'plant': groundBody(rig, 'plant'), which also plants the body: one standing clear of the ground is raised or
   *     lowered (6 cm at most) until its lower foot meets it, so its legs keep the clip's bend (ruling R29), and one
   *     near the ground whose feet both float is lowered onto it. Every stand, move and work motion whose feet stay on
   *     the ground, and hurt, the flinch done standing (ruling R33).
   *   - 'settle': groundBody(rig, 'settle'), the plant before R29: a body whose feet both float is lowered onto them, 6
   *     cm at most, and nothing is raised; a foot under the ground is the IK's. Every other hurt motion (ruling R32):
   *     they fall to the ground and rise from it, and as a hand or a knee leaves it the body's room jumps, where 'plant'
   *     would switch to its raise in one key.
   *   - 'lift': groundBody(rig, 'lift'), which keeps the body and the feet out of the ground but lowers nothing, for the
   *     motions whose feet leave it, which must stay up: jump, roll, climb, and the flights of jog, sprint and carryRun.
   *   - 'off': no groundBody at all, for a body the game places in the air: fall, whose legs hang below it.
   */
  readonly ground: GroundMode;
}

type LibraryEntry = Motion<'pack' | 'ual', string> | Motion<'code', CodeClipName>;

export const MOTION_LIBRARY = [
  // Stand.
  { name: 'idle', from: 'ual', clip: 'Idle_Loop', loop: true, kind: 'stand', ground: 'plant' },
  { name: 'lookAround', from: 'code', clip: 'lookAround', loop: true, kind: 'stand', ground: 'plant' },
  // The library's talk (gestures and weight shifts on its own idle), not the code clip's nods over the pack's Idle.
  { name: 'talk', from: 'ual', clip: 'Idle_Talking_Loop', loop: true, kind: 'stand', ground: 'plant' },
  { name: 'wave', from: 'code', clip: 'wave', loop: true, kind: 'stand', ground: 'plant' },
  { name: 'point', from: 'code', clip: 'point', loop: true, kind: 'stand', ground: 'plant' },
  { name: 'cheer', from: 'pack', clip: 'Victory', loop: true, kind: 'stand', ground: 'plant' },
  { name: 'defeat', from: 'pack', clip: 'Defeat', loop: true, kind: 'stand', ground: 'plant' },
  // The library's three sitting clips, one sit: down (ending in its sit), sat, up (ending in its idle). The seat on
  // Bram is 0.480 m, a chair's height (0.456 m before ruling R29 stood him on his feet rather than bending his knees).
  { name: 'sitDown', from: 'ual', clip: 'Sitting_Enter', loop: false, kind: 'stand', ground: 'plant' },
  { name: 'sit', from: 'ual', clip: 'Sitting_Idle_Loop', loop: true, kind: 'stand', ground: 'plant' },
  { name: 'standUp', from: 'ual', clip: 'Sitting_Exit', loop: false, kind: 'stand', ground: 'plant' },
  // The pack's three fighting clips, which no listed motion takes, so that every pack clip the library doesn't
  // supersede stays at hand: the library uses 10 of the pack's 17 clips (Idle, Walk, Run, Walk_Carry, Roll, SitDown and
  // StandUp give way to the library's).
  { name: 'punch', from: 'pack', clip: 'Punch', loop: false, kind: 'stand', ground: 'plant' },
  { name: 'swordSlash', from: 'pack', clip: 'SwordSlash', loop: false, kind: 'stand', ground: 'plant' },
  { name: 'shoot', from: 'pack', clip: 'Shoot_OneHanded', loop: false, kind: 'stand', ground: 'plant' },

  // Move.
  { name: 'walk', from: 'ual', clip: 'Walk_Loop', loop: true, kind: 'move', ground: 'plant' },
  // Walk played backwards: built over the library's own walk (OVER_LIBRARY), whichever source that is.
  { name: 'walkBack', from: 'code', clip: 'walkBack', loop: true, kind: 'move', ground: 'plant' },
  { name: 'jog', from: 'ual', clip: 'Jog_Fwd_Loop', loop: true, kind: 'move', ground: 'lift' },
  { name: 'sprint', from: 'ual', clip: 'Sprint_Loop', loop: true, kind: 'move', ground: 'lift' },
  { name: 'crouchIdle', from: 'ual', clip: 'Crouch_Idle_Loop', loop: true, kind: 'move', ground: 'plant' },
  // The library's crouched walk, not the code clip's Walk bent by IK: the code clip's feet sink 13 cm on Bram.
  { name: 'crouchWalk', from: 'ual', clip: 'Crouch_Fwd_Loop', loop: true, kind: 'move', ground: 'plant' },
  // The pack's: the library's jumps without root motion leave the pelvis at standing height.
  { name: 'jump', from: 'pack', clip: 'Jump', loop: false, kind: 'move', ground: 'lift' },
  { name: 'roll', from: 'ual', clip: 'Roll', loop: false, kind: 'move', ground: 'lift' },
  { name: 'climb', from: 'ual', clip: 'ClimbUp_1m', loop: false, kind: 'move', ground: 'lift' },
  // The library's jump, held in the air.
  { name: 'fall', from: 'ual', clip: 'Jump_Loop', loop: true, kind: 'move', ground: 'off' },

  // Work.
  // The library's axe swung at a trunk, not the code clip's overhead chop.
  { name: 'chop', from: 'ual', clip: 'TreeChopping_Loop', loop: true, kind: 'work', ground: 'plant' },
  { name: 'dig', from: 'code', clip: 'dig', loop: true, kind: 'work', ground: 'plant' },
  { name: 'plant', from: 'ual', clip: 'Farm_PlantSeed', loop: true, kind: 'work', ground: 'plant' },
  { name: 'harvest', from: 'ual', clip: 'Farm_Harvest', loop: true, kind: 'work', ground: 'plant' },
  { name: 'water', from: 'ual', clip: 'Farm_Watering', loop: true, kind: 'work', ground: 'plant' },
  // The pack's: it reaches down to 0.65 m on Bram, the library's PickUp_Table only to a table's 0.84.
  { name: 'pickUp', from: 'pack', clip: 'PickUp', loop: true, kind: 'work', ground: 'plant' },
  { name: 'carry', from: 'ual', clip: 'Walk_Carry_Loop', loop: true, kind: 'work', ground: 'plant' },
  { name: 'carryRun', from: 'pack', clip: 'Run_Carry', loop: true, kind: 'work', ground: 'lift' },
  { name: 'push', from: 'ual', clip: 'Push_Loop', loop: true, kind: 'work', ground: 'plant' },
  { name: 'drink', from: 'ual', clip: 'Consume', loop: true, kind: 'work', ground: 'plant' },

  // Hurt.
  // The pack's: a whole flinch, from standing back to standing; the library's Hit_Chest starts at the flinch's height.
  // Planted, as idle is (ruling R33): it stands throughout, and its plant moves smoothly (0.22 cm a key at most).
  { name: 'hurt', from: 'pack', clip: 'RecieveHit', loop: false, kind: 'hurt', ground: 'plant' },
  // The one fall forward, face down; the library's falls are both backwards.
  { name: 'dieForward', from: 'pack', clip: 'Death', loop: false, kind: 'hurt', ground: 'settle' },
  { name: 'dieBack', from: 'ual', clip: 'Death01', loop: false, kind: 'hurt', ground: 'settle' },
  // Knocked down onto the back and held there: the pose getUp starts from.
  { name: 'lie', from: 'ual', clip: 'Hit_Knockback', loop: false, kind: 'hurt', ground: 'settle' },
  { name: 'getUp', from: 'ual', clip: 'LayToIdle', loop: false, kind: 'hurt', ground: 'settle' },
] as const satisfies readonly LibraryEntry[];

/** A motion of the library, by name. */
export type HumanMotion = (typeof MOTION_LIBRARY)[number]['name'];

/**
 * Our joints to the library's bones (its UE-style mannequin, the same in both packs): each of ours to the bone in the
 * same place in its chain. Hips is spine_01, the foot of the spine as ours is: the library never turns it off the
 * pelvis (0.00 degrees in every clip of both packs), so Hips moves with Body, as it would mapped to the pelvis, and the
 * spine's bend is in Abdomen and Torso. The fingers, the toes (ball) and the knee poles map to nothing.
 */
export const UAL_MAP: JointMap = Object.freeze({
  Bone: 'root', Body: 'pelvis', Hips: 'spine_01', Abdomen: 'spine_02', Torso: 'spine_03', Neck: 'neck_01', Head: 'Head',
  ShoulderL: 'clavicle_l', UpperArmL: 'upperarm_l', LowerArmL: 'lowerarm_l', FistL: 'hand_l',
  ShoulderR: 'clavicle_r', UpperArmR: 'upperarm_r', LowerArmR: 'lowerarm_r', FistR: 'hand_r',
  UpperLegL: 'thigh_l', LowerLegL: 'calf_l', FootL: 'foot_l',
  UpperLegR: 'thigh_r', LowerLegR: 'calf_r', FootR: 'foot_r',
});

/**
 * The code clips built over the library's own walk and idle, already retargeted, rather than the pack's: those that read
 * no bone's axes (render/clips), so fit any rig, and should match the walk they play backwards.
 */
const OVER_LIBRARY: ReadonlySet<CodeClipName> = new Set<CodeClipName>(['walkBack']);

/** A clip of a source by name: loudly missing, never skipped. */
function find(clips: readonly THREE.AnimationClip[], name: string, where: string): THREE.AnimationClip {
  const clip = clips.find((c) => c.name === name);
  if (!clip) throw new Error(`humanMotions: ${where} has no clip ${name}`);
  return clip;
}

/**
 * Every motion of the library, retargeted for every body of ours, by name, in the library's order, each clip named for
 * its motion. `pack` is anims.glb's clips and `packRoot` a loaded pack body (Casual_Male's scene), whose bind is every
 * body's rest (rig.ts); `ual` is ual.glb, loaded; `body` a body of ours, normalised, whose trunk the trunk joints
 * are fitted to (rig.ts sourceRig, rulings R30 and R31). Each source rig is built once and each clip retargeted once; a
 * code clip is built over the pack's Walk and Idle, or (OVER_LIBRARY) the library's own walk and idle, retargeted.
 * Throws on a clip a source lacks.
 */
export function humanMotions(
  pack: readonly THREE.AnimationClip[],
  packRoot: THREE.Object3D,
  ual: { root: THREE.Object3D; clips: readonly THREE.AnimationClip[] },
  body: HumanRig,
): Map<string, THREE.AnimationClip> {
  const packSrc = sourceRig(packRoot, PACK_MAP, packRoot, body);
  const ualSrc = sourceRig(ual.root, UAL_MAP, packRoot, body);
  const packRig = { walk: find(pack, 'Walk', 'the pack'), idle: find(pack, 'Idle', 'the pack') };
  const named = (clip: THREE.AnimationClip, name: string): THREE.AnimationClip => new THREE.AnimationClip(name, clip.duration, clip.tracks);

  const made = new Map<string, THREE.AnimationClip>();
  for (const e of MOTION_LIBRARY) {
    if (e.from === 'code' && OVER_LIBRARY.has(e.clip)) continue; // after the rest: it needs the library's walk
    const clip = e.from === 'pack' ? retargetClip(find(pack, e.clip, 'the pack'), packSrc, PACK_MAP)
      : e.from === 'ual' ? retargetClip(find(ual.clips, e.clip, 'the Universal Animation Library'), ualSrc, UAL_MAP)
        : retargetClip(codeClip(e.clip, packRig), packSrc, PACK_MAP);
    made.set(e.name, named(clip, e.name));
  }
  const ours = { walk: made.get('walk'), idle: made.get('idle') };
  for (const e of MOTION_LIBRARY) {
    if (e.from !== 'code' || !OVER_LIBRARY.has(e.clip)) continue;
    if (!ours.walk || !ours.idle) throw new Error(`humanMotions: ${e.name} needs the library's walk and idle`);
    made.set(e.name, named(codeClip(e.clip, { walk: ours.walk, idle: ours.idle }), e.name));
  }
  return new Map(MOTION_LIBRARY.map((e) => [e.name, made.get(e.name)!]));
}
