import { isWhole, LAST_DAY } from '../people/state';
import { ENDING_NOS, endingDef, type EndingNo } from './endings';

// The endings book (spec 10.2): which endings this browser has reached, the day each was first reached and how many
// times. One per browser, kept apart from the save slots, so nothing here knows a slot. Pure: every function returns a
// new book and never changes the one it was given; reading and writing storage is src/core/save's.

/** One reached ending: the day it was first reached (1..LAST_DAY) and how many times (1..MAX_TIMES). */
export interface BookEntry {
  firstDay: number;
  times: number;
}

/** The book: an entry for each ending reached, none for the rest. */
export type EndingsBook = Partial<Record<EndingNo, BookEntry>>;

/** The most times the book counts an ending. */
export const MAX_TIMES = 9999;

/**
 * An ending just reached, and whether it was the first time (the full card) or not (the short one). It lives here, in
 * pure code, so that src/game and src/ui both import it from one place.
 */
export interface ReachedEnding {
  n: EndingNo;
  first: boolean;
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * The book in `raw`, read leniently, the way src/core/save reads a hand-edited or damaged store: anything that is not
 * an object is an empty book; a key that is not an ending's number, an entry that is not an object, or a `firstDay` that
 * is not a whole day 1..LAST_DAY is dropped; `times` is clamped to 1..MAX_TIMES, and read as 1 when missing or not a number.
 */
export function readBook(raw: unknown): EndingsBook {
  const book: EndingsBook = {};
  if (!isObject(raw)) return book;
  for (const n of ENDING_NOS) {
    const entry = raw[String(n)];
    if (!isObject(entry) || !isWhole(entry.firstDay, 1, LAST_DAY)) continue;
    const t = entry.times;
    const times = typeof t === 'number' && !Number.isNaN(t) ? clamp(Math.floor(t), 1, MAX_TIMES) : 1;
    book[n] = { firstDay: entry.firstDay, times };
  }
  return book;
}

/**
 * `book` with ending `n` reached on `day`, and whether that was the first time. The first time writes `day` (a whole day,
 * kept within 1..LAST_DAY so the book reads back) as its first day; each time after counts one more, up to MAX_TIMES.
 */
export function recordEnding(book: EndingsBook, n: EndingNo, day: number): { book: EndingsBook; first: boolean } {
  const had = book[n];
  if (had) return { book: { ...book, [n]: { firstDay: had.firstDay, times: Math.min(MAX_TIMES, had.times + 1) } }, first: false };
  const firstDay = clamp(Math.round(Number.isFinite(day) ? day : 1), 1, LAST_DAY);
  return { book: { ...book, [n]: { firstDay, times: 1 } }, first: true };
}

/** Both books in one: every ending in either, with the earliest first day and the most times. Nothing is ever lost. */
export function mergeBooks(a: EndingsBook, b: EndingsBook): EndingsBook {
  const out: EndingsBook = {};
  for (const n of ENDING_NOS) {
    const x = a[n], y = b[n];
    if (x && y) out[n] = { firstDay: Math.min(x.firstDay, y.firstDay), times: Math.max(x.times, y.times) };
    else if (x || y) out[n] = { ...(x ?? y)! };
  }
  return out;
}

/** Whether ending `n` is in the book. */
export function hasEnding(book: EndingsBook, n: EndingNo): boolean {
  return book[n] !== undefined;
}

/**
 * Whether ending `n` can be reached yet: every ending in its `needs` is in the book (spec 10.4 and 10.5). A `needsNote`
 * is not checked here; it belongs to the ending's own trigger.
 */
export function endingOpen(book: EndingsBook, n: EndingNo): boolean {
  return endingDef(n).needs.every((m) => hasEnding(book, m));
}

/** How many of the twenty endings are in the book. */
export function reachedCount(book: EndingsBook): number {
  return ENDING_NOS.filter((n) => hasEnding(book, n)).length;
}
