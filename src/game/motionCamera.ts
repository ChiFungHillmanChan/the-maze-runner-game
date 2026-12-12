import { CONFIG } from '../config';

/** Presentation only. No camera impulse is fed back into player position or aiming. */
export class MotionCamera {
  widen = 0;
  lift = 0;
  private shock = 0;
  private age = Infinity;

  lock(strength: number): void {
    this.shock = Math.min(1, strength);
    this.age = 0;
  }

  step(dt: number, speed: number, landingAge: number, fixed: boolean): void {
    if (fixed) {
      this.age = Infinity;
      this.widen = this.lift = 0;
      return;
    }
    const { walk, sprint } = CONFIG.PLAYER;
    const target = 3 * Math.min(1, Math.max(0, (speed - walk) / (sprint - walk)));
    this.widen += (target - this.widen) * (1 - Math.exp(-dt * 7));
    if (this.widen < 0.001) this.widen = 0;
    this.age += dt;
    const dip = landingAge < 0.22 ? -0.035 * Math.sin(Math.PI * landingAge / 0.22) ** 2 : 0;
    const kick = this.age < 0.2 ? this.shock * 0.018 * Math.sin(75 * this.age) * Math.exp(-14 * this.age) : 0;
    this.lift = dip + kick;
  }
}
