// The beta script's S18 (UI strings: the endings' part), from docs/superpowers/specs/2026-12-01-beta-build-script.md. The script is the
// source: every string here is copied from it exactly (beta roadmap rule: quote, never reword). A line missing from it
// is added to the script first, marked `(added by spine)`. Pure data.

import type { BookId } from '../ids';

/** S18 groups: where each group of endings happens, as the card and the book head it. */
export const GROUP_LABELS = {
  up: 'Climbing',
  down: 'The lift',
  out: 'Off the map',
  stay: 'In the base',
  dev: 'At the developer',
} as const;

/** S18 after: what comes after an ending, as the card says it. */
export const AFTER_LABELS = {
  rollback: 'After: Rollback',
  day1: 'After: Back to day 1',
  reinstall: 'After: Reinstall',
} as const;

/** S18 book.count: `{n}` is how many of the twenty are in the book. */
export const BOOK_COUNT = 'Endings found {n} / 20';

/** S18 names: each ending's name. A Week Late is the egg, a secret page. */
export const ENDING_NAMES: Readonly<Record<BookId, string>> = {
  nowall: 'No Walls',
  sunset: 'Sunset',
  crash: 'Not Responding',
  write: 'Write Yourself',
  swap: 'Swap',
  double: 'Stand-In',
  bin: 'Recycle Bin',
  out: 'Off the Map',
  stay: 'Keep Them Company',
  first: 'The First Game',
  white: 'White',
  ship: 'Release',
  all: 'Everyone',
  coop: 'Co-Developer',
  strike: 'Strike',
  clear: 'Nobody Left',
  idle: 'No Response',
  axed: 'Shelved',
  scare: 'Too Soon',
  dc: 'Disconnected',
  late: 'A Week Late',
};

/** S18 card.*: the ending card's one button, by what comes after (added by spine). */
export const CARD_BUTTONS = {
  rollback: 'Back to this morning',
  day1: 'Back to day 1',
  reinstall: 'Reinstall',
} as const;

/** S18 book.*: the endings book's page lines (added by spine). `{n}` and `{name}` are filled by code. */
export const BOOK_LINES = {
  unfound: 'Not found yet',
  times: 'Times seen: {n}',
  test: 'First seen in Test #{n}',
  day: 'First seen on day {n}',
  keepsake: 'Keepsake: {name}',
} as const;

/**
 * S18 climb.*: the climb's prompts and the touch button's short verb for each, and the fall's flash (S18 oob). The
 * prompts are added by climb (beta stage 05); `oob` is the script's own.
 */
export const CLIMB_UI = {
  wall: { prompt: 'Climb the wall', verb: 'Climb' },
  stack: { prompt: 'Climb the stack', verb: 'Climb' },
  sit: { prompt: 'Sit', verb: 'Sit' },
  stand: { prompt: 'Stand up', verb: 'Stand' },
  take: { prompt: 'Take a log', verb: 'Take' },
  place: { prompt: 'Put the log down', verb: 'Put' },
  gloves: { prompt: 'Ask for gloves', verb: 'Ask' },
  oob: 'OUT OF BOUNDS',
} as const;
