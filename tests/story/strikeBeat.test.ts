import { describe, expect, test } from 'vitest';
import { tpAt } from '../../src/core/hours';
import { placeSpot } from '../../src/people/places';
import { ROSTER_START } from '../../src/people/roster';
import { newPeople, setFlag } from '../../src/people/state';
import type { StoryCtx } from '../../src/story/beat';
import { strikeBeat } from '../../src/story/beats/strike';
import { strikeFlag } from '../../src/story/castLines';

// The Strike's stand (beta stage 12): those told today at the fire from dusk, in their ring seats, when enough were told.

describe('the Strike beat', () => {
  const ctx = (told: number, day: number, hhmm: string) => {
    const people = newPeople();
    ROSTER_START.slice(0, told).forEach((id) => setFlag(people, strikeFlag(id), 3));
    return { people, tp: tpAt(day, hhmm) } as unknown as StoryCtx;
  };
  const stage = (c: StoryCtx) => strikeBeat().stage!(c);

  test('eight told: from dusk and all night, each in the seat the scene gives them, still', () => {
    for (const hh of ['18:00', '20:59', '21:00', '02:00']) {
      const calls = stage(ctx(8, 3, hh));
      expect(calls.map((s) => s.id), hh).toEqual(ROSTER_START.slice(0, 8));
      expect(calls[2]!.role).toEqual({ kind: 'hold', spot: placeSpot('campfire', 4), motion: 'idle' });
    }
  });

  test('not by day, not another day, not with seven', () => {
    expect(stage(ctx(8, 3, '17:59'))).toEqual([]);
    expect(stage(ctx(8, 4, '21:00'))).toEqual([]);
    expect(stage(ctx(7, 3, '21:00'))).toEqual([]);
  });
});
