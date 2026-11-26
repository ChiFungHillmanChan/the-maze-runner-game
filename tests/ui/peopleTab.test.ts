import { expect, test } from 'vitest';
import { CAST } from '../../src/people/cast';
import { SPECIALS, TRUST_WORDS, livePeople, newPeople, setFlag } from '../../src/people/state';
import { peopleRows } from '../../src/ui/peopleTab';

// The journal's People tab: who the newcomer has met, what they do, and how far they trust the newcomer.

test('lists only the people met, present, in cast order, with their trust word and special', () => {
  const st = livePeople(newPeople());
  expect(peopleRows(st, 5)).toEqual([]);
  // Met out of cast order: the rows still follow CAST.
  setFlag(st, 'met.fen', 2);
  setFlag(st, 'met.bram', 3);
  st.trust.bram = 52;
  const rows = peopleRows(st, 5);
  expect(rows.map((r) => r.id)).toEqual(['bram', 'fen']);
  expect(rows[0]).toEqual({ id: 'bram', name: 'Bram', duty: 'Farmer and woodcutter', trust: 'Trusts you', bar: 3, special: null });
  expect(rows[1]).toEqual({ id: 'fen', name: 'Fen', duty: 'Herder', trust: TRUST_WORDS[0], bar: 0, special: null });

  // An arrival is listed only from the day she comes up, even with her flag set (a hand-edited save).
  setFlag(st, 'met.tove', 17);
  expect(peopleRows(st, 17).map((r) => r.id)).toEqual(['bram', 'fen']);
  expect(peopleRows(st, 18).map((r) => r.id)).toEqual(['bram', 'fen', 'tove']);

  // A special reached shows its label; one not reached, or a person without one, shows none.
  setFlag(st, 'met.ewan', 4);
  setFlag(st, 'met.sol', 4);
  expect(peopleRows(st, 5).find((r) => r.id === 'ewan')!.special).toBeNull();
  setFlag(st, 'special.ewan', 5);
  expect(peopleRows(st, 5).find((r) => r.id === 'ewan')!.special).toBe(SPECIALS.ewan!.label);
  expect(peopleRows(st, 5).find((r) => r.id === 'sol')!.special).toBeNull();
  expect(peopleRows(st, 5).map((r) => r.id)).toEqual(['bram', 'ewan', 'fen', 'sol']);

  // The bar is trust in fifths, 0 to 5; each level reads as its word.
  st.trust.bram = 100;
  st.trust.fen = 75;
  st.trust.ewan = 24;
  const by = (id: string) => peopleRows(st, 5).find((r) => r.id === id)!;
  expect([by('bram').bar, by('bram').trust]).toEqual([5, 'Close']);
  expect([by('fen').bar, by('fen').trust]).toEqual([4, 'Close']);
  expect([by('ewan').bar, by('ewan').trust]).toEqual([1, 'Wary']);
  for (const d of CAST) setFlag(st, `met.${d.id}`, 1);
  expect(peopleRows(st, 40).map((r) => r.id)).toEqual(CAST.map((d) => d.id));
});
