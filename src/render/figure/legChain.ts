import * as THREE from 'three';
import { FOOT_DOWN, type FootMotion } from '../footfall';

const VERTICAL = new THREE.Vector3(0, 1, 0);
const LIMIT = 1.17; // Max angle, in radians, between hips' travel direction and a planted boot.

/** A standing turn is a pair of short steps, not a walking cycle. Keep both
 * boot bearings relative to the root. Subtracting its turn holds a planted
 * foot in the yard (or on the moving floor) without tracking world positions. */
export class TurnSteps {
  private last = NaN;
  private left = 0;
  private right = 0;
  private tuckedLeft = 0;
  private tuckedRight = 0;
  private swing = 0; // +1 left, -1 right
  private elapsed = 0;
  private duration = 0;
  private start = 0;
  private target = 0;
  private lift = 0;
  private gaze = 0;
  private weight = 0;
  private readonly rotation = new THREE.Quaternion();

  reset(yaw = NaN): void {
    this.last = yaw;
    this.tuckedLeft = this.tuckedRight = 0;
    this.left = this.right = this.swing = this.lift = this.gaze = this.weight = 0;
  }

  /** No allocations or leg solve for a still figure facing the same way. */
  advance(yaw: number, dt: number, standing: boolean, leaving = false): boolean {
    const diff = yaw - this.last;
    this.last = yaw;
    if (!standing) {
      if (leaving && this.weight > 0) {
        this.weight = Math.max(0, this.weight - dt / .10);
        if (this.weight > 0) return true;
      }
      this.reset(yaw);
      return false;
    }
    if (!dt || !Number.isFinite(diff)) return this.weight > 0;
    const turn = diff === 0 ? 0 : Math.atan2(Math.sin(diff), Math.cos(diff));
    if (Math.abs(turn) > .8 || dt > .15) {
      this.reset();
      return false;
    }
    if (!turn && !this.swing && !this.gaze) return this.weight > 0;
    const rate = turn / dt;
    const lead = THREE.MathUtils.clamp(rate * .095, -.40, .40);
    this.gaze += (lead - this.gaze) * (1 - Math.exp(-13 * dt));
    if (Math.abs(this.gaze) < .0001) this.gaze = 0;
    this.left -= turn;
    this.right -= turn;
    if (!this.swing && Math.max(Math.abs(this.left), Math.abs(this.right)) > (turn ? .20 : .35)) {
      // Open with the inside boot, then bring the trailing one through.
      this.swing = Math.abs(this.left) === Math.abs(this.right)
        ? -Math.sign(this.left) : Math.abs(this.left) > Math.abs(this.right) ? 1 : -1;
      this.start = this.swing > 0 ? this.left : this.right;
      this.duration = THREE.MathUtils.clamp(.65 / Math.abs(rate), .095, .21);
      this.elapsed = 0;
    } else {
      this.start -= turn;
      this.target -= turn;
    }
    if (this.swing) {
      this.elapsed += dt;
      const t = Math.min(1, this.elapsed / this.duration);
      // Aim into the turn, but commit the touchdown before lowering the heel.
      if (t - dt / this.duration < .67) {
        const travel = rate * Math.max(0, this.duration - this.elapsed);
        const planted = this.swing > 0 ? this.right : this.left;
        const support = this.swing * THREE.MathUtils.clamp(planted - travel, -LIMIT, LIMIT);
        // Leave room between the toes on the closing step and between the
        // heels on the opening step, even if a fast look forces a pivot.
        const aim = this.swing * THREE.MathUtils.clamp(rate * .06, -.31, .31);
        const target = travel + this.swing * THREE.MathUtils.clamp(aim, support - .74, support + 1.55);
        if (this.elapsed === dt) this.target = target;
        else this.target += (target - this.target) * (1 - Math.exp(-20 * dt));
      }
      const sweep = THREE.MathUtils.smoothstep(t, .10, .90);
      const flight = this.start + (this.target - this.start) * sweep;
      // If the camera reverses after committing the step, bound the actual
      // separation as well. Only the lifted foot can change its bearing.
      const other = this.swing > 0 ? this.right : this.left;
      const gap = THREE.MathUtils.clamp(this.swing * (flight - other), -.82, 1.78);
      const angle = other + this.swing * gap;
      if (this.swing > 0) {
        this.left = angle;
        this.tuckedLeft = Math.max(this.tuckedLeft, sweep);
      } else {
        this.right = angle;
        this.tuckedRight = Math.max(this.tuckedRight, sweep);
      }
      this.lift = this.swing * Math.sin(Math.PI * t) ** 2;
      if (t >= 1) this.swing = this.lift = 0;
    }
    // A fast camera flick can outrun a step. Allow a pivot before crossing legs.
    this.left = THREE.MathUtils.clamp(this.left, -LIMIT, LIMIT);
    this.right = THREE.MathUtils.clamp(this.right, -LIMIT, LIMIT);
    this.weight = 1;
    return true;
  }

  apply(body: THREE.Object3D, torso: THREE.Object3D, head: THREE.Object3D, left: LegChain, right: LegChain): void {
    const w = THREE.MathUtils.smoothstep(this.weight, 0, 1);
    const lift = this.lift * w;
    // In a crouch the last stride may still be wide. Gather each boot
    // under its hip on the first lift, leaving its partner planted.
    left.foot.position.z += (-.045 - left.foot.position.z) * this.tuckedLeft * w;
    right.foot.position.z += (-.045 - right.foot.position.z) * this.tuckedRight * w;
    this.place(left.foot, this.left * w, Math.max(0, lift));
    this.place(right.foot, this.right * w, Math.max(0, -lift));
    body.position.x -= .065 * lift;
    body.position.y -= .025 * Math.abs(lift) + .044 * w * Math.max(this.left ** 2, this.right ** 2);
    // Look into the turn while the hips follow the loaded boot. The
    // shoulders catch up a little later, carrying both arms with them.
    const hips = (.26 * (this.left + this.right) - .42 * this.gaze) * w;
    body.quaternion.premultiply(this.rotation.setFromAxisAngle(VERTICAL, hips));
    torso.quaternion.premultiply(this.rotation.setFromAxisAngle(VERTICAL, -hips - .36 * this.gaze * w));
    head.quaternion.premultiply(this.rotation.setFromAxisAngle(VERTICAL, this.gaze * w));
    left.solve(true, .40 * (hips + this.left * w));
    right.solve(true, .40 * (hips + this.right * w));
  }

  private place(boot: THREE.Object3D, angle: number, height: number): void {
    this.rotation.setFromAxisAngle(VERTICAL, angle);
    boot.position.applyQuaternion(this.rotation);
    boot.position.y += .088 * height;
    boot.quaternion.premultiply(this.rotation);
  }
}

// The rig has independent foot targets. Share the same two-bone solve between the
// player's procedural poses and the nearby cast, including when the path curves.
export class LegChain {
  private readonly hip = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly knee = new THREE.Vector3();
  private readonly pole = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly thigh = new THREE.Quaternion();
  private readonly shin = new THREE.Quaternion();
  protected readonly swing = new THREE.Quaternion();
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

  private readonly anchor = new THREE.Vector3();
  private offsetX = 0;
  private offsetZ = 0;
  private offsetYaw = 0;
  private remaining = 0;
  private heading = 0;
  private lastHeading = NaN;
  private lead = 0;
  private age = Infinity;
  private pace: FootMotion | null = null;

  release(): void {
    this.remaining = 0;
    this.pace = null;
    this.lastHeading = NaN;
    this.lead = 0;
  }

  /** Keep the local correction briefly when the player brakes or takes off
   * mid-turn. A cut or teleport uses release() instead. */
  easeOut(dt: number): void {
    this.pace = null;
    this.lastHeading = NaN;
    this.lead = 0;
    if (!this.remaining) return;
    this.remaining = Math.max(0, this.remaining - dt / .09);
    const w = THREE.MathUtils.smoothstep(this.remaining, 0, 1);
    this.foot.position.x += this.offsetX * w;
    this.foot.position.z += this.offsetZ * w;
    this.foot.quaternion.premultiply(this.swing.setFromAxisAngle(VERTICAL, this.offsetYaw * w));
  }

  ride(x: number, z: number): void {
    this.anchor.x += x;
    this.anchor.z += z;
  }

  /** Hold the contact point and the boot's heading in the yard until toe-off.
   * Preserve the baked vertical roll. As the foot lifts, fade back to the clip
   * before the next swing. Sharp reversals must not drag a foot across the other. */
  plant(root: THREE.Object3D, pace: FootMotion, phase: number, side: 0 | 1, end: number, dt: number): void {
    const since = phase - FOOT_DOWN[pace][side];
    const age = since < 0 ? since + 1 : since;
    const pos = this.foot.position, x = pos.x, z = pos.z;
    // During the swing, aim a walking boot a little way into the bend. This
    // gives the inside knee room as the hips turn over the planted foot.
    if (dt > 0 && Number.isFinite(this.lastHeading)) {
      const change = root.rotation.y - this.lastHeading;
      const rate = Math.atan2(Math.sin(change), Math.cos(change)) / dt;
      const aim = THREE.MathUtils.clamp(rate * (pace === 'jog' ? .035 : .08), -.26, .26);
      this.lead += (aim - this.lead) * (1 - Math.exp(-16 * dt));
    }
    this.lastHeading = root.rotation.y;
    if (age > end + .12) {
      this.pace = null;
      this.offsetYaw = this.lead * THREE.MathUtils.smoothstep(age, .8, 1);
      pos.applyQuaternion(this.swing.setFromAxisAngle(VERTICAL, this.offsetYaw));
    } else if (pace !== this.pace || age < this.age) {
      this.pace = pace;
      const turn = age < .1 ? this.lead : 0;
      this.offsetYaw = turn;
      pos.applyQuaternion(this.swing.setFromAxisAngle(VERTICAL, turn));
      this.heading = root.rotation.y + turn;
      this.anchor.copy(pos).multiplyScalar(root.scale.x).applyQuaternion(root.quaternion).add(root.position);
    } else {
      const weight = 1 - THREE.MathUtils.smoothstep(age, end, end + .12);
      const delta = this.direction.subVectors(this.anchor, root.position)
        .applyQuaternion(this.swing.copy(root.quaternion).invert()).divideScalar(root.scale.x).sub(pos);
      delta.y = 0;
      delta.clampLength(0, .32);
      pos.addScaledVector(delta, weight);
      const sign = side === 0 ? 1 : -1;
      pos.x = sign * Math.max(.055, sign * pos.x);
      const angle = this.heading - root.rotation.y;
      const yaw = THREE.MathUtils.clamp(Math.atan2(Math.sin(angle), Math.cos(angle)), -.72, .72);
      this.offsetYaw = yaw * weight;
    }
    this.foot.quaternion.premultiply(this.swing.setFromAxisAngle(VERTICAL, this.offsetYaw));
    this.age = age;
    this.offsetX = pos.x - x;
    this.offsetZ = pos.z - z;
    this.remaining = 1;
  }

  /** Two rigid bones meet at the knee, on the forward side of the hip–ankle line.
   * Preserve the clip's twist while turning the thigh and shin onto those two lines. */
  solve(grounded = false, yaw = 0): void {
    const { pelvis, upper, lower, foot, hip, knee, direction, pole, thigh, shin, swing, from, to } = this;
    hip.copy(upper.position).applyQuaternion(pelvis.quaternion).add(pelvis.position);
    const a = lower.position.length(), b = this.ankle.length();
    direction.copy(foot.position).sub(hip);
    const reach = a + b - .001;
    if (grounded && direction.lengthSq() > reach * reach && Math.abs(direction.y) < reach) {
      // At full extension shorten the horizontal stride. Projecting onto the
      // whole sphere would lift the supporting foot before its partner lands.
      const scale = Math.sqrt((reach * reach - direction.y * direction.y) /
        (direction.x * direction.x + direction.z * direction.z));
      direction.x *= scale;
      direction.z *= scale;
    }
    const d = THREE.MathUtils.clamp(direction.length(), Math.abs(a - b) + 0.001, reach);
    direction.normalize();
    foot.position.copy(hip).addScaledVector(direction, d);
    if (yaw) pole.set(Math.sin(yaw), 0, Math.cos(yaw));
    else pole.set(0, 0, 1);
    pole.addScaledVector(direction, -direction.dot(pole)).normalize();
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
