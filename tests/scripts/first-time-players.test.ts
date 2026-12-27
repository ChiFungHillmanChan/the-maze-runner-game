import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain Node ESM with no declaration file (a script helper, not game code)
import * as analysis from '../../scripts/first-time-players/analyse.mjs';
// @ts-expect-error -- as above
import * as people from '../../scripts/first-time-players/persona.mjs';

interface Measure { key: string; value: number | null; low: number | null; high: number | null; n: number; note?: string }
const { measure, saidTwice, BASELINE } = analysis as { measure: (players: unknown[]) => Measure[]; saidTwice: (player: unknown) => string[]; BASELINE: string };
const { persona, mazeSeed } = people as { persona: (i: number) => Record<string, unknown>; mazeSeed: (i: number) => number };

type Said = [at: number, seconds: number, day: number, words: string];
interface Event { at: number; day: number; k: string; s?: string }
/** A player of 90 minutes who did nothing, with what a test gives them. */
function player(o: { cap?: number; mind?: string; said?: Said[]; ledger?: Event[]; firsts?: Record<string, number>; track?: number[][]; marks?: object } = {}): unknown {
  return {
    persona: { i: 0, type: 'follower' }, cap: o.cap ?? 5400, mind: o.mind ?? 'jev', decisions: 1, track: o.track ?? [], marks: o.marks ?? {},
    rep: { play: o.cap ?? 5400, firsts: o.firsts ?? {}, ledger: o.ledger ?? [], said: o.said ?? [], errCount: 0 },
  };
}
const get = (players: unknown[], key: string): Measure => measure(players).find((m) => m.key === key)!;

describe('the first-time players', () => {
  it('are the same people in every run', () => {
    // Player 1 as the 2026-12-26 run had them: another order of draws would make every later run a different crowd.
    expect(persona(1)).toMatchObject({ i: 1, type: 'messer', exp: 'phone', eng: 'second', patience: 'medium', wpm: 129, words: 24, scroll: false, who: 'Woman', w: 1920, h: 950 });
    expect([0, 1, 2, 3, 4].map((i) => persona(i).type)).toEqual(['follower', 'messer', 'analyser', 'lost', 'follower']);
    expect(new Set(Array.from({ length: 1000 }, (_, i) => mazeSeed(i))).size).toBe(1000);
  });
});

describe('the smoke', () => {
  it('names each line the dev said twice in one game, and no patch slip', () => {
    const p = player({ said: [[1, 2, 1, 'Hello.'], [2, 2, 1, 'Patch 0.1.1 / No changes.'], [9, 2, 1, 'Hello.'], [12, 2, 3, 'Hello.'], [20, 2, 1, 'Back to work.'], [30, 2, 1, 'Patch 0.1.1 / No changes.']] });
    expect(saidTwice(p)).toEqual(['Hello.']);
  });
});

describe('the measures', () => {
  it('count a dev line as repeated when the same words came earlier in the same game', () => {
    const a = player({ said: [[1, 2, 1, 'Hello.'], [9, 2, 1, 'Hello.'], [20, 2, 1, 'Back to work.'], [900, 2, 2, 'Hello.']] });
    const b = player({ said: [[1, 2, 1, 'Hello.']] }); // another game: its first Hello is new
    expect(get([a, b], 'repeats1')).toMatchObject({ value: 1 / 4, n: 2 });
    expect(get([a, b], 'repeats2')).toMatchObject({ value: 1, n: 1 });
    expect(get([a, b], 'repeats3').value).toBeNull();
    expect(get([a, b], 'repeats').value).toBeCloseTo(2 / 5);
  });

  it('want every task of a day done, and count a task nobody did', () => {
    const both = player({ ledger: [{ at: 100, day: 1, k: 'todo', s: 'todo.1.a' }, { at: 400, day: 1, k: 'todo', s: 'todo.1.b' }] });
    const one = player({ ledger: [{ at: 100, day: 1, k: 'todo', s: 'todo.1.a' }, { at: 400, day: 1, k: 'ignored', s: 'todo.1.b' }] });
    expect(get([both, one], 'tasks1')).toMatchObject({ value: 0.5, n: 2, note: '1.a 100.0%, 1.b 50.0%' });
    expect(get([both, one], 'tasks3').value).toBe(0);
  });

  it('count the people met before 18:00, by the clock or, in the old runs, by the 18:00 task', () => {
    const talks = ['rook', 'kit', 'dace'].map((s, i) => ({ at: 100 * (i + 1), day: 1, k: 'talk', s }));
    expect(get([player({ ledger: talks, firsts: { six: 310 } })], 'met3').value).toBe(1);
    expect(get([player({ ledger: talks, firsts: { six: 290 } })], 'met3').value).toBe(0);
    expect(get([player({ ledger: [...talks, { at: 400, day: 1, k: 'ignored', s: 'todo.1.b' }] })], 'met3').value).toBe(1);
    expect(get([player({ ledger: talks })], 'met3').n).toBe(0);
  });

  it('say nothing about feelings after a smoke, nor about times nobody played to', () => {
    const smoke = player({ mind: 'rules', cap: 300, firsts: { maze: 60 } });
    for (const key of ['story5', 'why10', 'fun10', 'playing30', 'special10', 'maze30', 'tasks1']) expect(get([smoke], key).value, key).toBeNull();
    expect(get([smoke], 'maze').value).toBe(1);
  });

  it('take a sure quitter out and leave a sure stayer in', () => {
    const track = (quit: number): number[][] => Array.from({ length: 31 }, (_, i) => [i * 60, quit, 0.5, 0.2, 2, 1]);
    expect(get([player({ track: track(0) })], 'playing30').value).toBe(1);
    expect(get([player({ track: track(0.98) })], 'playing30').value).toBeLessThan(0.01);
    expect(get([player({ track: track(0) })], 'why10').value).toBeCloseTo(0.2);
  });

  it('are the ones the baseline has', () => {
    const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as { players: number; measures: Measure[] };
    expect(baseline.players).toBe(815);
    expect(baseline.measures.map((m) => m.key)).toEqual(measure([player()]).map((m) => m.key));
  });
});

describe('the files', () => {
  const folder = join('scripts', 'first-time-players');

  it('hold no local path, address of the live game, or key', () => {
    const files = [...readdirSync(folder).map((f) => join(folder, f)), ...readdirSync(join('docs', 'testing')).map((f) => join('docs', 'testing', f))];
    expect(files.length).toBeGreaterThan(8);
    for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(/\/Users\/|\/home\/|\/private\/|workers\.dev|pages\.dev|\bsk-|[\w.]+@[\w-]+\.\w/);
  });

  it('say plainly that the key is missing, and point to the free smoke', () => {
    const { TYPESAFE_API_KEY: _, ...env } = process.env;
    const r = spawnSync(process.execPath, [join(folder, 'run.mjs'), 'no-key'], { env, encoding: 'utf8' });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/TYPESAFE_API_KEY is not set[^]*--smoke/);
  }, 20_000);
});
