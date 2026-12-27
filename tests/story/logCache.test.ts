import { expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { appendEntry, copyDev, entryAt, logRev, newDev, type DevSave, type LogKind } from '../../src/story/devlog';
import { humanityOf } from '../../src/story/humanity';
import { messagesLeft } from '../../src/story/messages';

// The per-frame readers of the dev log keep their walk until the log changes (perf, 2026-12-17): these hold that no
// change appendEntry makes, a merge into an entry already there included, is ever read past.

const at = (day: number, t = 100): TimePoint => ({ day, phase: 'day', t });
const log = (d: DevSave, day: number, k: LogKind, subject?: string, n = 1): boolean => appendEntry(d, entryAt(d, at(day), k, subject, undefined, n));

test('every change appendEntry makes moves the log\'s rev, a merge into the last entry too', () => {
  const d = newDev();
  expect(logRev(d.log)).toBe(0);
  log(d, 1, 'talk', 'mara');
  expect(logRev(d.log)).toBe(1);
  log(d, 1, 'talk', 'mara'); // merges: the same length, one more change
  expect(d.log).toHaveLength(1);
  expect(d.log[0].n).toBe(2);
  expect(logRev(d.log)).toBe(2);
});

test('a copy starts a rev of its own', () => {
  const d = newDev();
  log(d, 1, 'talk', 'mara');
  expect(logRev(copyDev(d).log)).toBe(0);
});

test('humanityOf keeps its answer while nothing changes, and reads every change', () => {
  const d = newDev();
  log(d, 1, 'message', 'human');
  const first = humanityOf(d);
  expect(humanityOf(d)).toBe(first);
  for (let i = 0; i < 30; i++) log(d, 1, 'talk', 'mara'); // merges into one entry: only the rev says it changed
  const fresh = humanityOf(copyDev(d)); // the same log, walked with no cache
  expect(humanityOf(d)).toEqual(fresh);
  d.base = 7;
  expect(humanityOf(d).n).toBe(humanityOf(copyDev(d)).n);
});

test('messagesLeft keeps its list while nothing changes, and reads a new message and a new pass', () => {
  const d = newDev();
  expect(messagesLeft(d)).toEqual([]);
  const none = messagesLeft(d);
  expect(messagesLeft(d)).toBe(none);
  log(d, 1, 'message', 'human');
  expect(messagesLeft(d).map((m) => m.id)).toEqual(['human']);
  d.pass = 1; // Back to Day 1: last pass's message is not this pass's
  expect(messagesLeft(d)).toEqual([]);
});
