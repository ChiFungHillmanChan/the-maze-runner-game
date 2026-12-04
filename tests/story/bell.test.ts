import { expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { dropFromRoster } from '../../src/people/roster';
import { livePeople, newPeople } from '../../src/people/state';
import type { StoryCtx, StoryCue } from '../../src/story/beat';
import { bellBeat } from '../../src/story/beats/bell';

// Beta stage 04 (cast), task 6: Kit calls the bell at 18:00 (S9 kit.bell).

test('Kit calls "Bell!" as a step crosses 18:00, once; not over a jump, nor once Kit is cut', () => {
  const people = livePeople(newPeople());
  const beat = bellBeat();
  const at = (tp: TimePoint): StoryCue[] => {
    const out: StoryCue[] = [];
    beat.step({ tp, people } as unknown as StoryCtx, [], out);
    return out;
  };
  expect(at({ day: 2, phase: 'day', t: 599 })).toEqual([]);
  expect(at({ day: 2, phase: 'dusk', t: 0.5 })).toEqual([{ kind: 'say', who: 'kit', text: 'Bell!' }]);
  expect(at({ day: 2, phase: 'dusk', t: 1 })).toEqual([]);
  expect(at({ day: 3, phase: 'day', t: 300 })).toEqual([]);
  expect(at({ day: 3, phase: 'dusk', t: 10 })).toEqual([]); // a sleep's jump over it
  dropFromRoster(people, 'kit', 3, 'rule', 1);
  at({ day: 4, phase: 'day', t: 599 });
  expect(at({ day: 4, phase: 'dusk', t: 0.5 })).toEqual([]);
});
