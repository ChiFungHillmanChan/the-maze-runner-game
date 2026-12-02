import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { CENTRE_R } from '../../src/game/todoWatch';
import { createWorld } from '../../src/core/world';
import type { Beat, StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { STIR_R, northGateBeat, stirBeat } from '../../src/story/beats/loop';
import { PHASE_START, newDev } from '../../src/story/devlog';
import { GATE_PAIRS, GATE_TURN, WHEEL_REACH, wheelSpot } from '../../src/story/northGate';

// Beta 15d: the daily loop's beats (story/beats/loop).

describe("night 2's ten things waking", () => {
  const at = (beat: ReturnType<typeof stirBeat>, tp: TimePoint, x = 1, z = 1): StoryCue[] => {
    const out: StoryCue[] = [];
    beat.step({ tp, player: { x, z } } as unknown as StoryCtx, [], out);
    return out;
  };
  const before: TimePoint = { day: 2, phase: 'dusk', t: PHASE_START.night - PHASE_START.dusk - 0.5 };
  const after: TimePoint = { day: 2, phase: 'night', t: 0.2 };

  test('21:00 crossed in the base centre: the stir under its centre, once', () => {
    expect(STIR_R).toBe(CENTRE_R);
    const b = stirBeat();
    expect(at(b, before)).toEqual([]);
    expect(at(b, after)).toEqual([{ kind: 'sound', id: 'stir', at: { x: 0, z: 0 } }]);
    expect(at(b, { day: 2, phase: 'night', t: 1 })).toEqual([]);
  });

  test('not out of the centre, not on another night, not over a jump', () => {
    const away = stirBeat();
    at(away, before, 9, 0);
    expect(at(away, after, 9, 0)).toEqual([]);
    const night3 = stirBeat();
    at(night3, { ...before, day: 3 });
    expect(at(night3, { ...after, day: 3 })).toEqual([]);
    const jump = stirBeat();
    at(jump, { day: 2, phase: 'day', t: 100 });
    expect(at(jump, after)).toEqual([]);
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
