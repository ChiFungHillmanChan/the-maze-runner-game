import { CONFIG } from '../config';
import { resolveCircle, type BoxSource } from './collision';
import { GRAVITY, flyStep, startJump, type Flight } from './jump';
import { effort, lookOnly, maySprint, stepPlayer, type GroundDrive, type MoveInput, type PlayerState } from './player';

const P = CONFIG.PLAYER, J = CONFIG.JUMP;
const TICK = 1 / 120;
export const HOP_SECONDS = 0.72;
const BRAKE = P.sprint / 0.16;
const START = P.walk / 0.16;
const BURST = (P.sprint - P.walk) / 0.28;
const EPS = 1e-9;

/** Transient per-run state. No velocity, pending presses or contacts cross a load or teleport. */
export class Locomotion implements GroundDrive {
  vx = 0;
  vz = 0;
  running = false;
  flight: Flight | null = null;
  landingAge = Infinity;
  launched = false;
  landed = false;
  impact = false;
  normalX = 0;
  normalZ = 0;
  distance = 0;
  ticks = 0;
  private remainder = 0;
  private blockedFor = 0;
  private queued = false;
  private airSprint = false;
  private side = 0;
  private atX = NaN;
  private atZ = NaN;

  constructor(private readonly inertia = true, private readonly hop = HOP_SECONDS) {}

  get speed(): number { return this.flight ? 0 : Math.hypot(this.vx, this.vz); }

  /** Called after applying the top's support displacement. It is never part of the runner's stride. */
  placed(p: PlayerState): void { this.atX = p.x; this.atZ = p.z; }

  hold(): void {
    this.queued = false;
    this.vx = this.vz = this.blockedFor = 0;
    this.running = this.impact = this.landed = this.launched = false;
    this.distance = 0;
  }

  reset(): void {
    this.hold();
    this.remainder = 0;
    this.flight = null;
    this.landingAge = Infinity;
    this.atX = this.atZ = NaN;
  }

  jumpCells(p: PlayerState, sprint: boolean): number {
    const reserve = J.air / (P.sprintSeconds * p.sprintScale);
    return sprint && maySprint(p, this.running) && p.stamina + EPS >= reserve ? J.sprintCells : J.walkCells;
  }

  /** Fixed 120 Hz, at most 12 ticks per frame. Look and button edges are sampled exactly once. */
  step(p: PlayerState, input: Readonly<MoveInput>, boxes: BoxSource, dt: number, look: number, top: boolean, canJump: boolean, ceiling = Infinity): void {
    if (p.x !== this.atX || p.z !== this.atZ) this.reset();
    this.impact = this.landed = this.launched = false;
    this.normalX = this.normalZ = this.distance = 0;
    this.landingAge += dt;
    lookOnly(p, input, look);
    if (!top && ceiling < CONFIG.PEOPLE.height + GRAVITY * this.hop ** 2 / 8 + 0.05) canJump = false;
    if (!canJump) this.queued = false;
    if (!this.flight && input.crouch) p.crouched = !p.crouched;
    if (!input.sprint) p.winded = false;
    else if (!this.flight) p.crouched = false;
    if (input.jump && canJump && (!this.flight || this.flight.duration - this.flight.t <= 0.1 + EPS)) this.queued = true;
    if (this.queued && !this.flight) this.launch(p, input, top);
    const held = input.crouch ? { ...input, crouch: false } : input;
    this.remainder += Math.min(0.1, dt);
    for (let i = 0; i < 12 && this.remainder + EPS >= TICK; i++) {
      this.remainder -= TICK;
      this.ticks++;
      let ground = TICK;
      if (this.flight) {
        const long = this.flight.long;
        ground -= this.airStep(p, held, boxes, TICK);
        // The story resolves support at the exact wall-top endpoint before we can walk again.
        if (long && this.landed) break;
      }
      if (ground > EPS) stepPlayer(p, held, boxes, ground, 0, this);
    }
    this.placed(p);
  }

  /** Approach a target velocity at bounded acceleration. Brake through reversals, slide at tangency. */
  advance(p: PlayerState, boxes: BoxSource, dt: number, tx: number, tz: number): boolean {
    const vx = this.vx, vz = this.vz;
    const dv = Math.hypot(tx - vx, tz - vz), speed = Math.hypot(vx, vz);
    const dot = tx * vx + tz * vz;
    const braking = dot < 0 || speed > Math.hypot(tx, tz) + EPS || !tx && !tz;
    const turning = dot < 0.9 * speed * Math.hypot(tx, tz);
    const startTime = Math.min(dt, Math.max(0, (P.walk * p.paceScale - speed) / START));
    const change = braking ? BRAKE * dt : turning ? 34 * dt : START * startTime + BURST * (dt - startTime);
    const blend = this.inertia && dv > EPS ? Math.min(1, change / dv) : 1;
    this.vx += (tx - vx) * blend;
    this.vz += (tz - vz) * blend;
    const dx = (this.inertia ? (vx + this.vx) / 2 : tx) * dt;
    const dz = (this.inertia ? (vz + this.vz) / 2 : tz) * dt;
    const x = p.x + dx, z = p.z + dz;
    const r = resolveCircle(x, z, P.radius, boxes(p.x, p.z));
    const correction = Math.hypot(r.x - x, r.z - z);
    let stride = Math.hypot(dx, dz);
    if (correction > EPS) {
      const nx = this.normalX = (r.x - x) / correction, nz = this.normalZ = (r.z - z) / correction;
      const approach = -(nx * this.vx + nz * this.vz);
      if (approach > 0) {
        this.vx += nx * approach;
        this.vz += nz * approach;
        const tangent = Math.hypot(this.vx, this.vz);
        if (this.running && approach >= P.sprint * 0.7 && tangent < P.sprint * CONFIG.RUNNER_TEST.slamShare) this.impact = true;
      }
      // A moving surface can push further than the intended step. Count only self-propelled travel.
      stride = Math.hypot(dx * nz - dz * nx, Math.max(0, -(dx * nx + dz * nz) - correction));
    }
    this.blockedFor = correction > EPS && stride < 0.3 * dt ? this.blockedFor + dt : 0;
    this.distance += stride;
    p.x = r.x;
    p.z = r.z;
    return this.blockedFor >= 0.12;
  }

  private launch(p: PlayerState, input: MoveInput, top: boolean): void {
    this.queued = false;
    this.launched = true;
    this.blockedFor = this.side = 0;
    const moving = input.forward !== 0 || input.strafe !== 0;
    const boosted = moving && this.jumpCells(p, input.sprint) === J.sprintCells;
    const f = this.flight = startJump(p, input, boosted, top);
    if (f.long) {
      if (boosted) effort(p, J.air, true);
      this.airSprint = boosted;
    } else {
      f.duration = this.hop;
      f.peak = GRAVITY * this.hop ** 2 / 8;
      f.vx = this.vx;
      f.vz = this.vz;
      const speed = Math.hypot(f.vx, f.vz);
      this.airSprint = speed > 0.3 && (this.running || speed > P.walk * p.paceScale + EPS);
    }
    this.vx = this.vz = 0;
    p.noisy = this.airSprint;
    p.crouched = false;
  }

  /** Lateral control rotates existing momentum. It cannot add speed or redirect a standing jump. */
  private airStep(p: PlayerState, input: MoveInput, boxes: BoxSource, dt: number): number {
    const f = this.flight!;
    const used = Math.min(dt, f.duration - f.t);
    if (!f.long) {
      const run = this.airSprint && p.stamina > 0 && p.sprintAllowed;
      effort(p, used, run);
      if (!run) this.airSprint = false;
      const speed = Math.hypot(f.vx, f.vz);
      if (speed > EPS) {
        const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
        const x = input.forward * sin + input.strafe * cos, z = -input.forward * cos + input.strafe * sin;
        const steer = (f.vx * z - f.vz * x) / speed / Math.max(1, Math.hypot(x, z));
        const side = Math.max(-1.4, Math.min(1.4, this.side + steer * 4 * used));
        const turn = (side - this.side) / Math.max(1.4, speed);
        this.side = side;
        const scale = run ? 1 : Math.min(1, Math.max(P.walk * p.paceScale, speed - BRAKE * used) / speed);
        const vx = f.vx, vz = f.vz;
        f.vx = (vx * Math.cos(turn) - vz * Math.sin(turn)) * scale;
        f.vz = (vx * Math.sin(turn) + vz * Math.cos(turn)) * scale;
      }
    }
    const x = p.x, z = p.z;
    const { landed } = flyStep(p, f, f.long ? null : boxes, used);
    if (!f.long) {
      const dx = p.x - x - f.vx * used, dz = p.z - z - f.vz * used;
      const square = dx * dx + dz * dz;
      if (square > EPS * EPS) {
        const into = Math.min(0, (dx * f.vx + dz * f.vz) / square);
        f.vx -= dx * into;
        f.vz -= dz * into;
        if (Math.hypot(f.vx, f.vz) < 0.3) this.airSprint = false;
      }
    }
    p.noisy = this.airSprint;
    if (landed) {
      this.landed = true;
      this.landingAge = 0;
      this.flight = null;
      this.running = this.airSprint && input.sprint;
      if (!f.long) { this.vx = f.vx; this.vz = f.vz; }
    }
    return used;
  }
}
