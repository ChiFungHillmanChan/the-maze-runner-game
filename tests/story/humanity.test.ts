import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { appendEntry, day1Dev, entryAt, newDev, type DevSave, type LogKind } from '../../src/story/devlog';
import { HUMANITY_RULES, STAGE_FROM, TOO_SOON_BASE, humanityOf, reinstallDev, stageOf } from '../../src/story/humanity';

const SPEC = readFileSync('docs/superpowers/specs/2026-12-01-beta-build-design.md', 'utf8');

const at = (day: number, t = 100): TimePoint => ({ day, phase: 'day', t });
function log(d: DevSave, day: number, k: LogKind, subject?: string, n = 1, t = 100): void {
  appendEntry(d, entryAt(d, at(day, t), k, subject, undefined, n));
}
const n = (d: DevSave): number => humanityOf(d).n;

describe('the table', () => {
  test('is §6\'s, row by row: the action and the change', () => {
    const section = SPEC.slice(SPEC.indexOf('## §6'), SPEC.indexOf('Floor 0'));
    const rows = [...section.matchAll(/^\| (.+?) \| ([+−-]\d+)[^|]*\|$/gm)].map((m) => [m[1].replace(/`/g, ''), Number(m[2].replace('−', '-'))]);
    expect(rows).toHaveLength(12);
    expect(HUMANITY_RULES.map((r) => [r.about, r.delta])).toEqual(rows);
  });

  test('the stages start at 0, 5, 10 and 15', () => {
    expect(STAGE_FROM).toEqual({ b: 0, o: 5, s: 10, k: 15 });
    expect([0, 4, 5, 9, 10, 14, 15, 99].map(stageOf)).toEqual(['b', 'b', 'o', 'o', 's', 's', 'k', 'k']);
  });
});

describe('each row pays', () => {
  const pays: [LogKind, string | undefined, number][] = [
    ['sunset', 'spot', 2], ['callright', 'juno', 2], ['lead', 'ivo', 2], ['refuse_cut', undefined, 3], ['strike', undefined, 5],
    ['cutdown', undefined, 2], ['room', 'chair', 1], ['awake', undefined, 1], ['walkback', undefined, 1],
  ];
  for (const [k, subject, delta] of pays) {
    test(`${k}: ${delta}`, () => {
      const d = newDev(6);
      log(d, 2, k, subject);
      expect(n(d)).toBe(6 + delta);
    });
  }

  test('a TODO done the fastest way costs 1, and the floor is 0', () => {
    const d = newDev(1);
    log(d, 2, 'todo_fast', 'todo.2');
    expect(n(d)).toBe(0);
    log(d, 2, 'todo_fast', 'todo.getup');
    expect(n(d)).toBe(0);
  });

  test('kinds with no row pay nothing', () => {
    const d = newDev();
    for (const k of ['climb', 'hithusk', 'caught', 'pause', 'message'] as LogKind[]) log(d, 2, k, 'who');
    expect(n(d)).toBe(0);
  });
});

describe('how often', () => {
  test('once a day: the same day again pays nothing, the next day pays again', () => {
    const d = newDev();
    log(d, 2, 'room', 'chair');
    log(d, 2, 'room', 'lamp');
    log(d, 2, 'sunset', 'a');
    log(d, 2, 'sunset', 'a');
    expect(n(d)).toBe(3);
    log(d, 3, 'room', 'chair');
    expect(n(d)).toBe(4);
  });

  test('a day played again after a rollback pays nothing twice; Back to Day 1 is a new pass', () => {
    const d = newDev();
    log(d, 2, 'room', 'chair');
    log(d, 2, 'cutdown');
    log(d, 2, 'room', 'chair', 1, 50); // day 2 again, earlier in the day: the rollback's replay
    log(d, 2, 'cutdown');
    expect(n(d)).toBe(3);
    const p = day1Dev(d);
    log(p, 2, 'room', 'chair');
    log(p, 2, 'cutdown'); // once a run: never again
    expect(n(p)).toBe(4);
  });

  test('a right name pays once per Husk', () => {
    const d = newDev();
    log(d, 2, 'callright', 'juno');
    log(d, 3, 'callright', 'juno');
    log(d, 3, 'callright', 'oren');
    expect(n(d)).toBe(4);
  });

  test('leading a Husk away pays every time', () => {
    const d = newDev();
    log(d, 2, 'lead', 'juno');
    log(d, 2, 'lead', 'juno');
    expect(n(d)).toBe(4);
  });

  test('three interactions with one person in a day, once a day, merged entries too', () => {
    const d = newDev();
    log(d, 1, 'talk', 'rook', 2);
    expect(n(d)).toBe(0);
    log(d, 1, 'talk', 'kit');
    log(d, 1, 'talk', 'rook');
    expect(n(d)).toBe(1);
    log(d, 1, 'talk', 'kit', 5);
    expect(n(d)).toBe(1);
    log(d, 2, 'talk', 'kit', 3);
    expect(n(d)).toBe(2);
  });

  test('"I\'m human." pays 5 only at 10 or more, once a day', () => {
    const d = newDev(9);
    log(d, 4, 'message', 'human');
    expect(n(d)).toBe(9);
    log(d, 4, 'room', 'chair');
    log(d, 4, 'message', 'human');
    log(d, 4, 'message', 'human');
    log(d, 4, 'message', 'out');
    expect(n(d)).toBe(15);
  });

  test('a TODO done fast costs once per TODO a day', () => {
    const d = newDev(5);
    log(d, 2, 'todo_fast', 'todo.2');
    log(d, 2, 'todo_fast', 'todo.2');
    log(d, 2, 'todo_fast', 'todo.getup');
    log(d, 3, 'todo_fast', 'todo.2');
    expect(n(d)).toBe(2);
  });
});

describe('the stages and Knows', () => {
  test('Knows is sticky, with the day it happened', () => {
    const d = newDev(13);
    log(d, 2, 'room', 'chair');
    expect(humanityOf(d)).toMatchObject({ n: 14, stage: 's', knows: false, knowsDay: 0 });
    log(d, 4, 'strike');
    log(d, 5, 'todo_fast', 'todo.5');
    log(d, 5, 'todo_fast', 'todo.getup');
    log(d, 6, 'todo_fast', 'todo.6');
    log(d, 6, 'todo_fast', 'todo.7');
    log(d, 6, 'todo_fast', 'todo.check');
    log(d, 6, 'todo_fast', 'todo.1');
    log(d, 6, 'todo_fast', 'todo.3');
    const h = humanityOf(d);
    expect(h).toMatchObject({ n: 12, stage: 'k', knows: true, knowsDay: 4 });
  });

  test('the day each stage was first reached', () => {
    const d = newDev();
    log(d, 2, 'strike');
    log(d, 3, 'strike');
    log(d, 3, 'cutdown');
    expect(humanityOf(d).reached).toEqual({ o: 2, s: 3, k: 0 });
  });

  test('after Too Soon the next run starts at 5, an odd bot; a reinstall otherwise at 0', () => {
    expect(TOO_SOON_BASE).toBe(5);
    expect(humanityOf(reinstallDev(true))).toMatchObject({ n: 5, stage: 'o', knows: false });
    expect(humanityOf(reinstallDev(false))).toMatchObject({ n: 0, stage: 'b' });
    expect(reinstallDev(true).log).toEqual([]);
  });

  test('the same log gives the same Humanity', () => {
    const d = newDev(2);
    for (let day = 1; day <= 7; day++) {
      log(d, day, 'talk', 'rook', 3);
      log(d, day, 'sunset', 'top');
      log(d, day, 'todo_fast', `todo.${day}`);
    }
    expect(humanityOf(d)).toEqual(humanityOf(JSON.parse(JSON.stringify(d))));
    expect(humanityOf(d).n).toBe(2 + 7 * 2);
  });
});
