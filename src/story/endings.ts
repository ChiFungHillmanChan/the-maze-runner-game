import { BOOK_IDS, ENDING_IDS, type BookId, type EndingId } from './ids';
import { KEEPSAKES, type Keepsake } from './script/s12';
import { AFTER_LABELS, BOOK_COUNT, ENDING_NAMES, GROUP_LABELS } from './script/s18';
import { S5 } from './script/s5';

// The twenty endings (beta spec §12): each one's id, name, group, kind, what comes after it, which ending it teaches the
// way into (§12.6), its card line and its keepsake (§13). The egg A Week Late (§12.8) has a page in the book but is not
// one of the twenty. The words are the script's (story/script: S5, S12, S18). Pure data: nothing here reads the game or
// the book.

export { BOOK_IDS, ENDING_IDS, type BookId, type EndingId } from './ids';

/** Where an ending happens (§12.1–§12.5): up a wall, down the lift, off the map, in the base, or at the developer. */
export type EndingGroup = 'up' | 'down' | 'out' | 'stay' | 'dev';
export const ENDING_GROUPS: readonly EndingGroup[] = ['up', 'down', 'out', 'stay', 'dev'];

/** The kinds (§12): normal, hard, hidden, bad, and the one true ending. */
export type EndingKind = 'normal' | 'hard' | 'hidden' | 'bad' | 'true';

/**
 * What comes after an ending (§12): `rollback`, today's dawn with the log kept; `day1`, day 1 at 12:00 with the log
 * kept; `reinstall`, a new game on a new seed, with only the endings book, the names book, the room (and the test count
 * and settings) kept.
 */
export type EndingAfter = 'rollback' | 'day1' | 'reinstall';

export interface EndingDef {
  id: BookId;
  /** Its name (S18), as the card and the book show it. */
  name: string;
  group: EndingGroup;
  kind: EndingKind;
  after: EndingAfter;
  /** The ending it teaches the way into (§12.6), or null: Everyone teaches the end, and the egg nothing. */
  teaches: EndingId | null;
  /** The card's line (S5). */
  card: string;
  /** Its keepsake (S12; a keepsake's id is its ending's), or null for the egg. */
  keepsake: Keepsake | null;
  /** The egg (§12.8): a secret page in the book, never counted in the twenty. */
  egg?: true;
}

/** Each ending's group, kind, after and link (§12.1–§12.6); the words come from the script. */
const TABLE: Readonly<Record<BookId, Pick<EndingDef, 'group' | 'kind' | 'after' | 'teaches'>>> = {
  nowall: { group: 'up', kind: 'hard', after: 'rollback', teaches: 'out' },
  sunset: { group: 'up', kind: 'normal', after: 'reinstall', teaches: 'all' },
  crash: { group: 'up', kind: 'normal', after: 'day1', teaches: 'nowall' },
  write: { group: 'down', kind: 'hard', after: 'reinstall', teaches: 'swap' },
  swap: { group: 'down', kind: 'hidden', after: 'reinstall', teaches: 'coop' },
  double: { group: 'down', kind: 'bad', after: 'reinstall', teaches: 'all' },
  bin: { group: 'down', kind: 'bad', after: 'rollback', teaches: 'all' },
  out: { group: 'out', kind: 'hard', after: 'rollback', teaches: 'stay' },
  stay: { group: 'out', kind: 'normal', after: 'reinstall', teaches: 'first' },
  first: { group: 'out', kind: 'hidden', after: 'reinstall', teaches: 'coop' },
  white: { group: 'out', kind: 'normal', after: 'rollback', teaches: 'write' },
  ship: { group: 'stay', kind: 'normal', after: 'reinstall', teaches: 'bin' },
  all: { group: 'stay', kind: 'true', after: 'reinstall', teaches: null },
  coop: { group: 'stay', kind: 'hard', after: 'reinstall', teaches: 'all' },
  strike: { group: 'stay', kind: 'normal', after: 'rollback', teaches: 'all' },
  clear: { group: 'stay', kind: 'bad', after: 'reinstall', teaches: 'all' },
  idle: { group: 'dev', kind: 'normal', after: 'day1', teaches: 'axed' },
  axed: { group: 'dev', kind: 'bad', after: 'reinstall', teaches: 'sunset' },
  scare: { group: 'dev', kind: 'bad', after: 'reinstall', teaches: 'sunset' },
  dc: { group: 'dev', kind: 'normal', after: 'rollback', teaches: 'write' },
  // The egg: the week went on without you, and you wake in this morning's dust (rollback, until stage 13 builds it).
  late: { group: 'dev', kind: 'hidden', after: 'rollback', teaches: null },
};

/** Every ending's def, the twenty then the egg. */
export const ENDINGS: readonly EndingDef[] = Object.freeze(
  BOOK_IDS.map((id): EndingDef => {
    const def: EndingDef = {
      id, name: ENDING_NAMES[id], ...TABLE[id], card: S5[id].card, keepsake: id === 'late' ? null : KEEPSAKES[id],
    };
    if (id === 'late') def.egg = true;
    return Object.freeze(def);
  }),
);

const BY_ID: ReadonlyMap<BookId, EndingDef> = new Map(ENDINGS.map((e) => [e.id, e]));

/** Ending `id`'s def. */
export function endingDef(id: BookId): EndingDef {
  return BY_ID.get(id)!;
}

/** Whether `x` is one of the twenty endings' ids. */
export function isEndingId(x: unknown): x is EndingId {
  return typeof x === 'string' && (ENDING_IDS as readonly string[]).includes(x);
}

/** Whether `x` is an id the book can hold: the twenty, or the egg. */
export function isBookId(x: unknown): x is BookId {
  return typeof x === 'string' && (BOOK_IDS as readonly string[]).includes(x);
}

/** The endings that teach the way into `id` (§12.6), in table order: the links coming in. */
export function taughtBy(id: EndingId): EndingId[] {
  return ENDING_IDS.filter((e) => TABLE[e].teaches === id);
}

/** The links of §12.6 (from → to), in table order: nineteen, every path flowing into Everyone. */
export function endingLinks(): [EndingId, EndingId][] {
  return ENDING_IDS.flatMap((e): [EndingId, EndingId][] => (TABLE[e].teaches ? [[e, TABLE[e].teaches!]] : []));
}

/** An ending's title, as the card and the reload's caption show it: its name (S18). */
export function endingTitle(id: BookId): string {
  return endingDef(id).name;
}

/** Each group's label (S18 groups). */
export { GROUP_LABELS, AFTER_LABELS };

/** "Endings found {n} / 20" (S18 book.count). */
export function bookCount(n: number): string {
  return BOOK_COUNT.replace('{n}', String(n));
}
