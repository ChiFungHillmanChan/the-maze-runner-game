import { expect, test } from 'vitest';
import { endingOpen, mergeBooks, readBook, reachedCount, recordEnding, withFreed, type EndingsBook } from '../../src/story/book';
import { ENDING_NOS } from '../../src/story/endings';

test('recordEnding, the first time', () => {
  const input: EndingsBook = {};
  const got = recordEnding(input, 10, 12);
  expect(got.first).toBe(true);
  expect(got.book).toEqual({ 10: { firstDay: 12, times: 1 } });
  expect(input).toEqual({});
});

test('recordEnding, again on day 15', () => {
  const once = recordEnding({}, 10, 12).book;
  const got = recordEnding(once, 10, 15);
  expect(got.first).toBe(false);
  expect(got.book[10]).toEqual({ firstDay: 12, times: 2 });
  expect(once[10]).toEqual({ firstDay: 12, times: 1 });
});

test('recordEnding with times at 9999 stays at 9999', () => {
  expect(recordEnding({ 10: { firstDay: 3, times: 9999 } }, 10, 4).book[10]).toEqual({ firstDay: 3, times: 9999 });
});

test('readBook returns {} for what is not a book', () => {
  for (const raw of [null, [], 'x', 42]) expect(readBook(raw), JSON.stringify(raw)).toEqual({});
});

test('readBook drops bad keys, bad days and entries that are not objects', () => {
  const good = { firstDay: 4, times: 1 };
  expect(readBook({ 0: good, 21: good, x: good, 9: good })).toEqual({ 9: good });
  for (const firstDay of [0, 1002, 1.5]) expect(readBook({ 10: { firstDay, times: 1 } }), String(firstDay)).toEqual({});
  expect(readBook({ 10: 'junk', 11: 7, 12: null })).toEqual({});
});

test('readBook clamps times to 1..9999, and reads a missing or non-number times as 1', () => {
  const book = readBook({
    1: { firstDay: 2, times: 0 }, 2: { firstDay: 2, times: 123456 }, 3: { firstDay: 2 }, 4: { firstDay: 2, times: 'many' },
    5: { firstDay: 2, times: 7 },
  });
  expect(book).toEqual({
    1: { firstDay: 2, times: 1 }, 2: { firstDay: 2, times: 9999 }, 3: { firstDay: 2, times: 1 }, 4: { firstDay: 2, times: 1 },
    5: { firstDay: 2, times: 7 },
  });
});

test('mergeBooks keeps the earliest first day and the most times', () => {
  expect(mergeBooks({ 10: { firstDay: 5, times: 2 } }, { 10: { firstDay: 3, times: 1 }, 9: { firstDay: 7, times: 1 } }))
    .toEqual({ 10: { firstDay: 3, times: 2 }, 9: { firstDay: 7, times: 1 } });
});

test('endingOpen', () => {
  const e = { firstDay: 1, times: 1 };
  expect(endingOpen({ 9: e }, 7)).toBe(false);
  expect(endingOpen({ 9: e, 13: e }, 7)).toBe(true);
  expect(endingOpen({}, 1)).toBe(true);
  const nineteen: EndingsBook = {};
  for (const n of ENDING_NOS) if (n !== 20) nineteen[n] = e;
  expect(endingOpen(nineteen, 20)).toBe(true);
  const eighteen = { ...nineteen };
  delete eighteen[19];
  expect(endingOpen(eighteen, 20)).toBe(false);
});

test('reachedCount', () => {
  expect(reachedCount({ 10: { firstDay: 3, times: 2 }, 9: { firstDay: 5, times: 1 } })).toBe(2);
});

// What a Husk held is knowledge, as an ending's secret is (spec 6.2, 10.5): whose Husks have been shot at the exit, in
// any game, is kept in the book, so a New Game never clears it and Export and Import carry it (review SP-3).
test('withFreed adds whose Husk was shot, each once, in Husk order, and changes nothing it was given', () => {
  const input: EndingsBook = { 2: { firstDay: 40, times: 1 } };
  const one = withFreed(input, ['cass']);
  expect(one).toEqual({ 2: { firstDay: 40, times: 1 }, freed: ['cass'] });
  expect(input).toEqual({ 2: { firstDay: 40, times: 1 } });
  expect(withFreed(one, ['you', 'cass', 'rook']).freed).toEqual(['you', 'rook', 'cass']);
  expect(one.freed).toEqual(['cass']);
  // Nobody freed: the book has no list at all.
  expect(withFreed({}, [])).toEqual({});
});

test('readBook keeps the freed it knows and drops the rest; a book with none has no list', () => {
  expect(readBook({ freed: ['mara', 'nobody', 7, 'you', 'mara'] })).toEqual({ freed: ['you', 'mara'] });
  for (const freed of [[], 'mara', null, { 0: 'mara' }, ['nobody']]) expect(readBook({ freed }), JSON.stringify(freed)).toEqual({});
  expect(readBook(JSON.parse(JSON.stringify(withFreed({ 4: { firstDay: 41, times: 2 } }, ['hollis', 'wren']))))).toEqual({
    4: { firstDay: 41, times: 2 }, freed: ['wren', 'hollis'],
  });
});

test('mergeBooks keeps everyone freed in either book, and recordEnding keeps them too', () => {
  const a = withFreed({ 1: { firstDay: 42, times: 1 } }, ['rook', 'mara']);
  const b = withFreed({}, ['mara', 'tove']);
  expect(mergeBooks(a, b)).toEqual({ 1: { firstDay: 42, times: 1 }, freed: ['rook', 'mara', 'tove'] });
  expect(mergeBooks(b, {})).toEqual({ freed: ['mara', 'tove'] });
  expect(mergeBooks({}, {})).toEqual({});
  expect(recordEnding(b, 2, 42).book).toEqual({ 2: { firstDay: 42, times: 1 }, freed: ['mara', 'tove'] });
  expect(reachedCount(a)).toBe(1);
});
