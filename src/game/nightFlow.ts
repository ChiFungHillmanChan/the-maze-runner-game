import type { Object3D } from 'three';
import { CONFIG } from '../config';
import type { Phase, TimePoint } from '../core/clock';
import { SIDE_UNIT, anchorOf, cellCenter, type Dir, type Walls } from '../core/grid';
import { hideMeter, newAir, stepAir, type AirEvent, type HideMeter } from '../core/hiding';
import {
  isActive, newHusk, offLimits, stepHusk, wakeHusk, type Husk, type HuskEnv, type HuskEvent, type PlayerView,
} from '../core/husk';
import type { HideSpot } from '../core/placements';
import { rngFor } from '../core/rng';
import { SECTORS } from '../core/sectors';
import type { RunWalls } from '../core/shiftWalls';
import { wallsAt } from '../core/timeline';
import type { World } from '../core/world';
import { HuskPool, animateHusk, type HuskMesh } from '../render/husk';
import { resolveCircle, type BoxSource } from './collision';
import type { PlayerState } from './player';

// The night: the Husks out in the maze, the player hiding from them, and the lantern. Game wires this in (R11).

/**
 * Husk figures in the scene at all times: one per burrow plus two for debug H (ruling R12). Their lights are a separate
 * pool of CONFIG.HUSKS.lights (ruling R7).
 */
export const HUSK_POOL = CONFIG.HUSKS.perZone * SECTORS.length + 2;
/** While hidden the view turns at most this far either side of straight out from the wall, and this far up or down. */
const HIDE_YAW = 0.7;
const HIDE_PITCH = 0.4;

/** A night's Husks, the same on every night: one out of each burrow, husk i out of burrows[i]. */
export function spawnHusks(world: World, _night: number): Husk[] {
  return world.burrows.map((cell, i) => newHusk(i, cell));
}

/** How far a Husk sees the player: much farther when the lantern is lit. */
export function sightRange(lanternOn: boolean): number {
  return lanternOn ? CONFIG.HUSK.sightLantern : CONFIG.HUSK.sightDark;
}

const lanternAllowed = (phase: Phase): boolean => phase === 'dusk' || phase === 'night';

/** The yaw that faces straight out from the wall on `side`: forward = −SIDE_UNIT[side]. */
function yawAwayFrom(side: Dir): number {
  const [nx, nz] = SIDE_UNIT[side];
  return Math.atan2(-nx, nz);
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * Owns the Husks (their logic and their pooled figures), the player's hiding state and air cycle, and the lantern.
 * Game calls sync(), step() and takeRisen() once per update, animate() once per drawn frame, and dawn() at every dawn
 * (runFlow).
 */
export class NightFlow {
  /**
   * Tonight's Husks, one per burrow, and debug H's. Only the ones in `active` step; the rest stand frozen where they
   * are, figures hidden. Ones sinking at dawn are no longer here.
   */
  readonly husks: Husk[] = [];
  /**
   * The Husks near enough the player to step (isActive), as the last step found them: the ones the player can meet,
   * and so the ones the soundscape hears. Updated in place.
   */
  readonly active: Husk[] = [];
  /** The hide spot the player is in, -1 when not hidden. */
  hiddenIn = -1;
  /** The air cycle: held while hidden, then a breath out of the spot. */
  readonly air = newAir();
  /** The hide spot being breathed out of, -1 when none: the player slips back into it when the breath ends. */
  breathingAt = -1;
  /** What the air cycle did on the last step: 'out', stepped out to breathe; 'in', slipped back into the spot. */
  airEvent: AirEvent = 'none';
  lanternOn = false;
  /** Debug G: a Husk's 'caught' and 'flush' are ignored, and so is being sealed in a vault (Game checks that). */
  god = false;
  /** What the Husks were told about the player on the last step. */
  readonly view: PlayerView = { x: 0, z: 0, hiddenIn: -1, lanternOn: false, noisy: false, justHid: false, crouched: false };
  /** The figure for husks[i]. */
  private readonly meshes: HuskMesh[] = [];
  /** Seconds husks[i] still takes to rise out of its burrow; it hunts only once this is 0. */
  private readonly rising: number[] = [];
  /** husks[i] is out of range of the player: it stands still, its figure hidden, and its rise waits too. */
  private readonly frozen: boolean[] = [];
  private readonly sinking: { husk: Husk; mesh: HuskMesh }[] = [];
  /** The burrow spots of the Husks risen since takeRisen() last read them: tonight's scream. */
  private risen: { x: number; z: number }[] = [];
  private readonly pool: HuskPool;
  private readonly env: HuskEnv;
  /** The clock day whose night's Husks have been spawned; 0 before the first. */
  private spawnedFor = 0;
  private nextId = 0;
  private justHid = false;
  private caught = false;

  /** `run` is the run's own walls (the live RunState, read at each night's spawn), so the Husks' walls match the run's. */
  constructor(
    private readonly world: World, parent: Object3D, private readonly veil: Object3D,
    private readonly run: Readonly<RunWalls>,
  ) {
    this.pool = new HuskPool(parent, HUSK_POOL);
    const walls = wallsAt(world, { day: 1, phase: 'night', t: 0 }, run);
    this.env = { walls, hideSpots: world.hideSpots, rng: rngFor(world.seed, 'husk-ai', 0), avoid: offLimits(world.base.sealed) };
    veil.visible = false;
  }

  /** How far the Husks see the player right now. */
  get sight(): number {
    return sightRange(this.lanternOn);
  }

  /** The air timer: set while hidden or out breathing, undefined (timer hidden) otherwise. */
  hideMeter(): HideMeter | undefined {
    return this.hiddenIn >= 0 || this.breathingAt >= 0 ? hideMeter(this.air) : undefined;
  }

  /**
   * Matches the Husks to the clock, which debug jumps move without events: a night whose Husks are not out yet
   * spawns them once it reaches NIGHTS.riseAt (after the big shift), and day or dusk clears any left. Also puts the
   * lantern out by day.
   */
  sync(tp: TimePoint): void {
    if (tp.phase === 'night') {
      if (this.spawnedFor !== tp.day && tp.t >= CONFIG.NIGHTS.riseAt) this.spawnNight(tp);
    } else if (tp.phase !== 'dawn' && (this.husks.length > 0 || this.sinking.length > 0)) this.clear();
    if (!lanternAllowed(tp.phase)) this.lanternOn = false;
  }

  /**
   * The burrow spots of the Husks that rose (at NIGHTS.riseAt) since the last call, once each: Game has the nearest
   * CONFIG.SCREAM.maxVoices of them scream.
   * Ones gone (cleared or sunk) before being read are dropped. Debug H's extra Husks are not counted.
   */
  takeRisen(): readonly { x: number; z: number }[] {
    const spots = this.risen;
    if (spots.length > 0) this.risen = []; // most frames nothing rose: no new list each frame
    return spots;
  }

  /** The walls the Husks path through, as wallsAt gives them. */
  setWalls(walls: Walls): void {
    this.env.walls = walls;
  }

  /** Caught since the last dawn: runFlow never counts such a night as one survived outside. */
  get caughtTonight(): boolean {
    return this.caught;
  }

  /** At every dawn: the Husks sink away (the frozen ones, unseen, go at once) and the lantern goes out. */
  dawn(): void {
    this.caught = false;
    this.husks.forEach((husk, i) => {
      const mesh = this.meshes[i];
      if (this.frozen[i]) {
        this.pool.release(mesh); // hidden already: no sinking to watch
        return;
      }
      mesh.sink();
      this.sinking.push({ husk, mesh });
    });
    this.husks.length = this.meshes.length = this.rising.length = this.frozen.length = this.active.length = 0;
    this.risen = [];
    this.lanternOn = false; // no lantern by day, and none lit through the fade in after sleeping
  }

  /** Being caught tonight means tonight never counts as a night survived outside. */
  noteCaught(): void {
    this.caught = true;
  }

  /**
   * Out of hiding with the air cycle back at its start, no veil and the lantern out: a caught wake in the Yard, or a
   * run put away.
   */
  reset(): void {
    this.hiddenIn = -1;
    this.justHid = false;
    this.restartAir();
    this.veil.visible = false;
    this.lanternOn = false;
  }

  /** Every Husk gone at once, sinking ones too. */
  clear(): void {
    for (const m of this.meshes) this.pool.release(m);
    for (const s of this.sinking) this.pool.release(s.mesh);
    this.husks.length = this.meshes.length = this.rising.length = this.frozen.length = this.active.length = this.sinking.length = 0;
    this.risen = [];
  }

  toggleLantern(phase: Phase): void {
    if (this.hiddenIn < 0 && lanternAllowed(phase)) this.lanternOn = !this.lanternOn;
  }

  /**
   * Slips into hide spot `id`: the player is locked at its anchor facing out, the lantern goes out, and the held air
   * starts again in full.
   */
  hide(id: number, p: PlayerState): void {
    const s = this.spot(id);
    const a = anchorOf(s.cell, s.side);
    p.x = a.x;
    p.z = a.z;
    p.yaw = yawAwayFrom(s.side);
    p.pitch = 0;
    this.hiddenIn = id;
    this.justHid = true;
    this.lanternOn = false;
    this.veil.visible = true;
    this.restartAir();
  }

  /** Steps out of the hide spot to its anchor, pushed clear of the wall. A step out by hand never slips back in. */
  stepOut(p: PlayerState, boxes: BoxSource): void {
    this.leave(p, boxes, false);
    this.restartAir();
  }

  /** While hidden, keeps the view on the gap in the vines. Call after the player's look has been applied. */
  holdView(p: PlayerState): void {
    if (this.hiddenIn < 0) return;
    const out = yawAwayFrom(this.spot(this.hiddenIn).side);
    p.yaw = out + clamp(Math.atan2(Math.sin(p.yaw - out), Math.cos(p.yaw - out)), -HIDE_YAW, HIDE_YAW);
    p.pitch = clamp(p.pitch, -HIDE_PITCH, HIDE_PITCH);
  }

  /**
   * One tick: the air cycle first (`moving` is the player trying to walk), then every Husk out of the ground and in
   * range of the player (isActive) steps with the same clamped dt as the player; one still rising only counts down.
   * One out of range freezes where it stands, its figure hidden; back in range, it stands up on that step and patrols
   * from the next, its chase forgotten (wakeHusk). A flush throws the player out at once and ends the air cycle;
   * 'caught' is returned for Game to act on. God mode ignores both.
   */
  step(dt: number, moving: boolean, p: PlayerState, boxes: BoxSource): HuskEvent {
    this.airEvent = 'none';
    this.breathe(dt, moving, p, boxes);
    const v = this.view;
    this.see(p);
    v.noisy = p.noisy; // breathing is silent
    v.justHid = this.justHid;
    this.justHid = false;
    let result: HuskEvent = 'none';
    for (let i = 0; i < this.husks.length; i++) {
      if (!isActive(this.husks[i], p.x, p.z)) {
        if (!this.frozen[i]) this.freeze(i);
        continue;
      }
      if (this.frozen[i]) {
        this.wake(i);
        continue;
      }
      if (this.rising[i] > 0) {
        this.rising[i] -= dt;
        continue;
      }
      const e = stepHusk(this.husks[i], v, this.env, dt);
      if (e === 'none' || this.god) continue;
      if (e === 'caught') return e;
      if (this.hiddenIn >= 0) this.leave(p, boxes, true);
      this.restartAir();
      this.see(p); // the Husks still to step see the player out in the open
      result = e;
    }
    return result;
  }

  /**
   * Moves the figures after their Husks, keeping them close as they close in on the player, and lets the sinking ones
   * finish; then the pooled lights go to the glowing figures nearest the player. Cosmetic; once per drawn frame.
   */
  animate(dt: number): void {
    this.husks.forEach((h, i) => animateHusk(this.meshes[i], h, dt, this.view));
    for (let i = this.sinking.length - 1; i >= 0; i--) {
      const s = this.sinking[i];
      animateHusk(s.mesh, s.husk, dt);
      if (!s.mesh.sunk) continue;
      this.pool.release(s.mesh);
      this.sinking.splice(i, 1);
    }
    this.pool.updateLights(this.view);
  }

  /** Debug H: one more Husk out of the burrow nearest the player. Returns the toast to show. */
  debugSpawn(p: PlayerState, tp: TimePoint): string {
    if (tp.phase !== 'night') return 'Husks only come out at night';
    const dist = (c: number): number => {
      const ctr = cellCenter(c);
      return Math.hypot(ctr.x - p.x, ctr.z - p.z);
    };
    const burrow = this.world.burrows.reduce((a, b) => (dist(b) < dist(a) ? b : a));
    if (!this.add(newHusk(this.nextId, burrow))) return `The Husk pool is full (${HUSK_POOL})`;
    return `Husk ${this.nextId++} out of the nearest burrow`;
  }

  /**
   * Every figure's body shown for the length of the synchronous call of `compile`, so the Husk and veil materials compile
   * up front. Returns what `compile` returns, so a caller can await compileAsync.
   */
  warmUp<T>(compile: () => T): T {
    this.pool.revealAll(true);
    const veil = this.veil.visible;
    this.veil.visible = true;
    try {
      return compile();
    } finally {
      this.veil.visible = veil;
      this.pool.revealAll(false);
    }
  }

  private spawnNight(tp: TimePoint): void {
    this.clear();
    this.spawnedFor = tp.day;
    this.caught = false;
    this.env.rng = rngFor(this.world.seed, 'husk-ai', tp.day);
    this.env.walls = wallsAt(this.world, tp, this.run);
    const husks = spawnHusks(this.world, tp.day);
    for (const h of husks) if (this.add(h)) this.risen.push({ x: h.x, z: h.z });
    this.nextId = husks.length;
  }

  private add(h: Husk): boolean {
    const m = this.pool.acquire();
    if (!m) return false;
    m.emerge(h);
    this.husks.push(h);
    this.meshes.push(m);
    this.rising.push(CONFIG.HUSK.emerge);
    this.frozen.push(false);
    this.active.push(h);
    return true;
  }

  /** husks[i] has left the player's range: it stands where it is, unseen and unheard. */
  private freeze(i: number): void {
    this.frozen[i] = true;
    this.meshes[i].body.visible = false; // a hidden figure has no glow, so no light goes to it
    this.active.splice(this.active.indexOf(this.husks[i]), 1);
  }

  /** husks[i] is back in the player's range: its figure shows again where it stood, and it patrols from there. */
  private wake(i: number): void {
    this.frozen[i] = false;
    wakeHusk(this.husks[i]);
    this.meshes[i].body.visible = true;
    this.active.push(this.husks[i]);
  }

  private spot(id: number): HideSpot {
    return this.world.hideSpots.find((s) => s.id === id)!;
  }

  /**
   * Hidden, the held air runs down; when it runs out the player steps out of the spot to breathe, facing as they were.
   * Out breathing, moving gives the spot up; otherwise the breath runs down and the player slips back in, so a Husk
   * that saw them breathe sees them hide (justHid) and tears the spot open.
   */
  private breathe(dt: number, moving: boolean, p: PlayerState, boxes: BoxSource): void {
    if (this.hiddenIn >= 0) {
      if (stepAir(this.air, dt) !== 'out') return;
      this.breathingAt = this.hiddenIn;
      this.leave(p, boxes, false);
      this.airEvent = 'out';
    } else if (this.breathingAt >= 0) {
      if (moving) this.restartAir();
      else if (stepAir(this.air, dt) === 'in') {
        this.hide(this.breathingAt, p); // also ends the breath: breathingAt is -1 again
        this.airEvent = 'in'; // after hide(), which clears it as it would for a hide by hand
      }
    }
  }

  /** The air cycle back at its start, with no breath being taken: a hide or step out by hand, a flush, or a reset. */
  private restartAir(): void {
    Object.assign(this.air, newAir());
    this.breathingAt = -1;
    this.airEvent = 'none';
  }

  /** Where the Husks see the player, whether they are hidden, and whether they crouch. */
  private see(p: PlayerState): void {
    this.view.x = p.x;
    this.view.z = p.z;
    this.view.crouched = p.crouched;
    this.view.hiddenIn = this.hiddenIn;
    this.view.lanternOn = this.lanternOn;
  }

  /**
   * Out of the hide spot to its anchor, then pushed clear of the wall once; facing straight out when flushed. Leaves
   * the air cycle (and breathingAt) alone.
   */
  private leave(p: PlayerState, boxes: BoxSource, faceOut: boolean): void {
    const s = this.spot(this.hiddenIn);
    const a = anchorOf(s.cell, s.side);
    const r = resolveCircle(a.x, a.z, CONFIG.PLAYER.radius, boxes(a.x, a.z));
    p.x = r.x;
    p.z = r.z;
    if (faceOut) {
      p.yaw = yawAwayFrom(s.side);
      p.pitch = 0;
    }
    this.hiddenIn = -1;
    this.justHid = false;
    this.veil.visible = false;
  }
}
