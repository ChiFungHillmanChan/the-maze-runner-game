import * as THREE from 'three';
import { CONFIG } from '../config';
import { LegChain, TurnSteps } from './figure/legChain';
import { FOOT_DOWN, phaseOf, type FootMotion } from './footfall';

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

  rest(weight: number): void {
    this.upper.pose(weight, .24, this.forward, .14, this.out);
    this.lower.pose(weight, .83, this.bend);
  }

  jump(lead: boolean, lift: number, tuck: number, impact: number, weight: number): void {
    // Opposite arm drives the lifted knee. Both open for balance on the descent.
    const swing = (lead ? -0.78 : 0.65) * lift + (lead ? -1.15 : 0.85) * tuck + 0.22 - 0.32 * impact;
    this.upper.pose(weight, swing, this.forward, 0.45 - 0.33 * lift - 0.24 * tuck, this.out);
    this.lower.pose(weight, 0.45 + (lead ? 0.15 : 0.65) * (lift + tuck) + 0.35 * impact, this.bend);
  }
}

class Leg extends LegChain {
  /** A low, short recovery under bent knees. Keep the clip's stride length,
   * phase and contacts, but roll onto the toe before the shin folds under. */
  sneak(phase: number, weight: number): void {
    const p = phase < 0 ? phase + 1 : phase;
    const heel = ease(p, .38, .56);
    const roll = .445 * heel * (1 - ease(p, .55, .79));
    const pitch = roll - .10 * ease(p, .74, .91) * (1 - ease(p, .91, 1));
    const height = .122 * heel * (1 - ease(p, .8, 1));
    const z = .46 + 2.12 * (ease(p, .38, .98) - p);
    this.place(SOLE + height, z, pitch, weight);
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
    const height = lead ? 0.33 * lift + 0.52 * tuck : 0.07 * lift + 0.50 * tuck;
    const reach = lead ? 0.09 + 0.16 * lift + 0.27 * tuck : -0.14 - 0.21 * lift - 0.65 * tuck;
    const pitch = lead ? 0.24 * (lift + tuck) : 0.48 * lift + 0.78 * tuck;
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

  settle(weight: number, squat: boolean): void {
    // Keep the loaded boot where the stride left it. Bring down only the
    // lifted boot and tuck it slightly under the hip before taking weight.
    const pos = this.foot.position;
    this.place(SOLE, squat ? -.045 : pos.z * (1 - .7 * ease(pos.y, SOLE, .10)), 0, weight);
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
  private settle = 0;
  private squat = false;
  private breath = 0;
  private readonly turns = new TurnSteps();
  private cut = 0;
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

  private constructor(private readonly root: THREE.Object3D, idle: THREE.AnimationClip) {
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

  reset(relocated = false): void {
    this.turns.reset();
    this.squat = false;
    // A cut into conversation can pan the body through half a turn. It
    // lands with both soles down through the camera's blend.
    this.cut = relocated ? CONFIG.CHASE.sceneBlend : 0;
    this.settle = this.breath = 0;
    this.left.release();
    this.right.release();
    this.lastYaw = NaN;
    this.airborne = false;
    this.leadLeft = true;
    this.momentum = this.sprint = this.drive = this.bank = 0;
  }

  ride(x: number, z: number): void {
    this.left.ride(x, z);
    this.right.ride(x, z);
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

  apply(
    jog: THREE.AnimationAction, speed: number, yaw: number, dt: number, airPhase: number | null, landingAge: number,
    action: THREE.AnimationAction, pace: FootMotion | null, lowClip: THREE.AnimationAction,
  ): void {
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
    const crouch = action === lowClip, holding = crouch && action.timeScale === 0;
    // A held crouch has no playback speed even while fading. A camera cut
    // can stop that action altogether, leaving its last sampled weight behind.
    const low = lowClip.isScheduled() ? lowClip.getEffectiveWeight() : 0;
    if (holding && !this.settle) {
      // Sitting straight down from idle leaves both boots in their original
      // stance, including when the very first visible frame is a crouch.
      this.squat = this.momentum < .02;
      if (this.squat && low >= .99) this.settle = 1;
    }
    this.settle = THREE.MathUtils.clamp(this.settle + (holding ? dt / .16 : -dt / .12), 0, 1);
    if (jump > 0 || action.getEffectiveWeight() < .99 || this.settle > 0) pace = null;
    this.cut = Math.max(0, this.cut - dt);
    const groundedIdle = airPhase === null && !jump && !this.cut && !weight && action.getEffectiveWeight() >= .99
      && speed < .02 && (crouch ? holding && this.settle === 1 : !this.settle);
    const turning = this.turns.advance(this.root.rotation.y, dt, groundedIdle, !pace && !jump);
    if (!turning && !pace && !low && this.settle === 0 && weight === 0 && jump === 0 && Math.abs(this.drive) + Math.abs(this.bank) < 0.001) {
      this.left.release();
      this.right.release();
      return;
    }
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
    if (brake > 0 && !crouch) {
      this.pelvis.position.y -= 0.11 * brake;
      this.pelvis.position.z -= 0.075 * brake;
      const stop = ease(brake, 0, 0.7) * (1 - ease(speed, 0, 2));
      this.left.brake(stop);
      this.right.brake(stop);
    }
    if (launch) this.leadLeft = this.left.foot.position.z >= this.right.foot.position.z;
    if (jump > 0) this.jump(airPhase ?? 1, landingAge, jump, approach);
    if (low && !jump) {
      // The low clip retains a full walking stride. Keep the hip back over
      // the trailing ankle or the knee folds down into the toe at push-off.
      const hip = this.pelvis.position;
      if (this.squat && lowClip.timeScale === 0) {
        // The held clip can still be fading out after the settling motion
        // ends. Keep the idle footprint until that last contribution is gone.
        const pin = speed < .02 ? 1 : low;
        this.left.settle(pin, true);
        this.right.settle(pin, true);
      } else {
        const phase = phaseOf(lowClip);
        this.left.sneak(phase - FOOT_DOWN.crouchWalk[0], low);
        this.right.sneak(phase - FOOT_DOWN.crouchWalk[1], low);
      }
      this.leftArm.rest(.72 * low);
      this.rightArm.rest(.72 * low);
      this.spine.lean(.11 * low, 0);
      this.head.lean(-.11 * low, 0);
      hip.z += (-.13 - hip.z) * low;
      hip.y += (.70 - hip.y) * .85 * low;
    }
    if (this.settle > 0 && jump === 0) {
      const settle = ease(this.settle, 0, 1);
      this.left.settle(settle, this.squat);
      this.right.settle(settle, this.squat);
      // Sit back over the trailing sole. Otherwise the knee of a long step
      // can reach the floor and fold the shin through the boot's upper.
      const hip = this.pelvis.position;
      const rear = Math.min(this.left.foot.position.z, this.right.foot.position.z);
      hip.z += (THREE.MathUtils.clamp(rear + .19, -.27, 0) - hip.z) * settle * low;
      hip.y += (.65 - hip.y) * settle * low;
      // Soften the suspended arm swing and keep breathing above the held stride.
      this.leftArm.rest(settle);
      this.rightArm.rest(settle);
      this.breath = (this.breath + dt) % 3.6;
      const nod = .018 * settle * Math.sin(this.breath * (2 * Math.PI / 3.6));
      this.spine.lean(nod, 0);
      this.head.lean(-.6 * nod, 0);
    }
    if (pace) {
      const phase = phaseOf(action);
      const end = pace === 'jog' ? Math.min(.225, .94 * this.metres * jog.timeScale / (speed * jog.getClip().duration)) : .39;
      this.left.plant(this.root, pace, phase, 0, end, dt);
      this.right.plant(this.root, pace, phase, 1, end, dt);
    } else {
      this.left.easeOut(dt);
      this.right.easeOut(dt);
    }
    if (turning) {
      this.turns.apply(this.pelvis, this.torso.bone, this.head.bone, this.left, this.right);
      return;
    }
    const grounded = pace === 'walk' || low > 0 || this.settle > 0;
    this.left.solve(grounded);
    this.right.solve(grounded);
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
