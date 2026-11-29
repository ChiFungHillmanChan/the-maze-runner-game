import * as THREE from 'three';
import { CONFIG } from '../config';
import type { Husk } from '../core/husk';
import { HuskHerd, type HerdFigure } from './husk/herd';
import { BURY, CORE_AT, CORE_COLOR, LIGHT_AT as FRAME_LIGHT_AT } from './husk/pure/frame';

// The Husk figure: a tall, thin, faceless thing of stone and root with a dim glowing core in its chest. It is built
// facing local -z with its feet at y = 0, so rotation.y = -heading turns it the way its Husk faces. In look C a figure
// draws nothing itself: it is the state (where it stands, its rise, its arms, its glow) that its pool's herd draws
// (stage 5, H1), so every Husk of a run costs the herd's four draws.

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
const SHOULDER_Y = 1.97;
const SHOULDER_X = 0.26;

/** Seconds to sink back into the ground at dawn. The rise at nightfall takes CONFIG.HUSK.emerge, as the Husk's own does. */
export const SINK_SECONDS = 2;

/** Jerky motion: the figure holds still, then lunges toward where its Husk really is. Seconds and metres. */
const HOLD_MIN = 0.12;
const HOLD_SPREAD = 0.22;
const BURST_MIN = 0.07;
const BURST_SPREAD = 0.09;
const BURST_SPEED = 13;
/** The figure never trails its Husk by more than this: a hold ends early once the gap grows past it. */
export const MAX_LAG = 0.6;
/**
 * Within this many metres of the player the allowed lag shrinks, down to CATCH_LAG at the catch distance, so the
 * figure stands where its Husk does when it catches the player (it would look 1.6 m off at MAX_LAG).
 */
export const CLOSE_RANGE = 4;
export const CATCH_LAG = 0.1;
/** Arm swing easing per second: about 0.3 of the way each frame at 60 fps, the same over time at any frame rate. */
const ARM_RATE = 21;
/** A gap this big is a jump (a wall snap-back or a respawn), not a walk: the figure goes straight there. */
const SNAP = 4;
const TURN_RATE = 18;

const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** How far the figure may trail its Husk when the Husk is `toPlayer` metres from the player. */
export function lagLimit(toPlayer: number): number {
  const u = (toPlayer - CONFIG.HUSK.catchDist) / (CLOSE_RANGE - CONFIG.HUSK.catchDist);
  return CATCH_LAG + (MAX_LAG - CATCH_LAG) * Math.min(1, Math.max(0, u));
}

/**
 * One pooled Husk figure. The group stays in the scene all the time; when idle only `body` is hidden. It owns no
 * light (ruling R7): its glow says how bright its core light would be, and HuskPool's few lights go to the figures
 * nearest the player. It owns no mesh either: it is a HerdFigure, read by its pool's herd at render time (H15), so a
 * standalone one draws nothing.
 */
export class HuskMesh extends THREE.Group implements HerdFigure {
  readonly body = new THREE.Group();
  /** The arms' pivots at the shoulders: their swing is the herd's armL and armR. */
  private readonly arms: THREE.Object3D[];
  /** 0 underground, 1 standing. */
  private rise = 1;
  /** Its core light's intensity, pulsing, as the last pose left it. */
  private glow = 0;
  private sinking = false;
  private hold = 0;
  private burst = 0;
  /** Where the arms are swinging to, per arm, picked anew at each lunge. */
  private readonly swing = [0, 0];
  private glowPhase = Math.random() * 10;

  constructor() {
    super();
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
   * Where its core light sits, in its parent's space: LIGHT_AT above and ahead of the head, turned with the figure and
   * sunk with it while it rises or sinks.
   */
  lightPosition(out: THREE.Vector3): THREE.Vector3 {
    const s = Math.sin(this.rotation.y), c = Math.cos(this.rotation.y);
    return out.set(
      this.position.x + LIGHT_AT.x * c + LIGHT_AT.z * s,
      this.position.y + LIGHT_AT.y + this.body.position.y,
      this.position.z - LIGHT_AT.x * s + LIGHT_AT.z * c,
    );
  }

  /** Puts it where `h` stands, still underground, to rise over EMERGE_SECONDS. */
  emerge(h: Husk): void {
    this.position.set(h.x, 0, h.z);
    this.rotation.y = -h.heading;
    this.rise = 0;
    this.sinking = false;
    this.hold = this.burst = 0;
    this.body.visible = true;
    this.pose(false, 0);
  }

  sink(): void {
    this.sinking = true;
    this.burst = 0;
  }

  /** Back to the pool: body hidden, glow out. */
  idle(): void {
    this.body.visible = false;
    this.sinking = false;
    this.rise = 0;
    this.glow = 0;
  }

  /**
   * Advances the figure by dt seconds toward `h`; given the player's position, it keeps closer as `h` closes in.
   * Cosmetic, so Math.random is allowed.
   */
  animate(h: Husk, dt: number, player?: { x: number; z: number }): void {
    if (!this.body.visible) return;
    this.rise = this.sinking ? Math.max(0, this.rise - dt / SINK_SECONDS) : Math.min(1, this.rise + dt / CONFIG.HUSK.emerge);
    if (!this.sinking) this.follow(h, dt, player ? lagLimit(Math.hypot(h.x - player.x, h.z - player.z)) : MAX_LAG);
    this.glowPhase += dt;
    this.pose(this.burst > 0, dt);
  }

  /** Stop-start catch-up: hold still, then lunge at BURST_SPEED toward the Husk's real position and facing. */
  private follow(h: Husk, dt: number, maxLag: number): void {
    const p = this.position;
    const dx = h.x - p.x, dz = h.z - p.z;
    const gap = Math.hypot(dx, dz);
    if (gap > SNAP) {
      p.set(h.x, 0, h.z);
      this.rotation.y = -h.heading;
      return;
    }
    if (this.burst <= 0) {
      this.hold -= dt;
      if (this.hold > 0 && gap <= maxLag) return;
      this.burst = BURST_MIN + Math.random() * BURST_SPREAD;
      this.swing[0] = -0.4 + Math.random() * 0.6;
      this.swing[1] = -0.4 + Math.random() * 0.6;
    }
    this.burst -= dt;
    const step = Math.min(gap, BURST_SPEED * dt);
    if (gap > 0) p.set(p.x + (dx / gap) * step, 0, p.z + (dz / gap) * step);
    this.rotation.y += wrapAngle(-h.heading - this.rotation.y) * (1 - Math.exp(-TURN_RATE * dt));
    if (this.burst <= 0) this.hold = HOLD_MIN + Math.random() * HOLD_SPREAD;
  }

  /** Height out of the ground, the arms swinging (wide in a lunge, settling while it holds), and the core's pulse. */
  private pose(lunging: boolean, dt: number): void {
    this.body.position.y = (this.rise - 1) * BURY;
    const ease = 1 - Math.exp(-ARM_RATE * dt);
    this.arms.forEach((arm, i) => {
      arm.rotation.x += ((lunging ? this.swing[i] : this.swing[i] * 0.3) - arm.rotation.x) * ease;
      arm.rotation.z = (i === 0 ? -1 : 1) * 0.08;
    });
    const pulse = 0.82 + 0.12 * Math.sin(this.glowPhase * 2.3) + 0.06 * Math.sin(this.glowPhase * 7.1);
    this.glow = this.rise <= 0 ? 0 : CORE_LIGHT * this.rise * pulse;
  }
}

/** A Husk figure, standing; its glow comes up once it animates. */
export function buildHuskMesh(): HuskMesh {
  return new HuskMesh();
}

/**
 * Moves `g` after its Husk in jerky bursts, keeping closer as it nears `player`; rising out of the ground after
 * emerge(), sinking after sink().
 */
export function animateHusk(g: HuskMesh, h: Husk, dt: number, player?: { x: number; z: number }): void {
  g.animate(h, dt, player);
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
    this.all = Array.from({ length: size }, () => {
      const m = buildHuskMesh();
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
