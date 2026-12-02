import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { cellCenter } from '../../src/core/grid';
import { newRun } from '../../src/core/rules';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { newPeople, setFlag, type PeopleSave } from '../../src/people/state';
import type { Beat, StageCall, StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { newcomersBeat } from '../../src/story/beats/newcomers';
import { mission } from '../../src/story/ids';
import { LIFT_OUT, TRIP_AT, upAt } from '../../src/story/lift';
import { dropFromRoster } from '../../src/people/roster';
import { GREET_UNTIL, NEWCOMERS, NEWCOMER_STEPS, dueDay, foundToast, newcomerOut, type Newcomer } from '../../src/story/newcomers';
import { cellsOut } from '../../src/story/sites';
import { newStory } from '../../src/story/state';

// The newcomers (stage 3, Task 5; the beta's, stage 04 and 07): when each is due, the night they lie out, the dawn and
// the greeting. In the beta only Tove comes, on day 2, up in the lift (stage 07); Arlo is one of the nine cut before the
// test. The gate's way (the night out, the dawn's toast) is kept for a newcomer who comes by a gate: `gated` below.

const tove = NEWCOMERS.find((n) => n.id === 'tove')!;
const arlo = NEWCOMERS.find((n) => n.id === 'arlo')!;
/** Tove as a newcomer who comes by the south gate (the old way, kept in the beat for one with no `lift`). */
const gated: Newcomer = { ...tove, lift: undefined };
/** Seconds into day 2 the lift has Tove up. */
const UP = upAt(TRIP_AT.tove);
const SEED = 1;
const WORLD = createWorld(SEED);

interface Rig {
  ctx: StoryCtx;
  people: PeopleSave;
  beat: Beat;
  step(inputs?: StoryInput[], dt?: number): StoryCue[];
  stage(): readonly StageCall[];
}

/** The newcomer beat alone at `tp`, with `flags` set, the player in the base. */
function rig(tp: TimePoint, flags: Record<string, number> = {}): Rig {
  const people = newPeople();
  for (const [k, v] of Object.entries(flags)) setFlag(people, k, v);
  const ctx = {
    seed: SEED, world: WORLD, tp, dt: 1, people, run: newRun(), story: newStory(),
    walls: wallsAt(WORLD, tp, { coreDoorOpen: false }),
    player: { x: 0, z: 0, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
    poses: [], husks: [], seenBy: () => false, talking: null,
  } as unknown as StoryCtx;
  const beat = newcomersBeat();
  return {
    ctx, people, beat,
    step(inputs = [], dt = 1) {
      ctx.dt = dt;
      const cues: StoryCue[] = [];
      beat.step(ctx, inputs, cues);
      return cues;
    },
    stage: () => beat.stage!(ctx),
  };
}

const toasts = (cues: StoryCue[]) => cues.filter((c) => c.kind === 'toast').map((c) => (c as { text: string }).text);
const endings = (cues: StoryCue[]) => cues.filter((c) => c.kind === 'ending');
const roleOf = (calls: readonly StageCall[], id: string) => calls.find((c) => c.id === id)?.role;

describe('dueDay: by progress or by day, whichever is first', () => {
  test('Tove: day 2, or the morning after the rescue if that is sooner', () => {
    expect(dueDay(tove, {})).toBe(2);
    expect(dueDay(tove, { 'm.rescue': 1 })).toBe(2);
    expect(dueDay(tove, { 'm.rescue': 9 })).toBe(2);
  });

  test("Arlo's data stays (his own day, or the morning after the kill), though the roster never brings him", () => {
    expect(dueDay(arlo, {})).toBe(34);
    expect(dueDay(arlo, { 'm.kill': 25 })).toBe(26);
  });
});

test('foundToast names the finder and the gate', () => {
  expect(foundToast(tove)).toBe('Mara found someone at the south gate at dawn. Go and meet them.');
});

test('newcomerOut: the dusk and night before they are due, until they have come (a gate\'s newcomer); never one in the lift', () => {
  expect(newcomerOut(gated, {}, { day: 1, phase: 'dusk', t: 0 })).toBe(true);
  expect(newcomerOut(gated, {}, { day: 1, phase: 'night', t: 50 })).toBe(true);
  expect(newcomerOut(gated, {}, { day: 1, phase: 'day', t: 100 })).toBe(false);
  expect(newcomerOut(gated, {}, { day: 2, phase: 'dusk', t: 0 })).toBe(false);
  expect(newcomerOut(gated, { 'came.tove': 2 }, { day: 1, phase: 'night', t: 50 })).toBe(false);
  expect(tove.lift).toBe(true);
  expect(newcomerOut(tove, {}, { day: 1, phase: 'night', t: 50 })).toBe(false);
});

describe('the dawn they are found', () => {
  test('Tove comes up in the lift on day 2, at its trip\'s hour, untold (the dawn tells nothing)', () => {
    const r = rig({ day: 1, phase: 'dawn', t: 0 });
    expect(toasts(r.step([{ kind: 'dawn', cycle: 1 }]))).toEqual([]);
    expect(r.people.story.flags['came.tove']).toBeUndefined();
    r.ctx.tp = { day: 2, phase: 'day', t: UP - 1 };
    r.step();
    expect(r.people.story.flags['came.tove']).toBeUndefined();
    r.ctx.tp = { day: 2, phase: 'day', t: UP };
    expect(toasts(r.step())).toEqual([]);
    expect(r.people.story.flags['came.tove']).toBe(2);
  });

  test('a step past her hour (a Continue, a chapter start): she has come, on day 2', () => {
    const r = rig({ day: 4, phase: 'night', t: 10 });
    expect(toasts(r.step())).toEqual([]);
    expect(r.people.story.flags['came.tove']).toBe(2);
  });

  test('Arlo, off the roster, never comes: no flag, no toast, no night out', () => {
    const r = rig({ day: 40, phase: 'day', t: 100 }, { 'm.kill': 25, 'came.tove': 2, 'met.tove': 2 });
    expect(toasts(r.step())).toEqual([]);
    expect(r.people.story.flags['came.arlo']).toBeUndefined();
    const eve = rig({ day: 33, phase: 'night', t: 50 }, { 'came.tove': 2, 'met.tove': 2 });
    eve.step();
    expect(roleOf(eve.stage(), 'arlo')).toBeUndefined();
  });
});

describe('the greeting', () => {
  test('on her first day Tove waits a step off the lift\'s door once it is up, Mara (her finder) beside her; the guide points at her', () => {
    const before = rig({ day: 2, phase: 'day', t: UP - 1 }, { 'came.tove': 2 });
    before.step();
    expect(before.stage()).toEqual([]);
    const r = rig({ day: 2, phase: 'day', t: UP + 1 }, { 'came.tove': 2 });
    r.step();
    const calls = r.stage();
    const her = roleOf(calls, 'tove');
    expect(her).toMatchObject({ kind: 'hold', motion: 'idle' });
    if (her?.kind !== 'hold') return;
    expect(Math.hypot(her.spot.x - LIFT_OUT.x, her.spot.z - LIFT_OUT.z)).toBeLessThan(1.5);
    // Beta 15e: her finder waits with her, a step further from the door, facing as she does.
    const mara = roleOf(calls, 'mara');
    expect(mara).toMatchObject({ kind: 'hold', motion: 'idle' });
    if (mara?.kind !== 'hold') return;
    expect(Math.hypot(mara.spot.x - her.spot.x, mara.spot.z - her.spot.z)).toBeCloseTo(1.2, 6);
    expect(Math.hypot(mara.spot.x - LIFT_OUT.x, mara.spot.z - LIFT_OUT.z)).toBeGreaterThan(Math.hypot(her.spot.x - LIFT_OUT.x, her.spot.z - LIFT_OUT.z));
    expect(mara.spot.yaw).toBe(her.spot.yaw);
    expect(r.beat.hud!(r.ctx).target).toMatchObject({ x: her.spot.x, z: her.spot.z, mission: 'meettove' });
  });

  test('Mara waits with Tove only while she is in the base: not once cut from the roster', () => {
    const r = rig({ day: 2, phase: 'day', t: UP + 1 }, { 'came.tove': 2 });
    dropFromRoster(r.people, 'mara', 1, 'rule');
    r.step();
    expect(roleOf(r.stage(), 'tove')).toBeDefined();
    expect(roleOf(r.stage(), 'mara')).toBeUndefined();
  });

  test('met, or GREET_UNTIL past her hour, nobody is held', () => {
    const met = rig({ day: 2, phase: 'day', t: UP + 1 }, { 'came.tove': 2, 'met.tove': 2 });
    met.step();
    expect(met.stage()).toEqual([]);
    const late = rig({ day: 2, phase: 'day', t: UP + GREET_UNTIL }, { 'came.tove': 2 });
    late.step();
    expect(late.stage()).toEqual([]);
    expect(late.beat.hud!(late.ctx).target).toBeUndefined();
  });

  test('once met, her request is done', () => {
    const r = rig({ day: 2, phase: 'day', t: 100 }, { 'came.tove': 2 });
    r.step();
    expect(r.people.story.flags[mission('meettove')]).toBeUndefined();
    setFlag(r.people, 'met.tove', 2);
    r.step();
    expect(r.people.story.flags[mission('meettove')]).toBe(2);
  });
});

describe('the night before', () => {
  const night = (t = 50): TimePoint => ({ day: 1, phase: 'night', t });
  const cellFor = (r: Rig) => cellsOut(WORLD, r.ctx.walls, 'S', NEWCOMER_STEPS, SEED, 'tove', 1)!;

  test('Tove, who comes in the lift, never lies out and never cries', () => {
    const r = rig(night());
    let cues: StoryCue[] = [];
    for (let i = 0; i < 20; i++) cues = cues.concat(r.step());
    expect(roleOf(r.stage(), 'tove')).toBeUndefined();
    expect(cues.filter((c) => c.kind === 'sound')).toEqual([]);
    expect(cellFor(r)).not.toBeNull(); // the night's cell is still there to be picked, for a gate's newcomer
  });

  describe('no ending at the newcomer (the old ending 17 retired: beta stage 01)', () => {
    const reach = (tp: TimePoint, flags: Record<string, number>, inBase: boolean): StoryCue[] => {
      const r = rig(tp, flags);
      const at = cellCenter(cellsOut(WORLD, r.ctx.walls, 'S', NEWCOMER_STEPS, SEED, 'tove', 1)!);
      Object.assign(r.ctx.player, { x: at.x + 1, z: at.z, inBase });
      return [...r.step(), ...r.step(), ...r.step()];
    };

    test('out of the base and within reach, in the base, by day, once she has come: none', () => {
      expect(endings(reach(night(), {}, false))).toEqual([]);
      expect(endings(reach(night(), {}, true))).toEqual([]);
      expect(endings(reach({ day: 1, phase: 'day', t: 300 }, {}, false))).toEqual([]);
      expect(endings(reach(night(), { 'came.tove': 2 }, false))).toEqual([]);
    });
  });
});
