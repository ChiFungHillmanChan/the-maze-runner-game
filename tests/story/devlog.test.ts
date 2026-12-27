import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import {
  CYCLE, DUSK_PRIORITY, JUMPS_NOTICED, LOG_KINDS, LONG_WALK, LUNCH_START, MAX_LOG, META_TRIGGERS, TALKS_ROUND, absOf, appendEntry, buildTime, copyDev, countKind, countsOn, ctOf, day1Dev,
  duskReactions, entriesBetween, entryAt, interactionsByPerson, interactionsOn, interactionsTotal, lunchReactions, metaReactions, newDev,
  pruneFrom, readDev, saidBefore, todayEvents, zeroTodoDays, type DevSave, type LogKind,
} from '../../src/story/devlog';

const SCRIPT = readFileSync('docs/superpowers/specs/2026-12-01-beta-build-script.md', 'utf8');

const at = (day: number, phase: TimePoint['phase'], t: number): TimePoint => ({ day, phase, t });
/** Appends an entry of this pass at `tp`. */
function log(d: DevSave, tp: TimePoint, k: LogKind, subject?: string, place?: string, n = 1): void {
  appendEntry(d, entryAt(d, tp, k, subject, place, n));
}

describe('time', () => {
  test('cycle seconds and the one count across days', () => {
    expect(CYCLE).toBe(825);
    expect(LUNCH_START).toBe(325);
    expect(ctOf(at(3, 'day', 0))).toBe(0);
    expect(ctOf(at(3, 'dusk', 0))).toBe(600);
    expect(ctOf(at(3, 'night', 0))).toBe(660);
    expect(ctOf(at(3, 'dawn', 0))).toBe(810);
    expect(absOf(1, 0)).toBe(0);
    expect(absOf(2, 10)).toBe(835);
  });

  test('a build comes at its night second of the wave times', () => {
    expect(buildTime(1, 1)).toBe(660);
    expect(buildTime(2, 2)).toBe(825 + 660 + CONFIG.WAVE_TIMES[1]);
    expect(buildTime(2, 3)).toBe(825 + 660 + CONFIG.WAVE_TIMES[2]);
  });
});

describe('appending', () => {
  test('an entry keeps its pass, day, time, kind, subject, place and n', () => {
    const d = newDev();
    log(d, at(2, 'day', 100), 'vault', '1');
    expect(d.log).toEqual([{ p: 0, day: 2, tp: 100, kind: 'vault', subject: '1', n: 1 }]);
  });

  test('a merging kind adds repeats in a row to one entry, within a part of the day', () => {
    const d = newDev();
    log(d, at(1, 'day', 10), 'talk', 'rook');
    log(d, at(1, 'day', 20), 'talk', 'rook');
    log(d, at(1, 'day', 30), 'talk', 'mara');
    log(d, at(1, 'day', 40), 'talk', 'rook');
    log(d, at(1, 'day', 400), 'talk', 'rook'); // the afternoon: a new entry
    expect(d.log.map((e) => [e.subject, e.n, e.tp])).toEqual([['rook', 2, 10], ['mara', 1, 30], ['rook', 1, 40], ['rook', 1, 400]]);
  });

  test('jumps merge into one log entry a day: every jump of a day (and every gap crossed) is one entry, whatever came between', () => {
    const d = newDev();
    log(d, at(1, 'day', 10), 'jump');
    log(d, at(1, 'day', 20), 'talk', 'rook');
    log(d, at(1, 'day', 30), 'jump');
    log(d, at(1, 'day', 31), 'jumpgap');
    log(d, at(1, 'night', 40), 'jump'); // another part of the day: still the day's one entry
    log(d, at(1, 'night', 41), 'jumpgap');
    log(d, at(2, 'day', 5), 'jump'); // the next day: its own
    expect(d.log.map((e) => [e.day, e.kind, e.n, e.tp])).toEqual([
      [1, 'jump', 3, 10], [1, 'talk', 1, 20], [1, 'jumpgap', 2, 31], [2, 'jump', 1, 5],
    ]);
    d.pass = 1; // Back to Day 1: a new pass is a new entry, even on the same day
    log(d, at(2, 'day', 6), 'jump');
    expect(d.log).toHaveLength(5);
    expect(LOG_KINDS.jump).toMatchObject({ group: 'lines', merge: true, daily: true });
    expect(LOG_KINDS.jumpgap).toMatchObject({ group: 'lines', merge: true, daily: true });
  });

  test('a kind that does not merge never does', () => {
    const d = newDev();
    log(d, at(1, 'day', 10), 'vault', '0');
    log(d, at(1, 'day', 11), 'vault', '0');
    expect(d.log).toHaveLength(2);
  });

  test('a full log takes no more, and a merge still counts', () => {
    const d = newDev();
    for (let i = 0; i < MAX_LOG; i++) d.log.push({ p: 0, day: 1, tp: 0, kind: 'vault', n: 1 });
    expect(appendEntry(d, entryAt(d, at(1, 'day', 1), 'fell'))).toBe(false);
    expect(d.log).toHaveLength(MAX_LOG);
    d.log[MAX_LOG - 1] = { p: 0, day: 1, tp: 0, kind: 'pause', n: 1 };
    expect(appendEntry(d, entryAt(d, at(1, 'day', 1), 'pause'))).toBe(true);
    expect(d.log[MAX_LOG - 1].n).toBe(2);
  });

  test('a subject or place that is no short label is a bug', () => {
    const d = newDev();
    expect(() => appendEntry(d, entryAt(d, at(1, 'day', 1), 'talk', ''))).toThrow(RangeError);
    expect(() => appendEntry(d, entryAt(d, at(1, 'day', 1), 'talk', 'x'.repeat(41)))).toThrow(RangeError);
    expect(() => appendEntry(d, entryAt(d, at(1, 'day', 1), 'texture', 's', 'line\nbreak'))).toThrow(RangeError);
  });

  test('every kind is described and belongs to a table', () => {
    for (const [k, def] of Object.entries(LOG_KINDS)) {
      expect(def.about.length, k).toBeGreaterThan(10);
      expect(['patch', 'humanity', 'lines', 'meta', 'dev']).toContain(def.group);
    }
  });
});

describe('reading a saved memory', () => {
  const full = (): DevSave => {
    const d = newDev(5);
    d.pass = 1;
    log(d, at(2, 'day', 100), 'talk', 'rook', undefined, 3);
    log(d, at(2, 'night', 20), 'texture', 'n.12', 'Ashen Reach');
    d.notes.push({ day: 2, build: 1, lines: [{ id: 'patch.texture', text: 'ADDED    Textures, outer ring (Ashen Reach).', mine: true, rule: 'P2' }] });
    d.tonight = { day: 2, ids: ['wall:n.12'] };
    return d;
  };

  test('a memory round-trips, and a copy is deep', () => {
    const d = full();
    expect(readDev(JSON.parse(JSON.stringify(d)))).toEqual(d);
    const c = copyDev(d);
    expect(c).toEqual(d);
    c.log[0].n = 9;
    c.notes[0].lines[0].mine = false;
    c.tonight!.ids.push('x');
    expect(d.log[0].n).toBe(3);
    expect(d.notes[0].lines[0].mine).toBe(true);
    expect(d.tonight!.ids).toEqual(['wall:n.12']);
  });

  test('anything not a memory reads as a new one', () => {
    for (const raw of [null, undefined, 3, 'x', [], [1]]) expect(readDev(raw)).toEqual(newDev());
  });

  test('a damaged part takes its default on its own', () => {
    const d = full();
    const raw = JSON.parse(JSON.stringify(d));
    raw.pass = -1;
    raw.base = 'lots';
    raw.log.push({ p: 0, day: 0, tp: 1, kind: 'talk', n: 1 }, { p: 0, day: 1, tp: 1, kind: 'flying', n: 1 }, { p: 0, day: 1, tp: 900, kind: 'fell', n: 1 }, 'x');
    raw.notes.push({ day: 1, build: 4, lines: [] }, { day: 1, build: 1, lines: [{ id: 'Bad Id', text: '', mine: true }] });
    raw.tonight = { day: 2, ids: ['ok', 7, 'NOT OK'] };
    const r = readDev(raw);
    expect(r.pass).toBe(0);
    expect(r.base).toBe(0);
    expect(r.log).toEqual(d.log);
    expect(r.notes).toEqual(d.notes);
    expect(r.tonight).toEqual({ day: 2, ids: ['ok'] });
    expect(readDev({ ...raw, tonight: 'no' }).tonight).toBeNull();
  });
});

describe('selectors', () => {
  test('today, a window and the counts read this pass only', () => {
    const d = newDev();
    log(d, at(1, 'day', 50), 'talk', 'rook');
    d.pass = 1;
    log(d, at(1, 'day', 60), 'talk', 'mara');
    log(d, at(1, 'night', 30), 'hithusk', 'ivo', 'hit');
    log(d, at(2, 'day', 10), 'talk', 'mara');
    expect(todayEvents(d, 1).map((e) => e.kind)).toEqual(['talk', 'hithusk']);
    expect(countsOn(d, 1)).toEqual({ talk: 1, hithusk: 1 });
    expect(entriesBetween(d, buildTime(1, 1), buildTime(2, 1)).map((e) => e.kind)).toEqual(['hithusk', 'talk']);
    expect(countKind(todayEvents(d, 1), 'talk', 'rook')).toBe(0);
  });

  test('interactions per person per day and in all', () => {
    const d = newDev();
    log(d, at(1, 'day', 10), 'talk', 'rook', undefined, 4);
    log(d, at(1, 'day', 20), 'talk', 'kit');
    log(d, at(2, 'day', 20), 'talk', 'rook');
    expect(interactionsOn(d, 'rook', 1)).toBe(4);
    expect(interactionsOn(d, 'rook', 3)).toBe(0);
    expect(interactionsByPerson(d, 1)).toEqual({ rook: 4, kit: 1 });
    expect(interactionsTotal(d, 'rook')).toBe(5);
  });

  test('the days with no TODO done', () => {
    const d = newDev();
    log(d, at(2, 'day', 10), 'todo', 'todo.2');
    expect(zeroTodoDays(d, 5)).toEqual([1, 3, 4]);
  });

  test('a line said is remembered across passes', () => {
    const d = newDev();
    log(d, at(1, 'dusk', 1), 'said', 'meta.pause');
    expect(saidBefore(day1Dev(d), 'meta.pause')).toBe(true);
    expect(saidBefore(d, 'meta.map')).toBe(false);
  });
});

describe('the dev\'s reactions', () => {
  test('S4.0 as data is the script\'s list, in its order', () => {
    const lines = SCRIPT.split('\n');
    const line = lines.slice(lines.findIndex((l) => l.startsWith('### S4.0')) + 1).find((l) => l.trim() !== '');
    const ids = line!.trim().replace(/\.$/, '').split(', ');
    expect([...DUSK_PRIORITY]).toEqual(ids);
  });

  test('every S4.2 reaction has a priority, and every priority a line', () => {
    const rows = [...SCRIPT.matchAll(/^\| dusk\.([a-z_0-9]+) \|/gm)].map((m) => m[1]);
    for (const id of DUSK_PRIORITY) expect(rows, id).toContain(id);
  });

  test('the highest first, with the fills', () => {
    const d = newDev();
    log(d, at(2, 'day', 10), 'hithusk', 'juno', 'hit');
    log(d, at(2, 'day', 20), 'caught', 'oren');
    log(d, at(2, 'day', 30), 'caught', 'bram');
    for (let i = 0; i < 10; i++) log(d, at(2, 'day', 40 + i), 'talk', 'kit');
    const r = duskReactions(d, buildTime(1, 1), absOf(2, 600));
    expect(r.map((x) => x.id)).toEqual(['caught', 'hithusk', 'talkmany']);
    expect(r[0]).toEqual({ id: 'caught', subject: 'bram', n: 2 });
    expect(r[2]).toEqual({ id: 'talkmany', subject: 'kit', n: 10 });
  });

  test('"it did nothing" is only for a day the player did nothing; a day off the list is named for what it went on', () => {
    const ids = (put: (d: DevSave) => void): unknown[] => {
      const d = newDev();
      put(d);
      return duskReactions(d, buildTime(1, 1), absOf(2, 600));
    };
    expect(ids(() => {})).toEqual([{ id: 'todo_none' }]);
    expect(ids((d) => log(d, at(2, 'day', 5), 'ignored', 'todo.2.a'))).toEqual([{ id: 'todo_none' }]); // the dev's, not theirs
    expect(ids((d) => log(d, at(2, 'day', 5), 'maze'))).toEqual([{ id: 'none' }]);
    const talks = (d: DevSave, n: number): void => ['rook', 'kit', 'dace', 'mara'].slice(0, n).forEach((id, i) => log(d, at(2, 'day', 5 + i), 'talk', id));
    expect(ids((d) => talks(d, TALKS_ROUND))).toEqual([{ id: 'talks', n: 3 }]);
    expect(ids((d) => talks(d, TALKS_ROUND - 1))).toEqual([{ id: 'none' }]);
    expect(ids((d) => log(d, at(2, 'day', 5), 'walk', undefined, undefined, LONG_WALK))).toEqual([{ id: 'longwalk', n: LONG_WALK }]);
    expect(ids((d) => log(d, at(2, 'day', 5), 'jump', undefined, undefined, JUMPS_NOTICED))).toEqual([{ id: 'jumps', n: JUMPS_NOTICED }]);
    // Something on the list done: none of them.
    expect(ids((d) => { talks(d, 4); log(d, at(2, 'day', 20), 'todo', 'todo.2.a'); })).toEqual([{ id: 'none' }]);
  });

  test('nothing at all is none', () => {
    const d = newDev();
    log(d, at(1, 'day', 10), 'todo', 'todo.1');
    expect(duskReactions(d, buildTime(0, 1), absOf(1, 600))).toEqual([{ id: 'none' }]);
  });

  test('the first time in _cut/ only once a run, a stack from ten, a shortcut from three, sleep from 60%', () => {
    const d = newDev();
    log(d, at(1, 'day', 10), 'cutdown');
    log(d, at(2, 'day', 10), 'cutdown');
    log(d, at(2, 'day', 11), 'stack', undefined, '1234', 9);
    log(d, at(2, 'day', 12), 'shortcut', 'sc.1', 'Mossdeep');
    log(d, at(2, 'day', 13), 'shortcut', 'sc.1', 'Mossdeep');
    log(d, at(2, 'day', 14), 'todo', 'todo.2');
    const ids = (from: number, to: number) => duskReactions(d, from, to).map((r) => r.id);
    expect(ids(absOf(1, 0), absOf(1, 600))).toEqual(['cutdown_first']);
    expect(ids(absOf(2, 0), absOf(2, 600))).toEqual(['none']);
    log(d, at(2, 'day', 15), 'stack', undefined, '1234', 10);
    log(d, at(2, 'day', 16), 'shortcut', 'sc.1', 'Mossdeep');
    log(d, at(2, 'day', 17), 'sleep', undefined, 'base', 0.6 * CYCLE);
    expect(duskReactions(d, absOf(2, 0), absOf(2, 600))).toEqual([
      { id: 'stack', n: 10, subject: '1234' }, { id: 'shortcut', subject: 'sc.1', n: 3 }, { id: 'sleep' },
    ]);
  });

  test('lunch reads the morning only', () => {
    const d = newDev();
    expect(lunchReactions(d, 2)).toEqual([{ id: 'none' }]);
    log(d, at(2, 'day', 10), 'talk', 'tamsin');
    expect(lunchReactions(d, 2)).toEqual([{ id: 'base' }]);
    log(d, at(2, 'day', 11), 'talk', 'tamsin');
    log(d, at(2, 'day', 12), 'talk', 'tamsin');
    log(d, at(2, 'day', 13), 'maze');
    log(d, at(2, 'day', 14), 'axe', 'bram');
    log(d, at(2, 'day', LUNCH_START), 'cutdown'); // 12:30: not the morning
    expect(lunchReactions(d, 2)).toEqual([{ id: 'axe', subject: 'bram', n: 1 }, { id: 'talk', subject: 'tamsin', n: 3 }, { id: 'out' }]);
  });

  test('S16 as data: every meta reaction of the script, due once its count is met, until said', () => {
    const ids = [...SCRIPT.matchAll(/^\| (meta\.[a-z_]+) \|/gm)].map((m) => m[1]);
    expect(Object.keys(META_TRIGGERS).sort()).toEqual([...ids].sort());
    const d = newDev();
    for (let i = 0; i < 4; i++) log(d, at(3, 'day', 10 + i * 200), 'pause');
    expect(metaReactions(d, 3)).toEqual([]);
    log(d, at(3, 'dusk', 5), 'pause');
    expect(metaReactions(d, 3)).toEqual(['meta.pause']);
    expect(metaReactions(d, 4)).toEqual([]);
    log(d, at(3, 'dusk', 6), 'said', 'meta.pause');
    expect(metaReactions(d, 3)).toEqual([]);
    log(d, at(1, 'day', 1), 'fullscreen');
    log(d, at(2, 'day', 1), 'fullscreen');
    log(d, at(4, 'day', 1), 'fullscreen');
    expect(metaReactions(d, 5)).toEqual(['meta.fullscreen']);
  });
});

describe('carrying the memory', () => {
  test('Back to Day 1 keeps the log and the base on a new pass, and drops the notes', () => {
    const d = newDev(5);
    log(d, at(4, 'day', 10), 'crash', undefined, '77');
    d.notes.push({ day: 3, build: 1, lines: [] });
    d.tonight = { day: 3, ids: ['chain'] };
    const n = day1Dev(d);
    expect(n).toMatchObject({ pass: 1, base: 5, notes: [], tonight: null });
    expect(n.log).toEqual(d.log);
    expect(d.notes).toHaveLength(1);
    log(n, at(4, 'day', 20), 'talk', 'rook');
    expect(todayEvents(n, 4).map((e) => e.kind)).toEqual(['talk']); // the earlier pass's day 4 is not this one's
  });

  test('a resume drops the notes and tonight set of builds after it, never the log', () => {
    const d = newDev();
    log(d, at(3, 'night', 70), 'chain1');
    d.notes.push({ day: 2, build: 3, lines: [] }, { day: 3, build: 1, lines: [] }, { day: 3, build: 2, lines: [] });
    d.tonight = { day: 3, ids: ['chain'] };
    const mid = copyDev(d);
    pruneFrom(mid, at(3, 'night', 30)); // between 21:00 and 00:00 (whatever the wave times)
    expect(mid.notes.map((n) => [n.day, n.build])).toEqual([[2, 3], [3, 1]]);
    expect(mid.tonight).toEqual({ day: 3, ids: ['chain'] });
    pruneFrom(d, at(2, 'dawn', 0)); // the rollback to day 3's morning
    expect(d.notes.map((n) => [n.day, n.build])).toEqual([[2, 3]]);
    expect(d.tonight).toBeNull();
    expect(d.log).toHaveLength(1);
  });
});
