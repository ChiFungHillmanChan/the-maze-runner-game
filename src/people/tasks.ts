import { CONFIG } from '../config';
import { roomAt } from '../core/baseLayout';
import type { ClockEvent } from '../core/clock';
import type { NpcId } from './cast';
import { finishFarmTask } from './crops';
import { DUTY_WITH, FELL_ORDER, stationSpot, type DutyId, type StationId } from './duties';
import { perkGives } from './perks';
import { wayBetween } from './walkGraph';
import { MAX_STORE, applyTrust, setFlag, type Bed, type PeopleState, type Stores, type TrustChange } from './state';

// The mini-tasks (spec §6.5; rulings C13): a duty is a few tasks, each a few steps of tactile work, counted against the
// station it is done at. A step is one of four gestures; a TaskRun counts them and a DutyRunner takes and gives the
// stores once, at the end. Nothing is consumed before then, so a task dropped half way costs nothing (Review Focus 4).
// Pure: a frame is data, and Task 10b feeds it the player's held and pressed use.

const D = CONFIG.DUTIES;

/** hold: held `DUTIES.hold` s for a count, and held on it goes on counting; tap: a press; rhythm: a press within `beatWindow` of a beat, or held, every beat; carry: Use at `from`, then at `at`. */
export type Gesture = 'hold' | 'tap' | 'rhythm' | 'carry';

/** `bed` is the bed the task started at. */
export type StepAt = StationId | 'bed';

export interface TaskStep {
  gesture: Gesture;
  count: number;
  at: StepAt;
  from?: StepAt;
  verb: string;
  prompt: string;
}

export type TaskId =
  | 'farm.till' | 'farm.plant' | 'farm.water' | 'farm.harvest' | 'wood.fell' | 'wood.resin' | 'cook.meal' | 'heal.herbs'
  | 'heal.bandage' | 'build.repair' | 'herd.feed' | 'herd.mend';

/** A task: its duty, where it is begun (a farm task at its bed, every other at a station of its own), its steps, and what it takes and gives. */
export interface TaskDef {
  id: TaskId;
  duty: DutyId;
  start: StepAt;
  steps: TaskStep[];
  needs: Partial<Stores>;
  gives: Partial<Stores>;
}

const step = (gesture: Gesture, count: number, at: StepAt, verb: string, prompt: string, from?: StepAt): TaskStep =>
  ({ gesture, count, at, ...(from === undefined ? {} : { from }), verb, prompt });
const def = (
  id: TaskId, duty: DutyId, steps: TaskStep[], needs: Partial<Stores> = {}, gives: Partial<Stores> = {}, start: StepAt = 'bed',
): TaskDef => ({ id, duty, start, steps, needs, gives });

/**
 * The tasks. The counts are tuned so that the "every task takes 20 to 85 seconds" test holds at both task scales, at
 * every bed and wherever the moving stations stand (minSeconds), and nothing is carried the same way three times. They
 * took 1 to 3 minutes (ruling P2-R23) until the first-time-player test of 2026-12-26: "the tasks feel like chores" was the
 * first complaint of 815 simulated players, and every blind player's lowest point was a count of 60 or a fourth load.
 */
export const TASKS: Readonly<Record<TaskId, TaskDef>> = Object.freeze({
  'farm.till': def('farm.till', 'farmer', [
    step('rhythm', 36, 'bed', 'Dig', 'Dig the rows to the beat'),
  ]),
  'farm.plant': def('farm.plant', 'farmer', [
    step('carry', 1, 'bed', 'Fetch seed', 'Fetch the seed from the store', 'store'),
    step('tap', 12, 'bed', 'Sow', 'Sow the seed'),
    step('carry', 1, 'bed', 'Fetch water', 'Fetch water from the trough', 'trough'),
  ], { seeds: 2 }),
  'farm.water': def('farm.water', 'farmer', [
    step('carry', 2, 'bed', 'Fetch water', 'Carry water from the trough', 'trough'),
    step('tap', 8, 'bed', 'Water', 'Water the rows'),
  ]),
  'farm.harvest': def('farm.harvest', 'farmer', [
    step('hold', 8, 'bed', 'Pick', 'Hold to pick the crop'),
    step('carry', 1, 'store', 'Carry', 'Carry the crop to the store', 'bed'),
  ], {}, { crops: 4 }),
  'wood.fell': def('wood.fell', 'woodcutter', [
    step('hold', 6, 'fellTree', 'Chop', 'Hold to chop the trunk'),
    step('carry', 1, 'woodpile', 'Take logs', 'Take up the logs', 'fellTree'),
    step('rhythm', 10, 'woodpile', 'Split', 'Split the logs to the beat'),
  ], {}, { logs: 4 }, 'fellTree'),
  'wood.resin': def('wood.resin', 'woodcutter', [
    step('hold', 8, 'resin', 'Tap', 'Hold to tap the resin'),
    step('carry', 1, 'workbench', 'Take resin', 'Take up the resin', 'resin'),
  ], {}, { resin: 1 }, 'resin'),
  'cook.meal': def('cook.meal', 'cook', [
    // Part 6b: the crops go from the store to the pantry and are chopped at the chopping table, inside; the pot is on the
    // hearth inside. The same four steps, counts, needs and gives.
    step('carry', 1, 'pantry', 'Fetch crops', 'Fetch the crops from the store', 'store'),
    step('tap', 12, 'chopTable', 'Chop', 'Chop the vegetables'),
    step('carry', 1, 'hearth', 'Fetch water', 'Fetch water from the trough', 'trough'),
    step('hold', 4, 'hearth', 'Stir', 'Hold to stir the pot'),
  ], { crops: 2 }, { meals: 4 }, 'hearth'),
  'heal.herbs': def('heal.herbs', 'healer', [
    step('hold', 10, 'herbBed', 'Pick', 'Hold to pick the herbs'),
    step('carry', 1, 'healerDoor', 'Take herbs', 'Take up the herbs', 'herbBed'),
  ], {}, { herbs: 3 }, 'herbBed'),
  'heal.bandage': def('heal.bandage', 'healer', [
    step('rhythm', 32, 'healerDoor', 'Grind', 'Grind the herbs to the beat'),
    step('tap', 6, 'healerDoor', 'Bind', 'Bind the bandage'),
  ], { herbs: 1, cloth: 1 }, {}, 'healerDoor'),
  'build.repair': def('build.repair', 'builder', [
    step('carry', 1, 'workbench', 'Fetch wood', 'Fetch wood from the woodpile', 'woodpile'),
    step('hold', 4, 'workbench', 'Saw', 'Hold to saw the planks'),
    step('carry', 1, 'repair', 'Take planks', 'Take up the planks', 'workbench'),
    step('rhythm', 16, 'repair', 'Hammer', 'Hammer to the beat'),
  ], { logs: 2 }, {}, 'workbench'),
  'herd.feed': def('herd.feed', 'herder', [
    step('carry', 1, 'penFeed', 'Fetch feed', 'Fetch feed from the store', 'store'),
    step('tap', 8, 'penFeed', 'Feed', 'Feed the goats'),
  ], { crops: 1 }, {}, 'penFeed'),
  'herd.mend': def('herd.mend', 'herder', [
    step('carry', 1, 'penFence', 'Fetch wood', 'Fetch wood from the woodpile', 'woodpile'),
    step('hold', 4, 'penFence', 'Brace', 'Hold the rail in place'),
    step('rhythm', 10, 'penFence', 'Hammer', 'Hammer to the beat'),
  ], { logs: 1 }, {}, 'penFence'),
});

/**
 * The metres walked from `a` to `b`: with either inside a walk-in house (core/baseLayout roomAt), the walk graph's way
 * through the door (part 6b), else the straight line, as the tasks were tuned on (the yard's ways go round the fields'
 * beds, which a player crosses).
 */
function wayLength(a: { x: number; z: number }, b: { x: number; z: number }): number {
  const indoors = roomAt(a.x, a.z) >= 0 || roomAt(b.x, b.z) >= 0;
  const way = !indoors || (a.x === b.x && a.z === b.z) ? null : wayBetween(a, b);
  if (!way) return Math.hypot(a.x - b.x, a.z - b.z);
  let m = 0;
  for (let i = 1; i < way.length; i++) m += Math.hypot(way[i].x - way[i - 1].x, way[i].z - way[i - 1].z);
  return m;
}

/** A step's count at `scale` (Ewan's sharp tools make it less): never below one. Shared by TaskRun and minSeconds. */
const scaled = (count: number, scale: number): number => Math.max(1, Math.round(count * scale));

/** The station a step place means, for a task begun at bed `bed` (1..4). */
function resolve(at: StepAt, bed: number | null): StationId {
  if (at !== 'bed') return at;
  if (bed === null || !Number.isInteger(bed) || bed < 1 || bed > 4) throw new RangeError(`a task at a bed needs bed 1..4, not ${String(bed)}`);
  return `bed${bed}` as StationId;
}

/** Where a task's moving stations stand (stationSpot): the day, the world and the trees down. */
export interface TaskWhere {
  day?: number;
  seed?: number;
  felled?: number;
}

/**
 * The shortest the task can take at `scale` on bed `bed`, with its moving stations where `where` puts them (day 1 of
 * seed 1 with nothing felled, unless it says): a count of hold is hold + holdRest s (held on, one count after another), of tap
 * 0.25 s, of rhythm one beat, of carry twice the walk between its two stations at `walkFor` m/s; and the walk from the
 * start to the first station. A walk to or from a station indoors is the walk graph's way through the door (people/
 * walkGraph wayBetween, part 6b); every other the straight line (wayLength).
 */
export function minSeconds(d: TaskDef, scale = 1, bed = 1, where: TaskWhere = {}): number {
  const { day = 1, seed = 1, felled = 0 } = where;
  const spot = (at: StepAt) => stationSpot(resolve(at, bed), day, seed, felled);
  const walk = (a: { x: number; z: number }, b: { x: number; z: number }) => wayLength(a, b) / D.walkFor;
  const first = d.steps[0];
  let total = walk(spot(d.start), spot(first.gesture === 'carry' ? first.from! : first.at));
  for (const s of d.steps) {
    const n = scaled(s.count, scale);
    if (s.gesture === 'hold') total += n * (D.hold + D.holdRest);
    else if (s.gesture === 'tap') total += n / TAPS_HELD;
    else if (s.gesture === 'rhythm') total += n * D.beat;
    else total += n * 2 * walk(spot(s.from!), spot(s.at));
  }
  return total;
}

/** What one frame of a task is told: the time, the use being held or pressed on this task, and the station the player is at. */
export interface Frame {
  /** Seconds on one clock, the same one `startedAt` is on. */
  now: number;
  dt: number;
  /** True only on frames whose use target is this task (Task 10b gates them). */
  held: boolean;
  pressed: boolean;
  /** The station within DUTIES.reach m, or null. */
  at: StationId | null;
}

export type StepResult = 'none' | 'beat' | 'miss' | 'step' | 'done';

/** Held within this much of `hold` counts (frame times add up with rounding). */
const EPS = 1e-6;
/** A tap step's taps a second while E is held: the pace minSeconds counts a tapped one at. */
export const TAPS_HELD = 4;

/**
 * One task being worked: where it stands in its steps and what counts. Presses within TALK.openGrace of `startedAt`
 * are ignored, since the press that started the task is not its first beat. A hold needs no letting go: the press that
 * started the task, held on, begins to count once that grace is over, and held past a count it rests DUTIES.holdRest s
 * and fills again, so one long press works a hold step through. The beat grid begins at `startedAt`. Away from a
 * step's station nothing counts, except on the way of a carry; a hold let go or walked away from starts its count over.
 */
export class TaskRun {
  private readonly counts: readonly number[];
  private index = 0;
  private done_ = 0;
  private carrying_ = false;
  /** Seconds toward the hold's next count; below zero while it rests after one. */
  private heldFor = 0;
  private finished = false;
  /** The last beat counted or missed: one beat counts once, however it was struck. */
  private lastBeat = 0;

  constructor(readonly def: TaskDef, private readonly bed: number | null, scale: number, private readonly startedAt: number) {
    this.counts = def.steps.map((s) => scaled(s.count, scale));
    // A task at a bed is no task without one: fail here, not on the first press.
    for (const s of def.steps) for (const at of [s.at, s.from]) if (at !== undefined) resolve(at, bed);
  }

  get stepIndex(): number { return this.index; }
  /** Counts done in the step now. */
  get progress(): number { return this.done_; }
  /** The count the step now asks for. */
  get target(): number { return this.finished ? 0 : this.counts[this.index]; }
  /** Seconds the current hold has been held toward its next count, for a bar: none while it rests after a count. */
  get holding(): number { return Math.max(0, this.heldFor); }
  get carrying(): boolean { return this.carrying_; }
  get done(): boolean { return this.finished; }

  step(f: Frame): StepResult {
    if (this.finished) return 'none';
    if (!f.held) this.heldFor = 0;
    if (f.now - this.startedAt < CONFIG.TALK.openGrace) return 'none';
    const s = this.def.steps[this.index];
    const here = (at: StepAt) => f.at !== null && f.at === resolve(at, this.bed);
    let r: StepResult = 'none';
    const beats = (f.now - this.startedAt) / D.beat, beat = Math.floor(beats + EPS);
    // Beats gone by with E up, away or in another step are gone: a hold begins with the next one.
    if (s.gesture !== 'rhythm' || !(f.held || f.pressed) || !here(s.at)) this.lastBeat = Math.max(this.lastBeat, beat);
    switch (s.gesture) {
      case 'hold':
        if (!here(s.at) || !f.held) { this.heldFor = 0; break; }
        this.heldFor += f.dt;
        if (this.heldFor >= D.hold - EPS) {
          r = this.count();
          if (r === 'beat') this.heldFor = -D.holdRest; // still held: a rest, then the next count fills
        }
        break;
      case 'tap':
        // Tapped, or held: E kept down taps TAPS_HELD times a second, so no step is a test of the finger.
        if (!here(s.at)) { this.heldFor = 0; break; }
        if (f.pressed) this.heldFor = 0;
        else if (f.held) this.heldFor += f.dt;
        if (f.pressed || this.heldFor >= 1 / TAPS_HELD - EPS) {
          this.heldFor = 0;
          r = this.count();
        }
        break;
      case 'rhythm':
        if (!here(s.at)) break;
        // Pressed in time, or held: E kept down strikes every beat, so no step is a test of the ear either.
        if (f.pressed) {
          const on = this.onBeat(f.now);
          this.lastBeat = on ? Math.round(beats) : beat;
          r = on ? this.count() : 'miss';
        } else if (f.held && beat > this.lastBeat) {
          this.lastBeat = beat;
          r = this.count();
        }
        break;
      case 'carry':
        if (!f.pressed) break;
        if (!this.carrying_ && here(s.from!)) {
          this.carrying_ = true;
          r = 'beat';
        } else if (this.carrying_ && here(s.at)) {
          this.carrying_ = false;
          r = this.count();
        }
        break;
    }
    return r;
  }

  /** Whether `now` is within `beatWindow` of a beat, which fall every DUTIES.beat s from the start. */
  private onBeat(now: number): boolean {
    const phase = (now - this.startedAt) % D.beat;
    return Math.min(phase, D.beat - phase) <= D.beatWindow + EPS;
  }

  /** One more count; the step done when they are all in, the task when its last step is. */
  private count(): StepResult {
    this.done_ += 1;
    if (this.done_ < this.counts[this.index]) return 'beat';
    this.done_ = 0;
    this.heldFor = 0;
    if (++this.index < this.def.steps.length) return 'step';
    this.index = this.def.steps.length - 1;
    this.finished = true;
    return 'done';
  }
}

const NAMES: Readonly<Record<keyof Stores, string>> = {
  seeds: 'seeds', crops: 'crops', meals: 'meals', logs: 'logs', resin: 'resin', herbs: 'herbs', cloth: 'cloth',
};
const STORE_KEYS = Object.keys(NAMES) as (keyof Stores)[];

/** What a bed needs doing: bare tills, tilled plants, sown waters until watered today, ripe harvests, else null. */
export function farmTaskFor(bed: Bed, day: number): TaskId | null {
  switch (bed.stage) {
    case 'bare': return 'farm.till';
    case 'tilled': return 'farm.plant';
    case 'sown': return bed.wateredOn === day ? null : 'farm.water';
    case 'ripe': return 'farm.harvest';
  }
}

/** The task begun at each station but the beds: every task but the farm's has one of its own. */
const BEGUN_AT: ReadonlyMap<StationId, TaskId> = new Map(
  Object.values(TASKS).flatMap((d) => (d.start === 'bed' ? [] : [[d.start, d.id] as const])));

/** The stations where a task is begun: the four beds, then each other task's own. */
export const START_STATIONS: readonly StationId[] = Object.freeze(['bed1', 'bed2', 'bed3', 'bed4', ...BEGUN_AT.keys()]);

/** Done once a day: the day's resin tree is tapped, its repair made, the goats fed and the pen mended. */
const DAILY: ReadonlySet<TaskId> = new Set(['wood.resin', 'build.repair', 'herd.feed', 'herd.mend']);

/** The flag a task's end sets to its day (`task.wood.fell`), which DAILY's read. */
export const doneFlag = (id: TaskId): string => `task.${id}`;

/**
 * The task begun at `station` on `day`, or null for none: a bed's is what its stage needs (farmTaskFor); a bandage
 * only while someone lies hurt (`someoneHurt`); a tree only while one is left to fell; and the DAILY ones only once a
 * day. Herbs, a meal and a tree can be done again and again. Whether the stores hold the task's needs is start()'s.
 */
export function taskAt(station: StationId, st: PeopleState, day: number, someoneHurt: boolean): TaskId | null {
  const bed = /^bed[1-4]$/.test(station) ? Number(station.slice(3)) : 0;
  if (bed > 0) return farmTaskFor(st.beds[bed - 1], day);
  const id = BEGUN_AT.get(station);
  if (id === undefined) return null;
  if (id === 'heal.bandage' && !someoneHurt) return null;
  if (id === 'wood.fell' && st.felled >= FELL_ORDER.length) return null;
  if (DAILY.has(id) && st.story.flags[doneFlag(id)] === day) return null;
  return id;
}

/** What a task's end does beyond the stores: the run that ended (its bed, who it was for), on `day`. */
interface Ended {
  st: PeopleState;
  def: TaskDef;
  day: number;
  bed: number | null;
  patient: NpcId | null;
  /** The trust changes the end makes, for DutyRunner.trust. */
  trust: TrustChange[];
}

const farmBed = ({ st, def, day, bed }: Ended): void => {
  if (bed !== null) finishFarmTask(st.beds[bed - 1], def.id, day);
};

/**
 * Each task's own mark on the base at its end: a farm task leaves its bed tilled, sown, watered or bare; a felled
 * tree is one more down (render/base draws its stump); a bandage gets the patient up (the game cuts their sickbed),
 * which earns duty trust with the healer (DUTY_WITH: Mara) and with them.
 */
const AFTER: { readonly [K in TaskId]?: (e: Ended) => void } = {
  'farm.till': farmBed, 'farm.plant': farmBed, 'farm.water': farmBed, 'farm.harvest': farmBed,
  'wood.fell': ({ st }) => {
    st.felled = Math.min(FELL_ORDER.length, st.felled + 1);
  },
  'heal.bandage': ({ st, day, patient, trust }) => {
    for (const npc of [DUTY_WITH.healer, patient]) {
      if (npc === null) continue;
      const c = applyTrust(st, npc, 'duty', day);
      if (c) trust.push(c);
      setFlag(st, `duty.${npc}`, day);
    }
  },
};

/** The one task being worked, if any, and what its end does to the stores, the base and trust. */
export class DutyRunner {
  run: TaskRun | null = null;
  /** What trust the last task done changed (a duty beside its person, a bandage), in order: the game tells of a special. */
  trust: readonly TrustChange[] = [];
  private bed: number | null = null;
  private patient: NpcId | null = null;
  private withNpc = false;

  /**
   * Begins `def` at bed `bed` (1..4, null for a task with none) at time `now`, with step counts at `scale`, for
   * `patient` (a bandage's, else null). Returns a refusal such as `Not enough crops.` and starts nothing, else null.
   * Nothing is taken yet: that is at the end.
   */
  start(def: TaskDef, st: PeopleState, now: number, scale: number, bed: number | null, patient: NpcId | null = null): string | null {
    for (const k of STORE_KEYS) {
      if (st.stores[k] < (def.needs[k] ?? 0)) return `Not enough ${NAMES[k]}.`;
    }
    this.run = new TaskRun(def, bed, scale, now);
    this.bed = bed;
    this.patient = patient;
    this.withNpc = false;
    return null;
  }

  /** Who the running task is for (a bandage's patient), or null. */
  get forNpc(): NpcId | null {
    return this.run ? this.patient : null;
  }

  /**
   * One frame. `near` lists the people on stage within DUTIES.near m of the player this frame. On `done` it takes the
   * needs and adds the gives, once, leaves the task's mark (AFTER), sets `task.<id>` to the day, and gives `duty`
   * trust to the duty's person (setting `duty.<npc>`) if it has one and they were near at any step of the task; the run is then over,
   * and `trust` holds what trust its end changed.
   */
  step(f: Frame, st: PeopleState, day: number, near: readonly NpcId[]): StepResult {
    const run = this.run;
    if (!run) return 'none';
    const partner = DUTY_WITH[run.def.duty];
    if (partner !== null && near.includes(partner)) this.withNpc = true;
    const r = run.step(f);
    if (r !== 'done') return r;
    this.run = null;
    const { def } = run;
    const perk = perkGives(def.id, st.story.flags); // a remembered skill's extra (people/perks)
    for (const k of STORE_KEYS) {
      st.stores[k] = Math.min(MAX_STORE, Math.max(0, st.stores[k] - (def.needs[k] ?? 0) + (def.gives[k] ?? 0) + (perk[k] ?? 0)));
    }
    const trust: TrustChange[] = [];
    AFTER[def.id]?.({ st, def, day, bed: this.bed, patient: this.patient, trust });
    setFlag(st, doneFlag(def.id), day);
    const npc = DUTY_WITH[def.duty];
    if (this.withNpc && npc !== null) {
      const c = applyTrust(st, npc, 'duty', day);
      if (c) trust.push(c);
      setFlag(st, `duty.${npc}`, day);
    }
    this.trust = trust;
    return 'done';
  }

  /**
   * Drops the task, consuming nothing: walking away from it, a jump of the clock, nightfall and the end of the run do
   * (game/duties). The journal, a pause and a talk do not: the task waits through them.
   */
  abandon(): void {
    this.run = null;
  }

  /** The night's phase event and any dawn drop a running task, consuming nothing (Review Focus 4). */
  onClock(e: ClockEvent): void {
    if (e.type === 'phase' && (e.phase === 'night' || e.phase === 'dawn')) this.abandon();
  }
}
