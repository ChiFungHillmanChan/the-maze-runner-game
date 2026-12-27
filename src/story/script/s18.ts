// The beta script's S18 (UI strings: the endings' part, and the duty board's: TODOs and the roster), from docs/superpowers/specs/2026-12-01-beta-build-script.md. The script is the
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

/** S18 todo.*: each day's TODO lines (§5.1), then the two extras. A day with two lines lists both. */
export const TODO_LINES: Readonly<Record<1 | 2 | 3 | 4 | 5 | 6 | 7, readonly string[]>> = {
  1: ['Say hello to Rook, Kit and Dace. (dialogue test)', 'Be back in your room by 18:00.'],
  2: ['Open and close the north gate 5 times.', 'During the 21:00 build, stand still in the centre of the base.'],
  3: ['At night: leave the base, get seen by a Husk, run back.'],
  4: ['Return 5 mementos to their landmarks.'],
  5: ['Walk to the outer vault door and back.'],
  6: ['Cut one character on the roster. (testing the remove feature)'],
  7: ['After the 21:00 build, walk into the sealed zone.'],
};

/** S18 todo.getup and todo.check: the extra lines (§5.1). */
export const TODO_EXTRA = {
  getup: 'Get up.',
  check: 'Stand at the board for a fault check.',
} as const;

/** S18 roster.* and box.board, with the lines added by cast: the duty board's roster tab, its tags and its scraps. */
export const BOARD_LINES = {
  full: 'Roster full. Cut someone, or wait.',
  cutButton: 'Cut…',
  waitButton: 'Wait',
  cutConfirm: 'Cut {person}? They go to _cut/.',
  cut: 'Cut',
  dont: "Don't",
  waiting: 'Waiting',
  unnamed: 'Unnamed',
  stamp: 'CUT · day {day}',
  pick: 'Pick a card to cut.',
  box: 'Box code: MICO',
  todo: 'TODO · day {day}',
} as const;

/** S18 board.tabs (added by cast): the duty board's four paper tags, in order. */
export const BOARD_TABS = {
  today: 'Today',
  notes: 'Patch notes',
  roster: 'Roster',
  message: 'Message',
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
