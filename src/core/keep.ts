import { MAX_TEST, testLabel } from '../story/book';
import { readCredits, type CreditsView } from '../story/credits';
import { BOOK_IDS, ENDING_IDS, type BookId, type EndingId } from '../story/ids';
import type { KV } from './save';

// What survives a Reinstall besides the endings book (beta spec §11, §13, §16; beta stage 01): the names book, your
// room, the test record and the last time the game was played. One key each, beside the book and the settings, never in
// a slot: no slot write or clear touches them. Each is read leniently, as the book is: a hand-edited or damaged store is
// read for what it holds, and anything else is dropped. Pure: storage comes in as a KV, time as a number.

export const NAMES_KEY = 'shiftwall.names.v1';
export const ROOM_KEY = 'shiftwall.room.v1';
export const TEST_KEY = 'shiftwall.test.v1';
export const PLAYED_KEY = 'shiftwall.played.v1';
/** Every key this file keeps, in a fixed order (the smoke script clears them between its steps). */
export const KEEP_KEYS = [NAMES_KEY, ROOM_KEY, TEST_KEY, PLAYED_KEY] as const;

/** The names book (§11): the characters whose names were learned, by id, in the order learned. */
export interface NamesBook {
  learned: string[];
}

/** A thing placed in your room (§13): what it is, where on the room's 0.5 m grid, and its quarter turns. */
export interface PlacedItem {
  item: string;
  gx: number;
  gz: number;
  turn: 0 | 1 | 2 | 3;
}

/** Your room (§13): the keepsakes on its shelves (a keepsake's id is its ending's), in the order found, and what you placed. */
export interface Room {
  shelf: EndingId[];
  placed: PlacedItem[];
  /** The Everyone keepsake's special credits (§13, S12 all), from the run that reached it (beta 15a); none before. */
  credits?: CreditsView;
}

/** The test record (§16): the number of the last test started (0 before the first), and the last ending reached. */
export interface TestRecord {
  n: number;
  last: BookId | null;
}

/** Everything kept, as an export file carries it (`keep`). `played` is null before the game was first played. */
export interface Keep {
  names: NamesBook;
  room: Room;
  test: TestRecord;
  played: number | null;
}

/** The most names, placed things and the furthest grid step a reader keeps: a damaged store cannot grow without end. */
const MAX_NAMES = 64;
const MAX_PLACED = 200;
const MAX_GRID = 64;
const ID = /^[a-z][a-z0-9_-]{0,31}$/;

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isWhole = (x: unknown, lo: number, hi: number): x is number => Number.isInteger(x) && (x as number) >= lo && (x as number) <= hi;
const isId = (x: unknown): x is string => typeof x === 'string' && ID.test(x);

function read(kv: KV | null, key: string): unknown {
  try {
    const raw = kv?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(kv: KV | null, key: string, value: unknown): boolean {
  if (!kv) return false;
  try {
    kv.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** `xs` with each kept once, the first time it comes, and at most `cap` of them. */
function once<T>(xs: readonly T[], cap: number): T[] {
  return [...new Set(xs)].slice(0, cap);
}

// ---- the names book ----

/** The names book in `raw`: the ids it lists that look like ids, each once. */
export function readNames(raw: unknown): NamesBook {
  const learned = isObject(raw) && Array.isArray(raw.learned) ? raw.learned.filter(isId) : [];
  return { learned: once(learned, MAX_NAMES) };
}

/** `book` with `id`'s name learned (the same book when it already was). */
export function learnName(book: NamesBook, id: string): NamesBook {
  return !isId(id) || book.learned.includes(id) ? book : { learned: once([...book.learned, id], MAX_NAMES) };
}

/** Two names books as one: every name either learned, in the order `a` then `b` learned them. */
export function mergeNames(a: NamesBook, b: NamesBook): NamesBook {
  return { learned: once([...a.learned, ...b.learned], MAX_NAMES) };
}

export function loadNames(kv: KV | null): NamesBook {
  return readNames(read(kv, NAMES_KEY));
}

/** Writes `book` merged with the one stored, so a name another tab learned is never lost. False when storage refused. */
export function saveNames(kv: KV | null, book: NamesBook): boolean {
  return write(kv, NAMES_KEY, mergeNames(loadNames(kv), book));
}

// ---- the room ----

export const emptyRoom = (): Room => ({ shelf: [], placed: [] });

function readPlaced(x: unknown): PlacedItem | null {
  if (!isObject(x) || !isId(x.item) || !isWhole(x.gx, -MAX_GRID, MAX_GRID) || !isWhole(x.gz, -MAX_GRID, MAX_GRID)) return null;
  const turn = isWhole(x.turn, 0, 3) ? (x.turn as PlacedItem['turn']) : 0;
  return { item: x.item, gx: x.gx, gz: x.gz, turn };
}

/** The room in `raw`: the keepsakes of the twenty on its shelf, each once, and the things placed that read. */
export function readRoom(raw: unknown): Room {
  if (!isObject(raw)) return emptyRoom();
  const shelf = Array.isArray(raw.shelf) ? raw.shelf.filter((id): id is EndingId => (ENDING_IDS as readonly unknown[]).includes(id)) : [];
  const placed = Array.isArray(raw.placed) ? raw.placed.map(readPlaced).filter((p): p is PlacedItem => p !== null) : [];
  const out: Room = { shelf: once(shelf, ENDING_IDS.length), placed: placed.slice(0, MAX_PLACED) };
  const credits = readCredits(raw.credits);
  if (credits) out.credits = credits;
  return out;
}

/** The Everyone keepsake's credits on `room`, or null (15b's close-up reads them; beta 15a). */
export function everyoneCredits(room: Readonly<Room>): CreditsView | null {
  return room.credits ?? null;
}

/** Keeps `credits` as the Everyone keepsake's, on the stored room (main, after Everyone). False when storage refused. */
export function keepEveryoneCredits(kv: KV | null, credits: CreditsView): boolean {
  return write(kv, ROOM_KEY, { ...loadRoom(kv), credits });
}

/** `room` with ending `id`'s keepsake on its shelf (§13: the first time an ending is found). The same room when it is there. */
export function shelveKeepsake(room: Room, id: EndingId): Room {
  return room.shelf.includes(id) ? room : { ...room, shelf: [...room.shelf, id] };
}

/**
 * Two rooms as one: every keepsake on either shelf (a shelf never loses one), and `b`'s placed things when it has
 * any, else `a`'s (furniture is where it was last put).
 */
export function mergeRooms(a: Room, b: Room): Room {
  const out: Room = { shelf: once([...a.shelf, ...b.shelf], ENDING_IDS.length), placed: b.placed.length > 0 ? b.placed : a.placed };
  const credits = b.credits ?? a.credits;
  if (credits) out.credits = credits;
  return out;
}

export function loadRoom(kv: KV | null): Room {
  return readRoom(read(kv, ROOM_KEY));
}

/** Writes `room`, its shelf merged with the stored one's. False when storage refused. */
export function saveRoom(kv: KV | null, room: Room): boolean {
  return write(kv, ROOM_KEY, mergeRooms(loadRoom(kv), room));
}

/**
 * Writes the room's placed things as `placed`, exactly (beta stage 13: a thing picked up again leaves the room, the
 * last one too, which saveRoom's merge would keep), and the stored shelf as it is. False when storage refused.
 */
export function savePlaced(kv: KV | null, placed: readonly PlacedItem[]): boolean {
  const { shelf, credits } = loadRoom(kv);
  return write(kv, ROOM_KEY, { shelf, placed: placed.slice(0, MAX_PLACED), ...(credits ? { credits } : {}) });
}

// ---- the test record ----

/** The test record in `raw`: a test number 0..MAX_TEST (0 when it does not read) and an ending id or null. */
export function readTest(raw: unknown): TestRecord {
  if (!isObject(raw)) return { n: 0, last: null };
  const n = isWhole(raw.n, 0, MAX_TEST) ? raw.n : 0;
  const last = (BOOK_IDS as readonly unknown[]).includes(raw.last) ? (raw.last as BookId) : null;
  return { n, last };
}

/**
 * A new test begins (§16: "the test number counts runs"): a New Game or a Reinstall (main.ts), each a new run that opens
 * on `Test #{n} started.`. A rollback and Back to day 1 go on with the same test (game/carry). Stops at MAX_TEST.
 */
export function beginTest(rec: TestRecord): TestRecord {
  return { ...rec, n: Math.min(MAX_TEST, rec.n + 1) };
}

/** Two records as one: the higher test number, with its own last ending (`b`'s on a tie). */
export function mergeTests(a: TestRecord, b: TestRecord): TestRecord {
  return a.n > b.n ? a : b;
}

export function loadTest(kv: KV | null): TestRecord {
  return readTest(read(kv, TEST_KEY));
}

/** Writes `rec` as it is: the record moves on only through beginTest and noteEnding. False when storage refused. */
export function saveTest(kv: KV | null, rec: TestRecord): boolean {
  return write(kv, TEST_KEY, rec);
}

/** The test number as the script shows it: story/book's, here too for the session. */
export { testLabel };

// ---- the last time played ----

/** The time in `raw` (ms since 1970), or null when it is not a whole, positive number. */
export function readPlayed(raw: unknown): number | null {
  return isWhole(raw, 1, Number.MAX_SAFE_INTEGER) ? raw : null;
}

export function loadPlayed(kv: KV | null): number | null {
  return readPlayed(read(kv, PLAYED_KEY));
}

/** Writes `t` (main.ts: when a run starts and when the page is put away), the later of it and the one stored. */
export function savePlayed(kv: KV | null, t: number): boolean {
  const had = loadPlayed(kv);
  return write(kv, PLAYED_KEY, Math.round(had === null ? t : Math.max(had, t)));
}

// ---- all of it ----

/** Everything kept in `raw` (an export file's `keep`), each part read as its own reader reads it. */
export function readKeep(raw: unknown): Keep {
  const k = isObject(raw) ? raw : {};
  return { names: readNames(k.names), room: readRoom(k.room), test: readTest(k.test), played: readPlayed(k.played) };
}

/** Everything kept in `kv`. */
export function loadKeep(kv: KV | null): Keep {
  return { names: loadNames(kv), room: loadRoom(kv), test: loadTest(kv), played: loadPlayed(kv) };
}

/**
 * `keep` (an imported file's) merged into what `kv` keeps: names and keepsakes are never lost, the higher test number
 * wins, and the later time played. False when any write was refused.
 */
export function mergeKeep(kv: KV | null, keep: Keep): boolean {
  const ok = [
    saveNames(kv, keep.names),
    saveRoom(kv, { shelf: keep.room.shelf, placed: loadRoom(kv).placed.length > 0 ? [] : keep.room.placed }),
    saveTest(kv, mergeTests(loadTest(kv), keep.test)),
    keep.played === null || savePlayed(kv, keep.played),
  ];
  return ok.every(Boolean);
}

/**
 * Ending `id` reached (main.ts's onEnding): the test record's last ending is `id`, and the first time an ending of the
 * twenty is found its keepsake goes on the room's shelf (§13). The egg has none. False when a write was refused.
 */
export function noteEnding(kv: KV | null, id: BookId, first: boolean): boolean {
  const test = saveTest(kv, { ...loadTest(kv), last: id });
  if (!first || !(ENDING_IDS as readonly string[]).includes(id)) return test;
  return saveRoom(kv, shelveKeepsake(loadRoom(kv), id as EndingId)) && test;
}
