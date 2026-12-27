import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { ClockEvent } from '../../src/core/clock';
import { DUTY_WITH, FELL_ORDER, stationSpot, type StationId } from '../../src/people/duties';
import { DutyRunner, TAPS_HELD, TASKS, TaskRun, minSeconds, taskAt, type TaskDef, type TaskId } from '../../src/people/tasks';
import {
  SPECIALS, applyTrust, hasFlag, livePeople, newPeople, setFlag, trustLevel, type PeopleState, type Stores,
} from '../../src/people/state';
import { applyEffects } from '../../src/people/talk';
import type { NpcId } from '../../src/people/cast';

// Mini-tasks: hold, tap, rhythm and carry, counted against a station (spec §6.5; ruling C13). Pure: a frame is data.

const D = CONFIG.DUTIES;
const DT = 0.05;
const TASK_IDS = Object.keys(TASKS) as TaskId[];
const fresh = (): PeopleState => livePeople(newPeople());

type Frame = { held?: boolean; pressed?: boolean; at?: StationId | null };
/** A run stepped frame by frame from `startedAt`: `go` the next frame, `at` the frame at a given time, `hold` many alike. */
function runOf(id: TaskId, opts: { bed?: number; scale?: number; startedAt?: number } = {}) {
  const startedAt = opts.startedAt ?? 0;
  const run = new TaskRun(TASKS[id], opts.bed ?? 1, opts.scale ?? 1, startedAt);
  let clock = startedAt;
  const at = (time: number, f: Frame = {}) => {
    clock = time;
    return run.step({ now: time, dt: DT, held: false, pressed: false, at: null, ...f });
  };
  const go = (f: Frame = {}) => at(clock + DT, f);
  const hold = (seconds: number, f: Frame) => {
    let last: ReturnType<TaskRun['step']> = 'none';
    for (let i = 0; i < Math.round(seconds / DT); i++) last = go(f);
    return last;
  };
  return { run, go, at, hold, skip: (seconds: number) => { clock += seconds; }, now: () => clock };
}

describe('a hold counts held at the station, and held on it goes on counting', () => {
  test('0.5 s counts nothing; 0.8 s at the bed 1 counts one; 0.8 s away counts nothing', () => {
    const a = runOf('farm.harvest');
    a.skip(1);
    a.go(); // released: the press that started it is long over
    a.hold(0.5, { held: true, at: 'bed1' });
    a.go({ held: false, at: 'bed1' });
    expect(a.run.progress).toBe(0);

    const b = runOf('farm.harvest');
    b.skip(1);
    b.go();
    b.hold(D.hold, { held: true, at: 'bed1' });
    expect(b.run.progress).toBe(1);

    const c = runOf('farm.harvest');
    c.skip(1);
    c.go();
    c.hold(D.hold, { held: true, at: null });
    c.hold(D.hold, { held: true, at: 'bed2' });
    expect(c.run.progress).toBe(0);
  });

  test('a hold held on goes on counting, a count every hold + holdRest s, with no letting go', () => {
    const t = runOf('farm.harvest');
    t.skip(1);
    const held = { held: true, at: 'bed1' } as const;
    expect(t.hold(D.hold, held)).toBe('beat');
    expect(t.run.progress).toBe(1);
    // The rest, then the next one fills: nothing a frame before hold + holdRest s more, a count on it.
    expect(t.hold(D.holdRest + D.hold - DT, held)).toBe('none');
    expect(t.run.progress).toBe(1);
    expect(t.go(held)).toBe('beat');
    expect(t.run.progress).toBe(2);
    t.hold(3 * (D.hold + D.holdRest), held);
    expect(t.run.progress).toBe(5);
  });

  test('the bar is empty while a held hold rests after a count, then fills again', () => {
    const t = runOf('farm.harvest');
    t.skip(1);
    const held = { held: true, at: 'bed1' } as const;
    t.hold(D.hold / 2, held);
    expect(t.run.holding).toBeCloseTo(D.hold / 2, 9);
    t.hold(D.hold / 2, held);
    expect(t.run.holding).toBe(0); // counted, and resting
    t.hold(D.holdRest / 2, held);
    expect(t.run.holding).toBe(0);
    t.hold(D.holdRest / 2 + D.hold / 4, held);
    expect(t.run.holding).toBeCloseTo(D.hold / 4, 9);
  });

  test('letting go or walking off mid-hold starts that count over, and keeps the counts in; a fresh hold waits for no rest', () => {
    const t = runOf('farm.harvest');
    t.skip(1);
    t.hold(D.hold, { held: true, at: 'bed1' });
    expect(t.run.progress).toBe(1);
    t.go({ held: false, at: 'bed1' }); // let go straight after the count: the next hold is a fresh one
    t.hold(D.hold, { held: true, at: 'bed1' });
    expect(t.run.progress).toBe(2);
    t.go({ held: false, at: 'bed1' });
    t.hold(0.5, { held: true, at: 'bed1' });
    t.hold(0.5, { held: true, at: null }); // stepped away: the hold is lost, the counts kept
    t.hold(0.5, { held: true, at: 'bed1' });
    expect(t.run.progress).toBe(2);
    t.hold(D.hold - 0.5, { held: true, at: 'bed1' }); // and E still down takes it up from there
    expect(t.run.progress).toBe(3);
  });

  test('the press that started the task, held on, counts once the opening grace is over', () => {
    const t = runOf('farm.harvest');
    const held = { held: true, pressed: false, at: 'bed1' } as const;
    t.hold(CONFIG.TALK.openGrace + D.hold - 2 * DT, held);
    expect(t.run.progress).toBe(0);
    t.hold(4 * DT, held);
    expect(t.run.progress).toBe(1);
  });

  test('one long press works the whole hold step: every pick in, then the carry, which a held E does not begin', () => {
    const t = runOf('farm.harvest');
    t.skip(1);
    const held = { held: true, at: 'bed1' } as const;
    const picks = TASKS['farm.harvest'].steps[0].count;
    const seconds = picks * D.hold + (picks - 1) * D.holdRest;
    expect(t.hold(seconds - DT, held)).toBe('none');
    expect([t.run.stepIndex, t.run.progress]).toEqual([0, picks - 1]);
    expect(t.go(held)).toBe('step');
    expect([t.run.stepIndex, t.run.progress, t.run.holding]).toEqual([1, 0, 0]);
    // The carry is a press at the field and one at the store: E held on from the picking takes nothing up.
    t.hold(3, held);
    expect([t.run.stepIndex, t.run.progress, t.run.carrying]).toEqual([1, 0, false]);
  });

  test('a hold step after a carry begins with the press that put the load down, held on', () => {
    // Cooking: fetch crops, chop, fetch water, then stir.
    const t = runOf('cook.meal', { bed: 1 });
    t.skip(1);
    const press = (at: StationId) => t.go({ pressed: true, at });
    // Part 6b: the crops go to the pantry, and are chopped at the chopping table, both inside.
    press('store');
    expect(press('pantry')).toBe('step');
    for (let i = 0; i < TASKS['cook.meal'].steps[1].count; i++) press('chopTable');
    expect(t.run.stepIndex).toBe(2);
    press('trough');
    expect(t.go({ pressed: true, held: true, at: 'hearth' })).toBe('step'); // the last load down, and E stays down
    expect(t.run.stepIndex).toBe(3);
    t.hold(D.hold, { held: true, at: 'hearth' });
    expect(t.run.progress).toBe(1);
  });
});

describe('rhythm, tap and carry', () => {
  test('rhythm counts on-beat presses only: within 0.2 s of a beat counts, 0.4 s off misses', () => {
    const t = runOf('farm.till');
    const B = D.beat;
    const press = (time: number) => t.at(time, { pressed: true, at: 'bed1' });
    expect(press(2 * B - 0.2)).toBe('beat');
    expect(press(3 * B + 0.2)).toBe('beat');
    expect(press(5 * B)).toBe('beat');
    expect(t.run.progress).toBe(3);
    expect(press(6 * B + 0.4)).toBe('miss');
    expect(press(8 * B - 0.4)).toBe('miss');
    expect(t.run.progress).toBe(3);
    // Off the station, even on a beat, nothing happens.
    expect(t.at(10 * B, { pressed: true, at: null })).toBe('none');
    expect(t.run.progress).toBe(3);
  });

  test('a rhythm held strikes every beat, once each: the press that hit it, or missed it, is not counted again', () => {
    const t = runOf('farm.till'), B = D.beat, held = { held: true, at: 'bed1' } as const;
    t.at(4 * B, {});
    expect(t.hold(3 * B, held)).toBe('beat');
    expect(t.run.progress).toBe(3);
    // Pressed just before the beat at 10: that beat is hit, and held through it counts nothing more until the next.
    expect(t.at(10 * B - 0.2, { ...held, pressed: true })).toBe('beat');
    expect(t.at(10 * B + 0.1, held)).toBe('none');
    expect(t.at(11 * B + 0.01, held)).toBe('beat');
    // Pressed between beats: a miss, and the next beat is the next to count.
    expect(t.at(12 * B + 0.4, { ...held, pressed: true })).toBe('miss');
    expect(t.at(12 * B + 0.5, held)).toBe('none');
    expect(t.at(13 * B + 0.01, held)).toBe('beat');
    expect(t.at(14 * B + 0.01, { held: true, at: null })).toBe('none'); // off the station, nothing
  });

  test('tap counts presses at the station; a carry needs the pick-up first, at its own spot', () => {
    const t = runOf('farm.plant');
    t.skip(1);
    expect(t.run.stepIndex).toBe(0); // carry 1 store -> bed
    expect(t.go({ pressed: true, at: 'bed1' })).toBe('none'); // nothing to put down
    expect(t.run.carrying).toBe(false);
    expect(t.go({ pressed: true, at: 'trough' })).toBe('none'); // not where it is picked up
    expect(t.go({ pressed: true, at: 'store' })).toBe('beat');
    expect(t.run.carrying).toBe(true);
    expect(t.go({ pressed: true, at: 'store' })).toBe('none'); // already carrying
    expect(t.go({ pressed: true, at: null })).toBe('none'); // on the way: nothing happens
    expect(t.run.carrying).toBe(true);
    expect(t.go({ pressed: true, at: 'bed1' })).toBe('step');
    expect(t.run.carrying).toBe(false);
    expect(t.run.stepIndex).toBe(1); // tap 30
    const taps = TASKS['farm.plant'].steps[1].count;
    for (let i = 0; i < taps - 1; i++) expect(t.go({ pressed: true, at: 'bed1' })).toBe('beat');
    expect(t.go({ pressed: false, at: 'bed1' })).toBe('none');
    expect(t.go({ pressed: true, at: 'bed2' })).toBe('none'); // another bed
    expect(t.run.progress).toBe(taps - 1);
    expect(t.go({ pressed: true, at: 'bed1' })).toBe('step');
    expect(t.run.stepIndex).toBe(2);
  });

  test("the bed is the one the task began at: bed 3's task counts at bed3 and nowhere else", () => {
    const t = runOf('farm.till', { bed: 3 });
    expect(t.at(2 * D.beat, { pressed: true, at: 'bed1' })).toBe('none');
    expect(t.at(3 * D.beat, { pressed: true, at: 'bed3' })).toBe('beat');
  });

  test('the whole task runs to done, once, and then counts nothing more', () => {
    const t = runOf('farm.water');
    t.skip(1);
    const def = TASKS['farm.water'];
    let result = 'none';
    for (const step of def.steps) {
      const n = Math.max(1, Math.round(step.count));
      for (let i = 0; i < n; i++) {
        if (step.gesture === 'carry') {
          t.go({ pressed: true, at: step.from === 'bed' ? 'bed1' : (step.from as StationId) });
          result = t.go({ pressed: true, at: step.at === 'bed' ? 'bed1' : (step.at as StationId) });
        } else result = t.go({ pressed: true, at: step.at === 'bed' ? 'bed1' : (step.at as StationId) });
      }
    }
    expect(result).toBe('done');
    expect(t.run.done).toBe(true);
    expect(t.go({ pressed: true, at: 'bed1' })).toBe('none');
  });
});

describe('the press that starts a task is not its first beat (Review Focus 3)', () => {
  test('presses within TALK.openGrace of the start are ignored, even on the beat', () => {
    const t = runOf('farm.till', { startedAt: 40 });
    // The very frame it started is a beat (the grid begins there), and so is nothing else for 0.8 s.
    expect(t.at(40, { held: true, pressed: true, at: 'bed1' })).toBe('none');
    expect(t.at(40.1, { pressed: true, at: 'bed1' })).toBe('none');
    expect(t.at(40 + CONFIG.TALK.openGrace - 0.01, { pressed: true, at: 'bed1' })).toBe('none');
    expect(t.run.progress).toBe(0);
    // Past the grace a press counts again, on the next beat.
    expect(t.at(40 + D.beat, { pressed: true, at: 'bed1' })).toBe('beat');
    expect(t.run.progress).toBe(1);
  });

  test('a tap or a carry as the first thing is not counted by the start press either', () => {
    const t = new TaskRun(TASKS['farm.plant'], 2, 1, 7);
    expect(t.step({ now: 7, dt: DT, held: false, pressed: true, at: 'store' })).toBe('none');
    expect(t.carrying).toBe(false);
    expect(t.step({ now: 7 + CONFIG.TALK.openGrace + 0.01, dt: DT, held: false, pressed: true, at: 'store' })).toBe('beat');
    expect(t.carrying).toBe(true);
  });
});

describe('every task takes 20 to 85 seconds, and no way is walked three times over', () => {
  /**
   * Every place a task's stations can stand: the first 60 trees to fell, and days 1..40 of seeds 1..3, which bring
   * each of the three resin trees and every repair round (duties.test pins that they do).
   */
  const WHERE: { day: number; seed: number; felled: number }[] = [
    ...Array.from({ length: 60 }, (_, felled) => ({ day: 1, seed: 1, felled })),
    ...[1, 2, 3].flatMap((seed) => Array.from({ length: 40 }, (_, i) => ({ day: i + 1, seed, felled: 0 }))),
  ];

  test('minSeconds lies in 20..85 at scale 1 and 0.75 for all 12 tasks at every bed, and no step carries more than two loads', () => {
    expect(TASK_IDS).toHaveLength(12);
    for (const id of TASK_IDS) for (const s of TASKS[id].steps) if (s.gesture === 'carry') expect(s.count, id).toBeLessThanOrEqual(2);
    const bad: string[] = [];
    for (const id of TASK_IDS) {
      for (const bed of [1, 2, 3, 4]) {
        for (const at of WHERE) {
          const full = minSeconds(TASKS[id], 1, bed, at), sharp = minSeconds(TASKS[id], 0.75, bed, at);
          const where = `${id} bed ${bed} day ${at.day} seed ${at.seed} felled ${at.felled}`;
          if (!(full >= 20 && full <= 85)) bad.push(`${where} scale 1: ${full.toFixed(1)} s`);
          if (!(sharp >= 20 && sharp <= 85)) bad.push(`${where} scale 0.75: ${sharp.toFixed(1)} s`);
        }
      }
    }
    expect(bad.slice(0, 10), `${bad.length} failing`).toEqual([]);
  });

  test('a walk to or from an indoor station is the walk through the door, not through the wall (part 6b)', () => {
    // The herbs, from the bed behind the healer's to her worktable inside: round the house and in at the front.
    const bed = stationSpot('herbBed', 1, 1, 0), table = stationSpot('healerDoor', 1, 1, 0);
    const straight = Math.hypot(bed.x - table.x, bed.z - table.z);
    const herbs = TASKS['heal.herbs'], [pick, carry] = herbs.steps;
    const walked = minSeconds(herbs) - pick.count * (D.hold + D.holdRest);
    expect(walked).toBeGreaterThan((carry.count * 2 * straight) / D.walkFor + 1);
  });

  test('scaled counts never fall below one, and a smaller scale never takes longer', () => {
    for (const id of TASK_IDS) {
      const full = minSeconds(TASKS[id], 1, 1);
      expect(minSeconds(TASKS[id], 0.75, 1)).toBeLessThanOrEqual(full);
      expect(minSeconds(TASKS[id], 0.01, 1)).toBeGreaterThan(0);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------

/** Plays a started task through to its end, the way a patient player would. Returns the last frame's result. */
function play(r: DutyRunner, st: PeopleState, day: number, near: readonly NpcId[], from: number, bedNo = 1): ReturnType<TaskRun['step']> {
  let frame = 0, last: ReturnType<TaskRun['step']> = 'none';
  const station = (s: StationId | 'bed') => (s === 'bed' ? (`bed${bedNo}` as StationId) : s);
  for (; frame < 20000 && r.run; frame++) {
    const run = r.run, def = run.def, step = def.steps[run.stepIndex];
    const f = { now: from + frame * DT, dt: DT, held: false, pressed: false, at: station(step.at) as StationId | null };
    if (step.gesture === 'carry') {
      f.at = station(run.carrying ? step.at : step.from!);
      f.pressed = true;
    } else if (step.gesture === 'tap') f.pressed = true;
    else if (step.gesture === 'hold') f.held = frame % 17 !== 16;
    else f.pressed = Math.abs(frame % Math.round(D.beat / DT)) === 0; // the beat grid begins at the start
    last = r.step(f, st, day, near);
  }
  return last;
}
const START = 100;

describe('the duty runner', () => {
  const stores = (st: PeopleState): Stores => ({ ...st.stores });

  test('start refuses when the needs are short and takes nothing; a started task takes nothing yet', () => {
    const st = fresh();
    const r = new DutyRunner();
    st.stores.seeds = 1;
    expect(r.start(TASKS['farm.plant'], st, START, 1, 1)).toBe('Not enough seeds.');
    expect(r.run).toBeNull();
    st.stores.seeds = 2;
    expect(r.start(TASKS['farm.plant'], st, START, 1, 1)).toBeNull();
    expect(r.run).not.toBeNull();
    expect(st.stores.seeds).toBe(2);
  });

  test('needs are checked at the start: cook.meal with 1 crop does not start and says Not enough crops.', () => {
    const st = fresh();
    const r = new DutyRunner();
    st.stores.crops = 1;
    expect(r.start(TASKS['cook.meal'], st, START, 1, null)).toBe('Not enough crops.');
    expect(r.run).toBeNull();
    expect(st.stores.crops).toBe(1);
    st.stores.crops = 2;
    expect(r.start(TASKS['cook.meal'], st, START, 1, null)).toBeNull();
    expect(st.stores.crops).toBe(2); // nothing is taken until the end
    // A bandage needs herbs and cloth, a repair logs.
    Object.assign(st.stores, { herbs: 0, cloth: 1, logs: 1 });
    expect(r.start(TASKS['heal.bandage'], st, START, 1, null, 'bram')).toBe('Not enough herbs.');
    expect(r.start(TASKS['build.repair'], st, START, 1, null)).toBe('Not enough logs.');
  });

  test("a task's end leaves its mark: a tree down, a patient bandaged with duty trust for Mara and for them", () => {
    const st = fresh();
    const r = new DutyRunner();
    const logs = st.stores.logs;
    expect(r.start(TASKS['wood.fell'], st, START, 1, null)).toBeNull();
    expect(play(r, st, 2, [], START)).toBe('done');
    expect(st.felled).toBe(1);
    expect(st.stores.logs).toBe(logs + 4);
    expect(st.story.flags['task.wood.fell']).toBe(2);

    const { herbs, cloth } = st.stores;
    const mara = st.trust.mara, bram = st.trust.bram, juno = st.trust.juno;
    expect(r.start(TASKS['heal.bandage'], st, START + 500, 1, null, 'bram')).toBeNull();
    expect(play(r, st, 2, [], START + 500)).toBe('done');
    expect(st.stores).toMatchObject({ herbs: herbs - 1, cloth: cloth - 1 });
    expect(st.trust.mara).toBe(mara + CONFIG.TRUST.duty);
    expect(st.trust.bram).toBe(bram + CONFIG.TRUST.duty);
    expect(hasFlag(st, 'duty.mara')).toBe(true);
    // Juno, the old healer, was cut before the test: the clinic is Mara's now.
    expect(st.trust.juno).toBe(juno);
    expect(hasFlag(st, 'duty.juno')).toBe(false);
    // The other tasks change only the stores: a meal cooked is four in the store, the crops it took gone.
    const crops = st.stores.crops, meals = st.stores.meals, felled = st.felled;
    expect(r.start(TASKS['cook.meal'], st, START + 900, 1, null)).toBeNull();
    play(r, st, 2, [], START + 900);
    expect(st.stores).toMatchObject({ crops: crops - 2, meals: meals + 4 });
    expect(st.felled).toBe(felled);
  });

  test('on done it takes the needs and gives the rewards once, and finishes the bed', () => {
    const st = fresh();
    st.beds[0] = { stage: 'tilled', growth: 0, wateredOn: 0 };
    const r = new DutyRunner();
    const seeds = st.stores.seeds;
    expect(r.start(TASKS['farm.plant'], st, START, 1, 1)).toBeNull();
    expect(play(r, st, 2, [], START)).toBe('done');
    expect(r.run).toBeNull();
    expect(st.stores.seeds).toBe(seeds - 2);
    expect(st.beds[0]).toMatchObject({ stage: 'sown', growth: 0 });

    st.beds[3] = { stage: 'ripe', growth: 3, wateredOn: 0 };
    const crops = st.stores.crops;
    expect(r.start(TASKS['farm.harvest'], st, START + 500, 1, 4)).toBeNull();
    play(r, st, 2, [], START + 500, 4);
    expect(st.stores.crops).toBe(crops + 4);
    expect(st.beds[3]).toMatchObject({ stage: 'bare', growth: 0 });
    // Stepping a finished task again gives nothing more.
    const after = stores(st);
    for (let i = 0; i < 5; i++) r.step({ now: START + 900 + i, dt: DT, held: true, pressed: true, at: 'bed4' }, st, 2, []);
    expect(stores(st)).toEqual(after);
  });

  test('abandoning a task consumes nothing and it can start again (Review Focus 4)', () => {
    const st = fresh();
    st.beds[0] = { stage: 'tilled', growth: 0, wateredOn: 0 };
    const r = new DutyRunner();
    const before = stores(st);
    expect(r.start(TASKS['farm.plant'], st, START, 1, 1)).toBeNull();
    // Into step 2: carried the first load across.
    r.step({ now: START + 1, dt: DT, held: false, pressed: true, at: 'store' }, st, 2, []);
    expect(r.step({ now: START + 1.1, dt: DT, held: false, pressed: true, at: 'bed1' }, st, 2, [])).toBe('step');
    expect(r.run!.stepIndex).toBe(1);
    r.abandon();
    expect(r.run).toBeNull();
    expect(stores(st)).toEqual(before);
    expect(st.beds[0].stage).toBe('tilled');
    // Again: whole, taking its needs once and giving once.
    expect(r.start(TASKS['farm.plant'], st, START + 50, 1, 1)).toBeNull();
    expect(r.run!.stepIndex).toBe(0);
    play(r, st, 2, [], START + 50);
    expect(st.stores.seeds).toBe(before.seeds - 2);
    expect(st.beds[0].stage).toBe('sown');
    r.abandon(); // nothing running: harmless
    expect(st.stores.seeds).toBe(before.seeds - 2);
  });

  test('a task is dropped at nightfall and at dawn, consuming nothing; a day-phase event keeps it (Review Focus 4)', () => {
    const phase = (p: 'day' | 'dusk' | 'night' | 'dawn'): ClockEvent => ({ type: 'phase', phase: p, day: 3 });
    const others: ClockEvent[] = [{ type: 'wave', day: 3, wave: 1 }, { type: 'gatesClosing' }, { type: 'gatesOpening' }];
    for (const [e, dropped] of [[phase('night'), true], [phase('dawn'), true], [phase('day'), false], [phase('dusk'), false], ...others.map((o) => [o, false] as const)] as const) {
      const st = fresh();
      const r = new DutyRunner();
      const before = stores(st);
      r.start(TASKS['farm.water'], st, START, 1, 1);
      r.onClock(e);
      expect(r.run === null, JSON.stringify(e)).toBe(dropped);
      expect(stores(st)).toEqual(before);
    }
  });

  test('duty trust lands if the NPC was near at any step: once, with duty.<npc>', () => {
    const near = (st: PeopleState, list: (step: number) => NpcId[]) => {
      const r = new DutyRunner();
      r.start(TASKS['farm.water'], st, START, 1, 1);
      let frame = 0, done = false;
      // Play it, giving `near` per step index.
      for (; frame < 20000 && r.run; frame++) {
        const run = r.run, step = run.def.steps[run.stepIndex];
        const at = (s: StationId | 'bed') => (s === 'bed' ? 'bed1' : s) as StationId;
        const f = { now: START + frame * DT, dt: DT, held: false, pressed: true, at: at(step.gesture === 'carry' && !run.carrying ? step.from! : step.at) };
        if (r.step(f, st, 4, list(run.stepIndex)) === 'done') done = true;
      }
      return r.run === null && done;
    };
    expect(DUTY_WITH[TASKS['farm.water'].duty]).toBe('sol');

    const a = fresh();
    const was = a.trust.sol;
    expect(near(a, (i) => (i === 0 ? ['sol'] : []))).toBe(true);
    expect(a.trust.sol).toBe(was + CONFIG.TRUST.duty);
    expect(hasFlag(a, 'duty.sol')).toBe(true);
    expect(a.story.flags['duty.sol']).toBe(4);

    const b = fresh();
    expect(near(b, () => ['tamsin', 'bram'])).toBe(true); // Bram farmed before the test cut him: no trust from him now
    expect(b.trust.sol).toBe(was);
    expect(hasFlag(b, 'duty.sol')).toBe(false);
    expect(hasFlag(b, 'duty.bram')).toBe(false);

    // Twice in a day, still once.
    expect(near(a, () => ['sol'])).toBe(true);
    expect(a.trust.sol).toBe(was + CONFIG.TRUST.duty);
  });

  test('work nobody in the base does (woodcutting, herding) is done alone: no duty trust, whoever stands near', () => {
    for (const id of ['wood.resin', 'herd.feed'] as const) {
      expect(DUTY_WITH[TASKS[id].duty], id).toBeNull();
      const st = fresh();
      const trust = { ...st.trust };
      const r = new DutyRunner();
      expect(r.start(TASKS[id], st, START, 1, null)).toBeNull();
      expect(play(r, st, 3, ['bram', 'fen', 'sol', 'tamsin'], START)).toBe('done');
      expect(st.trust).toEqual(trust);
      expect(Object.keys(st.story.flags).filter((f) => f.startsWith('duty.'))).toEqual([]);
      expect(r.trust).toEqual([]);
    }
  });
});

describe('a special that needs a duty (ruling P2-R43)', () => {
  /** A talk with `npc` every day from 1 to 20, and a bowl handed over each day: all a chat and a meal can give. */
  const chatsAndBowls = (npc: NpcId): PeopleState => {
    const st = fresh();
    applyTrust(st, npc, 'intro', 1);
    for (let day = 1; day <= 20; day++) {
      applyTrust(st, npc, 'talk', day);
      st.hands = 'meal';
      applyEffects(st, npc, [{ giveMeal: true }], day);
    }
    return st;
  };

  test.each([['tamsin', 'cook.meal']] as const)(
    "%s's: talks and bowls to day 20 unlock nothing, a %s duty away from her neither; one beside her does",
    (npc, task) => {
      const sp = SPECIALS[npc]!;
      expect(sp.on).toBe('duty');
      expect(DUTY_WITH[TASKS[task].duty]).toBe(npc);
      const st = chatsAndBowls(npc);
      expect(trustLevel(st.trust[npc])).toBeGreaterThanOrEqual(sp.level); // at its level long since
      expect(hasFlag(st, `special.${npc}`)).toBe(false);
      const r = new DutyRunner();
      expect(r.start(TASKS[task], st, START, 1, null)).toBeNull();
      expect(play(r, st, 21, [], START)).toBe('done'); // done, but she was never near: no duty with her
      expect(hasFlag(st, `special.${npc}`)).toBe(false);
      expect(r.start(TASKS[task], st, START + 900, 1, null)).toBeNull();
      expect(play(r, st, 22, [npc], START + 900)).toBe('done');
      expect(st.story.flags[`special.${npc}`]).toBe(22);
    },
  );

  test('a duty below her level unlocks nothing, and the duty that brings her to it does', () => {
    const st = fresh();
    st.trust.tamsin = CONFIG.TRUST.levels[0] - CONFIG.TRUST.duty - 1;
    expect(applyTrust(st, 'tamsin', 'duty', 3)?.special).toBeNull();
    expect(applyTrust(st, 'tamsin', 'duty', 4)).toMatchObject({ levelUp: 1, special: 'gossip' });
  });

  test('a special with no event named unlocks on any event that finds trust at its level, as before', () => {
    expect(SPECIALS.ewan!.on).toBeUndefined();
    const st = fresh();
    st.trust.ewan = CONFIG.TRUST.levels[1] - CONFIG.TRUST.talk;
    expect(applyTrust(st, 'ewan', 'talk', 2)).toMatchObject({ levelUp: 2, special: 'sharpTools' });
    st.trust.rook = CONFIG.TRUST.levels[1] + 10;
    st.hands = 'meal';
    expect(applyEffects(st, 'rook', [{ giveMeal: true }], 2).changes[0]).toMatchObject({ npc: 'rook', special: 'ear' });
    for (const def of Object.entries(SPECIALS)) if (def[0] !== 'tamsin' && def[0] !== 'juno') expect(def[1]?.on, def[0]).toBeUndefined();
  });
});

describe('the task table', () => {
  test('each task is worked with the duty it names, and steps name real gestures with counts of at least one', () => {
    const defs: TaskDef[] = Object.values(TASKS);
    for (const def of defs) {
      expect(TASKS[def.id]).toBe(def);
      expect(def.steps.length).toBeGreaterThan(0);
      for (const s of def.steps) {
        expect(['hold', 'tap', 'rhythm', 'carry']).toContain(s.gesture);
        expect(s.count).toBeGreaterThanOrEqual(1);
        expect(s.prompt.length).toBeGreaterThan(0);
        expect(s.verb.length).toBeGreaterThan(0);
        expect(s.gesture === 'carry').toBe(s.from !== undefined);
      }
    }
    expect(TASKS['farm.plant'].needs).toEqual({ seeds: 2 });
    expect(TASKS['farm.harvest'].gives).toEqual({ crops: 4 });
    expect(TASKS['farm.till'].duty).toBe('farmer');
    // What each of the other duties' tasks takes and gives.
    const trade = (id: TaskId) => ({ duty: TASKS[id].duty, needs: TASKS[id].needs, gives: TASKS[id].gives });
    expect(trade('wood.fell')).toEqual({ duty: 'woodcutter', needs: {}, gives: { logs: 4 } });
    expect(trade('wood.resin')).toEqual({ duty: 'woodcutter', needs: {}, gives: { resin: 1 } });
    expect(trade('cook.meal')).toEqual({ duty: 'cook', needs: { crops: 2 }, gives: { meals: 4 } });
    expect(trade('heal.herbs')).toEqual({ duty: 'healer', needs: {}, gives: { herbs: 3 } });
    expect(trade('heal.bandage')).toEqual({ duty: 'healer', needs: { herbs: 1, cloth: 1 }, gives: {} });
    expect(trade('build.repair')).toEqual({ duty: 'builder', needs: { logs: 2 }, gives: {} });
    expect(trade('herd.feed')).toEqual({ duty: 'herder', needs: { crops: 1 }, gives: {} });
    expect(trade('herd.mend')).toEqual({ duty: 'herder', needs: { logs: 1 }, gives: {} });
    // The steps the brief gives each, in order: the gesture and its station (a carry from one to the other).
    const shape = (id: TaskId) => TASKS[id].steps.map((s) => `${s.gesture} ${s.from ? `${s.from}>` : ''}${s.at}`);
    expect(shape('wood.fell')).toEqual(['hold fellTree', 'carry fellTree>woodpile', 'rhythm woodpile']);
    expect(shape('wood.resin')).toEqual(['hold resin', 'carry resin>workbench']);
    // Part 6b: the same four steps, the crops into the pantry and chopped at the chopping table, inside.
    expect(shape('cook.meal')).toEqual(['carry store>pantry', 'tap chopTable', 'carry trough>hearth', 'hold hearth']);
    expect(shape('heal.herbs')).toEqual(['hold herbBed', 'carry herbBed>healerDoor']);
    expect(shape('heal.bandage')).toEqual(['rhythm healerDoor', 'tap healerDoor']);
    expect(shape('build.repair')).toEqual(['carry woodpile>workbench', 'hold workbench', 'carry workbench>repair', 'rhythm repair']);
    expect(shape('herd.feed')).toEqual(['carry store>penFeed', 'tap penFeed']);
    expect(shape('herd.mend')).toEqual(['carry woodpile>penFence', 'hold penFence', 'rhythm penFence']);
  });

  test('every task but the farm\'s starts at a station of its own, which taskAt offers', () => {
    const starts = TASK_IDS.filter((id) => TASKS[id].start !== 'bed').map((id) => TASKS[id].start);
    expect(starts).toHaveLength(8);
    expect(new Set(starts).size).toBe(8);
    const st = fresh();
    for (const id of TASK_IDS) {
      const at = TASKS[id].start;
      if (at === 'bed') expect(id.startsWith('farm.')).toBe(true);
      else expect(taskAt(at, st, 2, true), id).toBe(id);
    }
    // The beds offer what their stage needs; a station that starts nothing offers nothing.
    expect(taskAt('bed1', st, 2, false)).toBe('farm.harvest');
    expect(taskAt('woodpile', st, 2, false)).toBeNull();
    expect(taskAt('store', st, 2, false)).toBeNull();
  });

  test('a bandage only while someone lies hurt; once a day the resin, the repair, the feed and the mend; no tree left, no felling', () => {
    const st = fresh();
    expect(taskAt('healerDoor', st, 2, false)).toBeNull();
    expect(taskAt('healerDoor', st, 2, true)).toBe('heal.bandage');
    for (const id of ['wood.resin', 'build.repair', 'herd.feed', 'herd.mend'] as const) {
      const at = TASKS[id].start as StationId;
      expect(taskAt(at, st, 5, false)).toBe(id);
      setFlag(st, `task.${id}`, 5);
      expect(taskAt(at, st, 5, false), id).toBeNull();
      expect(taskAt(at, st, 6, false), id).toBe(id); // the next day, again
    }
    // Herbs, cooking and felling go on all day.
    for (const id of ['heal.herbs', 'cook.meal', 'wood.fell'] as const) {
      setFlag(st, `task.${id}`, 5);
      expect(taskAt(TASKS[id].start as StationId, st, 5, false)).toBe(id);
    }
    st.felled = FELL_ORDER.length;
    expect(taskAt('fellTree', st, 5, false)).toBeNull();
  });
});

describe('the remembered perks at a task\'s end (stage 5)', () => {
  /** Plays `id` through from fresh stores with `flags` set, and returns the stores' change. */
  const done = (id: TaskId, flags: Record<string, number>): Stores => {
    const st = fresh();
    Object.assign(st.stores, { crops: 10, meals: 0, logs: 0, cloth: 0 });
    for (const [k, v] of Object.entries(flags)) setFlag(st, k, v);
    const before = { ...st.stores };
    const r = new DutyRunner();
    expect(r.start(TASKS[id], st, START, 1, null)).toBeNull();
    expect(play(r, st, 2, [], START)).toBe('done');
    return Object.fromEntries(Object.entries(st.stores).map(([k, v]) => [k, v - before[k as keyof Stores]])) as unknown as Stores;
  };

  test("Tamsin's meal, Bram's logs and Arlo's cloth, each only once they remember", () => {
    expect(done('cook.meal', {}).meals).toBe(4);
    expect(done('cook.meal', { 'm.memtamsin': 1 }).meals).toBe(5);
    expect(done('wood.fell', {}).logs).toBe(4);
    expect(done('wood.fell', { 'm.membram': 1 }).logs).toBe(6);
    expect(done('herd.feed', {}).cloth).toBe(0);
    expect(done('herd.feed', { 'm.memarlo': 1 }).cloth).toBe(1);
    // Someone else's memory gives nothing here.
    expect(done('cook.meal', { 'm.membram': 1 }).meals).toBe(4);
  });
});

describe('a tap step held', () => {
  test('E kept down sows TAPS_HELD times a second, the whole step through, and stops when it is let go', () => {
    const t = runOf('farm.plant');
    t.skip(1);
    t.go({ pressed: true, held: true, at: 'store' });
    t.go();
    t.go({ pressed: true, held: true, at: 'bed1' });
    expect(t.run.stepIndex).toBe(1);
    t.go();
    t.hold(2, { held: true, at: 'bed1' });
    expect(t.run.progress).toBe(2 * TAPS_HELD);
    t.hold(2, { at: 'bed1' });
    expect(t.run.progress).toBe(2 * TAPS_HELD);
    t.hold(2, { held: true, at: 'store' }); // held, but away from the bed
    expect(t.run.progress).toBe(2 * TAPS_HELD);
    t.hold(TASKS['farm.plant'].steps[1].count / TAPS_HELD, { held: true, at: 'bed1' });
    expect(t.run.stepIndex).toBe(2);
  });
});
