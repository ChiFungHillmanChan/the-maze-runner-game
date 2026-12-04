import { describe, expect, test } from 'vitest';
import type { NpcId } from '../../src/people/cast';
import { killNpc } from '../../src/people/lives';
import { newPeople, setFlag, type PeopleSave } from '../../src/people/state';
import { activeWarnings, trustLow, warningCards } from '../../src/story/warnings';

/** A people block with `ids` met on day 1, each at `trust`. */
function met(ids: readonly NpcId[], trust: number): PeopleSave {
  const p = newPeople();
  for (const id of ids) {
    setFlag(p, `met.${id}`, 1);
    p.trust[id] = trust;
  }
  return p;
}

const THREE: readonly NpcId[] = ['rook', 'bram', 'kit'];

describe('trustLow', () => {
  test('three met people at 5 each is low', () => {
    expect(trustLow(met(THREE, 5))).toBe(true);
  });

  test('two met people is too few, even at 0', () => {
    expect(trustLow(met(['rook', 'bram'], 0))).toBe(false);
  });

  test('an average of 10 is not under 10', () => {
    const p = met(THREE, 10);
    expect(trustLow(p)).toBe(false);
    p.trust.kit = 9;
    expect(trustLow(p)).toBe(true);
  });

  test('a dead person does not count', () => {
    const p = met(THREE, 5);
    killNpc(p, 'kit', 2);
    expect(trustLow(p)).toBe(false);
  });

  test('nobody met is not low', () => {
    expect(trustLow(newPeople())).toBe(false);
  });
});

describe('activeWarnings', () => {
  test('a night out with nobody met is Rest alone', () => {
    expect(activeWarnings({ outRow: 1, people: newPeople() })).toEqual(['rest']);
  });

  test('no night out and trust fine is none', () => {
    expect(activeWarnings({ outRow: 0, people: newPeople() })).toEqual([]);
  });

  test('both, Rest before Mend', () => {
    expect(activeWarnings({ outRow: 2, people: met(THREE, 5) })).toEqual(['rest', 'mend']);
    expect(activeWarnings({ outRow: 0, people: met(THREE, 5) })).toEqual(['mend']);
  });
});

describe('warningCards', () => {
  test('Rest after one night out', () => {
    expect(warningCards({ outRow: 1, people: newPeople() })).toEqual([
      { id: 'rest', title: 'Rest', what: 'You spent last night outside. Sleep in the shelter tonight.', where: 'The shelter', at: 'shelter' },
    ]);
  });

  test('Rest after two nights out in a row', () => {
    const [rest] = warningCards({ outRow: 2, people: newPeople() });
    expect(rest!.what).toBe('Two nights outside in a row. Sleep in the shelter tonight.');
  });

  test('Rest after many nights out still reads', () => {
    expect(warningCards({ outRow: 3, people: newPeople() })[0]!.what).toBe('Three nights outside in a row. Sleep in the shelter tonight.');
    expect(warningCards({ outRow: 40, people: newPeople() })[0]!.what).toBe('40 nights outside in a row. Sleep in the shelter tonight.');
  });

  test('Mend fences', () => {
    expect(warningCards({ outRow: 0, people: met(THREE, 5) })).toEqual([
      { id: 'mend', title: 'Mend fences', what: 'Work beside people, bring them meals, help them remember.', where: 'The base', at: null },
    ]);
  });

  test('no warning text says runner, cage or keeper', () => {
    for (const c of warningCards({ outRow: 2, people: met(THREE, 5) })) {
      expect(`${c.title} ${c.what} ${c.where}`).not.toMatch(/runner|cage|keeper/i);
    }
  });
});
