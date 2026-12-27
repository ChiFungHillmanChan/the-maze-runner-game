import { CONFIG } from '../config';
import { PHASE_LENGTH, clockJumped, type Phase, type TimePoint } from '../core/clock';
import { CAST, npcDef, type NpcDef, type NpcId } from './cast';
import { seenBy, type Cover } from './cover';
import { scriptFor } from './lines';
import { WHISPERERS, cycleSeconds, poseAt, type NpcPose } from './routine';
import { applyTrust, setFlag, type PeopleState, type TrustChange } from './state';
import { caughtLine } from './talk';

// The people as the run sees them: where the routine puts everyone (routine.ts poseAt), and the little the player does
// to it. A walker waits for a player in their way, then walks through them (ruling C2: people are not solid); a meeting
// or a sickbed can be cut short, and the whisperers break up their meeting when they see the player (ruling C4).
// Nothing here is saved. A wait is gone at the walker's next arrival, a new day or any jump of the clock, and a cut
// lasts for its day, so after sleep, Continue, a debug jump or a reload everyone stands where poseAt says (Review
// Focus 2).

/** Metres of route just ahead of a walker that must be clear of the player. */
const AHEAD = 0.3;
/** Metres a walker walks on through the player after a wait, paying them no mind. */
const THROUGH = 2;
/** Seconds one walk can be held in all: the spare the routine leaves before every next stop, so it always ends in time. */
const HELD_MAX = 2 * CONFIG.PEOPLE.yieldMax;
/**
 * A walker going slower than this (m/s: their first steps from a stand, their last to one) is looked ahead of, and
 * timed through the player, as if going this fast, so neither reaches far along their day.
 */
const SLOWEST = 0.6;

/** One person's current walk, as the player has held it up. */
interface Walk {
  /** Seconds the walk is held back: they are where the routine had them that much earlier (poseAt's delay). */
  delay: number;
  /** Waiting for the player now, and for how long so far. */
  waiting: boolean;
  waited: number;
  /** Until this time on their delayed count (cycle seconds) they walk on through the player. */
  through: number;
}

const FRESH_WALK: Readonly<Walk> = Object.freeze({ delay: 0, waiting: false, waited: 0, through: -Infinity });
const freshWalk = (): Walk => ({ ...FRESH_WALK });
/** `w` as a fresh walk, in place: a still person's walk is reset every step, so nothing is made for it. */
const resetWalk = (w: Walk): void => {
  Object.assign(w, FRESH_WALK);
};

type Pt = { readonly x: number; readonly z: number };

/** The distance from `p` to the segment a–b. */
function segmentDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
  const f = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
  return Math.hypot(p.x - (a.x + dx * f), p.z - (a.z + dz * f));
}

const PHASES: readonly Phase[] = ['day', 'dusk', 'night', 'dawn'];

/** The time point `cs` seconds into cycle `day` (the inverse of cycleSeconds). */
function timeAt(day: number, cs: number): TimePoint {
  let t = Math.max(0, cs);
  for (const phase of PHASES) {
    if (t < PHASE_LENGTH[phase] || phase === 'dawn') return { day, phase, t: Math.min(t, PHASE_LENGTH[phase]) };
    t -= PHASE_LENGTH[phase];
  }
  throw new Error('unreachable');
}

/**
 * Where a runner out in the maze stands (RunnerSystem's hook, PeopleSim.mazePose): the metres, the yaw, whether they
 * are on the move, and how fast then (m/s).
 */
export interface MazePose {
  x: number;
  z: number;
  yaw: number;
  moving: boolean;
  speed: number;
}

/** Pure: everyone's pose from step to step, for one seed. */
export class PeopleSim {
  /**
   * Whether `id` is out of the base on `day` at `cs` seconds into it (lives.ts absentAt): the dead, and a runner kept
   * out, and a newcomer who has not come yet. They are left out of `poses`. Nobody is absent until a run system says so.
   */
  absent: (id: NpcId, day: number, cs: number) => boolean = () => false;
  /**
   * Where `id` stands in the maze at that time, or null when they are not out there. A runner out past their gate
   * (activity `away`, standing) is put there instead, on stage; with no hook they stay off stage as the routine has them.
   */
  mazePose: (id: NpcId, day: number, cs: number) => MazePose | null = () => null;

  private readonly walks = new Map<NpcId, Walk>();
  /** Each person's cut, on their delayed count (cycle seconds), for its day. poseAt takes one a day. */
  private readonly cuts = new Map<NpcId, { day: number; at: number }>();
  private last: TimePoint | null = null;
  private home = false;
  /** The last step's `heeds`. */
  private heeds: NpcId | null = null;
  private current: NpcPose[] = [];

  constructor(readonly seed: number) {}

  /** Everyone present at the last step, in CAST order: on stage or not (asleep, out past the gate). */
  get poses(): readonly NpcPose[] {
    return this.current;
  }

  /** The time of the last step; null before the first, and once everyoneHome changes (the next step starts afresh). */
  get time(): TimePoint | null {
    return this.last;
  }

  /** Debug (Alt+P): everyone stays in the base, the runners at their gates (poseAt's `home`). */
  get everyoneHome(): boolean {
    return this.home;
  }

  set everyoneHome(on: boolean) {
    if (on === this.home) return;
    this.home = on;
    this.walks.clear(); // their routes changed under them
    this.last = null;
  }

  /**
   * Ends `id`'s current meet or hurt stop at `at` (cycle seconds of `day`): a meeting broken up goes on to the stop
   * after it, and someone bandaged gets up and goes back to the work of that hour (routine poseAt). On the way there
   * they turn back where they stand. The cut is kept on their delayed count, `at` less the wait they are held by, so
   * it lands at once on someone waiting for the player. Nothing happens unless that stop is current at `at`, so a
   * second cut the same day changes nothing. A cut lasts for its day.
   */
  cut(id: NpcId, day: number, at: number): void {
    const def = npcDef(id), tp = timeAt(day, at);
    if (this.absent(id, day, at)) return;
    const delay = this.last?.day === day ? (this.walks.get(id)?.delay ?? 0) : 0;
    const now = poseAt(def, tp, this.seed, this.cutOf(id, day), delay, this.home);
    if (now.activity === 'meet' || now.activity === 'hurt') this.cuts.set(id, { day, at: at - delay });
  }

  /**
   * One step: the time after it, the game seconds the clock should have advanced to get there (the frame's dt times
   * the time scale), and where the player stands. A jump of the clock from the last step (core/clock clockJumped) or
   * a new day ends every wait; a new day also drops the day before's cuts. A wait counts the time the clock really
   * moved, so steps that bring none (time held still) leave the waiter where they stand. When the 0.3 m of route ahead
   * of a walker passes within yieldDist of the player ahead of them, the walker stops and faces the player, idle, for
   * up to yieldMax s, then walks through them for 2 m; one walk is held 2 × yieldMax s at most, the spare the routine
   * leaves, so it still ends before the next stop. `heeds`, the one the player has walked up to and faces from any side
   * (game/interact faced), waits for them by the same rule: the offer to talk was gone before a hand reached the key
   * (blind play, 2026-12-27). A runner on the run out to the maze stops for nobody: they are due
   * past their gate as the maze takes them (RUNNERS.leave), with no time to spare.
   */
  step(tp: TimePoint, dt: number, player: Pt, heeds: NpcId | null = null): void {
    this.heeds = heeds;
    const cs = cycleSeconds(tp), last = this.last;
    const newDay = last === null || last.day !== tp.day;
    const moved = newDay ? 0 : cs - cycleSeconds(last);
    if (newDay || clockJumped(last, tp, dt)) this.walks.clear();
    if (newDay) for (const [id, c] of this.cuts) if (c.day !== tp.day) this.cuts.delete(id);
    this.last = { day: tp.day, phase: tp.phase, t: tp.t };
    const poses: NpcPose[] = [];
    for (let k = 0; k < CAST.length; k++) { // an index, not for-of: the cast is frozen, and its iterator allocates each step
      const def = CAST[k];
      if (!this.absent(def.id, tp.day, cs)) {
        poses.push(this.inMaze(def, tp.day, cs, this.poseOf(def, tp, cs, Math.max(0, moved), player)));
      } else this.walks.delete(def.id);
    }
    this.current = poses;
  }

  /**
   * Whether `id` stands at today's meeting now: at their meet slot and still. On the way there they are not yet (a
   * walk's pose carries its stop's activity, and a walker waiting for the player shows 'idle'); standing, nobody
   * waits, so this pose is the routine's own.
   */
  atMeeting(id: NpcId): boolean {
    const p = this.current.find((q) => q.id === id);
    return p !== undefined && p.activity === 'meet' && p.gait === 'still';
  }

  /**
   * The whisperers look up from their meeting (ruling C4). While any of them stands at it (atMeeting), if one sees the
   * `player` (cover seenBy), all three break up now (cut), and the nearest says a curt line, `${name}: ${line}` (their
   * script's caughtLine for `day`, which names the player by `playerName`, the name they gave: "newcomer" while null).
   * Walking up openly costs no trust; a player seen crouched was creeping up on them,
   * which applies `spied` to each of them still in the base (once a day: applyTrust), sets `spied.<id>` and adds
   * `They saw you creeping up.`
   * The toasts to show and the trust changes made; none when nobody saw them.
   */
  watch(
    player: { x: number; z: number; crouched: boolean }, cover: readonly Cover[], st: PeopleState, day: number, playerName: string | null = null,
  ): { toasts: string[]; changes: TrustChange[] } {
    const toasts: string[] = [], changes: TrustChange[] = [];
    const meeting = WHISPERERS.filter((id) => this.atMeeting(id));
    if (!meeting.some((id) => seenBy(this.current.find((p) => p.id === id)!, player, cover))) return { toasts, changes };
    const away = (p: NpcPose): number => Math.hypot(p.x - player.x, p.z - player.z);
    const near = this.current.filter((p) => WHISPERERS.includes(p.id)).reduce((a, b) => (away(b) < away(a) ? b : a));
    this.breakMeeting();
    toasts.push(`${npcDef(near.id).name}: ${caughtLine(scriptFor(near.id), day, playerName)}`);
    if (player.crouched) {
      for (const { id } of this.current.filter((p) => WHISPERERS.includes(p.id))) {
        const c = applyTrust(st, id, 'spied', day);
        if (c) changes.push(c);
        setFlag(st, `spied.${id}`, day);
      }
      toasts.push('They saw you creeping up.');
    }
    return { toasts, changes };
  }

  /**
   * The whisperers' meeting breaks up now (watch, or a reply's breakMeeting effect: the hook Phase 4 builds on, as no
   * script of Phase 2 opens on a meeting, ruling P2-R19): all three are cut at the last step's time, so they head back
   * to work from where they stand. Their poses follow at once. Nothing happens outside a meeting, and a cut lasts for
   * its day.
   */
  breakMeeting(): void {
    const tp = this.last;
    if (!tp) return;
    const at = cycleSeconds(tp), cut = new Set<NpcId>();
    for (const id of WHISPERERS) {
      const before = this.cuts.get(id);
      this.cut(id, tp.day, at);
      if (this.cuts.get(id) !== before) cut.add(id);
    }
    if (cut.size === 0) return;
    const delayOf = (id: NpcId): number => this.walks.get(id)?.delay ?? 0;
    this.current = this.current.map((p) => (cut.has(p.id) ? this.routine(npcDef(p.id), tp, delayOf(p.id)) : p));
  }

  private cutOf(id: NpcId, day: number): number | null {
    const c = this.cuts.get(id);
    return c && c.day === day ? c.at : null;
  }

  /** The routine's pose, held back `delay` s along their own day. */
  private routine(def: NpcDef, tp: TimePoint, delay: number): NpcPose {
    return poseAt(def, tp, this.seed, this.cutOf(def.id, tp.day), delay, this.home);
  }

  /** `pose`, or where the maze hook has a runner out past their gate: on stage, running while it moves (looking about them while it stands), still `away`. */
  private inMaze(def: NpcDef, day: number, cs: number, pose: NpcPose): NpcPose {
    if (pose.activity !== 'away' || pose.gait !== 'still') return pose;
    const m = this.mazePose(def.id, day, cs);
    if (m === null) return pose;
    const there: NpcPose = { ...pose, x: m.x, z: m.z, yaw: m.yaw, gait: m.moving ? 'jog' : 'still', speed: m.moving ? m.speed : 0, onStage: true };
    // Stopped out there, at a landmark of their round: they look about them before they run on.
    if (!m.moving) there.task = 'scan';
    return there;
  }

  /** A person's pose this step, `moved` game seconds after the last. */
  private poseOf(def: NpcDef, tp: TimePoint, cs: number, moved: number, player: Pt): NpcPose {
    let w = this.walks.get(def.id);
    if (!w) this.walks.set(def.id, (w = freshWalk()));
    let pose = this.routine(def, tp, w.delay);
    if (pose.gait === 'still') {
      // Arrived, or standing all along: a wait holds up one walk only. A walk to a stop ends HELD_MAX s or more before
      // the next, so dropping the delay leaves them standing where they are. A step of a job (people/work) may be
      // shorter than the delay: then, on time, they would be off it already, and dropping it would jump them there.
      // They make it up as they stand instead, their own clock at twice the pace, and walk on still that much late.
      const delay = w.delay;
      resetWalk(w);
      if (delay === 0) return pose;
      const now = this.routine(def, tp, 0);
      if (now.gait === 'still' && now.x === pose.x && now.z === pose.z) return now;
      const less = this.routine(def, tp, Math.max(0, delay - moved));
      if (less.gait !== 'still' || less.x !== pose.x || less.z !== pose.z) {
        w.delay = delay;
        return pose;
      }
      w.delay = Math.max(0, delay - moved);
      return less;
    }
    // On the run out to the maze: they stop for nobody (see step).
    if (pose.activity === 'away') return pose;
    const speed = Math.max(pose.speed, SLOWEST);
    if (w.waiting) {
      // Held where they stood at the last step: is the player still in the way there?
      const held = this.routine(def, tp, w.delay + moved);
      const room = Math.min(CONFIG.PEOPLE.yieldMax - w.waited, HELD_MAX - w.delay);
      if (room > 0 && (def.id === this.heeds || this.inWay(def, tp, w.delay + moved, held, speed, player))) {
        const hold = Math.min(moved, room);
        w.delay += hold;
        w.waited += hold;
        if (hold < room) return facing(held, player);
        // Waited long enough: on through the player.
        w.through = cs - w.delay + THROUGH / speed;
      }
      w.waiting = false;
      return this.routine(def, tp, w.delay);
    }
    if (cs - w.delay >= w.through && w.delay < HELD_MAX && (def.id === this.heeds || this.inWay(def, tp, w.delay, pose, speed, player))) {
      w.waiting = true;
      w.waited = 0;
      return facing(pose, player);
    }
    return pose;
  }

  /** Whether the player, ahead of `here`, is within yieldDist of the next 0.3 m of the route. */
  private inWay(def: NpcDef, tp: TimePoint, delay: number, here: NpcPose, speed: number, player: Pt): boolean {
    const px = player.x - here.x, pz = player.z - here.z;
    if (px * Math.sin(here.yaw) - pz * Math.cos(here.yaw) <= 0) return false; // beside or behind them
    const ahead = this.routine(def, tp, delay - AHEAD / speed);
    return segmentDistance(player, here, ahead) <= CONFIG.PEOPLE.yieldDist;
  }
}

/** Waiting: standing still, idle, turned to the player. */
function facing(pose: NpcPose, player: Pt): NpcPose {
  return { ...pose, gait: 'still', speed: 0, activity: 'idle', yaw: Math.atan2(player.x - pose.x, -(player.z - pose.z)) };
}
