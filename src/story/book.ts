import { readOwners, type HuskOwner } from '../people/husks';
import { isWhole, LAST_DAY } from '../people/state';
import { BOOK_IDS, ENDING_IDS, type BookId } from './ids';

// The endings book (spec 10.2; beta spec §7.7, §17.11): which endings this browser has reached, the day each was first
// reached, the test it was first reached in, and how many times. Keyed by ending id (story/ids BOOK_IDS: the twenty and
// the egg). One per browser, kept apart from the save slots, so nothing here knows a slot. Pure: every function returns
// a new book and never changes the one it was given; reading and writing storage is src/core/save's.
// It also keeps whose Husks have been shot at the exit (`freed`): what a Husk held is knowledge too (spec 6.2, 10.5).

/**
 * One reached ending: the day it was first reached (1..LAST_DAY) and how many times (1..MAX_TIMES).
 *
 * `movieOwed` (NG-2) is on it from the moment it is first reached until its movie has ended, watched or skipped
 * (movieSeen). An ending is written here as it is reached, before its movie, so that a quit cannot lose it (spec 10.2);
 * a movie cut off by a tab closed or killed has not played, and "the movie plays in full only the first time" (spec
 * 10.1.5), so it is still to play. It is absent once the movie is seen and in every book from before it: such an entry
 * has had its movie, and is stored as it always was.
 */
export interface BookEntry {
  firstDay: number;
  times: number;
  /** The test number it was first reached in (beta spec §17.11), when the run knew it. */
  firstTest?: number;
  movieOwed?: true;
}

/**
 * The book: an entry for each ending reached, none for the rest. `freed` is whose Husks have been shot at the exit, in
 * any game, in Husk order: the journal's People tab then shows what each held (people/husks HUSK_HOLDS). It is absent
 * while there is nobody, so a book with no such knowledge is stored as it always was.
 */
export type EndingsBook = Partial<Record<BookId, BookEntry>> & { freed?: readonly HuskOwner[] };

/** The most times the book counts an ending. */
export const MAX_TIMES = 9999;

/**
 * An ending just reached, and whether it was the first time (the full card) or not (the short one). It lives here, in
 * pure code, so that src/game and src/ui both import it from one place.
 */
export interface ReachedEnding {
  id: BookId;
  first: boolean;
}

/** The most a test number counts to (core/keep). */
export const MAX_TEST = 999_999;

/** A test number as the script shows it (`Test #{n}`): at least three digits, `001`. */
export function testLabel(n: number): string {
  return String(n).padStart(3, '0');
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * The book in `raw`, read leniently, the way src/core/save reads a hand-edited or damaged store: anything that is not
 * an object is an empty book; a key that is not an ending's id, an entry that is not an object, or a `firstDay` that
 * is not a whole day 1..LAST_DAY is dropped; `times` is clamped to 1..MAX_TIMES, and read as 1 when missing or not a number.
 * `firstTest` is kept when it is a whole number 1..MAX_TEST. `freed` keeps the Husk owners it names (readOwners) and
 * drops anything else. `movieOwed` is kept when it is `true`, and is no flag otherwise.
 */
export function readBook(raw: unknown): EndingsBook {
  const book: EndingsBook = {};
  if (!isObject(raw)) return book;
  for (const id of BOOK_IDS) {
    const entry = raw[id];
    if (!isObject(entry) || !isWhole(entry.firstDay, 1, LAST_DAY)) continue;
    const t = entry.times;
    const times = typeof t === 'number' && !Number.isNaN(t) ? clamp(Math.floor(t), 1, MAX_TIMES) : 1;
    const read: BookEntry = { firstDay: entry.firstDay, times };
    if (isWhole(entry.firstTest, 1, MAX_TEST)) read.firstTest = entry.firstTest;
    if (entry.movieOwed === true) read.movieOwed = true;
    book[id] = read;
  }
  const freed = readOwners(raw.freed);
  if (freed.length > 0) book.freed = freed;
  return book;
}

/**
 * `book` with ending `id` reached on `day` (in test `test`, when known), and whether that was the first time. The first
 * time writes `day` (a whole day, kept within 1..LAST_DAY so the book reads back) as its first day and `test` as its
 * first test, with its movie owed; each time after counts one more, up to MAX_TIMES, and leaves a movie still owed as it
 * is: reached and movie seen are two things (NG-2).
 */
export function recordEnding(book: EndingsBook, id: BookId, day: number, test?: number): { book: EndingsBook; first: boolean } {
  const had = book[id];
  if (had) return { book: { ...book, [id]: { ...had, times: Math.min(MAX_TIMES, had.times + 1) } }, first: false };
  const firstDay = clamp(Math.round(Number.isFinite(day) ? day : 1), 1, LAST_DAY);
  const entry: BookEntry = { firstDay, times: 1, movieOwed: true };
  if (test !== undefined && isWhole(test, 1, MAX_TEST)) entry.firstTest = test;
  return { book: { ...book, [id]: entry }, first: true };
}

/** `book` with ending `id`'s movie seen, to its end or skipped: no longer owed. The book it was given when none is owed. */
export function movieSeen(book: EndingsBook, id: BookId): EndingsBook {
  const had = book[id];
  if (!had?.movieOwed) return book;
  const { movieOwed: _owed, ...rest } = had;
  return { ...book, [id]: rest };
}

/**
 * Both books in one: every ending in either, with the earliest first day and the most times. Nothing is ever lost. A
 * movie is owed only where every book that has the ending owes it: seen in one (another tab, an imported file), it is seen.
 */
export function mergeBooks(a: EndingsBook, b: EndingsBook): EndingsBook {
  const out: EndingsBook = {};
  for (const id of BOOK_IDS) {
    const x = a[id], y = b[id];
    if (x && y) {
      const both: BookEntry = { firstDay: Math.min(x.firstDay, y.firstDay), times: Math.max(x.times, y.times) };
      const tests = [x.firstTest, y.firstTest].filter((t): t is number => t !== undefined);
      if (tests.length > 0) both.firstTest = Math.min(...tests);
      if (x.movieOwed && y.movieOwed) both.movieOwed = true;
      out[id] = both;
    } else if (x || y) out[id] = { ...(x ?? y)! };
  }
  const freed = readOwners([...(a.freed ?? []), ...(b.freed ?? [])]);
  if (freed.length > 0) out.freed = freed;
  return out;
}

/** `book` with `owners`' Husks shot at the exit as well: each once, in Husk order. Nothing is ever lost. */
export function withFreed(book: EndingsBook, owners: readonly HuskOwner[]): EndingsBook {
  return mergeBooks(book, { freed: owners });
}

/** Whether ending `id` is in the book. */
export function hasEnding(book: EndingsBook, id: BookId): boolean {
  return book[id] !== undefined;
}

/** How many of the twenty endings are in the book (the egg is not counted). */
export function reachedCount(book: EndingsBook): number {
  return ENDING_IDS.filter((id) => hasEnding(book, id)).length;
}

/** How many times ending `id` has been reached: 0 when never. */
export function timesSeen(book: EndingsBook, id: BookId): number {
  return book[id]?.times ?? 0;
}
