import { CONFIG } from '../config';
import type { ClockEvent } from '../core/clock';
import type { NpcId } from './cast';
import { finishFarmTask } from './crops';
import { DUTY_WITH, stationSpot, type DutyId, type StationId } from './duties';
import { MAX_STORE, applyTrust, setFlag, type Bed, type PeopleState, type Stores } from './state';

// The mini-tasks (spec §6.5; rulings C13): a duty is a few tasks, each a few steps of tactile work, counted against the
// station it is done at. A step is one of four gestures; a TaskRun counts them and a DutyRunner takes and gives the
// stores once, at the end. Nothing is consumed before then, so a task dropped half way costs nothing (Review Focus 4).
// Pure: a frame is data, and Task 10b feeds it the player's held and pressed use.

const D = CONFIG.DUTIES;

/** hold: held `DUTIES.hold` s, then let go; tap: a press; rhythm: a press within `beatWindow` of a beat; carry: Use at `from`, then at `at`. */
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

export type TaskId = 'farm.till' | 'farm.plant' | 'farm.water' | 'farm.harvest';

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
const def = (id: TaskId, duty: DutyId, steps: TaskStep[], needs: Partial<Stores> = {}, gives: Partial<Stores> = {}): TaskDef =>
  ({ id, duty, start: 'bed', steps, needs, gives });

/**
 * The tasks. The counts are starting values that the "every task takes 1 to 3 minutes" test pins at both task scales
 * (minSeconds), so they are tuned there.
 */
export const TASKS: Readonly<Record<TaskId, TaskDef>> = Object.freeze({
  'farm.till': def('farm.till', 'farmer', [
    step('rhythm', 104, 'bed', 'Dig', 'Dig the rows to the beat'),
  ]),
  'farm.plant': def('farm.plant', 'farmer', [
    step('carry', 1, 'bed', 'Fetch seed', 'Fetch the seed from the store', 'store'),
    step('tap', 30, 'bed', 'Sow', 'Sow the seed'),
    step('carry', 2, 'bed', 'Fetch water', 'Fetch water from the trough', 'trough'),
  ], { seeds: 2 }),
  'farm.water': def('farm.water', 'farmer', [
    step('carry', 8, 'bed', 'Fetch water', 'Carry water from the trough', 'trough'),
    step('tap', 10, 'bed', 'Water', 'Water the rows'),
  ]),
  'farm.harvest': def('farm.harvest', 'farmer', [
    step('hold', 24, 'bed', 'Pick', 'Hold to pick the crop'),
    step('carry', 2, 'store', 'Carry', 'Carry the crop to the store', 'bed'),
  ], {}, { crops: 4 }),
});

/** A step's count at `scale` (Ewan's sharp tools make it less): never below one. Shared by TaskRun and minSeconds. */
const scaled = (count: number, scale: number): number => Math.max(1, Math.round(count * scale));

/** The station a step place means, for a task begun at bed `bed` (1..4). */
function resolve(at: StepAt, bed: number | null): StationId {
  if (at !== 'bed') return at;
  if (bed === null || !Number.isInteger(bed) || bed < 1 || bed > 4) throw new RangeError(`a task at a bed needs bed 1..4, not ${String(bed)}`);
  return `bed${bed}` as StationId;
}

const SEED = 1;

/**
 * The shortest the task can take at `scale` on bed `bed`, measured at day 1 of seed 1 with nothing felled: a count of
 * hold is hold + 0.2 s (let go and press again), of tap 0.25 s, of rhythm one beat, of carry twice the straight-line
 * distance at `walkFor` m/s; and the walk from the start to the first station.
 */
export function minSeconds(d: TaskDef, scale = 1, bed = 1): number {
  const spot = (at: StepAt) => stationSpot(resolve(at, bed), 1, SEED, 0);
  const walk = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z) / D.walkFor;
  const first = d.steps[0];
  let total = walk(spot(d.start), spot(first.gesture === 'carry' ? first.from! : first.at));
  for (const s of d.steps) {
    const n = scaled(s.count, scale);
    if (s.gesture === 'hold') total += n * (D.hold + 0.2);
    else if (s.gesture === 'tap') total += n * 0.25;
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

/**
 * One task being worked: where it stands in its steps and what counts. Presses within TALK.openGrace of `startedAt`
 * are ignored, since the press that started the task is not its first beat, and a hold needs a release after the start
 * (and after each count and step) so the start press held on never counts. The beat grid begins at `startedAt`. Away
 * from a step's station nothing counts, except on the way of a carry; a hold must be held unbroken.
 */
export class TaskRun {
  private readonly counts: readonly number[];
  private index = 0;
  private done_ = 0;
  private carrying_ = false;
  private heldFor = 0;
  /** Set until a frame with nothing held: a hold begun by an earlier press does not count. */
  private locked = true;
  private finished = false;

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
  /** Seconds the current hold has been held, for a bar. */
  get holding(): number { return this.heldFor; }
  get carrying(): boolean { return this.carrying_; }
  get done(): boolean { return this.finished; }

  step(f: Frame): StepResult {
    if (this.finished) return 'none';
    if (!f.held) {
      this.locked = false;
      this.heldFor = 0;
    }
    if (f.now - this.startedAt < CONFIG.TALK.openGrace) return 'none';
    const s = this.def.steps[this.index];
    const here = (at: StepAt) => f.at !== null && f.at === resolve(at, this.bed);
    let r: StepResult = 'none';
    switch (s.gesture) {
      case 'hold':
        if (!here(s.at) || !f.held || this.locked) { this.heldFor = 0; break; }
        this.heldFor += f.dt;
        if (this.heldFor >= D.hold - EPS) {
          this.heldFor = 0;
          this.locked = true; // let go before the next one
          r = this.count();
        }
        break;
      case 'tap':
        if (f.pressed && here(s.at)) r = this.count();
        break;
      case 'rhythm':
        if (f.pressed && here(s.at)) r = this.onBeat(f.now) ? this.count() : 'miss';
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
    this.locked = true;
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

/** The one task being worked, if any, and what its end does to the stores, the field and trust. */
export class DutyRunner {
  run: TaskRun | null = null;
  private bed: number | null = null;
  private withNpc = false;

  /**
   * Begins `def` at bed `bed` (1..4, null for a task with none) at time `now`, with step counts at `scale`. Returns a
   * refusal such as `Not enough crops.` and starts nothing, else null. Nothing is taken yet: that is at the end.
   */
  start(def: TaskDef, st: PeopleState, now: number, scale: number, bed: number | null): string | null {
    for (const k of STORE_KEYS) {
      if (st.stores[k] < (def.needs[k] ?? 0)) return `Not enough ${NAMES[k]}.`;
    }
    this.run = new TaskRun(def, bed, scale, now);
    this.bed = bed;
    this.withNpc = false;
    return null;
  }

  /**
   * One frame. `near` lists the people on stage within DUTIES.near m of the player this frame. On `done` it takes the
   * needs and adds the gives, once, finishes the bed of a farm task, and gives `duty` trust to the duty's person
   * (setting `duty.<npc>`) if they were near at any step of the task; the run is then over.
   */
  step(f: Frame, st: PeopleState, day: number, near: readonly NpcId[]): StepResult {
    const run = this.run;
    if (!run) return 'none';
    if (near.includes(DUTY_WITH[run.def.duty])) this.withNpc = true;
    const r = run.step(f);
    if (r !== 'done') return r;
    this.run = null;
    const { def } = run;
    for (const k of STORE_KEYS) {
      st.stores[k] = Math.min(MAX_STORE, Math.max(0, st.stores[k] - (def.needs[k] ?? 0) + (def.gives[k] ?? 0)));
    }
    if (def.id.startsWith('farm.') && this.bed !== null) finishFarmTask(st.beds[this.bed - 1], def.id, day);
    if (this.withNpc) {
      const npc = DUTY_WITH[def.duty];
      applyTrust(st, npc, 'duty', day);
      setFlag(st, `duty.${npc}`, day);
    }
    return 'done';
  }

  /** Drops the task, consuming nothing: walking away, the journal, a pause or a talk. */
  abandon(): void {
    this.run = null;
  }

  /** The night's phase event and any dawn drop a running task, consuming nothing (Review Focus 4). */
  onClock(e: ClockEvent): void {
    if (e.type === 'phase' && (e.phase === 'night' || e.phase === 'dawn')) this.abandon();
  }
}
