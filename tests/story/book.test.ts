import { expect, test } from 'vitest';
import { MAX_TEST, mergeBooks, movieSeen, readBook, reachedCount, recordEnding, timesSeen, withFreed, type EndingsBook } from '../../src/story/book';
import { BOOK_IDS } from '../../src/story/ids';

// The endings book (spec 10.2; beta spec §17.11): keyed by ending id (beta stage 01), the twenty and the egg.

test('recordEnding, the first time: in the book, with its movie still owed (NG-2)', () => {
  const input: EndingsBook = {};
  const got = recordEnding(input, 'crash', 12);
  expect(got.first).toBe(true);
  expect(got.book).toEqual({ crash: { firstDay: 12, times: 1, movieOwed: true } });
  expect(input).toEqual({});
});

test('recordEnding, again on day 15, its movie seen: counted, and not the first time', () => {
  const once = movieSeen(recordEnding({}, 'crash', 12).book, 'crash');
  const got = recordEnding(once, 'crash', 15);
  expect(got.first).toBe(false);
  expect(got.book.crash).toEqual({ firstDay: 12, times: 2 });
  expect(once.crash).toEqual({ firstDay: 12, times: 1 });
});

test("NG-2: reached again with its movie still owed (the first one was cut off): counted, not the first time, and still owed", () => {
  const cut = recordEnding({}, 'white', 12).book; // the tab closed in the movie
  const got = recordEnding(cut, 'white', 14);
  expect(got.first).toBe(false);
  expect(got.book.white).toEqual({ firstDay: 12, times: 2, movieOwed: true });
  expect(cut.white).toEqual({ firstDay: 12, times: 1, movieOwed: true });
});

test('NG-2: movieSeen takes the owed movie off its ending and changes nothing else; an ending that owes none, or is not in the book, is left as it was', () => {
  const book: EndingsBook = { crash: { firstDay: 3, times: 2, movieOwed: true }, stay: { firstDay: 4, times: 1, movieOwed: true }, idle: { firstDay: 5, times: 1 }, freed: ['mara'] };
  const got = movieSeen(book, 'crash');
  expect(got).toEqual({ crash: { firstDay: 3, times: 2 }, stay: { firstDay: 4, times: 1, movieOwed: true }, idle: { firstDay: 5, times: 1 }, freed: ['mara'] });
  expect('movieOwed' in got.crash!).toBe(false); // gone, not false: the entry is stored as it always was
  expect(book.crash).toEqual({ firstDay: 3, times: 2, movieOwed: true }); // what it was given is not changed
  expect(movieSeen(book, 'idle')).toBe(book);
  expect(movieSeen(book, 'strike')).toBe(book);
});

test('NG-2: readBook keeps a movie still owed, and an entry without the flag (every book before it) owes none; any other value is no flag', () => {
  expect(readBook({ crash: { firstDay: 3, times: 1, movieOwed: true }, idle: { firstDay: 5, times: 2 } }))
    .toEqual({ crash: { firstDay: 3, times: 1, movieOwed: true }, idle: { firstDay: 5, times: 2 } });
  for (const junk of [false, 1, 'true', null, {}]) {
    const got = readBook({ crash: { firstDay: 3, times: 1, movieOwed: junk } });
    expect(got, String(junk)).toEqual({ crash: { firstDay: 3, times: 1 } });
    expect('movieOwed' in got.crash!).toBe(false);
  }
  // Through JSON and back, as storage, Export and Import carry it.
  const book = recordEnding({ idle: { firstDay: 5, times: 2 } }, 'strike', 6).book;
  expect(readBook(JSON.parse(JSON.stringify(book)))).toEqual(book);
});

test('NG-2: mergeBooks owes a movie only when both books do, or the one that has the ending does: a movie seen anywhere is seen', () => {
  const owed = { firstDay: 5, times: 1, movieOwed: true } as const, seen = { firstDay: 3, times: 2 };
  expect(mergeBooks({ crash: owed }, { crash: owed }).crash).toEqual({ firstDay: 5, times: 1, movieOwed: true });
  expect(mergeBooks({ crash: owed }, { crash: seen }).crash).toEqual({ firstDay: 3, times: 2 });
  expect(mergeBooks({ crash: seen }, { crash: owed }).crash).toEqual({ firstDay: 3, times: 2 });
  expect(mergeBooks({ crash: owed }, {}).crash).toEqual(owed);
  expect(mergeBooks({}, { crash: owed }).crash).toEqual(owed);
  expect('movieOwed' in mergeBooks({ crash: owed }, { crash: seen }).crash!).toBe(false);
});

test('recordEnding with times at 9999 stays at 9999', () => {
  expect(recordEnding({ crash: { firstDay: 3, times: 9999 } }, 'crash', 4).book.crash).toEqual({ firstDay: 3, times: 9999 });
});

test('readBook returns {} for what is not a book', () => {
  for (const raw of [null, [], 'x', 42]) expect(readBook(raw), JSON.stringify(raw)).toEqual({});
});

test('readBook drops bad keys, bad days and entries that are not objects', () => {
  const good = { firstDay: 4, times: 1 };
  expect(readBook({ 0: good, 21: good, x: good, idle: good })).toEqual({ idle: good });
  for (const firstDay of [0, 1002, 1.5]) expect(readBook({ crash: { firstDay, times: 1 } }), String(firstDay)).toEqual({});
  expect(readBook({ crash: 'junk', write: 7, first: null })).toEqual({});
});

test('readBook clamps times to 1..9999, and reads a missing or non-number times as 1', () => {
  const book = readBook({
    ship: { firstDay: 2, times: 0 }, all: { firstDay: 2, times: 123456 }, swap: { firstDay: 2 }, coop: { firstDay: 2, times: 'many' },
    nowall: { firstDay: 2, times: 7 },
  });
  expect(book).toEqual({
    ship: { firstDay: 2, times: 1 }, all: { firstDay: 2, times: 9999 }, swap: { firstDay: 2, times: 1 }, coop: { firstDay: 2, times: 1 },
    nowall: { firstDay: 2, times: 7 },
  });
});

test('mergeBooks keeps the earliest first day and the most times', () => {
  expect(mergeBooks({ crash: { firstDay: 5, times: 2 } }, { crash: { firstDay: 3, times: 1 }, idle: { firstDay: 7, times: 1 } }))
    .toEqual({ crash: { firstDay: 3, times: 2 }, idle: { firstDay: 7, times: 1 } });
});

test('reachedCount counts the twenty, never the egg; timesSeen', () => {
  const book: EndingsBook = { crash: { firstDay: 3, times: 2 }, idle: { firstDay: 5, times: 1 }, late: { firstDay: 7, times: 1 } };
  expect(reachedCount(book)).toBe(2);
  expect([timesSeen(book, 'crash'), timesSeen(book, 'late'), timesSeen(book, 'ship')]).toEqual([2, 1, 0]);
});

test('the first test an ending was seen in (beta spec §17.11): written the first time, kept after, read back, merged to the earliest', () => {
  const first = recordEnding({}, 'ship', 3, 12).book;
  expect(first.ship).toEqual({ firstDay: 3, times: 1, firstTest: 12, movieOwed: true });
  expect(recordEnding(first, 'ship', 5, 40).book.ship).toEqual({ firstDay: 3, times: 2, firstTest: 12, movieOwed: true });
  expect(recordEnding({}, 'ship', 3).book.ship).toEqual({ firstDay: 3, times: 1, movieOwed: true });
  expect(recordEnding({}, 'ship', 3, 0).book.ship).toEqual({ firstDay: 3, times: 1, movieOwed: true });
  expect(readBook(JSON.parse(JSON.stringify(first)))).toEqual(first);
  for (const firstTest of [0, 1.5, MAX_TEST + 1, '3']) expect(readBook({ ship: { firstDay: 3, times: 1, firstTest } }).ship, String(firstTest)).toEqual({ firstDay: 3, times: 1 });
  expect(mergeBooks({ ship: { firstDay: 3, times: 1, firstTest: 9 } }, { ship: { firstDay: 4, times: 2, firstTest: 5 } }).ship)
    .toEqual({ firstDay: 3, times: 2, firstTest: 5 });
  expect(mergeBooks({ ship: { firstDay: 3, times: 1 } }, { ship: { firstDay: 4, times: 2, firstTest: 5 } }).ship).toEqual({ firstDay: 3, times: 2, firstTest: 5 });
});

test("a v1 book's numbered endings (the old twenty) are not this book's: read as nothing", () => {
  expect(readBook({ 1: { firstDay: 41, times: 1 }, 10: { firstDay: 3, times: 4 } })).toEqual({});
  expect(BOOK_IDS).toHaveLength(21);
});

// What a Husk held is knowledge, as an ending's secret is (spec 6.2, 10.5): whose Husks have been shot at the exit, in
// any game, is kept in the book, so a New Game never clears it and Export and Import carry it (review SP-3).
test('withFreed adds whose Husk was shot, each once, in Husk order, and changes nothing it was given', () => {
  const input: EndingsBook = { all: { firstDay: 40, times: 1 } };
  const one = withFreed(input, ['cass']);
  expect(one).toEqual({ all: { firstDay: 40, times: 1 }, freed: ['cass'] });
  expect(input).toEqual({ all: { firstDay: 40, times: 1 } });
  expect(withFreed(one, ['you', 'cass', 'rook']).freed).toEqual(['you', 'rook', 'cass']);
  expect(one.freed).toEqual(['cass']);
  // Nobody freed: the book has no list at all.
  expect(withFreed({}, [])).toEqual({});
});

test('readBook keeps the freed it knows and drops the rest; a book with none has no list', () => {
  expect(readBook({ freed: ['mara', 'nobody', 7, 'you', 'mara'] })).toEqual({ freed: ['you', 'mara'] });
  for (const freed of [[], 'mara', null, { 0: 'mara' }, ['nobody']]) expect(readBook({ freed }), JSON.stringify(freed)).toEqual({});
  expect(readBook(JSON.parse(JSON.stringify(withFreed({ coop: { firstDay: 41, times: 2 } }, ['hollis', 'wren']))))).toEqual({
    coop: { firstDay: 41, times: 2 }, freed: ['wren', 'hollis'],
  });
});

test('mergeBooks keeps everyone freed in either book, and recordEnding keeps them too', () => {
  const a = withFreed({ ship: { firstDay: 42, times: 1 } }, ['rook', 'mara']);
  const b = withFreed({}, ['mara', 'tove']);
  expect(mergeBooks(a, b)).toEqual({ ship: { firstDay: 42, times: 1 }, freed: ['rook', 'mara', 'tove'] });
  expect(mergeBooks(b, {})).toEqual({ freed: ['mara', 'tove'] });
  expect(mergeBooks({}, {})).toEqual({});
  expect(recordEnding(b, 'all', 42).book).toEqual({ all: { firstDay: 42, times: 1, movieOwed: true }, freed: ['mara', 'tove'] });
  expect(reachedCount(a)).toBe(1);
});
