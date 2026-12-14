import * as THREE from 'three';
import { FOOT_DOWN, type FootMotion } from '../footfall';

const VERTICAL = new THREE.Vector3(0, 1, 0);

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
  solve(grounded = false): void {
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
