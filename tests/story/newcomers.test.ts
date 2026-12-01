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
import { GREET_UNTIL, NEWCOMERS, NEWCOMER_STEPS, dueDay, foundToast, newcomerOut } from '../../src/story/newcomers';
import { cellsOut, gateLines, insideGate } from '../../src/story/sites';
import { newStory } from '../../src/story/state';

// The newcomers (stage 3, Task 5; the beta's, stage 04): when each is due, the night they lie out, the dawn and the
// greeting. In the beta only Tove comes, on day 2, found by Mara; Arlo is one of the nine cut before the test.

const tove = NEWCOMERS.find((n) => n.id === 'tove')!;
const arlo = NEWCOMERS.find((n) => n.id === 'arlo')!;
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

test('newcomerOut: the dusk and night before they are due, until they have come', () => {
  expect(newcomerOut(tove, {}, { day: 1, phase: 'dusk', t: 0 })).toBe(true);
  expect(newcomerOut(tove, {}, { day: 1, phase: 'night', t: 50 })).toBe(true);
  expect(newcomerOut(tove, {}, { day: 1, phase: 'day', t: 100 })).toBe(false);
  expect(newcomerOut(tove, {}, { day: 2, phase: 'dusk', t: 0 })).toBe(false);
  expect(newcomerOut(tove, { 'came.tove': 2 }, { day: 1, phase: 'night', t: 50 })).toBe(false);
});

describe('the dawn they are found', () => {
  test('the dawn of cycle 1 brings Tove on day 2, told once', () => {
    const r = rig({ day: 1, phase: 'dawn', t: 0 });
    const first = r.step([{ kind: 'dawn', cycle: 1 }]);
    expect(r.people.story.flags['came.tove']).toBe(2);
    expect(toasts(first)).toEqual([foundToast(tove)]);
    r.ctx.tp = { day: 2, phase: 'dawn', t: 0 };
    expect(toasts(r.step([{ kind: 'dawn', cycle: 2 }]))).toEqual([]);
    expect(r.people.story.flags['came.tove']).toBe(2);
  });

  test('a step on day 2 before any dawn (a Continue): she comes as the day begins, told then, once, and waits at her gate', () => {
    const r = rig({ day: 2, phase: 'day', t: 0 });
    expect(toasts(r.step())).toEqual([foundToast(tove)]);
    expect(r.people.story.flags['came.tove']).toBe(2);
    expect(roleOf(r.stage(), 'tove')).toMatchObject({ kind: 'hold', motion: 'idle' });
    expect(toasts(r.step())).toEqual([]);
  });

  test('a newcomer who comes by the catch-up past the wait at the gate is untold: nobody stands there to be met (E2E-2)', () => {
    const r = rig({ day: 2, phase: 'day', t: GREET_UNTIL });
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
  const south = gateLines().find((g) => g.gate === 'S')!;

  test('on her first day Tove waits inside the south gate, with Mara 1.2 m to her side', () => {
    const r = rig({ day: 2, phase: 'day', t: 100 }, { 'came.tove': 2 });
    r.step();
    const calls = r.stage();
    const at = insideGate(south, 3);
    const her = roleOf(calls, 'tove'), mara = roleOf(calls, 'mara');
    expect(her).toEqual({ kind: 'hold', spot: at, motion: 'idle' });
    expect(mara?.kind).toBe('hold');
    if (mara?.kind !== 'hold') return;
    expect(mara.motion).toBe('idle');
    expect(Math.hypot(mara.spot.x - at.x, mara.spot.z - at.z)).toBeCloseTo(1.2);
    // Side by side: as far in from the gate as she is.
    expect((mara.spot.x - at.x) * south.out.x + (mara.spot.z - at.z) * south.out.z).toBeCloseTo(0);
    const target = r.beat.hud!(r.ctx).target;
    expect(target).toMatchObject({ x: at.x, z: at.z, mission: 'meettove' });
  });

  test('met, or past GREET_UNTIL, nobody is held', () => {
    const met = rig({ day: 2, phase: 'day', t: 100 }, { 'came.tove': 2, 'met.tove': 2 });
    met.step();
    expect(met.stage()).toEqual([]);
    const late = rig({ day: 2, phase: 'day', t: GREET_UNTIL }, { 'came.tove': 2 });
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

  test('Tove lies at the night\'s cell, and cries twice in 20 s', () => {
    const r = rig(night());
    const cell = cellFor(r);
    expect(cell).not.toBeNull();
    const at = cellCenter(cell);
    let cries: StoryCue[] = [];
    for (let i = 0; i < 20; i++) cries = cries.concat(r.step().filter((c) => c.kind === 'sound'));
    expect(roleOf(r.stage(), 'tove')).toEqual({ kind: 'hold', spot: { x: at.x, z: at.z, yaw: 0 }, motion: 'lie' });
    expect(cries).toEqual([
      { kind: 'sound', id: 'cry', at: { x: at.x, z: at.z } },
      { kind: 'sound', id: 'cry', at: { x: at.x, z: at.z } },
    ]);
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
