import * as THREE from 'three';
import { CONFIG } from '../config';
import { FOOT_DOWN, phaseOf } from './footfall';

// The two Casual rigs have the same local dimensions and differ in root scale. Their feet
// are targets beside Body, not children of the shins (the same rig clips.ts bends to crouch).
const FLAT = new THREE.Quaternion(0, 0.703, 0.711, 0).normalize();
const PITCH = new THREE.Vector3(1, 0, 0);
const ROLL = new THREE.Vector3(0, 0, 1);
const SOLE = 0.044; // Foot origin with the skinned soles on the floor, in rig units.

function ease(x: number, start: number, end: number): number {
  const t = THREE.MathUtils.clamp((x - start) / (end - start), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Past the normal jog, lengthen the stride. At full speed a cycle takes 460 ms (4.34 steps/s). */
export function runRate(speed: number, walkRate: number): number {
  return walkRate + (1.9 - walkRate) * THREE.MathUtils.clamp(
    (speed - CONFIG.PLAYER.walk) / (CONFIG.PLAYER.sprint - CONFIG.PLAYER.walk), 0, 1,
  );
}

// Three can leave unchanged tracks unwritten (notably a paused frame). Always restore the
// exact sampled transforms before the mixer steps, so this pass never builds on its own pose.
class Joint {
  readonly position = new THREE.Vector3();
  readonly rotation = new THREE.Quaternion();
  private readonly rest = new THREE.Quaternion();
  private readonly target = new THREE.Quaternion();
  private readonly turn = new THREE.Quaternion();

  constructor(readonly bone: THREE.Object3D, idle: THREE.AnimationClip) {
    const track = idle.tracks.find((t) => t.name === bone.name + '.quaternion');
    if (track) this.rest.fromArray(track.values);
    else this.rest.copy(bone.quaternion);
  }

  pose(weight: number, angle: number, axis = PITCH, out = 0, side = ROLL): void {
    this.target.copy(this.rest).multiply(this.turn.setFromAxisAngle(axis, angle));
    if (out !== 0) this.target.multiply(this.turn.setFromAxisAngle(side, out));
    this.bone.quaternion.slerp(this.target, weight);
  }

  lean(pitch: number, bank: number): void {
    this.bone.quaternion.multiply(this.turn.setFromAxisAngle(PITCH, pitch));
    this.bone.quaternion.multiply(this.turn.setFromAxisAngle(ROLL, bank));
  }

  save(): void {
    this.position.copy(this.bone.position);
    this.rotation.copy(this.bone.quaternion);
  }

  restore(): void {
    this.bone.position.copy(this.position);
    this.bone.quaternion.copy(this.rotation);
  }
}

class Arm {
  // Local axes from the kit's work gestures (clips.ts), mirrored for the two shoulders.
  private readonly forward: THREE.Vector3;
  private readonly out: THREE.Vector3;
  private readonly bend: THREE.Vector3;

  constructor(left: boolean, private readonly upper: Joint, private readonly lower: Joint) {
    this.forward = new THREE.Vector3(1, 0, left ? -1.7 : 1.42).normalize();
    this.out = new THREE.Vector3(1, 0, left ? 0.605 : -0.62).normalize();
    this.bend = new THREE.Vector3(1, 0, left ? -0.625 : 0.59).normalize();
  }

  jump(lead: boolean, lift: number, tuck: number, impact: number, weight: number): void {
    // Opposite arm drives the lifted knee. Both open for balance on the descent.
    const swing = (lead ? -0.78 : 0.65) * lift + (lead ? -1.15 : 0.85) * tuck + 0.22 - 0.32 * impact;
    this.upper.pose(weight, swing, this.forward, 0.45 - 0.33 * lift - 0.24 * tuck, this.out);
    this.lower.pose(weight, 0.45 + (lead ? 0.15 : 0.65) * (lift + tuck) + 0.35 * impact, this.bend);
  }
}

class Leg {
  private readonly hip = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly knee = new THREE.Vector3();
  private readonly pole = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly thigh = new THREE.Quaternion();
  private readonly shin = new THREE.Quaternion();
  private readonly swing = new THREE.Quaternion();
  private readonly ankle = new THREE.Vector3();

  constructor(
    private readonly pelvis: THREE.Object3D, private readonly upper: THREE.Object3D,
    private readonly lower: THREE.Object3D, readonly foot: THREE.Object3D,
  ) {
    // Locate the ankle in the shin's bind frame once, before any action plays.
    const thigh = this.thigh.copy(pelvis.quaternion).multiply(upper.quaternion);
    this.hip.copy(upper.position).applyQuaternion(pelvis.quaternion).add(pelvis.position);
    this.knee.copy(lower.position).applyQuaternion(thigh).add(this.hip);
    this.ankle.copy(foot.position).sub(this.knee).applyQuaternion(thigh.multiply(lower.quaternion).invert());
  }

  /** The first part of each cycle is a flat plant. Roll the heel up, fold under the hip,
   * reach forward then sweep back into the next plant with the same speed on both sides. */
  run(phase: number, distance: number, weight: number): void {
    const contact = Math.min(0.225, 0.94 / distance);
    const p = phase < 0 ? phase + 1 : phase;
    const lift = ease(p, contact, 0.43);
    const swing = ease(p, 0.4, 0.89);
    const reach = ease(p, 0.86, 1);
    const stroke = distance * contact;
    const z = p < contact ? stroke * 0.42 - distance * p
      : -stroke * 0.58 - distance * (p - contact) * (1 - ease(p, contact, 0.34))
        + stroke * swing + distance * (1 - p) * ease(p, 0.76, 1);
    const y = SOLE + lift * (0.53 - 0.25 * ease(p, 0.46, 0.76)) * (1 - ease(p, 0.78, 1));
    const pitch = 1.2 * lift * (1 - ease(p, 0.45, 0.74)) - 0.2 * swing * (1 - reach);
    this.place(y, z, pitch, weight);
  }

  jump(lead: boolean, lift: number, tuck: number, weight: number): void {
    const height = lead ? 0.33 * lift + 0.52 * tuck : 0.07 * lift + 0.34 * tuck;
    const reach = lead ? 0.09 + 0.16 * lift + 0.27 * tuck : -0.14 - 0.21 * lift - 0.65 * tuck;
    const pitch = lead ? 0.24 * (lift + tuck) : 0.65 * lift + 0.96 * tuck;
    this.place(SOLE + height, reach, pitch, weight);
  }

  brake(weight: number): void {
    this.place(SOLE, this.foot.position.z * 0.25, 0, weight);
  }

  private place(y: number, z: number, pitch: number, weight: number): void {
    const pos = this.foot.position;
    pos.z += (z - pos.z) * weight;
    pos.y += (y - pos.y) * weight;
    this.foot.quaternion.slerp(this.swing.setFromAxisAngle(PITCH, pitch).multiply(FLAT), weight);
  }

  /** Two rigid bones meet at the knee, on the forward side of the hip–ankle line.
   * Preserve the clip's twist while turning the thigh and shin onto those two lines. */
  solve(): void {
    const { pelvis, upper, lower, foot, hip, knee, direction, pole, thigh, shin, swing, from, to } = this;
    hip.copy(upper.position).applyQuaternion(pelvis.quaternion).add(pelvis.position);
    const a = lower.position.length(), b = this.ankle.length();
    const d = THREE.MathUtils.clamp(direction.copy(foot.position).sub(hip).length(), Math.abs(a - b) + 0.001, a + b - 0.001);
    direction.normalize();
    foot.position.copy(hip).addScaledVector(direction, d);
    pole.set(0, 0, 1).addScaledVector(direction, -direction.z).normalize();
    const along = (a * a - b * b + d * d) / (2 * d);
    knee.copy(hip).addScaledVector(direction, along).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)));

    thigh.copy(pelvis.quaternion).multiply(upper.quaternion);
    from.copy(lower.position).normalize().applyQuaternion(thigh);
    to.copy(knee).sub(hip).normalize();
    thigh.premultiply(swing.setFromUnitVectors(from, to));
    shin.copy(thigh).multiply(lower.quaternion);
    from.copy(this.ankle).normalize().applyQuaternion(shin);
    to.copy(foot.position).sub(knee).normalize();
    shin.premultiply(swing.setFromUnitVectors(from, to));
    upper.quaternion.copy(pelvis.quaternion).invert().multiply(thigh);
    lower.quaternion.copy(thigh).invert().multiply(shin);
  }
}

export class PlayerPose {
  private applied = false;
  private airborne = false;
  private leadLeft = true;
  private lastYaw = NaN;
  private momentum = 0;
  private drive = 0;
  private bank = 0;
  private sprint = 0;
  private readonly pelvis: THREE.Object3D;
  private readonly left: Leg;
  private readonly right: Leg;
  private readonly leftArm: Arm;
  private readonly rightArm: Arm;
  private readonly spine: Joint;
  private readonly torso: Joint;
  private readonly head: Joint;
  private readonly joints: Joint[] = [];
  private readonly metres: number;

  static build(root: THREE.Object3D, idle: THREE.AnimationClip): PlayerPose | null {
    for (const name of ['Body', 'Abdomen', 'Torso', 'Head']) if (!root.getObjectByName(name)) return null;
    for (const part of ['UpperLeg', 'LowerLeg', 'Foot', 'UpperArm', 'LowerArm']) {
      if (!root.getObjectByName(part + 'L') || !root.getObjectByName(part + 'R')) return null;
    }
    return new PlayerPose(root, idle);
  }

  private constructor(root: THREE.Object3D, idle: THREE.AnimationClip) {
    const joint = (name: string): Joint => {
      const j = new Joint(root.getObjectByName(name)!, idle);
      this.joints.push(j);
      return j;
    };
    this.metres = root.scale.x;
    this.pelvis = joint('Body').bone;
    this.spine = joint('Abdomen');
    this.torso = joint('Torso');
    this.head = joint('Head');
    const leg = (side: string) => new Leg(this.pelvis,
      joint('UpperLeg' + side).bone, joint('LowerLeg' + side).bone, joint('Foot' + side).bone);
    this.left = leg('L');
    this.right = leg('R');
    this.leftArm = new Arm(true, joint('UpperArmL'), joint('LowerArmL'));
    this.rightArm = new Arm(false, joint('UpperArmR'), joint('LowerArmR'));
  }

  restore(): void {
    if (!this.applied) return;
    for (let i = 0; i < this.joints.length; i++) this.joints[i].restore();
    this.applied = false;
  }

  reset(): void {
    this.lastYaw = NaN;
    this.airborne = false;
    this.leadLeft = true;
    this.momentum = this.sprint = this.drive = this.bank = 0;
  }

  /** Resume the suspended clip on the same contact the jump reached. No footstep
   * event here: the game gives the landing its own sound and dust. */
  land(jog: THREE.AnimationAction, dt: number): void {
    if (!this.airborne || !jog.isRunning()) return;
    const duration = jog.getClip().duration;
    jog.time = (duration * (1 + FOOT_DOWN.jog[this.leadLeft ? 0 : 1]) - dt * jog.timeScale) % duration;
  }

  /** Difference from recent speed drives the start and stop. Filter both that and turn
   * rate on elapsed seconds, so a high frame rate never weakens the weight transfer. */
  private balance(speed: number, yaw: number, dt: number): void {
    const sprint = ease(speed, CONFIG.PLAYER.walk, CONFIG.PLAYER.sprint);
    if (Number.isNaN(this.lastYaw)) {
      this.momentum = speed;
      this.sprint = sprint;
    } else if (dt > 0) {
      const delta = yaw - this.lastYaw;
      const turn = Math.atan2(Math.sin(delta), Math.cos(delta)) / dt;
      const force = THREE.MathUtils.clamp((speed - this.momentum) / 3, -1, 1);
      const lateral = THREE.MathUtils.clamp(turn * speed / 21, -1, 1);
      this.drive += (force - this.drive) * (1 - Math.exp(-24 * dt));
      this.bank += (lateral - this.bank) * (1 - Math.exp(-10 * dt));
      this.sprint += (sprint - this.sprint) * (1 - Math.exp(-12 * dt));
      this.momentum += (speed - this.momentum) * (1 - Math.exp(-6 * dt));
    }
    this.lastYaw = yaw;
  }

  apply(jog: THREE.AnimationAction, speed: number, yaw: number, dt: number, airPhase: number | null, landingAge: number): void {
    // The game reports zero ground speed in flight. Hold the launch momentum, so
    // the legs never brake mid-jump and a running jump can reach for the next stride.
    if (airPhase === null) this.balance(speed, yaw, dt);
    else {
      speed = this.momentum;
      this.lastYaw = yaw;
    }
    const weight = jog.isRunning() ? jog.getEffectiveWeight() : 0;
    const jump = airPhase === null ? 1 - ease(landingAge, 0.07, 0.32) : ease(airPhase, 0, 0.12);
    const launch = airPhase !== null && !this.airborne;
    this.airborne = airPhase !== null;
    if (weight === 0 && jump === 0 && Math.abs(this.drive) + Math.abs(this.bank) < 0.001) return;
    for (let i = 0; i < this.joints.length; i++) this.joints[i].save();
    this.applied = true;
    const approach = ease(airPhase ?? 1, 0.65, 1) * ease(speed, 1.5, 4) * weight;
    let support = 0;
    if (weight > 0) {
      const phase = airPhase !== null && approach > 0 ? FOOT_DOWN.jog[this.leadLeft ? 0 : 1] : phaseOf(jog);
      support = this.run(jog, phase, speed, weight, jump);
    }
    // The pack's run bows well forward even at jogging pace. Relax it until the
    // sprint. Balance the hip shift and part of the clip's asymmetric shoulder
    // roll at the spine, so the head stays steadier through the whole stride.
    const pitch = weight * (-0.18 + 0.16 * this.sprint) + 0.23 * this.drive;
    const bank = 0.24 * this.bank - 0.029 * support - 0.4 * this.torso.bone.rotation.z * weight * (1 - jump);
    this.spine.lean(pitch, bank);
    this.head.lean(-0.65 * pitch, -0.6 * bank);
    const brake = Math.max(0, -this.drive);
    if (brake > 0) {
      this.pelvis.position.y -= 0.11 * brake;
      this.pelvis.position.z -= 0.075 * brake;
      const stop = ease(brake, 0, 0.7) * (1 - ease(speed, 0, 2));
      this.left.brake(stop);
      this.right.brake(stop);
    }
    if (launch) this.leadLeft = this.left.foot.position.z >= this.right.foot.position.z;
    if (jump > 0) this.jump(airPhase ?? 1, landingAge, jump, approach);
    this.left.solve();
    this.right.solve();
  }

  private run(jog: THREE.AnimationAction, phase: number, speed: number, weight: number, jump: number): number {
    // One cycle in local units. Drive the stance by distance, including beyond the
    // source clip's rate cap, and reduce its excessive vertical bounce between steps.
    const distance = Math.max(speed, this.momentum * 0.75) * jog.getClip().duration / (jog.timeScale * this.metres);
    const hip = this.pelvis.position;
    // The clip keeps the pelvis on the centre line. Shift towards the loaded leg
    // at each low point (right at .27, left at .77), less at speed and off in flight.
    // Squaring the same wave gives the original two vertical dips per stride.
    const stance = Math.cos((phase - 0.27) * 2 * Math.PI);
    const support = stance * weight * (1 - jump) * (1 - 0.45 * this.sprint);
    hip.x -= 0.064 * support; // Right is local -X. The feet stay independent for IK.
    hip.y += (0.9 - 0.11 * (2 * stance * stance - 1) - hip.y) * weight;
    hip.z += (0.01 - hip.z) * weight;
    this.left.run(phase - FOOT_DOWN.jog[0], distance, weight);
    this.right.run(phase - FOOT_DOWN.jog[1], distance, weight);
    return support;
  }

  private jump(phase: number, age: number, weight: number, approach: number): void {
    const lift = 1 - ease(phase, 0.15, 0.44);
    const tuck = (1 - lift) * (1 - ease(phase, 0.55, 0.97));
    const impact = ease(age, 0, 0.085) * (1 - ease(age, 0.085, 0.3));
    const hip = this.pelvis.position;
    hip.y += (0.96 - 0.1 * tuck - 0.23 * impact - 0.075 * approach - hip.y) * weight;
    hip.z += (0.03 - 0.1 * impact - hip.z) * weight;
    const pitch = 0.08 + 0.11 * lift + 0.3 * tuck + 0.38 * impact;
    this.spine.pose(weight, pitch);
    this.torso.pose(weight, 0, PITCH, (this.leadLeft ? -1 : 1) * 0.09 * tuck);
    this.head.pose(weight, -0.7 * pitch);
    this.left.jump(this.leadLeft, lift, tuck, weight * (1 - approach));
    this.right.jump(!this.leadLeft, lift, tuck, weight * (1 - approach));
    this.leftArm.jump(this.leadLeft, lift, tuck, impact, weight);
    this.rightArm.jump(!this.leadLeft, lift, tuck, impact, weight);
  }
}
