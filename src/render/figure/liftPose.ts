import { Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import { LIFT_CONTACT, LIFT_DURATION, type AxeId, type LiftAction } from '../../story/lift';
import { HAND } from '../held';

// The small upper-body layer used by the lift story. All measurements are in metres in the
// figure's frame (forward +Z, its right -X). The gait, jump, ground contact and root stay untouched.
const JOINTS = ['Hips', 'Torso', 'Head', 'UpperArmR', 'LowerArmR', 'FistR', 'UpperArmL', 'LowerArmL', 'FistL'] as const;
type Bones = Record<typeof JOINTS[number], Object3D>;
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const PROP_FRAME = new Quaternion().setFromAxisAngle(Y, -Math.PI / 2);
const PALM = new Quaternion().setFromAxisAngle(Z, Math.PI);

function ease(t: number, a: number, b: number): number {
  const u = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

export class LiftPose {
  static build(root: Object3D): LiftPose | null {
    const bones = {} as Bones;
    for (const name of JOINTS) {
      const bone = root.getObjectByName(name);
      if (!bone) return null;
      bones[name] = bone;
    }
    return new LiftPose(root, bones);
  }

  private readonly saved = JOINTS.map(() => new Quaternion());
  private active = false;
  private carrying = false;
  private readonly prop = new Matrix4();
  private readonly frame = new Quaternion();
  private readonly origin = new Vector3();
  private readonly side = new Vector3();
  private readonly turn = new Quaternion();
  private readonly parent = new Quaternion();
  private readonly local = new Quaternion();
  private readonly palm = new Quaternion();
  private readonly rootAt = new Vector3();
  private readonly joint = new Vector3();
  private readonly hand = new Vector3();
  private readonly target = new Vector3();
  private readonly direction = new Vector3();
  private readonly bend = new Vector3();
  private readonly u = new Vector3();
  private readonly v = new Vector3();

  private constructor(private readonly root: Object3D, private readonly b: Bones) {}

  /** Restore before PlayerPose restores its own layer and before three steps any constant tracks. */
  restore(): void {
    if (!this.active) return;
    for (let k = 0; k < JOINTS.length; k++) this.b[JOINTS[k]].quaternion.copy(this.saved[k]);
    this.active = this.carrying = false;
  }

  matrix(out: Matrix4): boolean {
    if (!this.carrying) return false;
    out.copy(this.prop);
    return true;
  }

  private rotate(bone: Object3D, delta: Quaternion, weight = 1): void {
    const parent = bone.parent!.getWorldQuaternion(this.parent);
    const local = this.local.copy(delta).multiply(parent).premultiply(parent.invert()).multiply(bone.quaternion);
    bone.quaternion.slerp(local, weight);
  }

  // Two rigid segments, solved in world space after the mixer's breathing or walking motion.
  // The target is a point in the palm, so the wrist is offset by the same HAND as the prop.
  private reach(left: boolean, x: number, y: number, z: number, tilt: number, weight: number): void {
    if (weight <= 0) return;
    const upper = left ? this.b.UpperArmL : this.b.UpperArmR;
    const lower = left ? this.b.LowerArmL : this.b.LowerArmR;
    const fist = left ? this.b.FistL : this.b.FistR;
    const palm = this.palm.copy(this.frame).multiply(this.turn.setFromAxisAngle(X, tilt - Math.PI / 2)).multiply(PALM);
    const goal = this.target.set(x, y, z).applyQuaternion(this.frame).add(this.origin)
      .sub(this.u.set(left ? -HAND.x : HAND.x, HAND.y, HAND.z).applyQuaternion(palm));
    const a = upper.getWorldPosition(this.rootAt), b = lower.getWorldPosition(this.joint), c = fist.getWorldPosition(this.hand);
    const first = a.distanceTo(b), second = b.distanceTo(c);
    const axis = this.direction.subVectors(goal, a);
    const span = Math.min(first + second - .001, Math.max(Math.abs(first - second) + .001, axis.length()));
    axis.normalize();
    const along = (first * first - second * second + span * span) / (2 * span);
    const elbow = this.bend.set(left ? .69 : -.69, -1, -.27).applyQuaternion(this.frame);
    elbow.addScaledVector(axis, -axis.dot(elbow)).normalize().multiplyScalar(Math.sqrt(Math.max(0, first * first - along * along)))
      .addScaledVector(axis, along).add(a);
    this.rotate(upper, this.turn.setFromUnitVectors(this.u.subVectors(b, a).normalize(), this.v.subVectors(elbow, a).normalize()), weight);
    lower.getWorldPosition(b);
    fist.getWorldPosition(c);
    this.rotate(lower, this.turn.setFromUnitVectors(this.u.subVectors(c, b).normalize(), this.v.subVectors(goal, b).normalize()), weight);
    fist.quaternion.slerp(lower.getWorldQuaternion(this.parent).invert().multiply(palm), weight);
  }

  apply(held: AxeId | null, action: LiftAction | null, seconds: number): void {
    if (!held) return;
    this.active = true;
    for (let k = 0; k < JOINTS.length; k++) this.saved[k].copy(this.b[JOINTS[k]].quaternion);
    this.root.getWorldQuaternion(this.frame);
    this.root.getWorldPosition(this.origin);
    this.side.copy(X).applyQuaternion(this.frame);

    const t = Math.max(0, seconds), take = action === 'take', glass = action === 'glass';
    const swing = action !== null && !take;
    const rise = ease(t, 0, LIFT_CONTACT);
    const land = ease(t, .105, LIFT_CONTACT);
    const settle = 1 - ease(t, LIFT_CONTACT + .035, LIFT_DURATION);
    const wind = swing ? ease(t, 0, .108) * (1 - land) : 0;
    const reach = swing ? land * settle : 0;
    const recoil = action === 'blocked' || glass
      ? (glass ? .72 : 1) * ease(t, LIFT_CONTACT, .302) * (1 - ease(t, .302, .52)) : 0;
    const follow = action === 'release'
      ? ease(t, LIFT_CONTACT, .34) * (1 - ease(t, .34, LIFT_DURATION)) : 0;
    const grab = take ? rise * (1 - ease(t, LIFT_CONTACT, LIFT_DURATION)) : 0;
    const bram = held === 'bram';
    const lean = (glass ? .155 : .25) * reach - .07 * wind + (bram ? .32 : .15) * grab - .095 * recoil + .055 * follow;
    const twist = .24 * reach - .31 * wind + .16 * grab + .17 * follow;
    this.rotate(this.b.Hips, this.turn.setFromAxisAngle(this.side, lean));
    this.rotate(this.b.Torso, this.turn.setFromAxisAngle(Y, twist));
    this.rotate(this.b.Head, this.turn.setFromAxisAngle(Y, -.65 * twist));
    this.rotate(this.b.Head, this.turn.setFromAxisAngle(this.side, .14 * wind + (glass ? -.19 : .075) * reach));

    // Follow the shoulder between gestures, including a crouch or a moving platform.
    const shoulder = this.b.UpperArmR.getWorldPosition(this.u).y - this.origin.y;
    const rest = shoulder - .305;
    const top = bram ? .51 : .35, edge = bram ? .12 : .13;
    const angle = glass ? .94 : bram ? 1.9 : 2.03;
    const centre = glass ? 1.3 : action === 'work' ? .82 : .6;
    const contact = centre - top * Math.cos(angle) + edge * Math.sin(angle);
    const tilt = 1.06 - .92 * wind + (angle - 1.06) * reach - .48 * recoil + (bram ? 1.18 : -.9) * grab;
    const x = -.35 - .079 * wind + .186 * reach + .182 * grab - .075 * recoil + .086 * follow;
    const y = rest + (1.235 - rest) * wind + (contact - rest) * reach + .126 * recoil + ((bram ? .86 : 1.225) - rest) * grab;
    const z = .266 - .106 * wind + .353 * reach - .132 * recoil + .322 * grab + .035 * follow;
    this.reach(false, x, y, z, tilt, 1);
    // Use the solved palm, including at the reach limit. The prop stays in metres independently
    // of the kit scale and the hand proportions. Local +X faces forward, +Y runs up, +Z is right.
    const fist = this.b.FistR;
    const at = this.v.copy(HAND).applyQuaternion(fist.getWorldQuaternion(this.palm)).add(fist.getWorldPosition(this.u));
    this.prop.makeRotationFromQuaternion(this.local.copy(this.frame).multiply(this.turn.setFromAxisAngle(X, tilt)).multiply(PROP_FRAME));
    this.prop.setPosition(at);
    this.carrying = true;
    const brace = Math.max(reach, wind, grab);
    this.reach(true, .26, .93 + wind * .12, .29 + .11 * grab, .26, brace);
  }
}
