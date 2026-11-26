import { CONFIG } from '../config';
import { PHASE_LENGTH, type Phase, type TimePoint } from '../core/clock';
import { rngFor } from '../core/rng';
import { arriveAt, cageEvent } from './cage';
import { CAST, castIndex, type NpcDef, type NpcId } from './cast';
import { MEETING_PLACES, placeSpot, type PlaceId } from './places';
import { routeBetween } from './walkGraph';

// Everyone's day (spec §6.3): a list of stops, each a time, a place's slot and what they do there, and where anyone is
// at any moment, as a pure function of seed and time. Nothing is saved: sleep, Continue, a debug jump or a reload puts
// everyone where poseAt says. People logic's day is tp.day, so dawn still belongs to the cycle that is ending.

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

export type Activity = 'eat' | 'work' | 'meet' | 'fire' | 'sleep' | 'away' | 'idle' | 'watch' | 'ring' | 'hurt' | 'cage';

/** From `from` (cycle seconds) a person walks to `slot` of `place`, then stays there doing `activity` until the next stop. */
export interface Stop {
  from: number;
  place: PlaceId;
  slot: number;
  activity: Activity;
}

/** Where someone is: on stage unless asleep in their hut or out through the gate, or not yet come up in the cage. */
export interface NpcPose {
  id: NpcId;
  x: number;
  z: number;
  /** The player's yaw: 0 faces -z. Along the way when walking, the slot's facing when there. */
  yaw: number;
  gait: 'still' | 'walk' | 'jog';
  activity: Activity;
  /** The current stop's place, whether they are there yet or on the way. */
  place: PlaceId;
  onStage: boolean;
}

/** The times of the day's stops, in cycle seconds. */
const AT = {
  breakfast: 0,
  work: 100,
  /** On a supplies day the cage hands go to their own work from here. */
  afterCage: 180,
  /** Rook's second and third places. */
  round2: 220,
  round3: 340,
  /** The whisperers' meeting, and back to work after it. */
  meet: 300,
  backToWork: 420,
  /** Runners are back through their gate. */
  home: 450,
  supper: 520,
  fire: 610,
  bed: 690,
  wake: 810,
  /** An arrival goes to work. */
  firstWork: 220,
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
/** On even days Bram is the woodcutter, at his work slot there; on odd days the farmer. */
const EVEN_DAY_WORK: Partial<Record<NpcId, PlaceId>> = { bram: 'forestEdge' };
/** On a supplies day these two take the supplies off the cage, at these slots of its rim. */
const CAGE_HANDS: Partial<Record<NpcId, number>> = { rook: 1, ewan: 2 };
/** The whisperers, in CAST order: each one's slot at the meeting place is their place here. */
export const WHISPERERS: readonly NpcId[] = Object.freeze(CAST.filter((d) => d.whisperer).map((d) => d.id));

/** A stop before its time is jittered; a fixed one keeps its time. */
interface Draft extends Stop {
  fixed: boolean;
}

/** `def`'s stops on `day`, before jitter: none before an arrival's day. */
function drafts(def: NpcDef, day: number, seed: number, home: boolean): Draft[] {
  if (def.arrivesOn !== undefined && day < def.arrivesOn) return [];
  const me = castIndex(def.id);
  const out: Draft[] = [];
  const stop = (from: number, place: PlaceId, slot: number, activity: Activity, fixed = false) =>
    out.push({ from, place, slot, activity, fixed });

  if (def.arrivesOn === day) {
    // Up in the cage, then to work.
    stop(arriveAt, 'cage', 0, 'cage', true);
    stop(AT.firstWork, def.work, def.workSlot, 'work', true);
  } else if (def.gate !== undefined) {
    // Out through their gate at dawn, back through it before dusk; kept home, they stand at the gate.
    stop(AT.breakfast, home ? `gate${def.gate}` : `out${def.gate}`, def.workSlot, home ? 'work' : 'away', true);
    stop(AT.home, `gate${def.gate}`, def.workSlot, 'idle', true);
  } else {
    stop(AT.breakfast, 'cookhouse', me, 'eat', true);
    const round: Round = ROUNDS[def.id]
      ?? [[AT.work, day % 2 === 0 ? (EVEN_DAY_WORK[def.id] ?? def.work) : def.work, def.workSlot]];
    const hand = CAGE_HANDS[def.id];
    const supplies = hand !== undefined && cageEvent(day)?.kind === 'supplies';
    if (supplies) stop(AT.work, 'cage', hand, 'work');
    round.forEach(([from, place, slot], k) => {
      if (k === 0 && supplies) stop(AT.afterCage, place, slot, 'work', true);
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
    stop(AT.lookoutBed, def.hut, def.hutSlot, 'sleep', true);
  } else {
    stop(AT.supper, 'cookhouse', me, 'eat');
    stop(AT.fire, 'campfire', me, 'fire');
    stop(AT.bed, def.hut, def.hutSlot, 'sleep');
  }
  stop(AT.wake, def.hut, def.hutSlot, 'idle', true);
  return out;
}

const STOPS = new Map<string, readonly Stop[]>();
/** The memo is emptied when it grows past this: a long game's days, never a frame's worth. */
const STOPS_MAX = 4096;

/**
 * `def`'s stops on `day`, in time order: each start but the fixed ones moved by up to ±PEOPLE.jitter s, the same for
 * a seed, a person and a day. `home` (debug) keeps the runners at their gates. Memoised on (id, day, seed, home);
 * the list is shared, so it is frozen.
 */
export function stopsFor(def: NpcDef, day: number, seed: number, home = false): readonly Stop[] {
  const key = `${def.id}|${day}|${seed}|${home ? 1 : 0}`;
  const known = STOPS.get(key);
  if (known) return known;
  const rng = rngFor(seed, 'routine', def.id, day);
  const stops = Object.freeze(drafts(def, day, seed, home).map(({ fixed, ...s }) =>
    Object.freeze({ ...s, from: fixed ? s.from : s.from + (rng.next() * 2 - 1) * CONFIG.PEOPLE.jitter })));
  if (STOPS.size >= STOPS_MAX) STOPS.clear();
  STOPS.set(key, stops);
  return stops;
}

/** Where the whisperers meet on `day`: one of MEETING_PLACES. */
export function meetingPlace(seed: number, day: number): PlaceId {
  return rngFor(seed, 'meet', day).pick(MEETING_PLACES);
}

/** Everyone is in the base but an arrival, who is there from arriveAt on their day. */
export function presentAt(def: NpcDef, tp: TimePoint): boolean {
  if (def.arrivesOn === undefined || tp.day > def.arrivesOn) return true;
  return tp.day === def.arrivesOn && cycleSeconds(tp) >= arriveAt;
}

type Pt = { readonly x: number; readonly z: number };
type At = { place: PlaceId; slot: number; activity: Activity };

/** Asleep in their hut and out past the gate are off stage, once there. */
const OFF_STAGE: ReadonlySet<Activity> = new Set(['sleep', 'away']);

/** Standing at a stop's slot. */
function standing(id: NpcId, at: At, onStage = !OFF_STAGE.has(at.activity)): NpcPose {
  const s = placeSpot(at.place, at.slot);
  return { id, x: s.x, z: s.z, yaw: s.yaw, gait: 'still', activity: at.activity, place: at.place, onStage };
}

/** `d` m along `path` toward `at`'s slot, or standing there once the path is walked. */
function along(id: NpcId, at: At, path: readonly Pt[], d: number, gait: 'walk' | 'jog'): NpcPose {
  for (let j = 1; j < path.length; j++) {
    const a = path[j - 1], b = path[j], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    if (len === 0) continue;
    if (d < len) {
      const f = d / len;
      return { id, x: a.x + dx * f, z: a.z + dz * f, yaw: Math.atan2(dx, -dz), gait, activity: at.activity, place: at.place, onStage: true };
    }
    d -= len;
  }
  return standing(id, at);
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

/**
 * Where `def` is at `tp`. The current stop is the latest whose start is at or before cycleSeconds(tp) - delay (a
 * delay holds someone back along their own day). From its start they walk the route from the stop before (runners jog
 * every walk), then stand there doing its activity; before the day's first stop they stand at their hut, as at dawn,
 * or an arrival on their day in the cage. A meet or hurt stop current at `cutAt` (cycle seconds, on the same delayed
 * count) ends then and the next stop starts: if they were still on the way, they turn back where they stand, back the
 * way they came and on. `home` goes to stopsFor. An arrival not yet come up is off stage on the hatch rim.
 */
export function poseAt(def: NpcDef, tp: TimePoint, seed: number, cutAt: number | null = null, delay = 0, home = false): NpcPose {
  if (!presentAt(def, tp)) return standing(def.id, { place: 'cage', slot: 0, activity: 'cage' }, false);
  const stops = stopsFor(def, tp.day, seed, home);
  const t = cycleSeconds(tp) - delay;
  const start: At = def.arrivesOn === tp.day ? stops[0] : { place: def.hut, slot: def.hutSlot, activity: 'idle' };
  const prevOf = (k: number): At => (k > 0 ? stops[k - 1] : start);

  const cutTime = cutAt ?? NaN;
  const cut = stops.findIndex((s, k) =>
    (s.activity === 'meet' || s.activity === 'hurt') && s.from <= cutTime && k + 1 < stops.length && cutTime < stops[k + 1].from);
  const fromOf = (k: number): number => (cut >= 0 && k === cut + 1 ? cutTime : stops[k].from);

  let i = -1;
  while (i + 1 < stops.length && fromOf(i + 1) <= t) i++;
  if (i < 0) return standing(def.id, start);

  const speed = def.gate !== undefined ? CONFIG.PEOPLE.jog : CONFIG.PEOPLE.walk;
  const gait = def.gate !== undefined ? 'jog' : 'walk';
  let path: readonly Pt[] = routeBetween(prevOf(i), stops[i]).points;
  if (cut >= 0 && i === cut + 1) {
    const there = routeBetween(prevOf(cut), stops[cut]);
    const walked = speed * (cutTime - stops[cut].from);
    if (walked < there.length) path = [...backFrom(there.points, walked), ...routeBetween(prevOf(cut), stops[i]).points.slice(1)];
  }
  return along(def.id, stops[i], path, speed * (t - fromOf(i)), gait);
}
