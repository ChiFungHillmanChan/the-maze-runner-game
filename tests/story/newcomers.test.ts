import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { cellCenter } from '../../src/core/grid';
import { newRun } from '../../src/core/rules';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { newPeople, setFlag, type PeopleSave } from '../../src/people/state';
import type { Beat, StageCall, StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { newcomersBeat } from '../../src/story/beats/newcomers';
import { mission, type MissionId } from '../../src/story/ids';
import { completeMission, missionStatus, openMissions, type Flags } from '../../src/story/missions';
import {
  GREET_UNTIL, NEWCOMERS, NEWCOMER_STEPS, dueDay, foundToast, newcomerOut, type Newcomer,
} from '../../src/story/newcomers';
import { cellsOut, gateLines, insideGate } from '../../src/story/sites';
import { newStory } from '../../src/story/state';

// The newcomers (stage 3, Task 5): when each is due, the night they lie out, ending 17, the dawn and the greeting.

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
  test('Tove: her own day, or the morning after the rescue', () => {
    expect(dueDay(tove, {})).toBe(18);
    expect(dueDay(tove, { 'm.rescue': 9 })).toBe(10);
    expect(dueDay(tove, { 'm.rescue': 30 })).toBe(18);
  });

  test('Arlo: his own day, or the morning after the kill', () => {
    expect(dueDay(arlo, {})).toBe(34);
    expect(dueDay(arlo, { 'm.kill': 25 })).toBe(26);
    expect(dueDay(arlo, { 'm.kill': 40 })).toBe(34);
  });
});

test('foundToast names the finder and the gate', () => {
  expect(foundToast(tove)).toBe('Cass found someone at the south gate at dawn. Go and meet them.');
  expect(foundToast(arlo)).toBe('Oren found someone at the west gate at dawn. Go and meet them.');
});

test('newcomerOut: the dusk and night before they are due, until they have come', () => {
  const f = { 'm.rescue': 9 }; // due 10
  expect(newcomerOut(tove, f, { day: 9, phase: 'dusk', t: 0 })).toBe(true);
  expect(newcomerOut(tove, f, { day: 9, phase: 'night', t: 50 })).toBe(true);
  expect(newcomerOut(tove, f, { day: 9, phase: 'day', t: 100 })).toBe(false);
  expect(newcomerOut(tove, f, { day: 10, phase: 'dusk', t: 0 })).toBe(false);
  expect(newcomerOut(tove, { ...f, 'came.tove': 10 }, { day: 9, phase: 'night', t: 50 })).toBe(false);
});

describe('the dawn they are found', () => {
  test('a dawn of cycle 9 after the rescue on 9 brings Tove on day 10, told once', () => {
    const r = rig({ day: 9, phase: 'dawn', t: 0 }, { 'm.rescue': 9 });
    const first = r.step([{ kind: 'dawn', cycle: 9 }]);
    expect(r.people.story.flags['came.tove']).toBe(10);
    expect(toasts(first)).toEqual([foundToast(tove)]);
    r.ctx.tp = { day: 10, phase: 'dawn', t: 0 };
    expect(toasts(r.step([{ kind: 'dawn', cycle: 10 }]))).toEqual([]);
    expect(r.people.story.flags['came.tove']).toBe(10);
  });

  // E2E-2: Ivo walked in as the gates opened, after that dawn had its word. Spec 5.2: "a wayfinder finds them at a gate
  // at dawn, and you are the one who greets them".
  test('a rescue done in the dawn, after the dawn had its word: Tove comes as the day begins, told then, once (E2E-2)', () => {
    const r = rig({ day: 9, phase: 'dawn', t: 5 }, { 'm.rescue': 9 });
    expect(toasts(r.step())).toEqual([]); // the day she is due has not begun
    expect(r.people.story.flags['came.tove']).toBeUndefined();
    r.ctx.tp = { day: 10, phase: 'day', t: 0 };
    expect(toasts(r.step())).toEqual([foundToast(tove)]);
    expect(r.people.story.flags['came.tove']).toBe(10);
    expect(roleOf(r.stage(), 'tove')).toMatchObject({ kind: 'hold', motion: 'idle' }); // and she waits inside her gate
    expect(toasts(r.step())).toEqual([]);
  });

  test('the same for Arlo, the root wall burned in the dawn (E2E-2)', () => {
    const r = rig({ day: 26, phase: 'day', t: 0 }, { 'm.kill': 25, 'came.tove': 18, 'met.tove': 18 });
    expect(toasts(r.step())).toEqual([foundToast(arlo)]);
    expect(r.people.story.flags['came.arlo']).toBe(26);
  });

  test('a newcomer who comes by the catch-up past the wait at the gate is untold: nobody stands there to be met (E2E-2)', () => {
    const r = rig({ day: 10, phase: 'day', t: GREET_UNTIL }, { 'm.rescue': 9 });
    expect(toasts(r.step())).toEqual([]);
    expect(r.people.story.flags['came.tove']).toBe(10);
  });

  test('the catch-up (Review Focus 1): a step on day 25 with no rescue brings Tove on her own day, untold', () => {
    const r = rig({ day: 25, phase: 'day', t: 100 });
    const cues = r.step();
    expect(r.people.story.flags['came.tove']).toBe(18);
    expect(r.people.story.flags['came.arlo']).toBeUndefined();
    expect(toasts(cues)).toEqual([]);
  });
});

describe('the greeting', () => {
  const south = gateLines().find((g) => g.gate === 'S')!;

  test('on her first day Tove waits inside the south gate, with Cass 1.2 m to her side', () => {
    const r = rig({ day: 10, phase: 'day', t: 100 }, { 'm.rescue': 9, 'came.tove': 10 });
    r.step();
    const calls = r.stage();
    const at = insideGate(south, 3);
    const her = roleOf(calls, 'tove'), cass = roleOf(calls, 'cass');
    expect(her).toEqual({ kind: 'hold', spot: at, motion: 'idle' });
    expect(cass?.kind).toBe('hold');
    if (cass?.kind !== 'hold') return;
    expect(cass.motion).toBe('idle');
    expect(Math.hypot(cass.spot.x - at.x, cass.spot.z - at.z)).toBeCloseTo(1.2);
    // Side by side: as far in from the gate as she is.
    expect((cass.spot.x - at.x) * south.out.x + (cass.spot.z - at.z) * south.out.z).toBeCloseTo(0);
    const target = r.beat.hud!(r.ctx).target;
    expect(target).toMatchObject({ x: at.x, z: at.z, mission: 'meettove' });
  });

  test('met, or past GREET_UNTIL, nobody is held', () => {
    const met = rig({ day: 10, phase: 'day', t: 100 }, { 'm.rescue': 9, 'came.tove': 10, 'met.tove': 10 });
    met.step();
    expect(met.stage()).toEqual([]);
    const late = rig({ day: 10, phase: 'day', t: GREET_UNTIL }, { 'm.rescue': 9, 'came.tove': 10 });
    late.step();
    expect(late.stage()).toEqual([]);
    expect(late.beat.hud!(late.ctx).target).toBeUndefined();
  });

  test('once met, her request is done', () => {
    const r = rig({ day: 10, phase: 'day', t: 100 }, { 'm.rescue': 9, 'came.tove': 10 });
    r.step();
    expect(r.people.story.flags[mission('meettove')]).toBeUndefined();
    setFlag(r.people, 'met.tove', 10);
    r.step();
    expect(r.people.story.flags[mission('meettove')]).toBe(10);
  });
});

describe('the night before', () => {
  const night = (t = 50): TimePoint => ({ day: 9, phase: 'night', t });
  const cellFor = (r: Rig) => cellsOut(WORLD, r.ctx.walls, 'S', NEWCOMER_STEPS, SEED, 'tove', 9)!;

  test('Tove lies at the night\'s cell, and cries twice in 20 s', () => {
    const r = rig(night(), { 'm.rescue': 9 });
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

  describe('ending 17 (Review Focus 4)', () => {
    const reach = (tp: TimePoint, flags: Record<string, number>, inBase: boolean): StoryCue[] => {
      const r = rig(tp, flags);
      const at = cellCenter(cellsOut(WORLD, r.ctx.walls, 'S', NEWCOMER_STEPS, SEED, 'tove', 9)!);
      Object.assign(r.ctx.player, { x: at.x + 1, z: at.z, inBase });
      return [...r.step(), ...r.step(), ...r.step()];
    };

    test('out of the base and within reach: exactly one ending 17 that night', () => {
      // Its movie's site (stage 10): the newcomer's cell's centre, facing the player (1 m east of it), and the newcomer as the crowd.
      const at = cellCenter(cellsOut(WORLD, rig(night(), { 'm.rescue': 9 }).ctx.walls, 'S', NEWCOMER_STEPS, SEED, 'tove', 9)!);
      expect(endings(reach(night(), { 'm.rescue': 9 }, false))).toEqual([
        { kind: 'ending', n: 17, site: { site: { x: at.x, z: at.z, yaw: Math.PI / 2 }, crowd: ['tove'] } },
      ]);
    });

    test('in the base at the same spot: none', () => {
      expect(endings(reach(night(), { 'm.rescue': 9 }, true))).toEqual([]);
    });

    test('in the day phase: none', () => {
      expect(endings(reach({ day: 9, phase: 'day', t: 300 }, { 'm.rescue': 9 }, false))).toEqual([]);
    });

    test('once she has come: none', () => {
      expect(endings(reach(night(), { 'm.rescue': 9, 'came.tove': 10 }, false))).toEqual([]);
    });
  });
});

describe('the walk (Review Focus 3): both are in before the council opens', () => {
  /** Every open mission done as it opens, but the rescue and the kill on their days; each newcomer comes on their day. */
  function walk(rescueOn: number, killOn: number): { flags: Flags; council: number } {
    const st = newPeople();
    const flags = st.story.flags;
    const hold: Partial<Record<MissionId, number>> = { rescue: rescueOn, kill: killOn };
    let council = -1;
    for (let day = 1; day <= 60 && council < 0; day++) {
      for (const n of NEWCOMERS) if (dueDay(n, flags) <= day && flags[`came.${n.id}`] === undefined) setFlag(st, `came.${n.id}`, day);
      if (missionStatus('council', flags, day) === 'open') council = day;
      for (let open = openMissions(flags, day); ; open = openMissions(flags, day)) {
        const ready = open.filter((id) => (hold[id] ?? 0) <= day);
        if (ready.length === 0) break;
        for (const id of ready) completeMission(st, id, day, id === 'rescue' ? 'home' : id === 'whisper' ? 'trust' : undefined);
      }
    }
    return { flags, council };
  }

  const came = (flags: Flags, n: Newcomer) => flags[`came.${n.id}`];

  test('fast: the rescue on 9 and the kill on 22 bring Tove on 10 and Arlo on 23, by the council\'s morning', () => {
    const { flags, council } = walk(9, 22);
    expect(dueDay(tove, flags)).toBe(10);
    expect(dueDay(arlo, flags)).toBe(23);
    expect(council).toBeGreaterThan(0);
    expect(came(flags, tove)).toBeLessThanOrEqual(council);
    expect(came(flags, arlo)).toBeLessThanOrEqual(council);
  });

  test('slow: the rescue on 25 and the kill on 40 leave them to their own days, 18 and 34', () => {
    const { flags, council } = walk(25, 40);
    expect(dueDay(tove, flags)).toBe(18);
    expect(dueDay(arlo, flags)).toBe(34);
    expect(came(flags, tove)).toBe(18);
    expect(came(flags, arlo)).toBe(34);
    expect(came(flags, arlo)).toBeLessThanOrEqual(council);
  });
});
