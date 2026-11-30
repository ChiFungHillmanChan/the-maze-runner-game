import * as THREE from 'three';
import { CONFIG } from '../config';
import type { Husk } from '../core/husk';
import { HuskHerd, NO_RAG, type HerdFigure } from './husk/herd';
import { BURY, CORE_AT, CORE_COLOR, LIGHT_AT as FRAME_LIGHT_AT } from './husk/pure/frame';
import { coreAt } from './husk/pure/joints';
import { HuskMotion } from './husk/pure/motionDriver';
import { SINK_BURIED, motionFor, newMemo, newPlay, resetMemo, type MotionCue } from './husk/pure/motionFor';
import { idlePhase } from './husk/pure/rig';

// The Husk figure: a tall, thin, faceless thing of stone and root with a dim glowing core in its chest. It is built
// facing local -z with its feet at y = 0, so rotation.y = -heading turns it the way its Husk faces. In look C a figure
// draws nothing itself: it is the state (where it stands, its rise, its arms, its pose, its glow) that its pool's herd
// draws (stage 5, H1), so every Husk of a run costs the herd's four draws. Its pose is its own HuskMotion's
// (husk/pure/motionDriver.ts), which husk/pure/motionFor.ts tells what to play each frame from the sim and the night.

/** The core light: small and close, so a Husk reads in the dark without lighting up the corridor. */
export const CORE_LIGHT = 3.0;
export const CORE_RANGE = 6;
/**
 * A pool light's intensity moves in steps of this, 1/48 of CORE_LIGHT (about 2.5 % of a standing Husk's light):
 * three sends a light's colour to every lit program whenever it changes, so six lights pulsing every frame cost about
 * 140 uploads a frame (graphics' heap window); in steps, most frames send none. The core's own glow (the herd's) stays
 * smooth.
 */
export const LIGHT_STEP = CORE_LIGHT / 48;

/** `level` to the nearest LIGHT_STEP: 0 stays 0, and any glow at all gets one step at least, so a glowing figure's light is never dark. */
export function lightStep(level: number): number {
  return level > 0 ? Math.max(LIGHT_STEP, Math.round(level / LIGHT_STEP) * LIGHT_STEP) : 0;
}
/** The light hangs above and ahead of the head: it pools on the floor and walls around the Husk, not inside it. */
const LIGHT_AT = new THREE.Vector3(...FRAME_LIGHT_AT);
/** coreAt's answer for lightPosition: the posed chest core, written in place (the lights' update path allocates nothing). */
const POSED_CORE = new Float64Array(3);
const SHOULDER_Y = 1.97;
const SHOULDER_X = 0.26;

/**
 * Seconds to sink back into the ground at dawn: the motion's dawn sink has buried the figure by then (SINK_BURIED), and
 * the pool takes it back. The rise at nightfall takes CONFIG.HUSK.emerge, as the Husk's own does.
 */
export const SINK_SECONDS = SINK_BURIED;

/**
 * Today's arms (the herd's armL and armR, until it draws the pose): they still swing in the old stop-start rhythm, held
 * a while, then flung to a new angle, though the figure itself no longer lunges. Seconds.
 */
const HOLD_MIN = 0.12;
const HOLD_SPREAD = 0.22;
const BURST_MIN = 0.07;
const BURST_SPREAD = 0.09;
/** Arm swing easing per second: about 0.3 of the way each frame at 60 fps, the same over time at any frame rate. */
const ARM_RATE = 21;
/**
 * The follow: each frame the figure goes toward its Husk no faster than the Husk itself went since the last frame
 * (counted at a chase's speed at most), plus this many metres a second to close a gap. So it walks with its Husk and
 * never bursts; a gap opens only as it gets going (FOLLOW_ACCEL) or when the sim jumps (a wall closing over it sends it
 * to its cell's centre), and this walks it back.
 */
export const CATCH_UP = 1.5;
/**
 * How fast the figure gets going, m/s²: a chase's 5.5 m/s from a stand in 0.18 s (the chase's own fade in from the drop),
 * trailing its Husk by 0.5 m at most as it does, which CATCH_UP then closes; a walk's 2.0 in 0.07 s. It stops when its
 * Husk does: the sim stands still at once, and so does the figure (the motion's state change fades the pose).
 */
export const FOLLOW_ACCEL = 30;
/** A gap this big is a jump (a respawn or a debug move), not a walk: the figure goes straight there, its motion cut hard. */
export const SNAP = 4;
/** The figure turns toward its Husk's heading this fast: about 15 % of the way a frame at 60 fps, and TURN_MAX rad/s at most. */
export const TURN_RATE = 10;
export const TURN_MAX = 6;

/** `a` wrapped into (-pi, pi]. */
function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * One pooled Husk figure. The group stays in the scene all the time; when idle only `body` is hidden. It owns no
 * light (ruling R7): its glow says how bright its core light would be, and HuskPool's few lights go to the figures
 * nearest the player. It owns no mesh either: it is a HerdFigure, read by its pool's herd at render time (H15), so a
 * standalone one draws nothing.
 */
export class HuskMesh extends THREE.Group implements HerdFigure {
  readonly body = new THREE.Group();
  /** Its motion: the pose's driver, seeded with the figure's idle phase in the herd (rig.ts idlePhase of its pool index). */
  readonly motion: HuskMotion;
  /** The herd's pose: the motion's packed pose (motion.packed), the same array every frame, rewritten as it animates. */
  readonly pose: Float32Array;
  /** Its height as a share of the figure's: its person's build (wear). 1 in the pool. */
  size = 1;
  /** Its rag's colour, 0xRRGGBB: its person's (wear). NO_RAG in the pool. */
  rag = NO_RAG;
  /** The arms' pivots at the shoulders: their swing is the herd's armL and armR. */
  private readonly arms: THREE.Object3D[];
  /** 0 underground, 1 standing. */
  private rise = 1;
  /** Its core light's intensity, pulsing, as the last pose left it. */
  private glow = 0;
  private sinking = false;
  /** Its Husk caught the player (seize): it plays the catch. */
  private seized = false;
  /** The story holds its Husk for the trap's burn (burn): it plays the burn. */
  private burning = false;
  /** Today's arms' rhythm: seconds still held, and still flinging. */
  private armHold = 0;
  private armBurst = 0;
  /** Where the arms are swinging to, per arm, picked anew at each fling. */
  private readonly swing = [0, 0];
  private glowPhase = Math.random() * 10;
  /** Where its Husk stood at the last frame: how far the Husk went since is how far the figure may follow. */
  private simX = 0;
  private simZ = 0;
  /** How fast it is going after its Husk, m/s (FOLLOW_ACCEL, CATCH_UP). */
  private speed = 0;
  /** This frame's metres moved and radians turned, for the motion's stride. */
  private moved = 0;
  private turned = 0;
  /** motionFor's cue, memo and answer for this figure: made once, rewritten every frame. */
  private readonly cue: MotionCue = { mode: 'patrol', hold: 0, rising: false, sinking: false, caught: false, burning: false, jumped: false };
  private readonly memo = newMemo();
  private readonly next = newPlay();

  /** `index`: its place in its pool, which fixes its idle phase in the herd (and so its motion's seed). */
  constructor(index = 0) {
    super();
    this.motion = new HuskMotion(idlePhase(index), 'game');
    this.pose = this.motion.packed;
    this.name = 'husk';
    // Today's parts as plain pivots, in today's order (the torso, the core, the left arm and the right one): the herd
    // draws them from this state.
    const torso = new THREE.Object3D(), core = new THREE.Object3D();
    core.position.set(...CORE_AT);
    this.arms = [-1, 1].map((side) => {
      const arm = new THREE.Object3D();
      arm.position.set(side * SHOULDER_X, SHOULDER_Y, 0);
      arm.scale.x = side; // the left arm is the right one mirrored
      return arm;
    });
    this.body.add(torso, core, ...this.arms);
    this.add(this.body);
  }

  // ---- HerdFigure: what the herd reads of it each render

  /** Drawn this frame: its group and its body visible. */
  get shown(): boolean {
    return this.visible && this.body.visible;
  }

  get x(): number {
    return this.position.x;
  }

  get z(): number {
    return this.position.z;
  }

  get yaw(): number {
    return this.rotation.y;
  }

  /** Its body's sink: (rise − 1) · BURY. */
  get bodyY(): number {
    return this.body.position.y;
  }

  get armL(): number {
    return this.arms[0].rotation.x;
  }

  get armR(): number {
    return this.arms[1].rotation.x;
  }

  /** Its glow, 0..1: pulse × rise; 0 underground, idle or hidden. */
  get core(): number {
    return this.lightLevel / CORE_LIGHT;
  }

  /** Its pulse's clock, in its own seconds. */
  get clock(): number {
    return this.glowPhase;
  }

  /** True once a sink has taken it fully underground. */
  get sunk(): boolean {
    return this.sinking && this.rise <= 0;
  }

  /** How bright its core light is now: up to CORE_LIGHT as it stands, pulsing; 0 underground, idle or hidden. */
  get lightLevel(): number {
    return this.body.visible ? this.glow : 0;
  }

  /**
   * Where its core light sits, in its parent's space: LIGHT_AT above and ahead of the head at rest, riding the posed chest
   * (the core where its pose puts it, coreAt, moved by LIGHT_AT − CORE_AT), scaled by its size about its feet as the herd
   * draws it, turned with the figure. The pose sinks it as
   * it rises or sinks: the herd draws a posed figure's height from the pose alone, so bodyY is not added.
   */
  lightPosition(out: THREE.Vector3): THREE.Vector3 {
    const s = Math.sin(this.rotation.y), c = Math.cos(this.rotation.y), k = POSED_CORE;
    coreAt(this.pose, 0, k);
    const q = this.size; // the herd scales the figure about its feet
    const x = (k[0] + LIGHT_AT.x - CORE_AT[0]) * q, y = (k[1] + LIGHT_AT.y - CORE_AT[1]) * q, z = (k[2] + LIGHT_AT.z - CORE_AT[2]) * q;
    return out.set(this.position.x + x * c + z * s, this.position.y + y, this.position.z - x * s + z * c);
  }

  /** Dresses it as its person's Husk (people/husks.ts' look): its rag's colour and its height. idle() takes them off. */
  wear(look: { readonly rag: number; readonly size: number }): void {
    this.rag = look.rag;
    this.size = look.size;
  }

  /** Puts it where `h` stands, still underground, to rise over CONFIG.HUSK.emerge: its motion starts the rise, hard. */
  emerge(h: Husk): void {
    this.position.set(h.x, 0, h.z);
    this.rotation.y = -h.heading;
    this.simX = h.x;
    this.simZ = h.z;
    this.rise = 0;
    this.sinking = this.seized = this.burning = false;
    this.armHold = this.armBurst = 0;
    this.speed = this.moved = this.turned = 0;
    this.body.visible = true;
    resetMemo(this.memo, h.mode);
    this.drive(h, 0, true, true);
    this.dress(0);
  }

  /** Sinks it at dawn over SINK_SECONDS: its motion plays the dawn sink, whatever it was held for. */
  sink(): void {
    this.sinking = true;
    this.seized = this.burning = false;
    this.armBurst = 0;
  }

  /** Its Husk caught the player: its motion plays the catch, and nothing else until it is back in the pool. */
  seize(): void {
    this.seized = true;
  }

  /** The story holds its Husk for the trap's burn (on), or lets go of it: its motion plays the burn while it is held. */
  burn(on: boolean): void {
    this.burning = on;
  }

  /** Back to the pool: body hidden, glow out, its person's rag and height taken off. */
  idle(): void {
    this.body.visible = false;
    this.size = 1;
    this.rag = NO_RAG;
    this.sinking = this.seized = this.burning = false;
    this.rise = 0;
    this.glow = 0;
    resetMemo(this.memo);
  }

  // ---- the figure's update path (nothing in it makes an array, object, closure or string)

  /**
   * Advances the figure by dt seconds after `h`: it follows its Husk (unless sinking), its motion plays what motionFor
   * says and moves on by what the figure did, and today's height, arms and glow are posed. Cosmetic, so Math.random is
   * allowed (today's arms).
   */
  animate(h: Husk, dt: number): void {
    if (!this.body.visible) return;
    const rising = !this.sinking && this.rise < 1; // as it stood at the frame's start, so a long first frame still rises
    this.rise = this.sinking ? Math.max(0, this.rise - dt / SINK_SECONDS) : Math.min(1, this.rise + dt / CONFIG.HUSK.emerge);
    let jumped = false;
    if (this.sinking) this.moved = this.turned = 0;
    else {
      jumped = this.follow(h, dt);
      this.swingArms(dt);
    }
    this.drive(h, dt, rising, jumped);
    this.glowPhase += dt;
    this.dress(dt);
  }

  /**
   * After `h`: toward it, getting going at FOLLOW_ACCEL up to as fast as `h` went since the last frame plus CATCH_UP, and
   * turning toward its heading (TURN_RATE, TURN_MAX); straight onto it past SNAP, which is a jump (true). Sets moved
   * and turned.
   */
  private follow(h: Husk, dt: number): boolean {
    const p = this.position;
    const dx = h.x - p.x, dz = h.z - p.z, gap = Math.sqrt(dx * dx + dz * dz);
    const sx = h.x - this.simX, sz = h.z - this.simZ;
    this.simX = h.x;
    this.simZ = h.z;
    if (gap > SNAP) {
      p.set(h.x, 0, h.z);
      this.rotation.y = -h.heading;
      this.speed = this.moved = this.turned = 0;
      return true;
    }
    let step = 0;
    if (dt > 0) {
      const went = Math.min(Math.sqrt(sx * sx + sz * sz), CONFIG.HUSK.chase * dt);
      this.speed = Math.min(this.speed + FOLLOW_ACCEL * dt, went / dt + CATCH_UP);
      step = Math.min(gap, this.speed * dt);
      this.speed = step / dt; // on its Husk short of its reach, it went only as fast as that
    }
    if (step > 0) p.set(p.x + (dx / gap) * step, 0, p.z + (dz / gap) * step);
    const most = TURN_MAX * dt;
    const turn = Math.min(most, Math.max(-most, wrapAngle(-h.heading - this.rotation.y) * (1 - Math.exp(-TURN_RATE * dt))));
    this.rotation.y += turn;
    this.moved = step;
    this.turned = Math.abs(turn);
    return false;
  }

  /** Today's arms' rhythm: held a while, then flung toward a new swing. */
  private swingArms(dt: number): void {
    if (this.armBurst <= 0) {
      this.armHold -= dt;
      if (this.armHold > 0) return;
      this.armBurst = BURST_MIN + Math.random() * BURST_SPREAD;
      this.swing[0] = -0.4 + Math.random() * 0.6;
      this.swing[1] = -0.4 + Math.random() * 0.6;
    }
    this.armBurst -= dt;
    if (this.armBurst <= 0) this.armHold = HOLD_MIN + Math.random() * HOLD_SPREAD;
  }

  /** The frame's motion: motionFor's word on the Husk and the figure, then the driver on by what the figure did (pose). */
  private drive(h: Husk, dt: number, rising: boolean, jumped: boolean): void {
    const c = this.cue, m = this.motion, next = this.next;
    c.mode = h.mode;
    c.hold = h.hold;
    c.rising = rising;
    c.sinking = this.sinking;
    c.caught = this.seized;
    c.burning = this.burning;
    c.jumped = jumped;
    const played = motionFor(c, this.memo, m.state, next);
    if (played) m.play(next.state, next.hard, next.rate);
    // A frame of no time (a pause, a scene's held night) leaves the pose as it stands: posed at speed 0, a stride would
    // fold. A hard cut is posed at once (emerge's rise, in its burrow).
    if (dt > 0 || (played && next.hard)) m.update(dt, this.moved, this.turned);
  }

  /** Today's state: height out of the ground, the arms swinging (wide in a fling, settling while held), the core's pulse. */
  private dress(dt: number): void {
    this.body.position.y = (this.rise - 1) * BURY;
    const ease = 1 - Math.exp(-ARM_RATE * dt), wide = this.armBurst > 0;
    for (let i = 0; i < 2; i++) {
      const arm = this.arms[i];
      arm.rotation.x += ((wide ? this.swing[i] : this.swing[i] * 0.3) - arm.rotation.x) * ease;
      arm.rotation.z = (i === 0 ? -1 : 1) * 0.08;
    }
    const pulse = 0.82 + 0.12 * Math.sin(this.glowPhase * 2.3) + 0.06 * Math.sin(this.glowPhase * 7.1);
    this.glow = this.rise <= 0 ? 0 : CORE_LIGHT * this.rise * pulse;
  }

  // ---- end of the figure's update path
}

/** A Husk figure, standing; its glow comes up once it animates. `index`: its place in its pool (its idle phase). */
export function buildHuskMesh(index = 0): HuskMesh {
  return new HuskMesh(index);
}

/**
 * Moves `g` after its Husk, as fast as its Husk goes, its motion playing what the sim and the night say; rising out of
 * the ground after emerge(), sinking after sink().
 */
export function animateHusk(g: HuskMesh, h: Husk, dt: number): void {
  g.animate(h, dt);
}

/**
 * The indices of the (at most) `n` entries with `lit` set that stand nearest `player`, nearest first; the earlier
 * entry wins a tie. Which figures get HuskPool's lights. It makes its list: the pool's own frame uses nearestLitInto.
 */
export function nearestLit(
  figures: readonly { x: number; z: number; lit: boolean }[], player: { x: number; z: number }, n: number,
): number[] {
  const out = new Array<number>(Math.max(0, n)).fill(0);
  return out.slice(0, nearestLitInto(figures, player, n, out));
}

/** A point on the ground. */
type Ground = { readonly x: number; readonly z: number };
/** nearestLit's view of a figure: where it stands, and whether it glows. */
type Spot = Ground & { readonly lit: boolean };

// ---- the lights' update path (nothing in it makes an array, object, closure or string)

/** The squared distance from `a` to `b` on the ground: the order nearestLitInto ranks by. */
function groundDistSq(a: Ground, b: Ground): number {
  const dx = a.x - b.x, dz = a.z - b.z;
  return dx * dx + dz * dz;
}

/**
 * nearestLit into `out` (at least `n` long, made once by its owner): its first entries are the indices, and the count
 * is returned; the rest of `out` is left as it was. Insertion into the short sorted list: ahead of every entry farther
 * off, behind every one as near or nearer, the last falling off once `n` are held.
 */
export function nearestLitInto(figures: readonly Spot[], player: Ground, n: number, out: number[]): number {
  let count = 0;
  for (let i = 0; i < figures.length; i++) {
    if (!figures[i].lit) continue;
    const d = groundDistSq(figures[i], player);
    let k = count;
    while (k > 0 && groundDistSq(figures[out[k - 1]], player) > d) k--;
    if (k >= n) continue;
    for (let j = count < n ? count : n - 1; j > k; j--) out[j] = out[j - 1];
    out[k] = i;
    if (count < n) count++;
  }
  return count;
}

// ---- end of the lights' update path

/**
 * A fixed set of figures and `lights` point lights (the run's huskLights, read at its build; CONFIG.HUSKS.lights by
 * default, and never more), all added to `parent` up front, so the scene's light count never changes in the run,
 * whatever the pool's size (rulings R12, R7). acquire() is null once every figure is out.
 *
 * The figures are drawn by one herd (stage 5, H1), its root added to `parent` after the figures and the lights. The
 * herd reads the figures in its root's own updateMatrixWorld, which three's render() calls before projection uploads
 * the slots (H15), and places the lights there too (onSync), so a figure hidden or moved anywhere in the frame is drawn,
 * and lit, as it is on that frame's render. The lights are walked before the herd's root, so each refreshes its own
 * matrixWorld as it is placed.
 */
export class HuskPool {
  readonly size: number;
  private readonly all: HuskMesh[];
  private readonly free: HuskMesh[];
  private readonly lights: THREE.PointLight[];
  /** The figure lights[k] is on, null when it is dark. */
  private readonly litBy: (HuskMesh | null)[];
  /** nearestLit's view of every figure, refreshed in place by placeLights. */
  private readonly spots: { x: number; z: number; lit: boolean }[];
  /** The figures the lights go to, nearest first (nearestLitInto's list): made once, one entry a light. */
  private readonly lit: number[];
  /** Every figure of the pool, drawn. */
  private readonly herd: HuskHerd;
  /** Where the player stood at the last updateLights: the lights go to the figures nearest it. */
  private readonly player = { x: 0, z: 0 };

  constructor(parent: THREE.Object3D, size: number, lights: number = CONFIG.HUSKS.lights) {
    this.size = size;
    this.all = Array.from({ length: size }, (_, i) => {
      const m = buildHuskMesh(i); // its place in the herd's list, so its motion's seed is its idle phase there
      m.idle();
      parent.add(m);
      return m;
    });
    this.free = [...this.all].reverse();
    this.spots = this.all.map(() => ({ x: 0, z: 0, lit: false }));
    this.lights = Array.from({ length: Math.min(CONFIG.HUSKS.lights, Math.max(1, Math.floor(lights))) }, () => {
      const l = new THREE.PointLight(CORE_COLOR, 0, CORE_RANGE, 2);
      l.name = 'huskLight';
      l.castShadow = false;
      parent.add(l);
      return l;
    });
    this.litBy = this.lights.map(() => null);
    this.lit = this.lights.map(() => 0);
    const all = this.all;
    this.herd = new HuskHerd(size, () => all);
    this.herd.onSync = () => this.placeLights();
    parent.add(this.herd.root);
  }

  /**
   * Once per drawn frame, after the figures animate: records where the player is, nothing more. The render's own sync
   * packs the herd and places the lights from it, as the figures are then (one pack a drawn frame); nothing reads
   * either between here and the render.
   */
  updateLights(player: { x: number; z: number }): void {
    this.player.x = player.x;
    this.player.z = player.z;
  }

  // ---- the lights' update path, the pool's part (nothing in it makes an array, object, closure or string)

  /**
   * The lights go to the glowing figures (shown, out of the ground) nearest the player last heard, each placed and
   * pulsing as that figure's own light would; the lights left over are dark. Run in the herd's sync (onSync).
   */
  private placeLights(): void {
    const all = this.all, spots = this.spots, lights = this.lights, lit = this.lit;
    for (let i = 0; i < all.length; i++) {
      const m = all[i], s = spots[i];
      s.x = m.position.x;
      s.z = m.position.z;
      s.lit = m.lightLevel > 0;
    }
    const count = nearestLitInto(spots, this.player, lights.length, lit);
    for (let k = 0; k < lights.length; k++) {
      const l = lights[k], m = k < count ? all[lit[k]] : null;
      this.litBy[k] = m;
      l.intensity = m ? lightStep(m.lightLevel) : 0; // in steps: an unchanged light uploads nothing
      if (m) m.lightPosition(l.position);
      l.updateMatrixWorld(); // the scene's walk may have passed it already this render
    }
  }

  // ---- end of the lights' update path, the pool's part

  acquire(): HuskMesh | null {
    return this.free.pop() ?? null;
  }

  /** Back to the pool, idle; a light on it goes dark at once rather than at the next updateLights. */
  release(m: HuskMesh): void {
    m.idle();
    this.litBy.forEach((on, k) => {
      if (on !== m) return;
      this.lights[k].intensity = 0;
      this.litBy[k] = null;
    });
    if (!this.free.includes(m)) this.free.push(m);
    this.herd.sync(this.all);
  }

  /** Shows every figure's body (or puts the idle ones back), so renderer.compile sees the Husk materials. */
  revealAll(on: boolean): void {
    for (const m of this.all) if (this.free.includes(m)) m.body.visible = on;
    this.herd.sync(this.all);
  }

  /**
   * Frees the herd: its root out of `parent` first, then the herd's own buffers (HuskHerd.dispose), never the session's
   * Husk materials, their sets or the shape, so the next run's pool draws on them as they are. A second call does nothing.
   */
  dispose(): void {
    this.herd.root.removeFromParent();
    this.herd.dispose();
  }
}
