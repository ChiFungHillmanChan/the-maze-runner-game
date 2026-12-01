import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import {
  BOOK_IDS, ENDINGS, ENDING_GROUPS, ENDING_IDS, bookCount, endingDef, endingLinks, endingTitle, isBookId, isEndingId, taughtBy,
  type EndingAfter, type EndingGroup, type EndingId, type EndingKind,
} from '../../src/story/endings';
import { S5 } from '../../src/story/script/s5';
import { KEEPSAKES } from '../../src/story/script/s12';
import { ENDING_NAMES } from '../../src/story/script/s18';

// The beta's endings table (beta spec §12): twenty endings in five groups, and the egg. Pinned to the spec's lists.

const GROUPS: Record<EndingGroup, EndingId[]> = {
  up: ['nowall', 'sunset', 'crash'],
  down: ['write', 'swap', 'double', 'bin'],
  out: ['out', 'stay', 'first', 'white'],
  stay: ['ship', 'all', 'coop', 'strike', 'clear'],
  dev: ['idle', 'axed', 'scare', 'dc'],
};
const KINDS: Record<EndingKind, EndingId[]> = {
  normal: ['sunset', 'crash', 'stay', 'white', 'ship', 'strike', 'idle', 'dc'],
  hard: ['nowall', 'write', 'out', 'coop'],
  hidden: ['swap', 'first'],
  bad: ['double', 'bin', 'clear', 'axed', 'scare'],
  true: ['all'],
};
const AFTER: Record<EndingAfter, EndingId[]> = {
  rollback: ['nowall', 'bin', 'out', 'white', 'strike', 'dc'],
  day1: ['crash', 'idle'],
  reinstall: ['sunset', 'write', 'swap', 'double', 'stay', 'first', 'ship', 'all', 'coop', 'clear', 'axed', 'scare'],
};
/** §12.6: each ending's link to the one it teaches the way into. */
const TEACHES: Record<EndingId, EndingId | null> = {
  crash: 'nowall', nowall: 'out', out: 'stay', stay: 'first', first: 'coop', coop: 'all', sunset: 'all', write: 'swap', swap: 'coop',
  double: 'all', bin: 'all', white: 'write', ship: 'bin', strike: 'all', clear: 'all', idle: 'axed', axed: 'sunset', scare: 'sunset',
  dc: 'write', all: null,
};

const ids = <T extends string>(table: Record<T, EndingId[]>, of: (id: EndingId) => T): Record<T, EndingId[]> => {
  const out = Object.fromEntries(Object.keys(table).map((k) => [k, [] as EndingId[]])) as Record<T, EndingId[]>;
  for (const id of ENDING_IDS) out[of(id)].push(id);
  return out;
};

test('twenty endings, by group, then the egg', () => {
  expect(ENDING_IDS).toHaveLength(20);
  expect([...ENDING_IDS]).toEqual(ENDING_GROUPS.flatMap((g) => GROUPS[g]));
  expect([...BOOK_IDS]).toEqual([...ENDING_IDS, 'late']);
  expect(ENDINGS.map((e) => e.id)).toEqual([...BOOK_IDS]);
  expect(endingDef('late').egg).toBe(true);
  expect(ENDINGS.filter((e) => e.egg).map((e) => e.id)).toEqual(['late']);
});

test('groups, kinds and what comes after, as the spec lists them', () => {
  expect(ids(GROUPS, (id) => endingDef(id).group)).toEqual(GROUPS);
  expect(ids(KINDS, (id) => endingDef(id).kind)).toEqual(KINDS);
  expect(ids(AFTER, (id) => endingDef(id).after)).toEqual(AFTER);
});

test('§12.6: each ending teaches the way into the next, and every path flows into Everyone', () => {
  for (const id of ENDING_IDS) expect(endingDef(id).teaches, id).toBe(TEACHES[id]);
  expect(endingLinks()).toHaveLength(19);
  expect(taughtBy('all').sort()).toEqual(['bin', 'clear', 'coop', 'double', 'strike', 'sunset']);
  expect(taughtBy('write').sort()).toEqual(['dc', 'white']);
  // From every ending, following its links reaches Everyone.
  for (const id of ENDING_IDS) {
    let at: EndingId | null = id;
    for (let k = 0; k < 20 && at !== 'all'; k++) at = endingDef(at!).teaches;
    expect(at, id).toBe('all');
  }
});

test("names, card lines and keepsakes are the script's, word for word", () => {
  for (const e of ENDINGS) {
    expect(e.name).toBe(ENDING_NAMES[e.id]);
    expect(endingTitle(e.id)).toBe(ENDING_NAMES[e.id]);
    expect(e.card).toBe(S5[e.id].card);
    if (e.id !== 'late') expect(e.keepsake).toBe(KEEPSAKES[e.id]);
  }
  expect(endingDef('ship').name).toBe('Release');
  expect(endingDef('ship').card).toBe('You were a very good test program.');
  expect(endingDef('idle').keepsake?.name).toBe('An alarm clock');
  expect(endingDef('late').name).toBe('A Week Late');
  expect(endingDef('late').keepsake).toBeNull();
});

test('the script file holds every line the code quotes (S5, S12, S18)', () => {
  const md = readFileSync(new URL('../../docs/superpowers/specs/2026-12-01-beta-build-script.md', import.meta.url), 'utf8');
  for (const e of ENDINGS) {
    expect(md, e.id).toContain(`\`${e.name}\``);
    expect(md, e.id).toContain(`"${e.card}"`);
    if (e.keepsake) expect(md, e.id).toContain(`"${e.keepsake.hint}"`);
    for (const l of S5[e.id].lines) expect(md, e.id).toContain(`"${l.text}"`);
  }
});

test('isEndingId and isBookId', () => {
  expect(isEndingId('ship')).toBe(true);
  expect(isEndingId('late')).toBe(false);
  expect(isBookId('late')).toBe(true);
  for (const x of [1, '1', 'end1', null, undefined, {}, 'Ship']) {
    expect(isEndingId(x)).toBe(false);
    expect(isBookId(x)).toBe(false);
  }
});

test('bookCount', () => {
  expect(bookCount(7)).toBe('Endings found 7 / 20');
});
