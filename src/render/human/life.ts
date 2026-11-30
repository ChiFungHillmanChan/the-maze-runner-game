import * as THREE from 'three';
import type { HumanUniforms } from './lookB';
import type { LifeOut } from './pure/life';
import type { HumanRig } from './rig';

// Life on a body: lifeStep's numbers (pure/life.ts) put on its bones and its face's holders. A frame is restorePose,
// the mixer update, savePose, applyHip, then applyLife, then groundBody (rig.ts applyHip, rulings R24 and R26): the
// sway turns the body, which moves the feet, so the ground pass comes last. Per person per frame: it makes nothing.

/** Breath: the Torso's scale per unit of breath (the chest fills; the head and the arms keep their size). */
const BREATH_SCALE = 0.012;
/** Breath: each shoulder's lift per unit of breath, a turn about the chest's forward that raises its outer end (rad). */
const SHOULDER_LIFT = 0.03;
/** Sway: the body's turn about the ground under it per unit of sway (rad), its pelvis 1.5 cm aside at the most. */
const SWAY_TURN = 0.015;
/** Sway: the share of that turn the hips turn back, so the upper body shifts aside nearly upright. */
const HIPS_BACK = 0.75;

// Scratch, made once.
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const _up = new THREE.Quaternion(), _turn = new THREE.Quaternion(), _pitch = new THREE.Quaternion();
const _local = new THREE.Quaternion();

/** `turn`, a turn in the root's frame, as one in the frame whose turn in the root's is `up`: up⁻¹·turn·up, in _local. */
function inFrame(turn: THREE.Quaternion, up: THREE.Quaternion): THREE.Quaternion {
  return _local.copy(up).invert().multiply(turn).multiply(up);
}

/** A look's turn in the root's frame, into _turn: `yaw` about its up after `pitch` about its side (+ pitch looks up). */
function lookTurn(yaw: number, pitch: number): THREE.Quaternion {
  return _turn.setFromAxisAngle(Y, yaw).multiply(_pitch.setFromAxisAngle(X, -pitch));
}

/**
 * Puts one frame's life (lifeStep's `out`) on a body: run it after savePose and applyHip, and before groundBody
 * (rulings R24 and R26).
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
 * Its turns go on top of what the bones hold, so they must hold this frame's clean pose: the frame order's restorePose
 * and savePose see to it even when the mixer writes nothing (ruling R26). The scales it sets outright. Allocates nothing.
 */
export function applyLife(rig: HumanRig, out: LifeOut, u: HumanUniforms): void {
  const b = rig.bones;
  const bone = b.get('Bone')!, body = b.get('Body')!, hips = b.get('Hips')!, abdomen = b.get('Abdomen')!;
  const torso = b.get('Torso')!, neck = b.get('Neck')!, head = b.get('Head')!;
  const shoulderL = b.get('ShoulderL')!, shoulderR = b.get('ShoulderR')!;

  // Sway: Bone turned about the root's forward (in its parent's frame), then the Hips back about it (in Body's).
  const sway = SWAY_TURN * out.sway;
  _up.identity();
  for (let o: THREE.Object3D | null = bone.parent; o !== null && o !== rig.root; o = o.parent) _up.premultiply(o.quaternion);
  bone.quaternion.premultiply(inFrame(_turn.setFromAxisAngle(Z, sway), _up));
  _up.multiply(bone.quaternion).multiply(body.quaternion); // Body's turn in the root's frame
  hips.quaternion.premultiply(inFrame(_turn.setFromAxisAngle(Z, -HIPS_BACK * sway), _up));
  _up.multiply(hips.quaternion).multiply(abdomen.quaternion).multiply(torso.quaternion); // the Torso's

  // Breath: the chest's scale, its children's undone, and the shoulders' lift in the chest's own frame.
  const swell = 1 + BREATH_SCALE * out.breath;
  torso.scale.setScalar(swell);
  neck.scale.setScalar(1 / swell);
  shoulderL.scale.setScalar(1 / swell);
  shoulderR.scale.setScalar(1 / swell);
  const lift = SHOULDER_LIFT * out.breath;
  shoulderL.quaternion.premultiply(_turn.setFromAxisAngle(Z, lift)); // the left shoulder reaches to +x
  shoulderR.quaternion.premultiply(_turn.setFromAxisAngle(Z, -lift));

  // The look: the neck's share in the Torso's frame, then the head's in the neck's as now turned.
  neck.quaternion.premultiply(inFrame(lookTurn(out.neckYaw, out.neckPitch), _up));
  _up.multiply(neck.quaternion);
  head.quaternion.premultiply(inFrame(lookTurn(out.headYaw, out.headPitch), _up));

  u.gaze.value.set(out.eyeYaw, out.eyePitch);
  u.blink.value = out.blink;
}
