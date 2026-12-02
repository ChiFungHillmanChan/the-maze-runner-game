import { describe, expect, test } from 'vitest';
import { newPeople, setFlag } from '../../src/people/state';
import {
  STAND_IN_CATCHES, catchOutcome, copyHuskRun, keepCut, newHuskRun, noteCatch, p6Speed, readHuskRun, rollIn,
} from '../../src/story/huskRun';

describe('the run block', () => {
  test('a new block is empty; a copy shares nothing', () => {
    const r = newHuskRun();
    expect(r).toEqual({ extra: [], catches: {} });
    r.extra.push('pell');
    r.catches.ivo = 2;
    const c = copyHuskRun(r);
    expect(c).toEqual(r);
    c.extra.push('kit');
    c.catches.ivo = 3;
    expect(r).toEqual({ extra: ['pell'], catches: { ivo: 2 } });
  });

  test('the lenient reader: cast ids once each, capped at ten; owners with a count 1..99', () => {
    expect(readHuskRun(JSON.parse(JSON.stringify({ extra: ['pell', 'kit'], catches: { you: 1, fen: 2 } })))).toEqual({ extra: ['pell', 'kit'], catches: { you: 1, fen: 2 } });
    expect(readHuskRun({ extra: ['pell', 'pell', 'nobody', 3, 'you', 'kit'], catches: { ivo: 0, oren: -2, cass: 2.6, nobody: 4, wren: 500, juno: 'x' } }))
      .toEqual({ extra: ['pell', 'kit'], catches: { cass: 3, wren: 99 } });
    const many = ['rook', 'mara', 'pell', 'kit', 'hollis', 'lio', 'tamsin', 'sol', 'dace', 'tove', 'ivo'];
    expect(readHuskRun({ extra: many }).extra).toEqual(many.slice(0, 10));
    for (const raw of [null, undefined, 7, 'x', [], { extra: 'pell', catches: [] }]) expect(readHuskRun(raw)).toEqual(newHuskRun());
  });
});

describe('rollIn: the people stage 04 cut become NPC_11, NPC_12, …', () => {
  test('by the day they were cut, then cast order; never reordered; absent flags change nothing', () => {
    const p = newPeople(), r = newHuskRun();
    expect(rollIn(r, p)).toBe(false);
    expect(r.extra).toEqual([]);
    setFlag(p, 'dropped.kit', 4);
    setFlag(p, 'dropped.pell', 3);
    setFlag(p, 'dropped.rook', 4);
    expect(rollIn(r, p)).toBe(true);
    expect(r.extra).toEqual(['pell', 'rook', 'kit']);
    setFlag(p, 'dropped.mara', 5);
    expect(rollIn(r, p)).toBe(true);
    expect(r.extra).toEqual(['pell', 'rook', 'kit', 'mara']);
    expect(rollIn(r, p)).toBe(false);
  });
});

describe('catches and Stand-In (beta §7.3)', () => {
  test('the tally counts per owner', () => {
    const r = newHuskRun();
    expect(noteCatch(r, 'ivo')).toBe(1);
    expect(noteCatch(r, 'ivo')).toBe(2);
    expect(noteCatch(r, 'cass')).toBe(1);
    expect(r.catches).toEqual({ ivo: 2, cass: 1 });
  });

  test("NPC_10's touch while not sprinting is Stand-In; sprinting it is a catch", () => {
    expect(catchOutcome(9, false, 1)).toBe('double');
    expect(catchOutcome(9, true, 1)).toBeNull();
    expect(catchOutcome(9, true, 3)).toBe('double');
  });

  test('the third catch by the same Husk is Stand-In; the first two roll back; no Husk is no ending', () => {
    expect(STAND_IN_CATCHES).toBe(3);
    expect(catchOutcome(0, false, 1)).toBeNull();
    expect(catchOutcome(0, false, 2)).toBeNull();
    expect(catchOutcome(0, true, 3)).toBe('double');
    expect(catchOutcome(null, false, 5)).toBeNull();
  });
});

test('P6: +10% a fix, three at most', () => {
  expect([0, 1, 2, 3, 4, 9].map(p6Speed).map((v) => Math.round(v * 100) / 100)).toEqual([1, 1.1, 1.2, 1.3, 1.3, 1.3]);
  expect(p6Speed(-1)).toBe(1);
});

describe('keepCut (beta 15d)', () => {
  test('only the cut the people block still has cut, in order; the catches all kept; a new block', () => {
    const run = { extra: ['pell' as const, 'kit' as const, 'sol' as const], catches: { ivo: 2 } };
    const people = newPeople();
    setFlag(people, 'dropped.sol', 3);
    setFlag(people, 'dropped.pell', 4);
    const kept = keepCut(run, people);
    expect(kept).toEqual({ extra: ['pell', 'sol'], catches: { ivo: 2 } });
    expect(kept.catches).not.toBe(run.catches);
    expect(run.extra).toHaveLength(3);
  });
});

// Beta 15e: a called Husk across a reload. The dawn save keeps the owners following you, leniently read.
describe('called: who follows you, kept by the dawn save', () => {
  test('read leniently: owners once each, anything else dropped; missing is none; a copy shares nothing', () => {
    expect(readHuskRun({ called: ['ivo', 'bogus', 'ivo', 'you', 5, null] }).called).toEqual(['ivo', 'you']);
    expect(readHuskRun({ extra: [] }).called).toBeUndefined();
    expect(readHuskRun({ called: 'ivo' }).called).toBeUndefined();
    expect(readHuskRun({ called: [] }).called).toBeUndefined();
    const r = { ...newHuskRun(), called: ['cass' as const] };
    const c = copyHuskRun(r);
    expect(c.called).toEqual(['cass']);
    c.called!.push('ivo');
    expect(r.called).toEqual(['cass']);
    expect('called' in copyHuskRun(newHuskRun())).toBe(false);
  });
});

// Merge of beta 15d (keepCut on a rollback) and 15e (called): a rollback keeps who follows you, less anyone whose cut
// it undoes (a person again, not a Husk); an empty list is none.
test('keepCut keeps the called Husks, less those whose cut the rollback undoes', () => {
  const people = newPeople();
  setFlag(people, 'dropped.sol', 3);
  const run = { extra: ['pell' as const, 'sol' as const], catches: {}, called: ['ivo' as const, 'pell' as const, 'sol' as const] };
  expect(keepCut(run, people)).toEqual({ extra: ['sol'], catches: {}, called: ['ivo', 'sol'] });
  expect(keepCut({ ...run, called: ['pell' as const] }, people).called).toBeUndefined();
  expect('called' in keepCut({ extra: [], catches: {} }, people)).toBe(false);
});
