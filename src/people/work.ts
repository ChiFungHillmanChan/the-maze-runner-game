import { BASE_PROPS, TREES, doorStep, toWorld, type BaseProp } from '../core/baseLayout';
import { BOARDS, POT } from '../core/houseRooms';
import type { NpcDef, NpcId } from './cast';
import { strideAt, walkSeconds, type Stride } from './gait';
import { sharedSpot, type PlaceId, type Spot } from './places';
import { wayBetween } from './walkGraph';

// What people do at their work (spec §6.3). A stop at work is not one spot and one motion: it is a round of real steps
// at things that stand in the base already. A farmer weeds a stretch of the first row, moves along it and round the
// plot's corner; the cook goes in to her pantry, board, pot and table (part 6b: the healer and the mender work inside
// too); the builder fetches from the woodpile and fits at the workshop's front; the lookout walks a beat between the
// tower and the east gate and rings the bell at the rope in the tower's ground room. Hands hold the tool of the job while working, and are empty otherwise (people/held heldByPerson, by the
// task and the place: a farmer's hoe, a builder's hammer), so every step reads with that tool or bare-handed. A round is
// fitted into the time the stop has, whole steps only, so it starts at the stop's slot and is back on it as the stop
// ends; the routine (people/routine poseAt) asks where its person is at a second of it. All of it is a pure function of
// the stop and the time, as the routine is.

/** What someone's hands are at, standing at work; the figures play the motion of the same name (render/people). */
export type Task = 'tend' | 'gather' | 'bench' | 'pound' | 'scan' | 'ring' | 'chart' | 'rest';

/** Presentation only. The underlying task still owns the station's duration and beats. */
export type WorkAction =
  | 'fetch' | 'prep' | 'stir' | 'serve'
  | 'fit' | 'saw' | 'wheel'
  | 'mix' | 'reachHerbs' | 'checkCot'
  | 'draft' | 'trace' | 'listen' | 'inspect' | 'pullRope'
  | 'observe' | 'copy' | 'soil';

/**
 * Seconds one go of each task takes: the length of its motion (tests/render/people pins each to its clip), so a step
 * of whole goes ends as the figure straightens, never part-way through a bend. `rest` is standing easy, counted in
 * seconds.
 */
export const TASK_SECONDS: Readonly<Record<Task, number>> = Object.freeze({
  tend: 4.5, gather: 3.2, bench: 3.2, pound: 2.4, scan: 6, ring: 2, chart: 3.6, rest: 1,
});

/**
 * The moments of one go of a task at which the work lands, in seconds into the go: a reach into the soil, a hand's
 * stroke on a sill, the fist coming down, the bell rope at the bottom of its pull (tests/render/workClips pins each to
 * its clip). What is heard of a task is heard then (game/baseLife), and the bell's tolls fall on the pulls.
 */
export const TASK_BEATS: Readonly<Record<Task, readonly number[]>> = Object.freeze({
  tend: [1.0125, 1.6375, 2.2625, 2.8875], gather: [], bench: [1, 1.8], pound: [0.792, 1.632], scan: [], ring: [0.72], chart: [], rest: [],
});

/**
 * The motion a task is done with at a place (R14). The hoe at the fields and the axe at the forest's edge are swung
 * standing, both hands on the haft, as pound is, so tend there is done with pound's motion, its beats and its go
 * (TASK_BEATS, TASK_SECONDS); tend anywhere else stays the crouched hands' work, and every other task is its own. The
 * routines are not changed by it: a step of tend still lasts whole goes of tend (a hoeing step can end part-way
 * through a swing, which the motion's fade covers). It makes nothing: it is read for every figure, every frame.
 */
export function workMotion(task: Task, place: PlaceId): Task {
  return task === 'tend' && (place === 'fields' || place === 'forestEdge') ? 'pound' : task;
}

/** Whether a beat of `task` falls after `from` s into a step of it and at or before `to` s. */
export function beatIn(task: Task, from: number, to: number): boolean {
  const loop = TASK_SECONDS[task];
  for (const b of TASK_BEATS[task]) if (b + (Math.floor((from - b) / loop) + 1) * loop <= to) return true;
  return false;
}

/** A task whose work lands in strokes: reaches into the soil, strokes on a sill, the fist coming down. */
export type StrokeTask = 'tend' | 'bench' | 'pound';

/**
 * One round of a task's strokes: the part of its motion from `from` to `to`, in seconds into a go, that is played over
 * and over by someone working for as long as they like and not by the go: your own body at a duty (game/duties;
 * render/clips roundClip closes it, so it goes round with no jump). The work lands `lands` times in it, evenly, the
 * first `first` s into the round: tend's two are a reach of each hand; pound's round starts with the fist at rest on
 * the surface, so the strike lands near its end. tests/render/workClips pins each to its clip.
 */
export const TASK_STROKES: Readonly<Record<StrokeTask, { readonly from: number; readonly to: number; readonly lands: number; readonly first: number }>> = Object.freeze({
  tend: { from: 1.0125, to: 2.2625, lands: 2, first: 0 }, bench: { from: 1, to: 1.8, lands: 1, first: 0 },
  pound: { from: 0.84, to: 1.68, lands: 1, first: 0.792 },
});

/** Seconds from one landing of `task` to the next, at the motion's own pace. */
export function strokeSeconds(task: StrokeTask): number {
  const s = TASK_STROKES[task];
  return (s.to - s.from) / s.lands;
}

/**
 * The moment of `task`'s round, in seconds into it, `landings` landings into a spell of work: at each whole number the
 * work lands, and between two the round goes evenly on. It makes nothing: it is read every frame.
 */
export function strokeTime(task: StrokeTask, landings: number): number {
  const s = TASK_STROKES[task], length = s.to - s.from, round = s.first / length + landings / s.lands;
  return (round - Math.floor(round)) * length;
}

/** The dusk bell's tolls, in seconds into dusk (game/baseLife sounds them): one to each pull of the rope, a go of `ring` apart. */
export const BELL_TOLLS: readonly number[] = Object.freeze([1, 3, 5]);

type Pt = { readonly x: number; readonly z: number };

/** One step of a round: where they stand, the way they face, what they do and how many goes of it. */
export interface Station extends Spot {
  readonly task: Task;
  readonly action?: WorkAction;
  readonly goes: number;
  /** Corners walked through on the way here from the step before (else the straightest clear way, walkGraph wayBetween). */
  readonly via?: readonly Pt[];
  /** A step far from the rest (the haul to the woodpile): left out when the stop is too short for it. */
  readonly far?: boolean;
}

/** A walk between two steps: its corners and its metres. */
export interface Leg {
  readonly points: readonly Pt[];
  readonly length: number;
}

/**
 * A round of steps, walked in order and round again: `legs[k]` leads from step k to the next (the last back to the
 * first), `enter` from the stop's slot to the first step and `leave` from the last step back to the slot.
 */
export interface Round {
  readonly stations: readonly Station[];
  readonly legs: readonly Leg[];
  readonly enter: Leg;
  readonly leave: Leg;
}

/**
 * A job: what its person does through a stop at `slot`. `rounds` are tried in order, the first whose one round fits the
 * stop's time (the full one, then one without its far steps); with time for none they stand at the slot at `idle`,
 * facing `idleYaw`. A job done `once` goes through its first round's steps one time and stays at the last, which is at
 * the slot, for as long as the stop lasts.
 */
export interface Job {
  readonly slot: Readonly<Spot>;
  readonly rounds: readonly Round[];
  readonly once: boolean;
  readonly idle: Task;
  readonly idleYaw: number;
}

const prop = (id: string): BaseProp => {
  const p = BASE_PROPS.find((q) => q.id === id);
  if (!p) throw new Error(`the base has no ${id}`);
  return p;
};

/** The yaw that faces from `from` to `to` (0 faces -z; `+ 0` keeps -0 out). */
const yawToward = (from: Pt, to: Pt): number => Math.atan2(to.x - from.x, -(to.z - from.z)) + 0;

/** A step at `at`, facing `toward`. */
const step = (at: Pt, toward: Pt, task: Task, goes: number, detail?: WorkAction | Pick<Station, 'via' | 'far' | 'action'>): Station =>
  Object.freeze({ x: at.x, z: at.z, yaw: yawToward(at, toward), task, goes,
    ...(typeof detail === 'string' ? { action: detail } : detail) });

/** A step on the stop's own slot, facing as the slot does or toward `toward`. */
const onSlot = (slot: Readonly<Spot>, task: Task, goes: number, toward?: Pt, action?: WorkAction): Station =>
  Object.freeze({ x: slot.x, z: slot.z, yaw: toward ? yawToward(slot, toward) : slot.yaw, task, goes, action });

function legOf(points: readonly Pt[]): Leg {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  return Object.freeze({ points: Object.freeze(points.map((p) => Object.freeze({ x: p.x, z: p.z }))), length });
}

/** The walk from `a` to `b`: through `via` when given, else the straightest clear way; nothing to walk when they are one spot. */
function legBetween(a: Pt, b: Pt, via?: readonly Pt[]): Leg {
  if (via && via.length > 0) return legOf([a, ...via, b]);
  if (a.x === b.x && a.z === b.z) return legOf([a, b]);
  const way = wayBetween(a, b);
  if (!way) throw new Error(`no way from ${a.x},${a.z} to ${b.x},${b.z}`);
  return legOf(way);
}

/**
 * The round through `stations` from `slot`: its legs, each by the next step's `via` (the last back to the first by
 * `close`), and the ways in from the slot and back out to it (`home`, the corners from the last step to the slot).
 */
function roundOf(slot: Readonly<Spot>, stations: readonly Station[], close?: readonly Pt[], home?: readonly Pt[]): Round {
  const n = stations.length, last = stations[n - 1];
  const legs = stations.map((s, k) => (k + 1 < n ? legBetween(s, stations[k + 1], stations[k + 1].via) : legBetween(s, stations[0], close)));
  // A round whose first step is on the slot comes home by its own last leg.
  const first = stations[0], fromSlot = first.x === slot.x && first.z === slot.z;
  const leave = home === undefined && fromSlot ? legs[n - 1] : legBetween(last, slot, home);
  return Object.freeze({ stations, legs, enter: legBetween(slot, first, fromSlot ? undefined : first.via), leave });
}

/** A job whose round is `stations`; if any is `far`, a second round without them. The far steps come last in a round, so no kept step's corners lead from one left out. */
function jobOf(
  slot: Readonly<Spot>, stations: readonly Station[],
  how: { close?: readonly Pt[]; home?: readonly Pt[]; once?: boolean; idle?: Task; idleYaw?: number } = {},
): Job {
  const rounds = [roundOf(slot, stations, how.close, how.home)];
  const near = stations.filter((s) => !s.far);
  if (near.length > 0 && near.length < stations.length) rounds.push(roundOf(slot, near));
  return Object.freeze({
    slot, rounds, once: how.once === true, idle: how.idle ?? stations[0].task, idleYaw: how.idleYaw ?? stations[0].yaw,
  });
}

/**
 * How far someone stands from what they work at, in metres from its face to their own middle. Each is what the
 * motions reach, measured on every body (tests/render/workClips pins them): at a wall, a rail or a post the fists of
 * bench and pound come 0.55 m forward, so they meet it; a sill, a window box or the map board stands out up to 0.2 m
 * from its wall, so they stand that much further off; and bending to the foot of something solid (tend, gather) the
 * head comes 0.98 m forward, so they stand clear of it by that and a hand's breadth.
 */
export const REACH = Object.freeze({ hand: 0.6, sill: 0.75, foot: 1.15 });
const AT_HAND = REACH.hand, AT_SILL = REACH.sill, AT_FOOT = REACH.foot;
/** How far outside a plot's edge someone stands to work its edge, and walks along it (m). */
const BESIDE = 0.45;

/**
 * The fields: a stretch of the first row from the working edge, a pace along it, then out round the plot's corner to
 * work its side at two places, and back. They walk the grass beside the plot, never across the rows.
 */
function farm(slot: Readonly<Spot>): Job {
  const f = prop('field1'), hw = f.w / 2, hd = f.d / 2;
  const at = (u: number, v: number): Pt => toWorld(f, u, v);
  // Which half of the edge the slot is on: its side lane is that side's.
  const c = at(0, 0), r = at(1, 0), s = (slot.x - c.x) * (r.x - c.x) + (slot.z - c.z) * (r.z - c.z) < 0 ? -1 : 1;
  const edge = hd - 0.6, lane = hd + BESIDE, side = s * (hw + BESIDE);
  const corner = at(side, lane);
  return jobOf(slot, [
    onSlot(slot, 'tend', 2, undefined, 'soil'),
    step(at(s * 1.7, edge), at(s * 1.7, 0), 'tend', 2, 'soil'),
    step(at(side, 2.2), at(0, 2.2), 'tend', 2, { via: [at(s * 2.4, lane), corner], action: 'soil' }),
    step(at(side, -1.3), at(0, -1.3), 'tend', 2, 'soil'),
  ], { close: [corner, at(s * 3.6, lane)] });
}

/** A step under tree `i`, on its side toward the base, facing it: off its bark by a bend's reach. */
function under(i: number, task: Task, goes: number): Station {
  const t = TREES[i];
  return step({ x: t.x, z: t.z + t.r + AT_FOOT }, t, task, goes);
}

/** The trees nearest `slot` among those at the forest's edge (their bark within EDGE_DEEP m of the tree line), on the side `dir` of it along x. */
const EDGE_DEEP = 4;
function edgeTrees(slot: Readonly<Spot>, dir: -1 | 1, n: number): number[] {
  const line = Math.max(...TREES.map((t) => t.z + t.r));
  return TREES.map((_, i) => i)
    .filter((i) => TREES[i].z + TREES[i].r >= line - EDGE_DEEP && (TREES[i].x - slot.x) * dir > 0.5)
    .sort((a, b) => Math.abs(TREES[a].x - slot.x) - Math.abs(TREES[b].x - slot.x))
    .slice(0, n);
}

/**
 * The forest's edge: gathering fallen wood at the edge and under the two trees nearest on their own side. Whoever has
 * the first slot (Bram, the woodcutter the newcomer works beside) keeps to the trees; the others carry what they have
 * to the woodpile, set it down and come back, when the stop is long enough for the walk.
 */
function wood(slot: Readonly<Spot>, slotIndex: number): Job {
  const dir = slotIndex === 1 ? -1 : 1;
  const trees = edgeTrees(slot, dir, 2);
  const stations = [onSlot(slot, 'gather', 2, undefined, slotIndex === 1 ? 'listen' : undefined), ...trees.map((i) => under(i, 'gather', 2))];
  if (slotIndex !== 0) {
    const pile = prop('woodpile');
    // The pile's back, away from where the newcomer stacks (people/duties woodpile station): set down at its foot.
    stations.push(step(toWorld(pile, 0, -(pile.d / 2 + AT_FOOT)), pile, 'tend', 2, { far: true }));
  }
  return jobOf(slot, stations);
}

/**
 * The workshop's front. The builder (its first slot) knocks a peg home at a batten, fetches from the woodpile's near
 * end and fits what he fetched; the hand at its second slot works two battens and the sill of the end window. They go
 * round the leader's slot there, not through it. The mender (its third) works at the other end's sill.
 */
function build(slot: Readonly<Spot>, slotIndex: number): Job {
  const w = prop('workshop'), hw = w.w / 2, face = w.d / 2 + AT_HAND;
  const at = (u: number, v: number): Pt => toWorld(w, u, v);
  const wall = (u: number): Pt => at(u, w.d / 2);
  if (slotIndex > 1) {
    // Hollis, the mender (the redesign's, at the third slot), inside the workshop (part 6b): at the workbench on the back
    // wall beside the newcomer's place at it (people/duties workbench), across to saw at the sawhorse, and over to the
    // grindstone, through the door from his slot and back (the walk graph's way in).
    const bench = toWorld(w, 1.0, -2.62), saw = toWorld(w, -2.45, 1.0), stone = toWorld(w, 2.7, 1.4);
    return jobOf(slot, [
      step(bench, toWorld(w, 1.0, -3.62), 'bench', 3, 'fit'),
      step(saw, toWorld(w, -2.6, 0.2), 'pound', 3, 'saw'),
      step(stone, toWorld(w, 3.6, 1.4), 'bench', 2, 'wheel'),
    ], { idle: 'rest', idleYaw: slot.yaw });
  }
  if (slotIndex === 1) {
    const corner = at(hw + AT_HAND, face);
    return jobOf(slot, [
      step(at(3.6, face), wall(3.6), 'pound', 3, 'inspect'),
      step(at(5, face), wall(5), 'bench', 3, 'inspect'),
      step(at(hw + AT_SILL, 0), at(0, 0), 'bench', 2, { via: [corner], action: 'inspect' }),
    ], { close: [corner], idle: 'rest', idleYaw: slot.yaw });
  }
  const pile = prop('woodpile');
  // Out from the wall and along, clear of the slot beside (the leader's on his round), to the pile's near end.
  const out = at(-3.6, face + 2.3), by = at(-6.5, face + 2.3);
  const end = toWorld(pile, pile.w / 2 + AT_FOOT, 0);
  return jobOf(slot, [
    step(at(-3.6, face), wall(-3.6), 'pound', 3),
    step(end, pile, 'gather', 2, { via: [out, by] }),
    step(at(-2.4, face), wall(-2.4), 'bench', 3, { via: [by, at(-2.4, face + 2.3)] }),
  ], { idle: 'rest', idleYaw: slot.yaw });
}

/**
 * The cookhouse. The cook works inside, in her kitchen (part 6b: kitchen); the hand works at the box under the window
 * on the front's right and fetches from the foot of that end's wall, round its corner, off the door step.
 */
function cook(slot: Readonly<Spot>, hand: boolean): Job {
  if (!hand) return kitchen(slot);
  const c = prop('cookhouse'), face = c.d / 2 + AT_SILL;
  const at = (u: number, v: number): Pt => toWorld(c, u, v);
  const end = c.w / 2 + AT_FOOT, corner = at(end, face);
  return jobOf(slot, [
    step(at(3.2, face), at(3.2, c.d / 2), 'bench', 3, 'copy'),
    step(at(end, 2.2), at(0, 2.2), 'gather', 2, { via: [corner] }),
  ], { close: [corner], idle: 'rest', idleYaw: slot.yaw });
}

/**
 * The cook in her kitchen (part 6b): in through the door from her slot to the shelves on the back wall for the jars,
 * to her board on the chopping table to cut (a knife: people/held), to the pot on the hearth to stir it (the ladle), then
 * to the dining table's end to ladle the bowls; and round again, and out to her slot as the stop ends. Her steps are
 * clear of the newcomer's places at the hearth, the pantry and the near board (people/duties INDOOR).
 */
function kitchen(slot: Readonly<Spot>): Job {
  const c = prop('cookhouse');
  const at = (u: number, v: number): Pt => toWorld(c, u, v);
  return jobOf(slot, [
    step(at(-1.6, -2.15), at(-1.6, -3.48), 'gather', 2, 'fetch'),
    step(at(BOARDS[1].x + 0.3, -1.4), at(BOARDS[1].x, BOARDS[1].z), 'pound', 4, 'prep'),
    step(at(3.25, -0.95), at(POT.x, POT.z), 'bench', 3, 'stir'),
    step(at(0.5, 0.35), at(-0.5, 0.35), 'bench', 2, 'serve'),
  ], { idle: 'rest', idleYaw: slot.yaw });
}

/**
 * The healer in her house (part 6b): in through the door to the worktable from behind, grinding at the mortar; across
 * to the herb rack on the right end to take down herbs; to the foot of the end cot, where the hurt lie, to tend; and
 * round again, and out to her slot as the stop ends. The worktable's front is the newcomer's (people/duties healerDoor).
 */
function heal(slot: Readonly<Spot>): Job {
  const h = prop('healer');
  const at = (u: number, v: number): Pt => toWorld(h, u, v);
  return jobOf(slot, [
    step(at(-2.6, -1.6), at(-2.6, -0.6), 'bench', 3, 'mix'),
    step(at(3.55, 0.6), at(4.4, 0.6), 'gather', 2, 'reachHerbs'),
    step(at(3.4, 0.0), at(3.4, -1.2), 'tend', 2, 'checkCot'),
  ]);
}

/**
 * The pen's front fence, on the slot's side of the gate: hands at the rail, a post knocked home, then a look over the
 * goats from the fence's end. The trough at the gate is the newcomer's.
 */
function herd(slot: Readonly<Spot>): Job {
  const p = prop('pen'), rail = p.d / 2 + 0.55;
  const at = (u: number, v: number): Pt => toWorld(p, u, v);
  const c = at(0, 0), r = at(1, 0), s = (slot.x - c.x) * (r.x - c.x) + (slot.z - c.z) * (r.z - c.z) < 0 ? -1 : 1;
  // The posts stand every 1.98 m from the corner (render/base pen): the second from the gate's middle is this one.
  const post = s * 1.98;
  return jobOf(slot, [
    step(at(s * 3, rail), at(s * 3, 0), 'bench', 3),
    step(at(post, rail), at(post, p.d / 2), 'pound', 3),
    step(at(s * 4.6, rail), at(s * 2, 0), 'scan', 1),
  ]);
}

/** The Chart House's front: drafting at the window's sill, then across to mark the map board. */
function charts(slot: Readonly<Spot>): Job {
  const c = prop('chartHouse'), face = c.d / 2 + AT_SILL;
  const at = (u: number, v: number): Pt => toWorld(c, u, v);
  return jobOf(slot, [
    step(at(-2.8, face), at(-2.8, c.d / 2), 'bench', 3, 'draft'),
    step(at(2, face), at(2, c.d / 2), 'chart', 3, 'trace'),
  ], { idle: 'rest', idleYaw: slot.yaw });
}

/**
 * The lookout's beat, out of the tower's ground room where her slot is, by the rope (part 6b): from the tower's foot at
 * its door step, looking over the base; to the east gate, looking out through it; to the tower's far corner, looking
 * along the wall; and back, and in by the door to the rope as the stop ends.
 */
function beat(slot: Readonly<Spot>): Job {
  const t = prop('bellTower'), hw = t.w / 2;
  const foot = doorStep(t), out = toWorld(t, 0, t.d / 2 + 30);
  const gate = sharedSpot('gateE', 1);
  const by = { x: gate.x - 1.5, z: gate.z + 1.2 };
  const far = toWorld(t, hw + 0.75, -(t.d / 2 + 0.75)), near = toWorld(t, hw + 0.75, t.d / 2 + 0.75);
  return jobOf(slot, [
    step(foot, out, 'scan', 2),
    step(by, { x: gate.x + 30, z: by.z }, 'scan', 2),
    step(far, toWorld(t, hw + 20, -(t.d / 2 + 40)), 'scan', 2),
  ], { close: [near], home: [near, foot] });
}

/**
 * The dusk bell, rung from the tower's ground room (part 6b): a pull on the rope where it comes down through the
 * ceiling to each toll, the rope at the bottom of its pull as the bell sounds (so she reaches for it a moment after dusk
 * begins), then she turns about and watches the dusk come on through the door.
 */
function ring(slot: Readonly<Spot>): Job {
  // Straight out from the rope, through her slot: her back to it.
  const out = { x: slot.x - Math.sin(slot.yaw) * 40, z: slot.z + Math.cos(slot.yaw) * 40 };
  return jobOf(slot, [
    onSlot(slot, 'rest', (BELL_TOLLS[0] - TASK_BEATS.ring[0]) / TASK_SECONDS.rest),
    onSlot(slot, 'ring', BELL_TOLLS.length, undefined, 'pullRope'),
    onSlot(slot, 'scan', 1, out),
  ], { once: true });
}

/** Standing in one place, two things in turn (the leader on his round, the hands at the cage). */
const inTurn = (slot: Readonly<Spot>, a: Task, goesA: number, b: Task, goesB: number, action?: WorkAction): Job =>
  jobOf(slot, [onSlot(slot, a, goesA, undefined, action), onSlot(slot, b, goesB)]);

/** The stop a job is for: its place's slot and what is done there. */
export interface WorkStop {
  readonly place: PlaceId;
  readonly slot: number;
  readonly activity: string;
}

function makeJob(def: NpcDef, at: WorkStop): Job | null {
  const slot = sharedSpot(at.place, at.slot);
  if (at.activity === 'ring') return ring(slot);
  if (at.activity === 'watch') return at.place === 'bellTower' ? beat(slot) : null;
  if (at.activity !== 'work') return null;
  // Taking the supplies off the cage, whoever it is.
  if (at.place === 'cage') return inTurn(slot, 'gather', 2, 'rest', 3);
  // The leader works nowhere: he looks each place over on his round, and at the Chart House follows the map with a finger.
  if (def.duty === 'leader') return at.place === 'chartHouse' ? inTurn(slot, 'chart', 2, 'rest', 6) : inTurn(slot, 'scan', 1, 'rest', 6, 'observe');
  switch (at.place) {
    case 'fields': return farm(slot);
    case 'forestEdge': return wood(slot, at.slot);
    case 'workshop': return build(slot, at.slot);
    case 'cookhouse': return cook(slot, def.duty !== 'cook');
    case 'healer': return heal(slot);
    case 'pen': return herd(slot);
    case 'chartHouse': return charts(slot);
    case 'bellTower': return beat(slot);
    default: return null;
  }
}

/** Each person's jobs so far, by place and by what the stop is: a frame asks for the same one again and again, with nothing built. */
const JOBS = new Map<NpcId, Map<string, { slot: number; job: Job | null }>>();

/**
 * What `def` does through a stop at `at`, or null when there is nothing to it but standing there (a meal, the fire, a
 * place nobody works). The same job for the same person and stop, every day and in every world; made once.
 */
export function jobFor(def: NpcDef, at: WorkStop): Job | null {
  let mine = JOBS.get(def.id);
  if (!mine) JOBS.set(def.id, (mine = new Map()));
  // `ring` and `watch` are the lookout's alone, each at one place: the activity is key enough for them.
  const key = at.activity === 'work' ? at.place : at.activity;
  let known = mine.get(key);
  if (!known || known.slot !== at.slot) mine.set(key, (known = { slot: at.slot, job: makeJob(def, at) }));
  return known.job;
}

/** A stretch of a stop: until `end` (seconds since they got to the slot) they stand at `at` at its task, or walk `leg`. */
interface Stretch {
  end: number;
  at: Spot | null;
  task: Task;
  action?: WorkAction;
  leg: Leg | null;
}

/** A stop's time laid out: its stretches in order, the last lasting for good. */
export interface Timeline {
  readonly stretches: readonly Stretch[];
}

const standingAt = (end: number, at: Spot, task: Task, action?: WorkAction): Stretch => ({ end, at, task, action, leg: null });
const walking = (end: number, leg: Leg): Stretch => ({ end, at: null, task: 'rest', leg });

/**
 * `job` laid out over the `seconds` its stop has from when they reach the slot, walking at `pace`. As many whole
 * rounds as fit, of the first of its rounds that fits once; the time left over goes to more goes at the steps, one at a
 * time in order, and what is left then (less than a go) is a moment's stand at the slot before they begin. They are
 * back on the slot as the time ends. With no time for a round they stand at the slot at the job's idle task. A job done
 * once is its steps in order, the last for good.
 */
export function layOut(job: Job, seconds: number, pace: number): Timeline {
  const { slot } = job;
  const idle = (): Timeline => ({ stretches: [standingAt(Infinity, { x: slot.x, z: slot.z, yaw: job.idleYaw }, job.idle)] });
  if (job.once) {
    const { stations, legs, enter } = job.rounds[0];
    const out: Stretch[] = [];
    let t = walkSeconds(enter.length, pace);
    if (enter.length > 0) out.push(walking(t, enter));
    stations.forEach((s, k) => {
      const lastOne = k + 1 === stations.length;
      t = lastOne ? Infinity : t + s.goes * TASK_SECONDS[s.task];
      out.push(standingAt(t, s, s.task, s.action));
      if (!lastOne && legs[k].length > 0) out.push(walking((t += walkSeconds(legs[k].length, pace)), legs[k]));
    });
    return { stretches: out };
  }
  if (!(seconds > 0)) return idle();
  for (const round of job.rounds) {
    const { stations, legs, enter, leave } = round, n = stations.length;
    const walk = legs.map((l) => walkSeconds(l.length, pace));
    const one = stations.reduce((a, s) => a + s.goes * TASK_SECONDS[s.task], 0) + walk.reduce((a, b) => a + b, 0);
    // The last round's last step goes back to the slot, not on to the first step.
    const ends = walkSeconds(enter.length, pace) + walkSeconds(leave.length, pace) - walk[n - 1];
    const rounds = Number.isFinite(seconds) ? Math.floor((seconds - ends) / one) : 0;
    if (rounds < 1) continue;
    // More goes, a step at a time through every round's steps in order, while one still fits.
    const goes = Array.from({ length: rounds * n }, (_, i) => stations[i % n].goes);
    let left = seconds - ends - rounds * one;
    for (let added = true; added;) {
      added = false;
      for (let i = 0; i < goes.length; i++) {
        const go = TASK_SECONDS[stations[i % n].task];
        if (go <= left) {
          goes[i]++;
          left -= go;
          added = true;
        }
      }
    }
    const out: Stretch[] = [];
    let t = 0;
    if (left > 0) out.push(standingAt((t = left), { x: slot.x, z: slot.z, yaw: job.idleYaw }, 'rest'));
    if (enter.length > 0) out.push(walking((t += walkSeconds(enter.length, pace)), enter));
    for (let i = 0; i < goes.length; i++) {
      const k = i % n, s = stations[k], lastOne = i + 1 === goes.length;
      out.push(standingAt((t += goes[i] * TASK_SECONDS[s.task]), s, s.task, s.action));
      const leg = lastOne ? leave : legs[k];
      if (leg.length > 0) out.push(walking((t += walkSeconds(leg.length, pace)), leg));
    }
    // Back on the slot as the time ends; whatever is after (a hold-up's few seconds) is spent standing there.
    out.push(standingAt(Infinity, { x: slot.x, z: slot.z, yaw: job.idleYaw }, 'rest'));
    return { stretches: out };
  }
  return idle();
}

/**
 * A moment of a job: where they are, the way they face, how fast they go (0 standing), what their hands are at (null on
 * the way) and for how many seconds they have been at it, at this step (0 on the way).
 */
export interface Moment {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  task: Task | null;
  action?: WorkAction;
  remaining?: number;
  since: number;
}

const STRIDE: Stride = { d: 0, speed: 0 };

/** Where `line` has its person `t` s after they reached the slot, walking at `pace`: written into `out` and returned. It makes nothing. */
export function momentAt(line: Timeline, t: number, pace: number, out: Moment): Moment {
  const { stretches } = line;
  let i = 0, from = 0;
  while (i + 1 < stretches.length && t >= stretches[i].end) from = stretches[i++].end;
  const s = stretches[i];
  out.action = s.action;
  out.remaining = s.action ? Math.max(0, s.end - t) : undefined;
  if (s.leg === null) {
    const at = s.at!;
    out.x = at.x;
    out.z = at.z;
    out.yaw = at.yaw;
    out.speed = 0;
    out.task = s.task;
    out.since = Math.max(0, t - from);
    return out;
  }
  const { points, length } = s.leg;
  strideAt(length, pace, t - from, STRIDE);
  let d = STRIDE.d;
  out.speed = STRIDE.speed;
  out.task = null;
  out.since = 0;
  for (let j = 1; j < points.length; j++) {
    const a = points[j - 1], b = points[j], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    if (len === 0) continue;
    if (d < len || j + 1 === points.length) {
      const f = Math.min(1, d / len);
      out.x = a.x + dx * f;
      out.z = a.z + dz * f;
      out.yaw = Math.atan2(dx, -dz);
      return out;
    }
    d -= len;
  }
  const end = points[points.length - 1];
  out.x = end.x;
  out.z = end.z;
  out.yaw = 0;
  return out;
}
