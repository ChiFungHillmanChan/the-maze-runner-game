import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { CENTRE_R } from '../../src/game/todoWatch';
import { createWorld } from '../../src/core/world';
import type { Beat, StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { CONFIG } from '../../src/config';
import { cellCenter, edgeCenter } from '../../src/core/grid';
import { GATES_UNTIL, GATE_CLEAR, MEET_AFTER, MEET_EVERY, MEET_OUT, STIR_R, chaseGatesBeat, chaseMeetBeat, nightMeetBeat, northGateBeat, stirBeat } from '../../src/story/beats/loop';
import { PHASE_START, appendEntry, entryAt, newDev } from '../../src/story/devlog';
import { CHASE_NIGHT } from '../../src/story/todos';
import { livePeople, newPeople, setFlag } from '../../src/people/state';
import { learnedFlag } from '../../src/story/huskNames';
import { firstLost } from '../../src/story/lostName';
import { GATE_PAIRS, GATE_TURN, WHEEL_REACH, wheelSpot } from '../../src/story/northGate';

// Beta 15d: the daily loop's beats (story/beats/loop).

describe("the ten things waking, on the centre test's night", () => {
  const at = (beat: ReturnType<typeof stirBeat>, tp: TimePoint, x = 1, z = 1): StoryCue[] => {
    const out: StoryCue[] = [];
    beat.step({ tp, player: { x, z } } as unknown as StoryCtx, [], out);
    return out;
  };
  const before: TimePoint = { day: 3, phase: 'dusk', t: PHASE_START.night - PHASE_START.dusk - 0.5 };
  const after: TimePoint = { day: 3, phase: 'night', t: 0.2 };

  test('21:00 crossed in the base centre: the stir under its centre, once', () => {
    expect(STIR_R).toBe(CENTRE_R);
    const b = stirBeat();
    expect(at(b, before)).toEqual([]);
    expect(at(b, after)).toEqual([{ kind: 'sound', id: 'stir', at: { x: 0, z: 0 } }]);
    expect(at(b, { day: 3, phase: 'night', t: 1 })).toEqual([]);
  });

  test('not out of the centre, not on another night, not over a jump', () => {
    const away = stirBeat();
    at(away, before, 9, 0);
    expect(at(away, after, 9, 0)).toEqual([]);
    const night2 = stirBeat();
    at(night2, { ...before, day: 2 });
    expect(at(night2, { ...after, day: 2 })).toEqual([]);
    const jump = stirBeat();
    at(jump, { day: 3, phase: 'day', t: 100 });
    expect(at(jump, after)).toEqual([]);
  });
});

describe("the gates on the chase's night", () => {
  const W = createWorld(4);
  const gate = edgeCenter(W.base.gateEdges.N);
  const FAR = { x: 0, z: 0 };
  const rig = () => {
    const b = chaseGatesBeat(), dev = newDev();
    const held = (tp: TimePoint, player: { x: number; z: number } = FAR): boolean => {
      const c = { world: W, tp, dt: 0.5, dev, player } as unknown as StoryCtx;
      b.step(c, [], []);
      return b.rules!(c).gatesHeld === true;
    };
    return { dev, held };
  };
  const dusk = (t: number, day = CHASE_NIGHT): TimePoint => ({ day, phase: 'dusk', t });
  const night = (t: number, day = CHASE_NIGHT): TimePoint => ({ day, phase: 'night', t });
  const shut = CONFIG.DUSK - CONFIG.GATE_CLOSE;

  test('held from the moment they would shut until 01:00, on that night only', () => {
    const { held } = rig();
    expect(GATES_UNTIL).toBe(75);
    expect(held(dusk(shut - 0.1))).toBe(false);
    expect(held(dusk(shut))).toBe(true);
    expect(held(night(0))).toBe(true);
    expect(held(night(GATES_UNTIL - 0.1))).toBe(true);
    expect(held(night(GATES_UNTIL))).toBe(false);
    expect(held(night(GATES_UNTIL + 5))).toBe(false);
    for (const day of [1, 3, 7]) expect(rig().held(night(10, day)), `night ${day}`).toBe(false);
  });

  test('let go once they are home, seen or not at all; never while they stand by a gate', () => {
    const { dev, held } = rig();
    expect(held(night(20))).toBe(true);
    appendEntry(dev, entryAt(dev, night(21), 'todo', 'todo.3.a'));
    expect(held(night(21), gate)).toBe(true); // just in through it
    expect(held(night(22), { x: gate.x, z: gate.z + GATE_CLEAR + 0.5 })).toBe(false);
    expect(held(night(23), gate)).toBe(false); // shut stays shut
    const late = rig();
    expect(late.held(night(GATES_UNTIL - 1), gate)).toBe(true);
    expect(late.held(night(GATES_UNTIL + 9), gate)).toBe(true);
    expect(late.held(night(GATES_UNTIL + 10))).toBe(false);
  });
});

describe('the north gate by hand (TODO 2a)', () => {
  const W = createWorld(4);
  const ctx = (tp: TimePoint, dev = newDev(), dt = 0.5): StoryCtx => ({ world: W, tp, dt, dev, player: wheelSpot(W) }) as unknown as StoryCtx;
  const TURN: StoryInput = { kind: 'use', use: 'gateWheel' };
  const run = (b: Beat, c: StoryCtx, inputs: StoryInput[] = []): StoryCue[] => {
    const out: StoryCue[] = [];
    b.step(c, inputs, out);
    return out;
  };
  const day2 = (t: number): TimePoint => ({ day: 2, phase: 'day', t });

  test('the wheel by day only, with its prop all run', () => {
    const b = northGateBeat();
    expect(b.uses!(ctx(day2(10)))).toEqual([expect.objectContaining({ use: 'gateWheel', prompt: 'Turn the gate wheel', verb: 'Turn', reach: WHEEL_REACH })]);
    expect(b.uses!(ctx({ day: 2, phase: 'dusk', t: 5 }))).toEqual([]);
    expect(b.props!(ctx({ day: 2, phase: 'night', t: 5 }))).toEqual([expect.objectContaining({ id: 'wheel' })]);
  });

  test("five times shut and opened on day 2: the line done, once; the hand's pose on the world", () => {
    const b = northGateBeat(), dev = newDev();
    const cues: StoryCue[] = [];
    let t = 10;
    for (let i = 0; i < GATE_PAIRS; i++) {
      for (const _ of [0, 1]) {
        cues.push(...run(b, ctx(day2(t), dev), [TURN]));
        for (let k = 0; k < Math.ceil(GATE_TURN / 0.5); k++) cues.push(...run(b, ctx(day2((t += 0.5)), dev)));
        if (_ === 0) expect(W.base.northHand).toBe(1);
      }
    }
    expect(W.base.northHand).toBe(0);
    expect(cues).toEqual([{ kind: 'log', log: 'todo', subject: 'todo.2.a' }]);
    delete W.base.northHand;
  });

  test('pressed again and again without waiting, every turn still counts: the wheel answers only once the gate stands still', () => {
    // Blind play, 2026-12-27: thirteen turns, some in mid-swing, and the game had counted four.
    const b = northGateBeat(), dev = newDev(), cues: StoryCue[] = [];
    let turns = 0;
    for (let t = 10; t < 60 && cues.length === 0; t += 0.25) {
      const c = ctx(day2(t), dev, 0.25), offered = b.uses!(c).length > 0;
      if (offered) turns++;
      cues.push(...run(b, c, [TURN]));
      if (offered) expect(b.uses!(c), 'swinging').toEqual([]);
    }
    expect(cues).toEqual([{ kind: 'log', log: 'todo', subject: 'todo.2.a' }]);
    expect(turns).toBe(GATE_PAIRS * 2);
    delete W.base.northHand;
  });

  test('not on another day; by night the hand lets go', () => {
    const b = northGateBeat();
    const cues: StoryCue[] = [];
    for (let i = 0; i < GATE_PAIRS * 2; i++) {
      cues.push(...run(b, ctx({ day: 3, phase: 'day', t: 10 + i * 5 }, newDev(), GATE_TURN), [TURN]));
      cues.push(...run(b, ctx({ day: 3, phase: 'day', t: 12 + i * 5 }, newDev(), GATE_TURN)));
    }
    expect(cues).toEqual([]);
    run(b, ctx({ day: 3, phase: 'day', t: 200 }), [TURN]);
    run(b, ctx({ day: 3, phase: 'day', t: 203 }, newDev(), GATE_TURN));
    expect(W.base.northHand).toBe(1);
    run(b, ctx({ day: 3, phase: 'night', t: 1 }, newDev(), GATE_TURN));
    expect(W.base.northHand).toBe(0);
    delete W.base.northHand;
  });
});

describe("the chase's Husk comes to meet you (day 2's night)", () => {
  const W = createWorld(4), OUTSIDE = cellCenter(0);
  const met = (over: { day?: number; t?: number; at?: { x: number; z: number }; chased?: boolean }, secs: number): number => {
    const b = chaseMeetBeat(), out: StoryCue[] = [];
    for (let s = 0; s < secs; s += 0.5) {
      const tp: TimePoint = { day: over.day ?? 2, phase: 'night', t: (over.t ?? 20) + s };
      b.step({ world: W, tp, dt: 0.5, player: over.at ?? OUTSIDE, husks: over.chased ? [{ id: 0, x: 0, z: 0, mode: 'chase' }] : [] } as unknown as StoryCtx, [], out);
    }
    return out.filter((c) => c.kind === 'meet').length;
  };

  test('once you have been out a moment, and again until one gives chase', () => {
    expect(met({}, MEET_AFTER)).toBe(1);
    expect(met({}, MEET_AFTER + MEET_EVERY)).toBe(2);
    expect(met({ chased: true }, 30)).toBe(0);
  });

  test('not in the Yard, before the Husks are up, once the gates have shut, or on another night', () => {
    expect(met({ at: { x: 0, z: 0 } }, 30)).toBe(0);
    expect(met({ t: 0 }, 10)).toBe(0);
    expect(met({ t: GATES_UNTIL }, 30)).toBe(0);
    expect(met({ day: 3 }, 30)).toBe(0);
  });
});

describe('whoever is out by night for nothing meets one too', () => {
  const W = createWorld(4), OUTSIDE = cellCenter(0), first = firstLost(W);
  const met = (over: { day?: number; t?: number; at?: { x: number; z: number }; mode?: string; knows?: boolean }, secs: number): number => {
    const b = nightMeetBeat(), out: StoryCue[] = [], people = livePeople(newPeople());
    if (over.knows) setFlag(people, learnedFlag(first.owner), 3);
    for (let s = 0; s < secs; s += 0.5) {
      const tp: TimePoint = { day: over.day ?? 1, phase: 'night', t: (over.t ?? 20) + s };
      b.step({ world: W, people, tp, dt: 0.5, player: over.at ?? OUTSIDE, husks: over.mode ? [{ id: 0, x: 0, z: 0, mode: over.mode }] : [] } as unknown as StoryCtx, [], out);
    }
    return out.filter((c) => c.kind === 'meet').length;
  };

  test('after a while out, on night 1 as on any other, and no more once one has given chase', () => {
    expect(met({}, MEET_OUT - 1)).toBe(0);
    expect(met({}, MEET_OUT)).toBe(1);
    expect(met({}, MEET_OUT + MEET_EVERY)).toBe(2);
    expect(met({ day: 5 }, MEET_OUT)).toBe(1);
    expect(met({ mode: 'chase' }, 60)).toBe(0);
  });

  test("not in the Yard, nor over the chase's own meeting, the first name's, or with one following you home", () => {
    expect(met({ at: { x: 0, z: 0 } }, 60)).toBe(0);
    expect(met({ day: 2 }, MEET_OUT)).toBe(0);
    expect(met({ day: 2, t: GATES_UNTIL }, MEET_OUT)).toBe(1); // the chase not done: still out there after 01:00
    expect(met({ day: 3, knows: true }, MEET_OUT)).toBe(0);
    expect(met({ day: 3 }, MEET_OUT)).toBe(1);
    expect(met({ mode: 'called' }, 60)).toBe(0);
  });
});
