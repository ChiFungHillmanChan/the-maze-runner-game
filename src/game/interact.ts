import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { anchorOf, worldToCell, type Dir } from '../core/grid';
import { BEDROLL_ANCHOR, SHELTER, WALKIN_HOUSES, footprint, houseWalls, roomAt } from '../core/baseLayout';
import type { RunState } from '../core/rules';
import type { TruckAct } from '../core/truck';
import { segmentEntry } from '../core/wallBoxes';
import type { World } from '../core/world';
import type { BreakAct } from '../people/breakables';
import type { NpcId } from '../people/cast';
import type { StationId } from '../people/duties';
import type { NpcPose } from '../people/routine';
import { FREE_RULES, type StoryRules, type StoryUse, type StoryUseKind } from '../story/beat';
import { exitPrompt } from '../ui/exitPanel';
import type { PlayerState } from './player';

export type Interaction =
  | { kind: 'page'; page: number }
  | { kind: 'hide'; spot: number }
  /** The exit's panel; `cold` is the exit's line when it will not answer (C22, exitPrompt), and E then does nothing. */
  | { kind: 'exit'; cold?: string }
  | { kind: 'bedroll' }
  | { kind: 'talk'; npc: NpcId; /** The name they go by, when not their own (beta stage 04: "Unnamed"). */ name?: string }
  /** The duty board: it says today's duty (game/duties). */
  | { kind: 'board' }
  /** A station with work to start (a field whose bed needs work, the tree to fell, the hearth...), and what E begins there. */
  | { kind: 'duty'; station: StationId; prompt: string }
  /** The running task's station, with what E does there now (its step's prompt and the Use button's verb). */
  | { kind: 'task'; prompt: string; verb: string }
  /** The cookhouse's serving table (game/baseLife): eat a meal there now, or else take a bowl to give someone. */
  | { kind: 'cookhouse'; eat: boolean }
  /** The runner test's start post: take the test, or run the course again once it has been passed. */
  | { kind: 'runnerTest'; again: boolean }
  /** The Chart House board: it says the zones' chart. */
  | { kind: 'chartBoard' }
  /** Something the story offers here (StoryUse): what E does, in the story's own words, and the Use button's verb. */
  | { kind: 'story'; use: StoryUseKind; prompt: string; verb: string }
  /** A breakable piece (people/breakables) and what E does to it: strike it, ask an axe-holder, or set it alight. */
  | { kind: 'break'; id: string; act: BreakAct; prompt: string; verb: string }
  /** The old truck (game/truck) and what E does there: drive her, ride beside Lio, take the lesson, get out, or look. */
  | { kind: 'truck'; act: TruckAct; prompt: string; verb: string };

/** A target counts within this many metres of its anchor... */
export const REACH = 1.6;
/** ...and within this angle either side of where the player faces. */
export const VIEW_HALF_ANGLE = Math.PI / 3;
/**
 * ...or right at hand, this near (m), whichever way the player faces: the card says `here`, so E has to answer. Of two
 * with one priority, the one in view comes before the one only at hand.
 */
export const AT_HAND = 0.9;
/** The priority of a target that answers all `around` while it is out of view: under all that is in view but the things to break (-1). */
const UNSEEN = -0.5;
/** The bedroll answers from anywhere in the shelter it is looked at from, not only from beside it. */
export const BED_REACH = 2.4;

const COS_VIEW = Math.cos(VIEW_HALF_ANGLE);
const SHELTER_BOX = footprint(SHELTER);
/** The walk-in houses' walls, each door's gap left. */
const HOUSE_WALLS = WALKIN_HOUSES.flatMap((p) => houseWalls(p, false));

/**
 * Sleep is allowed only once the night has begun properly: the gates shut, the big shift done and the Husks' scream
 * over (NIGHTS.sleepAfter). Every night, without end.
 */
export function canSleep(tp: TimePoint): boolean {
  return tp.phase === 'night' && tp.t >= CONFIG.NIGHTS.sleepAfter;
}

/**
 * A use target a run system adds (RunSystem.anchors): `target` answers within `reach` m of (x, z), inside the view
 * cone. The built-in targets are priority 0; a higher priority in reach and view wins over any nearer lower one, so a
 * running task (priority 2) always owns its press.
 */
export interface UseAnchor {
  x: number;
  z: number;
  reach: number;
  target: Interaction;
  priority: number;
  /**
   * Answers only from the same walk-in house's room as (x, z), or with both outside (part 6b): a duty's station and a
   * person, never used or talked to through a wall. A person answers through the open doorway too. Unset, an anchor answers from anywhere in its reach (the story's,
   * such as the climb's logs at the workshop, reached round it).
   */
  walled?: boolean;
  /**
   * Answers whichever way the player faces, from anywhere in its reach: the running task's own station, which the card
   * calls `here`, and the bedroll, underfoot by the time you are at it. Not in view it gives way to whatever is (a person, a bed), but not to a thing to break.
   */
  around?: boolean;
}

/**
 * The target the player would use with E: of the anchors in reach and inside the view cone, the highest priority, then
 * the nearest. The built-in targets are priority 0 with REACH; `extra` (the run systems' anchors) bring their own. A
 * wall-mounted target answers only from inside its own cell, and the bedroll only from inside the shelter, so nothing is
 * ever used through the wall behind it. (From anywhere else its anchor is out of reach anyway, or behind that wall.)
 * `rules` are the story's (StorySystem.rules()): the exit's panel answers only while they make it live, and the bedroll
 * only while they allow sleep.
 */
export function findInteraction(
  p: PlayerState, world: World, run: RunState, tp: TimePoint, extra: readonly UseAnchor[] = NO_ANCHORS, rules: Readonly<StoryRules> = FREE_RULES,
): Interaction | null {
  // Every frame: no closure and no iterator here (they were most of this call's garbage), only a target once one is found.
  const here = worldToCell(p.x, p.z);
  const b = BEST;
  b.x = p.x;
  b.z = p.z;
  b.fx = Math.sin(p.yaw);
  b.fz = -Math.cos(p.yaw);
  b.priority = -Infinity;
  b.dist = Infinity;
  b.seen = false;
  let best: Interaction | null = null;

  const pages = world.pages, spots = world.hideSpots;
  for (let i = 0; i < pages.length; i++) {
    const pp = pages[i];
    if (!pp.held && !run.pages[pp.page - 1] && onWall(here, pp.cell, pp.side)) best = { kind: 'page', page: pp.page };
  }
  for (let i = 0; i < spots.length; i++) if (onWall(here, spots[i].cell, spots[i].side)) best = { kind: 'hide', spot: spots[i].id };
  if (onWall(here, world.exit.cell, world.exit.side)) {
    const cold = exitPrompt(tp, rules.exitLive);
    best = cold === null ? { kind: 'exit' } : { kind: 'exit', cold };
  }
  // The sealed door has no anchor of its own: the Husk's core opens it, at its socket (the story's use, Task 26).
  const inShelter = p.x >= SHELTER_BOX.minX && p.x <= SHELTER_BOX.maxX && p.z >= SHELTER_BOX.minZ && p.z <= SHELTER_BOX.maxZ;
  if (rules.sleep && canSleep(tp) && inShelter && better(BEDROLL_ANCHOR.x, BEDROLL_ANCHOR.z, BED_REACH, 0, true)) best = { kind: 'bedroll' };
  // A walk-in house's walls stand between its room and the yard (part 6b): a walled anchor answers only from the same
  // room as it, or both outside, so no station indoors is used, or anyone talked to, through a wall. Someone seen through
  // the doorway answers (it stands open with either of you this near), so they are offered and not the door they stand at.
  const room = roomAt(p.x, p.z);
  // Of the people in view, the one looked at, not whoever stands nearest at the side (blind play, round 7: in a crowd E
  // took somebody else eleven times).
  let person = -1, least = Infinity;
  for (let i = 0; i < extra.length; i++) {
    const a = extra[i];
    if (a.target.kind !== 'talk' || a.priority !== 0) continue;
    const n = asideFrom(a.x - p.x, a.z - p.z, b.fx, b.fz);
    if (n >= least || Math.hypot(a.x - p.x, a.z - p.z) > a.reach || (a.walled === true && roomAt(a.x, a.z) !== room && !throughDoorway(p, a))) continue;
    person = i;
    least = n;
  }
  for (let i = 0; i < extra.length; i++) {
    const a = extra[i];
    if (person >= 0 && i !== person && a.target.kind === 'talk' && a.priority === 0) continue;
    if (a.walled === true && roomAt(a.x, a.z) !== room && !(a.target.kind === 'talk' && throughDoorway(p, a))) continue;
    if (better(a.x, a.z, a.reach, a.priority, a.around)) best = a.target;
  }
  return best;
}

/** How far off someone at (dx, dz) is for a look along (fx, fz): metres, and one and a half more for each metre to the side; Infinity out of view. */
function asideFrom(dx: number, dz: number, fx: number, fz: number): number {
  const d = Math.hypot(dx, dz), ahead = dx * fx + dz * fz;
  if (d <= 1e-6) return 0;
  return ahead / d < COS_VIEW ? Infinity : d + 1.5 * Math.abs(dx * fz - dz * fx);
}

/** Whether `a`, in its reach of `p`, is seen from there past every house's walls: through a doorway. */
function throughDoorway(p: Readonly<{ x: number; z: number }>, a: UseAnchor): boolean {
  if (Math.hypot(a.x - p.x, a.z - p.z) > a.reach) return false;
  for (let i = 0; i < HOUSE_WALLS.length; i++) if (segmentEntry(p.x, p.z, a.x, a.z, HOUSE_WALLS[i], 0) !== Infinity) return false;
  return true;
}

const NO_ANCHORS: readonly UseAnchor[] = Object.freeze([]);

/**
 * findInteraction's search so far: where the player stands and faces, and the best target's priority and distance.
 * One for the module, set afresh by each call (which never runs inside itself).
 */
const BEST = { x: 0, z: 0, fx: 0, fz: 0, priority: -Infinity, dist: Infinity, seen: false };

/**
 * True, and the new best, when the anchor at (x, z) is in `reach`, in view or at hand (AT_HAND), and before the best so
 * far: of a higher priority, or as high and in view where that one is not, or as high, as seen and nearer. One that
 * answers all `around` counts out of view too, at UNSEEN.
 */
function better(x: number, z: number, reach = REACH, rank = 0, around = false): boolean {
  const b = BEST;
  if (rank < b.priority) return false;
  const dx = x - b.x, dz = z - b.z;
  const d = Math.hypot(dx, dz);
  if (d > reach) return false;
  const seen = d <= 1e-6 || (dx * b.fx + dz * b.fz) / d >= COS_VIEW; // standing on the anchor counts as facing it
  const aside = !seen && d > AT_HAND, priority = aside ? UNSEEN : rank;
  if (aside && (!around || priority < b.priority)) return false;
  if (priority === b.priority && (seen === b.seen ? d >= b.dist : b.seen)) return false;
  b.priority = priority;
  b.seen = seen;
  b.dist = d;
  return true;
}

/** A wall-mounted target, which answers only from inside its own cell (`here`), at the built-in reach and priority. */
function onWall(here: number, cell: number, side: Dir): boolean {
  if (cell !== here) return false;
  const a = anchorOf(cell, side);
  return better(a.x, a.z, REACH, 0);
}

/**
 * Everyone on stage can be talked to (spec §6.4): one anchor each where they stand, within CONFIG.PEOPLE.talkReach and
 * at the built-in targets' priority, 0, so the nearest of them and the built-in targets wins, and any of them before a
 * door to break (game/breaks, -1); never through a house's wall (walled, part 6b), but through its doorway. Asleep, out past the gate
 * or out on a run (activity 'away', on stage when the maze shows them), nobody answers.
 */
export function talkAnchors(poses: readonly NpcPose[]): UseAnchor[] {
  return poses.filter((p) => p.onStage && p.activity !== 'away').map((p) => ({
    x: p.x, z: p.z, reach: CONFIG.PEOPLE.talkReach, target: { kind: 'talk', npc: p.id }, priority: 0, walled: true,
  }));
}

/**
 * The person E would talk to from where `p` stands, upright: they stop for it (people/sim `heeds`). Null for a
 * player crouched, who is creeping after them. Every step: no garbage.
 */
export function faced(p: Pick<PlayerState, 'x' | 'z' | 'yaw' | 'crouched'>, poses: readonly NpcPose[]): NpcId | null {
  if (p.crouched) return null;
  const fx = Math.sin(p.yaw), fz = -Math.cos(p.yaw), room = roomAt(p.x, p.z);
  let id: NpcId | null = null, least = Infinity;
  for (let i = 0; i < poses.length; i++) {
    const q = poses[i];
    if (!q.onStage || q.activity === 'away') continue;
    const dx = q.x - p.x, dz = q.z - p.z, n = asideFrom(dx, dz, fx, fz);
    if (n >= least || Math.hypot(dx, dz) > CONFIG.PEOPLE.talkReach || roomAt(q.x, q.z) !== room) continue;
    least = n;
    id = q.id;
  }
  return id;
}

/**
 * The story's uses (Beat.uses) as use targets: each where the story puts it, within its own reach and at its own
 * priority, so a use the story ranks above a talk (priority 0) wins at the same spot.
 */
export function storyAnchors(uses: readonly StoryUse[]): UseAnchor[] {
  return uses.map((u) => ({ x: u.x, z: u.z, reach: u.reach, priority: u.priority, target: { kind: 'story', use: u.use, prompt: u.prompt, verb: u.verb } }));
}
