import type { Object3D } from 'three';
import { CONFIG } from '../config';
import type { Phase, TimePoint } from '../core/clock';
import { SIDE_UNIT, anchorOf, cellCenter, edgeCells, worldToCell, type Dir, type Walls } from '../core/grid';
import { hideMeter, newAir, stepAir, type AirEvent, type HideMeter } from '../core/hiding';
import {
  callHusk, isActiveNear, lungeHusk, lureHusk, newHusk, offLimits, openGates, raidHusk, reachHusk, repelHusk, shutGates, stepHusk, strikeHusk, wakeHusk,
  type Husk, type HuskEnv, type HuskEvent, type PlayerView,
} from '../core/husk';
import type { HideSpot } from '../core/placements';
import { rngFor } from '../core/rng';
import { isYard } from '../core/sectors';
import type { RunWalls } from '../core/shiftWalls';
import { wallsAt } from '../core/timeline';
import type { World } from '../core/world';
import type { HuskStand, HuskView } from '../story/beat';
import { ALL_HUSKS, MAX_HUSKS, OWN_HUSK, huskHomes, huskLook, type HuskLook } from '../people/husks';
import { HuskPool, animateHusk, type HuskMesh } from '../render/husk';
import { segmentClear } from '../core/los';
import { bfsDistances } from '../core/pathfind';
import { resolveCircle, type BoxSource } from './collision';
import type { PlayerState } from './player';

// The night: the Husks out in the maze, the player hiding from them, and the lantern. Game wires this in (R11).

/**
 * Husk figures in the scene at all times: one for each Husk a run can have (MAX_HUSKS: the ten, and the people cut this
 * run; beta stage 06), plus two for debug H (ruling R12). The stood figures (the twenty-first's, and the old exit's twenty
 * at once: stand, standAll) draw on the same pool, so the exit makes no Husk mesh of its own. Their lights are a separate
 * pool of the run's huskLights, CONFIG.HUSKS.lights at most (ruling R7).
 */
export const HUSK_POOL = MAX_HUSKS + 2;
/**
 * The hunt (stage 4, decision 4): every `every` s, while the player is out of the Yard and not hidden, the nearest awake
 * patrolling Husk within `reach` m (activeRadius cells) is drawn to the player's cell.
 */
export const HUNT = { every: 15, reach: CONFIG.HUSKS.activeRadius * CONFIG.CELL } as const;
/** How far off, in cells of walk, a Husk starts that comes to meet the player (NightFlow.meet). */
export const MEET = { near: 9, far: 14 } as const;
/**
 * Seconds the first Husk to see the player after a meeting is called (meet) stands to scream, in place of HUSK.spotHold:
 * time to read what it means, find the way and turn for home; STARE_MORE more for every catch that night, to STARE_MAX.
 * (Blind rounds 3 to 6: each of the nine players who met one was caught the first time.) Measured over 20 mazes and 120
 * chases, 34 m from the gate on average, by the seconds a player takes to start running: at the old 3.5 s one in 40 is
 * caught after 1.5 s, 45 of 120 after 4.5 s and 98 after 6 s; at 5.5 s it is 4 and 38, and at 7.5 s 4 after 6 s.
 */
export const FIRST_STARE = 5.5;
export const STARE_MORE = 2;
export const STARE_MAX = 9.5;
/** How long that stare is after `catches` this night. */
export const firstStare = (catches: number): number => Math.min(STARE_MAX, FIRST_STARE + STARE_MORE * catches);
/** While hidden the view turns at most this far either side of straight out from the wall, and this far up or down. */
const HIDE_YAW = 0.7;
const HIDE_PITCH = 0.4;
/** A swing drives back Husks within `reach` metres of the player whose bearing is within this many radians of the look. */
const REPEL_HALF_ARC = Math.PI / 3;
/** Modes a lure leaves alone: a Husk already on the player, or driven back. */
const LURE_DEAF: ReadonlySet<Husk['mode']> = new Set(['chase', 'flush', 'stunned', 'flee', 'called', 'raid', 'struck', 'reach']);
/** Husks that step wherever the player is (beta stage 06): one following you, and one raiding the base. */
const KEEPS_STEPPING: ReadonlySet<Husk['mode']> = new Set(['called', 'raid']);
/** A wrong name (beta §7.6): that Husk chases this much faster for the rest of the night. */
export const WRONG_SPEED = 1.15;
/** Seconds a raiding Husk stands at a fence or gate before it is smashed (beta stage 06's raid). */
export const SMASH_TIME = 6;

/** Each world's huskHomes, worked out once. */
const HOMES = new WeakMap<World, readonly number[]>();

/**
 * A night's Husks: the ten (or the `ids` given: the ten and the people cut this run), each out of its own home
 * burrow (huskHomes), the same on every night. The rest of the world's burrows stand empty.
 */
export function spawnHusks(world: World, _night: number, ids: readonly number[] = ALL_HUSKS): Husk[] {
  let homes = HOMES.get(world);
  if (!homes) HOMES.set(world, (homes = huskHomes(world)));
  return ids.map((id) => newHusk(id, homes[id]));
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
   * Tonight's Husks, one per person who has come, and debug H's. Only the ones in `active` step; the rest stand frozen where they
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
  /** The player is up a wall or on a top (beta stage 05): no Husk reaches them; they wait at the foot (§9.4). */
  up = false;
  /**
   * The story's loud night (the final run): Husks hear the player as if sprinting, whatever they do. Off unless the
   * story turns it on.
   */
  forceNoise = false;
  /**
   * The id of the Husk whose catch the last step returned ('caught'); null after any other step. Game reads it to tell
   * your own Husk's touch (ending 11) from any other catch.
   */
  catcher: number | null = null;
  /**
   * Husk `id`'s look: its owner's rag and size (people/husks huskLook). The run's Husk system (beta stage 06) gives one
   * that knows the people cut this run (NPC_11+).
   */
  lookOf: (id: number) => HuskLook = (id) => huskLook(id);
  /**
   * Each night's Husk speed, asked as it rises (beta stage 06: P6's +10% a fix, to +30%; story/huskRun p6Speed). The
   * run's Husk system sets it; 1 by default.
   */
  nightSpeed: () => number = () => 1;
  /** A raiding Husk smashed the piece it stood at (raid's `onSmash`, the base's fence or gate id). */
  private onSmash: ((piece: string, id: number) => void) | null = null;
  /** The pieces a raid goes after, in order (raid). */
  private raidTargets: readonly { id: string; x: number; z: number }[] = [];
  /** Tonight's speed (nightSpeed's, at the rise). */
  private huskSpeed = 1;
  /** The Husks called by a wrong name tonight: WRONG_SPEED faster till dawn. */
  private readonly wrong = new Set<number>();
  /** Heard when a Husk is hurt: hit by the fire's swing (repel) or held for the trap's burn (burnHusk). The dev log's (P6). */
  onHurt: ((id: number, how: 'hit' | 'burn') => void) | null = null;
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
  /** A meeting was called (meet) and nobody has seen the player since: the first to does so with FIRST_STARE. */
  private stare = false;
  /** The Husk called to a meeting by its id (meet), until it sees the player, follows them or it is dawn; null for none. */
  private meeting: number | null = null;
  /** How many times this night has caught the player already, before the run was put back to its evening (game/carry catchesOn). */
  catches = 0;
  /** Where the Husks stood that began a spot hold since takeSpotted() last read them: each one's scream. */
  private spotted: { x: number; z: number }[] = [];
  private readonly pool: HuskPool;
  private readonly env: HuskEnv;
  /** The places that keep a Husk stepping: the player (centres[0], moved each step) and the watch point when set. */
  private readonly centres: { x: number; z: number }[] = [{ x: 0, z: 0 }];
  private watchAt: { x: number; z: number } | null = null;
  /** The Husks' planning walls: the live walls with every gate shut, so no route of theirs enters the Yard. */
  private plan: Uint8Array = new Uint8Array(0);
  private readonly gateEdges: number[];
  private readonly viewList: HuskView[] = [];
  /** The clock day whose night's Husks have been spawned; 0 before the first. */
  private spawnedFor = 0;
  /** Debug H's next id: from MAX_HUSKS on, so a debug Husk never wears an owner's. */
  private nextId = MAX_HUSKS;
  /** Seconds to the hunt's next draw (HUNT): HUNT.every at each spawn, run down in step. */
  private huntIn: number = HUNT.every;
  /**
   * The stood figures (stand, standAll), one per Husk id: the twenty-first's, or the exit's twenty at once. Each is its
   * pooled figure, the Husk it stands as (never stepped) and where it stands. Never in `husks`; clear() and dawn() leave them.
   */
  private readonly stood = new Map<number, { mesh: HuskMesh; husk: Husk; x: number; z: number; yaw: number }>();
  /** Stood figures let go of (stand(id, null)), sinking until the pool takes them back. */
  private readonly unstood: { husk: Husk; mesh: HuskMesh }[] = [];
  /**
   * The story's own stand is up: standAll has stood someone (the exit's twenty, the stolen gun's one). It stays up
   * through the ones shot down (stand(id, null)), the last of them too, until standAll([]): the run ends at that stand,
   * and nothing in it lets go of them all.
   */
  private storyStand = false;
  private justHid = false;
  private caught = false;
  /** The Husk whose figure is kept hidden (hideHusk): the one burning in the trap's scene, or null. */
  private shrouded: number | null = null;
  /** The Husk the story holds for the trap's burn (burnHusk), or null: its figure plays the burn, on real seconds. */
  private burnt: number | null = null;

  /**
   * `run` is the run's own walls (the live RunState, read at each night's spawn), so the Husks' walls match the run's.
   * `huskLights` is how many pooled lights the Husks get: the graphics values' at the run's build, fixed for the run, since
   * a change in the light count would rebuild every lit program in play. `out` gives the Husks that rise on a day's night
   * (huskIdsOut on the people block): the ten unless told.
   */
  constructor(
    private readonly world: World, parent: Object3D, private readonly veil: Object3D,
    private readonly run: Readonly<RunWalls>, huskLights: number = CONFIG.HUSKS.lights,
    private readonly out: (day: number) => readonly number[] = () => ALL_HUSKS,
  ) {
    this.pool = new HuskPool(parent, HUSK_POOL, huskLights);
    const walls = wallsAt(world, { day: 1, phase: 'night', t: 0 }, run);
    this.gateEdges = Object.values(world.base.gateEdges);
    this.env = { walls, hideSpots: world.hideSpots, rng: rngFor(world.seed, 'husk-ai', 0), avoid: offLimits(world.base.sealed) };
    this.setWalls(walls);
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
   * lantern out by day, unless it may burn at `anyHour` (below the roots, stage 10). No night rises while figures stand
   * (GM-6): the exit's stand is the night's Husks, stood by the story, and a door opened before the rise would
   * otherwise have a second set walk up to it. Nor does one rise once the story's stand is up (standUp), the last of its
   * figures shot down or not: the stand's last lines and the wait before the ending are still to come, and a Husk that
   * rose then could catch the player before the exit's ending.
   */
  sync(tp: TimePoint, anyHour = false): void {
    if (tp.phase === 'night') {
      if (this.spawnedFor !== tp.day && tp.t >= CONFIG.NIGHTS.riseAt && this.stood.size === 0 && !this.storyStand) this.spawnNight(tp);
    } else if (tp.phase !== 'dawn' && (this.wild() || this.sinking.length > 0)) this.clear();
    if (!anyHour && !lanternAllowed(tp.phase)) this.lanternOn = false;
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

  /**
   * Where each Husk stood that began its spot hold (it saw the player and stands to scream) since the last call, once
   * each: Game has each one scream there.
   */
  takeSpotted(): readonly { x: number; z: number }[] {
    const spots = this.spotted;
    if (spots.length > 0) this.spotted = [];
    return spots;
  }

  /** The walls the Husks path through, as wallsAt gives them. */
  setWalls(walls: Walls): void {
    this.env.walls = walls;
    this.plan = shutGates(walls, this.gateEdges, this.plan.length === walls.length ? this.plan : undefined);
    this.env.plan = this.plan;
    this.env.open = openGates(walls, this.gateEdges, this.env.open?.length === walls.length ? this.env.open : undefined);
  }

  /** Caught since the last dawn: runFlow never counts such a night as one survived outside. */
  get caughtTonight(): boolean {
    return this.caught;
  }

  /**
   * At every dawn: the Husks sink away (the frozen ones, unseen, go at once) and the lantern goes out. One called by its
   * name (beta stage 06) follows on through the day.
   */
  dawn(): void {
    this.caught = false;
    this.meeting = null;
    this.husks.forEach((husk, i) => {
      const mesh = this.meshes[i];
      if (husk.mode === 'called') return;
      if (this.frozen[i]) {
        this.pool.release(mesh); // hidden already: no sinking to watch
        return;
      }
      mesh.sink();
      this.sinking.push({ husk, mesh });
    });
    this.keepCalled();
    this.lanternOn = false; // no lantern by day, and none lit through the fade in after sleeping
  }

  /**
   * Draws the Husks within `radius` m of (x, z) to the point to investigate it: only the nearest patrolling one when
   * `nearest`. One already on the player, flushing or driven back is not drawn, and nor is one still in its burrow or
   * out of range.
   */
  lure(x: number, z: number, radius: number, nearest: boolean): void {
    const near: Husk[] = [];
    this.husks.forEach((h, i) => {
      if (!this.awake(i) || LURE_DEAF.has(h.mode) || Math.hypot(h.x - x, h.z - z) > radius) return;
      if (!nearest || h.mode === 'patrol') near.push(h);
    });
    if (nearest) near.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z) || a.id - b.id);
    for (const h of nearest ? near.slice(0, 1) : near) lureHusk(h, x, z);
  }

  /**
   * A Husk comes to meet a player out in the maze (story/beats/loop, the chase's night): the nearest one patrolling
   * rises MEET cells of walk away, out of sight and as far from the gates as there is room for, so the way home stays
   * open, and walks to where the player is. One already that near is only drawn. Never NPC_10, whose touch is an ending.
   * The night's burrows are 224 to 836 m of walk from the north gate (20 seeds), and its gates stay open 80 s. With `id`
   * out tonight it is that one and no other, and until it sees the player the hunt draws nobody else (hunt).
   * False when nobody can come: in the Yard, hidden, or no Husk or no place for one.
   */
  meet(p: Readonly<{ x: number; z: number }>, id?: number): boolean {
    const cell = worldToCell(p.x, p.z);
    if (cell < 0 || isYard(cell) || this.hiddenIn >= 0) return false;
    this.stare = true;
    this.meeting = this.husks.some((h) => h.id === id) ? id! : null;
    const only = (h: Husk): boolean => this.meeting === null || h.id === this.meeting;
    const { walls } = this.env, at = cellCenter(cell), from = bfsDistances(walls, [cell]);
    const steps = (h: Husk): number => from[worldToCell(h.x, h.z)];
    const by = this.husks.findIndex((h, i) => only(h) && this.awake(i) && h.mode !== 'called' && steps(h) >= 0 && steps(h) <= MEET.far);
    if (by >= 0) {
      if (!LURE_DEAF.has(this.husks[by].mode)) lureHusk(this.husks[by], at.x, at.z);
      return true;
    }
    let who = -1, near = Infinity;
    this.husks.forEach((h, i) => {
      const d = Math.hypot(h.x - p.x, h.z - p.z);
      if (h.id === OWN_HUSK || !only(h) || h.mode !== 'patrol' || d >= near) return;
      // One in range is never taken as it rises, or where it would be seen to vanish. (Frozen, it is out of sight.)
      if (!this.frozen[i] && (this.rising[i] > 0 || segmentClear(walls, p.x, p.z, h.x, h.z))) return;
      who = i;
      near = d;
    });
    const home = bfsDistances(walls, this.gateEdges.flatMap((e) => edgeCells(e))); // from the gates, open or shut
    let spot = -1;
    for (let c = 0; c < from.length; c++) {
      if (from[c] < MEET.near || from[c] > MEET.far || (spot >= 0 && home[c] <= home[spot]) || this.env.avoid?.(c, walls)) continue;
      const o = cellCenter(c);
      if (!segmentClear(walls, p.x, p.z, o.x, o.z)) spot = c;
    }
    if (who < 0 || spot < 0) {
      this.meeting = null; // nobody on the way: the hunt goes on
      return false;
    }
    const h = this.husks[who], o = cellCenter(spot);
    if (this.frozen[who]) this.wake(who);
    h.x = o.x;
    h.z = o.z;
    lureHusk(h, at.x, at.z);
    this.meshes[who].emerge(h);
    this.rising[who] = CONFIG.HUSK.emerge;
    this.risen.push({ x: h.x, z: h.z });
    return true;
  }

  /**
   * A swing of fire from (x, z) looking along `yaw`: every Husk within `reach` m ahead of it (a 60 degree half arc, or
   * on top of it) flees for `seconds`, a chasing one too.
   */
  repel(x: number, z: number, yaw: number, reach: number, seconds: number): void {
    const fx = Math.sin(yaw), fz = -Math.cos(yaw);
    this.husks.forEach((h, i) => {
      if (!this.awake(i) || h.mode === 'called') return; // one following you is never swung at
      const dx = h.x - x, dz = h.z - z, d = Math.hypot(dx, dz);
      if (d > reach || (d > 1e-6 && (dx * fx + dz * fz) / d < Math.cos(REPEL_HALF_ARC))) return;
      repelHusk(h, x, z, seconds);
      this.onHurt?.(h.id, 'hit');
    });
  }

  /**
   * The axe on Husk `id` (beta 15e, §8.2), swung from (x, z): it is knocked back and staggers (core 'struck'), then
   * chases; onHurt hears a 'hit' (P6 at the build). True when it was out, awake and not following you.
   */
  strike(id: number, x: number, z: number): boolean {
    const i = this.husks.findIndex((h) => h.id === id);
    if (i < 0 || !this.awake(i) || this.husks[i].mode === 'called') return false;
    strikeHusk(this.husks[i], x, z);
    this.onHurt?.(id, 'hit');
    return true;
  }

  /** NPC_05 swung at from (x, z) (beta 15e, §8.2): it stops and reaches out (core 'reach'). Never a hurt. */
  reach(id: number, x: number, z: number): boolean {
    const i = this.husks.findIndex((h) => h.id === id);
    if (i < 0 || !this.awake(i) || this.husks[i].mode === 'called') return false;
    reachHusk(this.husks[i], x, z);
    return true;
  }

  /**
   * Keeps the Husk `id`'s figure hidden (null: none), where it stands, until it is removed or let go of: the trap's burn
   * (huskBurns) hides it under the blaze's flash, and the beat removes it once the scene is over (P4-X36). A Husk not
   * out tonight is ignored. The one let go of shows again, unless it is frozen out of range.
   */
  hideHusk(id: number | null): void {
    const was = this.husks.findIndex((h) => h.id === this.shrouded);
    if (was >= 0 && !this.frozen[was]) this.meshes[was].body.visible = true;
    const i = id === null ? -1 : this.husks.findIndex((h) => h.id === id);
    this.shrouded = i >= 0 ? id : null;
    if (i >= 0) this.meshes[i].body.visible = false;
  }

  /**
   * The Husk `id` is held for the trap's burn (null: none held): its figure plays the burn, animated on the scene's real
   * seconds, until it is let go of or removed. hideHusk still hides it at the scene's first flash. A Husk not out
   * tonight is ignored.
   */
  burnHusk(id: number | null): void {
    const was = this.husks.findIndex((h) => h.id === this.burnt);
    if (was >= 0) this.meshes[was].burn(false);
    const i = id === null ? -1 : this.husks.findIndex((h) => h.id === id);
    this.burnt = i >= 0 ? id : null;
    if (i >= 0) this.meshes[i].burn(true);
    if (i >= 0 && id !== null) this.onHurt?.(id, 'burn');
  }

  /** The Husk `id` is gone until dawn: burnt, its figure released at once. An id not out tonight is ignored. */
  remove(id: number): void {
    const i = this.husks.findIndex((h) => h.id === id);
    if (i < 0) return;
    if (this.shrouded === id) this.shrouded = null;
    if (this.burnt === id) this.burnt = null;
    const [h] = this.husks.splice(i, 1);
    this.pool.release(this.meshes.splice(i, 1)[0]);
    this.rising.splice(i, 1);
    if (!this.frozen.splice(i, 1)[0]) this.active.splice(this.active.indexOf(h), 1);
  }

  /** Sends Husk `id` to `at` (lureHusk), when it is out, awake and not chasing, flushing, stunned or fleeing. */
  send(id: number, at: { x: number; z: number }): void {
    const i = this.husks.findIndex((h) => h.id === id);
    if (i < 0 || !this.awake(i) || LURE_DEAF.has(this.husks[i].mode)) return;
    lureHusk(this.husks[i], at.x, at.z);
  }

  /**
   * Husk `id` sinks where it stands, in sight, as every Husk does at dawn: it no longer hunts, and the pool takes its
   * figure back once it is under. A frozen one is let go at once. An id not out tonight is ignored.
   */
  sinkAway(id: number): void {
    const i = this.husks.findIndex((h) => h.id === id);
    if (i < 0) return;
    if (this.shrouded === id) this.shrouded = null;
    if (this.burnt === id) this.burnt = null;
    const [husk] = this.husks.splice(i, 1);
    const [mesh] = this.meshes.splice(i, 1);
    this.rising.splice(i, 1);
    if (this.frozen.splice(i, 1)[0]) {
      this.pool.release(mesh); // hidden already: no sinking to watch
      return;
    }
    this.active.splice(this.active.indexOf(husk), 1);
    mesh.sink();
    this.sinking.push({ husk, mesh });
  }

  /** Keeps the Husks round `at` stepping while the player is far, or (null) goes back to the player alone. */
  watch(at: { x: number; z: number } | null): void {
    this.watchAt = at && { x: at.x, z: at.z };
  }

  /** What the story sees of tonight's Husks. The list and its entries are reused: read them before the next call. */
  views(): readonly HuskView[] {
    const list = this.viewList;
    list.length = this.husks.length;
    this.husks.forEach((h, i) => {
      const v = (list[i] ??= { id: h.id, x: h.x, z: h.z, mode: h.mode });
      v.id = h.id;
      v.x = h.x;
      v.z = h.z;
      v.mode = h.mode;
    });
    return list;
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

  /**
   * Frees the Husks' herd (HuskPool.dispose): out of the scene, then its own buffers, before the scene's disposeObjects,
   * so the session's Husk materials and shape stay as they are for the next run. A second call does nothing.
   */
  dispose(): void {
    this.pool.dispose();
  }

  /** Every Husk gone at once, sinking ones too: all but one called by its name (beta stage 06), which follows on. */
  clear(): void {
    this.husks.forEach((h, i) => {
      if (h.mode !== 'called') this.pool.release(this.meshes[i]);
    });
    for (const s of this.sinking) this.pool.release(s.mesh);
    this.sinking.length = 0;
    this.stare = false;
    this.meeting = null;
    this.keepCalled();
  }

  /** The lantern lit or put out: only at dusk and by night, or at `anyHour` (below the roots, stage 10); never while hidden. */
  toggleLantern(phase: Phase, anyHour = false): void {
    if (this.hiddenIn < 0 && (anyHour || lanternAllowed(phase))) this.lanternOn = !this.lanternOn;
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
   * 'caught' is returned for Game to act on. God mode ignores both. While the gates are held (the final run), a Husk
   * waiting at a gate's line (it never crosses into the Yard) never takes a player on the Yard side of it (Task 17).
   * Every HUNT.every s, while the player is out of the Yard and not hidden, the nearest awake patrolling Husk within
   * HUNT.reach is drawn to the player's cell (the hunt). `catcher` says whose catch a 'caught' was.
   */
  step(dt: number, moving: boolean, p: PlayerState, boxes: BoxSource): HuskEvent {
    this.airEvent = 'none';
    this.catcher = null;
    this.breathe(dt, moving, p, boxes);
    const v = this.view;
    this.see(p);
    this.hunt(dt, p);
    v.noisy = p.noisy || this.forceNoise; // breathing is silent
    const c = this.centres;
    c[0].x = p.x;
    c[0].z = p.z;
    c.length = 1;
    if (this.watchAt) c.push(this.watchAt);
    v.justHid = this.justHid;
    this.justHid = false;
    let result: HuskEvent = 'none';
    for (let i = 0; i < this.husks.length; i++) {
      if (!isActiveNear(this.husks[i], c) && !KEEPS_STEPPING.has(this.husks[i].mode)) {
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
      const h = this.husks[i], held = h.hold > 0;
      const e = stepHusk(h, v, this.env, dt);
      if (h.mode === 'raid') this.smash(h);
      if (!held && h.hold > 0) { // it saw the player: it stands to scream
        this.spotted.push({ x: h.x, z: h.z });
        if (this.stare) h.hold = firstStare(this.catches);
        this.stare = false;
        if (h.id === this.meeting) this.meeting = null; // they have met
      }
      if (e === 'none' || this.god || this.up) continue;
      if (e === 'caught' && this.run.gatesHeld === true && isYard(worldToCell(p.x, p.z))) continue;
      if (e === 'caught') {
        this.meshes[i].seize(); // its figure plays the catch
        this.catcher = h.id;
        return e;
      }
      if (this.hiddenIn >= 0) this.leave(p, boxes, true);
      this.restartAir();
      this.see(p); // the Husks still to step see the player out in the open
      result = e;
    }
    return result;
  }

  /**
   * Moves the figures after their Husks and lets the sinking ones finish; then the pooled lights go to the glowing
   * figures nearest the player. Cosmetic; once per drawn frame. The one held for the burn (burnHusk) animates by `realDt`,
   * the frame's real seconds, since its scene holds the game's time still.
   */
  animate(dt: number, realDt = dt): void {
    this.husks.forEach((h, i) => animateHusk(this.meshes[i], h, h.id === this.burnt ? realDt : dt));
    this.sinkOn(this.sinking, dt);
    for (const s of this.stood.values()) animateHusk(s.mesh, s.husk, dt);
    this.sinkOn(this.unstood, dt);
    this.pool.updateLights(this.view);
  }

  /**
   * Husk `id`'s figure (the twenty-first, stage 4 decision 7; or one of the exit's twenty, stage 6), in its look, risen
   * and standing still at `at` facing `yaw`, or (null) sinking away, the pool taking it back once it is under. One figure
   * per id, so many stand at once, and a stand of one id never touches another's. It is never one of `husks`, so it never
   * steps, never catches and is not in `views()` or `active`. The same `at` again changes nothing; a new one moves it.
   * clear() and dawn() leave it. Nothing happens when the pool has no figure free.
   */
  stand(id: number, at: { x: number; z: number; yaw: number } | null, look?: HuskLook): void {
    const s = this.stood.get(id);
    if (!at) {
      if (!s) return;
      s.mesh.sink();
      this.unstood.push({ husk: s.husk, mesh: s.mesh });
      this.stood.delete(id);
      return;
    }
    if (s && s.x === at.x && s.z === at.z && s.yaw === at.yaw) return;
    const mesh = s ? s.mesh : this.pool.acquire();
    if (!mesh) return;
    const husk = newHusk(id, worldToCell(at.x, at.z));
    husk.x = at.x;
    husk.z = at.z;
    husk.heading = at.yaw; // a Husk's heading is a yaw: forward (sin, −cos)
    mesh.wear(look ?? this.lookOf(id));
    mesh.emerge(husk);
    animateHusk(mesh, husk, CONFIG.HUSK.emerge); // already risen: its rise played through at once
    this.stood.set(id, { mesh, husk, x: at.x, z: at.z, yaw: at.yaw });
  }

  /**
   * The exit's twenty (stage 6): every Husk in `list` stood where it says (stand), and every stood one not in it sinking
   * away. standAll([]) sinks them all. The twenty are the pool's own figures (HUSK_POOL): no new figure is made. `look`
   * dresses each (the old exit's stand numbers its own figures: story/exitStand standLook); by default lookOf.
   */
  standAll(list: readonly HuskStand[], look?: (id: number) => HuskLook): void {
    for (const id of [...this.stood.keys()]) if (!list.some((h) => h.id === id)) this.stand(id, null);
    for (const h of list) this.stand(h.id, h, look?.(h.id));
    this.storyStand = list.length > 0;
  }

  /** How many figures stand still (stand, standAll), the ones sinking away not counted. */
  get standingCount(): number {
    return this.stood.size;
  }

  /**
   * Whether the story's stand is up: from standAll with someone in it, through the ones shot down, until standAll([]).
   * No night rises under it (sync), and Game starts no glow (RN-6).
   */
  get standUp(): boolean {
    return this.storyStand;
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

  // ---- beta stage 06: calling a name, and the raid ----

  /**
   * Husk `id` called by its right name (§7.6): it stops, turns and follows the player (core 'called'), into the base
   * too, through dawn and the day, until let go (letGo: the lift's hand-off, stage 07). True when it is out and awake.
   */
  call(id: number): boolean {
    const i = this.husks.findIndex((h) => h.id === id);
    if (i < 0 || !this.awake(i) || this.husks[i].mode === 'called') return false;
    callHusk(this.husks[i]);
    if (id === this.meeting) this.meeting = null;
    return true;
  }

  /**
   * Beta 15e: Husk `id`, following you before a reload, rises at (x, z) beside you, already following (core 'called'):
   * the one out tonight is moved there, or one not out is added. True when it is out following you after.
   */
  follow(id: number, x: number, z: number): boolean {
    let i = this.husks.findIndex((h) => h.id === id);
    if (i >= 0 && this.husks[i].mode === 'called') return true;
    if (i < 0) {
      const cell = worldToCell(x, z);
      if (cell < 0 || !this.add(newHusk(id, cell))) return false;
      i = this.husks.length - 1;
    }
    const h = this.husks[i];
    h.x = x;
    h.z = z;
    callHusk(h);
    this.rising[i] = CONFIG.HUSK.emerge;
    this.frozen[i] = false;
    this.meshes[i].body.visible = true;
    this.meshes[i].emerge(h);
    return true;
  }

  /** Husk `id` called by a wrong name (§7.6): it lunges at the player at (x, z), WRONG_SPEED faster till dawn. */
  lunge(id: number, x: number, z: number): boolean {
    const i = this.husks.findIndex((h) => h.id === id);
    if (i < 0 || !this.awake(i) || this.husks[i].mode === 'called') return false;
    const h = this.husks[i];
    lungeHusk(h, x, z);
    this.wrong.add(id);
    h.speed = this.huskSpeed * WRONG_SPEED;
    return true;
  }

  /** Husk `id`, following the player, walks to `at` this step in place of them (core follow): into the open lift. */
  lead(id: number, at: Readonly<{ x: number; z: number }>): void {
    const h = this.husks.find((o) => o.id === id && o.mode === 'called');
    if (h) h.lure = { x: at.x, z: at.z };
  }

  /** The ids of the Husks following the player now (called), in the order they rose. */
  following(): number[] {
    const out: number[] = [];
    for (const h of this.husks) if (h.mode === 'called') out.push(h.id);
    return out;
  }

  /**
   * Husk `id` stops following: the lift takes it (stage 07's rescue), so it goes from the night at once, its figure
   * back to the pool. True when it was following.
   */
  letGo(id: number): boolean {
    const i = this.husks.findIndex((h) => h.id === id && h.mode === 'called');
    if (i < 0) return false;
    this.remove(id);
    return true;
  }

  /**
   * The raid (§7.1; stage 08 calls it through HuskSystem.raid at its 03:00 hole): each of `ids` out tonight walks to the
   * first of `targets` (the base's fences and gate) that is still whole, ignoring the player and the people, stands
   * there SMASH_TIME s, and `onSmash` breaks it; then the next. They never catch, and they sink at dawn as all do.
   */
  raid(ids: readonly number[], targets: readonly { id: string; x: number; z: number }[], onSmash: (piece: string, id: number) => void): number {
    this.raidTargets = targets;
    this.onSmash = onSmash;
    let sent = 0;
    this.husks.forEach((h, i) => {
      if (!ids.includes(h.id) || h.mode === 'called' || this.rising[i] > 0) return;
      if (this.frozen[i]) this.wake(i);
      const next = this.raidTargets[0];
      if (!next) return;
      raidHusk(h, next);
      sent++;
    });
    return sent;
  }

  /** A raiding Husk that has stood its SMASH_TIME at its piece: it breaks, and the Husk goes on to the next whole one. */
  private smash(h: Husk): void {
    if (!h.lure || h.timer < SMASH_TIME) return;
    const k = this.raidTargets.findIndex((t) => t.x === h.lure!.x && t.z === h.lure!.z);
    const piece = this.raidTargets[k];
    if (piece) {
      this.raidTargets = this.raidTargets.filter((_, j) => j !== k);
      this.onSmash?.(piece.id, h.id);
    }
    const next = this.raidTargets[0];
    if (next) raidHusk(h, next);
    else {
      h.lure = null;
      h.timer = 0;
    }
  }

  /** The walls the Husks walk now (setWalls'): the plates' line of sight. */
  get walls(): Walls {
    return this.env.walls;
  }

  /** Whether husks[i]'s figure is on show: risen or rising, in range, and not hidden for a burn. */
  drawnAt(i: number): boolean {
    return i >= 0 && i < this.husks.length && !this.frozen[i] && this.meshes[i].body.visible;
  }

  /** Whether any Husk out is one the day clears: anyone not following the player. */
  private wild(): boolean {
    for (const h of this.husks) if (h.mode !== 'called') return true;
    return false;
  }

  /** Keeps only the called Husks (and their figures) in the night's lists, awake; the risen and spotted lists reset. */
  private keepCalled(): void {
    let k = 0;
    for (let i = 0; i < this.husks.length; i++) {
      if (this.husks[i].mode !== 'called') continue;
      this.husks[k] = this.husks[i];
      this.meshes[k] = this.meshes[i];
      this.rising[k] = 0;
      this.frozen[k] = false;
      this.meshes[k].body.visible = true;
      k++;
    }
    this.husks.length = this.meshes.length = this.rising.length = this.frozen.length = k;
    this.active.length = 0;
    for (let i = 0; i < k; i++) this.active.push(this.husks[i]);
    this.risen = [];
    this.spotted = [];
    this.shrouded = this.burnt = null;
  }

  private spawnNight(tp: TimePoint): void {
    this.clear();
    this.spawnedFor = tp.day;
    this.caught = false;
    this.huntIn = HUNT.every;
    this.env.rng = rngFor(this.world.seed, 'husk-ai', tp.day);
    this.setWalls(wallsAt(this.world, tp, this.run));
    this.huskSpeed = this.nightSpeed();
    this.wrong.clear();
    const ids = this.out(tp.day).filter((id) => !this.husks.some((h) => h.id === id)); // one following you is out already
    const husks = spawnHusks(this.world, tp.day, ids);
    for (const h of husks) if (this.add(h)) this.risen.push({ x: h.x, z: h.z });
    this.nextId = MAX_HUSKS;
  }

  /** Sinking figures (dawn's, or a stand let go of) animate on; each goes back to the pool once it is under. */
  private sinkOn(list: { husk: Husk; mesh: HuskMesh }[], dt: number): void {
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i];
      animateHusk(s.mesh, s.husk, dt);
      if (!s.mesh.sunk) continue;
      this.pool.release(s.mesh);
      list.splice(i, 1);
    }
  }

  /**
   * The hunt's clock runs down; at 0 it starts again, and draws the nearest patrolling Husk if the player is out: nobody
   * while one is on its way to a meeting, which is the one the player is to meet.
   */
  private hunt(dt: number, p: PlayerState): void {
    this.huntIn -= dt;
    if (this.huntIn > 0) return;
    this.huntIn = HUNT.every;
    const cell = worldToCell(p.x, p.z);
    if (this.hiddenIn >= 0 || isYard(cell) || this.meeting !== null) return;
    const c = cellCenter(cell);
    this.lure(c.x, c.z, HUNT.reach, true);
  }

  private add(h: Husk): boolean {
    const m = this.pool.acquire();
    if (!m) return false;
    m.wear(this.lookOf(h.id));
    m.emerge(h);
    h.speed = this.huskSpeed;
    this.husks.push(h);
    this.meshes.push(m);
    this.rising.push(CONFIG.HUSK.emerge);
    this.frozen.push(false);
    this.active.push(h);
    return true;
  }

  /** husks[i] is risen and awake: out of its burrow and in range, so a lure or a swing can reach it. */
  private awake(i: number): boolean {
    return this.rising[i] <= 0 && !this.frozen[i];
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
    this.meshes[i].body.visible = this.husks[i].id !== this.shrouded;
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
