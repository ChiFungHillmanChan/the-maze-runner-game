import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { CENTRE_R } from '../../src/game/todoWatch';
import type { StoryCtx, StoryCue } from '../../src/story/beat';
import { STIR_R, stirBeat } from '../../src/story/beats/loop';
import { PHASE_START } from '../../src/story/devlog';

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
