import * as THREE from 'three';
import type { HumanUniforms } from './lookB';
import type { LifeOut } from './pure/life';
import type { HumanRig } from './rig';

// Life on a body: lifeStep's numbers (pure/life.ts) put on its bones and its face's holders. A frame is the mixer
// update, applyHip, then applyLife, then groundBody (rig.ts applyHip, ruling R24): the sway turns the body, which moves
// the feet, so the ground pass comes last. Per person per frame: it makes nothing but, once per rig, its memory.

/** Breath: the Torso's scale per unit of breath (the chest fills; the head and the arms keep their size). */
const BREATH_SCALE = 0.012;
/** Breath: each shoulder's lift per unit of breath, a turn about the chest's forward that raises its outer end (rad). */
const SHOULDER_LIFT = 0.03;
/** Sway: the body's turn about the ground under it per unit of sway (rad), its pelvis 1.5 cm aside at the most. */
const SWAY_TURN = 0.015;
/** Sway: the share of that turn the hips turn back, so the upper body shifts aside nearly upright. */
const HIPS_BACK = 0.75;

/**
 * Each turned joint's slot in a rig's memory (eight numbers): its clean turn this frame, then the turn life gave it.
 * Three's mixer writes a value only when it differs from its last update's (PropertyMixer.apply), so a joint a clip
 * holds still (cheer's Hips, sit's Body), or any joint on an update of no time, keeps what life wrote last frame; turned
 * again, it would turn twice. A joint that still holds what life wrote gets its clean turn back first (turnBone).
 */
const BONE = 0, HIPS = 8, SHOULDER_L = 16, SHOULDER_R = 24, NECK = 32, HEAD = 40, SLOTS = 48;

/** A rig's bones as life turns them, and its memory: made once per rig, on its first frame of life. */
interface LifeRig {
  readonly memory: Float64Array;
  readonly bone: THREE.Bone; readonly body: THREE.Bone; readonly hips: THREE.Bone; readonly abdomen: THREE.Bone;
  readonly torso: THREE.Bone; readonly neck: THREE.Bone; readonly head: THREE.Bone;
  readonly shoulderL: THREE.Bone; readonly shoulderR: THREE.Bone;
}

const RIGS = new WeakMap<HumanRig, LifeRig>();

function lifeRig(rig: HumanRig): LifeRig {
  let l = RIGS.get(rig);
  if (l === undefined) {
    const bone = (name: string): THREE.Bone => {
      const b = rig.bones.get(name);
      if (!b) throw new Error(`applyLife: no bone ${name}`);
      return b;
    };
    l = {
      memory: new Float64Array(SLOTS).fill(Number.NaN), // NaN: nothing written yet, so every joint reads as fresh
      bone: bone('Bone'), body: bone('Body'), hips: bone('Hips'), abdomen: bone('Abdomen'), torso: bone('Torso'),
      neck: bone('Neck'), head: bone('Head'), shoulderL: bone('ShoulderL'), shoulderR: bone('ShoulderR'),
    };
    RIGS.set(rig, l);
  }
  return l;
}

// Scratch, made once.
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const _up = new THREE.Quaternion(), _turn = new THREE.Quaternion(), _pitch = new THREE.Quaternion();
const _local = new THREE.Quaternion(), _q = new THREE.Quaternion();

/**
 * Turns `b` by `turn`, a turn in its parent's frame (premultiplied), from its clean turn: the mixer's this frame, or,
 * if it still holds what life wrote it last frame (the mixer left it alone), the clean turn kept then. Memory slot `at`
 * keeps both. One write to the bone.
 */
function turnBone(b: THREE.Bone, turn: THREE.Quaternion, memory: Float64Array, at: number): void {
  const q = b.quaternion;
  if (q.x !== memory[at + 4] || q.y !== memory[at + 5] || q.z !== memory[at + 6] || q.w !== memory[at + 7]) {
    memory[at] = q.x; memory[at + 1] = q.y; memory[at + 2] = q.z; memory[at + 3] = q.w; // fresh from the mixer
  }
  _q.set(memory[at], memory[at + 1], memory[at + 2], memory[at + 3]).premultiply(turn);
  q.copy(_q);
  memory[at + 4] = q.x; memory[at + 5] = q.y; memory[at + 6] = q.z; memory[at + 7] = q.w;
}

/** `turn`, a turn in the root's frame, as one in the frame whose turn in the root's is `up`: up⁻¹·turn·up, in _local. */
function inFrame(turn: THREE.Quaternion, up: THREE.Quaternion): THREE.Quaternion {
  return _local.copy(up).invert().multiply(turn).multiply(up);
}

/** A look's turn in the root's frame, into _turn: `yaw` about its up after `pitch` about its side (+ pitch looks up). */
function lookTurn(yaw: number, pitch: number): THREE.Quaternion {
  return _turn.setFromAxisAngle(Y, yaw).multiply(_pitch.setFromAxisAngle(X, -pitch));
}

/**
 * Puts one frame's life (lifeStep's `out`) on a body: run it after the mixer update and applyHip, and before groundBody
 * (ruling R24).
 *
 *   - Breath fills the chest: the Torso scales by 1 + 0.012·breath, and its children (the neck and the shoulders) by
 *     the inverse, so they move with the chest but the head and the arms keep their size; each shoulder turns about the
 *     chest's forward by SHOULDER_LIFT·breath, so its outer end lifts.
 *   - Sway shifts the weight: the whole body turns about the ground under it, by SWAY_TURN·sway about the root's
 *     forward, through Bone, the root joint, which stands on the ground under the pelvis. So the pelvis shifts aside
 *     and the feet stay where they stand (turning Body, the pelvis, about itself would swing them aside); the Hips turn
 *     HIPS_BACK of it back, so the upper body shifts nearly upright. One foot sinks a little and the other lifts:
 *     groundBody, after, sets them on the ground.
 *   - The look turns the Neck and then the Head by their shares (neckYaw, neckPitch; headYaw, headPitch) in the root's
 *     frame, that is in the world relative to the body's facing: yaw about the root's up after pitch about its side,
 *     premultiplied on what the clip gives them, however the torso below them bends.
 *   - The face: u.gaze is (eyeYaw, eyePitch) and u.blink the blink; u.jaw is left to the talk.
 *
 * Each joint it turns is turned from the clip's turn for this frame, even on a frame the mixer leaves it alone (SLOTS),
 * so life is put on once, never on top of last frame's. The scales it sets outright. Allocates nothing but, on a rig's
 * first frame, that rig's memory.
 */
export function applyLife(rig: HumanRig, out: LifeOut, u: HumanUniforms): void {
  const l = lifeRig(rig), memory = l.memory;

  // Sway: Bone turned about the root's forward (in its parent's frame), then the Hips back about it (in Body's).
  const sway = SWAY_TURN * out.sway;
  _up.identity();
  for (let o: THREE.Object3D | null = l.bone.parent; o !== null && o !== rig.root; o = o.parent) _up.premultiply(o.quaternion);
  turnBone(l.bone, inFrame(_turn.setFromAxisAngle(Z, sway), _up), memory, BONE);
  _up.multiply(l.bone.quaternion).multiply(l.body.quaternion); // Body's turn in the root's frame
  turnBone(l.hips, inFrame(_turn.setFromAxisAngle(Z, -HIPS_BACK * sway), _up), memory, HIPS);
  _up.multiply(l.hips.quaternion).multiply(l.abdomen.quaternion).multiply(l.torso.quaternion); // the Torso's

  // Breath: the chest's scale, its children's undone, and the shoulders' lift in the chest's own frame.
  const swell = 1 + BREATH_SCALE * out.breath;
  l.torso.scale.setScalar(swell);
  l.neck.scale.setScalar(1 / swell);
  l.shoulderL.scale.setScalar(1 / swell);
  l.shoulderR.scale.setScalar(1 / swell);
  const lift = SHOULDER_LIFT * out.breath;
  turnBone(l.shoulderL, _turn.setFromAxisAngle(Z, lift), memory, SHOULDER_L); // the left shoulder reaches to +x
  turnBone(l.shoulderR, _turn.setFromAxisAngle(Z, -lift), memory, SHOULDER_R);

  // The look: the neck's share in the Torso's frame, then the head's in the neck's as now turned.
  turnBone(l.neck, inFrame(lookTurn(out.neckYaw, out.neckPitch), _up), memory, NECK);
  _up.multiply(l.neck.quaternion);
  turnBone(l.head, inFrame(lookTurn(out.headYaw, out.headPitch), _up), memory, HEAD);

  u.gaze.value.set(out.eyeYaw, out.eyePitch);
  u.blink.value = out.blink;
}
