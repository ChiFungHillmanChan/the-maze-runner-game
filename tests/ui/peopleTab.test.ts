import { expect, test } from 'vitest';
import { CAST } from '../../src/people/cast';
import { ALL_OWNERS, HUSK_HOLDS } from '../../src/people/husks';
import { cameFlag } from '../../src/people/lives';
import { SPECIALS, TRUST_WORDS, livePeople, newPeople, setFlag } from '../../src/people/state';
import { heldLine, peopleCards, peopleRows, personInitial } from '../../src/ui/peopleTab';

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
  expect(rows[0]).toEqual({ id: 'bram', name: 'Bram', duty: 'Woodcutter', trust: 'Trusts you', bar: 3, special: null, remembered: null });
  expect(rows[1]).toEqual({ id: 'fen', name: 'Fen', duty: 'Herder', trust: TRUST_WORDS[0], bar: 0, special: null, remembered: null });

  // A newcomer is listed only from the day she came (came.<id>), even with her met flag set (a hand-edited save).
  setFlag(st, 'met.tove', 12);
  expect(peopleRows(st, 12).map((r) => r.id)).toEqual(['bram', 'fen']);
  expect(peopleRows(st, 40).map((r) => r.id)).toEqual(['bram', 'fen']);
  setFlag(st, cameFlag('tove'), 12);
  expect(peopleRows(st, 11).map((r) => r.id)).toEqual(['bram', 'fen']);
  expect(peopleRows(st, 12).map((r) => r.id)).toEqual(['bram', 'fen', 'tove']);

  // A special reached shows its label; one not reached, or a person without one, shows none.
  setFlag(st, 'met.ewan', 4);
  setFlag(st, 'met.sol', 4);
  expect(peopleRows(st, 5).find((r) => r.id === 'ewan')!.special).toBeNull();
  setFlag(st, 'special.ewan', 5);
  expect(peopleRows(st, 5).find((r) => r.id === 'ewan')!.special).toBe(SPECIALS.ewan!.label);
  expect(peopleRows(st, 5).find((r) => r.id === 'sol')!.special).toBeNull();
  expect(peopleRows(st, 5).map((r) => r.id)).toEqual(['bram', 'ewan', 'fen', 'sol']);

  // The ten's cards say the jobs the beta gives them (beta spec §7.8), and none names anyone.
  for (const id of ['mara', 'sol', 'lio', 'dace', 'hollis', 'tove'] as const) setFlag(st, `met.${id}`, 4);
  setFlag(st, cameFlag('tove'), 2);
  const jobs = Object.fromEntries(peopleRows(st, 5).map((r) => [r.id, r.duty]));
  expect(jobs).toMatchObject({
    mara: 'Healer', sol: 'Farmer', lio: 'Driver', dace: 'Listener', hollis: 'Builder and mender', tove: 'Undecided',
  });
  for (const r of peopleRows(st, 5)) for (const d of CAST) expect(r.duty, r.id).not.toContain(d.name);

  // The bar is trust in fifths, 0 to 5; each level reads as its word.
  st.trust.bram = 100;
  st.trust.fen = 75;
  st.trust.ewan = 24;
  const by = (id: string) => peopleRows(st, 5).find((r) => r.id === id)!;
  expect([by('bram').bar, by('bram').trust]).toEqual([5, 'Close']);
  expect([by('fen').bar, by('fen').trust]).toEqual([4, 'Close']);
  expect([by('ewan').bar, by('ewan').trust]).toEqual([1, 'Wary']);
  for (const d of CAST) setFlag(st, `met.${d.id}`, 1);
  setFlag(st, cameFlag('arlo'), 34);
  expect(peopleRows(st, 40).map((r) => r.id)).toEqual(CAST.map((d) => d.id));
});

test('a person who remembers shows what came back, on the row and the card (stage 5)', () => {
  const st = livePeople(newPeople());
  setFlag(st, 'met.tamsin', 1);
  setFlag(st, 'met.bram', 1);
  expect(peopleRows(st, 5).map((r) => r.remembered)).toEqual([null, null]);
  setFlag(st, 'm.memtamsin', 4);
  const rows = peopleRows(st, 5);
  expect(rows.find((r) => r.id === 'tamsin')!.remembered).toBe('Every pot makes one more meal.');
  expect(rows.find((r) => r.id === 'bram')!.remembered).toBeNull();
  interface El { className: string; textContent: string; kids: El[] }
  const doc = {
    createElement: () => {
      const e: El = { className: '', textContent: '', kids: [] };
      return Object.assign(e, {
        setAttribute: () => {},
        appendChild: (c: El) => (e.kids.push(c), c),
        append: (...cs: El[]) => void e.kids.push(...cs),
      });
    },
  } as unknown as Document;
  const cards = peopleCards(doc, rows) as unknown as El[];
  const memory = (c: El) => c.kids.filter((k) => k.className.split(' ').includes('journal-person-memory'));
  const tamsin = cards[rows.findIndex((r) => r.id === 'tamsin')];
  expect(memory(tamsin).map((k) => [k.className, k.textContent])).toEqual([
    ['journal-person-special journal-person-memory', 'Every pot makes one more meal.'],
  ]);
  expect(memory(cards[rows.findIndex((r) => r.id === 'bram')])).toEqual([]);
});

test("personInitial is the name's first letter, upper case", () => {
  expect(CAST.map((d) => personInitial(d.name))).toEqual(CAST.map((d) => d.name[0].toUpperCase()));
  expect(personInitial('bram')).toBe('B');
  expect(personInitial('  \u00e9lan')).toBe('\u00c9');
  expect(personInitial('')).toBe('');
});

test('a person card leads with an initial disc', () => {
  /** A stand-in element: class name, text, attributes and children are all a card needs. */
  interface El { className: string; textContent: string; attrs: Record<string, string>; kids: El[] }
  const el = (): El => ({ className: '', textContent: '', attrs: {}, kids: [] });
  const doc = {
    createElement: () => {
      const e = el();
      return Object.assign(e, {
        setAttribute: (k: string, v: string) => void (e.attrs[k] = v),
        appendChild: (c: El) => (e.kids.push(c), c),
        append: (...cs: El[]) => void e.kids.push(...cs),
      });
    },
  } as unknown as Document;
  const st = livePeople(newPeople());
  setFlag(st, 'met.bram', 1);
  setFlag(st, 'met.fen', 1);
  const cards = peopleCards(doc, peopleRows(st, 5)) as unknown as El[];
  expect(cards.map((c) => c.className)).toEqual(['journal-person', 'journal-person']);
  for (const [card, letter] of [[cards[0], 'B'], [cards[1], 'F']] as const) {
    const disc = card.kids[0];
    expect(disc.className).toBe('journal-person-initial');
    expect(disc.textContent).toBe(letter);
    expect(disc.attrs['aria-hidden']).toBe('true'); // the name beside it reads it out
    expect(card.kids[1].className).toBe('journal-person-head');
  }
});

// Spec 6.2: a person's most important memory comes back when their Husk is shot at the exit. It is knowledge, so the
// endings book keeps whose Husks have been shot in any game, and each one's card shows what theirs held (review SP-3).
test("a card shows what its person's Husk held once that Husk has been shot in any game, and yours has a card of its own", () => {
  interface El { className: string; textContent: string; kids: El[] }
  const doc = {
    createElement: () => {
      const e: El = { className: '', textContent: '', kids: [] };
      return Object.assign(e, {
        setAttribute: () => {},
        appendChild: (c: El) => (e.kids.push(c), c),
        append: (...cs: El[]) => void e.kids.push(...cs),
      });
    },
  } as unknown as Document;
  const held = (c: El) => c.kids.filter((k) => k.className.split(' ').includes('journal-person-held')).map((k) => [k.className, k.textContent]);
  const st = livePeople(newPeople());
  setFlag(st, 'met.rook', 1);
  setFlag(st, 'met.cass', 1);
  setFlag(st, 'm.memcass', 4);
  const rows = peopleRows(st, 5);
  expect(rows.map((r) => r.id)).toEqual(['rook', 'cass']);

  // Nobody's Husk shot yet, in this game or any: no card says anything of it, and you have no card.
  for (const none of [peopleCards(doc, rows), peopleCards(doc, rows, [])] as unknown as El[][]) {
    expect(none.map((c) => c.className)).toEqual(['journal-person', 'journal-person']);
    expect(none.map(held)).toEqual([[], []]);
  }

  // Cass's shot, and Wren's (not met in this game, so she has no card yet): the line is on Cass's card, after what she remembers.
  const cards = peopleCards(doc, rows, ['cass', 'wren']) as unknown as El[];
  expect(cards).toHaveLength(2);
  expect(held(cards[0])).toEqual([]);
  expect(held(cards[1])).toEqual([['journal-person-special journal-person-held', `\u201c${HUSK_HOLDS.cass}\u201d`]]);
  expect(cards[1].kids.map((k) => k.className).slice(-2)).toEqual([
    'journal-person-special journal-person-memory', 'journal-person-special journal-person-held',
  ]);
  expect(heldLine('cass')).toBe(`\u201c${HUSK_HOLDS.cass}\u201d`);

  // Your own: a card of your own, last, with the same disc and name as any other and no duty or trust.
  const withYou = peopleCards(doc, rows, ['you', 'rook']) as unknown as El[];
  expect(withYou.map((c) => c.className)).toEqual(['journal-person', 'journal-person', 'journal-person journal-person-you']);
  expect(held(withYou[0])).toEqual([['journal-person-special journal-person-held', heldLine('rook')]]);
  const you = withYou[2];
  expect(you.kids.map((k) => k.className)).toEqual(['journal-person-initial', 'journal-person-head', 'journal-person-special journal-person-held']);
  expect(you.kids[0].textContent).toBe('Y');
  expect(you.kids[1].kids.map((k) => [k.className, k.textContent])).toEqual([['journal-person-name', 'You']]);
  expect(you.kids[2].textContent).toBe(heldLine('you'));

  // Before anyone is met in a new game, what you know of yourself is still there, under the line that says nobody is met.
  const empty = peopleCards(doc, [], ['you', 'rook']) as unknown as El[];
  expect(empty.map((c) => c.className)).toEqual(['journal-empty', 'journal-person journal-person-you']);
  expect((peopleCards(doc, [], ['rook']) as unknown as El[]).map((c) => c.className)).toEqual(['journal-empty']);
});

// Spec 8: Mara's real name is learnt only through the wrong password and the false-name mission ("None of these appear on
// a first play, so nobody can guess the password from the start (owner)"). The People tab is not where it is told.
test("the People tab never gives Mara's real name: everyone met, every memory back and every Husk shot, the false-name mission not done", () => {
  interface El { className: string; textContent: string; kids: El[] }
  const doc = {
    createElement: () => {
      const e: El = { className: '', textContent: '', kids: [] };
      return Object.assign(e, {
        setAttribute: () => {},
        appendChild: (c: El) => (e.kids.push(c), c),
        append: (...cs: El[]) => void e.kids.push(...cs),
      });
    },
  } as unknown as Document;
  const texts = (e: El): string[] => [e.textContent, ...e.kids.flatMap(texts)];
  const st = livePeople(newPeople());
  for (const d of CAST) {
    setFlag(st, `met.${d.id}`, 1);
    setFlag(st, `m.mem${d.id}`, 2);
    if (d.arrivesOn !== undefined) setFlag(st, cameFlag(d.id), 1);
  }
  expect(Object.hasOwn(st.story.flags, 'm.falsename')).toBe(false);
  const rows = peopleRows(st, 45);
  expect(rows).toHaveLength(CAST.length);
  const cards = peopleCards(doc, rows, ALL_OWNERS) as unknown as El[];
  expect(cards).toHaveLength(CAST.length + 1);
  const all = cards.flatMap(texts);
  expect(all).toContain(heldLine('mara'));
  for (const text of all) expect(text).not.toMatch(/lena/i);
});
