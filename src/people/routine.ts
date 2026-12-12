import { CONFIG } from '../config';
import { PHASE_LENGTH, type Phase, type TimePoint } from '../core/clock';
import { rngFor } from '../core/rng';
import { CAST, castIndex, type NpcDef, type NpcId } from './cast';
import { FLYING_END, FLYING_START, RUN_FROM, ownPace, paceFor, strideAt, topPace, walkSeconds, type Stride } from './gait';
import { BREAKFAST_FROM, BREAKFAST_TO, SUPPER_FROM, SUPPER_TO } from './mealTimes';
import { MEETING_PLACES, bedOf, lieSpot, sharedSpot, type PlaceId } from './places';
import { routeBetween } from './walkGraph';
import { jobFor, layOut, momentAt, type Job, type Moment, type Task, type Timeline, type WorkAction } from './work';
import { wreckDay } from './wrecks';

// Everyone's day (spec §6.3): a list of stops, each a time, a place's slot and what they do there, and where anyone is
// at any moment, as a pure function of seed and time. Nothing is saved: sleep, Continue, a debug jump or a reload puts
// everyone where poseAt says. People logic's day is tp.day, so dawn still belongs to the cycle that is ending.
// Between stops they walk as people do (people/gait): each at a pace of their own, faster only when late, up from a
// stand and down to one; the runners run out through their gates and back in. At a stop of work they do its job
// (people/work): a round of steps about the place, back on the stop's slot as it ends.

const PHASE_START: Readonly<Record<Phase, number>> = {
  day: 0,
  dusk: PHASE_LENGTH.day,
  night: PHASE_LENGTH.day + PHASE_LENGTH.dusk,
  dawn: PHASE_LENGTH.day + PHASE_LENGTH.dusk + PHASE_LENGTH.night,
};

/** Seconds in a cycle, from the start of day to the end of dawn: 825. */
export const CYCLE = PHASE_START.dawn + PHASE_LENGTH.dawn;

/** Seconds into its cycle: day t, dusk 600 + t, night 660 + t, dawn 810 + t. */
export function cycleSeconds(tp: TimePoint): number {
  return PHASE_START[tp.phase] + tp.t;
}

export type Activity = 'eat' | 'work' | 'meet' | 'fire' | 'sleep' | 'away' | 'idle' | 'watch' | 'ring' | 'hurt';

/** From `from` (cycle seconds) a person walks to `slot` of `place`, then stays there doing `activity` until the next stop. */
export interface Stop {
  from: number;
  place: PlaceId;
  slot: number;
  activity: Activity;
}

/** Where someone is: on stage unless asleep in their hut or out through the gate. */
export interface NpcPose {
  id: NpcId;
  x: number;
  z: number;
  /** The player's yaw: 0 faces -z. Along the way when walking, the slot's facing when there. */
  yaw: number;
  /** Standing, or on the way: at a walk, or at a run when the walk's pace is over people/gait RUN_FROM. */
  gait: 'still' | 'walk' | 'jog';
  /** How fast they are going over the ground now (m/s): 0 standing, and at a walk's first step from a stand. */
  speed: number;
  activity: Activity;
  /** The current stop's place, whether they are there yet or on the way (or about it, on its job's round). */
  place: PlaceId;
  /** On stage: seen, met and talked to. Asleep in bed (`asleep`) they are not, though their figure is drawn there. */
  onStage: boolean;
  /** Lying in their bed asleep (part 6b): off stage, nobody talks to them, but drawn lying there under the blanket. */
  asleep?: true;
  /** Metres their feet are up off the ground: on a bed's mattress, asleep or hurt (part 6b). None on the ground. */
  lift?: number;
  /** What their hands are at, standing at a step of their job (people/work); not there on the way or at no job. */
  task?: Task;
  action?: WorkAction;
  /** Presentation only, seconds before leaving a station or meal. */
  remaining?: number;
  /**
   * With a task of their job: the seconds they have been at it at this step. One go of a task is one loop of its
   * motion (work TASK_SECONDS), so this is where the figure's motion is in its loop, and when what it does is heard.
   */
  since?: number;
}

/** The times of the day's stops, in cycle seconds. */
const AT = {
  breakfast: BREAKFAST_FROM,
  work: BREAKFAST_TO,
  /** On a wreck day the wreck hands go to their own work from here. */
  afterWreck: 180,
  /** Rook's second and third places. */
  round2: 220,
  round3: 340,
  /** The whisperers' meeting, and back to work after it. */
  meet: 300,
  backToWork: 420,
  /** The runners come back in through their gates, as their day in the maze ends. */
  home: CONFIG.RUNNERS.back,
  supper: SUPPER_FROM,
  fire: SUPPER_TO,
  bed: 690,
  wake: 810,
  /** The lookout eats early, watches the gates from the tower, rings the dusk bell and is last to the fire. */
  lookoutSupper: 440,
  watch: 530,
  ring: 600,
  lookoutFire: 650,
  lookoutBed: 700,
} as const;

/** A day's work: from when, at which place's slot. */
type Round = readonly (readonly [from: number, place: PlaceId, slot: number])[];
/** Rook goes round the Chart House, the fields and the workshop (his first place is his NpcDef work). */
const ROUNDS: Partial<Record<NpcId, Round>> = {
  rook: [[AT.work, 'chartHouse', 1], [AT.round2, 'fields', 2], [AT.round3, 'workshop', 2]],
};
/** On a wreck day these two carry in the stores and stack the crates by the hatch, at these slots of its rim (place `cage`). */
const WRECK_HANDS: Partial<Record<NpcId, number>> = { rook: 1, ewan: 2 };
/** The whisperers, in CAST order: each one's slot at the meeting place is their place here. */
export const WHISPERERS: readonly NpcId[] = Object.freeze(CAST.filter((d) => d.whisperer).map((d) => d.id));

/** A stop before its time is jittered; a fixed one keeps its time. */
interface Draft extends Stop {
  fixed: boolean;
}

/** `def`'s stops on `day`, before jitter. A newcomer's are planned every day; whether they are there is people/lives absentAt's. */
function drafts(def: NpcDef, day: number, seed: number, home: boolean): Draft[] {
  const me = castIndex(def.id), bed = bedOf(def.hut, def.hutSlot);
  const out: Draft[] = [];
  const stop = (from: number, place: PlaceId, slot: number, activity: Activity, fixed = false) =>
    out.push({ from, place, slot, activity, fixed });

  if (def.gate !== undefined) {
    // Out through their gate at dawn, back through it before dusk; kept home, they stand at the gate.
    if (home) stop(AT.breakfast, `gate${def.gate}`, def.workSlot, 'work', true);
    else stop(runOutAt(def), `out${def.gate}`, def.workSlot, 'away', true);
    stop(AT.home, `gate${def.gate}`, def.workSlot, 'idle', true);
  } else {
    stop(AT.breakfast, 'cookhouse', me, 'eat', true);
    const round: Round = ROUNDS[def.id] ?? [[AT.work, def.work, def.workSlot]];
    const hand = WRECK_HANDS[def.id];
    const wreck = hand !== undefined && wreckDay(day);
    if (wreck) stop(AT.work, 'cage', hand, 'work');
    round.forEach(([from, place, slot], k) => {
      if (k === 0 && wreck) stop(AT.afterWreck, place, slot, 'work', true);
      else stop(from, place, slot, 'work');
    });
    if (def.whisperer) {
      stop(AT.meet, meetingPlace(seed, day), WHISPERERS.indexOf(def.id), 'meet', true);
      stop(AT.backToWork, round[0][1], round[0][2], 'work');
    }
  }

  if (def.duty === 'lookout') {
    stop(AT.lookoutSupper, 'cookhouse', me, 'eat');
    stop(AT.watch, def.work, def.workSlot, 'watch', true);
    stop(AT.ring, def.work, def.workSlot, 'ring', true);
    stop(AT.lookoutFire, 'campfire', me, 'fire', true);
    stop(AT.lookoutBed, bed.place, bed.slot, 'sleep', true);
  } else {
    stop(AT.supper, 'cookhouse', me, 'eat');
    stop(AT.fire, 'campfire', me, 'fire');
    stop(AT.bed, bed.place, bed.slot, 'sleep');
  }
  stop(AT.wake, def.hut, def.hutSlot, 'idle', true);
  return out;
}

/**
 * When a runner sets off from their hut (cycle seconds): so that, at a run all the way, they are out past their gate as
 * the runners' day in the maze begins (RUNNERS.leave) and run on into it without a stop. Never before the day begins.
 */
function runOutAt(def: NpcDef): number {
  const way = routeBetween({ place: def.hut, slot: def.hutSlot }, { place: `out${def.gate!}`, slot: def.workSlot });
  return Math.max(AT.breakfast, CONFIG.RUNNERS.leave - walkSeconds(way.length, CONFIG.PEOPLE.run, FLYING_END));
}

const STOPS = new Map<string, readonly Stop[]>();
/** The memo is emptied when it grows past this: a long game's days, never a frame's worth. */
const STOPS_MAX = 4096;

/**
 * The list each memo last gave each person, and what for: a frame asks again for the same day, seed and `home`, so it
 * is found with no key built (a key string per person per frame was most of the people's garbage).
 */
interface Recent {
  day: number;
  seed: number;
  home: boolean;
  stops: readonly Stop[];
}
const RECENT_PLAN = new Map<NpcId, Recent>();
const RECENT_DAY = new Map<NpcId, Recent>();

/** `memo`'s last list for `id`, when it was for this day, seed and `home`; else null. */
function recent(memo: Map<NpcId, Recent>, id: NpcId, day: number, seed: number, home: boolean): readonly Stop[] | null {
  const r = memo.get(id);
  return r !== undefined && r.day === day && r.seed === seed && r.home === home ? r.stops : null;
}

/** `stops` as `memo`'s last list for `id`, and `stops` back. */
function remember(memo: Map<NpcId, Recent>, id: NpcId, day: number, seed: number, home: boolean, stops: readonly Stop[]): readonly Stop[] {
  const r = memo.get(id);
  if (r === undefined) memo.set(id, { day, seed, home, stops });
  else {
    r.day = day;
    r.seed = seed;
    r.home = home;
    r.stops = stops;
  }
  return stops;
}

/** `make`'s stops kept under `key`, frozen, since the list is shared. */
function kept(key: string, make: () => Stop[]): readonly Stop[] {
  const known = STOPS.get(key);
  if (known) return known;
  const stops = Object.freeze(make().map((s) => Object.freeze(s)));
  if (STOPS.size >= STOPS_MAX) STOPS.clear();
  STOPS.set(key, stops);
  return stops;
}

/**
 * `def`'s day on `day` as planned, before anyone is hurt, in time order: each start but the fixed ones moved by up to
 * ±PEOPLE.jitter s, the same for a seed, a person and a day. `home` (debug) keeps the runners at their gates.
 * Memoised on (id, day, seed, home); the list is shared, so it is frozen.
 */
export function plannedStops(def: NpcDef, day: number, seed: number, home = false): readonly Stop[] {
  const known = recent(RECENT_PLAN, def.id, day, seed, home);
  if (known) return known;
  return remember(RECENT_PLAN, def.id, day, seed, home, kept(`plan|${def.id}|${day}|${seed}|${home ? 1 : 0}`, () => {
    const rng = rngFor(seed, 'routine', def.id, day);
    return drafts(def, day, seed, home).map(({ fixed, ...s }) =>
      ({ ...s, from: fixed ? s.from : s.from + (rng.next() * 2 - 1) * CONFIG.PEOPLE.jitter }));
  }));
}

/** Where the hurt lie at the healer's (part 6b): the second of its cots, the one at the room's end. */
const HURT_AT: { readonly place: PlaceId; readonly slot: number } = { place: 'healerCots', slot: 1 };

/**
 * Who is hurt on `day` of world `seed`, or null: on every third day from day 2 (day % 3 === 2), one person picked by
 * `rngFor(seed, 'hurt', day)` from those at work in the base all day: not a runner, a whisperer or the healer, who
 * bandages them, nor a newcomer (`arrivesOn`), who may not have come yet; and on a wreck day not Rook or Ewan, who
 * carry in the stores then.
 */
export function hurtToday(seed: number, day: number): NpcId | null {
  if (day % 3 !== 2) return null;
  const wreck = wreckDay(day);
  const can = CAST.filter((d) => d.gate === undefined && !d.whisperer && d.duty !== 'healer'
    && d.arrivesOn === undefined && !(wreck && WRECK_HANDS[d.id] !== undefined));
  return rngFor(seed, 'hurt', day).pick(can).id;
}

/**
 * `def`'s stops on `day`, in time order: plannedStops, but for the one hurt that day (hurtToday), whose work stops
 * become one `hurt` stop at the healer's from the first one's time until supper, where they lie until bandaged
 * (PeopleSim.cut; poseAt says where they go then). Memoised and frozen as plannedStops is.
 */
export function stopsFor(def: NpcDef, day: number, seed: number, home = false): readonly Stop[] {
  const known = recent(RECENT_DAY, def.id, day, seed, home);
  if (known) return known;
  return remember(RECENT_DAY, def.id, day, seed, home, kept(`${def.id}|${day}|${seed}|${home ? 1 : 0}`, () => {
    const plan = plannedStops(def, day, seed, home);
    const first = plan.findIndex((s) => s.activity === 'work');
    if (hurtToday(seed, day) !== def.id || first < 0) return [...plan];
    let end = first;
    while (end < plan.length && plan[end].activity === 'work') end++;
    return [...plan.slice(0, first), { from: plan[first].from, place: HURT_AT.place, slot: HURT_AT.slot, activity: 'hurt' }, ...plan.slice(end)];
  }));
}

/** Where the whisperers meet on `day`: one of MEETING_PLACES. */
export function meetingPlace(seed: number, day: number): PlaceId {
  return rngFor(seed, 'meet', day).pick(MEETING_PLACES);
}

type Pt = { readonly x: number; readonly z: number };
type At = { place: PlaceId; slot: number; activity: Activity };

/** Asleep in their bed and out past the gate are off stage, once there. */
const OFF_STAGE: ReadonlySet<Activity> = new Set(['sleep', 'away']);

/**
 * Standing at a stop's slot, facing the way it faces. Asleep or hurt at a slot beside a bed (part 6b: places lieSpot),
 * they lie on it instead, feet at its foot and up on its mattress, facing the pillow (render/characters 'lie' ends a
 * body's length forward); asleep, off stage but drawn. The hurt anywhere else face the other way, out from the place,
 * since they lie along the way they face and the slot faces the building.
 */
function standing(id: NpcId, at: At, onStage = !OFF_STAGE.has(at.activity)): NpcPose {
  if (at.activity === 'sleep' || at.activity === 'hurt') {
    const l = lieSpot(at.place, at.slot);
    if (l !== null) {
      const pose: NpcPose = { id, x: l.x, z: l.z, yaw: l.yaw, gait: 'still', speed: 0, activity: at.activity, place: at.place, onStage, lift: l.y };
      if (at.activity === 'sleep') pose.asleep = true;
      return pose;
    }
  }
  const s = sharedSpot(at.place, at.slot);
  const yaw = at.activity === 'hurt' ? s.yaw + (s.yaw > 0 ? -Math.PI : Math.PI) : s.yaw;
  return { id, x: s.x, z: s.z, yaw, gait: 'still', speed: 0, activity: at.activity, place: at.place, onStage };
}

/** `d` m along `path` toward `at`'s slot, going at `speed`, or standing there once the path is walked. */
function along(id: NpcId, at: At, path: readonly Pt[], d: number, gait: 'walk' | 'jog', speed: number): NpcPose {
  for (let j = 1; j < path.length; j++) {
    const a = path[j - 1], b = path[j], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    if (len === 0) continue;
    if (d < len) {
      const f = d / len;
      return {
        id, x: a.x + dx * f, z: a.z + dz * f, yaw: Math.atan2(dx, -dz), gait, speed, activity: at.activity, place: at.place, onStage: true,
      };
    }
    d -= len;
  }
  return standing(id, at);
}

/** The one Stride the walks here are read through (strideAt writes it): each is read at once, before anything else can call. */
const STRIDE: Stride = { d: 0, speed: 0 };

/** The stops with a job to them (people/work jobFor): work, and the lookout's watch and bell. */
const JOBS: ReadonlySet<Activity> = new Set(['work', 'watch', 'ring']);

/** A job laid out over one stop's time: found again by the job and the stop's two times. */
interface Laid {
  job: Job;
  arrive: number;
  end: number;
  line: Timeline;
}
/** Each person's last few laid-out stops: a frame asks for the current one, and near a stop's end for the next too. */
const LAID = new Map<NpcId, Laid[]>();
const LAID_MAX = 6;

/** `job` laid out from `arrive` (cycle seconds, when `def` reaches the stop's slot) to `end` (when the stop after begins), kept. */
function laidOut(def: NpcDef, job: Job, arrive: number, end: number): Timeline {
  let mine = LAID.get(def.id);
  if (!mine) LAID.set(def.id, (mine = []));
  for (let k = 0; k < mine.length; k++) {
    const l = mine[k];
    if (l.job === job && l.arrive === arrive && l.end === end) return l.line;
  }
  const line = layOut(job, end - arrive, ownPace(def));
  if (mine.length >= LAID_MAX) mine.shift();
  mine.push({ job, arrive, end, line });
  return line;
}

/** The one Moment the jobs here are read through (momentAt writes it), read at once. */
const MOMENT: Moment = { x: 0, z: 0, yaw: 0, speed: 0, task: null, since: 0 };

/**
 * `def` at stop `at`'s job, `since` s after reaching its slot at `arrive`, the stop lasting until `end` (cycle
 * seconds): standing at one of its steps at that step's task, or walking between two at their own pace.
 */
function atJob(def: NpcDef, at: At, job: Job, arrive: number, end: number, since: number): NpcPose {
  const m = momentAt(laidOut(def, job, arrive, end), since, ownPace(def), MOMENT);
  const pose: NpcPose = {
    id: def.id, x: m.x, z: m.z, yaw: m.yaw, gait: m.task === null ? 'walk' : 'still', speed: m.speed, activity: at.activity, place: at.place, onStage: true,
  };
  if (m.task !== null) {
    pose.task = m.task;
    if (m.action) {
      pose.action = m.action;
      pose.remaining = m.remaining;
    }
    pose.since = m.since;
  }
  return pose;
}

/**
 * How the walk from `prev` to `to` begins and ends (people/gait): a runner's way out to the maze ends at a run, since
 * they run on into it, and their way back in begins at one; every other walk stands at both ends.
 */
const endsOf = (prev: At, to: At): number => (prev.activity === 'away' ? FLYING_START : 0) | (to.activity === 'away' ? FLYING_END : 0);

/**
 * The pace of `def`'s walk of `length` m from `prev` to `to`, setting off at `from` (cycle seconds), the stop after
 * `to` beginning at `until`: their own pace (a runner through their gate runs, PEOPLE.run), or as much faster as it
 * takes to be there SPARE s before `until`, no faster than their top.
 */
function paceTo(def: NpcDef, prev: At, to: At, length: number, from: number, until: number): number {
  const ends = endsOf(prev, to);
  return paceFor(length, until - SPARE - from, ends !== 0 ? CONFIG.PEOPLE.run : ownPace(def), topPace(def), ends);
}

/** Everyone is in their hut by here (cycle seconds), the player's hold-ups allowed for: 100 s into the night (spec §6.3). */
const BED_BY = PHASE_START.night + 100;

/**
 * Nobody dawdles to a meal: they are at the cookhouse within this many seconds of setting off for it, so those from
 * the far huts step out and the base still eats together, in a day ten minutes long.
 */
const MEAL_BY = 60;

/**
 * By when the walk to stop `k` of `stops` must be over, its spare (SPARE) still to come off: when the stop after begins
 * (the day's last has none); for the walk to bed BED_BY if that is sooner, so the far huts' people hurry home as the
 * night comes on; and for the walk to a meal MEAL_BY s after it began (the spare is added back: a hold-up may eat into
 * the meal).
 */
function untilOf(stops: readonly Stop[], k: number): number {
  const next = k + 1 < stops.length ? stops[k + 1].from : Infinity, { activity, from } = stops[k];
  return activity === 'sleep' ? Math.min(next, BED_BY) : activity === 'eat' ? Math.min(next, from + MEAL_BY + SPARE) : next;
}

/**
 * How far someone had walked toward stop `k` of the day as planned (`stops`, uncut) by cycle second `at`: the metres
 * along `there`, the route from the stop before (`prev`), all of it once they were there.
 */
function walkedBy(def: NpcDef, stops: readonly Stop[], prev: At, k: number, there: number, at: number): number {
  const pace = paceTo(def, prev, stops[k], there, stops[k].from, untilOf(stops, k));
  return strideAt(there, pace, at - stops[k].from, STRIDE, endsOf(prev, stops[k])).d;
}

/** `d` m along a path, and the path back from there to its start. */
function backFrom(path: readonly Pt[], d: number): Pt[] {
  const back: Pt[] = [];
  for (let j = 1; j < path.length; j++) {
    const a = path[j - 1], b = path[j], len = Math.hypot(b.x - a.x, b.z - a.z);
    if (d < len) {
      const f = d / len;
      back.push({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f });
      for (let k = j - 1; k >= 0; k--) back.push(path[k]);
      return back;
    }
    d -= len;
  }
  return [...path].reverse();
}

/** The stops a cut can end early: a meeting broken up, a sickbed left once bandaged. */
const CUT_SHORT: ReadonlySet<Activity> = new Set(['meet', 'hurt']);
/** Seconds a walk leaves before the next stop: the most the player can hold a walk up (people/sim HELD_MAX). */
const SPARE = 2 * CONFIG.PEOPLE.yieldMax;

/**
 * `def`'s stops on `day` with a cut at `cutAt` (cycle seconds on the delayed count, or null for none): which stop it
 * ends (-1 for none) and the stops from there on. A meet stop ends into the stop after it. A hurt stop ends into the
 * planned day (plannedStops) at the work stop on at `cutAt`, Rook's whichever of his three; if there is no time to
 * walk there before the stop after it, SPARE s to spare, into the first stop after it there is time to reach, so a
 * walk from a cut ends in time as every other does.
 */
function cutDay(def: NpcDef, day: number, seed: number, home: boolean, start: At, cutAt: number | null): CutDay {
  const stops = stopsFor(def, day, seed, home);
  if (cutAt === null) return cutDayOf(stops, -1);
  const cut = stops.findIndex((s, k) => CUT_SHORT.has(s.activity) && s.from <= cutAt && k + 1 < stops.length && cutAt < stops[k + 1].from);
  if (cut < 0 || stops[cut].activity !== 'hurt') return cutDayOf(stops, cut);
  const plan = plannedStops(def, day, seed, home);
  const prev = cut > 0 ? stops[cut - 1] : start, there = routeBetween(prev, stops[cut]);
  const walked = walkedBy(def, stops, prev, cut, there.length, cutAt), top = topPace(def);
  // The way poseAt walks them, at their fastest: from the sickbed, or, still on the way there, back where they came and on.
  const walk = (to: Stop): number =>
    walkSeconds(walked < there.length ? walked + routeBetween(prev, to).length : routeBetween(stops[cut], to).length, top);
  let k = plan.findIndex((s) => s.activity === 'work');
  while (k + 1 < plan.length && plan[k + 1].activity === 'work' && plan[k + 1].from <= cutAt) k++;
  while (k + 1 < plan.length && cutAt + walk(plan[k]) > plan[k + 1].from - SPARE) k++;
  return cutDayOf([...stops.slice(0, cut + 1), ...plan.slice(k)], cut);
}

/** cutDay's answer: the day's stops and the stop the cut ends (-1 for none). */
interface CutDay {
  stops: readonly Stop[];
  cut: number;
}
/** The one CutDay, filled in by each cutDay: its caller (poseAt) reads it at once, before anything else can call. */
const CUT_DAY: CutDay = { stops: [], cut: -1 };
function cutDayOf(stops: readonly Stop[], cut: number): CutDay {
  CUT_DAY.stops = stops;
  CUT_DAY.cut = cut;
  return CUT_DAY;
}

/** Before the day's first stop: at their hut, as at dawn. One each, made once (poseAt asks every frame). */
const AT_HUT = new WeakMap<NpcDef, At>();
function hutOf(def: NpcDef): At {
  let at = AT_HUT.get(def);
  if (!at) AT_HUT.set(def, (at = Object.freeze({ place: def.hut, slot: def.hutSlot, activity: 'idle' })));
  return at;
}

/** The stop before stop `k`: `start` before the first. */
const prevOf = (stops: readonly Stop[], start: At, k: number): At => (k > 0 ? stops[k - 1] : start);
/** When stop `k` starts: the cut's time for the stop the cut ends into. */
const fromOf = (stops: readonly Stop[], cut: number, cutAt: number | null, k: number): number => (cut >= 0 && k === cut + 1 ? cutAt! : stops[k].from);

/**
 * Where `def` is at `tp`. The current stop is the latest whose start is at or before cycleSeconds(tp) - delay (a
 * delay holds someone back along their own day). From its start they walk the route from the stop before, at their own
 * pace or as much faster as being there in time takes (paceTo; a runner runs out through their gate and back in), up
 * from a stand and down to one (people/gait strideAt), then stand there doing its activity, or at work go about its
 * job (people/work: a round of steps from the slot and back to it by the stop's end); before the day's first
 * stop they stand at their hut, as at dawn. A meet or hurt stop current at `cutAt` (cycle seconds, on the same delayed
 * count) ends then (cutDay says into which stop): if they were still on the way, they turn back where they stand,
 * back the way they came and on. `home` goes to stopsFor. Whether they are in the base at all (a newcomer who has not
 * come, the dead) is people/lives absentAt's, which PeopleSim asks first.
 */
export function poseAt(def: NpcDef, tp: TimePoint, seed: number, cutAt: number | null = null, delay = 0, home = false): NpcPose {
  const t = cycleSeconds(tp) - delay;
  const start: At = hutOf(def);
  const { stops, cut } = cutDay(def, tp.day, seed, home, start, cutAt);

  let i = -1;
  while (i + 1 < stops.length && fromOf(stops, cut, cutAt, i + 1) <= t) i++;
  if (i < 0) return standing(def.id, start);

  const prev = prevOf(stops, start, i), to = stops[i], route = routeBetween(prev, to);
  let path: readonly Pt[] = route.points, total = route.length;
  if (cut >= 0 && i === cut + 1) {
    // Cut short on the way to the stop the cut ended: back from where they had got to, and on.
    const before = prevOf(stops, start, cut), there = routeBetween(before, stops[cut]);
    const walked = walkedBy(def, stopsFor(def, tp.day, seed, home), before, cut, there.length, cutAt!);
    if (walked < there.length) {
      const on = routeBetween(before, to);
      path = [...backFrom(there.points, walked), ...on.points.slice(1)];
      total = walked + on.length;
    }
  }
  const from = fromOf(stops, cut, cutAt, i);
  // The walk to a stop a cut ends keeps the pace it was planned at, whatever the cut put after it.
  const pace = paceTo(def, prev, to, total, from, untilOf(i === cut ? stopsFor(def, tp.day, seed, home) : stops, i));
  const ends = endsOf(prev, to);
  strideAt(total, pace, t - from, STRIDE, ends);
  if (STRIDE.d < total) return along(def.id, to, path, STRIDE.d, pace > RUN_FROM ? 'jog' : 'walk', STRIDE.speed);
  const job = JOBS.has(to.activity) ? jobFor(def, to) : null;
  if (job === null) {
    const pose = standing(def.id, to);
    if (to.activity === 'eat' && i + 1 < stops.length) pose.remaining = fromOf(stops, cut, cutAt, i + 1) - t;
    return pose;
  }
  const arrive = from + walkSeconds(total, pace, ends);
  return atJob(def, to, job, arrive, i + 1 < stops.length ? fromOf(stops, cut, cutAt, i + 1) : Infinity, t - arrive);
}
