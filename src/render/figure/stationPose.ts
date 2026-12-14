import { Object3D, Quaternion, Vector3 } from 'three';
import type { NpcPose } from '../../people/routine';
import { TASK_BEATS, TASK_SECONDS, beatIn, workMotion } from '../../people/work';
import { BELL_ROPE, BOWL_SIDE, GRIP, HAND, PLANE_GRIP, PLANE_TILT } from '../held';
import { LegChain, TurnSteps } from './legChain';
import type { FootMotion } from '../footfall';
import { TARGET } from './stationTargets';

// A layer over the kit's motions, applied after proportions. The pack's Feet are siblings of Body.
// One final step settles a long reach, the feet stay planted through the work, then the stance unwinds.
// No change to the job's slot, timing, collision or interaction position.
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const FLAT_INVERSE = new Quaternion(0, .703, .711, 0).normalize().invert();
const TAU = Math.PI * 2;
function ease(x: number): number {
  x = Math.max(0, Math.min(1, x));
  return x * x * (3 - 2 * x);
}
function pulse(t: number, start: number, end: number, fade: number): number {
  return ease(Math.min(t - start, end - t) / fade);
}
function strike(t: number, beats: readonly number[], width: number): number {
  return ease(1 - Math.min(Math.abs(t - beats[0]), Math.abs(t - beats[1])) / width);
}
type Point = { readonly x: number; readonly z: number };
export type SoilDust = { stop(x: number, z: number): void };
const joints = [
  'Body', 'Hips', 'Torso', 'Head', 'FootL', 'FootR', 'UpperLegL', 'UpperLegR', 'LowerLegL', 'LowerLegR',
  'UpperArmR', 'LowerArmR', 'FistR', 'UpperArmL', 'LowerArmL', 'FistL',
] as const;
type Joint = typeof joints[number];
type Bones = Record<Joint, Object3D>;

export class StationPose {
  static for(root: Object3D): StationPose | null {
    const bones = {} as Bones;
    for (const name of joints) {
      const joint = root.getObjectByName(name);
      if (!joint) return null; // a partial rig can still play its ordinary motion
      bones[name] = joint;
    }
    return new StationPose(root, bones);
  }

  private readonly saved = joints.map(() => ({ q: new Quaternion(), p: new Vector3() }));
  private active = false;
  private readonly frame = new Quaternion();
  private readonly rotation = new Quaternion();
  private readonly child = new Quaternion();
  private readonly parent = new Quaternion();
  private readonly wrist = new Quaternion();
  private readonly delta = new Quaternion();
  private readonly forward = new Vector3();
  private readonly side = new Vector3();
  private readonly axis = new Vector3();
  private readonly v = new Vector3();
  private readonly u = new Vector3();
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly c = new Vector3();
  private readonly d = new Vector3();
  private readonly elbow = new Vector3();
  private readonly goal = new Vector3();
  /** World-space contact used by the arm solver and the soil puff. */
  readonly target = new Vector3();
  private lastStroke = -1;

  private readonly left: LegChain;
  private readonly right: LegChain;
  private readonly turns = new TurnSteps();
  private striding = false;

  private constructor(private readonly root: Object3D, private readonly bones: Bones) {
    this.left = new LegChain(bones.Body, bones.UpperLegL, bones.LowerLegL, bones.FootL);
    this.right = new LegChain(bones.Body, bones.UpperLegR, bones.LowerLegR, bones.FootR);
  }

  /** Only fully animated walkers track a stance. Reuse the pose snapshot so even
   * constant tracks are back in their unmodified state at the next mixer step. */
  stride(pace: FootMotion | null, phase: number, dt: number, standing: boolean, leaving: boolean): void {
    // A new idle or talk can still be fading out of a walk, a seat or a
    // bed. Wait for its actual standing stance before lifting either boot.
    const planted = standing && Math.abs(this.bones.FootL.position.y - .044) < .002
      && Math.abs(this.bones.FootR.position.y - .044) < .002
      && Math.abs(this.bones.FootL.position.z + .045) < .01 && Math.abs(this.bones.FootR.position.z + .045) < .01;
    const turning = this.turns.advance(this.root.rotation.y, dt, planted, leaving);
    if (!pace) {
      this.striding = false;
      this.left.release();
      this.right.release();
      if (turning) {
        this.start();
        this.turns.apply(this.bones.Body, this.bones.Torso, this.bones.Head, this.left, this.right);
      }
      return;
    }
    if (!this.striding && dt === 0) return;
    this.striding = true;
    this.start();
    const end = pace === 'jog' ? .17 : .39;
    this.left.plant(this.root, pace, phase, 0, end, dt);
    this.right.plant(this.root, pace, phase, 1, end, dt);
    this.left.solve(pace === 'walk');
    this.right.solve(pace === 'walk');
  }

  /** Blending directly into or out of the last lying key skips the clip's ankle lift.
   * Sweep each toe and heel over the mattress for those few frames (kit bind units). */
  clearBed(): void {
    if (!this.active) this.start();
    this.rollFoot(this.bones.FootL);
    this.rollFoot(this.bones.FootR);
  }

  private rollFoot(foot: Object3D): void {
    const forward = this.v.copy(Z).applyQuaternion(this.rotation.copy(foot.quaternion).multiply(FLAT_INVERSE));
    const extent = Math.max(-.30 * forward.y, .105 * forward.y);
    const thickness = Math.max(.041 * forward.z, -.171 * forward.z);
    foot.position.y = Math.max(foot.position.y, extent + thickness + .003);
  }

  /** Undo our layer before the next mixer tick, even for a constant track (three can skip an unchanged key). */
  restore(): void {
    if (!this.active) return;
    for (let i = 0; i < joints.length; i++) {
      const b = this.bones[joints[i]], s = this.saved[i];
      b.quaternion.copy(s.q);
      b.position.copy(s.p);
    }
    this.active = false;
  }

  private start(): void {
    for (let i = 0; i < joints.length; i++) {
      const b = this.bones[joints[i]], s = this.saved[i];
      s.q.copy(b.quaternion);
      s.p.copy(b.position);
    }
    this.active = true;
    this.frame.copy(this.root.quaternion);
    this.forward.copy(Z).applyQuaternion(this.frame);
    this.side.copy(X).applyQuaternion(this.frame);
  }

  private rotate(bone: Object3D, q: Quaternion, weight = 1): void {
    const parent = bone.parent!.getWorldQuaternion(this.parent);
    const local = this.child.copy(q).multiply(parent).premultiply(parent.invert()).multiply(bone.quaternion);
    bone.quaternion.slerp(local, weight);
  }

  private turn(bone: Object3D, axis: Vector3, angle: number): void {
    if (angle) this.rotate(bone, this.rotation.setFromAxisAngle(axis, angle));
  }

  private move(bone: Object3D, x: number, y: number, z: number): void {
    const p = bone.getWorldPosition(this.v);
    p.x += x;
    p.y += y;
    p.z += z;
    bone.position.copy(bone.parent!.worldToLocal(p));
  }

  private lean(phase: number, distance: number, pitch: number, twist = 0, crouch = 0): void {
    const { Body, FootL, FootR, Hips, Head, UpperLegL, UpperLegR, LowerLegL, LowerLegR } = this.bones;
    const at = ease(phase), direction = this.axis.copy(this.forward).applyAxisAngle(Y, twist);
    if (distance) {
      const first = ease(phase * 1.65), last = ease(phase * 1.65 - .65);
      this.move(FootR, direction.x * distance * first, .042 * Math.sin(Math.PI * first), direction.z * distance * first);
      this.move(FootL, direction.x * distance * last, .042 * Math.sin(Math.PI * last), direction.z * distance * last);
    }
    if (distance || crouch) this.move(Body, direction.x * distance * at, -crouch * at, direction.z * distance * at);
    if (crouch) {
      const bend = Math.sqrt(crouch / .30) * at;
      this.turn(UpperLegL, this.side, -bend);
      this.turn(UpperLegR, this.side, -bend);
      this.turn(LowerLegL, this.side, 2 * bend);
      this.turn(LowerLegR, this.side, 2 * bend);
    }
    this.turn(Hips, this.side, pitch * at);
    this.turn(Hips, Y, twist * at);
    this.turn(Head, this.side, (.36 - pitch * .63) * at);
  }

  // Solve shoulder and elbow in metres. The elbow's pole is down and out; preserve the bent side when
  // the target lies near the shoulder. No stretch, and no dependence on the kit's bind scale.
  private reach(left: boolean, goal: Vector3, pitch: number, weight: number, tip = 0, roll = 0, lying = false, yaw = 0): void {
    const b = this.bones;
    const upper = left ? b.UpperArmL : b.UpperArmR, lower = left ? b.LowerArmL : b.LowerArmR, hand = left ? b.FistL : b.FistR;
    const orient = this.wrist.copy(this.frame);
    if (yaw) orient.multiply(this.rotation.setFromAxisAngle(Y, yaw));
    orient.multiply(this.rotation.setFromAxisAngle(X, pitch));
    if (roll) orient.multiply(this.rotation.setFromAxisAngle(Z, roll));
    const wrist = this.goal.set(left ? -HAND.x : HAND.x - (roll === Math.PI ? BOWL_SIDE : 0), HAND.y, HAND.z + tip).applyQuaternion(orient).negate().add(goal);
    const shoulder = upper.getWorldPosition(this.a), elbow = lower.getWorldPosition(this.b), fist = hand.getWorldPosition(this.c);
    const arm = shoulder.distanceTo(elbow), forearm = elbow.distanceTo(fist);
    const dir = this.d.subVectors(wrist, shoulder);
    const span = Math.min(arm + forearm - .001, Math.max(Math.abs(arm - forearm) + .001, dir.length()));
    dir.normalize();
    const along = (arm * arm - forearm * forearm + span * span) / (2 * span);
    const out = Math.sqrt(Math.max(0, arm * arm - along * along));
    const pole = this.axis.copy(this.side).multiplyScalar(left ? .87 : -.87);
    pole.y = lying ? -.13 : -1;
    if (lying) pole.addScaledVector(this.forward, -.81);
    pole.addScaledVector(dir, -dir.dot(pole)).normalize();
    const bend = this.elbow.copy(shoulder).addScaledVector(dir, along).addScaledVector(pole, out);
    this.rotate(upper, this.delta.setFromUnitVectors(this.u.subVectors(elbow, shoulder).normalize(), this.v.subVectors(bend, shoulder).normalize()), weight);
    lower.getWorldPosition(elbow);
    hand.getWorldPosition(fist);
    this.rotate(lower, this.delta.setFromUnitVectors(this.u.subVectors(fist, elbow).normalize(), this.v.subVectors(wrist, elbow).normalize()), weight);
    hand.quaternion.slerp(lower.getWorldQuaternion(this.parent).invert().multiply(orient), weight);
  }

  private look(p: NpcPose, point: Point, weight: number): void {
    const dx = point.x - p.x, dz = point.z - p.z;
    const yaw = Math.atan2(dx * this.side.x + dz * this.side.z, dx * this.forward.x + dz * this.forward.z);
    this.turn(this.bones.Head, Y, Math.max(-.95, Math.min(.95, yaw)) * weight);
  }

  /** Take a turn speaking every few seconds. The listener looks first, then leans into the conversation. */
  private company(p: NpcPose, others: readonly NpcPose[], seconds: number, offset: number): void {
    const { Head, Torso, Hips } = this.bones;
    const time = seconds + offset;
    const meeting = p.activity === 'meet';
    let near: NpcPose | null = null, distance = 4, count = 0;
    const turn = Math.floor(seconds / 3.7);
    for (let i = 0; i < others.length; i++) {
      const q = others[i];
      if (!q.onStage || q.gait !== 'still' || q.activity !== p.activity || q.place !== p.place) continue;
      if (meeting) {
        // The same order for everyone, skipping anyone who left or was staged out.
        if (++count === turn % 3 + 1 || !near) near = q;
      } else if (q.id !== p.id) {
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (d < distance) { distance = d; near = q; }
      }
    }
    if (meeting) {
      if (near && near.id !== p.id) {
        const t = seconds % 3.7;
        this.look(p, near, pulse(t, 0, 3.7, .34));
        const side = (near.x - p.x) * this.side.x + (near.z - p.z) * this.side.z;
        this.turn(Torso, Y, Math.sign(side) * .13 * pulse(t, .29, 3.6, .65));
        this.turn(Head, this.side, .095 * pulse(t, 2.55, 3.15, .3));
      }
      return;
    }
    const cycle = time % 8.6, glance = pulse(cycle, 4.6, 7.85, .75);
    if (near) this.look(p, near, .77 * glance);
    if (p.activity === 'fire') {
      this.turn(Hips, this.forward, .061 * Math.sin(time * .62));
      this.turn(Torso, this.side, .1 * pulse(cycle, .12, 4.3, 1.45));
      this.turn(Head, this.side, .12 * Math.sin(time * 1.33) - glance * .14);
      return;
    }
    const lift = pulse(cycle, .42, 4.14, 1.32) * ease((p.remaining ?? Infinity) / .82);
    this.turn(Head, this.side, .16 + .09 * lift - .16 * glance);
    const head = Head.getWorldPosition(this.a);
    const bowl = this.target.copy(this.root.position).addScaledVector(this.forward, .448 - .037 * lift);
    bowl.y = .991 + (head.y - 1.061) * lift;
    this.reach(false, bowl, -Math.PI / 2, 1, 0, Math.PI);
    this.reach(true, this.v.copy(bowl).addScaledVector(this.side, .108), 1.61, 1);
  }

  apply(
    p: NpcPose, others: readonly NpcPose[], seconds: number, truck: Point | null, dust?: SoilDust,
    offset = 0, faceless?: ReadonlySet<NpcPose['id']>,
  ): void {
    if (p.action !== 'soil') this.lastStroke = -1;
    if (p.gait !== 'still') return;
    if (p.lift !== undefined && (p.asleep || p.activity === 'hurt')) {
      this.start();
      for (let i = -1; i <= 1; i += 2) {
        const lap = this.target.copy(this.root.position).addScaledVector(this.forward, .607).addScaledVector(this.side, .300 * i);
        lap.y += .115;
        this.reach(i > 0, lap, -1.75, 1, 0, 0, true);
      }
      return;
    }
    if (!p.onStage) return;
    if (p.activity === 'eat' || p.activity === 'fire' || p.activity === 'meet') {
      this.start();
      this.company(p, others, seconds, offset);
      return;
    }
    if (!p.action || !p.task) return;
    this.start();
    const action = p.action, since = p.since ?? 0;
    const motion = workMotion(p.task, p.place), loop = TASK_SECONDS[motion], t = since % loop;
    const phase = Math.min(since, p.remaining ?? Infinity) / .55;
    const at = ease(phase), beat = strike(t, TASK_BEATS.bench, .4), down = strike(t, TASK_BEATS.pound, .38);
    const contact = this.target, b = this.bones;
    const angle = TAU * t / loop;
    switch (action) {
      case 'fetch': {
        this.lean(phase, .43, .18);
        const take = pulse(t, .1, 2.94, .95);
        contact.copy(TARGET.shelf).addScaledVector(this.forward, -.27 * (1 - take));
        contact.y -= .19 * (1 - take);
        this.turn(b.Head, this.side, -.33 * at);
        this.reach(false, contact, 1.35, at);
        this.reach(true, this.v.copy(contact).addScaledVector(this.side, .19), 1.42, at);
        break;
      }
      case 'prep':
        this.lean(phase, .095, .3);
        contact.copy(TARGET.board).addScaledVector(this.side, .04 * Math.cos(angle));
        contact.y += .145 * (1 - down);
        this.reach(false, contact, .68 - .39 * (1 - down), at, .22 * (1 - GRIP.knife.at));
        this.reach(true, TARGET.steady, 2.14, at);
        break;
      case 'stir': {
        this.lean(phase, .38, .55);
        // A small circle inside the near half of the rim, then lift and let it drain.
        const stir = ease((t - .32) / 2.08) * TAU;
        contact.copy(TARGET.stew).addScaledVector(this.forward, -.09 + .055 * Math.cos(stir)).addScaledVector(this.side, -.045 + .07 * Math.sin(stir));
        contact.y += .015 * (1 - beat) + .071 * (1 - pulse(t, 0, loop, .63));
        this.reach(false, contact, .56, at, .35 * GRIP.ladle.at);
        break;
      }
      case 'serve': {
        const lower = pulse(t, 0, 2.95, .98);
        this.lean(phase, .04, .18 + .21 * lower);
        contact.copy(TARGET.serve).addScaledVector(this.forward, -.092 * (1 - lower));
        contact.y += .173 * (1 - lower);
        this.reach(false, contact, -Math.PI / 2, at, -.04944, Math.PI);
        this.reach(true, this.v.copy(contact).addScaledVector(this.side, .14).addScaledVector(Y, .065), 1.52, at);
        break;
      }
      case 'fit':
        this.lean(phase, 0, .3);
        contact.copy(TARGET.fit).addScaledVector(this.side, .04 * Math.cos(2 * angle));
        contact.y += .08 * (1 - beat);
        this.reach(false, contact, 1.91, at);
        this.reach(true, TARGET.brace, 1.91, at);
        break;
      case 'saw':
        this.lean(phase, .19, .58);
        contact.copy(TARGET.sawFrom).lerp(TARGET.sawTo, .5 - .5 * Math.cos(2 * angle));
        contact.y += PLANE_GRIP - .055;
        this.reach(false, contact, PLANE_TILT, at);
        this.reach(true, TARGET.clamp, 2.1, at);
        break;
      case 'wheel':
        this.lean(phase, .07, .35);
        contact.copy(TARGET.wheel).addScaledVector(this.side, -.09 + .05 * Math.cos(2 * angle));
        contact.y += .025 * Math.sin(2 * angle);
        this.reach(false, contact, 1.94, at);
        this.reach(true, this.v.copy(contact).addScaledVector(this.side, .18), 1.94, at);
        break;
      case 'mix':
        this.lean(phase, .37, .41, .51);
        contact.copy(TARGET.mix).addScaledVector(this.side, .025 * Math.cos(2 * angle)).addScaledVector(this.forward, .024 * Math.sin(2 * angle));
        contact.y += .018 * (1 - beat);
        this.reach(false, contact, 1.58, at);
        this.reach(true, TARGET.steadyRim, 1.94, at);
        break;
      case 'reachHerbs':
        this.lean(phase, .22, .12);
        contact.copy(TARGET.herbs).addScaledVector(this.forward, -.096 * (1 - pulse(t, .1, loop - .2, .95)));
        contact.y -= .13 * (1 - pulse(t, 0, loop, .95));
        this.turn(b.Head, this.side, -.32 * at);
        this.reach(false, contact, 1.48, at);
        break;
      case 'checkCot': {
        this.lean(phase, .45, .69, 0, .026);
        let occupied = false;
        for (let i = 0; i < others.length; i++) {
          const q = others[i];
          if (q.activity === 'hurt' && q.onStage && Math.hypot(q.x - TARGET.patient.x, q.z - TARGET.patient.z) < 1.35) occupied = true;
        }
        contact.copy(TARGET.cover).addScaledVector(this.side, occupied ? -.14 : .13 * Math.sin(2 * angle));
        if (occupied) {
          this.look(p, TARGET.patient, at);
          this.turn(b.Head, this.side, -.24 * at);
          contact.y += .085;
        }
        this.reach(false, contact, 2.3, at);
        break;
      }
      case 'draft':
        this.lean(phase, 0, .32);
        contact.copy(TARGET.draft).addScaledVector(this.side, .074 * Math.sin(angle * 3));
        contact.y += .06 + .035 * (1 - beat);
        this.reach(false, contact, 1.75, at);
        this.reach(true, this.v.copy(TARGET.paper).addScaledVector(Y, .06), 1.95, at);
        this.turn(b.Head, this.side, -.58 * pulse(t, 1.85, loop, .5) * at);
        break;
      case 'trace':
        this.lean(phase, .13, .11);
        contact.copy(TARGET.trace).addScaledVector(TARGET.across, .18 * pulse(t, .24, loop, 1.55));
        contact.addScaledVector(this.forward, -.045);
        this.turn(b.Head, this.side, -.39 * at);
        this.reach(false, contact, 1.38, at);
        break;
      case 'pullRope': {
        // Sighting the line and re-gripping happen above the pull, never below it.
        const pull = ease(1 - Math.abs(t - TASK_BEATS.ring[0]) / .66);
        this.lean(phase, 0, -.052);
        this.turn(b.Head, this.side, (-.82 + .64 * pull) * at);
        contact.set(BELL_ROPE.x, 1.415 - .45 * pull, BELL_ROPE.z);
        const grip = ease(Math.min(since, p.remaining ?? Infinity) / .28);
        this.reach(false, contact, 1.14, grip);
        this.reach(true, this.v.copy(contact).addScaledVector(Y, .145), 1.09, grip);
        break;
      }
      case 'soil': {
        const weight = .46 + .54 * down;
        this.lean(phase, 0, .106 * weight, 0, .036 * weight);
        this.turn(b.Head, this.side, .19 * (1 - down) * at);
        const pitch = Math.asin(.75) - .32 * (1 - down);
        const height = 1.045 + .046 * (1 - down);
        const yaw = .48;
        const hold = this.target.copy(this.root.position).addScaledVector(this.side, -.178)
          .addScaledVector(this.forward, .486 - .066 * (1 - down));
        hold.y = height;
        this.reach(false, hold, pitch, at, 0, 0, false, yaw);
        // Both palms share one shaft axis. Roll the far hand around it so the
        // wrist stays in reach and let it slide up a little during the lift.
        const shaft = this.v.copy(Z).applyQuaternion(this.wrist).multiplyScalar(.13 + .02 * down).add(hold);
        this.reach(true, shaft, pitch, at, 0, 1.62, false, yaw);
        // Lowest point of the blade in the committed hoe at this angle (checked against every vertex in tests).
        contact.copy(this.root.position).addScaledVector(this.side, -.178 + .079 * Math.cos(yaw) + .557 * Math.sin(yaw))
          .addScaledVector(this.forward, .486 + .557 * Math.cos(yaw) - .079 * Math.sin(yaw));
        contact.y = .011;
        if (dust && this.lastStroke >= 0 && since > this.lastStroke && since - this.lastStroke < .2 && beatIn('pound', this.lastStroke, since)) {
          dust.stop(contact.x, contact.z);
        }
        this.lastStroke = since;
        break;
      }
      case 'listen':
        this.turn(b.Head, this.forward, -.21 * at);
        this.turn(b.Head, Y, .56 * pulse(t, 0, loop, .8) * at);
        break;
      case 'inspect': {
        const glance = truck && Math.hypot(truck.x - p.x, truck.z - p.z) < 23 ? pulse(t, .6, loop, .6) * at : 0;
        this.lean(phase, 0, .38 + .06 * Math.sin(angle) - .28 * glance);
        if (truck && glance) {
          const dx = truck.x - p.x, dz = truck.z - p.z;
          const yaw = Math.atan2(dx * this.side.x + dz * this.side.z, dx * this.forward.x + dz * this.forward.z);
          this.turn(b.Hips, Y, yaw * .18 * glance);
          this.turn(b.Torso, Y, yaw * .26 * glance);
          this.look(p, truck, glance);
          this.turn(b.Head, this.side, -.29 * glance);
        }
        break;
      }
      case 'observe':
      case 'copy': {
        let worker: NpcPose | null = null, near = 10;
        for (let i = 0; i < others.length; i++) {
          const q = others[i];
          if (p.id === q.id || faceless?.has(q.id) || q.place !== p.place || !q.onStage || q.activity !== 'work' || !q.task || q.task === 'rest' || q.gait !== 'still') continue;
          const d = Math.hypot(q.x - p.x, q.z - p.z);
          if (d < near) { near = d; worker = q; }
        }
        if (action === 'copy') {
          this.look(p, worker ?? TARGET.table, at);
          this.turn(b.Head, this.side, .24 * at);
          if (worker && since > .7) {
            const lag = (worker.since ?? 0) - .62;
            const scoop = worker.action === 'stir';
            contact.copy(this.root.position).addScaledVector(this.forward, .38).addScaledVector(this.side, -.18 + (scoop ? .05 * Math.cos(lag * 3) : 0));
            contact.y = 1.03 - (scoop ? .045 * Math.sin(lag * 3) : .085 * strike(lag % 2.4, TASK_BEATS.pound, .38));
            this.reach(false, contact, 1.69, at * ease((since - .7) / .5));
          }
        } else if (worker) {
          this.look(p, worker, pulse(t, .8, 4.1, .9) * at);
          this.turn(b.Head, this.side, .16 * pulse(t, 2, 2.7, .35));
        }
        break;
      }
    }
  }
}
